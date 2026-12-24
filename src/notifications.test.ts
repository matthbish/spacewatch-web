import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Favorite, Launch } from './domain';
import {
  REMINDER_GRACE_MS, checkReminders, dueReminders, getPermission, launchTimeChanges, newLaunchMatches, notifyNewLaunches,
  notifyTimeChanges, requestPermission, timeChangeText,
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

describe('launch time changes', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  const at = (iso: string, more: Partial<Launch> = {}) => launch({ net: Date.parse(iso), ...more });
  const favs = [fav('LAUNCH', 'l1')];
  const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
  const run = (old: Launch[], next: Launch[], known = {}, favorites = favs, place: typeof orlando | null = null) =>
    launchTimeChanges(old, next, favorites, place, known, now);
  const kinds = (...args: Parameters<typeof run>) => run(...args).changes.map((c) => c.change);
  const soon = '2027-01-01T18:00Z';

  it('covers launches tracked directly or through an entity, and no others', () => {
    const [old, next] = [[at(soon)], [at('2027-01-01T19:00Z')]];
    expect(kinds(old, next)).toEqual(['DELAYED']);
    expect(kinds(old, next, {}, [fav('REGION', 'USA:FL')])).toEqual(['DELAYED']);
    expect(kinds(old, next, {}, [])).toEqual([]);
  });

  it('adds small shifts up, until they are worth saying', () => {
    const first = run([at(soon)], [at('2027-01-01T18:03Z')]);
    expect(first).toMatchObject({ changes: [], known: { l1: { net: Date.parse(soon) } } });
    const unchanged = run([at('2027-01-01T18:03Z')], [at('2027-01-01T18:03Z')], first.known);
    expect(unchanged).toMatchObject({ changes: [], known: first.known });
    const second = run([at('2027-01-01T18:03Z')], [at('2027-01-01T18:06Z')], unchanged.known);
    expect(second.changes).toHaveLength(1);
    expect(kinds([at('2027-01-01T18:06Z')], [at('2027-01-01T18:08Z')], second.known)).toEqual([]);
  });

  it('forgets a shift that was undone, and one for a launch no longer tracked or listed', () => {
    const { known } = run([at(soon)], [at('2027-01-01T18:03Z')]);
    const undone = run([at('2027-01-01T18:03Z')], [at(soon)], known);
    expect(undone.changes).toEqual([]);
    expect(run([at(soon)], [at(soon)], undone.known)).toEqual({ changes: [], known: {} });
    expect(run([at('2027-01-01T18:03Z')], [at('2027-01-01T18:04Z')], known, []).known).toEqual({});
    expect(run([at('2027-01-01T18:03Z')], [], known).known).toEqual({});
  });

  it('measures from the better-known time once one is given', () => {
    const { known } = run([at(soon, { netPrecision: 'HR' })], [at('2027-01-01T18:20Z')]);
    expect(kinds([at('2027-01-01T18:20Z')], [at('2027-01-01T18:50Z')], known)).toEqual(['DELAYED']);
  });

  it('says nothing about a launch that has gone, or whose liftoff time was corrected', () => {
    const past = [at('2027-01-01T11:00Z')];
    expect(kinds(past, [at('2027-01-01T11:20Z')])).toEqual([]);
    expect(kinds(past, [at('2027-01-01T11:20Z', { status: 'SUCCESS' })])).toEqual([]);
    expect(kinds(past, [at('2027-01-01T12:20Z', { status: 'IN_FLIGHT' })])).toEqual([]);
    expect(kinds([at('2027-01-01T11:00Z', { status: 'SUCCESS' })], [at('2027-01-05T11:20Z')])).toEqual([]);
  });

  it('reports a scrub or a hold given a new time, measured from the last one known', () => {
    expect(kinds([at('2027-01-01T11:00Z')], [at('2027-01-02T11:00Z')])).toEqual(['DELAYED']);
    const slipped = run([at('2027-01-01T11:00Z')], [at('2027-01-01T11:50Z', { status: 'HOLD' })]);
    expect(slipped.changes).toEqual([]);
    expect(kinds([at('2027-01-01T11:50Z', { status: 'HOLD' })], [at('2027-01-01T12:04Z', { status: 'HOLD' })], slipped.known)).toEqual(['DELAYED']);
    expect(kinds([at(soon)], [at(soon, { status: 'HOLD' })])).toEqual([]);
  });

  it('does not guess about new launches, unreadable dates, or a cache without precisions', () => {
    expect(kinds([], [at(soon)])).toEqual([]);
    expect(kinds([at(soon, { net: 0 })], [at(soon)])).toEqual([]);
    expect(kinds([at(soon)], [at(soon, { net: 0 })])).toEqual([]);
    const old = at('2027-01-31T00:00Z') as Partial<Launch>;
    delete old.netPrecision;
    expect(kinds([old as Launch], [at('2027-01-31T00:00Z', { netPrecision: 'M' })])).toEqual([]);
  });

  describe('for jellyfish candidates', () => {
    const net = Date.parse('2022-05-06T09:42:00Z');
    const candidate = launch({ net });
    const then = net - 10 * HOUR;
    const watch = (next: Launch, favorites: Favorite[] = []) => launchTimeChanges([candidate], [next], favorites, orlando, {}, then).changes;

    it('says where to look at the new time', () => {
      const [c] = watch(launch({ net: net + 6 * 60_000 }));
      expect(timeChangeText(c)).toMatchObject({ title: 'Launch delayed', body: expect.stringMatching(/^Starlink Group 10-1 · Now expected May 6.* · Look \w+ around /) });
    });
    it('says when the show is off', () => {
      const [c] = watch(launch({ net: net + 6 * HOUR }));
      expect(timeChangeText(c).body).toMatch(/Jellyfish no longer expected$/);
    });
    it('does not write one off just because its time is open again', () => {
      const [c] = watch(launch({ net: Date.parse('2022-05-06T00:00:00Z'), netPrecision: 'DAY' }));
      expect(timeChangeText(c)).toEqual({ title: 'Launch time no longer set', body: 'Starlink Group 10-1 · Now expected May 6' });
    });
    it('leaves alone a launch the user never saw as one', () => {
      expect(launchTimeChanges([launch({ net: net + 6 * HOUR })], [candidate], [], orlando, {}, then).changes).toEqual([]);
    });
  });

  it.each([
    [{ netPrecision: 'M', net: Date.parse('2027-02-28T00:00Z') }, 'Launch delayed', 'Now expected February 2027'],
    [{ netPrecision: 'WK', net: Date.parse('2027-02-08T00:00Z') }, 'Launch delayed', 'Now expected week of Feb 8'],
    [{ netPrecision: 'M', net: Date.parse('2027-01-31T00:00Z') }, 'Launch date no longer set', 'Now expected January 2027'],
  ])('words the new date only as precisely as it is known', (next, title, when) => {
    const [c] = run([at('2027-01-10T18:00Z')], [launch(next)]).changes;
    expect(timeChangeText(c)).toEqual({ title, body: `Starlink Group 10-1 · ${when}` });
  });
  it('calls a scrub to the next day, time to come, a delay, wherever the site is', () => {
    const next = (padLon: number | null) => run([at('2027-01-03T18:00Z')], [at('2027-01-04T00:00Z', { netPrecision: 'DAY', padLon })]).changes.map((c) => c.change);
    expect(next(-80.6)).toEqual(['DELAYED']);
    expect(next(177.9)).toEqual(['TIME_UNSET']); // 18:00 UTC is already the 4th in New Zealand
    expect(next(null)).toEqual(['TIME_UNSET']);
  });
  it('words a first firm time without calling it a change', () => {
    const [c] = run([at('2027-01-31T00:00Z', { netPrecision: 'M' })], [at('2027-01-12T18:00Z')]).changes;
    expect(timeChangeText(c)).toEqual({ title: 'Launch time set', body: expect.stringMatching(/^Starlink Group 10-1 · Jan 1[23], /) });
  });
});

