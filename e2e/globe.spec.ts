import { readFileSync } from 'node:fs';
import { expect as base, test, type Page } from '@playwright/test';
import { HOUR, dto, isMobile, mockApi, navLink, seedStorage } from './helpers';

// CI draws this on the processor, slowly: fewer pixels, and more patience.
test.use({ deviceScaleFactor: 1 });
test.describe.configure({ timeout: 90_000 });
const expect = base.configure({ timeout: 15_000 });

const orbits = JSON.parse(readFileSync('src/globe/test-orbits.json', 'utf8')) as Record<string, unknown>;
const NOW = Date.parse('2026-12-24T00:00:00Z');
const winterville = { name: 'Winterville, NC', lat: 35.53, lon: -77.4 };

async function open(page: Page, opts: { place?: object | null; fail?: () => boolean; now?: number; updated?: Record<string, number>; crs?: () => object } = {}) {
  const requested: string[] = [];
  await page.clock.install({ time: opts.now ?? NOW });
  const cape = (id: string, mission: string, offset: number, type: string) => {
    const d = dto({ id, mission, rocketId: 164, rocket: 'Falcon 9 Block 5', providerId: 121, provider: 'SpaceX', location: 'Cape Canaveral SFS, FL, USA', country: 'USA', netOffsetMs: offset }, NOW);
    return { ...d, net_precision: { abbrev: 'MIN' }, mission: { ...d.mission, type }, pad: { ...d.pad, latitude: 28.56, longitude: -80.58 } };
  };
  await mockApi(page, { body: () => ({ results: [{ ...cape('crs', 'CRS-99', 9 * HOUR, 'Resupply'), ...opts.crs?.() }, cape('star', 'Starlink Group 99', 30 * HOUR, 'Communications')] }) });
  await page.route('https://raw.githubusercontent.com/**', (route) => {
    const file = route.request().url().split('/').pop()!.replace('.json', '');
    requested.push(file);
    return opts.fail?.() ? route.fulfill({ status: 503, body: '' })
      : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'text/plain', body: JSON.stringify({ ...(orbits[file] as object), ...(opts.updated?.[file] && { updated: opts.updated[file] }) }) });
  });
  if (opts.place !== null) await seedStorage(page, { 'spacewatch.place': opts.place ?? winterville });
  await page.goto('./#/globe');
  return requested;
}
const canvas = (page: Page) => page.getByTestId('globe-canvas');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const drawn = (page: Page, n: number) => expect(canvas(page)).toHaveAttribute('data-drawn', String(n));

test('is a tab, and stays within the space the navigation leaves', async ({ page }, info) => {
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Globe' })).toBeVisible();
  await expect(page).toHaveTitle('Globe · SpaceWatch');
  await expect(navLink(page, 'Globe')).toHaveAttribute('aria-current', 'page');
  const nav = (await page.getByRole('navigation', { name: 'Primary' }).boundingBox())!;
  const globe = (await canvas(page).boundingBox())!;
  if (isMobile(info)) expect(globe.y + globe.height).toBeCloseTo(nav.y, 0);
  else expect(globe.x).toBeCloseTo(nav.x + nav.width, 0);
  await navLink(page, 'Settings').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await navLink(page, 'Globe').click();
  await drawn(page, 12);
});

test('is how you left it after visiting another tab', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Show').click();
  await page.getByRole('switch', { name: 'Starlink' }).click();
  await page.getByRole('switch', { name: 'GPS' }).click();
  await drawn(page, 12);
  await button(page, 'Close').click();
  const label = page.locator('.globe-mark--place');
  const spot = async () => { const b = await label.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect); return [Math.round(b.x), Math.round(b.y)]; };
  await page.waitForTimeout(900);
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  await button(page, 'Zoom in').click();
  await page.waitForTimeout(1500);
  const before = await spot();
  await navLink(page, 'Favorites').click();
  await expect(canvas(page)).toHaveCount(0);
  await navLink(page, 'Globe').click();
  await drawn(page, 12);
  // Compared once it has settled: the globe is still easing back from under the panel at first.
  await expect.poll(async () => { const at = await spot(); return Math.max(Math.abs(at[0] - before[0]), Math.abs(at[1] - before[1])); }).toBeLessThanOrEqual(2);
  await button(page, 'Show').click();
  await expect(page.getByRole('switch', { name: 'Starlink' })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'GPS' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Bright satellites' })).toBeChecked();
});

