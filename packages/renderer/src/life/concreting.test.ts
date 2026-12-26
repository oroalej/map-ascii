import { describe, expect, it } from 'vitest';
import {
  CONCRETE_SITES,
  FENCED,
  halfOf,
  lookForSlabs,
  narrowAt,
  newSlabs,
  slabJob,
  stretchesOf,
} from './concrete-sites';
import { Concreting, CONCRETING, slabsAt } from './concreting';
import { complete } from './cooperate';
import { REPAIR_LABELS } from './road-repair';
import { LifeWorld, type VisibleAgent } from './simulate';
import { STREET, streetGeometry, streetWorld, trafficThrough } from './testing/narrow-street';
import { town, worldOf } from './testing/road-repair';

const DAY = 20_811;
const hours = { from: 7, to: 17 };
const config = { hours, share: 1 };
const rules = { share: 1, kept: { routes: [] } };
const { half: HALF } = CONCRETE_SITES;
const ofConcrete = (ids = [1, 2, 3, 4]) =>
  town({ more: (b) => ids.forEach((id) => b.concreteStreet(id)) });

/** The first day from which one half of a tile has just been closed. */
function firstDay(life: ReturnType<typeof town>, half: 0 | 1 = 0) {
  complete(lookForSlabs(life));
  for (let day = DAY; day < DAY + 90; day++) {
    const job = slabJob(life, day, rules);
    if (job?.half === half && job.day === 0) return day;
  }
  throw new Error('no crew comes');
}

function crewAt(day: number, hour: number, half: 0 | 1 = 0) {
  const life = ofConcrete();
  const { world, narrows } = worldOf(life);
  const first = firstDay(life, half);
  const works = new Concreting(config, world);
  const env = {
    ...{ today: (first + day) as number | undefined, minutes: hour * 60, rain: 0, flying: false },
  };
  const step = (seconds: number, now: Partial<typeof env> = {}) => {
    Object.assign(env, now);
    for (let t = 0; t < seconds; t += 0.1) works.step(0.1, env);
  };
  const show = (zoom = 19) => {
    const agents: VisibleAgent[] = [];
    works.show(agents, zoom, undefined);
    return agents;
  };
  step(4);
  return { life, first, works, narrows, step, show };
}
const things = (agents: VisibleAgent[]) =>
  agents.flatMap(({ works }) => (works ? [works.kind as string] : []));
const people = (agents: VisibleAgent[]) =>
  agents.flatMap(
    ({ fieldLabel }) =>
    fieldLabel === REPAIR_LABELS.worker ? ['worker'] : fieldLabel === REPAIR_LABELS.flagger ? ['flagger'] : [], // prettier-ignore
  );

describe('where a street gets new concrete', () => {
  it('is only on a street of concrete, wide enough to leave the other lane open', () => {
    const plain = town();
    complete(lookForSlabs(plain));
    expect(stretchesOf(plain)).toEqual([]);
    const life = ofConcrete([2]);
    complete(lookForSlabs(life));
    const all = stretchesOf(life)!;
    expect(all.length).toBeGreaterThan(1);
    for (const { line } of all) expect(life.geo.lineIds![line]).toBe(2);
    const apart = all.map(({ x }) => x / life.perMeter).sort((a, b) => a - b);
    for (let i = 1; i < apart.length; i++)
      expect(apart[i]! - apart[i - 1]!).toBeGreaterThan(FENCED - 10);
  });

  it('is one half for its days, then the other, which goes the other way', () => {
    const life = ofConcrete();
    const first = firstDay(life);
    const month = Array.from({ length: 2 * HALF }, (_, i) => slabJob(life, first + i, rules)!);
    expect(month.map(({ half }) => half)).toEqual(
      Array.from({ length: 2 * HALF }, (_, i) => +(i >= HALF)),
    );
    expect(month.map(({ day }) => day)).toEqual([...month.keys()].map((i) => i % HALF));
    expect(new Set(month.map(({ stretch }) => stretch)).size).toBe(1);
    const { stretch } = month[0]!;
    expect(halfOf(stretch, 1)).toMatchObject({ x: stretch.x, y: stretch.y, hx: -stretch.hx });
    // Elsewhere the month after.
    expect(slabJob(life, first + 2 * HALF, rules)!.stretch).not.toBe(stretch);
  });

  it('leaves one new slab after the other, told by when each was opened', () => {
    const life = ofConcrete();
    const first = firstDay(life);
    const ages = (day: number) =>
      [...newSlabs(life, first + day, rules, 40)].map(({ days }) => days).sort((a, b) => a - b);
    expect(ages(HALF - 1)[0]).toBe(HALF - 1);
    expect(ages(HALF)[0]).toBe(0);
    expect(ages(2 * HALF).slice(0, 2)).toEqual([0, HALF]);
  });

  it('tells of a half only once, however often its turn has come within the year', () => {
    const life = ofConcrete();
    const all = [...newSlabs(life, firstDay(life) + 2 * HALF, rules, 360)];
    const places = all.map(({ stretch: { seed, hx, hy } }) => `${seed}/${hx}/${hy}`);
    expect(new Set(places).size).toBe(places.length);
    // The last time counts.
    expect(all[0]!.days).toBeLessThanOrEqual(HALF);
    expect(Math.max(...all.map(({ days }) => days))).toBeLessThan(360);
  });
});

