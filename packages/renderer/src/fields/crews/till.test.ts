import { expect, it } from 'vitest';
import { artStamp, FACINGS } from '../../drawings/stamps';
import { cornerOf, Look, plotLook, shiftOf, WORK, type Farm } from '../farms';
import { FIGURES } from '../figures/till';
import { laneAt } from '../fronts';
import type { Spot } from '../land';
import { farmsOn, farmWith, fieldOn, ground, placeIn } from '../testing';
import { GATE, gapsAt, openness, roundAt, roundOf, strides, teamAt, TEAM, Till, watcherAt, watchOf } from './till'; // prettier-ignore

const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** A farm with only some of its plots on farmland, by row and column. */
const partly = (job: 'plow' | 'fill', plots: readonly number[]): Farm => {
  const farm = farmWith(job);
  return { ...farm, order: plots.map((at) => farm.plots[at]!) };
};
const plowing = (): Farm[] => [
  farmWith('plow'),
  farmWith('plow', 1),
  farmWith('plow', 2),
  partly('plow', [4]),
  partly('plow', [0, 1, 3]),
  partly('plow', [2, 5]),
  partly('plow', [0, 1, 4, 3]),
  partly('plow', [0, 2, 3]),
];
const filling = (): Farm[] => [
  farmWith('fill'),
  farmWith('fill', 1),
  partly('fill', [0, 3]),
  partly('fill', [2, 5]),
  partly('fill', [0, 1, 3]),
  partly('fill', [0, 5]),
];
/** When a farm's round starts, s. */
const startOf = (farm: Farm, job: 'plow' | 'fill') => {
  const { seconds, rest } = WORK[job];
  const round = (farm.order.length + rest) * seconds;
  return { start: round * 4 - roundAt(farm, job, 0), round };
};
const named = (label: RegExp) => (agent: { fieldLabel?: string }) =>
  label.test(agent.fieldLabel ?? '');

it('keeps the plow where the furrow ends', () => {
  for (const farm of plowing()) {
    const round = roundOf(farm);
    const { start } = startOf(farm, 'plow');
    const gaps = gapsAt(farm, 0.3, 0.5);
    farm.order.forEach((plot, i) => {
      for (let since = WORK.plow.walk + 0.5; since < WORK.plow.seconds; since += 3.1) {
        const time = start + i * WORK.plow.seconds + since;
        const { turn, done } = shiftOf(farm, 'plow', time);
        expect(turn).toBe(i);
        const lane = laneAt(plot.size, WORK.plow.lane, cornerOf('plow', plot), done);
        const front: Spot = [plot.at[0] + lane.at[0], plot.at[1] + lane.at[1]];
        const { plow, works } = teamAt(farm, round, time, gaps);
        expect(works).toBe(true);
        // On the straight it is right there; round a bend it is a little short of the edge.
        const edge = Math.min(lane.along, plot.size[0] - lane.along);
        expect(apart(plow.at, front)).toBeLessThan(edge > 1.8 ? 0.12 : 1.35);
        if (edge > 3) expect(plow.way[0] * lane.way).toBeGreaterThan(0.97);
      }
    });
  }
});

