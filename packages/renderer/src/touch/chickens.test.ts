import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { YARD_STRIDE } from '../life/chicken-yards';
import { CellBit } from '../life/config';
import { agentAt, describeAgent } from '../life/describe';
import { packLife } from '../life/draw';
import { LifeBuilder } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { left as tile } from '../life/testing/continuity';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { themes } from '../theme';
import { BROOD, broodOf, coatOf, perches } from './brood';
import { Chickens, CROWS, FOWL_LABELS, LAYS } from './chickens';
import { marksAt } from './testing';
import type { Touch } from './touches';

const MIDDLE = 2048;
const middle = tileToLngLat(tile, { x: MIDDLE, y: MIDDLE });
const { to, from } = localMetricProjection(middle);
/** Yards so many meters east and south of the middle, each beside a wall 4 m to the south. */
const village = (
  yards: readonly (readonly [number, number])[],
  seeds = yards.map((_, i) => i + 1),
) => {
  const meters = metersPerUnit(tile);
  const life = new LifeBuilder().finish();
  life.yards = Float32Array.from(
    yards.flatMap(([x, y], i) => [
      MIDDLE + x / meters,
      MIDDLE + y / meters,
      seeds[i]!,
      MIDDLE + x / meters,
      MIDDLE + (y + 4) / meters,
    ]),
  );
  expect(life.yards.length).toBe(yards.length * YARD_STRIDE);
  return [{ tile, life }];
};
/** Eleven more around the first, 60 m and up to 240 m away. */
const MANY = [
  [0, 0],
  [60, 0],
  [0, 80],
  [-100, 0],
  [0, -120],
  [140, 0],
  [0, 160],
  [-180, 0],
  [0, -200],
  [210, 0],
  [0, 230],
  [-240, 0],
] as const;

type Scene = Parameters<Chickens['join']>[1];
const setUp = (tiles: Scene['tiles'], over: Partial<Scene> = {}, chance = () => 0.5) => {
  const feel = vi.fn<ConstructorParameters<typeof Chickens>[0]>(),
    touches: Touch[] = [];
  const chickens = new Chickens(feel, (shown) => touches.push(...shown), chance);
  /** The screen is 100 m wide and high. */
  const bounds: Scene['bounds'] = [...from([-50, -50]), ...from([50, 50])];
  const look = (now = 0, agents: VisibleAgent[] = []) =>
    chickens.join(agents, {
      now: now * 1000,
      time: 1_766_000_000 + now,
      bounds,
      tiles,
      daylight: 1,
      rain: 0,
      wet: 0,
      crowd: 1,
      ...over,
    });
  const press = (agent: VisibleAgent, now: number, minutes = 720) =>
    chickens.press(agent, now * 1000, { minutes, dark: false, zoom: 19 });
  return { chickens, feel, touches, look, press };
};
/** The one of the first yard, who comes last. */
const roosterOf = (agents: readonly VisibleAgent[]) =>
  agents.filter(({ fowl }) => fowl?.who === 'rooster').at(-1)!;
const metersOf = ({ lng, lat }: VisibleAgent) => to([lng, lat]);
type Mark = [glyph: string, across: number, down: number];
/** What a touch draws at these ages, where a character is `wide` m. */
const marksOf = ({ draw }: Touch, ages: readonly number[], wide = 1) => {
  const marks: Mark[] = [];
  for (const age of ages)
    draw!({ age, wide, tall: wide * 1.6, night: 0, bird: vi.fn(), art: vi.fn(), mark: (...mark) => marks.push([mark[0], mark[1], mark[2]]) }); // prettier-ignore
  return marks;
};
const SEEDS = Array.from({ length: 400 }, (_, i) => (i * 40503) & 0xffffff);

