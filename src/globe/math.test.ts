import { describe, expect, it } from 'vitest';
import { degreesPerPixel, zoomed } from './controls';
import { MAX_DISTANCE, MIN_DISTANCE, fromLatLon, isHidden, multiply, projection, spin, toLatLon, toScreen, wrapDegrees } from './math';

const camera = { lat: 20, lon: -75, distance: 3.3 };

describe('coordinates', () => {
  it('round-trip', () => {
    for (const [lat, lon] of [[0, 0], [45, 170], [-60, -120], [89, 10]]) {
      const back = toLatLon(fromLatLon(lat, lon, 2));
      expect(back[0]).toBeCloseTo(lat, 6);
      expect(back[1]).toBeCloseTo(lon, 6);
    }
    expect([wrapDegrees(190), wrapDegrees(-190), wrapDegrees(540)]).toEqual([-170, 170, -180]);
  });
  it('spin turns the stars westward as the Earth turns east', () => {
    const m = spin(Math.PI / 2);
    // A star over 90° east of the zero point is overhead at longitude 0 a quarter turn later.
    expect(m[4]).toBeCloseTo(1);
    expect(m[5]).toBeCloseTo(0);
    expect([...multiply(m, spin(-Math.PI / 2))].map((v) => Math.round(v))).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });
});

describe('camera', () => {
  it('centers what it faces, with north up and east right', () => {
    const view = projection(camera, 400, 800);
    const [x, y] = toScreen(view, fromLatLon(20, -75))!;
    expect(x).toBeCloseTo(200, 1);
    expect(y).toBeCloseTo(400, 1);
    expect(toScreen(view, fromLatLon(25, -75))![1]).toBeLessThan(y);
    expect(toScreen(view, fromLatLon(20, -70))![0]).toBeGreaterThan(x);
  });
  it('fits the globe either way up, and round', () => {
    for (const [w, h] of [[400, 800], [1200, 700]]) {
      const view = projection({ lat: 0, lon: 0, distance: 3.3 }, w, h);
      const top = toScreen(view, [0, 0, 1])!;
      const right = toScreen(view, [0, 1, 0])!;
      expect(top[1]).toBeGreaterThan(0);
      expect(right[0]).toBeLessThan(w);
      expect(right[0] - w / 2).toBeCloseTo(h / 2 - top[1], 3);
    }
  });
  it('lifts the picture clear of a panel', () => {
    expect(toScreen(projection(camera, 400, 800, 0.2), [0, 0, 0])![1]).toBeCloseTo(240, 0);
  });
  it('knows what the Earth hides', () => {
    const { eye } = projection(camera, 400, 800);
    expect(isHidden(eye, fromLatLon(20, -75, 1.002))).toBe(false);
    expect(isHidden(eye, fromLatLon(-20, 105, 1.06))).toBe(true);
    expect(isHidden(eye, fromLatLon(20, 15, 1.3))).toBe(false);
    expect(isHidden(eye, fromLatLon(-20, 105, 30))).toBe(true);
    expect(toScreen(projection(camera, 400, 800), fromLatLon(20, -75, 5))).toBeNull();
  });
});

describe('zoom and turn', () => {
  it('stops at both ends', () => {
    expect(zoomed(1.3, 0.01)).toBe(MIN_DISTANCE);
    expect(zoomed(10, 100)).toBe(MAX_DISTANCE);
    expect(zoomed(3, 0.5)).toBe(2);
  });
  it('turns less per pixel the closer it is', () => {
    expect(degreesPerPixel(1.3, 400)).toBeLessThan(degreesPerPixel(3, 400));
    expect(degreesPerPixel(16, 400)).toBeLessThanOrEqual(0.45);
  });
});
