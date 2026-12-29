import { useEffect, useState } from 'preact/hooks';
import { type CloudForecast, isCloudForecast, isFor } from './clouds';
import {
  API_URL, CACHE_TTL_HOURS, LAUNCH_RESULTS_URL, NEAR_LAUNCH_TTL_HOURS, RESULTS_RECHECK_MINUTES, RESULTS_TTL_HOURS,
  RETRY_AFTER_FAILURE_MINUTES, SCHEDULE_TTL_HOURS, SCHEDULE_URL, WATCH_AFTER_LAUNCH_HOURS,
} from './config';
import {
  FAVORITE_TYPES, type Favorite, type FavoriteType, type Launch, type RefreshResult,
  awaitingResult, computeDataStatus, favoriteKey, hasPassed, isFinal, isSoon, lacksResult, mapLaunchesResponse, mergeLaunches,
} from './domain';
import type { Place } from './jellyfish';
import { type KeptLaunch, applySchedule, isKeptLaunch, isLongFlown, keepFavorites } from './kept';
import { inOneTab } from './platform';
import { type LaunchResults, applyResults, isLaunchResults, isSchedule, readResults, readSchedule } from './results';

export type ThemeMode = 'SYSTEM' | 'LIGHT' | 'DARK';

export interface Settings {
  theme: ThemeMode;
  notificationsEnabled: boolean;
  notify24h: boolean;
  notify1h: boolean;
  /** Notify when a new launch appears for a favorited rocket/provider/site/region. */
  notifyNewFavoriteMatches: boolean;
  /** Notify when a tracked launch is delayed, moved up, or gains or loses a set time. */
  notifyTimeChanges: boolean;
  /** Remind about launches that may make a jellyfish visible from the saved location. */
  notifyJellyfish: boolean;
  /** Show the quiet "Install app" link at the bottom of pages until the app is installed. */
  suggestInstall: boolean;
  /** Ask Open-Meteo about clouds, which means sending it a rounded location: only ever on by choice. */
  cloudForecast: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'SYSTEM',
  notificationsEnabled: true,
  notify24h: true,
  notify1h: true,
  notifyNewFavoriteMatches: true,
  notifyTimeChanges: true,
  notifyJellyfish: true,
  suggestInstall: true,
  cloudForecast: false,
};

export interface State {
  launches: Launch[];
  lastRefresh: number | null;
  /** The last published launch results, already applied to `launches`. */
  results: LaunchResults | null;
  /** When fetching those last failed, until it works or there's reason to expect better. */
  resultsFailedAt: number | null;
  /** Favorite launches the last refresh didn't include. Never in `launches`, unless they've just had their time. */
  kept: KeptLaunch[];
  /** The last published schedule, already applied to `kept`. */
  schedule: LaunchResults | null;
  scheduleFailedAt: number | null;
  favorites: Favorite[];
  settings: Settings;
  /** Where the user watches from; only ever stored on this device. */
  place: Place | null;
  /** The last cloud forecast for that place; null whenever forecasts are off. */
  clouds: CloudForecast | null;
  /** When asking for one last failed, until one arrives or there's reason to expect better. */
  cloudsFailedAt: number | null;
  online: boolean;
  refreshing: boolean;
  /** A user-requested refresh (button) is in progress, including its minimum feedback time. */
  manualRefreshing: boolean;
  /** Running as an installed app (standalone window / home-screen app). */
  installed: boolean;
  /** The browser handed us its native install prompt (Chromium only). */
  canPromptInstall: boolean;
  lastResult: RefreshResult | null;
  toast: { id: number; text: string } | null;
}

