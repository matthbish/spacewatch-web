import { render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { launch } from '../test-fixtures';
import { JellyfishOutlook } from './JellyfishOutlook';

const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };

it('links to the location setting when none is saved', () => {
  render(<JellyfishOutlook launch={launch()} place={null} />);
  expect(screen.getByRole('link').getAttribute('href')).toBe('#/settings/location');
});

it('says when and where to look, and offers a calendar reminder', () => {
  render(<JellyfishOutlook launch={launch({ net: Date.parse('2022-05-06T09:42:00Z') })} place={orlando} />);
  const text = screen.getByTestId('jellyfish-outlook').textContent;
  expect(text).toMatch(/jellyfish from Orlando, FL/);
  expect(text).toMatch(/Look \w+ around \d+:\d\d/);
  expect(screen.getByRole('button', { name: 'Add to calendar' })).toBeTruthy();
});

it('gives the reason when it will not be one', () => {
  render(<JellyfishOutlook launch={launch({ net: Date.parse('2022-05-06T17:00:00Z') })} place={orlando} />);
  expect(screen.getByTestId('jellyfish-outlook').textContent).toMatch(/No jellyfish expected.*too bright/);
  expect(screen.queryByRole('button')).toBeNull();
});