test('the rest of the app never downloads any of it', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await mockApi(page);
  await page.goto('./');
  await expect(page.getByTestId('launch-card').first()).toBeVisible();
  expect(urls.filter((u) => /Globe|worker|earth-|githubusercontent/.test(u))).toEqual([]);
});

test('starts with stations, bright satellites, and GPS, and adds the rest when asked', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const requested = await open(page);
  await drawn(page, 12);
  await expect(canvas(page)).toHaveAttribute('data-photos', 'ready');
  expect(requested).toEqual(['core']);

  await button(page, 'Show').click();
  await expect(page.getByText('11,138')).toBeVisible();
  const starlink = page.getByRole('switch', { name: 'Starlink' });
  await expect(starlink).not.toBeChecked();
  await starlink.click();
  await expect(starlink).toBeChecked();
  await drawn(page, 15);
  await page.getByRole('switch', { name: 'Space junk' }).click();
  await drawn(page, 17);
  await starlink.click();
  await expect(starlink).not.toBeChecked();
  await drawn(page, 14);
  await starlink.click();
  await drawn(page, 17);
  expect(requested).toEqual(['core', 'starlink', 'debris']);
  expect(errors).toEqual([]);
});

test('finds the space station by name and says what it is, who is there, and when to look up', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('international');
  await button(page, 'International Space Station').click();
  const panel = page.getByRole('region', { name: 'International Space Station' });
  await expect(panel).toContainText('Height2');
  await expect(panel).toContainText(/17,1\d0 miles an hour/);
  await expect(panel).toContainText('Every 93 minutes');
  await expect(panel).toContainText('Launched1998');
  await expect(panel).toContainText('Soyuz-MS 29');
  await expect(panel).not.toContainText('NAUKA');
  await expect(panel.getByTestId('next-pass')).toContainText('Tuesday, Dec 29 at 11:06 AM. Look north for a bright dot moving east.');

  // It swings around to face the station, whose label can then be tapped.
  await expect(button(page, 'ISS')).toBeVisible();
  await button(page, 'Close').click();
  await expect(panel).toHaveCount(0);
  await expect(canvas(page)).toBeFocused();
  await button(page, 'ISS').click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('results stay above the phone keyboard, and Go picks the first', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Search').click();
  const field = page.getByLabel('Satellite name');
  await expect(field).toBeFocused();
  const clipped = await field.evaluate((e) => {
    const { outlineWidth, outlineOffset } = getComputedStyle(e);
    const ring = parseFloat(outlineWidth) + parseFloat(outlineOffset);
    const [box, frame] = [e.getBoundingClientRect(), e.closest('.globe-panel__body')!.getBoundingClientRect()];
    return ring <= 0 || box.top - ring < frame.top || box.left - ring < frame.left || box.right + ring > frame.right;
  });
  expect(clipped).toBe(false);
  await field.fill('hubble');
  const covered = 300;
  await page.evaluate((px) => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: innerHeight - px });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, covered);
  const result = button(page, 'Hubble Space Telescope');
  await expect.poll(async () => {
    const box = (await result.boundingBox())!;
    return box.y + box.height;
  }).toBeLessThanOrEqual(page.viewportSize()!.height - covered);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Hubble Space Telescope' })).toBeVisible();
  await expect(button(page, 'Show')).toBeVisible();
});

