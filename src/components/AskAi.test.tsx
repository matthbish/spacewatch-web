import { render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { launch } from '../test-fixtures';
import { AskAi, launchPrompt } from './AskAi';

it('opens each chat in a new tab with the launch prefilled', () => {
  const l = launch({ missionName: 'Starlink 12-3', rocketName: 'Falcon 9' });
  render(<AskAi launch={l} />);
  for (const name of ['ChatGPT', 'Claude', 'Perplexity']) {
    const a = screen.getByRole('link', { name });
    expect(a.getAttribute('target')).toBe('_blank');
    const q = new URL(a.getAttribute('href')!).searchParams.get('q');
    expect(q).toBe(launchPrompt(l));
  }
});

it('sends only the launch basics, not status or description', () => {
  expect(launchPrompt(launch())).not.toMatch(/Status|Description|Mission type/);
});

it('leaves out fields the API did not provide', () => {
  const p = launchPrompt(launch({ rocketName: null, padName: null, locationName: null }));
  expect(p).not.toMatch(/Rocket:|Launch site:|null/);
});

it('never states a time for a launch that only has a date', () => {
  const p = launchPrompt(launch({ net: Date.parse('2027-01-31T00:00:00Z'), netPrecision: 'M', netIsPrecise: false }));
  expect(p).toContain('Launch time: January 2027 (no exact time yet)');
});

it("doesn't pass off a time the schedule no longer has as current", () => {
  expect(launchPrompt(launch(), false)).toMatch(/Last known launch time, which may have changed: \d{4}/);
  expect(launchPrompt(launch({ net: 0 }), false)).not.toMatch(/launch time|1970/);
});
