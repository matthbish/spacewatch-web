import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Favorite } from './domain';
import {
  REMINDER_GRACE_MS, checkReminders, dueReminders, getPermission, newLaunchMatches, notifyNewLaunches, requestPermission,
  requestPermissionForFavorite, showNotification as showLaunchNotification,
} from './notifications';
import { DEFAULT_SETTINGS, getState, reloadFromStorage, setState, updateSettings } from './store';
import { HOUR, launch } from './test-fixtures';

const fav = (type: Favorite['type'], refId: string): Favorite => ({ type, refId, displayName: refId, savedAt: 0 });

class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn(async () => { FakeNotification.permission = 'granted'; return 'granted' as const; });
  static instances: { title: string; options?: NotificationOptions }[] = [];
  onclick: (() => void) | null = null;
  constructor(title: string, options?: NotificationOptions) { FakeNotification.instances.push({ title, options }); }
}

beforeEach(() => {
  localStorage.clear();
  reloadFromStorage();
  FakeNotification.permission = 'default';
  FakeNotification.instances = [];
  FakeNotification.requestPermission.mockClear();
  vi.stubGlobal('Notification', FakeNotification);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dueReminders', () => {
  const now = Date.now();
  const l = launch({ net: now + 24 * HOUR });

  it('fires the 24h reminder at its due time for a favorited launch', () => {
    const due = dueReminders([l], [fav('LAUNCH', 'l1')], DEFAULT_SETTINGS, now, new Set());
    expect(due.map((d) => d.title)).toEqual(['Launching in 24 hours']);
  });

  it('fires for launches matched through an entity favorite', () => {
    expect(dueReminders([l], [fav('PROVIDER', '121')], DEFAULT_SETTINGS, now, new Set())).toHaveLength(1);
  });

  it('respects each lead-time toggle and the master switch', () => {
    const favs = [fav('LAUNCH', 'l1')];
    expect(dueReminders([l], favs, { ...DEFAULT_SETTINGS, notify24h: false }, now, new Set())).toEqual([]);
    expect(dueReminders([l], favs, { ...DEFAULT_SETTINGS, notificationsEnabled: false }, now, new Set())).toEqual([]);
    const soon = launch({ net: now + HOUR });
    expect(dueReminders([soon], favs, DEFAULT_SETTINGS, now, new Set()).map((d) => d.title)).toEqual(['Launching in 1 hour']);
    expect(dueReminders([soon], favs, { ...DEFAULT_SETTINGS, notify1h: false }, now, new Set())).toEqual([]);
  });

  it('skips untracked, final, not-yet-due, too-late, and already-sent reminders', () => {
    const favs = [fav('LAUNCH', 'l1')];
    expect(dueReminders([l], [], DEFAULT_SETTINGS, now, new Set())).toEqual([]);
    expect(dueReminders([launch({ net: now + 24 * HOUR, status: 'SUCCESS' })], favs, DEFAULT_SETTINGS, now, new Set())).toEqual([]);
    expect(dueReminders([launch({ net: now + 30 * HOUR })], favs, DEFAULT_SETTINGS, now, new Set())).toEqual([]);
    expect(dueReminders([launch({ net: now + 24 * HOUR - REMINDER_GRACE_MS - 1000 })], favs, DEFAULT_SETTINGS, now, new Set())).toEqual([]);
    const [first] = dueReminders([l], favs, DEFAULT_SETTINGS, now, new Set());
    expect(dueReminders([l], favs, DEFAULT_SETTINGS, now, new Set([first.key]))).toEqual([]);
  });

  it('gives a rescheduled launch a fresh reminder', () => {
    const favs = [fav('LAUNCH', 'l1')];
    const [first] = dueReminders([l], favs, DEFAULT_SETTINGS, now, new Set());
    const moved = launch({ net: l.net - 60_000 });
    expect(dueReminders([moved], favs, DEFAULT_SETTINGS, now, new Set([first.key]))).toHaveLength(1);
  });
});

describe('jellyfish reminders', () => {
  const net = Date.parse('2022-05-06T09:42:00Z');
  const l = launch({ net });
  const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
  const due = (before: number, settings = DEFAULT_SETTINGS, place: typeof orlando | null = orlando, favs: Favorite[] = [], of = l) =>
    dueReminders([of], favs, settings, net - before, new Set(), place).map((d) => d.title);

  it('covers candidates automatically, with a last nudge to get outside', () => {
    expect(due(24 * HOUR)).toEqual(['Possible jellyfish in 24 hours']);
    expect(due(HOUR)).toEqual(['Possible jellyfish in 1 hour']);
    expect(due(HOUR / 4)).toEqual(['Possible jellyfish in 15 minutes']);
  });
  it('replaces the ordinary reminder instead of doubling it', () => {
    expect(due(HOUR, DEFAULT_SETTINGS, orlando, [fav('LAUNCH', 'l1')])).toEqual(['Possible jellyfish in 1 hour']);
  });
  it('stays quiet without a place or when switched off', () => {
    expect(due(HOUR, DEFAULT_SETTINGS, null)).toEqual([]);
    expect(due(HOUR, { ...DEFAULT_SETTINGS, notifyJellyfish: false })).toEqual([]);
    expect(due(HOUR, { ...DEFAULT_SETTINGS, notifyJellyfish: false }, orlando, [fav('LAUNCH', 'l1')])).toEqual(['Launching in 1 hour']);
  });
  it('never counts down to a launch with only a date', () => {
    const dateOnly = launch({ net, netPrecision: 'DAY', netIsPrecise: false });
    expect(due(HOUR, DEFAULT_SETTINGS, null, [fav('LAUNCH', 'l1')], dateOnly)).toEqual([]);
  });
});

