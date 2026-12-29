# SpaceWatch

A quiet, local-first tracker for upcoming rocket launches — live countdowns, favorites, and
launch reminders. Runs in any modern browser and installs as an app (PWA) on phones and desktops.

**Live:** https://matthbish.github.io/spacewatch-web/

## Features

- **Launches** — upcoming launches in chronological order with a live countdown (`T− 3d 4h 21m`,
  seconds under an hour out), quiet status label, and a thin-border "launching within 24 hours"
  treatment. A history toggle weaves the last 72 hours of launches into the timeline, with how each one
  ended once that's known.
- **Launch details** — a muted launch photo when the API has one, then rocket, provider, launch
  site, region, date/time, launch window, orbit, weather odds, booster landing, latest schedule
  update, what went wrong if it failed, mission description, and a mission/webcast link when one is reachable. Missing fields are hidden, not shown as "N/A".
- **Favorites** — launches, rockets, providers, launch sites, and states/countries. An entity
  favorite is a live filter: it matches launches added later, not just today's. A favorite launch that's
  put off for months or dropped stays, saying how old its date is instead of counting down.
- **Jellyfish candidates** — add a location and Favorites fills an automatic category with launches
  whose plume should catch the sun while your sky is dark: when to look, which way, and how high.
  When there are none it says why. Each one gets reminders (24 h, 1 h, 15 min).
- **Jellyfish map** — on a launch's page, the estimated flight path and the area where the plume
  could glow, for any launch that could make one somewhere.
- **Cloud forecast** — off until you turn it on, in Settings or from Sightings, because it sends your rough
  location to Open-Meteo. Then sightings and jellyfish candidates in the next two days say how cloudy it should
  be, from "Clear" to "Cloudy". Nothing is hidden or reordered because of it.
- **Add to calendar** — any launch with at least a date, or a satellite pass from its panel on the globe, with its own alerts.
- **Subscribe in your calendar** — a calendar of every launch with a date (in Settings) or of one provider's (on its
  page). Unlike a launch added by hand, it follows the schedule: new launches appear and changed times move.
- **Globe** — a globe to spin and zoom, with real
  day and night and the live positions of space stations, bright satellites, and GPS, plus Starlink,
  every other working satellite, and tracked debris on request. Tap one for what it is (for those you can see),
  its height, speed, and orbit, and when to see a station from where you are. **Sightings** lists what you can
  see without a telescope over the next two weeks, soonest first, and on a phone the Sky button labels them through the camera
  as you point at them. A satellite's own panel can send you straight to it. Shows where recent launches ended up and
  where the next ones will fly. Time can be sped up, and one button
  comes back to your saved location (or finds your current one).
- **Reminders** — 24 h and 1 h before favorited launches, plus "new launch added" for favorited
  rockets/providers/sites/regions, via Web Notifications. "Launch delayed" or "Launch moved up" says
  the new time when a favorited launch or jellyfish candidate shifts. Permission is only requested when you
  first favorite something (or tap *Allow notifications* in Settings).
- **Settings** — theme (System / Light / Dark), notification toggles, manual refresh, about,
  privacy, and data-source attribution.
- **Offline** — installable PWA; the app shell works offline and cached launch data stays
  available, always labelled as offline/stale rather than passed off as current.
- **Install** — a quiet "Install app" link at the bottom of most pages (side rail on desktop). In
  Chrome, Edge, and Samsung Internet it opens the browser's install dialog directly; in Firefox and
  on iOS, where sites can't trigger installation, it leads to Settings → Install app with the steps
  for that browser. It disappears once installed and can be switched off in Settings.

## How reminders work in the browser

Browsers can't wake a closed website on a schedule, so reminders fire while SpaceWatch is open in
a tab or running as an installed app (the app checks every 30 s and when you return to it). A
reminder missed by more than 10 minutes is skipped rather than sent late with a misleading title.
On iPhone/iPad, notifications only work after *Add to Home Screen* (iOS 16.4+). The Settings screen
explains whichever of these applies, and handles unsupported, blocked, and undecided permission
states.

