import { type SatRec, json2satrec, sgp4 } from 'satellite.js';
import { ORBIT_DATA_URL } from '../config';
import { RAD, type Vec3 } from './math';

/** One array per field, as written by scripts/orbits.mjs. */
export interface Elements {
  name: string[]; id: number[]; designator: string[]; epoch: number[]; motion: number[]; eccentricity: number[];
  inclination: number[]; node: number[]; perigee: number[]; anomaly: number[]; drag: number[];
}
const FIELDS: (keyof Elements)[] = ['name', 'id', 'designator', 'epoch', 'motion', 'eccentricity', 'inclination', 'node', 'perigee', 'anomaly', 'drag'];

export type LayerId = 'stations' | 'bright' | 'gps' | 'starlink' | 'active' | 'debris';
export interface LaunchGroup { id: string; name: string; net: number; objects: number[] }
export interface CoreData { updated: number; stations: Elements; bright: Elements; gps: Elements; counts: Partial<Record<LayerId, number>> }
export interface RecentData { updated: number; launches: LaunchGroup[]; recent: Elements }

export const EARTH_KM = 6371;
const EQUATOR_KM = 6378.137;
const FLATTENING = 1 / 298.257;
/** Earth's turn, in radians per second. */
const TURN = 7.2921159e-5;

function checkElements(v: unknown): Elements {
  const e = v as Elements;
  const size = e?.id?.length;
  if (!size || !FIELDS.every((f) => Array.isArray(e[f]) && e[f].length === size)) throw new SyntaxError('Malformed orbit data');
  return e;
}

