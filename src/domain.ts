import { LAUNCH_HISTORY_RETENTION_HOURS } from './config';

const HOUR = 3_600_000;

/**
 * Normalized launch status, decoupled from the API's raw strings so a provider-side schema
 * change is absorbed in one mapping function instead of breaking every consumer.
 */
export type LaunchStatus =
  | 'GO' | 'TBD' | 'TBC' | 'HOLD' | 'IN_FLIGHT' | 'DEPLOYED' | 'SUCCESS' | 'FAILURE' | 'PARTIAL_FAILURE' | 'UNKNOWN';

const STATUS_BY_ABBREV: Record<string, LaunchStatus> = {
  go: 'GO',
  tbd: 'TBD',
  tbc: 'TBC',
  hold: 'HOLD',
  'in flight': 'IN_FLIGHT',
  deployed: 'DEPLOYED',
  success: 'SUCCESS',
  failure: 'FAILURE',
  'partial failure': 'PARTIAL_FAILURE',
};

export function statusFromAbbrev(abbrev: string | null | undefined): LaunchStatus {
  return STATUS_BY_ABBREV[abbrev?.trim().toLowerCase() ?? ''] ?? 'UNKNOWN';
}

export const isFinal = (s: LaunchStatus) => s === 'SUCCESS' || s === 'FAILURE' || s === 'PARTIAL_FAILURE';

const NOT_YET_FLOWN = new Set<LaunchStatus>(['HOLD', 'TBD', 'TBC']);

/** What replaces the countdown at zero. A held or unconfirmed launch may well still be on the pad. */
export const zeroLabel = (s: LaunchStatus) => (NOT_YET_FLOWN.has(s) ? 'Awaiting update' : 'Launched');

/** Fields the API didn't provide are null so the UI can hide them instead of showing "N/A". */
export interface Launch {
  id: string;
  missionName: string;
  status: LaunchStatus;
  /** Why it failed, in Launch Library's words. Caches from before this was kept lack it. */
  failureReason?: string | null;
  /** When Launch Library last changed its record, which tells two copies of a launch apart. Also lacking in old caches. */
  updatedAt?: number | null;
  /** Epoch millis. */
  net: number;
  /** The clock time is firm to the minute. */
  netIsPrecise: boolean;
  /** Launch Library's precision code (SEC, MIN, HR, DAY, M, Q1 …); null when it sent none. */
  netPrecision: string | null;
  windowStart: number | null;
  windowEnd: number | null;
  rocketId: string | null;
  rocketName: string | null;
  providerId: string | null;
  providerName: string | null;
  padName: string | null;
  locationName: string | null;
  countryCode: string | null;
  padLat: number | null;
  padLon: number | null;
  orbitName: string | null;
  orbitCode: string | null;
  /** Percent chance of acceptable weather, usually only published for US East Coast launches. */
  weatherGoPercent: number | null;
  weatherConcerns: string | null;
  /** Where the booster is headed, e.g. "Of Course I Still Love You (drone ship)". */
  boosterLanding: string | null;
  latestUpdate: { text: string; at: number } | null;
  missionDescription: string | null;
  missionType: string | null;
  webcastUrl: string | null;
  webcastLive: boolean;
  imageUrl: string | null;
  /** Who took/owns the photo, when the API knows. */
  imageCredit: string | null;
  /** The photo's license name, when known (the API often says "Unknown"). */
  imageLicense: string | null;
}

/**
 * Launches get notification reminders; rockets, providers, sites, and regions are a saved
 * filter into the cached launch list that also auto-applies to launches added later.
 */
export type FavoriteType = 'LAUNCH' | 'ROCKET' | 'PROVIDER' | 'LOCATION' | 'REGION';
export const FAVORITE_TYPES: FavoriteType[] = ['LAUNCH', 'ROCKET', 'PROVIDER', 'LOCATION', 'REGION'];

export interface Favorite {
  type: FavoriteType;
  refId: string;
  displayName: string;
  savedAt: number;
}

export const favoriteKey = (type: FavoriteType, refId: string) => `${type}:${refId}`;

export type DataStatus = 'FRESH' | 'STALE' | 'OFFLINE' | 'REFRESH_FAILED';
export type RefreshFailureReason = 'TIMEOUT' | 'RATE_LIMITED' | 'SERVER_ERROR' | 'MALFORMED_RESPONSE' | 'UNKNOWN';
export type RefreshResult = { kind: 'success' } | { kind: 'offline' } | { kind: 'failed'; reason: RefreshFailureReason };

