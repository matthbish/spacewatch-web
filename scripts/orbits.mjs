/**
 * Fetches satellite orbits from CelesTrak, plus recent launch names from Launch Library, and
 * writes the compact files the globe reads. Run by .github/workflows/orbits.yml, which publishes
 * them on the orbit-data branch:
 *   node scripts/orbits.mjs <directory>
 *
 * CelesTrak allows one download of each group per two-hour update and blocks clients that keep
 * asking, so every failure keeps the file already in the directory instead of retrying.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CELESTRAK = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=csv&GROUP=';
const LAUNCHES = 'https://ll.thespacedevs.com/2.3.0/launches/previous/?limit=50&mode=normal&format=json';
const HEADERS = { 'User-Agent': 'SpaceWatch orbit updater (https://github.com/matthbish/spacewatch-web)' };
const DEBRIS_GROUPS = ['fengyun-1c-debris', 'cosmos-1408-debris', 'cosmos-2251-debris', 'iridium-33-debris'];
/** Fewer rows than this in the big group means a truncated or error response, not a real update. */
const MIN_ACTIVE = 5_000;
const DAY = 86_400_000;

export function parseCsv(text) {
  const rows = text.trim().split(/\r?\n/).map((line) =>
    [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] === undefined ? m[2] : m[1].replaceAll('""', '"'))));
  const header = rows.shift() ?? [];
  if (!header.includes('NORAD_CAT_ID') || !header.includes('MEAN_MOTION')) throw new Error(`Not orbit data: ${text.slice(0, 120)}`);
  return rows.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((key, i) => [key, r[i]])));
}

/**
 * One array per field, as integers where possible: a third the size of the CSV once compressed.
 * Elements keep every digit the source publishes.
 */
export function pack(rows) {
  const scaled = (key, factor) => rows.map((r) => Math.round(Number(r[key]) * factor));
  return {
    name: rows.map((r) => r.OBJECT_NAME.trim()),
    id: rows.map((r) => Number(r.NORAD_CAT_ID)),
    designator: rows.map((r) => r.OBJECT_ID),
    epoch: rows.map((r) => Date.parse(r.EPOCH.endsWith('Z') ? r.EPOCH : `${r.EPOCH}Z`)),
    motion: scaled('MEAN_MOTION', 1e8),
    eccentricity: scaled('ECCENTRICITY', 1e8),
    inclination: scaled('INCLINATION', 1e4),
    node: scaled('RA_OF_ASC_NODE', 1e4),
    perigee: scaled('ARG_OF_PERICENTER', 1e4),
    anomaly: scaled('MEAN_ANOMALY', 1e4),
    drag: rows.map((r) => Number(r.BSTAR)),
  };
}

