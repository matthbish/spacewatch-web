import { type Launch, hasClockTime } from './domain';
import { type Place, type Sighting, compass } from './jellyfish';

export const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

/** RFC 5545 caps lines at 75 bytes; strict importers reject longer ones. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 74) { out += '\r\n '; bytes = 1; }
    out += char;
    bytes += size;
  }
  return out;
}

interface CalendarEvent {
  uid: string;
  /** Lines saying when it is. */
  when: string[];
  title: string;
  location?: string | null;
  about: string;
  /** When its alarms go off, such as "-PT15M". */
  alarms: string[];
}

export function calendarFile({ uid, when, title, location, about, alarms }: CalendarEvent, now: number): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SpaceWatch//EN', 'BEGIN:VEVENT',
    `UID:${uid}@spacewatch-web`,
    `DTSTAMP:${stamp(now)}`,
    ...when,
    `SUMMARY:${escape(title)}`,
    ...(location ? [`LOCATION:${escape(location)}`] : []),
    `DESCRIPTION:${escape(about)}`,
    ...alarms.flatMap((trigger) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(title)}`, `TRIGGER:${trigger}`, 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

const HOUR = 3_600_000;

/** Only a day or a clock time can go on a calendar; "January 2027" can't. */
export const canAddToCalendar = (l: Launch) => hasClockTime(l) || ['DAY', 'AM', 'PM'].includes(l.netPrecision ?? '');

/**
 * A calendar event with its own alarms. Browsers can't wake a closed site, so this is the one
 * reminder that arrives whether or not SpaceWatch is open.
 */
export function launchCalendar(launch: Launch, sighting: Sighting | null, place: Place | null, url: string, now = Date.now()): string {
  const title = `${sighting ? 'Possible jellyfish: ' : ''}${[launch.rocketName, launch.missionName].filter(Boolean).join(' · ')}`;
  const timed = hasClockTime(launch);
  const day = (ms: number) => stamp(ms).slice(0, 8);
  const about = [
    sighting && place && `From ${place.name}, look ${compass(sighting.bearing)} a few minutes after liftoff.`,
    launch.netIsPrecise ? null : timed ? 'The time is approximate.' : 'No exact time yet.',
    `Launch times often change, so check SpaceWatch first: ${url}`,
  ].filter(Boolean).join(' ');
  return calendarFile({
    uid: launch.id,
    when: timed
      ? [`DTSTART:${stamp(launch.net)}`, `DTEND:${stamp(sighting?.end ?? launch.net + HOUR / 2)}`]
      : [`DTSTART;VALUE=DATE:${day(launch.net)}`, `DTEND;VALUE=DATE:${day(launch.net + 24 * HOUR)}`],
    title, about,
    location: launch.locationName,
    alarms: timed ? ['-P1D', sighting ? '-PT20M' : '-PT1H'] : ['-PT12H'],
  }, now);
}

export function downloadCalendar(text: string, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