export function computeDataStatus(online: boolean, isStale: boolean, refreshFailed: boolean): DataStatus {
  if (refreshFailed) return 'REFRESH_FAILED';
  if (!online) return 'OFFLINE';
  if (isStale) return 'STALE';
  return 'FRESH';
}

/** "T− 3d 4h 21m" / "T− 2h 14m" / "T− 38m 12s". Seconds only appear under an hour out. */
export function formatCountdown(remainingMs: number): string {
  // Rounded up, like any countdown: it reads 0s exactly at liftoff, not a second early.
  const total = Math.ceil(Math.max(0, remainingMs) / 1000);
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3_600);
  const m = Math.floor((total % 3_600) / 60);
  const s = total % 60;
  if (d > 0) return `T− ${d}d ${h}h ${m}m`;
  if (h > 0) return `T− ${h}h ${m}m`;
  return `T− ${m}m ${s}s`;
}

/** A launch's time together with how precisely it's known; neither means much alone. */
export type Net = Pick<Launch, 'net' | 'netPrecision'>;

const CLOCK_PRECISIONS = new Set(['SEC', 'MIN', 'HR']);

/** False when only a day, month, or quarter is known, so a countdown would be made up. */
export const hasClockTime = (launch: Net) => !launch.netPrecision || CLOCK_PRECISIONS.has(launch.netPrecision);

/**
 * The stretch of time a launch's date stands for, start to end. Coarse dates are stamped with a
 * placeholder moment (a month with its first or last day), so comparing raw stamps means nothing.
 */
function netPeriod({ net, netPrecision }: Net): [start: number, end: number] {
  const p = netPrecision ?? '';
  if (hasClockTime({ net, netPrecision })) return [net, p === 'HR' ? net + HOUR : net];
  const date = new Date(net);
  const [year, month, day] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
  const months = (first: number, count: number, y = year): [number, number] => [Date.UTC(y, first), Date.UTC(y, first + count)];
  if (p === 'M') return months(month, 1);
  if (/^Q\d$/.test(p)) return months(Math.floor(month / 3) * 3, 3);
  if (/^H\d$/.test(p)) return months(month < 6 ? 0 : 6, 6);
  if (p === 'Y') return months(0, 12);
  // A US fiscal year starts the October before.
  if (p === 'FY') return months(-3, 15);
  if (p === 'DEC') return months(0, 120, Math.floor(year / 10) * 10);
  const start = Date.UTC(year, month, day);
  if (p === 'AM') return [start, start + 12 * HOUR];
  if (p === 'PM') return [start + 12 * HOUR, start + 24 * HOUR];
  return [start, start + (p === 'WK' ? 7 : 1) * 24 * HOUR];
}

/**
 * When a launch can be assumed gone. One known only by day or month hasn't been missed until that
 * whole period is over, plus half a day for launch sites west of UTC.
 */
function netDeadline(launch: Launch): number {
  if (hasClockTime(launch)) {
    // A paused countdown can still resume within the window; capped because some windows run for days.
    return launch.status === 'HOLD' ? Math.max(launch.net, Math.min(launch.windowEnd ?? 0, launch.net + 24 * HOUR)) : launch.net;
  }
  return netPeriod(launch)[1] + (launch.netPrecision === 'AM' ? 24 : 12) * HOUR;
}

export const hasPassed = (launch: Launch, now: number) => isFinal(launch.status) || netDeadline(launch) <= now;
/** The scheduled moment has come, whether or not the launch went. */
export const timeReached = (launch: Launch, now: number) => hasClockTime(launch) && launch.net <= now;

const dueAt = (launch: Launch) => (hasClockTime(launch) ? launch.net : netDeadline(launch));
const isKept = (launch: Launch, now: number) => launch.net >= now - LAUNCH_HISTORY_RETENTION_HOURS * HOUR;

/** Past its time with no result yet, and recent enough that the API, which lists a launch for a day afterwards, may still post one. */
export function awaitingResult(launch: Launch, now: number, withinHours = 24): boolean {
  const due = dueAt(launch);
  return !isFinal(launch.status) && due <= now && now - due < withinHours * HOUR;
}

/** Flown, or meant to have, with no word on how it ended, for as long as it's kept. */
export const lacksResult = (launch: Launch, now: number) =>
  !isFinal(launch.status) && dueAt(launch) <= now && isKept(launch, now);

export const isSoon = (launch: Launch, now: number) => !hasPassed(launch, now) && hasClockTime(launch) && launch.net - now <= 24 * HOUR;

export type NetChange = 'DELAYED' | 'MOVED_UP' | 'TIME_SET' | 'DATE_SET' | 'TIME_UNSET' | 'DATE_UNSET';

