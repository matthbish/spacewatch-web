import { fireEvent, render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { JellyfishInfo } from './JellyfishInfo';

it('opens an explanation and closes it again', () => {
  render(<JellyfishInfo />);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'What is a jellyfish?' }));
  expect(screen.getByRole('dialog', { name: "What's a space jellyfish?" })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
