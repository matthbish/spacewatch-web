import { useState } from 'preact/hooks';
import type { Place } from '../jellyfish';
import { currentPlace, findPlace } from '../location';
import { requestPermissionForFavorite } from '../notifications';
import { getState, setPlace, showToast, useStore } from '../store';

export function LocationForm() {
  const place = useStore((s) => s.place);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(lookup: () => Promise<Place>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const found = await lookup();
      setPlace(found);
      setQuery('');
      showToast(`Location set to ${found.name}`);
      if (getState().settings.notifyJellyfish) requestPermissionForFavorite();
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
      if (text) void save(() => findPlace(text));
    }}>
      {place && (
        <p class="setting-copy" data-testid="saved-place">
          Watching from {place.name}.{' '}
          <button type="button" class="text-button" onClick={() => setPlace(null)}>Remove</button>
        </p>
      )}
      <label for="place">{place ? 'Change to' : 'City, ZIP code, or address'}</label>
      <div class="location-form__row">
        <input id="place" type="text" autocomplete="postal-code" enterkeyhint="search" placeholder="Orlando, FL" value={query}
          aria-describedby={error ? 'place-error' : undefined} onInput={(e) => setQuery(e.currentTarget.value)} />
        <button type="submit" class="button button--tonal" disabled={busy}>{busy ? 'Finding…' : 'Find'}</button>
      </div>
      {error && <p class="location-form__error" id="place-error" role="alert">{error}</p>}
      <button type="button" class="text-button" disabled={busy} onClick={() => void save(currentPlace)}>Use my current location</button>
      <p class="hint">
        Place search by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> and{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>.
      </p>
    </form>
  );
}
