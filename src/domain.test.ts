import { describe, expect, it } from 'vitest';
import {
  computeDataStatus, deriveRegion, formatCountdown, formatLastUpdated, formatNet, hasClockTime, hasPassed, isNarrower, isSoon, isTracked,
  netChange,
  launchMatchesEntity, mapLaunchDto, mapLaunchesResponse, mergeLaunches, recentlyLaunched, statusFromAbbrev,
  timelineLaunches, upcomingOnly,
  awaitingResult, isFinal, lacksResult, timeReached, zeroLabel,
} from './domain';
import { HOUR, launch, launchDto } from './test-fixtures';

describe('statusFromAbbrev', () => {
  it('maps every known API abbreviation, case- and whitespace-insensitively', () => {
    expect(statusFromAbbrev('Go')).toBe('GO');
    expect(statusFromAbbrev(' TBD ')).toBe('TBD');
    expect(statusFromAbbrev('TBC')).toBe('TBC');
    expect(statusFromAbbrev('Hold')).toBe('HOLD');
    expect(statusFromAbbrev('In Flight')).toBe('IN_FLIGHT');
    expect(statusFromAbbrev('Success')).toBe('SUCCESS');
    expect(statusFromAbbrev('Failure')).toBe('FAILURE');
    expect(statusFromAbbrev('Partial Failure')).toBe('PARTIAL_FAILURE');
  });
  it('falls back to UNKNOWN for anything else', () => {
    expect(statusFromAbbrev('Scrubbed?')).toBe('UNKNOWN');
    expect(statusFromAbbrev(null)).toBe('UNKNOWN');
    expect(statusFromAbbrev(undefined)).toBe('UNKNOWN');
  });
});

describe('formatCountdown', () => {
  it('uses days/hours/minutes when more than a day out', () => {
    expect(formatCountdown(3 * 86_400_000 + 4 * HOUR + 21 * 60_000)).toBe('T− 3d 4h 21m');
  });
  it('drops days under a day out', () => {
    expect(formatCountdown(2 * HOUR + 14 * 60_000 + 59_000)).toBe('T− 2h 14m');
  });
  it('shows seconds under an hour out', () => {
    expect(formatCountdown(38 * 60_000 + 12_000)).toBe('T− 38m 12s');
  });
  it('never goes negative', () => {
    expect(formatCountdown(-5_000)).toBe('T− 0m 0s');
  });
});

describe('passed / soon', () => {
  const now = Date.now();
  it('treats a final status as passed even if net is ahead', () => {
    expect(hasPassed(launch({ status: 'SUCCESS', net: now + HOUR }), now)).toBe(true);
  });
  it('is soon within 24 hours, not beyond, and never once passed', () => {
    expect(isSoon(launch({ net: now + 23 * HOUR }), now)).toBe(true);
    expect(isSoon(launch({ net: now + 25 * HOUR }), now)).toBe(false);
    expect(isSoon(launch({ net: now - 1 }), now)).toBe(false);
  });
});

describe('deriveRegion', () => {
  it('uses the US state for American sites', () => {
    expect(deriveRegion('Cape Canaveral SFS, FL, USA', 'USA')).toEqual(['USA:FL', 'FL, United States']);
  });
  it('uses the country elsewhere, with friendly names for known codes', () => {
    expect(deriveRegion('Baikonur Cosmodrome, Republic of Kazakhstan', 'KAZ')).toEqual(['KAZ', 'Kazakhstan']);
    expect(deriveRegion('Somewhere', 'XYZ')).toEqual(['XYZ', 'XYZ']);
  });
  it('falls back to the country when the US state is unparseable', () => {
    expect(deriveRegion('USA', 'USA')).toEqual(['USA', 'United States']);
  });
  it('returns null with no country', () => {
    expect(deriveRegion('Somewhere', null)).toBeNull();
    expect(deriveRegion('Somewhere', ' ')).toBeNull();
  });
});

