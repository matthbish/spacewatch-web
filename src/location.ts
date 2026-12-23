import { GEOCODE_URL } from './config';
import type { Place } from './jellyfish';

/** About a kilometer: far finer than the forecast needs, too coarse to be a home address. */
const round = (degrees: number) => Math.round(degrees * 100) / 100;

export class LocationError extends Error {}

interface GeocodeResult { lat?: string; lon?: string; name?: string; display_name?: string; address?: Record<string, string> }

function placeName(r: GeocodeResult, query: string): string {
  const a = r.address ?? {};
  const town = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality ?? a.suburb ?? a.county ?? r.name;
  const state = a['ISO3166-2-lvl4']?.startsWith('US-') ? a['ISO3166-2-lvl4'].slice(3) : null;
  const region = state ?? a.country;
  return [town, region].filter((v, i, all) => v && all.indexOf(v) === i).join(', ') || query;
}

export async function findPlace(query: string): Promise<Place> {
  let results: GeocodeResult[];
  try {
    const response = await fetch(GEOCODE_URL + encodeURIComponent(query), { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(String(response.status));
    results = (await response.json()) as GeocodeResult[];
  } catch {
    throw new LocationError("Couldn't look that up. Check your connection and try again.");
  }
  const best = Array.isArray(results) ? results[0] : undefined;
  const lat = parseFloat(best?.lat ?? '');
  const lon = parseFloat(best?.lon ?? '');
  if (!best || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new LocationError("Couldn't find that place. Try a city and state, or a ZIP code.");
  }
  return { name: placeName(best, query), lat: round(lat), lon: round(lon) };
}

export function currentPlace(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new LocationError("This browser can't share your location. Type a place instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ name: 'your location', lat: round(coords.latitude), lon: round(coords.longitude) }),
      (e) => reject(new LocationError(e.code === 1
        ? 'Location access is blocked for this site. Type a place instead.'
        : "Couldn't get your location. Type a place instead.")),
      { timeout: 12_000, maximumAge: 600_000 },
    );
  });
}
