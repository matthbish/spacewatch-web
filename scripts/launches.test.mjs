import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feed, main, mapResults, mapSchedule, updateEvents } from './launches.mjs';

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

const HOUR = 3_600_000;
const at = (ms) => new Date(ms).toISOString();
const planned = (id, net, over = {}) => ({
  id, name: `Falcon 9 | ${id}`, status: { abbrev: 'Go' }, net: at(net), net_precision: { abbrev: 'MIN' },
  rocket: { configuration: { id: 164, name: 'Falcon 9', full_name: 'Falcon 9 Block 5' } }, launch_service_provider: { id: 121, name: 'SpaceX' },
  mission: { name: id }, pad: { location: { name: 'Cape Canaveral SFS, FL, USA' } }, failreason: '', ...over,
});
/** A full list: the given launches, then ones with only a month, which don't go on a calendar. */
const list = (...launches) => ({
  results: [...launches, ...Array.from({ length: 60 }, (_, i) => planned(`later-${i}`, now + (60 + i) * DAY, { net_precision: { abbrev: 'M' } }))],
});
const steps = (...lists) => lists.reduce((saved, [upcoming, previous, time = now]) => updateEvents(saved, upcoming, previous, time), []);
const only = (launches, id) => feed('x', launches.filter((l) => l.id === id)).replace(/\r\n /g, '');

