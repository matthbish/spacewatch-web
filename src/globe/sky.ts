import { type Place, sunVector } from '../jellyfish';
import table from './declination.json';
import { RAD, type Vec3, clamp, cross, dot, fromLatLon, length, normalize, scale, wrapDegrees } from './math';
import { EARTH_KM, earthAngle } from './orbits';

/**
 * Where things are in the sky over one place, and where that lands on a phone held up to it.
 * Directions here are [east, north, up].
 */
export interface Horizon { /** Straight up. */ ground: Vec3; east: Vec3; north: Vec3; /** Where you're standing. */ feet: Vec3 }

const EQUATOR = 6378.137 / EARTH_KM;
const SQUASH = 0.00669438;

export function horizonAt(place: Place): Horizon {
  const ground = fromLatLon(place.lat, place.lon);
  const east = normalize(cross([0, 0, 1], ground));
  // The Earth's bulge puts you up to 21 km from where a perfect sphere would, which is degrees for something passing overhead.
  const curve = EQUATOR / Math.sqrt(1 - SQUASH * ground[2] ** 2);
  const feet: Vec3 = [curve * ground[0], curve * ground[1], curve * (1 - SQUASH) * ground[2]];
  return { ground, east, north: cross(ground, east), feet };
}

const onAxes = (v: Vec3, h: Horizon): Vec3 => [dot(v, h.east), dot(v, h.north), dot(v, h.ground)];

/** Direction and distance (in Earth radii) to something at a ground-fixed position. */
export function sightTo(at: Vec3, h: Horizon): { direction: Vec3; distance: number } {
  const line: Vec3 = [at[0] - h.feet[0], at[1] - h.feet[1], at[2] - h.feet[2]];
  const distance = length(line);
  return { direction: scale(onAxes(line, h), 1 / distance), distance };
}

export const elevationOf = (d: Vec3) => Math.asin(clamp(d[2], -1, 1)) / RAD;
/** Degrees clockwise from true north. */
export const azimuthOf = (d: Vec3) => (Math.atan2(d[0], d[1]) / RAD + 360) % 360;
export const fromAzimuth = (azimuth: number, elevation: number): Vec3 =>
  [Math.sin(azimuth * RAD) * Math.cos(elevation * RAD), Math.cos(azimuth * RAD) * Math.cos(elevation * RAD), Math.sin(elevation * RAD)];

// ---- Landmarks -----------------------------------------------------------------------------------

/** The brightest stars, with right ascension and declination for 2027. They shift a degree in 70 years. */
export const STARS: [name: string, ra: number, dec: number][] = [
  ['Sirius', 101.6, -16.8], ['Canopus', 96.1, -52.7], ['Arcturus', 214.2, 19.0], ['Vega', 279.5, 38.8], ['Capella', 79.7, 46.0],
  ['Rigel', 79.0, -8.2], ['Procyon', 115.2, 5.2], ['Betelgeuse', 89.2, 7.4], ['Achernar', 24.7, -57.1], ['Altair', 298.0, 8.9],
  ['Aldebaran', 69.4, 16.6], ['Antares', 247.8, -26.5], ['Spica', 201.7, -11.3], ['Pollux', 116.7, 28.0], ['Fomalhaut', 344.8, -29.5],
  ['Deneb', 310.6, 45.4], ['Regulus', 152.5, 11.8], ['Castor', 114.1, 31.8], ['Polaris', 46.9, 89.4], ['Hadar', 211.4, -60.5],
  ['Acrux', 187.0, -63.2], ['Rigil Kentaurus', 220.4, -60.9], ['Dubhe', 166.3, 61.6], ['Alkaid', 207.2, 49.2],
];

const fromEquatorial = (ra: number, dec: number, ms: number): Vec3 => fromLatLon(dec, ra - earthAngle(ms) / RAD);
const centuries = (ms: number) => (ms / 86_400_000 - 10_957.5) / 36_525;
const eclipticToEquatorial = ([x, y, z]: Vec3): Vec3 => {
  const [c, s] = [Math.cos(23.439 * RAD), Math.sin(23.439 * RAD)];
  return [x, c * y - s * z, s * y + c * z];
};
const spun = (v: Vec3, ms: number): Vec3 => {
  const [c, s] = [Math.cos(earthAngle(ms)), Math.sin(earthAngle(ms))];
  return [c * v[0] + s * v[1], -s * v[0] + c * v[1], v[2]];
};

