import { describe, expect, it } from 'vitest';
import { runtimeRides, type RidesConfig } from './rides';
import { CityLife } from './schemas';

const source = 'An ordinance';
const config: RidesConfig = {
  colors: { blue: '#1e78ff', white: '#f0f0f0', green: '#22b14c' },
  tricycles: [
    { areas: ['North'], colors: { blue: 1 }, source },
    { areas: ['South', 'East'], colors: { white: 1, green: 3 }, source },
  ],
  pedicabs: {
    ...{ label: 'Padyak', share: 0.5, source },
    areas: [
      { name: 'Villa', at: [123.2, 13.6], reach_m: 300, colors: ['blue', 'white'], source },
      { name: 'Hill', at: [123.3, 13.6], reach_m: 200, source },
    ],
  },
};
const problems = (change: (own: RidesConfig) => void) => {
  const own = structuredClone(config);
  change(own);
  return (
    CityLife.safeParse({ rides: own, source }).error?.issues.map(({ message }) => message) ?? []
  );
};

describe('rides by area', () => {
  it('turns named colors into numbers, and weights into shares', () => {
    const { tricycles, pedicabs } = runtimeRides(config);
    expect(tricycles).toEqual([
      { areas: ['North'], liveries: [[[0x1e78ff], 1]] },
      {
        areas: ['South', 'East'],
        liveries: [
          [[0xf0f0f0], 0.25],
          [[0x22b14c], 1],
        ],
      },
    ]);
    expect(pedicabs).toEqual({
      ...{ label: 'Padyak', share: 0.5 },
      areas: [
        { at: [123.2, 13.6], reach: 300, livery: [0x1e78ff, 0xf0f0f0] },
        { at: [123.3, 13.6], reach: 200 },
      ],
    });
  });

  it('takes no color without a name, and no area twice', () => {
    expect(problems(() => {})).toEqual([]);
    expect(problems((own) => (own.tricycles![0]!.colors = { mauve: 1 }))).not.toEqual([]);
    expect(problems((own) => (own.pedicabs!.areas[1]!.colors = ['mauve']))).not.toEqual([]);
    expect(problems((own) => own.tricycles![1]!.areas.push('North'))).not.toEqual([]);
    expect(problems((own) => (own.colors.blue = 'blue'))).not.toEqual([]);
  });
});
