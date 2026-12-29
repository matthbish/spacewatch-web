import { render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { CouldNotLoad } from './CouldNotLoad';

it('names what is missing and offers a reload', () => {
  render(<CouldNotLoad title="Globe" />);
  expect(screen.getByRole('heading', { name: "Couldn't load the globe" })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
});
