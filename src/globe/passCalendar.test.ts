import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_PLACE_NAME } from '../jellyfish';
import type { Elements } from './orbits';
import { toSatrec } from './orbits';
import { passCalendar } from './passCalendar';
import { type VisiblePass, nextVisiblePass } from './passes';
import orbits from './test-orbits.json';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const MINUTE = 60_000;
const DAY = 86_400_000;
const BASE = 'https://x.test/spacewatch-web/';
const stations = orbits.core.stations as Elements;
const bright = orbits.core.bright as Elements;
const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const pass = (over: Partial<VisiblePass> = {}): VisiblePass => {
  const start = over.start ?? Date.parse('2026-12-26T23:57:30Z');
  return { start, end: start + 5 * MINUTE, bearing: 315, endBearing: 100, elevation: 62, ...over };
};
const make = (p = pass(), { elements = stations, index = 0, place = winterville, now = NOW, updated = now }: { elements?: Elements; index?: number; place?: typeof winterville; now?: number; updated?: number } = {}) =>
  passCalendar(elements, updated, index, p, place, BASE, now);
const unfold = (text: string) => text.replace(/\r\n /g, '');
const field = (text: string, name: string) => new RegExp(`^${name}:(.*)$`, 'm').exec(unfold(text))?.[1].trim();
const uid = (...args: Parameters<typeof make>) => field(make(...args), 'UID');

beforeEach(() => localStorage.clear());

