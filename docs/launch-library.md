# What SpaceWatch uses from Launch Library 2

The app itself makes one request, `launches/upcoming/?limit=30&mode=detailed`, checked against live 2.3.0 responses in
December 2026. Anonymous use is limited to 15 requests an hour.

## Used

| Field | For |
| --- | --- |
| `net`, `net_precision` | Date, countdown, reminders. Precision codes run `SEC`, `MIN`, `HR`, `AM`, `PM`, `DAY`, `WK`, `M`, `Q1`–`Q4`, `H1`, `H2`, `Y`, `FY`, `DEC`. Only the first three have a real clock time; the rest are stamped with a placeholder. |
| `window_start`, `window_end` | Launch window |
| `status` | Status label. Codes: `Go`, `TBC`, `TBD`, `Hold`, `In Flight`, `Deployed`, `Success`, `Partial Failure`, `Failure`; only the last three are final. |
| `failreason` | What went wrong, on a failed launch's page; often empty for the first hours or days |
| `last_updated` | Telling which of two copies of a launch is newer |
| `pad.latitude`, `pad.longitude` | Jellyfish prediction |
| `mission.orbit` | Orbit, and likely flight directions |
| `probability`, `weather_concerns` | Launch weather; often null |
| `rocket.launcher_stage[].landing` | Booster landing |
| `updates[]` | Latest schedule note, unless it's from before a launch that has since ended |
| `vid_urls`, `mission.vid_urls`, `webcast_live` | Webcast link |
| `rocket.configuration`, `launch_service_provider`, `pad`, `mission`, `image` | Names, favorites, photo |

## Results

`scripts/launches.mjs` asks for `launches/previous/?limit=30&mode=normal` every two hours, from GitHub
rather than from anyone's phone, and keeps `id`, `status`, `net`, `net_precision`, `failreason`, and
`last_updated` for launches with a final status from the past two weeks. `mode=list` is a fraction of the
size but has no `failreason`. A result usually appears within a day of launch.

## Calendars

The same run asks for `launches/upcoming/?limit=100&mode=normal`, for the [calendars to subscribe to](../README.md#how-the-launch-calendars-work).
It uses `id`, `net`, `net_precision`, `status`, `failreason`, `rocket.configuration`, `mission.name`, `launch_service_provider`, and
`pad.location.name`. Both lists together make two requests every two hours.

## Schedule

From those same two answers it also writes `schedule.json`: `id`, `net`, `net_precision`, `status`, `last_updated`, and for a failure
`failreason`. The app looks up [favorite launches](../README.md#how-favorite-launches-are-kept) in it that are no longer among its 30.

## Left out on purpose

- **Agency, rocket, and pad statistics**: a dashboard, not a quiet list.
- **`flightclub_url`**: has a real trajectory, but on another site's page rather than as data.
- **`timeline`, `mission_patches`, `program`, `infographic`**: often empty, and another section to scan.
- **More than 30 launches in the app**: later ones rarely have a firm time, and detailed records are large.
