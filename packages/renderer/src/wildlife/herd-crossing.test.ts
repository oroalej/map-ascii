import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt, sceneOn } from './frog-testing';
import { HerdCrossing, HERDS } from './herd-crossing';
import type { WildScene } from './scene';

const RIVER = riverOn({ wide: 30 });
const SCENE = sceneOn(RIVER.land, { size: [700, 90], tiles: [RIVER.tile], sunAltitude: 40 });
const play = (them: HerdCrossing, seconds: number, more: Partial<WildScene> = {}, from = 0) =>
  Array.from({ length: seconds * 4 }, (_, i) => {
    const clock = from + (i + 1) / 4;
    return them.update({ ...SCENE, clock, time: clock, current: () => 0.45, ...more });
  });
const where = ({ lng, lat }: VisibleAgent) => metersTo([lng, lat]);

it('swims over in a line, taken down the river, and grazes its way back', () => {
  // Only so much of the river is looked at in a frame.
  const frames = play(new HerdCrossing(), 260).filter(({ added }) => added);
  const herd = frames[0]!.added!;
  expect(herd.length).toBeGreaterThanOrEqual(HERDS.size[0]);
  expect(herd.length).toBeLessThanOrEqual(HERDS.size[1]);
  const { drawSeed } = herd[0]!;
  const way = frames.map(({ added = [] }) => added.find((one) => one.drawSeed === drawSeed)!);
  // Its first way over.
  const goes = way.findIndex(({ kind }) => kind === 'boat');
  const wet = way.slice(
    goes,
    way.findIndex(({ kind }, i) => i > goes && kind !== 'boat'),
  );
  expect(wet.length).toBeGreaterThan(80);
  for (const one of wet) {
    expect(Math.abs(where(one)[1])).toBeLessThan(15);
    expect(one.bathes).toBeDefined();
  }
  // It comes out on the other side, farther down.
  const [into, out] = [where(wet[0]!), where(wet.at(-1)!)];
  expect(out[0] - into[0]).toBeGreaterThan(2);
  const lands = way.filter(({ kind }) => kind !== 'boat').map((one) => where(one)[1]);
  expect(Math.min(...lands)).toBeLessThan(-15);
  expect(Math.max(...lands)).toBeGreaterThan(15);
  // Nobody jumps, on land or in the water.
  way.slice(5).forEach((one, i) => {
    const [a, b] = [where(way[i + 4]!), where(one)];
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThan(0.75);
  });
  // Each flops in once on each way over.
  const flops = frames.flatMap(({ cues = [] }) => cues.filter(({ kind }) => kind === 'flop'));
  const each = herd.map((_, i) => flops.filter(({ id }) => id === flops[i]?.id).length);
  // The last way over may still go on.
  expect(Math.min(...each)).toBeGreaterThan(0);
  expect(Math.max(...each) - Math.min(...each)).toBeLessThanOrEqual(1);
  expect(new Set(flops.map(({ id }) => id)).size).toBe(herd.length);
});

it('leaves wet tracks up the bank, which dry', () => {
  const frames = play(new HerdCrossing(), 200);
  const tracks = frames.map(
    ({ touches = [] }) => touches.filter(({ layer }) => layer === 'ground').length,
  );
  const most = Math.max(...tracks);
  expect(most).toBeGreaterThan(10);
  expect(Math.min(...tracks.slice(tracks.indexOf(most)))).toBe(0);
  // One after the other, also where the current is so weak that they have no way to go back.
  const calm = play(new HerdCrossing(), 200, { current: () => 0 }).map(
    ({ touches = [] }) => touches.filter(({ layer }) => layer === 'ground').length,
  );
  expect(Math.max(...calm)).toBeGreaterThan(10);
  for (let i = 1; i < calm.length; i++) expect(calm[i - 1]! - calm[i]!).toBeLessThan(8);
});

it('stays on the bank at night, in rain, on a wild river, and while a boat goes by', () => {
  const [lng, lat] = placeAt(0, 0);
  const boats = Array.from({ length: 24 }, (_, i) => {
    const [x, y] = placeAt(-345 + 30 * i, 0);
    return { kind: 'boat', vehicle: 'banca', wake: 1, lng: x, lat: y, flap: 0 } as VisibleAgent;
  });
  for (const more of [{ sunAltitude: -10 }, { rain: 0.6 }, { current: () => 2 }, { agents: boats }]) {
    const frames = play(new HerdCrossing(), 60, more);
    expect(frames.at(-1)!.added!.length).toBeGreaterThan(1);
    for (const { added = [] } of frames) for (const { kind } of added) expect(kind).toBe('person');
  } // prettier-ignore
});

it('has none where a bank is built up, nor from afar', () => {
  const { tile } = riverOn({ wide: 30 });
  const water = tile.life.areas![0]!;
  // A built-up strip all along the right bank.
  const [ax, ay, bx, by] = [water.rings[0]![2]!, water.rings[0]![3]!, 0, 0].flatMap((p) =>
    typeof p === 'number' ? [] : [p.x, p.y],
  );
  const deep = 40;
  const strip = [
    { x: ax!, y: ay! },
    { x: bx!, y: by! },
    { x: bx!, y: by! + deep },
    { x: ax!, y: ay! + deep },
  ];
  tile.life.areas = [water, { kind: 'blocked', water: false, rings: [strip] }];
  const built = play(new HerdCrossing(), 10, { tiles: [tile] });
  expect(built.at(-1)!.added).toBeUndefined();
  expect(play(new HerdCrossing(), 10, { wide: 2.1 }).at(-1)!.added).toBeUndefined();
});

it('snorts when it is clicked', () => {
  const them = new HerdCrossing();
  const [one] = play(them, 3).at(-1)!.added!;
  them.poke([one!.lng, one!.lat]);
  expect(play(them, 1, {}, 3)[0]!.cues).toEqual([
    expect.objectContaining({ kind: 'snort', asked: true }),
  ]);
});
