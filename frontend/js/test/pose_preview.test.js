import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const points = Array.from({ length: 8 }, (_, joint_id) => ({ joint_id, x: joint_id / 10, y: joint_id / 8, z: 0 }));
let video;
beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = readFileSync("frontend/pose-test.html", "utf8");
    video = document.getElementById("pose-video");
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
        setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    });
    const canvas = document.getElementById("pose-stage");
    Object.defineProperty(canvas, "clientWidth", { value: 400 });
    Object.defineProperty(canvas, "clientHeight", { value: 400 });
    vi.spyOn(video, "pause").mockImplementation(() => {});
    vi.spyOn(video, "play").mockResolvedValue();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fps: 30, skeleton_points: [points, points, points] }) }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function ready() {
    await import("../sam3d_pose_demo.js");
    await vi.waitFor(() => expect(document.getElementById("pose-status").textContent).toContain("waiting"));
    video.dispatchEvent(new Event("canplay"));
}
it("loads the sample relative to the Pages subdirectory and waits for video readiness", async () => {
    await import("../sam3d_pose_demo.js");
    expect(fetch).toHaveBeenCalledWith("./sam3d-pose-sample.json");
    await vi.waitFor(() => expect(document.getElementById("pose-status").textContent).toContain("waiting"));
    expect(document.getElementById("pose-play").disabled).toBe(true);
    video.dispatchEvent(new Event("canplay"));
    document.getElementById("pose-play").click();
    await vi.waitFor(() => expect(video.play).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(document.getElementById("pose-play").getAttribute("aria-pressed")).toBe("true"));
    document.getElementById("pose-play").click();
    expect(document.getElementById("pose-play").getAttribute("aria-pressed")).toBe("false");
});
it("tracks the video playback time and clamps seeks to the last pose frame", async () => {
    await ready();
    video.currentTime = 0.04; video.dispatchEvent(new Event("seeked"));
    expect(document.getElementById("pose-frame-label").textContent).toBe("Frame 2 / 3");
    video.currentTime = 500; video.dispatchEvent(new Event("seeked"));
    expect(document.getElementById("pose-frame-label").textContent).toBe("Frame 3 / 3");
});
it("keeps playback disabled when the sample video fails", async () => {
    await ready(); video.dispatchEvent(new Event("error"));
    expect(document.getElementById("pose-play").disabled).toBe(true);
    expect(document.getElementById("pose-status").textContent).toContain("unavailable");
});
it("reports a missing sample rather than claiming live inference ran", async () => {
    fetch.mockResolvedValue({ ok: false, status: 404 });
    await import("../sam3d_pose_demo.js");
    await vi.waitFor(() => expect(document.getElementById("pose-status").textContent).toContain("404"));
    expect(document.getElementById("pose-play").disabled).toBe(true);
});

it("corrects a stale drawing-buffer size before rendering the pose", async () => {
    await ready();
    const canvas = document.getElementById("pose-stage");
    canvas.width = 100; canvas.height = 100;
    video.currentTime = 0.04; video.dispatchEvent(new Event("seeked"));
    const ratio = window.devicePixelRatio || 1;
    expect(canvas.width).toBe(400 * ratio);
    expect(canvas.height).toBe(400 * ratio);
});
