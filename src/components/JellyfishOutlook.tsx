import { skyAt } from '../clouds';
import { formatClock } from '../domain';
import { type Place, type Sighting, describeSighting } from '../jellyfish';
import { useClouds } from '../useClouds';
import { CloudNote } from './CloudNote';
import { JellyfishInfo } from './JellyfishInfo';

/** When and where to look for a launch that should make a jellyfish from the saved location. */
export function JellyfishOutlook({ place, sighting }: { place: Place; sighting: Sighting }) {
  const clouds = useClouds(sighting.start);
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
      <CloudNote clouds={clouds} sky={skyAt(clouds.forecast, sighting.start, Date.now())} />
    </section>
  );
}
