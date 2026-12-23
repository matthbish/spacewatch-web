import { type Pose, poseFrom } from './sky';

interface CompassEvent extends DeviceOrientationEvent { webkitCompassHeading?: number }
type AskFirst = { requestPermission?: (compassToo: boolean) => Promise<'granted' | 'denied'> };

/**
 * Asks to read motion, where browsers want asking: iPhones always, and newer Chrome, which sends
 * nothing until asked. A refusal isn't final, since some browsers refuse here and still report.
 */
export async function allowMotion(): Promise<boolean> {
  const source = typeof DeviceOrientationEvent === 'undefined' ? undefined : (DeviceOrientationEvent as unknown as AskFirst);
  if (!source?.requestPermission) return true;
  return (await source.requestPermission(true).catch(() => 'denied')) === 'granted';
}

/** Whether everything the camera view needs was already allowed, so it can start without a tap. */
export async function allowedBefore(): Promise<boolean> {
  try {
    const states = await Promise.all(['camera', 'accelerometer', 'magnetometer'].map((name) => navigator.permissions.query({ name: name as PermissionName })));
    return states.every((p) => p.state === 'granted');
  } catch {
    return false;
  }
}

const NO_COMPASS_MS = 4_000;
const screenAngle = () => screen.orientation?.angle ?? 0;

/**
 * Follows which way the phone points, by magnetic north. Android reports angles from north
 * directly. iPhones report them from wherever the phone happened to start, plus a separate compass
 * heading that's only dependable while the phone is fairly flat, so the difference is carried over.
 */
export function watchPose(onPose: (pose: Pose) => void, onMissing: () => void): () => void {
  let heard = false;
  let correction: number | null = null;
  const missing = setTimeout(() => { if (!heard) onMissing(); }, NO_COMPASS_MS);
  const report = (alpha: number, e: DeviceOrientationEvent) => {
    heard = true;
    onPose(poseFrom(alpha, e.beta!, e.gamma!, screenAngle()));
  };
  const absolute = (e: DeviceOrientationEvent) => { if (e.alpha !== null && e.beta !== null && e.gamma !== null) report(e.alpha, e); };
  const relative = (e: CompassEvent) => {
    if (e.webkitCompassHeading === undefined || e.webkitCompassHeading < 0 || e.alpha === null || e.beta === null) return;
    if (correction === null || Math.abs(e.beta) < 50) {
      const next = 360 - e.webkitCompassHeading - e.alpha;
      const change = correction === null ? 0 : ((((next - correction + 180) % 360) + 360) % 360) - 180;
      correction = correction === null ? next : correction + change * 0.1;
    }
    report(e.alpha + correction, e);
  };
  window.addEventListener('deviceorientationabsolute', absolute as EventListener);
  window.addEventListener('deviceorientation', relative as EventListener);
  return () => {
    clearTimeout(missing);
    window.removeEventListener('deviceorientationabsolute', absolute as EventListener);
    window.removeEventListener('deviceorientation', relative as EventListener);
  };
}
