import { type Launch, formatClock, formatNet, hasClockTime, hasPassed, isFinal, isSoon, zeroLabel } from '../domain';
import { Icon } from '../icons';
import { type Sighting, compass } from '../jellyfish';
import type { KeptNote } from '../kept';
import { paths } from '../router';
import { CountdownText } from './CountdownText';
import { FavoriteButton } from './FavoriteButton';
import { StatusLabel } from './StatusLabel';

/**
 * Hierarchy is Rocket > Provider > Mission. "Launching soon" gets a barely-there tint and a
 * thin border, never a saturated fill; a launch that already happened quietly fades.
 */
export function LaunchCard({ launch, isFavorite, onToggleFavorite, now = Date.now(), sighting = null, sky = null, note = null }: {
  launch: Launch;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  now?: number;
  sighting?: Sighting | null;
  /** The clouds forecast for the sighting, such as "Partly cloudy". */
  sky?: string | null;
  /** For a launch the app no longer follows: how old its date is, in place of a countdown. */
  note?: KeptNote | null;
}) {
  const passed = !note && hasPassed(launch, now);
  const showing = sighting !== null && !isFinal(launch.status) && now < sighting.end;
  const soon = !note && isSoon(launch, now);
  const primary = launch.rocketName ?? launch.missionName;
  return (
    <article class={`launch-card${soon ? ' is-soon' : ''}${passed && !showing ? ' is-past' : ''}`} data-testid="launch-card">
      <a class="launch-card__link" href={paths.launch(launch.id)} aria-label={`${primary}${launch.rocketName ? `, ${launch.missionName}` : ''}`} />
      <div class="launch-card__body">
        <div class="launch-card__head">
          <div class="launch-card__titles">
            <h3 class="launch-card__rocket">{primary}</h3>
            {launch.providerName && <p class="launch-card__provider">{launch.providerName}</p>}
          </div>
          <FavoriteButton isFavorite={isFavorite} onToggle={onToggleFavorite} label={launch.missionName} />
        </div>
        {launch.rocketName && <p class="launch-card__mission">{launch.missionName}</p>}
        {showing && (
          <p class="launch-card__jellyfish" data-testid="jellyfish-line">
            {sighting.chance === 'LIKELY' ? 'Likely jellyfish' : 'Possible jellyfish'} · look {compass(sighting.bearing)} around {formatClock(sighting.start)}{sky && <> · <span class="launch-card__sky">{sky.toLowerCase()}</span></>}
          </p>
        )}
        <div class="launch-card__foot">
          <div class="launch-card__location">
            {launch.locationName && <><Icon name="locationOn" /><span>{launch.locationName}</span></>}
          </div>
          <div class="launch-card__time">
            {note ? (
              <>
                {note.isListed && <StatusLabel status={launch.status} />}
                {note.date && <time class={note.isListed ? 'date-only' : undefined}>{note.date}</time>}
                <span class="launch-card__note">{note.label}</span>
              </>
            ) : (
              <>
                <StatusLabel status={launch.status} />
                {(passed || hasClockTime(launch)) && <CountdownText net={launch.net} passed={passed} passedLabel={zeroLabel(launch.status)} class="countdown--compact" />}
                <time class={passed || hasClockTime(launch) ? undefined : 'date-only'} dateTime={new Date(launch.net).toISOString()}>{formatNet(launch, true)}</time>
              </>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