// Persisted slices, each under its own key so a corrupt launch cache can never take favorites
// or settings down with it.
const PERSISTED = {
  kept: 'spacewatch.kept',
  schedule: 'spacewatch.schedule',
  launches: 'spacewatch.launches',
  lastRefresh: 'spacewatch.lastRefresh',
  results: 'spacewatch.results',
  favorites: 'spacewatch.favorites',
  settings: 'spacewatch.settings',
  place: 'spacewatch.place',
  clouds: 'spacewatch.clouds',
} as const;
type PersistedKey = keyof typeof PERSISTED;

function read<T>(key: string, valid: (v: unknown) => boolean, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function isPlace(v: unknown): boolean {
  const p = v as Place | null;
  return !!p && typeof p.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lon);
}

function applyKeptResults(kept: KeptLaunch[], results: LaunchResults | null): KeptLaunch[] {
  return kept.map((k) => {
    const [launch] = applyResults([k.launch], results);
    return launch === k.launch ? k : { ...k, launch };
  });
}

function loadPersisted(): Pick<State, PersistedKey> {
  const settings = read<Partial<Settings>>(PERSISTED.settings, (v) => !!v && typeof v === 'object', {});
  const results = read<LaunchResults | null>(PERSISTED.results, isLaunchResults, null);
  // Another tab may have saved launches it fetched just before these results came in.
  const launches = applyResults(read<Launch[]>(PERSISTED.launches, Array.isArray, []), results);
  // A cache saved by an older version is still shown, but counts as never refreshed so the next
  // load fetches the fields it lacks instead of waiting out the TTL.
  const outdated = !launches.length || launches.some((l) => !('imageUrl' in l) || !('padLat' in l));
  const favorites = read<Favorite[]>(PERSISTED.favorites, Array.isArray, []).filter((f) => typeof f?.refId === 'string' && FAVORITE_TYPES.includes(f.type));
  const kept = applyKeptResults(read<unknown[]>(PERSISTED.kept, Array.isArray, []).filter(isKeptLaunch), results);
  const saved = {
    launches,
    // Favorites from before their launches were kept, or whose copy was damaged, still have a name.
    kept: !launches.length ? kept : [...kept, ...keepFavorites(favorites, [], [], [...launches, ...kept.map((k) => k.launch)], 0)],
    schedule: read<LaunchResults | null>(PERSISTED.schedule, isSchedule, null),
    results,
    lastRefresh: outdated ? null : read(PERSISTED.lastRefresh, (v) => typeof v === 'number', null),
    favorites,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    place: read<Place | null>(PERSISTED.place, isPlace, null),
    clouds: read<CloudForecast | null>(PERSISTED.clouds, isCloudForecast, null),
  };
  // Another tab may have turned forecasts off, or moved, just as this one saved a forecast.
  const clouds = wantedClouds(saved);
  if (!clouds) remove(PERSISTED.clouds);
  return { ...saved, clouds };
}

const wantedClouds = ({ settings, place, clouds }: Pick<State, 'settings' | 'place' | 'clouds'>) =>
  (settings.cloudForecast && place && clouds && isFor(clouds, place) ? clouds : null);

function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage blocked: there's nothing in it either.
  }
}

let state: State = {
  ...loadPersisted(),
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  refreshing: false,
  manualRefreshing: false,
  installed: false,
  canPromptInstall: false,
  lastResult: null,
  toast: null,
  cloudsFailedAt: null,
  resultsFailedAt: null,
  scheduleFailedAt: null,
};
const listeners = new Set<() => void>();

export const getState = () => state;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setState(patch: Partial<State>, persist = true) {
  state = { ...state, ...patch };
  if (persist) {
    for (const key of Object.keys(patch) as (keyof State)[]) {
      if (key in PERSISTED) {
        try {
          localStorage.setItem(PERSISTED[key as PersistedKey], JSON.stringify(state[key]));
        } catch {
          // Storage full or blocked (private mode): the app keeps working for this session.
        }
      }
    }
  }
  listeners.forEach((l) => l());
}

