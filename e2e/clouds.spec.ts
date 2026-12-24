import { readFileSync } from 'node:fs';
import { expect as base, test, type BrowserContext, type Page } from '@playwright/test';
import { HOUR, dto, mockApi, seedStorage, stubNotifications } from './helpers';

test.use({ deviceScaleFactor: 1 });
test.describe.configure({ timeout: 90_000 });
const expect = base.configure({ timeout: 15_000 });

const orbits = JSON.parse(readFileSync('src/globe/test-orbits.json', 'utf8')) as Record<string, unknown>;
const orlando = { name: 'Orlando, FL', lat: 28.54, lon: -81.38 };
const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const DAWN = Date.parse('2022-05-06T09:42:00Z');
const PASS = Date.parse('2026-12-29T11:06:00Z');
const ON = { 'spacewatch.settings': { cloudForecast: true } };

/** Answers for every hour from the one the page's clock is in, like the real service. */
async function mockClouds(target: Page | BrowserContext, now: number, cover: number | ((i: number) => number), status = 200) {
  const asked: URL[] = [];
  await target.route('https://api.open-meteo.com/**', (route) => {
    const url = new URL(route.request().url());
    asked.push(url);
    const hours = Array.from({ length: Number(url.searchParams.get('forecast_hours')) }, (_, i) => i);
    return route.fulfill({
      status, headers: { 'access-control-allow-origin': '*' },
      json: status === 200 ? { hourly: { time: hours.map((i) => (Math.floor(now / HOUR) + i) * 3600), cloud_cover: hours.map((i) => (typeof cover === 'number' ? cover : cover(i))) } }
        : { error: true, reason: 'Daily API request limit exceeded.' },
    });
  });
  return asked;
}

async function dawnLaunch(page: Page, path: string, storage: Record<string, unknown> = {}) {
  await page.clock.install({ time: DAWN - 5 * HOUR });
  await stubNotifications(page, 'granted');
  const d = dto({ id: 'dawn', mission: 'Starlink Group 4-17', rocketId: 164, rocket: 'Falcon 9 Block 5', providerId: 121, provider: 'SpaceX', location: 'Cape Canaveral SFS, FL, USA', country: 'USA', netOffsetMs: 0 }, DAWN);
  await mockApi(page, { body: { results: [{ ...d, net_precision: { abbrev: 'MIN' }, pad: { ...d.pad, latitude: 28.56, longitude: -80.58 } }] } });
  await seedStorage(page, { 'spacewatch.place': orlando, ...storage });
  await page.goto(path);
}

async function globe(page: Page, storage: Record<string, unknown> = {}) {
  await page.clock.install({ time: PASS - 10 * HOUR });
  await mockApi(page, { body: { results: [] } });
  await page.route('https://raw.githubusercontent.com/**', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' }, contentType: 'text/plain',
    body: JSON.stringify(orbits[route.request().url().split('/').pop()!.replace('.json', '')]),
  }));
  await seedStorage(page, { 'spacewatch.place': winterville, ...storage });
  await page.goto('./#/globe');
  await expect(page.getByTestId('globe-canvas')).toHaveAttribute('data-drawn', '12');
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('spacewatch.clouds'));
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('is off, and asks nobody, until it is switched on in Settings', async ({ page }) => {
  const asked = await mockClouds(page, DAWN - 5 * HOUR, 100);
  await dawnLaunch(page, './#/favorites');
  await expect(page.getByTestId('jellyfish-line')).toBeVisible();
  await page.goto('./#/launch/dawn');
  await expect(page.getByTestId('jellyfish-outlook')).toBeVisible();
  await page.goto('./#/settings');
  const toggle = page.getByRole('switch', { name: 'Cloud forecast' });
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(/sends your rough location to Open-Meteo/);
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(await noHorizontalScroll(page)).toBe(true);
  // Settings shows nothing to forecast, so it still hasn't asked.
  expect(asked).toHaveLength(0);

  await page.goto('./#/favorites');
  await expect(page.getByTestId('jellyfish-line')).toContainText(/AM · cloudy$/);
  await expect(page.getByTestId('cloud-note')).toHaveText('2-day cloud forecast by Open-Meteo.');
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.goto('./#/launch/dawn');
  await expect(page.getByTestId('jellyfish-outlook')).toContainText('Cloud forecast: cloudy (Open-Meteo)');
  await page.reload();
  await expect(page.getByTestId('jellyfish-outlook')).toContainText('Cloud forecast: cloudy (Open-Meteo)');
  expect(asked).toHaveLength(1);
  expect(asked[0].searchParams.get('latitude')).toBe('28.5');
  expect(asked[0].searchParams.get('longitude')).toBe('-81.4');

  await page.goto('./#/settings');
  expect(await saved(page)).not.toBeNull();
  await toggle.click();
  expect(await saved(page)).toBeNull();
  await page.goto('./#/launch/dawn');
  await expect(page.getByTestId('jellyfish-outlook')).toBeVisible();
  await expect(page.getByTestId('cloud-note')).toHaveCount(0);
});

