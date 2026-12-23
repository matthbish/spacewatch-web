import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../icons';

const PHOTO_URL = 'https://apod.nasa.gov/apod/ap260319.html';

function Illustration() {
  return (
    <svg class="info-dialog__art" viewBox="0 0 320 132" aria-hidden="true">
      <defs>
        <linearGradient id="jelly-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#0b0b0d" /><stop offset="0.75" stop-color="#1e2740" /><stop offset="1" stop-color="#7a6640" />
        </linearGradient>
        <radialGradient id="jelly-bell" cx="0.5" cy="0.12" r="0.95">
          <stop offset="0" stop-color="#fff" stop-opacity="0.95" /><stop offset="0.35" stop-color="#cbd3ec" stop-opacity="0.55" />
          <stop offset="1" stop-color="#9ca8cc" stop-opacity="0.04" />
        </radialGradient>
        <linearGradient id="jelly-trail" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#e8d2ac" stop-opacity="0.8" /><stop offset="1" stop-color="#e8d2ac" stop-opacity="0" />
        </linearGradient>
      </defs>
      <rect width="320" height="132" fill="url(#jelly-sky)" />
      <g fill="#d8d8dc" opacity="0.6">
        <circle cx="38" cy="26" r="1" /><circle cx="84" cy="52" r="0.8" /><circle cx="122" cy="18" r="0.9" /><circle cx="262" cy="24" r="1" /><circle cx="292" cy="58" r="0.8" />
      </g>
      <path d="M187 44C180 74 158 96 118 122" fill="none" stroke="url(#jelly-trail)" stroke-width="2.5" stroke-linecap="round" />
      <g transform="rotate(24 190 36)">
        <path d="M190 24C216 26 232 50 234 82C222 74 212 86 203 78C196 90 184 90 177 78C168 86 158 74 146 82C148 50 164 26 190 24Z" fill="url(#jelly-bell)" />
        <circle cx="190" cy="25" r="2.2" fill="#fff" />
      </g>
      <path d="M0 124C70 114 250 114 320 124V132H0Z" fill="#0b0b0d" />
    </svg>
  );
}

/** A small "i" beside the word, for anyone who hasn't met the term. */
export function JellyfishInfo() {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" class="info-button" aria-label="What is a jellyfish?" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="info" />
      </button>
      {open && (
        <dialog ref={dialog} class="info-dialog" aria-labelledby="jellyfish-info-title" onClose={() => setOpen(false)}
          onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
          <div class="info-dialog__body">
            <Illustration />
            <h2 id="jellyfish-info-title">What's a space jellyfish?</h2>
            <p>
              Just before sunrise or after sunset, a rocket can climb out of the dark into sunlight. Its exhaust
              spreads out in the thin air and glows like a jellyfish drifting across the sky.
            </p>
            <p>It lasts a few minutes and can be seen from hundreds of miles away.</p>
            <div class="info-dialog__actions">
              <a class="text-button" href={PHOTO_URL} target="_blank" rel="noopener noreferrer"><Icon name="openInNew" />See a photo from NASA</a>
              <button type="button" class="button button--tonal" onClick={() => dialog.current?.close()}>Got it</button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
