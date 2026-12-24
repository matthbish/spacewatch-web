import { readFileSync } from 'node:fs';
import { expect as base, test, type Page } from '@playwright/test';
import { isMobile, mockApi, seedStorage } from './helpers';

// As in globe.spec.ts, for CI's sake.
test.use({ deviceScaleFactor: 1 });
test.describe.configure({ timeout: 90_000 });
const expect = base.configure({ timeout: 15_000 });

const orbits = JSON.parse(readFileSync('src/globe/test-orbits.json', 'utf8')) as Record<string, unknown>;
// Seconds after the station comes out of the Earth's shadow, before dawn in Winterville.
const PASS = Date.parse('2026-12-29T11:08:00Z');
const STATION = { azimuth: 12, elevation: 27 };
const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function open(page: Page, opts: { now?: number; place?: object | null; camera?: boolean; motion?: 'granted' | 'denied'; path?: string } = {}) {
  await page.clock.install({ time: opts.now ?? PASS });
  await mockApi(page);
  await page.route('https://raw.githubusercontent.com/**', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(orbits[route.request().url().split('/').pop()!.replace('.json', '')]),
  }));
  // Browsers differ in what they answer without a person there, so the tests decide.
  await page.addInitScript((answer) => { Object.assign(DeviceOrientationEvent, { requestPermission: async () => answer }); }, opts.motion ?? 'granted');
  await page.addInitScript((allowed) => {
    const w = window as unknown as { tracks: MediaStreamTrack[] };
    w.tracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      if (!allowed) throw new DOMException('no', 'NotAllowedError');
      const c = document.createElement('canvas');
      c.width = 1080; c.height = 1920;
      const g = c.getContext('2d')!;
      g.fillStyle = '#10131c'; g.fillRect(0, 0, c.width, c.height);
      const stream = c.captureStream(5);
      w.tracks.push(...stream.getTracks());
      return stream;
    };
  }, opts.camera ?? true);
  if (opts.place !== null) await seedStorage(page, { 'spacewatch.place': opts.place ?? winterville });
  await page.goto(`./${opts.path ?? '#/globe/sky'}`);
}
/** Points the phone, by magnetic compass, reporting it over and over the way Android does. */
const point = (page: Page, heading: number, tilt: number) => page.evaluate(([h, t]) => {
  const w = window as unknown as { compass?: ReturnType<typeof setInterval> };
  clearInterval(w.compass);
  w.compass = setInterval(() => window.dispatchEvent(
    new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 360 - h, beta: 90 + t, gamma: 0, absolute: true })), 50);
}, [heading, tilt]);
const mark = (page: Page) => page.locator('.sky-mark', { hasText: 'ISS' });
const offCenter = async (page: Page) => {
  const box = (await page.locator('.sky').boundingBox())!;
  const m = await mark(page).evaluate((e) => ({ ...(e.getBoundingClientRect().toJSON() as DOMRect), shown: getComputedStyle(e).visibility }));
  return m.shown === 'visible' ? Math.hypot(m.x + 16 - box.x - box.width / 2, m.y + 22 - box.y - box.height / 2) : 9_999;
};

test('labels the station where it is, and steers you to it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await expect(page.getByRole('heading', { name: 'Point your phone at the sky' })).toBeVisible();
  await button(page, 'Start').click();
  await expect(page.getByText('Finding north…')).toBeVisible();
  await point(page, 190, 0);
  await expect(page.getByRole('heading', { name: 'International Space Station' })).toBeVisible();
  await expect(page.getByText('Space station · Visible now')).toBeVisible();
  await expect(page.locator('.sky__guide')).toHaveText(/Turn/);
  expect(await offCenter(page)).toBeGreaterThan(300);

  // Hold the phone at the direction PyEphem gives for that moment, corrected to a magnetic heading.
  const { azimuth, elevation } = STATION;
  await point(page, azimuth + 9.9, elevation);
  await expect(page.locator('.sky__guide')).toHaveText('Right in front of you');
  await expect.poll(() => offCenter(page)).toBeLessThan(60);
  await expect(mark(page)).toHaveClass(/is-visible/);
  expect(errors).toEqual([]);
});

