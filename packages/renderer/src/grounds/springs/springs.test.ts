import { expect, it } from 'vitest';
import type { VisibleAgent } from '../../life/simulate';
import { metersTo, placeAt, sceneOn } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import { insideOf } from '../sheet';
import { GROUND, SPRINGS } from '../testing';
import { Bathers, BATHERS, partiesAt } from './bathers';
import { Bath, placeIn } from './plan';
import { Steam, STEAM, steaming } from './steam';

const VIEW = sceneOn(() => 'grass', { size: [160, 160], middle: [10, 10], wide: 0.6, minutes: 14 * 60, crowd: 1 }); // prettier-ignore
const bath = () => new Bath(SPRINGS, GROUND);
const bathers = () => new Bathers([bath()], GROUND);
/** So many seconds of it, five looks a second. */
const play = (them: Bathers, seconds: number, more: Partial<WildScene> = {}, from = 0) =>
  Array.from({ length: seconds * 5 }, (_, i) => them.update({ ...VIEW, clock: from + i / 5, ...more })); // prettier-ignore
const placeOf = ({ lng, lat }: VisibleAgent) => metersTo([lng, lat]);
const inPool = (agent: VisibleAgent) => {
  const at = GROUND.meters([agent.lng, agent.lat]);
  return bath().pools.some(({ ring }) => insideOf(ring, at[0], at[1]) > 0);
};

it('finds the shortest way along the paths, from any place to any other', () => {
  const here = bath();
  const { pools, gate } = here;
  const line = here.way(pools[0]!.steps, pools[1]!.steps);
  expect(line).toHaveLength(3);
  expect(here.way(gate, pools[1]!.steps).length).toBe(3);
  expect(here.way(gate, gate)).toEqual([here.gate]);
});

it('puts everybody well inside a pool, away from the others', () => {
  const [pool] = bath().pools;
  const first = placeIn(pool!, 7, 0, BATHERS.rim);
  const next = placeIn(pool!, 8, 0, BATHERS.rim, [first]);
  for (const at of [first, next])
    expect(insideOf(pool!.ring, at[0], at[1])).toBeGreaterThanOrEqual(BATHERS.rim);
  expect(Math.hypot(first[0] - next[0], first[1] - next[1])).toBeGreaterThan(3);
});

it('steams most just after sunrise, in the rain and without wind, and hardly at noon', () => {
  const at = (hour: number, more: Partial<WildScene> = {}) => steaming({ ...VIEW, minutes: hour * 60, ...more }); // prettier-ignore
  expect(at(6.5)).toBeGreaterThan(3 * at(13));
  expect(at(21)).toBeGreaterThan(at(17));
  expect(at(13, { rain: 1 })).toBeGreaterThan(at(13));
  const wind = { from: 0, dir: [1, 0] as const, strength: 1 };
  expect(at(6.5, { wind })).toBeLessThan(at(6.5));
  expect(at(0)).toBeCloseTo(at(24), 5);
  expect(at(8, { moment: new Date('2026-01-10') })).toBeGreaterThan(at(8, { moment: new Date('2026-07-10') })); // prettier-ignore
});

it('has steam over the hot pool only, and lets the wind carry it off', () => {
  const marksOf = (more: Partial<WildScene>, seconds: number) => {
    const steam = new Steam(bath(), GROUND, 5);
    const marks: [number, number][] = [];
    for (let t = 0; t <= seconds; t += 0.2) {
      const touch = steam.update({ ...VIEW, minutes: 390, clock: t, ...more }, t ? 0.2 : undefined);
      if (t + 0.2 <= seconds || !touch) continue;
      const [x, y] = metersTo(touch.at);
      touch.draw!({ age: 0, wide: 0.6, tall: 1, night: 0, mark: (_, col, row) => marks.push([x + col * 0.6, y + row]), bird: () => {}, art: () => {} }); // prettier-ignore
    }
    return marks;
  };
  const middle = (marks: [number, number][]) => marks.reduce((sum, [x]) => sum + x, 0) / marks.length; // prettier-ignore
  const still = marksOf({}, 10);
  expect(still.length).toBeGreaterThan(20);
  expect(Math.abs(middle(still))).toBeLessThan(3);
  const blown = marksOf({ wind: { from: 270, dir: [1, 0], strength: 1 }, gust: () => 0.5 }, 10);
  expect(middle(blown)).toBeGreaterThan(middle(still) + 1);
  expect(
    new Steam(bath(), GROUND, 5).update({ ...VIEW, wide: STEAM.far + 0.1 }, 0.2),
  ).toBeUndefined();
});

it('is empty before it opens and after it closes, and fullest in the afternoon', () => {
  const at = (hour: number) => partiesAt(hour * 60, SPRINGS.hours);
  expect([at(3), at(6.9), at(22.1)]).toEqual([0, 0, 0]);
  expect(at(7.2)).toBeGreaterThan(0);
  expect(at(15)).toBeGreaterThan(at(8));
  expect(at(21.9)).toBeGreaterThan(0);
  expect(play(bathers(), 1, { minutes: 200 }).at(-1)!.added).toEqual([]);
});

