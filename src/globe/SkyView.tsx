import type { SatRec } from 'satellite.js';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { MessageState } from '../components/MessageState';
import { formatClock } from '../domain';
import { Icon } from '../icons';
import { type Place, compass, placeLabel, sunVector } from '../jellyfish';
import { currentPlace } from '../location';
import { paths } from '../router';
import { setPlace, showToast, useStore } from '../store';
import { describeAge } from './age';
import type { Vec3 } from './math';
import { type CoreData, loadCore, locate, toSatrec } from './orbits';
import { allowMotion, allowedBefore, watchPose } from './orientation';
import { type VisiblePass, isDark, isLit, nextVisiblePass, sightingsByDay } from './passes';
import { type Seen, dayName, isEasy, pair, shortName, targets } from './sightings';
import {
  type Horizon, type Landmark, type Pose, declination, ease, elevationOf, fromAzimuth, guide, horizonAt, landmarks, place2d, sightTo, turned, viewOf,
} from './sky';

type State = 'visible' | 'shadow' | 'daylight';
interface Up { index: number; state: State; elevation: number }

const WHY: Record<State, string> = {
  visible: 'Visible now',
  shadow: "In Earth's shadow, so too dark to see",
  daylight: 'Up there, but the sky is too bright',
};
const TRAIL_SECONDS = 90;
/** Close enough to a pass to get into position for it. */
const SOON_MS = 15 * 60_000;
const INK = { line: 'rgb(200 210 235 / 0.35)', text: 'rgb(225 230 245 / 0.8)', moon: '#f1ead2', planet: '#e8cfa6', star: '#cfd8ef', trail: 'rgb(245 204 133 / 0.55)' };

/** What's over the horizon right now, best first: what you can see, then stations, then the highest. */
function whatIsUp(recs: SatRec[], brilliant: boolean[], horizon: Horizon, now: number): Up[] {
  const sun = sunVector(now) as Vec3;
  const dark = isDark(horizon.ground, sun);
  return recs.flatMap((rec, index): Up[] => {
    const at = locate(rec, now);
    if (!at) return [];
    const elevation = elevationOf(sightTo(at, horizon).direction);
    return elevation <= 0 ? [] : [{ index, elevation, state: !dark ? 'daylight' : isLit(at, sun) ? 'visible' : 'shadow' }];
  }).sort((a, b) => Number(b.state === 'visible') - Number(a.state === 'visible')
    || Number(brilliant[b.index]) - Number(brilliant[a.index]) || b.elevation - a.elevation);
}

const describeNext = (p: VisiblePass, now: number) => `${dayName(p.start, now)} at ${formatClock(p.start)}, look ${compass(p.bearing)}.`;

export function SkyView({ find }: { find?: number }) {
  const place = useStore((s) => s.place);
  const [core, setCore] = useState<CoreData | null>(null);
  const [offline, setOffline] = useState(false);
  const [started, setStarted] = useState(false);
  const [missing, setMissing] = useState(false);
  const [refused, setRefused] = useState(false);
  const [locating, setLocating] = useState(false);

  const load = () => { setOffline(false); loadCore().then(setCore, () => setOffline(true)); };
  useEffect(load, []);

  // Asked and allowed before: go straight in.
  useEffect(() => {
    let current = true;
    void allowedBefore().then((allowed) => { if (allowed && current) void start(); });
    return () => { current = false; };
  }, []);

  async function start() {
    setRefused(!(await allowMotion()));
    setStarted(true);
  }

  async function findMe() {
    setLocating(true);
    try {
      setPlace(await currentPlace());
    } catch {
      showToast("Couldn't get your location. You can type one in Settings.");
    } finally {
      setLocating(false);
    }
  }

  if (missing) {
    return refused ? (
      <MessageState icon="explore" title="Motion sensors are blocked"
        body="Pointing at the sky needs them. Allow motion sensors for this site in your browser's site settings, then reload." />
    ) : <MessageState icon="explore" title="No compass here" body="This needs a phone with a compass, in a browser that shares it. Chrome on Android works best." />;
  }
  if (offline) {
    return (
      <MessageState icon="wifiOff" title="Couldn't load satellite positions" body="Check your connection and try again.">
        <button type="button" class="button" onClick={load}>Try again</button>
      </MessageState>
    );
  }
  if (!place) {
    return (
      <MessageState icon="locationOn" title="Where are you?" body="What's overhead depends on where you're standing.">
        <button type="button" class="button" disabled={locating} onClick={() => void findMe()}>Use my current location</button>
        <a class="text-button" href={paths.location}>Type a place</a>
      </MessageState>
    );
  }
  if (!started) {
    return (
      <MessageState icon="camera" title="Point your phone at the sky"
        body="Satellites, planets, and bright stars are labeled where they are. It uses your camera and compass; the video never leaves your phone.">
        <button type="button" class="button" onClick={() => void start()}>Start</button>
      </MessageState>
    );
  }
  return core ? <Overlay core={core} place={place} find={find} onMissing={() => setMissing(true)} /> : null;
}

