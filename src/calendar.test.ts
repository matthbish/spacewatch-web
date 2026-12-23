import { expect, it } from 'vitest';
import { sightingCalendar } from './calendar';
import { launch } from './test-fixtures';

it('builds an event with its own alarms, escaped and folded', () => {
  const net = Date.parse('2026-12-24T10:00:00Z');
  const sighting = { chance: 'LIKELY' as const, start: net + 150_000, end: net + 480_000, visibleMs: 330_000, bearing: 135, endBearing: 90, elevation: 20, distanceKm: 80 };
  const text = sightingCalendar(launch({ net, missionName: 'A, B; C' }), { name: 'Orlando, FL', lat: 28.5, lon: -81.4 }, sighting, 'https://x.test/#/launch/l1', net);
  expect(text).toContain('DTSTART:20261224T100000Z\r\nDTEND:20261224T100800Z');
  expect(text).toContain('SUMMARY:Possible jellyfish: A\\, B\\; C');
  expect(text.match(/BEGIN:VALARM/g)).toHaveLength(2);
  expect(text.replace(/\r\n /g, '')).toContain('look southeast a few minutes after liftoff');
  expect(text.split('\r\n').every((line) => line.length <= 75)).toBe(true);
});
