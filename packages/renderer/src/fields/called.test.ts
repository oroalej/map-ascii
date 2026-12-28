import { TILE_EXTENT, lngLatToTile } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packFootprints, type LifeField, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { skyAnchor } from '../life/sky';
import { EVERGREEN } from '../life/year';
import { HERE } from '../wildlife/frog-testing';
import { CALLED, STEPS, calledClock, growthAt, looksOf, stepAfter } from './called';
import { burningOn } from './burning';
import { drawPaddies } from './drawing';
import { isToil, plotLook, shiftOf, type Farm, type FieldStep } from './farms';
import { Fields, type FieldView } from './index';
import { Look } from './looks';
import { CROPS, farmWith, fieldOn } from './testing';

vi.mock('./drawing', () => ({ drawPaddies: vi.fn(), linkPaddies: vi.fn(), FARTHEST: 12 }));

const FARM = farmWith('guard');
const scene = fieldOn(FARM);
const [LNG, LAT] = [
  (scene.bounds[0] + scene.bounds[2]) / 2,
  (scene.bounds[1] + scene.bounds[3]) / 2,
];
const anchor = skyAnchor([HERE[0] - 0.1, HERE[1] - 0.1, HERE[0] + 0.1, HERE[1] + 0.1]);
/** Farmland all round. */
const tiles: LifeTile[] = (() => {
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, LNG, LAT),
    whole = [[0, 0], [TILE_EXTENT, 0], [TILE_EXTENT, TILE_EXTENT], [0, TILE_EXTENT]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
  return Array.from({ length: 9 }, (_, i) => {
    const tile = { z: 16, x: Math.floor(x / TILE_EXTENT) + (i % 3) - 1, y: Math.floor(y / TILE_EXTENT) + Math.floor(i / 3) - 1 }; // prettier-ignore
    const fields = [{ kind: 'farmland', rings: [whole] } as unknown as LifeField];
    const life = { fields: packFootprints(fields) } as unknown as LifeGeometry;
    return { key: `16/${tile.x}/${tile.y}`, tile, life };
  });
})();
const view = (more: Partial<FieldView> = {}): FieldView => ({
  ...{ bounds: scene.bounds, tiles, calendar: { crops: CROPS, year: 2026, dayOfYear: 150 } },
  ...{ time: 1000, minutes: 12 * 60, midnight: undefined, nature: EVERGREEN },
  ...more,
});

let fields: Fields, clock: number;
beforeEach(() => {
  fields = new Fields(anchor, CROPS);
  clock = 0;
});
/** So many seconds of the map, at some hour of the day. */
function run(seconds: number, more: Partial<FieldView & { rain: number; storm: boolean }> = {}) {
  let agents = [] as ReturnType<Fields['update']>;
  for (const end = clock + seconds; clock < end; clock += 0.25) {
    fields.look(view({ time: 1000 + clock, ...more }));
    const { minutes = 720, storm = false, rain = 0 } = more;
    agents = fields.update({ ...scene, clock, time: 1000 + clock, minutes, storm, rain });
  }
  return agents;
}
const middle = () => {
  const [lng, lat] = scene.ground.mapIn(FARM, FARM.plots[0]!.at.map((v, i) => v + FARM.plots[0]!.size[i]! / 2) as [number, number]); // prettier-ignore
  return [lng, lat] as [number, number];
};
const people = (agents: ReturnType<typeof run>) =>
  agents.filter(({ kind, prop, bird }) => kind === 'person' && !prop && !bird);

it('goes from water to planting, harvest and fire, and round again', () => {
  run(1);
  const farm = fields.grown(middle())!;
  expect(farm.plant).toBe('rice');
  const first = STEPS.indexOf(stepAfter(farm)),
    said: (FieldStep | undefined)[] = [];
  for (let i = 0; i <= STEPS.length; i++) {
    said.push(fields.call(middle()));
    run(1);
  }
  expect(said).toEqual(Array.from({ length: 8 }, (_, i) => STEPS[(first + i) % 7]));
  expect(fields.grown(middle())!.stage).toBe(growthAt(said.at(-1)!).stage);
});