describe('how far a half is', () => {
  it('goes by the day and the hour alone', () => {
    expect(slabsAt(0, 6.9, hours)).toBeUndefined();
    const stages = Array.from({ length: HALF }, (_, day) => slabsAt(day, 12, hours)!.stage);
    expect(stages.slice(0, 6)).toEqual([...CONCRETING.days, 'hardens']);
    expect(stages.at(-1)).toBe('seal');
    expect(slabsAt(HALF - 1, 17, hours)).toBeUndefined();
  });

  it('gets on from one end to the other, and has nobody at work at night', () => {
    const fronts = [7, 9, 12, 15, 16.99].map((hour) => slabsAt(3, hour, hours)!);
    for (let i = 1; i < fronts.length; i++)
      expect(fronts[i]!.front).toBeGreaterThan(fronts[i - 1]!.front);
    expect(fronts.every(({ works, leads }) => works && leads)).toBe(true);
    expect(fronts[0]).toMatchObject({ left: 'mesh', done: 'slab', dry: 0 });
    expect([7, 8].map((hour) => slabsAt(0, hour, hours)!.begins)).toEqual([true, false]);
    expect(slabsAt(1, 7, hours)!.begins).toBe(false);
    expect(slabsAt(3, 22, hours)).toMatchObject({ leads: false, works: false });
    expect(slabsAt(8, 12, hours)).toMatchObject({ leads: true, works: false, stage: 'hardens' });
  });

  it('dries from dark to pale over some days', () => {
    const dry = Array.from({ length: HALF - 3 }, (_, i) => slabsAt(3 + i, 18, hours)?.dry ?? 1);
    expect(dry[0]).toBeLessThan(0.05);
    for (let i = 1; i < dry.length; i++) expect(dry[i]).toBeGreaterThanOrEqual(dry[i - 1]!);
    expect(dry.at(-1)).toBe(1);
  });
});

