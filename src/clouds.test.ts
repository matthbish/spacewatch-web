import { describe, expect, it } from 'vitest';
import { type CloudForecast, isCloudForecast, isFor, isFresh, readForecast, roughly, skyAt, skyWord, usable } from './clouds';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T17:20:00Z');
const START = Date.parse('2026-12-24T17:00:00Z');
const place = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
const forecast = (cover: (number | null)[], over: Partial<CloudForecast> = {}): CloudForecast =>
  ({ lat: 28.5, lon: -81.4, fetchedAt: NOW, start: START, cover, ...over });
const steady = (cover: number, over?: Partial<CloudForecast>) => forecast(Array.from({ length: 56 }, () => cover), over);
const reply = (cover: unknown[], time: unknown[] = cover.map((_, i) => START / 1000 + i * 3600)) => ({ hourly: { time, cloud_cover: cover } });

it('uses the National Weather Service words and limits', () => {
  expect([0, 12.5, 13, 37.5, 38, 62.5, 63, 87.5, 88, 100].map(skyWord)).toEqual([
    'Clear', 'Clear', 'Mostly clear', 'Mostly clear', 'Partly cloudy', 'Partly cloudy', 'Mostly cloudy', 'Mostly cloudy', 'Cloudy', 'Cloudy']);
});

it('rounds the location to a tenth of a degree, and knows whose forecast it is', () => {
  expect(roughly(place)).toEqual({ lat: 28.5, lon: -81.4 });
  expect(isFor(steady(0), { ...place, lat: 28.51 })).toBe(true);
  expect(isFor(steady(0), { ...place, lat: 28.56 })).toBe(false);
  // Just south-west of 0°, 0°: minus zero is still zero.
  expect(isFor(steady(0, { lat: 0, lon: 0 }), { name: 'x', lat: -0.04, lon: -0.04 })).toBe(true);
});

describe('reading a reply', () => {
  it('keeps the hours as given', () => {
    expect(readForecast(reply([10, null, 30]), place, NOW)).toEqual(forecast([10, null, 30]));
  });
  it.each([
    ['an error', { error: true, reason: 'Daily API request limit exceeded.' }], ['nothing', null], ['an empty list', reply([])],
    ['only holes', reply([null, null])], ['more than all of the sky', reply([101])], ['words', reply(['cloudy'])],
    ['a missing hour', reply([1, 2], [START / 1000, START / 1000 + 7200])], ['local time text', reply([1], ['2026-12-24T17:00'])],
    ['lists that differ in length', reply([1, 2], [START / 1000])],
  ])('refuses %s', (_, body) => {
    expect(() => readForecast(body, place, NOW)).toThrow();
  });
  it('recognizes a saved one, and rejects a damaged one', () => {
    expect(isCloudForecast(JSON.parse(JSON.stringify(forecast([1, null]))))).toBe(true);
    for (const bad of [null, 1, [], {}, { ...forecast([1]), start: null }, { ...forecast([1]), cover: ['x'] }]) expect(isCloudForecast(bad)).toBe(false);
  });
});

describe('the sky at a moment', () => {
  it('lies between the hours on either side', () => {
    const f = forecast([0, 100, 0]);
    expect(skyAt(f, START + HOUR, NOW)).toBe('Cloudy');
    expect(skyAt(f, START + 1.5 * HOUR, NOW)).toBe('Partly cloudy');
    expect(skyAt(f, START + 1.95 * HOUR, NOW)).toBe('Clear');
  });
  it('needs both hours, but no more than the one it falls on', () => {
    const f = forecast([0, 10, null, 0]);
    expect(skyAt(f, START + HOUR, NOW)).toBe('Clear');
    expect(skyAt(f, START + 1.5 * HOUR, NOW)).toBeNull();
    expect(skyAt(f, START + 3 * HOUR, NOW)).toBe('Clear');
    expect(skyAt(f, START + 3.5 * HOUR, NOW)).toBeNull();
  });
  it('is about now for something already underway, even if it began before the forecast did', () => {
    expect(skyAt(forecast([100, 100, 0]), START - 60_000, NOW)).toBe('Cloudy');
  });
  it('says nothing more than two days out', () => {
    expect(skyAt(steady(0), NOW + 48 * HOUR - 1, NOW)).toBe('Clear');
    expect(skyAt(steady(0), NOW + 48 * HOUR, NOW)).toBeNull();
  });
  it('still reaches two days out just before it is dropped', () => {
    const later = NOW + 6 * HOUR - 1;
    expect(skyAt(steady(0), later + 48 * HOUR - 1, later)).toBe('Clear');
  });
  it('is matched by absolute time across a clock change', () => {
    // US clocks go back at 06:00Z on 1 November 2026, so 1:30 AM happens twice, an hour apart.
    const start = Date.parse('2026-11-01T04:00:00Z');
    const f = forecast([0, 0, 100, 100, 100], { start, fetchedAt: start });
    expect(skyAt(f, Date.parse('2026-11-01T01:00:00-04:00'), start)).toBe('Clear');
    expect(skyAt(f, Date.parse('2026-11-01T01:00:00-05:00'), start)).toBe('Cloudy');
  });
});

it('is fresh for two hours and usable for six, by a clock that may be off by a little', () => {
  const f = steady(0);
  expect([0, 2 * HOUR - 1, 2 * HOUR, -60_000, -HOUR].map((d) => isFresh(f, NOW + d))).toEqual([true, true, false, true, false]);
  expect([2 * HOUR, 6 * HOUR - 1, 6 * HOUR, -HOUR].map((d) => usable(f, NOW + d) !== null)).toEqual([true, true, false, false]);
  expect(skyAt(f, NOW + 7 * HOUR, NOW + 6 * HOUR)).toBeNull();
});
