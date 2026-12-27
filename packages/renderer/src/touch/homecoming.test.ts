import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import type { Homes } from '../drawings/homes';
import { LifeBuilder } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { left as tile } from '../life/testing/continuity';
import type { TileDraw } from '../passes';
import { HOME_STRIDE } from '../raster/homes';
import { insidePolygon, metersPerUnit, tileToLngLat, type TilePoint } from '../raster/tile-space';
import { Homecoming, HOMECOMING, type HomecomingScene } from './homecoming';
import type { Touch } from './touches';

const MIDDLE = 2048;
const middle = tileToLngLat(tile, { x: MIDDLE, y: MIDDLE });
const { to, from } = localMetricProjection(middle);
const meters = metersPerUnit(tile);
/** Meters east and south of the middle. */
const at = (x: number, y: number) => from([x, -y]);
const metersOf = ({ lng, lat }: Pick<VisibleAgent, 'lng' | 'lat'>): TilePoint => {
  const [x, y] = to([lng, lat]);
  return { x, y: -y };
};

type House = { x: number; y: number; lit: boolean; turn?: number };
const SIZE = 6;
const ringOf = ({ x, y }: Pick<House, 'x' | 'y'>): TilePoint[] => [
  { x, y },
  { x: x + SIZE, y },
  { x: x + SIZE, y: y + SIZE },
  { x, y: y + SIZE },
];
/** Houses with their north west corners there; and a wall of something that is no home. */
const setUp = (houses: House[], walls: TilePoint[][] = []) => {
  const builder = new LifeBuilder();
  const inTile = (ring: readonly TilePoint[]) =>
    ring.map(({ x, y }) => ({ x: MIDDLE + x / meters, y: MIDDLE + y / meters }));
  for (const ring of [...houses.map(ringOf), ...walls]) builder.area('blocked', [inTile(ring)]);
  const homes = Float32Array.from(
    houses.flatMap(({ x, y }, i) => {
      const [center] = inTile([{ x: x + SIZE / 2, y: y + SIZE / 2 }]);
      const record = new Array<number>(HOME_STRIDE).fill(0);
      return Object.assign(record, [i + 1, center!.x, center!.y, 100 + i]);
    }),
  );
  const lit = houses.map((house) => house.lit);
  const expected = vi.fn();
  const known = {
    lit: (index: number) => lit[index - 1],
    turn: (seed: number) => houses[seed - 100]!.turn ?? 0.1,
    expect: expected,
    arrive: (index: number) => (lit[index - 1] = true),
  } as unknown as Homes;
  const bubbles: Touch[] = [],
    click = vi.fn();
  const homecoming = new Homecoming((bubble) => bubbles.push(bubble), click);
  const scene: HomecomingScene = {
    now: 0,
    zoom: 19,
    bounds: [...at(-40, 40), ...at(40, -40)],
    tiles: [{ tile, life: builder.finish() }],
    homes: known,
    drawn: [{ tile, mesh: { homes } as unknown as TileDraw['mesh'] }],
    busy: [],
  };
  const look = (now: number, agents: VisibleAgent[] = [], over: Partial<HomecomingScene> = {}) =>
    homecoming.update(agents, { ...scene, ...over, now: 1000 * now });
  return { homecoming, look, lit, bubbles, click, expected, scene };
};
const person = (x: number, y: number, over: Partial<VisibleAgent> = {}): VisibleAgent => {
  const [lng, lat] = at(x, y);
  return { kind: 'person', lng, lat, flap: 0, inspectionId: 7, ahead: at(x + 1, y), ...over };
};
/** Everything that is drawn until so many s, ten times a second. */
const watch = (
  look: ReturnType<typeof setUp>['look'],
  until: number,
  agents: VisibleAgent[],
  from = 0,
) => {
  const seen: VisibleAgent[] = [];
  for (let now = from; now < until; now += 0.1) seen.push(...look(now, agents));
  return seen;
};

