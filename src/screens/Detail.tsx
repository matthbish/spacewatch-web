import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { canAddToCalendar, downloadCalendar, launchCalendar } from '../calendar';
import { AskAi } from '../components/AskAi';
import { CountdownText } from '../components/CountdownText';
import { DataStatusBanner } from '../components/DataStatusBanner';
import { FavoriteButton } from '../components/FavoriteButton';
import { FirstLoad } from '../components/FirstLoad';
import { JellyfishInfo } from '../components/JellyfishInfo';
import { JellyfishMap } from '../components/JellyfishMap';
import { JellyfishOutlook } from '../components/JellyfishOutlook';
import { LaunchImage } from '../components/LaunchImage';
import { MessageState } from '../components/MessageState';
import { PageHeader } from '../components/PageHeader';
import { StatusLabel } from '../components/StatusLabel';
import { type Launch, deriveRegion, formatClock, formatLastUpdated, formatLaunchDateTimeCompact, formatNet, hasClockTime, hasPassed, isFinal, timeReached, zeroLabel } from '../domain';
import { Icon } from '../icons';
import { type Place, activeSighting, jellyfishVerdict, whyNot } from '../jellyfish';
import { keptNote } from '../kept';
import { requestPermissionForFavorite } from '../notifications';
import { paths } from '../router';
import { dataStatus, firstLoad, isFavorite, setFavorite, showToast, useNow, useStore } from '../store';

/**
 * Launch Library webcast links are often dead. A no-cors HEAD can't read the status, but it does
 * reject for a dead host. ponytail: a removed video on a live host (e.g. YouTube) still passes.
 */
function useReachable(url: string | null): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    setOk(false);
    if (!url || !/^https?:\/\//.test(url)) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4_000);
    fetch(url, { method: 'HEAD', mode: 'no-cors', referrerPolicy: 'no-referrer', signal: ctrl.signal })
      .then(() => setOk(true), () => setOk(false))
      .finally(() => clearTimeout(t));
    return () => { ctrl.abort(); clearTimeout(t); };
  }, [url]);
  return ok;
}

function DetailRow({ label, value, href, info }: { label: string; value: string | null; href?: string; info?: ComponentChildren }) {
  if (!value) return null;
  return (
    <div class="detail-row">
      <dt>{label}{info}</dt>
      <dd>{href ? <a href={href}>{value}</a> : value}</dd>
    </div>
  );
}

function launchWindow({ windowStart: start, windowEnd: end, ...launch }: Launch): string | null {
  if (!start || !end || end - start < 60_000 || !hasClockTime(launch as Launch)) return null;
  const nextDay = new Date(start);
  nextDay.setDate(nextDay.getDate() + 1);
  const lastDay = new Date(end).toDateString();
  const ends = lastDay === new Date(start).toDateString() ? formatClock(end)
    : lastDay === nextDay.toDateString() ? `${formatClock(end)} the next day` : formatLaunchDateTimeCompact(end);
  return `${formatClock(start)} – ${ends}`;
}

function weather({ weatherGoPercent: go, weatherConcerns: concerns }: Launch): string | null {
  // The API uses -1 for "no forecast yet".
  const odds = go != null && go >= 0 ? `${go}% favorable` : null;
  return [odds, concerns].filter(Boolean).join(' · ') || null;
}

function noJellyfish(launch: Launch, place: Place): string | null {
  const verdict = jellyfishVerdict(launch, place);
  if (verdict.visible) return null;
  return `${verdict.reason === 'NO_TIME' ? `Too early to say for ${place.name}` : `Not from ${place.name}`}. ${whyNot(verdict)}`;
}