test('lists what to look up for, soonest first, and shows the one you pick', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Sightings').click();
  const panel = page.getByRole('region', { name: 'Sightings' });
  await expect(panel.getByText("Clouds aren't considered.")).toBeVisible();
  await expect(panel.getByText('Times more than a week out')).toBeVisible();
  const rows = panel.getByRole('listitem');
  const easy = await rows.count();
  expect(easy).toBeGreaterThan(5);
  await expect(panel.getByRole('heading', { level: 3 }).first()).toHaveText(/Today|Tomorrow/);
  await panel.getByRole('switch', { name: /Harder to spot/ }).click();
  expect(await rows.count()).toBeGreaterThanOrEqual(easy);

  const station = panel.getByRole('button', { name: /International Space Station/ }).first();
  await expect(station).toContainText('11:06 AM');
  await station.scrollIntoViewIfNeeded();
  const body = panel.locator('.globe-panel__body');
  const kept = await body.evaluate((e) => e.scrollTop);
  await station.click();
  await expect(page.getByRole('region', { name: 'International Space Station' })).toContainText('A laboratory the size of a football field');
  await expect(page.getByTestId('next-pass')).toContainText('Tuesday, Dec 29 at 11:06 AM. Look north for a bright dot moving east.');
  await button(page, 'Close').click();

  // The list keeps its place and switch, and a later pass shows that pass rather than the next.
  await button(page, 'Sightings').click();
  await expect(panel.getByRole('switch', { name: /Harder to spot/ })).toBeChecked();
  await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBeCloseTo(kept, -1);
  const later = panel.getByRole('button', { name: /International Space Station/ }).nth(1);
  const time = (await later.locator('.sightings__time').textContent())!;
  await later.click();
  await expect(page.getByTestId('next-pass')).toContainText(time);
  await expect(page.getByTestId('next-pass')).not.toContainText('Dec 29');
});

test('a pass you picked is there when you come back, unless you moved', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 51.51, longitude: -0.13 });
  await open(page);
  await drawn(page, 12);
  await button(page, 'Sightings').click();
  const panel = page.getByRole('region', { name: 'Sightings' });
  await panel.getByRole('button', { name: /International Space Station/ }).nth(1).click();
  const pass = page.getByTestId('next-pass');
  const said = (await pass.locator('dd').textContent())!;
  expect(said).toMatch(/Look/);
  await navLink(page, 'Favorites').click();
  await navLink(page, 'Globe').click();
  await expect(pass.locator('dd')).toHaveText(said);

  await navLink(page, 'Settings').click();
  await page.getByRole('button', { name: /current location/i }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('spacewatch.place'))).toContain('51.51');
  await navLink(page, 'Globe').click();
  await expect(page.getByRole('region', { name: 'International Space Station' })).toBeVisible();
  await expect(pass.locator('dd')).toHaveText(/Look|Not from/);
  await expect(pass.locator('dd')).not.toHaveText(said);
});

test('sightings turn their group on, and ask for a location first', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 35.53, longitude: -77.4 });
  await open(page, { place: null });
  await drawn(page, 12);
  await button(page, 'Show').click();
  await page.getByRole('switch', { name: 'Space stations' }).click();
  await drawn(page, 8);
  await button(page, 'Sightings').click();
  await button(page, 'Use my current location').click();
  await page.getByRole('button', { name: /International Space Station/ }).first().click();
  await expect(page.getByRole('region', { name: 'International Space Station' })).toBeVisible();
  await drawn(page, 12);
});

test('tiny satellites are not offered as something to see', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('biir');
  await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
  await expect(page.locator('.globe-facts')).toBeVisible();
  await expect(page.getByTestId('next-pass')).toHaveCount(0);
});

test('without a location, it offers to set one instead of guessing', async ({ page }) => {
  await open(page, { place: null });
  await drawn(page, 12);
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('hubble');
  await button(page, 'Hubble Space Telescope').click();
  await expect(button(page, 'Add to calendar')).toHaveCount(0);
  await page.getByRole('link', { name: 'Set your location to find out when' }).click();
  await expect(page.getByRole('heading', { name: 'Your location' })).toBeFocused();
});

