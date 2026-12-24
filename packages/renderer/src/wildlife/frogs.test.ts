import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { stepWetness, type Wetness } from '../life/rain';
import { marksAt } from '../touch/testing';
import type { LiveTouch, Pen } from '../touch/touches';
import { drawLeaping, drawRing, RING } from './frog-look';
import { CALLS, FROGS, Frogs, SHY } from './frogs';
import { metersTo, placeAt, sceneOn, type Land } from './frog-testing';
import type { FrogCue, WildScene } from './scene';

const NIGHT = -20;
const field: Land = () => 'farmland';

/** Frogs on some land, as the weather goes; `run` lets so many seconds pass, a tenth at a time. */
function play(land: Land, more: Parameters<typeof sceneOn>[1] = {}) {
  const frogs = new Frogs();
  const scene = sceneOn(land, more);
  let weather: Wetness = { rain: 0, wet: 0 };
  let touches: readonly LiveTouch[] = [];
  const croaks = new Map<string, FrogCue>();
  const hops = new Map<string, FrogCue & { wet: boolean }>();
  const step = (dt: number, now: Partial<WildScene>, rain: number) => {
    scene.clock += dt;
    weather = stepWetness(weather, rain, dt);
    touches =
      frogs.update({ ...scene, rain: weather.rain, wet: weather.wet, ...now }).touches ?? [];
    for (const cue of frogs.chorus.calls) croaks.set(`${cue.id} ${cue.at}`, cue);
    for (const cue of frogs.chorus.hops) hops.set(`${cue.id} ${cue.at}`, cue);
  };
  return {
    frogs,
    scene,
    croaks,
    hops,
    run(seconds: number, now: Partial<WildScene> = {}, rain = 0) {
      for (let i = 0; i < seconds * 10; i++) step(0.1, now, rain);
      return frogs.chorus;
    },
    step: (dt: number, now: Partial<WildScene> = {}) => step(dt, now, 0),
    /** What is drawn of one of them. */
    marks: (which: number, pen: { wide: number; tall: number } = scene) =>
      marksAt(
        touches.filter(({ id }) => id === which),
        0,
        { wide: pen.wide, tall: pen.tall },
      ),
  };
}
/** The same once it has rained for half a minute, and it has been over for so long. */
function afterRain(land: Land, since = 40, more: Parameters<typeof sceneOn>[1] = {}) {
  const game = play(land, more);
  game.run(30, {}, 1);
  game.run(since);
  return game;
}
/** Where the one is that called last. */
function caller({ croaks }: ReturnType<typeof play>) {
  const cue = [...croaks.values()].at(-1)!;
  return { id: cue.id, at: metersTo([cue.lng, cue.lat]) };
}

it('leaves a dry map alone by day, but for hardly any in the fields at night', () => {
  const day = play(field, { size: [280, 158], wide: 1 });
  expect(day.run(20).count).toBe(0);
  expect(day.croaks.size).toBe(0);
  const counts = [0, 1, 2, 3].map(
    (i) =>
    play(field, { size: [280, 158], wide: 1, middle: [300 * i, 0], sunAltitude: NIGHT }).run(5).count, // prettier-ignore
  );
  expect(Math.max(...counts)).toBeLessThanOrEqual(3);
  expect(Math.max(...counts)).toBeGreaterThan(0);
  // Puddles have none left once they are dry.
  expect(play(() => 'paving', { sunAltitude: NIGHT }).run(5).count).toBe(0);
});

it('brings them out as the rain eases, and lets them go one by one as the ground dries', () => {
  const most: number[] = [];
  for (const sunAltitude of [40, NIGHT]) {
    const game = play(field, { size: [280, 158], wide: 1, middle: [600, 0], sunAltitude });
    game.run(40, {}, 1);
    const [poured, few] = [game.croaks.size, game.frogs.chorus.count];
    most.push(game.run(60).count);
    const eased = game.croaks.size - poured;
    expect(few).toBeLessThan(most.at(-1)!);
    expect(eased).toBeGreaterThan(3 * poured);
    const counts = Array.from({ length: 18 }, () => game.run(10).count);
    // Never all of them at once.
    counts.reduce((before, count) => {
      expect(before - count).toBeLessThanOrEqual(3);
      return count;
    }, most.at(-1)!);
    // They outstay the puddles, and by night the day's.
    const left = game.run(sunAltitude > 0 ? 20 : 130).count;
    expect(counts[8]).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(sunAltitude > 0 ? 0 : 2);
  }
  expect(most[0]).toBeGreaterThanOrEqual(3);
  expect(most[1]).toBeGreaterThan(most[0]!);
});