describe('a crew that lays new concrete', () => {
  it('closes its half day and night until it is hard, then the other', () => {
    const { first, narrows, step } = crewAt(0, 6);
    expect(narrows.wanted).toEqual([]);
    step(0.1, { minutes: 600 });
    const [one] = narrows.wanted;
    expect(one).toMatchObject({ length: FENCED });
    const { calls } = narrows;
    for (const day of [1, 5, 9, HALF - 1])
      for (const minutes of [0, 600]) {
        step(0.1, { today: first + day, minutes });
        expect(narrows.wanted, `day ${day}`).toEqual([one]);
      }
    expect(narrows.calls).toBe(calls);
    step(0.1, { today: first + HALF - 1, minutes: 18 * 60 });
    expect(narrows.wanted).toEqual([]);
    step(0.1, { today: first + HALF, minutes: 600 });
    const [other] = narrows.wanted;
    expect(other!.id).not.toBe(one!.id);
    // The other lane: it lies on the right of whoever comes the other way.
    expect(other!.heading).toEqual(one!.heading.map((way) => -way));
  });

  it('has the old slabs in pieces, gravel, steel and wet concrete one after the other', () => {
    const { first, step, show } = crewAt(0, 12);
    const lies = () => things(show()).filter((kind) => !['cone', 'mixer', 'gravel'].includes(kind));
    expect(new Set(lies())).toEqual(new Set(['rubble']));
    step(1, { today: first + 1 });
    expect(new Set(lies())).toEqual(new Set(['rubble', 'bed']));
    step(1, { today: first + 2 });
    expect(new Set(lies())).toEqual(new Set(['bed', 'mesh']));
    step(1, { today: first + 3 });
    expect(new Set(lies())).toEqual(new Set(['mesh', 'slab']));
    step(1, { today: first + 8 });
    expect(new Set(lies())).toEqual(new Set(['slab']));
  });

  it('has a truck take the old slabs away, then bring gravel, by the lane that is left open', () => {
    const { first, works, narrows, step } = crewAt(0, 12);
    const needs = () => [...works.calls()].map(({ hauls, takes }) => `${takes ? '-' : '+'}${hauls}`); // prettier-ignore
    expect(needs()).toEqual(['-soil']);
    const beside = [...works.calls()][0]!.beside!;
    narrows.wanted[0]!.heading.forEach((way, i) => expect(beside[i]).toBeCloseTo(-way));
    step(1, { today: first + 1 });
    expect(needs()).toEqual(['+gravel']);
    step(1, { today: first + 2 });
    expect(needs()).toEqual([]);
    step(1, { today: first + 3 });
    expect(needs()).toEqual(['+gravel']);
    step(1, { today: first + 8 });
    expect(needs()).toEqual([]);
  });

  it('is at work by day; at night there are only the cones, with their lamps lit', () => {
    const { step, show } = crewAt(3, 12);
    step(4);
    expect(people(show()).sort()).toEqual(['flagger', 'flagger', 'worker', 'worker', 'worker']);
    step(60, { minutes: 22 * 60 });
    expect(people(show())).toEqual([]);
    const lamps = show().filter(({ works }) => works?.kind === 'cone' && works.lamp);
    expect(lamps.length).toBeGreaterThan(3);
  });

  it('keeps one and the same list of new slabs until the evening they get more', () => {
    const { first, works, step } = crewAt(3, 12);
    const { slabs } = works;
    step(2);
    expect(works.slabs).toBe(slabs);
    step(0.1, { today: first + HALF - 1, minutes: 18 * 60 });
    expect(works.slabs).not.toBe(slabs);
    expect(works.slabs.length).toBeGreaterThan(0);
    expect(works.slabs.length % 7).toBe(0);
    step(0.1, { today: undefined });
    expect(works.slabs).toEqual([]);
  });

  it('has nobody there while the days fly by, only what is new', () => {
    const { first, works, narrows, step, show } = crewAt(3, 12);
    step(0.1, { flying: true, today: first + HALF + 2 });
    expect(narrows.wanted).toEqual([]);
    expect(show()).toEqual([]);
    expect(works.slabs.length).toBeGreaterThan(0);
    step(4, { flying: false });
    expect(narrows.wanted).toHaveLength(1);
  });

  it('fences off nothing in a world whose city has none', () => {
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    const { tile, geo } = ofConcrete();
    world.sync([{ key: 'practice', tile, life: geo }]);
    world.setWorks({ repairs: config });
    const weather = { today: DAY, minutes: 600, rain: 0 };
    for (let i = 0; i < 60; i++) world.step(0.05, undefined, 19, undefined, undefined, weather);
    expect([...world.narrows.all()].filter(({ id }) => id.startsWith('slabs'))).toEqual([]);
  });
});

describe('the traffic past new concrete', () => {
  it.each([0, 1] as const)('takes turns on the other lane, whichever half it is (%i)', (half) => {
    const geo = streetGeometry({
      more: (b) => {
        b.peddlerStreet(7);
        b.concreteStreet(7);
      },
    });
    const { world, life } = streetWorld(geo);
    complete(lookForSlabs(life));
    const [stretch] = [...stretchesOf(life)!].sort((a, b) => fromMiddle(a) - fromMiddle(b));
    const narrow = narrowAt(life, halfOf(stretch!, half), 'pit');
    world.narrows.set('test', [narrow]);
    // Throws as soon as anyone is on the wet concrete.
    const { through, turns } = trafficThrough(world, life, narrow, {
      ...{ hz: 12, seconds: 75, edge: 100 },
    });
    expect(world.narrows.get('pit')).toMatchObject({ placed: true, shared: true });
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(Math.min(through.east, through.west)).toBeGreaterThanOrEqual(2);
  });
});
const fromMiddle = ({ x }: { x: number }) => Math.abs(x - STREET.middle);