test('a tap picks what is under it', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('hubble');
  await button(page, 'Hubble Space Telescope').click();
  const ring = page.locator('.globe-mark--ring');
  const position = () => ring.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, shown: getComputedStyle(e).visibility }; });
  await expect.poll(async () => (await position()).shown).toBe('visible');
  await page.waitForTimeout(1500);
  const { x, y } = await position();
  await button(page, 'Close').click();
  await page.waitForTimeout(800);

  // Closing the panel recenters the globe on phones, so look for it straight up or down from there.
  let hit = false;
  for (let dy = 0; dy <= 320 && !hit; dy += 14) {
    await page.mouse.click(x, y + dy);
    hit = await page.getByRole('region', { name: 'Hubble Space Telescope' }).isVisible();
  }
  expect(hit).toBe(true);
});

test('keys and buttons turn and zoom it too', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  const label = page.locator('.globe-mark--place');
  const at = () => label.evaluate((e) => `${getComputedStyle(e).visibility} ${(e as HTMLElement).style.transform}`);
  const before = await at();
  await canvas(page).focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(at).not.toBe(before);
  const turned = await at();
  await button(page, 'Zoom in').click();
  await expect.poll(at).not.toBe(turned);
});

const centered = async (page: Page) => {
  const globe = (await canvas(page).boundingBox())!;
  const mark = await page.locator('.globe-mark--place').evaluate((e) => ({ ...(e.getBoundingClientRect().toJSON() as DOMRect), shown: getComputedStyle(e).visibility }));
  return mark.shown === 'visible' && Math.abs(mark.x - globe.x - globe.width / 2) < 3 && Math.abs(mark.y - globe.y - globe.height / 2) < 3;
};

test('one button comes back to the saved location', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  expect(await centered(page)).toBe(true);
  await canvas(page).focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowLeft');
  await button(page, 'Zoom out').click();
  await expect.poll(() => centered(page)).toBe(false);
  await button(page, 'Go to my location').click();
  await expect.poll(() => centered(page)).toBe(true);
});

test('with no saved location, it finds and keeps the current one', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 51.5072, longitude: -0.1276 });
  await open(page, { place: null });
  await drawn(page, 12);
  await expect(page.locator('.globe-mark--place')).toHaveCount(0);
  await button(page, 'Go to my location').click();
  await expect.poll(async () => (await page.locator('.globe-mark--place').count()) > 0 && centered(page)).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('spacewatch.place')!) as object)).toMatchObject({ lat: 51.51, lon: -0.13 });
});

test('says so when the current location is refused', async ({ page, context }) => {
  await context.clearPermissions();
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) => fail?.({ code: 1 } as GeolocationPositionError);
  });
  await open(page, { place: null });
  await drawn(page, 12);
  await button(page, 'Go to my location').click();
  await expect(page.getByText("Couldn't get your location. You can type one in Settings.")).toBeVisible();
  await expect(button(page, 'Go to my location')).toBeEnabled();
});

test('drag turns the globe without selecting anything', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  const label = page.locator('.globe-mark--place');
  await expect(label).toHaveCSS('visibility', 'visible');
  const x = () => label.evaluate((e) => e.getBoundingClientRect().x);
  const start = await x();
  const box = (await canvas(page).boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy, { steps: 8 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect.poll(async () => (await x()) - start).toBeGreaterThan(50);
  expect((await x()) - start).toBeLessThan(110);
  await expect(page.locator('.globe-panel')).toHaveCount(0);
});

test('lights up where a recent launch went', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Launches').click();
  await page.getByRole('list', { name: 'Recent launches' }).getByRole('button', { name: /Amazon Leo \(LF-04\)/ }).click();
  const panel = page.getByRole('region', { name: 'Amazon Leo (LF-04)' });
  await expect(panel).toContainText('Falcon 9 Block 5 · Launched Dec 19');
  await expect(panel).toContainText('6 objects from this launch are in orbit');
  await expect(panel).toContainText('KUIPER-00736');
});

