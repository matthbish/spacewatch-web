import { describe, expect, it } from 'vitest';
import { type CoreData, toSatrec } from './orbits';
import { type VisiblePass, sightingsByDay, visiblePasses } from './passes';
import { byDate, dayName, idInSky, isEasy, pair, shortName, targets, visibleToEye } from './sightings';
import orbits from './test-orbits.json';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const DAY = 86_400_000;
const core = { ...orbits.core, counts: {} } as unknown as CoreData;
const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const { targets: list, elements } = targets(core, NOW);
const recs = list.map((_, i) => toSatrec(elements, i));

it('looks for stations and bright satellites, not what is docked or too small to see', () => {
  const names = list.map((t) => t.name);
  expect(names).toContain('International Space Station');
  expect(names).toContain('Hubble Space Telescope');
  expect(names).not.toContain('SOYUZ-MS 29');
  expect(names).not.toContain('ISS (NAUKA)');
  expect(elements.id).toHaveLength(list.length);
  expect(new Set(list.map(shortName))).toEqual(new Set(['ISS', 'Tiangong', 'Hubble Space Telescope', 'ATLAS CENTAUR 2', 'OAO 2', 'COSMOS 1833', 'Rocket stage']));
  expect(visibleToEye('stations', 'KNACKSAT-2', 1)).toBe(false);
  expect(visibleToEye('stations', 'CREW DRAGON 13', 1)).toBe(true);
  expect(visibleToEye('starlink', 'STARLINK-1', 1)).toBe(false);
});

it('sends you to the station for a ship docked there', () => {
  const { stations } = core;
  const at = (name: string) => idInSky(stations, stations.name.findIndex((n) => n.startsWith(name)), NOW);
  expect(at('SOYUZ-MS 29')).toBe(25544);
  expect(at('ISS (ZARYA)')).toBe(25544);
  expect(at('CSS')).toBe(48274);
  expect(idInSky(core.bright, 0, NOW)).toBe(core.bright.id[0]);
});

describe('two weeks of passes', () => {
  // Skipping ahead must never miss one, so compare with looking every 15 seconds in tiny windows.
  it.each([winterville, { name: 'Tromsø', lat: 69.6, lon: 19 }, { name: 'Sydney', lat: -33.9, lon: 151.2 }])('skips nothing from $name', (place) => {
    for (const rec of recs) {
      const quick = [...visiblePasses(rec, place, NOW, NOW + 3 * DAY)];
      const slow: VisiblePass[] = [];
      for (let t = NOW; t < NOW + 3 * DAY; t += 60_000) slow.push(...visiblePasses(rec, place, t === NOW ? t : t - 15_000, t + 60_000, t === NOW));
      expect(quick).toEqual(slow);
    }
  });

  it('come in order, once each, and the same by day as all at once', () => {
    const days = [...sightingsByDay(recs, winterville, NOW)];
    expect(days.length).toBeGreaterThanOrEqual(14);
    const all = days.flat();
    expect(all.length).toBeGreaterThan(10);
    expect(all.map((p) => p.start)).toEqual(all.map((p) => p.start).sort((a, b) => a - b));
    const whole = recs.flatMap((rec, of) => [...visiblePasses(rec, winterville, NOW, NOW + 14 * DAY)].map((p) => ({ ...p, of }))).sort((a, b) => a.start - b.start);
    expect(all).toEqual(whole);
  });

  it('do not happen under the midnight sun', () => {
    const june = Date.parse('2026-06-21T00:00:00Z');
    expect([...sightingsByDay(recs, { name: 'Tromsø', lat: 69.6, lon: 19 }, june)].flat()).toEqual([]);
  });
});

it('keeps low passes and rocket stages out of the easy list, but never a station', () => {
  const pass = (elevation: number) => ({ start: 0, end: 1, bearing: 0, endBearing: 0, elevation });
  const target = (kind: string, brilliant = false) => ({ layer: 'bright' as const, index: 0, name: 'x', kind, brilliant });
  expect(isEasy({ target: target('Satellite'), pass: pass(70) })).toBe(true);
  expect(isEasy({ target: target('Satellite'), pass: pass(30) })).toBe(false);
  expect(isEasy({ target: target('Spent rocket stage'), pass: pass(80) })).toBe(false);
  expect(isEasy({ target: target('Space station', true), pass: pass(21) })).toBe(true);
});

it('groups by local date and names the near ones', () => {
  const at = (iso: string) => ({ of: 0, start: new Date(iso).getTime(), end: 0, bearing: 0, endBearing: 0, elevation: 50 });
  const days = byDate(pair([at('2026-12-24T05:00:00'), at('2026-12-24T18:00:00'), at('2026-12-25T06:00:00')], list));
  expect(days.map((d) => d.seen.length)).toEqual([2, 1]);
  const now = new Date('2026-12-24T12:00:00').getTime();
  expect(dayName(days[0].at, now)).toBe('Today');
  expect(dayName(days[1].at, now)).toBe('Tomorrow');
  expect(dayName(new Date('2026-12-31T06:00:00').getTime(), now)).toBe('Thursday, Dec 31');
});
