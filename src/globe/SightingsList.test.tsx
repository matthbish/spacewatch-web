import { act, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, getState, setState } from '../store';
import { Sightings as Controlled } from './SightingsList';
import type { Seen } from './sightings';

function Sightings(props: Omit<Parameters<typeof Controlled>[0], 'all' | 'onAll' | 'updated'> & { updated?: number }) {
  const [all, setAll] = useState(false);
  return <Controlled updated={NOW} {...props} all={all} onAll={setAll} />;
}

const DAY = 86_400_000;
const NOW = new Date('2026-12-24T17:00:00').getTime();
const seen = (name: string, minutes: number, over: { kind?: string; brilliant?: boolean; elevation?: number } = {}): Seen => ({
  target: { layer: 'bright', index: 0, name, kind: over.kind ?? 'Satellite', brilliant: over.brilliant ?? false },
  pass: { start: NOW + minutes * 60_000, end: NOW + (minutes + 5) * 60_000, bearing: 270, endBearing: 90, elevation: over.elevation ?? 75 },
});
const list = [
  seen('Gone', -10), seen('Overhead', -2), seen('Station', 30, { kind: 'Space station', brilliant: true, elevation: 25 }),
  seen('Stage', 40, { kind: 'Spent rocket stage' }), seen('Low', 50, { elevation: 25 }), seen('Next', 24 * 60),
];
const names = () => screen.getAllByRole('listitem').map((e) => e.querySelector('.globe-list__main')!.firstChild!.textContent);

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); setState({ settings: DEFAULT_SETTINGS, clouds: null, place: null, cloudsFailedAt: null }); });

it('lists the easy ones soonest first, and the rest when asked', () => {
  const onChoose = vi.fn();
  render(<Sightings seen={list} searching={false} now={NOW} placeName="Winterville, NC" onChoose={onChoose} />);
  expect(names()).toEqual(['Overhead', 'Station', 'Next']);
  expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Today', 'Tomorrow']);
  expect(screen.getByRole('button', { name: /Station/ }).textContent).toMatch(/5:30\sPMStationLook west · about a quarter of the way up the sky/);
  expect(screen.getByRole('button', { name: /Overhead/ }).textContent).toMatch(/^Now/);
  fireEvent.click(screen.getByRole('switch', { name: /Harder to spot/ }));
  expect(names()).toEqual(['Overhead', 'Station', 'Stage', 'Low', 'Next']);
  fireEvent.click(screen.getByRole('button', { name: /Stage/ }));
  expect(onChoose).toHaveBeenCalledWith(list[3]);
});

it('says when it is still looking, and when there is nothing', () => {
  const { rerender } = render(<Sightings seen={[]} searching now={NOW} placeName="Paris" onChoose={() => {}} />);
  expect(screen.getByRole('status').textContent).toMatch(/two weeks/);
  rerender(<Sightings seen={[]} searching={false} now={NOW} placeName="Paris" onChoose={() => {}} />);
  expect(screen.getByText(/Nothing in the next two weeks/)).toBeTruthy();
});

it('says once that old orbits make the times uncertain', () => {
  const props = { seen: list, searching: false, now: NOW, placeName: 'Paris', onChoose: () => {} };
  const { rerender } = render(<Sightings {...props} updated={NOW - 2.9 * DAY} />);
  expect(screen.queryByText(/Orbits are from/)).toBeNull();
  expect(screen.getByText(/more than a week out can shift/)).toBeTruthy();
  rerender(<Sightings {...props} updated={NOW - 3.1 * DAY} />);
  expect(screen.getByText('Orbits are from Dec 21, so times can be off by a few minutes.')).toBeTruthy();
  expect(screen.queryByText(/more than a week out can shift/)).toBeNull();
  rerender(<Sightings {...props} seen={[]} updated={NOW - 3.1 * DAY} />);
  expect(screen.getByText('Nothing in the next two weeks.')).toBeTruthy();
});

it('offers a cloud forecast once, then says how cloudy each one should be', async () => {
  vi.useFakeTimers({ now: NOW });
  const start = Math.floor(NOW / 3_600_000) * 3600;
  const fetched = vi.fn(async () => ({ ok: true, json: async () => ({ hourly: {
    time: Array.from({ length: 56 }, (_, i) => start + i * 3600), cloud_cover: Array.from({ length: 56 }, (_, i) => (i < 5 ? 0 : 50)) } }) }));
  vi.stubGlobal('fetch', fetched);
  setState({ place: { name: 'Winterville, NC', lat: 35.53, lon: -77.4 } });
  const far = seen('Far', 3 * 24 * 60);
  render(<Sightings seen={[...list, far]} searching={false} now={NOW} placeName="Winterville, NC" onChoose={() => {}} />);
  expect(screen.getByText(/Clouds aren't considered/).textContent).toMatch(/sends your rough location to Open-Meteo/);
  expect(fetched).not.toHaveBeenCalled();
  const order = names();
  fireEvent.click(screen.getByRole('button', { name: 'Add a cloud forecast' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  expect(getState().settings.cloudForecast).toBe(true);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Clouds aren't considered/)).toBeNull();
  expect(document.activeElement).toBe(screen.getByTestId('cloud-note'));
  expect(names()).toEqual(order);
  expect(screen.getAllByRole('listitem').map((e) => e.querySelector('.sightings__sky-word')?.textContent)).toEqual(['Clear', 'Clear', 'Partly cloudy', undefined]);
});