/** Ground-fixed position in Earth radii: it's close enough that where you stand matters. From the Astronomical Almanac's short formula. */
export function moonPosition(ms: number): Vec3 {
  const t = centuries(ms);
  const wave = (size: number, start: number, rate: number) => size * Math.sin((start + rate * t) * RAD);
  const lon = 218.32 + 481_267.881 * t + wave(6.29, 135, 477_198.87) - wave(1.27, 259.3, -413_335.36) + wave(0.66, 235.7, 890_534.22)
    + wave(0.21, 269.9, 954_397.74) - wave(0.19, 357.5, 35_999.05) - wave(0.11, 186.5, 966_404.03);
  const lat = wave(5.13, 93.3, 483_202.02) + wave(0.28, 228.2, 960_400.89) - wave(0.28, 318.3, 6_003.15) - wave(0.17, 217.6, -407_332.21);
  const wobble = (size: number, start: number, rate: number) => size * Math.cos((start + rate * t) * RAD);
  const parallax = 0.9508 + wobble(0.0518, 135, 477_198.87) + wobble(0.0095, 259.3, -413_335.36) + wobble(0.0078, 235.7, 890_534.22) + wobble(0.0028, 269.9, 954_397.74);
  return spun(eclipticToEquatorial(fromLatLon(lat, lon, 1 / Math.sin(parallax * RAD))), ms);
}

type Orbit = [axis: number, eccentricity: number, tilt: number, longitude: number, rate: number, perihelion: number, node: number];
const EARTH: Orbit = [1.00000261, 0.01671123, 0, 100.46457166, 35999.37244981, 102.93768193, 0];
/** JPL's approximate elements, good to a fraction of a degree this century. */
const PLANETS: [name: string, orbit: Orbit][] = [
  ['Venus', [0.72333566, 0.00677672, 3.39467605, 181.9790995, 58517.81538729, 131.60246718, 76.67984255]],
  ['Mars', [1.52371034, 0.0933941, 1.84969142, -4.55343205, 19140.30268499, -23.94362959, 49.55953891]],
  ['Jupiter', [5.202887, 0.04838624, 1.30439695, 34.39644051, 3034.74612775, 14.72847983, 100.47390909]],
  ['Saturn', [9.53667594, 0.05386179, 2.48599187, 49.95424423, 1222.49362201, 92.59887831, 113.66242448]],
];

function aroundSun([axis, e, tilt, longitude, rate, perihelion, node]: Orbit, t: number): Vec3 {
  const mean = (longitude + rate * t - perihelion) * RAD;
  let anomaly = mean;
  for (let i = 0; i < 6; i++) anomaly = mean + e * Math.sin(anomaly);
  const x = axis * (Math.cos(anomaly) - e);
  const y = axis * Math.sqrt(1 - e * e) * Math.sin(anomaly);
  const [w, o, i] = [(perihelion - node) * RAD, node * RAD, tilt * RAD];
  const [u, v] = [x * Math.cos(w) - y * Math.sin(w), x * Math.sin(w) + y * Math.cos(w)];
  return [u * Math.cos(o) - v * Math.sin(o) * Math.cos(i), u * Math.sin(o) + v * Math.cos(o) * Math.cos(i), v * Math.sin(i)];
}

export interface Landmark { name: string; kind: 'moon' | 'planet' | 'star'; direction: Vec3 }

/** The Moon, planets, and brightest stars that are up, for getting your bearings. */
export function landmarks(h: Horizon, ms: number): Landmark[] {
  const t = centuries(ms);
  const earth = aroundSun(EARTH, t);
  return [
    { name: 'Moon', kind: 'moon' as const, direction: sightTo(moonPosition(ms), h).direction },
    ...PLANETS.map(([name, orbit]) => {
      const p = aroundSun(orbit, t);
      const from: Vec3 = [p[0] - earth[0], p[1] - earth[1], p[2] - earth[2]];
      return { name, kind: 'planet' as const, direction: onAxes(spun(eclipticToEquatorial(normalize(from)), ms), h) };
    }),
    ...STARS.map(([name, ra, dec]) => ({ name, kind: 'star' as const, direction: onAxes(fromEquatorial(ra, dec, ms), h) })),
  ].filter((l) => l.direction[2] > 0);
}

export const sunDirection = (h: Horizon, ms: number) => onAxes(sunVector(ms) as Vec3, h);

// ---- The phone -----------------------------------------------------------------------------------

/**
 * How far magnetic north is east of true north, in degrees. From the World Magnetic Model at the
 * start of 2027, every ten degrees; it moves about a tenth of a degree a year.
 */