describe('entity matching', () => {
  const l = launch();
  it('matches each entity type on its own field', () => {
    expect(launchMatchesEntity(l, 'ROCKET', '164')).toBe(true);
    expect(launchMatchesEntity(l, 'PROVIDER', '121')).toBe(true);
    expect(launchMatchesEntity(l, 'LOCATION', 'Cape Canaveral SFS, FL, USA')).toBe(true);
    expect(launchMatchesEntity(l, 'REGION', 'USA:FL')).toBe(true);
    expect(launchMatchesEntity(l, 'ROCKET', '1')).toBe(false);
    expect(launchMatchesEntity(l, 'LAUNCH', 'l1')).toBe(false);
  });
  it('tracks launches favorited directly or via any entity', () => {
    const fav = (type: 'LAUNCH' | 'ROCKET', refId: string) => ({ type, refId, displayName: '', savedAt: 0 });
    expect(isTracked(l, [fav('LAUNCH', 'l1')])).toBe(true);
    expect(isTracked(l, [fav('ROCKET', '164')])).toBe(true);
    expect(isTracked(l, [fav('ROCKET', '999'), fav('LAUNCH', 'other')])).toBe(false);
  });
});

describe('list shaping', () => {
  const now = Date.now();
  const past1 = launch({ id: 'p1', net: now - 2 * HOUR });
  const past2 = launch({ id: 'p2', net: now - 10 * HOUR });
  const old = launch({ id: 'old', net: now - 100 * HOUR });
  const next = launch({ id: 'n1', net: now + HOUR });
  const later = launch({ id: 'n2', net: now + 5 * HOUR });
  const doneEarly = launch({ id: 'd', net: now + HOUR, status: 'SUCCESS' });

  it('upcomingOnly keeps future, non-final launches in chronological order', () => {
    expect(upcomingOnly([later, past1, doneEarly, next], now).map((l) => l.id)).toEqual(['n1', 'n2']);
  });
  it('recentlyLaunched returns the last 72h, most recent first', () => {
    expect(recentlyLaunched([old, past2, past1, next], now).map((l) => l.id)).toEqual(['p1', 'p2']);
  });
  it('recentlyLaunched falls back to the single most recent past launch', () => {
    expect(recentlyLaunched([old, launch({ id: 'older', net: now - 200 * HOUR }), next], now).map((l) => l.id)).toEqual(['old']);
    expect(recentlyLaunched([next], now)).toEqual([]);
  });
  it('timelineLaunches weaves recent launches in chronologically only when shown', () => {
    expect(timelineLaunches([next, later], [past1], true).map((l) => l.id)).toEqual(['p1', 'n1', 'n2']);
    expect(timelineLaunches([next, later], [past1], false).map((l) => l.id)).toEqual(['n1', 'n2']);
  });
  it('mergeLaunches upserts, drops superseded future launches, keeps recent history', () => {
    const cancelled = launch({ id: 'gone', net: now + 10 * HOUR });
    const ancient = launch({ id: 'ancient', net: now - 24 * 8 * HOUR });
    const updated = launch({ id: 'n1', net: now + 2 * HOUR, missionName: 'Renamed' });
    const merged = mergeLaunches([next, cancelled, past1, ancient], [updated, later], now);
    expect(merged.map((l) => l.id)).toEqual(['p1', 'n1', 'n2']);
    expect(merged[1].missionName).toBe('Renamed');
  });
});

describe('a launch whose result never arrived', () => {
  const now = Date.now();
  it('stops claiming a status once the API no longer lists it', () => {
    const cached = [launch({ id: 'go', net: now - 30 * HOUR }), launch({ id: 'done', net: now - 30 * HOUR, status: 'SUCCESS' }), launch({ id: 'held', net: now - 30 * HOUR, status: 'HOLD' })];
    expect(mergeLaunches(cached, [], now).map((l) => l.status)).toEqual(['UNKNOWN', 'SUCCESS', 'HOLD']);
  });
  it('is only waited for while the API could still post one', () => {
    expect(awaitingResult(launch({ net: now - HOUR }), now)).toBe(true);
    expect(awaitingResult(launch({ net: now - HOUR, status: 'DEPLOYED' }), now)).toBe(true);
    expect(awaitingResult(launch({ net: now - 25 * HOUR }), now)).toBe(false);
    expect(awaitingResult(launch({ net: now - HOUR, status: 'SUCCESS' }), now)).toBe(false);
    expect(awaitingResult(launch({ net: now + HOUR }), now)).toBe(false);
    expect(awaitingResult(launch({ net: now - 36 * HOUR, netPrecision: 'DAY' }), now)).toBe(true);
  });
});

