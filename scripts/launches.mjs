/**
 * Fetches how recent launches ended and which are coming up from Launch Library, and writes the small
 * files the app reads and the calendars people subscribe to. Two requests a run.
 * Run by .github/workflows/launches.yml, which publishes the directory on the launch-data branch:
 *   node scripts/launches.mjs <directory>
 *
 * Launch Library allows 15 anonymous requests an hour per address, and GitHub's machines share
 * addresses, so being turned away is normal: it leaves the published files alone until the next run.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { calendarText, escape, launchTimes, stamp } from '../src/ics.ts';

/** Thirty launches is about a month. "normal" is the smallest mode that includes why one failed. */
const PREVIOUS = 'https://ll.thespacedevs.com/2.3.0/launches/previous/?limit=30&mode=normal&format=json';
/** The most Launch Library gives at once: everything with a date, months ahead. */
const UPCOMING = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=100&mode=normal&format=json';
const APP_URL = 'https://matthbish.github.io/spacewatch-web/';
const HEADERS = { 'User-Agent': 'SpaceWatch launch updater (https://github.com/matthbish/spacewatch-web)' };
const DAY = 86_400_000;
/** The app keeps past launches for 7 days, counted from a time that may have been days off. */
const KEEP = 14 * DAY;
/** Fewer than this can't be the last 30 launches, so something is wrong with the response. */
const MIN_LAUNCHES = 10;
const MAX_REASON = 500;
const FINAL = new Set(['Success', 'Failure', 'Partial Failure']);

