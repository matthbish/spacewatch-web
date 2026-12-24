import { act, renderHook, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, getState, reloadFromStorage, setPlace, setState, startStoreListeners, updateSettings } from './store';
import { refreshClouds, useClouds } from './useClouds';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T17:20:00Z');
const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
const paris = { name: 'Paris', lat: 48.85, lon: 2.35 };
const KEY = 'spacewatch.clouds';
const saved = () => localStorage.getItem(KEY);

const body = (cover = 100, at = Date.now()) => {
  const first = Math.floor(at / HOUR) * 3600;
  return { hourly: { time: Array.from({ length: 56 }, (_, i) => first + i * 3600), cloud_cover: Array.from({ length: 56 }, () => cover) } };
};
const ok = (data: unknown = body()) => ({ ok: true, status: 200, json: async () => data }) as Response;
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
const see = (visibility: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility);
  document.dispatchEvent(new Event('visibilitychange'));
};
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

startStoreListeners();
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('fetch', fetched.mockReset().mockImplementation(async () => ok()));
  online(true);
  see('visible');
  localStorage.setItem('spacewatch.lastRefresh', String(NOW + 1000 * HOUR));
  setState({ settings: { ...DEFAULT_SETTINGS, cloudForecast: true }, place: orlando, clouds: null, cloudsFailedAt: null, online: true, lastRefresh: NOW + 1000 * HOUR });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('never asks until it is turned on, nor without a place', async () => {
  setState({ settings: DEFAULT_SETTINGS });
  expect(DEFAULT_SETTINGS.cloudForecast).toBe(false);
  const { result } = renderHook(() => useClouds(NOW + HOUR));
  await refreshClouds();
  await pass(3 * HOUR);
  expect(result.current).toMatchObject({ on: false, forecast: null, unavailable: false });
  act(() => { setPlace(null); updateSettings({ cloudForecast: true }); });
  await pass(3 * HOUR);
  expect(fetched).not.toHaveBeenCalled();
  act(() => setPlace(orlando));
  await pass(0);
  expect(fetched).toHaveBeenCalledTimes(1);
});

it('sends only rounded coordinates, asks for absolute times, and skips the browser cache', async () => {
  await refreshClouds();
  const [address, init] = fetched.mock.calls[0];
  const url = new URL(address);
  expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    hourly: 'cloud_cover', timeformat: 'unixtime', timezone: 'GMT', forecast_hours: '56', latitude: '28.5', longitude: '-81.4' });
  expect(address).not.toMatch(/28\.54|81\.38|Orlando/);
  expect(init.cache).toBe('no-store');
  expect(JSON.parse(saved()!)).toMatchObject({ lat: 28.5, lon: -81.4, fetchedAt: NOW });
});

it('shares one request between screens, and asks again only after two hours', async () => {
  const a = renderHook(() => useClouds(NOW + HOUR));
  renderHook(() => useClouds(NOW + 2 * HOUR));
  await pass(0);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(a.result.current).toMatchObject({ on: true, from: null, unavailable: false });
  expect(a.result.current.forecast!.cover[0]).toBe(100);
  await pass(2 * HOUR - 60_000);
  expect(fetched).toHaveBeenCalledTimes(1);
  await pass(2 * 60_000);
  expect(fetched).toHaveBeenCalledTimes(2);
});

it('asks for nothing while nothing on screen could use it', async () => {
  const { rerender } = renderHook(({ at }: { at: number | null }) => useClouds(at), { initialProps: { at: null as number | null } });
  await pass(0);
  rerender({ at: NOW + 49 * HOUR });
  await pass(0);
  expect(fetched).not.toHaveBeenCalled();
  act(() => see('hidden'));
  rerender({ at: NOW + HOUR });
  await pass(0);
  expect(fetched).not.toHaveBeenCalled();
  act(() => see('visible'));
  await pass(0);
  expect(fetched).toHaveBeenCalledTimes(1);
});

it.each([
  ['a server error', async () => ({ ok: false, status: 429 }) as Response],
  ['no connection', async () => { throw new TypeError('Failed to fetch'); }],
  ['a reply that makes no sense', async () => ok({ error: true, reason: 'x' })],
])('after %s, says so quietly and waits ten minutes', async (_, reply) => {
  fetched.mockImplementation(reply);
  const { result } = renderHook(() => useClouds(NOW + HOUR));
  await pass(0);
  expect(result.current).toMatchObject({ forecast: null, unavailable: true });
  await pass(9 * 60_000);
  expect(fetched).toHaveBeenCalledTimes(1);
  fetched.mockImplementation(async () => ok());
  await pass(2 * 60_000);
  await pass(100);
  expect(fetched).toHaveBeenCalledTimes(2);
  expect(result.current.unavailable).toBe(false);
  expect(result.current.forecast).not.toBeNull();
});