describe('a brood', () => {
  it('is a rooster, mostly with one to three hens, and now and then chicks with theirs', () => {
    const broods = SEEDS.map(broodOf);
    const count = (who: string) => broods.map((brood) => brood.filter((one) => one === who).length);
    expect(new Set(count('rooster'))).toEqual(new Set([1]));
    expect(Math.max(...count('hen'))).toBe(3);
    expect(count('hen').filter((hens) => hens).length / SEEDS.length).toBeGreaterThan(0.7);
    const chicks = count('chick');
    expect(chicks.filter(Boolean).length / SEEDS.length).toBeLessThan(0.35);
    expect(chicks.some(Boolean)).toBe(true);
    broods.forEach((brood, i) => chicks[i] && expect(brood[1]).toBe('hen'));
  });

  it('wanders over its yard at a stroll, pecks, scratches and stands', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS.slice(0, 12)) {
      const brood = broodOf(seed);
      let last = perches(seed, brood, 1.766e9);
      for (let time = 0.25; time < 120; time += 0.25) {
        const now = perches(seed, brood, 1.766e9 + time);
        now.forEach(({ x, y, faces, does }, i) => {
          expect(Math.hypot(x, y)).toBeLessThan(BROOD.roam + BROOD.aside + 0.01);
          expect(Math.hypot(...faces)).toBeCloseTo(1);
          // Never by leaps: a chick swings round behind its hen, but no further than that.
          const most = BROOD.pace * 0.25 + (brood[i] === 'chick' ? 2 * BROOD.aside : 0);
          expect(Math.hypot(x - last[i]!.x, y - last[i]!.y)).toBeLessThan(most + 0.01);
          seen.add(does);
        });
        last = now;
      }
    }
    expect([...seen].sort()).toEqual(['bathes', 'pecks', 'scratches', 'stands', 'walks']);
  });

  it('has the chicks stray from their hen, and run to her when she scratches something up', () => {
    const seed = SEEDS.find((seed) => broodOf(seed).at(-1) === 'chick')!;
    const brood = broodOf(seed);
    const chick = brood.indexOf('chick');
    const times = Array.from({ length: 4000 }, (_, i) => 1.766e9 + i / 10);
    const seen = times.map((time) => perches(seed, brood, time));
    const far = seen.map((all) => Math.hypot(all[1]!.x - all[chick]!.x, all[1]!.y - all[chick]!.y));
    expect(Math.max(...far)).toBeGreaterThan(BROOD.aside + 0.5);
    const { until, runs } = BROOD.strays;
    const began = seen.findIndex((all, i) => i > 50 && all[1]!.does === 'scratches' && seen[i - 1]![1]!.does !== 'scratches'); // prettier-ignore
    const [strayed, back] = [began, began + Math.ceil(10 * (BROOD.behind + runs)) + 1];
    expect(until).toBeGreaterThan(BROOD.behind);
    expect(far[back]).toBeLessThan(BROOD.aside + 0.4);
    expect(far[back]).toBeLessThan(far[strayed]! - 0.4);
    // There it looks for what she found.
    const { x, y, does, faces } = seen[back]![chick]!;
    expect(does).toBe('pecks');
    expect((seen[back]![1]!.x - x) * faces[0] + (seen[back]![1]!.y - y) * faces[1]).toBeGreaterThan(0.5); // prettier-ignore
  });

  it('is the same for every visitor at the same moment', () => {
    const [seed] = SEEDS.slice(5);
    expect(perches(seed!, broodOf(seed!), 1.766e9)).toEqual(
      perches(seed!, broodOf(seed!), 1.766e9),
    );
  });
});

