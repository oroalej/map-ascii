import type { Grounds as Laid } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { WildScene } from '../wildlife/scene';
import { skyAnchor } from '../life/sky';
import { Grounds } from './index';

const M = 1 / 111_195;
const place = (east: number, south: number) => [123 + east * M, 13 - south * M] as [number, number];
const square = (east: number, south: number, side: number) =>
  [[0, 0], [side, 0], [side, side], [0, side]].map(([x, y]) => place(east + x!, south + y!)); // prettier-ignore
const laid = {
  courses: [],
  ponds: [],
  tilled: [{ ring: square(0, 0, 200), way: 0, worked: true, lies: 'plowed' }],
  landfills: [
    {
      id: 'heap',
      yard: square(400, 0, 90),
      heap: square(410, 40, 40),
      way: [place(420, 0), place(425, 20)],
      face: [place(410, 40), place(450, 40)],
      deep: 20,
      hours: [6, 18],
    },
  ],
} as unknown as Laid;
const grounds = () => new Grounds(skyAnchor([122.99, 12.99, 123.01, 13.01]), laid);
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false },
    bounds: [...place(-20, 220), ...place(220, -20)],
    ...over,
  }) as unknown as WildScene;

it('names what of the grounds is in view, from where they are drawn', () => {
  const all = grounds();
  all.update(scene());
  expect(all.seen).toEqual(['large-fields']);
  all.update(scene({ bounds: [...place(390, 100), ...place(500, -10)] as never }));
  expect(all.seen).toEqual(['landfill']);
  all.update(scene({ wide: 8 }));
  expect(all.seen).toEqual([]);
});

it('has a tractor’s driver wave to a click, and nobody once they rest', () => {
  const all = grounds();
  const tractors = (over?: Partial<WildScene>) =>
    all.update(scene(over)).filter(({ vehicle }) => vehicle === 'tractor');
  const [first] = tractors();
  expect(first).toMatchObject({ kind: 'vehicle', dusty: expect.any(Number) });
  expect(first!.emoji).toBeUndefined();
  all.poke([first!.lng, first!.lat]);
  expect(tractors({ clock: 10.1 })[0]!.emoji).toMatchObject({ mood: 'wave', poke: true });
  expect(tractors({ clock: 14 })[0]!.emoji).toBeUndefined();
  const [rests] = tractors({ clock: 15, minutes: 1300 });
  expect(rests).toMatchObject({ parked: true });
  all.poke([rests!.lng, rests!.lat]);
  expect(tractors({ clock: 15.1, minutes: 1300 })[0]!.emoji).toBeUndefined();
});
