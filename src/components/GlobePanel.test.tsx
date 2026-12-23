import { fireEvent, render, screen } from '@testing-library/preact';
import { expect, it, vi } from 'vitest';
import { GlobePanel } from './GlobePanel';

it('puts the cursor in a search box when it has one', () => {
  render(<GlobePanel title="Search" onClose={() => {}}><input type="search" aria-label="Name" /></GlobePanel>);
  expect(document.activeElement).toBe(screen.getByRole('searchbox'));
});

it('is a labeled region that takes focus and closes by button or Escape', () => {
  const onClose = vi.fn();
  render(<GlobePanel title="Hubble" subtitle="Satellite" onClose={onClose}>facts</GlobePanel>);
  expect(screen.getByRole('region', { name: 'Hubble' }).textContent).toContain('facts');
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Hubble' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(screen.getByRole('region'), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(2);
});