function Overlay({ core, place, find, onMissing }: { core: CoreData; place: Place; find?: number; onMissing: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<number, HTMLElement>());
  const raw = useRef<Pose | null>(null);
  const pose = useRef<Pose | null>(null);
  const nudge = useRef(0);
  const [nudged, setNudged] = useState(false);
  const [aimed, setAimed] = useState(false);
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting');
  const [up, setUp] = useState<Up[]>([]);
  const upNow = useRef(up);
  upNow.current = up;
  const [hint, setHint] = useState<string | null>(null);
  const [next, setNext] = useState<Seen | null>(null);

  const { list, wanted, recs, horizon } = useMemo(() => {
    const found = targets(core, Date.now());
    return { list: found.targets, wanted: find === undefined ? -1 : found.elements.id.indexOf(find), recs: found.targets.map((_, i) => toSatrec(found.elements, i)), horizon: horizonAt(place) };
  }, [core, place, find]);
  const [picked, setPicked] = useState(wanted);
  const pickedUp = up.find((u) => u.index === picked);
  // Something asked for by name stays on the card while it's out of sight; a tapped label gives way to what's up.
  const awaited = picked >= 0 && picked === wanted && !pickedUp;
  const focus = awaited ? null : pickedUp ?? up.find((u) => u.state === 'visible') ?? null;
  const [coming, setComing] = useState<VisiblePass | null | undefined>(undefined);
  const inSight = pickedUp?.state === 'visible';
  // A phone put away through a pass comes back to one that's over; so does anyone who stays out past the next one.
  const missed = !!coming && coming.end <= Date.now();
  const nextOver = !!next && next.pass.end <= Date.now();
  useEffect(() => { setComing(picked >= 0 && !inSight ? nextVisiblePass(recs[picked], place, Date.now()) : undefined); }, [picked, inSight, recs, missed]);
  const focusNow = useRef(focus);
  focusNow.current = focus;
  const awaitedNow = useRef<{ index: number; from: number } | null>(null);
  awaitedNow.current = awaited && coming ? { index: picked, from: coming.start } : null;

  // The camera is let go whenever the page is out of sight, and asked for again on return.
  useEffect(() => {
    let stream: MediaStream | null = null;
    let wanted = 0;
    const stop = () => { wanted++; stream?.getTracks().forEach((t) => t.stop()); stream = null; };
    const start = async () => {
      const mine = ++wanted;
      try {
        const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (mine !== wanted) { opened.getTracks().forEach((t) => t.stop()); return; }
        stream = opened;
        if (video.current) { video.current.srcObject = opened; await video.current.play().catch(() => {}); }
        setCamera('on');
      } catch {
        if (mine === wanted) setCamera('off');
      }
    };
    const change = () => { if (document.hidden) stop(); else void start(); };
    void start();
    document.addEventListener('visibilitychange', change);
    return () => { stop(); document.removeEventListener('visibilitychange', change); };
  }, []);

  // Holding a phone up without touching it would otherwise put the screen to sleep.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const hold = () => {
      if (document.hidden) return;
      navigator.wakeLock?.request('screen').then((l) => { if (over) void l.release(); else lock = l; }, () => {});
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => { over = true; void lock?.release(); document.removeEventListener('visibilitychange', hold); };
  }, []);

  useEffect(() => {
    const north = declination(place);
    return watchPose((p) => { raw.current = turned(p, north); setAimed(true); }, onMissing);
  }, [place]);

  useEffect(() => {
    const brilliant = list.map((t) => t.brilliant);
    const look = () => setUp(whatIsUp(recs, brilliant, horizon, Date.now()));
    look();
    const t = setInterval(look, 1_000);
    const h = setInterval(() => {
      const target = focusNow.current;
      const later = awaitedNow.current;
      const soon = later && later.from - Date.now() < SOON_MS ? later : null;
      const at = target ? locate(recs[target.index], Date.now()) : soon && locate(recs[soon.index], soon.from);
      setHint(at && pose.current ? guide(sightTo(at, horizon).direction, turned(pose.current, nudge.current)) ?? (target ? 'Right in front of you' : 'It will appear in front of you') : null);
    }, 300);
    return () => { clearInterval(t); clearInterval(h); };
  }, [recs]);

  // Later, so the camera and labels appear first.
  useEffect(() => {
    const t = setTimeout(() => {
      const now = Date.now();
      for (const day of sightingsByDay(recs, place, now)) {
        const first = pair(day, list).find((s) => s.pass.start > now && isEasy(s));
        if (first) { setNext(first); return; }
      }
      setNext(null);
    }, 600);
    return () => clearTimeout(t);
  }, [recs, nextOver]);

  useEffect(() => {
    let frame = 0;
    let last = 0;
    let marks: Landmark[] = [];
    let marked = 0;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const [c, screenBox] = [canvas.current, root.current];
      if (!c || !screenBox || !raw.current) return;
      pose.current = ease(pose.current, raw.current, 1 - Math.exp(-Math.min(100, time - last) / 110));
      last = time;
      const facing = turned(pose.current, nudge.current);
      const [width, height] = [screenBox.clientWidth, screenBox.clientHeight];
      const view = viewOf(width, height, video.current?.videoWidth, video.current?.videoHeight);
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== Math.round(width * ratio) || c.height !== Math.round(height * ratio)) { c.width = Math.round(width * ratio); c.height = Math.round(height * ratio); }
      const g = c.getContext('2d')!;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      const spot = (d: Vec3) => place2d(d, facing, view);
      const inside = (p: [number, number] | null): p is [number, number] => p !== null && p[0] > -40 && p[0] < width + 40 && p[1] > -40 && p[1] < height + 40;
      const trace = (points: ([number, number] | null)[]) => {
        g.beginPath();
        points.forEach((p, i) => { if (!p) return; if (i && points[i - 1]) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
        g.stroke();
      };

      g.lineWidth = 1;
      g.strokeStyle = INK.line;
      trace(Array.from({ length: 121 }, (_, i) => spot(fromAzimuth(i * 3, 0))));
      g.font = '500 13px Inter, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = INK.text;
      for (let a = 0; a < 360; a += 45) {
        const p = spot(fromAzimuth(a, 0));
        const name = compass(a);
        if (inside(p)) g.fillText(name[0].toUpperCase() + name.slice(1), p[0], p[1] - 8);
      }

      const now = Date.now();
      if (now - marked > 5_000) { marks = landmarks(horizon, now); marked = now; }
      g.textAlign = 'left';
      for (const m of marks) {
        const p = spot(m.direction);
        if (!inside(p)) continue;
        g.fillStyle = INK[m.kind];
        g.beginPath();
        g.arc(p[0], p[1], m.kind === 'moon' ? 9 : m.kind === 'planet' ? 3.5 : 2, 0, 7);
        if (m.kind === 'moon') { g.strokeStyle = INK.moon; g.lineWidth = 1.5; g.stroke(); } else g.fill();
        g.globalAlpha = m.kind === 'star' ? 0.65 : 0.9;
        g.fillText(m.name, p[0] + (m.kind === 'moon' ? 14 : 8), p[1] + 4);
        g.globalAlpha = 1;
      }

      g.strokeStyle = INK.trail;
      g.lineWidth = 1.5;
      for (const { index, state } of upNow.current) {
        const look = (at: number) => { const p = locate(recs[index], at); return p && spot(sightTo(p, horizon).direction); };
        const p = look(now);
        const label = labels.current.get(index);
        if (label) {
          label.style.visibility = inside(p) ? 'visible' : 'hidden';
          if (inside(p)) label.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
        }
        if (inside(p) && (state === 'visible' || index === focusNow.current?.index)) trace(Array.from({ length: 10 }, (_, i) => look(now + (i * TRAIL_SECONDS * 1000) / 9)));
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [recs]);

  const drag = useRef<{ id: number; x: number } | null>(null);
  const seen = up.filter((u) => u.state === 'visible').length;
  const now = Date.now();
  const age = describeAge(core.updated, now, focus ? 'labels' : 'times');
  return (
    <div class="sky" ref={root}
      onPointerDown={(e) => { if (!(e.target as Element).closest('button, a')) { drag.current = { id: e.pointerId, x: e.clientX }; } }}
      onPointerMove={(e) => {
        if (drag.current?.id !== e.pointerId || !root.current) return;
        const { focal } = viewOf(root.current.clientWidth, root.current.clientHeight, video.current?.videoWidth, video.current?.videoHeight);
        const lift = pose.current ? Math.max(0.3, Math.cos((elevationOf(pose.current.ahead) * Math.PI) / 180)) : 1;
        nudge.current -= ((e.clientX - drag.current.x) / focal / lift) * (180 / Math.PI);
        drag.current.x = e.clientX;
        if (!nudged) setNudged(true);
      }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <video ref={video} class="sky__video" muted playsInline autoplay aria-hidden="true" />
      <canvas ref={canvas} class="sky__canvas" aria-hidden="true" />
      <div class="globe__markers">
        {up.map((u) => (
          <button key={list[u.index].name + u.index} type="button" aria-pressed={focus?.index === u.index}
            class={`globe-mark globe-mark--station sky-mark${u.state === 'visible' ? ' is-visible' : ''}`}
            ref={(el) => { if (el) labels.current.set(u.index, el); else labels.current.delete(u.index); }}
            onClick={() => setPicked(u.index)}><span>{shortName(list[u.index])}</span></button>
        ))}
      </div>
      <div class="sky__card">
        {!aimed ? <p role="status">Finding north…</p> : focus ? (
          <>
            <h2>{list[focus.index].name}</h2>
            <p>{[list[focus.index].kind, WHY[focus.state]].join(' · ')}</p>
            {picked === focus.index && focus.state !== 'visible' && coming && <p>{describeNext(coming, now)}</p>}
            <p class="sky__guide"><Icon name="explore" />{hint}</p>
          </>
        ) : awaited ? (
          <>
            <h2>{list[picked].name}</h2>
            <p>{coming ? describeNext(coming, now) : coming === null ? `Can't be seen from ${placeLabel(place)} in the next two weeks.` : "Hasn't risen yet"}</p>
            {hint && <p class="sky__guide"><Icon name="explore" />{hint}</p>}
          </>
        ) : (
          <>
            <h2>Nothing to see right now</h2>
            {next && <p>Next: {next.target.name}. {describeNext(next.pass, now)}</p>}
          </>
        )}
        {aimed && seen > 1 && <p class="hint">{seen} visible from {placeLabel(place)} right now</p>}
        {aimed && age && <p class="hint">{age}</p>}
        {camera === 'off' && <p class="hint">The camera is blocked, so this is the sky without it. You can allow it in your browser's site settings.</p>}
        <p class="hint">
          {nudged ? <button type="button" class="text-button" onClick={() => { nudge.current = 0; setNudged(false); }}>Undo adjustment</button>
            : 'Not lined up? Drag sideways to match the Moon or a star.'}
        </p>
      </div>
    </div>
  );
}
