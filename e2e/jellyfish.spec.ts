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
  await section.getByRole('button', { name: 'Set location' }).click();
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
  const change = page.getByRole('button', { name: 'Change location from London, United Kingdom' });
  await change.click();
  await expect(page.getByLabel('City, ZIP code, or address')).toBeFocused();
  await change.click();
  await expect(page.getByTestId('location-form')).toHaveCount(0);
});

test('launch details show the outlook, the extra facts, and a calendar file', async ({ page }) => {
  await open(page, './#/launch/dawn', { place: orlando });
  await expect(page.getByTestId('jellyfish-outlook')).toContainText('jellyfish from Orlando, FL');
  await expect(page.getByText('9:42 AM – 1:42 PM')).toBeVisible();
  await expect(page.getByText('80% favorable')).toBeVisible();
  await expect(page.getByText('Delayed one day for weather.')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  expect((await download).suggestedFilename()).toBe('launch.ics');
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('a launch known only by month gets no countdown', async ({ page }) => {
  await open(page, './#/launch/someday');
  await expect(page.getByTestId('countdown')).toHaveCount(0);
  await expect(page.locator('.detail__countdown')).toContainText('May 2022');
  await expect(page.locator('.detail__date')).toHaveText('No exact time yet');
  await page.evaluate(() => localStorage.setItem('spacewatch.place', JSON.stringify({ name: 'Orlando, FL', lat: 28.54, lon: -81.38 })));
  await page.reload();
  await expect(page.getByText("Too early to say for Orlando, FL. The launch time isn't set yet.")).toBeVisible();
});

test('reminds about a candidate that was never favorited', async ({ page }) => {
  await open(page, './', { place: orlando, before: HOUR / 4 - 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __notifications: { title: string; body: string }[] }).__notifications))
    .toEqual([expect.objectContaining({ title: 'Possible jellyfish in 15 minutes', body: expect.stringMatching(/^Look \w+ around/) })]);
});

test('stays listed after liftoff, while there is still something to see', async ({ page }) => {
  await open(page, './#/favorites', { place: orlando, before: -60_000 });
  await expect(page.getByTestId('jellyfish-line')).toBeVisible();
  await expect(page.getByTestId('countdown')).toHaveText('Launched');
  await page.goto('./#/launch/dawn');
  await expect(page.getByTestId('jellyfish-outlook')).toBeVisible();
});

test('details without a sighting say why in one quiet row', async ({ page }) => {
  await open(page, './#/launch/noon', { place: orlando });
  await expect(page.getByText('Not from Orlando, FL. Your sky will be too bright.')).toBeVisible();
  await expect(page.getByTestId('jellyfish-outlook')).toHaveCount(0);
});

test('a location can be removed in Settings, and details link back to set one', async ({ page }) => {
  await open(page, './#/settings', { place: orlando });
  await page.getByRole('button', { name: 'Remove Orlando, FL' }).click();
  await expect(page.getByLabel('City, ZIP code, or address')).toHaveValue('');
  await page.goto('./#/launch/dawn');
  await page.getByRole('link', { name: 'Set your location to check' }).click();
  await expect(page.getByRole('heading', { name: 'Your location' })).toBeFocused();
});

test('a favorited candidate is starred in place, not listed twice', async ({ page }) => {
  await open(page, './#/favorites', { place: orlando });
  await expect(page.getByRole('heading', { name: 'No favorites yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Favorite Starlink Group 4-17' }).click();
  await expect(page.getByRole('button', { name: 'Unfavorite Starlink Group 4-17' })).toHaveCount(1);
  await expect(page.getByTestId('launch-card')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'No favorites yet' })).toHaveCount(0);
});

test('using the current location fills in the field', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 28.5383, longitude: -81.3792 });
  await open(page, './#/settings');
  await page.getByRole('button', { name: 'Use my current location' }).click();
  await expect(page.getByLabel('City, ZIP code, or address')).toHaveValue('Current location');
  await page.reload();
  await expect(page.getByLabel('City, ZIP code, or address')).toHaveValue('Current location');
  await page.goto('./#/favorites');
  await expect(page.getByRole('button', { name: 'Change location from your location' })).toHaveText('Current location');
  await expect(page.getByTestId('launch-card')).toHaveCount(1);
});

test('the location button lines up with the field above it, tapped or not', async ({ page }) => {
  await open(page, './#/settings');
  const button = page.getByRole('button', { name: 'Use my current location' });
  const field = (await page.getByLabel('City, ZIP code, or address').boundingBox())!;
  expect((await button.boundingBox())!.x).toBeCloseTo(field.x, 0);
  await button.hover();
  await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('any launch with a date can go on the calendar, one with only a month cannot', async ({ page }) => {
  await open(page, './#/launch/noon');
  await expect(page.getByRole('button', { name: 'Add to calendar' })).toBeVisible();
  await page.goto('./#/launch/someday');
  await expect(page.locator('.detail__date')).toHaveText('No exact time yet');
  await expect(page.getByRole('button', { name: 'Add to calendar' })).toHaveCount(0);
});

test('the info button explains the term, and closes by button, Escape, or a tap outside', async ({ page }) => {
  await open(page, './#/favorites', { place: orlando });
  const info = page.getByRole('button', { name: 'What is a jellyfish?' });
  const dialog = page.getByRole('dialog', { name: "What's a space jellyfish?" });
  for (const close of [
    () => dialog.getByRole('button', { name: 'Got it' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(5, 5),
  ]) {
    await info.click();
    await expect(dialog).toBeVisible();
    await close();
    await expect(dialog).toHaveCount(0);
    await expect(info).toBeFocused();
  }
});

test('the map shows the path and viewing area, only when there is one', async ({ page }) => {
  await open(page, './#/launch/dawn', { place: orlando });
  const map = page.getByTestId('jellyfish-map');
  await expect(map.getByText('Orlando, FL')).toBeVisible();
  await expect(map.locator('.map__path')).toHaveCount(3);
  await expect(map.locator('.map__land')).toHaveAttribute('d', /^M/);
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.goto('./#/launch/noon');
  await expect(page.getByRole('heading', { level: 1, name: 'Daylight Mission' })).toBeVisible();
  await expect(map).toHaveCount(0);
});