describe('a launch missing its result', () => {
  const now = Date.now();
  it('is one past its time, for as long as it is kept', () => {
    expect(lacksResult(launch({ net: now - HOUR }), now)).toBe(true);
    expect(lacksResult(launch({ net: now - 160 * HOUR, status: 'UNKNOWN' }), now)).toBe(true);
    expect(lacksResult(launch({ net: now - 169 * HOUR, status: 'UNKNOWN' }), now)).toBe(false);
    expect(lacksResult(launch({ net: now - HOUR, status: 'FAILURE' }), now)).toBe(false);
    expect(lacksResult(launch({ net: now + HOUR }), now)).toBe(false);
    expect(lacksResult(launch({ net: now - 12 * HOUR, netPrecision: 'DAY' }), now)).toBe(false);
    expect(lacksResult(launch({ net: 0 }), now)).toBe(false);
  });
  it('is watched closely only for the hours asked', () => {
    expect(awaitingResult(launch({ net: now - 2 * HOUR }), now, 3)).toBe(true);
    expect(awaitingResult(launch({ net: now - 4 * HOUR }), now, 3)).toBe(false);
  });
});

it('reads why a launch failed and when its record changed', () => {
  expect(mapLaunchDto({ id: '1', failreason: 'Lost thrust.', last_updated: '2026-12-23T23:38:57Z' })).toMatchObject({ failureReason: 'Lost thrust.', updatedAt: Date.parse('2026-12-23T23:38:57Z') });
  expect(mapLaunchDto({ id: '1', failreason: '' })).toMatchObject({ failureReason: null, updatedAt: null });
});

describe('a held countdown', () => {
  const now = Date.now();
  const held = (windowEnd: number | null) => launch({ net: now - HOUR, windowEnd, status: 'HOLD' });
  it('stays upcoming until its window closes, for a day at most', () => {
    expect(upcomingOnly([held(now + HOUR)], now)).toHaveLength(1);
    expect(hasPassed(held(now - 1), now)).toBe(true);
    expect(hasPassed(held(null), now)).toBe(true);
    expect(hasPassed(held(now + 200 * HOUR), now + 24 * HOUR)).toBe(true);
    expect(hasPassed(launch({ net: now - HOUR, windowEnd: now + HOUR }), now)).toBe(true);
  });
  it('is still checked on, and never called launched', () => {
    expect(awaitingResult(held(now + HOUR), now)).toBe(true);
    expect(timeReached(held(now + HOUR), now)).toBe(true);
    expect([zeroLabel('HOLD'), zeroLabel('TBC'), zeroLabel('GO'), zeroLabel('IN_FLIGHT')]).toEqual(['Awaiting update', 'Awaiting update', 'Launched', 'Launched']);
  });
});

describe('computeDataStatus', () => {
  it('prioritizes refresh failure, then offline, then stale', () => {
    expect(computeDataStatus(true, true, true)).toBe('REFRESH_FAILED');
    expect(computeDataStatus(false, true, false)).toBe('OFFLINE');
    expect(computeDataStatus(true, true, false)).toBe('STALE');
    expect(computeDataStatus(true, false, false)).toBe('FRESH');
  });
});