describe('updateEvents', () => {
  const due = now + 3 * DAY;
  it('puts launches with a date on the calendar, and leaves out those with only a month or quarter', () => {
    const launches = steps([list(planned('b', due + HOUR), planned('a', due), planned('day', due, { net_precision: { abbrev: 'DAY' } }), planned('q', due, { net_precision: { abbrev: 'Q1' } })), null]);
    expect(launches.map((l) => l.id)).toEqual(['a', 'day', 'b']);
    const text = only(launches, 'a');
    expect(text).toContain('UID:feed_a@spacewatch-web\r\nDTSTAMP:20261224T120000Z\r\nLAST-MODIFIED:20261224T120000Z\r\nSEQUENCE:0\r\nDTSTART:20261227T120000Z\r\nDTEND:20261227T123000Z\r\nTRANSP:TRANSPARENT\r\nSUMMARY:Falcon 9 Block 5 · a\r\n');
    expect(text.match(/TRIGGER:.*/g)).toEqual(['TRIGGER:-PT1H']);
    expect(only(launches, 'day')).toContain('DTSTART;VALUE=DATE:20261227\r\nDTEND;VALUE=DATE:20261228');
    expect(only(launches, 'day')).not.toContain('VALARM');
  });
  it('makes exactly the same file while nothing changes, and leaves the other events alone when one does', () => {
    const [one, two] = [planned('a', due), planned('b', due)];
    const first = steps([list(one, two), null]);
    const second = updateEvents(first, list({ ...one, last_updated: at(now) }, two), { results: [] }, now + 2 * HOUR);
    expect(feed('x', second)).toBe(feed('x', first));
    const third = updateEvents(second, list(planned('a', due + HOUR), two), null, now + 4 * HOUR);
    expect(only(third, 'b')).toBe(only(first, 'b'));
    expect(only(third, 'a')).toMatch(/UID:feed_a@.*\r\nDTSTAMP:20261224T160000Z\r\nLAST-MODIFIED:20261224T160000Z\r\nSEQUENCE:1\r\nDTSTART:20261227T130000Z/);
  });
  it('says a launch that lost its date is postponed, and moves it once it has a new one', () => {
    const month = planned('a', due + 20 * DAY, { net_precision: { abbrev: 'M' } });
    const postponed = steps([list(planned('a', due)), null], [list(month), null]);
    expect(only(postponed, 'a')).toMatch(/DTSTART:20261227T120000Z[^]*SUMMARY:Postponed: Falcon 9 Block 5 · a[^]*no longer has a set date/);
    expect(only(postponed, 'a')).not.toContain('VALARM');
    expect(feed('x', updateEvents(postponed, list(month), null, now + HOUR))).toBe(feed('x', postponed));
    const back = updateEvents(postponed, list(planned('a', due + 9 * DAY)), null, now + HOUR);
    expect(only(back, 'a')).toMatch(/SEQUENCE:2[^]*DTSTART:20270105T120000Z[^]*SUMMARY:Falcon 9 Block 5 · a[^]*VALARM/);
  });
  it('says so when a launch is dropped from the schedule, but not when it has simply had its time', () => {
    const start = steps([list(planned('gone', due), planned('flown', now + HOUR), planned('b', due), planned('c', due)), null]);
    const launches = updateEvents(start, list(planned('b', due), planned('c', due)), null, now + 2 * DAY);
    expect(only(launches, 'gone')).toMatch(/DTSTART:20261227T120000Z[^]*SUMMARY:Off the schedule: /);
    expect(only(launches, 'flown')).toContain('SUMMARY:Falcon 9 Block 5 · flown');
  });
  it('keeps a flown launch for a month with how it ended, whichever list says so', () => {
    const net = now + HOUR;
    const failed = planned('a', net + 90_000, { status: { abbrev: 'Failure' }, failreason: 'Second stage; no restart.' });
    const start = steps([list(planned('a', net), planned('b', due)), null]);
    const viaPrevious = updateEvents(start, list(planned('b', due)), { results: [failed] }, now + 2 * DAY);
    const viaUpcoming = updateEvents(start, list(failed, planned('b', due)), null, now + 2 * DAY);
    for (const launches of [viaPrevious, viaUpcoming]) {
      expect(only(launches, 'a')).toMatch(/DTSTART:20261224T130130Z[^]*DESCRIPTION:The launch failed\. Second stage\\; no restart\.\r\n/);
      expect(only(launches, 'a')).not.toMatch(/VALARM|https/);
    }
    // Leaving the upcoming list a day later changes nothing.
    expect(only(updateEvents(viaUpcoming, list(planned('b', due)), { results: [failed] }, now + 3 * DAY), 'a')).toBe(only(viaUpcoming, 'a'));
    const later = updateEvents(viaPrevious, list(planned('n', now + 40 * DAY)), null, now + 32 * DAY);
    expect(later.map((l) => l.id)).toEqual(['b', 'n']);
  });
  it('takes the outcome of a launch known only by its day, or by less', () => {
    const start = steps([list(planned('a', now - 6 * HOUR, { net_precision: { abbrev: 'DAY' } })), null]);
    const done = { status: { abbrev: 'Success' }, net_precision: { abbrev: 'M' } };
    expect(only(updateEvents(start, list(planned('a', due, done)), null, now), 'a')).toMatch(/VALUE=DATE:20261224[^]*SUMMARY:Falcon 9 Block 5 · a[^]*Launched successfully/);
    expect(only(updateEvents(start, list(planned('b', due)), { results: [planned('a', now, done)] }, now), 'a')).toMatch(/VALUE=DATE:20261224[^]*Launched successfully/);
  });
  it('starts with the past month, so a provider that has just flown has a calendar', () => {
    const flown = (id, days, over) => planned(id, now - days * DAY, { status: { abbrev: 'Success' }, ...over });
    const launches = updateEvents([], list(planned('b', due)), { results: [flown('a', 1), flown('old', 31), flown('vague', 2, { net_precision: { abbrev: 'M' } })] }, now);
    expect(launches.map((l) => l.id)).toEqual(['a', 'b']);
  });
  it("doesn't call a launch off for being further ahead than the list goes", () => {
    const far = planned('far', now + 200 * DAY, { net_precision: { abbrev: 'DAY' } });
    const start = steps([list(planned('a', due), far), null]);
    expect(only(updateEvents(start, list(planned('a', due)), null, now), 'far')).toBe(only(start, 'far'));
  });
  it("keeps each provider's latest launch however old, because a calendar can't be empty", () => {
    const rare = (id, net) => planned(id, net, { launch_service_provider: { id: 9, name: 'Rare' } });
    const launches = steps([list(rare('r1', now + HOUR), rare('r2', now + DAY), planned('b', due)), null], [list(planned('c', now + 90 * DAY)), null, now + 80 * DAY]);
    expect(launches.map((l) => l.id)).toEqual(['r2', 'c']);
  });
  it("links to the launch's page only while the app has it", () => {
    const launches = steps([list(...Array.from({ length: 31 }, (_, i) => planned(`l${i}`, due + i * HOUR))), null]);
    expect(only(launches, 'l29')).toContain('https://matthbish.github.io/spacewatch-web/#/launch/l29');
    expect(only(launches, 'l30')).toContain('https://matthbish.github.io/spacewatch-web/\r\n');
  });
  it('refuses lists that make no sense', () => {
    const start = steps([list(...['a', 'b', 'c', 'd'].map((id) => planned(id, due))), null]);
    for (const wrong of [null, {}, { detail: 'throttled' }, { results: [planned('a', due)] }]) expect(() => updateEvents(start, wrong, null, now)).toThrow(/Not the list/);
    expect(() => updateEvents(start, list(planned('d', due)), null, now)).toThrow(/3 of 4 launches are missing/);
    expect(() => updateEvents([], list(), null, now)).toThrow(/No launches with a date/);
  });
  it('copes with entries that are broken or bare', () => {
    const launches = steps([list(null, {}, planned('b\nX:1', due), planned('bad', due, { net: 'soon' }), { id: 'bare', net: at(due) }, { id: 'named', name: 'Mystery', net: at(due), net_precision: null }), null]);
    expect(launches.map((l) => l.title)).toEqual(['Untitled mission', 'Mystery']);
    expect(only(launches, 'bare')).not.toContain('LOCATION');
  });
  it('keeps a launch whose new time makes no sense where it was', () => {
    const start = steps([list(planned('a', due)), null]);
    expect(only(updateEvents(start, list(planned('a', due, { net: null }), planned('b', due)), null, now), 'a')).toBe(only(start, 'a'));
  });
});