const MINUTE = 60_000;
/** 2: a clock time, 1: a day, 0: a week or longer. */
const certainty = (n: Net) => (hasClockTime(n) ? 2 : /^(WK|M|[QH]\d|Y|FY|DEC)$/.test(n.netPrecision!) ? 0 : 1);

/**
 * What changed between two versions of a launch's time, or null when it isn't worth interrupting
 * anyone for. In the last day, when people are planning around it, five minutes counts; before
 * that times are still being tuned, so it takes thirty. An "around 2 PM" is only good to the hour.
 */
export function netChange(from: Net, to: Net, now: number, padLon: number | null = null): NetChange | null {
  if (hasClockTime(from) && hasClockTime(to)) {
    const moved = to.net - from.net;
    const enough = from.netPrecision === 'HR' || to.netPrecision === 'HR' ? HOUR
      : Math.min(from.net, to.net) - now <= 24 * HOUR ? 5 * MINUTE : 30 * MINUTE;
    return Math.abs(moved) < enough ? null : moved > 0 ? 'DELAYED' : 'MOVED_UP';
  }
  const mixed = hasClockTime(from) !== hasClockTime(to);
  // A date is the launch site's, a clock time is a moment: 9 PM on the 3rd in California is already
  // the 4th in UTC. Whether the API means the site's date or UTC's isn't always clear, so either
  // fits. Some zones, like China's, run up to two hours ahead of their longitude; an unknown site
  // could be anywhere from UTC−10 to UTC+13.
  const ahead = padLon === null ? 13 : Math.max(0, padLon / 15 + 2);
  const behind = padLon === null ? 10 : Math.max(0, -padLon / 15);
  const [[fromStart, fromEnd], [toStart, toEnd]] = [from, to].map((n) => {
    const [start, end] = netPeriod(n);
    return mixed && !hasClockTime(n) ? [start - ahead * HOUR, end + behind * HOUR] : [start, end];
  });
  if (toStart >= fromEnd) return 'DELAYED';
  if (toEnd <= fromStart) return 'MOVED_UP';
  const gained = certainty(to) - certainty(from);
  if (gained > 0) return hasClockTime(to) ? 'TIME_SET' : 'DATE_SET';
  if (gained < 0) return certainty(to) === 1 ? 'TIME_UNSET' : 'DATE_UNSET';
  return null;
}

/** Whether [a] pins the launch down more tightly than [b]. */
export function isNarrower(a: Net, b: Net): boolean {
  const width = (n: Net) => { const [start, end] = netPeriod(n); return end - start; };
  return width(a) < width(b);
}

// Only the countries that actually host orbital launch sites today; an unlisted code still
// works, it just displays as the raw ISO code.
const COUNTRY_NAMES: Record<string, string> = {
  USA: 'United States', RUS: 'Russia', CHN: 'China', KAZ: 'Kazakhstan', FRA: 'France',
  GUF: 'French Guiana', JPN: 'Japan', IND: 'India', NZL: 'New Zealand', IRN: 'Iran',
  PRK: 'North Korea', ISR: 'Israel', BRA: 'Brazil', GBR: 'United Kingdom',
};

/**
 * A launch's broadest favoritable geography: the US state (parsed from "Cape Canaveral, FL, USA")
 * for American sites, otherwise the country. Returns [stable key, display label] or null.
 */
export function deriveRegion(locationName: string | null, countryCode: string | null): [string, string] | null {
  if (!countryCode?.trim()) return null;
  const country = COUNTRY_NAMES[countryCode] ?? countryCode;
  if (countryCode === 'USA' && locationName) {
    const parts = locationName.split(',').map((p) => p.trim()).filter(Boolean);
    const state = parts[parts.length - 2];
    if (state && state.length >= 2 && state.length <= 20 && state !== 'USA') return [`USA:${state}`, `${state}, ${country}`];
  }
  return [countryCode, country];
}

export function launchMatchesEntity(launch: Launch, type: FavoriteType, refId: string): boolean {
  switch (type) {
    case 'ROCKET': return launch.rocketId === refId;
    case 'PROVIDER': return launch.providerId === refId;
    case 'LOCATION': return launch.locationName === refId;
    case 'REGION': return deriveRegion(launch.locationName, launch.countryCode)?.[0] === refId;
    case 'LAUNCH': return false;
  }
}

/** A launch is tracked (gets reminders) if favorited itself or matched by any entity favorite. */
export function isTracked(launch: Launch, favorites: Favorite[]): boolean {
  return favorites.some((f) => (f.type === 'LAUNCH' ? f.refId === launch.id : launchMatchesEntity(launch, f.type, f.refId)));
}

