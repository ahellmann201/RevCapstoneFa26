const canvas = document.getElementById("pose-stage");
const context = canvas.getContext("2d");
const frameSlider = document.getElementById("pose-frame");
const frameLabel = document.getElementById("pose-frame-label");
const frameCountLabel = document.getElementById("pose-frame-count");
const timeLabel = document.getElementById("pose-time");
const status = document.getElementById("pose-status");
const playButton = document.getElementById("pose-play");
const fileInput = document.getElementById("pose-json-file");
const fileName = document.getElementById("pose-file-name");
const resetViewButton = document.getElementById("pose-reset-view");
const video = document.getElementById("pose-video");
const videoInput = document.getElementById("pose-video-file");
const videoName = document.getElementById("pose-video-name");

const BONDS = [
  { a: 69, b: 0, group: "core" },
  { a: 0, b: 1, group: "core" }, { a: 0, b: 2, group: "core" },
  { a: 1, b: 3, group: "core" }, { a: 2, b: 4, group: "core" },
  { a: 69, b: 5, group: "left" }, { a: 69, b: 6, group: "right" },
  { a: 5, b: 6, group: "core" }, { a: 5, b: 9, group: "left" },
  { a: 6, b: 10, group: "right" }, { a: 9, b: 10, group: "core" },
  { a: 5, b: 7, group: "left" }, { a: 7, b: 62, group: "left" },
  { a: 6, b: 8, group: "right" }, { a: 8, b: 41, group: "right" },
  { a: 9, b: 11, group: "left" }, { a: 11, b: 13, group: "left" },
  { a: 13, b: 15, group: "left" }, { a: 13, b: 16, group: "left" },
  { a: 13, b: 17, group: "left" },
  { a: 10, b: 12, group: "right" }, { a: 12, b: 14, group: "right" },
  { a: 14, b: 18, group: "right" }, { a: 14, b: 19, group: "right" },
  { a: 14, b: 20, group: "right" },
];

const COLORS = { core: "#f5f7f7", left: "#66b2ff", right: "#ff9a47" };
const state = {
  frames: [],
  fps: 30,
  frame: 0,
  playing: false,
  yaw: -0.32,
  pitch: 0.12,
  drag: null,
  lastTick: 0,
  frameAccumulator: 0,
  animationId: 0,
  videoObjectUrl: null,
};

function normalizeData(data) {
  const frames = data?.skeleton_points ?? data?.skeleton_frames;
  if (!Array.isArray(frames) || !frames.length) {
    throw new Error("This JSON has no skeleton_points or skeleton_frames array.");
  }
  const normalizedFrames = frames.map((frame) => {
    if (!Array.isArray(frame)) return [];
    return frame.map((point) => ({
      joint_id: Number(point.joint_id),
      x: Number(point.x),
      y: Number(point.y),
      z: Number(point.z),
    })).filter((point) => Number.isInteger(point.joint_id)
      && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z));
  });
  const validFrames = normalizedFrames.filter((frame) => frame.length >= 8);
  if (!validFrames.length) throw new Error("No frames contain enough valid 3D joints to draw.");
  return { frames: validFrames, fps: Math.max(1, Number(data.fps) || 30) };
}

function pointMap(frame) {
  return new Map(frame.map((point) => [point.joint_id, point]));
}

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(bounds.width * ratio));
  canvas.height = Math.max(1, Math.round(bounds.height * ratio));
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawFrame();
}

function rotate(point) {
  const cy = Math.cos(state.yaw);
  const sy = Math.sin(state.yaw);
  const cp = Math.cos(state.pitch);
  const sp = Math.sin(state.pitch);
  const x = point.x * cy - point.z * sy;
  const z = point.x * sy + point.z * cy;
  return { x, y: point.y * cp - z * sp, z: point.y * sp + z * cp };
}

