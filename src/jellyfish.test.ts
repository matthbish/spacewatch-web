import { describe, expect, it } from 'vitest';
import type { Launch } from './domain';
import {
  type Place, compass, distanceKm, describeSighting, explainNoCandidates, flightPaths, formatDistance, jellyfishFootprint, jellyfishCandidates, jellyfishVerdict,
  sunElevation,
} from './jellyfish';
import { launch } from './test-fixtures';

const CAPE = { padLat: 28.5618571, padLon: -80.577366 };
const VANDENBERG = { padLat: 34.632, padLon: -120.611 };
const ORLANDO: Place = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
const LA: Place = { name: 'Los Angeles, CA', lat: 34.05, lon: -118.24 };
const WINTERVILLE: Place = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const LONDON: Place = { name: 'London, United Kingdom', lat: 51.51, lon: -0.13 };

const at = (utc: string, extra: Partial<Launch> = {}) => launch({ ...CAPE, net: Date.parse(utc), ...extra });

describe('sun position', () => {
  it('matches known sunrises and solstice noon', () => {
    // Sunrise at the Cape in early May is about 6:36 AM EDT, with the disc's centre 0.83° down.
    expect(Math.abs(sunElevation(28.56, -80.58, Date.parse('2022-05-06T10:36:00Z')) + 0.83)).toBeLessThan(1);
    expect(sunElevation(23.44, 0, Date.parse('2024-06-20T12:02:00Z'))).toBeGreaterThan(89);
  });
});

describe('launches that really made a jellyfish', () => {
  const crew = { missionType: 'Human Exploration' };
  const resupply = { missionType: 'Resupply' };
  it.each<[string, string, Partial<Launch>, Place]>([
    ['CRS-15', '2018-06-29T09:42:00Z', resupply, ORLANDO],
    ['Crew-2', '2021-04-23T09:49:00Z', crew, ORLANDO],
    ['Inspiration4', '2021-09-16T00:02:00Z', crew, ORLANDO],
    ['Starlink 4-17', '2022-05-06T09:42:00Z', {}, ORLANDO],
    ['MUOS-4', '2015-09-02T10:18:00Z', { orbitCode: 'GTO' }, ORLANDO],
    ['Starlink 10-26', '2025-07-26T09:01:00Z', {}, ORLANDO],
    ['CRS-35', '2026-10-13T10:33:00Z', resupply, ORLANDO],
    ['Iridium 4', '2017-12-23T01:27:00Z', { ...VANDENBERG, orbitCode: 'PO' }, LA],
    ['SAOCOM 1A', '2018-10-08T02:21:00Z', { ...VANDENBERG, orbitCode: 'SSO' }, LA],
    ['Starlink, Feb 2025', '2025-02-11T02:09:00Z', VANDENBERG, LA],
    ['Starlink, Apr 2026', '2026-04-23T03:23:00Z', VANDENBERG, LA],
  ])('%s', (_, utc, extra, place) => {
    expect(jellyfishVerdict(at(utc, extra), place)).toMatchObject({ visible: true });
  });
});

describe('launches that could not', () => {
  it.each<[string, string, Partial<Launch>, Place, string]>([
    ['midday', '2026-03-04T17:00:00Z', {}, ORLANDO, 'DAYLIGHT'],
    ['the middle of a winter night', '2026-01-15T05:00:00Z', {}, ORLANDO, 'TOO_DARK'],
    ['twilight, but an ocean away', '2022-05-06T09:42:00Z', {}, LONDON, 'TOO_FAR'],
    ['only a date known', '2026-03-04T00:00:00Z', { netPrecision: 'DAY', netIsPrecise: false }, ORLANDO, 'NO_TIME'],
    ['a suborbital hop', '2022-05-06T09:42:00Z', { orbitCode: 'Sub' }, ORLANDO, 'SUBORBITAL'],
    ['an unknown pad position', '2022-05-06T09:42:00Z', { padLat: null }, ORLANDO, 'NO_SITE'],
  ])('%s', (_, utc, extra, place, reason) => {
    expect(jellyfishVerdict(at(utc, extra), place)).toMatchObject({ visible: false, reason });
  });
});

