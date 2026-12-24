import { type Page, expect, test } from '@playwright/test';
import { HOUR, SCHEDULE, dto, mockApi, schedule, seedStorage, stubNotifications } from './helpers';

const DAY = 24 * HOUR;
const saved = (id: string, netOffsetMs: number, over: Record<string, unknown> = {}) => ({
  id, missionName: `Mission ${id}`, status: 'GO', net: Date.now() + netOffsetMs, netIsPrecise: true, netPrecision: 'MIN',
  rocketId: '164', rocketName: 'Falcon 9 Block 5', providerId: '121', providerName: 'SpaceX', padName: 'Pad',
  locationName: 'Cape Canaveral SFS, FL, USA', countryCode: 'USA', missionDescription: `About ${id}.`, missionType: null, webcastUrl: null,
  imageUrl: null, padLat: 28.56, padLon: -80.58, imageCredit: null, imageLicense: null, updatedAt: Date.now() - 9 * DAY, ...over,
});
const entry = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, status: 'TBD', net: Date.UTC(2031, 2, 31), precision: 'M', changed: Date.now() - HOUR, ...over });
const favorite = (id: string) => ({ type: 'LAUNCH', refId: id, displayName: `Mission ${id}`, savedAt: 1 });

async function publish(page: Page, launches: unknown[], status = 200) {
  const calls: string[] = [];
  await page.route(SCHEDULE, (route) => {
    calls.push(route.request().url());
    return route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: { updated: Date.now(), launches } });
  });
  return calls;
}
/** Launches saved yesterday, so that opening the app finds them gone from the schedule. */
const seed = (page: Page, launches: ReturnType<typeof saved>[], favorites = launches.map((l) => favorite(l.id))) => seedStorage(page, {
  'spacewatch.launches': launches, 'spacewatch.lastRefresh': Date.now() - 25 * HOUR, 'spacewatch.favorites': favorites,
});
const card = (page: Page, name: string) => page.getByTestId('launch-card').filter({ hasText: name });

test('favorites that slipped, vanished, or flew all stay, each saying what is known', async ({ page }) => {
  await mockApi(page);
  const calls = await publish(page, [entry('slipped'), entry('flew', { status: 'Success', net: Date.now() - 9 * DAY, precision: 'SEC' })]);
  await seed(page, [saved('slipped', 4 * DAY), saved('dropped', 5 * DAY), saved('flew', 6 * DAY)], ['slipped', 'dropped', 'flew', 'old', 'electron-1'].map(favorite));
  await page.goto('./#/favorites');
  await expect(card(page, 'Mission slipped')).toContainText('March 2031');
  await expect(card(page, 'Mission slipped')).toContainText('As of ');
  await expect(card(page, 'Mission dropped')).toContainText(/Was .*Not listed as of /);
  await expect(card(page, 'Mission flew')).toContainText('Success');
  await expect(card(page, 'Mission old')).toContainText('Not listed as of ');
  await expect(card(page, 'Mission old').locator('time')).toHaveCount(0);
  // What's ahead comes first, and only what the app follows counts down.
  await expect(page.getByTestId('launch-card').first()).toContainText('StriX Launch 13');
  await expect(page.getByTestId('launch-card').nth(1)).toContainText('Mission slipped');
  await expect(page.getByTestId('countdown')).toHaveText([/^T− /, 'Launched']);

  for (const hash of ['./', './#/entity/PROVIDER/121/SpaceX']) {
    await page.goto(hash);
    await expect(page.getByTestId('launch-card').first()).toBeVisible();
    await expect(page.getByText(/^Mission /)).toHaveCount(0);
  }
  await page.reload();
  await page.goto('./#/favorites');
  await expect(page.getByTestId('launch-card')).toHaveCount(5);
  expect(calls).toHaveLength(1);
});