describe('somebody who walks by', () => {
  const dark = { x: -3, y: -16, lit: false };
  it('turns off to a dark house, goes in, and its light comes on', () => {
    const { homecoming, look, lit, bubbles, click, expected } = setUp([dark]);
    const agents = [person(0, 0)];
    const seen = watch(look, 1, agents);
    expect(expected).toHaveBeenCalledWith(1, 0);
    expect(homecoming.others(agents)).toEqual([]);
    expect(lit).toEqual([false]);
    // They set out from where they were, and don't jump.
    let last: VisibleAgent = agents[0]!;
    for (const walker of [...seen, ...watch(look, 12, agents, 1)]) {
      const [a, b] = [metersOf(last), metersOf(walker)];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.2);
      last = walker;
    }
    // In by the south wall, a bit under the roof.
    const inside = metersOf(last);
    expect(insidePolygon([ringOf(dark)], inside)).toBe(true);
    expect(inside.y).toBeCloseTo(dark.y + SIZE - HOMECOMING.inside, 0);
    expect(lit).toEqual([true]);
    expect(click).toHaveBeenCalledTimes(1);
    expect(bubbles.length).toBeLessThanOrEqual(1);
    // The one who walks on in the simulation is not seen again here.
    expect(homecoming.others(agents)).toEqual([]);
  });
  it('is with the others again once they would be out of sight', () => {
    const { homecoming, look } = setUp([dark]);
    watch(look, 20, [person(0, 0)]);
    const away = [person(60, 0)];
    look(21, away);
    expect(homecoming.others(away)).toEqual(away);
  });
  it('goes on if there is no dark house, none to be reached, or something else to do', () => {
    const lit = setUp([{ ...dark, lit: true }]);
    expect(watch(lit.look, 6, [person(0, 0)])).toEqual([]);
    const wall = [
      { x: -30, y: -8 },
      { x: 30, y: -8 },
      { x: 30, y: -7 },
      { x: -30, y: -7 },
    ];
    expect(watch(setUp([dark], [wall]).look, 6, [person(0, 0)])).toEqual([]);
    // Not before it is their turn.
    expect(watch(setUp([{ ...dark, turn: 0.9 }]).look, 6, [person(0, 0)])).toEqual([]);
    for (const over of [{ stays: true }, { ahead: undefined }, { event: true }] as const)
      expect(watch(setUp([dark]).look, 6, [person(0, 0, over as Partial<VisibleAgent>)])).toEqual([]); // prettier-ignore
  });
  it('is left alone while the visitor has them, and from afar', () => {
    const { look } = setUp([dark]);
    expect(look(0, [person(0, 0)], { busy: [undefined, 7] })).toEqual([]);
    expect(setUp([dark]).look(0, [person(0, 0)], { zoom: 17 })).toEqual([]);
  });
});

it('works out what stands in the tiles around in one frame each, before anybody sets out', () => {
  const { look, expected, scene } = setUp([{ x: -3, y: -16, lit: false }]);
  const aside = [1, 2].map((east) => ({ ...tile, x: tile.x + east }));
  const mesh = () => ({ homes: new Float32Array(0) }) as unknown as TileDraw['mesh'];
  const all = {
    tiles: [...scene.tiles, ...aside.map((at) => ({ tile: at, life: new LifeBuilder().finish() }))],
    drawn: [...scene.drawn, ...aside.map((at) => ({ tile: at, mesh: mesh() }))],
  };
  const agents = [person(0, 0)];
  for (const now of [0, 0.1]) look(now, agents, all);
  expect(expected).not.toHaveBeenCalled();
  look(0.2, agents, all);
  expect(expected).toHaveBeenCalledOnce();
});

it('sends someone over from a neighbor where nobody walks by', () => {
  const houses = [
    { x: -14, y: -3, lit: true },
    { x: 6, y: -3, lit: false },
  ];
  const { look, lit, homecoming } = setUp(houses);
  const seen = watch(look, 25, []);
  expect(seen.length).toBeGreaterThan(20);
  // From under the one roof to under the other, over the ground between them.
  expect(insidePolygon([ringOf(houses[0]!)], metersOf(seen[0]!))).toBe(true);
  expect(insidePolygon([ringOf(houses[1]!)], metersOf(seen.at(-1)!))).toBe(true);
  expect(lit).toEqual([true, true]);
  expect(seen[0]!.inspectionId).toBeUndefined();
  homecoming.clear();
  expect(look(26)).toEqual([]);
});

it('has a few on their way at once at most, each to a house of their own', () => {
  const houses = Array.from({ length: 24 }, (_, i) => ({
    x: -36 + 12 * (i % 6),
    y: -30 + 14 * Math.floor(i / 6),
    lit: i % 2 === 0,
  }));
  const { look, expected } = setUp(houses);
  let most = 0;
  for (let now = 0; now < 60; now += 0.1) most = Math.max(most, look(now).length);
  expect(most).toBeGreaterThan(1);
  expect(most).toBeLessThanOrEqual(HOMECOMING.most);
  const homes = expected.mock.calls.map(([index]) => index as number);
  expect(new Set(homes).size).toBe(homes.length);
});
