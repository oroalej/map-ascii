import { expect, it, vi } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { activityLevels } from './config';
import { metersFrom, type Flood } from './flood';
import { LifeBuilder, LifeLine } from './geometry';
import type { MomentOptions } from './moments-host';
import { LifeWorld } from './simulate';
import { Bubbles, STORM_LINES } from './testing/bubbles';
import { hollowAt } from './testing/hollow';
import { worldTiles } from './testing/scenarios';
import { WADERS } from './waders';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const middle = { x: 2048, y: 2048 };
const point = (x: number) => ({ x: middle.x + x * pm, y: middle.y });
const flood = hollowAt(tile, middle);
const DT = 0.1;

/** So many who walk to and fro along a street with a hollow full of water, for so many s. */
function walk(
  people: number,
  seconds: number,
  {
    speech = { dialogue: STORM_LINES },
    wet = true,
    ponds,
    zoom = 19,
    figure = 'adult' as const,
  }: {
    speech?: MomentOptions;
    wet?: boolean;
    /** There is no flood, only water over a clogged drain. */
    ponds?: Flood['ponds'];
    zoom?: number;
    figure?: 'adult' | 'child';
  } = {},
) {
  const b = new LifeBuilder();
  b.line([point(-200), point(200)], LifeLine.path, 3);
  const world = new LifeWorld(undefined, undefined, speech);
  world.sync([{ key: 'streets', tile, life: b.finish() }]);
  const life = worldTiles(world).get('streets')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.pending.length = life.scenes.sites.length = 0;
  for (let i = 0; i < people; i++) {
    const x = -18 + (36 * i) / people;
    life.movers.push({
      ...{ kind: 'person', line: 0, from: 0, dir: 1, d: (x + 200) * pm, hx: 1, hy: 0 },
      ...{ speed: 0.2 * pm, lane: 0, paint: 0, pause: 0, rank: 0.05 + (0.3 * i) / people },
      group: [{ figure, shirt: 0, umbrella: 1, canopy: 0, lateral: 0, back: 0, step: 0 }],
      ...point(x),
    });
  }
  const { sceneHost } = life.momentHost;
  const [asked, said] = [vi.spyOn(life, 'requestEmoji'), vi.spyOn(sceneHost, 'request')];
  const bubbles = new Bubbles();
  const here = ponds ? { ...flood, level: 0, lowlands: [], ponds } : flood;
  const env = { rain: 1, minutes: 600, ...(wet && { flood: here }) };
  for (let t = 0; t < seconds; t += DT) {
    world.step(DT, undefined, zoom, undefined, undefined, env);
    bubbles.look(world.visible(zoom, activityLevels(1), tileToLngLat(tile, middle)), t);
  }
  return {
    /** What came up over anybody, whatever for. */
    bubbles: bubbles.all,
    /** The moods for the water, and whether each line for it was said. */
    moods: asked.mock.calls.map(([, , mood]) => mood as string),
    lines: said.mock.results.map(({ value }) => value as boolean),
    who: [...asked.mock.calls.map(([who]) => who), ...said.mock.calls.map(([who]) => who)],
  };
}
const WET = ['sideeye', 'tired', 'scared', 'confused'];

it('now and then somebody who wades says so, or shows it, and never the same one again', () => {
  const { bubbles, moods, lines, who } = walk(12, 60);
  // One every six to twelve seconds.
  const [least, most] = WADERS.every;
  expect(who.length).toBeGreaterThanOrEqual(Math.floor(60 / most) - 1);
  expect(who.length).toBeLessThanOrEqual(60 / least);
  expect(new Set(who).size).toBe(who.length);
  expect(lines).toContain(true);
  for (const mood of moods) expect(WET).toContain(mood);
  // They are there to be seen, the first of them soon.
  const said = bubbles.filter(({ shows }) => shows === 'flood');
  expect(said).toHaveLength(lines.filter(Boolean).length);
  expect(said[0]!.at).toBeLessThan(WADERS.first[1] + 2 * most);
});

it('has a mood for it where the city has no words, and a child has fun', () => {
  const { moods, lines } = walk(12, 45, { speech: {} });
  expect(moods.length).toBeGreaterThan(1);
  expect(lines).not.toContain(true);
  for (const mood of moods) expect(WET).toContain(mood);
  const child = walk(12, 45, { speech: {}, figure: 'child' });
  expect(new Set(child.moods)).toEqual(new Set(['playful']));
});

it('lets one alone say it once', () => {
  expect(walk(1, 40).who).toHaveLength(1);
});

it('has words of its own by a clogged drain, only from beside it', () => {
  const pond = (x: number) => ({
    at: metersFrom(flood.anchor, ...tileToLngLat(tile, point(x))),
    ...{ way: [1, 0] as const, long: 7, deep: 0.2 },
  });
  const { bubbles, lines, moods } = walk(12, 60, { ponds: [pond(0)] });
  expect(lines).toContain(true);
  for (const mood of moods) expect(WET).toContain(mood);
  const shown = bubbles.map(({ shows }) => shows);
  expect(shown).toContain('drain');
  expect(shown).not.toContain('flood');
  expect(walk(12, 30, { ponds: [pond(150)] }).who).toEqual([]);
});

it('is silent on dry ground, and seen from farther out', () => {
  expect(walk(12, 30, { wet: false }).who).toEqual([]);
  expect(walk(12, 30, { zoom: 17.5 }).who).toEqual([]);
});
