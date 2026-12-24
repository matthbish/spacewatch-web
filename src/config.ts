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

/**
 * How long after liftoff to keep a close eye on a launch, when a scrub or its outcome is likely to be
 * posted. Later than that, the published results below usually say how it ended.
 */
export const WATCH_AFTER_LAUNCH_HOURS = 3;

/** How long automatic refreshes hold off after a server error, so a rate limit isn't made worse. */
export const RETRY_AFTER_FAILURE_MINUTES = 10;

/**
 * How long a launch stays cached after it drops out of the API's "upcoming" response, so
 * recently-launched entries survive for the "recent launches" toggle. Comfortably wider than
 * that feature's own 72h grace period so an infrequent refresh cadence doesn't race it away.
 */
export const LAUNCH_HISTORY_RETENTION_HOURS = 24 * 7;

export const API_URL = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=30&mode=detailed';

/**
 * How recent launches ended, published every couple of hours by .github/workflows/launches.yml.
 * Launch Library's upcoming list drops a launch about a day after it flies, often before it has a
 * result, and asking for that directly would cost every device a second request.
 */
export const LAUNCH_RESULTS_URL = 'https://raw.githubusercontent.com/matthbish/spacewatch-web/launch-data/results.json';

/** How often those are published, so a copy younger than this is still the latest. */
export const RESULTS_TTL_HOURS = 2;

/** How often to look for a new copy once one is due. GitHub's schedule often runs late. */
export const RESULTS_RECHECK_MINUTES = 30;

/**
 * The next 100 or so launches and the last 30 to fly, in brief, published by the same workflow. It says
 * what became of a favorite launch that's no longer among the 30 above.
 */
export const SCHEDULE_URL = 'https://raw.githubusercontent.com/matthbish/spacewatch-web/launch-data/schedule.json';

/** How often to look again for a favorite that's still missing. Those are weeks away, if they're coming at all. */
export const SCHEDULE_TTL_HOURS = 6;

/** How long a favorite launch stays in Favorites after it flew. */
export const FLOWN_FAVORITE_DAYS = 30;

/**
 * The calendars people subscribe to, made by the same workflow: this plus ".ics" for every launch, or
 * plus "-121.ics" for provider 121. Calendar apps keep these addresses for good, so they can't change.
 */
export const LAUNCH_FEED_URL = 'https://raw.githubusercontent.com/matthbish/spacewatch-web/launch-data/launches';

/** Open-Meteo's place search: cities and postal codes, with room for far more use than this gets. */
export const PLACE_SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search?count=20&language=en&format=json&name=';

/** Open-Meteo's hourly forecast. Times are asked for as absolute seconds, so no time zone or clock change can shift them. */
export const CLOUD_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast?hourly=cloud_cover&timeformat=unixtime&timezone=GMT';

/** How long a cloud forecast is used before asking for a newer one. The models behind it run every 1 to 6 hours. */
export const CLOUD_TTL_HOURS = 2;

/** How long one that couldn't be replaced is still shown, always with its time. By then every model has run again. */
export const CLOUD_KEEP_HOURS = 6;

/**
 * How far ahead clouds are worth mentioning. Hour-by-hour cloud is among the first things forecasts
 * lose: ECMWF found theirs no better than the usual weather for the time of year from about day 2.
 */
export const CLOUD_AHEAD_HOURS = 48;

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
 * How old those can get before the app says pass times may be wrong. Air drag alone takes ten days or more
 * to add a minute, but a station that boosts its orbit by 1 km runs 20 seconds later each day, so by the third day
 * it's a minute off. Six updates have been missed by then, so a late one is never mentioned.
 */
export const ORBITS_OLD_DAYS = 3;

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
