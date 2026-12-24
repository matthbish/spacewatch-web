import { describe, expect, it } from 'vitest';
import { ecfToLookAngles } from 'satellite.js';
import { RAD, type Vec3, fromLatLon } from './math';
import { EARTH_KM } from './orbits';
import {
  azimuthOf, declination, ease, elevationOf, fromAzimuth, guide, horizonAt, landmarks, moonPosition, place2d, poseFrom, sightTo, turned, viewOf,
} from './sky';

const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const REFERENCE: [string, number, number][] = [['Moon', 73.7, 25.1], ['Saturn', 191.7, 54.8], ['Capella', 56.7, 41.4], ['Vega', 305.6, 17.5], ['Aldebaran', 96.9, 38.4], ['Deneb', 302.5, 41.2]];
const near = (v: Vec3, w: Vec3) => v.forEach((n, i) => expect(n).toBeCloseTo(w[i], 6));

describe('where things are', () => {
  it('converts directions both ways', () => {
    const d = fromAzimuth(250, 35);
    expect(azimuthOf(d)).toBeCloseTo(250);
    expect(elevationOf(d)).toBeCloseTo(35);
  });
  // Reference values from PyEphem.
  it('puts the Moon, planets, and stars where an independent library does', () => {
    const now = Date.parse('2026-12-24T00:00:00Z');
    const up = new Map(landmarks(horizonAt(winterville), now).map((l) => [l.name, l.direction]));
    for (const [name, azimuth, elevation] of REFERENCE) {
      const d = up.get(name)!;
      expect(Math.abs(azimuthOf(d) - azimuth), name).toBeLessThan(1);
      expect(Math.abs(elevationOf(d) - elevation), name).toBeLessThan(0.7);
    }
    expect([...up.values()].every((d) => d[2] > 0)).toBe(true);
  });
  it('allows for the Earth’s bulge, which matters most overhead', () => {
    for (const place of [winterville, { name: '', lat: 60, lon: 10 }, { name: '', lat: -33.9, lon: 151.2 }]) {
      for (const [dLat, dLon] of [[0.3, 0], [3, 4], [-6, 2]]) {
        const at = fromLatLon(place.lat + dLat, place.lon + dLon, 1 + 420 / EARTH_KM);
        const [x, y, z] = at.map((n) => n * EARTH_KM);
        const exact = ecfToLookAngles({ latitude: place.lat * RAD, longitude: place.lon * RAD, height: 0 }, { x, y, z });
        const { direction } = sightTo(at, horizonAt(place));
        const wanted = fromAzimuth(exact.azimuth / RAD, exact.elevation / RAD);
        expect(Math.hypot(...direction.map((n, i) => n - wanted[i])) / RAD).toBeLessThan(0.05);
      }
    }
  });
  it('allows for the Moon being close', () => {
    const at = moonPosition(Date.parse('2026-12-24T00:00:00Z'));
    expect(Math.hypot(...at)).toBeGreaterThan(55);
    expect(Math.hypot(...at)).toBeLessThan(64.5);
    expect(sightTo(at, horizonAt(winterville)).distance).not.toBeCloseTo(Math.hypot(...at), 1);
  });
});

it('knows how far compasses are off, anywhere', () => {
  expect(declination(winterville)).toBeCloseTo(-10, 0);
  expect(Math.abs(declination({ name: 'London', lat: 51.5, lon: -0.12 }) - 1.3)).toBeLessThan(1);
  expect(Math.abs(declination({ name: 'Sydney', lat: -33.9, lon: 151.2 }) - 12.8)).toBeLessThan(1);
  for (const [lat, lon] of [[90, 0], [-90, 180], [0, 180], [0, -180]]) expect(Number.isFinite(declination({ name: '', lat, lon }))).toBe(true);
  expect(declination({ name: '', lat: 10, lon: 180 })).toBeCloseTo(declination({ name: '', lat: 10, lon: -180 }));
});

describe('how the phone is held', () => {
  it('upright, facing north then west', () => {
    const north = poseFrom(0, 90, 0);
    near(north.ahead, [0, 1, 0]);
    near(north.right, [1, 0, 0]);
    near(north.up, [0, 0, 1]);
    near(poseFrom(90, 90, 0).ahead, [-1, 0, 0]);
  });
  it('flat on its back, and straight up over your head', () => {
    near(poseFrom(0, 0, 0).ahead, [0, 0, -1]);
    near(poseFrom(0, 180, 0).ahead, [0, 0, 1]);
  });
  it('on its side', () => {
    const p = poseFrom(90, 0, -90, 90);
    near(p.ahead, [0, 1, 0]);
    near(p.right, [1, 0, 0]);
    near(p.up, [0, 0, 1]);
  });
  it('turns clockwise from magnetic to true north', () => {
    expect(azimuthOf(turned(poseFrom(0, 90, 0), 10).ahead)).toBeCloseTo(10);
    expect(azimuthOf(turned(poseFrom(0, 90, 0), -10).ahead)).toBeCloseTo(350);
  });
  it('eases toward a new pose and stays square', () => {
    let p = ease(null, poseFrom(0, 90, 0), 0.2);
    for (let i = 0; i < 60; i++) p = ease(p, poseFrom(300, 130, 10), 0.2);
    const goal = poseFrom(300, 130, 10);
    goal.ahead.forEach((n, i) => expect(p.ahead[i]).toBeCloseTo(n, 3));
    goal.up.forEach((n, i) => expect(p.up[i]).toBeCloseTo(n, 3));
  });
});

describe('on the screen', () => {
  const view = viewOf(412, 839, 1080, 1920);
  const north = poseFrom(0, 90, 0);
  it('puts what is ahead in the middle, east to the right, higher up', () => {
    const [x, y] = place2d(fromAzimuth(0, 0), north, view)!;
    expect(x).toBeCloseTo(206);
    expect(y).toBeCloseTo(419.5);
    expect(place2d(fromAzimuth(10, 0), north, view)![0]).toBeGreaterThan(206);
    expect(place2d(fromAzimuth(0, 10), north, view)![1]).toBeLessThan(419.5);
    expect(place2d(fromAzimuth(180, 0), north, view)).toBeNull();
  });
  it('spans the camera’s view along the long side, however it is cropped', () => {
    expect(place2d(fromAzimuth(0, 33), north, view)![1]).toBeCloseTo(0, 0);
    expect(viewOf(839, 412, 1920, 1080).focal).toBeCloseTo(viewOf(412, 839, 1080, 1920).focal, 6);
    expect(viewOf(412, 412, 1080, 1920).focal).toBeLessThan(view.focal);
  });
  it('says which way to move', () => {
    expect(guide(fromAzimuth(5, 5), north)).toBeNull();
    expect(guide(fromAzimuth(60, 0), north)).toBe('Turn right');
    expect(guide(fromAzimuth(300, 40), north)).toBe('Turn left and tilt up');
    expect(guide(fromAzimuth(180, 0), north)).toBe('Turn around');
    expect(guide(fromAzimuth(120, 89), north)).toBe('Tilt up');
  });
});
