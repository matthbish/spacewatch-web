import { describe, expect, it } from 'vitest';
import type { Favorite, LaunchStatus } from './domain';
import { type KeptLaunch, applySchedule, isKeptLaunch, isLongFlown, keepFavorites, keptNote, keptState } from './kept';
import type { LaunchResult } from './results';
import { HOUR, launch } from './test-fixtures';

const DAY = 24 * HOUR;
const now = Date.parse('2026-12-24T10:30:00Z');
const fav = (refId: string, type: Favorite['type'] = 'LAUNCH'): Favorite => ({ type, refId, displayName: `Name ${refId}`, savedAt: 1 });
const kept = (over: Partial<KeptLaunch> = {}, details = {}): KeptLaunch =>
  ({ launch: launch({ net: now + 4 * DAY, updatedAt: now - 9 * DAY, ...details }), seenAt: now - DAY, listed: false, ...over });
const entry = (over: Partial<LaunchResult> = {}): LaunchResult =>
  ({ id: 'l1', status: 'TBD', net: Date.parse('2027-03-31T00:00:00Z'), precision: 'M', changed: now - HOUR, reason: null, ...over });
const schedule = (launches: LaunchResult[], updated = now) => ({ updated, checkedAt: updated, launches });

describe('keepFavorites', () => {
  it('keeps favorite launches that are not listed, with the best details there are', () => {
    const old = kept({}, { id: 'old' });
    const result = keepFavorites(
      [fav('here'), fav('old'), fav('gone'), fav('name'), fav('121', 'PROVIDER')], [old, kept({}, { id: 'not-a-favorite' })],
      [launch({ id: 'here' }), launch({ id: 'gone' }), launch({ id: 'old', net: 3 })], [launch({ id: 'here' })], 7,
    );
    expect(result.map((k) => [k.launch.id, k.launch.missionName, k.seenAt])).toEqual([
      ['old', 'Starlink Group 10-1', now - DAY], ['gone', 'Starlink Group 10-1', 7], ['name', 'Name name', 0],
    ]);
    expect(result[0]).toBe(old);
    expect(result.every(isKeptLaunch)).toBe(true);
  });
  it('fills in one that only had a name once its details turn up', () => {
    const [bare] = keepFavorites([fav('l1')], [], [], [], 0);
    expect(keepFavorites([fav('l1')], [bare], [launch()], [], 7)[0]).toMatchObject({ launch: { rocketName: 'Falcon 9 Block 5' }, seenAt: 7 });
  });
});

describe('applySchedule', () => {
  const apply = (k: KeptLaunch, ...rest: Parameters<typeof schedule>) => applySchedule([k], schedule(...rest))[0];
  it('takes the new time and what goes with it, and keeps the rest', () => {
    const next = apply(kept({}, { windowEnd: 5, weatherGoPercent: 90, webcastLive: true }), [entry()]);
    expect(next).toMatchObject({ seenAt: now, listed: true, launch: { status: 'TBD', netPrecision: 'M', netIsPrecise: false, windowEnd: null, weatherGoPercent: null, webcastLive: false, rocketName: 'Falcon 9 Block 5', updatedAt: now - HOUR } });
    expect(apply(next, [entry()])).toBe(next);
  });
  it('keeps every detail of a launch that was only pushed down the list', () => {
    const k = kept({}, { windowEnd: 5 });
    expect(apply(k, [entry({ changed: k.launch.updatedAt! })])).toEqual({ ...k, seenAt: now, listed: true });
  });
  it('ignores what is older than what it has', () => {
    const k = kept();
    expect(apply(k, [entry({ changed: now - 10 * DAY })])).toBe(k);
    expect(apply(k, [entry({ changed: k.launch.updatedAt! })], now - 2 * DAY)).toBe(k);
    expect(apply(kept({}, { updatedAt: null }), [entry()], now - 2 * DAY).listed).toBe(false);
    // Unless Launch Library itself calls its record newer.
    expect(apply(k, [entry()], now - 2 * DAY).listed).toBe(true);
  });
  it('leaves a finished launch alone, and does nothing without a schedule', () => {
    const done = kept({}, { status: 'SUCCESS' as LaunchStatus });
    expect(apply(done, [entry()])).toBe(done);
    const all = [kept()];
    expect(applySchedule(all, null)).toBe(all);
  });
});

it('tells what is known apart', () => {
  expect(keptState(kept(), null)).toBe('UNKNOWN');
  expect(keptState(kept(), schedule([], now - 2 * DAY))).toBe('UNKNOWN');
  expect(keptState(kept(), schedule([]))).toBe('UNLISTED');
  const listed = applySchedule([kept()], schedule([entry()]));
  expect(keptState(listed[0], schedule([entry()]))).toBe('LISTED');
  const dropped = applySchedule(listed, schedule([], now + HOUR));
  expect(keptState(dropped[0], schedule([], now + HOUR))).toBe('UNLISTED');
  expect(keptState(kept({}, { status: 'FAILURE' }), schedule([]))).toBe('FLOWN');
});

it('lets go only of launches known to have flown over a month ago', () => {
  const old = { net: now - 31 * DAY };
  expect(isLongFlown(kept({}, { ...old, status: 'SUCCESS' }), now)).toBe(true);
  expect(isLongFlown(kept({}, { net: now - 29 * DAY, status: 'SUCCESS' }), now)).toBe(false);
  expect(isLongFlown(kept({}, { ...old, status: 'UNKNOWN' }), now)).toBe(false);
  expect(isLongFlown(kept({}, { net: 0, status: 'SUCCESS' }), now)).toBe(false);
});

describe('keptNote', () => {
  it('gives a date the schedule still has, and when that was', () => {
    const k = applySchedule([kept()], schedule([entry()]))[0];
    expect(keptNote(k, null, now)).toMatchObject({ isListed: true, label: 'As of Dec 24', date: 'March 2027', heading: 'March 2027' });
    expect(keptNote(k, null, now + 30 * DAY)!.label).toBe('As of Dec 24, 2026');
  });
  it('words any other date as past', () => {
    expect(keptNote(kept(), schedule([]), now)).toMatchObject({ isListed: false, label: 'Not listed as of Dec 24', heading: 'No longer listed', date: expect.stringMatching(/^Was Dec 28, 2026/) });
    const unknown = keptNote(kept({}, { netPrecision: 'WK' }), null, now)!;
    expect(unknown).toMatchObject({ isListed: false, label: 'Not in the next 30 launches', date: 'Was the week of Dec 28, 2026' });
    expect(unknown.detail).toContain('Its last known date was the week of Dec 28, 2026.');
  });
  it('makes up no date for one with only a name, and has nothing to add to one that flew', () => {
    const [bare] = keepFavorites([fav('x')], [], [], [], 0);
    expect(keptNote(bare, schedule([]), now)).toMatchObject({ date: null, detail: expect.stringMatching(/^Its details weren't saved\./) });
    expect(keptNote(kept({}, { status: 'SUCCESS' }), null, now)).toBeNull();
  });
});
