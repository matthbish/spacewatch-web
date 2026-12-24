import { fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, getState, setState } from '../store';
import { launch } from '../test-fixtures';
import { JellyfishCandidates } from './JellyfishCandidates';

const now = Date.parse('2022-05-06T00:00:00Z');
const twilight = launch({ net: Date.parse('2022-05-06T09:42:00Z') });
const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
/** Turned on, with the same clouds at every hour. */
const cloudy = (cover: number, at: number) => ({
  settings: { ...DEFAULT_SETTINGS, cloudForecast: true },
  clouds: { lat: 28.5, lon: -81.4, fetchedAt: at, start: at, cover: Array.from({ length: 56 }, () => cover) },
});
afterEach(() => { vi.useRealTimers(); setState({ settings: DEFAULT_SETTINGS, clouds: null, place: null }); });
const show = (patch: object) => render(<JellyfishCandidates state={{ ...getState(), ...patch }} now={now} />);

it('asks for a location first', () => {
  show({ launches: [twilight], place: null });
  expect(screen.queryByTestId('location-form')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Set location' }));
  expect(screen.getByTestId('location-form')).toBeTruthy();
  expect(screen.queryByTestId('launch-card')).toBeNull();
});

it('lists candidates with where to look, without them being favorited', () => {
  show({ launches: [twilight], place: orlando });
  expect(screen.getAllByTestId('launch-card')).toHaveLength(1);
  expect(screen.getByTestId('jellyfish-line').textContent).toMatch(/jellyfish · look \w+ around \d+:\d\d/);
  expect(screen.getByRole('button', { name: 'Change location from Orlando, FL' })).toBeTruthy();
});

it('says why there are none, using the location', () => {
  show({ launches: [twilight], place: { name: 'London, United Kingdom', lat: 51.51, lon: -0.13 } });
  expect(screen.queryByTestId('launch-card')).toBeNull();
  expect(screen.getByTestId('jellyfish-summary').textContent).toMatch(/too far from London, United Kingdom/);
});

it('says how cloudy it should be on each card, and whose forecast that is, without leaving any out', () => {
  vi.useFakeTimers({ now });
  setState({ place: orlando, ...cloudy(95, now) });
  show({ launches: [twilight] });
  expect(screen.getByTestId('jellyfish-line').textContent).toMatch(/· cloudy$/);
  expect(screen.getByTestId('cloud-note').textContent).toMatch(/^2-day cloud forecast by Open-Meteo/);
});

it('says nothing about clouds with no candidate close enough to forecast', () => {
  vi.useFakeTimers({ now });
  setState({ place: orlando, ...cloudy(95, now) });
  show({ launches: [launch({ net: twilight.net + 3 * 86_400_000 })] });
  expect(screen.getByTestId('jellyfish-line').textContent).not.toMatch(/cloudy/);
  expect(screen.queryByTestId('cloud-note')).toBeNull();
});
