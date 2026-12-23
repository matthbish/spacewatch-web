import { downloadCalendar, sightingCalendar } from '../calendar';
import { type Launch, formatClock } from '../domain';
import { Icon } from '../icons';
import { type Place, compass, jellyfishVerdict, whyNot } from '../jellyfish';
import { paths } from '../router';

/** Whether this launch should make a jellyfish from the saved location, when, and where to look. */
export function JellyfishOutlook({ launch, place }: { launch: Launch; place: Place | null }) {
  if (!place) return <p class="hint"><a href={paths.location}>Set your location</a> to see if this could be a jellyfish launch.</p>;
  const verdict = jellyfishVerdict(launch, place);
  if (!verdict.visible) {
    return (
      <section class="jellyfish-outlook" data-testid="jellyfish-outlook">
        <h2>No jellyfish expected from {place.name}</h2>
        <p>{whyNot(verdict)}</p>
      </section>
    );
  }
  const s = verdict.sighting;
  const minutes = Math.max(1, Math.round((s.end - s.start) / 60_000));
  return (
    <section class="jellyfish-outlook is-visible" data-testid="jellyfish-outlook">
      <h2>{s.chance === 'LIKELY' ? 'Likely' : 'Possible'} jellyfish from {place.name}</h2>
      <p>
        Look {compass(s.bearing)} around {formatClock(s.start)}, for about {minutes} {minutes === 1 ? 'minute' : 'minutes'}.
        It should climb to about {Math.round(s.elevation)}° above the horizon{s.elevation < 15 ? ', so find an open view' : ''}.
        {s.chance === 'POSSIBLE' && ' This depends on the exact liftoff time and flight path.'} You'll need clear skies.
      </p>
      <button type="button" class="text-button" onClick={() => downloadCalendar(
        sightingCalendar(launch, place, s, `${location.origin}${import.meta.env.BASE_URL}${paths.launch(launch.id)}`), 'jellyfish-launch.ics',
      )}>
        <Icon name="schedule" />Add to calendar
      </button>
    </section>
  );
}