describe('mapSchedule', () => {
  const due = now + 3 * DAY;
  it('has every launch in either list once, in order, with what the app needs', () => {
    const both = planned('both', now - HOUR, { status: { abbrev: 'Failure' }, failreason: 'Lost thrust.', last_updated: at(now) });
    const launches = mapSchedule(list(both, planned('q', due, { net_precision: { abbrev: 'Q1' }, failreason: 'left over' })), body(raw(), both), []);
    expect(launches.filter((l) => l.id === 'both')).toEqual([{ id: 'both', status: 'Failure', net: now - HOUR, precision: 'MIN', changed: now, reason: 'Lost thrust.' }]);
    expect(launches.find((l) => l.id === 'q')).toEqual({ id: 'q', status: 'Go', net: due, precision: 'Q1', changed: null });
    expect(launches).toHaveLength(1 + 1 + 1 + 12 + 60);
    expect(launches.map((l) => l.net)).toEqual(launches.map((l) => l.net).sort((a, b) => a - b));
  });
  it('carries over the ones that flew when their list is missing, and leaves out broken records', () => {
    const saved = [{ id: 'flown', status: 'Success', net: 1, precision: null, changed: null }, { id: 'planned', status: 'Go', net: 2, precision: null, changed: null }];
    const ids = mapSchedule({ results: [null, {}, { id: 'x', net: null }, planned('a', due)] }, null, saved).map((l) => l.id);
    expect(ids).toEqual(['flown', 'a']);
  });
});

describe('feed', () => {
  it('is named, asks to be checked every two hours, and folds and escapes', () => {
    const text = feed('Größe, Ltd; launches', steps([list(planned('a', now + DAY, { mission: { name: 'A, B; C\\D\n\u0007 — ' + '火'.repeat(60) } })), null]));
    expect(text).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/SpaceWatch\/\/EN\r\nNAME:Größe\\, Ltd\\; launches\r\nX-WR-CALNAME:Größe\\, Ltd\\; launches\r\nREFRESH-INTERVAL;VALUE=DURATION:PT2H\r\nX-PUBLISHED-TTL:PT2H\r\nBEGIN:VEVENT/);
    expect(text.replace(/\r\n /g, '')).toContain('A\\, B\\; C\\\\D\\n  — 火');
    expect(text.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true);
    expect(text.replaceAll('\r\n', '')).not.toMatch(/\p{Cc}/u);
    expect(text.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });
});

