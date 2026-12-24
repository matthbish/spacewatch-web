import { render, screen } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { sightingFor } from '../jellyfish';
import { DEFAULT_SETTINGS, setState } from '../store';
import { launch } from '../test-fixtures';
import { JellyfishOutlook } from './JellyfishOutlook';

afterEach(() => { vi.useRealTimers(); setState({ settings: DEFAULT_SETTINGS, clouds: null, place: null }); });

it('says when and where to look, and explains the term', () => {
  const place = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
  const l = launch({ net: Date.parse('2022-05-06T09:42:00Z') });
  render(<JellyfishOutlook place={place} sighting={sightingFor(l, place)!} />);
  const text = screen.getByTestId('jellyfish-outlook').textContent;
  expect(text).toMatch(/jellyfish from Orlando, FL/);
  expect(text).toMatch(/Look \w+ around \d+:\d\d/);
  expect(screen.getByRole('button', { name: 'What is a jellyfish?' })).toBeTruthy();
});

it('adds the clouds for the time to look, only when turned on', () => {
  const place = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
  const net = Date.parse('2022-05-06T09:42:00Z');
  const start = net - 2 * 3_600_000;
  vi.useFakeTimers({ now: start });
  const l = launch({ net });
  // Cloudy at liftoff's hour and overcast later; clear only before.
  const clouds = { lat: 28.5, lon: -81.4, fetchedAt: start, start: start - 42 * 60_000, cover: [0, 0, 100, 100, 0] };
  setState({ place, clouds, settings: DEFAULT_SETTINGS });
  const { unmount } = render(<JellyfishOutlook place={place} sighting={sightingFor(l, place)!} />);
  expect(screen.queryByTestId('cloud-note')).toBeNull();
  unmount();
  setState({ clouds, settings: { ...DEFAULT_SETTINGS, cloudForecast: true } });
  render(<JellyfishOutlook place={place} sighting={sightingFor(l, place)!} />);
  expect(screen.getByTestId('cloud-note').textContent).toBe('Cloud forecast: cloudy (Open-Meteo)');
});
