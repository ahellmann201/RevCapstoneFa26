const canvas = document.getElementById("pose-stage");
if (!canvas) throw new Error("SAM pose panel is missing its canvas.");
const context = canvas.getContext("2d");
const frameLabel = document.getElementById("pose-frame-label");
const status = document.getElementById("pose-status");
const playButton = document.getElementById("pose-play");
const video = document.getElementById("pose-video");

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
let videoReady = false;
const state = {
  frames: [],
  fps: 30,
  frame: 0,
  playing: false,
  yaw: -0.32,
  pitch: 0.12,
  drag: null,
  animationId: 0,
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

  frameLabel.textContent = `Frame ${state.frame + 1} / ${state.frames.length}`;
}

function updatePlayButton() {
  playButton.textContent = state.playing ? "Pause pose" : "Play pose";
  playButton.setAttribute("aria-pressed", String(state.playing));
}

function tick() {
  if (!state.playing) return;
  if (video.readyState >= 1 && Number.isFinite(video.duration)) {
    state.frame = Math.max(0, Math.min(state.frames.length - 1, Math.floor(video.currentTime * state.fps)));
    drawFrame();
    state.animationId = requestAnimationFrame(tick);
  }
}

function setData(data) {
  const normalized = normalizeData(data);
  state.frames = normalized.frames;
  state.fps = normalized.fps;
  state.frame = 0;
  state.playing = false;
  cancelAnimationFrame(state.animationId);
  status.textContent = `Pose sample ready (${state.frames.length} frames). Press Play pose to view it.`;
  playButton.disabled = !videoReady;
  updatePlayButton();
  drawFrame();
}

playButton.addEventListener("click", () => {
  if (!state.frames.length || video.readyState < 1) return;
  if (video.paused) {
    if (video.currentTime >= video.duration - 0.03) video.currentTime = 0;
    video.play().catch((error) => {
      status.textContent = `Could not play this shot: ${error.message}`;
    });
  } else video.pause();
});

video.addEventListener("loadedmetadata", () => {
  videoReady = true;
  playButton.disabled = !state.frames.length;
});

video.addEventListener("play", () => {
  state.playing = true;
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
  .then((data) => setData(data))
  .catch((error) => {
    status.textContent = `Could not load the included pose sample: ${error.message}`;
  });
