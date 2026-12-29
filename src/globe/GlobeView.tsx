import type { SatRec } from 'satellite.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { downloadCalendar } from '../calendar';
import { skyAt } from '../clouds';
import { CloudNote } from '../components/CloudNote';
import { CouldNotLoad } from '../components/CouldNotLoad';
import { CountdownText } from '../components/CountdownText';
import { describeDataStatus } from '../components/DataStatusBanner';
import { GlobePanel } from '../components/GlobePanel';
import { MessageState } from '../components/MessageState';
import { type Launch, formatClock, formatLastUpdated, formatNet, hasClockTime, upcomingOnly, zeroLabel } from '../domain';
import { Icon } from '../icons';
import { type Place, flightPaths, formatDistance, placeLabel } from '../jellyfish';
import { currentPlace } from '../location';
import { isPhone } from '../platform';
import { paths } from '../router';
import { dataStatus, getState, setPlace, showToast, useNow, useStore } from '../store';
import { useClouds } from '../useClouds';
import { about } from './about';
import { describeAge, orbitsAreOld } from './age';
import { Engine, HOME_DISTANCE, LAYER_STYLE, placePoint, startCamera } from './engine';
import { LAYERS, ON_AT_FIRST, SPEEDS, searchNames, splitName } from './layers';
import { type Camera, type Vec3, fromLatLon } from './math';
import {
  type CoreData, EARTH_KM, type Elements, type LaunchGroup, type LayerId, type RecentData, describeKind, describeOrbit, displayName,
  flightFacts, launchYear, loadCore, loadLayer, loadRecent, locate, toSatrec,
} from './orbits';
import { passCalendar } from './passCalendar';
import type { VisiblePass } from './passes';
import { Sightings } from './SightingsList';
import { ISS, type Seen, TIANGONG, describeLook, dockedAt, idInSky, isStation, pair, targets, visibleToEye } from './sightings';

type Selection =
  | { kind: 'satellite'; layer: LayerId; index: number; /** The one picked from the list; otherwise the next. */ pass?: VisiblePass }
  | { kind: 'launched'; group: LaunchGroup }
  | { kind: 'upcoming'; launch: Launch };
type Sheet = 'show' | 'launches' | 'sightings' | 'search' | null;
type LayerState = 'off' | 'loading' | 'on' | 'failed';

/** Beside the globe there's nothing to move it out from under. */
const PANEL_BESIDE = '(min-width: 840px), (max-height: 480px)';

/** How the globe was left, so coming back from another tab picks up where it was. Gone on reload. */
let left: { camera: Camera; place: Place | null; on: LayerId[]; open?: { layer: LayerId; id: number; pass?: VisiblePass } } | null = null;

const css = ([r, g, b]: readonly number[]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
const isSamePlace = (a?: Place | null, b?: Place | null) => a?.lat === b?.lat && a?.lon === b?.lon;
const count = (n: number) => n.toLocaleString();

function useEverySecond(): number {
  const [n, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((v) => v + 1), 1_000);
    return () => clearInterval(t);
  }, []);
  return n;
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return value ? <div class="detail-row"><dt>{label}</dt><dd>{value}</dd></div> : null;
}

function describePass(p: VisiblePass, bright: boolean): string {
  const today = new Date().toDateString() === new Date(p.start).toDateString();
  const day = today ? 'Today' : new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(p.start);
  return `${day} at ${formatClock(p.start)}. ${describeLook(p, bright)}`;
}

