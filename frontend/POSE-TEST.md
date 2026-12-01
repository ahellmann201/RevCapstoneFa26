# SAM 3D pose preview

This is an isolated preview for the frontend team. It does not change or hook into the existing Ciclopes page.

- Open `/pose-test.html` while the Vite frontend is running.
- `public/sam3d-pose-shot1.mp4` is the preview video.
- `public/sam3d-pose-sample.json` contains saved pose output for that clip.
- `js/sam3d_pose_demo.js` draws the 3D skeleton and syncs it to the preview video. `css/sam3d-pose-demo.css` styles the preview.

The data has an `fps` value and `skeleton_points`, an array of frames containing `{ joint_id, x, y, z }` joints. This is saved sample output, not live SAM inference. The current preview uses one Play/Pause control and has no separate upload controls. The frontend can move or restyle these pieces and connect the pose renderer to the existing Ciclopes video flow when ready.