test('shows where the next launches will fly', async ({ page }) => {
  await open(page);
  await button(page, 'Launches').click();
  const list = page.getByRole('list', { name: 'Upcoming launches' });
  await list.getByRole('button', { name: /CRS-99/ }).click();
  await expect(page.getByText('Launch site', { exact: true })).toBeVisible();
  await expect(page.getByText('The line is its estimated path to orbit.')).toBeVisible();
  await button(page, 'Launches').click();
  await list.getByRole('button', { name: /Starlink Group 99/ }).click();
  await expect(page.getByText('The lines are the ways it could fly to orbit.')).toBeVisible();
  await page.getByRole('link', { name: 'Launch details' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Starlink Group 99' })).toBeVisible();
});

test('time can be sped up, and comes back to now', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await expect(page.getByTestId('globe-clock')).toHaveCount(0);
  await page.getByRole('button', { name: /^Live/ }).click();
  await page.getByRole('button', { name: /^1 min\/s/ }).click();
  const clock = page.getByTestId('globe-clock');
  await expect.poll(async () => {
    const text = (await clock.evaluate((e) => e.firstChild!.textContent))!;
    return Date.parse(`${text.replace(/^\w+, /, '').replace(/, (\d+:)/, ' 2026 $1')} UTC`) - NOW;
  }, { timeout: 15_000 }).toBeGreaterThan(20 * 60_000);
  await drawn(page, 12);
  await page.getByRole('button', { name: /^10 min\/s/ }).click();
  await expect(clock).toHaveCount(0);
});

test('says so when positions cannot be loaded, and recovers', async ({ page }) => {
  let down = true;
  await open(page, { fail: () => down });
  await expect(page.getByText("Couldn't load satellite positions.")).toBeVisible();
  down = false;
  await button(page, 'Try again').click();
  await drawn(page, 12);
  await expect(page.getByText("Couldn't load satellite positions.")).toHaveCount(0);
});

test('admits when the orbits are old', async ({ page }) => {
  await open(page, { now: NOW + 9 * 24 * HOUR });
  await button(page, 'Show').click();
  await expect(page.getByText(/positions may be off/)).toBeVisible();
  await button(page, 'Sightings').click();
  await expect(page.getByText('Orbits are from Dec 23, 2026, so times can be off by a few minutes.')).toHaveCount(1);
  await page.getByRole('listitem').getByRole('button', { name: /Space Station/ }).first().click();
  await expect(page.getByTestId('next-pass')).toContainText('Orbits are from Dec 23, 2026, so times can be off by a few minutes.');
  const download = page.waitForEvent('download');
  await button(page, 'Add to calendar').click();
  const event = readFileSync(await (await download).path(), 'utf8').replace(/\r\n /g, '');
  expect(event).toContain('Orbits are from Dec 23');
});

test('admits when only some of the orbits are old', async ({ page }) => {
  const now = NOW + 9 * 24 * HOUR;
  await open(page, { now, updated: { core: now - HOUR } });
  await button(page, 'Show').click();
  const hint = page.getByText(/Orbits updated/);
  await expect(hint).toContainText('January 1');
  await expect(hint).not.toContainText('may be off');
  const starlink = page.getByRole('switch', { name: 'Starlink' });
  await starlink.click();
  await expect(hint).toContainText('December 23');
  await expect(hint).toContainText('positions may be off');
  await starlink.click();
  await expect(hint).toContainText('January 1');
  await button(page, 'Launches').click();
  const old = page.getByText('Orbits are from Dec 23, 2026, so positions may be off.');
  await expect(old).toBeVisible();
  await page.getByRole('list', { name: 'Recent launches' }).getByRole('button').first().click();
  await expect(old).toBeVisible();
});

test('an open launch follows its new time after a refresh', async ({ page }) => {
  let changes: object = {};
  await open(page, { crs: () => changes });
  await button(page, 'Launches').click();
  await page.getByRole('list', { name: 'Upcoming launches' }).getByRole('button', { name: /CRS-99/ }).click();
  const panel = page.getByRole('region', { name: 'CRS-99' });
  await expect(panel).toContainText('Dec 24, 2026, 9:00 AM');
  const refreshLater = async () => {
    await page.clock.fastForward(4 * HOUR);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
  changes = { net: new Date(NOW + 20 * HOUR).toISOString() };
  await refreshLater();
  await expect(panel).toContainText('Dec 24, 2026, 8:00 PM');
  changes = { net: new Date(NOW + 21 * HOUR).toISOString(), net_precision: { abbrev: 'M' } };
  await refreshLater();
  await expect(panel).toContainText('December 2026');
  await expect(panel).not.toContainText('T−');
});

test('a missing worker file asks for a reload, not a better browser', async ({ page }) => {
  await page.route('**/assets/worker-*.js', (route) => route.fulfill({ status: 404, body: '' }));
  await open(page);
  await expect(page.getByRole('heading', { name: "Couldn't load the globe" })).toBeVisible();
  await page.unroute('**/assets/worker-*.js');
  await button(page, 'Reload').click();
  await drawn(page, 12);
});

test('a satellite can still be opened when only the main file failed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.route('**/orbit-data/core.json', (route) => route.fulfill({ status: 503, body: '' }));
  await page.reload();
  await expect(page.getByText("Couldn't load satellite positions.")).toBeVisible();
  await button(page, 'Show').click();
  await page.getByRole('switch', { name: 'Starlink' }).click();
  await button(page, 'Search').click();
  await page.getByRole('searchbox').fill('starlink');
  await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
  await expect(page.getByRole('region', { name: /STARLINK/ })).toContainText('Height');
  expect(errors).toEqual([]);
});

test("doesn't mention orbits that are a day or two old", async ({ page }) => {
  await open(page, { now: NOW + 2 * 24 * HOUR });
  await button(page, 'Sightings').click();
  await expect(page.getByText(/more than a week out can shift/)).toBeVisible();
  await expect(page.getByText(/Orbits are from/)).toHaveCount(0);
});

test('comes back after the phone takes away its graphics memory', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await canvas(page).evaluate(async (c: HTMLCanvasElement) => {
    const extension = c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const event = (name: string) => new Promise((done) => c.addEventListener(name, done, { once: true }));
    const lost = event('webglcontextlost');
    extension.loseContext();
    await lost;
    c.dataset.drawn = 'gone';
    const restored = event('webglcontextrestored');
    setTimeout(() => extension.restoreContext(), 50);
    await restored;
  });
  await drawn(page, 12);
});