export const byNet = (a: Launch, b: Launch) => a.net - b.net;

/**
 * The "upcoming" endpoint can still include a launch for a while after it happens; Home is
 * specifically "the next things launching", so those are filtered out here.
 */
export const upcomingOnly = (launches: Launch[], now: number) =>
  launches.filter((l) => !hasPassed(l, now)).sort(byNet);

/**
 * Launches from the last [graceMs], most recent first. When nothing falls inside the window, the
 * single most recent past launch is returned instead of nothing.
 */
export function recentlyLaunched(launches: Launch[], now: number, graceMs = 72 * HOUR): Launch[] {
  const past = launches.filter((l) => l.net <= now && hasPassed(l, now));
  const within = past.filter((l) => now - l.net <= graceMs).sort((a, b) => b.net - a.net);
  if (within.length) return within;
  const latest = past.reduce<Launch | null>((best, l) => (!best || l.net > best.net ? l : best), null);
  return latest ? [latest] : [];
}

/** Recent launches are woven into one chronological timeline, not appended after upcoming. */
export const timelineLaunches = (upcoming: Launch[], recent: Launch[], showRecent: boolean) =>
  showRecent ? [...recent, ...upcoming].sort(byNet) : upcoming;

/**
 * Upserts a fresh fetch and prunes what it superseded — except recent past launches, which
 * survive (up to the retention window) so they can still show as recently launched.
 */
export function mergeLaunches(cached: Launch[], fetched: Launch[], now: number): Launch[] {
  const keep = new Set(fetched.map((l) => l.id));
  const survivors = cached.filter((l) => !keep.has(l.id) && hasPassed(l, now) && isKept(l, now))
    // The API won't mention these again, and "Go" would stand until the published results name them, if they ever do.
    .map((l) => (isFinal(l.status) || NOT_YET_FLOWN.has(l.status) ? l : { ...l, status: 'UNKNOWN' as const }));
  return [...fetched, ...survivors].sort(byNet);
}

// ---- API mapping -------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const time = (v: unknown): number | null => num(Date.parse(str(v) ?? ''));
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((o): o is Obj => !!o) : []);
const idStr = (v: unknown): string | null => (typeof v === 'number' || typeof v === 'string' ? String(v) : null);

function mapBoosterLanding(rocket: Obj | null): string | null {
  const places = objects(rocket?.launcher_stage).flatMap((stage) => {
    const landing = obj(stage.landing);
    if (!landing || landing.attempt === false) return [];
    const place = str(obj(landing.landing_location)?.name) ?? str(obj(landing.type)?.name);
    if (!place || place.toLowerCase() === 'unknown') return [];
    return [str(obj(landing.type)?.abbrev) === 'ASDS' ? `${place} (drone ship)` : place];
  });
  return [...new Set(places)].join(', ') || null;
}

function mapLatestUpdate(raw: unknown): Launch['latestUpdate'] {
  return objects(raw).reduce<Launch['latestUpdate']>((latest, u) => {
    const text = str(u.comment);
    const at = time(u.created_on);
    return text && at !== null && (!latest || at > latest.at) ? { text, at } : latest;
  }, null);
}

/** A launch's time as the app keeps it, from Launch Library's time and precision code. */
export function netFields(net: number, precisionCode: string | null): Pick<Launch, 'net' | 'netIsPrecise' | 'netPrecision'> {
  const netPrecision = precisionCode?.toUpperCase() ?? null;
  return { net, netIsPrecise: netPrecision ? netPrecision === 'SEC' || netPrecision === 'MIN' : true, netPrecision };
}

/**
 * Maps one raw Launch Library 2 result. Every field is optional so an upstream schema change
 * degrades one field instead of failing the whole response; only a missing id drops the entry.
 */