export function declination(place: Place): number {
  const y = clamp((place.lat + 90) / 10, 0, 17.999);
  const x = (((place.lon + 180) / 10) % 36 + 36) % 36;
  const [r, c] = [Math.floor(y), Math.floor(x)];
  let [sin, cos] = [0, 0];
  for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const weight = (dr ? y - r : 1 - (y - r)) * (dc ? x - c : 1 - (x - c));
    const angle = table[r + dr][(c + dc) % 36] * RAD;
    sin += weight * Math.sin(angle);
    cos += weight * Math.cos(angle);
  }
  return Math.atan2(sin, cos) / RAD;
}

/** Which way the screen's right, its top, and the back camera point, in [east, north, up] by the phone's own compass. */
export interface Pose { right: Vec3; up: Vec3; ahead: Vec3 }

/** From the angles in a deviceorientation event, and how far the page is rotated on the screen. */
export function poseFrom(alpha: number, beta: number, gamma: number, screenAngle = 0): Pose {
  const [ca, sa, cb, sb, cg, sg] = [alpha, beta, gamma].flatMap((d) => [Math.cos(d * RAD), Math.sin(d * RAD)]);
  const x: Vec3 = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const y: Vec3 = [-sa * cb, ca * cb, sb];
  const z: Vec3 = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  const [c, s] = [Math.cos(screenAngle * RAD), Math.sin(screenAngle * RAD)];
  const mix = (a: number, b: number): Vec3 => [a * x[0] + b * y[0], a * x[1] + b * y[1], a * x[2] + b * y[2]];
  return { right: mix(c, -s), up: mix(s, c), ahead: scale(z, -1) };
}

/** Eases toward a new pose: sensors jitter by a degree or so, which would make every label shake. */
export function ease(from: Pose | null, to: Pose, amount: number): Pose {
  if (!from) return to;
  const mix = (a: Vec3, b: Vec3): Vec3 => [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount];
  const blended = mix(from.ahead, to.ahead);
  if (length(blended) < 0.1) return to;
  const ahead = normalize(blended);
  const right = normalize(cross(ahead, mix(from.up, to.up)));
  return { right, up: cross(right, ahead), ahead };
}

/** Turns a pose clockwise, as seen from above, by some degrees. */
export function turned(p: Pose, degrees: number): Pose {
  const [c, s] = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)];
  const turn = ([e, n, u]: Vec3): Vec3 => [e * c + n * s, n * c - e * s, u];
  return { right: turn(p.right), up: turn(p.up), ahead: turn(p.ahead) };
}

export interface View { width: number; height: number; /** Pixels per unit of tangent. */ focal: number }

/** Where a direction lands on the screen; null when it's behind the phone. */
export function place2d(d: Vec3, p: Pose, v: View): [x: number, y: number] | null {
  const depth = dot(d, p.ahead);
  if (depth < 0.05) return null;
  return [v.width / 2 + (dot(d, p.right) / depth) * v.focal, v.height / 2 - (dot(d, p.up) / depth) * v.focal];
}

/** Phone main cameras are nearly all about this wide along the picture's long side; browsers don't say. */
const LONG_SIDE = 66;

/** How the picture is scaled when it fills the screen and overflows one way. */
export function viewOf(width: number, height: number, videoWidth = 0, videoHeight = 0): View {
  const [w, h] = videoWidth && videoHeight ? [videoWidth, videoHeight] : width > height ? [16, 9] : [9, 16];
  const filled = Math.max(width / w, height / h);
  return { width, height, focal: (Math.max(w, h) / 2 / Math.tan((LONG_SIDE / 2) * RAD)) * filled };
}

/** Which way to move the phone to bring something to the middle: "Turn left and tilt up", or null once it's in front of you. */
export function guide(d: Vec3, p: Pose): string | null {
  if (Math.acos(clamp(dot(d, p.ahead), -1, 1)) / RAD < 12) return null;
  const across = wrapDegrees(azimuthOf(d) - azimuthOf(p.ahead));
  const rise = elevationOf(d) - elevationOf(p.ahead);
  // Straight overhead, compass directions stop meaning much.
  const sideways = Math.abs(across) * Math.cos(Math.min(elevationOf(d), 89) * RAD) > 8;
  const turn = sideways ? (Math.abs(across) > 135 ? 'turn around' : across > 0 ? 'turn right' : 'turn left') : '';
  const tilt = Math.abs(rise) > 8 ? (rise > 0 ? 'tilt up' : 'tilt down') : '';
  const text = [turn, tilt].filter(Boolean).join(' and ');
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}
