import type { SatRec } from 'satellite.js';
import type { Place } from '../jellyfish';
import { type Elements, type LayerId, earthAngle, toSatrec, writeState } from './orbits';
import { type Sighting, type VisiblePass, nextVisiblePass, sightingsByDay } from './passes';

export type WorkerRequest =
  | { type: 'load'; layer: LayerId; elements: Elements }
  | { type: 'states'; layer: LayerId; time: number }
  | { type: 'pass'; key: string; elements: Elements; index: number; place: Place; from: number }
  | { type: 'sightings'; key: string; elements: Elements; place: Place; from: number };
export type WorkerReply =
  | { type: 'states'; layer: LayerId; time: number; data: Float32Array<ArrayBuffer> }
  | { type: 'pass'; key: string; pass: VisiblePass | null }
  | { type: 'sightings'; key: string; sightings: Sighting[]; done: boolean };

const layers = new Map<LayerId, SatRec[]>();
const reply = (message: WorkerReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

let latest = '';

/** Rests between days so satellites on the globe keep moving, and gives way to a newer search. */
async function searchSky({ key, elements, place, from }: Extract<WorkerRequest, { type: 'sightings' }>) {
  latest = key;
  for (const sightings of sightingsByDay(elements.id.map((_, i) => toSatrec(elements, i)), place, from)) {
    if (latest !== key) return;
    reply({ type: 'sightings', key, sightings, done: false });
    await new Promise((resolve) => setTimeout(resolve));
  }
  if (latest === key) reply({ type: 'sightings', key, sightings: [], done: true });
}

self.onmessage = ({ data: m }: MessageEvent<WorkerRequest>) => {
  if (m.type === 'load') {
    layers.set(m.layer, m.elements.id.map((_, i) => toSatrec(m.elements, i)));
  } else if (m.type === 'states') {
    const recs = layers.get(m.layer) ?? [];
    const data = new Float32Array(recs.length * 6);
    const angle = earthAngle(m.time);
    recs.forEach((rec, i) => writeState(rec, m.time, angle, data, i * 6));
    reply({ type: 'states', layer: m.layer, time: m.time, data }, [data.buffer]);
  } else if (m.type === 'sightings') {
    void searchSky(m);
  } else {
    reply({ type: 'pass', key: m.key, pass: nextVisiblePass(toSatrec(m.elements, m.index), m.place, m.from) });
  }
};
