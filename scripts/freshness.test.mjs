import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, describe, vi } from 'vitest';
import { ORBITS_OLD_DAYS } from '../src/config';
import { DATA_SETS, findStale, issueBody, readUpdated, report } from './freshness.mjs';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T18:00:00Z');
const REPO = 'matthbish/spacewatch-web';
const BOT = { login: 'github-actions[bot]' };
const all = (hours) => Object.fromEntries(DATA_SETS.map(({ file }) => [file, NOW - hours * HOUR]));
const LAUNCH_FILES = ['results.json', 'schedule.json', 'calendar.json'];
const launches = (hours) => Object.fromEntries(LAUNCH_FILES.map((file) => [file, NOW - hours * HOUR]));
const stale = (updated) => findStale(updated, NOW).map((s) => s.file);

/** Enough of GitHub's issues to act on, which remembers what it's told. */
function fakeGitHub(issues = []) {
  const comments = [];
  const writes = [];
  let failOn = null;
  const fetcher = vi.fn(async (url, { method, body, headers }) => {
    expect(headers.Authorization).toBe('Bearer token');
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(`/repos/${REPO}/issues`, '');
    const sent = body && JSON.parse(body);
    if (method !== 'GET') writes.push(`${method} ${path}`);
    if (failOn?.(method, path)) return { ok: false, status: 502 };
    const answer = (json) => ({ ok: true, json: async () => json });
    const number = Number(path.split('/')[1]);
    if (method === 'GET') {
      const page = Number(searchParams.get('page'));
      return answer(issues.filter((i) => i.state === searchParams.get('state')).slice((page - 1) * 100, page * 100));
    }
    if (method === 'PATCH') return answer(Object.assign(issues.find((i) => i.number === number), sent));
    if (path.endsWith('/comments')) { comments.push({ number, body: sent.body }); return answer({}); }
    issues.push({ number: issues.length + 1, state: 'open', user: BOT, ...sent });
    return answer(issues.at(-1));
  });
  return { issues, comments, writes, fetcher, fail: (when) => { failOn = when; } };
}
const run = (github, updated, now = NOW) => report({ updated, now, repo: REPO, token: 'token', fetcher: github.fetcher, log: () => {}, pause: 0 });

describe('what counts as old', () => {
  it('leaves room for runs that are late, dropped, or turned away', () => {
    expect(stale(all(0))).toEqual([]);
    // Two orbit runs dropped, and the third 7 hours late.
    expect(stale({ ...all(12 + 24 + 7), ...launches(1) })).toEqual([]);
    expect(stale({ ...all(48), ...launches(12) })).toEqual([]);
    // A launch run dropped, and the next 7 hours late.
    expect(stale({ ...all(1), ...launches(2 + 2 + 7) })).toEqual([]);
    expect(stale({ ...all(1), ...launches(12.1) })).toEqual(LAUNCH_FILES);
    expect(stale(all(48.1))).toEqual(DATA_SETS.map((s) => s.file).filter((f) => f !== 'recent.json'));
    expect(stale(all(96.1))).toHaveLength(DATA_SETS.length);
  });

  it('judges each file alone', () => {
    for (const { file } of DATA_SETS) expect(stale({ ...all(1), [file]: NOW - 97 * HOUR })).toEqual([file]);
  });

  it('counts one that is missing, damaged, or dated in the future', () => {
    expect(stale({ ...all(1), 'core.json': null })).toEqual(['core.json']);
    expect(stale({ ...all(1), 'core.json': undefined })).toEqual(['core.json']);
    expect(stale({ ...all(1), 'core.json': NOW + 2 * HOUR })).toEqual(['core.json']);
    expect(stale({ ...all(1), 'core.json': NOW + 60_000 })).toEqual([]);
  });

  it('comes before the app tells people', () => {
    expect(DATA_SETS.find((s) => s.file === 'core.json').limit).toBeLessThan(ORBITS_OLD_DAYS * 24 * HOUR);
  });
});

it('reads the time inside each file', () => {
  const [orbits, launches] = [0, 1].map(() => mkdtempSync(join(tmpdir(), 'fresh-')));
  try {
    const write = (dir, name, text) => writeFileSync(join(dir, name), text);
    write(orbits, 'core.json', '{"updated":5}');
    write(orbits, 'starlink.json', '{"updated":"soon"}');
    write(orbits, 'active.json', '{"upda');
    write(orbits, 'debris.json', 'null');
    write(launches, 'calendar.json', '{"updated":7}');
    write(launches, 'recent.json', '{"updated":9}');
    expect(readUpdated(orbits, launches)).toEqual({
      'core.json': 5, 'starlink.json': null, 'active.json': null, 'debris.json': null, 'recent.json': null,
      'results.json': null, 'schedule.json': null, 'calendar.json': 7,
    });
  } finally {
    for (const dir of [orbits, launches]) rmSync(dir, { recursive: true });
  }
});

describe('the issue', () => {
  const body = (updated) => issueBody(findStale(updated, NOW), updated, NOW, REPO);

  it('says what is old, how old, and where to look', () => {
    const text = body({ ...all(1), 'core.json': NOW - 50 * HOUR, 'results.json': NOW - 100 * HOUR, 'calendar.json': null });
    expect(text).toContain('**Space stations, bright satellites, and GPS** (`core.json`): last updated 2026-12-22 16:00 UTC, 50 hours ago');
    expect(text).toContain('**How launches ended** (`results.json`): last updated 2026-12-20 14:00 UTC, 4 days ago');
    expect(text).toContain("(`calendar.json`): missing or can't be read");
    expect(text).toContain(`https://github.com/${REPO}/actions/workflows/orbits.yml`);
    expect(text).toContain(`https://github.com/${REPO}/actions/workflows/launches.yml`);
    expect(text).not.toContain('starlink.json`');
  });

  it('only warns about CelesTrak when orbits are what stopped', () => {
    expect(body({ ...all(1), 'results.json': null })).not.toMatch(/CelesTrak|orbits\.yml/);
    expect(body({ ...all(1), 'core.json': null })).toMatch(/over 2 hours ago: CelesTrak blocks/);
  });

  it('mentions nobody', () => {
    for (const updated of [all(200), {}]) expect(body(updated)).not.toContain('@');
  });
});