describe('API mapping', () => {
  it('maps a full result', () => {
    const l = mapLaunchDto(launchDto())!;
    expect(l).toMatchObject({
      id: 'l1', missionName: 'Starlink Group 10-1', status: 'GO', rocketId: '164', rocketName: 'Falcon 9 Block 5',
      providerId: '121', providerName: 'SpaceX', padName: 'Space Launch Complex 40',
      locationName: 'Cape Canaveral SFS, FL, USA', countryCode: 'USA', webcastUrl: 'https://example.com/high',
      netIsPrecise: true, netPrecision: 'SEC', imageUrl: 'https://images.example/f9-full.jpg', imageCredit: 'SpaceX',
      // "Unknown" is what the API says when it doesn't know; not worth showing.
      imageLicense: null,
    });
  });
  it('keeps a known image license', () => {
    const l = mapLaunchDto(launchDto({ image: { image_url: 'https://x/y.jpg', credit: null, license: { name: 'CC BY 2.0' } } }))!;
    expect(l).toMatchObject({ imageUrl: 'https://x/y.jpg', imageCredit: null, imageLicense: 'CC BY 2.0' });
  });
  it('still maps the older 2.2.0 shape (country_code, vidURLs, plain image URL)', () => {
    const l = mapLaunchDto(launchDto({
      pad: { name: 'LC-39A', location: { name: 'Kennedy Space Center, FL, USA', country_code: 'USA' } },
      vid_urls: undefined,
      vidURLs: [{ priority: 1, url: 'https://example.com/v' }],
      image: 'https://images.example/plain.jpg',
    }))!;
    expect(l).toMatchObject({ countryCode: 'USA', webcastUrl: 'https://example.com/v', imageUrl: 'https://images.example/plain.jpg', imageCredit: null });
  });
  it('maps pad position, orbit, window, weather, booster landing, and the newest update', () => {
    const l = mapLaunchDto(launchDto({
      net_precision: { abbrev: 'HR' },
      window_start: '2026-12-23T20:02:00Z',
      window_end: '2026-12-24T00:02:00Z',
      probability: 80,
      weather_concerns: 'Cumulus Cloud Rule',
      webcast_live: true,
      pad: { name: 'SLC-4E', latitude: 34.632, longitude: '-120.611' },
      mission: { name: 'M', orbit: { name: 'Low Earth Orbit', abbrev: 'LEO' }, vid_urls: [{ url: 'https://example.com/mission' }] },
      vid_urls: [],
      rocket: {
        configuration: { id: 164, name: 'Falcon 9' },
        launcher_stage: [
          { landing: { attempt: true, landing_location: { name: 'Of Course I Still Love You' }, type: { abbrev: 'ASDS' } } },
          { landing: { attempt: false, landing_location: { name: 'Nowhere' } } },
          { landing: null },
        ],
      },
      updates: [
        { comment: 'Older', created_on: '2026-12-01T00:00:00Z' },
        { comment: 'Newer', created_on: '2026-12-20T00:00:00Z' },
      ],
    }))!;
    expect(l).toMatchObject({
      netIsPrecise: false, netPrecision: 'HR', padLat: 34.632, padLon: -120.611, orbitName: 'Low Earth Orbit', orbitCode: 'LEO',
      windowStart: Date.parse('2026-12-23T20:02:00Z'), windowEnd: Date.parse('2026-12-24T00:02:00Z'),
      weatherGoPercent: 80, weatherConcerns: 'Cumulus Cloud Rule', webcastLive: true, webcastUrl: 'https://example.com/mission',
      boosterLanding: 'Of Course I Still Love You (drone ship)', latestUpdate: { text: 'Newer', at: Date.parse('2026-12-20T00:00:00Z') },
    });
  });
  it('knows a deployed payload is not yet a final result', () => {
    expect(mapLaunchDto(launchDto({ status: { abbrev: 'Deployed' } }))!.status).toBe('DEPLOYED');
    expect(isFinal('DEPLOYED')).toBe(false);
  });
  it('leaves an unknown orbit out', () => {
    expect(mapLaunchDto(launchDto({ mission: { name: 'M', orbit: { name: 'Unknown', abbrev: 'N/A' } } }))!.orbitName).toBeNull();
  });
  it('degrades missing or wrongly-typed fields to null instead of failing', () => {
    const l = mapLaunchDto({ id: 7, name: 'Bare', rocket: 'nope', pad: { location: null }, vidURLs: 'x', net: 'garbage' })!;
    expect(l).toMatchObject({ id: '7', missionName: 'Bare', status: 'UNKNOWN', rocketName: null, locationName: null, webcastUrl: null, net: 0, netIsPrecise: true, imageUrl: null });
  });
  it('falls back to rocket short name, then launch name, then a placeholder', () => {
    expect(mapLaunchDto(launchDto({ rocket: { configuration: { id: 1, name: 'Electron' } } }))!.rocketName).toBe('Electron');
    expect(mapLaunchDto({ id: 'x' })!.missionName).toBe('Untitled mission');
  });
  it('drops entries without an id, keeps the rest', () => {
    expect(mapLaunchesResponse({ results: [launchDto(), { name: 'no id' }, null] })).toHaveLength(1);
  });
  it('throws on a response that is not a launch list', () => {
    expect(() => mapLaunchesResponse({ detail: 'nope' })).toThrow(SyntaxError);
    expect(() => mapLaunchesResponse(null)).toThrow(SyntaxError);
  });
});

