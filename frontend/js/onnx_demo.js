import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { CiclopesLaneAnalysis } from "@revmetrix/ciclopes-lane-analysis";
import { submitFrameResultsToCiclopes } from "./ciclopes_api_client.js";
import { loadNavbar } from "./navbar.js";
import { analyzeCanvas, applyWebLaneCorrection, initializeWebInference } from "./web_lane_inference.js";

loadNavbar();

const status = document.getElementById("status");
const resultOutput = document.getElementById("result");
const technicalOutput = document.getElementById("technical-result");
const fileInput = document.getElementById("image-file");
const manualButton = document.getElementById("manual");
const correctButton = document.getElementById("correct");
const laneResetButton = document.getElementById("lane-reset");
const ballResetButton = document.getElementById("ball-reset");
const candidateSelect = document.getElementById("candidate");
const lanePreview = document.getElementById("lane-preview");
const ballPreview = document.getElementById("ball-preview");
const previewLayers = [
  {
    preview: lanePreview,
    frameCanvas: document.getElementById("lane-frame"),
    overlayCanvas: document.getElementById("lane-overlay"),
    zoom: 1,
    panX: 0,
    panY: 0,
    controls: {
      in: document.getElementById("lane-zoom-in"),
      out: document.getElementById("lane-zoom-out"),
      reset: document.getElementById("lane-zoom-reset"),
      level: document.getElementById("lane-zoom-level"),
    },
  },
  {
    preview: ballPreview,
    frameCanvas: document.getElementById("ball-frame"),
    overlayCanvas: document.getElementById("ball-overlay"),
    zoom: 1,
    panX: 0,
    panY: 0,
    controls: {
      in: document.getElementById("ball-zoom-in"),
      out: document.getElementById("ball-zoom-out"),
      reset: document.getElementById("ball-zoom-reset"),
      level: document.getElementById("ball-zoom-level"),
    },
  },
];
const imageName = document.getElementById("image-name");
const videoInput = document.getElementById("video-file");
const videoName = document.getElementById("video-name");
const frameReviewPanel = document.querySelector(".review-panel");
const laneCorrectionPanel = document.querySelector(".correction-panel");
const analyzePanel = document.querySelector(".analyze-panel");
const uploadStatus = document.getElementById("upload-status");
const uploadResult = document.getElementById("upload-result");
const analysisResult = document.getElementById("ciclopes-analysis-result");
const analysisSummary = document.getElementById("analysis-summary");
const lanePathVisual = document.getElementById("lane-path-visual");
const sendCiclopesAnalysisButton = document.getElementById("send-ciclopes-analysis");
const recordStartButton = document.getElementById("record-start");
const recordStopButton = document.getElementById("record-stop");
const recordStatus = document.getElementById("record-status");
const cameraPreview = document.getElementById("camera-preview");
const videoPreview = document.getElementById("video-preview");
const sourceVideo = document.createElement("video");
sourceVideo.muted = true;
sourceVideo.playsInline = true;
const trackingPreviewPanel = document.getElementById("tracking-preview-panel");
const generateTrackingVideoButton = document.getElementById("generate-tracking-video");
const trackingVideoStatus = document.getElementById("tracking-video-status");
const downloadTrackingVideo = document.getElementById("download-tracking-video");
const videoFrameReview = document.getElementById("video-frame-review");
const frameCount = document.getElementById("frame-count");
const frameList = document.getElementById("frame-list");
const frameProcessingStatus = document.getElementById("frame-processing-status");
const laneSelectionPanel = document.getElementById("lane-selection-panel");
const laneSelectionOptions = document.getElementById("lane-selection-options");
const ballSeedDrawButton = document.getElementById("ball-seed-draw");
const ballSeedApplyButton = document.getElementById("ball-seed-apply");
const ballSeedStatus = document.getElementById("ball-seed-status");
const frameStepperControls = [
  {
    previous: document.getElementById("lane-frame-prev"),
    next: document.getElementById("lane-frame-next"),
    position: document.getElementById("lane-frame-position"),
  },
  {
    previous: document.getElementById("ball-frame-prev"),
    next: document.getElementById("ball-frame-next"),
    position: document.getElementById("ball-frame-position"),
  },
];
previewLayers.forEach((layer) => {
  layer.frameContext = layer.frameCanvas.getContext("2d");
  layer.overlayContext = layer.overlayCanvas.getContext("2d");
});

function clampLayerPan(layer) {
  const width = layer.frameCanvas.clientWidth || layer.frameCanvas.width;
  const height = layer.frameCanvas.clientHeight || layer.frameCanvas.height;
  const maxX = (width * (layer.zoom - 1)) / 2;
  const maxY = (height * (layer.zoom - 1)) / 2;
  layer.panX = Math.min(maxX, Math.max(-maxX, layer.panX));
  layer.panY = Math.min(maxY, Math.max(-maxY, layer.panY));
}

function updateLayerZoom(layer) {
  clampLayerPan(layer);
  const transform = `translate(${layer.panX}px, ${layer.panY}px) scale(${layer.zoom})`;
  layer.frameCanvas.style.transform = transform;
  layer.overlayCanvas.style.transform = transform;
  layer.preview.classList.toggle("is-zoomed", layer.zoom > 1);
  layer.controls.level.value = `${Math.round(layer.zoom * 100)}%`;
  layer.controls.level.textContent = `${Math.round(layer.zoom * 100)}%`;
  const hasFrame = Boolean(frameDimensions);
  layer.controls.in.disabled = !hasFrame || layer.zoom >= 3;
  layer.controls.out.disabled = !hasFrame || layer.zoom <= 1;
  layer.controls.reset.disabled = !hasFrame || (layer.zoom <= 1 && layer.panX === 0 && layer.panY === 0);
}

previewLayers.forEach((layer) => {
  layer.controls.in.addEventListener("click", () => {
    layer.zoom = Math.min(3, Math.round((layer.zoom + 0.25) * 100) / 100);
    updateLayerZoom(layer);
  });
  layer.controls.out.addEventListener("click", () => {
    layer.zoom = Math.max(1, Math.round((layer.zoom - 0.25) * 100) / 100);
    updateLayerZoom(layer);
  });
  layer.controls.reset.addEventListener("click", () => {
    layer.zoom = 1;
    layer.panX = 0;
    layer.panY = 0;
    updateLayerZoom(layer);
  });
});
const inferenceCanvas = document.createElement("canvas");
const inferenceContext = inferenceCanvas.getContext("2d", { willReadFrequently: true });
const TARGET_ONNX_BUDGET_MS = 10_000;
const MIN_ONNX_OBSERVATIONS_PER_SECOND = 2;
const MAX_INFERENCE_STRIDE = 6;
const forceLegacy60Benchmark = new URLSearchParams(window.location.search).get("benchmark") === "legacy60";
// Pad each side of the detected pin end. Set to 0 to disable; a small ratio
// adds clearance beyond the far lane edges without moving the near corners.
const DETECTED_LANE_FAR_END_PADDING_RATIO = 0.04;
const LANE_POLYGON_NMS_IOU = 0.68;
const MIN_LANE_AREA_RATIO = 0.018;
const MIN_LANE_VERTICAL_SPAN = 0.2;

let frameDimensions = null;
let laneCorners = null;
let result = null;
let draggedCorner = -1;
let activePan = null;
let ballSeedMode = false;
let ballTrackingApplied = false;
let ballDrawStart = null;
let ballBoxDraft = null;
let canRunInference = false;
let useAndroidPlugin = false;
let videoFrames = [];
let selectedVideoFrame = -1;
let lockedLane = null;
let sharedLaneOverride = null;
let laneAnchorFrame = -1;
let frameSelectionVersion = 0;
let videoProcessingInProgress = false;
let ballReprocessPending = false;
let activeInferenceStride = 2;
let startingBallSeed = null;
let ballTrackingInProgress = false;
let trackingVideoGenerationInProgress = false;
let recorder = null;
let cameraStream = null;
let recordingChunks = [];
let currentVideoUrl = null;
let uploadedVideoKey = null;
let pendingStillInference = false;
let videoFrameBaseline = null;
let lockedLaneBaseline = null;
let laneAnchorFrameBaseline = -1;
let stillLaneBaseline = null;
let showcaseExportReady = false;
let generatedTrackingVideoUrl = null;

function updateTrackingVideoButton() {
  generateTrackingVideoButton.disabled = !currentVideoUrl || !videoFrames.some((frame) => !frame.processing && frame.result)
    || videoProcessingInProgress || ballTrackingInProgress || ballSeedMode
    || (startingBallSeed && !ballTrackingApplied) || trackingVideoGenerationInProgress;
}

function discardGeneratedTrackingVideo() {
  if (generatedTrackingVideoUrl) URL.revokeObjectURL(generatedTrackingVideoUrl);
  generatedTrackingVideoUrl = null;
  videoPreview.pause();
  videoPreview.removeAttribute("src");
  videoPreview.load();
  downloadTrackingVideo.removeAttribute("href");
  downloadTrackingVideo.hidden = true;
  trackingPreviewPanel.hidden = true;
  generateTrackingVideoButton.textContent = "Generate Tracking Preview";
  updateTrackingVideoButton();
}

function invalidateGeneratedTrackingVideo() {
  if (!generatedTrackingVideoUrl) return;
  discardGeneratedTrackingVideo();
  trackingVideoStatus.textContent = "Tracking changed. Generate a new preview to include the updates.";
}

function updateBallSeedActions() {
  const hasSeed = Boolean(startingBallSeed);
  const canDrawNewSeed = !hasSeed || ballTrackingApplied;
  const canApplySeed = hasSeed && !ballTrackingApplied;
  ballSeedDrawButton.hidden = ballSeedMode || !canDrawNewSeed;
  ballSeedApplyButton.hidden = !ballSeedMode && !canApplySeed;
  ballSeedDrawButton.textContent = "Draw Ball Bounding Box";
  ballSeedApplyButton.textContent = ballSeedMode
    ? "Stop Drawing and Apply Box"
    : "Apply Box and Track Video";
  ballSeedDrawButton.disabled = selectedVideoFrame < 0 || videoProcessingInProgress || ballTrackingInProgress;
  ballSeedApplyButton.disabled = videoProcessingInProgress || ballTrackingInProgress || (!hasSeed && !ballSeedMode);
  updateTrackingVideoButton();
}

