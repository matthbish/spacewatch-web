import { expect, test } from '@playwright/test';
import { mockApi } from './helpers';

const FEED = 'https://raw.githubusercontent.com/matthbish/spacewatch-web/launch-data/launches';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

test.beforeEach(async ({ page }) => { await mockApi(page); });

test.describe('on Windows', () => {
  test.use({ userAgent: WINDOWS, permissions: ['clipboard-read', 'clipboard-write'] });
  test('Settings offers Google Calendar and a link to copy', async ({ page }) => {
    await page.goto('./#/settings');
    const section = page.getByRole('region', { name: 'Calendar' });
    await expect(section.getByRole('link')).toHaveText(['Add to Google Calendar']);
    await expect(section.getByRole('link')).toHaveAttribute('href', `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(`${FEED}.ics`.replace('https', 'webcal'))}`);
    await section.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByRole('status')).toHaveText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${FEED}.ics`);
  });
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: IPHONE });
  test("a provider's page offers its own calendar, tucked away until asked for", async ({ page }) => {
    await page.goto('./#/launch/f9-1');
    await page.getByRole('link', { name: 'SpaceX', exact: true }).click();
    const apple = page.getByRole('link', { name: 'Add to Apple Calendar' });
    await expect(page.getByTestId('launch-card').first()).toBeVisible();
    await expect(apple).toBeHidden();
    await page.getByText('Subscribe in your calendar').click();
    await expect(apple).toHaveAttribute('href', `${FEED}-121.ics`.replace('https', 'webcal'));
    await page.goto('./#/entity/ROCKET/164/Falcon%209');
    await expect(page.getByTestId('launch-card').first()).toBeVisible();
    await expect(page.getByText('Subscribe in your calendar')).toHaveCount(0);
  });
});

test('without the clipboard, the link is shown, selected, to copy by hand', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto('./#/settings');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByLabel('Calendar link')).toHaveValue(`${FEED}.ics`);
  expect(await page.evaluate(() => getSelection()?.toString() || (document.activeElement as HTMLInputElement).value)).toBe(`${FEED}.ics`);
});
