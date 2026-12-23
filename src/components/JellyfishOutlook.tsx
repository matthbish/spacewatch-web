import { formatClock } from '../domain';
import { type Place, type Sighting, describeSighting } from '../jellyfish';
import { JellyfishInfo } from './JellyfishInfo';

/** When and where to look for a launch that should make a jellyfish from the saved location. */
export function JellyfishOutlook({ place, sighting }: { place: Place; sighting: Sighting }) {
  return (
    <section class="jellyfish-outlook" data-testid="jellyfish-outlook">
      <div class="with-info">
        <h2>{sighting.chance === 'LIKELY' ? 'Likely' : 'Possible'} jellyfish from {place.name}</h2>
        <JellyfishInfo />
      </div>
      <p>
        {describeSighting(sighting, formatClock)}
        {sighting.chance === 'POSSIBLE' && ' The timing and path could shift.'} You'll need clear skies.
      </p>
    </section>
  );
}