it('turns the team round smoothly, close to its plot, all through the round of a farm', () => {
  const dt = 0.1;
  for (const farm of plowing()) {
    const round = roundOf(farm);
    const { start, round: lasts } = startOf(farm, 'plow');
    const gaps = gapsAt(farm, 0.3, 0.5);
    // A round is long: the first two lanes of every plot, the last one, the ways between and the rest.
    const looks = [...farm.order.keys()].flatMap((i) => [
      [i * WORK.plow.seconds, 110],
      [(i + 1) * WORK.plow.seconds - 40, 45],
    ]);
    looks.push([lasts - WORK.plow.seconds, 60], [lasts - 160, 165]);
    let [fastest, sharpest, furthest] = [0, 1, Infinity];
    for (const [from, seconds] of looks as [number, number][]) {
      let before = teamAt(farm, round, start + from, gaps);
      for (let t = dt; t < seconds; t += dt) {
        const now = teamAt(farm, round, start + from + t, gaps);
        const { turn, since } = shiftOf(farm, 'plow', start + from + t);
        const { at, size } = farm.order[turn]!;
        // Between two of its lanes.
        const inside = since > WORK.plow.walk + 6 && since < WORK.plow.seconds - 6;
        for (const who of ['plow', 'animal', 'farmer'] as const) {
          const [a, b] = [now[who], before[who]];
          fastest = Math.max(fastest, apart(a.at, b.at) / dt);
          sharpest = Math.min(sharpest, a.way[0] * b.way[0] + a.way[1] * b.way[1]);
          if (inside)
            for (const axis of [0, 1] as const) {
              const into = a.at[axis] - at[axis];
              furthest = Math.min(furthest, into, size[axis] - into);
            }
        }
        before = now;
      }
    }
    // A farm with a gap in it takes a brisk walk.
    expect(fastest).toBeLessThan(2.1);
    expect(sharpest).toBeGreaterThan(0.9);
    expect(furthest).toBeGreaterThan(0);
  }
});

it('takes a bend, and never turns about on the spot, where a farm lacks a plot', () => {
  // As at the edge of the farmland: one or two of each farm's six are something else.
  const farms = farmsOn(150, ({ plots, seed }, [x, y]) =>
    [seed % 6, (seed >>> 5) % 6].every((i) => {
      const { at, size } = plots[i]!;
      return x < at[0] || x > at[0] + size[0] || y < at[1] || y > at[1] + size[1];
    }),
  );
  const dt = 0.1;
  const { seconds, walk } = WORK.plow;
  for (let n = 0; n < 7; n++) {
    const farm = farmWith('plow', n, farms);
    expect(farm.order.length).toBeLessThan(6);
    const round = roundOf(farm);
    const { start } = startOf(farm, 'plow');
    const gaps = gapsAt(farm, 0.3, 0.5);
    let [fastest, sharpest] = [0, 1];
    // Out of each plot and into the next; to the first one they set off before the rest is over.
    farm.order.forEach((_, i) => {
      const from = start + i * seconds;
      let t = i ? -9 : -60;
      for (let before = teamAt(farm, round, from + t, gaps); t < walk + 4; t += dt) {
        const now = teamAt(farm, round, from + t, gaps);
        for (const who of ['plow', 'animal', 'farmer'] as const) {
          const [a, b] = [now[who], before[who]];
          fastest = Math.max(fastest, apart(a.at, b.at) / dt);
          sharpest = Math.min(sharpest, a.way[0] * b.way[0] + a.way[1] * b.way[1]);
        }
        before = now;
      }
    });
    // Less than 180 degrees a second.
    expect(Math.acos(sharpest) / dt).toBeLessThan(3.1);
    expect(fastest).toBeLessThan(2.1);
  }
});

it('lets the animal wallow and the farmer sit while the farm rests, and has them back in time', () => {
  for (const farm of plowing()) {
    const round = roundOf(farm);
    const { start, round: lasts } = startOf(farm, 'plow');
    const gaps = gapsAt(farm, 0.3, 0.5);
    const middle = teamAt(farm, round, start + lasts - WORK.plow.seconds / 2, gaps);
    expect(middle).toMatchObject({ sits: true, holds: false, works: false, wallows: 1 });
    const { at, size } = farm.order.at(-1)!;
    for (const axis of [0, 1] as const) {
      expect(middle.animal.at[axis]).toBeGreaterThan(at[axis] + 1);
      expect(middle.animal.at[axis]).toBeLessThan(at[axis] + size[axis] - 1);
    }
    expect(apart(middle.animal.at, middle.farmer.at)).toBeGreaterThan(2.5);
    expect(teamAt(farm, round, start + lasts + 5, gaps)).toMatchObject({
      holds: true,
      sits: false,
    });
  }
});

it('sets off and arrives as it should', () => {
  expect(strides(20, 10, 0)).toBe(0);
  expect(strides(20, 10, -3)).toBe(0);
  expect(strides(20, 10, 10)).toBeCloseTo(20);
  expect(strides(20, 10, 5)).toBeCloseTo(10);
  expect(strides(20, 10, 90)).toBeCloseTo(20);
});

