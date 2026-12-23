import { type Launch, byNet, hasClockTime, hasPassed, isFinal } from './domain';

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
  if (polar) return l.padLat! >= 0 ? [190] : [190, 350];
  return [0, 45, 90, 135, 180, 225, 270, 315];
}

interface Pass { visibleMs: number; start: number; end: number; bearing: number; endBearing: number; elevation: number; sun: number; low: number; bright: number; shaded: number }

function flyPast(l: Launch, place: Place, azimuth: number): Pass {
  const pass: Pass = { visibleMs: 0, start: 0, end: 0, bearing: 0, endBearing: 0, elevation: -90, sun: 0, low: 0, bright: 0, shaded: 0 };
  const viewer = unit(place.lat, place.lon);
  for (let i = 1; i < ASCENT.length; i++) {
    const [t0, h0, r0] = ASCENT[i - 1];
    const [t1, h1, r1] = ASCENT[i];
    for (let t = t0; t < t1; t += STEP_S) {
      const f = (t - t0) / (t1 - t0);
      const at = l.net + t * 1000;
      const radius = EARTH_KM + h0 + (h1 - h0) * f;
      const [lat, lon] = travel(l.padLat!, l.padLon!, azimuth, r0 + (r1 - r0) * f);
      const plume = unit(lat, lon).map((v) => v * radius) as Vec;
      const sight = plume.map((v, k) => v - viewer[k] * EARTH_KM) as Vec;
      const elevation = Math.asin(dot(sight, viewer) / Math.hypot(...sight)) / RAD;
      if (elevation < MIN_ELEVATION) { pass.low++; continue; }
      const sun = sunVector(at);
      const sunAtViewer = Math.asin(dot(viewer, sun)) / RAD;
      if (sunAtViewer > DARK_SKY) { pass.bright++; continue; }
      const top = radius + PLUME_RADIUS_KM;
      const along = (dot(plume, sun) * top) / radius;
      const fromAxis = Math.sqrt(Math.max(0, top * top - along * along));
      if (along < 0 && fromAxis < EARTH_KM + SHADOW_MARGIN_KM) { pass.shaded++; continue; }
      const bearing = bearingTo(place, lat, lon);
      if (!pass.visibleMs) Object.assign(pass, { start: at, bearing });
      pass.endBearing = bearing;
      pass.visibleMs += STEP_S * 1000;
      pass.end = at + STEP_S * 1000;
      if (elevation > pass.elevation) Object.assign(pass, { elevation, sun: sunAtViewer });
    }
  }
  return pass;
}

function assess(l: Launch, place: Place): Verdict {
  if (l.padLat == null || l.padLon == null) return { visible: false, reason: 'NO_SITE', distanceKm: null };
  const distance = distanceKm(place.lat, place.lon, l.padLat, l.padLon);
  const no = (reason: NoReason): Verdict => ({ visible: false, reason, distanceKm: distance });
  // Test hops never get high or fast enough for the show, except Starship's, which are nearly orbital.
  if (/^sub/i.test(l.orbitCode ?? '') && !/starship/i.test(l.rocketName ?? '')) return no('SUBORBITAL');
  const passes = flightAzimuths(l).map((azimuth) => flyPast(l, place, azimuth));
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

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = (bearing: number) => COMPASS[Math.round(bearing / 45) % 8];

/** "Look northwest around 5:51 PM. It should glow for about 3 minutes, as it heads south, …" */
export function describeSighting(s: Sighting, clock: (ms: number) => string): string {
  const minutes = Math.max(1, Math.round(s.visibleMs / 60_000));
  const heading = compass(s.bearing) === compass(s.endBearing) ? '' : ` as it heads ${compass(s.endBearing)}`;
  const height = s.elevation < 15 ? 'staying low, so find an open view'
    : `climbing ${s.elevation < 27 ? 'about a quarter of the way up the sky' : s.elevation < 40 ? 'about a third of the way up the sky' : s.elevation < 60 ? 'about halfway up the sky' : 'nearly overhead'}`;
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
  const upcoming = launches.filter((l) => !hasPassed(l, now)).sort(byNet);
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
