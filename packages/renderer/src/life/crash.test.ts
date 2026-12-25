import { beforeAll, describe, expect, it } from 'vitest';
import { ACCIDENT } from './crash';
import { bodiesOverlap, type Body, type Point } from './occupancy';
import type { Mover, VisibleAgent } from './simulate';
import { MOMENTS, Story, VIEW, type Moment, type Vehicle } from './testing/accident';

/** One accident from beginning to end: all that follows looks at it. Each part of it has its own time. */
const story = new Story(undefined, true);
const { t, moments } = story;
let first: Moment, open: Moment;
const outOf = ({ vehicles }: Moment) => vehicles.filter(({ out }) => out);
/** The two, the one ahead first, and whoever comes to help. */
let lead: Mover, rear: Mover, police: Mover, truck: Mover;
beforeAll(() => {
  first = story.until(({ since }) => since !== undefined);
  const [a, b] = outOf(first) as [Vehicle, Vehicle];
  [lead, rear] = ((a.x - b.x) * a.hx + (a.y - b.y) * a.hy > 0 ? [a, b] : [b, a]).map(({ m }) => m) as [Mover, Mover]; // prettier-ignore
  story.until(({ directed }) => directed);
});
beforeAll(() => void story.until((now) => now.vehicles.every(({ m, out }) => m !== lead || !out)));
beforeAll(() => void story.until((now) => outOf(now).some(({ craft }) => craft === 'towtruck')));
beforeAll(() => void story.until(({ vehicles }) => vehicles.some(({ up }) => up)));
beforeAll(() => {
  open = story.until((now) => now.open);
  const helpers = moments.flatMap(outOf);
  police = helpers.find(({ craft }) => craft === 'police')!.m;
  truck = helpers.find(({ craft }) => craft === 'towtruck')!.m;
});
beforeAll(() => {
  story.until(({ since }) => since === undefined);
  story.until(({ time }) => time > open.time + 45);
});

const during = (from: number, to = Infinity) =>
  moments.filter(({ time }) => time >= from && time <= to);
const of = ({ vehicles }: Moment, m: Mover) => vehicles.find((one) => one.m === m);
/** How far on one is from another, the way that one faces, m. */
const ahead = (one: Point, from: Body) => (one.x - from.x) * from.hx + (one.y - from.y) * from.hy;
const farOf = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** Whether a vehicle touches something so big, m from its middle to its edge. */
const touches = ({ x: vx, y: vy, hx, hy, length, width }: Body, { x, y }: Point, big: number) =>
  Math.abs((x - vx) * hx + (y - vy) * hy) < length / 2 + big &&
  Math.abs((y - vy) * hx - (x - vx) * hy) < width / 2 + big;
const seen = ({ x, y }: Point) => x > VIEW[0] && x < VIEW[2] && y > VIEW[1] && y < VIEW[3];
const frames = () => moments.filter((one): one is Moment & { agents: VisibleAgent[] } => !!one.agents); // prettier-ignore

describe('two who bump', () => {
  it('drive one behind the other until then, like anyone', () => {
    const before = during(first.time - 5, first.time - 0.05);
    for (const now of before) {
      const [a, b] = [of(now, lead)!, of(now, rear)!];
      expect([a.out, b.out]).toEqual([false, false]);
      expect(a.hx * b.hx + a.hy * b.hy).toBeGreaterThan(0.99);
      expect(ahead(a, b)).toBeGreaterThan(5);
    }
    const last = of(before.at(-1)!, rear)!;
    expect(last.v).toBeGreaterThan(ACCIDENT.least);
    expect(ahead(of(before.at(-1)!, lead)!, last)).toBeLessThan(ACCIDENT.gap[1] + 6);
  });

  it('end up bumper to bumper, and stay there', () => {
    const until = moments.find(({ people }) => people.length > 1)!.time;
    const stood = during(first.time + 4, until).map((now) => [of(now, lead)!, of(now, rear)!]);
    const [[a, b]] = stood as [[Vehicle, Vehicle]];
    const gap = ahead(a, b) - (a.length + b.length) / 2;
    expect(gap).toBeGreaterThan(-0.05);
    expect(gap).toBeLessThan(0.3);
    for (const [one, other] of stood) {
      expect(farOf(one!, a)).toBeLessThan(0.001);
      expect(farOf(other!, b)).toBeLessThan(0.001);
    }
    // They touch, but neither is ever in the other.
    for (const now of moments) {
      const [one, other] = [of(now, lead), of(now, rear)];
      if (one && other) expect(bodiesOverlap(one, other, -0.05), `${now.time}`).toBe(false);
    }
  });

  it('can be told by the damage on them, for as long as they are around', () => {
    const wrecks = frames().map(({ time, agents }) => ({
      time,
      ends: agents.flatMap(({ wreck }) => wreck?.end ?? []).sort(),
    }));
    for (const { time, ends } of wrecks)
      if (time < first.time) expect(ends).toEqual([]);
      else expect(ends.length).toBeLessThan(3);
    expect(wrecks.find(({ time }) => time > first.time + 4)!.ends).toEqual(['nose', 'tail']);
    // The one that drives on by itself still has its dent when it is back in the traffic.
    const on = moments.find((now) => now.time > first.time && of(now, lead)?.out === false)!;
    const { ends } = wrecks.find(({ time }) => time > on.time)!;
    expect(ends).toContain('tail');
  });
});

