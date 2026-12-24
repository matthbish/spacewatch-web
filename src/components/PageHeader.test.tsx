import { fireEvent, render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { PageHeader } from './PageHeader';

it('renders the page title as the h1 with optional actions', () => {
  render(<PageHeader title="Favorites"><button>Act</button></PageHeader>);
  expect(screen.getByRole('heading', { level: 1, name: 'Favorites' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Act' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
});

it('goes home from a deep link with nowhere to go back to', () => {
  render(<PageHeader title="Detail" back />);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(location.hash).toBe('#/');
});

it('shows a progress line while busy', () => {
  const { rerender } = render(<PageHeader title="SpaceWatch" />);
  expect(screen.queryByRole('progressbar')).toBeNull();
  rerender(<PageHeader title="SpaceWatch" busy />);
  expect(screen.getByRole('progressbar', { name: 'Refreshing launch data' })).toBeTruthy();
  rerender(<PageHeader title="Globe" busy busyLabel="Loading the globe" />);
  expect(screen.getByRole('progressbar', { name: 'Loading the globe' })).toBeTruthy();
});

it('keeps the browser tab named after the page, even as the name arrives late', () => {
  const { rerender, unmount } = render(<PageHeader title="Loading…" back />);
  rerender(<PageHeader title="Crew-13" back />);
  expect(document.title).toBe('Crew-13 · SpaceWatch');
  unmount();
  expect(document.title).toBe('SpaceWatch — upcoming rocket launches');
});
