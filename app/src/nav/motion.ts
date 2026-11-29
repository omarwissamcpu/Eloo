// Motion sensors (accelerometer + gyroscope through expo-sensors' DeviceMotion).
//  - watchTilt: how the phone is tilted, for the level on the Hiking & compass page.
//  - gyroCompass: a compass that turns smoothly with the gyroscope between magnetometer readings.
//  - bumpDetector: notices sharp up-down jolts (potholes, broken road) while driving.
// All of these work without Google services, so they also run on Huawei phones.
import { Platform } from 'react-native';
import { DeviceMotion, type DeviceMotionMeasurement } from 'expo-sensors';
import { watchCompass } from './location';

type Sub = { remove: () => void };

function listen(intervalMs: number, cb: (m: DeviceMotionMeasurement) => void): () => void {
  let sub: Sub | null = null;
  let stopped = false;
  DeviceMotion.isAvailableAsync()
    .then((ok) => {
      if (!ok || stopped) return;
      DeviceMotion.setUpdateInterval(intervalMs);
      sub = DeviceMotion.addListener(cb);
    })
    .catch(() => {});
  return () => {
    stopped = true;
    sub?.remove();
  };
}

const deg = (r: number) => (r * 180) / Math.PI;

/** Tilt in degrees: pitch (front/back, + = top edge up) and roll (left/right, + = right side down). */
export function watchTilt(onTilt: (t: { pitch: number; roll: number }) => void): () => void {
  let p = 0, r = 0, first = true;
  return listen(60, (m) => {
    if (!m.rotation) return;
    const np = deg(m.rotation.beta), nr = deg(m.rotation.gamma);
    if (first) { p = np; r = nr; first = false; }
    p += (np - p) * 0.3;
    r += (nr - r) * 0.3;
    onTilt({ pitch: p, roll: r });
  });
}

/**
 * Heading in degrees (0 = north). The gyroscope moves the needle instantly when you turn,
 * and the magnetometer slowly pulls it back to true north, so it is both smooth and right.
 * Calls onHeading(-1, 0) if the phone has no compass.
 */
export function gyroCompass(onHeading: (deg: number, accuracy: number) => void): () => void {
  let heading: number | null = null;
  let mag: number | null = null;
  let acc = 3;
  let lastT = 0;
  let flat = true;
  const emit = () => heading != null && onHeading(heading, acc);

  const stopMag = watchCompass((d, a) => {
    if (d < 0) { onHeading(-1, 0); return; }
    mag = d;
    acc = a;
    if (heading == null) heading = d;
    // Without a usable gyroscope (or with the phone held upright), follow the magnetometer directly.
    if (!flat || !lastT) {
      const diff = ((d - heading + 540) % 360) - 180;
      heading = (heading + diff * 0.35 + 360) % 360;
      emit();
    }
  });

  const stopGyro = listen(40, (m) => {
    const t = m.rotationRate?.timestamp ?? Date.now() / 1000;
    const tilt = m.rotation ? Math.max(Math.abs(deg(m.rotation.beta)), Math.abs(deg(m.rotation.gamma))) : 0;
    flat = tilt < 40;
    if (heading == null || !m.rotationRate) { lastT = t; return; }
    const dt = lastT ? Math.min(0.2, Math.max(0, t - lastT)) : 0;
    lastT = t;
    if (!flat) return;
    // Turn rate around the axis through the screen (deg/s). expo-sensors names it alpha on iOS and
    // gamma on Android. Turning left (counter-clockwise from above) is positive and lowers the heading.
    const yaw = Platform.OS === 'ios' ? m.rotationRate.alpha : m.rotationRate.gamma;
    heading = (heading - yaw * dt + 360) % 360;
    if (mag != null) {
      const diff = ((mag - heading + 540) % 360) - 180;
      heading = (heading + diff * 0.04 + 360) % 360;
    }
    emit();
  });

  return () => {
    stopMag();
    stopGyro();
  };
}

export type Bump = { lat: number; lng: number; strength: number; speed: number; heading: number; ts: number };

// Tuned to ignore normal road buzz, braking and turns: only short, strong vertical jolts count.
const BUMP_MIN = 5.5; // m/s² of vertical jolt (≈ 0.56 g)
const BUMP_MIN_SPEED = 15 / 3.6; // m/s
const HANDLING_RATE = 150; // deg/s: the phone is being picked up or moved, not a road bump
const COOLDOWN_MS = 2500;

/**
 * Watches for potholes while driving. getContext() returns the latest GPS fix (or null);
 * onBump is called with where it happened. Works best with the phone in a holder, but
 * also with the phone lying in the car.
 */
export function bumpDetector(
  getContext: () => { lat: number; lng: number; speed: number; heading: number; accuracy: number } | null,
  onBump: (b: Bump) => void,
): () => void {
  let baseline = 1;
  let lastBump = 0;
  let handledUntil = 0;
  return listen(40, (m) => {
    const a = m.acceleration, g = m.accelerationIncludingGravity;
    if (!a || !g) return;
    const now = Date.now();
    const rr = m.rotationRate;
    if (rr && Math.max(Math.abs(rr.alpha), Math.abs(rr.beta), Math.abs(rr.gamma)) > HANDLING_RATE) {
      handledUntil = now + 1500;
      return;
    }
    // Gravity direction = (with gravity) − (without gravity); the jolt along it is the vertical part.
    const gx = g.x - a.x, gy = g.y - a.y, gz = g.z - a.z;
    const gl = Math.hypot(gx, gy, gz) || 1;
    const vertical = Math.abs((a.x * gx + a.y * gy + a.z * gz) / gl);
    const jolt = vertical - baseline;
    baseline += (vertical - baseline) * 0.05; // slowly learns how rough the ride normally is
    if (now < handledUntil || now - lastBump < COOLDOWN_MS) return;
    if (jolt < BUMP_MIN) return;
    const ctx = getContext();
    if (!ctx || ctx.speed < BUMP_MIN_SPEED || ctx.accuracy > 25) return;
    lastBump = now;
    onBump({ lat: ctx.lat, lng: ctx.lng, strength: Math.round((vertical / 9.81) * 100) / 100, speed: ctx.speed, heading: ctx.heading, ts: now });
  });
}
