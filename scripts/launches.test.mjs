import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, mapResults } from './launches.mjs';

const DAY = 86_400_000;
const now = Date.parse('2026-12-24T12:00:00Z');
const raw = (over = {}) => ({
  id: 'a', status: { id: 3, abbrev: 'Success' }, net: '2026-12-23T05:16:00Z', net_precision: { abbrev: 'MIN' },
  last_updated: '2026-12-23T23:38:57Z', failreason: '', ...over,
});
const older = Array.from({ length: 12 }, (_, i) => raw({ id: `old-${i}`, net: new Date(now - (20 + i) * DAY).toISOString() }));
const body = (...launches) => ({ results: [...launches, ...older] });

describe('mapResults', () => {
  it('keeps what the app needs', () => {
    expect(mapResults(body(raw()), now)).toEqual([
      { id: 'a', status: 'Success', net: Date.parse('2026-12-23T05:16:00Z'), precision: 'MIN', changed: Date.parse('2026-12-23T23:38:57Z') },
    ]);
  });
  it('gives the reason for a failure, shortened if it runs on, and never for a success', () => {
    const [failed, partly, long, fine] = mapResults(body(
      raw({ id: 'f', status: { abbrev: 'Failure' }, failreason: ' 1st stage failure. ' }),
      raw({ id: 'p', status: { abbrev: 'Partial Failure' } }),
      raw({ id: 'l', status: { abbrev: 'Failure' }, failreason: 'x'.repeat(2_000) }),
      raw({ id: 's', failreason: 'left over' }),
    ), now);
    expect(failed.reason).toBe('1st stage failure.');
    expect(partly).not.toHaveProperty('reason');
    expect(long.reason).toHaveLength(500);
    expect(fine).not.toHaveProperty('reason');
  });
  it('leaves out launches without an ending, with an unreadable or future time, or from too long ago', () => {
    const ids = mapResults(body(
      raw(), raw({ id: 'flying', status: { abbrev: 'In Flight' } }), raw({ id: 'none', status: null }), raw({ id: 'bad', net: 'soon' }),
      raw({ id: 'future', net: '2026-12-25T00:00:00Z' }), raw({ id: 7 }), null,
    ), now).map((l) => l.id);
    expect(ids).toEqual(['a']);
  });
  it('copes with a missing precision or change time', () => {
    expect(mapResults(body(raw({ net_precision: null, last_updated: null })), now)[0]).toMatchObject({ precision: null, changed: null });
  });
  it('refuses a response that is not the recent launches', () => {
    for (const wrong of [null, {}, { detail: 'throttled' }, { results: [raw()] }]) expect(() => mapResults(wrong, now)).toThrow(/Not the list/);
    expect(() => mapResults(body(), now)).toThrow(/No finished launches/);
  });
});

describe('a whole run', () => {
  let dir;
  const file = () => JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
  const serve = (respond) => vi.stubGlobal('fetch', vi.fn(async () => respond()));
  const recent = () => raw({ net: new Date(Date.now() - DAY).toISOString() });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'launches-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { rmSync(dir, { recursive: true }); vi.unstubAllGlobals(); vi.restoreAllMocks(); process.exitCode = undefined; });

  it('writes one small file with one request', async () => {
    serve(() => Response.json(body(recent())));
    await main(dir);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toEqual(['results.json']);
    expect(file()).toMatchObject({ updated: expect.any(Number), launches: [{ id: 'a', status: 'Success' }] });
    expect(process.exitCode).toBeUndefined();
  });
  it.each([
    ['a rate limit', () => new Response('{"detail":"Request was throttled."}', { status: 429 })],
    ['an error page', () => new Response('<html>busy</html>')],
    ['a cut-short list', () => Response.json({ results: [recent()] })],
    ['no connection', () => { throw new TypeError('fetch failed'); }],
  ])('keeps the previous file after %s, without counting as broken', async (_, respond) => {
    serve(() => Response.json(body(recent())));
    await main(dir);
    const before = file();
    serve(respond);
    await main(dir);
    expect(file()).toEqual(before);
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/^::warning::results\.json: /));
    expect(process.exitCode).toBeUndefined();
  });
  it('fails when there is nothing to publish at all', async () => {
    serve(() => new Response('', { status: 429 }));
    await main(dir);
    expect(process.exitCode).toBe(1);
  });
});
