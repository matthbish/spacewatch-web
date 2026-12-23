import { explainNoCandidates, jellyfishCandidates, sightingFor } from '../jellyfish';
import { requestPermissionForFavorite } from '../notifications';
import { paths } from '../router';
import { type State, isFavorite, setFavorite } from '../store';
import { LaunchCard } from './LaunchCard';
import { LocationForm } from './LocationForm';

/** The one favorites category that fills itself: launches that may be a jellyfish from here. */
export function JellyfishCandidates({ state: s, now }: { state: State; now: number }) {
  const { place } = s;
  const launches = jellyfishCandidates(s.launches, place, now);
  return (
    <section class="jellyfish" aria-labelledby="fav-JELLYFISH">
      <h2 class="section-label" id="fav-JELLYFISH">Jellyfish candidates</h2>
      {!place ? (
        <>
          <p class="jellyfish__copy">
            Around dawn and dusk, a rocket's plume can catch the sun and glow like a jellyfish. Add your location and
            launches you may be able to see will show up here.
          </p>
          <LocationForm />
        </>
      ) : (
        <>
          <p class="jellyfish__copy" data-testid="jellyfish-summary">
            {launches.length ? `Worth stepping outside for near ${place.name}, if the sky is clear.` : explainNoCandidates(s.launches, place, now)}{' '}
            <a href={paths.location}>Change location</a>
          </p>
          {launches.length > 0 && (
            <div class="launch-grid">
              {launches.map((launch) => {
                const fav = isFavorite(s, 'LAUNCH', launch.id);
                return (
                  <LaunchCard key={launch.id} launch={launch} now={now} sighting={sightingFor(launch, place)} isFavorite={fav}
                    onToggleFavorite={() => {
                      if (!fav) requestPermissionForFavorite();
                      setFavorite('LAUNCH', launch.id, launch.missionName, !fav);
                    }} />
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
