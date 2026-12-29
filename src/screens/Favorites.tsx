import { DataStatusBanner } from '../components/DataStatusBanner';
import { FavoriteButton } from '../components/FavoriteButton';
import { FirstLoad } from '../components/FirstLoad';
import { JellyfishCandidates } from '../components/JellyfishCandidates';
import { LaunchCard } from '../components/LaunchCard';
import { MessageState } from '../components/MessageState';
import { PageHeader } from '../components/PageHeader';
import { type Favorite, type FavoriteType, byNet } from '../domain';
import { Icon, type IconName } from '../icons';
import { activeSighting, jellyfishCandidates } from '../jellyfish';
import { keptNote } from '../kept';
import { paths } from '../router';
import { dataStatus, firstLoad, setFavorite, useNow, useStore } from '../store';

const ENTITY_SECTIONS: { type: FavoriteType; title: string; icon: IconName }[] = [
  { type: 'ROCKET', title: 'Rockets', icon: 'rocketLaunch' },
  { type: 'PROVIDER', title: 'Providers', icon: 'business' },
  { type: 'LOCATION', title: 'Launch sites', icon: 'locationOn' },
  { type: 'REGION', title: 'States & countries', icon: 'public' },
];

function EntityRow({ favorite, icon }: { favorite: Favorite; icon: IconName }) {
  return (
    <li class="entity-row" data-testid="entity-row">
      <a href={paths.entity(favorite.type, favorite.refId, favorite.displayName)}>
        <Icon name={icon} />
        <span>{favorite.displayName}</span>
      </a>
      <FavoriteButton isFavorite label={favorite.displayName}
        onToggle={() => setFavorite(favorite.type, favorite.refId, favorite.displayName, false)} />
    </li>
  );
}

export function FavoritesScreen() {
  const s = useStore((x) => x);
  const now = useNow();
  const launchIds = new Set(s.favorites.filter((f) => f.type === 'LAUNCH').map((f) => f.refId));
  // A favorited candidate is already on screen, starred, in the section above.
  const saved = new Set(s.launches.map((l) => l.id));
  const kept = s.kept.filter((k) => launchIds.has(k.launch.id) && !saved.has(k.launch.id))
    .map((k) => ({ launch: k.launch, note: keptNote(k, s.schedule, now) }));
  const launches = [
    ...[
      ...s.launches.filter((l) => launchIds.has(l.id) && !activeSighting(l, s.place, now)).map((launch) => ({ launch, note: null })),
      ...kept.filter((k) => k.note?.isListed),
    ].sort((a, b) => byNet(a.launch, b.launch)),
    // Nothing to look forward to, or no saying when.
    ...kept.filter((k) => !k.note?.isListed).sort((a, b) => byNet(b.launch, a.launch)),
  ];
  const known = new Set([...saved, ...s.kept.map((k) => k.launch.id)]);
  const waiting = [...launchIds].some((id) => !known.has(id)) ? firstLoad(s) : null;
  const starredCandidate = jellyfishCandidates(s.launches, s.place, now).some((l) => launchIds.has(l.id));
  const sections = ENTITY_SECTIONS
    .map((sec) => ({ ...sec, items: s.favorites.filter((f) => f.type === sec.type) }))
    .filter((sec) => sec.items.length > 0);

  return (
    <>
      <PageHeader title="Favorites" center />
      {s.launches.length > 0 && (s.place || launches.some((l) => !l.note)) && <DataStatusBanner status={dataStatus(s, now)} lastUpdated={s.lastRefresh} />}
      <JellyfishCandidates state={s} now={now} />
      {waiting && <FirstLoad state={waiting} />}
      {launches.length === 0 && sections.length === 0 ? !starredCandidate && !waiting && (
        <MessageState icon="star" title="No favorites yet" body="Favorite a launch, rocket, provider, launch site, or region to keep track of it here." />
      ) : (
        <div class="favorites">
          {launches.length > 0 && (
            <section aria-labelledby="fav-LAUNCH">
              <h2 class="section-label" id="fav-LAUNCH">Launches</h2>
              <div class="launch-grid">
                {launches.map(({ launch, note }) => (
                  <LaunchCard key={launch.id} launch={launch} note={note} now={now} isFavorite
                    onToggleFavorite={() => setFavorite('LAUNCH', launch.id, launch.missionName, false)} />
                ))}
              </div>
            </section>
          )}
          {sections.map((sec) => (
            <section key={sec.type} aria-labelledby={`fav-${sec.type}`}>
              <h2 class="section-label" id={`fav-${sec.type}`}>{sec.title}</h2>
              <ul class="entity-list">
                {sec.items.map((f) => <EntityRow key={f.refId} favorite={f} icon={sec.icon} />)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