describe('chickens on the map', () => {
  it('follow whom the simulation sends, and only those of the yards on the screen', () => {
    const people = [{ kind: 'person', lng: 0, lat: 0, flap: 0 }] as VisibleAgent[];
    const { look } = setUp(village([[0, 0], [30, 20], [90, 0]])); // prettier-ignore
    const agents = look(0, people);
    expect(agents[0]).toBe(people[0]);
    expect(people).toHaveLength(1);
    const chickens = agents.slice(1);
    expect(chickens).toHaveLength(broodOf(1).length + broodOf(2).length);
    for (const { kind, fowl, fieldLabel, drawSeed, inspectionId } of chickens) {
      expect(kind).toBe('bird');
      expect(fieldLabel).toBe(FOWL_LABELS[fowl!.who]);
      expect(drawSeed).toBeLessThan(0);
      expect(inspectionId).toBeUndefined();
    }
    expect(new Set(chickens.map(({ drawSeed }) => drawSeed)).size).toBe(chickens.length);
    expect(look(1).map(({ drawSeed }) => drawSeed)).toEqual(chickens.map(({ drawSeed }) => drawSeed)); // prettier-ignore
    const elsewhere = setUp(village([[90, 0]]));
    expect(elsewhere.look(0, people)).toBe(people);
  });

  it('are on the ground for whom the pointer is on, in one list until there is another answer', () => {
    const tiles = village([[0, 0], [30, 20]]); // prettier-ignore
    const { chickens, look } = setUp(tiles);
    const answer = [{ kind: 'person', lng: 0, lat: 0, flap: 0 }] as VisibleAgent[];
    const drawn = look(0, [{ ...answer[0]! }]);
    const packed = chickens.pack(answer);
    expect(packed[0]).toBe(answer[0]);
    // The same ones at the same places in the list.
    expect(packed.map(({ drawSeed }) => drawSeed)).toEqual(drawn.map(({ drawSeed }) => drawSeed));
    expect(new Set(packed.slice(1).map(({ kind }) => kind))).toEqual(new Set(['cat']));
    // Whom the cells have there, for a click and for the words beside the pointer.
    const [cols, rows] = [200, 200];
    const owners = new Uint32Array(cols * rows),
      life = new Uint8Array(4 * cols * rows);
    const toCell = (lng: number, lat: number): [number, number] => {
      const [x, y] = to([lng, lat]);
      return [100 + 2 * x, 100 - 2 * y];
    };
    const cells = { cols, rows, cellWidth: 1, cellHeight: 1, toCell };
    packLife(life, cells, packed, themes.dark, () => 1, null, undefined, { owners });
    const { lng, lat } = roosterOf(drawn);
    const [col, row] = toCell(lng, lat).map(Math.floor);
    expect(describeAgent(agentAt(owners, cols, rows, drawn, [col!, row!])!)).toBe(FOWL_LABELS.rooster); // prettier-ignore
    expect(life[4 * (row! * cols + col!) + 2]! & LIFE_AGENT_MASK).toBe(CellBit.person);
    look(0.1, answer);
    expect(chickens.pack(answer)).toBe(packed);
    expect(chickens.pack([...answer])).not.toBe(packed);
    tiles.length = 0;
    look(0.2, answer);
    expect(chickens.pack(answer)).toBe(answer);
  });

  it('come one to a yard, though two tiles know it, and fewer on a low tier', () => {
    const yards = [[0, 0], [30, 20], [-30, 20], [-30, -20]] as const; // prettier-ignore
    const twice = [...village(yards), ...village(yards)];
    const count = (over: Partial<Scene>) => setUp(twice, over).look().length;
    expect(count({})).toBe([1, 2, 3, 4].reduce((sum, seed) => sum + broodOf(seed).length, 0));
    expect(count({ crowd: 0 })).toBe(0);
    expect(count({ crowd: 0.5 })).toBeLessThan(count({}));
  });

  it.each([
    ['sleep where they are at night', { daylight: 0 }, 'sleeps'],
    ['huddle in the rain', { rain: 1 }, 'stands'],
  ] as const)('%s', (_what, over, does) => {
    const { look } = setUp(village([[0, 0]]), over);
    const agents = look();
    for (const agent of agents) {
      expect(agent.fowl!.does).toBe(does);
      expect(Math.hypot(...metersOf(agent))).toBeLessThan(BROOD.huddle + 0.01);
    }
    expect(look(60).map(metersOf)).toEqual(agents.map(metersOf));
  });

  it('come together on foot as it starts to rain', () => {
    const over = { rain: 0 };
    const { look } = setUp(village([[0, 0]]), over);
    let last = look(0).map(metersOf);
    over.rain = 1;
    for (let now = 0.1; now < 6; now += 0.1) {
      const at = look(now).map(metersOf);
      at.forEach(([x, y], i) =>
        expect(Math.hypot(x - last[i]![0], y - last[i]![1])).toBeLessThan(0.35),
      );
      last = at;
    }
    for (const at of last) expect(Math.hypot(...at)).toBeLessThan(BROOD.huddle + 0.01);
  });
});

