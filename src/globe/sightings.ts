import { compass, heightInSky } from '../jellyfish';
import { type CoreData, EARTH_KM, type Elements, type LayerId, describeKind, displayName, locate, toSatrec } from './orbits';
import type { Sighting, VisiblePass } from './passes';

export const ISS = 25544;
export const TIANGONG = 48274;
const DOCKED_KM = 60;
/** Dimmer things are only easy to notice when they pass high, clear of haze and rooftops. */
const EASY_ELEVATION = 50;

export interface Target { layer: LayerId; index: number; name: string; kind: string; /** Bright enough that any pass is worth seeing. */ brilliant: boolean }
export interface Seen { target: Target; pass: VisiblePass }

/** Short enough to sit beside a dot; catalog names of rocket stages mean nothing to most people. */
export const shortName = ({ name, kind }: Target) =>
  name.startsWith('International Space') ? 'ISS' : name.startsWith('Tiangong') ? 'Tiangong' : kind === 'Spent rocket stage' ? 'Rocket stage' : name;

export const isStation = (id: number) => id === ISS || id === TIANGONG;

/** The indexes of ships docked at a station right now. */
export function dockedAt(e: Elements, station: number, at: number): number[] {
  const home = locate(toSatrec(e, station), at);
  return !home ? [] : e.id.flatMap((_, i) => {
    if (i === station || describeKind('stations', e.name[i], e.id[i]) !== 'Spacecraft') return [];
    const ship = locate(toSatrec(e, i), at);
    return ship && Math.hypot(ship[0] - home[0], ship[1] - home[1], ship[2] - home[2]) * EARTH_KM < DOCKED_KM ? [i] : [];
  });
}

/** What to look for in the sky: a docked ship is one light with its station. */
export function idInSky(e: Elements, index: number, at: number): number {
  const host = e.id.findIndex((id, i) => i !== index && isStation(id) && dockedAt(e, i, at).includes(index));
  return e.id[host < 0 ? index : host];
}

/**
 * What can be seen without a telescope. The stations group also lists tiny satellites released from
 * the station, which can't, and docked ships, which look like one light with it.
 */
export const visibleToEye = (layer: LayerId, name: string, id: number) =>
  layer === 'bright' || (layer === 'stations' && (isStation(id) || describeKind(layer, name, id) === 'Spacecraft'));

export function targets({ stations, bright }: CoreData, at: number): { targets: Target[]; elements: Elements } {
  const docked = new Set(stations.id.flatMap((id, i) => (isStation(id) ? dockedAt(stations, i, at) : [])));
  const list = ([['stations', stations], ['bright', bright]] as const).flatMap(([layer, e]) => e.id.flatMap((id, index): Target[] =>
    (!visibleToEye(layer, e.name[index], id) || (layer === 'stations' && docked.has(index)) ? []
      : [{ layer, index, name: displayName(e, index), kind: describeKind(layer, e.name[index], id), brilliant: layer === 'stations' }])));
  const groups = { stations, bright } as Record<string, Elements>;
  const elements = Object.fromEntries(Object.keys(stations).map((field) =>
    [field, list.map((t) => groups[t.layer][field as keyof Elements][t.index])])) as unknown as Elements;
  return { targets: list, elements };
}

export const pair = (found: Sighting[], list: Target[]): Seen[] => found.map(({ of, ...pass }) => ({ target: list[of], pass }));

export const isEasy = ({ target, pass }: Seen) => target.brilliant || (target.kind === 'Satellite' && pass.elevation >= EASY_ELEVATION);

/** "Look north for a bright dot moving east. It lasts about 4 minutes and gets about halfway up the sky." */
export function describeLook(p: VisiblePass, bright: boolean): string {
  const minutes = Math.max(1, Math.round((p.end - p.start) / 60_000));
  const toward = compass(p.bearing) === compass(p.endBearing) ? 'moving steadily' : `moving ${compass(p.endBearing)}`;
  return `Look ${compass(p.bearing)} for a ${bright ? 'bright ' : ''}dot ${toward}. It lasts about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} and gets ${heightInSky(p.elevation)}.`;
}

/** Consecutive runs that start on the same local date. */
export function byDate(seen: Seen[]): { date: string; at: number; seen: Seen[] }[] {
  const days: { date: string; at: number; seen: Seen[] }[] = [];
  for (const s of seen) {
    const date = new Date(s.pass.start).toDateString();
    const day = days[days.length - 1];
    if (day?.date === date) day.seen.push(s);
    else days.push({ date, at: s.pass.start, seen: [s] });
  }
  return days;
}

export function dayName(at: number, now: number): string {
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = new Date(at).toDateString();
  return date === new Date(now).toDateString() ? 'Today' : date === tomorrow.toDateString() ? 'Tomorrow'
    : new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(at);
}
