import { useEffect, useState } from 'preact/hooks';
import {
  type Favorite, type Launch, type Net, type NetChange,
  byNet, formatClock, formatNet, hasClockTime, hasPassed, isFinal, isNarrower, isTracked, launchMatchesEntity, netChange, timeReached,
} from './domain';
import { type Place, type Sighting, compass, sightingFor } from './jellyfish';
import { paths } from './router';
import { type Settings, type State, getState, subscribe } from './store';

export type NotificationPermissionState = 'unsupported' | 'default' | 'granted' | 'denied';

export const LEADS = [
  { id: 'H24', ms: 24 * 3_600_000, title: 'Launching in 24 hours', setting: 'notify24h' },
  { id: 'H1', ms: 3_600_000, title: 'Launching in 1 hour', setting: 'notify1h' },
] as const;

/** A jellyfish is over in minutes, so it also gets a nudge with just enough time to get outside. */
const JELLYFISH_LEADS = [
  { id: 'H24', ms: 24 * 3_600_000, title: 'Possible jellyfish in 24 hours', setting: 'notify24h' },
  { id: 'H1', ms: 3_600_000, title: 'Possible jellyfish in 1 hour', setting: 'notify1h' },
  { id: 'M15', ms: 15 * 60_000, title: 'Possible jellyfish in 15 minutes', setting: 'notifyJellyfish' },
] as const;

const REMINDER_TITLES = [...LEADS, ...JELLYFISH_LEADS].map((lead) => lead.title);

export const lookText = (s: Sighting) => `Look ${compass(s.bearing)} around ${formatClock(s.start)}`;

/**
 * How late a reminder may still fire. Browsers can't wake a closed site on a schedule (the
 * Notification Triggers API never shipped), so reminders only fire while SpaceWatch is open.
 * ponytail: a reminder missed by more than this is skipped rather than sent late with a wrong
 * "24 hours" title; upgrade path is Periodic Background Sync for installed Chromium PWAs.
 */
export const REMINDER_GRACE_MS = 10 * 60_000;
const CHECK_INTERVAL_MS = 30_000;
const SENT_KEY = 'spacewatch.sentReminders';

export function getPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission as NotificationPermissionState;
}

/** iOS/iPadOS only exposes web notifications to sites added to the Home Screen. */
export function needsHomeScreenInstall(): boolean {
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return iOS && getPermission() === 'unsupported';
}

const PERMISSION_EVENT = 'spacewatch:permission';

export async function requestPermission(): Promise<NotificationPermissionState> {
  if (getPermission() !== 'default') return getPermission();
  try {
    await Notification.requestPermission();
  } catch {
    // Older Safari only supports the callback form; the result is read back below either way.
  }
  window.dispatchEvent(new Event(PERMISSION_EVENT));
  return getPermission();
}

/**
 * Called when the user favorites something — the moment reminders become relevant — rather
 * than on page load. Only asks once (browsers remember "denied"), and only if reminders are on.
 */
export function requestPermissionForFavorite() {
  if (getState().settings.notificationsEnabled && getPermission() === 'default') void requestPermission();
}