export function DetailScreen({ id }: { id: string }) {
  const s = useStore((x) => x);
  const now = useNow(1_000);
  const saved = s.launches.find((l) => l.id === id);
  const kept = saved ? undefined : s.kept.find((k) => k.launch.id === id);
  const launch = saved ?? kept?.launch ?? null;
  const note = kept ? keptNote(kept, s.schedule, now) : null;
  const webcastOk = useReachable(launch?.webcastUrl ?? null);

  if (!launch) {
    const waiting = firstLoad(s);
    return (
      <>
        <PageHeader title={waiting === 'loading' ? 'Loading…' : waiting ? 'Launch' : 'Launch not found'} back />
        {waiting ? <FirstLoad state={waiting} /> : (
          <MessageState icon="explore" title="Launch not found" body="This launch is no longer in the schedule. It may have been removed, or launched a while ago.">
            <a class="button" href={paths.home}>See upcoming launches</a>
          </MessageState>
        )}
      </>
    );
  }

  const fav = isFavorite(s, 'LAUNCH', launch.id);
  const passed = !note && hasPassed(launch, now);
  const sighting = activeSighting(launch, s.place, now);
  const region = deriveRegion(launch.locationName, launch.countryCode);
  // "GO for launch" isn't the latest once it's known how the launch ended.
  const update = launch.latestUpdate && isFinal(launch.status) && launch.latestUpdate.at < launch.net ? null : launch.latestUpdate;
  const site = [launch.padName, launch.locationName].filter(Boolean).join(', ') || null;

  return (
    <>
      <PageHeader title={launch.missionName} back>
        <FavoriteButton
          isFavorite={fav}
          label={launch.missionName}
          onToggle={() => {
            if (!fav) requestPermissionForFavorite();
            setFavorite('LAUNCH', launch.id, launch.missionName, !fav);
            showToast(fav ? 'Removed from favorites' : 'Added to favorites');
          }}
        />
      </PageHeader>

      <article class="detail">
        <LaunchImage
          src={launch.imageUrl ?? null}
          alt={`${launch.rocketName ?? 'Launch'} — ${launch.missionName}`}
          credit={launch.imageCredit ?? null}
          license={launch.imageLicense ?? null}
        />
        {!note && !isFinal(launch.status) && <DataStatusBanner status={dataStatus(s, now)} lastUpdated={s.lastRefresh} />}
        <div class="detail__countdown">
          {note ? <span class="countdown countdown--large countdown--words">{note.heading}</span> : passed || hasClockTime(launch)
            ? <CountdownText net={launch.net} passed={passed} passedLabel={zeroLabel(launch.status)} class="countdown--large" />
            : <span class="countdown countdown--large">{formatNet(launch)}</span>}
          {(!note || note.isListed) && <StatusLabel status={launch.status} />}
        </div>
        <p class="detail__date">
          {note ? note.detail : passed || hasClockTime(launch)
            ? <time dateTime={new Date(launch.net).toISOString()}>{formatNet(launch)}</time>
            : 'No exact time yet'}
        </p>
        {!note && !passed && !timeReached(launch, now) && canAddToCalendar(launch) && (
          <button type="button" class="text-button detail__calendar" onClick={() => downloadCalendar(
            launchCalendar(launch, sighting, s.place, `${location.origin}${import.meta.env.BASE_URL}${paths.launch(launch.id)}`), 'launch.ics',
          )}>
            <Icon name="event" />Add to calendar
          </button>
        )}

        {!note && sighting && s.place && <JellyfishOutlook place={s.place} sighting={sighting} />}

        <hr />

        <dl class="detail__rows">
          <DetailRow label="What went wrong" value={launch.status === 'FAILURE' || launch.status === 'PARTIAL_FAILURE' ? launch.failureReason ?? null : null} />
          <DetailRow label="Rocket" value={launch.rocketName}
            href={launch.rocketId && launch.rocketName ? paths.entity('ROCKET', launch.rocketId, launch.rocketName) : undefined} />
          <DetailRow label="Provider" value={launch.providerName}
            href={launch.providerId && launch.providerName ? paths.entity('PROVIDER', launch.providerId, launch.providerName) : undefined} />
          <DetailRow label="Launch site" value={site}
            href={launch.locationName ? paths.entity('LOCATION', launch.locationName, launch.locationName) : undefined} />
        </dl>
        {region && (
          <a class="region-link" href={paths.entity('REGION', region[0], region[1])}>
            <Icon name="public" />{region[1]}
          </a>
        )}

        <dl class="detail__rows">
          <DetailRow label="Launch window" value={passed || note ? null : launchWindow(launch)} />
          <DetailRow label="Orbit" value={launch.orbitName ?? null} />
          <DetailRow label="Launch weather" value={passed || note ? null : weather(launch)} />
          <DetailRow label="Booster landing" value={launch.boosterLanding ?? null} />
          {!note && !passed && !sighting && (s.place
            ? <DetailRow label="Jellyfish" info={<JellyfishInfo />} value={noJellyfish(launch, s.place)} />
            : <DetailRow label="Jellyfish" info={<JellyfishInfo />} value="Set your location to check" href={paths.location} />)}
        </dl>

        {!note && (!passed || sighting) && <JellyfishMap launch={launch} place={s.place} />}

        {launch.missionDescription && (
          <>
            <hr />
            <section class="detail__about">
              <h2>About this mission</h2>
              <p>{launch.missionDescription}</p>
            </section>
          </>
        )}

        {update && (
          <section class="detail__about">
            <h2>{note ? 'Last saved update' : 'Latest update'}</h2>
            <p>{update.text}</p>
            <p class="detail__updated">{formatLastUpdated(update.at)}</p>
          </section>
        )}

        {webcastOk && launch.webcastUrl && (
          <a class="text-button" href={launch.webcastUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="openInNew" />{launch.webcastLive ? 'Watch live' : 'View mission page'}
          </a>
        )}

        <hr />
        <AskAi launch={launch} isListed={!note || note.isListed} />
      </article>
    </>
  );
}
