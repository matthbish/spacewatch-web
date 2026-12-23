import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allowMotion, needsTap, watchPose } from './orientation';
import { type Pose, azimuthOf } from './sky';

const send = (type: string, values: object) => window.dispatchEvent(Object.assign(new Event(type), values));
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('screen', { orientation: { angle: 0 } }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('follows Android’s angles from north', () => {
  const [onPose, onMissing] = [vi.fn<(p: Pose) => void>(), vi.fn()];
  const stop = watchPose(onPose, onMissing);
  send('deviceorientationabsolute', { alpha: 270, beta: 90, gamma: 0 });
  expect(azimuthOf(onPose.mock.calls[0][0].ahead)).toBeCloseTo(90);
  vi.advanceTimersByTime(10_000);
  expect(onMissing).not.toHaveBeenCalled();
  stop();
  send('deviceorientationabsolute', { alpha: 0, beta: 90, gamma: 0 });
  expect(onPose).toHaveBeenCalledTimes(1);
});

it('carries an iPhone’s compass heading over to when it is held up', () => {
  const onPose = vi.fn<(p: Pose) => void>();
  const stop = watchPose(onPose, () => {});
  send('deviceorientation', { alpha: 40, beta: 10, gamma: 0, webkitCompassHeading: 90 });
  send('deviceorientation', { alpha: 40, beta: 90, gamma: 0, webkitCompassHeading: 300 });
  expect(azimuthOf(onPose.mock.lastCall![0].ahead)).toBeCloseTo(90);
  stop();
});

it('reports a device with no compass, including ones that send empty or northless readings', () => {
  const [onPose, onMissing] = [vi.fn(), vi.fn()];
  const stop = watchPose(onPose, onMissing);
  send('deviceorientationabsolute', { alpha: null, beta: null, gamma: null });
  send('deviceorientation', { alpha: 10, beta: 10, gamma: 0 });
  vi.advanceTimersByTime(5_000);
  expect(onPose).not.toHaveBeenCalled();
  expect(onMissing).toHaveBeenCalledOnce();
  stop();
});

it('asks for permission only where the browser wants it', async () => {
  vi.stubGlobal('DeviceOrientationEvent', class {});
  expect(needsTap()).toBe(false);
  expect(await allowMotion()).toBe(true);
  vi.stubGlobal('DeviceOrientationEvent', class { static requestPermission = async () => 'denied'; });
  expect(needsTap()).toBe(true);
  expect(await allowMotion()).toBe(false);
});
