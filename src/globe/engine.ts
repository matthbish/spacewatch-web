import type { SatRec } from 'satellite.js';
import { type Place, sunVector } from '../jellyfish';
import dayPhoto from './assets/earth-day.webp';
import nightPhoto from './assets/earth-night.webp';
import { Controls } from './controls';
import {
  type Camera, MAX_DISTANCE, type Projection, type Vec3, clamp, fromLatLon, isHidden, length, projection, spin, toLatLon, toScreen, wrapDegrees,
} from './math';
import { type Elements, type LayerId, earthAngle, isStationPart, locate, orbitSegments, periodMinutes, toSatrec, toSegments } from './orbits';
import type { Sighting, VisiblePass } from './passes';
import { type LineSet, type PointLayer, Renderer, type Tint } from './renderer';
import { StateTrack, glide, stepFor } from './track';
import type { WorkerReply, WorkerRequest } from './worker';

interface Moment { buffer: WebGLBuffer; data: Float32Array }
interface Layer { elements: Elements; visible: boolean; track: StateTrack<Moment> }
interface Marker { element: HTMLElement; where: (now: number) => Vec3 | null }
export interface Pick { layer: LayerId; index: number }

/** Drawn in this order, so the rarest things end up on top. The colors double as the key in the UI. */
export const LAYER_STYLE: Record<LayerId, { tint: Tint; size: number; reach: number }> = {
  debris: { tint: [0.80, 0.50, 0.45, 0.8], size: 1.7, reach: 0 },
  active: { tint: [0.70, 0.74, 0.80, 0.8], size: 1.7, reach: 0 },
  starlink: { tint: [0.45, 0.60, 0.98, 0.75], size: 1.7, reach: 0 },
  gps: { tint: [0.55, 0.86, 0.72, 1], size: 4, reach: 5 },
  bright: { tint: [0.95, 0.95, 0.90, 1], size: 3, reach: 4 },
  stations: { tint: [0.96, 0.80, 0.52, 1], size: 6, reach: 9 },
};
const ORDER = Object.keys(LAYER_STYLE) as LayerId[];
const WARM: Tint = [0.96, 0.80, 0.52, 0.9];
const PICK_RADIUS = 20;
const IDLE_MS = 100;
const FLIGHT_MS = 900;

