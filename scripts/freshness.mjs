/**
 * Checks that the data the app reads is still being published, and says so in a GitHub issue assigned to
 * the repository's owner. Run by .github/workflows/freshness.yml:
 *   node scripts/freshness.mjs <orbit-data directory> <launch-data directory>
 * Without GITHUB_TOKEN and GITHUB_REPOSITORY it only prints what it found.
 *
 * It goes by the time inside each file, not by whether the workflows passed: one that can't download
 * anything keeps the old files and passes, and one that never starts has nothing to say.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HOUR = 3_600_000;
/**
 * Orbits are due every 12 hours and the launch files every 2, but GitHub has started runs over 7 hours
 * late, and drops some. Two days takes at least three orbit runs in a row going missing, and is still a
 * day before the app tells people its orbits are old (ORBITS_OLD_DAYS).
 */
const TOO_OLD = 48 * HOUR;
/** Calendars follow launch delays through these, so they get less time: still five runs in a row missing. */
const TOO_OLD_LAUNCHES = 12 * HOUR;
/** Recent launches also need Launch Library, which often turns GitHub's shared machines away. */
const TOO_OLD_RECENT = 96 * HOUR;
/** A time from the future would look fresh forever. */
const CLOCK_SLACK = HOUR;

const ORBITS = { title: 'Satellite orbits', workflow: 'orbits.yml' };
const LAUNCHES = { title: 'Launch data', workflow: 'launches.yml' };
export const DATA_SETS = [
  { file: 'core.json', what: 'Space stations, bright satellites, and GPS', from: ORBITS, limit: TOO_OLD },
  { file: 'starlink.json', what: 'Starlink', from: ORBITS, limit: TOO_OLD },
  { file: 'active.json', what: 'Every other working satellite', from: ORBITS, limit: TOO_OLD },
  { file: 'debris.json', what: 'Debris', from: ORBITS, limit: TOO_OLD },
  { file: 'recent.json', what: 'Recent launches on the globe', from: ORBITS, limit: TOO_OLD_RECENT },
  { file: 'results.json', what: 'How launches ended', from: LAUNCHES, limit: TOO_OLD_LAUNCHES },
  { file: 'schedule.json', what: 'The brief schedule, for favorites that dropped off the list', from: LAUNCHES, limit: TOO_OLD_LAUNCHES },
  { file: 'calendar.json', what: 'The calendars people subscribe to', from: LAUNCHES, limit: TOO_OLD_LAUNCHES },
];

/** The time each file says it was made, or null for one that's missing or damaged. */
export function readUpdated(orbitDir, launchDir) {
  return Object.fromEntries(DATA_SETS.map(({ file, from }) => {
    try {
      const { updated } = JSON.parse(readFileSync(join(from === ORBITS ? orbitDir : launchDir, file), 'utf8'));
      return [file, Number.isFinite(updated) ? updated : null];
    } catch {
      return [file, null];
    }
  }));
}

export const findStale = (updated, now) => DATA_SETS.filter(({ file, limit }) => {
  const at = updated[file] ?? null;
  return at === null || now - at > limit || at - now > CLOCK_SLACK;
});

