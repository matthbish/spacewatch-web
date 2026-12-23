/** Everything on the globe is in Earth radii, on axes fixed to the ground: x at 0°E, y at 90°E, z north. */
export type Vec3 = [number, number, number];
/** Column-major 4×4, as WebGL takes it. */
export type Mat4 = Float32Array;

export const RAD = Math.PI / 180;

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3) => scale(a, 1 / length(a));
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** To [-180, 180). */
export const wrapDegrees = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

export const fromLatLon = (lat: number, lon: number, radius = 1): Vec3 => [
  radius * Math.cos(lat * RAD) * Math.cos(lon * RAD),
  radius * Math.cos(lat * RAD) * Math.sin(lon * RAD),
  radius * Math.sin(lat * RAD),
];
export const toLatLon = (p: Vec3): [lat: number, lon: number] => [Math.asin(clamp(p[2] / length(p), -1, 1)) / RAD, Math.atan2(p[1], p[0]) / RAD];

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/** Turns inertial axes (fixed to the stars) into ground-fixed ones, given the Earth's rotation in radians. */
export function spin(angle: number): Mat4 {
  const [c, s] = [Math.cos(-angle), Math.sin(-angle)];
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}
export const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export interface Camera { lat: number; lon: number; distance: number }
export interface Projection { matrix: Mat4; eye: Vec3; width: number; height: number }

export const MIN_DISTANCE = 1.25;
export const MAX_DISTANCE = 16;
const HALF_VIEW = Math.tan(20 * RAD);
const NEAR = 0.05;
const FAR = 80;

/**
 * Looks at the Earth's center with north up. The narrower side of the screen always spans 40°, so
 * the globe fits a phone held either way. `lift` slides the picture up by a fraction of the
 * height, to keep the globe centered above an open panel.
 */
export function projection(camera: Camera, width: number, height: number, lift = 0): Projection {
  const eye = fromLatLon(camera.lat, camera.lon, camera.distance);
  const back = normalize(eye);
  const right = normalize(cross([0, 0, 1], back));
  const up = cross(back, right);
  const view = new Float32Array([
    right[0], up[0], back[0], 0,
    right[1], up[1], back[1], 0,
    right[2], up[2], back[2], 0,
    0, 0, -camera.distance, 1,
  ]);
  const narrow = Math.min(width, height);
  const x = narrow / width / HALF_VIEW;
  const y = narrow / height / HALF_VIEW;
  const perspective = new Float32Array([
    x, 0, 0, 0,
    0, y, 0, 0,
    0, -2 * lift, -(FAR + NEAR) / (FAR - NEAR), -1,
    0, 0, (-2 * FAR * NEAR) / (FAR - NEAR), 0,
  ]);
  return { matrix: multiply(perspective, view), eye, width, height };
}

/** Pixel position, or null behind the camera. */
export function toScreen({ matrix: m, width, height }: Projection, p: Vec3): [x: number, y: number] | null {
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (w <= NEAR) return null;
  const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w;
  const y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
  return [((x + 1) / 2) * width, ((1 - y) / 2) * height];
}

/** Whether the Earth is between the eye and a point. */
export function isHidden(eye: Vec3, p: Vec3): boolean {
  const ray: Vec3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const a = dot(ray, ray);
  const b = dot(eye, ray);
  const nearest = -b / a;
  if (nearest <= 0) return false;
  // A hair under 1 so that something standing on the near surface isn't hidden by it.
  const c = dot(eye, eye) - 0.998;
  const d = b * b - a * c;
  return d > 0 && (-b - Math.sqrt(d)) / a < 1;
}
