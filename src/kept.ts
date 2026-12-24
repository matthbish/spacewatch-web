import { FLOWN_FAVORITE_DAYS } from './config';
import { type Favorite, type Launch, formatNet, isFinal, netFields } from './domain';
import type { LaunchResults } from './results';

/** A favorite launch that isn't among the ones the app follows, with what was last known about it. */
export interface KeptLaunch {
  launch: Launch;
  /** When a schedule last had it, which is how current its details are. 0 when that was never saved. */
  seenAt: number;
  /** That was the published schedule, which looks further ahead than the app does. */
  listed: boolean;
}

/** FLOWN needs no caveat; LISTED has a date as of a day; the date of the others can't be relied on. */
export type KeptState = 'FLOWN' | 'LISTED' | 'UNLISTED' | 'UNKNOWN';

export function keptState({ launch, seenAt, listed }: KeptLaunch, schedule: LaunchResults | null): KeptState {
  if (isFinal(launch.status)) return 'FLOWN';
  if (listed) return 'LISTED';
  return schedule && schedule.updated > seenAt && !schedule.launches.some((l) => l.id === launch.id) ? 'UNLISTED' : 'UNKNOWN';
}

export const isKeptLaunch = (v: unknown): v is KeptLaunch => {
  const { launch, seenAt, listed } = (v ?? {}) as Partial<KeptLaunch>;
  return !!launch && typeof launch.id === 'string' && typeof launch.missionName === 'string' && typeof launch.status === 'string'
    && Number.isFinite(launch.net) && Number.isFinite(seenAt) && typeof listed === 'boolean';
};

/** All that's left of a launch favorited before its details were kept. A time of 0 stands for none. */
const nameOnly = ({ refId, displayName }: Favorite): KeptLaunch => ({
  launch: {
    id: refId, missionName: typeof displayName === 'string' && displayName ? displayName : 'Untitled mission', status: 'UNKNOWN', ...netFields(0, null), windowStart: null, windowEnd: null,
    rocketId: null, rocketName: null, providerId: null, providerName: null, padName: null, locationName: null, countryCode: null,
    padLat: null, padLon: null, orbitName: null, orbitCode: null, weatherGoPercent: null, weatherConcerns: null, boosterLanding: null,
    latestUpdate: null, missionDescription: null, missionType: null, webcastUrl: null, webcastLive: false,
    imageUrl: null, imageCredit: null, imageLicense: null,
  },
  seenAt: 0,
  listed: false,
});

/** One for each favorite launch that isn't [listed], from what was kept before or the launches saved until now. */
export function keepFavorites(favorites: Favorite[], kept: KeptLaunch[], saved: Launch[], listed: Launch[], seenAt: number): KeptLaunch[] {
  const ids = new Set(listed.map((l) => l.id));
  const before = new Map(kept.map((k) => [k.launch.id, k]));
  const cached = new Map(saved.map((l) => [l.id, l]));
  return favorites.filter((f) => f.type === 'LAUNCH' && !ids.has(f.refId)).map((f) => {
    const old = before.get(f.refId);
    const launch = cached.get(f.refId);
    return launch && !old?.launch.net ? { launch, seenAt, listed: false } : old ?? nameOnly(f);
  });
}

/** Brings kept launches up to date with the published schedule. Those it has nothing new about stay the same object. */
export function applySchedule(kept: KeptLaunch[], schedule: LaunchResults | null): KeptLaunch[] {
  if (!schedule) return kept;
  const byId = new Map(schedule.launches.map((l) => [l.id, l]));
  return kept.map((k) => {
    const { launch } = k;
    if (isFinal(launch.status)) return k;
    const isLater = schedule.updated > k.seenAt;
    const entry = byId.get(launch.id);
    if (!entry) return isLater && k.listed ? { ...k, listed: false } : k;
    // Both times are Launch Library's own, so they settle which copy of its record is newer.
    const age = Math.sign((entry.changed ?? 0) - (launch.updatedAt ?? 0));
    const comparable = entry.changed && launch.updatedAt;
    if (comparable ? age < 0 || (age === 0 && !isLater) : !isLater) return k;
    const next = { ...k, seenAt: schedule.updated, listed: true };
    if (comparable && age === 0) return next;
    return {
      ...next,
      launch: {
        ...launch, ...netFields(entry.net, entry.precision), status: entry.status, failureReason: entry.reason, updatedAt: entry.changed,
        // These went with the old time.
        windowStart: null, windowEnd: null, weatherGoPercent: null, weatherConcerns: null, webcastLive: false,
      },
    };
  });
}

/** Flown long enough ago for its favorite to be let go. One whose ending isn't known never is. */
export const isLongFlown = ({ launch }: KeptLaunch, now: number) =>
  isFinal(launch.status) && launch.net > 0 && now - launch.net > FLOWN_FAVORITE_DAYS * 86_400_000;

// ---- What to say about them ----------------------------------------------------------------------

const date = (ms: number, now: number) => new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', ...(new Date(ms).getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }),
}).format(ms);

const lastDate = (launch: Launch) => (launch.net ? formatNet(launch).replace(/^Week/, 'the week').replace(/^(Around|Fiscal)/, (word) => word.toLowerCase()) : null);

export interface KeptNote {
  /** In a few words, for a card. */
  label: string;
  /** The date to show, worded as past unless the schedule still has it. */
  date: string | null;
  /** The whole story, for the launch's own page. */
  heading: string;
  detail: string;
  /** Whether [date] still stands, as far as anyone knows. */
  isListed: boolean;
}

export function keptNote(kept: KeptLaunch, schedule: LaunchResults | null, now: number): KeptNote | null {
  const state = keptState(kept, schedule);
  if (state === 'FLOWN') return null;
  const last = lastDate(kept.launch);
  if (state === 'LISTED') {
    const heading = formatNet(kept.launch);
    return {
      isListed: true, label: `As of ${date(kept.seenAt, now)}`, date: heading, heading,
      detail: `As of ${date(kept.seenAt, now)}. SpaceWatch follows the next 30 launches, so the countdown and reminders start once this is one of them.`,
    };
  }
  const was = last ? `Its last known date was ${last}.` : "Its details weren't saved.";
  return state === 'UNLISTED'
    ? {
      isListed: false, label: `Not listed as of ${date(schedule!.updated, now)}`, date: last && `Was ${last}`, heading: 'No longer listed',
      detail: `${was} As of ${date(schedule!.updated, now)} it isn't among the next 100 or so launches, or the last 30 to fly. It may have been dropped, moved much later, or flown a while ago.`,
    }
    : {
      isListed: false, label: 'Not in the next 30 launches', date: last && `Was ${last}`, heading: 'May have moved',
      detail: `It's no longer among the next 30 launches. ${was} It may have moved later, been dropped, or flown.`,
    };
}
