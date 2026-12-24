import { type Page, expect, test } from '@playwright/test';
import { HOUR, RESULTS, mockApi, seedStorage } from './helpers';

const saved = (id: string, netOffsetMs: number, over: Record<string, unknown> = {}) => ({
  id, missionName: `Mission ${id}`, status: 'UNKNOWN', net: Date.now() + netOffsetMs, netIsPrecise: true, netPrecision: 'MIN',
  rocketId: '164', rocketName: 'Falcon 9 Block 5', providerId: '121', providerName: 'SpaceX', padName: 'Pad',
  locationName: 'Cape Canaveral SFS, FL, USA', countryCode: 'USA', missionDescription: null, missionType: null, webcastUrl: null,
  imageUrl: null, padLat: 28.56, padLon: -80.58, imageCredit: null, imageLicense: null, ...over,
});
const result = (id: string, status: string, hoursAgo: number, reason?: string) =>
  ({ id, status, net: Date.now() - hoursAgo * HOUR, precision: 'SEC', changed: Date.now() - HOUR, ...(reason && { reason }) });

async function publish(page: Page, launches: unknown[], status = 200) {
  const calls: string[] = [];
  await page.route(RESULTS, (route) => {
    calls.push(route.request().url());
    return route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: { updated: Date.now() - HOUR, launches } });
  });
  return calls;
}
const seed = (page: Page, ...launches: unknown[]) => seedStorage(page, {
  'spacewatch.launches': launches, 'spacewatch.lastRefresh': Date.now() - HOUR,
  'spacewatch.favorites': [{ type: 'LAUNCH', refId: 'lost', displayName: 'Mission lost', savedAt: 1 }],
});

test('history, favorites, and the launch page say how launches ended', async ({ page }) => {
  const api = await mockApi(page);
  const reason = 'Second stage engine did not restart, leaving the payload in too low an orbit.';
  const calls = await publish(page, [result('fine', 'Success', 30), result('lost', 'Failure', 50, reason), result('partly', 'Partial Failure', 60)]);
  await seed(page, saved('partly', -60 * HOUR), saved('lost', -50 * HOUR, { latestUpdate: { text: 'GO for launch.', at: Date.now() - 53 * HOUR } }),
    saved('fine', -30 * HOUR, { latestUpdate: { text: 'Launch success.', at: Date.now() - 29 * HOUR } }), saved('next', 30 * HOUR, { status: 'GO' }));
  await page.goto('./');
  await page.getByRole('button', { name: 'Show launches from the past 72 hours' }).click();
  const cards = page.getByTestId('launch-card');
  await expect(cards.locator('.status')).toHaveText(['Partial failure', 'Failure', 'Success', 'Go']);
  await expect(cards.getByTestId('countdown').first()).toHaveText('Launched');

  await cards.nth(1).getByRole('link').click();
  await expect(page.locator('.detail .status')).toHaveText('Failure');
  await expect(page.getByText('What went wrong')).toBeVisible();
  await expect(page.getByText(reason)).toBeVisible();
  await expect(page.getByText('GO for launch.')).toHaveCount(0);
  await page.goto('./#/launch/fine');
  await expect(page.getByText('Launch success.')).toBeVisible();
  await page.goto('./#/launch/partly');
  await expect(page.locator('.detail .status')).toHaveText('Partial failure');
  await expect(page.getByText('What went wrong')).toHaveCount(0);
  await page.goto('./#/favorites');
  await expect(cards.locator('.status')).toHaveText('Failure');

  expect(calls).toHaveLength(1);
  expect(api).toHaveLength(0);
  await page.reload();
  await expect(cards.locator('.status')).toHaveText('Failure');
  expect(calls).toHaveLength(1);
});

test('without the file, a launch goes on saying its result is unknown, with no error', async ({ page }) => {
  await mockApi(page);
  const calls = await publish(page, [], 500);
  await seed(page, saved('lost', -50 * HOUR), saved('next', 30 * HOUR, { status: 'GO' }));
  await page.goto('./#/launch/lost');
  await expect.poll(() => calls.length).toBe(1);
  await expect(page.locator('.detail .status')).toHaveText('Unknown');
  await page.goto('./');
  await expect(page.getByTestId('launch-card')).toHaveCount(1);
  await expect(page.getByTestId('data-status-banner')).toHaveCount(0);
});

test('nothing is asked of GitHub when no saved launch is missing its result', async ({ page }) => {
  await mockApi(page);
  const calls = await publish(page, []);
  await page.goto('./');
  await expect(page.getByTestId('launch-card')).toHaveCount(3);
  await page.waitForTimeout(500);
  expect(calls).toHaveLength(0);
});

test('two tabs share one request, and both show the result', async ({ page, context }) => {
  let calls = 0;
  await context.route(RESULTS, async (route) => {
    calls++;
    await new Promise((r) => setTimeout(r, 500));
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { updated: Date.now(), launches: [result('lost', 'Success', 50)] } });
  });
  await page.goto('./manifest.webmanifest');
  await page.evaluate(([launches, at]) => {
    localStorage.setItem('spacewatch.launches', JSON.stringify(launches));
    localStorage.setItem('spacewatch.lastRefresh', JSON.stringify(at));
  }, [[saved('lost', -50 * HOUR)], Date.now()] as const);
  const other = await context.newPage();
  await Promise.all([page.goto('./#/launch/lost'), other.goto('./#/launch/lost')]);
  for (const tab of [page, other]) await expect(tab.locator('.detail .status')).toHaveText('Success');
  expect(calls).toBe(1);
});
