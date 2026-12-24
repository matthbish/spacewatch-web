import { useEffect, useMemo, useState } from 'preact/hooks';
import type { FavoriteType } from './domain';
import { FAVORITE_TYPES } from './domain';

/**
 * Hash routes: GitHub Pages has no server-side rewrites, and a hash route survives a reload or a
 * deep link under any base path with no 404.html trick. A future "Satellites" or "ISS" section
 * is one more case here plus one nav entry.
 */
export type SettingsSection = 'install' | 'location';

export type Route =
  | { name: 'home' }
  | { name: 'favorites' }
  | { name: 'settings'; section?: SettingsSection }
  | { name: 'support' }
  | { name: 'globe' }
  | { name: 'sky'; /** Catalog number of the satellite to look for. */ find?: number }
  | { name: 'launch'; id: string }
  | { name: 'entity'; type: FavoriteType; id: string; label: string }
  | { name: 'notFound' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  const [head, a, b, c] = parts;
  if (!head) return { name: 'home' };
  if (parts.length === 1 && (head === 'favorites' || head === 'settings' || head === 'support' || head === 'globe')) return { name: head };
  if (head === 'settings' && (a === 'install' || a === 'location') && parts.length === 2) return { name: 'settings', section: a };
  if (head === 'globe' && a === 'sky' && parts.length === 2) return { name: 'sky' };
  if (head === 'globe' && a === 'sky' && /^\d+$/.test(b) && parts.length === 3) return { name: 'sky', find: Number(b) };
  if (head === 'launch' && a && parts.length === 2) return { name: 'launch', id: a };
  if (head === 'entity' && FAVORITE_TYPES.includes(a as FavoriteType) && a !== 'LAUNCH' && b && parts.length <= 4) {
    return { name: 'entity', type: a as FavoriteType, id: b, label: c ?? b };
  }
  return { name: 'notFound' };
}

export const paths = {
  home: '#/',
  favorites: '#/favorites',
  globe: '#/globe',
  sky: '#/globe/sky',
  findInSky: (id: number) => `#/globe/sky/${id}`,
  settings: '#/settings',
  install: '#/settings/install',
  location: '#/settings/location',
  support: '#/support',
  launch: (id: string) => `#/launch/${encodeURIComponent(id)}`,
  entity: (type: FavoriteType, id: string, label: string) =>
    `#/entity/${type}/${encodeURIComponent(id)}/${encodeURIComponent(label)}`,
};

export function useRoute(): Route {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    // The address may have changed between the first render and now, before anyone was listening.
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return useMemo(() => parseRoute(hash), [hash]);
}

// How far into the app each history entry is, kept on the entry itself so that Back, Forward, and
// a reload all still know whether there's an earlier page of ours to return to.
const savedDepth = () => (history.state as { depth?: number } | null)?.depth;
let depth = 0;

function trackDepth() {
  const saved = savedDepth();
  depth = saved ?? depth + 1;
  if (saved === undefined) history.replaceState({ depth }, '');
}
if (typeof window !== 'undefined') {
  depth = savedDepth() ?? 0;
  history.replaceState({ depth }, '');
  window.addEventListener('hashchange', trackDepth);
}

/** Back within the app when there's somewhere to go back to; home when opened via a deep link. */
export function goBack() {
  if (depth > 0) history.back();
  else location.hash = paths.home;
}
