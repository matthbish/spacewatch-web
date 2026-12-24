import { type Launch, hasClockTime } from './domain';
import { type Place, type Sighting, compass } from './jellyfish';
import { type CalendarEvent, calendarText, launchTimes } from './ics';

export const calendarFile = (event: Omit<CalendarEvent, 'made'>, now: number) => calendarText([], [{ ...event, made: now }]);

/** Only a day or a clock time can go on a calendar; "January 2027" can't. */
export const canAddToCalendar = (l: Launch) => hasClockTime(l) || ['DAY', 'AM', 'PM'].includes(l.netPrecision ?? '');

/**
 * A calendar event with its own alarms. Browsers can't wake a closed site, so this is the one
 * reminder that arrives whether or not SpaceWatch is open.
 */
export function launchCalendar(launch: Launch, sighting: Sighting | null, place: Place | null, url: string, now = Date.now()): string {
  const title = `${sighting ? 'Possible jellyfish: ' : ''}${[launch.rocketName, launch.missionName].filter(Boolean).join(' · ')}`;
  const timed = hasClockTime(launch);
  const about = [
    sighting && place && `From ${place.name}, look ${compass(sighting.bearing)} a few minutes after liftoff.`,
    launch.netIsPrecise ? null : timed ? 'The time is approximate.' : 'No exact time yet.',
    `Launch times often change, so check SpaceWatch first: ${url}`,
  ].filter(Boolean).join(' ');
  return calendarFile({
    uid: launch.id,
    when: launchTimes(launch.net, timed, sighting?.end),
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