describe('the street meanwhile', () => {
  it('has a queue on either side, and lets one through after the other', () => {
    const waiting = moments.map(({ state }) => state?.waiting ?? [0, 0]);
    expect(Math.max(...waiting.map(([own]) => own))).toBeGreaterThanOrEqual(3);
    expect(Math.max(...waiting.map(([, against]) => against))).toBeGreaterThanOrEqual(1);
    const turns = new Set(during(first.time).map(({ state }) => state?.placed && state.turn));
    expect([turns.has(1), turns.has(-1)]).toEqual([true, true]);
    for (const { state, time } of moments)
      if (state?.placed) expect(Math.min(...state.inside), `${time}`).toBe(0);
  });

  it('has others get past them, both ways', () => {
    const { street } = { street: of(first, rear)! };
    const past = { own: 0, against: 0 };
    const last = new Map<Mover, number>();
    for (const now of during(first.time, open.time))
      for (const one of now.vehicles) {
        if (one.out || one.m === police || one.m === truck || one.m === lead) continue;
        // On that street only.
        if (Math.abs((one.y - street.y) * street.hx - (one.x - street.x) * street.hy) > 6) continue;
        const at = ahead(one, street),
          was = last.get(one.m);
        last.set(one.m, at);
        if (was === undefined || Math.abs(at - was) > 3 || at * was > 0) continue;
        past[at > was ? 'own' : 'against']++;
      }
    expect(past.own).toBeGreaterThanOrEqual(4);
    expect(past.against).toBeGreaterThanOrEqual(2);
  });

  it('is free again in the end, with nothing left of all that', () => {
    expect(t.scene()).toBeUndefined();
    expect(t.world.narrows.size).toBe(0);
    for (const life of t.lives())
      expect([life.narrows, life.detours]).toEqual([undefined, undefined]);
    const after = during(open.time + 40);
    expect(after.every(({ cones, people }) => !cones.length && !people.length)).toBe(true);
    // Nobody stands there any more.
    const still = after[0]!.vehicles.filter(({ m, ...one }) =>
      after.every((now) => {
        const there = of(now, m);
        return there && farOf(there, one) < 0.5;
      }),
    );
    expect(still).toEqual([]);
  });
});

describe('whoever comes to help', () => {
  it('is the police first, from the other side, and then a tow truck', () => {
    const came = (m: Mover) => moments.find((now) => of(now, m)?.out)!;
    const [car, tow] = [came(police), came(truck)];
    const { hx, hy } = of(first, lead)!;
    expect(of(car, police)!.hx * hx + of(car, police)!.hy * hy).toBeLessThan(-0.95);
    expect(of(tow, truck)!.hx * hx + of(tow, truck)!.hy * hy).toBeGreaterThan(0.95);
    // The truck drives up once the first of the two is gone.
    const left = moments.find((now) => now.time > first.time && of(now, lead)?.out === false)!;
    expect([car.time < left.time, left.time < tow.time]).toEqual([true, true]);
    // Nobody saw them come from nowhere, and they leave as they came.
    for (const m of [police, truck]) {
      const path = story.path(m);
      expect(seen(path[0]!)).toBe(false);
      expect(path.at(-1)!.out).toBe(false);
      expect(path.at(-1)!.time < moments.at(-1)!.time ? seen(path.at(-1)!) : false).toBe(false);
    }
  });

  it('takes the other car along on the bed of the truck', () => {
    const up = moments.filter((now) => of(now, rear)?.up);
    expect(up.length).toBeGreaterThan(0);
    // Once it is up there it stays where it is on it.
    const { x, y } = of(up.at(-1)!, truck)!;
    const load = of(up.at(-1)!, rear)!;
    expect(farOf(load, { x, y })).toBeLessThan(2);
    // And it is seen no more, but on the truck as that drives off.
    const gone = during(up.at(-1)!.time + 0.05);
    expect(gone.some((now) => of(now, rear))).toBe(false);
    const drives = frames().filter((now) => of(now, truck)?.out === false && seen(of(now, truck)!) && now.time > up.at(-1)!.time); // prettier-ignore
    expect(drives.length).toBeGreaterThan(5);
    for (const { agents } of drives)
      expect(agents.find(({ vehicle }) => vehicle === 'towtruck')?.tow).toMatchObject({
        bed: 0,
        load: { vehicle: 'car', wreck: { end: 'nose' } },
      });
  });
});

