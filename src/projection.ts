import type { Footprint, LatLon } from './jellyfish';

const RAD = Math.PI / 180;
const EARTH_KM = 6371;

export interface MapData { scale: number; land: number[][]; borders: number[][] }
export interface View { width: number; height: number; project: (p: LatLon) => [x: number, y: number]; pixelsPerKm: number }

/** Azimuthal equidistant: true distances and directions from the center, at any latitude. */
function flatten([lat0, lon0]: LatLon) {
  const [sin0, cos0] = [Math.sin(lat0 * RAD), Math.cos(lat0 * RAD)];
  return ([lat, lon]: LatLon): [number, number] => {
    const d = (lon - lon0) * RAD;
    const [sin, cos] = [Math.sin(lat * RAD), Math.cos(lat * RAD)];
    const c = Math.acos(Math.min(1, Math.max(-1, sin0 * sin + cos0 * cos * Math.cos(d))));
    const k = c < 1e-9 ? EARTH_KM : (EARTH_KM * c) / Math.sin(c);
    return [k * cos * Math.sin(d), -k * (cos0 * sin - sin0 * cos * Math.cos(d))];
  };
}

function bounds(points: [number, number][]) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** Frames the visible area and flight path, plus the viewer when they're near enough to matter. */
export function frame(f: Footprint, viewer: LatLon | null, width: number, height: number): View {
  const plane = flatten(f.paths[Math.floor(f.paths.length / 2)][6]);
  const area = [...f.likely, ...f.possible, ...f.paths.flat()].map(plane);
  let box = bounds(area);
  if (viewer) {
    const [x, y] = plane(viewer);
    const slack = 0.35 * Math.max(box.right - box.left, box.bottom - box.top);
    if (x > box.left - slack && x < box.right + slack && y > box.top - slack && y < box.bottom + slack) box = bounds([...area, [x, y]]);
  }
  const pixelsPerKm = Math.min(width / (box.right - box.left), height / (box.bottom - box.top)) * 0.92;
  const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  return {
    width, height, pixelsPerKm,
    project: (p) => {
      const [x, y] = plane(p);
      return [width / 2 + (x - cx) * pixelsPerKm, height / 2 + (y - cy) * pixelsPerKm];
    },
  };
}

export const line = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

/** Only shapes that reach the view are drawn; the far side of the globe projects inside out. */
export function outlines(lines: number[][], scale: number, view: View): string {
  const near = (x: number, y: number) => x > -view.width && x < 2 * view.width && y > -view.height && y < 2 * view.height;
  return lines.map((deltas) => {
    let lon = 0;
    let lat = 0;
    let inView = false;
    const points: [number, number][] = [];
    for (let i = 0; i < deltas.length; i += 2) {
      lon += deltas[i];
      lat += deltas[i + 1];
      const p = view.project([lat / scale, lon / scale]);
      inView ||= near(...p);
      points.push(p);
    }
    return inView ? line(points) : '';
  }).join('');
}

export function squares(cells: LatLon[], cellKm: number, view: View): string {
  const size = cellKm * view.pixelsPerKm * 1.12;
  return cells.map((c) => {
    const [x, y] = view.project(c);
    return `M${(x - size / 2).toFixed(1)} ${(y - size / 2).toFixed(1)}h${size.toFixed(1)}v${size.toFixed(1)}h-${size.toFixed(1)}z`;
  }).join('');
}