/** What the app is told about a launch, or null for a record it couldn't use. */
function mapLaunch(l) {
  const net = Date.parse(l?.net);
  if (typeof l?.id !== 'string' || !Number.isFinite(net)) return null;
  const status = text(l.status?.abbrev);
  const reason = FINAL.has(status) && status !== 'Success' ? text(l.failreason) ?? '' : '';
  return {
    id: l.id,
    status,
    net,
    precision: l.net_precision?.abbrev ?? null,
    // Launch Library's own time for this version of the record, so the app can tell which copy is newer.
    changed: Date.parse(l.last_updated) || null,
    ...(reason && { reason: reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON - 1).trimEnd()}…` : reason }),
  };
}

export function mapResults(body, now) {
  if (!Array.isArray(body?.results) || body.results.length < MIN_LAUNCHES) throw new Error('Not the list of recent launches');
  const launches = body.results
    .map(mapLaunch)
    .filter((l) => l && FINAL.has(l.status) && l.net <= now && now - l.net < KEEP);
  // There's never been a fortnight without a launch since long before this app.
  if (!launches.length) throw new Error('No finished launches in the last two weeks');
  return launches;
}

/**
 * Every launch in either list, so the app can tell a favorite that moved from one that's gone. Those
 * that flew are carried over from the saved file when the list of them couldn't be had.
 */
export function mapSchedule(upcoming, previous, saved = []) {
  const flown = previous ? previous.results.map(mapLaunch) : saved.filter((l) => FINAL.has(l.status));
  const launches = new Map([...flown, ...upcoming.results.map(mapLaunch)].filter(Boolean).map((l) => [l.id, l]));
  return [...launches.values()].sort((a, b) => a.net - b.net);
}

/** Hundreds are always planned, so a short list is a broken one. */
const MIN_UPCOMING = 50;
/** The app knows the next 30 launches; a link to a later one would say it's not found. */
const APP_LIST = 30;
/** How long a launch stays on the calendars after its time. */
const KEEP_EVENTS = 30 * DAY;
const CLOCK = new Set(['SEC', 'MIN', 'HR']);
const ONLY_DAY = new Set(['DAY', 'AM', 'PM']);
const OUTCOMES = { Success: 'Launched successfully.', Failure: 'The launch failed.', 'Partial Failure': 'The launch was a partial failure.' };

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The parts of a launch its event is made from. The title matches the app's own "Add to calendar". */
function readLaunch(l) {
  const net = Date.parse(l?.net);
  if (!/^[\w-]+$/.test(l?.id ?? '') || !Number.isFinite(net)) return null;
  const rocket = l.rocket?.configuration;
  const outcome = FINAL.has(l.status?.abbrev) ? l.status.abbrev : null;
  return {
    id: l.id,
    title: [text(rocket?.full_name) ?? text(rocket?.name), text(l.mission?.name) ?? text(l.name) ?? 'Untitled mission'].filter(Boolean).join(' · '),
    location: text(l.pad?.location?.name),
    provider: Number.isInteger(l.launch_service_provider?.id) ? l.launch_service_provider.id : null,
    net,
    precision: text(l.net_precision?.abbrev)?.toUpperCase() ?? null,
    outcome,
    reason: outcome && outcome !== 'Success' ? text(l.failreason)?.slice(0, MAX_REASON) ?? null : null,
    /** Why its old date no longer holds: "undated" once only a month or so is known, "unlisted" once it's off the list. */
    gone: null,
    inApp: false,
  };
}

const isTimed = (l) => !l.precision || CLOCK.has(l.precision);
const hasDate = (l) => isTimed(l) || ONLY_DAY.has(l.precision);

function launchEvent(l) {
  const app = l.inApp ? `${APP_URL}#/launch/${l.id}` : APP_URL;
  const about = l.outcome ? [OUTCOMES[l.outcome], l.reason]
    : l.gone === 'undated' ? [`This launch no longer has a set date. Once it has one, this event moves to it. Check SpaceWatch: ${app}`]
      : l.gone ? [`This launch is no longer on the schedule for this date. If it returns, this event moves to its new time. Check SpaceWatch: ${app}`]
        : [
          isTimed(l) ? l.precision === 'HR' && 'The time is approximate.' : 'No exact time yet.',
          `Launch times often change, and calendar apps can take a day to catch up, so check SpaceWatch first: ${app}`,
        ];
  return {
    // Not the ID "Add to calendar" uses: a calendar can refuse an event it already has under another calendar.
    uid: `feed_${l.id}`,
    when: launchTimes(l.net, isTimed(l)),
    title: `${l.gone ? (l.gone === 'undated' ? 'Postponed: ' : 'Off the schedule: ') : ''}${l.title}`,
    location: l.location,
    about: about.filter(Boolean).join(' '),
    alarms: isTimed(l) && !l.outcome && !l.gone ? ['-PT1H'] : [],
  };
}

/**
 * The launches on the calendars, brought up to date with the two lists. A launch that slips keeps its
 * event, which moves. One that loses its date stays where it was, saying so, rather than vanishing.
 */
export function updateEvents(saved, upcoming, previous, now) {
  if (!Array.isArray(upcoming?.results) || upcoming.results.length < MIN_UPCOMING) throw new Error('Not the list of upcoming launches');
  const before = new Map(saved.map((l) => [l.id, l]));
  const events = new Map(before);
  const listed = new Set(upcoming.results.map((l) => l?.id));

  for (const l of (Array.isArray(previous?.results) ? previous.results : []).map(readLaunch)) {
    if (!l) continue;
    listed.add(l.id);
    const old = before.get(l.id);
    // Included even if new here: a provider's page can offer its calendar because of one that has just flown.
    if (hasDate(l)) events.set(l.id, l);
    else if (old && l.outcome) events.set(l.id, { ...l, net: old.net, precision: old.precision });
  }
  upcoming.results.forEach((raw, i) => {
    const l = readLaunch(raw);
    const old = l && before.get(l.id);
    if (!l) return;
    l.inApp = i < APP_LIST;
    if (hasDate(l)) events.set(l.id, l);
    else if (old) events.set(l.id, { ...l, net: old.net, precision: old.precision, gone: l.outcome ? null : 'undated' });
  });

  // The list is only so long, so nothing is known about launches after its last one.
  const horizon = Math.max(...upcoming.results.map((l) => Date.parse(l?.net)).filter(Number.isFinite));
  const ahead = saved.filter((l) => l.net > now && l.net < horizon && !l.gone && !l.outcome);
  const missing = ahead.filter((l) => !listed.has(l.id));
  if (missing.length > 2 && missing.length > ahead.length / 2) throw new Error(`${missing.length} of ${ahead.length} launches are missing at once`);
  for (const l of missing) events.set(l.id, { ...l, gone: 'unlisted', inApp: false });

  // A calendar needs at least one event to be valid, so each provider's latest stays however old it is.
  const latest = new Map();
  for (const l of events.values()) latest.set(l.provider, Math.max(latest.get(l.provider) ?? -Infinity, l.net));
  const kept = [...events.values()].filter((l) => l.net >= now - KEEP_EVENTS || (l.provider !== null && l.net === latest.get(l.provider)));
  if (!kept.length) throw new Error('No launches with a date');

  return kept.sort((a, b) => a.net - b.net || (a.id < b.id ? -1 : 1)).map((l) => {
    const old = before.get(l.id);
    const hash = createHash('sha256').update(JSON.stringify(launchEvent(l))).digest('hex').slice(0, 12);
    // A new provider counts as a change: the old one's file gets a version of its own, which this has to stay ahead of.
    return { ...l, hash, ...(old?.hash === hash && old.provider === l.provider ? { changed: old.changed, sequence: old.sequence } : { changed: now, sequence: old ? old.sequence + 1 : 0 }) };
  });
}

/** One calendar. The same launches always make the same file, so nothing looks changed when nothing has. */
export function feed(name, launches) {
  const title = escape(name);
  return calendarText(
    [`NAME:${title}`, `X-WR-CALNAME:${title}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT2H', 'X-PUBLISHED-TTL:PT2H'],
    launches.map((l) => {
      const event = launchEvent(l);
      return {
        ...event,
        made: l.changed,
        // Transparent, so that following launches doesn't make anyone look busy.
        when: [`LAST-MODIFIED:${stamp(l.changed)}`, `SEQUENCE:${l.sequence}`, ...event.when, 'TRANSP:TRANSPARENT'],
      };
    }),
  );
}

async function get(url) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 160).replace(/\s+/g, ' ')}`);
  return response.json();
}

export async function main(dir) {
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  // Each part is made on its own, so one that can't be updated doesn't hold back another.
  const publish = async (name, make) => {
    try {
      // Everything is made before anything is written, so files that belong together stay together.
      for (const [file, content] of Object.entries(await make())) writeFileSync(join(dir, file), content);
      console.log(`wrote ${name}`);
    } catch (e) {
      console.warn(`::warning::${name}: ${e.message}`);
      if (!existsSync(join(dir, name))) process.exitCode = 1;
    }
  };

  let previous = null;
  // The same two lists, once they've passed the checks below: only those may say what's on the schedule.
  let flown = null;
  let planned = null;
  await publish('results.json', async () => {
    previous = await get(PREVIOUS);
    const launches = mapResults(previous, now);
    flown = previous;
    console.log(`${launches.length} results`);
    return { 'results.json': `${JSON.stringify({ updated: now, launches })}\n` };
  });

  await publish('launches.ics', async () => {
    const path = join(dir, 'calendar.json');
    const saved = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { providers: {}, launches: [] };
    const upcoming = await get(UPCOMING);
    const launches = updateEvents(saved.launches, upcoming, previous, now);
    planned = upcoming;
    const providers = { ...saved.providers };
    for (const l of [...(previous?.results ?? []), ...upcoming.results]) {
      const { id, name } = l?.launch_service_provider ?? {};
      if (text(name) && launches.some((e) => e.provider === id)) providers[id] = name.trim();
    }
    console.log(`${launches.length} launches on the calendar, ${Object.keys(providers).length} providers`);
    // A provider's file is never dropped once it's out: someone may be subscribed to it. If its last launch
    // turns out to be someone else's, the file says so once and is then left alone, since it can't be empty.
    return {
      ...Object.fromEntries(Object.entries(providers).flatMap(([id, name]) => {
        const mine = (l) => l.provider === Number(id);
        const own = launches.some(mine) ? launches.filter(mine)
          : saved.launches.filter(mine).map((l) => (l.outcome ? l : { ...l, gone: 'unlisted', inApp: false, changed: now, sequence: l.sequence + 1 }));
        return own.length ? [[`launches-${id}.ics`, feed(`${name} launches`, own)]] : [];
      })),
      'launches.ics': feed('Rocket launches', launches),
      'calendar.json': `${JSON.stringify({ updated: now, providers, launches })}\n`,
    };
  });

  await publish('schedule.json', () => {
    if (!planned) throw new Error('No new list of upcoming launches');
    const path = join(dir, 'schedule.json');
    const saved = !flown && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).launches : [];
    const launches = mapSchedule(planned, flown, saved);
    console.log(`${launches.length} launches on the schedule`);
    return { 'schedule.json': `${JSON.stringify({ updated: now, launches })}\n` };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2] ?? 'launch-data');
