import { useEffect, useRef, useState } from 'preact/hooks';
import { DEVICE_PLACE_NAME, type Place, placeLabel } from '../jellyfish';
import { currentPlace, findPlace } from '../location';
import { requestPermissionForFavorite } from '../notifications';
import { getState, setPlace, showToast, useStore } from '../store';

export function LocationForm({ autoFocus = false, onSaved }: { autoFocus?: boolean; onSaved?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const place = useStore((s) => s.place);
  const [query, setQuery] = useState(place ? placeLabel(place) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, []);

  async function save(lookup: () => Promise<Place>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const found = await lookup();
      setPlace(found);
      setQuery(placeLabel(found));
      showToast('Location saved');
      if (getState().settings.notifyJellyfish) requestPermissionForFavorite();
      onSaved?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="location-form" data-testid="location-form" onSubmit={(e) => {
      e.preventDefault();
      const text = query.trim();
      if (!text) return;
      const unchangedDevicePlace = place?.name === DEVICE_PLACE_NAME && text === placeLabel(place);
      void save(unchangedDevicePlace ? currentPlace : () => findPlace(text));
    }}>
      <label for="place">City, ZIP code, or address</label>
      <div class="location-form__row">
        <input ref={input} id="place" type="text" autocomplete="off" enterkeyhint="search" placeholder="Orlando, FL" value={query}
          aria-describedby={error ? 'place-error' : undefined} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setQuery(e.currentTarget.value)} />
        <button type="submit" class="button button--tonal" disabled={busy}>{busy ? 'Finding…' : 'Find'}</button>
      </div>
      {error && <p class="location-form__error" id="place-error" role="alert">{error}</p>}
      <div class="location-form__actions">
        <button type="button" class="text-button" disabled={busy} onClick={() => void save(currentPlace)}>Use my current location</button>
        {place && (
          <button type="button" class="text-button" disabled={busy} aria-label={`Remove ${place.name}`}
            onClick={() => { setPlace(null); setQuery(''); setError(null); input.current?.focus(); }}>Remove</button>
        )}
      </div>
      <p class="hint">
        Place search by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> and{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>.
      </p>
    </form>
  );
}