/** Re-reads persisted state, e.g. after another tab changed it. Also used to reset tests. */
export function reloadFromStorage() {
  const loaded = loadPersisted();
  // The same place stays the same object, or lists worked out from it would start over.
  const isUnchanged = JSON.stringify(loaded.place) === JSON.stringify(state.place);
  setState({ ...loaded, ...(isUnchanged && { place: state.place }) }, false);
}

/** Kept launches alone, for the same reason as the forecast below. */
function reloadKept() {
  const { kept, schedule } = loadPersisted();
  setState({ kept, schedule }, false);
}

/** The forecast alone, so that lists worked out from the saved place aren't started over. */
export function reloadClouds() {
  setState({ clouds: loadPersisted().clouds }, false);
}

export function useStore<T>(selector: (s: State) => T): T {
  const [value, setValue] = useState(() => selector(state));
  useEffect(() => {
    const update = () => setValue(() => selector(state));
    update();
    return subscribe(update);
  }, []);
  return value;
}

// ---- Favorites -----------------------------------------------------------------------------------

export const isFavorite = (s: State, type: FavoriteType, refId: string) =>
  s.favorites.some((f) => favoriteKey(f.type, f.refId) === favoriteKey(type, refId));

export function setFavorite(type: FavoriteType, refId: string, displayName: string, favorite: boolean) {
  const others = state.favorites.filter((f) => favoriteKey(f.type, f.refId) !== favoriteKey(type, refId));
  setState({ favorites: favorite ? [...others, { type, refId, displayName, savedAt: Date.now() }] : others });
}

export function setPlace(place: Place | null) {
  setState({ place });
  dropUnwantedClouds();
}

export function updateSettings(patch: Partial<Settings>) {
  setState({ settings: { ...state.settings, ...patch } });
  dropUnwantedClouds();
}

function dropUnwantedClouds() {
  if (wantedClouds(state)) return;
  if (state.clouds || state.cloudsFailedAt !== null) setState({ clouds: null, cloudsFailedAt: null }, false);
  remove(PERSISTED.clouds);
}

let toastId = 0;
export function showToast(text: string) {
  setState({ toast: { id: ++toastId, text } }, false);
}

// ---- Refresh -------------------------------------------------------------------------------------

export const TTL_MS = CACHE_TTL_HOURS * 3_600_000;
const FETCH_TIMEOUT_MS = 15_000;

export const isCacheStale = (s: State, now: number) => s.lastRefresh !== null && now - s.lastRefresh > TTL_MS;
export const dataStatus = (s: State, now: number) => computeDataStatus(s.online, isCacheStale(s, now), s.lastResult?.kind === 'failed');

/** How the very first load is going, while there's nothing saved to show; null once there is, or when there's truly nothing. */
export function firstLoad(s: State): 'loading' | 'failed' | null {
  if (s.launches.length > 0) return null;
  if (s.refreshing || s.lastResult === null) return 'loading';
  return s.lastResult.kind === 'success' ? null : 'failed';
}

type NewLaunchHandler = (newLaunches: Launch[]) => void;
let onNewLaunches: NewLaunchHandler = () => {};
export const setNewLaunchHandler = (handler: NewLaunchHandler) => { onNewLaunches = handler; };

type LaunchUpdateHandler = (previous: Launch[], fetched: Launch[]) => void;
let onLaunchUpdate: LaunchUpdateHandler = () => {};
/** Runs just before fetched launches replace the cached ones, so it comes ahead of reminders for the new times. */
export const setLaunchUpdateHandler = (handler: LaunchUpdateHandler) => { onLaunchUpdate = handler; };

let lastFailure = 0;
let inFlight: Promise<RefreshResult> | null = null;

const ageOf = (s: State, now: number) => (s.lastRefresh === null ? Infinity : now - s.lastRefresh);
const isPastTtl = (s: State, now: number) =>
  ageOf(s, now) > (s.launches.some((l) => isSoon(l, now) || awaitingResult(l, now)) ? NEAR_LAUNCH_TTL_HOURS * 3_600_000 : TTL_MS);

