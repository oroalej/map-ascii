import { expect, it, vi } from 'vitest';
import { BILLBOARD, type BillboardLook } from '@atlas/shared';
import { TARP } from '../life/light-sources';
import type { VisibleAgent } from '../life/simulate';
import { skyAnchor, type Meters } from '../life/sky';
import { metersOf } from '../storm/below';
import { KINDS, Upright } from '../shaders/drawings/upright';
import { ADS, waved } from './ads';
import { Billboards, looseAt, TORN, type BoardHeard, type BoardScene } from './index';

const drawn = vi.hoisted(() => ({ lists: [] as unknown[] }));
vi.mock('../drawings/upright', async (load) => ({
  ...(await load<object>()),
  drawUprights: (list: unknown) => drawn.lists.push(list),
}));

const [LNG, LAT] = [123.2, 13.62];
const looks: BillboardLook[] = Array.from({ length: 12 }, (_, i) => ({
  id: `road-${i}`,
  at: [LNG + i * 0.0004, LAT],
  facing: 180,
}));
const anchor = skyAnchor([123.1, 13.5, 123.3, 13.7]);
const wind = { from: 90, dir: [-1, 0] as [number, number], strength: 1 };
const scene = (over: Partial<BoardScene> = {}): BoardScene => ({
  time: 0,
  storm: false,
  wind,
  gustOffset: [0, 0],
  anchor,
  agents: [],
  zoom: 20,
  character: [0.5, 1],
  bounds: [LNG - 0.001, LAT - 0.002, LNG + 0.006, LAT + 0.001],
  dark: () => false,
  ...over,
});
/** All that is heard in so many seconds of a storm, and what is drawn after them. */
function run(boards: Billboards, seconds: number, over: Partial<BoardScene> = {}, from = 0) {
  const heard: (BoardHeard & { time: number })[] = [];
  for (let time = from; time < from + seconds; time += 0.1)
    heard.push(...boards.step(scene({ time, ...over })).map((one) => ({ ...one, time })));
  return heard;
}
type List = { list: Float32Array; length: number; version: number; pictures: { names: string[] } };
function pictured(boards: Billboards) {
  drawn.lists = [];
  boards.draw({} as never, {} as never, {} as never, {} as never);
  const [list] = drawn.lists as List[];
  if (!list) return { names: [], version: 0 };
  const names: string[] = [];
  for (let at = 0; at < list.length; at += 13) {
    if (list.list[at + 9]! % KINDS !== Upright.sheet) continue;
    const [front] = [list.list[at + 10]! & 255];
    names.push(list.pictures.names[front]!);
  }
  return { names, version: list.version };
}

it('shows an ad on either side, and only the frame behind a single one', () => {
  const boards = new Billboards([{ ...looks[0]!, single: true }, looks[1]!], 7);
  boards.step(scene());
  const { names } = pictured(boards);
  expect(names.filter((name) => /^ad\d$/.test(name))).toHaveLength(3);
  expect(names.filter((name) => name === 'frame')).toHaveLength(1);
  expect(new Set(names.filter((name) => /^ad/.test(name))).size).toBe(3);
});

it('draws nothing where none is near, nor in another time', () => {
  const boards = new Billboards(looks, 7);
  boards.step(scene({ bounds: [122, 12, 122.1, 12.1] }));
  expect(pictured(boards).names).toEqual([]);
  boards.step(scene());
  expect(boards.any).toBe(true);
  boards.step(undefined);
  expect(boards.any).toBe(false);
  expect(pictured(boards).names).toEqual([]);
});

it('sends them again only when they have changed', () => {
  const boards = new Billboards(looks, 7);
  run(boards, 5);
  const { version } = pictured(boards);
  run(boards, 5, {}, 5);
  expect(pictured(boards).version).toBe(version);
  boards.step(scene({ time: 10, dark: () => true }));
  expect(pictured(boards).version).toBe(version + 1);
});

it('waves for a moment when it is clicked', () => {
  const boards = new Billboards(looks, 7);
  boards.step(scene());
  expect(boards.at([LNG, LAT + 0.001], anchor, 1, [0.5, 1])).toBeUndefined();
  const board = boards.at([LNG + 0.00004, LAT], anchor, 1, [0.5, 1])!;
  boards.press(board, 0);
  boards.step(scene({ time: 0.5 }));
  expect(pictured(boards).names.filter((name) => name.includes('~'))).toHaveLength(2);
  boards.step(scene({ time: 5 }));
  expect(pictured(boards).names.filter((name) => name.includes('~'))).toHaveLength(0);
});

