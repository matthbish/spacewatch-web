# What SpaceWatch uses from Launch Library 2

One request, `launches/upcoming/?limit=30&mode=detailed`, checked against live 2.3.0 responses in
December 2026. Anonymous use is limited to 15 requests an hour.

## Used

| Field | For |
| --- | --- |
| `net`, `net_precision` | Date, countdown, reminders. Precision codes run `SEC`, `MIN`, `HR`, `AM`, `PM`, `DAY`, `WK`, `M`, `Q1`–`Q4`, `H1`, `H2`, `Y`, `FY`, `DEC`. Only the first three have a real clock time; the rest are stamped with a placeholder. |
| `window_start`, `window_end` | Launch window |
| `status` | Status label. Codes: `Go`, `TBC`, `TBD`, `Hold`, `In Flight`, `Deployed`, `Success`, `Partial Failure`, `Failure`; only the last three are final. |
| `pad.latitude`, `pad.longitude` | Jellyfish prediction |
| `mission.orbit` | Orbit, and likely flight directions |
| `probability`, `weather_concerns` | Launch weather; often null |
| `rocket.launcher_stage[].landing` | Booster landing |
| `updates[]` | Latest schedule note |
| `vid_urls`, `mission.vid_urls`, `webcast_live` | Webcast link |
| `rocket.configuration`, `launch_service_provider`, `pad`, `mission`, `image` | Names, favorites, photo |

## Left out on purpose

- **Agency, rocket, and pad statistics**: a dashboard, not a quiet list.
- **`flightclub_url`**: has a real trajectory, but on another site's page rather than as data.
- **`timeline`, `mission_patches`, `program`, `infographic`**: often empty, and another section to scan.
- **More than 30 launches**: later ones rarely have a firm time, and detailed records are large.
