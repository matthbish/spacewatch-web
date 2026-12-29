import { type Launch, byNet, hasClockTime, hasPassed, isFinal, timeReached } from './domain';

/**
 * Predicts "space jellyfish": a rocket's plume climbing into sunlight while the viewer on the
 * ground is still in the dark. That takes three things at once — a dark sky at the viewer, a
 * sunlit plume, and a plume above the viewer's horizon — so each is computed along the ascent.
 */
export interface Place { name: string; lat: number; lon: number }

export type NoReason = 'TOO_FAR' | 'DAYLIGHT' | 'TOO_DARK' | 'NO_TIME' | 'SUBORBITAL' | 'NO_SITE';

export interface Sighting {
  chance: 'LIKELY' | 'POSSIBLE';
  /** Epoch millis the lit plume should first and last be visible. */
  start: number;
  end: number;
  /** How long it's lit, which can be less than start to end if it dips into shadow. */
  visibleMs: number;
  /** Compass bearing where the plume first shows, and where it's last seen. */
  bearing: number;
  endBearing: number;
  /** Degrees above the horizon at its highest. */
  elevation: number;
  distanceKm: number;
}
export type Verdict = { visible: true; sighting: Sighting } | { visible: false; reason: NoReason; distanceKm: number | null };

/** A device location has no place name; this one reads well mid-sentence ("Not from your location"). */
export const DEVICE_PLACE_NAME = 'your location';
export const placeLabel = (place: Place) => (place.name === DEVICE_PLACE_NAME ? 'Current location' : place.name);

const EARTH_KM = 6371;
const RAD = Math.PI / 180;
/** Sunlight grazing lower than this is absorbed by the atmosphere before it reaches the plume. */
const SHADOW_MARGIN_KM = 15;
/** In near-vacuum the plume balloons tens of kilometres wide, so its top is lit before the rocket is. */
const PLUME_RADIUS_KM = 25;
/** Haze, trees, and rooftops hide anything lower. */
const MIN_ELEVATION = 4;
/** Sun elevation at the viewer above which the sky washes the plume out. */
const DARK_SKY = -4;
const FULLY_DARK_SKY = -6;
const MIN_VISIBLE_MS = 30_000;
const STEP_S = 5;

/**
 * [seconds, altitude km, downrange km] for a typical Falcon 9 to low orbit, starting where the air
 * is thin enough for the plume to balloon. Other rockets differ by a minute or so, well inside
 * the uncertainty of the flight direction.
 */
const ASCENT: [number, number, number][] = [
  [140, 62, 65], [180, 90, 130], [240, 122, 270], [300, 142, 440], [360, 153, 650],
  [420, 159, 900], [480, 162, 1200], [520, 163, 1450],
];

type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (lat: number, lon: number): Vec =>
  [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

/** Unit vector to the sun in Earth-fixed axes (Astronomical Almanac low-precision formula, ~0.01°). */
export function sunVector(ms: number): Vec {
  const d = ms / 86_400_000 - 10_957.5;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const gmst = (280.46061837 + 360.98564736629 * d) * RAD;
  return [Math.cos(dec) * Math.cos(ra - gmst), Math.cos(dec) * Math.sin(ra - gmst), Math.sin(dec)];
}

export const sunElevation = (lat: number, lon: number, ms: number) => Math.asin(dot(unit(lat, lon), sunVector(ms))) / RAD;

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return EARTH_KM * Math.acos(Math.min(1, Math.max(-1, dot(unit(lat1, lon1), unit(lat2, lon2)))));
}

function travel(lat: number, lon: number, azimuth: number, km: number): [number, number] {
  const a = km / EARTH_KM;
  const lat2 = Math.asin(Math.sin(lat * RAD) * Math.cos(a) + Math.cos(lat * RAD) * Math.sin(a) * Math.cos(azimuth * RAD));
  const dLon = Math.atan2(
    Math.sin(azimuth * RAD) * Math.sin(a) * Math.cos(lat * RAD),
    Math.cos(a) - Math.sin(lat * RAD) * Math.sin(lat2),
  );
  return [lat2 / RAD, lon + dLon / RAD];
}