it('has whoever lets the water in at each gate as it opens, and never hurrying there', () => {
  for (const farm of filling()) {
    const watch = watchOf(farm);
    const { gates, errands, round } = watch;
    expect(errands.at(-1)!.until).toBe(round);
    errands.reduce((clock, { until }) => (expect(until).toBeGreaterThanOrEqual(clock), until), 0);
    gates.forEach((gate, i) => {
      expect(gate.opens).toBe(i * WORK.fill.seconds + WORK.fill.walk);
      // In the dike of its own plot, and clear of the other gates.
      const { at: from, size } = gate.plot;
      expect(gate.at[0]).toBeGreaterThan(from[0]);
      expect(gate.at[0]).toBeLessThan(from[0] + size[0]);
      const next = Math.min(...gates.slice(0, i).map((other) => apart(other.at, gate.at)));
      expect(next).toBeGreaterThanOrEqual(GATE.apart);
      const { at, does, way } = watcherAt(watch, farm.border, gate.opens);
      expect(does).toBe('lifts');
      expect(apart(at, gate.at)).toBeCloseTo(GATE.beside);
      expect(way[0] * (gate.at[0] - at[0])).toBeGreaterThan(0);
      // Open from when the ground takes in water, until they come by to shut it.
      expect(openness(gate, gate.opens - 1)).toBe(0);
      expect(openness(gate, gate.opens + 1)).toBe(1);
      expect(openness(gate, gate.shuts - 1)).toBe(1);
      expect(openness(gate, gate.shuts + 1)).toBe(0);
      expect(gate.shuts).toBeGreaterThan(gates.length * WORK.fill.seconds);
      expect(watcherAt(watch, farm.border, gate.shuts)).toMatchObject({ does: 'lifts' });
      expect(apart(watcherAt(watch, farm.border, gate.shuts).at, gate.at)).toBeCloseTo(GATE.beside);
    });
    let before = watcherAt(watch, farm.border, round - 0.05);
    let [fastest, sharpest] = [0, 1];
    for (let at = 0.05; at < round; at += 0.1) {
      const now = watcherAt(watch, farm.border, at);
      fastest = Math.max(fastest, apart(now.at, before.at) / 0.1);
      sharpest = Math.min(sharpest, now.way[0] * before.way[0] + now.way[1] * before.way[1]);
      before = now;
    }
    expect(fastest).toBeLessThan(2);
    expect(sharpest).toBeGreaterThan(0.8);
  }
});

it('shows the same to everyone, and nobody where nobody is out', () => {
  for (const job of ['plow', 'fill'] as const) {
    const farm = farmWith(job);
    const { start } = startOf(farm, job);
    const scene = fieldOn(farm, { time: start + 100 });
    const [one, other] = [new Till(), new Till()];
    one.update(fieldOn(farm, { time: start + 60 }));
    const plain = ({ added }: ReturnType<Till['update']>) => JSON.stringify(added);
    expect(plain(one.update(scene))).toBe(plain(other.update(scene)));
    const { added = [] } = other.update(scene);
    expect(added.length).toBe(job === 'plow' ? 3 : 1);
    for (const agent of added) {
      expect(agent.drawSeed).toBeLessThan(0);
      expect(agent.inspectionId).toBeUndefined();
      expect(agent.stays).toBe(true);
      expect(agent.fieldLabel).toMatch(/\(simulated\)$/);
    }
    expect(new Set(added.map(({ drawSeed }) => drawSeed)).size).toBe(added.length);
    // Nobody is there, but the plow stays in its furrow.
    const { added: left = [] } = other.update({ ...scene, out: () => false });
    expect(left.map(({ fieldLabel }) => fieldLabel)).toEqual(job === 'plow' ? ['Plow (simulated)'] : []); // prettier-ignore
    expect(other.update({ ...scene, wide: 6, tall: 10 }).added ?? []).toEqual([]);
    const [west, south] = scene.bounds;
    const away = [west - 1, south - 1, west - 0.99, south - 0.99] as const;
    expect(other.update({ ...scene, bounds: [...away] })).toMatchObject({ added: [], touches: [] });
  }
});

