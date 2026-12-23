import type { SatRec } from 'satellite.js';
import { type Place, sunVector } from '../jellyfish';
import { RAD, type Vec3, cross, dot, fromLatLon, length, normalize, scale } from './math';
import { locate } from './orbits';

export interface VisiblePass {
  start: number;
  end: number;
  /** Compass bearing where it appears, and where it's last seen. */
  bearing: number;
  endBearing: number;
  /** Degrees above the horizon at its highest. */
  elevation: number;
}

const STEP_MS = 15_000;
/** Lower than this it's lost in haze, trees, and rooftops. */
const MIN_ELEVATION = 10;
/** A pass that never gets higher than this isn't worth going outside for. */
const WORTHWHILE = 20;
const DARK_SKY = Math.sin(-6 * RAD);
/** How far ahead orbits are worth following. In the second week times can slip by a few minutes. */
export const DAYS_AHEAD = 14;
const DAY_MS = 86_400_000;
/** The sun climbs no faster than this, in degrees per minute. */
const SUN_RATE = 0.25;

/**
 * How long something below the horizon certainly stays there, from how far around the Earth it is
 * and the fastest it could close in. Skipping that time is what makes two weeks quick to search.
 */
function minutesAway(rec: SatRec, at: Vec3, ground: Vec3): number {
  const fastest = ((rec.no / RAD) * (1 + rec.ecco) ** 2) / (1 - rec.ecco ** 2) ** 1.5 + 0.26;
  const farthest = (rec.a * 6378.137 * (1 + rec.ecco)) / 6371 + 0.01;
  const inView = Math.acos(Math.min(1, Math.cos(MIN_ELEVATION * RAD) / farthest)) / RAD - MIN_ELEVATION;
  const apart = Math.acos(Math.min(1, Math.max(-1, dot(at, ground) / length(at)))) / RAD;
  return (apart - inView - 1) / fastest;
}

/** Whether something in orbit is in sunlight rather than the Earth's shadow. */
export function isLit(at: Vec3, sun: Vec3): boolean {
  const along = dot(at, sun);
  return along > 0 || length([at[0] - sun[0] * along, at[1] - sun[1] * along, at[2] - sun[2] * along]) > 1;
}
export const isDark = (ground: Vec3, sun: Vec3) => dot(ground, sun) <= DARK_SKY;

/**
 * Every time something crosses a dark sky while still in sunlight itself, the only way to see it.
 * One already underway at the start counts only if [joining]; one underway at the end is finished.
 */
export function* visiblePasses(rec: SatRec, place: Place, from: number, to: number, joining = true): Generator<VisiblePass> {
  const ground = fromLatLon(place.lat, place.lon);
  const east = normalize(cross([0, 0, 1], ground));
  const north = cross(ground, east);
  let pass: VisiblePass | null = null;
  let skipping = !joining;

  for (let t = from; t < to || pass; t += STEP_MS) {
    const sun = sunVector(t) as Vec3;
    const sunHeight = dot(ground, sun);
    const at = sunHeight > DARK_SKY ? null : locate(rec, t);
    let elevation = -90;
    let sight: Vec3 = [0, 0, 0];
    let lit = false;
    if (at) {
      sight = [at[0] - ground[0], at[1] - ground[1], at[2] - ground[2]];
      elevation = Math.asin(dot(sight, ground) / length(sight)) / RAD;
      lit = isLit(at, sun);
    }
    if (elevation >= MIN_ELEVATION && lit) {
      if (skipping) continue;
      const flat = scale(sight, 1 / length(sight));
      const bearing = (Math.atan2(dot(flat, east), dot(flat, north)) / RAD + 360) % 360;
      pass ??= { start: t, end: t, bearing, endBearing: bearing, elevation };
      pass.end = t + STEP_MS;
      pass.endBearing = bearing;
      pass.elevation = Math.max(pass.elevation, elevation);
      continue;
    }
    if (pass && pass.elevation >= WORTHWHILE && pass.end - pass.start >= 60_000) yield pass;
    pass = null;
    skipping = false;
    const wait = sunHeight > DARK_SKY ? (Math.asin(sunHeight) / RAD + 6) / SUN_RATE : at ? minutesAway(rec, at, ground) : 60;
    // Whole steps, so where the search began doesn't change what it finds.
    if (wait > 0) t += Math.floor((wait * 60_000) / STEP_MS) * STEP_MS;
  }
}

/** Null when there's none for as long as the orbit can be trusted. */
export const nextVisiblePass = (rec: SatRec, place: Place, from: number): VisiblePass | null =>
  visiblePasses(rec, place, from, from + DAYS_AHEAD * DAY_MS).next().value ?? null;

export interface Sighting extends VisiblePass { /** Index into the list that was asked about. */ of: number }

/**
 * What's visible, a day at a time in order, so the first nights can be shown while later ones are
 * still being worked out. Days are split at local noon, when no pass can be underway.
 */
export function* sightingsByDay(recs: SatRec[], place: Place, from: number): Generator<Sighting[]> {
  const sinceNoon = (((from / DAY_MS + place.lon / 360 - 0.5) % 1) + 1) % 1;
  const end = from + DAYS_AHEAD * DAY_MS;
  let start = from;
  const firstNoon = from + Math.ceil(((1 - sinceNoon) * DAY_MS) / STEP_MS) * STEP_MS;
  for (let noon = firstNoon; start < end; noon += DAY_MS) {
    const stop = Math.min(noon, end);
    yield recs.flatMap((rec, of) => [...visiblePasses(rec, place, start, stop, start === from)].map((p) => ({ ...p, of })))
      .sort((a, b) => a.start - b.start);
    start = stop;
  }
}
