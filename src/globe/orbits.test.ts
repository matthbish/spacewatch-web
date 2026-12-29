import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Elements, describeKind, describeOrbit, earthAngle, flightFacts, isStationPart, launchYear, loadCore, loadLayer, loadRecent, locate,
  orbitSegments, periodMinutes, toSatrec, toSegments, writeState,
} from './orbits';
import { type Vec3, length, toLatLon } from './math';
import orbits from './test-orbits.json';
import { glide } from './track';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const stations = orbits.core.stations as Elements;
const iss = toSatrec(stations, 0);
/** The station at NOW according to PyEphem, given the same elements. */
const REFERENCE = { lat: -25.76, lon: -169.44, heightKm: 421.5 };
const serve = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

describe('where things are', () => {
  it('puts the station where an independent library (PyEphem) does', () => {
    const [lat, lon] = toLatLon(locate(iss, NOW)!);
    expect(lat).toBeCloseTo(REFERENCE.lat, 1);
    expect(lon).toBeCloseTo(REFERENCE.lon, 1);
    const facts = flightFacts(iss, NOW)!;
    expect(facts.heightKm).toBeCloseTo(REFERENCE.heightKm, 0);
    expect(facts.speedKms).toBeCloseTo(7.66, 1);
  });
  it('keeps a geostationary satellite over one spot all day', () => {
    const geo = toSatrec(orbits.active.active as Elements, 2);
    const [, a] = toLatLon(locate(geo, NOW)!);
    const [, b] = toLatLon(locate(geo, NOW + 7 * 3_600_000)!);
    expect(Math.abs(a - b)).toBeLessThan(1);
  });
  it('reports velocity relative to the ground, matching how the position changes', () => {
    const [a, b] = [new Float32Array(6), new Float32Array(6)];
    writeState(iss, NOW, earthAngle(NOW), a, 0);
    writeState(iss, NOW + 1000, earthAngle(NOW + 1000), b, 0);
    for (const k of [0, 1, 2]) expect(b[k] - a[k]).toBeCloseTo((a[k + 3] + b[k + 3]) / 2, 5);
  });
  it('glides between two moments without straying from the real path, even sped up', () => {
    for (const step of [60_000, 600_000]) {
      const [a, b] = [new Float32Array(6), new Float32Array(6)];
      writeState(iss, NOW, earthAngle(NOW), a, 0);
      writeState(iss, NOW + step, earthAngle(NOW + step), b, 0);
      const p = glide(a, b, 0, 0.4, step / 1000);
      const real = locate(iss, NOW + step * 0.4)!;
      const offKm = 6371 * length([p[0] - real[0], p[1] - real[1], p[2] - real[2]]);
      expect(offKm).toBeLessThan(step === 60_000 ? 0.1 : 10);
    }
  });
  it('hides an object it cannot place', () => {
    const gone = toSatrec({ ...stations, motion: stations.motion.map(() => 17.8e8) }, 0);
    expect(locate(gone, NOW)).toBeNull();
    const out = new Float32Array(6).fill(9);
    writeState(gone, NOW, 0, out, 0);
    expect([...out]).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('orbit lines', () => {
  it('close up into a loop that passes through the satellite', () => {
    const line = orbitSegments(iss, NOW);
    const first: Vec3 = [line[0], line[1], line[2]];
    const last: Vec3 = [line[line.length - 3], line[line.length - 2], line[line.length - 1]];
    expect(length([first[0] - last[0], first[1] - last[1], first[2] - last[2]])).toBeLessThan(0.02);
    expect(line.length / 6).toBe(240);
  });
  it('break where a point is missing', () => {
    expect(toSegments([[[1, 0, 0], [2, 0, 0], null, [3, 0, 0], [4, 0, 0]]])).toHaveLength(12);
  });
});

describe('descriptions', () => {
  it('names kinds in plain words', () => {
    expect(describeKind('stations', 'ISS (ZARYA)', 25544)).toBe('Space station');
    expect(describeKind('stations', 'SOYUZ-MS 29', 1)).toBe('Spacecraft');
    expect(describeKind('bright', 'SL-8 R/B', 1)).toBe('Spent rocket stage');
    expect(describeKind('bright', 'ATLAS CENTAUR 2', 694)).toBe('Spent rocket stage');
    expect(describeKind('debris', 'FENGYUN 1C DEB', 1)).toBe('Space junk');
    expect(describeKind('gps', 'GPS BIIR-5', 1)).toBe('GPS navigation satellite');
    expect(describeKind('active', 'PROBA-V', 1)).toBe('Satellite');
  });
  it('describes how long an orbit takes', () => {
    expect(describeOrbit(iss)).toMatch(/^Every 9[23] minutes$/);
    expect(describeOrbit(toSatrec(orbits.core.gps as Elements, 0))).toBe('Every 12 hours');
    expect(describeOrbit(toSatrec(orbits.active.active as Elements, 2))).toMatch(/one spot|once a day/);
    expect(periodMinutes(iss)).toBeCloseTo(93, -0.5);
  });
  it('knows station modules and launch years', () => {
    expect(stations.name.map(isStationPart)).toEqual([false, false, false, true]);
    expect(launchYear('1998-067A')).toBe(1998);
    expect(launchYear('')).toBeNull();
  });
});

describe('loading', () => {
  it('reads each published file', async () => {
    serve(orbits.core);
    expect((await loadCore()).stations.id[0]).toBe(25544);
    serve(orbits.recent);
    expect((await loadRecent()).launches).toHaveLength(2);
    serve(orbits.starlink);
    const starlink = await loadLayer('starlink');
    expect(starlink.elements.id).toHaveLength(3);
    expect(starlink.updated).toBe(orbits.starlink.updated);
  });
  it('rejects an error, or a file with columns that do not line up', async () => {
    serve({}, 503);
    await expect(loadCore()).rejects.toThrow('503');
    serve({ ...orbits.core, gps: { ...orbits.core.gps, drag: [] } });
    await expect(loadCore()).rejects.toThrow(/Malformed/);
    serve({ starlink: null });
    await expect(loadLayer('starlink')).rejects.toThrow(/Malformed/);
  });
  it('skips launches with nothing to show', async () => {
    serve({ ...orbits.recent, launches: [{ id: 'x', name: 'old format', net: 1 }, ...orbits.recent.launches] });
    expect((await loadRecent()).launches).toHaveLength(2);
  });
});
