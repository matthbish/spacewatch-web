import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Launch } from '../domain';
import { type LatLon, type Place, jellyfishFootprint, placeLabel } from '../jellyfish';
import { type MapData, frame, line, outlines, squares } from '../projection';
import { JellyfishInfo } from './JellyfishInfo';

const WIDTH = 360;
const HEIGHT = 270;

/** The outlines are bigger than the rest of the app, so they only load when there's a map to draw. */
function useOutlines(needed: boolean): MapData | null {
  const [data, setData] = useState<MapData | null>(null);
  useEffect(() => {
    if (!needed) return;
    let current = true;
    import('../map-data.json').then((m) => { if (current) setData(m.default); }, () => {});
    return () => { current = false; };
  }, [needed]);
  return data;
}

function Pin({ at: [x, y], label, kind, flip }: { at: [number, number]; label: string; kind: 'pad' | 'viewer'; flip: boolean }) {
  const [left, top] = [(100 * x) / WIDTH, (100 * y) / HEIGHT];
  return (
    <span class={`map__pin map__pin--${kind}${flip ? ' is-flipped' : ''}`} style={{ left: `${left}%`, top: `${top}%` }}><span>{label}</span></span>
  );
}

/** The estimated flight path, and everywhere the plume should glow in a dark sky. */
export function JellyfishMap({ launch, place }: { launch: Launch; place: Place | null }) {
  const footprint = useMemo(() => jellyfishFootprint(launch), [launch]);
  const data = useOutlines(footprint !== null);
  const map = useMemo(() => {
    if (!footprint) return null;
    const viewer: LatLon | null = place && [place.lat, place.lon];
    const view = frame(footprint, viewer, WIDTH, HEIGHT);
    const at = viewer && view.project(viewer);
    return {
      land: data ? outlines(data.land, data.scale, view) : '',
      borders: data ? outlines(data.borders, data.scale, view) : '',
      possible: squares([...footprint.likely, ...footprint.possible], footprint.cellKm, view),
      likely: squares(footprint.likely, footprint.cellKm, view),
      paths: footprint.paths.map((p) => line(p.map(view.project))),
      blur: footprint.cellKm * view.pixelsPerKm,
      pad: view.project(footprint.pad),
      viewer: at && at[0] > 0 && at[0] < WIDTH && at[1] > 0 && at[1] < HEIGHT ? at : null,
    };
  }, [footprint, data, place]);
  if (!map) return null;

  // Labels sit to the right of their pin, unless that runs off the map or into the other label.
  const crowded = map.viewer !== null && Math.abs(map.viewer[1] - map.pad[1]) < 22 && Math.abs(map.viewer[0] - map.pad[0]) < 120;
  const viewerIsLeft = map.viewer !== null && map.viewer[0] < map.pad[0];
  const flip = ([x]: [number, number], isLeft: boolean) => (crowded ? isLeft : x > WIDTH * 0.6);

  return (
    <section class="detail__about map-section" data-testid="jellyfish-map">
      <div class="with-info"><h2>Where it could look like a jellyfish</h2><JellyfishInfo /></div>
      <div class="map" role="img" aria-label="Map of the estimated flight path and the area where the plume could glow">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
          <defs><filter id="map-soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation={map.blur} /></filter></defs>
          <path class="map__land" d={map.land} />
          <path class="map__borders" d={map.borders} />
          <path class="map__glow" d={map.possible} filter="url(#map-soft)" />
          <path class="map__glow" d={map.likely} filter="url(#map-soft)" />
          {map.paths.map((d) => <path key={d} class="map__path" d={d} />)}
        </svg>
        <Pin at={map.pad} label="Launch" kind="pad" flip={flip(map.pad, !viewerIsLeft)} />
        {map.viewer && place && <Pin at={map.viewer} label={placeLabel(place)} kind="viewer" flip={flip(map.viewer, viewerIsLeft)} />}
      </div>
      <p class="map__key">
        Shaded: where it could glow in a clear sky{footprint!.possible.length > 0 && ', stronger where that’s likelier'}. Dashed: estimated flight {map.paths.length > 1 ? 'paths' : 'path'}.
      </p>
    </section>
  );
}