test('dragging sideways lines it up, and can be undone', async ({ page }) => {
  await open(page);
  await button(page, 'Start').click();
  await point(page, STATION.azimuth + 9.9, STATION.elevation);
  await expect.poll(() => offCenter(page)).toBeLessThan(60);
  const x = () => mark(page).evaluate((e) => e.getBoundingClientRect().x);
  const before = await x();
  const box = (await page.locator('.sky').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + 160);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + 160, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await x()) - before).toBeGreaterThan(70);
  expect((await x()) - before).toBeLessThan(135);
  await button(page, 'Undo adjustment').click();
  await expect.poll(async () => Math.abs((await x()) - before)).toBeLessThan(40);
});

test('by day it says why there is nothing, and what comes next', async ({ page }) => {
  await open(page, { now: Date.parse('2026-12-28T17:00:00Z') });
  await button(page, 'Start').click();
  await point(page, 0, 20);
  await expect(page.getByRole('heading', { name: 'Nothing to see right now' })).toBeVisible();
  await expect(page.getByText('Orbits are from Dec 23, so times can be off by a few minutes.')).toBeVisible();
  await expect(page.getByText(/^Next: .+\. (Today|Tomorrow|\w+day, \w+ \d+) at \d+:\d+ [AP]M, look \w+\.$/)).toBeVisible();
});

test('works without the camera, and lets go of it on the way out', async ({ page }) => {
  await open(page, { camera: false });
  await button(page, 'Start').click();
  await point(page, 0, 20);
  await expect(page.getByText(/The camera is blocked/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'International Space Station' })).toBeVisible();
});

test('turns the camera off when you leave', async ({ page }) => {
  await open(page);
  await button(page, 'Start').click();
  await point(page, 0, 20);
  const live = () => page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((t) => t.readyState));
  await expect.poll(live).toEqual(['live']);
  await button(page, 'Back').click();
  await expect(page.locator('.sky')).toHaveCount(0);
  expect(await live()).toEqual(['ended']);
});

test('explains itself without a compass or a location', async ({ page }) => {
  await open(page, { place: null });
  await expect(page.getByRole('heading', { name: 'Where are you?' })).toBeVisible();
  await page.evaluate((p) => localStorage.setItem('spacewatch.place', JSON.stringify(p)), winterville);
  await page.reload();
  await button(page, 'Start').click();
  await expect(page.getByRole('heading', { name: 'No compass here' })).toBeVisible({ timeout: 10_000 });
});

test('a refusal is not taken at its word, but is explained when nothing comes', async ({ page }) => {
  await open(page, { motion: 'denied' });
  await button(page, 'Start').click();
  await point(page, 0, 20);
  await expect(page.getByRole('heading', { name: 'International Space Station' })).toBeVisible();
  await page.reload();
  await button(page, 'Start').click();
  await expect(page.getByRole('heading', { name: 'Motion sensors are blocked' })).toBeVisible({ timeout: 10_000 });
});