it('gives up on a reply that never comes', async () => {
  fetched.mockImplementation((_, { signal }) => new Promise((_resolve, reject) => { signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))); }));
  const { result } = renderHook(() => useClouds(NOW + HOUR));
  await pass(11_000);
  expect(result.current.unavailable).toBe(false);
  await pass(2_000);
  expect(result.current.unavailable).toBe(true);
});

it('shows an old one with its time while it cannot be replaced, then drops it', async () => {
  const { result } = renderHook(() => useClouds(NOW + 7 * HOUR));
  await pass(0);
  online(false);
  act(() => { window.dispatchEvent(new Event('offline')); });
  await pass(HOUR);
  expect(result.current.from).toBeNull();
  await pass(1.1 * HOUR);
  expect(result.current).toMatchObject({ from: NOW, unavailable: false });
  await pass(4 * HOUR);
  expect(result.current).toMatchObject({ forecast: null, from: null, unavailable: true });
  expect(fetched).toHaveBeenCalledTimes(1);
  online(true);
  act(() => { window.dispatchEvent(new Event('online')); });
  await pass(0);
  expect(fetched).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ from: null, unavailable: false });
});

it('coming back online is reason enough to try again after a failure', async () => {
  fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const { result } = renderHook(() => useClouds(NOW + HOUR));
  await pass(0);
  expect(result.current.unavailable).toBe(true);
  act(() => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')); });
  await pass(100);
  expect(result.current.forecast).not.toBeNull();
});

it('turning it off deletes the forecast, and a reply still on its way is ignored', async () => {
  await refreshClouds();
  expect(saved()).not.toBeNull();
  updateSettings({ cloudForecast: false });
  expect(saved()).toBeNull();
  expect(getState().clouds).toBeNull();

  let answer: (r: Response) => void = () => {};
  fetched.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  updateSettings({ cloudForecast: true });
  const asking = refreshClouds();
  await pass(0);
  updateSettings({ cloudForecast: false });
  answer(ok());
  await asking;
  expect(saved()).toBeNull();
  expect(getState()).toMatchObject({ clouds: null, cloudsFailedAt: null });
});

it('moving drops the forecast and asks about the new place, whatever the old request says', async () => {
  const answers: Record<string, (r: Response) => void> = {};
  fetched.mockImplementation((url) => new Promise((resolve) => { answers[new URL(url).searchParams.get('latitude')!] = resolve; }));
  const { result } = renderHook(() => useClouds(NOW + HOUR));
  await pass(0);
  act(() => setPlace(paris));
  await pass(0);
  expect(Object.keys(answers)).toEqual(['28.5', '48.9']);
  answers['28.5'](ok(body(0)));
  await pass(0);
  expect(result.current.forecast).toBeNull();
  answers['48.9'](ok(body(50)));
  await pass(0);
  expect(result.current.forecast).toMatchObject({ lat: 48.9, lon: 2.4 });
  act(() => setPlace(null));
  expect(saved()).toBeNull();
});

it('keeps it when the place only changes by name or a street', async () => {
  await refreshClouds();
  setPlace({ name: 'Downtown', lat: 28.53, lon: -81.38 });
  expect(getState().clouds).not.toBeNull();
});

it('uses what another tab saved, and follows it when it turns forecasts off', async () => {
  await refreshClouds();
  const forecast = saved()!;
  setState({ clouds: null }, false);
  localStorage.setItem(KEY, forecast);
  const { place } = getState();
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
  expect(getState().clouds).not.toBeNull();
  expect(getState().place).toBe(place);
  localStorage.setItem('spacewatch.settings', JSON.stringify({ ...getState().settings, cloudForecast: false }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'spacewatch.settings' }));
  expect(getState()).toMatchObject({ clouds: null, settings: { cloudForecast: false } });
  // Even if this tab had saved one a moment before.
  expect(saved()).toBeNull();
});

it('waits its turn behind other tabs, then finds there is nothing left to ask', async () => {
  await refreshClouds();
  const theirs = saved()!;
  setState({ clouds: null }, false);
  localStorage.removeItem(KEY);
  fetched.mockClear();
  const request = vi.fn(async (_name: string, _options: object, work: () => Promise<void>) => { localStorage.setItem(KEY, theirs); await work(); });
  vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: { request } }, onLine: { value: true } }));
  await refreshClouds();
  expect(request).toHaveBeenCalledTimes(1);
  expect(fetched).not.toHaveBeenCalled();
  expect(getState().clouds).not.toBeNull();
});

it.each(['{broken', '[]', '{"lat":28.5}', 'null'])('survives a damaged saved forecast: %s', async (bad) => {
  localStorage.setItem(KEY, bad);
  reloadFromStorage();
  expect(getState().clouds).toBeNull();
  const { result } = renderHook(() => useClouds(NOW + HOUR));
  vi.useRealTimers();
  await waitFor(() => expect(result.current.forecast).not.toBeNull());
});