function renderLanePath(analysis) {
  lanePathVisual.replaceChildren();
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("class", "lane-path-svg");
  svg.setAttribute("viewBox", "0 0 360 700");
  svg.setAttribute("role", "img");

  const points = (analysis.ball_points ?? [])
    .map((point) => ({ x: Number(point.x), y: Number(point.y) }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  svg.setAttribute("aria-label", points.length
    ? `Top-down bowling lane showing ${points.length} ball path positions from foul line toward pins.`
    : "Top-down bowling lane. Ciclopes did not return enough points to draw the ball path.");

  const add = (tag, attributes = {}, text = null) => {
    const element = document.createElementNS(namespace, tag);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    if (text !== null) element.textContent = text;
    svg.append(element);
    return element;
  };

  const laneX = 82;
  const laneY = 60;
  const laneWidth = 196;
  const laneHeight = 580;
  const laneWidthMeters = 1.0541;
  const laneLengthMeters = 18.288;
  add("text", { x: 180, y: 27, "text-anchor": "middle", fill: "#a6bdc3", "font-size": 13, "font-weight": 700 }, "PINS");
  add("rect", { x: laneX - 14, y: laneY, width: 12, height: laneHeight, rx: 2, fill: "#31434a" });
  add("rect", { x: laneX + laneWidth + 2, y: laneY, width: 12, height: laneHeight, rx: 2, fill: "#31434a" });
  add("rect", { x: laneX, y: laneY, width: laneWidth, height: laneHeight, rx: 3, fill: "#c89b63", stroke: "#f0cf9d", "stroke-width": 2 });
  for (let board = 1; board < 20; board += 1) {
    const x = laneX + (laneWidth * board) / 20;
    add("line", { x1: x, y1: laneY + 2, x2: x, y2: laneY + laneHeight - 2, stroke: "#8e6843", "stroke-width": 0.6, opacity: 0.34 });
  }
  // Top-down 10-pin rack: number 1 is nearest the bowler; the back row spans nearly the lane width.
  const pinPositions = [
    [103, 76, 7], [154, 76, 8], [206, 76, 9], [257, 76, 10],
    [128, 88, 4], [180, 88, 5], [232, 88, 6],
    [154, 100, 2], [206, 100, 3],
    [180, 112, 1],
  ];
  pinPositions.forEach(([cx, cy, number]) => {
    add("circle", { cx, cy: cy + 1, r: 9.5, fill: "#765c3e", opacity: 0.45 });
    add("circle", { cx, cy, r: 9.5, fill: "#f4f5ef", stroke: "#826e59", "stroke-width": 1.1 });
    add("text", {
      x: cx, y: cy + 3, "text-anchor": "middle", fill: "#17221a", "font-size": 8, "font-weight": 800,
    }, number);
  });
  add("line", { x1: laneX, y1: laneY + laneHeight, x2: laneX + laneWidth, y2: laneY + laneHeight, stroke: "#fbf7e9", "stroke-width": 2 });
  add("text", { x: 180, y: 670, "text-anchor": "middle", fill: "#a6bdc3", "font-size": 13, "font-weight": 700 }, "FOUL LINE");

  if (points.length) {
    const coordinates = points.map((point) => ({
      x: laneX + (point.x / laneWidthMeters) * laneWidth,
      y: laneY + ((laneLengthMeters - point.y) / laneLengthMeters) * laneHeight,
    }));
    const smoothCoordinates = coordinates.map((point, index) => {
      if (index === 0 || index === coordinates.length - 1) return point;
      const neighbors = coordinates.slice(index - 1, index + 2);
      return {
        x: neighbors.reduce((sum, neighbor) => sum + neighbor.x, 0) / neighbors.length,
        y: neighbors.reduce((sum, neighbor) => sum + neighbor.y, 0) / neighbors.length,
      };
    });
    if (smoothCoordinates.length > 1) {
      add("polyline", {
        points: smoothCoordinates.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" "),
        fill: "none",
        stroke: "#f26422",
        "stroke-width": 5,
        "stroke-dasharray": "1 11",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
    }
    const first = coordinates[0];
    const last = coordinates.at(-1);
    add("circle", { cx: first.x, cy: first.y, r: 5, fill: "#45d6a1", stroke: "#07382d", "stroke-width": 2 });
    if (coordinates.length > 1) {
      add("circle", { cx: last.x, cy: last.y, r: 6, fill: "#ff704f", stroke: "#4a1c14", "stroke-width": 2 });
    }
  }

  lanePathVisual.append(svg);
  if (points.length < 2) {
    const note = document.createElement("p");
    note.className = "lane-path-empty";
    note.textContent = points.length ? "Only one ball position was returned, so a path line cannot be drawn yet." : "No ball path was returned for this shot.";
    lanePathVisual.append(note);
  }
}

function renderAnalysisSummary(analysis, submittedFrameCount) {
  analysisSummary.replaceChildren();
  const summaryList = document.createElement("ul");
  summaryList.className = "analysis-summary-list";
  analysisSummary.append(summaryList);
  renderLanePath(analysis);
  const addMetric = (label, value, className = "") => {
    const item = document.createElement("li");
    const key = document.createElement("strong");
    key.textContent = `${label}:`;
    const data = document.createElement("span");
    data.textContent = String(value);
    item.append(key, data);
    if (className) item.className = className;
    summaryList.append(item);
  };

  const points = Array.isArray(analysis.ball_points) ? analysis.ball_points : [];
  const health = analysis.health ?? {};
  const analyzedFrames = videoFrames.filter((frame) => !frame.error && frame.result);
  const fallbackLaneFrames = analyzedFrames.filter((frame) => frame.laneSource === "manual-fallback").length;
  const movedLaneFallbackFrames = analyzedFrames.filter((frame) =>
    frame.cameraMotion?.detected && frame.laneSource !== "inferred-overlap").length;
  const matchedMovingLaneFrames = analyzedFrames.filter((frame) =>
    frame.cameraMotion?.detected && frame.laneSource === "inferred-overlap").length;
  const detectedCount = Number(health.frames_with_ball ?? points.length);
  const predictedCount = Number(health.frames_with_predicted_ball ?? 0);
  const manualCount = points.filter((point) => point.source === "manual").length;
  const measuredCount = Math.max(0, detectedCount - predictedCount - manualCount);
  addMetric("Reviewed frames", submittedFrameCount);
  addMetric("Detected ball positions", measuredCount);
  addMetric("Estimated ball positions", predictedCount);
  if (manualCount) addMetric("User-set starting positions", manualCount);
  addMetric("Ball before lane contact", Number(health.frames_with_ball_before_contact ?? 0));
  addMetric("Lane contact", Number.isFinite(Number(health.ball_contact_timestamp_s))
    ? `${Number(health.ball_contact_timestamp_s).toFixed(2)} s`
    : "Not confirmed");

  const quarters = (analysis.kinematics_table ?? [])
    .filter((row) => Number(row.sample_count) > 0 && Number.isFinite(Number(row.mean_speed_mps)))
    .sort((a, b) => Number(a.quarter) - Number(b.quarter));
  if (quarters.length) {
    const mph = (mps) => `${(Number(mps) * 2.23694).toFixed(1)} mph`;
    const sampleWeight = quarters.reduce((sum, row) => sum + Number(row.sample_count), 0);
    const weightedMps = quarters.reduce((sum, row) => sum + Number(row.mean_speed_mps) * Number(row.sample_count), 0) / sampleWeight;
    addMetric("Average speed", mph(weightedMps));
    addMetric("Measured intervals", sampleWeight);
  } else {
    addMetric("Average speed", "Unavailable");
    addMetric("Measured intervals", 0);
  }

  if (movedLaneFallbackFrames > 0) {
    addMetric("Lane reacquisitions missed", movedLaneFallbackFrames);
  } else if (matchedMovingLaneFrames > 0) {
    addMetric("Lane reacquisitions", matchedMovingLaneFrames);
  } else if (sharedLaneOverride && fallbackLaneFrames > 0) {
    addMetric("Lane reference", "User corrected");
  }

  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    const lateralFeet = (Number(last.x) - Number(first.x)) * 3.28084;
    const lateralMagnitude = Math.abs(lateralFeet);
    if (Number.isFinite(lateralFeet) && lateralMagnitude >= 0.3) {
      addMetric("Path shift", `${lateralMagnitude.toFixed(1)} ft ${lateralFeet > 0 ? "right" : "left"}`);
    } else if (Number.isFinite(lateralFeet)) {
      addMetric("Path shift", "Stable");
    }
    const outOfLaneCount = points.filter((point) => Number(point.x) < 0 || Number(point.x) > 1.0541 || Number(point.y) < 0 || Number(point.y) > 18.288).length;
    addMetric("Out-of-lane positions", outOfLaneCount);
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function wrapCanvasText(context, text, x, y, maxWidth, lineHeight) {
  const words = text.split(/\s+/);
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      context.fillText(line, x, y);
      line = word;
      y += lineHeight;
    } else line = candidate;
  }
  if (line) context.fillText(line, x, y);
  return y + lineHeight;
}

async function renderShowcaseVideo() {
  if (!videoFrames.length || !analysisSummary.children.length) {
    throw new Error("Run Ciclopes analysis before exporting the showcase.");
  }
  if (!HTMLCanvasElement.prototype.captureStream || typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot record the showcase. Try Chrome or Edge on a desktop computer.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext("2d");
  const candidates = videoFrames.filter((frame) => !frame.error && frame.result);
  const maxSlides = 12;
  const slides = candidates.length <= maxSlides
    ? candidates
    : Array.from({ length: maxSlides }, (_, index) => candidates[Math.round(index * (candidates.length - 1) / (maxSlides - 1))]);
  const stream = canvas.captureStream(30);
  const mimeType = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ]
    .find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser does not support MP4 or WebM video export.");
  }

  const chunks = [];
  const recorder = new MediaRecorder(stream, { mimeType });
  const recordingFinished = new Promise((resolve, reject) => {
    recorder.addEventListener("dataavailable", (event) => { if (event.data.size) chunks.push(event.data); });
    recorder.addEventListener("stop", resolve, { once: true });
    recorder.addEventListener("error", () => reject(recorder.error ?? new Error("Video recording failed.")), { once: true });
  });
  const drawBase = (title, subtitle) => {
    context.fillStyle = "#06232b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#d06c01";
    context.fillRect(0, 0, canvas.width, 10);
    context.fillStyle = "#f5f7f7";
    context.font = "700 35px system-ui, sans-serif";
    context.fillText(title, 56, 70);
    context.fillStyle = "#afc3c8";
    context.font = "20px system-ui, sans-serif";
    context.fillText(subtitle, 58, 106);
  };

  try {
    recorder.start();
    for (let slideIndex = 0; slideIndex < slides.length; slideIndex += 1) {
      const frame = slides[slideIndex];
      drawBase("CICLOPES · SHOT REVIEW", `LANE + BALL DETECTION     ${slideIndex + 1} / ${slides.length}     ${frame.label}`);
      context.fillStyle = "#001116";
      context.fillRect(56, 138, 820, 520);
      const image = new Image();
      image.src = frame.imageUrl;
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error(`Could not load ${frame.label} for the showcase.`));
      });
      const scale = Math.min(800 / image.width, 500 / image.height);
      const imageWidth = image.width * scale;
      const imageHeight = image.height * scale;
      const imageX = 66 + (800 - imageWidth) / 2;
      const imageY = 148 + (500 - imageHeight) / 2;
      context.drawImage(image, imageX, imageY, imageWidth, imageHeight);
      const toCanvas = ({ x, y }) => ({ x: imageX + x * imageWidth, y: imageY + y * imageHeight });
      if (frame.corners?.length === 4) {
        context.beginPath();
        frame.corners.map(toCanvas).forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
        context.closePath();
        context.strokeStyle = "#ff9b22";
        context.lineWidth = 5;
        context.stroke();
        context.fillStyle = "rgba(255, 155, 34, .12)";
        context.fill();
      }
      for (const ball of frame.result.balls ?? []) {
        const [left, top, right, bottom] = ball.box;
        context.strokeStyle = ball.source === "predicted" ? "#ffe16a" : "#74e6a1";
        context.lineWidth = 4;
        context.setLineDash(ball.source === "predicted" ? [10, 7] : []);
        context.strokeRect(imageX + left * imageWidth, imageY + top * imageHeight, (right - left) * imageWidth, (bottom - top) * imageHeight);
        context.setLineDash([]);
      }

      context.fillStyle = "#0b333d";
      context.fillRect(902, 138, 322, 520);
      context.fillStyle = "#ff9b22";
      context.font = "700 18px system-ui, sans-serif";
      context.fillText("FRAME FINDINGS", 930, 180);
      context.fillStyle = "#f5f7f7";
      context.font = "25px system-ui, sans-serif";
      let y = 228;
      y = wrapCanvasText(context, frame.laneSource === "inferred-overlap" ? "Lane: detected and matched" : frame.corners ? "Lane: user outline fallback" : "Lane: not found", 930, y, 260, 34);
      y += 18;
      const balls = frame.result.balls ?? [];
      y = wrapCanvasText(context, balls.length ? `Ball boxes: ${balls.length}` : "Ball: no detection on this frame", 930, y, 260, 34);
      y += 12;
      if (balls.length) {
        y = wrapCanvasText(context, `Top confidence: ${Math.max(...balls.map((ball) => Number(ball.confidence) || 0)).toFixed(2)}`, 930, y, 260, 30);
      }
      context.fillStyle = "#b7c9ce";
      context.font = "18px system-ui, sans-serif";
      context.fillText("Orange = lane · Green = detected ball", 930, 612);
      context.fillText("Yellow dashed = estimated ball", 930, 638);
      await delay(650);
    }

    drawBase("SHOT SUMMARY", "Plain-language estimates from the reviewed video samples");
    context.fillStyle = "#0b333d";
    context.fillRect(56, 138, 1168, 520);
    context.fillStyle = "#f5f7f7";
    context.font = "23px system-ui, sans-serif";
    let y = 190;
    for (const item of analysisSummary.querySelectorAll("li")) {
      y = wrapCanvasText(context, `• ${item.textContent}`, 92, y, 1090, 33) + 13;
      if (y > 620) break;
    }
    await delay(5000);
    recorder.stop();
    await recordingFinished;
    return new Blob(chunks, { type: mimeType });
  } catch (error) {
    if (recorder.state !== "inactive") recorder.stop();
    throw error;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

window.exportCiclopesShowcaseVideo = async function exportCiclopesShowcaseVideo() {
  if (!showcaseExportReady) {
    throw new Error("Run Ciclopes analysis after the latest video or lane changes before exporting.");
  }
  const blob = await renderShowcaseVideo();
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
    link.download = `ciclopes-shot-showcase.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
  return blob;
};

const localDevelopmentHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
let ciclopesApiBaseUrl = import.meta.env.VITE_CICLOPES_API_BASE
  || (localDevelopmentHost ? `${window.location.origin}/ciclopes` : "");

function canSubmitFrameResults() {
  return Boolean(uploadedVideoKey && ciclopesApiBaseUrl && videoFrames.some((frame) => !frame.error && frame.result));
}

function updateAnalyzeButton() {
  sendCiclopesAnalysisButton.disabled = !canSubmitFrameResults();
}

window.printCiclopesApiUrl = function printCiclopesApiUrl() {
  console.log(`Ciclopes API URL: ${ciclopesApiBaseUrl || "(not configured)"}`);
  return ciclopesApiBaseUrl;
};

window.setCiclopesApiUrl = function setCiclopesApiUrl(url) {
  if (typeof url !== "string") throw new TypeError("Ciclopes API URL must be a string.");
  ciclopesApiBaseUrl = url.trim().replace(/\/+$/, "");
  updateAnalyzeButton();
  console.info(`Ciclopes API URL set to ${ciclopesApiBaseUrl || "(not configured)"}`);
  return ciclopesApiBaseUrl;
};

function setStatus(message) {
  status.textContent = message;
}

function copyData(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function snapshotFrameBaseline(frame) {
  return {
    corners: copyData(frame.corners),
    laneSource: frame.laneSource,
    laneOverride: Boolean(frame.laneOverride),
    correction: copyData(frame.correction),
    candidates: copyData(frame.result?.candidates ?? []),
    balls: copyData(frame.result?.balls ?? []),
    tracked: Boolean(frame.tracked),
    trackingSource: frame.result?.health?.trackingSource,
    cameraMotion: copyData(frame.cameraMotion),
  };
}

function captureVideoBaseline() {
  videoFrameBaseline = videoFrames.map((frame) => frame.originalBaseline ?? snapshotFrameBaseline(frame));
  lockedLaneBaseline = copyData(lockedLane);
  laneAnchorFrameBaseline = laneAnchorFrame;
  laneResetButton.disabled = false;
  ballResetButton.disabled = false;
}

function drawTrackingAnnotations(context, width, height, timeSeconds, frames = videoFrames, seed = startingBallSeed) {
  if (!frames.length) return;
  const frame = frames.reduce((closest, item) =>
    Math.abs(item.timeSeconds - timeSeconds) < Math.abs(closest.timeSeconds - timeSeconds) ? item : closest, frames[0]);
  const corners = frame.corners ?? frame.result?.candidates?.[0]?.corners;
  context.save();
  if (corners?.length === 4) {
    context.beginPath();
    corners.forEach((point, index) => {
      const x = point.x * width;
      const y = point.y * height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.lineWidth = Math.max(3, width / 240);
    context.strokeStyle = "#f07800";
    context.fillStyle = "rgba(240, 120, 0, .08)";
    context.fill();
    context.stroke();
  }

  const balls = [...(frame.result?.balls ?? [])];
  const seedFrame = seed && frames[seed.frameIndex];
  if (seed && frame === seedFrame && !balls.some((ball) => ball.source === "manual")) {
    balls.push({ source: "manual", confidence: 1, box: seed.box });
  }
  for (const ball of balls) {
    if (!ball.box) continue;
    const [left, top, right, bottom] = ball.box;
    const confidence = Number.isFinite(Number(ball.confidence)) ? Math.min(1, Math.max(0, Number(ball.confidence))) : 0;
    context.lineWidth = Math.max(3, width / 300);
    context.strokeStyle = ball.source === "detected" ? "#38c889" : ball.source === "manual" ? "#ff4f86" : "#f3c84b";
    context.globalAlpha = Math.max(0.45, confidence);
    context.setLineDash(ball.source === "predicted" ? [Math.max(6, width / 120), Math.max(4, width / 200)] : []);
    context.strokeRect(left * width, top * height, (right - left) * width, (bottom - top) * height);
    context.setLineDash([]);
    context.globalAlpha = 1;
    const label = ball.source === "manual" ? "Starting box" : `${Math.round(confidence * 100)}%`;
    const fontSize = Math.max(14, width / 75);
    context.font = `700 ${fontSize}px system-ui, sans-serif`;
    context.lineWidth = Math.max(3, width / 400);
    context.strokeStyle = "rgba(0, 0, 0, .8)";
    context.strokeText(label, left * width, Math.max(fontSize, top * height - 5));
    context.fillStyle = "#ffffff";
    context.fillText(label, left * width, Math.max(fontSize, top * height - 5));
  }
  context.restore();
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function chooseInferenceStride(measuredInferenceMs, sampleCount, durationSeconds) {
  if (!measuredInferenceMs.length || sampleCount < 4) return 2;
  const medianMs = median(measuredInferenceMs);
  const maxRuns = Math.ceil(sampleCount / 2);
  // Keep at least about two ONNX observations per second where the clip allows it.
  const minRuns = Math.min(maxRuns, Math.max(8, Math.ceil(durationSeconds * MIN_ONNX_OBSERVATIONS_PER_SECOND)));
  const budgetRuns = Math.floor(TARGET_ONNX_BUDGET_MS / Math.max(medianMs, 1));
  const targetRuns = Math.min(maxRuns, Math.max(minRuns, budgetRuns));
  return Math.max(2, Math.min(MAX_INFERENCE_STRIDE, Math.ceil(sampleCount / targetRuns)));
}

function showFrameResult(frameResult, { correction = null, error = null } = {}) {
  if (error) {
    resultOutput.textContent = `We couldn’t analyze this frame. ${error.message || error}`;
    technicalOutput.textContent = error.stack || String(error);
    return;
  }

  const laneCount = frameResult?.candidates?.length ?? 0;
  const ballCount = frameResult?.balls?.length ?? 0;
  const ballText = ballCount === 1 ? "1 ball" : `${ballCount} balls`;
  if (correction) {
    resultOutput.textContent = `Lane reference saved for the video. Matching detected lanes will follow camera movement; this outline is the fallback. ${ballText} detected.`;
  } else if (laneCount > 0) {
    const needsReview = frameResult.candidates.some((candidate) => candidate.geometrySource === "detection-box");
    resultOutput.textContent = `We found ${laneCount === 1 ? "a lane" : `${laneCount} possible lanes`}${needsReview ? "; at least one outline is a rough starting box" : ""} and ${ballText}. Check the orange outline; drag its corners if it needs adjusting.`;
  } else {
    const detectionHint = frameResult?.health?.lanePredictions > 0
      ? ` The model saw ${frameResult.health.lanePredictions} lane region${frameResult.health.lanePredictions === 1 ? "" : "s"}, but could not turn the mask into a usable outline.`
      : "";
    resultOutput.textContent = `We couldn’t find the lane automatically${detectionHint}${ballCount ? `, but found ${ballText}` : ""}. Tap “Set lane corners,” then drag the orange dots to outline the lane.`;
  }
  technicalOutput.textContent = JSON.stringify({ detections: frameResult, correction }, null, 2);
}

function drawCorners() {
  const selectedSeed = startingBallSeed?.frameIndex === selectedVideoFrame ? startingBallSeed.box : null;
  const displayedBoxes = [
    ...(result?.balls ?? []).filter((ball) => ball.source !== "manual").map((ball) => ({ box: ball.box, color: ball.source === "predicted" ? "#72d9ff" : "#8ce99a" })),
    ...(selectedSeed ? [{ box: selectedSeed, color: "#ff4f86" }] : []),
    ...(ballBoxDraft ? [{ box: ballBoxDraft, color: "#ff4f86" }] : []),
  ];
  previewLayers.forEach(({ overlayCanvas, overlayContext }) => {
    overlayContext.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    overlayContext.lineWidth = Math.max(3, overlayCanvas.width / 350);
    if (laneCorners) {
      overlayContext.strokeStyle = "#e79f40";
      overlayContext.fillStyle = "#d06c01";
      overlayContext.beginPath();
      laneCorners.forEach((point, index) => {
        const x = point.x * overlayCanvas.width;
        const y = point.y * overlayCanvas.height;
        if (index === 0) overlayContext.moveTo(x, y);
        else overlayContext.lineTo(x, y);
      });
      overlayContext.closePath();
      overlayContext.stroke();
      const radius = Math.max(9, overlayCanvas.width / 70);
      const arm = Math.max(3, overlayCanvas.width / 180);
      laneCorners.forEach((point) => {
        const x = point.x * overlayCanvas.width;
        const y = point.y * overlayCanvas.height;
        // Hollow handles keep the lane visible underneath; the crosshair marks
        // the exact point used by the correction geometry.
        overlayContext.beginPath();
        overlayContext.arc(x, y, radius, 0, 2 * Math.PI);
        overlayContext.strokeStyle = "#f07800";
        overlayContext.lineWidth = 2.5;
        overlayContext.stroke();

        overlayContext.beginPath();
        overlayContext.moveTo(x - arm, y);
        overlayContext.lineTo(x + arm, y);
        overlayContext.moveTo(x, y - arm);
        overlayContext.lineTo(x, y + arm);
        overlayContext.strokeStyle = "#00151a";
        overlayContext.lineWidth = 4;
        overlayContext.stroke();
        overlayContext.strokeStyle = "#ffffff";
        overlayContext.lineWidth = 1.4;
        overlayContext.stroke();
        overlayContext.beginPath();
        overlayContext.arc(x, y, 1.8, 0, 2 * Math.PI);
        overlayContext.fillStyle = "#ffffff";
        overlayContext.fill();
      });
    }
    displayedBoxes.forEach(({ box, color }) => {
      const [left, top, right, bottom] = box;
      overlayContext.strokeStyle = color;
      overlayContext.fillStyle = "rgba(255, 79, 134, .12)";
      overlayContext.setLineDash(color === "#72d9ff" ? [8, 6] : []);
      overlayContext.strokeRect(left * overlayCanvas.width, top * overlayCanvas.height,
        (right - left) * overlayCanvas.width, (bottom - top) * overlayCanvas.height);
      if (color === "#ff4f86") overlayContext.fillRect(left * overlayCanvas.width, top * overlayCanvas.height,
        (right - left) * overlayCanvas.width, (bottom - top) * overlayCanvas.height);
      overlayContext.setLineDash([]);
    });
  });
}

function persistSelectedFrame() {
  if (selectedVideoFrame >= 0 && videoFrames[selectedVideoFrame]) {
    videoFrames[selectedVideoFrame].corners = laneCorners?.map(({ x, y }) => ({ x, y })) ?? null;
  }
}

function updateSharedLaneCorners(corners) {
  invalidateGeneratedTrackingVideo();
  const normalized = corners.map(({ x, y }) => ({ x, y }));
  sharedLaneOverride = normalized.map(({ x, y }) => ({ x, y }));
  laneCorners = normalized;
  lockedLane = { ...(lockedLane ?? { confidence: 1, geometrySource: "manual" }), corners: normalized };
  videoFrames.forEach((frame) => {
    frame.corners = normalized.map(({ x, y }) => ({ x, y }));
    frame.laneOverride = true;
    frame.laneSource = "manual-fallback";
  });
}

function selectCandidate(index) {
  const candidate = result?.candidates[index];
  if (candidate && selectedVideoFrame >= 0) updateSharedLaneCorners(candidate.corners);
  else laneCorners = candidate ? candidate.corners.map(({ x, y }) => ({ x, y })) : null;
  correctButton.disabled = !laneCorners;
  persistSelectedFrame();
  if (selectedVideoFrame >= 0 && laneCorners) videoFrames[selectedVideoFrame].laneOverride = true;
  drawCorners();
}

function pointFromPointer(event) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
    y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
  };
}

previewLayers.forEach((layer) => {
  const { overlayCanvas, preview } = layer;
  preview.addEventListener("contextmenu", (event) => event.preventDefault());
  preview.addEventListener("dragstart", (event) => event.preventDefault());
  overlayCanvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (ballSeedMode && selectedVideoFrame >= 0) {
      ballDrawStart = pointFromPointer(event);
      ballBoxDraft = [ballDrawStart.x, ballDrawStart.y, ballDrawStart.x, ballDrawStart.y];
      overlayCanvas.setPointerCapture(event.pointerId);
      drawCorners();
      return;
    }
    const point = pointFromPointer(event);
    const threshold = Math.max(0.025, 18 / overlayCanvas.width);
    draggedCorner = laneCorners?.findIndex((corner) => Math.hypot(corner.x - point.x, corner.y - point.y) < threshold) ?? -1;
    if (draggedCorner >= 0) {
      overlayCanvas.setPointerCapture(event.pointerId);
    } else if (layer.zoom > 1) {
      activePan = {
        layer,
        overlayCanvas,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        panX: layer.panX,
        panY: layer.panY,
      };
      preview.classList.add("is-panning");
      overlayCanvas.setPointerCapture(event.pointerId);
    }
  });

  overlayCanvas.addEventListener("pointermove", (event) => {
    if (ballDrawStart && ballSeedMode) {
      const point = pointFromPointer(event);
      ballBoxDraft = [Math.min(ballDrawStart.x, point.x), Math.min(ballDrawStart.y, point.y),
        Math.max(ballDrawStart.x, point.x), Math.max(ballDrawStart.y, point.y)];
      drawCorners();
      return;
    }
    if (activePan?.overlayCanvas === overlayCanvas) {
      layer.panX = activePan.panX + event.clientX - activePan.startX;
      layer.panY = activePan.panY + event.clientY - activePan.startY;
      updateLayerZoom(layer);
      return;
    }
    if (draggedCorner < 0) return;
    laneCorners[draggedCorner] = pointFromPointer(event);
    if (selectedVideoFrame >= 0) updateSharedLaneCorners(laneCorners);
    persistSelectedFrame();
    if (selectedVideoFrame >= 0) videoFrames[selectedVideoFrame].laneOverride = true;
    drawCorners();
  });
});

function finishDrag(event) {
  const cancelled = event?.type === "pointercancel" || event?.type === "lostpointercapture";
  if (activePan?.overlayCanvas === event?.currentTarget) {
    activePan.layer.preview.classList.remove("is-panning");
    activePan = null;
  }
  if (cancelled && ballDrawStart) {
    ballSeedStatus.textContent = "Box drawing cancelled.";
    ballDrawStart = null;
    ballBoxDraft = null;
    ballSeedMode = false;
  } else if (ballDrawStart && ballBoxDraft) {
    const [left, top, right, bottom] = ballBoxDraft;
    if (right - left >= 0.006 && bottom - top >= 0.006) {
      invalidateGeneratedTrackingVideo();
      const previousSeed = startingBallSeed;
      const originalFrames = previousSeed?.originalFrames ?? videoFrames.map((frame) => ({
        balls: (frame.result?.balls ?? []).filter((ball) => ball.source !== "manual").map((ball) => ({ ...ball, box: [...ball.box] })),
        tracked: Boolean(frame.tracked),
        trackingSource: frame.result?.health?.trackingSource,
      }));
      if (previousSeed?.originalFrames) {
        videoFrames.forEach((frame, index) => {
          frame.result.health ??= {};
          frame.result.balls = originalFrames[index].balls.map((ball) => ({ ...ball, box: [...ball.box] }));
          frame.tracked = originalFrames[index].tracked;
          if (originalFrames[index].trackingSource === undefined) delete frame.result.health.trackingSource;
          else frame.result.health.trackingSource = originalFrames[index].trackingSource;
        });
      }
      startingBallSeed = { frameIndex: selectedVideoFrame, box: ballBoxDraft, originalFrames };
      ballTrackingApplied = false;
      showcaseExportReady = false;
      ballSeedStatus.textContent = `Starting ball box set on frame ${selectedVideoFrame + 1}. Apply it to track the shot.`;
      updateBallSeedActions();
      renderFrameList();
    } else {
      ballSeedStatus.textContent = "Draw a larger box around the ball.";
      ballBoxDraft = null;
    }
  }
  ballDrawStart = null;
  ballSeedMode = false;
  updateBallSeedActions();
  draggedCorner = -1;
  drawCorners();
}
previewLayers.forEach(({ overlayCanvas }) => {
  overlayCanvas.addEventListener("pointerup", finishDrag);
  overlayCanvas.addEventListener("pointercancel", finishDrag);
  overlayCanvas.addEventListener("lostpointercapture", finishDrag);
});

function clearVideoFrames() {
  videoFrames.forEach((frame) => URL.revokeObjectURL(frame.imageUrl));
  videoFrames = [];
  selectedVideoFrame = -1;
  startingBallSeed = null;
  ballTrackingApplied = false;
  ballSeedMode = false;
  ballDrawStart = null;
  ballBoxDraft = null;
  updateBallSeedActions();
  ballSeedStatus.textContent = "Select a video frame to set the ball’s starting position.";
  lockedLane = null;
  sharedLaneOverride = null;
  laneAnchorFrame = -1;
  ballReprocessPending = false;
  videoFrameBaseline = null;
  lockedLaneBaseline = null;
  laneAnchorFrameBaseline = -1;
  stillLaneBaseline = null;
  laneResetButton.disabled = true;
  ballResetButton.disabled = true;
  discardGeneratedTrackingVideo();
  trackingVideoStatus.textContent = "Review the lane and ball tracking, then generate a preview video.";
  sourceVideo.pause();
  sourceVideo.removeAttribute("src");
  sourceVideo.load();
  if (currentVideoUrl) URL.revokeObjectURL(currentVideoUrl);
  currentVideoUrl = null;
  updateTrackingVideoButton();
  frameDimensions = null;
  previewLayers.forEach((layer) => {
    layer.zoom = 1;
    layer.panX = 0;
    layer.panY = 0;
    updateLayerZoom(layer);
  });
  frameList.replaceChildren();
  previewLayers.forEach(({ preview }) => { preview.hidden = true; });
  videoFrameReview.hidden = true;
  uploadedVideoKey = null;
  updateFrameSteppers();
  updateAnalyzeButton();
}

function resizeFrame(width, height) {
  const scale = Math.min(1, 1920 / Math.max(width, height));
  const scaledWidth = Math.max(1, Math.round(width * scale));
  const scaledHeight = Math.max(1, Math.round(height * scale));
  previewLayers.forEach(({ frameCanvas, overlayCanvas }) => {
    frameCanvas.width = overlayCanvas.width = scaledWidth;
    frameCanvas.height = overlayCanvas.height = scaledHeight;
  });
  inferenceCanvas.width = scaledWidth;
  inferenceCanvas.height = scaledHeight;
  frameDimensions = { width: scaledWidth, height: scaledHeight };
  previewLayers.forEach(updateLayerZoom);
}

function renderFrameList() {
  const scrollTop = frameList.scrollTop;
  frameCount.textContent = `${videoFrames.length} ${videoFrames.length === 1 ? "frame" : "frames"}`;
  videoFrames.forEach((frame, index) => {
    let button = frameList.children[index];
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "frame-choice";
      button.setAttribute("role", "listitem");
      const number = document.createElement("span");
      number.className = "frame-number";
      const time = document.createElement("span");
      time.className = "frame-time";
      const image = document.createElement("img");
      image.alt = "";
      const certainty = document.createElement("span");
      certainty.className = "frame-certainty";
      const ballCertainty = document.createElement("span");
      ballCertainty.className = "frame-certainty-item";
      ballCertainty.dataset.certainty = "ball";
      const ballDot = document.createElement("i");
      ballDot.className = "certainty-square";
      const ballLabel = document.createElement("span");
      ballLabel.textContent = "Ball";
      ballCertainty.append(ballDot, ballLabel);
      const laneCertainty = document.createElement("span");
      laneCertainty.className = "frame-certainty-item";
      laneCertainty.dataset.certainty = "lane";
      const laneDot = document.createElement("i");
      laneDot.className = "certainty-square";
      const laneLabel = document.createElement("span");
      laneLabel.textContent = "Lane";
      laneCertainty.append(laneDot, laneLabel);
      certainty.append(ballCertainty, laneCertainty);
      button.append(number, time, image, certainty);
      button.addEventListener("click", () => {
        showVideoFrame(Number(button.dataset.frameIndex));
        window.setTimeout(() => lanePreview.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
      });
      frameList.append(button);
    }
    button.dataset.frameIndex = String(index);
    button.setAttribute("aria-pressed", String(index === selectedVideoFrame));
    button.disabled = Boolean(frame.processing);
    button.classList.toggle("is-selected", index === selectedVideoFrame);
    const isSelected = index === selectedVideoFrame;
    const number = button.querySelector(".frame-number");
    number.textContent = `Frame ${index + 1}`;
    const time = button.querySelector(".frame-time");
    time.textContent = frame.label ?? `${Number(frame.timeSeconds ?? 0).toFixed(2)} s`;
    const image = button.querySelector("img");
    image.src = frame.imageUrl;
    const balls = frame.result?.balls ?? [];
    const ballState = balls.some((ball) => ball.source === "detected")
      ? "detected"
      : balls.length
        ? "estimated"
        : "none";
    const candidates = frame.result?.candidates ?? [];
    const laneState = frame.cameraMotion?.detected && frame.laneSource === "manual-fallback"
      ? "estimated"
      : frame.laneSource === "manual-fallback" || frame.laneSource === "inferred-overlap"
        ? "certain"
        : candidates.length
          ? candidates.some((candidate) => candidate.geometrySource !== "detection-box")
            ? "certain"
            : "estimated"
          : "none";
    const ballNames = { none: "No ball", estimated: "Ball estimated", detected: "Ball detected" };
    const laneNames = { none: "No lane", estimated: "Lane estimated", certain: "Lane certain" };
    const ballIndicator = button.querySelector('[data-certainty="ball"]');
    const laneIndicator = button.querySelector('[data-certainty="lane"]');
    ballIndicator.className = `frame-certainty-item certainty-${ballState}`;
    laneIndicator.className = `frame-certainty-item certainty-${laneState}`;
    ballIndicator.title = ballNames[ballState];
    ballIndicator.setAttribute("aria-label", ballNames[ballState]);
    laneIndicator.title = laneNames[laneState];
    laneIndicator.setAttribute("aria-label", laneNames[laneState]);
    button.setAttribute("aria-label", `Frame ${index + 1}, ${time.textContent}, ${ballNames[ballState]}, ${laneNames[laneState]}${isSelected ? ", selected" : ""}`);
  });
  while (frameList.children.length > videoFrames.length) frameList.lastElementChild.remove();
  frameList.scrollTop = scrollTop;
  updateFrameSteppers();
}

function updateFrameSteppers() {
  const hasFrames = videoFrames.length > 0 && selectedVideoFrame >= 0;
  const lastCompletedFrame = videoFrames.findLastIndex((frame) => !frame.processing);
  frameStepperControls.forEach(({ previous, next, position }) => {
    previous.disabled = !hasFrames || selectedVideoFrame <= 0;
    next.disabled = !hasFrames || selectedVideoFrame >= lastCompletedFrame;
    position.textContent = hasFrames
      ? `Frame ${selectedVideoFrame + 1} of ${videoFrames.length}`
      : "No video frame selected";
  });
}

function showVideoFrame(index) {
  persistSelectedFrame();
  const item = videoFrames[index];
  if (!item || item.processing) return;
  const selectionVersion = ++frameSelectionVersion;
  selectedVideoFrame = index;
  frameReviewPanel.hidden = false;
  laneCorrectionPanel.hidden = false;
  videoFrameReview.hidden = false;
  if (Number.isFinite(item.timeSeconds) && sourceVideo.readyState >= HTMLMediaElement.HAVE_METADATA && sourceVideo.paused) {
    sourceVideo.currentTime = item.timeSeconds;
  }
  updateFrameSteppers();
  updateBallSeedActions();
  ballSeedStatus.textContent = startingBallSeed
    ? ballTrackingApplied
      ? `Tracking is complete from frame ${startingBallSeed.frameIndex + 1}. Draw a new box to replace it, or reset tracking.`
      : `Starting box is on frame ${startingBallSeed.frameIndex + 1}. Apply it to track the shot, or reset to choose another box.`
    : "Choose the first frame where the ball touches the lane, then draw a box.";
  frameDimensions = { width: item.width, height: item.height };
  result = item.result;
  laneCorners = (item.laneSource === "inferred-overlap" ? item.corners : null)?.map(({ x, y }) => ({ x, y }))
    ?? sharedLaneOverride?.map(({ x, y }) => ({ x, y }))
    ?? item.corners?.map(({ x, y }) => ({ x, y }))
    ?? result?.candidates[0]?.corners.map(({ x, y }) => ({ x, y }))
    ?? null;
  previewLayers.forEach(({ frameCanvas, overlayCanvas }) => {
    frameCanvas.width = overlayCanvas.width = item.width;
    frameCanvas.height = overlayCanvas.height = item.height;
  });
  previewLayers.forEach(updateLayerZoom);
  const image = new Image();
  image.onload = () => {
    if (selectionVersion !== frameSelectionVersion) return;
    previewLayers.forEach(({ frameContext, preview }) => {
      frameContext.clearRect(0, 0, item.width, item.height);
      frameContext.drawImage(image, 0, 0, item.width, item.height);
      preview.hidden = false;
    });
    previewLayers.forEach(updateLayerZoom);
    candidateSelect.replaceChildren();
    if (result?.candidates.length) {
      result.candidates.forEach((candidate, candidateIndex) => {
        const sourceLabel = candidate.geometrySource === "detection-box" ? ", rough box" : "";
        candidateSelect.add(new Option(`Lane ${candidateIndex + 1} (${candidate.confidence.toFixed(2)}${sourceLabel})`, String(candidateIndex)));
      });
      candidateSelect.value = "0";
    } else {
      candidateSelect.add(new Option("No detected lane", ""));
    }
    candidateSelect.disabled = !result?.candidates.length;
    correctButton.disabled = !laneCorners;
    // Manual lane geometry does not need ONNX. Keep correction available when
    // automatic model initialization or detection fails.
    manualButton.disabled = !frameDimensions;
    drawCorners();
    showFrameResult(result, { correction: item.correction });
    setStatus(`Frame ${index + 1} of ${videoFrames.length} is selected. Review the outline or adjust it below.`);
    renderFrameList();
  };
  image.src = item.imageUrl;
}

function refreshSelectedFrameLane() {
  const item = videoFrames[selectedVideoFrame];
  if (!item) return;
  result = item.result;
  if (!item.laneOverride) {
    laneCorners = (item.laneSource === "inferred-overlap" ? item.corners : null)?.map(({ x, y }) => ({ x, y }))
      ?? sharedLaneOverride?.map(({ x, y }) => ({ x, y }))
      ?? item.corners?.map(({ x, y }) => ({ x, y }))
      ?? result?.candidates[0]?.corners.map(({ x, y }) => ({ x, y }))
      ?? null;
  }
  candidateSelect.replaceChildren();
  if (result?.candidates.length) {
    result.candidates.forEach((candidate, index) => {
      candidateSelect.add(new Option(`Lane ${index + 1} (${candidate.confidence.toFixed(2)})`, String(index)));
    });
    candidateSelect.value = "0";
  } else {
    candidateSelect.add(new Option("No detected lane", ""));
  }
  candidateSelect.disabled = !result?.candidates.length;
  correctButton.disabled = !laneCorners;
  drawCorners();
  showFrameResult(result, { correction: item.correction });
}

function fileFromCanvas(canvas, type = "image/jpeg", quality = 0.88) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not encode video frame.")), type, quality));
}

async function writeFrameToCache(canvas) {
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  const data = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const path = `ciclopes-frame-${Date.now()}.jpg`;
  await Filesystem.writeFile({ path, data, directory: Directory.Cache });
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  return { path, uri };
}

async function runFrameInference({ detectLane = true, canvas = previewLayers[0].frameCanvas, width = frameDimensions.width, height = frameDimensions.height } = {}) {
  if (!canRunInference) throw new Error("ONNX inference is not available in this environment.");
  let frameResult;
  if (!useAndroidPlugin) {
    frameResult = await analyzeCanvas(canvas, { detectLane });
  } else {
    const cached = await writeFrameToCache(canvas);
    try {
      frameResult = await CiclopesLaneAnalysis.analyzeFrame({
        frameUri: cached.uri,
        width,
        height,
        rotation: 0,
        detectLane,
      });
    } finally {
      await Filesystem.deleteFile({ path: cached.path, directory: Directory.Cache }).catch(() => {});
    }
  }

  if (detectLane) {
    frameResult.candidates = suppressDuplicateLaneCandidates(frameResult.candidates ?? [])
      .filter(isPlausibleLaneCandidate)
      .map((candidate) => {
        if (DETECTED_LANE_FAR_END_PADDING_RATIO <= 0) return candidate;
        const [farLeft, farRight, nearRight, nearLeft] = candidate.corners ?? [];
        if (!farLeft || !farRight || !nearRight || !nearLeft) return candidate;
        const paddingX = (farRight.x - farLeft.x) * DETECTED_LANE_FAR_END_PADDING_RATIO;
        const paddingY = (farRight.y - farLeft.y) * DETECTED_LANE_FAR_END_PADDING_RATIO;
        const clampPoint = (point) => ({
          x: Math.max(0, Math.min(1, point.x)),
          y: Math.max(0, Math.min(1, point.y)),
        });
        return {
          ...candidate,
          corners: [
            clampPoint({ x: farLeft.x - paddingX, y: farLeft.y - paddingY }),
            clampPoint({ x: farRight.x + paddingX, y: farRight.y + paddingY }),
            nearRight,
            nearLeft,
          ],
        };
      });
    frameResult.health ??= {};
    frameResult.health.laneCount = frameResult.candidates.length;
  }
  return frameResult;
}

function pointInLane(point, corners) {
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const a = corners[i];
    const b = corners[j];
    const crosses = (a.y > point.y) !== (b.y > point.y)
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function progressTowardPins(ballBox, corners) {
  if (!ballBox || ballBox.length !== 4 || !corners || corners.length !== 4) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  const pinX = (topLeft.x + topRight.x) / 2;
  const pinY = (topLeft.y + topRight.y) / 2;
  const foulX = (bottomLeft.x + bottomRight.x) / 2;
  const foulY = (bottomLeft.y + bottomRight.y) / 2;
  const axisX = foulX - pinX;
  const axisY = foulY - pinY;
  const axisLengthSquared = axisX * axisX + axisY * axisY;
  if (axisLengthSquared < 1e-8) return null;
  const contactX = (ballBox[0] + ballBox[2]) / 2;
  const contactY = ballBox[3];
  const fromPinsX = contactX - pinX;
  const fromPinsY = contactY - pinY;
  const foulwardProgress = (fromPinsX * axisX + fromPinsY * axisY) / axisLengthSquared;
  return 1 - foulwardProgress;
}

function polygonArea(points) {
  return Math.abs(points.reduce((area, point, index) => {
    const next = points[(index + 1) % points.length];
    return area + point.x * next.y - next.x * point.y;
  }, 0)) / 2;
}

function polygonIntersectionArea(subjectPoints, clipPoints) {
  const signedClipArea = clipPoints.reduce((area, point, index) => {
    const next = clipPoints[(index + 1) % clipPoints.length];
    return area + point.x * next.y - next.x * point.y;
  }, 0) / 2;
  const orientation = Math.sign(signedClipArea);
  let output = subjectPoints.map(({ x, y }) => ({ x, y }));
  const cross = (a, b) => a.x * b.y - a.y * b.x;

  for (let edgeIndex = 0; edgeIndex < clipPoints.length && output.length; edgeIndex += 1) {
    const edgeStart = clipPoints[edgeIndex];
    const edgeEnd = clipPoints[(edgeIndex + 1) % clipPoints.length];
    const edge = { x: edgeEnd.x - edgeStart.x, y: edgeEnd.y - edgeStart.y };
    const input = output;
    output = [];
    const inside = (point) => orientation * cross(edge, {
      x: point.x - edgeStart.x,
      y: point.y - edgeStart.y,
    }) >= -1e-9;
    const intersection = (start, end) => {
      const direction = { x: end.x - start.x, y: end.y - start.y };
      const denominator = cross(edge, direction);
      if (Math.abs(denominator) < 1e-12) return { ...end };
      const fromStart = { x: edgeStart.x - start.x, y: edgeStart.y - start.y };
      const amount = cross(edge, fromStart) / denominator;
      return {
        x: start.x + amount * direction.x,
        y: start.y + amount * direction.y,
      };
    };

    let previous = input.at(-1);
    for (const current of input) {
      const previousInside = inside(previous);
      const currentInside = inside(current);
      if (currentInside) {
        if (!previousInside) output.push(intersection(previous, current));
        output.push(current);
      } else if (previousInside) {
        output.push(intersection(previous, current));
      }
      previous = current;
    }
  }
  return output.length >= 3 ? polygonArea(output) : 0;
}

function polygonIoU(first, second) {
  const firstArea = polygonArea(first);
  const secondArea = polygonArea(second);
  if (firstArea <= 1e-9 || secondArea <= 1e-9) return 0;
  const intersection = polygonIntersectionArea(first, second);
  const union = firstArea + secondArea - intersection;
  return union > 1e-9 ? intersection / union : 0;
}

function isPlausibleLaneCandidate(candidate) {
  const corners = candidate?.corners;
  if (!Array.isArray(corners) || corners.length !== 4
    || corners.some((point) => !Number.isFinite(point?.x) || !Number.isFinite(point?.y)
      || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)) return false;
  const area = polygonArea(corners);
  const ys = corners.map(({ y }) => y);
  const verticalSpan = Math.max(...ys) - Math.min(...ys);
  const farEdgeY = (corners[0].y + corners[1].y) / 2;
  const nearEdgeY = (corners[2].y + corners[3].y) / 2;
  const farEdgeWidth = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
  const nearEdgeWidth = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y);
  return area >= MIN_LANE_AREA_RATIO
    && verticalSpan >= MIN_LANE_VERTICAL_SPAN
    && nearEdgeY - farEdgeY >= 0.14
    && farEdgeWidth + nearEdgeWidth >= 0.08;
}

function suppressDuplicateLaneCandidates(candidates) {
  const ordered = candidates
    .filter(isPlausibleLaneCandidate)
    .slice()
    .sort((a, b) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0));
  const kept = [];
  for (const candidate of ordered) {
    if (kept.some((selected) => polygonIoU(selected.corners, candidate.corners) >= LANE_POLYGON_NMS_IOU)) continue;
    kept.push(candidate);
  }
  return kept;
}

function laneCandidatesMatch(firstCorners, secondCorners) {
  if (polygonIoU(firstCorners, secondCorners) >= 0.35) return true;
  const meanCornerDistance = firstCorners.reduce((sum, point, index) => {
    const other = secondCorners[index];
    return sum + Math.hypot(point.x - other.x, point.y - other.y);
  }, 0) / firstCorners.length;
  return meanCornerDistance <= 0.04;
}

function averageLaneCorners(current, incoming, currentCount, nextCount) {
  return current.map((point, index) => ({
    x: (point.x * currentCount + incoming[index].x) / nextCount,
    y: (point.y * currentCount + incoming[index].y) / nextCount,
  }));
}

function laneOverlapRatio(referenceCorners, candidateCorners) {
  if (!referenceCorners || !candidateCorners || referenceCorners.length !== 4 || candidateCorners.length !== 4) return 0;
  const referenceArea = polygonArea(referenceCorners);
  if (referenceArea <= 1e-9) return 0;
  return polygonIntersectionArea(referenceCorners, candidateCorners) / referenceArea;
}

function selectLaneOverlappingReference(candidates, referenceCorners) {
  const best = (candidates ?? [])
    .map((candidate) => ({ candidate, overlap: laneOverlapRatio(referenceCorners, candidate.corners) }))
    .sort((a, b) => b.overlap - a.overlap)[0];
  // Require a meaningful intersection with the user-selected lane to avoid
  // attaching a neighbouring lane on a tiny edge overlap.
  return best?.overlap >= 0.15 ? best.candidate : null;
}

// Compare a small upper-frame patch so the bowler and ball do not dominate
// the camera-motion estimate. The patch is captured only when lane geometry
// is checked, keeping this inexpensive between ONNX runs.
function cameraMotionPlane(canvas) {
  const width = 48;
  const backgroundHeight = 0.38;
  const height = Math.max(16, Math.min(64, Math.round(width * backgroundHeight * canvas.height / canvas.width)));
  const sample = document.createElement("canvas");
  sample.width = width;
  sample.height = height;
  const context = sample.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(canvas, 0, 0, canvas.width, canvas.height * backgroundHeight, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = Math.round(rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114);
  }
  return { width, height, gray };
}

function estimateCameraMotion(reference, current) {
  if (!reference || !current || reference.width !== current.width || reference.height !== current.height) {
    return { moved: false, dx: 0, dy: 0 };
  }
  const { width, height } = reference;
  const maxX = 6;
  const maxY = 5;
  let zeroError = 0;
  let bestError = Number.POSITIVE_INFINITY;
  let bestX = 0;
  let bestY = 0;
  for (let dy = -maxY; dy <= maxY; dy += 1) {
    for (let dx = -maxX; dx <= maxX; dx += 1) {
      let error = 0;
      let count = 0;
      for (let y = maxY; y < height - maxY; y += 1) {
        const otherY = y + dy;
        for (let x = maxX; x < width - maxX; x += 1) {
          error += Math.abs(reference.gray[y * width + x] - current.gray[otherY * width + x + dx]);
          count += 1;
        }
      }
      const meanError = error / Math.max(1, count);
      if (dx === 0 && dy === 0) zeroError = meanError;
      if (meanError < bestError) {
        bestError = meanError;
        bestX = dx;
        bestY = dy;
      }
    }
  }
  const improvement = zeroError > 0 ? (zeroError - bestError) / zeroError : 0;
  // Require a substantial shift (at least 3 of 48 pixels, about 6% of the
  // frame) and a strong match improvement. Small alignment noise, lighting
  // changes, and ordinary motion should not trigger lane re-detection.
  const moved = Math.hypot(bestX, bestY) >= 3
    && zeroError - bestError >= 7
    && improvement >= 0.2;
  return { moved, dx: bestX, dy: bestY, improvement };
}

function manualLaneCandidate(corners) {
  return { confidence: 1, corners: corners.map(({ x, y }) => ({ x, y })), geometrySource: "manual-fallback" };
}

function keepBallsInsideLane(frameResult, corners) {
  frameResult.balls = (frameResult.balls ?? []).filter((ball) => {
    const [x1, y1, x2, y2] = ball.box;
    return pointInLane({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, corners);
  });
  frameResult.health.ballCount = frameResult.balls.length;
  return frameResult;
}

function cropCanvasToLane(source, corners) {
  if (!corners || corners.length !== 4 || corners.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return null;
  let sign = 0;
  for (let i = 0; i < corners.length; i += 1) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const c = corners[(i + 2) % corners.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-8 || (sign && Math.sign(cross) !== sign)) return null;
    sign = Math.sign(cross);
  }

  const xs = corners.map(({ x }) => x * source.width);
  const ys = corners.map(({ y }) => y * source.height);
  const padX = Math.max(2, (Math.max(...xs) - Math.min(...xs)) * 0.02);
  const padY = Math.max(2, (Math.max(...ys) - Math.min(...ys)) * 0.02);
  const left = Math.max(0, Math.floor(Math.min(...xs) - padX));
  const top = Math.max(0, Math.floor(Math.min(...ys) - padY));
  const right = Math.min(source.width, Math.ceil(Math.max(...xs) + padX));
  const bottom = Math.min(source.height, Math.ceil(Math.max(...ys) + padY));
  const width = right - left;
  const height = bottom - top;
  if (width < 2 || height < 2) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = "rgb(114, 114, 114)";
  context.fillRect(0, 0, width, height);
  context.beginPath();
  corners.forEach((corner, index) => {
    const x = corner.x * source.width - left;
    const y = corner.y * source.height - top;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.clip();
  context.drawImage(source, -left, -top);
  return { canvas, left, top, width, height, sourceWidth: source.width, sourceHeight: source.height, corners };
}

function mapCroppedBallResultToFrame(frameResult, crop, laneCorners = null) {
  if (!crop) return frameResult;
  frameResult.frameWidth = crop.sourceWidth;
  frameResult.frameHeight = crop.sourceHeight;
  frameResult.balls = frameResult.balls
    .map((ball) => {
      const [x1, y1, x2, y2] = ball.box;
      return {
        ...ball,
        box: [
          (crop.left + x1 * crop.width) / crop.sourceWidth,
          (crop.top + y1 * crop.height) / crop.sourceHeight,
          (crop.left + x2 * crop.width) / crop.sourceWidth,
          (crop.top + y2 * crop.height) / crop.sourceHeight,
        ],
      };
    })
    .filter((ball) => {
      const filterLane = laneCorners ?? crop.corners;
      if (!filterLane) return true;
      const [x1, y1, x2, y2] = ball.box;
      return pointInLane({ x: (x1 + x2) / 2, y: y2 }, filterLane);
    });
  frameResult.health.ballCount = frameResult.balls.length;
  return frameResult;
}

function cropCanvasToBallRegion(source, ballBox, expansion = 3.5) {
  if (!ballBox || ballBox.length !== 4) return null;
  const [x1, y1, x2, y2] = ballBox;
  const centerX = (x1 + x2) / 2;
  const centerY = (y1 + y2) / 2;
  const halfWidth = Math.max((x2 - x1) * expansion, 0.045);
  const halfHeight = Math.max((y2 - y1) * expansion, 0.045);
  const left = Math.max(0, Math.floor((centerX - halfWidth) * source.width));
  const top = Math.max(0, Math.floor((centerY - halfHeight) * source.height));
  const right = Math.min(source.width, Math.ceil((centerX + halfWidth) * source.width));
  const bottom = Math.min(source.height, Math.ceil((centerY + halfHeight) * source.height));
  const width = right - left;
  const height = bottom - top;
  if (width < 2 || height < 2) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, left, top, width, height, 0, 0, width, height);
  return { canvas, left, top, width, height, sourceWidth: source.width, sourceHeight: source.height };
}

async function canvasFromVideoFrame(item) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error(`Could not reload sampled frame ${item.label}.`));
    image.src = item.imageUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = item.width;
  canvas.height = item.height;
  canvas.getContext("2d").drawImage(image, 0, 0, item.width, item.height);
  return canvas;
}

async function reprocessBallsInsideCorrectedLane() {
  if (!sharedLaneOverride || !videoFrames.length) return;
  const ballHistory = [];
  const maxPredictionSamples = Math.max(4, activeInferenceStride - 1);
  const inferenceFrames = videoFrames.filter((frame) => frame.inferenceRan && !frame.error);
  let completed = 0;
  let activeLane = sharedLaneOverride.map(({ x, y }) => ({ x, y }));
  const motionAnchorCanvas = await canvasFromVideoFrame(videoFrames[0]);
  let motionPlane = cameraMotionPlane(motionAnchorCanvas);
  for (let index = 0; index < videoFrames.length; index += 1) {
    const frame = videoFrames[index];
    frame.result ??= { candidates: [], balls: [], health: { inferenceMs: 0, laneCount: 0, ballCount: 0 } };
    if (frame.inferenceRan && !frame.error) {
      frameProcessingStatus.textContent = `Checking camera movement and ball detections (${++completed} of ${inferenceFrames.length})…`;
      const sourceCanvas = await canvasFromVideoFrame(frame);
      const currentMotionPlane = cameraMotionPlane(sourceCanvas);
      const cameraMotion = estimateCameraMotion(motionPlane, currentMotionPlane);
      let inferenceCanvasSource = sourceCanvas;
      let crop = null;
      if (!cameraMotion.moved) {
        crop = cropCanvasToLane(sourceCanvas, activeLane);
        inferenceCanvasSource = crop?.canvas ?? sourceCanvas;
      }
      let result = await runFrameInference({
        detectLane: cameraMotion.moved,
        canvas: inferenceCanvasSource,
        width: inferenceCanvasSource.width,
        height: inferenceCanvasSource.height,
      });
      if (crop) result = mapCroppedBallResultToFrame(result, crop, activeLane);
      const matchedLane = cameraMotion.moved
        ? selectLaneOverlappingReference(result.candidates, activeLane)
        : null;
      if (matchedLane) {
        activeLane = matchedLane.corners.map(({ x, y }) => ({ x, y }));
        motionPlane = currentMotionPlane;
      }
      const selectedLane = matchedLane ?? manualLaneCandidate(activeLane);
      frame.corners = activeLane.map(({ x, y }) => ({ x, y }));
      frame.laneSource = matchedLane ? "inferred-overlap" : "manual-fallback";
      frame.laneOverride = true;
      frame.result = keepBallsInsideLane(result, activeLane);
      frame.result.candidates = [selectedLane];
      frame.result.balls = frame.result.balls.map((ball) => ({ ...ball, source: "detected" }));
      frame.cameraMotion = cameraMotion.moved
        ? { detected: true, dx: cameraMotion.dx, dy: cameraMotion.dy, improvement: cameraMotion.improvement }
        : { detected: false };
      if (cameraMotion.moved && !matchedLane) {
        frame.result.health.cameraMotionDetected = true;
        frame.result.health.laneUpdate = "kept previous lane; no overlapping candidate";
      }
      const observation = [...frame.result.balls].sort((a, b) => b.confidence - a.confidence)[0];
      if (observation) {
        ballHistory.push({ sampleIndex: index, timeSeconds: frame.timeSeconds, ball: observation });
        if (ballHistory.length > 2) ballHistory.shift();
      }
    } else {
      frame.corners = activeLane.map(({ x, y }) => ({ x, y }));
      frame.laneSource = "manual-fallback";
      frame.laneOverride = true;
      frame.result.candidates = [manualLaneCandidate(activeLane)];
      frame.cameraMotion = { detected: false, inferenceSkipped: true };
      const trackedBall = predictBall(ballHistory, index, frame.timeSeconds, maxPredictionSamples);
      frame.result.balls = trackedBall ? [trackedBall] : [];
      frame.tracked = Boolean(trackedBall);
      frame.result.health.trackingSource = trackedBall ? "constant-velocity estimate" : "no recent ball detection";
    }
    frame.result.health.ballCount = frame.result.balls.length;
    if (selectedVideoFrame === index) refreshSelectedFrameLane();
    renderFrameList();
  }
  const movedFrameCount = videoFrames.filter((frame) => frame.cameraMotion?.detected).length;
  console.info(`[ONNX demo] Ball detections were checked inside the lane; camera movement triggered lane re-detection on ${movedFrameCount} samples.`);
}

function chooseBallNearPrediction(balls, predictedBall) {
  if (!balls?.length) return null;
  if (!predictedBall) return [...balls].sort((a, b) => b.confidence - a.confidence)[0];
  const predictedX = (predictedBall.box[0] + predictedBall.box[2]) / 2;
  const predictedY = (predictedBall.box[1] + predictedBall.box[3]) / 2;
  const scale = Math.max(0.035, Math.hypot(predictedBall.box[2] - predictedBall.box[0], predictedBall.box[3] - predictedBall.box[1]));
  return [...balls].sort((a, b) => {
    const score = (ball) => {
      const x = (ball.box[0] + ball.box[2]) / 2;
      const y = (ball.box[1] + ball.box[3]) / 2;
      return ball.confidence - Math.hypot(x - predictedX, y - predictedY) / scale * 0.25;
    };
    return score(b) - score(a);
  })[0];
}

async function trackFromStartingBallBox() {
  if (!startingBallSeed || videoProcessingInProgress) return;
  const seedIndex = startingBallSeed.frameIndex;
  const seedFrame = videoFrames[seedIndex];
  if (!seedFrame) return;
  let activeLane = seedFrame.corners?.map(({ x, y }) => ({ x, y }))
    ?? sharedLaneOverride?.map(({ x, y }) => ({ x, y }))
    ?? lockedLane?.corners?.map(({ x, y }) => ({ x, y }))
    ?? null;
  if (!activeLane) {
    ballSeedStatus.textContent = "Set or detect the lane first, then apply the starting ball box.";
    return;
  }

  const seedBox = [...startingBallSeed.box];
  const seedContact = { x: (seedBox[0] + seedBox[2]) / 2, y: seedBox[3] };
  if (!pointInLane(seedContact, activeLane)) {
    ballSeedStatus.textContent = "The box’s bottom edge must touch the selected lane. Adjust the box or lane, then try again.";
    return;
  }

  ballTrackingInProgress = true;
  invalidateGeneratedTrackingVideo();
  showcaseExportReady = false;
  updateBallSeedActions();
  const history = [];
  const maxPredictionSamples = Math.max(6, activeInferenceStride * 2);
  let motionPlane = null;
  let missedDetections = 0;
  let completed = 0;

  try {
    const seedCanvas = await canvasFromVideoFrame(seedFrame);
    motionPlane = cameraMotionPlane(seedCanvas);
    history.push({ sampleIndex: seedIndex, timeSeconds: seedFrame.timeSeconds, ball: { confidence: 1, box: seedBox, source: "manual" } });
    seedFrame.result.balls = [{ confidence: 1, box: seedBox, source: "manual" }];
    seedFrame.tracked = false;
    renderFrameList();
    if (selectedVideoFrame === seedIndex) drawCorners();

    for (let index = seedIndex + 1; index < videoFrames.length; index += 1) {
      const frame = videoFrames[index];
      const predicted = predictBall(history, index, frame.timeSeconds, maxPredictionSamples);
      if (!frame.inferenceRan || frame.error) {
        frame.result.balls = predicted && pointInLane({ x: (predicted.box[0] + predicted.box[2]) / 2, y: predicted.box[3] }, activeLane)
          ? [predicted]
          : [];
        frame.tracked = frame.result.balls.length > 0;
        frame.result.health.trackingSource = frame.tracked ? "seeded constant-velocity estimate" : "no recent ball detection";
      } else {
        completed += 1;
        frameProcessingStatus.textContent = `Following the ball from the starting box (${completed} inference frames)…`;
        const sourceCanvas = await canvasFromVideoFrame(frame);
        const currentMotionPlane = cameraMotionPlane(sourceCanvas);
        const cameraMotion = estimateCameraMotion(motionPlane, currentMotionPlane);
        const reacquireLane = Boolean(sharedLaneOverride) && cameraMotion.moved;
        let inferenceCanvasSource = sourceCanvas;
        let crop = null;
        if (!reacquireLane && predicted && missedDetections < 2) {
          crop = cropCanvasToBallRegion(sourceCanvas, predicted.box, 3.5 + missedDetections * 1.5);
          inferenceCanvasSource = crop?.canvas ?? sourceCanvas;
        } else if (activeLane) {
          crop = cropCanvasToLane(sourceCanvas, activeLane);
          inferenceCanvasSource = crop?.canvas ?? sourceCanvas;
        }

        let trackedResult = await runFrameInference({
          detectLane: reacquireLane,
          canvas: inferenceCanvasSource,
          width: inferenceCanvasSource.width,
          height: inferenceCanvasSource.height,
        });
        if (crop) trackedResult = mapCroppedBallResultToFrame(trackedResult, crop, activeLane);

        if (reacquireLane) {
          const matchedLane = selectLaneOverlappingReference(trackedResult.candidates, activeLane);
          if (matchedLane) {
            activeLane = matchedLane.corners.map(({ x, y }) => ({ x, y }));
            motionPlane = currentMotionPlane;
          }
          const selectedLane = matchedLane ?? manualLaneCandidate(activeLane);
          trackedResult.candidates = [selectedLane];
          frame.laneSource = matchedLane ? "inferred-overlap" : "manual-fallback";
          frame.laneOverride = true;
        }
        frame.cameraMotion = cameraMotion.moved
          ? { detected: true, dx: cameraMotion.dx, dy: cameraMotion.dy, improvement: cameraMotion.improvement }
          : { detected: false };
        frame.corners = activeLane.map(({ x, y }) => ({ x, y }));
        const retainedLaneCandidates = frame.result.candidates ?? [];
        const laneFiltered = keepBallsInsideLane(trackedResult, activeLane);
        if (!laneFiltered.candidates.length) {
          laneFiltered.candidates = retainedLaneCandidates.length
            ? retainedLaneCandidates
            : [manualLaneCandidate(activeLane)];
        }
        const detection = chooseBallNearPrediction(laneFiltered.balls, predicted);
        if (detection) {
          const observed = { ...detection, source: "detected" };
          frame.result = laneFiltered;
          frame.result.balls = [observed];
          history.push({ sampleIndex: index, timeSeconds: frame.timeSeconds, ball: observed });
          if (history.length > 2) history.shift();
          missedDetections = 0;
          frame.tracked = false;
        } else {
          missedDetections += 1;
          frame.result = laneFiltered;
          frame.result.balls = predicted && pointInLane({ x: (predicted.box[0] + predicted.box[2]) / 2, y: predicted.box[3] }, activeLane)
            ? [predicted]
            : [];
          frame.tracked = frame.result.balls.length > 0;
        }
        frame.result.health.trackingSource = detection ? "ONNX ball detection in predicted region" : "expanded-search prediction";
      }
      frame.result.health.ballCount = frame.result.balls.length;
      if (selectedVideoFrame === index) refreshSelectedFrameLane();
      renderFrameList();
    }
    ballTrackingApplied = true;
    ballSeedStatus.textContent = `Ball track applied from frame ${seedIndex + 1}.`;
    frameProcessingStatus.textContent = `Ball tracking completed from the user-set box across ${videoFrames.length - seedIndex} frames.`;
  } catch (error) {
    ballSeedStatus.textContent = `Tracking could not finish: ${error.message}`;
    frameProcessingStatus.textContent = `Ball tracking stopped: ${error.message}`;
  } finally {
    ballTrackingInProgress = false;
    updateBallSeedActions();
    if (selectedVideoFrame >= 0) drawCorners();
  }
}

function waitForVideoEvent(video, eventName) {
  return new Promise((resolve, reject) => {
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("The video could not be decoded on this device.")); };
    const cleanup = () => {
      video.removeEventListener(eventName, onReady);
      video.removeEventListener("error", onError);
    };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

async function renderTrackingVideoBlob() {
  if (!currentVideoUrl || !videoFrames.length) {
    throw new Error("Import a video and finish frame analysis before generating a tracking preview.");
  }
  if (!HTMLCanvasElement.prototype.captureStream || typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot render a downloadable tracking video.");
  }
  if (sourceVideo.src !== currentVideoUrl) {
    sourceVideo.src = currentVideoUrl;
    sourceVideo.load();
  }
  if (sourceVideo.readyState < HTMLMediaElement.HAVE_METADATA) {
    await waitForVideoEvent(sourceVideo, "loadedmetadata");
  }
  if (!sourceVideo.videoWidth || !sourceVideo.videoHeight || !Number.isFinite(sourceVideo.duration)) {
    throw new Error("The imported video is not ready to render.");
  }
  sourceVideo.pause();
  if (sourceVideo.currentTime > 0.01) {
    sourceVideo.currentTime = 0;
    await waitForVideoEvent(sourceVideo, "seeked");
  }
  if (sourceVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    await waitForVideoEvent(sourceVideo, "loadeddata");
  }

  const frames = videoFrames.map((frame) => ({
    timeSeconds: frame.timeSeconds,
    corners: copyData(frame.corners),
    result: frame.result ? {
      candidates: copyData(frame.result.candidates ?? []),
      balls: copyData(frame.result.balls ?? []),
    } : null,
  }));
  const seed = startingBallSeed ? { frameIndex: startingBallSeed.frameIndex, box: [...startingBallSeed.box] } : null;
  const scale = Math.min(1, 1920 / sourceVideo.videoWidth, 1080 / sourceVideo.videoHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceVideo.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceVideo.videoHeight * scale));
  const context = canvas.getContext("2d");
  const stream = canvas.captureStream(30);
  const mimeType = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ]
    .find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser cannot encode the tracking preview as MP4 or WebM.");
  }

  const chunks = [];
  const renderRecorder = new MediaRecorder(stream, { mimeType });
  const recordingFinished = new Promise((resolve, reject) => {
    renderRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    renderRecorder.addEventListener("stop", resolve, { once: true });
    renderRecorder.addEventListener("error", () => reject(renderRecorder.error ?? new Error("Tracking video encoding failed.")), { once: true });
  });
  let animationFrame = 0;
  let isDrawing = true;
  const drawFrame = () => {
    if (!isDrawing) return;
    context.drawImage(sourceVideo, 0, 0, canvas.width, canvas.height);
    drawTrackingAnnotations(context, canvas.width, canvas.height, sourceVideo.currentTime, frames, seed);
    animationFrame = requestAnimationFrame(drawFrame);
  };

  try {
    renderRecorder.start(250);
    drawFrame();
    const playbackEnded = waitForVideoEvent(sourceVideo, "ended");
    await sourceVideo.play();
    await playbackEnded;
    isDrawing = false;
    cancelAnimationFrame(animationFrame);
    if (renderRecorder.state !== "inactive") renderRecorder.stop();
    await recordingFinished;
    return new Blob(chunks, { type: mimeType });
  } catch (error) {
    isDrawing = false;
    cancelAnimationFrame(animationFrame);
    if (renderRecorder.state !== "inactive") {
      renderRecorder.stop();
      await recordingFinished.catch(() => {});
    }
    throw error;
  } finally {
    sourceVideo.pause();
    stream.getTracks().forEach((track) => track.stop());
  }
}

generateTrackingVideoButton.addEventListener("click", async () => {
  trackingVideoGenerationInProgress = true;
  discardGeneratedTrackingVideo();
  trackingVideoStatus.textContent = "Rendering the annotated video. Keep this page open until it finishes.";
  generateTrackingVideoButton.textContent = "Generating Tracking Video…";
  updateTrackingVideoButton();
  try {
    const blob = await renderTrackingVideoBlob();
    generatedTrackingVideoUrl = URL.createObjectURL(blob);
    videoPreview.src = generatedTrackingVideoUrl;
    videoPreview.load();
    downloadTrackingVideo.href = generatedTrackingVideoUrl;
    downloadTrackingVideo.download = `revmetrix-tracking-preview.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
    downloadTrackingVideo.hidden = false;
    trackingPreviewPanel.hidden = false;
    trackingVideoStatus.textContent = "Tracking preview is ready below. The lane bounds and ball boxes are included in the video.";
  } catch (error) {
    trackingVideoStatus.textContent = error.message;
  } finally {
    trackingVideoGenerationInProgress = false;
    generateTrackingVideoButton.textContent = generatedTrackingVideoUrl ? "Regenerate Tracking Preview" : "Generate Tracking Preview";
    updateTrackingVideoButton();
  }
});

