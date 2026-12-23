import { expect, test, type Page } from '@playwright/test';
import { mockApi, seedStorage, stubNotifications, dto, HOUR } from './helpers';

// Starlink 4-17 really did light up Florida before dawn on 6 May 2022.
const NET = Date.parse('2022-05-06T09:42:00Z');
const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };

function cape(id: string, mission: string, offset: number, extra: object = {}) {
  const d = dto({ id, mission, rocketId: 164, rocket: 'Falcon 9 Block 5', providerId: 121, provider: 'SpaceX', location: 'Cape Canaveral SFS, FL, USA', country: 'USA', netOffsetMs: offset }, NET);
  return { ...d, net_precision: { abbrev: 'MIN' }, pad: { ...d.pad, latitude: 28.56, longitude: -80.58 }, ...extra };
}

async function open(page: Page, path: string, opts: { before?: number; place?: object; permission?: NotificationPermission } = {}) {
  await page.clock.install({ time: NET - (opts.before ?? 5 * HOUR) });
  await stubNotifications(page, opts.permission ?? 'granted');
  await mockApi(page, {
    body: { results: [
      cape('dawn', 'Starlink Group 4-17', 0, {
        window_start: new Date(NET).toISOString(), window_end: new Date(NET + 4 * HOUR).toISOString(), probability: 80,
        updates: [{ comment: 'Delayed one day for weather.', created_on: '2022-05-05T00:00:00Z' }],
      }),
      cape('noon', 'Daylight Mission', 8 * HOUR),
      cape('someday', 'Undated Mission', 20 * 24 * HOUR, { net_precision: { abbrev: 'M' } }),
    ] },
  });
  if (opts.place) await seedStorage(page, { 'spacewatch.place': opts.place });
  await page.goto(path);
}
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('adding a location fills the category by itself', async ({ page }) => {
  await page.route('https://geocoding-api.open-meteo.com/**', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { results: [{ name: 'Orlando', latitude: 28.5383, longitude: -81.3792, country: 'United States', country_code: 'US', admin1: 'Florida' }] },
  }));
  await open(page, './#/favorites', { permission: 'default' });
  const section = page.getByRole('region', { name: 'Jellyfish candidates' });
  await section.getByLabel('City, ZIP code, or address').fill('orlando');
  await section.getByRole('button', { name: 'Find' }).click();
  await expect(section.getByTestId('launch-card')).toHaveCount(1);
  await expect(section.getByTestId('jellyfish-line')).toContainText('jellyfish · look');
  await page.reload();
  await expect(section.getByTestId('launch-card')).toHaveCount(1);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('says why there are none', async ({ page }) => {
  await open(page, './#/favorites', { place: { name: 'London, United Kingdom', lat: 51.51, lon: -0.13 } });
  await expect(page.getByTestId('jellyfish-summary')).toContainText('too far from London, United Kingdom');
  await page.getByRole('link', { name: 'Change location' }).click();
  await expect(page.getByRole('heading', { name: 'Your location' })).toBeFocused();
});

test('launch details show the outlook, the extra facts, and a calendar file', async ({ page }) => {
  await open(page, './#/launch/dawn', { place: orlando });
  await expect(page.getByTestId('jellyfish-outlook')).toContainText('jellyfish from Orlando, FL');
  await expect(page.getByText('9:42 AM – 1:42 PM')).toBeVisible();
  await expect(page.getByText('80% favorable')).toBeVisible();
  await expect(page.getByText('Delayed one day for weather.')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  expect((await download).suggestedFilename()).toBe('jellyfish-launch.ics');
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('a launch known only by month gets no countdown', async ({ page }) => {
  await open(page, './#/launch/someday');
  await expect(page.getByTestId('countdown')).toHaveText('Time not set');
  await expect(page.locator('.detail__date')).toHaveText('May 2022');
});

test('reminds about a candidate that was never favorited', async ({ page }) => {
  await open(page, './', { place: orlando, before: HOUR / 4 - 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __notifications: { title: string; body: string }[] }).__notifications))
    .toEqual([expect.objectContaining({ title: 'Possible jellyfish in 15 minutes', body: expect.stringMatching(/^Look \w+ around/) })]);
});
