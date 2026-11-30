import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

void main() {
  late Map<String, dynamic> message;

  setUpAll(() {
    final file = File('test/fixtures/wrist_motion_summary.json');
    message = jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
  });

  test('example wrist summary matches the BLE message contract', () {
    expect(message['type'], 'wristMotionSummary');
    expect(message['schemaVersion'], 1);
    expect(message['captureId'], isA<String>());
    expect(message['sessionId'], isA<String>());
    expect(message['timebase'], 'android_elapsed_realtime_nanos');
    expect(message['startedAtMonotonicNs'], isA<String>());
    expect(message['stoppedAtMonotonicNs'], isA<String>());

    for (final key in [
      'durationMs',
      'peakDynamicAccelerationMps2',
      'peakAngularVelocityRadPerSec',
      'integratedAngularSpeedRad',
    ]) {
      expect(message[key], isA<num>(), reason: '$key should be numeric');
    }

    for (final key in [
      'peakAccelerationVectorMps2',
      'peakAngularVelocityAxisRadPerSec',
      'integratedAngularDisplacementAxisRad',
    ]) {
      final vector = message[key] as List<dynamic>;
      expect(vector, hasLength(3), reason: '$key should contain x, y, z');
      expect(vector, everyElement(isA<num>()));
    }

    expect(message['truncated'], isA<bool>());
  });

  test('example values are usable for a phone-side summary preview', () {
    expect(message['durationMs'], greaterThan(0));
    expect(message['accelerometerSampleCount'], greaterThan(0));
    expect(message['gyroscopeSampleCount'], greaterThan(0));
    expect(message['peakDynamicAccelerationMps2'], greaterThanOrEqualTo(0));
    expect(message['peakAngularVelocityRadPerSec'], greaterThanOrEqualTo(0));
    expect(message['truncated'], isFalse);
  });
}