describe('a whole run', () => {
  let dir;
  const file = () => JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
  const read = (name) => readFileSync(join(dir, name), 'utf8');
  const soon = () => list(planned('a', Date.now() + DAY), planned('e', Date.now() + DAY, { launch_service_provider: { id: 147, name: 'Rocket Lab' } }));
  const serve = (respond, upcoming = () => Response.json(soon())) => vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('/upcoming/') ? upcoming() : respond())));
  const recent = () => raw({ net: new Date(Date.now() - DAY).toISOString() });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'launches-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { rmSync(dir, { recursive: true }); vi.unstubAllGlobals(); vi.restoreAllMocks(); process.exitCode = undefined; });

  it('writes the results and the calendars with one request each', async () => {
    serve(() => Response.json(body(recent())));
    await main(dir);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir).sort()).toEqual(['calendar.json', 'launches-121.ics', 'launches-147.ics', 'launches.ics', 'results.json', 'schedule.json']);
    expect(read('launches.ics')).toMatch(/UID:feed_a@[^]*UID:feed_e@/);
    expect(read('launches.ics')).toContain('X-WR-CALNAME:Rocket launches');
    expect(read('launches-147.ics')).toContain('X-WR-CALNAME:Rocket Lab launches');
    expect(read('launches-147.ics')).toMatch(/UID:feed_e@/);
    expect(read('launches-147.ics')).not.toMatch(/UID:feed_a@/);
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
  it.each([
    ['a rate limit', () => new Response('{"detail":"Request was throttled."}', { status: 429 })],
    ['a cut-short list', () => Response.json({ results: [planned('a', Date.now() + DAY)] })],
    ['no connection', () => { throw new TypeError('fetch failed'); }],
  ])('keeps every calendar as it was after %s, and still updates the results', async (_, upcoming) => {
    serve(() => Response.json(body(recent())));
    await main(dir);
    const names = readdirSync(dir).filter((n) => n !== 'results.json');
    const before = names.map(read);
    serve(() => Response.json(body(raw({ id: 'z', net: recent().net }))), upcoming);
    await main(dir);
    expect(names.map(read)).toEqual(before);
    expect(file().launches[0].id).toBe('z');
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/^::warning::launches\.ics: /));
    expect(process.exitCode).toBeUndefined();
  });
  it('publishes the schedule with both lists, and keeps it whenever the new one is in doubt', async () => {
    const schedule = () => JSON.parse(read('schedule.json'));
    serve(() => Response.json(body(recent())));
    await main(dir);
    expect(schedule()).toMatchObject({ updated: expect.any(Number) });
    expect(schedule().launches.map((l) => l.id)).toEqual(expect.arrayContaining(['a', 'old-0', 'e', 'later-0']));
    const before = read('schedule.json');
    // Four of the five that were coming up are gone at once: a broken answer, not news.
    serve(() => Response.json(body(recent())), () => Response.json(list(...['a', 'b', 'c', 'd', 'e'].map((id) => planned(id, Date.now() + DAY)))));
    await main(dir);
    const full = read('schedule.json');
    serve(() => Response.json(body(recent())), () => Response.json(list(planned('e', Date.now() + DAY))));
    await main(dir);
    expect(read('schedule.json')).toBe(full);
    expect(full).not.toBe(before);
    serve(() => new Response('', { status: 429 }), () => Response.json(list(...['a', 'b', 'c', 'd'].map((id) => planned(id, Date.now() + DAY)))));
    await main(dir);
    expect(schedule().launches.map((l) => l.id)).toEqual(expect.arrayContaining(['old-0', 'd']));
    expect(schedule().launches.map((l) => l.id)).not.toContain('e');
    expect(process.exitCode).toBeUndefined();
  });
  it('updates the calendars when the results are turned away', async () => {
    serve(() => Response.json(body(recent())));
    await main(dir);
    serve(() => new Response('', { status: 429 }), () => Response.json(list(...soon().results.slice(0, 2), planned('new', Date.now() + DAY))));
    await main(dir);
    expect(read('launches.ics')).toContain('UID:feed_new@');
  });
  it("goes on publishing a provider's calendar once it has nothing coming up", async () => {
    serve(() => Response.json(body(recent())));
    await main(dir);
    const before = read('launches-147.ics');
    serve(() => Response.json(body(recent())), () => Response.json(list(planned('a', Date.now() + DAY))));
    await main(dir);
    expect(read('launches-147.ics')).not.toBe(before);
    expect(read('launches-147.ics')).toContain('SUMMARY:Off the schedule: ');
  });
  it.each([
    ['someone else’s', {}],
    ['nobody’s', { launch_service_provider: null }],
  ])('never empties the file of a provider whose only launch turns out to be %s', async (_, moved) => {
    const at = Date.now() + DAY;
    const theirs = { ...planned('e', at), launch_service_provider: { id: 147, name: 'Rocket Lab' } };
    const version = () => Number(/SEQUENCE:(\d+)/.exec(read('launches-147.ics'))[1]);
    serve(() => Response.json(body(recent())), () => Response.json(list(planned('a', at), theirs)));
    await main(dir);
    const before = read('launches-147.ics');
    serve(() => Response.json(body(recent())), () => Response.json(list(planned('a', at), { ...planned('e', at), ...moved })));
    await main(dir);
    const after = read('launches-147.ics');
    expect(before).toContain('VALARM');
    expect(after).toContain('SUMMARY:Off the schedule: ');
    expect(after).not.toContain('VALARM');
    expect(read('launches.ics')).toContain('UID:feed_e@');
    await main(dir);
    expect(read('launches-147.ics')).toBe(after);
    const offTheSchedule = version();
    serve(() => Response.json(body(recent())), () => Response.json(list(planned('a', at), theirs)));
    await main(dir);
    expect(read('launches-147.ics')).not.toContain('Off the schedule');
    expect(version()).toBeGreaterThan(offTheSchedule);
  });
  it('fails when there is nothing to publish at all', async () => {
    serve(() => new Response('', { status: 429 }), () => new Response('', { status: 429 }));
    await main(dir);
    expect(process.exitCode).toBe(1);
    expect(readdirSync(dir)).toEqual([]);
  });
});
