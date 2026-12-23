import { fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { expect, it, vi } from 'vitest';
import { Sightings as Controlled } from './Sightings';
import type { Seen } from './sightings';

function Sightings(props: Omit<Parameters<typeof Controlled>[0], 'all' | 'onAll'>) {
  const [all, setAll] = useState(false);
  return <Controlled {...props} all={all} onAll={setAll} />;
}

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
