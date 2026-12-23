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
const DAYS = 7;

/**
 * The next time something bright crosses a dark sky while still in sunlight itself, the only way
 * to see it. Null when that doesn't happen within a week, about as far as an orbit holds true.
 */
export function nextVisiblePass(rec: SatRec, place: Place, from: number): VisiblePass | null {
  const ground = fromLatLon(place.lat, place.lon);
  const east = normalize(cross([0, 0, 1], ground));
  const north = cross(ground, east);
  let pass: VisiblePass | null = null;
  const finished = () => pass && pass.elevation >= WORTHWHILE && pass.end - pass.start >= 60_000;

  for (let t = from; t < from + DAYS * 86_400_000; t += STEP_MS) {
    const sun = sunVector(t) as Vec3;
    if (dot(ground, sun) > DARK_SKY) {
      if (finished()) return pass;
      pass = null;
      t += 4 * 60_000;
      continue;
    }
    const at = locate(rec, t);
    const sight: Vec3 = at ? [at[0] - ground[0], at[1] - ground[1], at[2] - ground[2]] : [0, 0, 0];
    const elevation = at ? Math.asin(dot(sight, ground) / length(sight)) / RAD : -90;
    const along = at ? dot(at, sun) : 0;
    const lit = at !== null && (along > 0 || length([at[0] - sun[0] * along, at[1] - sun[1] * along, at[2] - sun[2] * along]) > 1);
    if (elevation < MIN_ELEVATION || !lit) {
      if (finished()) return pass;
      pass = null;
      // From well below the horizon nothing in a low orbit can appear within a minute.
      if (elevation < -20) t += 45_000;
      continue;
    }
    const flat = scale(sight, 1 / length(sight));
    const bearing = (Math.atan2(dot(flat, east), dot(flat, north)) / RAD + 360) % 360;
    pass ??= { start: t, end: t, bearing, endBearing: bearing, elevation };
    pass.end = t + STEP_MS;
    pass.endBearing = bearing;
    pass.elevation = Math.max(pass.elevation, elevation);
  }
  return finished() ? pass : null;
}