describe('a click', () => {
  it('makes a rooster stretch and crow where he stands, and then go on with his day', () => {
    const { look, press, touches } = setUp(village([[0, 0]]));
    const rooster = roosterOf(look());
    expect(press(rooster, 0)).toMatchObject({ kind: 'crow', who: 'rooster', seed: 1, after: 0, answers: [] }); // prettier-ignore
    const crowing = roosterOf(look(0.1));
    expect(crowing.fowl!.does).toBe('crows');
    expect(roosterOf(look(CROWS.seconds - 0.1))).toMatchObject({ lng: crowing.lng, lat: crowing.lat }); // prettier-ignore
    let last = metersOf(crowing);
    const { look: undisturbed } = setUp(village([[0, 0]]));
    for (let step = 0; step < 40; step++) {
      const now = CROWS.seconds + step / 10;
      const after = roosterOf(look(now));
      expect(after.fowl!.does).not.toBe('crows');
      const at = metersOf(after);
      expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(0.4);
      last = at;
      if (step / 10 > CROWS.back) expect(at).toEqual(metersOf(roosterOf(undisturbed(now))));
    }
    // What is heard of it goes out from him over the ground, the way he faces.
    expect(touches).toHaveLength(1);
    expect(touches[0]!.layer).toBe('ground');
    expect(to(touches[0]!.at)[0]).toBeCloseTo(metersOf(crowing)[0]);
    const [x, y] = to(touches[0]!.at),
      [aheadX, aheadY] = to(crowing.ahead!);
    const marks = marksOf(touches[0]!, [0.2, 0.6, 1]);
    expect(marks.length).toBeGreaterThan(3);
    for (const [, across, down] of marks)
      expect(across * (aheadX - x) + down * 1.6 * (y - aheadY)).toBeGreaterThan(0);
  });

  it('sends a crow out ahead of the beak in any direction, ever thinner', () => {
    // North, north-east, east and so on, and the front of the sound there.
    const fronts = ['-', '\\', ')', '/', '-', '\\', '(', '/'];
    const seen = new Map<number, string>();
    for (let seed = 1; seen.size < 8 && seed < 400; seed++) {
      const { look, press, touches } = setUp(village([[0, 0]], [seed]));
      press(roosterOf(look()), 0);
      const { ahead, lng, lat } = roosterOf(look(0.1));
      const [[x, y], [aheadX, aheadY]] = [to([lng, lat]), to(ahead!)];
      const way = Math.round((Math.atan2(aheadX - x, aheadY - y) / Math.PI) * 4 + 8) % 8;
      const early = marksOf(touches[0]!, [0.2]),
        late = marksOf(touches[0]!, [1.8]);
      expect(early).toHaveLength(1);
      seen.set(way, early[0]![0]);
      expect(late.map(([glyph]) => glyph)).toEqual(['.']);
      const far = ([, across, down]: Mark) => Math.hypot(across, down * 1.6);
      expect(far(late[0]!)).toBeGreaterThan(far(early[0]!));
      // Closer, each is an arc of three.
      expect(marksOf(touches[0]!, [0.2], 0.3)).toHaveLength(3);
    }
    expect([...seen].sort(([a], [b]) => a - b)).toEqual(fronts.map((front, way) => [way, front]));
  });

  it('on a hen makes her flutter up first, and then her rooster crows', () => {
    const { look, press } = setUp(village([[0, 0]]));
    const hen = look().find(({ fowl }) => fowl!.who === 'hen')!;
    const crow = press(hen, 0)!;
    expect(crow).toMatchObject({ who: 'hen', after: LAYS.flaps });
    const doing = (now: number) => look(now).map(({ fowl }) => fowl!.does);
    expect(doing(0.1)).not.toContain('crows');
    expect(doing(0.1)).toContain('flaps');
    expect(doing(LAYS.flaps + 0.1)).toContain('crows');
    expect(doing(LAYS.flaps + 0.1)).not.toContain('flaps');
  });

  it('has a hen bathe in the dust now and then, if it is dry, and no other', () => {
    const tiles = village([[0, 0]]);
    const day = Array.from({ length: 1200 }, (_, i) => i);
    const { chickens, look } = setUp(tiles);
    const bathed = day.filter((now) => {
      const bathing = look(now).filter(({ fowl }) => fowl!.does === 'bathes');
      expect(bathing.every(({ fowl }) => fowl!.who === 'hen')).toBe(true);
      const clouds = chickens.around(now * 1000);
      expect(clouds.map(({ id }) => id)).toEqual(bathing.map(({ drawSeed }) => drawSeed));
      for (const cloud of clouds) {
        // She shakes it off, and again.
        const all = [0, 0.4, 0.8, 1.2].map((on) => marksAt([cloud], cloud.age + on, { wide: 0.3 }));
        const marks = all.flat();
        expect(Math.max(...all.map(({ length }) => length))).toBeGreaterThan(8);
        expect(marks.every(({ glyph }) => "',.".includes(glyph))).toBe(true);
        expect(marksAt([cloud], cloud.age, { wide: 1.2 })).toEqual([]);
      }
      return bathing.length;
    });
    expect(bathed.length).toBeGreaterThan(10);
    expect(bathed.length).toBeLessThan(300);
    const wet = setUp(tiles, { wet: 0.5 });
    expect(day.some((now) => wet.look(now).some(({ fowl }) => fowl!.does === 'bathes'))).toBe(false); // prettier-ignore
  });

  it('has a hen leave an egg where she stood, one at a time, for as long as it lies there', () => {
    const { chickens, look, press, touches } = setUp(village([[0, 0]]));
    const henAt = (now: number) => look(now).find(({ fowl }) => fowl!.who === 'hen')!;
    const eggs = (now: number) => chickens.around(now * 1000);
    const stood = metersOf(henAt(0));
    expect(press(henAt(0), 0)!.laid).toBe(true);
    expect(eggs(LAYS.after - 0.1)).toEqual([]);
    const [egg] = eggs(LAYS.after + 1);
    expect(egg!.age).toBeCloseTo(1);
    // It lies still, and asks for no frames of its own.
    expect(egg!.seconds).toBe(Infinity);
    const place = to(egg!.at);
    expect(Math.hypot(place[0] - stood[0], place[1] - stood[1])).toBeCloseTo(LAYS.behind, 1);
    // She lands ahead of it, and nowhere outside of what her brood has for itself.
    const landed = metersOf(henAt(LAYS.flaps - 0.01));
    expect(Math.hypot(landed[0] - stood[0], landed[1] - stood[1])).toBeCloseTo(LAYS.hop, 1);
    expect(Math.hypot(landed[0] - place[0], landed[1] - place[1])).toBeCloseTo(LAYS.hop + LAYS.behind, 1); // prettier-ignore
    expect(
      marksAt([egg!], 1, { wide: 0.3 })
        .map(({ glyph }) => glyph)
        .join(''),
    ).toBe('(0)');
    expect(marksAt([egg!], 1, { wide: 1.2 })).toEqual([]);

    // However often she is clicked, there is one, and she keeps to her yard.
    for (let now = 1; now < 19; now += 0.7) {
      expect(press(henAt(now), now)!.laid).toBeUndefined();
      expect(Math.hypot(...metersOf(henAt(now + 0.6)))).toBeLessThan(BROOD.roam + LAYS.hop);
      expect(eggs(now + 0.6)).toHaveLength(1);
    }
    expect(eggs(LAYS.after + LAYS.lies + 0.1)).toEqual([]);
    expect(press(henAt(21), 21)!.laid).toBe(true);
    expect(eggs(22)).toHaveLength(1);
    chickens.clear();
    expect(eggs(22)).toEqual([]);

    // Each time a feather or two of her own come down, and lie there before they are gone.
    const feathers = touches.filter(({ layer }) => layer === 'over');
    expect(feathers.length).toBeGreaterThan(20);
    for (const one of feathers.slice(0, 5)) {
      const marks = (age: number) => marksAt([one], age, { wide: 0.3 });
      expect([1, 2]).toContain(marks(0.5).length);
      expect(marks(0.5).every(({ glyph }) => '~/\\'.includes(glyph))).toBe(true);
      expect(marks(LAYS.feathers.falls[1] + 0.1).every(({ glyph }) => glyph === ',')).toBe(true);
      expect(new Set(marks(0.5).map(({ color }) => color))).toEqual(new Set([coatOf('hen', henAt(0).drawSeed)])); // prettier-ignore
    }
  });

  it('is answered by every other one within reach at most once, the nearest first', () => {
    const { look, press } = setUp(village([...MANY, [0, 300]]), {}, () => 0);
    const { answers } = press(roosterOf(look()), 0)!;
    const far = answers.map(({ lng, lat }) => Math.hypot(...to([lng, lat])));
    expect(answers).toHaveLength(CROWS.most[0]);
    expect(far).toEqual([...far].sort((a, b) => a - b));
    expect(far[0]).toBeCloseTo(60, 0);
    expect(new Set(answers.map(({ seed }) => seed)).size).toBe(answers.length);
    const after = answers.map((one) => one.after);
    expect(after).toEqual([...after].sort((a, b) => a - b));
    expect(after[0]).toBeGreaterThanOrEqual(CROWS.soon);
    expect(Math.max(...after)).toBeLessThan(6);
    // Those on the screen stretch as they are heard.
    const near = setUp(village([[0, 0], [30, 20]]), {}, () => 0); // prettier-ignore
    const [answer] = near.press(roosterOf(near.look()), 0)!.answers;
    const crowing = (now: number) =>
      near.look(now).filter(({ fowl }) => fowl!.does === 'crows').map(({ lng, lat }) => Math.abs(Math.round(to([lng, lat])[0] / 30))); // prettier-ignore
    expect(crowing(0.5)).toEqual([0]);
    expect(crowing(CROWS.seconds)).toEqual([1]);
    expect(answer!.after).toBeLessThan(CROWS.seconds);
    expect(crowing(answer!.after + CROWS.seconds)).toEqual([]);
  });

  it('never has more than five of them at it at once, however quickly it is repeated', () => {
    const { look, press } = setUp(village(MANY), {}, () => 0);
    const crows: number[] = [];
    let first = 0;
    for (const now of [0, 0.9, 1.8, 2.7]) {
      const { after, answers } = press(roosterOf(look(now)), now)!;
      if (now) crows.splice(crows.indexOf(first), 1);
      crows.push((first = now + after!), ...answers.map((one) => now + one.after));
    }
    expect(crows.length).toBeGreaterThanOrEqual(MANY.length);
    for (const from of crows) {
      const others = crows.filter((at) => at <= from && from < at + CROWS.sounds - 0.001);
      expect(others.length).toBeLessThanOrEqual(5);
    }
  });

  it('soon after the last is answered by more of them, and faster', () => {
    const answered = (clicks: readonly number[]) => {
      // Everyone but the nearest two is of two minds about it.
      let n = 0;
      const { look, press } = setUp(village(MANY), {}, () => (n++ % 5) / 5 + 0.1);
      let answers: number[] = [];
      for (const now of clicks) answers = press(roosterOf(look(now)), now)!.answers.map(({ after }) => after); // prettier-ignore
      return answers;
    };
    // After the first is over but for the count, so that all of them are free.
    const once = answered([0]);
    const again = answered([0, 5.9, 11.8]);
    expect(again.length).toBeGreaterThan(once.length);
    expect(again[0]!).toBeLessThan(once[0]!);
    expect(answered([0, 20])).toHaveLength(once.length);
  });

  it('wakes the dogs with the fourth in a row, and then they need a rest', () => {
    const { look, press, feel, touches } = setUp(village(MANY));
    const click = (now: number, minutes = 720) => press(roosterOf(look(now)), now, minutes)!;
    for (const now of [0, 1, 2]) click(now);
    expect(feel).not.toHaveBeenCalled();
    const last = click(3);
    expect(last.after).toBe(0);
    expect(last.woken).toBeUndefined();
    expect(feel.mock.calls.map(([, moods]) => moods)).toEqual([['bark']]);
    look(3.1);
    const shown = touches.length;
    // He only looks up, and clucks.
    const tired = click(6);
    expect(tired).toMatchObject({ who: 'rooster', answers: [] });
    expect(tired.after).toBeUndefined();
    expect(roosterOf(look(6.1)).fowl!.does).toBe('stands');
    expect(touches).toHaveLength(shown);
    const rested = 3 + Math.max(...last.answers.map(({ after }) => after), 0) + CROWS.rest;
    expect(click(rested + 0.1).after).toBe(0);
    expect(feel).toHaveBeenCalledOnce();
  });

  it.each([
    [20 * 60 + 59, false],
    [21 * 60, true],
    [3 * 60, true],
    [6 * 60, false],
  ])('at %i minutes past midnight wakes somebody: %s', (minutes, wakes) => {
    const { look, press, feel, touches } = setUp(village([[0, 0]]), { daylight: 0 });
    const clicks = [0, 1, 2, 3].map((now) => press(roosterOf(look(now)), now, minutes));
    const crow = clicks.at(-1)!;
    const moods = feel.mock.calls.map(([, all]) => all as string[]);
    const windows = touches.filter(({ bubble }) => bubble);
    if (!wakes) {
      expect(moods).toEqual([['bark']]);
      expect(windows).toEqual([]);
      expect(crow.woken).toBeUndefined();
      return;
    }
    expect(moods).toEqual([['bark'], ['angry', 'sleepy']]);
    // In the wall of their own house.
    expect(windows).toHaveLength(1);
    expect(to(windows[0]!.at)[1]).toBeCloseTo(-4, 1);
    expect(crow.woken).toEqual({
      mood: windows[0]!.bubble!.mood,
      comes: windows[0]!.bubble!.from,
    });
  });

  it('on one that is no longer there does nothing, and Life off forgets them all', () => {
    const { chickens, look, press } = setUp(village([[0, 0]]));
    const rooster = roosterOf(look());
    expect(press({ ...rooster, drawSeed: -3 }, 0)).toBeUndefined();
    press(rooster, 0);
    chickens.clear();
    expect(press(rooster, 0.5)).toBeUndefined();
    expect(roosterOf(look(1)).fowl!.does).not.toBe('crows');
  });
});
