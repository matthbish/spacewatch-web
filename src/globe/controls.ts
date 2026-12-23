import { type Camera, MAX_DISTANCE, MIN_DISTANCE, clamp, wrapDegrees } from './math';

const TAP_MOVE = 9;
const TAP_MS = 450;
const MAX_LAT = 85;
const KEY_TURN = 12;
export const ZOOM_STEP = 1.35;

export const zoomed = (distance: number, factor: number) =>
  // Zooming scales height above the ground, not distance to the center, so it slows down near the surface.
  clamp(1 + (distance - 1) * factor, MIN_DISTANCE, MAX_DISTANCE);

/** Degrees the globe turns per pixel dragged, so the ground stays under the finger. */
export const degreesPerPixel = (distance: number, narrowSide: number) =>
  Math.min(0.45, ((distance - 1) * 2 * Math.tan((20 * Math.PI) / 180) * 57.3) / narrowSide);

interface Handlers {
  camera: () => Camera;
  moved: (camera: Camera) => void;
  tapped: (x: number, y: number) => void;
}

/** Drag to turn, pinch or scroll to zoom, tap to pick, and the same from a keyboard. */
export class Controls {
  private pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; at: number; moved: boolean } | null = null;
  private speed = { x: 0, y: 0 };
  private lastMove = 0;
  private stop = new AbortController();

  constructor(private canvas: HTMLCanvasElement, private on: Handlers, private calm: boolean) {
    const { signal } = this.stop;
    canvas.addEventListener('pointerdown', this.down, { signal });
    canvas.addEventListener('pointermove', this.move, { signal });
    canvas.addEventListener('pointerup', this.up, { signal });
    canvas.addEventListener('pointercancel', this.cancel, { signal });
    canvas.addEventListener('wheel', this.wheel, { signal, passive: false });
    canvas.addEventListener('keydown', this.key, { signal });
  }

  get active() { return this.pointers.size > 0 || Math.hypot(this.speed.x, this.speed.y) > 0; }

  /** Lets the globe drift to a stop after a flick. */
  coast(ms: number) {
    if (this.pointers.size || (!this.speed.x && !this.speed.y)) return;
    this.turn(this.speed.x * ms, this.speed.y * ms);
    const keep = Math.exp(-ms / 260);
    this.speed.x *= keep;
    this.speed.y *= keep;
    if (Math.hypot(this.speed.x, this.speed.y) < 0.01) this.halt();
  }

  halt() { this.speed = { x: 0, y: 0 }; }

  zoom(factor: number) {
    const c = this.on.camera();
    this.on.moved({ ...c, distance: zoomed(c.distance, factor) });
  }

  dispose() { this.stop.abort(); }

  private turn(dx: number, dy: number) {
    const c = this.on.camera();
    const k = degreesPerPixel(c.distance, Math.min(this.canvas.clientWidth, this.canvas.clientHeight));
    // A pixel covers more degrees of longitude the closer the view is to a pole.
    const stretch = 1 / Math.max(0.3, Math.cos((c.lat * Math.PI) / 180));
    this.on.moved({ ...c, lon: wrapDegrees(c.lon - dx * k * stretch), lat: clamp(c.lat + dy * k, -MAX_LAT, MAX_LAT) });
  }

  private down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    this.press = this.pointers.size === 1 ? { x: e.offsetX, y: e.offsetY, at: e.timeStamp, moved: false } : null;
    this.lastMove = e.timeStamp;
    this.halt();
  };

  private move = (e: PointerEvent) => {
    const was = this.pointers.get(e.pointerId);
    if (!was) return;
    const now = { x: e.offsetX, y: e.offsetY };
    if (this.pointers.size === 1) {
      if (this.press && !this.press.moved) {
        // Fingers wobble; below this it's still a tap, and the globe shouldn't twitch.
        if (Math.hypot(now.x - this.press.x, now.y - this.press.y) < TAP_MOVE) return;
        this.press.moved = true;
      }
      const [dx, dy] = [now.x - was.x, now.y - was.y];
      this.turn(dx, dy);
      const ms = Math.max(1, e.timeStamp - this.lastMove);
      if (!this.calm) this.speed = { x: 0.6 * this.speed.x + (0.4 * dx) / ms, y: 0.6 * this.speed.y + (0.4 * dy) / ms };
    } else {
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(was.x - other.x, was.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      if (before > 0 && after > 0) this.zoom(before / after);
      this.turn((now.x - was.x) / 2, (now.y - was.y) / 2);
    }
    this.lastMove = e.timeStamp;
    this.pointers.set(e.pointerId, now);
  };

  private up = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    const { press } = this;
    this.press = null;
    // Lifting one finger of a pinch leaves a drag, and a pause before letting go means no flick.
    if (this.pointers.size || e.timeStamp - this.lastMove > 60) this.halt();
    if (press && !press.moved) {
      this.halt();
      if (e.timeStamp - press.at < TAP_MS) this.on.tapped(press.x, press.y);
    }
  };

  private cancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.press = null;
    this.halt();
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.zoom(Math.exp(clamp(pixels, -120, 120) * 0.0022));
  };

  private key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const c = this.on.camera();
    const turn = KEY_TURN * Math.min(1, c.distance - 1);
    if (e.key === 'ArrowLeft') this.on.moved({ ...c, lon: wrapDegrees(c.lon - turn) });
    else if (e.key === 'ArrowRight') this.on.moved({ ...c, lon: wrapDegrees(c.lon + turn) });
    else if (e.key === 'ArrowUp') this.on.moved({ ...c, lat: clamp(c.lat + turn, -MAX_LAT, MAX_LAT) });
    else if (e.key === 'ArrowDown') this.on.moved({ ...c, lat: clamp(c.lat - turn, -MAX_LAT, MAX_LAT) });
    else if (e.key === '+' || e.key === '=') this.zoom(1 / ZOOM_STEP);
    else if (e.key === '-' || e.key === '_') this.zoom(ZOOM_STEP);
    else return;
    e.preventDefault();
  };
}
