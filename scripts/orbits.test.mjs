import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { degreesOffPlane, mapLaunches, matchLaunches, pack, parseCsv, main } from './orbits.mjs';

const HEADER = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
const row = (over = {}) => ({
  OBJECT_NAME: 'STARLINK-1', OBJECT_ID: '2026-100A', EPOCH: '2026-06-01T00:00:00.000000', MEAN_MOTION: '15.2', ECCENTRICITY: '.0001', INCLINATION: '53',
  RA_OF_ASC_NODE: '0', ARG_OF_PERICENTER: '0', MEAN_ANOMALY: '0', NORAD_CAT_ID: '70001', BSTAR: '.1E-3', ...over,
});

describe('parseCsv', () => {
  it('reads rows by column name, including quoted names and empty fields', () => {
    const text = `${HEADER}\r\n"A, ""B""",1998-067A,2026-12-23T00:00:00.5,15.5,.0007,51.6,1,2,3,0,U,25544,999,,.3E-3,.0001,0\r\nshort,row\r\n`;
    expect(parseCsv(text)).toEqual([expect.objectContaining({ OBJECT_NAME: 'A, "B"', NORAD_CAT_ID: '25544', REV_AT_EPOCH: '', BSTAR: '.3E-3' })]);
  });
  it('refuses an error page', () => {
    expect(() => parseCsv('GP data has not updated since your last successful download')).toThrow(/Not orbit data/);
  });
});

it('packs without losing precision', () => {
  const packed = pack([row({ MEAN_MOTION: '15.49123456', ECCENTRICITY: '.00071234', INCLINATION: '51.6345', EPOCH: '2026-12-23T01:02:03.456789' })]);
  expect(packed).toMatchObject({ motion: [1549123456], eccentricity: [71234], inclination: [516345], drag: [0.0001], id: [70001] });
  expect(packed.epoch[0]).toBe(Date.parse('2026-12-23T01:02:03.456Z'));
});

describe('matching objects to launches', () => {
  // A 53° orbit whose plane contains a pad on the equator exactly when its node is overhead there.
  const net = Date.parse('2026-06-01T00:00:00Z');
  const overhead = ((280.46061837 + 360.98564736629 * (net / 86_400_000 - 10_957.5)) % 360) - 80;
  const launch = { id: 'x', name: 'Falcon 9 | Starlink Group 1', net, designator: '2026-100', lat: 0, lon: -80 };

  it('measures how far the pad was from the orbit', () => {
    expect(degreesOffPlane(row({ RA_OF_ASC_NODE: String(overhead) }), launch)).toBeLessThan(0.1);
    expect(degreesOffPlane(row({ RA_OF_ASC_NODE: String(overhead + 90) }), launch)).toBeCloseTo(53, 0);
  });
  it('keeps objects that fit, and drops a mislabeled launch entirely', () => {
    const fits = row({ RA_OF_ASC_NODE: String(overhead) });
    expect(matchLaunches([launch], [fits])).toEqual([{ id: 'x', name: launch.name, net, objects: [70001] }]);
    expect(matchLaunches([launch], [{ ...fits, OBJECT_NAME: 'CENTISPACE-1' }])).toEqual([]);
    expect(matchLaunches([launch], [{ ...fits, RA_OF_ASC_NODE: String(overhead + 90) }])).toEqual([]);
    expect(matchLaunches([{ ...launch, designator: '2026-101' }], [fits])).toEqual([]);
  });
  it('ignores launches with no designator yet, or too old to matter', () => {
    const l = (over) => ({ id: 'a', name: 'n', net: '2026-06-01T00:00:00Z', launch_designator: '2026-1', pad: { latitude: 1, longitude: '2' }, ...over });
    expect(mapLaunches({ results: [l(), l({ launch_designator: null }), l({ net: '2026-01-01T00:00:00Z' })] }, net)).toEqual([
      { id: 'a', name: 'n', net, designator: '2026-1', lat: 1, lon: 2 },
    ]);
  });
});

describe('a whole run', () => {
  const HEADER = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
  const line = (name, id) => `${name},1998-067A,2026-12-23T00:00:00.000000,15.5,.0004,51.6,100,50,10,0,U,${id},999,1,.0001,0,0`;
  const csv = (...rows) => [HEADER, ...rows].join('\r\n');
  const many = Array.from({ length: 5_000 }, (_, i) => line(i % 2 ? `STARLINK-${i}` : `SAT ${i}`, 10_000 + i));
  const groups = {
    stations: csv(line('ISS (ZARYA)', 25544)), visual: csv(line('ISS (ZARYA)', 25544), line('HST', 20580)), 'gps-ops': csv(line('GPS 1', 30000)),
    active: csv(line('ISS (ZARYA)', 25544), line('HST', 20580), line('GPS 1', 30000), ...many),
    'fengyun-1c-debris': csv(line('FENGYUN 1C DEB', 1)), 'cosmos-1408-debris': csv(line('COSMOS 1408 DEB', 2)),
    'cosmos-2251-debris': csv(line('COSMOS 2251 DEB', 3)), 'iridium-33-debris': csv(line('IRIDIUM 33 DEB', 4)),
    'last-30-days': csv(line('NEW', 60000)),
  };
  let dir;
  const file = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
  const serve = (broken = {}) => vi.stubGlobal('fetch', async (url) => {
    const group = /GROUP=(.*)$/.exec(url)?.[1];
    if (group && group in broken) return new Response(broken[group].text ?? '', { status: broken[group].status ?? 200 });
    return group ? new Response(groups[group]) : Response.json({ results: [{ id: 'l', name: 'A | B', net: new Date().toISOString(), launch_designator: '2020-001', pad: { latitude: '28.5', longitude: '-80.5' } }] });
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orbits-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { rmSync(dir, { recursive: true }); vi.unstubAllGlobals(); vi.restoreAllMocks(); process.exitCode = undefined; });

  it('writes each object once, with the size of every group', async () => {
    serve();
    await main(dir);
    expect(process.exitCode).toBeUndefined();
    expect(file('core')).toMatchObject({ stations: { id: [25544] }, bright: { id: [20580] }, gps: { id: [30000] }, counts: { starlink: 2_500, active: 2_500, debris: 4 } });
    expect(file('active').active.id).not.toContain(25544);
    expect(file('recent').launches).toEqual([]);
  });

  it('keeps the last good file when a download fails or is cut short, still without repeats', async () => {
    serve();
    await main(dir);
    const before = file('core');
    serve({ stations: { status: 403, text: 'GP data has not updated' }, 'cosmos-1408-debris': { text: '<html>busy</html>' } });
    await main(dir);
    expect(process.exitCode).toBeUndefined();
    expect(file('core')).toEqual(before);
    expect(file('active').active.id).not.toContain(25544);
    serve({ active: { text: groups.stations } });
    await main(dir);
    expect(file('starlink').starlink.id).toHaveLength(2_500);
  });

  it('reports failure when there would be nothing to publish', async () => {
    serve(Object.fromEntries(Object.keys(groups).map((g) => [g, { status: 503 }])));
    await main(dir);
    expect(process.exitCode).toBe(1);
  });
});
