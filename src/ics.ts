// Calendar files (RFC 5545), for the app and for scripts/launches.mjs, which Node runs as it is: so
// no imports here, and only types that can simply be stripped out.

export const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** Text as calendar files want it, on one line. */
export const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n').replace(/\p{Cc}/gu, ' ');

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

export interface CalendarEvent {
  uid: string;
  /** Lines saying when it is. */
  when: string[];
  title: string;
  location?: string | null;
  about: string;
  /** When its alarms go off, such as "-PT15M". */
  alarms: string[];
  /** When this version of the event was made. */
  made: number;
}

/** A whole calendar, with [about] saying anything about the calendar itself. */
export function calendarText(about: string[], events: CalendarEvent[]): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SpaceWatch//EN', ...about,
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      `UID:${e.uid}@spacewatch-web`,
      `DTSTAMP:${stamp(e.made)}`,
      ...e.when,
      `SUMMARY:${escape(e.title)}`,
      ...(e.location ? [`LOCATION:${escape(e.location)}`] : []),
      `DESCRIPTION:${escape(e.about)}`,
      ...e.alarms.flatMap((trigger) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(e.title)}`, `TRIGGER:${trigger}`, 'END:VALARM']),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

const HOUR = 3_600_000;

/** Half an hour from liftoff, or the whole day when only that is known. */
export function launchTimes(net: number, timed: boolean, end = net + HOUR / 2): string[] {
  const day = (ms: number) => stamp(ms).slice(0, 8);
  return timed
    ? [`DTSTART:${stamp(net)}`, `DTEND:${stamp(end)}`]
    : [`DTSTART;VALUE=DATE:${day(net)}`, `DTEND;VALUE=DATE:${day(net + 24 * HOUR)}`];
}