describe('launch time precision', () => {
  const net = Date.parse('2026-12-26T00:00:00Z');
  const rough = (netPrecision: string) => launch({ net, netPrecision, netIsPrecise: false });

  it.each([
    ['DAY', 'Dec 26, 2026'], ['AM', 'Dec 26, 2026, morning at the launch site'], ['PM', 'Dec 26, 2026, afternoon at the launch site'],
    ['WK', 'Week of Dec 26, 2026'], ['M', 'December 2026'], ['Q4', 'Q4 2026'], ['H2', 'H2 2026'],
    ['Y', '2026'], ['FY', 'Fiscal year 2026'], ['DEC', '2020s'],
  ])('shows %s only as precisely as it is known', (precision, text) => {
    expect(formatNet(rough(precision))).toBe(text);
  });
  it('marks an hour-precision time as approximate', () => {
    expect(formatNet(rough('HR'))).toMatch(/^Around Dec 2[56], 2026/);
    expect(formatNet(launch({ net }))).not.toMatch(/Around/);
  });
  it.each([
    ['M', '2027-01-31T00:00:00Z', '2027-02-02T00:00:00Z'], ['Q1', '2027-03-31T00:00:00Z', '2027-04-02T00:00:00Z'],
    ['H1', '2027-06-30T00:00:00Z', '2027-07-02T00:00:00Z'], ['Y', '2027-12-31T00:00:00Z', '2028-01-02T00:00:00Z'],
  ])('waits out the whole period for %s, wherever in it the API stamped the launch', (netPrecision, during, after) => {
    const l = launch({ net: Date.parse('2027-01-01T00:00:00Z'), netPrecision, netIsPrecise: false });
    expect(hasPassed(l, Date.parse(during))).toBe(false);
    expect(hasPassed(l, Date.parse(after))).toBe(true);
  });
  it('only treats a launch with a clock time as countable', () => {
    expect(hasClockTime(rough('HR'))).toBe(true);
    expect(hasClockTime(rough('DAY'))).toBe(false);
    expect(isSoon(rough('DAY'), net - HOUR)).toBe(false);
  });
  it('keeps a date-only launch upcoming until its day is over', () => {
    expect(hasPassed(rough('DAY'), net + 12 * HOUR)).toBe(false);
    expect(hasPassed(rough('DAY'), net + 30 * HOUR)).toBe(false);
    expect(hasPassed(rough('DAY'), net + 36 * HOUR)).toBe(true);
    expect(hasPassed(rough('WK'), net + 6 * 24 * HOUR)).toBe(false);
    expect(hasPassed(launch({ net }), net)).toBe(true);
  });
});

describe('formatLastUpdated', () => {
  it('reads like "September 14 at 3:42 PM"', () => {
    expect(formatLastUpdated(new Date(2026, 8, 14, 15, 42).getTime())).toMatch(/September 14 at 3:42\s?PM/);
  });
});