test('explains itself on a device without 3D graphics', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type === 'webgl2' ? null : (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await open(page);
  await expect(page.getByRole('heading', { name: "The globe can't be shown here" })).toBeVisible();
  await navLink(page, 'Launches').click();
  await expect(page.getByTestId('launch-card').first()).toBeVisible();
});

test('leaving and returning starts cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  for (let i = 0; i < 4; i++) {
    await drawn(page, 12);
    await page.goto('./#/favorites');
    await expect(page.getByRole('heading', { level: 1, name: 'Favorites' })).toBeVisible();
    await expect(canvas(page)).toHaveCount(0);
    await page.goto('./#/globe');
  }
  await drawn(page, 12);
  expect(errors).toEqual([]);
});

test('on its side, a phone still has room for both panel and globe', async ({ page }, info) => {
  test.skip(!isMobile(info), 'mobile layout');
  await page.setViewportSize({ width: 740, height: 360 });
  await open(page);
  await button(page, 'Show').click();
  const panel = (await page.getByRole('region', { name: 'Show' }).boundingBox())!;
  expect(panel.y).toBeGreaterThanOrEqual(0);
  expect(panel.height).toBeGreaterThan(180);
  expect(panel.x + panel.width).toBeLessThan(400);
  await button(page, 'Close').click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('fits small phones: every control on screen and big enough to tap', async ({ page }, info) => {
  test.skip(!isMobile(info), 'mobile layout');
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 640 });
    if (width === 320) await open(page);
    for (const name of ['Show', 'Launches', 'Sightings', 'Search', 'Zoom in', 'Zoom out', 'Go to my location']) {
      const box = (await button(page, name).boundingBox())!;
      expect(box.x, `${name} at ${width}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name} at ${width}`).toBeLessThanOrEqual(width);
      expect(Math.min(box.width, box.height), `${name} at ${width}`).toBeGreaterThanOrEqual(43);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a panel left open past a pass looks up the next one', async ({ page }) => {
  await open(page, { now: Date.parse('2026-12-29T10:55:00Z') });
  await drawn(page, 12);
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('international');
  await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
  const pass = page.getByTestId('next-pass');
  await expect(pass).toContainText('Today at 11:06 AM.');
  await page.clock.setSystemTime(Date.parse('2026-12-29T14:30:00Z'));
  await expect(pass).not.toContainText('Today at 11:06 AM.');
  await expect(pass).toContainText(/ at \d+:\d\d [AP]M\. Look|Not from Winterville/);
});

async function openStation(page: Page) {
  await drawn(page, 12);
  await button(page, 'Search').click();
  await page.getByLabel('Satellite name').fill('international');
  await page.getByRole('list', { name: 'Results' }).getByRole('button').first().click();
  await expect(page.getByTestId('next-pass')).toContainText('at 11:06 AM');
}
async function calendarText(page: Page) {
  const download = page.waitForEvent('download');
  await button(page, 'Add to calendar').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('satellite-pass.ics');
  return readFileSync(await file.path(), 'utf8').replace(/\r\n /g, '');
}

test('a pass goes on the calendar at its real time, however fast the globe runs', async ({ page }) => {
  await open(page);
  await openStation(page);
  const first = await calendarText(page);
  expect(first).toContain('SUMMARY:International Space Station passes over');
  expect(first).toMatch(/DTSTART:20261229T1106\d\dZ/);
  expect(first).toContain('Worked out for Winterville\\, NC.');
  expect(first).toMatch(/#\/globe\/sky\/25544\r\n/);
  await page.getByRole('button', { name: /^Live/ }).click();
  await page.getByRole('button', { name: /^1 min\/s/ }).click();
  await expect(page.getByTestId('globe-clock')).toBeVisible();
  const again = await calendarText(page);
  const line = (text: string, name: string) => new RegExp(`${name}:.*`).exec(text)![0];
  for (const name of ['UID', 'DTSTART', 'DTEND']) expect(line(again, name)).toBe(line(first, name));
});

test('a pass already underway is for looking up, not the calendar', async ({ page }) => {
  await open(page, { now: Date.parse('2026-12-29T10:55:00Z') });
  await openStation(page);
  await expect(button(page, 'Add to calendar')).toBeVisible();
  await page.clock.setSystemTime(Date.parse('2026-12-29T11:08:00Z'));
  await expect(button(page, 'Add to calendar')).toHaveCount(0);
  await expect(page.getByTestId('next-pass')).toContainText('Today at 11:06 AM');
});

test('a pass picked for one place is dropped when another tab moves you', async ({ page }) => {
  await open(page);
  await drawn(page, 12);
  await button(page, 'Sightings').click();
  await page.getByRole('region', { name: 'Sightings' }).getByRole('button', { name: /International Space Station/ }).nth(1).click();
  const pass = page.getByTestId('next-pass').locator('dd');
  const said = await pass.textContent();
  const other = await page.context().newPage();
  await other.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await other.goto(page.url());
  await other.evaluate(() => localStorage.setItem('spacewatch.place', JSON.stringify({ name: 'Orlando, FL', lat: 28.54, lon: -81.38 })));
  await expect(pass).toHaveText(/Look|Not from Orlando/);
  await expect(pass).not.toHaveText(said!);
});

test('the calendar button has room under a pass, whichever way the phone is held', async ({ page }, info) => {
  test.skip(!isMobile(info), 'mobile layout');
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page);
  await openStation(page);
  for (const [width, height] of [[360, 740], [740, 360], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await button(page, 'Add to calendar').scrollIntoViewIfNeeded();
    const add = (await button(page, 'Add to calendar').boundingBox())!;
    const find = (await page.getByRole('link', { name: 'Find it in the sky' }).boundingBox())!;
    const body = (await page.locator('.globe-panel__body').boundingBox())!;
    expect(add.y, `${width}`).toBeGreaterThanOrEqual(find.y + find.height);
    expect(add.height).toBeGreaterThanOrEqual(43);
    expect(add.y + add.height).toBeLessThanOrEqual(body.y + body.height + 1);
    expect(await page.locator('.globe-panel__body').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
});
