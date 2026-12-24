import { expect, it } from 'vitest';
import { FEED_STEPS, appleFeedUrl, feedPlatform, feedUrl, googleFeedUrl } from './feed';

const BASE = 'raw.githubusercontent.com/matthbish/spacewatch-web/launch-data/';

it('links to the published calendars, which must keep their addresses', () => {
  expect(feedUrl()).toBe(`https://${BASE}launches.ics`);
  expect(feedUrl('121')).toBe(`https://${BASE}launches-121.ics`);
  expect(feedUrl('1/2')).toBe(`https://${BASE}launches-1%2F2.ics`);
  expect(appleFeedUrl(feedUrl())).toBe(`webcal://${BASE}launches.ics`);
  expect(new URL(googleFeedUrl(feedUrl('121'))).searchParams.get('cid')).toBe(`webcal://${BASE}launches-121.ics`);
});

it.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', 'iPhone', 5, 'ios'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 'MacIntel', 5, 'ios'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36', 'MacIntel', 0, 'mac'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:143.0) Gecko/20100101 Firefox/143.0', 'MacIntel', 0, 'mac'],
  ['Mozilla/5.0 (Android 15; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0', 'Linux armv81', 5, 'android'],
  ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36', 'Linux armv81', 5, 'android'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0', 'Win32', 0, 'desktop'],
] as const)('%s on %s with %i touch points is %s', (ua, platform, touch, expected) => {
  expect(feedPlatform(ua, platform, touch)).toBe(expected);
  expect(FEED_STEPS[expected]).toContain('Subscribe from web');
});
