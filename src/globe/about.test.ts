import { describe, expect, it } from 'vitest';
import { about } from './about';

describe('about', () => {
  it('knows well-known satellites by catalog number, whatever they are called', () => {
    expect(about('HST', 20580)).toMatch(/telescope/);
    expect(about('COSMOS 1867', 18187)).toMatch(/nuclear reactor/);
    expect(about('IDEFIX & ARIANE 42P R/B', 27422)).toMatch(/amateur radio/);
  });
  it('knows families, so new ships are covered', () => {
    expect(about('SOYUZ-MS 99', 1)).toMatch(/Russian ship/);
    expect(about('CREW DRAGON 99', 1)).toMatch(/crews/);
    expect(about('DRAGON CRS-99', 1)).toMatch(/cargo/);
    expect(about('COSMOS 9999', 1)).toMatch(/mostly military/);
  });
  it('turns catalog code names for rockets into real ones', () => {
    expect(about('SL-16 R/B', 1)).toMatch(/^An empty stage of a Soviet-designed Zenit rocket/);
    expect(about('SL-12 R/B(2)', 1)).toMatch(/Proton/);
    expect(about('ARIANE 40+ R/B', 1)).toMatch(/Ariane 4 /);
    expect(about('ATLAS CENTAUR 2', 694)).toMatch(/Atlas-Centaur/);
    expect(about('NEWCOMER R/B', 1)).toMatch(/^An empty stage of a rocket/);
  });
  it('says nothing rather than guess', () => {
    expect(about('PROBA-V', 1)).toBeNull();
    expect(about('COSMOS 2251 DEB', 1)).toBeNull();
  });
});
