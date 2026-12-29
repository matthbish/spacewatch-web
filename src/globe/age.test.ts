import { expect, it } from 'vitest';
import { describeAge, orbitsAreOld } from './age';

const DAY = 86_400_000;
const NOW = new Date('2026-12-24T12:00:00').getTime();
const ago = (days: number, what: 'times' | 'labels' | 'positions' = 'times') => describeAge(NOW - days * DAY, NOW, what);

it('is quiet until three days have passed', () => {
  for (const days of [-1, 0, 1, 2.9, 3]) expect(ago(days)).toBeNull();
  expect(ago(3.01)).toBe('Orbits are from Dec 21, so times can be off by a few minutes.');
  expect(ago(4, 'labels')).toBe('Orbits are from Dec 20, so satellites can be a few minutes ahead of or behind their labels.');
  expect(ago(4, 'positions')).toBe('Orbits are from Dec 20, so positions may be off.');
});

it('stops putting a number on it past two weeks', () => {
  expect(ago(14)).toMatch(/few minutes/);
  expect(ago(15)).toBe("Orbits are from Dec 9, so times can't be relied on.");
  expect(ago(15, 'labels')).toBe("Orbits are from Dec 9, so labels can't be relied on.");
});

it('gives the year when it is a different one', () => {
  const january = new Date('2027-01-03T12:00:00').getTime();
  expect(describeAge(NOW + 4 * DAY, january, 'times')).toBe('Orbits are from Dec 28, 2026, so times can be off by a few minutes.');
});

it('says nothing about a time it could not read', () => {
  expect(orbitsAreOld(NaN, NOW)).toBe(false);
  expect(describeAge(NaN, NOW, 'times')).toBeNull();
  expect(describeAge(undefined, NOW, 'times')).toBeNull();
});