it('rolls some down in a storm and tears others off, one after another, and hangs up new ones', () => {
  const boards = new Billboards(looks, 7);
  const heard = run(boards, 120, { storm: true });
  const torn = heard.filter(({ did }) => did === 'tears');
  const landed = heard.filter(({ did }) => did === 'lands');
  expect(torn.length).toBeGreaterThan(1);
  expect(torn.length).toBeLessThan(looks.length);
  torn
    .slice(1)
    .forEach(({ time }, i) => expect(time - torn[i]!.time).toBeGreaterThan(TORN.next - 1));
  expect(landed.length).toBeGreaterThan(0);
  for (const { at } of landed) {
    // With the wind, and off its board.
    const west = Math.min(...looks.map((look) => metersOf(anchor, at)[0] - metersOf(anchor, look.at)[0]).filter((by) => by < 0).map(Math.abs)); // prettier-ignore
    expect(west).toBeGreaterThan(0);
  }
  const { names } = pictured(boards);
  expect(names).toContain('heap');
  expect(names.some((name) => name.startsWith('shreds'))).toBe(true);
  // Those that were rolled down show their frames.
  expect(names.filter((name) => name === 'frame').length).toBeGreaterThan(landed.length);

  expect(run(boards, TORN.mends[1] + TORN.rolls + 1, {}, 120).map(({ did }) => did)).not.toContain('tears'); // prettier-ignore
  const after = pictured(boards).names;
  expect(after.filter((name) => /^ad\d$/.test(name))).toHaveLength(2 * looks.length);
  expect(after).not.toContain('frame');
});

it('tears none that is out of view, though what flies off it could be seen', () => {
  const boards = new Billboards(looks, 7);
  const bounds: BoardScene['bounds'] = [LNG - 0.001, LAT - 0.002, LNG + 0.006, LAT - 0.0003];
  expect(run(boards, 100, { storm: true, bounds })).toEqual([]);
  expect(boards.any).toBe(true);
});

it('keeps what one storm has done if another comes before it is mended', () => {
  const boards = new Billboards(looks, 7);
  run(boards, 60, { storm: true });
  run(boards, 10, {}, 60);
  const left = () => pictured(boards).names.filter((name) => /^(heap|frame)$/.test(name));
  const before = left();
  expect(before.length).toBeGreaterThan(1);
  run(boards, 1, { storm: true }, 70);
  expect(left()).toEqual(before);
});

it('leaves the ad of a side that was not torn as it was', () => {
  const boards = new Billboards(looks, 7);
  boards.step(scene());
  const ads = () => pictured(boards).names.filter((name) => /^ad\d$/.test(name));
  const before = ads();
  const torn = run(boards, 100, { storm: true }).filter(({ did }) => did === 'tears').length;
  expect(torn).toBeGreaterThan(0);
  run(boards, 200, {}, 100);
  const after = ads();
  expect(after.filter((ad, i) => ad !== before[i])).toHaveLength(torn);
});

it('stands still where nothing is to move, or time does not', () => {
  const boards = new Billboards(looks, 7);
  let time = 0;
  while (!boards.lively && time < 60) boards.step(scene({ time: (time += 0.1), storm: true }));
  expect(boards.lively).toBe(true);
  boards.step(scene({ time, storm: true }));
  expect(boards.lively).toBe(false);
  // With reduced motion all is whole, whatever the storm has done.
  boards.step(scene({ time: time + 1, storm: true, still: true }));
  const { names } = pictured(boards);
  expect(names.filter((name) => /^ad\d$/.test(name))).toHaveLength(2 * looks.length);
});

it('lets none down on somebody', () => {
  const boards = new Billboards(looks.slice(0, 6), 7);
  const [first] = [metersOf(anchor, [LNG, LAT])];
  const crowd = Array.from({ length: 200 }, (_, i) => ({ lng: LNG - 0.0006 + i * 0.00003, lat: LAT })) as VisibleAgent[]; // prettier-ignore
  expect(first).toBeDefined();
  expect(run(boards, 90, { storm: true, agents: crowd }).some(({ did }) => did === 'lands')).toBe(false); // prettier-ignore
});

it('flies from its frame to where it comes down, and lies there', () => {
  const at: Meters = [0, 0];
  const torn = { to: [-30, 0] as Meters, side: 0 as const };
  const far = (age: number) => {
    const { loose } = looseAt({ facing: 180, width: 15 }, at, torn, age, [-1, 0]);
    const [x, , high] = loose.corner.map((from, i) => from + (loose.along[i]! + loose.up[i]!) / 2);
    return { x: x!, high: high! };
  };
  expect(Math.abs(far(0).x)).toBeLessThan(1);
  expect(far(0).high).toBeCloseTo((BILLBOARD.low + BILLBOARD.top) / 2, 0);
  let last = Infinity;
  for (let age = TORN.hangs; age < TORN.hangs + 4; age += 0.25) {
    const { x, high } = far(age);
    expect(x).toBeLessThanOrEqual(last + 1e-6);
    expect(high).toBeGreaterThanOrEqual(0);
    last = x;
  }
  expect(looseAt({ facing: 180 }, at, torn, 20, [-1, 0])).toMatchObject({ moves: false, loose: { lies: true } }); // prettier-ignore
  expect(far(20).x).toBeCloseTo(-30);
});

it('has ads whose rows are as long as each other, in every size', () => {
  for (const { art } of ADS)
    for (const size of art.slice(2) as string[]) {
      const rows = size.split('\n');
      expect(new Set(rows.map((row) => row.length)).size).toBe(1);
      expect(waved(size, 1).split('\n').map((row) => row.length)).toEqual(rows.map((row) => row.length)); // prettier-ignore
      // What is in the corner goes on around it.
      expect(size[0]).toMatch(/[:.]/);
    }
});

