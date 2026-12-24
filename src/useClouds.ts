import { useEffect, useState } from 'preact/hooks';
import { type CloudForecast, isFor, isFresh, isSoonEnough, readForecast, roughly, usable } from './clouds';
import { CLOUD_AHEAD_HOURS, CLOUD_FORECAST_URL, CLOUD_KEEP_HOURS, RETRY_AFTER_FAILURE_MINUTES } from './config';
import type { Place } from './jellyfish';
import { getState, reloadClouds, setState, useNow, useStore } from './store';

const TIMEOUT_MS = 12_000;

export interface Clouds {
  /** Whether the person asked for forecasts. */
  on: boolean;
  /** What to read the sky from with `skyAt`. */
  forecast: CloudForecast | null;
  /** When the forecast is from, once it's too old to pass for current. */
  from: number | null;
  /** There should be one by now, and there isn't. */
  unavailable: boolean;
}

let asking: { place: Place; stop: AbortController } | null = null;

const isWanted = (place: Place) => {
  const { settings, place: current } = getState();
  return settings.cloudForecast && !!current && sameSpot(current, place);
};
const sameSpot = (a: Place, b: Place) => JSON.stringify(roughly(a)) === JSON.stringify(roughly(b));

function isDue(now: number): boolean {
  const { clouds, cloudsFailedAt } = getState();
  if (clouds && isFresh(clouds, now)) return false;
  return cloudsFailedAt === null || Math.abs(now - cloudsFailedAt) >= RETRY_AFTER_FAILURE_MINUTES * 60_000;
}

/** Asks for a forecast if one is due. However many screens and tabs want one, there's one request. */
export async function refreshClouds(): Promise<void> {
  const { place } = getState();
  if (!place || !isWanted(place) || !navigator.onLine || !isDue(Date.now())) return;
  if (asking) {
    if (sameSpot(asking.place, place)) return;
    asking.stop.abort();
  }
  const stop = new AbortController();
  const mine = asking = { place, stop };
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    await inOneTab(stop.signal, async () => {
      // The tab that went first may have just saved one.
      reloadClouds();
      if (!isWanted(place) || !isDue(Date.now())) return;
      const { lat, lon } = roughly(place);
      const response = await fetch(
        `${CLOUD_FORECAST_URL}&forecast_hours=${CLOUD_AHEAD_HOURS + CLOUD_KEEP_HOURS + 2}&latitude=${lat}&longitude=${lon}`,
        { signal: stop.signal, cache: 'no-store' },
      );
      if (!response.ok) throw new Error(String(response.status));
      const clouds: CloudForecast = readForecast(await response.json(), place, Date.now());
      if (isWanted(place) && isFor(clouds, getState().place!)) setState({ clouds, cloudsFailedAt: null });
    });
  } catch {
    if (asking === mine && isWanted(place) && navigator.onLine) setState({ cloudsFailedAt: Date.now() }, false);
  } finally {
    clearTimeout(timer);
    if (asking === mine) asking = null;
  }
}

const inOneTab = (signal: AbortSignal, work: () => Promise<void>): Promise<void> =>
  navigator.locks ? navigator.locks.request('spacewatch.clouds', { signal }, work) : work();

function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

/**
 * The cloud forecast for whatever is on screen, kept current while it's there. [soonest] is the
 * first moment being shown: when that's null or too far off to forecast, nothing is requested.
 */
export function useClouds(soonest: number | null): Clouds {
  const on = useStore((s) => s.settings.cloudForecast && s.place !== null);
  const clouds = useStore((s) => s.clouds);
  const place = useStore((s) => s.place);
  const online = useStore((s) => s.online);
  const failed = useStore((s) => s.cloudsFailedAt !== null);
  const visible = useVisible();
  const tick = useNow();
  const now = Date.now();
  const needed = on && soonest !== null && isSoonEnough(soonest, now);
  useEffect(() => {
    if (needed && visible && online) void refreshClouds();
  }, [needed, visible, online, place, clouds, failed, tick]);
  const shown = on ? usable(clouds, now) : null;
  return {
    on,
    forecast: shown,
    from: shown && !isFresh(shown, now) ? shown.fetchedAt : null,
    unavailable: needed && !shown && (failed || !online),
  };
}
