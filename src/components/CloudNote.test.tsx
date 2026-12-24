import { render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import type { Clouds } from '../useClouds';
import { CloudNote } from './CloudNote';

const clouds: Clouds = { on: true, forecast: null, from: null, unavailable: false };
const note = () => screen.queryByTestId('cloud-note')?.textContent;

it('credits Open-Meteo for a list and for one moment', () => {
  const { rerender } = render(<CloudNote clouds={clouds} />);
  expect(note()).toBe('2-day cloud forecast by Open-Meteo.');
  expect(screen.getByRole('link', { name: 'Open-Meteo' }).getAttribute('href')).toBe('https://open-meteo.com/');
  rerender(<CloudNote clouds={clouds} sky="Partly cloudy" />);
  expect(note()).toBe('Cloud forecast: partly cloudy (Open-Meteo)');
  expect(screen.getByRole('link', { name: 'Open-Meteo' })).toBeTruthy();
});

it('says how old it is once that matters', () => {
  const old = { ...clouds, from: new Date('2026-12-24T16:10:00').getTime() };
  const { rerender } = render(<CloudNote clouds={old} />);
  expect(note()).toMatch(/^2-day cloud forecast by Open-Meteo as of 4:10\sPM\.$/);
  rerender(<CloudNote clouds={old} sky="Clear" />);
  expect(note()).toMatch(/^Cloud forecast: clear \(Open-Meteo as of 4:10\sPM\)$/);
});

it('has a quiet word when there is none to be had, and nothing when off or too far ahead', () => {
  const { rerender } = render(<CloudNote clouds={{ ...clouds, unavailable: true }} sky={null} />);
  expect(note()).toBe("The cloud forecast isn't available right now.");
  rerender(<CloudNote clouds={clouds} sky={null} />);
  expect(note()).toBeUndefined();
  rerender(<CloudNote clouds={{ ...clouds, on: false }} />);
  expect(note()).toBeUndefined();
});
