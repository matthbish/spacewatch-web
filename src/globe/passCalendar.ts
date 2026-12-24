import { calendarFile } from '../calendar';
import { stamp } from '../ics';
import { DEVICE_PLACE_NAME, type Place } from '../jellyfish';
import { paths } from '../router';
import { describeAge } from './age';
import { type Elements, describeKind, displayName } from './orbits';
import type { VisiblePass } from './passes';
import { describeLook, idInSky, isStation } from './sightings';

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * Time to get outside and let your eyes adjust, and as early as the camera view starts pointing to
 * where it will appear. Added later than that, the alarm comes closer to the pass; later still,
 * there's none, because an alarm already past goes off at once or not at all.
 */
const ALARM_MINUTES = [15, 5];
/** Saving the file and accepting it in a calendar takes a moment. */
const IMPORT_MS = 2 * MINUTE;

interface Added { uid: string; id: number; start: number; bearing: number; lat: number; lon: number }
const ADDED_KEY = 'spacewatch.calendarPasses';
/** A station boosting its orbit can move a pass by a quarter of an hour; the next one is about 90 minutes later. */
const SAME_PASS_MS = 30 * MINUTE;
/** A pass that dips through the Earth's shadow is seen twice, some 6 minutes apart, so between the two only direction tells. */
const SURELY_SAME_MS = 3 * MINUTE;

function readAdded(now: number): Added[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ADDED_KEY) ?? '[]');
    return Array.isArray(saved) ? (saved as (Added | null)[]).filter((a): a is Added => typeof a?.uid === 'string' && a.start > now - DAY) : [];
  } catch {
    return [];
  }
}

const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * The same name for the same pass, so adding it again after its time shifts updates the event
 * instead of making a second one. No rounding of the time survives every shift, so passes already
 * added are remembered here. The name itself is coarse, so it usually matches on another device too.
 */
function passUid(id: number, { start, bearing }: VisiblePass, { lat, lon }: Place, now: number): string {
  const added = readAdded(now);
  const same = added.find((a) => {
    const shift = Math.abs(a.start - start);
    return a.id === id && Math.abs(a.lat - lat) < 1 && apart(a.lon, lon) < 1
      && (shift < SURELY_SAME_MS || (shift < SAME_PASS_MS && apart(a.bearing, bearing) < 45));
  });
  let uid = same?.uid ?? ['pass', id, stamp(start).slice(0, 11), Math.round(lat), Math.round(lon)].join('_');
  while (added.some((a) => a !== same && a.uid === uid)) uid += '_2';
  try {
    localStorage.setItem(ADDED_KEY, JSON.stringify([...added.filter((a) => a !== same), { uid, id, start, bearing, lat, lon }]));
  } catch {
    // Storage full or blocked: the event is still good, and usually still matches.
  }
  return uid;
}

/** A calendar event for one pass, about whatever is seen: for a docked ship, that's its station. */
export function passCalendar(elements: Elements, updated: number | undefined, index: number, pass: VisiblePass, place: Place, base: string, now = Date.now()): string {
  const id = idInSky(elements, index, now);
  const seen = elements.id.indexOf(id);
  const name = displayName(elements, seen);
  const age = describeAge(updated, now, 'times');
  const lead = ALARM_MINUTES.find((m) => pass.start - m * MINUTE > now + IMPORT_MS);
  return calendarFile({
    uid: passUid(id, pass, place, now),
    // Calendars may ignore a repeat that doesn't claim to be newer, so each one counts up with the clock.
    when: [`SEQUENCE:${Math.floor(now / MINUTE)}`, `DTSTART:${stamp(pass.start)}`, `DTEND:${stamp(pass.end)}`],
    title: `${describeKind('bright', elements.name[seen], id) === 'Spent rocket stage' ? `Spent rocket stage (${name})` : name} passes over`,
    about: [
      describeLook(pass, isStation(id)),
      id !== elements.id[index] && `${displayName(elements, index)} is docked there.`,
      `Worked out for ${place.name === DEVICE_PLACE_NAME ? 'where you were when you added this' : place.name}. Clouds aren't considered.`,
      age ? `${age} Check it again before you go out.`
        : pass.start - elements.epoch[index] > 7 * DAY && 'The time can shift by a few minutes, so check it again closer to the day.',
      `Find it with your phone: ${base}${paths.findInSky(id)}`,
    ].filter(Boolean).join(' '),
    alarms: lead ? [`-PT${lead}M`] : [],
  }, now);
}