const usable = (r) => ['MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'NORAD_CAT_ID']
  .every((key) => r[key] !== '' && Number.isFinite(Number(r[key]))) && Number(r.MEAN_MOTION) > 0 && !Number.isNaN(Date.parse(r.EPOCH));

function unique(rows, taken = new Set()) {
  return rows.filter((r) => usable(r) && !taken.has(r.NORAD_CAT_ID) && taken.add(r.NORAD_CAT_ID));
}

export const mapLaunches = (body, now) => body.results
  .filter((l) => l.launch_designator && now - Date.parse(l.net) < 45 * DAY)
  .map((l) => ({
    id: l.id, name: l.name, net: Date.parse(l.net), designator: l.launch_designator,
    lat: Number(l.pad?.latitude), lon: Number(l.pad?.longitude),
  }));

const RAD = Math.PI / 180;

/**
 * Degrees between the launch pad and the plane of an orbit at liftoff. A rocket climbs into an
 * orbit that passes overhead, so a big angle means the object came from some other launch.
 */
export function degreesOffPlane(row, launch) {
  const inclination = Number(row.INCLINATION) * RAD;
  const eccentricity = Number(row.ECCENTRICITY);
  const perSecond = (Number(row.MEAN_MOTION) * 2 * Math.PI) / 86_400;
  const axis = Math.cbrt(398_600.4418 / perSecond ** 2);
  // The Earth's bulge swings an orbit's plane by degrees a day; wind that back to liftoff.
  const drift = (-1.5 * 1.08263e-3 * (6378.137 / axis) ** 2 * perSecond * Math.cos(inclination)) / (1 - eccentricity ** 2) ** 2;
  const epoch = Date.parse(row.EPOCH.endsWith('Z') ? row.EPOCH : `${row.EPOCH}Z`);
  const node = Number(row.RA_OF_ASC_NODE) * RAD - (drift * (epoch - launch.net)) / 1000;
  const days = launch.net / DAY - 10_957.5;
  const sidereal = (280.46061837 + 360.98564736629 * days + launch.lon) * RAD;
  const normal = [Math.sin(inclination) * Math.sin(node), -Math.sin(inclination) * Math.cos(node), Math.cos(inclination)];
  const pad = [Math.cos(launch.lat * RAD) * Math.cos(sidereal), Math.cos(launch.lat * RAD) * Math.sin(sidereal), Math.sin(launch.lat * RAD)];
  return Math.abs(Math.asin(normal[0] * pad[0] + normal[1] * pad[1] + normal[2] * pad[2]) / RAD);
}

const MAX_OFF_PLANE = 10;

/**
 * Pairs launches with the objects cataloged under them. New launches' international designators
 * are sometimes provisional or swapped between two launches on the same day, so each pairing also
 * has to make physical sense, and Starlink launches have to have put up Starlinks.
 */
export function matchLaunches(launches, rows) {
  return launches.flatMap((launch) => {
    const ids = rows.filter((r) => r.OBJECT_ID.startsWith(launch.designator)
      && (!/starlink/i.test(launch.name) || /^starlink|r\/b|deb/i.test(r.OBJECT_NAME))
      && degreesOffPlane(r, launch) <= MAX_OFF_PLANE).map((r) => Number(r.NORAD_CAT_ID));
    return ids.length ? [{ id: launch.id, name: launch.name, net: launch.net, objects: ids }] : [];
  });
}

async function get(url) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 160).replace(/\s+/g, ' ')}`);
  return response;
}

export async function main(dir) {
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  let failures = 0;
  const attempt = async (label, work) => {
    try {
      return await work();
    } catch (e) {
      failures++;
      console.warn(`::warning::${label}: ${e.message}`);
      return null;
    }
  };
  const group = (name) => attempt(name, async () => {
    const rows = parseCsv(await (await get(CELESTRAK + name)).text());
    console.log(`${name}: ${rows.length}`);
    return rows;
  });
  const path = (name) => join(dir, name);
  const read = (name) => (existsSync(path(name)) ? JSON.parse(readFileSync(path(name), 'utf8')) : null);
  const write = (name, content) => {
    writeFileSync(path(name), `${JSON.stringify(content)}\n`);
    console.log(`wrote ${name}`);
  };

  const [stations, bright, gps] = [await group('stations'), await group('visual'), await group('gps-ops')];

  if (stations?.length && bright?.length && gps?.length) {
    const taken = new Set();
    write('core.json', {
      updated: now,
      stations: pack(unique(stations, taken)), gps: pack(unique(gps, taken)), bright: pack(unique(bright, taken)),
    });
  }

  const active = await group('active');
  if (active && active.length >= MIN_ACTIVE) {
    // The small groups are drawn on their own, so they're left out here rather than drawn twice.
    const drawn = read('core.json');
    const elsewhere = new Set([drawn?.stations, drawn?.bright, drawn?.gps].flatMap((e) => e?.id.map(String) ?? []));
    const isStarlink = (r) => r.OBJECT_NAME.startsWith('STARLINK');
    const rows = unique(active, elsewhere);
    write('starlink.json', { updated: now, starlink: pack(rows.filter(isStarlink)) });
    write('active.json', { updated: now, active: pack(rows.filter((r) => !isStarlink(r))) });
  }

  const debris = [];
  for (const name of DEBRIS_GROUPS) debris.push(await group(name));
  if (debris.every((rows) => rows?.length)) write('debris.json', { updated: now, debris: pack(unique(debris.flat())) });

  const recent = await group('last-30-days');
  const launches = await attempt('launch names', async () => mapLaunches(await (await get(LAUNCHES)).json(), now));
  if (recent?.length && launches?.length) {
    const rows = unique(recent);
    write('recent.json', { updated: now, launches: matchLaunches(launches, rows), recent: pack(rows) });
  }

  // Counts let the app say how big each group is before anyone downloads it.
  const core = read('core.json');
  if (core) {
    const count = (name) => read(`${name}.json`)?.[name].id.length ?? 0;
    write('core.json', { ...core, counts: { starlink: count('starlink'), active: count('active'), debris: count('debris') } });
  }

  if (failures) console.log(`${failures} download(s) failed; the previous files were kept for those`);
  if (!['core.json', 'starlink.json', 'active.json', 'debris.json', 'recent.json'].every((f) => existsSync(path(f)))) process.exitCode = 1;
  if (!stations && !active) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2] ?? 'orbit-data');