function bearingTo(from: Place, lat: number, lon: number): number {
  const dLon = (lon - from.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(lat * RAD);
  const x = Math.cos(from.lat * RAD) * Math.sin(lat * RAD) - Math.sin(from.lat * RAD) * Math.cos(lat * RAD) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

const near = (l: Launch, lat: number, lon: number, degrees = 1.2) =>
  Math.abs(l.padLat! - lat) < degrees && Math.abs(l.padLon! - lon) < degrees;

/**
 * Plausible flight directions. The API gives the orbit's name but not its inclination, so where a
 * site flies more than one corridor all of them are checked, and disagreement means "possible".
 */
export function flightAzimuths(l: Launch): number[] {
  const code = l.orbitCode?.toUpperCase() ?? '';
  const polar = code === 'SSO' || code === 'PO';
  const equatorial = code === 'GTO' || code === 'GEO' || code === 'DIRECT-GEO';
  if (near(l, 28.5, -80.6)) {
    if (polar) return [160, 175];
    if (equatorial) return [90, 100];
    if (/resupply|human/i.test(l.missionType ?? '')) return [45];
    return [45, 90, 135];
  }
  if (near(l, 34.7, -120.6)) return polar ? [190] : [145, 170, 190];
  if (near(l, 26, -97.2)) return [90, 105];
  if (near(l, 37.85, -75.5)) return [110, 140];
  if (near(l, -39.26, 177.87)) return polar ? [185] : [60, 100, 140, 185];
  if (equatorial) return [90, 105];
  if (polar) {
    // Plesetsk flies to sun-synchronous orbits a little west of north, and to 82° ones a little east.
    if (near(l, 62.9, 40.6)) return code === 'SSO' ? [345] : [345, 15];
    // Norway, Sweden, and Shetland; then Vostochny, Baikonur, and Kourou.
    if (l.padLat! > 58 || near(l, 51.9, 128.3) || near(l, 46, 63.3) || near(l, 5.2, -52.8)) return [350];
    const isEastAsiaOrIndia = l.padLat! > 0 && l.padLat! < 45 && l.padLon! > 75 && l.padLon! < 147;
    return isEastAsiaOrIndia || near(l, 57.4, -152.3) ? [190] : [190, 350];
  }
  return [0, 45, 90, 135, 180, 225, 270, 315];
}

/** One moment of the climb, with everything that doesn't depend on who's watching. */
interface Moment { at: number; lat: number; lon: number; plume: Vec; sun: Vec; lit: boolean }

function climb(l: Launch, azimuth: number): Moment[] {
  const moments: Moment[] = [];
  for (let i = 1; i < ASCENT.length; i++) {
    const [t0, h0, r0] = ASCENT[i - 1];
    const [t1, h1, r1] = ASCENT[i];
    for (let t = t0; t < t1; t += STEP_S) {
      const f = (t - t0) / (t1 - t0);
      const at = l.net + t * 1000;
      const radius = EARTH_KM + h0 + (h1 - h0) * f;
      const [lat, lon] = travel(l.padLat!, l.padLon!, azimuth, r0 + (r1 - r0) * f);
      const plume = unit(lat, lon).map((v) => v * radius) as Vec;
      const sun = sunVector(at);
      const top = radius + PLUME_RADIUS_KM;
      const along = (dot(plume, sun) * top) / radius;
      const fromAxis = Math.sqrt(Math.max(0, top * top - along * along));
      moments.push({ at, lat, lon, plume, sun, lit: along >= 0 || fromAxis >= EARTH_KM + SHADOW_MARGIN_KM });
    }
  }
  return moments;
}

function sineOfElevation({ plume }: Moment, viewer: Vec): number {
  const x = plume[0] - viewer[0] * EARTH_KM;
  const y = plume[1] - viewer[1] * EARTH_KM;
  const z = plume[2] - viewer[2] * EARTH_KM;
  return (x * viewer[0] + y * viewer[1] + z * viewer[2]) / Math.sqrt(x * x + y * y + z * z);
}

const SIN_MIN_ELEVATION = Math.sin(MIN_ELEVATION * RAD);
const SIN_DARK_SKY = Math.sin(DARK_SKY * RAD);

interface Pass { visibleMs: number; start: number; end: number; bearing: number; endBearing: number; elevation: number; sun: number; low: number; bright: number; shaded: number }

function watch(moments: Moment[], place: Place): Pass {
  const pass: Pass = { visibleMs: 0, start: 0, end: 0, bearing: 0, endBearing: 0, elevation: -90, sun: 0, low: 0, bright: 0, shaded: 0 };
  const viewer = unit(place.lat, place.lon);
  for (const m of moments) {
    const height = sineOfElevation(m, viewer);
    if (height < SIN_MIN_ELEVATION) { pass.low++; continue; }
    const sun = dot(viewer, m.sun);
    if (sun > SIN_DARK_SKY) { pass.bright++; continue; }
    if (!m.lit) { pass.shaded++; continue; }
    const bearing = bearingTo(place, m.lat, m.lon);
    if (!pass.visibleMs) Object.assign(pass, { start: m.at, bearing });
    pass.endBearing = bearing;
    pass.visibleMs += STEP_S * 1000;
    pass.end = m.at + STEP_S * 1000;
    const elevation = Math.asin(height) / RAD;
    if (elevation > pass.elevation) Object.assign(pass, { elevation, sun: Math.asin(sun) / RAD });
  }
  return pass;
}

/** Test hops never get high or fast enough for the show, except Starship's, which are nearly orbital. */
const isTooShort = (l: Launch) => /^sub/i.test(l.orbitCode ?? '') && !/starship/i.test(l.rocketName ?? '');

function assess(l: Launch, place: Place): Verdict {
  if (l.padLat == null || l.padLon == null) return { visible: false, reason: 'NO_SITE', distanceKm: null };
  const distance = distanceKm(place.lat, place.lon, l.padLat, l.padLon);
  const no = (reason: NoReason): Verdict => ({ visible: false, reason, distanceKm: distance });
  if (isTooShort(l)) return no('SUBORBITAL');
  const passes = flightAzimuths(l).map((azimuth) => watch(climb(l, azimuth), place));
  if (passes.every((p) => !p.visibleMs && !p.bright && !p.shaded)) return no('TOO_FAR');
  if (!hasClockTime(l)) return no('NO_TIME');
  const seen = passes.filter((p) => p.visibleMs >= MIN_VISIBLE_MS);
  if (!seen.length) {
    const total = (key: 'bright' | 'shaded') => passes.reduce((n, p) => n + p[key], 0);
    return no(total('bright') >= total('shaded') ? 'DAYLIGHT' : 'TOO_DARK');
  }
  // The middle of the possible directions: least wrong whichever one is flown.
  const best = seen[Math.floor(seen.length / 2)];
  const certain = l.netIsPrecise && seen.length === passes.length && seen.every((p) => p.sun <= FULLY_DARK_SKY && p.elevation >= 8);
  return {
    visible: true,
    sighting: {
      chance: certain ? 'LIKELY' : 'POSSIBLE', start: best.start, end: best.end, visibleMs: best.visibleMs,
      bearing: best.bearing, endBearing: best.endBearing, elevation: best.elevation, distanceKm: distance,
    },
  };
}

// Launch objects are replaced on refresh, never mutated, so a verdict stays valid for the object's life.
const verdicts = new WeakMap<Launch, { key: string; verdict: Verdict }>();

export function jellyfishVerdict(l: Launch, place: Place): Verdict {
  const key = `${place.lat},${place.lon}`;
  const known = verdicts.get(l);
  if (known?.key === key) return known.verdict;
  const verdict = assess(l, place);
  verdicts.set(l, { key, verdict });
  return verdict;
}

export function sightingFor(l: Launch, place: Place | null): Sighting | null {
  if (!place) return null;
  const v = jellyfishVerdict(l, place);
  return v.visible ? v.sighting : null;
}

/** The show starts minutes after liftoff, so it outlives the countdown: it's on until the glow ends. */
export function activeSighting(l: Launch, place: Place | null, now: number): Sighting | null {
  const s = isFinal(l.status) ? null : sightingFor(l, place);
  return s && now < s.end ? s : null;
}

export const jellyfishCandidates = (launches: Launch[], place: Place | null, now: number) =>
  launches.filter((l) => activeSighting(l, place, now)).sort(byNet);

export interface Footprint {
  pad: LatLon;
  /** The estimated ground track of each plausible flight direction. */
  paths: LatLon[][];
  /** Centers of the squares where a viewer should see it glow, whichever way it flies, or on only some paths. */
  likely: LatLon[];
  possible: LatLon[];
  cellKm: number;
}
export type LatLon = [lat: number, lon: number];

const CELL_KM = 45;
/** Beyond this from the ground track, even the top of the climb is under the horizon. */
const REACH_KM = 1250;

/**
 * Everywhere on the ground this launch should make a jellyfish. Null when that's nowhere, or when
 * the time or direction is too uncertain for a map to be honest.
 */
export function jellyfishFootprint(l: Launch): Footprint | null {
  if (l.padLat == null || l.padLon == null || !hasClockTime(l) || isTooShort(l)) return null;
  const azimuths = flightAzimuths(l);
  if (azimuths.length > 4) return null;
  const climbs = azimuths.map((azimuth) => climb(l, azimuth));
  if (!climbs.some((moments) => moments.some((m) => m.lit))) return null;

  const pad: LatLon = [l.padLat, l.padLon];
  const paths = azimuths.map((azimuth) => [pad, ...Array.from({ length: 15 }, (_, i) => travel(...pad, azimuth, (i + 1) * 100))]);
  const track = paths.flat();
  const north = Math.min(85, Math.max(...track.map((p) => p[0])) + REACH_KM / 111);
  const south = Math.max(-85, Math.min(...track.map((p) => p[0])) - REACH_KM / 111);
  const offsets = track.map((p) => ((p[1] - pad[1] + 540) % 360) - 180);
  const likely: LatLon[] = [];
  const possible: LatLon[] = [];
  for (let lat = south; lat <= north; lat += CELL_KM / 111) {
    const kmPerDegree = 111 * Math.cos(lat * RAD);
    const margin = REACH_KM / kmPerDegree;
    for (let offset = Math.min(...offsets) - margin; offset <= Math.max(...offsets) + margin; offset += CELL_KM / kmPerDegree) {
      const viewer = unit(lat, pad[1] + offset);
      const seen = climbs.filter((moments) => {
        let ms = 0;
        for (const m of moments) {
          if (m.lit && dot(viewer, m.sun) <= SIN_DARK_SKY && sineOfElevation(m, viewer) >= SIN_MIN_ELEVATION) ms += STEP_S * 1000;
        }
        return ms >= MIN_VISIBLE_MS;
      }).length;
      if (seen) (seen === climbs.length ? likely : possible).push([lat, pad[1] + offset]);
    }
  }
  return likely.length || possible.length ? { pad, paths, likely, possible, cellKm: CELL_KM } : null;
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = (bearing: number) => COMPASS[Math.round(bearing / 45) % 8];

/** The estimated climb to orbit in every plausible direction; null when that's anyone's guess. */
export function flightPaths(l: Launch): [lat: number, lon: number, km: number][][] | null {
  if (l.padLat == null || l.padLon == null || isTooShort(l)) return null;
  const azimuths = flightAzimuths(l);
  if (azimuths.length > 4) return null;
  const climbing: typeof ASCENT = [[0, 0, 0], [40, 4, 1], [70, 14, 8], [100, 30, 25], ...ASCENT];
  return azimuths.map((azimuth) => climbing.flatMap(([, height, range], i) => {
    const [, nextHeight, nextRange] = climbing[i + 1] ?? [0, height, range];
    return [0, 0.25, 0.5, 0.75].slice(0, i + 1 < climbing.length ? 4 : 1).map((f): [number, number, number] =>
      [...travel(l.padLat!, l.padLon!, azimuth, range + (nextRange - range) * f), height + (nextHeight - height) * f]);
  }));
}

/** "about halfway up the sky", from degrees above the horizon. */
export const heightInSky = (degrees: number) =>
  degrees < 27 ? 'about a quarter of the way up the sky' : degrees < 40 ? 'about a third of the way up the sky'
    : degrees < 60 ? 'about halfway up the sky' : 'nearly overhead';

/** "Look northwest around 5:51 PM. It should glow for about 3 minutes, as it heads south, …" */
export function describeSighting(s: Sighting, clock: (ms: number) => string): string {
  const minutes = Math.max(1, Math.round(s.visibleMs / 60_000));
  const heading = compass(s.bearing) === compass(s.endBearing) ? '' : ` as it heads ${compass(s.endBearing)}`;
  const height = s.elevation < 15 ? 'staying low, so find an open view'
    : `climbing ${heightInSky(s.elevation)}`;
  return `Look ${compass(s.bearing)} around ${clock(s.start)}. The plume should glow for about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}${heading}, ${height}.`;
}

export function formatDistance(km: number): string {
  const miles = /-(US|GB|LR|MM)\b/i.test(navigator.language);
  const value = miles ? km / 1.609344 : km;
  const rounded = value < 100 ? Math.round(value) : Math.round(value / 10) * 10;
  return `${rounded.toLocaleString()} ${miles ? 'miles' : 'km'}`;
}

export function whyNot(v: Extract<Verdict, { visible: false }>): string {
  const away = v.distanceKm === null ? '' : ` ${formatDistance(v.distanceKm)} away`;
  switch (v.reason) {
    case 'TOO_FAR': return `It launches${away}, below your horizon.`;
    case 'DAYLIGHT': return 'Your sky will be too bright.';
    case 'TOO_DARK': return 'It flies too deep in the night for sunlight to reach the plume.';
    case 'NO_TIME': return "The launch time isn't set yet.";
    case 'SUBORBITAL': return "It's a short test flight that doesn't climb high enough.";
    case 'NO_SITE': return "The launch site's position isn't known.";
  }
}

/** One plain explanation for an empty list, built from why each upcoming launch was ruled out. */
export function explainNoCandidates(launches: Launch[], place: Place, now: number): string {
  const upcoming = launches.filter((l) => !hasPassed(l, now) && !timeReached(l, now)).sort(byNet);
  if (!upcoming.length) return 'There are no upcoming launches to check right now.';
  const out = upcoming.map((l) => jellyfishVerdict(l, place)).filter((v) => !v.visible);
  const count = (reason: NoReason) => out.filter((v) => v.reason === reason).length;
  const far = count('TOO_FAR');
  if (far === out.length) {
    const nearest = Math.min(...out.map((v) => v.distanceKm ?? Infinity));
    return `Every upcoming launch is too far from ${place.name} to see. The closest is ${formatDistance(nearest)} away.`;
  }
  const parts = ([
    [far, 'is too far away', 'are too far away'],
    [count('DAYLIGHT'), 'flies in daylight', 'fly in daylight'],
    [count('TOO_DARK'), 'flies too deep in the night', 'fly too deep in the night'],
    [count('NO_TIME'), "doesn't have a set time yet", "don't have a set time yet"],
    [count('SUBORBITAL') + count('NO_SITE'), "isn't suited to it", "aren't suited to it"],
  ] as [number, string, string][]).filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  const list = parts.length > 2 ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}` : parts.join(' and ');
  return `Nothing to see from ${place.name} in the next ${upcoming.length} launches. ${list}.`;
}