describe('what to tell the viewer', () => {
  it('says when and where to look, up the coast from the pad', () => {
    const l = at('2022-05-06T09:42:00Z', { missionType: 'Resupply' });
    const v = jellyfishVerdict(l, WINTERVILLE);
    if (!v.visible) throw new Error('expected a sighting');
    expect(v.sighting.start).toBeGreaterThan(l.net + 120_000);
    expect(v.sighting.end).toBeLessThan(l.net + 600_000);
    expect(['south', 'southeast']).toContain(compass(v.sighting.bearing));
    expect(v.sighting.distanceKm).toBeCloseTo(distanceKm(35.53, -77.4, CAPE.padLat, CAPE.padLon), 5);
  });

  it('points to where the plume first appears, not where it peaks', () => {
    // Seen from North Carolina, a launch up the coast rises in the south and leaves to the east.
    const v = jellyfishVerdict(at('2022-05-06T09:42:00Z', { missionType: 'Resupply' }), WINTERVILLE);
    if (!v.visible) throw new Error('expected a sighting');
    expect(compass(v.sighting.bearing)).toBe('south');
    expect(compass(v.sighting.endBearing)).toBe('east');
  });

  it('describes a sighting in plain words', () => {
    const s = { chance: 'LIKELY' as const, start: 0, end: 400_000, visibleMs: 180_000, bearing: 315, endBearing: 200, elevation: 45, distanceKm: 200 };
    expect(describeSighting(s, () => '5:51 PM')).toBe(
      'Look northwest around 5:51 PM. The plume should glow for about 3 minutes as it heads south, climbing about halfway up the sky.');
    expect(describeSighting({ ...s, endBearing: 315, elevation: 9 }, () => '5:51 PM')).toMatch(/3 minutes, staying low/);
  });

  it('is less sure when the time is approximate', () => {
    const exact = jellyfishVerdict(at('2021-04-23T09:49:00Z', { missionType: 'Human Exploration' }), ORLANDO);
    const rough = jellyfishVerdict(at('2021-04-23T09:49:00Z', { missionType: 'Human Exploration', netPrecision: 'HR', netIsPrecise: false }), ORLANDO);
    expect(exact).toMatchObject({ sighting: { chance: 'LIKELY' } });
    expect(rough).toMatchObject({ sighting: { chance: 'POSSIBLE' } });
  });

  it('looks for a polar launch from Plesetsk to the north, where it flies', () => {
    const l = at('2027-03-20T16:30:00Z', { padLat: 62.93, padLon: 40.46, orbitCode: 'SSO' });
    const slots = Array.from({ length: 144 }, (_, i) => ({ ...l, net: l.net + i * 600_000 }));
    const seenFrom = (place: Place) => slots.filter((s) => jellyfishVerdict(s, place).visible).length;
    expect(seenFrom({ name: 'Murmansk, Russia', lat: 68.97, lon: 33.08 })).toBeGreaterThan(0);
    expect(seenFrom({ name: 'Moscow, Russia', lat: 55.75, lon: 37.62 })).toBe(0);
  });

  it('re-evaluates when the viewer moves', () => {
    const l = at('2022-05-06T09:42:00Z');
    expect(jellyfishVerdict(l, ORLANDO).visible).toBe(true);
    expect(jellyfishVerdict(l, LONDON).visible).toBe(false);
  });
});

describe('footprint', () => {
  const dawn = at('2022-05-06T09:42:00Z', { missionType: 'Resupply' });
  const nearest = (cells: [number, number][], p: Place) => Math.min(...cells.map(([lat, lon]) => distanceKm(p.lat, p.lon, lat, lon)));

  it('agrees with the verdict for people inside and outside it', () => {
    const f = jellyfishFootprint(dawn)!;
    const all = [...f.likely, ...f.possible];
    expect(f.paths).toHaveLength(1);
    expect(nearest(all, ORLANDO)).toBeLessThan(60);
    expect(nearest(all, WINTERVILLE)).toBeLessThan(60);
    expect(nearest(all, LONDON)).toBeGreaterThan(2000);
    for (const [lat, lon] of all.filter((_, i) => i % 40 === 0)) {
      expect(jellyfishVerdict(dawn, { name: 'x', lat, lon }).visible).toBe(true);
    }
  });
  it('separates everywhere-visible from depends-on-the-path', () => {
    const f = jellyfishFootprint(at('2022-05-06T09:42:00Z'))!;
    expect(f.paths).toHaveLength(3);
    expect(f.likely.length).toBeGreaterThan(0);
    expect(f.possible.length).toBeGreaterThan(0);
  });
  it.each([
    ['at midday', at('2026-06-04T17:00:00Z')],
    ['with only a date', at('2022-05-06T00:00:00Z', { netPrecision: 'DAY' })],
    ['from a site whose flight direction is a guess', at('2022-05-06T09:42:00Z', { padLat: 28.2, padLon: 102 })],
  ])('is nothing for a launch %s', (_, l) => expect(jellyfishFootprint(l)).toBeNull());
});

