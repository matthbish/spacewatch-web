import { useEffect, useMemo, useRef } from 'preact/hooks';
import { skyAt } from '../clouds';
import { CloudNote } from '../components/CloudNote';
import { formatClock } from '../domain';
import { compass, heightInSky } from '../jellyfish';
import { updateSettings } from '../store';
import { useClouds } from '../useClouds';
import { describeAge } from './age';
import { type Seen, byDate, dayName, isEasy } from './sightings';

/** Everything to look up for, soonest first. */
export function Sightings({ updated, seen, searching, now, placeName, all, onAll, onChoose }: {
  updated: number; seen: Seen[]; searching: boolean; now: number; placeName: string; all: boolean; onAll: (all: boolean) => void; onChoose: (seen: Seen) => void;
}) {
  const minute = Math.floor(now / 60_000);
  // Hundreds of rows, and the globe redraws its panels every second.
  const listed = useMemo(() => seen.filter((s) => s.pass.end > now && (all || isEasy(s))), [seen, all, minute]);
  const clouds = useClouds(listed[0]?.pass.start ?? null);
  const list = useMemo(() => byDate(listed).map((day) => (
    <section key={day.date}>
      <h3 class="globe-subhead">{dayName(day.at, now)}</h3>
      <ul class="globe-list">
        {day.seen.map((s) => {
          const sky = skyAt(clouds.forecast, s.pass.start, now);
          return <li key={`${s.target.layer}-${s.target.index}-${s.pass.start}`}><button type="button" onClick={() => onChoose(s)}>
            <span class="sightings__time">{s.pass.start <= now ? 'Now' : formatClock(s.pass.start)}</span>
            <span class="globe-list__main">
              {s.target.name}
              <small>Look {compass(s.pass.bearing)} · {heightInSky(s.pass.elevation)}</small>
              {s.target.kind !== 'Satellite' && !s.target.brilliant && <small>{s.target.kind}</small>}
            </span>
            {sky && <span class="sightings__sky-word">{sky}</span>}
          </button></li>;
        })}
      </ul>
    </section>
  )), [listed, clouds.forecast]);
  const age = describeAge(updated, now, 'times');
  // Turning clouds on replaces the button that had focus with the line saying where they come from.
  const cloudNote = useRef<HTMLParagraphElement>(null);
  const turnedOn = useRef(false);
  useEffect(() => {
    if (turnedOn.current) cloudNote.current?.focus({ preventScroll: true });
    turnedOn.current = false;
  }, [clouds.on]);
  return (
    <>
      <p class="hint">From {placeName}, without a telescope. Space stations outshine the stars; the rest look like a faint star gliding by.</p>
      {age && <p class="hint">{age}</p>}
      {clouds.on ? <CloudNote clouds={clouds} focusRef={cloudNote} /> : (
        <p class="hint">
          Clouds aren't considered.{' '}
          <button type="button" class="link-button" onClick={() => { turnedOn.current = true; updateSettings({ cloudForecast: true }); }}>Add a cloud forecast</button>{' '}
          (sends your rough location to Open-Meteo).
        </p>
      )}
      <div class="setting-row">
        <label for="sightings-all" class="setting-row__text"><span>Harder to spot</span><small id="sightings-all-desc">Add lower passes and spent rocket stages</small></label>
        <input id="sightings-all" type="checkbox" role="switch" class="switch" aria-describedby="sightings-all-desc" checked={all}
          onChange={(e) => onAll(e.currentTarget.checked)} />
      </div>
      {list}
      {searching ? <p class="hint" role="status">Checking the next two weeks…</p>
        : <>
          {list.length === 0 && <p class="hint">Nothing in the next two weeks.</p>}
          {!age && <p class="hint">Times more than a week out can shift by a few minutes.</p>}
        </>}
    </>
  );
}
