# SAM 3D pose preview: frontend handoff

This branch has an isolated pose preview so the frontend can inspect the saved SAM 3D output without changing the existing Ciclopes page.

## Run the preview

From the repository root, run `npm run dev` and open `/pose-test.html` on the Vite server. Select **Play pose** after the sample and video are ready. The button starts both together; the pose frame is driven by the video playback time. Drag on the pose canvas to rotate the view.

## Files

- `pose-test.html`: standalone preview page.
- `public/sam3d-pose-shot1.mp4`: sample bowling video.
- `public/sam3d-pose-sample.json`: saved pose result for the sample clip.
- `js/sam3d_pose_demo.js`: pose parsing, canvas drawing, video synchronization, and playback control.
- `js/pose_test.js`: preview page bootstrap.
- `css/sam3d-pose-demo.css`: preview-only styling.

The JSON has `fps` and `skeleton_points`, an array of frames. Each frame contains joints with `{ joint_id, x, y, z }`. This is saved output, not live SAM inference.

## Instructions for the frontend Codex

1. Keep the existing Ciclopes upload and analysis flow as the source of the selected video. Do not add another video upload for the pose panel.
2. Treat this page as a visual reference and integration scaffold. Move or restyle the pose panel to fit the current Ciclopes page; avoid copying the preview page layout wholesale.
3. Refactor `sam3d_pose_demo.js` so the renderer can be initialized with the existing video element and a pose result object. Remove its hard-coded element IDs and static JSON fetch when integrating it into the main page.
4. Start the video and pose from the same current time. Drive pose frame selection from video time and the response `fps`, clamping the frame index to the available `skeleton_points`.
5. Use the existing Ciclopes API response shape: `fps` plus `skeleton_points`. The relevant endpoint is `POST /fourdbody/run` with `video_key`, `sd_key`, and optional `save_name`; the combined `/agg/run` response also includes a `fourdbody.skeleton_points` section.
6. Confirm the backend is actually enabled before wiring live inference. In this branch's current API code, `/fourdbody/run` returns HTTP 501 because Pose3D inference is disabled. The bundled JSON only supports the local preview until that backend path is enabled.
7. Keep the pose feature optional: if no pose data is returned, the normal Ciclopes video and analysis should still work.

The preview's Play button waits for both the pose sample and video to be ready, then synchronizes the skeleton to the video's playback clock. If video loading fails, it reports that synchronized playback cannot start rather than showing an out-of-sync animation.
