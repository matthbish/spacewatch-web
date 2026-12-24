import type { Ref } from 'preact';
import { CLOUD_AHEAD_HOURS } from '../config';
import { formatClock } from '../domain';
import type { Clouds } from '../useClouds';

/**
 * Whose cloud forecast it is, which its license asks to be said wherever it's shown, and how old
 * when that matters. With [sky], it's the forecast for one moment; without, a caption for a list.
 */
export function CloudNote({ clouds, sky, focusRef }: { clouds: Clouds; sky?: string | null; focusRef?: Ref<HTMLParagraphElement> }) {
  if (!clouds.on || (sky === null && !clouds.unavailable)) return null;
  const source = <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>;
  const age = clouds.from === null ? '' : ` as of ${formatClock(clouds.from)}`;
  return (
    <p ref={focusRef} class="hint" data-testid="cloud-note" tabIndex={focusRef ? -1 : undefined}>
      {clouds.unavailable ? "The cloud forecast isn't available right now."
        : sky ? <>Cloud forecast: {sky.toLowerCase()} ({source}{age})</>
          : <>{CLOUD_AHEAD_HOURS / 24}-day cloud forecast by {source}{age}.</>}
    </p>
  );
}