/** Tracks permission live: covers our own prompt, and the user changing it in site settings. */
export function usePermission(): NotificationPermissionState {
  const [permission, setPermission] = useState(getPermission);
  useEffect(() => {
    const update = () => setPermission(getPermission());
    let status: PermissionStatus | null = null;
    navigator.permissions?.query({ name: 'notifications' as PermissionName })
      .then((s) => { status = s; s.onchange = update; })
      .catch(() => {});
    window.addEventListener(PERMISSION_EVENT, update);
    document.addEventListener('visibilitychange', update);
    return () => {
      if (status) status.onchange = null;
      window.removeEventListener(PERMISSION_EVENT, update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return permission;
}

const WORKER_WAIT_MS = 10_000;

async function notify(title: string, body: string, tag: string, path: string, renotify = false) {
  if (getPermission() !== 'granted') return;
  const url = `${import.meta.env.BASE_URL}${path}`;
  // TypeScript's DOM types leave out renotify.
  const options: NotificationOptions & { renotify: boolean } = {
    body,
    icon: `${import.meta.env.BASE_URL}icons/icon-192.png`,
    badge: `${import.meta.env.BASE_URL}icons/favicon-64.png`,
    tag,
    renotify,
    data: { url },
  };
  try {
    // Mobile Chrome only allows notifications via a service worker registration, and on a first
    // visit the worker can't show any until it finishes installing.
    let registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
    if (registration && !registration.active) {
      registration = await Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((r) => setTimeout(r, WORKER_WAIT_MS))]);
    }
    if (registration) {
      await registration.showNotification(title, options);
      return;
    }
    const n = new Notification(title, options);
    n.onclick = () => { window.focus(); location.href = url; };
  } catch {
    // Permission withdrawn meanwhile, or a browser that only allows the worker's kind.
  }
}

const launchTag = (launch: Launch, title: string) => `${launch.id}:${title}`;

export const showNotification = (title: string, launch: Launch, sighting: Sighting | null = null) => notify(
  title, [sighting && lookText(sighting), launch.missionName, launch.rocketName].filter(Boolean).join(' · '),
  launchTag(launch, title), paths.launch(launch.id),
);

export interface DueReminder { key: string; launch: Launch; title: string; sighting: Sighting | null }

/** Pure: which reminders should fire right now, given what has already been sent. */
export function dueReminders(
  launches: Launch[], favorites: Favorite[], settings: Settings, now: number, sent: Set<string>,
  place: Place | null = null,
): DueReminder[] {
  if (!settings.notificationsEnabled) return [];
  return launches
    .filter((l) => !isFinal(l.status) && l.net > now && hasClockTime(l))
    .map((launch) => ({ launch, sighting: settings.notifyJellyfish ? sightingFor(launch, place) : null }))
    .filter(({ launch, sighting }) => sighting || isTracked(launch, favorites))
    .flatMap(({ launch, sighting }) => (sighting ? JELLYFISH_LEADS : LEADS)
      .filter((lead) => settings[lead.setting])
      .map((lead) => ({ lead, dueAt: launch.net - lead.ms }))
      .filter(({ dueAt }) => dueAt <= now && now - dueAt <= REMINDER_GRACE_MS)
      // Keyed by net time too, so a rescheduled launch gets a fresh reminder.
      .map(({ lead }) => ({ key: `${launch.id}:${lead.id}:${launch.net}`, launch, title: lead.title, sighting }))
      .filter((r) => !sent.has(r.key)));
}

/** Pure: new launches that match a favorited rocket/provider/site/region. */
export function newLaunchMatches(newLaunches: Launch[], favorites: Favorite[], settings: Settings, now = Date.now()): Launch[] {
  if (!settings.notificationsEnabled || !settings.notifyNewFavoriteMatches) return [];
  const entities = favorites.filter((f) => f.type !== 'LAUNCH');
  return newLaunches.filter((l) => !hasPassed(l, now) && entities.some((f) => launchMatchesEntity(l, f.type, f.refId)));
}

/** After a week or two away there can be a dozen; past this they arrive as one. */
const MAX_SEPARATE = 2;

export function notifyNewLaunches(newLaunches: Launch[]) {
  const { favorites, settings } = getState();
  const matches = newLaunchMatches(newLaunches, favorites, settings);
  if (matches.length <= MAX_SEPARATE) {
    matches.forEach((l) => void showNotification('New launch added', l));
    return;
  }
  const more = matches.length - MAX_SEPARATE;
  void notify(`${matches.length} new launches added`, `${matches.slice(0, MAX_SEPARATE).map((l) => l.missionName).join(', ')}, and ${more} more`, 'new-launches', paths.home);
}

// ---- Launch time changes -------------------------------------------------------------------------

const KNOWN_TIMES_KEY = 'spacewatch.knownTimes';

/**
 * The time the user can be taken to know, for tracked launches where that isn't simply the cached
 * one. Small shifts are ignored but don't move it, so several of them still add up to an alert.
 */
export type KnownTimes = Record<string, Net>;

export interface TimeChange { launch: Launch; change: NetChange; sighting: Sighting | null; lostSighting: boolean }

const FLYING = new Set<Launch['status']>(['IN_FLIGHT', 'DEPLOYED']);

/** Pure: which launches changed time in a way worth saying, and what the user knows from here on. */
export function launchTimeChanges(
  previous: Launch[], fetched: Launch[], favorites: Favorite[], place: Place | null, known: KnownTimes, now: number,
): { changes: TimeChange[]; known: KnownTimes } {
  const before = new Map(previous.map((l) => [l.id, l]));
  const next: KnownTimes = {};
  const changes: TimeChange[] = [];
  for (const launch of fetched) {
    const old = before.get(launch.id);
    // Net 0 is a date that couldn't be read; a missing precision is a cache from before it was kept.
    if (!old || !old.net || old.netPrecision === undefined || isFinal(old.status) || isFinal(launch.status)) continue;
    const seen = sightingFor(old, place);
    if (!seen && !isTracked(launch, favorites)) continue;
    const from = known[launch.id] ?? { net: old.net, netPrecision: old.netPrecision };
    const to: Net = { net: launch.net, netPrecision: launch.netPrecision };
    const same = old.net === to.net && old.netPrecision === to.netPrecision;
    const over = FLYING.has(launch.status) || hasPassed(launch, now) || timeReached(launch, now);
    const change = same || over ? null : netChange(from, to, now, launch.padLon);
    if (change) {
      const sighting = seen && sightingFor(launch, place);
      changes.push({ launch, change, sighting, lostSighting: !!seen && !sighting && hasClockTime(launch) });
    }
    const knows = change || (!over && isNarrower(to, from)) ? to : from;
    // Kept through the refresh that settles it, for any other tab still working from the old time.
    if (!same || knows.net !== to.net || knows.netPrecision !== to.netPrecision) next[launch.id] = knows;
  }
  return { changes: changes.sort((a, b) => byNet(a.launch, b.launch)), known: next };
}

const CHANGE_TITLES: Record<NetChange, string> = {
  DELAYED: 'Launch delayed',
  MOVED_UP: 'Launch moved up',
  TIME_SET: 'Launch time set',
  DATE_SET: 'Launch date set',
  TIME_UNSET: 'Launch time no longer set',
  DATE_UNSET: 'Launch date no longer set',
};

export function timeChangeText({ launch, change, sighting, lostSighting }: TimeChange): { title: string; body: string } {
  const when = formatNet(launch, true).replace(/^Week/, 'week');
  const isSet = change === 'TIME_SET' || change === 'DATE_SET';
  return {
    title: CHANGE_TITLES[change],
    body: [
      launch.missionName, isSet ? when : `Now expected ${when}`,
      sighting && lookText(sighting), lostSighting && 'Jellyfish no longer expected',
    ].filter(Boolean).join(' · '),
  };
}

function readKnownTimes(): KnownTimes {
  try {
    const saved = JSON.parse(localStorage.getItem(KNOWN_TIMES_KEY) ?? '{}') as Record<string, Net | null>;
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, Net] => Number.isFinite(e[1]?.net)));
  } catch {
    return {};
  }
}

