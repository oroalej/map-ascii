import { expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { Blown, BLOWN, hatOn, outInWind } from './blown';
import { LifeBuilder, LifeLine } from './geometry';
import { headwear } from './headwear';
import { LifeWorld, type Mover, type VisibleAgent, type Walker } from './simulate';
import type { CursorGust } from './pointer';
import { continuityMover, left } from './testing/continuity';

const [EAST, WEST] = [
  [1, 0],
  [-1, 0],
] as const;
const pm = 1 / metersPerUnit(left);
const m = (value: number) => 2048 + value * pm;
/** Shirts by which someone unnamed has a hat, or has none (`whoIs`). */
const shirts = Array.from({ length: 60 }, (_, i) => i);
const HATTED = shirts.filter((shirt) => headwear('adult', undefined, shirt * 8));
const BARE = shirts.find((shirt) => !headwear('adult', undefined, shirt * 8))!;

/** A path `y` m beside the middle of a wide road, and walkers on it who go east. */
function street(y = 12) {
  const b = new LifeBuilder();
  for (const [at, kind, width] of [
    [0, LifeLine.roadMajor, 14],
    [y, LifeLine.path, 4],
  ] as const)
    b.line(
      [
        { x: -100, y: m(at) },
        { x: 4196, y: m(at) },
      ],
      kind,
      width,
    );
  const world = new LifeWorld(undefined, undefined, { enabled: false }, false);
  world.enableTaps();
  world.sync([{ key: 'street', tile: left, life: b.finish() }]);
  const life = world.resident('street')!;
  for (const all of [life.movers, life.gatherers, life.flocks, life.parked, life.stalls])
    all.length = 0;
  const middle = tileToLngLat(left, { x: m(0), y: m(y) });
  world.setEmojiView([19, 1, middle]);
  const show = () => {
    const agents = world.visible(19, 1, middle);
    return (owner: object): VisibleAgent | undefined =>
      agents[world.tapSources!.latest().findIndex((target) => target?.owner === owner)];
  };
  show();
  return {
    life,
    show,
    walker(x: number, shirt: number): Mover {
      const person = continuityMover(life, m(x), 'person');
      const group: Walker[] = [
        { figure: 'adult', shirt, umbrella: 1, canopy: 0, lateral: 0, back: 0, step: 0 },
      ];
      const speed = 1.2 * pm;
      Object.assign(person, {
        line: 1,
        from: life.geo.starts[1]!,
        y: m(y),
        speed,
        v: speed,
        group,
      });
      life.movers.push(person);
      return person;
    },
    /** Time goes by, with or without wind over all of them, east unless it says otherwise. */
    run(seconds: number, wind?: Partial<CursorGust>) {
      const gust = wind && { lngLat: middle, dir: EAST, strength: 1.2, radiusM: 60, ...wind };
      const none = undefined;
      for (let t = 0; t < seconds; t += 0.05) {
        show();
        world.step(0.05, none, 19, none, none, { rain: 0 }, 1, 1.8, 1, none, none, gust);
      }
      return show();
    },
  };
}

it('takes a hat downwind, and its wearer runs after it until they have it back', () => {
  const f = street();
  const person = f.walker(0, HATTED[0]!);
  const pace = (seconds: number, wind?: Partial<CursorGust>) => {
    const from = person.x;
    const shown = f.run(seconds, wind);
    return { shown, speed: (person.x - from) / pm / seconds };
  };
  const walks = pace(1);
  expect(walks.shown(person)).not.toHaveProperty('hat');
  f.run(0.05, { roll: 1 });
  const runs = pace(1.5, { roll: 1 });
  expect(runs.shown(person)!.hat!.of).toBe(0);
  expect(runs.shown(person)!.hat!.at).toBeCloseTo(1.55 / BLOWN.flies, 1);
  expect(runs.speed).toBeGreaterThan(1.4 * walks.speed);
  // The same gust has done with them.
  expect(f.run(2, { roll: 1 })(person)).not.toHaveProperty('hat');
  expect(f.run(0.1, { roll: 2 })(person)).toHaveProperty('hat');
});

it('has whoever keeps their hat, or has none, stand and hold on for a moment', () => {
  const f = street();
  const against = f.walker(0, HATTED[0]!);
  const bare = f.walker(10, BARE);
  f.run(1);
  const shown = f.run(0.6, { roll: 1, dir: WEST });
  for (const person of [against, bare]) {
    expect(shown(person)).toMatchObject({ brace: true, emoji: { mood: 'windy' } });
    expect(shown(person)).not.toHaveProperty('hat');
    expect(person.v).toBeLessThan(0.2 * person.speed);
  }
  const after = f.run(BLOWN.holds + 1, { roll: 1, dir: WEST });
  expect(after(bare)).not.toHaveProperty('brace');
  expect(bare.v).toBeGreaterThan(0.5 * bare.speed);
});

it('takes a few hats at most, however many wear one', () => {
  const f = street();
  const people = Array.from({ length: 7 }, (_, i) => f.walker(i * 6 - 18, HATTED[i]!));
  f.run(1);
  const shown = f.run(0.1, { roll: 1 });
  expect(people.filter((person) => shown(person)!.hat)).toHaveLength(BLOWN.hats);
  expect(people.filter((person) => shown(person)!.brace)).toHaveLength(7 - BLOWN.hats);
});

it('stops nobody on the carriageway, and leaves alone whoever is at something', () => {
  const road = street(2);
  const crossing = road.walker(0, BARE);
  road.run(1);
  expect(road.run(0.5, { roll: 1 })(crossing)).not.toHaveProperty('brace');
  expect(crossing.v).toBeGreaterThan(0.5 * crossing.speed);

  const f = street();
  const busy = f.walker(0, HATTED[0]!);
  f.life.engaged = (person) => person === busy;
  f.run(1);
  const shown = f.run(0.5, { roll: 1 })(busy);
  expect(shown).not.toHaveProperty('hat');
  expect(shown).not.toHaveProperty('brace');
});

it('takes nothing with the breeze of the pointer', () => {
  const f = street();
  const person = f.walker(0, HATTED[0]!);
  f.run(1);
  expect(f.run(0.5, {})(person)).not.toHaveProperty('hat');
  expect(f.show()(person)).not.toHaveProperty('brace');
});

it('asks everyone once a gust, and again at the next', () => {
  const blown = new Blown();
  const who = {};
  expect([blown.meets(who, 1, 0), blown.meets(who, 1, 1), blown.meets(who, 2, 2)]).toEqual([
    true,
    false,
    true,
  ]);
  blown.takes(who, 0, 2);
  // Not while they still run after the hat the last one took.
  expect(blown.meets(who, 3, 3)).toBe(false);
  expect([blown.over(3), blown.over(2 + BLOWN.flies)]).toEqual([false, true]);
});

it('blows only at people out in the open, and leaves a hat under a tray', () => {
  const look = { figure: 'adult', paint: HATTED[0]!, lateral: 0, back: 0, flap: 0 } as const;
  const agent: VisibleAgent = { kind: 'person', lng: 0, lat: 0, flap: 0, people: [look] };
  expect([outInWind(agent), hatOn(agent)]).toEqual([true, 0]);
  expect(outInWind({ ...agent, people: [{ ...look, figure: 'umbrella' }] })).toBe(false);
  expect(outInWind({ ...agent, vehicle: 'cart' })).toBe(false);
  expect(outInWind({ ...agent, aboard: true })).toBe(false);
  expect(hatOn({ ...agent, people: [{ ...look, paint: BARE }, look] })).toBe(
    headwear('adult', undefined, HATTED[0]! * 8 + 1) ? 1 : undefined,
  );
  expect(hatOn({ ...agent, people: [{ ...look, figure: 'head-tray' }] })).toBeUndefined();
});
