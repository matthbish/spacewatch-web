import { fireEvent, render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { getState } from '../store';
import { launch } from '../test-fixtures';
import { JellyfishCandidates } from './JellyfishCandidates';

const now = Date.parse('2022-05-06T00:00:00Z');
const twilight = launch({ net: Date.parse('2022-05-06T09:42:00Z') });
const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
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
