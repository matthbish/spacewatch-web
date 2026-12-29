import { ORBITS_OLD_DAYS } from '../config';
import { DAYS_AHEAD } from './passes';

const DAY = 86_400_000;

export const orbitsAreOld = (updated: number | undefined, now: number): updated is number => updated !== undefined && now - updated > ORBITS_OLD_DAYS * DAY;

/** What old orbits do to pass times, labels in the sky, or positions on the globe; null while they're recent enough not to matter. */
export function describeAge(updated: number | undefined, now: number, what: 'times' | 'labels' | 'positions'): string | null {
  if (!orbitsAreOld(updated, now)) return null;
  const sameYear = new Date(updated).getFullYear() === new Date(now).getFullYear();
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', ...(!sameYear && { year: 'numeric' }) }).format(updated);
  const effect = now - updated > DAYS_AHEAD * DAY ? `${what} can't be relied on`
    : what === 'times' ? 'times can be off by a few minutes' : what === 'positions' ? 'positions may be off' : 'satellites can be a few minutes ahead of or behind their labels';
  return `Orbits are from ${date}, so ${effect}.`;
}