export function mapLaunchDto(raw: unknown): Launch | null {
  const dto = obj(raw);
  const id = dto && idStr(dto.id);
  if (!dto || !id) return null;
  const mission = obj(dto.mission);
  const config = obj(obj(dto.rocket)?.configuration);
  const provider = obj(dto.launch_service_provider);
  const pad = obj(dto.pad);
  const location = obj(pad?.location);
  const orbit = obj(mission?.orbit);
  const parsedNet = Date.parse(str(dto.net) ?? '');
  // 2.3.0 renamed vidURLs to vid_urls and moved country_code under country; both spellings are
  // read so a cache or response in either shape maps the same way.
  const rawVideos = dto.vid_urls ?? dto.vidURLs;
  const launchVideos = objects(rawVideos).filter((v) => !!str(v.url));
  const videos = launchVideos.length ? launchVideos : objects(mission?.vid_urls).filter((v) => !!str(v.url));
  const image = obj(dto.image);
  const license = str(obj(image?.license)?.name);
  const bestVideo = videos.reduce<Obj | null>(
    (best, v) => (!best || Number(v.priority ?? 0) > Number(best.priority ?? 0) ? v : best),
    null,
  );
  return {
    id,
    missionName: str(mission?.name) ?? str(dto.name) ?? 'Untitled mission',
    status: statusFromAbbrev(str(obj(dto.status)?.abbrev)),
    failureReason: str(dto.failreason),
    updatedAt: time(dto.last_updated),
    ...netFields(Number.isNaN(parsedNet) ? 0 : parsedNet, str(obj(dto.net_precision)?.abbrev)),
    windowStart: time(dto.window_start),
    windowEnd: time(dto.window_end),
    // rocket.configuration.id is the reusable rocket type ("Falcon 9 Block 5") shared across
    // launches — that's what "all launches for this rocket" means, not rocket.id (one booster).
    rocketId: idStr(config?.id),
    rocketName: str(config?.full_name) ?? str(config?.name),
    providerId: idStr(provider?.id),
    providerName: str(provider?.name),
    padName: str(pad?.name),
    locationName: str(location?.name),
    countryCode: str(obj(location?.country)?.alpha_3_code) ?? str(location?.country_code),
    padLat: num(pad?.latitude),
    padLon: num(pad?.longitude),
    orbitName: str(orbit?.name)?.toLowerCase() === 'unknown' ? null : str(orbit?.name),
    orbitCode: str(orbit?.abbrev),
    weatherGoPercent: num(dto.probability),
    weatherConcerns: str(dto.weather_concerns),
    boosterLanding: mapBoosterLanding(obj(dto.rocket)),
    latestUpdate: mapLatestUpdate(dto.updates),
    missionDescription: str(mission?.description),
    missionType: str(mission?.type),
    webcastUrl: bestVideo ? str(bestVideo.url) : null,
    webcastLive: dto.webcast_live === true,
    imageUrl: str(image?.image_url) ?? str(dto.image),
    imageCredit: str(image?.credit),
    imageLicense: license && license.toLowerCase() !== 'unknown' ? license : null,
  };
}

/** Throws on a response that isn't recognizably a launch list at all. */
export function mapLaunchesResponse(body: unknown): Launch[] {
  const results = obj(body)?.results;
  if (!Array.isArray(results)) throw new SyntaxError('Malformed launch response');
  return results.map(mapLaunchDto).filter((l): l is Launch => l !== null);
}

// ---- Date formatting ---------------------------------------------------------------------------

/** "Sep 20, 2026, 2:30 PM" in the user's locale and time zone. */
export const formatLaunchDateTime = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(ms);

/** "Sep 20, 2:30 PM" — the tighter form for cards. */
export const formatLaunchDateTimeCompact = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ms);

/**
 * The launch date at the precision it's actually known. Coarse dates are read in UTC because
 * that's how the API stamps them; converted to a US time zone, "Dec 26" would show as Dec 25.
 */
export function formatNet(launch: Launch, compact = false): string {
  const { net, netPrecision: p } = launch;
  const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(net);
  const exact = compact ? formatLaunchDateTimeCompact(net) : formatLaunchDateTime(net);
  if (hasClockTime(launch)) return p === 'HR' ? `${compact ? '~' : 'Around '}${exact}` : exact;
  const day = utc(compact ? { month: 'short', day: 'numeric' } : { dateStyle: 'medium' });
  if (p === 'AM') return compact ? `${day}, morning` : `${day}, morning at the launch site`;
  if (p === 'PM') return compact ? `${day}, afternoon` : `${day}, afternoon at the launch site`;
  if (p === 'WK') return `Week of ${day}`;
  if (p === 'M') return utc({ month: 'long', year: 'numeric' });
  if (p && /^[QH]\d$/.test(p)) return `${p} ${utc({ year: 'numeric' })}`;
  if (p === 'Y') return utc({ year: 'numeric' });
  if (p === 'FY') return `Fiscal year ${utc({ year: 'numeric' })}`;
  if (p === 'DEC') return `${Math.floor(new Date(net).getUTCFullYear() / 10) * 10}s`;
  return day;
}

export const formatClock = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(ms);

/** "September 14 at 3:42 PM", matching the offline/stale banner copy. */
export const formatLastUpdated = (ms: number) =>
  `${new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(ms)} at ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(ms)}`;
