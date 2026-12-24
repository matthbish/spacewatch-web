/**
 * Fetches how recent launches ended from Launch Library and writes the small file the app reads.
 * Run by .github/workflows/launches.yml, which publishes the directory on the launch-data branch:
 *   node scripts/launches.mjs <directory>
 *
 * Launch Library allows 15 anonymous requests an hour per address, and GitHub's machines share
 * addresses, so being turned away is normal: it leaves the published file alone until the next run.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Thirty launches is about a month. "normal" is the smallest mode that includes why one failed. */
const PREVIOUS = 'https://ll.thespacedevs.com/2.3.0/launches/previous/?limit=30&mode=normal&format=json';
const HEADERS = { 'User-Agent': 'SpaceWatch launch updater (https://github.com/matthbish/spacewatch-web)' };
const DAY = 86_400_000;
/** The app keeps past launches for 7 days, counted from a time that may have been days off. */
const KEEP = 14 * DAY;
/** Fewer than this can't be the last 30 launches, so something is wrong with the response. */
const MIN_LAUNCHES = 10;
const MAX_REASON = 500;
const FINAL = new Set(['Success', 'Failure', 'Partial Failure']);

export function mapResults(body, now) {
  if (!Array.isArray(body?.results) || body.results.length < MIN_LAUNCHES) throw new Error('Not the list of recent launches');
  const launches = body.results
    .filter((l) => typeof l?.id === 'string' && FINAL.has(l.status?.abbrev))
    .map((l) => {
      const reason = l.status.abbrev !== 'Success' && typeof l.failreason === 'string' ? l.failreason.trim() : '';
      return {
        id: l.id,
        status: l.status.abbrev,
        net: Date.parse(l.net),
        precision: l.net_precision?.abbrev ?? null,
        // Launch Library's own time for this version of the record, so the app can tell which copy is newer.
        changed: Date.parse(l.last_updated) || null,
        ...(reason && { reason: reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON - 1).trimEnd()}…` : reason }),
      };
    })
    .filter((l) => l.net <= now && now - l.net < KEEP);
  // There's never been a fortnight without a launch since long before this app.
  if (!launches.length) throw new Error('No finished launches in the last two weeks');
  return launches;
}

async function get(url) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 160).replace(/\s+/g, ' ')}`);
  return response.json();
}

export async function main(dir) {
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  // Each file is made on its own, so one that can't be updated doesn't hold back another.
  const publish = async (name, make) => {
    const path = join(dir, name);
    try {
      writeFileSync(path, await make());
      console.log(`wrote ${name}`);
    } catch (e) {
      console.warn(`::warning::${name}: ${e.message}`);
      if (!existsSync(path)) process.exitCode = 1;
    }
  };

  await publish('results.json', async () => {
    const launches = mapResults(await get(PREVIOUS), now);
    console.log(`${launches.length} results`);
    return `${JSON.stringify({ updated: now, launches })}\n`;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2] ?? 'launch-data');
