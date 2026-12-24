import { fireEvent, render, screen } from '@testing-library/preact';
import { expect, it, vi } from 'vitest';
import { HOUR, launch } from '../test-fixtures';
import { LaunchCard } from './LaunchCard';

it('leads with rocket, then provider, then mission, and links to the detail page', () => {
  render(<LaunchCard launch={launch()} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.getByRole('heading').textContent).toBe('Falcon 9 Block 5');
  expect(screen.getByText('SpaceX')).toBeTruthy();
  expect(screen.getByText('Starlink Group 10-1')).toBeTruthy();
  expect(screen.getByText('Cape Canaveral SFS, FL, USA')).toBeTruthy();
  expect(screen.getByText('Go')).toBeTruthy();
  expect(screen.getByRole('link').getAttribute('href')).toBe('#/launch/l1');
});

it('falls back to the mission name when the rocket is unknown', () => {
  render(<LaunchCard launch={launch({ rocketName: null })} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.getByRole('heading').textContent).toBe('Starlink Group 10-1');
});

it('marks launches within 24 hours as soon, and past launches as past', () => {
  const now = Date.now();
  const { rerender } = render(<LaunchCard launch={launch({ net: now + 2 * HOUR })} now={now} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.getByTestId('launch-card').className).toContain('is-soon');
  rerender(<LaunchCard launch={launch({ net: now - HOUR, status: 'SUCCESS' })} now={now} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.getByTestId('launch-card').className).toContain('is-past');
  expect(screen.getByTestId('countdown').textContent).toBe('Launched');
});

it('says how old the date is instead of counting down, for a launch the app no longer follows', () => {
  const note = { isListed: false, label: 'Not listed as of Dec 24', date: 'Was Dec 28', heading: '', detail: '' };
  const card = (over = {}) => <LaunchCard launch={launch({ net: Date.now() + 2 * HOUR })} note={{ ...note, ...over }} isFavorite onToggleFavorite={() => {}} />;
  const { rerender } = render(card());
  expect(screen.getByText('Not listed as of Dec 24')).toBeTruthy();
  expect(screen.getByText('Was Dec 28')).toBeTruthy();
  expect(screen.queryByTestId('countdown')).toBeNull();
  expect(screen.queryByText('Go')).toBeNull();
  expect(screen.getByTestId('launch-card').className).toBe('launch-card');
  rerender(card({ isListed: true, date: null }));
  expect(screen.getByText('Go')).toBeTruthy();
  expect(document.querySelector('time')).toBeNull();
});

it('toggles favorite from the card', () => {
  const onToggle = vi.fn();
  render(<LaunchCard launch={launch()} isFavorite={false} onToggleFavorite={onToggle} />);
  fireEvent.click(screen.getByRole('button', { name: /Favorite/ }));
  expect(onToggle).toHaveBeenCalled();
});

it('says where to look for a jellyfish, until the launch is over', () => {
  const net = Date.now() + HOUR;
  const sighting = { chance: 'LIKELY' as const, start: net + 150_000, end: net + 400_000, visibleMs: 250_000, bearing: 90, endBearing: 120, elevation: 30, distanceKm: 80 };
  const { rerender } = render(<LaunchCard launch={launch({ net })} sighting={sighting} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.getByTestId('jellyfish-line').textContent).toMatch(/^Likely jellyfish · look east around/);
  rerender(<LaunchCard launch={launch({ net })} now={net + 60_000} sighting={sighting} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.getByTestId('jellyfish-line')).toBeTruthy();
  expect(screen.getByTestId('launch-card').className).not.toContain('is-past');
  rerender(<LaunchCard launch={launch({ net, status: 'SUCCESS' })} sighting={sighting} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.queryByTestId('jellyfish-line')).toBeNull();
});

it('leads with the date, not a countdown, when no time is set', () => {
  const net = Date.parse('2099-01-31T00:00:00Z');
  render(<LaunchCard launch={launch({ net, netPrecision: 'M', netIsPrecise: false })} isFavorite={false} onToggleFavorite={() => {}} />);
  expect(screen.queryByTestId('countdown')).toBeNull();
  expect(screen.getByText('January 2099').className).toBe('date-only');
});

it('adds the clouds forecast to where to look, when there is one', () => {
  const now = Date.now();
  const sighting = { chance: 'LIKELY' as const, start: now + HOUR, end: now + 2 * HOUR, visibleMs: 60_000, bearing: 45, endBearing: 90, elevation: 20, distanceKm: 100 };
  const card = (sky?: string | null) => <LaunchCard launch={launch({ net: now + HOUR })} now={now} sighting={sighting} sky={sky} isFavorite={false} onToggleFavorite={() => {}} />;
  const { rerender } = render(card('Mostly cloudy'));
  expect(screen.getByTestId('jellyfish-line').textContent).toMatch(/around \d+:\d\d\s[AP]M · mostly cloudy$/);
  rerender(card(null));
  expect(screen.getByTestId('jellyfish-line').textContent).toMatch(/[AP]M$/);
});
