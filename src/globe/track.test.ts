import { expect, it, vi } from 'vitest';
import { StateTrack, stepFor } from './track';

function setup() {
  const request = vi.fn<(t: number) => void>();
  const release = vi.fn<(v: string) => void>();
  return { request, release, track: new StateTrack<string>(request, release) };
}
const STEP = 60_000;

it('asks for the moments around now and one ahead, once', () => {
  const { track, request } = setup();
  expect(track.at(90_000, STEP)).toBeNull();
  track.at(91_000, STEP);
  expect(request.mock.calls.flat()).toEqual([60_000, 120_000, 180_000]);
});

it('draws between two moments and moves on without a gap', () => {
  const { track, request, release } = setup();
  track.at(90_000, STEP);
  for (const t of [60_000, 120_000, 180_000]) track.receive(t, `at ${t}`);
  expect(track.at(90_000, STEP)).toEqual({ from: 'at 60000', to: 'at 120000', progress: 0.5, seconds: 60 });
  expect(track.at(120_000, STEP)).toMatchObject({ from: 'at 120000', to: 'at 180000', progress: 0 });
  expect(release.mock.calls.flat()).toEqual(['at 60000']);
  expect(request).toHaveBeenLastCalledWith(240_000);
});

it('holds still rather than overshoot when the next moment is late', () => {
  const { track } = setup();
  track.at(90_000, STEP);
  track.receive(60_000, 'a');
  track.receive(120_000, 'b');
  track.at(90_000, STEP);
  expect(track.at(200_000, STEP)).toMatchObject({ from: 'a', to: 'b', progress: 1 });
});

it('never piles up requests on a slow worker', () => {
  const { track, request } = setup();
  for (let t = 0; t < 100 * STEP; t += STEP) track.at(t, STEP);
  expect(request).toHaveBeenCalledTimes(3);
});

it('keeps drawing the old span through a change of speed', () => {
  const { track } = setup();
  track.at(90_000, STEP);
  for (const t of [60_000, 120_000, 180_000]) track.receive(t, String(t));
  track.at(90_000, STEP);
  expect(track.at(100_000, stepFor(600))).toMatchObject({ from: '60000', to: '120000' });
  track.receive(0, 'x');
  track.receive(600_000, 'y');
  expect(track.at(100_000, stepFor(600))).toMatchObject({ from: 'x', to: 'y', seconds: 600 });
});

it('releases everything when cleared', () => {
  const { track, release } = setup();
  track.receive(0, 'a');
  track.receive(0, 'b');
  track.clear();
  expect(release.mock.calls.flat()).toEqual(['a', 'b']);
  expect(track.at(0, STEP)).toBeNull();
});