function writeKnownTimes(known: KnownTimes) {
  try {
    if (Object.keys(known).length) localStorage.setItem(KNOWN_TIMES_KEY, JSON.stringify(known));
    else localStorage.removeItem(KNOWN_TIMES_KEY);
  } catch {
    // Storage blocked: small shifts just won't add up.
  }
}

const changeTag = (launch: Launch) => launchTag(launch, 'time');

async function closeNotifications(tags: string[]) {
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const shown = await registration?.getNotifications?.().catch(() => []);
  shown?.filter((n) => tags.includes(n.tag)).forEach((n) => n.close());
}

export function notifyTimeChanges(previous: Launch[], fetched: Launch[], now = Date.now()) {
  const { favorites, settings, place, launches, kept } = getState();
  if (!settings.notificationsEnabled || !settings.notifyTimeChanges || getPermission() !== 'granted') {
    writeKnownTimes({});
    return;
  }
  const watchFrom = settings.notifyJellyfish ? place : null;
  // Shared through localStorage, and written first, so a second tab refreshing alongside finds nothing left to say.
  const saved = readKnownTimes();
  const { changes, known } = launchTimeChanges(previous, fetched, favorites, watchFrom, saved, now);
  // Nothing was heard about the rest this time, so what's known of those still being followed stands.
  const others = new Set([...launches, ...kept.map((k) => k.launch)].map((l) => l.id));
  fetched.forEach((l) => others.delete(l.id));
  writeKnownTimes({ ...Object.fromEntries(Object.entries(saved).filter(([id]) => others.has(id))), ...known });
  if (changes.length > MAX_SEPARATE) {
    const more = changes.length - MAX_SEPARATE;
    void notify(`${changes.length} launch times changed`, `${changes.slice(0, MAX_SEPARATE).map((c) => c.launch.missionName).join(', ')}, and ${more} more`, 'time-changes', paths.home, true);
    // The summary names no times, so earlier alerts for these launches would be left showing wrong ones.
    void closeNotifications(changes.map((c) => changeTag(c.launch)));
    return;
  }
  // The alert already gives the new time; a reminder falling due at the same moment would only repeat it.
  const sent = readSent();
  markSent(sent, dueReminders(changes.map((c) => c.launch), favorites, settings, now, new Set(sent.keys()), place), now);
  // One already on screen counts down to the old time.
  void closeNotifications(changes.flatMap((c) => REMINDER_TITLES.map((title) => launchTag(c.launch, title))));
  changes.forEach((c) => {
    const { title, body } = timeChangeText(c);
    // One tag per launch, so a second change replaces the first, whose time is now wrong.
    void notify(title, body, changeTag(c.launch), paths.launch(c.launch.id), true);
  });
}

// ---- Reminders -----------------------------------------------------------------------------------

function readSent(): Map<string, number> {
  try {
    return new Map(Object.entries(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, number>));
  } catch {
    return new Map();
  }
}

function markSent(sent: Map<string, number>, reminders: DueReminder[], now: number) {
  if (!reminders.length) return;
  reminders.forEach((r) => sent.set(r.key, now));
  const weekAgo = now - 7 * 86_400_000;
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(Object.fromEntries([...sent].filter(([, t]) => t > weekAgo))));
  } catch {
    // Storage blocked: worst case a reminder could repeat in another tab.
  }
}

export function checkReminders(s: State = getState(), now = Date.now()) {
  if (getPermission() !== 'granted') return;
  // Shared through localStorage so two open tabs never both fire the same reminder.
  const sent = readSent();
  const due = dueReminders(s.launches, s.favorites, s.settings, now, new Set(sent.keys()), s.place);
  markSent(sent, due, now);
  due.forEach((r) => void showNotification(r.title, r.launch, r.sighting));
}

export function startReminderLoop() {
  checkReminders();
  setInterval(checkReminders, CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => checkReminders());
  subscribe(() => checkReminders());
}