describe('telling GitHub', () => {
  it('does nothing while everything is fresh', async () => {
    const github = fakeGitHub();
    await run(github, all(1));
    expect(github.writes).toEqual([]);
  });

  it('opens one, stays quiet while it is open, and closes it once all is fresh', async () => {
    const github = fakeGitHub();
    await run(github, all(50));
    await run(github, all(56));
    // One of the two sources recovers.
    await run(github, { ...all(1), 'results.json': NOW - 60 * HOUR });
    expect(github.writes).toEqual(['POST ']);
    expect(github.issues[0]).toMatchObject({ title: 'Published data has stopped updating', assignees: ['matthbish'] });
    await run(github, all(1));
    await run(github, all(1));
    expect(github.issues.map((i) => i.state)).toEqual(['closed']);
    expect(github.comments).toEqual([{ number: 1, body: 'Everything is up to date again, so this is closed.' }]);
    await run(github, all(50));
    expect(github.issues.map((i) => i.state)).toEqual(['closed', 'open']);
  });

  it('adds one comment when something else stops too, even if it comes and goes', async () => {
    const github = fakeGitHub();
    const orbits = { ...all(1), 'core.json': NOW - 50 * HOUR };
    const both = { ...orbits, 'results.json': NOW - 50 * HOUR };
    await run(github, orbits);
    for (const updated of [both, both, orbits, both]) await run(github, updated);
    expect(github.issues).toHaveLength(1);
    expect(github.comments).toHaveLength(1);
    expect(github.comments[0].body).toMatch(/results\.json/);
    expect(github.comments[0].body).not.toMatch(/core\.json|@/);
    expect(github.issues[0].body).toMatch(/core\.json[^]*results\.json/);
  });

  it("leaves other people's issues alone, even copies of its own", async () => {
    const copy = { number: 1, state: 'open', user: { login: 'someone' }, title: 'Published data has stopped updating', body: '<!-- stale-data:core.json -->' };
    const others = Array.from({ length: 120 }, (_, i) => ({ ...copy, number: i + 1 }));
    others.push({ ...copy, number: 121, user: BOT, body: null }, { ...copy, number: 122, user: BOT, pull_request: {} });
    const github = fakeGitHub(others);
    await run(github, all(1));
    expect(github.writes).toEqual([]);
    await run(github, all(50));
    await run(github, all(50));
    expect(github.writes).toEqual(['POST ']);
    expect(github.issues.at(-1).number).toBe(123);
  });

  it('closes every copy if two were ever opened', async () => {
    const github = fakeGitHub();
    await Promise.all([run(github, all(50)), run(github, all(50))]);
    await run(github, all(1));
    expect(github.issues.every((i) => i.state === 'closed')).toBe(true);
  });

  it('fails loudly if GitHub refuses, and never opens one it could not look for', async () => {
    const github = fakeGitHub();
    github.fail((method) => method === 'GET');
    await expect(run(github, all(50))).rejects.toThrow('GitHub: GET issues');
    expect(github.writes).toEqual([]);
  });

  it('tries again after a hiccup while looking, but never sends anything twice', async () => {
    const github = fakeGitHub();
    let hiccups = 2;
    github.fail((method) => method === 'GET' && hiccups-- > 0);
    await run(github, all(50));
    expect(github.issues).toHaveLength(1);
    github.issues.length = 0;
    github.writes.length = 0;
    github.fail((method) => method === 'POST');
    await expect(run(github, all(50))).rejects.toThrow('GitHub: POST issues');
    expect(github.writes).toEqual(['POST ']);
  });

  it("doesn't repeat itself when closing half works", async () => {
    const github = fakeGitHub();
    await run(github, all(50));
    github.fail((method, path) => path.endsWith('/comments'));
    await expect(run(github, all(1))).rejects.toThrow('502');
    github.fail(null);
    await run(github, all(1));
    expect(github.issues[0].state).toBe('closed');
    expect(github.comments).toEqual([]);
  });

  it('only looks when it has no token', async () => {
    const github = fakeGitHub();
    const log = vi.fn();
    await report({ updated: all(50), now: NOW, repo: REPO, fetcher: github.fetcher, log });
    expect(github.fetcher).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join('\n')).toMatch(/OLD {3}\*\*Space stations/);
  });
});

it('runs one at a time, may write nothing but issues, and cannot be paused with the schedules', () => {
  const [workflow, schedule] = ['freshness', 'freshness-schedule'].map((f) => readFileSync(`.github/workflows/${f}.yml`, 'utf8'));
  expect(workflow).not.toMatch(/^ +schedule:/m);
  expect(schedule).toMatch(/uses: \.\/\.github\/workflows\/freshness\.yml/);
  expect(schedule.match(/^ +[\w-]+: write$/gm)).toEqual(['      issues: write']);
  expect(workflow.match(/^ +[\w-]+: write$/gm)).toEqual(['      issues: write']);
  expect(workflow).toMatch(/group: freshness\n +cancel-in-progress: false/);
  const names = ['orbits', 'launches'].map((f) => /^name: (.*)$/m.exec(readFileSync(`.github/workflows/${f}.yml`, 'utf8'))[1]);
  expect(workflow).toContain(`workflows: [${names.join(', ')}]`);
});