/** When to look up for something bright enough to see. */
function NextPass({ engine, elements, updated, index, place, chosen }: {
  engine: Engine; elements: Elements; updated?: number; index: number; place: Place | null; chosen?: VisiblePass;
}) {
  const [pass, setPass] = useState<VisiblePass | null | undefined>(chosen);
  const clouds = useClouds(place && pass ? pass.start : null);
  const over = !!pass && pass.end <= Date.now();
  const age = describeAge(updated, Date.now(), 'times');
  const [searches, setSearches] = useState(0);
  useEffect(() => { if (over) setSearches((n) => n + 1); }, [over]);
  useEffect(() => {
    if (!place) return;
    if (chosen && chosen.end > Date.now()) { setPass(chosen); return; }
    let current = true;
    setPass(undefined);
    void engine.nextPass(elements, index, place).then((p) => { if (current) setPass(p); });
    return () => { current = false; };
  }, [elements, index, place, chosen, searches]);
  return (
    <div class="detail-row" data-testid="next-pass">
      <dt>See it yourself</dt>
      <dd>
        {!place ? <a href={paths.location}>Set your location to find out when</a>
          : pass === undefined ? 'Checking…'
            : pass ? describePass(pass, isStation(elements.id[index])) : `Not from ${place.name} in the next two weeks.`}
        {place && pass && age && <p class="hint">{age}</p>}
        {place && pass && <CloudNote clouds={clouds} sky={skyAt(clouds.forecast, pass.start, Date.now())} />}
        {place && pass && isPhone() && (
          <a class="button button--tonal globe-facts__sky" href={paths.findInSky(idInSky(elements, index, engine.now()))}><Icon name="camera" />Find it in the sky</a>
        )}
        {place && pass && pass.start > Date.now() && (
          <button type="button" class="text-button globe-facts__calendar" onClick={() => downloadCalendar(
            passCalendar(elements, updated, index, pass, place, `${location.origin}${import.meta.env.BASE_URL}`), 'satellite-pass.ics',
          )}>
            <Icon name="event" />Add to calendar
          </button>
        )}
      </dd>
    </div>
  );
}

function SatelliteFacts({ engine, elements, updated, layer, index, place, docked, pass }: {
  engine: Engine; elements: Elements; updated?: number; layer: LayerId; index: number; place: Place | null; docked: string[]; pass?: VisiblePass;
}) {
  useEverySecond();
  const rec = useMemo(() => toSatrec(elements, index), [elements, index]);
  const facts = flightFacts(rec, engine.now());
  const year = launchYear(elements.designator[index]);
  return (
    <dl class="globe-facts">
      <Fact label="Height" value={facts && formatDistance(facts.heightKm)} />
      <Fact label="Speed" value={facts && `${formatDistance(facts.speedKms * 3600)} an hour`} />
      <Fact label="Circles Earth" value={describeOrbit(rec)} />
      <Fact label="Launched" value={year ? String(year) : null} />
      {docked.length > 0 && <div class="globe-facts__wide"><Fact label="Docked there now" value={docked.join(', ')} /></div>}
      {visibleToEye(layer, elements.name[index], elements.id[index]) && (
        <div class="globe-facts__wide"><NextPass engine={engine} elements={elements} updated={updated} index={index} place={place} chosen={pass} /></div>
      )}
    </dl>
  );
}

