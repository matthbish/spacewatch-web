import { GEOCODE_URL, PLACE_SEARCH_URL } from './config';
import { DEVICE_PLACE_NAME, type Place } from './jellyfish';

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

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

interface CityResult { name: string; latitude: number; longitude: number; country?: string; country_code?: string; admin1?: string }

const STATES: Record<string, string> = Object.fromEntries((
  'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,'
  + 'FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,'
  + 'MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,'
  + 'NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,'
  + 'OR Oregon,PA Pennsylvania,PR Puerto Rico,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,'
  + 'UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'
).split(',').map((s) => [s.slice(0, 2), s.slice(3)]));

/** "Orlando, FL" / "orlando fl" / "Paris, France" / "28590"; null for anything shaped like an address. */
export function parseCity(query: string): { name: string; region: string | null } | null {
  const text = query.trim().replace(/\s+/g, ' ');
  if (/^\d{5}(-\d{4})?$/.test(text)) return { name: text.slice(0, 5), region: 'US' };
  if (/^\d/.test(text)) return null;
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 2) return { name: parts[0], region: parts[1].replace(/ \d{5}(-\d{4})?$/, '') };
  if (parts.length !== 1) return null;
  const tail = /^(.+) ([a-z]{2})$/i.exec(parts[0]);
  return tail && STATES[tail[2].toUpperCase()] ? { name: tail[1], region: tail[2] } : { name: parts[0], region: null };
}

function inRegion(r: CityResult, region: string): boolean {
  const wanted = region.toLowerCase();
  if (r.country_code === 'US' && r.admin1 === STATES[region.toUpperCase()]) return true;
  // "GA" means Georgia, not Gabon: a US state code never falls through to a country code.
  if (STATES[region.toUpperCase()]) return false;
  const alias = r.country_code === 'US' ? 'usa' : r.country_code === 'GB' ? 'uk' : undefined;
  return [r.admin1, r.country, r.country_code, alias].some((v) => v?.toLowerCase() === wanted);
}

async function findCity(query: string): Promise<Place | null> {
  const city = parseCity(query);
  if (!city) return null;
  const body = (await getJson(PLACE_SEARCH_URL + encodeURIComponent(city.name))) as { results?: CityResult[] };
  const best = body.results?.find((r) => !city.region || inRegion(r, city.region));
  if (!best) return null;
  const state = best.country_code === 'US' && Object.keys(STATES).find((code) => STATES[code] === best.admin1);
  return {
    name: [best.name, state || best.country].filter(Boolean).join(', '),
    lat: round(best.latitude), lon: round(best.longitude),
  };
}

async function findAddress(query: string): Promise<Place | null> {
  const [best] = (await getJson(GEOCODE_URL + encodeURIComponent(query))) as GeocodeResult[];
  const lat = parseFloat(best?.lat ?? '');
  const lon = parseFloat(best?.lon ?? '');
  return Number.isFinite(lat) && Number.isFinite(lon) ? { name: placeName(best, query), lat: round(lat), lon: round(lon) } : null;
}

export async function findPlace(query: string): Promise<Place> {
  let failed = false;
  for (const search of [findCity, findAddress]) {
    try {
      const place = await search(query);
      if (place) return place;
    } catch {
      failed = true;
    }
  }
  throw new LocationError(failed
    ? "Couldn't look that up. Try just a city and state, or a ZIP code."
    : "Couldn't find that place. Try a city and state, or a ZIP code.");
}

export function currentPlace(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new LocationError("This browser can't share your location. Type a place instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ name: DEVICE_PLACE_NAME, lat: round(coords.latitude), lon: round(coords.longitude) }),
      (e) => reject(new LocationError(e.code === 1
        ? 'Location access is blocked for this site. Type a place instead.'
        : "Couldn't get your location. Type a place instead.")),
      { timeout: 12_000, maximumAge: 600_000 },
    );
  });
}