describe('the event', () => {
  it('says what, when, where to look, and how it was worked out', () => {
    const text = make();
    expect(field(text, 'SUMMARY')).toBe('International Space Station passes over');
    // Across midnight UTC.
    expect(field(text, 'DTSTART')).toBe('20261226T235730Z');
    expect(field(text, 'DTEND')).toBe('20261227T000230Z');
    expect(field(text, 'DESCRIPTION')).toBe("Look northwest for a bright dot moving east. It lasts about 5 minutes and gets nearly overhead. "
      + "Worked out for Winterville\\, NC. Clouds aren't considered. Find it with your phone: https://x.test/spacewatch-web/#/globe/sky/25544");
    expect(text.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });

  it('warns that far-off times can shift, counting from the age of the orbit', () => {
    const epoch = stations.epoch[0];
    expect(make(pass({ start: epoch + 8 * DAY }))).toContain('can shift');
    expect(make(pass({ start: epoch + 6 * DAY }))).not.toContain('can shift');
    expect(unfold(make(pass({ start: epoch + 8 * DAY }), { now: epoch + 7.9 * DAY }))).toContain('can shift by a few minutes');
  });

  it('says when the orbits themselves are old, instead of the usual warning', () => {
    const text = unfold(make(pass({ start: NOW + 9 * DAY }), { updated: NOW - 3.6 * DAY }));
    expect(text).toContain('Orbits are from Dec 20\\, so times can be off by a few minutes. Check it again before you go out.');
    expect(text).not.toContain('can shift');
    expect(unfold(make(pass({ start: NOW + DAY }), { updated: NOW - 2 * DAY }))).not.toContain('Orbits are from');
  });

  it("doesn't call a place it only knows by position 'your location'", () => {
    const text = unfold(make(pass(), { place: { ...winterville, name: DEVICE_PLACE_NAME } }));
    expect(text).toContain('Worked out for where you were when you added this.');
  });

  it('is about the station when the ship is docked there', () => {
    const text = unfold(make(pass(), { index: stations.name.indexOf('SOYUZ-MS 29') }));
    expect(field(text, 'SUMMARY')).toBe('International Space Station passes over');
    expect(text).toContain('SOYUZ-MS 29 is docked there.');
    expect(text).toContain('#/globe/sky/25544');
  });

  it('explains rocket stages, and copes with awkward names', () => {
    const named = (name: string) => ({ ...bright, id: bright.id.map((id, i) => (i ? id : 1)), name: bright.name.map((n, i) => (i ? n : name)) });
    expect(field(make(pass(), { elements: named('SL-16 R/B') }), 'SUMMARY')).toBe('Spent rocket stage (SL-16 R/B) passes over');
    expect(field(make(pass(), { elements: named('A, B; C\\D & Ü') }), 'SUMMARY')).toBe('A\\, B\\; C\\\\D & Ü passes over');
  });

  it('works for a real pass south of the equator', () => {
    const sydney = { name: 'Sydney', lat: -33.9, lon: 151.2 };
    const p = nextVisiblePass(toSatrec(stations, 0), sydney, NOW)!;
    const text = make(p, { place: sydney });
    expect(field(text, 'UID')).toMatch(/^pass_25544_\d{8}T\d\d_-34_151@spacewatch-web$/);
    expect(field(text, 'DESCRIPTION')).toMatch(/^Look (north|south|east|west)/);
  });
});

it.each([[60, '-PT15M'], [18, '-PT15M'], [16, '-PT5M'], [8, '-PT5M'], [6, undefined], [1, undefined]])(
  'added %s minutes ahead, the alarm is %s', (minutes, trigger) => {
    expect(field(make(pass({ start: NOW + minutes * MINUTE })), 'TRIGGER')).toBe(trigger);
  });

describe('adding again', () => {
  const start = Date.parse('2026-12-29T11:01:00Z');

  it('updates the same event as its time shifts, even across the hour and again and again', () => {
    const first = uid(pass({ start }));
    expect(uid(pass({ start: start - 3 * MINUTE, bearing: 330 }))).toBe(first);
    expect(uid(pass({ start: start - 25 * MINUTE }))).toBe(first);
    expect(uid(pass({ start: start - 45 * MINUTE }))).toBe(first);
  });

  it('keeps up with a pass straight overhead, whose first direction swings around', () => {
    const first = uid(pass({ start, bearing: 95 }));
    expect(uid(pass({ start: start - 15_000, bearing: 36 }))).toBe(first);
    expect(uid(pass({ start: start - 2 * MINUTE, bearing: 330 }))).toBe(first);
  });

  it('says it is newer', () => {
    const [a, b] = [NOW, NOW + 5 * MINUTE].map((now) => Number(field(make(pass({ start }), { now }), 'SEQUENCE')));
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(2 ** 31);
  });

  it('usually matches on another device, or with storage cleared or blocked', () => {
    const first = uid(pass({ start: start + 10 * MINUTE }));
    localStorage.clear();
    expect(uid(pass({ start: start + 13 * MINUTE }))).toBe(first);
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(uid(pass({ start: start + 13 * MINUTE }))).toBe(first);
    blocked.mockRestore();
  });

  it('is the same event from a docked ship, or a few miles away', () => {
    const first = uid(pass({ start }));
    expect(uid(pass({ start }), { index: stations.name.indexOf('SOYUZ-MS 29') })).toBe(first);
    expect(uid(pass({ start }), { place: { name: 'Greenville, NC', lat: 35.61, lon: -77.37 } })).toBe(first);
  });

  it('never replaces a different pass', () => {
    const all = [
      uid(pass({ start })),
      uid(pass({ start: start + 89 * MINUTE })),
      uid(pass({ start: start + DAY })),
      // The second half of a pass that dips through the Earth's shadow.
      uid(pass({ start: start + 6 * MINUTE, bearing: 120 })),
      uid(pass({ start }), { index: 1 }),
      uid(pass({ start }), { place: { name: 'Ballston Lake, NY', lat: 42.9, lon: -73.9 } }),
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it('treats either side of the date line as neighbors', () => {
    const fiji = (lon: number) => ({ place: { name: 'Fiji', lat: -17, lon } });
    expect(uid(pass({ start }), fiji(179.9))).toBe(uid(pass({ start }), fiji(-179.9)));
  });

  it('forgets passes long over, and survives damaged storage', () => {
    make(pass({ start: NOW + DAY }));
    make(pass({ start: NOW + 9 * DAY }), { now: NOW + 5 * DAY });
    expect(JSON.parse(localStorage.getItem('spacewatch.calendarPasses')!)).toHaveLength(1);
    for (const bad of ['{', 'null', '5', '[null,3,{}]']) {
      localStorage.setItem('spacewatch.calendarPasses', bad);
      expect(uid(pass({ start }))).toMatch(/^pass_/);
    }
  });
});