export class Engine {
  camera: Camera;
  private renderer!: Renderer;
  private controls: Controls;
  private worker: Worker;
  private layers = new Map<LayerId, Layer>();
  private markers = new Map<string, Marker>();
  private photos: [ImageBitmap, ImageBitmap] | null = null;
  private outlines: { land: Float32Array; borders: Float32Array } | null = null;
  private fixedLines: { data: Float32Array; tint: Tint; width: number; buffer: WebGLBuffer | null }[] = [];
  private paths: Float32Array | null = null;
  private pathBuffer: WebGLBuffer | null = null;
  private selected: { rec: SatRec; drawnAt: number; buffer: WebGLBuffer | null; count: number } | null = null;
  private group: SatRec[] = [];
  private groupBuffer: WebGLBuffer | null = null;
  private clock = { real: performance.now(), at: Date.now(), speed: 1 };
  private lift = { now: 0, goal: 0 };
  private flight: { from: Camera; to: Camera; start: number } | null = null;
  private frame = 0;
  private lastFrame = 0;
  private dirty = true;
  private lost = false;
  private passes = new Map<string, (pass: VisiblePass | null) => void>();
  private search: { key: string; found: (sightings: Sighting[], done: boolean) => void } | null = null;
  private stop = new AbortController();
  private resize: ResizeObserver;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private canvas: HTMLCanvasElement, start: Camera, private on: { picked: (pick: Pick | null) => void; failed: (why: 'graphics' | 'loading') => void }) {
    this.camera = start;
    // First, because it throws where there's no 3D, before anything needs cleaning up.
    this.renderer = new Renderer(canvas);
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.controls = new Controls(canvas, {
      camera: () => this.camera,
      moved: (camera) => { this.flight = null; this.camera = camera; this.dirty = true; },
      tapped: (x, y) => this.on.picked(this.pick(x, y)),
    }, this.calm);
    this.worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => this.answered(data);
    this.worker.onerror = () => this.on.failed('loading');
    const { signal } = this.stop;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }, { signal });
    canvas.addEventListener('webglcontextrestored', () => this.restore(), { signal });
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(canvas);
    this.fit();
    void this.loadPhotos();
    this.frame = requestAnimationFrame(this.tick);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.stop.abort();
    this.resize.disconnect();
    this.controls.dispose();
    this.worker.terminate();
    this.renderer.dispose();
  }

  // ---- Time --------------------------------------------------------------------------------------

  /** The moment being shown. At normal speed it's the real time, so a sleeping tab can't drift. */
  now(): number {
    const { real, at, speed } = this.clock;
    return speed === 1 ? Date.now() : at + (performance.now() - real) * speed;
  }

  /** Speeding up continues from the moment shown; going back to 1 returns to the present. */
  setSpeed(speed: number) {
    this.clock = { real: performance.now(), at: this.now(), speed };
    this.dirty = true;
  }

  // ---- Contents ----------------------------------------------------------------------------------

  has(id: LayerId) { return this.layers.has(id); }

  addLayer(id: LayerId, elements: Elements) {
    this.send({ type: 'load', layer: id, elements });
    const track = new StateTrack<Moment>(
      (time) => this.send({ type: 'states', layer: id, time }),
      // Buffers from before a graphics reset are already gone.
      (moment) => { if (!this.lost) this.renderer.release(moment.buffer); },
    );
    this.layers.set(id, { elements, visible: true, track });
  }

  show(id: LayerId, visible: boolean) {
    const layer = this.layers.get(id);
    if (layer) layer.visible = visible;
    this.dirty = true;
  }

  setOutlines(land: Vec3[][], borders: Vec3[][]) {
    this.outlines = { land: toSegments(land), borders: toSegments(borders) };
    this.fixedLines = [
      { data: this.outlines.land, tint: [0.75, 0.82, 0.95, 0.34], width: 0.8, buffer: null },
      { data: this.outlines.borders, tint: [0.75, 0.82, 0.95, 0.16], width: 0.7, buffer: null },
    ];
    this.dirty = true;
  }

  /** Rings one satellite and draws its orbit. */
  select(rec: SatRec | null) {
    if (this.selected?.buffer) this.renderer.release(this.selected.buffer);
    this.selected = rec && { rec, drawnAt: Number.NEGATIVE_INFINITY, buffer: null, count: 0 };
    this.dirty = true;
  }

  /** Lights up everything from one launch. */
  highlight(recs: SatRec[]) { this.group = recs; this.dirty = true; }

  setPaths(lines: Vec3[][] | null) {
    if (this.pathBuffer) this.renderer.release(this.pathBuffer);
    this.pathBuffer = null;
    this.paths = lines && toSegments(lines);
    this.dirty = true;
  }

  setMarker(id: string, element: HTMLElement | null, where?: Marker['where']) {
    if (element && where) this.markers.set(id, { element, where });
    else this.markers.delete(id);
    this.dirty = true;
  }

  /** Fraction of the height covered by a panel at the bottom. */
  setCovered(fraction: number) { this.lift.goal = clamp(fraction, 0, 0.7) / 2; this.dirty = true; }

  zoom(factor: number) { this.controls.zoom(factor); }

  /** Swings around to face a point, backing off far enough to see it if it's high up. */
  flyTo(target: Vec3, distance = this.camera.distance) {
    const [lat, lon] = toLatLon(target);
    const height = length(target);
    const to = { lat: clamp(lat, -70, 70), lon, distance: clamp(Math.max(distance, height > 1.01 ? height * 1.45 + 0.75 : 0), 1.6, MAX_DISTANCE) };
    this.controls.halt();
    if (this.calm) { this.camera = to; this.flight = null; } else this.flight = { from: this.camera, to, start: performance.now() };
    this.dirty = true;
  }

  nextPass(elements: Elements, index: number, place: Place): Promise<VisiblePass | null> {
    const key = `${elements.id[index]}:${place.lat}:${place.lon}:${Date.now()}`;
    const one = Object.fromEntries(Object.entries(elements).map(([k, v]) => [k, [v[index]]])) as unknown as Elements;
    return new Promise((resolve) => {
      this.passes.set(key, resolve);
      this.send({ type: 'pass', key, elements: one, index: 0, place, from: Date.now() });
    });
  }

  /** Everything visible from a place, delivered a day at a time. A new search replaces the last. */
  findSightings(elements: Elements, place: Place, found: (sightings: Sighting[], done: boolean) => void) {
    const from = Date.now();
    const key = `${place.lat}:${place.lon}:${from}`;
    this.search = { key, found };
    this.send({ type: 'sightings', key, elements, place, from });
  }

  // ---- Drawing -----------------------------------------------------------------------------------

  private send(message: WorkerRequest) { this.worker.postMessage(message); }

  private answered(m: WorkerReply) {
    if (m.type === 'pass') {
      this.passes.get(m.key)?.(m.pass);
      this.passes.delete(m.key);
    } else if (m.type === 'sightings') {
      if (this.search?.key === m.key) this.search.found(m.sightings, m.done);
    } else {
      this.layers.get(m.layer)?.track.receive(m.time, { buffer: this.renderer.upload(m.data), data: m.data });
      this.dirty = true;
    }
  }

  private async loadPhotos() {
    try {
      const get = async (url: string) => createImageBitmap(await (await fetch(url, { signal: this.stop.signal })).blob());
      this.photos = await Promise.all([get(dayPhoto), get(nightPhoto)]);
      this.renderer.setPhotos(...this.photos);
      this.canvas.dataset.photos = 'ready';
      this.dirty = true;
    } catch {
      // Without them the globe is a plain sphere with coastlines, which still works.
    }
  }

  /** Phones drop graphics memory when an app is in the background; put everything back. */
  private restore() {
    try {
      this.renderer = new Renderer(this.canvas);
    } catch {
      this.on.failed('graphics');
      return;
    }
    if (this.photos) this.renderer.setPhotos(...this.photos);
    for (const layer of this.layers.values()) layer.track.clear();
    for (const l of this.fixedLines) l.buffer = null;
    this.pathBuffer = null;
    this.groupBuffer = null;
    if (this.selected) Object.assign(this.selected, { buffer: null, drawnAt: Number.NEGATIVE_INFINITY });
    this.lost = false;
    this.dirty = true;
  }

  private ratio = () => Math.min(2, window.devicePixelRatio || 1);

  private fit() {
    const ratio = this.ratio();
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    this.dirty = true;
  }

  private view = (): Projection => projection(this.camera, this.canvas.clientWidth || 1, this.canvas.clientHeight || 1, this.lift.now);

  private animate(time: number, elapsed: number): boolean {
    let moving = this.controls.active;
    this.controls.coast(elapsed);
    if (this.flight) {
      const t = Math.min(1, (time - this.flight.start) / FLIGHT_MS);
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const { from, to } = this.flight;
      this.camera = {
        lat: from.lat + (to.lat - from.lat) * ease,
        lon: wrapDegrees(from.lon + wrapDegrees(to.lon - from.lon) * ease),
        distance: from.distance + (to.distance - from.distance) * ease,
      };
      if (t === 1) this.flight = null;
      moving = true;
    }
    const gap = this.lift.goal - this.lift.now;
    if (Math.abs(gap) > 0.0005) {
      this.lift.now = this.calm ? this.lift.goal : this.lift.now + gap * (1 - Math.exp(-elapsed / 90));
      moving = true;
    }
    return moving;
  }

  private tick = (time: number) => {
    this.frame = requestAnimationFrame(this.tick);
    if (this.lost) return;
    // At normal speed nothing moves a whole pixel in this long, so don't drain the battery.
    const busy = this.dirty || this.controls.active || this.flight !== null || this.clock.speed !== 1;
    const elapsed = Math.min(100, time - this.lastFrame);
    if (!busy && time - this.lastFrame < IDLE_MS) return;
    this.lastFrame = time;
    this.dirty = false;
    if (this.animate(time, elapsed)) this.dirty = true;
    this.draw();
  };

  private draw() {
    const now = this.now();
    const view = this.view();
    const angle = earthAngle(now);
    const lines: LineSet[] = this.fixedLines.map((l) => ({
      buffer: (l.buffer ??= this.renderer.upload(l.data)), count: l.data.length / 6, tint: l.tint, width: l.width,
    }));
    if (this.paths) lines.push({ buffer: (this.pathBuffer ??= this.renderer.upload(this.paths)), count: this.paths.length / 6, tint: WARM, width: 1.6 });
    if (this.selected) {
      const s = this.selected;
      // An orbit slowly swings around, so one drawn long ago would no longer pass through its satellite.
      if (Math.abs(now - s.drawnAt) > periodMinutes(s.rec) * 30_000) {
        if (s.buffer) this.renderer.release(s.buffer);
        const segments = orbitSegments(s.rec, now);
        Object.assign(s, { buffer: this.renderer.upload(segments), count: segments.length / 6, drawnAt: now });
      }
      lines.push({ buffer: s.buffer!, count: s.count, tint: WARM, width: 1.5, turn: spin(angle) });
    }

    const points: PointLayer[] = [];
    let drawn = 0;
    for (const id of ORDER) {
      const layer = this.layers.get(id);
      const span = layer?.visible ? layer.track.at(now, stepFor(this.clock.speed)) : null;
      if (!layer || !span) continue;
      const { tint, size } = LAYER_STYLE[id];
      const count = layer.elements.id.length;
      drawn += count;
      points.push({ from: span.from.buffer, to: span.to.buffer, count, progress: span.progress, seconds: span.seconds, tint, size });
    }
    if (this.group.length) {
      const data = new Float32Array(this.group.length * 6);
      this.group.forEach((rec, i) => { const p = locate(rec, now); if (p) data.set(p, i * 6); });
      if (this.groupBuffer) this.renderer.release(this.groupBuffer);
      this.groupBuffer = this.renderer.upload(data);
      points.push({ from: this.groupBuffer, to: this.groupBuffer, count: this.group.length, progress: 0, seconds: 0, tint: WARM, size: 6 });
    }
    this.renderer.draw({ projection: view, sun: sunVector(now), stars: spin(angle), lines, points, pixelRatio: this.ratio() });
    this.placeMarkers(view, now);
    this.canvas.dataset.drawn = String(drawn);
  }

  private placeMarkers(view: Projection, now: number) {
    for (const { element, where } of this.markers.values()) {
      const p = where(now);
      const at = p && !isHidden(view.eye, p) ? toScreen(view, p) : null;
      const visible = at !== null && at[0] > -20 && at[0] < view.width + 20 && at[1] > -20 && at[1] < view.height + 20;
      element.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) element.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px)`;
    }
  }

  private pick(x: number, y: number): Pick | null {
    const now = this.now();
    const view = this.view();
    let best: (Pick & { score: number }) | null = null;
    for (const id of ORDER) {
      const layer = this.layers.get(id);
      const span = layer?.visible ? layer.track.at(now, stepFor(this.clock.speed)) : null;
      if (!layer || !span) continue;
      const { reach } = LAYER_STYLE[id];
      for (let i = 0; i < layer.elements.id.length; i++) {
        if (id === 'stations' && isStationPart(layer.elements.name[i])) continue;
        const p = glide(span.from.data, span.to.data, i * 6, span.progress, span.seconds);
        if (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] < 1) continue;
        const at = toScreen(view, p);
        if (!at) continue;
        const away = Math.hypot(at[0] - x, at[1] - y);
        const score = away - reach;
        if (away < PICK_RADIUS + reach && (!best || score < best.score) && !isHidden(view.eye, p)) best = { layer: id, index: i, score };
      }
    }
    return best && { layer: best.layer, index: best.index };
  }

  satrec(id: LayerId, index: number): SatRec { return toSatrec(this.layers.get(id)!.elements, index); }
}

/** Far enough back to see the whole globe. */
export const HOME_DISTANCE = 3.3;

export const startCamera = (place: Place | null): Camera => ({
  lat: clamp(place?.lat ?? 20, -60, 60),
  // Without a saved place, the time zone is a good enough guess at which side of the world to show.
  lon: place?.lon ?? wrapDegrees(-new Date().getTimezoneOffset() / 4),
  distance: HOME_DISTANCE,
});

export const placePoint = (place: Place) => fromLatLon(place.lat, place.lon, 1.002);