it('has the new crew walk in, and those before them walk home', () => {
  const before = run(2);
  const inside = (agents: ReturnType<typeof run>) =>
    people(agents).filter((agent) => {
      const [x, y] = scene.ground.meters([agent.lng, agent.lat]),
        { box } = fields.grown(middle())!;
      return x > box[0] && x < box[2] && y > box[1] && y < box[3];
    });
  while (fields.call(middle()) !== 'plant');
  // Nobody comes out of thin air.
  const at = inside(before).length;
  expect(inside(run(0.25)).length).toBeLessThanOrEqual(at + 0);
  const later = inside(run(60));
  expect(later.length).toBeGreaterThanOrEqual(3);
  // The planters go home as the weeder comes.
  fields.call(middle());
  expect(inside(run(1)).length).toBeGreaterThanOrEqual(later.length);
  expect(inside(run(110)).length).toBeLessThan(later.length);
});

it('has whoever comes first say what they came for, once', () => {
  run(1);
  while (fields.call(middle()) !== 'harvest');
  const ids = new Set<string>();
  for (let i = 0; i < 80; i++)
    for (const { emoji } of run(1)) if (emoji?.id.startsWith('called/')) ids.add(emoji.id);
  expect(ids.size).toBe(1);
});

it('burns the straw in a line by day, and stays put in a storm', () => {
  run(1);
  while (fields.call(middle()) !== 'burn');
  run(60);
  expect(fields.fires.length).toBe(1);
  expect(fields.fires[0]!.strength).toBeGreaterThan(0.2);
  const farm = fields.grown(middle())!,
    { worked } = farm.called!;
  run(20, { storm: true, rain: 1 });
  expect(fields.fires.filter(({ strength }) => strength > 0.05)).toEqual([]);
  expect(farm.called!.worked).toBeLessThan(worked + 1);
});

it('turns the ground of a farm all the way in a storm too, while the time of the work stands still', () => {
  const storm = { time: 1000, storm: true, rain: 1 };
  run(1, storm);
  const ground = () => {
    vi.mocked(drawPaddies).mockClear();
    fields.draw(...([] as unknown as Parameters<Fields['draw']>));
    const patches = vi.mocked(drawPaddies).mock.lastCall![4](0.5);
    return patches.map(({ texels }) => texels.join()).join('/');
  };
  while (fields.call(middle()) !== 'plow');
  const seen = Array.from({ length: 4 * CALLED.turns + 8 }, () => (run(0.25, storm), ground()));
  expect(new Set(seen).size).toBeGreaterThan(10);
  // And it lies as one that is drawn anew then.
  fields.look(view({ ...storm, bounds: [...scene.bounds] }));
  expect(ground()).toBe(seen.at(-1));
});

it('does nothing where no rice grows', () => {
  run(1);
  expect(fields.call([LNG + 1, LAT])).toBeUndefined();
});

describe('a farm that was called', () => {
  const called = (step: FieldStep, worked = 0): Farm => {
    const { chores, ...growth } = growthAt(step);
    return { ...FARM, ...growth, job: chores![0]![0], called: { step, nth: 1, since: 0, before: [], worked } }; // prettier-ignore
  };
  it('begins in the middle of its work, with some of it done', () => {
    for (const step of ['water', 'plow', 'plant', 'harvest'] as const) {
      const farm = called(step);
      if (!isToil(farm.job)) throw new Error(step);
      const { turn, done, rests } = shiftOf(farm, farm.job, calledClock(farm));
      expect([turn, rests]).toEqual([Math.min(CALLED.done.work, farm.order.length - 1), undefined]);
      expect(done).toBeLessThan(0.02);
    }
    const fire = called('burn');
    expect(burningOn(fire, calledClock(fire))).toMatchObject({ turn: 1 });
  });
  it('goes on for as long as they have been at it', () => {
    const at = (worked: number) => {
      const farm = called('harvest', worked);
      const { turn, done } = shiftOf(farm, 'reap', calledClock(farm));
      return turn + done;
    };
    expect(at(300)).toBeGreaterThan(at(60));
    expect(at(60)).toBeGreaterThan(at(0));
  });
  it('knows how its plots look by and large', () => {
    const farm = called('harvest');
    const looks = looksOf(farm, calledClock(farm));
    expect(looks.filter((look) => look === Look.stubble)).toHaveLength(2);
    const plot = farm.order[0]!;
    expect(plotLook(farm, plot, 0, calledClock(farm)).done).toBe(1);
  });
});
