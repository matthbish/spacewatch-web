import { render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { sightingFor } from '../jellyfish';
import { launch } from '../test-fixtures';
import { JellyfishOutlook } from './JellyfishOutlook';

it('says when and where to look, and offers a calendar reminder', () => {
  const place = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
  const l = launch({ net: Date.parse('2022-05-06T09:42:00Z') });
  render(<JellyfishOutlook launch={l} place={place} sighting={sightingFor(l, place)!} />);
  const text = screen.getByTestId('jellyfish-outlook').textContent;
  expect(text).toMatch(/jellyfish from Orlando, FL/);
  expect(text).toMatch(/Look \w+ around \d+:\d\d/);
  expect(screen.getByRole('button', { name: 'Add to calendar' })).toBeTruthy();
});
