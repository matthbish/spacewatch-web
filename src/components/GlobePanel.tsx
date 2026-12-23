import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from '../icons';

/** The one panel over the globe: a sheet along the bottom on phones, a card at the side on desktop. */
export function GlobePanel({ title, subtitle, onClose, onHeight, children }: {
  title: string;
  subtitle?: string | null;
  onClose: () => void;
  /** Reports how many pixels tall it is, so the globe can move out from under it. */
  onHeight?: (pixels: number) => void;
  children: ComponentChildren;
}) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const search = panel.current?.querySelector<HTMLElement>('input[type=search]');
    (search ?? heading.current)?.focus({ preventScroll: true });
  }, [title]);
  useEffect(() => {
    if (!onHeight || !panel.current || typeof ResizeObserver === 'undefined') return;
    const element = panel.current;
    const observer = new ResizeObserver(() => onHeight(element.offsetHeight));
    observer.observe(element);
    return () => { observer.disconnect(); onHeight(0); };
  }, []);
  return (
    <section ref={panel} class="globe-panel" aria-labelledby="globe-panel-title" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div class="globe-panel__head">
        <div class="globe-panel__titles">
          <h2 ref={heading} id="globe-panel-title" tabIndex={-1}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" class="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div class="globe-panel__body">{children}</div>
    </section>
  );
}
