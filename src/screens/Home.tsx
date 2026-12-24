import { useState } from 'preact/hooks';
import { DataStatusBanner } from '../components/DataStatusBanner';
import { FirstLoad } from '../components/FirstLoad';
import { LaunchCard } from '../components/LaunchCard';
import { MessageState } from '../components/MessageState';
import { PageHeader } from '../components/PageHeader';
import {
  computeDataStatus, formatLastUpdated, recentlyLaunched, timelineLaunches, upcomingOnly,
} from '../domain';
import { Icon } from '../icons';
import { sightingFor } from '../jellyfish';
import { requestPermissionForFavorite } from '../notifications';
import { firstLoad, isCacheStale, isFavorite, refreshNow, setFavorite, useNow, useStore } from '../store';

export function HomeScreen() {
  const s = useStore((x) => x);
  const now = useNow();
  // User-initiated and not persisted: resets to hidden each time Home opens.
  const [showRecent, setShowRecent] = useState(false);

  const upcoming = upcomingOnly(s.launches, now);
  const recent = recentlyLaunched(s.launches, now);
  const shown = timelineLaunches(upcoming, recent, showRecent && recent.length > 0);
  const waiting = firstLoad(s);
  const busy = s.refreshing || s.manualRefreshing;
  const status = computeDataStatus(s.online, isCacheStale(s, now), s.lastResult?.kind === 'failed');

  return (
    <>
      <PageHeader title="SpaceWatch" center busy={busy}>
        {recent.length > 0 && (
          <button
            type="button"
            class={`icon-button${showRecent ? ' is-active' : ''}`}
            aria-pressed={showRecent}
            aria-label={showRecent ? 'Hide recent launches' : 'Show launches from the past 72 hours'}
            title={showRecent ? 'Hide recent launches' : 'Show launches from the past 72 hours'}
            onClick={() => setShowRecent(!showRecent)}
          >
            <Icon name="history" />
          </button>
        )}
        <button
          type="button"
          class={`icon-button${busy ? ' is-spinning' : ''}`}
          aria-label={busy ? 'Refreshing launch data' : 'Refresh launch data'}
          title="Refresh launch data"
          aria-busy={busy}
          disabled={busy}
          onClick={() => void refreshNow()}
        >
          <Icon name="refresh" />
        </button>
      </PageHeader>

      {waiting ? <FirstLoad state={waiting} />
        : (
          <>
            <div class="list-header">
              <DataStatusBanner status={status} lastUpdated={s.lastRefresh} />
              <p class="last-updated" data-testid="last-updated">
                {busy ? 'Refreshing launch data…' : s.lastRefresh ? `Last updated ${formatLastUpdated(s.lastRefresh)}` : 'Not yet updated'}
              </p>
            </div>
            {shown.length === 0 ? (
              <MessageState icon="explore" title="No upcoming launches" body="We couldn't find any scheduled launches right now. Refresh to check again." />
            ) : (
              <section class="launch-grid" aria-label="Upcoming launches">
                {shown.map((launch) => {
                  const fav = isFavorite(s, 'LAUNCH', launch.id);
                  return (
                    <LaunchCard
                      key={launch.id}
                      launch={launch}
                      now={now}
                      sighting={sightingFor(launch, s.place)}
                      isFavorite={fav}
                      onToggleFavorite={() => {
                        if (!fav) requestPermissionForFavorite();
                        setFavorite('LAUNCH', launch.id, launch.missionName, !fav);
                      }}
                    />
                  );
                })}
              </section>
            )}
          </>
        )}
    </>
  );
}
