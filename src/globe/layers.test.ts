import { expect, it } from 'vitest';
import { searchNames, splitName } from './layers';

const groups = [{ layer: 'bright' as const, names: ['Hubble Space Telescope', 'COSMOS 1'] }, { layer: 'starlink' as const, names: ['STARLINK-1', 'STARLINK-10', 'MY-STARLINK'] }];

it('finds names in any case, those starting with the text first, up to the limit', () => {
  expect(searchNames('hub', groups).map((f) => f.name)).toEqual(['Hubble Space Telescope']);
  expect(searchNames('starlink', groups).map((f) => f.name)).toEqual(['STARLINK-1', 'STARLINK-10', 'MY-STARLINK']);
  expect(searchNames('starlink', groups, 2)).toEqual([
    { layer: 'starlink', index: 0, name: 'STARLINK-1' }, { layer: 'starlink', index: 1, name: 'STARLINK-10' },
  ]);
  expect(searchNames(' s ', groups)).toEqual([]);
});

it('splits a launch name into rocket and mission', () => {
  expect(splitName('Falcon 9 Block 5 | Amazon Leo (LF-04)')).toEqual({ rocket: 'Falcon 9 Block 5', mission: 'Amazon Leo (LF-04)' });
  expect(splitName('Mystery')).toEqual({ rocket: null, mission: 'Mystery' });
});