test('one tap in Sightings adds it, for that list and each pass', async ({ page }) => {
  const asked = await mockClouds(page, PASS - 10 * HOUR, 45);
  await globe(page);
  await button(page, 'Sightings').click();
  const panel = page.getByRole('region', { name: 'Sightings' });
  const rows = panel.getByRole('listitem');
  await expect(panel.getByText(/Orbits are from Dec 23/)).toBeVisible();
  await expect(panel.getByText('Checking the next two weeks…')).toHaveCount(0);
  const before = await rows.locator('.sightings__time').allTextContents();
  await expect(panel).toContainText('sends your rough location to Open-Meteo');
  expect(asked).toHaveLength(0);
  await button(page, 'Add a cloud forecast').click();
  await expect(panel.getByTestId('cloud-note')).toBeFocused();
  await expect(rows.first()).toContainText('Partly cloudy');
  await expect(rows.last()).not.toContainText(/cloudy|clear/i);
  expect(await rows.locator('.sightings__time').allTextContents()).toEqual(before);
  await expect(panel.getByText("Clouds aren't considered.")).toHaveCount(0);

  const station = panel.getByRole('button', { name: /International Space Station/ });
  await station.first().click();
  await expect(page.getByTestId('next-pass')).toContainText('Cloud forecast: partly cloudy (Open-Meteo)');
  const download = page.waitForEvent('download');
  await button(page, 'Add to calendar').click();
  const event = readFileSync(await (await download).path(), 'utf8').replace(/\r\n /g, '');
  expect(event).toContain("Clouds aren't considered.");
  expect(event).not.toMatch(/partly|Open-Meteo/i);

  await button(page, 'Sightings').click();
  await station.last().click();
  await expect(page.getByTestId('next-pass')).toContainText('Look');
  await expect(page.getByTestId('cloud-note')).toHaveCount(0);
  expect(asked).toHaveLength(1);
});

test('a failure leaves the list as it was, with a quiet word', async ({ page }) => {
  const asked = await mockClouds(page, PASS - 10 * HOUR, 0, 429);
  await globe(page, ON);
  await button(page, 'Sightings').click();
  const panel = page.getByRole('region', { name: 'Sightings' });
  await expect(panel.getByTestId('cloud-note')).toHaveText("The cloud forecast isn't available right now.");
  expect(await panel.getByRole('listitem').count()).toBeGreaterThan(5);
  await panel.getByRole('button', { name: /International Space Station/ }).first().click();
  await expect(page.getByTestId('next-pass')).toContainText("The cloud forecast isn't available right now.");
  expect(asked).toHaveLength(1);
});

test('offline, an old forecast says when it is from, and an older one is gone', async ({ page, context }) => {
  const now = DAWN - 5 * HOUR;
  const forecast = (hoursOld: number) => ({ lat: 28.5, lon: -81.4, fetchedAt: now - hoursOld * HOUR, start: (Math.floor(now / HOUR) - hoursOld) * HOUR, cover: Array.from({ length: 56 }, () => 0) });
  await dawnLaunch(page, './#/launch/dawn', { ...ON, 'spacewatch.clouds': forecast(1) });
  const note = page.getByTestId('cloud-note');
  await expect(note).toHaveText('Cloud forecast: clear (Open-Meteo)');
  await context.setOffline(true);
  const swap = (f: object) => page.evaluate((value) => {
    localStorage.setItem('spacewatch.clouds', JSON.stringify(value));
    window.dispatchEvent(new StorageEvent('storage', { key: 'spacewatch.clouds' }));
  }, f);
  await swap(forecast(3));
  await expect(note).toHaveText(/^Cloud forecast: clear \(Open-Meteo as of 1:4\d\sAM\)$/);
  await swap(forecast(7));
  await expect(note).toHaveText("The cloud forecast isn't available right now.");
});

test('two tabs share one request, and turning it off reaches both', async ({ page, context }) => {
  const asked = await mockClouds(context, DAWN - 5 * HOUR, 100);
  const other = await context.newPage();
  await Promise.all([dawnLaunch(page, './#/launch/dawn', ON), dawnLaunch(other, './#/favorites', ON)]);
  await expect(page.getByTestId('cloud-note')).toContainText('cloudy');
  await expect(other.getByTestId('jellyfish-line')).toContainText('cloudy');
  expect(asked).toHaveLength(1);
  await page.goto('./#/settings');
  await page.getByRole('switch', { name: 'Cloud forecast' }).click();
  await expect(other.getByTestId('cloud-note')).toHaveCount(0);
  await expect(other.getByTestId('jellyfish-line')).toBeVisible();
  expect(await saved(other)).toBeNull();
});

test.describe('with the service worker', () => {
  test.use({ serviceWorkers: 'allow' });
  test('a forecast never reaches its cache', async ({ page, context }) => {
    await mockClouds(context, DAWN - 5 * HOUR, 100);
    await dawnLaunch(page, './#/launch/dawn', ON);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect(page.getByTestId('cloud-note')).toContainText('cloudy');
    const urls = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
    expect(urls.length).toBeGreaterThan(3);
    expect(urls.filter((u) => u.includes('open-meteo'))).toEqual([]);
  });
});