**Time changes** are noticed when launch data refreshes (see [Caching](#caching)) by comparing each
tracked launch with the saved copy. In the last 24 hours a shift of 5 minutes counts; before that it
takes 30, and an "around 2 PM" time has to move by an hour. Smaller shifts stay quiet but add up.
Dates known only by day, month, or quarter are compared as whole periods, and gaining or losing a
set time or date counts too. Launches that have flown are left alone. One that slips out of the API's next 30 is
heard of again only if it's a [favorite itself](#how-favorite-launches-are-kept). The alert replaces any reminder
due at that moment, and more than two changes arrive as one.

A calendar event has its own alarms, so it's the one reminder that
arrives with SpaceWatch closed. It's a snapshot: if the launch slips, the event doesn't. The
[calendars to subscribe to](#how-the-launch-calendars-work) do follow the schedule.

**Satellite passes** get one alarm 15 minutes ahead, when the camera view starts pointing to where it
will appear; 5 minutes if it's added later than that, and none when it's nearly here. Pass times shift
as orbits are updated, so passes already added are remembered on the device, and adding one again
gives the same event its new time in calendars that match events by ID. Another device usually
arrives at the same ID by itself, but near the turn of an hour it can make a second event.

## How jellyfish are predicted

`src/jellyfish.ts` steps along a typical Falcon 9 ascent and asks three questions every 5 seconds:
is the viewer's sky dark, is the top of the plume in sunlight, and is it above the viewer's
horizon? A launch counts when all three hold for 30 seconds or more. The API doesn't give a flight
direction, so each plausible one for the site and orbit is tried; if they disagree, or the time is
approximate, the launch is "possible" rather than "likely". Tests replay eleven launches that
really did make a jellyfish. Clouds play no part in it; the [cloud forecast](#how-the-cloud-forecast-works) is shown beside it.

## How the cloud forecast works

With it turned on, `src/useClouds.ts` asks [Open-Meteo](https://open-meteo.com/en/docs) for the hourly cloud
cover over your location, rounded to 0.1° (about 10 km), and `src/clouds.ts` puts it into words.

- **Only what's needed.** It asks only while a screen shows a sighting or jellyfish launch within reach of the
  forecast, at most every 2 hours (`CLOUD_TTL_HOURS`) for a place, with one request shared by every screen and tab.
  After a failure it waits 10 minutes, and it never asks while offline.
- **Two days ahead** (`CLOUD_AHEAD_HOURS`), and nothing is said beyond that. Clouds at a given hour are among the
  hardest things to forecast: [ECMWF found](https://www.ecmwf.int/sites/default/files/elibrary/2015/17326-skill-ecmwf-cloudiness-forecasts.pdf)
  its own, over Europe, were no better than the usual weather for the season from about day 2.
- **Words.** The US National Weather Service's: clear up to 1/8 of the sky covered, mostly clear to 3/8, partly cloudy
  to 5/8, mostly cloudy to 7/8, then cloudy. Thin high cloud counts the same as thick, so it errs on the cloudy side:
  bright things can shine through some "cloudy" skies.
- **Hours.** Times are requested and matched in UTC, so clock changes can't shift them, and a sighting between
  two hours gets a value between theirs.
- **Never stale.** One that can't be replaced says what time it's from, and is dropped after 6 hours
  (`CLOUD_KEEP_HOURS`). Moving or turning the forecast off deletes it. Calendar events don't include it,
  because it would be out of date by the time you read it.

## How the globe works

- **Orbits.** [CelesTrak](https://celestrak.org) publishes the orbit of every tracked object, but
  blocks addresses that download too often, so the app never asks it directly.
  [A workflow](.github/workflows/orbits.yml) runs `scripts/orbits.mjs` twice a day, which fetches
  each group once and publishes compact files on the `orbit-data` branch (one commit, replaced each
  time). A failed download keeps the previous file. Another workflow [says when that stops](#when-published-data-stops-updating).
- **Old orbits.** After three days (`ORBITS_OLD_DAYS`), Sightings, a satellite's next pass, the camera view, and new
  calendar events say what day the orbits are from and that times can be off by a few minutes; after two weeks, that
  they can't be relied on. Running SGP4 on real orbits, air drag 50% stronger than expected moves the space stations'
  passes by 1 to 3 seconds after three days and 30 to 60 after fourteen, but if one boosts its orbit by just
  1 km, passes shift by 20 seconds a day: a minute by day three.
- **Positions.** A worker runs the standard SGP4 model (`satellite.js`) for a whole group once a
  minute, and a vertex shader moves each dot along the curve between two of those moments, so
  20,000 objects cost a phone almost nothing. Tests compare positions and visible passes with
  PyEphem, an independent library.
- **Sightings.** `passes.ts` finds when each object crosses a dark sky while in sunlight, skipping
  the time it can't be above the horizon. The list starts with the easy ones: space stations at any
  height, and working or retired satellites that pass at least 50° up. How bright each one gets
  isn't published, so height stands in for it. Clouds play no part in what's listed.
- **Camera view.** `SkyView.tsx` (`#/globe/sky`, or `#/globe/sky/25544` to look for one satellite) draws labels over live video from the phone's
  compass and tilt. Compasses point to magnetic north, so `declination.json` (from the World
  Magnetic Model for 2027, every 10°) corrects them; dragging sideways fixes the few degrees they're
  still off. The Moon, planets, and brightest stars are drawn to line up with, because phone video
  of a night sky is nearly black. Browsers don't say how wide the camera sees, so a typical 66° is
  assumed. Video is only ever shown on screen. iPhones report their compass differently; that path
  is covered by unit tests but hasn't been tried on one.
- **Recent launches.** New launches' catalog numbers are sometimes swapped, so an object is only
  matched to a launch if its orbit passed over the launch pad at liftoff.
- **Drawing.** Plain WebGL 2 in `renderer.ts` and `shaders.ts`. No 3D library.
- **Left out.** Meteors can't be tracked live, classified satellites aren't published, and debris
  covers the four largest breakups in the public groups.

## Architecture

Vite + TypeScript + [Preact](https://preactjs.com) (4 KB) and, only for the
globe, [satellite.js](https://github.com/shashwatak/satellite-js). No backend, no accounts, no analytics.

```
src/
  config.ts          CACHE_TTL_HOURS, API URL, SUPPORT_OPTIONS — the knobs
  domain.ts          Launch/Favorite types, status mapping, countdown, regions, API mapping (pure)
  results.ts         How launches ended: reading the published file, and filling in saved launches (pure)
  kept.ts            Favorite launches that dropped out of the next 30: what's known, and the words for it (pure)
  store.ts           App state, localStorage persistence, cross-tab sync, cache/refresh rules
  jellyfish.ts       Which launches light up the sky from a place, and why others don't (pure)
  location.ts        Place lookup and device location
  clouds.ts          Cloud forecast: reading it, what counts as current, and the words for it (pure)
  useClouds.ts       Fetching the cloud forecast while something on screen needs it
  ics.ts             The calendar file format, shared with scripts/launches.mjs
  calendar.ts        The event for a launch added by hand
  feed.ts            Links to the calendars to subscribe to, and the steps for each device
  map-data.json      Coastlines and borders for the map (built by scripts/map-data.mjs), loaded on demand
  globe/             The globe: engine.ts (what to draw when), renderer.ts + shaders.ts (WebGL),
                     controls.ts (touch, mouse, keys), orbits.ts + worker.ts + track.ts (positions), age.ts (when orbits are too old),
                     passes.ts (when to look up), passCalendar.ts (its event), GlobeView.tsx (panels), sky.ts + orientation.ts +
                     SkyView.tsx (camera view). Loaded on demand
  notifications.ts   Permission handling, reminder scheduling, new-launch and time-change alerts
  router.ts          Hash routes (#/launch/<id>, #/entity/<type>/<id>/<label>, …)
  app.tsx            Shell: bottom bar (mobile) / side rail (desktop), theme, focus, scroll
  components/        Reusable UI (LaunchCard, CountdownText, StatusLabel, …), each with a test
  screens/           Home, Detail, Favorites, EntityLaunches, Settings, Support, Globe
  sw-template.js     Service worker (app-shell cache only); the build injects the file list
  styles.css         Design tokens and all styling
```

**Storage.** Everything lives in `localStorage` under `spacewatch.*` keys: launches, last-refresh
time, launch results, favorites, the last details of favorite launches that dropped out of the next 30, the brief schedule used to look them up, settings, saved place, the latest cloud forecast (if turned on), sent-reminder records, the last known times of launches
that shifted slightly, and upcoming passes added to a calendar. Each slice is its own key so a corrupt cache
can't take favorites with it. IndexedDB would be overkill for ~30 launches.

**Routing.** Hash-based, so deep links and reloads work on GitHub Pages under any base path
without a `404.html` redirect hack.

**Data.** [The Space Devs — Launch Library 2](https://thespacedevs.com/llapi), called directly from
the browser (it sends `Access-Control-Allow-Origin: *`). Free, no key, rate-limited — hence the
caching below. What each field is used for, and what's deliberately left out, is in
[docs/launch-library.md](docs/launch-library.md).

## Caching

- `CACHE_TTL_HOURS` in [`src/config.ts`](src/config.ts) (default `24`) is the main TTL knob. Under a
  day before a launch, `NEAR_LAUNCH_TTL_HOURS` (default `3`) applies instead, because that's when
  times slip. Automatic refreshes pause for 10 minutes after a server error or rate limit.
- Within the TTL, cached data is used with no request. Past it, the app refreshes when online. A launch
  without a final status is checked on every 10 minutes for 3 hours after liftoff
  (`WATCH_AFTER_LAUNCH_HOURS`), then every 3 hours for the rest of a day.
- The cache is replaced only on success. Timeouts, rate limits (429), server errors, and
  malformed responses keep the old data and show a "Refresh failed" banner.
- Offline or stale data is always labelled, with the last successful update time.
- The service worker never caches API responses — only the app shell — so staleness is always
  decided by the app.

## How launches get their results

Launch Library's upcoming list drops a launch about a day after it flies, so a phone that wasn't
opened in between never hears how it ended. [A workflow](.github/workflows/launches.yml) runs
`scripts/launches.mjs` every two hours, which asks Launch Library once for the last 30 launches and
publishes how those of the past two weeks ended, about 3 KB, on the `launch-data` branch (one commit,
replaced each time). If Launch Library turns it away or the answer looks wrong, the previous file stays.

- **Only when something's missing.** The app reads the file only if a saved launch is past its time with
  no result, at most once per published version (`RESULTS_TTL_HOURS`), or every 30 minutes
  (`RESULTS_RECHECK_MINUTES`) while a new version is late. Open tabs share one request, and after a
  failure it waits 10 minutes.
- **Filling in, not replacing.** Results only go to launches already saved. One that has a final status
  keeps it, gaining at most the reason for a failure, and Launch Library's own "last updated" time
  settles which copy of a launch is newer.
- **Nothing depends on it.** Without the file, a launch says "Unknown" once it's off the schedule.
  GitHub pauses scheduled workflows after 60 days without repository activity.

## How favorite launches are kept

The app follows the next 30 launches, so one that's put off for months or dropped is gone from its list. If you
favorited that launch itself, its last known details are kept on the device (`spacewatch.kept`), apart from the launches
the app follows, so it gets no countdown or reminders and appears only in Favorites and on its own page.

The same workflow writes `schedule.json` on the `launch-data` branch from the two lists it already has: the id, time,
status, and last change of the next 100 launches and the last 30 to fly, about 15 KB. With it a favorite says one of:

- **"As of Dec 24"** with its new date. If that's a change worth an alert, it comes then, and not again when the launch
  returns to the next 30.
- **"Not listed as of Dec 24"** with the date it had. It may have been dropped, or put off beyond the next 100.
- **"Not in the next 30 launches"** with the date it had, when the file hasn't been read or is older than the last sighting.
- How it ended, if it flew.

The file is read only while a favorite is missing, at most every 6 hours (`SCHEDULE_TTL_HOURS`), or 2 while waiting for one
made since it went missing. Open tabs share one request, a failure is quiet and waits 10 minutes, and GitHub isn't told which launch it's for.

A favorite launch goes away by itself only once it's known to have flown over 30 days ago (`FLOWN_FAVORITE_DAYS`). Otherwise it
stays until you remove it. One that went missing before version 1.13 has only its name, until the file has more.

## When published data stops updating

The app can't tell anyone but the person using it, so [a third workflow](.github/workflows/freshness.yml) runs
`scripts/freshness.mjs`, which reads the time inside each published file. If one is too old, missing, or damaged, it opens an
issue saying what stopped, for how long, and what to do, and assigns it to the repository's owner, so GitHub notifies them even if
they don't watch the repository (by email, if they have that on). There's one issue at a time: it isn't repeated while open, gets a comment if something else stops too, and closes by itself once
everything is current.

- **What it goes by.** The files, not whether runs passed, because a run that can't download anything keeps the old files and passes.
- **How old is too old.** Two days for orbits and 12 hours for launch data. Orbits are due every 12 hours and launch data every 2,
  but GitHub has started runs over 7 hours late and sometimes drops them. Two days means at least three orbit runs in a row went missing,
  and is still a day before the app mentions it. Launch data gets less time because subscribed calendars follow delays through it. Recent launches on the globe get four, because they also need Launch Library, which often turns GitHub's shared machines away.
- **When it checks.** After every run of the other two workflows, on every push to `master`, and four times a day from
  [a schedule of its own](.github/workflows/freshness-schedule.yml). So either data workflow stopping is noticed by the other, and both stopping by the schedule.
- **What it can't catch.** If GitHub pauses every schedule at once, as it may after 60 days without repository activity, nothing runs until
  someone pushes; that push then opens the issue, which is why the check itself has no schedule: GitHub pauses whole workflows that do. The same goes for Actions being down or switched off. Until then the only sign is the app's own note about old orbits.

`node scripts/freshness.mjs <orbit-data directory> <launch-data directory>` checks local copies and only prints what it finds.

## How the launch calendars work

The same workflow asks Launch Library for the next 100 launches and writes `launches.ics`, plus one like
`launches-121.ics` for each provider, on the `launch-data` branch. `calendar.json` beside them remembers
what each event said, so an event's version only goes up when something about it changed.

- **Where they live.** `raw.githubusercontent.com`, as `text/plain`, because GitHub gives no choice there. Calendar
  apps go by the content; other projects publish calendars for Google, Apple, and Outlook the same way. GitHub Pages would say
  `text/calendar`, but would mean redeploying the app every two hours, and jsDelivr can be 12 hours behind. GitHub
  limits how often one address may download; an app that's turned away tries again later. **Subscribers keep
  the address for good, so never rename the branch or the files.**
- **What's on them.** Launches with at least a day. One that slips keeps its event, which moves. One that loses its date
  stays on the old one as "Postponed", and one that's dropped as "Off the schedule", until 30 days after. A launch that
  flew stays for 30 days, with how it ended. A provider's latest launch stays however old, because an empty calendar isn't valid.
- **When something's wrong.** If Launch Library turns the workflow away, or the list is short, or more than half the
  launches vanish at once, the previous files stay. If GitHub pauses the workflow, calendars stop changing without saying so, though [the owner is told](#when-published-data-stops-updating).
- **When changes arrive** is up to the calendar app. Files suggest every 2 hours, but Outlook aims for about 3 and says it can
  take more than 24, and Google is commonly reported to take 12 to 24.
- **Alarms.** One, an hour before launches with a clock time. Apple Calendar can show it, and lets you turn it off for the
  whole calendar; Google Calendar ignores it.
- **Twice on one calendar.** Events have different IDs from the ones "Add to calendar" makes, because a calendar app
  may refuse an event it already has in another calendar. Someone who does both sees both.

## Support SpaceWatch

A small "Support SpaceWatch" link sits in the side rail on desktop and in the page footer on phones
(not on the globe and camera pages, which fill the screen). It opens the in-app Support page, which
offers two ways to chip in, each opening in a new tab: [GitHub Sponsors](https://github.com/sponsors/matthbish) and
[Ko-fi](https://ko-fi.com/matthewbishop). The options live in one list, `SUPPORT_OPTIONS` in
[`src/config.ts`](src/config.ts). Add, remove, or reorder entries there (Stripe payment links,
PayPal.me, and so on work the same way). No payment code lives in this repo.

## Development

Requires Node 24+.

```bash
npm ci
npm run dev        # http://localhost:5173/spacewatch-web/
```

## Testing

```bash
npm run lint       # ESLint (typescript-eslint)
npm test           # Vitest unit + component tests (jsdom)
npm run e2e        # Playwright against the production build, mobile + desktop Chromium
npm run check      # all of the above plus the build — what CI runs
```

- Unit tests cover countdown math, status mapping, API mapping (missing/malformed fields),
  sorting/filtering, cache merge/retention, refresh rules and every failure mode, launch results and calendars, favorites
  persistence, favorite launches that drop off the schedule, reminder scheduling, launch time changes, cloud forecasts, old published data, and routing.
- **Every component in `src/components/` has its own test file.** Add one in the same change as
  the component.
- Playwright covers startup, navigation and deep links, mobile and desktop layouts, favorites
  (creation, removal, persistence, cross-tab sync), theme switching and persistence, every
  notification permission state, reminder delivery, offline/stale/failure states, the service
  worker and manifest, the support link, and base-path correctness. The launch API is always
  mocked; tests never hit the real service.

First run: `npx playwright install chromium`.

## Build and deploy

```bash
npm run build      # → dist/, for the /spacewatch-web/ base path
npm run preview    # serve dist/ at http://localhost:4173/spacewatch-web/
```

The base path defaults to `/spacewatch-web/`; override with `BASE_PATH=/other/ npm run build`
(for a fork under a different repo name, also update the URLs in `index.html` and
`src/config.ts`).

Deployment is automatic: every push to `master` runs [CI](.github/workflows/ci.yml) (lint → unit
tests → build → Playwright) and, only if all pass, deploys `dist/` to GitHub Pages. Pull requests
run the same checks without deploying. `dist/` is never committed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Anyone can fork and open a pull request; `master` is
protected and only the maintainer merges.

## Privacy

SpaceWatch stores everything on your device, in your browser. It collects no personal
information, has no analytics or tracking, and needs no account. The only network requests are
for public launch-schedule data and launch photos from The Space Devs, public launch results (from GitHub) when a
saved launch is missing how it ended, a public list of launches (from GitHub) when a favorite launch is no longer among the next 30, public satellite orbits (from GitHub) when you open the globe, a check that a launch's webcast link works when you open that launch (sent to
the site hosting it, such as YouTube), a place lookup with
Open-Meteo (or OpenStreetMap, for street addresses) when you submit the location form, and the cloud forecast if you turn it on.

Your saved location is rounded to about 1 km and stays on your device unless you turn on the cloud forecast, which is off
by default. Then it's rounded again, to 0.1° (about 10 km, or 6 miles), and sent to Open-Meteo when a screen shows something to see in the
next two days. Open-Meteo [says](https://open-meteo.com/en/terms) its server logs can hold coordinates and IP addresses, and
are deleted after 90 days. Turning the forecast off stops the requests and deletes the saved forecast.

If you subscribe to a launch calendar, your calendar app downloads it from GitHub, not from SpaceWatch, which isn't told.
For Google Calendar and Outlook.com that's Google's or Microsoft's servers rather than your device.

A satellite pass you add to a calendar names the place it was worked out for, and its
ID holds the location to the nearest degree (about 70 miles).

## License

[MIT](LICENSE). Launch data © The Space Devs, used under their terms. Orbits: CelesTrak. Cloud
forecast: [weather data by Open-Meteo.com](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), put into words. Earth photos: NASA. Icons: Material Icons
(Apache 2.0).
