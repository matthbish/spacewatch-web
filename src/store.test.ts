import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS, MANUAL_REFRESH_MIN_MS, TTL_MS, checkForUpdates, getState, isCacheStale, isFavorite, refresh, refreshNow, refreshResults, refreshSchedule,
  reloadFromStorage, setFavorite, setLaunchUpdateHandler, setNewLaunchHandler, setPlace, setState, startStoreListeners, updateSettings,
} from './store';
import { API_URL, LAUNCH_RESULTS_URL, SCHEDULE_URL } from './config';
import { keptState } from './kept';
import { HOUR, launch, launchDto } from './test-fixtures';

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
}

function mockFetch(impl: () => Promise<Response>) {
  const fn = vi.fn(impl);
  vi.stubGlobal('fetch', fn);
  return fn;
}

const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => {
  localStorage.clear();
  reloadFromStorage();
  setState({ refreshing: false, manualRefreshing: false, lastResult: null, online: true, toast: null, resultsFailedAt: null, scheduleFailedAt: null }, false);
  setNewLaunchHandler(() => {});
  setLaunchUpdateHandler(() => {});
  setOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('persistence', () => {
  it('persists favorites across a reload', () => {
    setFavorite('ROCKET', '164', 'Falcon 9', true);
    reloadFromStorage();
    expect(isFavorite(getState(), 'ROCKET', '164')).toBe(true);
    setFavorite('ROCKET', '164', 'Falcon 9', false);
    reloadFromStorage();
    expect(getState().favorites).toEqual([]);
  });

  it('does not duplicate a favorite toggled on twice', () => {
    setFavorite('LAUNCH', 'l1', 'x', true);
    setFavorite('LAUNCH', 'l1', 'x', true);
    expect(getState().favorites).toHaveLength(1);
  });

  it('merges saved settings over defaults so new settings get sane values', () => {
    localStorage.setItem('spacewatch.settings', JSON.stringify({ theme: 'DARK' }));
    reloadFromStorage();
    expect(getState().settings).toEqual({ ...DEFAULT_SETTINGS, theme: 'DARK' });
    updateSettings({ notify1h: false });
    reloadFromStorage();
    expect(getState().settings.notify1h).toBe(false);
  });

  it('treats a cache saved before launch photos as due for a refresh, but still shows it', () => {
    const old: Record<string, unknown> = { ...launch() };
    delete old.imageUrl;
    localStorage.setItem('spacewatch.launches', JSON.stringify([old]));
    localStorage.setItem('spacewatch.lastRefresh', JSON.stringify(Date.now()));
    reloadFromStorage();
    expect(getState().launches).toHaveLength(1);
    expect(getState().lastRefresh).toBeNull();
  });

  it('survives corrupted storage without losing the other slices', () => {
    localStorage.setItem('spacewatch.launches', '{not json');
    localStorage.setItem('spacewatch.favorites', JSON.stringify([{ type: 'LAUNCH', refId: 'a', displayName: 'A', savedAt: 1 }]));
    reloadFromStorage();
    expect(getState().launches).toEqual([]);
    expect(getState().favorites).toHaveLength(1);
  });
});

describe('refresh', () => {
  it('fetches when there is no cache yet, and stores the result + timestamp', async () => {
    const fetch = mockFetch(() => ok({ results: [launchDto()] }));
    expect(await refresh()).toEqual({ kind: 'success' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getState().launches.map((l) => l.id)).toEqual(['l1']);
    expect(getState().lastRefresh).not.toBeNull();
    reloadFromStorage();
    expect(getState().launches).toHaveLength(1);
  });

  it('serves a fresh cache without a network request', async () => {
    setState({ launches: [launch()], lastRefresh: Date.now() - HOUR });
    const fetch = mockFetch(() => ok({ results: [] }));
    expect(await refresh()).toEqual({ kind: 'success' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refetches once the cache is older than the TTL, or when forced', async () => {
    const fetch = mockFetch(() => ok({ results: [launchDto()] }));
    setState({ launches: [launch()], lastRefresh: Date.now() - TTL_MS - 1 });
    await refresh();
    setState({ lastRefresh: Date.now() });
    await refresh(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('refetches within the TTL when a launch has lifted off without a final status', async () => {
    setState({ launches: [launch({ net: Date.now() - HOUR, status: 'GO' })], lastRefresh: Date.now() - HOUR });
    const fetch = mockFetch(() => ok({ results: [] }));
    await refresh();
    expect(fetch).toHaveBeenCalled();
  });

  it('reports offline without touching the network or the cache', async () => {
    setOnline(false);
    setState({ launches: [launch()], lastRefresh: 1 });
    const fetch = mockFetch(() => ok({ results: [] }));
    expect(await refresh(true)).toEqual({ kind: 'offline' });
    expect(fetch).not.toHaveBeenCalled();
    expect(getState().launches).toHaveLength(1);
  });

  it.each([
    ['rate limiting', () => Promise.resolve(new Response('', { status: 429 })), 'RATE_LIMITED'],
    ['a server error', () => Promise.resolve(new Response('', { status: 503 })), 'SERVER_ERROR'],
    ['a malformed body', () => Promise.resolve(new Response('<html>', { status: 200 })), 'MALFORMED_RESPONSE'],
    ['a schema change', () => ok({ launches: [] }), 'MALFORMED_RESPONSE'],
    ['a timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError')), 'TIMEOUT'],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch')), 'UNKNOWN'],
  ])('keeps the cache and reports failure on %s', async (_, impl, reason) => {
    const cached = [launch()];
    setState({ launches: cached, lastRefresh: 123 });
    mockFetch(impl as () => Promise<Response>);
    expect(await refresh(true)).toEqual({ kind: 'failed', reason });
    expect(getState().launches).toEqual(cached);
    expect(getState().lastRefresh).toBe(123);
    expect(getState().refreshing).toBe(false);
  });

  it('coalesces concurrent refreshes into one request', async () => {
    const fetch = mockFetch(() => ok({ results: [] }));
    await Promise.all([refresh(true), refresh(true), refresh(true)]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports genuinely new launches, but not on the very first fetch', async () => {
    const handler = vi.fn();
    setNewLaunchHandler(handler);
    mockFetch(() => ok({ results: [launchDto()] }));
    await refresh(true);
    expect(handler).not.toHaveBeenCalled();
    mockFetch(() => ok({ results: [launchDto(), launchDto({ id: 'l2' })] }));
    await refresh(true);
    expect(handler).toHaveBeenCalledWith([expect.objectContaining({ id: 'l2' })]);
  });
});

describe('launch update handler', () => {
  it('gets both versions before the new one is stored, and nothing from a failed refresh', async () => {
    const cached = launch({ net: Date.now() + 9 * HOUR });
    setState({ launches: [cached], lastRefresh: 1 });
    const handler = vi.fn(() => expect(getState().launches).toEqual([cached]));
    setLaunchUpdateHandler(handler);
    mockFetch(() => Promise.resolve(new Response('', { status: 500 })));
    await refresh(true);
    expect(handler).not.toHaveBeenCalled();
    mockFetch(() => ok({ results: [launchDto()] }));
    expect(await refresh(true)).toEqual({ kind: 'success' });
    expect(handler).toHaveBeenCalledExactlyOnceWith([cached], [expect.objectContaining({ id: 'l1' })]);
  });
});

describe('automatic refresh pacing', () => {
  const cached = (net: number, ageMs: number, status: 'GO' = 'GO') =>
    setState({ launches: [launch({ net, status })], lastRefresh: Date.now() - ageMs });

  it('checks more often when a launch is under a day away', async () => {
    const fetch = mockFetch(() => ok({ results: [] }));
    cached(Date.now() + 10 * HOUR, 2 * HOUR);
    await refresh();
    expect(fetch).not.toHaveBeenCalled();
    cached(Date.now() + 10 * HOUR, 4 * HOUR);
    await refresh();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('gives up on a result once the API has stopped listing the launch', async () => {
    const fetch = mockFetch(() => ok({ results: [] }));
    cached(Date.now() - 30 * HOUR, HOUR);
    await refresh();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not ask again within minutes while a result is pending', async () => {
    const fetch = mockFetch(() => ok({ results: [] }));
    cached(Date.now() - HOUR, 60_000);
    await refresh();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('holds off after a failure without hiding it, but a tap still retries', async () => {
    const fetch = mockFetch(() => Promise.resolve(new Response('', { status: 429 })));
    cached(Date.now() + 48 * HOUR, 30 * HOUR);
    await refresh();
    expect(await refresh()).toEqual({ kind: 'failed', reason: 'RATE_LIMITED' });
    expect(fetch).toHaveBeenCalledTimes(1);
    await refresh(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('watching a launch that just flew', () => {
  it('checks every ten minutes at first, then every three hours, for a day', async () => {
    const fetch = mockFetch(() => ok({ results: [] }));
    const flew = (hoursAgo: number, ageHours: number) => setState({ launches: [launch({ net: Date.now() - hoursAgo * HOUR })], lastRefresh: Date.now() - ageHours * HOUR });
    const asks = async () => { fetch.mockClear(); await refresh(); return fetch.mock.calls.length; };
    flew(2, 0.2);
    expect(await asks()).toBe(1);
    flew(4, 0.2);
    expect(await asks()).toBe(0);
    flew(4, 3.1);
    expect(await asks()).toBe(1);
    flew(25, 3.1);
    expect(await asks()).toBe(0);
  });
});

describe('launch results', () => {
  const flown = (over = {}) => launch({ id: 'x', status: 'UNKNOWN', net: Date.now() - 30 * HOUR, ...over });
  const published = (over = {}, updated = Date.now() - HOUR) =>
    ({ updated, launches: [{ id: 'x', status: 'Success', net: Date.now() - 29 * HOUR, precision: 'SEC', changed: Date.now() - 20 * HOUR, ...over }] });
  function serve({ results = () => ok(published()), api = () => ok({ results: [launchDto()] }) }: { results?: () => Promise<Response>; api?: () => Promise<Response> } = {}) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      asked.push(url === LAUNCH_RESULTS_URL ? 'results' : url === API_URL ? 'api' : url);
      return url === LAUNCH_RESULTS_URL ? results() : api();
    }));
    return asked;
  }
  const status = (id = 'x') => getState().launches.find((l) => l.id === id)?.status;
  const cached = (...launches: ReturnType<typeof launch>[]) => setState({ launches, lastRefresh: Date.now() - HOUR, results: null });

  it('fills in a launch that left the schedule, and remembers', async () => {
    cached(flown());
    const asked = serve();
    await refreshResults();
    expect(asked).toEqual(['results']);
    expect(status()).toBe('SUCCESS');
    reloadFromStorage();
    expect(status()).toBe('SUCCESS');
    await refreshResults();
    expect(asked).toHaveLength(1);
  });

  it('asks only when a launch is missing its result, and never offline', async () => {
    const asked = serve();
    cached(launch(), flown({ status: 'FAILURE' }), flown({ id: 'y', net: Date.now() - 200 * HOUR }));
    await refreshResults();
    cached(flown());
    setOnline(false);
    await refreshResults();
    expect(asked).toEqual([]);
    expect(getState().resultsFailedAt).toBeNull();
  });

  it('waits for the next published version, then checks every half hour until it comes', async () => {
    cached(flown({ id: 'unlisted' }));
    const asked = serve();
    const have = async (updatedHoursAgo: number, checkedMinutesAgo: number) => {
      asked.length = 0;
      setState({ results: { updated: Date.now() - updatedHoursAgo * HOUR, checkedAt: Date.now() - checkedMinutesAgo * 60_000, launches: [] } });
      await refreshResults();
      return asked.length;
    };
    expect(await have(1.9, 100)).toBe(0);
    expect(await have(2.1, 20)).toBe(0);
    expect(await have(2.1, 40)).toBe(1);
    // Saved while the device's clock was a year fast.
    expect(await have(-9_000, -9_000 * 60)).toBe(1);
  });

  it.each([
    ['missing', () => Promise.resolve(new Response('', { status: 404 }))],
    ['garbled', () => Promise.resolve(new Response('<html>'))],
    ['the wrong shape', () => ok({ launches: {} })],
    ['unreachable', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('says nothing when the file is %s, and leaves it be for ten minutes', async (_, results) => {
    cached(flown());
    const before = getState().launches;
    const asked = serve({ results });
    await refreshResults();
    await refreshResults();
    expect(asked).toHaveLength(1);
    expect(getState()).toMatchObject({ launches: before, results: null, lastResult: null, toast: null });
    setState({ resultsFailedAt: Date.now() - 11 * 60_000 });
    await refreshResults();
    expect(asked).toHaveLength(2);
  });

  it('makes one request however many ask at once', async () => {
    cached(flown());
    const asked = serve();
    await Promise.all([refreshResults(), refreshResults(), checkForUpdates()]);
    expect(asked).toEqual(['results']);
  });

  it('uses what another tab just saved instead of asking again', async () => {
    cached(flown());
    const asked = serve();
    localStorage.setItem('spacewatch.results', JSON.stringify({ updated: Date.now(), checkedAt: Date.now(), launches: [{ id: 'x', status: 'FAILURE', net: 1, precision: null, changed: null, reason: null }] }));
    await refreshResults();
    expect(asked).toEqual([]);
    expect(status()).toBe('FAILURE');
  });

  it('keeps the newer file when an older copy is served', async () => {
    cached(flown());
    const saved = { updated: Date.now() - 3 * HOUR, checkedAt: Date.now() - HOUR, launches: [] };
    setState({ results: saved });
    serve({ results: () => ok(published({ status: 'Failure' }, Date.now() - 5 * HOUR)) });
    await refreshResults();
    expect(getState().results).toMatchObject({ updated: saved.updated, launches: [] });
    expect(getState().results!.checkedAt).toBeGreaterThan(saved.checkedAt);
  });

  it('spares Launch Library a request the file can answer', async () => {
    setState({ launches: [flown({ net: Date.now() - 2 * HOUR, status: 'GO' })], lastRefresh: Date.now() - HOUR, results: null });
    const asked = serve();
    await checkForUpdates();
    expect(asked).toEqual(['results']);
    expect(status()).toBe('SUCCESS');
  });

  it('refreshes an old schedule without waiting, then looks up what dropped off it', async () => {
    setState({ launches: [flown({ status: 'GO' })], lastRefresh: Date.now() - 40 * HOUR, results: null });
    const asked = serve();
    await checkForUpdates();
    expect(asked).toEqual(['api', 'results']);
    expect(status()).toBe('SUCCESS');
    expect(status('l1')).toBe('GO');
  });

  it('applies saved results to launches as they drop off, and brings none back', async () => {
    cached(flown({ status: 'GO' }));
    setState({ results: { updated: Date.now(), checkedAt: Date.now(), launches: ['x', 'pruned'].map((id) => ({ id, status: 'SUCCESS' as const, net: Date.now() - 29 * HOUR, precision: null, changed: null, reason: null })) } });
    const asked = serve();
    await refresh(true);
    expect(asked).toEqual(['api']);
    expect(getState().launches.map((l) => [l.id, l.status])).toEqual([['x', 'SUCCESS'], ['l1', 'GO']]);
  });

  it('follows the refresh button', async () => {
    cached(flown());
    const asked = serve();
    await refreshNow();
    await refreshResults();
    expect(asked).toEqual(['api', 'results']);
    expect(status()).toBe('SUCCESS');
  });

  it('tries again on reconnecting, and hears of other tabs', async () => {
    startStoreListeners();
    cached(flown());
    setState({ resultsFailedAt: Date.now() });
    const asked = serve();
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(status()).toBe('SUCCESS'));
    expect(asked).toEqual(['results']);
    cached(flown());
    localStorage.setItem('spacewatch.results', JSON.stringify({ updated: 1, checkedAt: 2, launches: [{ id: 'x', status: 'PARTIAL_FAILURE', net: 1, precision: null, changed: null, reason: null }] }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'spacewatch.results' }));
    expect(status()).toBe('PARTIAL_FAILURE');
  });
});

describe('recovering from a dropped connection', () => {
  it('retries right away instead of holding off', async () => {
    setState({ launches: [launch()], lastRefresh: Date.now() - 30 * HOUR });
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    await refresh();
    mockFetch(() => ok({ results: [launchDto()] }));
    expect(await refresh()).toEqual({ kind: 'success' });
  });
});

describe('saved place', () => {
  it('survives a reload and ignores a corrupt value', () => {
    setPlace({ name: 'Orlando, FL', lat: 28.54, lon: -81.38 });
    reloadFromStorage();
    expect(getState().place?.name).toBe('Orlando, FL');
    localStorage.setItem('spacewatch.place', '{"name":"x"}');
    reloadFromStorage();
    expect(getState().place).toBeNull();
  });
});

describe('isCacheStale', () => {
  it('is stale only past the TTL, and never before a first fetch', () => {
    const now = Date.now();
    expect(isCacheStale({ ...getState(), lastRefresh: null }, now)).toBe(false);
    expect(isCacheStale({ ...getState(), lastRefresh: now - TTL_MS + 1000 }, now)).toBe(false);
    expect(isCacheStale({ ...getState(), lastRefresh: now - TTL_MS - 1000 }, now)).toBe(true);
  });
});

describe('refreshNow (refresh buttons)', () => {
  it('ignores repeat taps, stays busy long enough to see, then reports the result', async () => {
    const fetch = mockFetch(() => ok({ results: [launchDto()] }));
    const started = Date.now();
    const first = refreshNow();
    expect(getState().manualRefreshing).toBe(true);
    await Promise.all([refreshNow(), refreshNow(), first]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(MANUAL_REFRESH_MIN_MS - 20);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getState().manualRefreshing).toBe(false);
    expect(getState().toast?.text).toBe('Launch data updated');
  });

  it('tells the user when it could not refresh', async () => {
    setOnline(false);
    await refreshNow();
    expect(getState().toast?.text).toBe("You're offline — showing previously saved data");
    setOnline(true);
    mockFetch(() => Promise.resolve(new Response('', { status: 500 })));
    await refreshNow();
    expect(getState().toast?.text).toBe('Refresh failed — showing previously saved data');
  });
});

describe('favorite launches that drop out of the list', () => {
  const day = 24 * HOUR;
  const x = (over = {}) => launch({ id: 'x', missionName: 'Lost', net: Date.now() + 5 * day, updatedAt: Date.now() - 9 * day, ...over });
  const entry = (over = {}) => ({ id: 'x', status: 'TBD', net: Date.now() + 80 * day, precision: 'M', changed: Date.now() - HOUR, ...over });
  let file: () => Promise<Response>;
  let list: unknown[];
  let asked: string[];
  const publish = (launches: unknown[], updated = Date.now()) => { file = () => ok({ updated, launches }); };
  const kept = () => getState().kept.map((k) => [k.launch.id, keptState(k, getState().schedule)]);
  const favorites = () => getState().favorites.map((f) => f.refId);
  beforeEach(() => {
    asked = [];
    list = [launchDto()];
    publish([entry()]);
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      asked.push(url);
      return url === SCHEDULE_URL ? file() : url === API_URL ? ok({ results: list }) : Promise.resolve(new Response('', { status: 404 }));
    }));
    setState({ launches: [x(), launch()], lastRefresh: Date.now() - 25 * HOUR, results: null, schedule: null, kept: [] });
    setFavorite('LAUNCH', 'x', 'Lost', true);
  });

  it('keeps one, apart from the launches the app follows, and drops the rest as before', async () => {
    setState({ launches: [...getState().launches, x({ id: 'other' })] });
    await refresh(true);
    expect(kept()).toEqual([['x', 'UNKNOWN']]);
    expect(getState().launches.map((l) => l.id)).toEqual(['l1']);
    reloadFromStorage();
    expect(getState().kept[0].launch).toMatchObject({ missionName: 'Lost', rocketName: 'Falcon 9 Block 5' });
    // Nothing of it left to pace refreshes by, near launch or not.
    setState({ kept: [{ ...getState().kept[0], launch: x({ net: Date.now() + HOUR }) }], lastRefresh: Date.now() - 5 * HOUR });
    asked = [];
    await refresh();
    expect(asked).toEqual([]);
  });

  it('finds its new date, says so once, and stays quiet when it returns with the same one', async () => {
    const handler = vi.fn();
    const fresh = vi.fn();
    setLaunchUpdateHandler(handler);
    setNewLaunchHandler(fresh);
    setFavorite('ROCKET', '164', 'Falcon 9', true);
    await checkForUpdates();
    await refresh(true);
    expect(kept()).toEqual([['x', 'LISTED']]);
    expect(getState().kept[0].launch).toMatchObject({ status: 'TBD', netPrecision: 'M', missionName: 'Lost' });
    expect(asked.filter((u) => u === SCHEDULE_URL)).toHaveLength(1);
    const moves = handler.mock.calls.filter(([before, after]) => {
      const was = before.find((l: { id: string }) => l.id === 'x');
      const is = after.find((l: { id: string }) => l.id === 'x');
      return is && was.net !== is.net;
    });
    expect(moves).toHaveLength(1);

    const { net } = getState().kept[0].launch;
    list = [launchDto(), launchDto({ id: 'x', net: new Date(net).toISOString(), net_precision: { abbrev: 'M' } })];
    handler.mockClear();
    await refresh(true);
    const [before, after] = handler.mock.calls[0];
    expect(before.find((l: { id: string }) => l.id === 'x').net).toBe(after.find((l: { id: string }) => l.id === 'x').net);
    expect(getState().kept).toEqual([]);
    expect(fresh.mock.calls.flat(2)).toEqual([]);
  });

  it('says when the schedule no longer has it, and notices when it does again', async () => {
    publish([]);
    await checkForUpdates();
    expect(kept()).toEqual([['x', 'UNLISTED']]);
    setState({ schedule: { ...getState().schedule!, updated: Date.now() - 7 * HOUR, checkedAt: Date.now() - 7 * HOUR } });
    publish([entry()]);
    await refreshSchedule();
    expect(kept()).toEqual([['x', 'LISTED']]);
  });

  it('asks only for a missing favorite that has not flown, and at a calm pace', async () => {
    const asks = async (patch: Parameters<typeof setState>[0]) => {
      asked = [];
      setState({ scheduleFailedAt: null, ...patch });
      await refreshSchedule();
      return asked.length;
    };
    const at = (hours: number) => Date.now() - hours * HOUR;
    const missing = [{ launch: x(), seenAt: at(24), listed: false }];
    const schedule = (updated: number, checked: number) => ({ updated: at(updated), checkedAt: at(checked), launches: [] });
    expect(await asks({ kept: [] })).toBe(0);
    expect(await asks({ kept: [{ ...missing[0], launch: x({ status: 'SUCCESS' }) }] })).toBe(0);
    expect(await asks({ kept: missing, schedule: null })).toBe(1);
    expect(await asks({ kept: missing, schedule: schedule(8, 5.9) })).toBe(0);
    expect(await asks({ kept: missing, schedule: schedule(8, 6.1) })).toBe(1);
    expect(await asks({ kept: missing, schedule: schedule(30, 2.1) })).toBe(1);
    expect(await asks({ kept: missing, schedule: schedule(30, 1.9) })).toBe(0);
    expect(await asks({ kept: missing, schedule: schedule(-9_000, -9_000) })).toBe(1);
    expect(await asks({ kept: missing, schedule: null, favorites: [] })).toBe(0);
  });

  it.each([
    ['missing', () => Promise.resolve(new Response('', { status: 404 }))],
    ['garbled', () => Promise.resolve(new Response('<html>'))],
    ['unreachable', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('is quiet when the file is %s, and leaves it be for ten minutes', async (_, respond) => {
    file = respond;
    await checkForUpdates();
    await refreshSchedule();
    expect(asked.filter((u) => u === SCHEDULE_URL)).toHaveLength(1);
    expect(kept()).toEqual([['x', 'UNKNOWN']]);
    expect(getState()).toMatchObject({ toast: null, lastResult: { kind: 'success' } });
  });

  it('follows a launch that was put off at the last minute, rather than saying it flew', async () => {
    setState({ launches: [x({ net: Date.now() - 30 * HOUR }), launch()] });
    await refresh(true);
    expect(getState().launches.map((l) => l.id)).toEqual(['x', 'l1']);
    await refreshSchedule();
    expect(getState().launches.map((l) => l.id)).toEqual(['l1']);
    expect(kept()).toEqual([['x', 'LISTED']]);
  });

  it('learns that it flew, from either file, and lets it go a month later', async () => {
    const flown = (days: number) => entry({ status: 'Success', net: Date.now() - days * day, precision: 'SEC' });
    publish([flown(10)]);
    await checkForUpdates();
    expect(kept()).toEqual([['x', 'FLOWN']]);
    await refresh(true);
    expect(favorites()).toEqual(['x']);
    setState({ kept: [{ ...getState().kept[0], launch: { ...getState().kept[0].launch, net: Date.now() - 31 * day } }] });
    setFavorite('LAUNCH', 'l1', 'Here', true);
    setFavorite('PROVIDER', 'x', 'Same id', true);
    await refresh(true);
    expect(favorites()).toEqual(['l1', 'x']);
    expect(getState().favorites[1].type).toBe('PROVIDER');
    expect(getState().kept).toEqual([]);
  });

  it('never lets go of one whose ending is unknown, however old', async () => {
    setState({ launches: [launch()], kept: [{ launch: x({ net: Date.now() - 400 * day }), seenAt: 1, listed: false }] });
    publish([]);
    await refresh(true);
    await refreshSchedule();
    expect(favorites()).toEqual(['x']);
    expect(kept()).toEqual([['x', 'UNLISTED']]);
  });

  it('has the name of one that went missing before details were kept, then its date', async () => {
    setState({ launches: [launch()] });
    reloadFromStorage();
    expect(getState().kept).toMatchObject([{ launch: { id: 'x', missionName: 'Lost', net: 0 }, seenAt: 0 }]);
    await refreshSchedule();
    expect(getState().kept[0].launch).toMatchObject({ missionName: 'Lost', netPrecision: 'M' });
    expect(kept()).toEqual([['x', 'LISTED']]);
  });

  it('forgets one that was unfavorited at the next refresh, so its page can still undo that', async () => {
    await refresh(true);
    setFavorite('LAUNCH', 'x', 'Lost', false);
    expect(getState().kept).toHaveLength(1);
    await refresh(true);
    expect(getState().kept).toEqual([]);
  });

  it('survives damaged records, keeping the good ones and the names of the rest', () => {
    const good = { launch: x({ id: 'good' }), seenAt: 5, listed: true };
    setFavorite('LAUNCH', 'good', 'Good', true);
    localStorage.setItem('spacewatch.kept', JSON.stringify([null, 3, { launch: { id: 'x' } }, good]));
    localStorage.setItem('spacewatch.launches', JSON.stringify([launch()]));
    localStorage.setItem('spacewatch.schedule', '{"updated":"x"}');
    reloadFromStorage();
    expect(getState().kept).toMatchObject([{ launch: { id: 'good' }, seenAt: 5 }, { launch: { id: 'x', missionName: 'Lost', net: 0 } }]);
    expect(getState().schedule).toBeNull();
  });

  it('starts despite damaged favorites, and names what it can', () => {
    localStorage.setItem('spacewatch.launches', JSON.stringify([launch()]));
    localStorage.setItem('spacewatch.favorites', JSON.stringify([null, 'x', { type: 'MOON', refId: 'x' }, { type: 'LAUNCH', refId: 'x', displayName: {} }]));
    reloadFromStorage();
    expect(getState().favorites).toHaveLength(1);
    expect(getState().kept).toMatchObject([{ launch: { id: 'x', missionName: 'Untitled mission' } }]);
  });

  it("doesn't take a lost launch cache to mean every favorite is gone, and fetches again", async () => {
    localStorage.setItem('spacewatch.launches', '{broken');
    localStorage.setItem('spacewatch.lastRefresh', JSON.stringify(Date.now()));
    reloadFromStorage();
    expect(getState()).toMatchObject({ kept: [], lastRefresh: null });
    list = [launchDto({ id: 'x' })];
    await checkForUpdates();
    expect(getState().kept).toEqual([]);
    expect(asked).toEqual([API_URL]);
  });

  it('hears of other tabs, without disturbing anything worked out from the saved place', async () => {
    startStoreListeners();
    setPlace({ name: 'Orlando, FL', lat: 28.54, lon: -81.38 });
    const { place } = getState();
    localStorage.setItem('spacewatch.kept', JSON.stringify([{ launch: x({ id: 'theirs' }), seenAt: 5, listed: true }]));
    window.dispatchEvent(new StorageEvent('storage', { key: 'spacewatch.kept' }));
    expect(getState().kept[0].launch.id).toBe('theirs');
    expect(getState().place).toBe(place);
    localStorage.setItem('spacewatch.favorites', JSON.stringify([{ type: 'LAUNCH', refId: 'a', displayName: 'A', savedAt: 1 }]));
    window.dispatchEvent(new StorageEvent('storage', { key: 'spacewatch.favorites' }));
    expect(getState().favorites).toHaveLength(1);
    expect(getState().place).toBe(place);
    localStorage.setItem('spacewatch.place', JSON.stringify({ ...place, name: 'Home' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'spacewatch.place' }));
    expect(getState().place?.name).toBe('Home');
  });

  it('uses what another tab found instead of asking again', async () => {
    await refresh(true);
    localStorage.setItem('spacewatch.kept', JSON.stringify([{ launch: x({ net: 5 }), seenAt: Date.now(), listed: true }]));
    localStorage.setItem('spacewatch.schedule', JSON.stringify({ updated: Date.now(), checkedAt: Date.now(), launches: [] }));
    asked = [];
    await refreshSchedule();
    expect(asked).toEqual([]);
    expect(getState().kept[0].launch.net).toBe(5);
  });
});