/**
 * Fetches fresh data when forced, or when the cache is past the TTL (or holds a launch that has
 * just lifted off without a final status yet). The cache is only ever replaced on success —
 * a failed refresh keeps the old data and reports why.
 */
export function refresh(force = false): Promise<RefreshResult> {
  inFlight ??= doRefresh(force).finally(() => { inFlight = null; });
  return inFlight;
}

async function doRefresh(force: boolean): Promise<RefreshResult> {
  const now = Date.now();
  const retryMs = RETRY_AFTER_FAILURE_MINUTES * 60_000;
  // Results can take a while to be posted; without a floor every glance at the app would ask again.
  const justFlew = ageOf(state, now) > retryMs && state.launches.some((l) => awaitingResult(l, now, WATCH_AFTER_LAUNCH_HOURS));
  const needed = force || justFlew || isPastTtl(state, now);
  const last = state.lastResult;
  // A dropped connection is worth retrying as soon as there's a reason to; a struggling server isn't.
  const serverFailed = last?.kind === 'failed' && (last.reason === 'RATE_LIMITED' || last.reason === 'SERVER_ERROR');
  if (!force && serverFailed && now - lastFailure < retryMs) return finish(last);
  if (!needed) return finish({ kind: 'success' });
  if (!navigator.onLine) return finish({ kind: 'offline' });

  setState({ refreshing: true }, false);
  try {
    const response = await fetch(API_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (response.status === 429) return finish({ kind: 'failed', reason: 'RATE_LIMITED' });
    if (!response.ok) return finish({ kind: 'failed', reason: 'SERVER_ERROR' });
    const fetched = mapLaunchesResponse(await response.json());
    const refreshedAt = Date.now();
    const { results, schedule, lastRefresh } = state;
    const hadCache = state.launches.length > 0;
    // Kept ones too: a favorite that returns isn't new, and may have a new time.
    const previous = [...state.kept.map((k) => k.launch), ...state.launches];
    const previousIds = new Set(previous.map((l) => l.id));
    const found = applySchedule(applyKeptResults(keepFavorites(state.favorites, state.kept, state.launches, fetched, lastRefresh ?? 0), results), schedule);
    const gone = new Set(found.filter((k) => isLongFlown(k, refreshedAt)).map((k) => k.launch.id));
    const kept = found.filter((k) => !gone.has(k.launch.id));
    const launches = applyResults(mergeLaunches(state.launches, fetched, refreshedAt), results);
    onLaunchUpdate(previous, [...fetched, ...movedLaunches(kept)]);
    setState({
      // First, so that another tab never sees a launch in neither.
      kept,
      launches: withoutMoved(launches, kept, refreshedAt),
      lastRefresh: refreshedAt,
      ...(gone.size && { favorites: state.favorites.filter((f) => f.type !== 'LAUNCH' || !gone.has(f.refId)) }),
    });
    // On a first-ever fetch everything is "new"; that's not news worth a notification.
    if (hadCache) onNewLaunches(fetched.filter((l) => !previousIds.has(l.id)));
    return finish({ kind: 'success' });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') return finish({ kind: 'failed', reason: 'TIMEOUT' });
    if (e instanceof SyntaxError) return finish({ kind: 'failed', reason: 'MALFORMED_RESPONSE' });
    if (!navigator.onLine) return finish({ kind: 'offline' });
    return finish({ kind: 'failed', reason: 'UNKNOWN' });
  }
}

/** Kept launches the published schedule has a time for. */
const movedLaunches = (kept: KeptLaunch[]) => kept.filter((k) => k.listed).map((k) => k.launch);

/** Leaves out launches that seemed to have flown, but turn out to have been put off. */
function withoutMoved(launches: Launch[], kept: KeptLaunch[], now: number): Launch[] {
  const ids = new Set(movedLaunches(kept).filter((l) => !hasPassed(l, now)).map((l) => l.id));
  return launches.some((l) => ids.has(l.id)) ? launches.filter((l) => !ids.has(l.id)) : launches;
}

const PUBLISHED_TIMEOUT_MS = 10_000;

/** Not just "older than": a device clock that has since been corrected mustn't stop a check for hours. */
const isWithin = (time: number, now: number, ms: number) => Math.abs(now - time) < ms;

function areResultsDue(now: number): boolean {
  if (!state.launches.some((l) => lacksResult(l, now))) return false;
  if (state.resultsFailedAt !== null && isWithin(state.resultsFailedAt, now, RETRY_AFTER_FAILURE_MINUTES * 60_000)) return false;
  return !state.results
    || !(isWithin(state.results.updated, now, RESULTS_TTL_HOURS * 3_600_000) || isWithin(state.results.checkedAt, now, RESULTS_RECHECK_MINUTES * 60_000));
}

let resultsInFlight: Promise<void> | null = null;

/**
 * Looks up how saved launches ended, if any are missing that and there may be news. Fails quietly:
 * those launches simply go on saying the result isn't known.
 */
export function refreshResults(): Promise<void> {
  resultsInFlight ??= doRefreshResults().finally(() => { resultsInFlight = null; });
  return resultsInFlight;
}

async function doRefreshResults(): Promise<void> {
  if (!navigator.onLine || !areResultsDue(Date.now())) return;
  const signal = AbortSignal.timeout(PUBLISHED_TIMEOUT_MS);
  try {
    await inOneTab('spacewatch.results', signal, async () => {
      // The tab that went first may have just saved them.
      reloadResults();
      if (!areResultsDue(Date.now())) return;
      const response = await fetch(LAUNCH_RESULTS_URL, { signal });
      if (!response.ok) throw new Error(String(response.status));
      const fetched = readResults(await response.json(), Date.now());
      const saved = state.results;
      // GitHub's servers don't all update at once, so a later answer can be an older copy.
      keepResults(saved && saved.updated > fetched.updated ? { ...saved, checkedAt: fetched.checkedAt } : fetched);
      setState({ resultsFailedAt: null }, false);
    });
  } catch {
    if (navigator.onLine) setState({ resultsFailedAt: Date.now() }, false);
  }
}

function keepResults(results: LaunchResults) {
  const launches = applyResults(state.launches, results);
  setState({ results, kept: applyKeptResults(state.kept, results), ...(launches !== state.launches && { launches }) });
}

function reloadResults() {
  const { results } = loadPersisted();
  if (results && results.checkedAt !== state.results?.checkedAt) setState({ results, launches: applyResults(state.launches, results), kept: applyKeptResults(state.kept, results) }, false);
}

function isScheduleDue(now: number): boolean {
  const { favorites, kept, schedule, scheduleFailedAt } = state;
  const ids = new Set(favorites.filter((f) => f.type === 'LAUNCH').map((f) => f.refId));
  const missing = kept.filter((k) => ids.has(k.launch.id) && !isFinal(k.launch.status));
  if (!missing.length) return false;
  if (scheduleFailedAt !== null && isWithin(scheduleFailedAt, now, RETRY_AFTER_FAILURE_MINUTES * 60_000)) return false;
  if (!schedule) return true;
  // One made before a launch went missing can't say where it went, but the next one can.
  const wait = missing.some((k) => schedule.updated < k.seenAt) ? RESULTS_TTL_HOURS : SCHEDULE_TTL_HOURS;
  return !isWithin(schedule.updated, now, RESULTS_TTL_HOURS * 3_600_000) && !isWithin(schedule.checkedAt, now, wait * 3_600_000);
}

let scheduleInFlight: Promise<void> | null = null;

/** Looks up favorite launches the app no longer follows, if there are any. Fails as quietly as the results do. */
export function refreshSchedule(): Promise<void> {
  scheduleInFlight ??= doRefreshSchedule().finally(() => { scheduleInFlight = null; });
  return scheduleInFlight;
}

async function doRefreshSchedule(): Promise<void> {
  if (!navigator.onLine || !isScheduleDue(Date.now())) return;
  const signal = AbortSignal.timeout(PUBLISHED_TIMEOUT_MS);
  try {
    await inOneTab('spacewatch.schedule', signal, async () => {
      const saved = loadPersisted();
      if (saved.schedule && saved.schedule.checkedAt !== state.schedule?.checkedAt) setState(saved, false);
      if (!isScheduleDue(Date.now())) return;
      const response = await fetch(SCHEDULE_URL, { signal });
      if (!response.ok) throw new Error(String(response.status));
      const fetched = readSchedule(await response.json(), Date.now());
      keepSchedule(state.schedule && state.schedule.updated > fetched.updated ? { ...state.schedule, checkedAt: fetched.checkedAt } : fetched);
    });
  } catch {
    if (navigator.onLine) setState({ scheduleFailedAt: Date.now() }, false);
  }
}

function keepSchedule(schedule: LaunchResults) {
  const kept = applySchedule(state.kept, schedule);
  onLaunchUpdate(state.kept.map((k) => k.launch), movedLaunches(kept));
  setState({ kept, launches: withoutMoved(state.launches, kept, Date.now()), schedule });
  setState({ scheduleFailedAt: null }, false);
}

/**
 * The automatic check, on opening the app, coming back to it, and every few minutes. Results are
 * looked up first when they could spare Launch Library a request, and again for launches a refresh
 * has just found gone from the schedule. Whatever favorites are still missing after that are looked up last.
 */
export async function checkForUpdates(): Promise<void> {
  if (!isPastTtl(state, Date.now())) await refreshResults();
  await refresh();
  await refreshResults();
  await refreshSchedule();
}

export const MANUAL_REFRESH_MIN_MS = 800;

/**
 * The refresh buttons' action. A fetch often finishes in well under a second, which made the
 * spinner invisible and let every tap fire another request; this holds the busy state for at
 * least [MANUAL_REFRESH_MIN_MS], ignores taps meanwhile, then says how it went.
 */
export async function refreshNow(): Promise<void> {
  if (state.manualRefreshing) return;
  setState({ manualRefreshing: true }, false);
  const [result] = await Promise.all([refresh(true), new Promise((r) => setTimeout(r, MANUAL_REFRESH_MIN_MS))]);
  setState({ manualRefreshing: false }, false);
  void refreshResults().then(refreshSchedule);
  showToast(
    result.kind === 'success' ? 'Launch data updated'
      : result.kind === 'offline' ? "You're offline — showing previously saved data"
        : 'Refresh failed — showing previously saved data',
  );
}

function finish(result: RefreshResult): RefreshResult {
  if (result.kind === 'failed' && result !== state.lastResult) lastFailure = Date.now();
  setState({ refreshing: false, lastResult: result, online: navigator.onLine }, false);
  return result;
}

/** Wires browser events that keep state honest: connectivity and other tabs' writes. */
export function startStoreListeners() {
  window.addEventListener('online', () => {
    setState({ online: true, cloudsFailedAt: null, resultsFailedAt: null, scheduleFailedAt: null }, false);
    void checkForUpdates();
  });
  window.addEventListener('offline', () => setState({ online: false }, false));
  window.addEventListener('storage', (e) => {
    if (e.key === PERSISTED.clouds) reloadClouds();
    else if (e.key === PERSISTED.results) reloadResults();
    else if (e.key === PERSISTED.kept || e.key === PERSISTED.schedule) reloadKept();
    else if (e.key === null || Object.values(PERSISTED).includes(e.key as never)) reloadFromStorage();
  });
}

/** Current time, re-read every [intervalMs] so time-based filtering (upcoming vs past) stays true. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