it('calls in bouts of a few croaks, each frog at its own pace and in its own time', () => {
  const game = afterRain(field, 60, { sunAltitude: NIGHT });
  const byFrog = new Map<number, FrogCue[]>();
  for (const cue of game.croaks.values()) byFrog.set(cue.id, [...(byFrog.get(cue.id) ?? []), cue]);
  expect(byFrog.size).toBeGreaterThan(2);
  const paces: number[] = [];
  for (const cues of byFrog.values()) {
    let bout = 1;
    for (let i = 1; i < cues.length; i++) {
      const gap = cues[i]!.at - cues[i - 1]!.at;
      expect(gap).toBeGreaterThan(CALLS.pace[0] * 0.9);
      if (gap > 1) {
        expect(bout).toBeGreaterThanOrEqual(CALLS.bout[0]);
        expect(bout).toBeLessThanOrEqual(CALLS.bout[1]);
        expect(gap).toBeGreaterThan(2);
        bout = 1;
      } else {
        if (bout === 1) paces.push(gap);
        bout++;
      }
    }
  }
  expect(Math.max(...paces) - Math.min(...paces)).toBeGreaterThan(0.1);
});

it('tells of a croak for a second, and of the same one alike each time', () => {
  const game = afterRain(field);
  let seen: FrogCue | undefined;
  while (!seen) {
    game.step(0.05);
    seen = game.frogs.chorus.calls.at(-1);
  }
  game.step(0.8);
  expect(game.frogs.chorus.calls).toContainEqual(seen);
  game.step(0.3);
  expect(game.frogs.chorus.calls).not.toContainEqual(seen);
});

it('goes quiet round the cursor, there alone, and finds its voice again', () => {
  const game = afterRain(field, 40, { sunAltitude: NIGHT });
  const { id, at } = caller(game);
  const mine = () => [...game.croaks.values()].filter((cue) => cue.id === id).length;
  /** The cursor, some m from it and never still. */
  const near = (seconds: number) => {
    for (let i = 0; i < seconds; i++) game.run(1, { cursor: placeAt(at[0] + 5 + (i % 2), at[1]) });
  };
  game.step(0, { cursor: placeAt(at[0] + 5, at[1]) });
  const [before, all] = [mine(), game.croaks.size];
  near(15);
  expect(mine()).toBe(before);
  expect(game.croaks.size).toBeGreaterThan(all);
  expect(game.frogs.chorus.hush).toBeGreaterThan(0);
  expect(game.frogs.chorus.hush).toBeLessThan(1);
  // It only sits still.
  expect(game.hops.size).toBe(0);
  game.run(SHY.hushed[0] - 0.2);
  expect(mine()).toBe(before);
  game.run(SHY.hushed[1]);
  expect(mine()).toBeGreaterThan(before);
  // One that lies still is no longer minded after a while.
  const still = { cursor: placeAt(at[0] + 4, at[1]) };
  game.run(1, still);
  const quiet = mine();
  game.run(SHY.still, still);
  expect(mine()).toBe(quiet);
  game.run(SHY.hushed[1] + 1, still);
  expect(mine()).toBeGreaterThan(quiet);
});

/** A round pond with grass about it. */
const pond: Land = (x, y) => (Math.hypot(x, y) < 30 ? 'water_area' : 'grass');

it('leaps into the water from a cursor that comes too close, and is back there later', () => {
  const game = afterRain(pond, 40, { size: [100, 80], sunAltitude: NIGHT });
  const { id, at } = caller(game);
  const away = Math.hypot(...at);
  // From the land.
  const cursor = placeAt((at[0] * (away + 1)) / away, (at[1] * (away + 1)) / away);
  expect(game.marks(id).map(({ glyph }) => glyph)).toContain('&');
  while (![...game.hops.values()].some((hop) => hop.wet)) game.run(0.1, { cursor });
  const hops = [...game.hops.values()].filter((hop) => hop.id === id);
  expect(hops.length).toBeLessThanOrEqual(3);
  const last = hops.at(-1)!;
  expect(Math.hypot(...metersTo([last.lng, last.lat]))).toBeLessThan(30);
  // A ring opens where it went in, and that is all there is of it.
  game.run(0.4, { cursor });
  const left = game.marks(id).map(({ glyph }) => glyph);
  expect(left).toContain('(');
  expect(left).not.toContain('&');
  const calls = () => [...game.croaks.values()].filter((cue) => cue.id === id);
  const before = calls().length;
  game.run(FROGS.away[0] - 2);
  expect(game.marks(id)).toEqual([]);
  game.run(FROGS.away[1] - FROGS.away[0] + 25);
  expect(calls().length).toBeGreaterThan(before);
  const { lng, lat } = calls().at(-1)!;
  expect(metersTo([lng, lat])).toEqual(at);
});