describe('flight paths', () => {
  it('climb from the pad to orbit, one line per plausible direction', () => {
    const [path] = flightPaths(at('2022-05-06T09:42:00Z', { missionType: 'Resupply' }))!;
    expect(path[0]).toEqual([expect.closeTo(CAPE.padLat, 6), expect.closeTo(CAPE.padLon, 6), 0]);
    const heights = path.map((p) => p[2]);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(heights[heights.length - 1]).toBeGreaterThan(150);
    expect(flightPaths(at('2022-05-06T09:42:00Z'))).toHaveLength(3);
  });
  it.each<[string, number, number, 'SSO' | 'PO', string[]]>([
    ['Plesetsk', 62.93, 40.46, 'SSO', ['north']],
    ['Plesetsk', 62.93, 40.46, 'PO', ['north', 'north']],
    ['Vostochny', 51.88, 128.33, 'SSO', ['north']],
    ['Baikonur', 45.92, 63.34, 'SSO', ['north']],
    ['Kourou', 5.24, -52.77, 'SSO', ['north']],
    ['Andøya', 69.11, 15.59, 'SSO', ['north']],
    ['SaxaVord', 60.82, -0.77, 'PO', ['north']],
    ['Kodiak', 57.44, -152.34, 'SSO', ['south']],
    ['Jiuquan', 40.96, 100.29, 'SSO', ['south']],
    ['Taiyuan', 38.85, 111.61, 'SSO', ['south']],
    ['Tanegashima', 30.4, 130.97, 'SSO', ['south']],
    ['Sriharikota', 13.73, 80.23, 'SSO', ['south']],
    ['Vandenberg', 34.63, -120.61, 'SSO', ['south']],
    ['somewhere new', 44.6, -1.2, 'SSO', ['south', 'north']],
  ])('to polar orbits leave %s (%d, %d, %s) the way launches there do', (_, padLat, padLon, orbitCode, expected) => {
    const paths = flightPaths(at('2022-05-06T09:42:00Z', { padLat, padLon, orbitCode }))!;
    expect(paths.map((p) => (p[p.length - 1][0] > padLat ? 'north' : 'south'))).toEqual(expected);
  });
  it('are not guessed at for an unfamiliar site', () => {
    expect(flightPaths(at('2022-05-06T09:42:00Z', { padLat: 28.2, padLon: 102 }))).toBeNull();
    expect(flightPaths(at('2022-05-06T09:42:00Z', { padLat: null }))).toBeNull();
  });
});

describe('candidate list', () => {
  const now = Date.parse('2022-05-06T00:00:00Z');
  const twilight = at('2022-05-06T09:42:00Z', { id: 'twilight' });
  const midday = at('2022-05-06T17:00:00Z', { id: 'midday' });

  it('keeps upcoming sightings only, and nothing without a place', () => {
    expect(jellyfishCandidates([midday, twilight], ORLANDO, now).map((l) => l.id)).toEqual(['twilight']);
    expect(jellyfishCandidates([twilight], null, now)).toEqual([]);
    expect(jellyfishCandidates([twilight], ORLANDO, twilight.net + 15 * 60_000)).toEqual([]);
  });

  it('keeps a launch listed after liftoff, until the glow is over', () => {
    expect(jellyfishCandidates([twilight], ORLANDO, twilight.net + 120_000)).toHaveLength(1);
    expect(jellyfishCandidates([{ ...twilight, status: 'FAILURE' }], ORLANDO, twilight.net + 120_000)).toEqual([]);
  });

  it('explains an empty list using the place', () => {
    expect(explainNoCandidates([twilight, midday], LONDON, now)).toMatch(/^Every upcoming launch is too far from London, United Kingdom to see\. The closest is 4,\d+0 miles away\.$/);
    const date = at('2022-05-08T00:00:00Z', { netPrecision: 'DAY', netIsPrecise: false });
    expect(explainNoCandidates([midday, date], ORLANDO, now)).toBe(
      "Nothing to see from Orlando, FL in the next 2 launches. 1 flies in daylight and 1 doesn't have a set time yet.");
    expect(explainNoCandidates([], ORLANDO, now)).toMatch(/no upcoming launches/);
    const held = { ...twilight, status: 'HOLD' as const, windowEnd: twilight.net + 4 * 3_600_000 };
    expect(explainNoCandidates([held], ORLANDO, held.net + 3_600_000)).toMatch(/no upcoming launches/);
  });

  it('formats distance in the local unit', () => {
    expect(formatDistance(800)).toBe('500 miles');
  });
});
