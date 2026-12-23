import { beforeEach, describe, expect, it } from 'vitest';
import { LETTERS } from '../../shaders/ascii';
import type { PalayFixture } from '../../life/fixtures';
import {
  edgeOf,
  Gathering,
  gatheredAt,
  HEAP,
  heapOf,
  onStrip,
  ownOf,
  PACES,
  rakeAt,
  stripAt,
  tarpOf,
  whenAt,
  type PalaySky,
  type Spell,
} from '../../life/gather';
import type { VisibleAgent } from '../../life/simulate';
import { HERE } from '../../wildlife/frog-testing';
import { FIGURES } from '../figures/drying';
import type { Spot } from '../land';
import type { FieldScene } from '../scene';
import { farmWith, fieldOn } from '../testing';
import { crewOf, Drying, poseOf, thiefAt, type Pose, type Work } from './drying';

const LENGTH = 34;
const [LNG, LAT] = HERE;
const north = 1 / 111_320,
  east = north / Math.cos((LAT * Math.PI) / 180);
/** Eastwards along a road, and away from it to the north. This one has birds. */
const strip = (hash = 0.1): PalayFixture => ({
  kind: 'palay',
  from: [LNG, LAT],
  to: [LNG + LENGTH * east, LAT],
  across: [LNG, LAT + north],
  hash,
  length: LENGTH,
});
const RAIN: Spell = { from: 1000, to: 1300, starts: 'rain', ends: 'rain' };
const NIGHT: Spell = { from: 1000, to: 5000, starts: 'day', ends: 'day' };
const work: Work = { hash: 0.1, length: LENGTH, refuge: [20, 14] };
const distance = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe.each([
  ['before a shower', RAIN, 3.05],
  ['at the end of the day', NIGHT, 1.6],
])('whoever gathers palay %s', (_, spell, most) => {
  const own = ownOf(work);
  const now = (time: number) => gatheredAt([spell], own, time);
  const from = now((spell.from + spell.to) / 2).since - 5,
    out = now(spell.to + 900).since;
  const ends = out + PACES[spell.ends].comes + PACES[spell.ends].spread + 40;

  it('runs no faster than people do, and never jumps', () => {
    for (let who = 0; who < 4; who++) {
      let was: Spot | undefined;
      let fastest = 0;
      for (let time = from; time < ends; time += 1 / 20) {
        if (time > from + 200 && time < out - 5) {
          was = undefined;
          time = out - 5;
        }
        const pose = poseOf(work, now(time), time, who);
        if (was && pose) fastest = Math.max(fastest, distance(was, pose.at) * 20);
        was = pose?.at;
      }
      // A broom goes to and fro on top of how fast they walk.
      expect(fastest).toBeLessThan(most + 1.6);
    }
  });

  it('comes from its shelter and goes back there, but for the one who rakes', () => {
    const { refuge } = work as { refuge: Spot };
    for (let who = 0; who < crewOf(work, now(from + 6)); who++) {
      const seen: Spot[] = [];
      for (let time = from; time < out - 5; time += 0.1) {
        const pose = poseOf(work, now(time), time, who);
        if (pose) seen.push(pose.at);
      }
      if (who) expect(distance(seen[0]!, refuge)).toBeLessThan(2.5);
      expect(distance(seen.at(-1)!, refuge)).toBeLessThan(2.5);
    }
    // In between nobody is there.
    expect(poseOf(work, now(out - 5), out - 5, 0)).toBeUndefined();
    const after = now(ends);
    expect(poseOf(work, after, ends, 0)?.tool).toBe('rake');
    for (let who = 1; who < 4; who++) expect(poseOf(work, after, ends, who)).toBeUndefined();
  });

  it('works at the edge of the grain, from both ends', () => {
    const at = (share: number) => whenAt(now(from + 20), share);
    const time = at(0.55);
    const share = now(time).share;
    const sides = new Set<number>();
    for (let who = 0; who < crewOf(work, now(time)); who++) {
      const { at, tool } = poseOf(work, now(time), time, who)!;
      const off = Math.abs(at[0] - LENGTH / 2) - edgeOf(LENGTH, share);
      expect(off).toBeGreaterThan(0.4);
      expect(off).toBeLessThan(1.6);
      expect(['push', 'broom']).toContain(tool);
      sides.add(Math.sign(at[0] - LENGTH / 2));
    }
    expect(sides.size).toBe(2);
    // And two of them pull the tarp, a step ahead of its hem.
    const over = at(0.88);
    const hem = (heapOf(LENGTH) + HEAP.tarp) * (1 - 2 * tarpOf(now(over).share));
    const pulls = [0, 1, 2, 3]
      .map((who) => poseOf(work, now(over), over, who))
      .filter((pose) => pose?.tool === 'hem') as Pose[];
    expect(pulls).toHaveLength(2);
    for (const { at } of pulls)
      expect(Math.abs(Math.abs(at[0] - LENGTH / 2) - Math.abs(hem))).toBeLessThan(1);
    expect(Math.sign(pulls[0]!.at[1])).toBe(-Math.sign(pulls[1]!.at[1]));
  });
});