it('leaps along the ground as seen from above, and drops fly off all round where it goes in', () => {
  const look = { face: 0, green: 0, out: 1, blinks: false, croaked: Infinity } as const;
  const marks: { glyph: string; across: number; down: number }[] = [];
  const pen: Pen = {
    ...{ age: 0, wide: 0.5, tall: 1, night: 0, bird: () => {}, art: () => {} },
    mark: (glyph, across, down) => marks.push({ glyph, across, down }),
  };
  drawLeaping(pen, [0, 2], look);
  expect(new Set(marks.map(({ down }) => down))).toEqual(new Set([2]));
  marks.length = 0;
  drawRing(pen, [0, 0], RING.splash / 2, RING.water);
  const drops = marks.slice(-4).map(({ across, down }) => [Math.sign(across), Math.sign(down)]);
  expect(new Set(drops.map(String))).toEqual(new Set(['-1,-1', '-1,1', '1,-1', '1,1']));
});

it('leaps from a click beside it, and from under the feet of whoever comes along', () => {
  const click = afterRain(field);
  const first = caller(click);
  click.frogs.poke(placeAt(first.at[0] + 2, first.at[1]));
  click.run(1.5);
  expect([...click.hops.values()].some(({ id }) => id === first.id)).toBe(true);
  // A moment later the rest call as before.
  const game = afterRain(field);
  const { id, at } = caller(game);
  const [lng, lat] = placeAt(at[0] + 0.5, at[1]);
  const passer: VisibleAgent = { kind: 'person', lng, lat, flap: 0 };
  game.run(1.5, { agents: [{ ...passer, kind: 'bird' }] });
  expect(game.hops.size).toBe(0);
  game.run(1.5, { agents: [passer] });
  expect([...game.hops.values()].map((hop) => hop.id)).toContain(id);
  // Nobody minds a frog that hears feet: only the cursor hushes.
  expect(game.frogs.chorus.hush).toBe(0);
});

it('stands still with the clock, and makes up for no croak after a long pause', () => {
  const game = afterRain(field, 40, { sunAltitude: NIGHT });
  const ids = [...new Set([...game.croaks.values()].map(({ id }) => id))];
  const drawn = () => ids.map((id) => game.marks(id));
  const [still, croaks] = [drawn(), game.croaks.size];
  game.step(0);
  expect(drawn()).toEqual(still);
  game.step(20);
  expect(game.croaks.size).toBe(croaks);
  game.run(15);
  expect(game.croaks.size).toBeGreaterThan(croaks);
});

it('waits for the map to be read, and is gone from afar and back while the ground is damp', () => {
  const game = play(field);
  game.run(30, { read: undefined }, 1);
  expect(game.run(20, { read: undefined }).count).toBe(0);
  expect(game.run(10).count).toBeGreaterThan(0);
  expect(game.run(2, { wide: FROGS.wide * 1.5 }).count).toBe(0);
  expect(game.run(10).count).toBeGreaterThan(0);
  // Life was off for a moment.
  game.frogs.clear();
  expect(game.frogs.chorus.count).toBe(0);
  expect(game.run(10).count).toBeGreaterThan(0);
});

it('is a small squat thing with two eyes at any size, and never an `o`', () => {
  const game = afterRain(field, 40, { sunAltitude: NIGHT });
  const shapes = new Map<number, Set<string>>();
  for (let i = 0; i < 120; i++) {
    game.step(0.1);
    const ids = new Set([...game.croaks.values()].map(({ id }) => id));
    for (const wide of [0.29, 0.52, 1.02])
      for (const id of ids) {
        const marks = game.marks(id, { wide, tall: wide * 1.65 });
        const own = marks.filter(({ glyph }) => !' ()'.includes(glyph));
        if (!own.length) continue;
        expect(marks.some(({ glyph }) => /[oO0]/.test(glyph))).toBe(false);
        const columns = own.map(({ across }) => across);
        const size = Math.max(...columns) - Math.min(...columns) + 1;
        expect(size).toBeGreaterThanOrEqual(2);
        expect(size).toBeLessThanOrEqual(4);
        const seen = shapes.get(wide) ?? new Set();
        shapes.set(wide, seen.add(marks.map(({ glyph }) => glyph).join('')));
      }
  }
  // Sitting or calling, with its throat and with one arc or two.
  for (const seen of shapes.values()) expect(seen.size).toBeGreaterThan(2);
});

it('has those who sat out in the rain call soon after it', () => {
  let most = 0;
  for (const minutes of [1.5, 2, 2.5]) {
    const game = play(field, { size: [280, 158], wide: 1, middle: [600, 0], sunAltitude: NIGHT });
    game.run(60 * minutes, {}, 1);
    const bold = new Set([...game.croaks.values()].map(({ id }) => id));
    const over = game.scene.clock;
    game.croaks.clear();
    game.run(60);
    for (const one of bold) {
      const calls = [...game.croaks.values()].filter(({ id }) => id === one).map(({ at }) => at);
      most = Math.max(most, Math.min(...calls) - over);
    }
  }
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThan(20);
});