test('phones get there from Sightings, and Back returns to the globe', async ({ page }, info) => {
  test.skip(!isMobile(info), 'needs a phone');
  await open(page);
  await page.goto('./#/globe');
  await button(page, 'Sightings').click();
  await page.getByRole('link', { name: 'Find them with your camera' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sky' })).toBeVisible();
  await button(page, 'Back').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Globe' })).toBeVisible();
});

test('phones have it in the corner of the globe, clear of everything else', async ({ page }, info) => {
  await open(page, { path: '#/globe' });
  const sky = page.getByRole('link', { name: 'Sky: find satellites with your camera' });
  await expect(button(page, 'Zoom in')).toBeVisible();
  if (!isMobile(info)) { await expect(sky).toHaveCount(0); return; }
  for (const [width, height] of [[320, 568], [412, 839], [740, 360], [915, 412]]) {
    await page.setViewportSize({ width, height });
    const at = (await sky.boundingBox())!;
    const zoom = (await page.locator('.globe__zoom').boundingBox())!;
    const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    const size = `${width}x${height}`;
    expect(at.height, size).toBeGreaterThanOrEqual(43);
    expect(at.x + at.width, size).toBeLessThanOrEqual(width);
    expect(at.x, size).toBeGreaterThanOrEqual(title.x + title.width - 1);
    expect(at.x + at.width <= zoom.x || at.y + at.height <= zoom.y || zoom.y + zoom.height <= at.y, size).toBe(true);
    if (width < 840) expect(Math.abs(title.x + title.width / 2 - width / 2), size).toBeLessThan(width === 740 ? 60 : 6);
  }
  await sky.click();
  await expect(page.getByRole('heading', { name: 'Point your phone at the sky' })).toBeVisible();
});

test('a satellite can be looked for by name, and is still open on the way back', async ({ page }, info) => {
  test.skip(!isMobile(info), 'needs a phone');
  await open(page, { path: '#/globe' });
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('soyuz');
  await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
  const panel = page.locator('.globe-panel');
  const title = await panel.getByRole('heading').textContent();
  // A docked ship is one light with its station.
  await panel.getByRole('link', { name: 'Find it in the sky' }).click();
  await expect(page).toHaveURL(/#\/globe\/sky\/25544$/);
  await button(page, 'Start').click();
  await point(page, 190, 0);
  await expect(page.getByRole('heading', { name: 'International Space Station' })).toBeVisible();
  await expect(page.locator('.sky__guide')).toHaveText(/Turn/);
  await button(page, 'Back').click();
  await expect(panel.getByRole('heading', { name: title! })).toBeVisible();
});

test('there is no camera button for what cannot be seen', async ({ page }, info) => {
  test.skip(!isMobile(info), 'needs a phone');
  await open(page, { path: '#/globe' });
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('biir');
  await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
  await expect(page.locator('.globe-facts')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Find it in the sky' })).toHaveCount(0);
});

test('waits for the one you asked for, and steers you to where it will appear', async ({ page }) => {
  await open(page, { now: Date.parse('2026-12-29T09:00:00Z'), path: '#/globe/sky/25544' });
  await button(page, 'Start').click();
  await point(page, 190, 0);
  await expect(page.getByRole('heading', { name: 'International Space Station' })).toBeVisible();
  await expect(page.getByText('Today at 11:06 AM, look north.')).toBeVisible();
  await expect(page.locator('.sky__guide')).toHaveCount(0);

  await page.clock.setSystemTime(Date.parse('2026-12-29T10:55:00Z'));
  await expect(page.locator('.sky__guide')).toHaveText(/Turn/);
  await point(page, 352, 15);
  await expect(page.locator('.sky__guide')).toHaveText('It will appear in front of you');

  await page.clock.setSystemTime(PASS);
  await expect(page.getByText('Space station · Visible now')).toBeVisible();
});

test('moves on to the following pass when one goes by with the phone put away', async ({ page }) => {
  await open(page, { now: Date.parse('2026-12-29T10:55:00Z'), path: '#/globe/sky/25544' });
  await button(page, 'Start').click();
  await point(page, 352, 15);
  await expect(page.getByText('Today at 11:06 AM, look north.')).toBeVisible();
  await page.clock.setSystemTime(Date.parse('2026-12-29T14:30:00Z'));
  await expect(page.getByText('Today at 11:06 AM, look north.')).toHaveCount(0);
  await expect(page.locator('.sky__card')).toContainText(/(Tomorrow|day, .*) at \d+:\d\d [AP]M, look|Can't be seen/);
  await expect(page.locator('.sky__guide')).toHaveCount(0);
});

test('an unknown satellite falls back to whatever is up', async ({ page }) => {
  await open(page, { path: '#/globe/sky/1' });
  await button(page, 'Start').click();
  await point(page, 190, 0);
  await expect(page.getByRole('heading', { name: 'International Space Station' })).toBeVisible();
});

test('says when old orbits put things off their labels', async ({ page }) => {
  await open(page);
  await button(page, 'Start').click();
  await expect(page.getByText('Finding north…')).toBeVisible();
  await expect(page.getByText(/Orbits are from/)).toHaveCount(0);
  await point(page, 0, 20);
  await expect(page.getByText('Orbits are from Dec 23, so satellites can be a few minutes ahead of or behind their labels.')).toBeVisible();
});

test("doesn't mention orbits that are recent", async ({ page }) => {
  await open(page, { now: Date.parse('2026-12-25T22:30:00Z') });
  await button(page, 'Start').click();
  await point(page, 0, 20);
  await expect(page.locator('.sky__card').getByRole('heading')).toBeVisible();
  await expect(page.getByText(/Orbits are from/)).toHaveCount(0);
});
