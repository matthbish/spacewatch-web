import { useMemo } from 'preact/hooks';
import { formatClock } from '../domain';
import { compass, heightInSky } from '../jellyfish';
import { type Seen, byDate, dayName, isEasy } from './sightings';

/** Everything to look up for, soonest first. */
export function Sightings({ seen, searching, now, placeName, all, onAll, onChoose }: {
  seen: Seen[]; searching: boolean; now: number; placeName: string; all: boolean; onAll: (all: boolean) => void; onChoose: (seen: Seen) => void;
}) {
  const minute = Math.floor(now / 60_000);
  // Hundreds of rows, and the globe redraws its panels every second.
  const list = useMemo(() => byDate(seen.filter((s) => s.pass.end > now && (all || isEasy(s)))).map((day) => (
    <section key={day.date}>
      <h3 class="globe-subhead">{dayName(day.at, now)}</h3>
      <ul class="globe-list">
        {day.seen.map((s) => (
          <li key={`${s.target.layer}-${s.target.index}-${s.pass.start}`}><button type="button" onClick={() => onChoose(s)}>
            <span class="sightings__time">{s.pass.start <= now ? 'Now' : formatClock(s.pass.start)}</span>
            <span class="globe-list__main">
              {s.target.name}
              <small>Look {compass(s.pass.bearing)} · {heightInSky(s.pass.elevation)}</small>
              {s.target.kind !== 'Satellite' && !s.target.brilliant && <small>{s.target.kind}</small>}
            </span>
          </button></li>
        ))}
      </ul>
    </section>
  )), [seen, all, minute]);
  return (
    <>
      <p class="hint">From {placeName}, without a telescope. Space stations outshine the stars; the rest look like a faint star gliding by.</p>
      <div class="setting-row">
        <label for="sightings-all" class="setting-row__text"><span>Harder to spot</span><small id="sightings-all-desc">Add lower passes and spent rocket stages</small></label>
        <input id="sightings-all" type="checkbox" role="switch" class="switch" aria-describedby="sightings-all-desc" checked={all}
          onChange={(e) => onAll(e.currentTarget.checked)} />
      </div>
      {list}
      {searching ? <p class="hint" role="status">Checking the next two weeks…</p>
        : <p class="hint">{list.length === 0 ? 'Nothing in the next two weeks. ' : ''}Times more than a week out can shift by a few minutes. Clouds aren't considered.</p>}
    </>
  );
}
