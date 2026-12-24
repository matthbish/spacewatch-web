import { useRef, useState } from 'preact/hooks';
import { FEED_STEPS, appleFeedUrl, feedPlatform, feedUrl, googleFeedUrl } from '../feed';
import { showToast } from '../store';

/**
 * How to subscribe to the published calendar of all launches, or one provider's. Unlike "Add to
 * calendar", it follows the schedule. Which calendars can be added from here depends on the device.
 */
export function CalendarFeed({ providerId }: { providerId?: string }) {
  const [showLink, setShowLink] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const url = feedUrl(providerId);
  const platform = feedPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link copied');
    } catch {
      // No clipboard here, or not allowed: show the link to copy by hand.
      setShowLink(true);
      requestAnimationFrame(() => input.current?.select());
    }
  };

  return (
    <div class="calendar-feed">
      <div class="calendar-feed__actions">
        {(platform === 'ios' || platform === 'mac') && <a class="button button--tonal" href={appleFeedUrl(url)}>Add to Apple Calendar</a>}
        {(platform === 'mac' || platform === 'desktop') && (
          <a class="button button--tonal" href={googleFeedUrl(url)} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>
        )}
        <button type="button" class={platform === 'android' ? 'button button--tonal' : 'text-button'} onClick={() => void copy()}>Copy link</button>
      </div>
      {showLink && <input ref={input} class="calendar-feed__link" type="text" readOnly value={url} aria-label="Calendar link" onFocus={(e) => e.currentTarget.select()} />}
      <p class="notice" data-testid="feed-steps">{FEED_STEPS[platform]}</p>
      <p class="hint">
        Your calendar app decides when to look for changes: often every few hours, sometimes a day or more apart. Apple
        Calendar can also alert you an hour before launches with a set time. Google Calendar leaves those alerts out.
        Launches you added one by one stay as they were, so you may see them twice.
      </p>
    </div>
  );
}
