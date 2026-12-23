import { downloadCalendar, sightingCalendar } from '../calendar';
import { type Launch, formatClock } from '../domain';
import { Icon } from '../icons';
import { type Place, type Sighting, describeSighting } from '../jellyfish';
import { paths } from '../router';

/** When and where to look for a launch that should make a jellyfish from the saved location. */
export function JellyfishOutlook({ launch, place, sighting }: { launch: Launch; place: Place; sighting: Sighting }) {
  return (
    <section class="jellyfish-outlook" data-testid="jellyfish-outlook">
      <h2>{sighting.chance === 'LIKELY' ? 'Likely' : 'Possible'} jellyfish from {place.name}</h2>
      <p>
        {describeSighting(sighting, formatClock)}
        {sighting.chance === 'POSSIBLE' && ' The timing and path could shift.'} You'll need clear skies.
      </p>
      <button type="button" class="text-button" onClick={() => downloadCalendar(
        sightingCalendar(launch, place, sighting, `${location.origin}${import.meta.env.BASE_URL}${paths.launch(launch.id)}`), 'jellyfish-launch.ics',
      )}>
        <Icon name="schedule" />Add to calendar
      </button>
    </section>
  );
}
