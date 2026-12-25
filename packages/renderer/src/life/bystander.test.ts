import { expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { Bystanders, LOOKS, NOTICED, type Heard } from './bystander';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, type VisibleAgent, type Walker } from './simulate';
import { continuityMover, left } from './testing/continuity';

const pm = 1 / metersPerUnit(left);
const m = (value: number) => 2048 + value * pm;
const heardAt = (kind: Heard['kind'], x: number, y = 14): Heard => {
  const [lng, lat] = tileToLngLat(left, { x: m(x), y: m(y) });
  return { kind, lng, lat };
};

/** A path along a bank, and people on it who walk east. */
function bank(...at: number[]) {
  const b = new LifeBuilder();
  b.line([{ x: -100, y: m(12) }, { x: 4196, y: m(12) }], LifeLine.path, 4); // prettier-ignore
  const world = new LifeWorld(undefined, undefined, { enabled: false }, false);
  world.enableTaps();
  world.sync([{ key: 'bank', tile: left, life: b.finish() }]);
  const life = world.resident('bank')!;
  for (const all of [life.movers, life.gatherers, life.flocks, life.parked, life.stalls])
    all.length = 0;
  const middle = tileToLngLat(left, { x: m(0), y: m(12) });
  world.setEmojiView([19, 1, middle]);
  const show = () => {
    const agents = world.visible(19, 1, middle);
    return (owner: object): VisibleAgent | undefined =>
      agents[world.tapSources!.latest().findIndex((target) => target?.owner === owner)];
  };
  const people = at.map((x) => {
    const person = continuityMover(life, m(x), 'person');
    const group: Walker[] = [
      { figure: 'adult', shirt: 1, umbrella: 1, canopy: 0, lateral: 0, back: 0, step: 0 },
    ];
    const speed = 1.2 * pm;
    Object.assign(person, { line: 0, from: life.geo.starts[0]!, y: m(12), speed, v: speed, group });
    life.movers.push(person);
    return person;
  });
  show();
  const run = (seconds: number, sunAltitude: number, ...heard: Heard[]) => {
    const none = undefined;
    for (let t = 0; t < seconds; t += 0.05) {
      show();
      const acts = t === 0 && heard.length ? { heard } : none;
      const weather = { rain: 0, sunAltitude };
      world.step(
        0.05,
        none,
        19,
        none,
        none,
        weather,
        1,
        1.8,
        1,
        none,
        none,
        none,
        none,
        none,
        acts,
      );
    }
    return show();
  };
  return { people, run };
}

it('has the one nearest to the waves or the bamboo stop and look', () => {
  for (const kind of ['lap', 'creak'] as const) {
    const { people, run } = bank(-9, 3, 60);
    const [far, near, away] = people;
    run(0.5, 40);
    const shown = run(0.6, 40, heardAt(kind, 2));
    expect(shown(near!)).toMatchObject({ emoji: { mood: 'curious' } });
    expect(near!.v).toBeLessThan(0.2 * near!.speed);
    for (const other of [far!, away!]) {
      expect(shown(other)).not.toHaveProperty('emoji');
      expect(other.v).toBeGreaterThan(0.5 * other.speed);
    }
    run(LOOKS.seconds + 1, 40);
    expect(near!.v).toBeGreaterThan(0.5 * near!.speed);
  }
});

it('hurries them on where bamboo creaks in the dark, but not the waves', () => {
  const night = bank(0);
  night.run(0.5, -30);
  const from = night.people[0]!.x;
  const shown = night.run(1.5, -30, heardAt('creak', 4));
  expect(shown(night.people[0]!)).toMatchObject({ emoji: { mood: 'scared' } });
  expect((night.people[0]!.x - from) / pm / 1.5).toBeGreaterThan(1.4);
  const waves = bank(0);
  waves.run(0.5, -30);
  expect(waves.run(0.6, -30, heardAt('lap', 4))(waves.people[0]!)).toMatchObject({
    emoji: { mood: 'curious' },
  });
});

it('leaves alone who is further off, who just looked, and everybody for a while', () => {
  const at = heardAt('lap', 0);
  const wide = (away: number) => ({
    owner: {},
    agent: { ...heardAt('lap', away), kind: 'person' },
  });
  const [near, next, far] = [wide(2), wide(-6), wide(NOTICED.lap.reach + 1)];
  const people = [far, next, undefined, near];
  const bystanders = new Bystanders();
  const who = (clock: number) => bystanders.near(at, people, clock).map(({ owner }) => owner);
  expect(who(0)).toEqual([near.owner, next.owner]);
  bystanders.noticed(at, near.owner, 0);
  expect(who(NOTICED.lap.apart - 1)).toEqual([]);
  expect(bystanders.near(heardAt('creak', 0), people, 1)[0]!.owner).toBe(next.owner);
  expect(who(NOTICED.lap.apart + 1)).toEqual([next.owner]);
  expect(who(60)).toHaveLength(2);
  // Whoever is out of the picture is no use.
  const { lng, lat } = near.agent;
  const around = [lng - 1e-5, lat - 1e-5, lng + 1e-5, lat + 1e-5] as const;
  expect(bystanders.near(at, people, 60, [...around]).map(({ owner }) => owner)).toEqual([
    near.owner,
  ]);
  const driver = { owner: {}, agent: { ...near.agent, kind: 'person', vehicle: 'bicycle' } };
  const dog = { owner: {}, agent: { ...near.agent, kind: 'dog' } };
  expect(bystanders.near(at, [driver, dog], 100)).toEqual([]);
});

it('backs away from water in flood, and turns round on the way to it', () => {
  const { people, run } = bank(0, 40);
  const [near, away] = people;
  run(0.5, 40);
  const shown = run(0.3, 40, heardAt('torrent', 8, 12));
  // There is no catalog here to say it with.
  expect(shown(near!)).toMatchObject({ emoji: { mood: 'scared' } });
  expect(shown(away!)).not.toHaveProperty('emoji');
  expect(near!.dir).toBe(-1);
  const from = near!.x;
  run(2, 40);
  expect((near!.x - from) / pm / 2).toBeLessThan(-1.4);
  expect(away!.dir).toBe(1);
});
