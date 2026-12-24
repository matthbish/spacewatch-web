import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { feedUrl } from '../feed';
import { getState } from '../store';
import { CalendarFeed } from './CalendarFeed';

const device = (userAgent: string, over: Record<string, unknown> = {}) =>
  vi.stubGlobal('navigator', new Proxy(navigator, {
    get: (target, key) => ({ userAgent, platform: '', maxTouchPoints: 0, ...over } as Record<PropertyKey, unknown>)[key] ?? Reflect.get(target, key),
  }));
const links = () => screen.queryAllByRole('link').map((a) => a.textContent);

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['iPhone', ['Add to Apple Calendar'], /on a computer/],
  ['Android', [], /takes a computer/],
  ['Macintosh', ['Add to Apple Calendar', 'Add to Google Calendar'], /^For Outlook/],
  ['Windows', ['Add to Google Calendar'], /^For Outlook/],
])('offers what works on %s, and always the link', (ua, expected, steps) => {
  device(ua);
  render(<CalendarFeed />);
  expect(links()).toEqual(expected);
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
  expect(screen.getByTestId('feed-steps').textContent).toMatch(steps);
  expect(screen.getByText(/sometimes a day or more/)).toBeTruthy();
});

it("subscribes to one provider's calendar, and copies its link", async () => {
  const writeText = vi.fn(async () => {});
  device('Macintosh', { clipboard: { writeText } });
  render(<CalendarFeed providerId="121" />);
  expect(screen.getByRole('link', { name: 'Add to Apple Calendar' }).getAttribute('href')).toMatch(/^webcal:.*launches-121\.ics$/);
  expect(screen.getByRole('link', { name: 'Add to Google Calendar' }).getAttribute('href')).toMatch(/launches-121\.ics$/);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  await waitFor(() => expect(getState().toast?.text).toBe('Link copied'));
  expect(writeText).toHaveBeenCalledWith(feedUrl('121'));
  expect(screen.queryByLabelText('Calendar link')).toBeNull();
});

it.each([
  ['refuses', { writeText: async () => { throw new DOMException('no', 'NotAllowedError'); } }],
  ['is missing', {}],
])('shows the link to copy by hand when the clipboard %s', async (_, clipboard) => {
  device('Windows', { clipboard });
  render(<CalendarFeed />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  expect((await screen.findByLabelText<HTMLInputElement>('Calendar link')).value).toBe(feedUrl());
});
