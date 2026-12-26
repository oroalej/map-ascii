import type { PowerLine, PowerStation } from '@atlas/shared';
import { expect, it } from 'vitest';
import { tileAround, Uprights } from '../../drawings/upright';
import type { WildScene } from '../../wildlife/scene';
import { HERE, placeAt } from '../../wildlife/frog-testing';
import { GROUND } from '../testing';
import { PowerPeople } from './people';
import { STEEL_PICTURES, type SteelPicture } from './pictures';
import { raiseLine, raiseStation, type Detail } from './raise';

type Place = [number, number];
const places = (...all: Place[]) => all.map(([x, y]) => placeAt(x, y));
const YARD = places([0, 0], [100, 0], [100, 100], [0, 100]);
const STATION: PowerStation = {
  ...{ id: 'yard', name: 'Yard', yard: YARD, gravel: [YARD], gates: places([50, 0]), high: 15 },
  frames: [places([20, 20], [40, 20], [60, 20]), places([20, 60], [40, 60], [60, 60])],
  buses: [places([30, 20], [30, 60])],
  banks: [places([70, 70], [95, 70], [95, 95], [70, 95])],
  units: [[...placeAt(80, 40), 0]],
};
const LINE: PowerLine = {
  ...{ id: 'far', name: 'Far', kv: 230, high: 40, wires: 6, tied: ['start'] },
  towers: places([30, 20], [30, -200], [30, -400]),
};
const raised = (detail: Detail, of: 'station' | 'line') => {
  const list = new Uprights<SteelPicture>(STEEL_PICTURES);
  list.begin(tileAround({ lng: HERE[0], lat: HERE[1] }));
  if (of === 'station') raiseStation(list, STATION, GROUND, detail);
  else raiseLine(list, LINE, GROUND, detail, STATION.high);
  return list.length;
};
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false, wet: 0, rain: 0 },
    bounds: [...placeAt(-50, 150), ...placeAt(150, -50)],
    ...over,
  }) as unknown as WildScene;

it('has more of its steel and wires the closer it is seen', () => {
  for (const of of ['station', 'line'] as const) {
    expect(raised('far', of)).toBeGreaterThan(0);
    expect(raised('plain', of)).toBeGreaterThan(raised('far', of));
    expect(raised('fine', of)).toBeGreaterThan(raised('plain', of));
  }
});

it('hums, and crackles only while it is wet', () => {
  const all = new PowerPeople([STATION], GROUND);
  const kinds = (over?: Partial<WildScene>) => {
    all.update(scene(over));
    return all.places.map(({ kind, force }) => [kind, force]);
  };
  expect(kinds()).toEqual([['substation', undefined]]);
  expect(kinds({ rain: 0.8 })).toEqual([['substation', undefined], ['corona', 0.8]]); // prettier-ignore
  expect(kinds({ wet: 0.5 })).toEqual([['substation', undefined], ['corona', 0.3]]); // prettier-ignore
  // From afar too: how loud it is there is the mix's.
  expect(kinds({ wide: 9 })).toHaveLength(1);
});

it('has somebody go round its yard by day, who waves back', () => {
  const all = new PowerPeople([STATION], GROUND);
  const one = (over?: Partial<WildScene>) => all.update(scene(over)).added?.[0];
  let before = GROUND.meters([one()!.lng, one()!.lat]);
  for (let time = 5000; time < 5200; time += 0.5) {
    const now = one({ time, minutes: 600 + (time - 5000) / 60 })!;
    const at = GROUND.meters([now.lng, now.lat]);
    expect(Math.hypot(at[0] - before[0], at[1] - before[1])).toBeLessThan(1);
    before = at;
  }
  expect(one({ minutes: 1300 })).toBeUndefined();
  expect(one({ storm: true })).toBeUndefined();
  const { lng, lat } = one()!;
  all.poke([lng, lat]);
  one({ time: 5000.1 });
  expect(one({ time: 5000.2 })!.emoji).toMatchObject({ mood: 'wave', poke: true });
});

it('spits sparks where it is touched, and nowhere else', () => {
  const all = new PowerPeople([STATION], GROUND);
  const touched = (x: number, y: number) => {
    all.clear();
    all.poke(placeAt(x, y));
    return all.update(scene({ minutes: 1300 }));
  };
  const { cues, touches } = touched(41, 22);
  expect(cues).toEqual([expect.objectContaining({ kind: 'spark' })]);
  expect(touches).toHaveLength(1);
  expect(all.update(scene({ minutes: 1300, clock: 12 })).touches).toBeUndefined();
  // In a storm the shared time stands still, but not these.
  all.poke(placeAt(41, 22) as Place);
  expect(all.update(scene({ storm: true, clock: 20 })).touches).toHaveLength(1);
  expect(all.update(scene({ storm: true, clock: 22 })).touches).toBeUndefined();
  for (const [x, y] of [[-30, 20], [98, 2]] as const) expect(touched(x, y).cues).toBeUndefined(); // prettier-ignore
});