describe('netChange', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  const at = (iso: string, netPrecision: string | null = 'MIN') => ({ net: Date.parse(iso), netPrecision });
  const between = (a: ReturnType<typeof at>, b: ReturnType<typeof at>) => netChange(a, b, now);

  it.each([
    ['4 minutes, launching today', '2027-01-01T18:00Z', '2027-01-01T18:04Z', null],
    ['5 minutes, launching today', '2027-01-01T18:00Z', '2027-01-01T18:05Z', 'DELAYED'],
    ['5 minutes earlier, launching today', '2027-01-01T18:00Z', '2027-01-01T17:55Z', 'MOVED_UP'],
    ['29 minutes, days out', '2027-01-06T18:00Z', '2027-01-06T18:29Z', null],
    ['30 minutes, days out', '2027-01-06T18:00Z', '2027-01-06T18:30Z', 'DELAYED'],
    ['into the last day', '2027-01-02T12:10Z', '2027-01-02T11:58Z', 'MOVED_UP'],
    ['a scrub, seen after the old time passed', '2027-01-01T11:00Z', '2027-01-02T11:00Z', 'DELAYED'],
  ] as const)('weighs a shift by how close the launch is: %s', (_, a, b, expected) => {
    expect(between(at(a), at(b))).toBe(expected);
  });

  it('allows an approximate time its hour', () => {
    expect(between(at('2027-01-01T18:00Z', 'HR'), at('2027-01-01T18:40Z'))).toBeNull();
    expect(between(at('2027-01-01T18:40Z'), at('2027-01-01T18:00Z', 'HR'))).toBeNull();
    expect(between(at('2027-01-01T18:00Z', 'HR'), at('2027-01-01T19:00Z', 'HR'))).toBe('DELAYED');
  });

  it.each([
    ['M', '2027-01-31', 'MIN', '2027-01-12T18:00Z', 'TIME_SET'],
    ['DAY', '2027-01-03', 'MIN', '2027-01-04T05:00Z', 'TIME_SET'], // still the 3rd in California
    ['DAY', '2027-01-03', 'MIN', '2027-01-02T13:00Z', 'TIME_SET'], // already the 3rd in New Zealand
    ['DAY', '2027-01-03', 'MIN', '2027-01-04T18:00Z', 'DELAYED'],
    ['DAY', '2027-01-03', 'MIN', '2027-01-01T18:00Z', 'MOVED_UP'],
    ['MIN', '2027-01-03T18:00Z', 'DAY', '2027-01-03', 'TIME_UNSET'],
    ['MIN', '2027-01-03T18:00Z', 'M', '2027-01-31', 'DATE_UNSET'],
    ['MIN', '2027-01-03T18:00Z', 'M', '2027-02-28', 'DELAYED'],
    ['MIN', '2027-01-03T18:00Z', 'DAY', '2027-01-05', 'DELAYED'],
    [null, '2027-01-03T18:00Z', 'DAY', '2027-01-03', 'TIME_UNSET'],
    ['M', '2027-01-31', 'DAY', '2027-01-12', 'DATE_SET'],
    ['DAY', '2027-01-12', 'M', '2027-01-31', 'DATE_UNSET'],
    ['DAY', '2027-01-12', 'DAY', '2027-01-13', 'DELAYED'],
    ['DAY', '2027-01-12', 'DAY', '2027-01-11', 'MOVED_UP'],
    ['AM', '2027-01-12', 'PM', '2027-01-12', 'DELAYED'],
    ['M', '2027-01-31', 'M', '2027-02-28', 'DELAYED'],
    ['M', '2027-12-31', 'M', '2028-01-31', 'DELAYED'],
    ['Q1', '2027-03-31', 'Q2', '2027-06-30', 'DELAYED'],
    ['H1', '2027-06-30', 'H2', '2027-12-31', 'DELAYED'],
    ['Y', '2027-12-31', 'Y', '2028-12-31', 'DELAYED'],
    ['FY', '2027-09-30', 'DAY', '2026-11-05', 'DATE_SET'],
  ] as const)('compares %s %s with %s %s as periods', (p1, a, p2, b, expected) => {
    expect(between(at(a, p1), at(b, p2))).toBe(expected);
  });

  it.each([
    ['M', '2027-01-01', 'M', '2027-01-31'], // a placeholder restamped
    ['Q1', '2027-03-31', 'M', '2027-02-28'],
    ['M', '2027-02-28', 'Q1', '2027-03-31'],
    ['WK', '2027-01-04', 'M', '2027-01-31'],
    ['DAY', '2027-01-12', 'AM', '2027-01-12'],
  ] as const)('says nothing when %s %s becomes %s %s', (p1, a, p2, b) => {
    expect(between(at(a, p1), at(b, p2))).toBeNull();
  });

  it('knows which of two dates says more', () => {
    expect(isNarrower(at('2027-02-28', 'M'), at('2027-03-31', 'Q1'))).toBe(true);
    expect(isNarrower(at('2027-01-01T18:40Z'), at('2027-01-01T18:00Z', 'HR'))).toBe(true);
    expect(isNarrower(at('2027-01-01T18:40Z'), at('2027-01-01T18:00Z'))).toBe(false);
  });
});

it('keeps a morning-only launch upcoming until the day is over', () => {
  const l = launch({ net: Date.parse('2027-01-12T00:00:00Z'), netPrecision: 'AM' });
  expect(hasPassed(l, Date.parse('2027-01-13T11:59:00Z'))).toBe(false);
  expect(hasPassed(l, Date.parse('2027-01-13T12:00:00Z'))).toBe(true);
});