function drawFrame() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  context.clearRect(0, 0, width, height);
  if (!state.frames.length) return;

  const points = pointMap(state.frames[state.frame]);
  const rotated = new Map([...points].map(([id, point]) => [id, rotate(point)]));
  const visible = [...rotated.values()];
  const minX = Math.min(...visible.map((point) => point.x));
  const maxX = Math.max(...visible.map((point) => point.x));
  const minY = Math.min(...visible.map((point) => point.y));
  const maxY = Math.max(...visible.map((point) => point.y));
  const spanX = Math.max(maxX - minX, 0.25);
  const spanY = Math.max(maxY - minY, 0.25);
  const scale = Math.min((width * 0.66) / spanX, (height * 0.72) / spanY);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const project = (point) => {
    const depthScale = 1 / (1 + Math.max(-0.25, point.z) * 0.16);
    return {
      x: width / 2 + (point.x - centerX) * scale * depthScale,
      y: height / 2 + (point.y - centerY) * scale * depthScale,
      depth: point.z,
    };
  };

  // Floor reference and a faint vertical center line give the figure context.
  const anklePoints = [rotated.get(13), rotated.get(14)].filter(Boolean).map(project);
  if (anklePoints.length) {
    const floorY = Math.max(...anklePoints.map((point) => point.y)) + 26;
    context.strokeStyle = "rgba(166, 189, 195, 0.24)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(width * 0.18, floorY);
    context.lineTo(width * 0.82, floorY);
    context.stroke();
  }

  for (const bond of BONDS) {
    const rawA = rotated.get(bond.a);
    const rawB = rotated.get(bond.b);
    if (!rawA || !rawB) continue;
    const a = project(rawA);
    const b = project(rawB);
    context.strokeStyle = COLORS[bond.group];
    context.globalAlpha = 0.9;
    context.lineWidth = bond.group === "core" ? 5 : 4;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
  }
  context.globalAlpha = 1;

  // Show major body landmarks; hand and face detail stays uncluttered.
  for (const id of [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 41, 62, 69]) {
    const raw = rotated.get(id);
    if (!raw) continue;
    const p = project(raw);
    const color = id === 41 || id === 62 ? COLORS[id === 41 ? "right" : "left"] : "#f5f7f7";
    context.fillStyle = color;
    context.beginPath();
    context.arc(p.x, p.y, id === 41 || id === 62 ? 5.5 : 3.5, 0, Math.PI * 2);
    context.fill();
  }

  const seconds = state.frame / state.fps;
  frameLabel.textContent = `Frame ${state.frame + 1} / ${state.frames.length}`;
  frameSlider.value = String(state.frame);
  timeLabel.textContent = `${seconds.toFixed(2)} s`;
}

function updatePlayButton() {
  playButton.textContent = state.playing ? "Pause" : "Play";
  playButton.setAttribute("aria-pressed", String(state.playing));
}

function tick(now) {
  if (!state.playing) return;
  if (video.readyState >= 1 && Number.isFinite(video.duration)) {
    state.frame = Math.max(0, Math.min(state.frames.length - 1, Math.floor(video.currentTime * state.fps)));
    drawFrame();
    state.animationId = requestAnimationFrame(tick);
    return;
  }
  if (!state.lastTick) state.lastTick = now;
  state.frameAccumulator += (now - state.lastTick) * state.fps / 1000;
  state.lastTick = now;
  if (state.frameAccumulator >= 1) {
    const steps = Math.floor(state.frameAccumulator);
    state.frameAccumulator -= steps;
    state.frame = (state.frame + steps) % state.frames.length;
    drawFrame();
  }
  state.animationId = requestAnimationFrame(tick);
}

function setData(data, label) {
  const normalized = normalizeData(data);
  state.frames = normalized.frames;
  state.fps = normalized.fps;
  state.frame = 0;
  state.frameAccumulator = 0;
  state.playing = false;
  state.lastTick = 0;
  cancelAnimationFrame(state.animationId);
  frameSlider.max = String(state.frames.length - 1);
  frameSlider.value = "0";
  frameCountLabel.textContent = `${state.frames.length} frames · ${state.fps.toFixed(1)} fps`;
  fileName.textContent = label;
  status.textContent = `Loaded ${state.frames.length} pose frames. Press Play or scrub to inspect the motion.`;
  updatePlayButton();
  drawFrame();
}

