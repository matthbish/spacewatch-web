import type { Launch } from './domain';
import { type Place, type Sighting, compass } from './jellyfish';

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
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

/**
 * A calendar event with its own alarms. Browsers can't wake a closed site, so this is the one
 * reminder that arrives whether or not SpaceWatch is open.
 */
export function sightingCalendar(launch: Launch, place: Place, s: Sighting, url: string, now = Date.now()): string {
  const alarm = (trigger: string) => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Possible space jellyfish', `TRIGGER:${trigger}`, 'END:VALARM'];
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SpaceWatch//EN', 'BEGIN:VEVENT',
    `UID:${launch.id}@spacewatch-web`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(launch.net)}`,
    `DTEND:${stamp(s.end)}`,
    `SUMMARY:${escape(`Possible jellyfish: ${launch.missionName}`)}`,
    `DESCRIPTION:${escape(`From ${place.name}, look ${compass(s.bearing)} a few minutes after liftoff. Launch times often change, so check SpaceWatch first: ${url}`)}`,
    ...alarm('-P1D'), ...alarm('-PT20M'),
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

export function downloadCalendar(text: string, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
