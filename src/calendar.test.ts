import { expect, it } from 'vitest';
import { canAddToCalendar, launchCalendar } from './calendar';
import { launch } from './test-fixtures';

const net = Date.parse('2026-12-24T10:00:00Z');
const URL = 'https://x.test/#/launch/l1';
const unfold = (text: string) => text.replace(/\r\n /g, '');

it('builds an event for any launch, escaped and folded, with its own alarms', () => {
  const text = launchCalendar(launch({ net, missionName: 'A, B; C' }), null, null, URL, net);
  expect(text).toContain('DTSTART:20261224T100000Z\r\nDTEND:20261224T103000Z');
  expect(text).toContain('SUMMARY:Falcon 9 Block 5 · A\\, B\\; C');
  expect(text).toContain('LOCATION:Cape Canaveral SFS\\, FL\\, USA');
  expect(text.match(/TRIGGER:(.*)/g)).toEqual(['TRIGGER:-P1D', 'TRIGGER:-PT1H']);
  expect(unfold(text)).not.toMatch(/jellyfish|approximate/i);
  expect(text.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
});

it('is written exactly the same way every time, so calendars recognize it', () => {
  expect(launchCalendar(launch({ net, missionName: 'CRS' }), null, null, URL, net)).toBe([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SpaceWatch//EN', 'BEGIN:VEVENT', `UID:${launch().id}@spacewatch-web`, 'DTSTAMP:20261224T100000Z',
    'DTSTART:20261224T100000Z', 'DTEND:20261224T103000Z', 'SUMMARY:Falcon 9 Block 5 · CRS', 'LOCATION:Cape Canaveral SFS\\, FL\\, USA',
    'DESCRIPTION:Launch times often change\\, so check SpaceWatch first: https:/', ' /x.test/#/launch/l1',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Falcon 9 Block 5 · CRS', 'TRIGGER:-P1D', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Falcon 9 Block 5 · CRS', 'TRIGGER:-PT1H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n'));
});

it('says where to look when it may be a jellyfish', () => {
  const sighting = { chance: 'LIKELY' as const, start: net + 150_000, end: net + 480_000, visibleMs: 330_000, bearing: 135, endBearing: 90, elevation: 20, distanceKm: 80 };
  const text = unfold(launchCalendar(launch({ net }), sighting, { name: 'Orlando, FL', lat: 28.5, lon: -81.4 }, URL, net));
  expect(text).toContain('SUMMARY:Possible jellyfish: Falcon 9');
  expect(text).toContain('DTEND:20261224T100800Z');
  expect(text).toContain('look southeast a few minutes after liftoff');
  expect(text).toContain('TRIGGER:-PT20M');
});

it('makes an all-day event when only the day is known, and none for a month', () => {
  const day = launch({ net: Date.parse('2026-12-26T00:00:00Z'), netPrecision: 'DAY', netIsPrecise: false });
  expect(launchCalendar(day, null, null, URL, net)).toContain('DTSTART;VALUE=DATE:20261226\r\nDTEND;VALUE=DATE:20261227');
  expect(canAddToCalendar(day)).toBe(true);
  expect(canAddToCalendar({ ...day, netPrecision: 'M' })).toBe(false);
});
