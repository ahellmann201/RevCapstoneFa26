package com.example.watch_app

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import kotlin.math.abs
import kotlin.math.sqrt

/** Captures one short, user-triggered wrist-motion window for a bowling delivery. */
class WristMotionCapture(context: Context) : SensorEventListener {
    private data class Reading(val timestampNs: Long, val x: Float, val y: Float, val z: Float)

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val gyroscope = sensorManager.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val sensorThread = HandlerThread("revmetrix-motion-sensors").apply { start() }
    private val sensorHandler = Handler(sensorThread.looper)
    private val lock = Any()
    private val accelerationReadings = mutableListOf<Reading>()
    private val gyroscopeReadings = mutableListOf<Reading>()

    @Volatile private var capturing = false
    private var captureId: String? = null
    private var startedAtNs = 0L
    private var truncated = false
    private var sensorFeedStoppedAtLimit = false

    fun capabilities(): Map<String, Any> = mapOf(
        "accelerometerAvailable" to (accelerometer != null),
        "gyroscopeAvailable" to (gyroscope != null),
        "monotonicClock" to "android_elapsed_realtime_nanos"
    )

    @Synchronized
    fun start(id: String): Map<String, Any> {
        check(!capturing) { "A wrist-motion capture is already active" }
        check(accelerometer != null && gyroscope != null) {
            "This watch must have both an accelerometer and a gyroscope"
        }

        synchronized(lock) {
            accelerationReadings.clear()
            gyroscopeReadings.clear()
            truncated = false
            sensorFeedStoppedAtLimit = false
            captureId = id
            startedAtNs = SystemClock.elapsedRealtimeNanos()
            capturing = true
        }

        val periodUs = 20_000 // Request about 50 readings per second per sensor.
        val accelRegistered = sensorManager.registerListener(
            this, accelerometer, periodUs, 0, sensorHandler
        )
        val gyroRegistered = sensorManager.registerListener(
            this, gyroscope, periodUs, 0, sensorHandler
        )
        if (!accelRegistered || !gyroRegistered) {
            sensorManager.unregisterListener(this)
            synchronized(lock) { capturing = false }
            error("The watch could not start both motion sensors")
        }

        return mapOf(
            "captureId" to id,
            "startedAtMonotonicNs" to startedAtNs.toString(),
            "samplePeriodUsRequested" to periodUs
        )
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (!capturing) return
        var reachedLimit = false
        synchronized(lock) {
            if (!capturing || sensorFeedStoppedAtLimit) return
            // Keep each delivery window bounded if the user forgets to stop it.
            if (event.timestamp - startedAtNs > MAX_CAPTURE_NS ||
                accelerationReadings.size + gyroscopeReadings.size >= MAX_READINGS
            ) {
                truncated = true
                sensorFeedStoppedAtLimit = true
                reachedLimit = true
            } else {
                val reading = Reading(event.timestamp, event.values[0], event.values[1], event.values[2])
                when (event.sensor.type) {
                    Sensor.TYPE_ACCELEROMETER -> accelerationReadings.add(reading)
                    Sensor.TYPE_GYROSCOPE -> gyroscopeReadings.add(reading)
                }
            }
        }
        if (reachedLimit) sensorManager.unregisterListener(this)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    @Synchronized
    fun stop(): Map<String, Any> {
        check(capturing) { "No wrist-motion capture is active" }
        capturing = false
        sensorManager.unregisterListener(this)
        val stoppedAtNs = SystemClock.elapsedRealtimeNanos()

        synchronized(lock) {
            val accelerationPeak = accelerationReadings.maxByOrNull { dynamicAcceleration(it) }
            val gyroscopePeak = gyroscopeReadings.maxByOrNull { magnitude(it) }
            val summary = mapOf(
                "captureId" to (captureId ?: ""),
                "startedAtMonotonicNs" to startedAtNs.toString(),
                "stoppedAtMonotonicNs" to stoppedAtNs.toString(),
                "durationMs" to ((stoppedAtNs - startedAtNs) / 1_000_000.0),
                "accelerometerSampleCount" to accelerationReadings.size,
                "gyroscopeSampleCount" to gyroscopeReadings.size,
                "peakDynamicAccelerationMps2" to (accelerationPeak?.let { dynamicAcceleration(it) } ?: 0.0),
                "peakAccelerationVectorMps2" to (accelerationPeak?.let {
                    listOf(it.x.toDouble(), it.y.toDouble(), it.z.toDouble())
                } ?: listOf(0.0, 0.0, 0.0)),
                "peakDynamicAccelerationAtMonotonicNs" to (accelerationPeak?.timestampNs?.toString() ?: ""),
                "peakAngularVelocityRadPerSec" to (gyroscopePeak?.let { magnitude(it) } ?: 0.0),
                "peakAngularVelocityAxisRadPerSec" to (gyroscopePeak?.let {
                    listOf(it.x.toDouble(), it.y.toDouble(), it.z.toDouble())
                } ?: listOf(0.0, 0.0, 0.0)),
                "peakAngularVelocityAtMonotonicNs" to (gyroscopePeak?.timestampNs?.toString() ?: ""),
                "integratedAngularSpeedRad" to integratedAngularSpeed(gyroscopeReadings),
                "truncated" to truncated,
                "timebase" to "android_elapsed_realtime_nanos"
            )
            return summary + integratedGyroscopeAxes(gyroscopeReadings)
        }
    }

    fun release() {
        capturing = false
        sensorManager.unregisterListener(this)
        sensorThread.quitSafely()
    }

    private fun dynamicAcceleration(reading: Reading): Double = abs(magnitude(reading) - GRAVITY_MPS2)

    private fun magnitude(reading: Reading): Double = sqrt(
        reading.x.toDouble() * reading.x +
            reading.y.toDouble() * reading.y +
            reading.z.toDouble() * reading.z
    )

    private fun integratedAngularSpeed(readings: List<Reading>): Double {
        if (readings.size < 2) return 0.0
        var total = 0.0
        for (index in 1 until readings.size) {
            val previous = readings[index - 1]
            val current = readings[index]
            val deltaSeconds = (current.timestampNs - previous.timestampNs) / 1_000_000_000.0
            if (deltaSeconds > 0.0 && deltaSeconds < 0.25) {
                total += (magnitude(previous) + magnitude(current)) * 0.5 * deltaSeconds
            }
        }
        return total
    }

    private fun integratedGyroscopeAxes(readings: List<Reading>): Map<String, Any> {
        val totals = doubleArrayOf(0.0, 0.0, 0.0)
        for (index in 1 until readings.size) {
            val previous = readings[index - 1]
            val current = readings[index]
            val deltaSeconds = (current.timestampNs - previous.timestampNs) / 1_000_000_000.0
            if (deltaSeconds > 0.0 && deltaSeconds < 0.25) {
                totals[0] += (previous.x + current.x) * 0.5 * deltaSeconds
                totals[1] += (previous.y + current.y) * 0.5 * deltaSeconds
                totals[2] += (previous.z + current.z) * 0.5 * deltaSeconds
            }
        }
        return mapOf(
            "integratedAngularDisplacementAxisRad" to totals.toList()
        )
    }

    companion object {
        private const val GRAVITY_MPS2 = 9.80665
        private const val MAX_CAPTURE_NS = 30_000_000_000L
        private const val MAX_READINGS = 4_000
    }
}
