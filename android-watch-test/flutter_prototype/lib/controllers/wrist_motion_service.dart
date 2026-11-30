import 'package:flutter/services.dart';

/// Optional bridge to the Wear OS accelerometer and gyroscope capture code.
class WristMotionService {
  static const MethodChannel _channel = MethodChannel('ble_service_channel');

  Future<Map<String, dynamic>> capabilities() async {
    final result = await _channel.invokeMapMethod<String, dynamic>(
      'wristMotionCapabilities',
    );
    return result ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> startCapture({required String captureId}) async {
    final result = await _channel.invokeMapMethod<String, dynamic>(
      'wristMotionStartCapture',
      <String, dynamic>{'captureId': captureId},
    );
    return result ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> stopCapture() async {
    final result = await _channel.invokeMapMethod<String, dynamic>(
      'wristMotionStopCapture',
    );
    return result ?? <String, dynamic>{};
  }

  Future<String> monotonicNowNs() async {
    return await _channel.invokeMethod<String>('wristMotionClockNow') ?? '0';
  }
}