describe('everyone there', () => {
  it('goes on from where they are, also as they leave the traffic and come back to it', () => {
    for (const m of [lead, rear, police, truck]) {
      const path = story.path(m);
      for (let i = 3; i < path.length; i++) {
        const [a, b, c, now] = path.slice(i - 3, i + 1),
          what = `${now!.craft} at ${now!.time.toFixed(1)} s`;
        expect(now!.time - c!.time, what).toBeLessThan(story.dt * 1.5);
        const step = farOf(now!, c!),
          side = Math.abs((now!.x - c!.x) * now!.hy - (now!.y - c!.y) * now!.hx),
          turn = Math.abs(c!.hx * now!.hy - c!.hy * now!.hx);
        // No farther than just before, but for what it picks up.
        expect(step - Math.max(farOf(b!, a!), farOf(c!, b!)), what).toBeLessThan(0.25);
        expect(side, what).toBeLessThan(0.25);
        expect(turn, what).toBeLessThan(0.2);
      }
    }
  });

  it('walks where they go, from the door of a vehicle to the door of one', () => {
    const people = new Set(moments.flatMap(({ people }) => people.map(({ who }) => who)));
    // Two drivers, two of the police, and whoever drives the truck.
    expect(people.size).toBe(5);
    for (const who of people) {
      const there = moments.flatMap((now) =>
        now.people.filter((one) => one.who === who).map((at) => ({ at, now })),
      );
      for (let i = 1; i < there.length; i++)
        expect(farOf(there[i]!.at, there[i - 1]!.at)).toBeLessThan(1.4 * story.dt);
      for (const { at, now } of [there[0]!, there.at(-1)!])
        expect(Math.min(...now.vehicles.map((one) => farOf(one, at)))).toBeLessThan(4);
    }
  });

  it('is never in a vehicle or under one, and no more are the cones', () => {
    let near = Infinity;
    const bad = new Set<string>();
    for (const { vehicles, people, cones, time } of moments)
      for (const [i, one] of vehicles.entries()) {
        if (one.up) continue;
        const what = `${one.craft} at ${time.toFixed(1)} s`;
        for (const other of vehicles.slice(i + 1))
          if (!other.up && farOf(one, other) < 12 && bodiesOverlap(one, other, -0.05))
            bad.add(`${what}, ${other.craft}`);
        for (const p of people) {
          near = Math.min(near, farOf(p, one));
          if (touches(one, p, 0.2)) bad.add(`${what}, on foot`);
        }
        for (const p of cones) if (touches(one, p, 0.2)) bad.add(`${what}, a cone`);
      }
    expect([...bad]).toEqual([]);
    // They do get near: it is not for being far away.
    expect(near).toBeLessThan(2);
  });

  it('turns round no faster than people do', () => {
    const last = new Map<object, Moment['people'][number]>();
    for (const { people, time } of moments)
      for (const now of people) {
        const was = last.get(now.who);
        last.set(now.who, now);
        if (!was) continue;
        const turn = Math.atan2(was.hx * now.hy - was.hy * now.hx, was.hx * now.hx + was.hy * now.hy); // prettier-ignore
        expect(Math.abs(turn) / story.dt, time.toFixed(1)).toBeLessThan(8);
      }
  });

  it('says what there is to say, one at a time', () => {
    const said = new Set<string>();
    for (const { agents } of frames()) {
      const speak = agents.flatMap(({ speech }) => speech?.exchangeId ?? []);
      const about = speak.filter((id) => (MOMENTS as string[]).includes(id));
      expect(about.length).toBeLessThanOrEqual(ACCIDENT.says);
      for (const id of about) said.add(id);
    }
    expect([...said].sort()).toEqual([...MOMENTS].sort());
  });

  it('shows what they feel, and has one of those in the line honk, a single time', () => {
    const cues = frames().flatMap(({ agents }) => agents.flatMap(({ emoji }) => emoji?.event ? [emoji] : [])); // prettier-ignore
    const moods = [...new Map(cues.map(({ id, mood }) => [id, mood])).values()];
    expect(moods).toEqual(expect.arrayContaining(['crash', 'angry', 'call', 'ticket', 'thumbs']));
    expect(moods.filter((mood) => mood === 'honk')).toHaveLength(1);
  });

  it('has lamps on the roofs that never flash more than twice in a second', () => {
    for (const craft of ['police', 'towtruck'] as const) {
      const lit = [[], []] as [number[], number[]];
      let was: 0 | 1 | undefined;
      for (const { agents, time } of frames()) {
        const half = agents.find(({ vehicle, beacon }) => vehicle === craft && beacon)?.beacon!.half; // prettier-ignore
        if (half !== undefined && half !== was) lit[half].push(time);
        was = half;
      }
      for (const times of lit) {
        expect(times.length).toBeGreaterThan(20);
        times.forEach((time, i) => {
          if (i >= 2) expect(time - times[i - 2]!, craft).toBeGreaterThan(0.75);
        });
      }
    }
  });
});
