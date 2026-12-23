/**
 * Single source of truth for how long cached launch data is considered fresh.
 * Change this one value to adjust API usage; nothing else hard-codes a TTL.
 */
export const CACHE_TTL_HOURS = 24;

/**
 * The shorter TTL once a launch is under a day out: that's when times slip by minutes or hours, and
 * a jellyfish depends on them. Still a fraction of the API's 15 anonymous requests an hour.
 */
export const NEAR_LAUNCH_TTL_HOURS = 3;

/** How long automatic refreshes hold off after a server error, so a rate limit isn't made worse. */
export const RETRY_AFTER_FAILURE_MINUTES = 10;

/**
 * How long a launch stays cached after it drops out of the API's "upcoming" response, so
 * recently-launched entries survive for the "recent launches" toggle. Comfortably wider than
 * that feature's own 72h grace period so an infrequent refresh cadence doesn't race it away.
 */
export const LAUNCH_HISTORY_RETENTION_HOURS = 24 * 7;

export const API_URL = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=30&mode=detailed';

/** Open-Meteo's place search: cities and postal codes, with room for far more use than this gets. */
export const PLACE_SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search?count=20&language=en&format=json&name=';

/**
 * OpenStreetMap's geocoder, for the street addresses the search above can't resolve. Its policy rules out search-as-you-type and more than one request a
 * second, so it's only called when someone submits the location form
 * and the first search found nothing.
 */
export const GEOCODE_URL = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&q=';

/**
 * Satellite orbits for the globe, refreshed twice a day by .github/workflows/orbits.yml. They live
 * on their own branch because CelesTrak limits how often each address may download them.
 */
export const ORBIT_DATA_URL = 'https://raw.githubusercontent.com/matthbish/spacewatch-web/orbit-data/';

/**
 * The Support page's donation options, in display order. Provider-agnostic: each is just a label,
 * a one-line hint to help people pick, and a URL (Stripe payment links, PayPal.me … work too).
 */
export const SUPPORT_OPTIONS: { label: string; hint: string; url: string }[] = [
  { label: 'Sponsor on GitHub', hint: 'Monthly or one-time, with a GitHub account', url: 'https://github.com/sponsors/matthbish?frequency=recurring' },
  { label: 'Tip on Ko-fi', hint: 'One-time or monthly, by card or PayPal — no account needed', url: 'https://ko-fi.com/matthewbishop' },
];

export const REPO_URL = 'https://github.com/matthbish/spacewatch-web';

export const APP_VERSION: string = __APP_VERSION__;
