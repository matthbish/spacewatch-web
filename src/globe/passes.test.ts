import { expect, it } from 'vitest';
import { compass } from '../jellyfish';
import { type Elements, toSatrec } from './orbits';
import { nextVisiblePass } from './passes';
import orbits from './test-orbits.json';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const stations = orbits.core.stations as Elements;
const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const MINUTE = 60_000;

// Times and directions checked against PyEphem's own visibility and eclipse calculations.
it('finds the space station coming out of the shadow before dawn', () => {
  const p = nextVisiblePass(toSatrec(stations, 0), winterville, NOW)!;
  expect(Math.abs(p.start - Date.parse('2026-12-29T11:06:45Z'))).toBeLessThan(MINUTE);
  expect(compass(p.bearing)).toBe('north');
  expect(compass(p.endBearing)).toBe('east');
  expect(p.elevation).toBeCloseTo(30, -0.5);
  expect(p.end - p.start).toBeGreaterThan(3 * MINUTE);
});

it('finds Tiangong fading into the shadow after dusk', () => {
  const p = nextVisiblePass(toSatrec(stations, 1), winterville, NOW)!;
  expect(Math.abs(p.start - Date.parse('2026-12-24T23:32:30Z'))).toBeLessThan(MINUTE);
  expect(compass(p.bearing)).toBe('west');
  expect(p.elevation).toBeGreaterThan(70);
});

it('says when there is none all week', () => {
  expect(nextVisiblePass(toSatrec(stations, 1), { name: 'London', lat: 51.5, lon: -0.12 }, NOW)).toBeNull();
});