function describe({ file, what }, updated, now) {
  const at = updated[file] ?? null;
  if (at === null) return `- **${what}** (\`${file}\`): missing or can't be read`;
  const date = `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  if (at - now > CLOCK_SLACK) return `- **${what}** (\`${file}\`): dated in the future, ${date}`;
  const hours = Math.max(0, Math.floor((now - at) / HOUR));
  return `- **${what}** (\`${file}\`): last updated ${date}, ${hours < 72 ? `${hours} hours` : `${Math.floor(hours / 24)} days`} ago`;
}

const TITLE = 'Published data has stopped updating';
const MARK = /<!-- stale-data:([\w.,-]*) -->/;
const BOT = 'github-actions[bot]';

/** Only made of our own names and times: anything downloaded could carry a link or a mention. */
export function issueBody(stale, updated, now, repo, reported = stale.map((s) => s.file)) {
  const sources = [...new Set(stale.map((s) => s.from))];
  return [
    `As of ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC, some of the data SpaceWatch reads is older than it should be:`,
    ...sources.flatMap(({ title, workflow }) => [
      `**${title}** ([its runs](https://github.com/${repo}/actions/workflows/${workflow}))`,
      stale.filter((s) => s.from.workflow === workflow).map((s) => describe(s, updated, now)).join('\n'),
    ]),
    '**Likely causes**',
    [
      '- No recent runs: GitHub paused the schedule, which it does after 60 days without repository activity, or is having trouble starting runs.',
      '- Runs that pass with warnings: the source is down or turning GitHub away, so the old files were kept.',
      '- Runs that fail: open the latest one to see the error.',
    ].join('\n'),
    '**What to do**',
    [
      '1. Open the runs linked above. If the page says the workflow is disabled, choose **Enable workflow**, then do the same for the others in the list beside it: GitHub pauses them together.',
      '2. If a run has warnings, read them. If the source is down, wait: the next scheduled run tries again.',
      '3. Otherwise choose **Run workflow** once.'
        + (sources.includes(ORBITS) ? ' For satellite orbits, only if the last run was over 2 hours ago: CelesTrak blocks whoever downloads more often.' : ''),
    ].join('\n'),
    'Leave this open: it closes by itself once everything is up to date. If it\'s closed sooner, the next check opens a new one.',
    `<!-- stale-data:${reported.join(',')} -->`,
  ].join('\n\n');
}

function github(repo, token, fetcher, pause) {
  const send = async (method, path, body) => {
    const response = await fetcher(`https://api.github.com/repos/${repo}/issues${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`GitHub: ${method} issues${path}: HTTP ${response.status}`);
    return response.json();
  };
  // This runs over a dozen times a day and a failed run sends an email too, so a hiccup gets another
  // chance. Only for reading: a write that seemed to fail may have worked.
  return async (method, path, body) => {
    for (let left = method === 'GET' ? 2 : 0; ; left--) {
      try {
        return await send(method, path, body);
      } catch (e) {
        if (!left) throw e;
        await new Promise((resolve) => setTimeout(resolve, pause));
      }
    }
  };
}

/** Our own open issues, oldest first. Anyone can open one here, so the text alone proves nothing. */
async function ourIssues(api) {
  const ours = [];
  for (let page = 1; ; page++) {
    const issues = await api('GET', `?state=open&sort=created&direction=asc&per_page=100&page=${page}`);
    ours.push(...issues.filter((i) => i.user?.login === BOT && !i.pull_request && MARK.test(i.body ?? '')));
    if (issues.length < 100) return ours;
  }
}

/** Makes the issue match what was found. Doing it again changes nothing. */
export async function report({ updated, now, repo, token, fetcher = fetch, log = console.log, pause = 10_000 }) {
  const stale = findStale(updated, now);
  for (const set of DATA_SETS) log(`${stale.includes(set) ? 'OLD  ' : 'fresh'} ${describe(set, updated, now).slice(2)}`);
  if (!token || !repo) return log('No token, so only checking');
  const api = github(repo, token, fetcher, pause);
  const open = await ourIssues(api);

  if (!stale.length) {
    for (const { number } of open) {
      // Closed first, so a failure in between can't lead to the same comment again and again.
      await api('PATCH', `/${number}`, { state: 'closed', state_reason: 'completed' });
      await api('POST', `/${number}/comments`, { body: 'Everything is up to date again, so this is closed.' });
      log(`Closed #${number}`);
    }
    return log(open.length ? 'All fresh again' : 'All fresh, nothing to report');
  }

  if (!open.length) {
    const { number } = await api('POST', '', {
      title: TITLE, body: issueBody(stale, updated, now, repo),
      // GitHub tells someone about an issue assigned to them even if they don't watch the repository.
      assignees: [repo.split('/')[0]],
    });
    return log(`Opened #${number}`);
  }

  const [{ number, body }] = open;
  const reported = MARK.exec(body)[1].split(',');
  const more = stale.filter((s) => !reported.includes(s.file));
  if (!more.length) return log(`Already reported in #${number}`);
  await api('POST', `/${number}/comments`, { body: `This is now out of date too:\n\n${more.map((s) => describe(s, updated, now)).join('\n')}` });
  await api('PATCH', `/${number}`, { body: issueBody(stale, updated, now, repo, [...reported, ...more.map((s) => s.file)]) });
  log(`Added to #${number}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [orbitDir, launchDir] = process.argv.slice(2);
  await report({
    updated: readUpdated(orbitDir, launchDir), now: Date.now(), repo: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN,
  });
}
