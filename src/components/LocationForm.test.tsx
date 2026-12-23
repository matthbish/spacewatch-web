import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getState, reloadFromStorage, setPlace } from '../store';
import { LocationForm } from './LocationForm';

const result = { name: 'Winterville', latitude: 35.52905, longitude: -77.40108, country: 'United States', country_code: 'US', admin1: 'North Carolina' };
const respond = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

const field = () => screen.getByLabelText<HTMLInputElement>(/City, ZIP code/);

function search(text: string) {
  fireEvent.input(screen.getByLabelText(/City, ZIP code/), { target: { value: text } });
  fireEvent.submit(screen.getByTestId('location-form'));
}

beforeEach(() => reloadFromStorage());
afterEach(() => vi.unstubAllGlobals());

it('looks a place up only on submit, then saves it rounded', async () => {
  respond({ results: [result] });
  render(<LocationForm />);
  fireEvent.input(screen.getByLabelText(/City, ZIP code/), { target: { value: 'Winterville NC' } });
  expect(fetch).not.toHaveBeenCalled();
  search('Winterville NC');
  await waitFor(() => expect(getState().place).toEqual({ name: 'Winterville, NC', lat: 35.53, lon: -77.4 }));
  expect(vi.mocked(fetch).mock.calls[0][0]).toMatch(/open-meteo.*name=Winterville$/);
});

it.each([
  ['no match', [], 200, /Couldn't find that place/],
  ['a server error', {}, 503, /Couldn't look that up/],
])('explains %s and keeps the old place', async (_, body, status, message) => {
  respond(body, status);
  render(<LocationForm />);
  search('zzz');
  expect((await screen.findByRole('alert')).textContent).toMatch(message);
  expect(getState().place).toBeNull();
});

it('uses the device location without sending it anywhere', async () => {
  respond([]);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
    geolocation: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 28.5383, longitude: -81.3792 } } as GeolocationPosition) },
  }));
  render(<LocationForm />);
  fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(getState().place).toEqual({ name: 'your location', lat: 28.54, lon: -81.38 }));
  await waitFor(() => expect(field().value).toBe('Current location'));
  fireEvent.submit(screen.getByTestId('location-form'));
  expect(fetch).not.toHaveBeenCalled();
});

it('tells its container once a place is saved', async () => {
  respond({ results: [result] });
  const onSaved = vi.fn();
  render(<LocationForm autoFocus onSaved={onSaved} />);
  expect(document.activeElement).toBe(screen.getByLabelText(/City, ZIP code/));
  search('28590');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
});

it('shows the matched place in the field, starts from the saved one, and clears on Remove', async () => {
  respond({ results: [result] });
  setPlace({ name: 'Orlando, FL', lat: 28.54, lon: -81.38 });
  render(<LocationForm />);
  expect(field().value).toBe('Orlando, FL');
  search('28590');
  await waitFor(() => expect(field().value).toBe('Winterville, NC'));
  fireEvent.click(screen.getByRole('button', { name: 'Remove Winterville, NC' }));
  expect(field().value).toBe('');
  expect(getState().place).toBeNull();
});