describe('newLaunchMatches', () => {
  const l = launch();
  it('matches new launches to entity favorites only', () => {
    expect(newLaunchMatches([l], [fav('ROCKET', '164')], DEFAULT_SETTINGS)).toEqual([l]);
    expect(newLaunchMatches([l], [fav('LAUNCH', 'l1')], DEFAULT_SETTINGS)).toEqual([]);
  });
  it('respects the new-launch setting and the master switch', () => {
    expect(newLaunchMatches([l], [fav('ROCKET', '164')], { ...DEFAULT_SETTINGS, notifyNewFavoriteMatches: false })).toEqual([]);
    expect(newLaunchMatches([l], [fav('ROCKET', '164')], { ...DEFAULT_SETTINGS, notificationsEnabled: false })).toEqual([]);
  });
});

describe('notifyNewLaunches', () => {
  const matches = (n: number) => Array.from({ length: n }, (_, i) => launch({ id: `n${i}`, missionName: `Mission ${i}` }));
  beforeEach(() => {
    FakeNotification.permission = 'granted';
    setState({ favorites: [fav('PROVIDER', '121')] });
  });
  it('names each of a couple, but folds a pile into one', async () => {
    notifyNewLaunches(matches(2));
    await vi.waitFor(() => expect(FakeNotification.instances.map((n) => n.title)).toEqual(['New launch added', 'New launch added']));
    FakeNotification.instances = [];
    notifyNewLaunches(matches(9));
    await vi.waitFor(() => expect(FakeNotification.instances).toHaveLength(1));
    expect(FakeNotification.instances[0]).toMatchObject({ title: '9 new launches added', options: { body: 'Mission 0, Mission 1, and 7 more', data: { url: expect.stringMatching(/#\/$/) } } });
  });
  it('does not announce one that has already flown', () => {
    expect(newLaunchMatches([launch({ net: Date.now() - HOUR })], [fav('PROVIDER', '121')], DEFAULT_SETTINGS)).toEqual([]);
  });
});

describe('a worker still installing', () => {
  it('is waited for, so the first visit’s reminder is not lost', async () => {
    FakeNotification.permission = 'granted';
    const showNotification = vi.fn(async () => {});
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: null }), ready: Promise.resolve({ active: {}, showNotification }) } });
    await showLaunchNotification('Launching in 1 hour', launch());
    expect(showNotification).toHaveBeenCalledWith('Launching in 1 hour', expect.objectContaining({ tag: 'l1:Launching in 1 hour' }));
    expect(FakeNotification.instances).toHaveLength(0);
  });
});

describe('permission', () => {
  it('reports unsupported browsers', () => {
    vi.unstubAllGlobals();
    // jsdom has no Notification API, which is exactly the unsupported-browser case.
    expect(getPermission()).toBe('unsupported');
  });

  it('asks on favorite only when reminders are on and the user has not decided yet', async () => {
    updateSettings({ notificationsEnabled: false });
    requestPermissionForFavorite();
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    updateSettings({ notificationsEnabled: true });
    FakeNotification.permission = 'denied';
    requestPermissionForFavorite();
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    FakeNotification.permission = 'default';
    requestPermissionForFavorite();
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
  });

  it('returns the resulting permission after a request', async () => {
    expect(await requestPermission()).toBe('granted');
  });
});

describe('checkReminders', () => {
  it('shows a due reminder once, even across repeated checks', async () => {
    FakeNotification.permission = 'granted';
    const now = Date.now();
    setState({ launches: [launch({ net: now + HOUR })], favorites: [fav('LAUNCH', 'l1')] });
    checkReminders(getState(), now);
    checkReminders(getState(), now + 30_000);
    await vi.waitFor(() => expect(FakeNotification.instances).toHaveLength(1));
    expect(FakeNotification.instances[0].title).toBe('Launching in 1 hour');
    expect(FakeNotification.instances[0].options?.data).toEqual({ url: expect.stringContaining('#/launch/l1') });
  });

  it('does nothing without permission', async () => {
    FakeNotification.permission = 'denied';
    const now = Date.now();
    setState({ launches: [launch({ net: now + HOUR })], favorites: [fav('LAUNCH', 'l1')] });
    checkReminders(getState(), now);
    await new Promise((r) => setTimeout(r, 10));
    expect(FakeNotification.instances).toHaveLength(0);
  });
});