it('has them lie in the pools, walk on land, and never jump or come out of nowhere', () => {
  const frames = play(bathers(), 420);
  const last = new Map<number, VisibleAgent>();
  let [walked, bathed] = [0, 0];
  for (const [nth, { added = [] }] of frames.entries()) {
    const now = new Set(added.map(({ drawSeed }) => drawSeed!));
    expect(now.size).toBe(added.length);
    for (const agent of added) {
      const at = placeOf(agent);
      const before = last.get(agent.drawSeed!);
      if (before) {
        const from = placeOf(before);
        expect(Math.hypot(at[0] - from[0], at[1] - from[1])).toBeLessThan(0.3);
      } else if (nth) expect(Math.hypot(at[0] - 11, at[1] - 40)).toBeLessThan(1);
      expect(!!agent.drawn).toBe(inPool(agent));
      if (agent.drawn) bathed++;
      else walked++;
      last.set(agent.drawSeed!, agent);
    }
    // Whoever is gone went out by the gate.
    for (const [id, agent] of last)
      if (!now.has(id)) {
        const at = placeOf(agent);
        expect(Math.hypot(at[0] - 11, at[1] - 40)).toBeLessThan(1);
        last.delete(id);
      }
  }
  expect(bathed).toBeGreaterThan(walked);
  expect(walked).toBeGreaterThan(0);
  expect(frames.flatMap(({ cues = [] }) => cues.map(({ kind }) => kind))).toContain('dip');
  expect(frames.some(({ added = [] }) => added.some(({ emoji }) => emoji && !emoji.poke))).toBe(
    true,
  );
});

it('sends everybody home by the gate in a storm', () => {
  const them = bathers();
  const before = play(them, 20).at(-1)!.added!.length;
  expect(before).toBeGreaterThan(0);
  const storm = play(them, 240, { storm: true }, 20);
  expect(storm[0]!.added!.length).toBeGreaterThan(0);
  expect(storm.at(-1)!.added).toEqual([]);
  expect(storm.at(-1)!.fastest).toBe(0);
});

it('answers a click: whoever is there says how the water is, and the hot pool steams up', () => {
  const them = bathers();
  const [first] = play(them, 1);
  const one = first!.added!.find(({ drawn }) => drawn)!;
  them.poke([one.lng, one.lat]);
  const now = play(them, 1, {}, 1)[1]!;
  const said = now.added!.find(({ drawSeed }) => drawSeed === one.drawSeed)!.emoji!;
  expect(said.poke).toBe(true);
  expect(['soaking', 'icy', 'playful']).toContain(said.mood);
});

it('shows nobody from far up, and nothing far from the view', () => {
  expect(play(bathers(), 1, { wide: BATHERS.far + 0.1 }).at(-1)!.added).toEqual([]);
  const away = sceneOn(() => 'grass', { middle: [3000, 0], minutes: 840 });
  const { added, touches, fastest } = bathers().update(away);
  expect([added, touches, fastest]).toEqual([[], [], 0]);
});

it('counts a stay from when all of them are in the pool, however far the gate is', () => {
  const far = { ...SPRINGS, paths: [[placeAt(11, 190), placeAt(11, 0), SPRINGS.pools[0]!.steps], SPRINGS.paths[1]!] }; // prettier-ignore
  const them = new Bathers([new Bath(far, GROUND)], GROUND);
  const frames = play(them, 900);
  const share = (from: number, to: number) => {
    const all = frames.slice(from * 5, to * 5).flatMap(({ added = [] }) => added);
    return all.filter((agent) => agent.fieldLabel?.startsWith('Bather')).length / all.length;
  };
  expect(share(300, 600)).toBeGreaterThan(0.3);
  expect(share(600, 900)).toBeGreaterThan(0.3);
});

it('is no water that hides whoever is on a bridge or on the rim', () => {
  for (const { added = [] } of play(bathers(), 60)) expect(added.every(({ bathing }) => bathing)).toBe(true); // prettier-ignore
});

it('has each of them go as they get to the gate, and steam only where some is in view', () => {
  const them = bathers();
  play(them, 20);
  const leaving = play(them, 240, { storm: true }, 20);
  for (const { added = [] } of leaving)
    for (const agent of added) {
      const [x, y] = placeOf(agent);
      // Nobody stands at the gate and waits for the others.
      if (Math.hypot(x - 11, y - 40) < 0.05) expect(agent.flap).not.toBe(0);
    }
  const aside = sceneOn(() => 'grass', {
    size: [40, 40],
    middle: [120, 0],
    wide: 0.6,
    minutes: 390,
  });
  expect(bathers().update(aside).seen).not.toContain('hot-springs');
  expect(bathers().update({ ...VIEW, minutes: 390 }).seen).toContain('hot-springs');
});