playButton.addEventListener("click", () => {
  if (!state.frames.length) return;
  if (video.readyState >= 1 && Number.isFinite(video.duration)) {
    if (video.paused) {
      if (video.currentTime >= video.duration - 0.03) video.currentTime = 0;
      video.play().catch((error) => {
        status.textContent = `Could not play the selected video: ${error.message}`;
      });
    } else video.pause();
    return;
  }
  state.playing = !state.playing;
  state.lastTick = 0;
  updatePlayButton();
  if (state.playing) state.animationId = requestAnimationFrame(tick);
  else cancelAnimationFrame(state.animationId);
});

frameSlider.addEventListener("input", () => {
  if (!video.paused) video.pause();
  state.playing = false;
  state.frame = Number(frameSlider.value);
  if (video.readyState >= 1 && Number.isFinite(video.duration)) {
    video.currentTime = Math.min(video.duration, state.frame / state.fps);
  }
  updatePlayButton();
  cancelAnimationFrame(state.animationId);
  drawFrame();
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    setData(JSON.parse(await file.text()), file.name);
  } catch (error) {
    status.textContent = `Could not load pose JSON: ${error.message}`;
  }
});

videoInput.addEventListener("change", () => {
  const file = videoInput.files?.[0];
  if (!file) return;
  video.pause();
  if (state.videoObjectUrl) URL.revokeObjectURL(state.videoObjectUrl);
  state.videoObjectUrl = URL.createObjectURL(file);
  video.src = state.videoObjectUrl;
  video.load();
  videoName.textContent = file.name;
  status.textContent = "Video loaded. The pose timeline follows the video playback time.";
});

video.addEventListener("play", () => {
  state.playing = true;
  state.lastTick = 0;
  updatePlayButton();
  cancelAnimationFrame(state.animationId);
  state.animationId = requestAnimationFrame(tick);
});
video.addEventListener("pause", () => {
  state.playing = false;
  cancelAnimationFrame(state.animationId);
  updatePlayButton();
});
video.addEventListener("timeupdate", () => {
  if (!state.frames.length || !Number.isFinite(video.currentTime)) return;
  state.frame = Math.max(0, Math.min(state.frames.length - 1, Math.floor(video.currentTime * state.fps)));
  drawFrame();
});
video.addEventListener("seeked", () => {
  if (!state.frames.length) return;
  state.frame = Math.max(0, Math.min(state.frames.length - 1, Math.floor(video.currentTime * state.fps)));
  drawFrame();
});
video.addEventListener("ended", () => {
  if (!state.frames.length) return;
  state.frame = Math.min(state.frames.length - 1, Math.floor(video.duration * state.fps));
  drawFrame();
});

resetViewButton.addEventListener("click", () => {
  state.yaw = -0.32;
  state.pitch = 0.12;
  drawFrame();
});

canvas.addEventListener("pointerdown", (event) => {
  state.drag = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener("pointermove", (event) => {
  if (!state.drag) return;
  state.yaw += (event.clientX - state.drag.x) * 0.009;
  state.pitch = Math.max(-1.2, Math.min(1.2, state.pitch + (event.clientY - state.drag.y) * 0.009));
  state.drag = { x: event.clientX, y: event.clientY };
  drawFrame();
});
canvas.addEventListener("pointerup", () => { state.drag = null; });
canvas.addEventListener("pointercancel", () => { state.drag = null; });
window.addEventListener("resize", resizeCanvas);

resizeCanvas();
fetch("/sam3d-pose-sample.json")
  .then((response) => {
    if (!response.ok) throw new Error(`Sample data request failed (${response.status}).`);
    return response.json();
  })
  .then((data) => setData(data, "Using included sample"))
  .catch((error) => {
    status.textContent = `Could not load the included pose sample: ${error.message}`;
  });
