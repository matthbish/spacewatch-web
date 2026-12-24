import { fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { FirstLoad } from './FirstLoad';

afterEach(() => vi.unstubAllGlobals());

it('holds the place of launches still loading', () => {
  render(<FirstLoad state="loading" />);
  expect(screen.getAllByTestId('skeleton-item').length).toBeGreaterThan(0);
});

it('says loading failed, and tries again when asked', () => {
  const fetch = vi.fn(async () => new Response('{"results":[]}'));
  vi.stubGlobal('fetch', fetch);
  render(<FirstLoad state="failed" />);
  expect(screen.getByRole('heading', { name: "Couldn't load launches" })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(fetch).toHaveBeenCalledOnce();
});