test("a kept launch's page has its last details, no countdown, and can be unfavorited and back", async ({ page }) => {
  await mockApi(page);
  await publish(page, [entry('slipped')]);
  await seed(page, [saved('slipped', 4 * DAY), saved('dropped', 5 * DAY, { latestUpdate: { text: 'GO for launch.', at: Date.now() - 2 * DAY } })]);
  await page.goto('./#/launch/dropped');
  await expect(page.locator('.detail__countdown')).toHaveText('No longer listed');
  await expect(page.locator('.detail__date')).toContainText('Its last known date was ');
  await expect(page.getByText('About dropped.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Last saved update' })).toBeVisible();
  await expect(page.getByTestId('countdown')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add to calendar' })).toHaveCount(0);
  await expect(page.getByText('Jellyfish')).toHaveCount(0);
  await page.getByRole('button', { name: 'Unfavorite Mission dropped' }).click();
  await page.getByRole('button', { name: 'Favorite Mission dropped' }).click();
  await page.getByRole('button', { name: 'Unfavorite Mission dropped' }).click();

  await page.goto('./#/launch/slipped');
  await expect(page.locator('.detail__countdown')).toContainText('March 2031');
  await expect(page.locator('.detail .status')).toHaveText('TBD');
  await page.goto('./#/favorites');
  await expect(page.getByTestId('launch-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Unfavorite Mission slipped' }).click();
  await expect(page.getByRole('heading', { name: 'No favorites yet' })).toBeVisible();
});

test('without the file, it says only that the launch is no longer among the next 30', async ({ page }) => {
  await mockApi(page);
  const calls = await publish(page, [], 500);
  await seed(page, [saved('lost', 4 * DAY)]);
  await page.goto('./#/favorites');
  await expect(card(page, 'Mission lost')).toContainText(/Was .*Not in the next 30 launches/);
  await expect.poll(() => calls.length).toBe(1);
  await page.goto('./#/launch/lost');
  await expect(page.locator('.detail__countdown')).toHaveText('May have moved');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await expect(page.getByTestId('data-status-banner')).toHaveCount(0);
});

test('nothing is asked of GitHub while every favorite is on the schedule', async ({ page }) => {
  await mockApi(page);
  const calls = await publish(page, []);
  await seed(page, [saved('gone', 4 * DAY)], [favorite('electron-1')]);
  await page.goto('./#/favorites');
  await expect(page.getByTestId('launch-card')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(calls).toHaveLength(0);
});

test('a slipped favorite alerts once with its new date, and not again when it returns', async ({ page }) => {
  await stubNotifications(page, 'granted');
  const net = new Date(Date.now() + 40 * DAY).toISOString();
  const body = { results: schedule() };
  await mockApi(page, { body });
  await publish(page, [entry('slipped', { net: Date.parse(net), precision: 'MIN' })]);
  await seed(page, [saved('slipped', 4 * DAY)], [favorite('slipped'), { type: 'PROVIDER', refId: '121', displayName: 'SpaceX', savedAt: 1 }]);
  const alerts = () => page.evaluate(() => (window as unknown as { __notifications: { title: string; body: string }[] }).__notifications
    .filter((n) => n.body.includes('Mission slipped')).map((n) => n.title));
  await page.goto('./#/favorites');
  await expect.poll(alerts).toEqual(['Launch delayed']);

  body.results.push(dto({ id: 'slipped', mission: 'Mission slipped', rocketId: 164, rocket: 'Falcon 9 Block 5', providerId: 121, provider: 'SpaceX', location: 'Cape Canaveral SFS, FL, USA', country: 'USA', netOffsetMs: 0 }));
  body.results.at(-1)!.net = net;
  await page.goto('./#/');
  await page.getByRole('button', { name: 'Refresh launch data' }).click();
  await expect(card(page, 'Mission slipped').getByTestId('countdown')).toHaveText(/^T− /);
  await page.waitForTimeout(300);
  expect(await alerts()).toEqual(['Launch delayed']);
});

test('two tabs share one request, and both show the new date', async ({ page, context }) => {
  let calls = 0;
  await context.route(SCHEDULE, async (route) => {
    calls++;
    await new Promise((r) => setTimeout(r, 500));
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { updated: Date.now(), launches: [entry('lost')] } });
  });
  await page.goto('./manifest.webmanifest');
  await page.evaluate(([kept, favorites, launches, at]) => {
    localStorage.setItem('spacewatch.kept', JSON.stringify(kept));
    localStorage.setItem('spacewatch.favorites', JSON.stringify(favorites));
    localStorage.setItem('spacewatch.launches', JSON.stringify(launches));
    localStorage.setItem('spacewatch.lastRefresh', JSON.stringify(at));
  }, [[{ launch: saved('lost', 4 * DAY), seenAt: Date.now() - DAY, listed: false }], [favorite('lost')], [saved('next', 3 * DAY)], Date.now()] as const);
  const other = await context.newPage();
  await Promise.all([page.goto('./#/launch/lost'), other.goto('./#/favorites')]);
  for (const tab of [page, other]) await expect(tab.getByText('March 2031').first()).toBeVisible();
  expect(calls).toBe(1);
});
