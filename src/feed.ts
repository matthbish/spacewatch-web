import { LAUNCH_FEED_URL } from './config';
import { installPlatform } from './install';

/** The published calendar of every launch, or of one provider's. */
export const feedUrl = (providerId?: string) => `${LAUNCH_FEED_URL}${providerId ? `-${encodeURIComponent(providerId)}` : ''}.ics`;

/** On Apple devices, this kind of link asks Calendar to subscribe instead of downloading a copy. */
export const appleFeedUrl = (url: string) => url.replace(/^https:/, 'webcal:');

/** Google takes the address to subscribe to only as webcal, though it then fetches it over https. */
export const googleFeedUrl = (url: string) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(appleFeedUrl(url))}`;

export type FeedPlatform = 'ios' | 'mac' | 'android' | 'desktop';

/** Pure, for testing: which calendars can be subscribed to from this device. */
export function feedPlatform(userAgent: string, platform = '', maxTouchPoints = 0): FeedPlatform {
  const install = installPlatform(userAgent, platform, maxTouchPoints);
  if (install === 'ios') return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return /Macintosh/.test(userAgent) ? 'mac' : 'desktop';
}

const OUTLOOK = 'In Outlook, choose Add calendar, then Subscribe from web.';
const PASTE = `In Google Calendar, choose + next to Other calendars, then From URL. ${OUTLOOK}`;
const COMPUTER = `For Outlook or another calendar, copy the link and paste it there. ${OUTLOOK}`;

export const FEED_STEPS: Record<FeedPlatform, string> = {
  ios: `For Google Calendar or Outlook, copy the link and paste it on a computer. ${PASTE}`,
  android: `This takes a computer, because the Google Calendar app can't subscribe by itself. Copy the link and paste it there. ${PASTE} After that it shows on your phone too.`,
  mac: COMPUTER,
  desktop: COMPUTER,
};
