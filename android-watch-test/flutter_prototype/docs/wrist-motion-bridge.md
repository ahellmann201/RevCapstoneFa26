# Optional wrist-motion capture and phone clock sync

## Behavior

The wrist-data switch on the existing per-shot video Record page controls this
optional feature. When enabled, the watch records one motion window as the
video Record control starts. It stops that window when recording stops or the
user leaves the Record page. Both the accelerometer and gyroscope must be
available; otherwise the phone video and scoring flow continue without wrist
data.

The watch reports a compact summary for each capture over its existing BLE
notification characteristic. It does not stream high-rate sensor samples in
this first version. The phone must reassemble the existing 20-byte BLE chunks
before decoding the JSON object.

## Summary message

The synthetic example at
[`test/fixtures/wrist_motion_summary.json`](../test/fixtures/wrist_motion_summary.json)
can be used by the phone frontend to build its summary view without connecting
to a watch. Its numbers are illustrative, not measured or calibrated bowling
data. Validate the fixture contract with `flutter test
test/wrist_motion_fixture_test.dart` from the `flutter_prototype` directory.

```json
{
  "type": "wristMotionSummary",
  "schemaVersion": 1,
  "captureId": "...",
  "sessionId": "...",
  "gameNumber": 1,
  "frameNumber": 1,
  "shotNumber": 1,
  "startedAtMonotonicNs": "...",
  "stoppedAtMonotonicNs": "...",
  "durationMs": 1234.5,
  "accelerometerSampleCount": 60,
  "gyroscopeSampleCount": 60,
  "peakDynamicAccelerationMps2": 0.0,
  "peakAccelerationVectorMps2": [0.0, 0.0, 0.0],
  "peakDynamicAccelerationAtMonotonicNs": "...",
  "peakAngularVelocityRadPerSec": 0.0,
  "peakAngularVelocityAxisRadPerSec": [0.0, 0.0, 0.0],
  "peakAngularVelocityAtMonotonicNs": "...",
  "integratedAngularSpeedRad": 0.0,
  "integratedAngularDisplacementAxisRad": [0.0, 0.0, 0.0],
  "truncated": false,
  "timebase": "android_elapsed_realtime_nanos"
}
```

Timestamp fields are strings to avoid loss of integer precision in JavaScript.
The requested sensor period is 20 ms, but actual sensor delivery rates are
device-dependent. Capture is bounded to 30 seconds and 4,000 sensor events.

## Clock synchronization

The phone may request repeated sync samples during a long video recording by
writing this command to the watch:

```json
{
  "cmd": "motionClockSync",
  "syncId": "unique-id",
  "phoneSentMonotonicNs": "phone elapsedRealtimeNanos at send"
}
```

The watch answers with `type: "motionClockSyncAck"`, echoing `syncId` and the
phone send timestamp, plus `watchReceivedMonotonicNs` and
`watchSentMonotonicNs`. The phone should record its own monotonic receive time
when the complete acknowledgement arrives. Let the four times be phone `t1`,
watch `t2`, watch `t3`, and phone `t4`. Estimate `phone - watch` clock offset as
`((t1 - t2) + (t4 - t3)) / 2`. Use the result to map capture peak timestamps
onto phone video frame timestamps. Repeat sync occasionally and use the
lowest-round-trip samples to reduce BLE scheduling noise.

Wall-clock time is deliberately not used for synchronization. Each device's
monotonic clock is stable for the duration of the recording, but the watch and
phone clock origins differ.

## Interpretation limits

The values are sensor features, not calibrated bowling measurements. Dynamic
acceleration subtracts standard gravity from acceleration magnitude; integrated
angular speed sums gyroscope magnitude over time. Watch placement and arm
orientation affect interpretation. Ball speed, release speed, and spin should
continue to come from video analysis unless separately validated.