export function GlobeView() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [broken, setBroken] = useState<'graphics' | 'loading' | null>(null);
  const [core, setCore] = useState<CoreData | null>(null);
  const [recent, setRecent] = useState<RecentData | null>(null);
  const [recentFailed, setRecentFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [layers, setLayers] = useState<Record<LayerId, LayerState>>({ stations: 'loading', bright: 'loading', gps: 'loading', starlink: 'off', active: 'off', debris: 'off' });
  const [data, setData] = useState<Partial<Record<LayerId, Elements>>>({});
  const [updated, setUpdated] = useState<Partial<Record<LayerId, number>>>({});
  const [selection, setSelection] = useState<Selection | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState('');
  const [speedIndex, setSpeedIndex] = useState(0);
  const layersNow = useRef(layers);
  layersNow.current = layers;
  const openNow = useRef<NonNullable<typeof left>['open']>(undefined);
  const place = useStore((s) => s.place);
  const launches = useStore((s) => s.launches);
  const now = useNow();
  const status = useStore((s) => dataStatus(s, Date.now()));
  const lastRefresh = useStore((s) => s.lastRefresh);
  const scheduleAge = describeDataStatus(status, lastRefresh);
  const recentAge = describeAge(recent?.updated, now, 'positions');

  // ---- Setting up --------------------------------------------------------------------------------

  const startCore = useCallback(async () => {
    setOffline(false);
    setLayers((l) => ({ ...l, stations: 'loading', bright: 'loading', gps: 'loading' }));
    try {
      const loaded = await loadCore();
      const target = engineRef.current;
      if (!target) return;
      for (const id of ON_AT_FIRST) target.addLayer(id, loaded[id as 'stations' | 'bright' | 'gps']);
      setCore(loaded);
      setData((d) => ({ ...d, stations: loaded.stations, bright: loaded.bright, gps: loaded.gps }));
      const state = (id: LayerId): LayerState => (!left || left.on.includes(id) ? 'on' : 'off');
      for (const id of ON_AT_FIRST) target.show(id, state(id) === 'on');
      setLayers((l) => ({ ...l, stations: state('stations'), bright: state('bright'), gps: state('gps') }));
      const open = left?.open;
      const index = open && open.layer in loaded ? loaded[open.layer as 'stations' | 'bright' | 'gps'].id.indexOf(open.id) : -1;
      if (open && index >= 0) {
        const pass = open.pass && open.pass.end > Date.now() && isSamePlace(left?.place, getState().place) ? open.pass : undefined;
        setSelection((s) => s ?? { kind: 'satellite', layer: open.layer, index, pass });
      }
    } catch {
      if (!engineRef.current) return;
      setOffline(true);
      setLayers((l) => ({ ...l, stations: 'failed', bright: 'failed', gps: 'failed' }));
    }
  }, []);

  async function add(id: 'starlink' | 'active' | 'debris', target: Engine) {
    const set = (state: LayerState) => setLayers((l) => ({ ...l, [id]: state }));
    set('loading');
    try {
      const { updated: at, elements } = await loadLayer(id);
      if (engineRef.current !== target) return;
      target.addLayer(id, elements);
      setData((d) => ({ ...d, [id]: elements }));
      setUpdated((u) => ({ ...u, [id]: at }));
      set('on');
    } catch {
      if (engineRef.current === target) set('failed');
    }
  }

  useEffect(() => {
    let made: Engine;
    try {
      made = new Engine(canvas.current!, left && isSamePlace(left.place, place) ? left.camera : startCamera(place), {
        picked: (pick) => { setSheet(null); setSelection(pick && { kind: 'satellite', ...pick }); },
        failed: (why) => { engineRef.current = null; made.dispose(); setBroken(why); },
      });
    } catch {
      setBroken('graphics');
      return;
    }
    engineRef.current = made;
    setEngine(made);
    void startCore();
    for (const id of ['starlink', 'active', 'debris'] as const) if (left?.on.includes(id)) void add(id, made);
    import('../map-data.json').then(({ default: m }) => {
      const decode = (lines: number[][]) => lines.map((deltas) => {
        let [lon, lat] = [0, 0];
        const line: Vec3[] = [];
        for (let i = 0; i < deltas.length; i += 2) line.push(fromLatLon((lat += deltas[i + 1]) / m.scale, (lon += deltas[i]) / m.scale, 1.0012));
        return line;
      });
      if (engineRef.current === made) made.setOutlines(decode(m.land), decode(m.borders));
    }, () => {});
    return () => {
      const wanted = LAYERS.map((l) => l.id).filter((id) => layersNow.current[id] !== 'off');
      left = { camera: made.camera, place: getState().place, on: wanted, open: openNow.current };
      engineRef.current = null;
      made.dispose();
    };
  }, []);

  useEffect(() => {
    if (sheet !== 'launches' || recent || recentFailed) return;
    loadRecent().then(setRecent, () => setRecentFailed(true));
  }, [sheet, recent, recentFailed]);

  function toggle(id: LayerId) {
    if (!engine || layers[id] === 'loading') return;
    const set = (state: LayerState) => setLayers((l) => ({ ...l, [id]: state }));
    if (layers[id] === 'on') {
      engine.show(id, false);
      set('off');
      if (selection?.kind === 'satellite' && selection.layer === id) setSelection(null);
      return;
    }
    if (engine.has(id)) { engine.show(id, true); set('on'); return; }
    if (id === 'stations' || id === 'bright' || id === 'gps') { left = null; void startCore(); return; }
    void add(id, engine);
  }

  // ---- What's selected ---------------------------------------------------------------------------

  const picked = selection?.kind === 'satellite' ? data[selection.layer] : undefined;
  const pickedAbout = selection?.kind === 'satellite' && picked ? about(picked.name[selection.index], picked.id[selection.index]) : null;
  openNow.current = selection?.kind === 'satellite' && picked ? { layer: selection.layer, id: picked.id[selection.index], pass: selection.pass } : undefined;
  const pickedRec = useMemo(
    () => (selection?.kind === 'satellite' && picked ? toSatrec(picked, selection.index) : null), [selection, picked]);
  const group = useMemo(() => {
    if (selection?.kind !== 'launched' || !recent) return [];
    const wanted = new Set(selection.group.objects);
    return recent.recent.id.flatMap((id, i) => (wanted.has(id) ? [{ rec: toSatrec(recent.recent, i), name: recent.recent.name[i] }] : []));
  }, [selection, recent]);

  useEffect(() => {
    if (!engine) return;
    engine.select(pickedRec ?? group[0]?.rec ?? null);
    engine.highlight(group.map((g) => g.rec));
    const tracks = selection?.kind === 'upcoming' ? flightPaths(selection.launch) : null;
    engine.setPaths(tracks && tracks.map((t) => t.map(([lat, lon, km]) => fromLatLon(lat, lon, 1.002 + km / EARTH_KM))));
  }, [engine, selection, pickedRec, group]);

  const spot = useCallback((rec: SatRec) => (at: number) => locate(rec, at), []);
  const face = (rec: SatRec, distance?: number) => {
    const p = engine && locate(rec, engine.now());
    if (p) engine.flyTo(p, distance);
  };
  const [locating, setLocating] = useState(false);
  async function goToPlace() {
    let target = place;
    if (!target) {
      setLocating(true);
      try {
        target = await currentPlace();
        setPlace(target);
      } catch {
        showToast("Couldn't get your location. You can type one in Settings.");
        return;
      } finally {
        setLocating(false);
      }
    }
    engineRef.current?.flyTo(placePoint(target), HOME_DISTANCE);
  }
  function choose(layer: LayerId, index: number, pass?: VisiblePass) {
    setSheet(null);
    setSelection({ kind: 'satellite', layer, index, pass });
    face(toSatrec(data[layer]!, index));
  }
  const [sky, setSky] = useState<{ place: Place; core: CoreData; seen: Seen[]; searching: boolean } | null>(null);
  useEffect(() => {
    if (sheet !== 'sightings' || !engine || !core || !place || (sky?.place === place && sky.core === core)) return;
    const { targets: list, elements } = targets(core, Date.now());
    setSky({ place, core, seen: [], searching: true });
    engine.findSightings(elements, place, (found, done) =>
      setSky((s) => s && { ...s, seen: found.length ? [...s.seen, ...pair(found, list)] : s.seen, searching: !done }));
  }, [sheet, engine, core, place, sky]);
  const sightingsScroll = useRef(0);
  const [allSightings, setAllSightings] = useState(false);
  // A pass picked from the list is only true of the place it was worked out for, which another tab can change.
  const passesFrom = useRef(place);
  useEffect(() => {
    if (!isSamePlace(passesFrom.current, place)) setSelection((s) => (s?.kind === 'satellite' && s.pass ? { ...s, pass: undefined } : s));
    passesFrom.current = place;
  }, [place]);
  // Follows a launch that's open through a refresh; one that leaves the list stays as last known.
  useEffect(() => {
    setSelection((s) => {
      const launch = s?.kind === 'upcoming' && launches.find((l) => l.id === s.launch.id && l.padLat != null && l.padLon != null);
      return launch ? { kind: 'upcoming', launch } : s;
    });
  }, [launches]);
  function chooseSighting({ target, pass }: Seen) {
    if (layers[target.layer] === 'off') toggle(target.layer);
    choose(target.layer, target.index, pass);
  }
  function chooseLaunched(g: LaunchGroup) {
    setSheet(null);
    setSelection({ kind: 'launched', group: g });
    const i = recent!.recent.id.indexOf(g.objects[0]);
    if (i >= 0) face(toSatrec(recent!.recent, i), HOME_DISTANCE);
  }
  function chooseUpcoming(launch: Launch) {
    setSheet(null);
    setSelection({ kind: 'upcoming', launch });
    engine?.flyTo(fromLatLon(launch.padLat!, launch.padLon!), 2.1);
  }

  const landmarks = useMemo(() => {
    const e = core?.stations;
    return e ? [{ id: ISS, label: 'ISS' }, { id: TIANGONG, label: 'Tiangong' }].flatMap(({ id, label }) => {
      const index = e.id.indexOf(id);
      return index < 0 ? [] : [{ label, index, rec: toSatrec(e, index) }];
    }) : [];
  }, [core]);

  const dockedNow = (index: number): string[] => {
    const e = data.stations;
    return e && engine && isStation(e.id[index]) ? dockedAt(e, index, engine.now()).map((i) => titleCase(e.name[i])) : [];
  };

  const upcoming = useMemo(
    () => upcomingOnly(launches, now).filter((l) => l.padLat != null && l.padLon != null && hasClockTime(l)).slice(0, 12), [launches, now]);
  const found = useMemo(() => searchNames(query, LAYERS.flatMap(({ id }) => {
    const e = data[id];
    return e && layers[id] === 'on' ? [{ layer: id, names: e.name.map((_, i) => displayName(e, i)) }] : [];
  })), [query, data, layers]);

  const onHeight = useCallback((pixels: number) => {
    const height = canvas.current?.clientHeight ?? 0;
    engineRef.current?.setCovered(height && !matchMedia(PANEL_BESIDE).matches ? pixels / height : 0);
  }, []);
  // Phone keyboards cover the bottom of the page without resizing it, which would hide the results.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const seen = window.visualViewport;
    if (sheet !== 'search' || !seen) return;
    const measure = () => {
      const bottom = canvas.current?.getBoundingClientRect().bottom ?? 0;
      const covered = seen.scale > 1.01 ? 0 : Math.round(bottom - seen.height - seen.offsetTop);
      setKeyboard(covered > 60 ? covered : 0);
    };
    measure();
    seen.addEventListener('resize', measure);
    seen.addEventListener('scroll', measure);
    return () => { seen.removeEventListener('resize', measure); seen.removeEventListener('scroll', measure); setKeyboard(0); };
  }, [sheet]);
  const mark = (id: string, where: (at: number) => Vec3 | null) => (element: HTMLElement | null) => engineRef.current?.setMarker(id, element, where);

  // A page left open through an update asks for a file that's gone, which only a reload gets past.
  if (broken === 'loading') return <CouldNotLoad title="Globe" />;
  if (broken) {
    return (
      <MessageState icon="public" title="The globe can't be shown here" body="This browser or device doesn't support the 3D graphics it needs. Updating the browser may help." />
    );
  }

  const speed = SPEEDS[speedIndex];
  // What's shown is only as current as the oldest file it came from.
  const oldest = core && Math.min(core.updated, ...LAYERS.flatMap(({ id }) => (layers[id] === 'on' ? updated[id] ?? [] : [])));
  // Closing removes what had focus; the globe is the natural place for it to land.
  const toGlobe = () => canvas.current?.focus({ preventScroll: true });
  const closeSheet = () => { setSheet(null); toGlobe(); };
  const deselect = () => { setSelection(null); toGlobe(); };

  return (
    <>
      <canvas ref={canvas} class="globe__canvas" tabIndex={0} role="img" data-testid="globe-canvas"
        aria-label="Globe with satellites. Arrow keys turn it, plus and minus zoom. Use Search to pick a satellite by name." />

      {engine && (
        <div class="globe__markers">
          {place && (
            <span class="globe-mark globe-mark--place" ref={mark('place', () => placePoint(place))}><span>{placeLabel(place)}</span></span>
          )}
          {layers.stations === 'on' && landmarks.map((l) => (
            <button key={l.label} type="button" class="globe-mark globe-mark--station" ref={mark(l.label, spot(l.rec))}
              onClick={() => { setSheet(null); setSelection({ kind: 'satellite', layer: 'stations', index: l.index }); }}><span>{l.label}</span></button>
          ))}
          {pickedRec && <span class="globe-mark globe-mark--ring" ref={mark('picked', spot(pickedRec))} />}
          {selection?.kind === 'upcoming' && (
            <span class="globe-mark globe-mark--pad" ref={mark('pad', () => fromLatLon(selection.launch.padLat!, selection.launch.padLon!, 1.002))}><span>Launch site</span></span>
          )}
        </div>
      )}

      <div class="globe__zoom">
        <button type="button" class="icon-button" aria-label="Zoom in" onClick={() => engine?.zoom(1 / 1.5)}><Icon name="add" /></button>
        <button type="button" class="icon-button" aria-label="Zoom out" onClick={() => engine?.zoom(1.5)}><Icon name="remove" /></button>
        <button type="button" class="icon-button" aria-label="Go to my location" title="Go to my location" aria-busy={locating} disabled={locating}
          onClick={() => void goToPlace()}><Icon name="myLocation" /></button>
        <button type="button" class={`icon-button${speed.speed !== 1 ? ' is-active' : ''}`} aria-label={`${speed.label}. ${speed.hint}`} title={speed.hint.replace(/^.*\. /, '')}
          onClick={() => { const next = (speedIndex + 1) % SPEEDS.length; setSpeedIndex(next); engine?.setSpeed(SPEEDS[next].speed); }}><Icon name="speed" /></button>
      </div>

      <div class={`globe__dock${keyboard ? ' globe__dock--typing' : ''}`} style={keyboard ? { bottom: `${keyboard}px`, '--keyboard': `${keyboard}px` } : undefined}>
        {speed.speed !== 1 && engine && <Clock engine={engine} rate={speed.label} />}
        {offline && !sheet && !selection && (
          <div class="globe-notice" role="status">
            <p>Couldn't load satellite positions.</p>
            <button type="button" class="text-button" onClick={() => void startCore()}>Try again</button>
          </div>
        )}

        {sheet === 'show' && (
          <GlobePanel title="Show" onClose={closeSheet} onHeight={onHeight}>
            {LAYERS.map((l) => {
              const size = data[l.id]?.id.length ?? core?.counts[l.id];
              return (
                <div key={l.id} class="setting-row">
                  <span class="globe-swatch" style={{ background: css(LAYER_STYLE[l.id].tint) }} />
                  <label for={`layer-${l.id}`} class="setting-row__text">
                    <span>{l.title}{size ? <span class="globe-count"> {count(size)}</span> : null}</span>
                    <small id={`layer-${l.id}-desc`}>
                      {layers[l.id] === 'loading' ? 'Loading…' : layers[l.id] === 'failed' ? "Couldn't load. Tap to try again" : l.subtitle}
                    </small>
                  </label>
                  <input id={`layer-${l.id}`} type="checkbox" role="switch" class="switch" aria-describedby={`layer-${l.id}-desc`}
                    checked={layers[l.id] === 'on' || layers[l.id] === 'loading'} aria-busy={layers[l.id] === 'loading'}
                    onChange={(e) => { e.currentTarget.checked = layers[l.id] === 'on' || layers[l.id] === 'loading'; toggle(l.id); }} />
                </div>
              );
            })}
            {oldest !== null && (
              <p class="hint">
                Orbits updated {formatLastUpdated(oldest)}, from <a href="https://celestrak.org/" target="_blank" rel="noopener noreferrer">CelesTrak</a>.
                {orbitsAreOld(oldest, now) && ' That’s a while ago, so positions may be off.'} Secret satellites aren't published. Earth photos by NASA.
              </p>
            )}
          </GlobePanel>
        )}

        {sheet === 'search' && (
          <GlobePanel title="Search" onClose={closeSheet} onHeight={onHeight}>
            <input class="globe-search" type="search" aria-label="Satellite name" placeholder="Hubble, GPS, Starlink…" autocomplete="off" value={query}
              enterkeyhint="go" onInput={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) choose(found[0].layer, found[0].index); }} />
            <ul class="globe-list" aria-label="Results">
              {found.map((f) => (
                <li key={`${f.layer}-${f.index}`}>
                  <button type="button" onClick={() => choose(f.layer, f.index)}>
                    <span class="globe-swatch" style={{ background: css(LAYER_STYLE[f.layer].tint) }} />
                    <span class="globe-list__main">{f.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            {query.trim().length >= 2 && found.length === 0 && <p class="hint" role="status">Nothing by that name on the globe. Turn on more groups under Show to search them too.</p>}
            {query.trim().length < 2 && <p class="hint">Finds anything that's turned on under Show.</p>}
          </GlobePanel>
        )}

        {sheet === 'sightings' && (
          <GlobePanel title="Sightings" onClose={closeSheet} onHeight={onHeight} scroll={sightingsScroll}>
            {!place ? (
              <>
                <p class="globe-copy">Set your location to list what you can see pass over, and when.</p>
                <button type="button" class="button button--tonal" disabled={locating} onClick={() => void goToPlace()}>Use my current location</button>
                <a class="text-button" href={paths.location}>Type a place</a>
              </>
            ) : !core ? <p class="hint">{offline ? "Couldn't load satellite positions." : 'Loading…'}</p>
              : (
                <>
                  {isPhone() && <a class="button button--tonal sightings__sky" href={paths.sky}><Icon name="camera" />Find them with your camera</a>}
                  <Sightings updated={core.updated} seen={sky?.place === place ? sky.seen : []} searching={sky?.place !== place || sky.searching} now={now} placeName={placeLabel(place)}
                all={allSightings} onAll={setAllSightings} onChoose={chooseSighting} />
                </>
              )}
          </GlobePanel>
        )}

        {sheet === 'launches' && (
          <GlobePanel title="Launches" onClose={closeSheet} onHeight={onHeight}>
            <h3 class="globe-subhead">Where they are now</h3>
            {recentFailed ? (
              <p class="hint">Couldn't load recent launches. <button type="button" class="text-button" onClick={() => setRecentFailed(false)}>Try again</button></p>
            ) : !recent ? <p class="hint">Loading…</p> : (
              <ul class="globe-list" aria-label="Recent launches">
                {recent.launches.map((g) => {
                  const { rocket, mission } = splitName(g.name);
                  return (
                    <li key={g.id}><button type="button" onClick={() => chooseLaunched(g)}>
                      <span class="globe-list__main">{mission}<small>{[rocket, shortDate(g.net)].filter(Boolean).join(' · ')}</small></span>
                      <span class="globe-list__end">{g.objects.length === 1 ? '1 object' : `${g.objects.length} objects`}</span>
                    </button></li>
                  );
                })}
              </ul>
            )}
            {recentAge && <p class="hint">{recentAge}</p>}
            <h3 class="globe-subhead">Going up next</h3>
            {upcoming.length === 0 ? <p class="hint">No launches with a set time right now.</p> : (
              <ul class="globe-list" aria-label="Upcoming launches">
                {upcoming.map((l) => (
                  <li key={l.id}><button type="button" onClick={() => chooseUpcoming(l)}>
                    <span class="globe-list__main">{l.missionName}<small>{[l.rocketName, formatNet(l, true)].filter(Boolean).join(' · ')}</small></span>
                  </button></li>
                ))}
              </ul>
            )}
            {upcoming.length > 0 && scheduleAge && <p class="hint">{scheduleAge}</p>}
          </GlobePanel>
        )}

        {!sheet && engine && selection?.kind === 'satellite' && picked && (
          <GlobePanel title={displayName(picked, selection.index)} subtitle={describeKind(selection.layer, picked.name[selection.index], picked.id[selection.index])}
            onClose={deselect} onHeight={onHeight}>
            {pickedAbout && <p class="globe-copy">{pickedAbout}</p>}
            <SatelliteFacts key={`${picked.id[selection.index]}-${selection.pass?.start}`} engine={engine} elements={picked} updated={core?.updated} layer={selection.layer} index={selection.index} place={place} docked={selection.layer === 'stations' ? dockedNow(selection.index) : []} pass={selection.pass} />
          </GlobePanel>
        )}
        {!sheet && selection?.kind === 'launched' && (
          <GlobePanel title={splitName(selection.group.name).mission} onClose={deselect} onHeight={onHeight}
            subtitle={[splitName(selection.group.name).rocket, `Launched ${shortDate(selection.group.net)}`].filter(Boolean).join(' · ')}>
            <p class="globe-copy">
              {group.length === 1 ? 'One object from this launch is in orbit' : `${group.length} objects from this launch are in orbit`}, lit up on the globe
              {group.length === 1 ? ' with its path.' : ' with the path of one.'} {listNames(group.map((g) => g.name))}
            </p>
            {recentAge && <p class="hint">{recentAge}</p>}
          </GlobePanel>
        )}
        {!sheet && selection?.kind === 'upcoming' && (
          <GlobePanel title={selection.launch.missionName} subtitle={selection.launch.rocketName} onClose={deselect} onHeight={onHeight}>
            <p class="globe-copy">
              {hasClockTime(selection.launch) && (
                <><CountdownText net={selection.launch.net} passed={selection.launch.net <= now} passedLabel={zeroLabel(selection.launch.status)} /> · </>
              )}
              {formatNet(selection.launch)}
            </p>
            <p class="globe-copy">
              {!flightPaths(selection.launch) ? "Its direction isn't known, so only the launch site is marked."
                : flightPaths(selection.launch)!.length > 1 ? 'The lines are the ways it could fly to orbit. The schedule doesn’t say which.' : 'The line is its estimated path to orbit.'}
            </p>
            {scheduleAge && <p class="hint">{scheduleAge}</p>}
            <a class="text-button" href={paths.launch(selection.launch.id)}>Launch details</a>
          </GlobePanel>
        )}

        <div class="globe__bar" role="toolbar" aria-label="Globe">
          <button type="button" class="pill-link" aria-pressed={sheet === 'show'} onClick={() => setSheet(sheet === 'show' ? null : 'show')}><Icon name="layers" />Show</button>
          <button type="button" class="pill-link" aria-pressed={sheet === 'launches'} onClick={() => setSheet(sheet === 'launches' ? null : 'launches')}><Icon name="rocketLaunch" />Launches</button>
          <button type="button" class="pill-link" aria-pressed={sheet === 'sightings'} onClick={() => setSheet(sheet === 'sightings' ? null : 'sightings')}><Icon name="visibility" />Sightings</button>
          <button type="button" class="pill-link" aria-label="Search" aria-pressed={sheet === 'search'} onClick={() => setSheet(sheet === 'search' ? null : 'search')}><Icon name="search" /></button>
        </div>
      </div>
    </>
  );
}

function Clock({ engine, rate }: { engine: Engine; rate: string }) {
  const [at, setAt] = useState(() => engine.now());
  useEffect(() => {
    const t = setInterval(() => setAt(engine.now()), 200);
    return () => clearInterval(t);
  }, [engine]);
  return <p class="globe__clock" data-testid="globe-clock">{new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at)}<span class="globe__rate">{rate}</span></p>;
}

const shortDate = (ms: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(ms);

/** "SOYUZ-MS 29" → "Soyuz-MS 29". */
const titleCase = (name: string) => name.replace(/ \(.*\)$/, '').replace(/[A-Z]{3,}/g, (w) => w[0] + w.slice(1).toLowerCase());

function listNames(names: string[]): string {
  const real = names.filter((n) => !/R\/B|\bDEB\b|^\d{4}-\d{3}|OBJECT/.test(n));
  if (!real.length) return '';
  return real.length > 3 ? `They include ${real.slice(0, 3).join(', ')}.` : `${real.join(', ')}.`;
}
