import { Capacitor } from "@capacitor/core";
import { Device } from "@capacitor/device";

const DEVICE_ID_KEY = "device_id";
let deviceIdPromise;

async function createDeviceId() {
    if (Capacitor.isNativePlatform()) {
        const platform = Capacitor.getPlatform();
        const device = await Device.getId();
        const deviceId = `capacitor:${platform}:${device.identifier}`;

        localStorage.setItem(DEVICE_ID_KEY, deviceId);
        return deviceId;
    }

    const storedDeviceId = localStorage.getItem(DEVICE_ID_KEY);
    if (storedDeviceId?.startsWith("browser:")) return storedDeviceId;

    const deviceId = `browser:${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
    return deviceId;
}

export function getDeviceId() {
    if (!deviceIdPromise) {
        deviceIdPromise = createDeviceId().catch((error) => {
            deviceIdPromise = null;
            throw error;
        });
    }

    return deviceIdPromise;
}
