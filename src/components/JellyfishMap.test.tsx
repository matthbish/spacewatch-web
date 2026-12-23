import { render, screen, waitFor } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { launch } from '../test-fixtures';
import { JellyfishMap } from './JellyfishMap';

const dawn = launch({ net: Date.parse('2022-05-06T09:42:00Z'), missionType: 'Resupply' });

it('draws the path, the viewing area, and the viewer, then fills in the coastlines', async () => {
  const { container } = render(<JellyfishMap launch={dawn} place={{ name: 'Orlando, FL', lat: 28.54, lon: -81.38 }} />);
  expect(screen.getByText('Launch')).toBeTruthy();
  expect(screen.getByText('Orlando, FL')).toBeTruthy();
  expect(container.querySelectorAll('.map__path')).toHaveLength(1);
  await waitFor(() => expect(container.querySelector('.map__land')!.getAttribute('d')).toMatch(/^M/));
});

it('leaves out a viewer who is nowhere near', () => {
  render(<JellyfishMap launch={dawn} place={{ name: 'London', lat: 51.5, lon: -0.1 }} />);
  expect(screen.queryByText('London')).toBeNull();
});

it('is absent when nobody could see one', () => {
  render(<JellyfishMap launch={launch({ net: Date.parse('2026-06-04T17:00:00Z') })} place={null} />);
  expect(screen.queryByTestId('jellyfish-map')).toBeNull();
});

it('keeps the two labels apart when the viewer is close to the pad', () => {
  const l = launch({ net: Date.parse('2026-12-28T01:48:00Z'), padLat: 34.632, padLon: -120.611 });
  render(<JellyfishMap launch={l} place={{ name: 'Los Angeles, CA', lat: 34.05, lon: -118.24 }} />);
  expect(screen.getByText('Launch').parentElement!.className).toContain('is-flipped');
  expect(screen.getByText('Los Angeles, CA').parentElement!.className).not.toContain('is-flipped');
});
