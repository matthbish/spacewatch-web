import { CLOUD_AHEAD_HOURS, CLOUD_KEEP_HOURS, CLOUD_TTL_HOURS } from './config';
import type { Place } from './jellyfish';

/** What Open-Meteo last said about the clouds over one spot. */
export interface CloudForecast {
  /** The rounded coordinates it was asked for. */
  lat: number;
  lon: number;
  fetchedAt: number;
  /** Epoch millis of the first value; the rest follow hour by hour. */
  start: number;
  /** Percent of the sky covered at each hour, or null where the forecast has a hole. */
  cover: (number | null)[];
}

const HOUR = 3_600_000;
/** A clock corrected by a little must not hide a forecast that just arrived. */
const CLOCK_SLACK_MS = 5 * 60_000;

/** About 11 km: as fine as most weather models, and all that ever leaves the device. */
const rounded = (degrees: number) => Math.round(degrees * 10) / 10;
export const roughly = ({ lat, lon }: Pick<Place, 'lat' | 'lon'>) => ({ lat: rounded(lat), lon: rounded(lon) });

export function isFor(forecast: CloudForecast, place: Place): boolean {
  const { lat, lon } = roughly(place);
  return forecast.lat === lat && forecast.lon === lon;
}

const isCover = (v: unknown) => v === null || (typeof v === 'number' && v >= 0 && v <= 100);

export function isCloudForecast(v: unknown): boolean {
  const f = v as CloudForecast | null;
  return !!f && [f.lat, f.lon, f.fetchedAt, f.start].every(Number.isFinite) && Array.isArray(f.cover) && f.cover.every(isCover);
}

/** Reads Open-Meteo's reply, or throws if it isn't the unbroken run of hours that was asked for. */
export function readForecast(body: unknown, place: Place, now: number): CloudForecast {
  const { time, cloud_cover: cover } = (body as { hourly?: { time?: unknown; cloud_cover?: unknown } } | null)?.hourly ?? {};
  if (!Array.isArray(time) || !Array.isArray(cover) || !time.length || time.length !== cover.length
    || !time.every((t, i) => Number.isFinite(t) && t === time[0] + i * 3600) || !cover.every(isCover) || cover.every((c) => c === null)) {
    throw new SyntaxError('Not a cloud forecast');
  }
  return { ...roughly(place), fetchedAt: now, start: time[0] * 1000, cover };
}

const age = (f: CloudForecast, now: number) => now - f.fetchedAt;
const isShown = (f: CloudForecast, now: number) => age(f, now) >= -CLOCK_SLACK_MS && age(f, now) < CLOUD_KEEP_HOURS * HOUR;
export const isFresh = (f: CloudForecast, now: number) => isShown(f, now) && age(f, now) < CLOUD_TTL_HOURS * HOUR;
export const usable = (f: CloudForecast | null, now: number) => (f && isShown(f, now) ? f : null);

/** Whether a forecast made now would say anything worth repeating about that moment. */
export const isSoonEnough = (at: number, now: number) => at < now + CLOUD_AHEAD_HOURS * HOUR;

/**
 * The National Weather Service's words and its limits for them, in eighths of the sky. It counts only
 * clouds thick enough to hide the sky and this forecast counts them all, so it errs on the cloudy side.
 */
const WORDS: [upTo: number, word: string][] = [[1, 'Clear'], [3, 'Mostly clear'], [5, 'Partly cloudy'], [7, 'Mostly cloudy'], [8, 'Cloudy']];
export const skyWord = (cover: number) => WORDS.find(([eighths]) => cover <= eighths * 12.5)![1];

/**
 * The sky at one moment, in a word or two; null when the forecast can't honestly say. Something
 * already underway is looked at now, not when it began.
 */
export function skyAt(forecast: CloudForecast | null, at: number, now: number): string | null {
  if (!usable(forecast, now) || !isSoonEnough(at, now)) return null;
  const { start, cover } = forecast!;
  const hours = (Math.max(at, now) - start) / HOUR;
  const i = Math.floor(hours);
  const before = cover[i] ?? null;
  const after = hours === i ? before : cover[i + 1] ?? null;
  return before === null || after === null ? null : skyWord(before + (after - before) * (hours - i));
}
