import { useEffect, useRef, useState } from 'preact/hooks';
import { isSoonEnough, skyAt } from '../clouds';
import { Icon } from '../icons';
import { explainNoCandidates, jellyfishCandidates, placeLabel, sightingFor } from '../jellyfish';
import { requestPermissionForFavorite } from '../notifications';
import { type State, isFavorite, setFavorite } from '../store';
import { useClouds } from '../useClouds';
import { CloudNote } from './CloudNote';
import { JellyfishInfo } from './JellyfishInfo';
import { LaunchCard } from './LaunchCard';
import { LocationForm } from './LocationForm';

/** The one favorites category that fills itself: launches that may be a jellyfish from here. */
export function JellyfishCandidates({ state: s, now }: { state: State; now: number }) {
  const { place } = s;
  const [editing, setEditing] = useState(false);
  const placeButton = useRef<HTMLButtonElement>(null);
  const saved = useRef(false);
  const launches = jellyfishCandidates(s.launches, place, now);
  const starts = launches.map((l) => sightingFor(l, place)!.start);
  const soonest = starts.length ? Math.min(...starts) : null;
  const clouds = useClouds(soonest);

  // Saving removes the form that had focus; hand it to the place it set, not back to the page top.
  useEffect(() => {
    if (saved.current && !editing) placeButton.current?.focus();
    saved.current = false;
  }, [editing]);

  return (
    <section class="jellyfish" aria-labelledby="fav-JELLYFISH">
      <div class="jellyfish__head">
        <div class="with-info">
          <h2 class="section-label" id="fav-JELLYFISH">Jellyfish candidates</h2>
          <JellyfishInfo />
        </div>
        {place && (
          <button ref={placeButton} type="button" class="text-button jellyfish__place" aria-expanded={editing}
            aria-label={`Change location from ${place.name}`} onClick={() => setEditing(!editing)}>
            <Icon name="locationOn" /><span>{placeLabel(place)}</span>
          </button>
        )}
      </div>
      <p class="jellyfish__copy" data-testid="jellyfish-summary">
        {!place ? 'Near dawn and dusk, a rocket’s plume can glow like a jellyfish. Set your location to see which ones you can catch.'
          : launches.length ? 'Worth stepping outside for, if your sky is clear.'
            : explainNoCandidates(s.launches, place, now)}
      </p>
      {soonest !== null && isSoonEnough(soonest, now) && <CloudNote clouds={clouds} />}
      {editing ? <LocationForm autoFocus onSaved={() => { saved.current = true; setEditing(false); }} />
        : !place && <button type="button" class="button button--tonal jellyfish__set" onClick={() => setEditing(true)}>Set location</button>}
      {launches.length > 0 && (
        <div class="launch-grid">
          {launches.map((launch, i) => {
            const fav = isFavorite(s, 'LAUNCH', launch.id);
            return (
              <LaunchCard key={launch.id} launch={launch} now={now} sighting={sightingFor(launch, place)} sky={skyAt(clouds.forecast, starts[i], now)} isFavorite={fav}
                onToggleFavorite={() => {
                  if (!fav) requestPermissionForFavorite();
                  setFavorite('LAUNCH', launch.id, launch.missionName, !fav);
                }} />
            );
          })}
        </div>
      )}
    </section>
  );
}
