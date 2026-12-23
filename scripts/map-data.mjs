/**
 * Builds src/map-data.json, the coastlines and borders behind the visibility map, from Natural
 * Earth and US Census outlines (both public domain). Only needed if the outlines ever change:
 *   npm install --no-save world-atlas us-atlas && node scripts/map-data.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const SCALE = 20;
const TOLERANCE = 0.06;
const MIN_ISLAND = 0.25;
const read = (name) => JSON.parse(readFileSync(`node_modules/${name}`, 'utf8'));

function arcs({ arcs, transform: { scale, translate } }) {
  return arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
  });
}

function simplify(points) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const length = Math.hypot(bx - ax, by - ay);
  let far = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const d = length ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length : Math.hypot(x - ax, y - ay);
    if (d > far) { far = d; index = i; }
  }
  if (far < TOLERANCE) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1)).slice(0, -1), ...simplify(points.slice(index))];
}

function encode(points) {
  let px = 0;
  let py = 0;
  return points.flatMap(([lon, lat]) => {
    const x = Math.round(lon * SCALE);
    const y = Math.round(lat * SCALE);
    const delta = [x - px, y - py];
    [px, py] = [x, y];
    return delta;
  });
}

function rings(topology, object) {
  const all = arcs(topology);
  const polygons = object.geometries.flatMap((g) => (g.type === 'Polygon' ? [g.arcs] : g.arcs));
  return polygons.map(([outer]) => outer.flatMap((i) => {
    const arc = i < 0 ? [...all[~i]].reverse() : all[i];
    return arc.slice(0, -1);
  }));
}

function sharedArcs(topology, object) {
  const uses = new Map();
  for (const g of object.geometries) {
    for (const i of (g.arcs ?? []).flat(Infinity)) {
      const id = i < 0 ? ~i : i;
      uses.set(id, (uses.get(id) ?? 0) + 1);
    }
  }
  const all = arcs(topology);
  return [...uses].filter(([, n]) => n > 1).map(([i]) => all[i]);
}

const world = read('world-atlas/land-50m.json');
const countries = read('world-atlas/countries-50m.json');
const us = read('us-atlas/states-10m.json');

const land = rings(world, world.objects.land)
  .filter((ring) => {
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    const size = Math.max(Math.max(...lons) - Math.min(...lons), Math.max(...lats) - Math.min(...lats));
    return size > MIN_ISLAND && Math.min(...lats) > -78;
  })
  .map((ring) => encode(simplify([...ring, ring[0]])));
const borders = [...sharedArcs(countries, countries.objects.countries), ...sharedArcs(us, us.objects.states)]
  .map(simplify).filter((line) => line.length > 1).map(encode);

writeFileSync('src/map-data.json', `${JSON.stringify({ scale: SCALE, land, borders })}\n`);
