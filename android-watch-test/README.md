# Android Watch Test

Standalone snapshot of the RevMetrix Wear OS Flutter app, including the optional
accelerometer and gyroscope capture work and a synthetic wrist-motion summary
fixture for phone-frontend development.

## Layout

- `flutter_prototype/` — Wear OS app source.
- `flutter_prototype/android/app/src/main/kotlin/com/example/watch_app/WristMotionCapture.kt`
  — timestamped on-watch accelerometer and gyroscope capture.
- `flutter_prototype/docs/wrist-motion-bridge.md` — BLE summary and clock-sync contract.
- `flutter_prototype/test/fixtures/wrist_motion_summary.json` — example BLE payload
  for developing the phone-side summary view without a watch.

The example values are synthetic and are not calibrated bowling measurements.

## Run the fixture test

From `flutter_prototype/`, run:

```sh
flutter test test/wrist_motion_fixture_test.dart
```

## Run on a Wear OS device or emulator

Open `flutter_prototype/` in Android Studio or run Flutter from that directory.
On a paired watch, the **Wrist data** switch on the shot recording screen enables
motion capture during the phone's video recording. The summary is sent to the
phone over the app's BLE connection when recording stops. The phone must
reassemble BLE chunks and perform the documented clock synchronization to align
motion timestamps with video timestamps.

The synthetic fixture can be used to build and preview the phone's display
before BLE reception is connected. It does not animate a simulated bowler.

## Source

This snapshot is based on [YCP-Rev-Metrix/Android-Smart-Watch](https://github.com/YCP-Rev-Metrix/Android-Smart-Watch)
and includes the local wrist-motion capture and fixture work for testing.
