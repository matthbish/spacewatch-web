import { describe, expect, it } from 'vitest';
import type { Launch } from './domain';
import { type LaunchResult, applyResults, isLaunchResults, readResults } from './results';
import { HOUR, launch } from './test-fixtures';

const now = Date.now();
const result = (over: Partial<LaunchResult> = {}): LaunchResult => ({
  id: 'l1', status: 'SUCCESS', net: now - 30 * HOUR, precision: 'SEC', changed: now - 28 * HOUR, reason: null, ...over,
});
const results = (...launches: LaunchResult[]) => ({ updated: now, checkedAt: now, launches });
const flown = (over: Partial<Launch> = {}) => launch({ status: 'UNKNOWN', net: now - 31 * HOUR, updatedAt: now - 32 * HOUR, ...over });

describe('readResults', () => {
  const entry = { id: 'a', status: 'Partial Failure', net: 5, precision: 'MIN', changed: 6, reason: 'Wrong orbit.' };
  it('reads what the script publishes', () => {
    expect(readResults({ updated: 1, launches: [entry, { id: 'b', status: 'Success', net: 7, precision: null, changed: null }] }, 9)).toEqual({
      updated: 1, checkedAt: 9, launches: [
        { ...entry, status: 'PARTIAL_FAILURE' },
        { id: 'b', status: 'SUCCESS', net: 7, precision: null, changed: null, reason: null },
      ],
    });
  });
  it('skips entries that make no sense, and ignores what it does not know', () => {
    const odd = [null, 3, { ...entry, id: 1 }, { ...entry, status: 'Go' }, { ...entry, status: undefined }, { ...entry, net: '5' }, { ...entry, reason: {}, extra: 1 }];
    expect(readResults({ updated: 1, launches: odd, more: true }, 9).launches).toEqual([{ ...entry, status: 'PARTIAL_FAILURE', reason: null }]);
  });
  it('refuses anything else', () => {
    for (const wrong of [null, [], 'x', {}, { updated: 1 }, { updated: '1', launches: [] }, { launches: [] }]) expect(() => readResults(wrong, 9)).toThrow(SyntaxError);
  });
});

it('only trusts a saved copy that is whole', () => {
  expect(isLaunchResults(results(result()))).toBe(true);
  for (const wrong of [null, 5, {}, { ...results(), checkedAt: 'x' }, { ...results(), launches: [null] }, results(result({ status: 'GO' })), results(result({ net: NaN }))]) {
    expect(isLaunchResults(wrong)).toBe(false);
  }
});

describe('applyResults', () => {
  it('fills in the ending, the reason, and the time it really flew', () => {
    const [l] = applyResults([flown({ webcastLive: true, netPrecision: 'HR', netIsPrecise: false })], results(result({ status: 'FAILURE', reason: 'Engine shut down early.' })));
    expect(l).toMatchObject({
      status: 'FAILURE', failureReason: 'Engine shut down early.', net: now - 30 * HOUR, netPrecision: 'SEC', netIsPrecise: true,
      updatedAt: now - 28 * HOUR, webcastLive: false, missionName: 'Starlink Group 10-1',
    });
  });
  it('never adds a launch, and hands back the same list when nothing changes', () => {
    const cached = [flown({ id: 'other' }), launch({ id: 'l1', status: 'SUCCESS' })];
    expect(applyResults(cached, results(result(), result({ id: 'gone' })))).toBe(cached);
    expect(applyResults(cached, null)).toBe(cached);
  });
  it('leaves a final status alone, but learns why later', () => {
    const failed = flown({ status: 'FAILURE', failureReason: null });
    expect(applyResults([failed], results(result({ status: 'SUCCESS' })))[0]).toBe(failed);
    expect(applyResults([failed], results(result({ status: 'FAILURE', reason: 'Lost.' })))[0]).toEqual({ ...failed, failureReason: 'Lost.' });
    const explained = flown({ status: 'FAILURE', failureReason: 'Known.' });
    expect(applyResults([explained], results(result({ status: 'FAILURE', reason: 'Lost.' })))[0]).toBe(explained);
  });
  it('believes whichever copy Launch Library changed last', () => {
    const newer = flown({ status: 'HOLD', updatedAt: now - 27 * HOUR });
    expect(applyResults([newer], results(result()))[0]).toBe(newer);
    expect(applyResults([flown({ updatedAt: undefined })], results(result()))[0].status).toBe('SUCCESS');
    expect(applyResults([newer], results(result({ changed: null })))[0].status).toBe('SUCCESS');
  });
});