it('puts a carabao before the plow that egrets would follow', () => {
  const farm = farmWith('plow');
  const { start } = startOf(farm, 'plow');
  // So close that nothing is drawn larger than it is.
  const close = { time: start + 100, wide: 0.2, tall: 0.33 };
  const { added = [] } = new Till().update(fieldOn(farm, close));
  const animal = added.find(({ vehicle }) => vehicle === 'carabao')!;
  expect(animal.kind).toBe('person');
  expect(animal.drawSeed).toBeTypeOf('number');
  expect(animal.ahead && animal.side).toBeTruthy();
  const plow = added.find(({ drawn }) => drawn)!;
  const lead = apart(placeIn(farm, animal), placeIn(farm, plow));
  expect(Math.abs(lead - TEAM.ahead)).toBeLessThan(0.2);
});

it('opens a gate with one sound, and not for whoever comes later', () => {
  const farm = farmWith('fill');
  const { start } = startOf(farm, 'fill');
  const till = new Till();
  const heard: string[] = [];
  for (let t = WORK.fill.walk - 3; t < WORK.fill.walk + 40; t += 0.25)
    for (const { kind } of till.update(fieldOn(farm, { time: start + t })).cues ?? [])
      heard.push(kind);
  expect(heard).toEqual(['gate']);
  expect(new Till().update(fieldOn(farm, { time: start + WORK.fill.walk })).cues).toEqual([]);
});

it('squelches and snorts on its way, a sound at a time', () => {
  const farm = farmWith('plow');
  const { start } = startOf(farm, 'plow');
  const till = new Till();
  const heard: { kind: string; at: number }[] = [];
  for (let t = 60; t < 460; t += 0.2)
    for (const { kind } of till.update(fieldOn(farm, { time: start + t })).cues ?? [])
      heard.push({ kind, at: t });
  const kinds = heard.map(({ kind }) => kind);
  expect(kinds).toContain('squelch');
  expect(kinds).toContain('snort');
  expect(kinds.length).toBeLessThan(60);
  for (let i = 1; i < heard.length; i++) expect(heard[i]!.at - heard[i - 1]!.at).toBeGreaterThan(0.8); // prettier-ignore
});

it('draws a gate for every plot, and lets water through the open ones', () => {
  const farm = farmWith('fill');
  const { start } = startOf(farm, 'fill');
  const seen = (since: number, more = {}) => {
    const { touches = [] } = new Till().update(fieldOn(farm, { time: start + since, ...more }));
    const marks: string[] = [];
    for (const { draw } of touches)
      draw!({
        ...{ age: 0, wide: 0.3, tall: 0.5, night: 0, bird() {}, art() {} },
        mark: (glyph, across, down) => {
          expect(Number.isFinite(across + down)).toBe(true);
          marks.push(glyph);
        },
      });
    return { count: touches.length, marks };
  };
  const [shut, open] = [seen(5), seen(30)];
  expect(shut.count).toBe(farm.order.length);
  expect(open.count).toBe(farm.order.length + 1);
  expect(open.marks.length).toBeGreaterThan(shut.marks.length + 8);
  // Nobody is out: the gates are still there.
  expect(seen(30, { out: () => false }).count).toBe(farm.order.length);
  expect(seen(30, { wide: 2, tall: 3.3 }).count).toBe(0);
});

it('answers a click: the farmer waves and the water ripples', () => {
  const farm = farmWith('fill');
  const { start } = startOf(farm, 'fill');
  const till = new Till();
  const at = (since: number) => fieldOn(farm, { time: start + since });
  const farmer = () => till.update(at(50)).added![0]!;
  const quiet = till.update(at(50)).touches!.length;
  till.poke([farmer().lng, farmer().lat]);
  expect(till.update(at(50)).added![0]!.people![0]).toMatchObject({ pose: 'hail' });
  expect(till.update(at(52)).added![0]!.people![0]).toMatchObject({ pose: 'hail' });
  expect(till.update(at(54)).added![0]!.people![0]!.pose).toBeUndefined();
  // In the middle of the first plot, which is full by the end of its turn.
  const plot = farm.order[0]!;
  const middle = [plot.at[0] + plot.size[0] / 2, plot.at[1] + plot.size[1] / 2] as const;
  const full = start + WORK.fill.seconds + 5;
  expect(plotLook(farm, plot, 0, full)).toMatchObject({ after: Look.water, done: 1 });
  till.poke(ground.mapIn(farm, middle));
  expect(till.update(fieldOn(farm, { time: full })).touches!.length).toBeGreaterThan(quiet);
  till.clear();
  till.poke(ground.mapIn(farm, middle));
  // It was dry when it began.
  const dry = till.update(at(1)).touches!;
  expect(dry).toHaveLength(farm.order.length);
});

