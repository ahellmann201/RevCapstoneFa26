# watch_app

A new Flutter project.

## Optional wrist-motion capture

On Wear OS devices with an accelerometer and gyroscope, the **Wrist data**
switch on the per-shot Record page enables a motion summary alongside the
phone's video recording. The watch records timestamped sensor events locally,
then sends peak acceleration, peak angular velocity, and integrated rotation
over the existing BLE link when recording stops. If either sensor or the phone
connection is unavailable, scoring and phone video recording remain usable.

The phone and watch use separate monotonic clock origins. The phone must request
`motionClockSync` exchanges and timestamp acknowledgement receipt to align the
watch summary with video frames. See [the wrist-motion bridge contract](docs/wrist-motion-bridge.md)
for message formats and offset calculation.

## Getting Started

This project is a starting point for a Flutter application.

A few resources to get you started if this is your first Flutter project:

- [Lab: Write your first Flutter app](https://docs.flutter.dev/get-started/codelab)
- [Cookbook: Useful Flutter samples](https://docs.flutter.dev/cookbook)

For help getting started with Flutter development, view the
[online documentation](https://docs.flutter.dev/), which offers tutorials,
samples, guidance on mobile development, and a full API reference.