it('has birds fly over from the end that is raked next, and never through whoever rakes', () => {
  for (let which = 0; which < 3; which++) {
    let flown = 0,
      hop = 0;
    const near = { flying: Infinity, feeding: Infinity };
    let was = thiefAt(work, 7, which, 0);
    for (let time = 0.05; time < 600; time += 0.05) {
      const now = thiefAt(work, 7, which, time);
      hop = Math.max(hop, distance(now.at, was.at));
      const { x, y } = rakeAt(LENGTH, time);
      const how = now.flies ? 'flying' : 'feeding';
      near[how] = Math.min(near[how], distance(now.at, [x, y]));
      if (now.flies && !was.flies) flown++;
      was = now;
    }
    expect(flown).toBeGreaterThan(5);
    expect(hop).toBeLessThan(0.7);
    expect(near.flying).toBeGreaterThan(1);
    expect(near.feeding).toBeGreaterThan(3);
  }
});

describe('the crew', () => {
  const farm = farmWith('cut');
  let crew: Drying, gathering: Gathering, one: PalayFixture, time: number;
  const sky = (more: Partial<PalaySky>): PalaySky => ({
    drying: 1,
    time,
    weather: 'live',
    showers: [{ from: 2000, to: 2200 }],
    out: true,
    hours: [8, 16],
    midnight: undefined,
    bursts: [],
    ...more,
  });
  const scene = (more: Partial<FieldScene>): FieldScene =>
    fieldOn(farm, {
      bounds: [LNG - 60 * east, LAT - 60 * north, LNG + 100 * east, LAT + 60 * north],
      fixtures: [one],
      time,
      ...more,
    });
  const step = (by: number, more: Partial<FieldScene> = {}, weather: Partial<PalaySky> = {}) => {
    time += by;
    gathering.update([one], sky(weather));
    const { added = [], cues = [], fastest = 0 } = crew.update(scene(more));
    const people = added.filter(({ kind }) => kind === 'person');
    const birds = added.filter(({ kind }) => kind === 'bird');
    return { people, birds, cues, fastest };
  };
  const placeOf = ({ lng, lat }: VisibleAgent) => onStrip(one, [lng, lat]);
  beforeEach(() => {
    crew = new Drying();
    gathering = new Gathering();
    one = strip();
    time = 1500;
  });

  it('has one person rake a strip that lies out, where the ground has its fresh rows', () => {
    const { people } = step(0);
    expect(people).toHaveLength(1);
    const [who] = people;
    expect(who).toMatchObject({ kind: 'person', stays: true });
    expect(who!.fieldLabel).toMatch(/\(simulated\)$/);
    expect(who!.people![0]!.wears).toEqual([FIGURES.rake]);
    const [x, y] = placeOf(who!);
    expect(x).toBeCloseTo(one.raked!.x, 1);
    expect(y).toBeCloseTo(one.raked!.y, 1);
  });

  it('has more of them come running before the rain and nobody left out in it', () => {
    let most = 0,
      fast = 0;
    const labels = new Set<string>();
    const seeds = new Set<number>();
    while (time < 2030) {
      // Too far up for the birds, which are faster than anybody.
      const { people, fastest } = step(0.1, { wide: 1.5 });
      most = Math.max(most, people.length);
      fast = Math.max(fast, fastest);
      for (const { drawSeed, fieldLabel } of people) {
        seeds.add(drawSeed!);
        labels.add(fieldLabel!);
      }
    }
    expect(most).toBe(4);
    expect(seeds.size).toBe(4);
    expect(fast).toBe(3);
    expect(labels.size).toBe(3);
    expect(step(0.1).people).toHaveLength(0);
    expect(step(0.1).fastest).toBe(0);
    while (time < 2400) step(0.1);
    expect(step(0.1).people).toHaveLength(1);
  });

  it('sweeps to be heard, once a stroke, and never for a time that nobody saw', () => {
    const heard: number[] = [];
    while (time < 2030) if (step(0.1).cues.length) heard.push(time);
    expect(heard.length).toBeGreaterThan(5);
    expect(heard.length).toBeLessThan(12);
    heard.slice(1).forEach((at, i) => expect(at - heard[i]!).toBeGreaterThan(1.5));
    // Whoever only gets there in the middle of it hears the next stroke, not the last.
    crew = new Drying();
    time = 1989.9;
    expect(step(0).cues).toEqual([]);
    time = 1900;
    step(0);
    expect(step(91).cues).toEqual([]);
  });

  it('looks up and waves when its grain is clicked, and rakes on from there', () => {
    step(0);
    step(0.1);
    const [x, y] = placeOf(step(0.1).people[0]!);
    crew.poke(stripAt(one, [x + 3, 0]));
    let was: Spot = [x, y];
    const waved: number[] = [];
    for (let i = 0; i < 200; i++) {
      const [who] = step(0.1).people;
      const at = placeOf(who!);
      expect(distance(at, was)).toBeLessThan(0.3);
      expect(at[0]).toBeCloseTo(one.raked!.x, 1);
      if (who!.people![0]!.pose === 'hail') waved.push(time);
      was = at;
    }
    expect(waved.length).toBeGreaterThan(20);
    expect(waved.length).toBeLessThan(30);
    // It has caught up with everybody else's.
    expect(one.raked!.x).toBeCloseTo(rakeAt(LENGTH, time + one.hash * 1e4).x, 5);
  });

  it('leaves everybody alone who is not at a strip', () => {
    step(0);
    crew.poke(stripAt(one, [10, 30]));
    expect(step(0.1).people[0]!.people![0]!.pose).toBeUndefined();
  });

  it('has birds steal the grain, that go when the cursor comes and return', () => {
    // Not at every strip.
    const seen = Array.from({ length: 30 }, (_, i) => {
      one = strip(0.005 + i * 0.01);
      return step(0).birds.length;
    });
    expect(seen).toContain(0);
    expect(Math.max(...seen)).toBeGreaterThan(1);
    one = strip(0.005 + seen.findIndex(Boolean) * 0.01);
    crew = new Drying();
    const [bird] = step(0).birds;
    expect(bird).toMatchObject({ bird: { species: 'maya' } });
    const cursor = [bird!.lng, bird!.lat] as [number, number];
    let was = placeOf(bird!);
    let gone = false;
    for (let i = 0; i < 100; i++) {
      const [now] = step(0.05, { cursor }).birds;
      if (!now) {
        gone = true;
        continue;
      }
      const at = placeOf(now);
      if (!gone) expect(distance(at, was)).toBeLessThan(2);
      was = at;
    }
    expect(gone).toBe(true);
    for (let i = 0; i < 160; i++) step(0.1);
    expect(step(0.1).birds.length).toBeGreaterThan(0);
  });

  it('shows fewer from farther up, and none where a person is less than a character', () => {
    time = 1990;
    step(0);
    expect(step(0.1).people.length).toBe(4);
    expect(step(0.1, { wide: 2.5 }).people.length).toBe(1);
    expect(step(0.1, { wide: 6 })).toMatchObject({ people: [], birds: [], cues: [] });
    expect(step(0.1, { crowd: 0.3 }).people.length).toBeLessThan(4);
    expect(step(0.1, { bounds: [LNG + 1, LAT, LNG + 1.001, LAT + 0.001] }).people).toEqual([]);
  });

  it('has nobody out where all of it is as it ends up, and nothing left after a clear', () => {
    expect(step(0, {}, { weather: 'storm' }).people).toEqual([]);
    crew.clear();
    one.now = undefined;
    expect(crew.update(scene({}))).toEqual({});
  });
});

it('draws its tools in characters the map can print', () => {
  for (const { characters } of Object.values(FIGURES) as { characters?: string }[])
    for (const character of characters ?? '') expect(LETTERS).toContain(character);
});