it('stands on a roof, between the edges it has', () => {
  const [low, top, foot] = [15, 24, 13];
  const boards = new Billboards([{ ...looks[0]!, low, top, foot, single: true }], 7);
  boards.step(scene());
  const heights = (kind: number) => {
    drawn.lists = [];
    boards.draw({} as never, {} as never, {} as never, {} as never);
    const { list, length } = drawn.lists[0] as List;
    const all: number[] = [];
    for (let at = 0; at < length; at += 13)
      if (list[at + 9]! % KINDS === kind) all.push(list[at + 2]!, list[at + 2]! + list[at + 5]!);
    return all;
  };
  expect(Math.min(...heights(Upright.line))).toBe(foot);
  expect(Math.min(...heights(Upright.sheet))).toBeGreaterThan(foot);
  expect(boards.standing[0]).toMatchObject({ low, top, foot });
});

it('leaves one that nobody rents its frame alone, in a storm and under a click', () => {
  const boards = new Billboards([{ ...looks[0]!, empty: true }], 7);
  expect(run(boards, 60, { storm: true })).toEqual([]);
  const { names } = pictured(boards);
  expect(names.filter((name) => name === 'frame')).toHaveLength(2);
  expect(names.filter((name) => /^(ad|shreds|heap)/.test(name))).toEqual([]);
  expect(boards.at(looks[0]!.at, anchor, 1, [0.5, 1])).toBeUndefined();
});

it('waves both of two over each other', () => {
  const [{ at, facing }] = looks as [BillboardLook];
  const boards = new Billboards([{ id: 'low', at, facing, single: true, top: 12 }, { id: 'high', at: [...at], facing, single: true, low: 13, top: 20 }], 7); // prettier-ignore
  boards.step(scene());
  boards.press(boards.at(at, anchor, 1, [0.5, 1])!, 0);
  boards.step(scene({ time: 0.5 }));
  expect(pictured(boards).names.filter((name) => name.includes('~'))).toHaveLength(2);
});

it('throws the light of its lamps on the ground before each ad, as large and as high up as that is', () => {
  const [low, high] = [
    { ...looks[0]!, single: true },
    { ...looks[1]!, low: 20, top: 26, foot: 15, single: true },
  ];
  const boards = new Billboards([low, high, looks[2]!, { ...looks[3]!, empty: true }], 7);
  boards.step(scene());
  const [near, far, front, back, ...others] = boards.glow;
  expect(others).toEqual([]);
  // They face south.
  expect(near!.way![1]).toBeCloseTo(1);
  const { width: wide, low: from, top: to } = BILLBOARD;
  // Their lamps are at the foot, so the lower half is the brighter one.
  const { high: up, candela, size } = near!.source;
  expect([up > from && up < (from + to) / 2, size]).toEqual([true, to - from]);
  expect((candela * Math.PI) / TARP / (wide * (to - from))).toBeGreaterThan(50);
  expect(far!.source).toMatchObject({ size: 6 });
  expect(far!.source.high).toBeGreaterThan(20);
  expect([front!.way![1], back!.way![1]].map(Math.round)).toEqual([1, -1]);
  // The same until something changes, and none without power or on a flat map.
  const { glow } = boards;
  boards.step(scene({ time: 1 }));
  expect(boards.glow).toBe(glow);
  boards.step(scene({ dark: () => true }));
  expect(boards.glow).toEqual([]);
  boards.step(undefined);
  expect(boards.glow).toEqual([]);
});

it('lights nothing with a tarp that is rolled down', () => {
  const boards = new Billboards(looks, 7);
  boards.step(scene());
  const before = boards.glow.length;
  run(boards, 60, { storm: true, wind: undefined });
  expect(boards.glow.length).toBeLessThan(before);
});

it('shines by the lamps that its pack gives it, and not at all without any', () => {
  const lamps = { top: [0.2, 0.8], reach: 1 };
  const boards = new Billboards([{ ...looks[0]!, single: true, lamps }, { ...looks[1]!, single: true, lamps: {} }, { ...looks[2]!, empty: true, lamps }], 7); // prettier-ignore
  boards.step(scene());
  expect(boards.glow).toHaveLength(2);
  const [tarp, spill] = boards.glow;
  expect(tarp!.floods).toBeUndefined();
  expect(spill!.floods!.heads & 7).toBe(2);
  expect(spill!.source.high).toBeGreaterThan(BILLBOARD.top);
  // One stamp a lamp, also on the frame that nobody rents.
  drawn.lists = [];
  boards.draw({} as never, {} as never, {} as never, {} as never);
  const [{ list, length }] = drawn.lists as [List];
  const stamps = Array.from({ length: length / 13 }, (_, i) => list.subarray(i * 13, i * 13 + 13)).filter((one) => one[9]! % KINDS === Upright.stamp); // prettier-ignore
  expect(stamps.map((one) => one[11])).toEqual([0, 0, -1, -1]);
});
