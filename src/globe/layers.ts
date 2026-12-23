import type { LayerId } from './orbits';

export const LAYERS: { id: LayerId; title: string; subtitle: string }[] = [
  { id: 'stations', title: 'Space stations and ships', subtitle: 'Where people live, and what visits' },
  { id: 'bright', title: 'Bright satellites', subtitle: 'The easiest to spot without a telescope' },
  { id: 'gps', title: 'GPS', subtitle: 'What your phone uses to find itself' },
  { id: 'starlink', title: 'Starlink', subtitle: "SpaceX's internet satellites" },
  { id: 'active', title: 'Other satellites', subtitle: 'Everything else that still works' },
  { id: 'debris', title: 'Space junk', subtitle: 'Tracked pieces from four big breakups' },
];
export const ON_AT_FIRST: LayerId[] = ['stations', 'bright', 'gps'];

/** Name search across what's on the globe. Names that start with the text come first. */
export function searchNames(text: string, groups: { layer: LayerId; names: string[] }[], limit = 30): { layer: LayerId; index: number; name: string }[] {
  const wanted = text.trim().toLowerCase();
  if (wanted.length < 2) return [];
  const starts: { layer: LayerId; index: number; name: string }[] = [];
  const contains: typeof starts = [];
  for (const { layer, names } of groups) {
    for (let index = 0; index < names.length && starts.length < limit; index++) {
      const at = names[index].toLowerCase().indexOf(wanted);
      if (at === 0) starts.push({ layer, index, name: names[index] });
      else if (at > 0 && contains.length < limit) contains.push({ layer, index, name: names[index] });
    }
  }
  return [...starts, ...contains].slice(0, limit);
}

/** Launch Library names read "Rocket | Mission". */
export function splitName(name: string): { rocket: string | null; mission: string } {
  const [rocket, ...rest] = name.split(' | ');
  return rest.length ? { rocket, mission: rest.join(' | ') } : { rocket: null, mission: name };
}

export const SPEEDS = [
  { speed: 1, label: 'Live', hint: 'Showing right now. Speed up time' },
  { speed: 60, label: '1 min/s', hint: 'A minute passes every second. Speed up more' },
  { speed: 600, label: '10 min/s', hint: 'Ten minutes pass every second. Back to now' },
];