describe('notifyTimeChanges', () => {
  const now = Date.now();
  const old = launch({ net: now + 5 * HOUR });
  const next = launch({ net: now + 6 * HOUR });
  const settle = () => new Promise((r) => setTimeout(r, 10));
  beforeEach(() => {
    FakeNotification.permission = 'granted';
    setState({ favorites: [fav('PROVIDER', '121')] });
  });

  it('opens the launch, and says it once even if other tabs fetched the same change', async () => {
    for (let tab = 0; tab < 3; tab++) notifyTimeChanges([old], [next], now);
    await settle();
    expect(FakeNotification.instances).toEqual([{
      title: 'Launch delayed',
      options: expect.objectContaining({ tag: 'l1:time', renotify: true, data: { url: expect.stringContaining('#/launch/l1') } }),
    }]);
  });

  it('folds several into one', async () => {
    const many = (net: number) => Array.from({ length: 4 }, (_, i) => launch({ id: `n${i}`, missionName: `Mission ${i}`, net: net + i }));
    notifyTimeChanges(many(old.net), many(next.net), now);
    await settle();
    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0]).toMatchObject({ title: '4 launch times changed', options: { body: 'Mission 0, Mission 1, and 2 more', data: { url: expect.stringMatching(/#\/$/) } } });
  });

  it('takes down an earlier alert for a launch the summary now covers, and no other', async () => {
    const shown = ['n0:time', 'other:time', 'n0:Launching in 1 hour'].map((tag) => ({ tag, close: vi.fn() }));
    const showNotification = vi.fn(async () => {});
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: {}, showNotification, getNotifications: async () => shown }) } });
    const many = (net: number) => [0, 1, 2].map((i) => launch({ id: `n${i}`, net }));
    notifyTimeChanges(many(old.net), many(next.net), now);
    await settle();
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(shown.map((n) => n.close.mock.calls.length)).toEqual([1, 0, 0]);
  });

  it('takes down a reminder that counted down to the old time', async () => {
    const shown = ['l1:Launching in 1 hour', 'l1:Possible jellyfish in 1 hour', 'l1:New launch added', 'l2:Launching in 1 hour'].map((tag) => ({ tag, close: vi.fn() }));
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: {}, showNotification: vi.fn(async () => {}), getNotifications: async () => shown }) } });
    notifyTimeChanges([old], [next], now);
    await settle();
    expect(shown.map((n) => n.close.mock.calls.length)).toEqual([1, 1, 0, 0]);
  });

  it('remembers the known time of a launch that is not in this update, while it is still followed', async () => {
    const small = launch({ net: old.net + 2 * 60_000 });
    setState({ launches: [old] });
    notifyTimeChanges([old], [small], now);
    setState({ launches: [], kept: [{ launch: small, seenAt: now, listed: false }] });
    notifyTimeChanges([small], [], now);
    notifyTimeChanges([small], [launch({ net: old.net + 6 * 60_000 })], now);
    await settle();
    expect(FakeNotification.instances.map((n) => n.title)).toEqual(['Launch delayed']);
    setState({ kept: [] });
    notifyTimeChanges([], [], now);
    expect(localStorage.getItem('spacewatch.knownTimes')).toBeNull();
  });

  it('stands in for a reminder due at the same moment', async () => {
    const moved = launch({ net: now + HOUR });
    notifyTimeChanges([old], [moved], now);
    setState({ launches: [moved] });
    checkReminders(getState(), now);
    await settle();
    expect(FakeNotification.instances.map((n) => n.title)).toEqual(['Launch moved up']);
  });
  it('leaves later reminders to come as usual', async () => {
    notifyTimeChanges([launch({ net: now + 30 * HOUR })], [launch({ net: now + 26 * HOUR })], now);
    setState({ launches: [launch({ net: now + 26 * HOUR })] });
    checkReminders(getState(), now + 2 * HOUR);
    await settle();
    expect(FakeNotification.instances.map((n) => n.title)).toEqual(['Launch moved up', 'Launching in 24 hours']);
  });

  it.each([
    ['the setting off', () => updateSettings({ notifyTimeChanges: false })],
    ['notifications off', () => updateSettings({ notificationsEnabled: false })],
    ['no permission', () => { FakeNotification.permission = 'default'; }],
  ])('is silent with %s, never asks, and holds nothing back for later', async (_, off) => {
    localStorage.setItem('spacewatch.knownTimes', JSON.stringify({ l1: { net: 1, netPrecision: 'MIN' } }));
    off();
    notifyTimeChanges([old], [next], now);
    await settle();
    expect(FakeNotification.instances).toEqual([]);
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem('spacewatch.knownTimes')).toBeNull();
  });

  it.each(['{broken', 'null', '[]', '{"l1":null}', '{"l1":{"net":"x"}}'])('survives a damaged record: %s', async (saved) => {
    localStorage.setItem('spacewatch.knownTimes', saved);
    notifyTimeChanges([old], [next], now);
    await settle();
    expect(FakeNotification.instances).toHaveLength(1);
  });

  it('follows the jellyfish setting for launches that are only candidates', async () => {
    const net = Date.parse('2022-05-06T09:42:00Z');
    const change = () => notifyTimeChanges([launch({ net })], [launch({ net: net + 6 * 60_000 })], net - 10 * HOUR);
    setState({ favorites: [], place: { name: 'Orlando, FL', lat: 28.54, lon: -81.38 } });
    updateSettings({ notifyJellyfish: false });
    change();
    await settle();
    expect(FakeNotification.instances).toHaveLength(0);
    updateSettings({ notifyJellyfish: true });
    change();
    await settle();
    expect(FakeNotification.instances).toHaveLength(1);
  });
});
