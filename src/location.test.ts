import { afterEach, describe, expect, it, vi } from 'vitest';
import { findPlace, parseCity } from './location';

const us = (admin1: string, latitude: number, longitude: number) => ({ name: 'Winterville', latitude, longitude, country: 'United States', country_code: 'US', admin1 });
const WINTERVILLES = [us('Georgia', 33.967, -83.278), us('North Carolina', 35.529, -77.401)];
const ADDRESS = [{ lat: '28.5383', lon: '-81.3792', address: { city: 'Orlando', 'ISO3166-2-lvl4': 'US-FL' } }];

function serve(cities: unknown, addresses: unknown) {
  const fn = vi.fn(async (url: string) => {
    const body = url.includes('open-meteo') ? cities : addresses;
    return body === null ? new Response('', { status: 503 }) : new Response(JSON.stringify(body));
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());

describe('parseCity', () => {
  it.each([
    ['Orlando, FL', 'Orlando', 'FL'], ['orlando fl', 'orlando', 'fl'], ['Orlando, FL 32801', 'Orlando', 'FL'],
    ['28590', '28590', 'US'], ['28590-1234', '28590', 'US'], ['Paris, France', 'Paris', 'France'], ['Cape Canaveral', 'Cape Canaveral', null],
  ])('%s', (query, name, region) => expect(parseCity(query)).toEqual({ name, region }));
  it('leaves street addresses to the address search', () => {
    expect(parseCity('123 Main St, Orlando, FL')).toBeNull();
    expect(parseCity('Main St, Orlando, FL')).toBeNull();
  });
});

describe('findPlace', () => {
  it('picks the town in the right state', async () => {
    const fetch = serve({ results: WINTERVILLES }, []);
    expect(await findPlace('winterville nc')).toEqual({ name: 'Winterville, NC', lat: 35.53, lon: -77.4 });
    expect(await findPlace('Winterville, Georgia')).toMatchObject({ name: 'Winterville, GA' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('reads a two-letter code as a state before a country', async () => {
    serve({ results: [{ name: 'X', latitude: 1, longitude: 1, country: 'Gabon', country_code: 'GA' }] }, []);
    await expect(findPlace('X, GA')).rejects.toThrow(/Couldn't find/);
  });
  it('falls back to the address search when there is no such town, or the first service is down', async () => {
    serve({}, ADDRESS);
    expect(await findPlace('Kennedy Visitor Complex')).toEqual({ name: 'Orlando, FL', lat: 28.54, lon: -81.38 });
    serve(null, ADDRESS);
    expect(await findPlace('Orlando, FL')).toMatchObject({ name: 'Orlando, FL' });
  });
  it('tells "not found" from "could not look"', async () => {
    serve({}, []);
    await expect(findPlace('zzz')).rejects.toThrow(/Couldn't find/);
    serve(null, null);
    await expect(findPlace('zzz')).rejects.toThrow(/Couldn't look that up/);
  });
});