async function requestDetectedLaneChoice(options) {
  laneSelectionOptions.replaceChildren();
  laneSelectionPanel.hidden = false;
  frameProcessingStatus.textContent = `Choose which of the ${options.length} detected lanes to analyze.`;
  return new Promise(async (resolve) => {
    options.forEach(async (option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lane-choice";
      button.setAttribute("aria-label", `Select lane ${index + 1}`);
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const label = document.createElement("span");
      label.className = "lane-choice-label";
      label.textContent = `Lane ${index + 1}`;
      const support = document.createElement("small");
      support.className = "lane-choice-support";
      support.textContent = `Seen in ${option.supportCount} of ${option.probeCount} opening frames`;
      button.append(canvas, label, support);
      button.addEventListener("click", () => {
        laneSelectionPanel.hidden = true;
        laneSelectionOptions.replaceChildren();
        resolve(option);
      }, { once: true });
      laneSelectionOptions.append(button);

      try {
        const image = new Image();
        image.src = option.imageUrl;
        await image.decode();
        const context = canvas.getContext("2d");
        const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
        const imageWidth = image.width * scale;
        const imageHeight = image.height * scale;
        const imageX = (canvas.width - imageWidth) / 2;
        const imageY = (canvas.height - imageHeight) / 2;
        context.drawImage(image, imageX, imageY, imageWidth, imageHeight);
        context.beginPath();
        option.corners.forEach((point, pointIndex) => {
          const x = imageX + point.x * imageWidth;
          const y = imageY + point.y * imageHeight;
          if (pointIndex === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
        context.lineWidth = 3;
        context.strokeStyle = "#ff9b22";
        context.fillStyle = "rgba(255, 155, 34, .12)";
        context.fill();
        context.stroke();
      } catch {
        label.textContent = `Lane ${index + 1} preview unavailable`;
      }
    });
  });
}

async function detectVideoFrames(file) {
  videoProcessingInProgress = true;
  clearVideoFrames();
  laneCorners = null;
  result = null;
  previewLayers.forEach(({ preview }) => { preview.hidden = true; });
  correctButton.disabled = true;
  frameList.replaceChildren();
  frameProcessingStatus.hidden = false;
  frameProcessingStatus.textContent = "Opening video…";
  laneSelectionPanel.hidden = true;
  laneSelectionOptions.replaceChildren();
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const objectUrl = URL.createObjectURL(file);
  if (currentVideoUrl) URL.revokeObjectURL(currentVideoUrl);
  currentVideoUrl = objectUrl;
  sourceVideo.src = objectUrl;
  sourceVideo.load();
  updateTrackingVideoButton();
  video.src = objectUrl;
  await waitForVideoEvent(video, "loadedmetadata");
  if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("This video has no readable duration.");

  // Sample up to 12 fps, cap long clips at 60 frames, and adapt ONNX cadence
  // from measured device inference time. Once a lane is found, inference uses
  // only a masked crop of that lane.
  const maxSamples = 60;
  const samplesPerSecond = 12;
  let inferenceStride = 2;
  const laneSearchStride = 4;
  let maxPredictionSamples = 4;
  activeInferenceStride = inferenceStride;
  const ballHistory = [];
  const benchmarkInferenceMs = [];
  let successfulInferenceCount = 0;
  let adaptiveInferenceMs = null;
  let activeVideoLaneCorners = sharedLaneOverride?.map(({ x, y }) => ({ x, y }))
    ?? lockedLane?.corners?.map(({ x, y }) => ({ x, y }))
    ?? null;
  let activeVideoLaneSource = sharedLaneOverride ? "manual-fallback" : lockedLane ? "locked-detection" : null;
  let lastManualReference = sharedLaneOverride;
  const processingStartedAt = performance.now();
  const count = Math.min(maxSamples, Math.max(2, Math.ceil(video.duration * samplesPerSecond)));
  const start = Math.min(0.15, video.duration / 10);
  const end = Math.max(start, video.duration - Math.min(0.08, video.duration / 20));
  const times = Array.from({ length: count }, (_, index) => count === 1 ? start : start + ((end - start) * index) / (count - 1));

  let laneChosenByUser = false;
  if (!sharedLaneOverride && canRunInference) {
    const laneOptions = [];
    const probeImageUrls = [];
    let chosenLane = null;
    const probeCount = Math.min(3, times.length);
    try {
      for (let index = 0; index < probeCount; index += 1) {
        const timeSeconds = times[index];
        frameProcessingStatus.textContent = `Checking lanes in opening sample ${index + 1} of ${probeCount}…`;
        if (Math.abs(video.currentTime - timeSeconds) > 0.01) {
          const seeked = waitForVideoEvent(video, "seeked");
          video.currentTime = timeSeconds;
          await seeked;
        }
        const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
        const sampleWidth = Math.max(1, Math.round(video.videoWidth * scale));
        const sampleHeight = Math.max(1, Math.round(video.videoHeight * scale));
        if (inferenceCanvas.width !== sampleWidth || inferenceCanvas.height !== sampleHeight) {
          inferenceCanvas.width = sampleWidth;
          inferenceCanvas.height = sampleHeight;
        }
        inferenceContext.drawImage(video, 0, 0, sampleWidth, sampleHeight);
        const imageUrl = URL.createObjectURL(await fileFromCanvas(inferenceCanvas));
        probeImageUrls.push(imageUrl);
        try {
          const probe = await runFrameInference({
            detectLane: true,
            canvas: inferenceCanvas,
            width: sampleWidth,
            height: sampleHeight,
          });
          for (const candidate of probe.candidates ?? []) {
            if (!candidate.corners?.length) continue;
            const match = laneOptions.find((option) => laneCandidatesMatch(option.matchingCorners ?? option.corners, candidate.corners));
            if (match) {
              const previousSupportCount = match.supportCount;
              if (!match.seenProbeIndexes.includes(index)) {
                match.supportCount += 1;
                match.seenProbeIndexes.push(index);
                match.matchingCorners = averageLaneCorners(
                  match.matchingCorners ?? match.corners,
                  candidate.corners,
                  previousSupportCount,
                  match.supportCount,
                );
              }
              if ((Number(candidate.confidence) || 0) > (Number(match.confidence) || 0)) {
                Object.assign(match, candidate, {
                  corners: copyData(candidate.corners),
                  imageUrl,
                  sourceIndex: index,
                });
              }
            } else {
              laneOptions.push({
                ...candidate,
                corners: copyData(candidate.corners),
                imageUrl,
                sourceIndex: index,
                supportCount: 1,
                probeCount,
                seenProbeIndexes: [index],
                matchingCorners: copyData(candidate.corners),
              });
            }
          }
        } catch (error) {
          console.warn(`[ONNX demo] Opening lane scan failed on sample ${index + 1}: ${error.message}`);
        }
      }

      laneOptions.sort((a, b) => b.supportCount - a.supportCount
        || (Number(b.confidence) || 0) - (Number(a.confidence) || 0));
      if (laneOptions.length === 1) {
        chosenLane = laneOptions[0];
      } else if (laneOptions.length > 1) {
        chosenLane = await requestDetectedLaneChoice(laneOptions);
        laneChosenByUser = true;
      }
    } finally {
      probeImageUrls.forEach((url) => URL.revokeObjectURL(url));
      laneSelectionPanel.hidden = true;
      laneSelectionOptions.replaceChildren();
    }

    if (chosenLane) {
      lockedLane = {
        confidence: chosenLane.confidence,
        geometrySource: chosenLane.geometrySource,
        corners: copyData(chosenLane.corners),
      };
      activeVideoLaneCorners = lockedLane.corners.map(({ x, y }) => ({ x, y }));
      activeVideoLaneSource = "locked-detection";
      laneAnchorFrame = chosenLane.sourceIndex;
      frameProcessingStatus.textContent = laneOptions.length > 1
        ? "Lane selected. Processing the rest of the video…"
        : "One lane detected. Processing the rest of the video…";
    }
  }

  for (let index = 0; index < times.length; index += 1) {
    const timeSeconds = times[index];
    frameProcessingStatus.textContent = `Processing sample ${index + 1} of ${times.length}…`;
    if (Math.abs(video.currentTime - timeSeconds) > 0.01) {
      const seeked = waitForVideoEvent(video, "seeked");
      video.currentTime = timeSeconds;
      await seeked;
    }

    const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
    const sampleWidth = Math.max(1, Math.round(video.videoWidth * scale));
    const sampleHeight = Math.max(1, Math.round(video.videoHeight * scale));
    if (inferenceCanvas.width !== sampleWidth || inferenceCanvas.height !== sampleHeight) {
      inferenceCanvas.width = sampleWidth;
      inferenceCanvas.height = sampleHeight;
    }
    inferenceContext.drawImage(video, 0, 0, sampleWidth, sampleHeight);
    const blob = await fileFromCanvas(inferenceCanvas);
    const imageUrl = URL.createObjectURL(blob);
    const frameItem = {
      imageUrl,
      width: sampleWidth,
      height: sampleHeight,
      timeSeconds,
      label: `${timeSeconds.toFixed(2)} s`,
      result: { candidates: [], balls: [], health: { inferenceMs: 0, laneCount: 0, ballCount: 0 } },
      corners: activeVideoLaneCorners?.map(({ x, y }) => ({ x, y })) ?? null,
      correction: null,
      laneOverride: Boolean(sharedLaneOverride),
      laneSource: activeVideoLaneSource,
      processing: true,
    };
    videoFrames.push(frameItem);
    renderFrameList();
    if (sharedLaneOverride && sharedLaneOverride !== lastManualReference) {
      activeVideoLaneCorners = sharedLaneOverride.map(({ x, y }) => ({ x, y }));
      activeVideoLaneSource = "manual-fallback";
      lastManualReference = sharedLaneOverride;
    }
    const scheduledInference = forceLegacy60Benchmark || index % inferenceStride === 0;
    const laneReferenceForBall = activeVideoLaneCorners ?? sharedLaneOverride ?? lockedLane?.corners ?? null;
    const nearPinPrediction = predictBall(
      ballHistory,
      index,
      timeSeconds,
      Math.max(6, inferenceStride * 2),
    );
    const predictedPinProgress = progressTowardPins(nearPinPrediction?.box, laneReferenceForBall);
    const nearPinDeck = predictedPinProgress !== null && predictedPinProgress >= 0.72;
    // Use the normal adaptive cadence through most of the lane, then analyze
    // every sampled frame near impact where a missed detection matters most.
    const shouldInfer = scheduledInference || nearPinDeck;
    const shouldTrackMovingLane = Boolean(sharedLaneOverride);
    const shouldSearchLane = forceLegacy60Benchmark
      ? true
      : shouldTrackMovingLane
      ? scheduledInference
      : !lockedLane && index % laneSearchStride === 0;
    if (shouldInfer) {
      try {
        const inferenceStartedAt = performance.now();
        const laneForBall = sharedLaneOverride ?? lockedLane?.corners;
        // Keep the full frame available when lane tracking is active. The
        // correction pass later uses background motion to decide when lane
        // inference is needed and crops ordinary ball-only runs to the lane.
        const pinDeckBallCrop = nearPinDeck && nearPinPrediction
          ? cropCanvasToBallRegion(inferenceCanvas, nearPinPrediction.box, 4.5)
          : null;
        const crop = pinDeckBallCrop
          ?? (laneForBall && !shouldTrackMovingLane && !forceLegacy60Benchmark ? cropCanvasToLane(inferenceCanvas, laneForBall) : null);
        const inferenceSource = crop?.canvas ?? inferenceCanvas;
        frameItem.result = await runFrameInference({
          detectLane: shouldSearchLane,
          canvas: inferenceSource,
          width: inferenceSource.width,
          height: inferenceSource.height,
        });
        if (crop) frameItem.result = mapCroppedBallResultToFrame(frameItem.result, crop);
        if (nearPinDeck) frameItem.result.health.ballSearchRegion = "near-pin predicted box";
        if (shouldTrackMovingLane) {
          const matchedLane = selectLaneOverlappingReference(frameItem.result.candidates, sharedLaneOverride);
          const selectedLane = matchedLane ?? manualLaneCandidate(sharedLaneOverride);
          activeVideoLaneCorners = selectedLane.corners.map(({ x, y }) => ({ x, y }));
          activeVideoLaneSource = matchedLane ? "inferred-overlap" : "manual-fallback";
          frameItem.corners = activeVideoLaneCorners.map(({ x, y }) => ({ x, y }));
          frameItem.laneSource = activeVideoLaneSource;
          frameItem.laneOverride = true;
          frameItem.result.candidates = [selectedLane];
          frameItem.result = keepBallsInsideLane(frameItem.result, activeVideoLaneCorners);
        }
        frameItem.result.balls = frameItem.result.balls.map((ball) => ({ ...ball, source: "detected" }));
        frameItem.inferenceRan = true;
        successfulInferenceCount += 1;
        const reportedInferenceMs = Number(frameItem.result.health?.inferenceMs);
        const observedInferenceMs = reportedInferenceMs > 0
          ? reportedInferenceMs
          : performance.now() - inferenceStartedAt;
        if (successfulInferenceCount > 1 && Number.isFinite(observedInferenceMs) && observedInferenceMs > 0) {
          benchmarkInferenceMs.push(observedInferenceMs);
        }
        if (!forceLegacy60Benchmark && successfulInferenceCount === 3 && benchmarkInferenceMs.length) {
          adaptiveInferenceMs = median(benchmarkInferenceMs);
          inferenceStride = chooseInferenceStride(benchmarkInferenceMs, times.length, video.duration);
          activeInferenceStride = inferenceStride;
          maxPredictionSamples = Math.max(4, inferenceStride - 1);
        }
        if (!lockedLane && !sharedLaneOverride && frameItem.result.candidates.length) {
          const bestLane = [...frameItem.result.candidates].sort((a, b) => b.confidence - a.confidence)[0];
          lockedLane = { ...bestLane, corners: bestLane.corners.map(({ x, y }) => ({ x, y })) };
          laneAnchorFrame = index;
          videoFrames.forEach((frame) => { frame.result.candidates = [lockedLane]; });
          frameItem.result.candidates = [lockedLane];
          refreshSelectedFrameLane();
        }
      } catch (error) {
        frameItem.error = error.message;
      }
    }

    frameItem.result ??= { candidates: [], balls: [], health: { inferenceMs: 0, laneCount: 0, ballCount: 0 } };
    if (!frameItem.inferenceRan) {
      const trackedBall = predictBall(ballHistory, index, timeSeconds, maxPredictionSamples);
      frameItem.result.balls = trackedBall ? [trackedBall] : [];
      frameItem.tracked = Boolean(trackedBall);
      frameItem.result.health.trackingSource = trackedBall ? "constant-velocity estimate" : "no recent ball detection";
    } else {
      const observation = [...frameItem.result.balls].sort((a, b) => b.confidence - a.confidence)[0];
      if (observation) {
        ballHistory.push({ sampleIndex: index, timeSeconds, ball: observation });
        if (ballHistory.length > 2) ballHistory.shift();
      }
    }
    if (sharedLaneOverride && !shouldInfer) {
      lockedLane = { ...(lockedLane ?? { confidence: 1, geometrySource: "manual" }), corners: sharedLaneOverride };
      frameItem.corners = activeVideoLaneCorners?.map(({ x, y }) => ({ x, y }))
        ?? sharedLaneOverride.map(({ x, y }) => ({ x, y }));
      frameItem.laneSource = activeVideoLaneSource ?? "manual-fallback";
      frameItem.laneOverride = true;
    }
    if (lockedLane && !sharedLaneOverride) {
      frameItem.result.candidates = [lockedLane];
      frameItem.corners ??= lockedLane.corners.map(({ x, y }) => ({ x, y }));
      frameItem.laneSource ??= "locked-detection";
      if (laneChosenByUser) keepBallsInsideLane(frameItem.result, lockedLane.corners);
    }
    frameItem.result.health.laneCount = frameItem.result.candidates.length;
    frameItem.result.health.ballCount = frameItem.result.balls.length;
    frameItem.processing = false;
    frameItem.originalBaseline = snapshotFrameBaseline(frameItem);
    if (!lockedLaneBaseline && lockedLane) lockedLaneBaseline = copyData(lockedLane);
    if (selectedVideoFrame === index) refreshSelectedFrameLane();
    renderFrameList();
  }

  videoProcessingInProgress = false;
  if (ballReprocessPending && sharedLaneOverride) {
    ballReprocessPending = false;
    await reprocessBallsInsideCorrectedLane();
  }

  renderFrameList();
  let bestLaneFrame = laneAnchorFrame;
  let bestLaneScore = -Infinity;
  if (bestLaneFrame < 0) {
    videoFrames.forEach((frame, index) => {
      const candidates = frame.result?.candidates ?? [];
      if (!candidates.length) return;
      const topConfidence = Math.max(...candidates.map((candidate) => Number(candidate.confidence) || 0));
      const score = topConfidence + Math.min(candidates.length, 5) * 0.001;
      if (score > bestLaneScore) {
        bestLaneScore = score;
        bestLaneFrame = index;
      }
    });
  }
  if (videoFrames.length && selectedVideoFrame < 0) showVideoFrame(bestLaneFrame >= 0 ? bestLaneFrame : 0);
  if (videoFrames.length) captureVideoBaseline();
  const successful = videoFrames.filter((frame) => !frame.error).length;
  const inferredCount = videoFrames.filter((frame) => frame.inferenceRan).length;
  const elapsedSeconds = (performance.now() - processingStartedAt) / 1000;
  const inferenceTimes = videoFrames
    .filter((frame) => frame.inferenceRan && Number.isFinite(Number(frame.result?.health?.inferenceMs)))
    .map((frame) => Number(frame.result.health.inferenceMs));
  const averageInferenceMs = inferenceTimes.length
    ? Math.round(inferenceTimes.reduce((sum, value) => sum + value, 0) / inferenceTimes.length)
    : null;
  const nearPinInferenceCount = videoFrames.filter((frame) => frame.result?.health?.ballSearchRegion === "near-pin predicted box").length;
  const timingSummary = `Processed ${videoFrames.length} samples (${inferredCount} ONNX runs) in ${elapsedSeconds.toFixed(1)} s` +
    (averageInferenceMs === null ? "." : `; average ONNX time ${averageInferenceMs} ms per run.`);
  const pinDeckSummary = nearPinInferenceCount
    ? ` ONNX checked every sampled frame near the pin deck (${nearPinInferenceCount} samples).`
    : " Near-pin dense detection did not activate because no recent ball track reached that area.";
  const cadenceSummary = forceLegacy60Benchmark
    ? " Legacy 60-frame baseline: full-frame ONNX ran on every sample."
    : adaptiveInferenceMs === null
      ? ` Using the default cadence of every ${inferenceStride} samples.`
      : ` Device-adaptive cadence: every ${inferenceStride} samples after a ${Math.round(adaptiveInferenceMs)} ms median benchmark.`;
  const diagnostics = bestLaneFrame >= 0
    ? `${timingSummary}${cadenceSummary}${pinDeckSummary} The lane is locked from frame ${bestLaneFrame + 1}; positions between detections are estimates.`
    : `${timingSummary}${cadenceSummary}${pinDeckSummary} No lane was detected; set the lane corners manually if needed.`;
  if (!canRunInference) {
    console.warn("[ONNX demo] Video is ready, but local ONNX frame detection is unavailable.");
  } else {
    console.info(`[ONNX demo] ${diagnostics}`);
  }
}

function predictBall(history, sampleIndex, timeSeconds, maxGap) {
  const latest = history.at(-1);
  if (!latest) return null;
  const gap = sampleIndex - latest.sampleIndex;
  if (gap <= 0 || gap > maxGap) return null;
  const [x1, y1, x2, y2] = latest.ball.box;
  let centerX = (x1 + x2) / 2;
  let centerY = (y1 + y2) / 2;
  const previous = history.length > 1 ? history[0] : null;
  if (previous && latest.timeSeconds > previous.timeSeconds) {
    const [px1, py1, px2, py2] = previous.ball.box;
    const previousX = (px1 + px2) / 2;
    const previousY = (py1 + py2) / 2;
    const elapsed = timeSeconds - latest.timeSeconds;
    const observedDuration = latest.timeSeconds - previous.timeSeconds;
    centerX += ((centerX - previousX) / observedDuration) * elapsed;
    centerY += ((centerY - previousY) / observedDuration) * elapsed;
  }
  const halfWidth = (x2 - x1) / 2;
  const halfHeight = (y2 - y1) / 2;
  const box = [centerX - halfWidth, centerY - halfHeight, centerX + halfWidth, centerY + halfHeight];
  if (box.some((coordinate) => coordinate < 0 || coordinate > 1)) return null;
  return {
    source: "predicted",
    confidence: Math.max(0.05, latest.ball.confidence * Math.pow(0.82, gap)),
    box,
  };
}

async function uploadVideo(file) {
  // This demo analyzes frames in the browser and only submits reviewed frame
  // results. The original clip does not need to be uploaded to cloud storage.
  const videoKey = `local-${Date.now()}-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
  uploadResult.textContent = JSON.stringify({ file: file.name, videoKey, storage: "local-only" }, null, 2);
  uploadStatus.textContent = "The clip stays on this device. Sampled frames are being analyzed locally.";
  return videoKey;
}

async function submitFrameResults(videoKey) {
  if (!ciclopesApiBaseUrl) throw new Error("Ciclopes API URL is not configured.");
  return submitFrameResultsToCiclopes({ apiBaseUrl: ciclopesApiBaseUrl, videoKey, frames: videoFrames, fps: 30 });
}

async function processVideo(file) {
  if (!file.type.startsWith("video/")) {
    uploadStatus.textContent = "Choose a video file.";
    return;
  }
  videoName.textContent = file.name;
  frameReviewPanel.hidden = false;
  laneCorrectionPanel.hidden = true;
  videoFrameReview.hidden = true;
  analyzePanel.hidden = true;
  uploadedVideoKey = null;
  sendCiclopesAnalysisButton.disabled = true;
  analysisResult.hidden = true;
  showcaseExportReady = false;
  analysisSummary.replaceChildren();
  uploadResult.textContent = "";
  videoInput.disabled = true;
  recordStartButton.hidden = false;
  recordStopButton.hidden = true;
  recordStartButton.disabled = true;
  recordStopButton.disabled = true;

  const uploadPromise = uploadVideo(file).catch((error) => {
    uploadStatus.textContent = `Upload failed: ${error.message}. Local frame detection will continue.`;
    return null;
  });
  try {
    await detectVideoFrames(file);
    const videoKey = await uploadPromise;
    if (videoFrames.length) analyzePanel.hidden = false;
    if (videoKey) {
      uploadedVideoKey = videoKey;
      uploadResult.textContent = JSON.stringify({ file: file.name, videoKey, sampledFrames: videoFrames.length }, null, 2);
      updateAnalyzeButton();
      if (ciclopesApiBaseUrl) {
        uploadStatus.textContent = "Frames detected locally. Review or correct the lane, then send the results to Ciclopes.";
      } else {
        uploadStatus.textContent = "Frames detected locally. Ciclopes analysis is unavailable until an API URL is configured by a developer.";
      }
    } else if (videoFrames.length) {
      uploadStatus.textContent = "Frames are ready locally, but the analysis session could not be prepared.";
    }
  } catch (error) {
    await uploadPromise;
    frameProcessingStatus.textContent = `Could not analyze this video: ${error.message}`;
  } finally {
    videoProcessingInProgress = false;
    updateFrameSteppers();
    if (selectedVideoFrame >= 0) {
      updateBallSeedActions();
    }
    if (ballReprocessPending && sharedLaneOverride) {
      ballReprocessPending = false;
      await reprocessBallsInsideCorrectedLane().catch((error) => {
        frameProcessingStatus.textContent = `Could not recheck balls in the corrected lane: ${error.message}`;
      });
    }
    videoInput.disabled = false;
    recordStartButton.disabled = false;
    recordStartButton.hidden = false;
    recordStopButton.hidden = true;
    updateTrackingVideoButton();
  }
}

sendCiclopesAnalysisButton.addEventListener("click", async () => {
  if (!uploadedVideoKey) return;
  sendCiclopesAnalysisButton.disabled = true;
  sendCiclopesAnalysisButton.textContent = "Ciclopes is analyzing frames…";
  uploadStatus.textContent = "Sending sampled detections and any lane correction to Ciclopes…";
  try {
    const analysis = await submitFrameResults(uploadedVideoKey);
    renderAnalysisSummary(analysis, videoFrames.filter((frame) => !frame.error && frame.result).length);
    uploadResult.textContent = JSON.stringify({
      videoKey: uploadedVideoKey,
      sampledFrames: videoFrames.length,
      ciclopesAnalysis: analysis,
    }, null, 2);
    analysisResult.hidden = false;
    showcaseExportReady = true;
    uploadStatus.textContent = `Ciclopes analyzed ${analysis.ball_points.length} ball positions from the submitted frames.`;
  } catch (error) {
    uploadStatus.textContent = `Ciclopes could not analyze these frames: ${error.message}`;
  } finally {
    sendCiclopesAnalysisButton.textContent = "Run Ciclopes Analysis";
    updateAnalyzeButton();
  }
});

frameStepperControls.forEach(({ previous, next }) => {
  previous.addEventListener("click", () => showVideoFrame(selectedVideoFrame - 1));
  next.addEventListener("click", () => showVideoFrame(selectedVideoFrame + 1));
});

laneResetButton.addEventListener("click", () => {
  if (videoFrameBaseline) {
    invalidateGeneratedTrackingVideo();
    sharedLaneOverride = null;
    lockedLane = copyData(lockedLaneBaseline);
    laneAnchorFrame = laneAnchorFrameBaseline;
    videoFrames.forEach((frame, index) => {
      const baseline = videoFrameBaseline[index];
      if (!baseline) return;
      frame.corners = copyData(baseline.corners);
      frame.laneSource = baseline.laneSource;
      frame.laneOverride = baseline.laneOverride;
      frame.correction = copyData(baseline.correction);
      frame.cameraMotion = copyData(baseline.cameraMotion);
      frame.result.candidates = copyData(baseline.candidates);
    });
    if (selectedVideoFrame >= 0) {
      const frame = videoFrames[selectedVideoFrame];
      result = frame.result;
      laneCorners = copyData(frame.corners ?? frame.result.candidates[0]?.corners ?? null);
      candidateSelect.replaceChildren();
      frame.result.candidates.forEach((candidate, index) => {
        candidateSelect.add(new Option(`Lane ${index + 1} (${candidate.confidence.toFixed(2)})`, String(index)));
      });
      candidateSelect.disabled = frame.result.candidates.length === 0;
      correctButton.disabled = !laneCorners;
      showFrameResult(result, { correction: frame.correction });
    }
  } else if (stillLaneBaseline) {
    result = { candidates: copyData(stillLaneBaseline.candidates), balls: [], health: {} };
    laneCorners = copyData(stillLaneBaseline.corners);
    candidateSelect.replaceChildren();
    result.candidates.forEach((candidate, index) => {
      candidateSelect.add(new Option(`Lane ${index + 1} (${candidate.confidence.toFixed(2)})`, String(index)));
    });
    candidateSelect.disabled = result.candidates.length === 0;
    correctButton.disabled = !laneCorners;
    showFrameResult(result);
  }
  drawCorners();
  renderFrameList();
  setStatus("Lane restored to the original detection.");
});

ballResetButton.addEventListener("click", () => {
  if (!videoFrameBaseline) return;
  invalidateGeneratedTrackingVideo();
  startingBallSeed = null;
  ballTrackingApplied = false;
  showcaseExportReady = false;
  ballSeedMode = false;
  ballDrawStart = null;
  ballBoxDraft = null;
  videoFrames.forEach((frame, index) => {
    const baseline = videoFrameBaseline[index];
    if (!baseline) return;
    frame.result.balls = copyData(baseline.balls);
    frame.tracked = baseline.tracked;
    frame.result.health ??= {};
    if (baseline.trackingSource === undefined) delete frame.result.health.trackingSource;
    else frame.result.health.trackingSource = baseline.trackingSource;
    frame.result.health.ballCount = frame.result.balls.length;
  });
  updateBallSeedActions();
  ballSeedStatus.textContent = "Ball tracking restored to the original detections.";
  if (selectedVideoFrame >= 0) {
    result = videoFrames[selectedVideoFrame].result;
    drawCorners();
  }
  renderFrameList();
});

ballSeedDrawButton.addEventListener("click", () => {
  if (selectedVideoFrame < 0 || videoProcessingInProgress) return;
  ballSeedMode = true;
  ballDrawStart = null;
  ballBoxDraft = null;
  ballSeedStatus.textContent = "Drag a tight box around the ball on this frame.";
  updateBallSeedActions();
  if (ballSeedMode) ballPreview.scrollIntoView({ block: "center", behavior: "smooth" });
  drawCorners();
});

ballSeedApplyButton.addEventListener("click", () => {
  if (ballSeedMode) {
    ballSeedMode = false;
    ballDrawStart = null;
    ballBoxDraft = null;
    ballSeedStatus.textContent = startingBallSeed
      ? "Box drawing stopped. Applying the starting box to track the shot…"
      : "Box drawing cancelled.";
    updateBallSeedActions();
    drawCorners();
  }
  if (startingBallSeed) trackFromStartingBallBox();
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  imageName.textContent = file.name;
  frameReviewPanel.hidden = true;
  laneCorrectionPanel.hidden = false;
  analyzePanel.hidden = true;
  analysisResult.hidden = true;
  selectedVideoFrame = -1;
  clearVideoFrames();
  try {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.src = objectUrl;
    await image.decode();
    resizeFrame(image.naturalWidth, image.naturalHeight);
    previewLayers.forEach(({ frameContext, preview }) => {
      frameContext.drawImage(image, 0, 0, frameDimensions.width, frameDimensions.height);
      preview.hidden = false;
    });
    URL.revokeObjectURL(objectUrl);
    laneCorners = null;
    result = null;
    stillLaneBaseline = { candidates: [], corners: null };
    laneResetButton.disabled = false;
    ballResetButton.disabled = true;
    candidateSelect.replaceChildren(new Option("No detected lane", ""));
    candidateSelect.disabled = true;
    correctButton.disabled = true;
    manualButton.disabled = !frameDimensions;
    drawCorners();
    resultOutput.textContent = "Image ready. Checking for the lane automatically…";
    technicalOutput.textContent = `${file.name} (${frameDimensions.width} × ${frameDimensions.height})`;
    pendingStillInference = true;
    if (canRunInference) await detectStillFrame();
    else setStatus("Image ready. ONNX is still loading; detection will start automatically when it is ready.");
  } catch (error) {
    setStatus(`Could not read image: ${error.message}`);
  }
});

videoInput.addEventListener("change", () => {
  const file = videoInput.files?.[0];
  if (file) processVideo(file);
});

recordStartButton.addEventListener("click", async () => {
  recordStartButton.disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      throw new Error("This device does not support in-app video recording in the current build.");
    }
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    cameraPreview.srcObject = cameraStream;
    cameraPreview.hidden = false;
    await cameraPreview.play();
    recordingChunks = [];
    const mimeType = ["video/mp4;codecs=avc1", "video/webm;codecs=vp8", "video/webm"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    recorder = mimeType ? new MediaRecorder(cameraStream, { mimeType }) : new MediaRecorder(cameraStream);
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) recordingChunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
      const type = recorder.mimeType || "video/webm";
      const extension = type.includes("mp4") ? "mp4" : "webm";
      const shot = new File([new Blob(recordingChunks, { type })], `revmetrix-shot-${Date.now()}.${extension}`, { type });
      cameraStream?.getTracks().forEach((track) => track.stop());
      cameraStream = null;
      cameraPreview.srcObject = null;
      cameraPreview.hidden = true;
      recordStartButton.hidden = false;
      recordStartButton.disabled = true;
      recordStopButton.hidden = true;
      recordStatus.textContent = "Recording saved. Uploading and analyzing sampled frames…";
      processVideo(shot).finally(() => { recordStatus.textContent = "Recording complete."; });
    }, { once: true });
    recorder.start(250);
    recordStartButton.hidden = true;
    recordStartButton.disabled = false;
    recordStopButton.hidden = false;
    recordStopButton.disabled = false;
    recordStatus.textContent = "Recording. Frame the lane, then stop recording to upload and analyze the shot.";
  } catch (error) {
    recordStatus.textContent = `Could not start camera: ${error.message}`;
    cameraStream?.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    recordStartButton.hidden = false;
    recordStartButton.disabled = false;
    recordStopButton.hidden = true;
  }
});

recordStopButton.addEventListener("click", () => {
  if (recorder?.state === "recording") {
    recordStopButton.disabled = true;
    recordStopButton.hidden = true;
    recordStartButton.hidden = false;
    recordStartButton.disabled = true;
    recordStatus.textContent = "Finishing recording…";
    recorder.stop();
  }
});

async function detectStillFrame() {
  if (!frameDimensions || !canRunInference) return;
  pendingStillInference = false;
  setStatus("Running ONNX Runtime on this device…");
  try {
    result = await runFrameInference();
    stillLaneBaseline = { candidates: copyData(result.candidates), corners: copyData(result.candidates[0]?.corners ?? null) };
    laneResetButton.disabled = false;
    candidateSelect.replaceChildren();
    result.candidates.forEach((candidate, index) => {
      const sourceLabel = candidate.geometrySource === "detection-box" ? ", rough box" : "";
      candidateSelect.add(new Option(`Lane ${index + 1} (${candidate.confidence.toFixed(2)}${sourceLabel})`, String(index)));
    });
    candidateSelect.disabled = result.candidates.length === 0;
    laneCorners = result.candidates[0]?.corners.map(({ x, y }) => ({ x, y })) ?? null;
    correctButton.disabled = !laneCorners;
    drawCorners();
    showFrameResult(result);
    setStatus(`Frame checked in ${result.health.inferenceMs} ms.`);
  } catch (error) {
    showFrameResult(null, { error });
    setStatus(`Inference failed: ${error.message}`);
  }
}

candidateSelect.addEventListener("change", () => {
  if (candidateSelect.value !== "") selectCandidate(Number(candidateSelect.value));
});

manualButton.addEventListener("click", () => {
  const manualCorners = [
    { x: 0.3, y: 0.25 },
    { x: 0.7, y: 0.25 },
    { x: 0.95, y: 0.98 },
    { x: 0.05, y: 0.98 },
  ];
  if (selectedVideoFrame >= 0) updateSharedLaneCorners(manualCorners);
  else laneCorners = manualCorners;
  correctButton.disabled = false;
  persistSelectedFrame();
  drawCorners();
  setStatus("Drag the four points to match the lane, then apply the correction.");
});

correctButton.addEventListener("click", async () => {
  if (!laneCorners || !frameDimensions) return;
  correctButton.disabled = true;
  try {
    const correction = useAndroidPlugin
      ? await CiclopesLaneAnalysis.applyLaneCorrection({
        corners: laneCorners,
        coordinateSpace: "normalized_frame",
        frameWidth: frameDimensions.width,
        frameHeight: frameDimensions.height,
      })
      : applyWebLaneCorrection(laneCorners, frameDimensions.width, frameDimensions.height);
    if (selectedVideoFrame >= 0) {
      updateSharedLaneCorners(laneCorners);
      showcaseExportReady = false;
      videoFrames[selectedVideoFrame].correction = correction;
      videoFrames[selectedVideoFrame].corners = laneCorners.map(({ x, y }) => ({ x, y }));
      videoFrames[selectedVideoFrame].laneOverride = true;
      if (videoProcessingInProgress) ballReprocessPending = true;
      else {
        await reprocessBallsInsideCorrectedLane();
        if (startingBallSeed) await trackFromStartingBallBox();
      }
    }
    showFrameResult(result, { correction });
    setStatus(selectedVideoFrame >= 0
      ? "Lane outline applied to the clip; ball detections were checked inside it."
      : "Lane outline adjusted.");
  } catch (error) {
    setStatus(`Correction rejected: ${error.message}`);
  } finally {
    correctButton.disabled = !laneCorners;
  }
});

async function initialize() {
  try {
    useAndroidPlugin = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
    if (useAndroidPlugin) {
      const availability = await CiclopesLaneAnalysis.isAvailable();
      canRunInference = availability.available;
      setStatus(availability.available ? "ONNX model is ready on this Android device." : `Model unavailable: ${availability.reason ?? "unknown reason"}`);
      technicalOutput.textContent = "Android ONNX Runtime native plugin.";
    } else {
      setStatus("Loading ONNX model for browser inference…");
      await initializeWebInference();
      canRunInference = true;
      setStatus("ONNX model is ready. Browser inference uses WebAssembly on this device.");
      technicalOutput.textContent = "ONNX Runtime Web with the WebAssembly CPU provider.";
    }
    manualButton.disabled = !frameDimensions;
    if (pendingStillInference) await detectStillFrame();
  } catch (error) {
    canRunInference = false;
    manualButton.disabled = true;
    pendingStillInference = false;
    setStatus(`Could not initialize ONNX inference: ${error.message}`);
  }
}

initialize();