it('lets a carabao balk at a click, and catch up without a jump', () => {
  const farm = farmWith('plow');
  const { start } = startOf(farm, 'plow');
  const till = new Till();
  const calm = new Till();
  const beast = (crew: Till, time: number) => {
    const { added = [], cues = [] } = crew.update(fieldOn(farm, { time }));
    return { agent: added.find(({ vehicle }) => vehicle === 'carabao')!, cues, added };
  };
  const from = start + 100;
  let before = beast(till, from).agent;
  till.poke([before.lng, before.lat]);
  let [most, off] = [0, 0];
  for (let t = 0; t < 8; t += 0.05) {
    const { agent, cues, added } = beast(till, from + t);
    if (!t) expect(cues.map(({ kind }) => kind)).toEqual(['snort']);
    if (t === 0.05) expect(added.find(named(/^Farmer/))!.people![0]).toMatchObject({ pose: 'hail' }); // prettier-ignore
    const [here, last] = [placeIn(farm, agent), placeIn(farm, before)];
    expect(apart(here, last)).toBeLessThan(0.1);
    off = apart(here, placeIn(farm, beast(calm, from + t).agent));
    most = Math.max(most, off);
    before = agent;
  }
  expect(most).toBeGreaterThan(0.5);
  expect(off).toBeLessThan(0.01);
});

it('leaves some farms without people when there are to be fewer', () => {
  const farms = farmsOn();
  let [all, few] = [0, 0];
  for (let n = 0; n < 20; n++) {
    const farm = farmWith('plow', n, farms);
    const time = startOf(farm, 'plow').start + 100;
    all += +!!new Till().update(fieldOn(farm, { time })).added!.length;
    few += +!!new Till().update(fieldOn(farm, { time, crowd: 0.3 })).added!.length;
  }
  expect(all).toBe(20);
  expect(few).toBeGreaterThan(4);
  expect(few).toBeLessThan(17);
});

it('draws the plow, and whoever bends or holds it, from straight above', () => {
  for (const { key, sizes } of Object.values(FIGURES))
    for (const arts of sizes) {
      expect(arts.length % FACINGS === 0 || arts.length === 1, key).toBe(true);
      for (const art of arts) {
        const [cols, rows] = [art[0]![0].length, art.length];
        // What is laid over somebody has the same middle as they.
        expect([cols % 2, rows % 2], key).toEqual([1, 1]);
        for (const [glyphs, roles] of art) expect([glyphs.length, roles.length]).toEqual([cols, cols]); // prettier-ignore
        for (const turn of [0, 1, 2, 3]) artStamp(art, turn);
      }
    }
  // The same on both sides of the way it goes: right, and then up.
  for (const name of ['plow', 'lifts', 'leans', 'holds'] as const)
    for (const arts of FIGURES[name].sizes)
      [0, 1].forEach((facing) => {
        const inked = arts[facing]!.flatMap(([, roles], y) =>
          [...roles].flatMap((role, x) => (role === ' ' ? [] : [[x, y] as const])),
        );
        const [cols, rows] = [arts[facing]![0]![0].length, arts[facing]!.length];
        const other = inked.map(([x, y]) => (facing ? [cols - 1 - x, y] : [x, rows - 1 - y]).join()); // prettier-ignore
        expect(new Set(other), `${name} ${facing}`).toEqual(new Set(inked.map((at) => at.join())));
      });
});