async function load(file: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${ORBIT_DATA_URL}${file}.json`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Orbit data: ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

export async function loadCore(): Promise<CoreData> {
  const d = await load('core');
  return {
    updated: Number(d.updated), stations: checkElements(d.stations), bright: checkElements(d.bright), gps: checkElements(d.gps),
    counts: (d.counts ?? {}) as CoreData['counts'],
  };
}
export async function loadRecent(): Promise<RecentData> {
  const d = await load('recent');
  if (!Array.isArray(d.launches)) throw new SyntaxError('Malformed orbit data');
  return { updated: Number(d.updated), launches: (d.launches as LaunchGroup[]).filter((l) => Array.isArray(l.objects) && l.objects.length > 0), recent: checkElements(d.recent) };
}
/** Each file is updated on its own, so one can be older than the others. */
export async function loadLayer(layer: 'starlink' | 'active' | 'debris'): Promise<{ updated: number; elements: Elements }> {
  const d = await load(layer);
  return { updated: Number(d.updated), elements: checkElements(d[layer]) };
}

export function toSatrec(e: Elements, i: number): SatRec {
  return json2satrec({
    OBJECT_NAME: e.name[i], OBJECT_ID: e.designator[i], NORAD_CAT_ID: e.id[i],
    EPOCH: new Date(e.epoch[i]).toISOString().slice(0, -1),
    MEAN_MOTION: e.motion[i] / 1e8, ECCENTRICITY: e.eccentricity[i] / 1e8, INCLINATION: e.inclination[i] / 1e4,
    RA_OF_ASC_NODE: e.node[i] / 1e4, ARG_OF_PERICENTER: e.perigee[i] / 1e4, MEAN_ANOMALY: e.anomaly[i] / 1e4,
    BSTAR: e.drag[i], MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0,
    EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 0,
  } as Parameters<typeof json2satrec>[0]);
}

/** Greenwich's angle from the stars' zero point, in radians. */
export const earthAngle = (ms: number) => ((280.46061837 + 360.98564736629 * (ms / 86_400_000 - 10_957.5)) % 360) * RAD;

interface State { position: Vec3; velocity: Vec3 }

function propagate(rec: SatRec, ms: number): State | null {
  const minutes = (ms / 86_400_000 + 2_440_587.5 - rec.jdsatepoch) * 1440;
  const state = sgp4(rec, minutes);
  if (!state || typeof state.position === 'boolean' || typeof state.velocity === 'boolean') return null;
  const { position: p, velocity: v } = state;
  // Old elements of something that has since burned up can still "propagate", to somewhere absurd.
  const r = Math.hypot(p.x, p.y, p.z);
  if (!(r > EARTH_KM + 80 && r < 1_000_000)) return null;
  return { position: [p.x, p.y, p.z], velocity: [v.x, v.y, v.z] };
}

/** Kilometers and km/s on axes fixed to the stars. */
export const inertialState = propagate;

/**
 * Writes position (Earth radii) and velocity (Earth radii per second) relative to the turning
 * ground. An object that can't be placed is left at the center of the Earth, out of sight.
 */
export function writeState(rec: SatRec, ms: number, angle: number, out: Float32Array, at: number) {
  const s = propagate(rec, ms);
  if (!s) { out.fill(0, at, at + 6); return; }
  const [c, n] = [Math.cos(angle), Math.sin(angle)];
  const [px, py, pz] = s.position;
  const [vx, vy, vz] = s.velocity;
  const x = c * px + n * py;
  const y = -n * px + c * py;
  out[at] = x / EARTH_KM;
  out[at + 1] = y / EARTH_KM;
  out[at + 2] = pz / EARTH_KM;
  out[at + 3] = (c * vx + n * vy + TURN * y) / EARTH_KM;
  out[at + 4] = (-n * vx + c * vy - TURN * x) / EARTH_KM;
  out[at + 5] = vz / EARTH_KM;
}

const scratch = new Float32Array(6);
export function locate(rec: SatRec, ms: number): Vec3 | null {
  writeState(rec, ms, earthAngle(ms), scratch, 0);
  return scratch[0] || scratch[1] || scratch[2] ? [scratch[0], scratch[1], scratch[2]] : null;
}

/** One full turn of the orbit as line segments, on axes fixed to the stars. */
export function orbitSegments(rec: SatRec, ms: number, steps = 240): Float32Array {
  const period = periodMinutes(rec) * 60_000;
  const points: (Vec3 | null)[] = Array.from({ length: steps + 1 }, (_, i) => {
    const s = propagate(rec, ms + (period * (i - steps / 2)) / steps);
    return s && [s.position[0] / EARTH_KM, s.position[1] / EARTH_KM, s.position[2] / EARTH_KM];
  });
  return toSegments([points]);
}

/** Pairs of endpoints, so separate lines can share one buffer. */
export function toSegments(lines: (Vec3 | null)[][]): Float32Array {
  const out: number[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      if (a && b) out.push(...a, ...b);
    }
  }
  return new Float32Array(out);
}

export const periodMinutes = (rec: SatRec) => (2 * Math.PI) / rec.no;

/** Height above the ground (not above a perfect sphere, which would be off by up to 14 km) and speed. */
export function flightFacts(rec: SatRec, ms: number): { heightKm: number; speedKms: number } | null {
  const s = propagate(rec, ms);
  if (!s) return null;
  const r = Math.hypot(...s.position);
  const sinLat = s.position[2] / r;
  return { heightKm: r - EQUATOR_KM * (1 - FLATTENING * sinLat * sinLat), speedKms: Math.hypot(...s.velocity) };
}

const NAMES: Record<number, string> = {
  25544: 'International Space Station', 48274: 'Tiangong space station', 20580: 'Hubble Space Telescope',
};
/** Parts of a station that are cataloged separately but never seen apart from it. */
const STATION_PARTS = /^(POISK|ISS \(NAUKA\)|CSS \((WENTIAN|MENGTIAN)\))$/;
export const isStationPart = (name: string) => STATION_PARTS.test(name);

export const displayName = (e: Elements, i: number) => NAMES[e.id[i]] ?? e.name[i];

export function describeKind(layer: LayerId | 'recent', name: string, id: number): string {
  if (/\bDEB\b/.test(name)) return 'Space junk';
  if (/R\/B|^ATLAS CENTAUR/.test(name)) return 'Spent rocket stage';
  if (id === 25544 || id === 48274) return 'Space station';
  if (/^(SOYUZ|PROGRESS|CREW DRAGON|CARGO DRAGON|DRAGON|CYGNUS|SHENZHOU|TIANZHOU|STARLINER|HTV)/.test(name)) return 'Spacecraft';
  if (/^STARLINK/.test(name)) return 'Starlink internet satellite';
  if (layer === 'gps') return 'GPS navigation satellite';
  if (layer === 'debris') return 'Space junk';
  return 'Satellite';
}

export function describeOrbit(rec: SatRec): string {
  const minutes = periodMinutes(rec);
  if (Math.abs(minutes - 1436) < 15 && rec.ecco < 0.05) return rec.inclo < 5 * RAD ? 'Stays over one spot' : 'Circles once a day';
  if (minutes < 180) return `Every ${Math.round(minutes)} minutes`;
  const hours = minutes / 60;
  return `Every ${hours < 10 ? hours.toFixed(1).replace(/\.0$/, '') : Math.round(hours)} hours`;
}

/** "1998-067A" → 1998. */
export function launchYear(designator: string): number | null {
  const year = /^(\d{4})-/.exec(designator)?.[1];
  return year ? Number(year) : null;
}
