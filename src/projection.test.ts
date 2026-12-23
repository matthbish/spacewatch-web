import { expect, it } from 'vitest';
import { jellyfishFootprint } from './jellyfish';
import { frame, outlines } from './projection';
import { launch } from './test-fixtures';

const footprint = jellyfishFootprint(launch({ net: Date.parse('2022-05-06T09:42:00Z'), missionType: 'Resupply' }))!;

it('keeps north up, east right, and the whole viewing area in frame', () => {
  const view = frame(footprint, null, 360, 270);
  const [x, y] = view.project(footprint.pad);
  expect(view.project([footprint.pad[0] + 2, footprint.pad[1]])[1]).toBeLessThan(y);
  expect(view.project([footprint.pad[0], footprint.pad[1] + 2])[0]).toBeGreaterThan(x);
  for (const cell of footprint.likely) {
    const [cx, cy] = view.project(cell);
    expect(cx > 0 && cx < 360 && cy > 0 && cy < 270).toBe(true);
  }
});

it('drops outlines from the far side of the world', () => {
  const view = frame(footprint, null, 360, 270);
  expect(outlines([[-810, 280, 10, 10]], 10, view)).toMatch(/^M/);
  expect(outlines([[1000, -280, 10, 10]], 10, view)).toBe('');
});
