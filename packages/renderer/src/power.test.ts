import { localMetricProjection } from '@atlas/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { project } from './camera';
import type { StreetFixture } from './life/fixtures';
import { LifeLine } from './life/geometry';
import { AREA } from './power/area';
import { LampState, type LightGrid, type VisibleLamp } from './life/lights';
import { CLICKED_MOST, Power, type LampFixture } from './power';
import type { Generator } from './power/generators';
import { BLINK_MS } from './power/lamps';
import { ARC_LIGHT, markOf } from './power/mark';
import { orderAt, OUTAGE } from './power/outage';
import { gridOf, place } from './power/testing/streets';

const { from } = localMetricProjection([123, 13]);
/** So many meters to the east. */
const at = (east: number) => from([east, 0]);
const post = (east: number, state: LampState = LampState.working): LampFixture => ({
  kind: 'streetlight',
  base: at(east),
  tip: at(east),
  forward: at(east),
  right: at(east),
  roadCenter: from([east, 4]),
  state,
  seed: 0,
});
const light = (east: number, more: Partial<VisibleLamp> = {}): VisibleLamp => {
  const [lng, lat] = at(east);
  return {
    lng,
    lat,
    center: at(east),
    pool: at(east),
    east: [0, 0],
    north: [0, 0],
    state: LampState.working,
    seed: 0,
    ...more,
  };
};
const signal = (east: number, seed: number) =>
  ({
    ...post(east),
    kind: 'signal',
    seed,
    group: 'a',
    midBlock: false,
  }) as unknown as StreetFixture;
const start = 10_000;

let power: Power;
beforeEach(() => {
  power = new Power();
});
const burns = (east: number, more?: Partial<VisibleLamp>) => power.lit([light(east, more)]).length;
/** Whether the light burns at each moment, and how many new pictures there were on the way. */
const watch = (east: number, from: number, to: number, step = 10) => {
  const burned: boolean[] = [];
  const { version } = power;
  for (let now = from; now <= to; now += step) {
    power.tick(now, false);
    burned.push(burns(east) > 0);
  }
  return { burned, pictures: power.version - version };
};

describe('blocks that are clicked', () => {
  /** Streets round blocks of 120 m by 80 m. */
  const town = [gridOf(LifeLine.roadMinor, 120, 80)];
  const click = (east: number, now = start, still = false) => power.darken(at(east), town, now, still); // prettier-ignore
  const SECOND = 1000;

  it('go dark one by one, and stay so until they are clicked again', () => {
    expect(click(0)!.back).toBeUndefined();
    expect(click(240, start + SECOND)!.id).toBe(2);
    power.tick(start + 5 * SECOND, false);
    expect([0, 120, 240].map((east) => burns(east))).toEqual([0, 1, 0]);
    expect([0, 120, 240].map((east) => power.darkAt(at(east)))).toEqual([true, false, true]);
    // Far longer than a brownout that ends by itself.
    for (let now = start; now < start + 600 * SECOND; now += SECOND) expect(power.tick(now, false)).toBeUndefined(); // prettier-ignore
    expect(burns(0)).toBe(0);
    const later = start + 601 * SECOND;
    expect(click(10, later)).toMatchObject({ id: 1, back: later });
    power.tick(later + 6 * SECOND, false);
    expect([burns(0), burns(240)]).toEqual([1, 0]);
    expect([power.veiled, power.outages.length]).toEqual([true, 2]);
    power.tick(later + 20 * SECOND, false);
    expect(power.outages.map(({ id }) => id)).toEqual([2]);
  });

  it('have their light back only a second after lightning, and no lightning until a second after that', () => {
    click(0);
    power.flashed = start + 5 * SECOND - 200;
    const { back } = click(0, start + 5 * SECOND)!;
    expect(back).toBe(start + 6 * SECOND - 200);
    power.tick(start + 5 * SECOND + 500, false);
    expect(power.darkAt(at(0))).toBe(true);
    let last = 0;
    for (let now = back!; now < start + 20 * SECOND; now += 50) {
      power.tick(now, false);
      if (power.lit([light(-50), light(0), light(50)]).length < 3) last = now;
    }
    expect(last).toBeGreaterThan(back!);
    expect(power.calm).toBeGreaterThan(last + SECOND);
  });

  it('stay dark beside one that a light of the season trips, which a click on any of its lights ends', () => {
    click(0);
    power.trip(at(240), town, start, false);
    power.tick(start + SECOND, false);
    expect([0, 120, 240].map((east) => power.darkAt(at(east)))).toEqual([true, false, true]);
    expect(power.whole).toBe(false);
    // It has only just gone, and where there is light there is none to bring back.
    expect(power.wake(at(240), start + SECOND, false)).toBe(false);
    expect(power.wake(at(120), start + 2 * SECOND, false)).toBe(false);
    expect(power.wake(at(240), start + 2 * SECOND, false)).toBe(true);
    expect(power.revived).toBe(power.outage);
    power.tick(start + 9 * SECOND, false);
    expect([0, 240].map((east) => power.darkAt(at(east)))).toEqual([true, false]);
  });

  it('never have a light flash, however fast somebody clicks', () => {
    let bright = 0;
    let on = true;
    for (let now = start; now < start + 10 * SECOND; now += 50) {
      click(0, now);
      power.tick(now, false);
      const lit = !power.darkAt(at(0));
      bright += +(lit && !on);
      on = lit;
    }
    expect(bright).toBeLessThanOrEqual(4);
  });

  it('are so many at most: with another the first of them has light again', () => {
    for (let i = 0; i <= CLICKED_MOST; i++) click(120 * i, start + i, true);
    power.tick(start + SECOND, true);
    expect(burns(0)).toBe(1);
    for (let i = 1; i <= CLICKED_MOST; i++) expect(burns(120 * i)).toBe(0);
  });

  it('all have light again once the visitor is done, but for one that a storm keeps dark', () => {
    expect(power.release(start, false)).toBe(false);
    power.cut(post(0), town, start, true, { at: at(0) });
    click(1200, start, true);
    expect(power.release(start + SECOND, true)).toBe(true);
    power.tick(start + 2 * SECOND, true);
    expect([burns(0), burns(1200)]).toEqual([0, 1]);
  });

  it('that overlap have their light back together, at one click', () => {
    // A line comes down, and then someone clicks what is dark for that.
    power.cut(post(0), town, start, true);
    // Another tile's streets are not there yet, so this one is no block but a round.
    power.darken(at(100), [], start, true);
    const both = Array.from({ length: 40 }, (_, i) => at(5 * i)).find((one) => power.outages.every(({ block }) => orderAt(block, one) > 0)); // prettier-ignore
    expect(both).toBeDefined();
    expect(power.darken(both!, town, start + 2 * SECOND, true)).toBeDefined();
    expect(power.darkAt(both!, start + 2 * SECOND)).toBe(false);
  });

  it('dim by day, and nothing that a storm has done to the others with them', () => {
    const marked = (east: number) => {
      const [x, y] = project(...at(east), 0);
      const texels = new Uint8Array(4);
      power.mark(texels, { cols: 1, rows: 1, world: [1e6, 1e6, x * 1e6, y * 1e6] } as unknown as LightGrid); // prettier-ignore
      return texels[2]! > 0;
    };
    power.cut(post(0), town, start, true, { at: at(0) });
    power.dawn(1);
    power.tick(start + SECOND, true);
    expect(marked(0)).toBe(true);
    click(1200, start + SECOND, true);
    power.tick(start + 2 * SECOND, true);
    expect([marked(0), marked(1200)]).toEqual([false, true]);
  });

  it('leave a streetlight its fuse, and stay dark beside that', () => {
    click(0, start, true);
    const lamp = post(240);
    const did = Array.from({ length: 5 }, (_, i) => power.press(lamp, start + 200 * i, true));
    expect(did).toEqual(['off', 'on', 'off', 'on', 'cut']);
    power.cut(lamp, town, start + SECOND, true);
    power.tick(start + SECOND, true);
    expect([0, 120, 240].map((east) => burns(east))).toEqual([0, 1, 0]);
    expect(power.outage!.id).toBe(2);
    // That one ends by itself.
    power.tick(start + SECOND + 500, true);
    for (let now = start + 2 * SECOND; now < start + 60 * SECOND; now += SECOND) power.tick(now, true); // prettier-ignore
    expect([0, 240].map((east) => burns(east))).toEqual([0, 1]);
  });

  it('have their light at a click on one of their lamps too', () => {
    click(0, start, true);
    expect(power.press(post(0), start + 500, false)).toBeUndefined();
    expect(power.press(post(0), start + 2 * SECOND, true)).toBe('back');
    expect(power.revived!.id).toBe(1);
    expect(burns(0)).toBe(1);
  });

  it('are still dark at another hour, but not in another year', () => {
    click(0, start, true);
    power.end(true);
    expect(burns(0)).toBe(0);
    power.end();
    expect([burns(0), power.busy]).toEqual([1, false]);
  });
});

describe('a switched streetlight', () => {
  it('goes dark with its head and its copy in the next tile, and no other does', () => {
    const lamps = [light(0), light(1), light(12)],
      posts = [post(0), post(1), post(12)];
    expect(power.lit(lamps)).toBe(lamps);
    expect(power.fixtures(posts)).toBe(posts);
    expect(power.press(post(0), start, false)).toBe('off');
    expect(power.lit(lamps)).toEqual([light(12)]);
    // Not even the light of one that was coming on.
    const rising = { ...post(0), rising: { pool: 0.5, tint: 1 } } as StreetFixture;
    expect(power.fixtures([rising])).toMatchObject([{ out: true, rising: undefined }]);
    expect(power.fixtures(posts).map((fixture) => 'out' in fixture)).toEqual([true, true, false]);
    expect(power.press(post(1), start + 2000, false)).toBe('on');
    expect(power.lit(lamps)).toHaveLength(3);
    expect(power.busy).toBe(true);
  });

  it('keeps its color through off and on, but not the flicker of a broken one', () => {
    const lamps = [{ ...light(0), seed: 21 }];
    power.press(post(0), start, false);
    power.press(post(0), start + 1000, false);
    power.tick(start + 60_000, false);
    expect(power.lit(lamps)[0]!.seed).toBe(21);
    expect(power.lit([{ ...lamps[0]!, state: LampState.flicker }])[0]).toMatchObject({
      state: LampState.working,
      seed: 5,
    });
  });

  it('is dark for whoever flies to it once it is off, by day, and if it is broken', () => {
    const flickers = post(24, LampState.flicker);
    const burning = (lamps: readonly StreetFixture[], daylight: number) =>
      lamps.map((lamp) => power.burning(lamp as LampFixture, daylight));
    const posts = [post(0), post(12), flickers, post(36, LampState.dead)];
    expect(burning(posts, 1)).toEqual([false, false, false, false]);
    // One whose turn has not come yet (power/wave.ts) is `out`.
    const waits = posts.map((fixture, i) =>
      i === 1 ? { ...fixture, out: true as const } : fixture,
    );
    expect(burning(waits, 0.6)).toEqual([true, false, true, false]);
    expect(burning(posts, 0)).toEqual([true, true, true, false]);
    power.press(post(0), start, false);
    expect(burning(power.fixtures(posts), 0)).toEqual([false, true, true, false]);
  });

  it('blinks as it comes on, with a new picture for each change, and then nothing goes on', () => {
    power.press(post(0), start, false);
    expect(power.busy).toBe(false);
    power.press(post(0), start + 1000, false);
    const { burned, pictures } = watch(0, start + 1000, start + 1000 + BLINK_MS);
    expect(burned[0] && burned.at(-1)).toBe(true);
    expect(burned.filter((on, i) => i && on !== burned[i - 1])).toHaveLength(6);
    expect(pictures).toBe(6);
    expect(power.busy).toBe(false);
    // One that hummed and faltered has been put right by it.
    expect(power.lit([light(0, { state: LampState.flicker })])).toEqual([light(0)]);
  });

  it('stays as it was left until the day', () => {
    power.press(post(0), start, false);
    power.dawn(0.6);
    expect(burns(0)).toBe(0);
    power.dawn(0.8);
    expect(burns(0)).toBe(1);
    const { version } = power;
    power.dawn(0.9);
    expect(power.version).toBe(version);
  });

  it('counts quick clicks by their own clock, and has the lamp light up once in a second meanwhile', () => {
    const rises: number[] = [];
    const clicks = [0, 150, 300, 450];
    for (let now = start, was = true; now < start + 6000; now += 10) {
      if (start + clicks[0]! <= now) power.press(post(0), now, false, clicks.shift());
      power.tick(now, false);
      const on = burns(0) > 0;
      if (on && !was) rises.push(now - start);
      was = on;
    }
    // It blinks thrice as it comes on, and then waits.
    const again = rises.filter((ms) => ms > 450);
    expect(again[0]! - rises[0]!).toBeGreaterThanOrEqual(1000);
    expect(burns(0)).toBe(1);
    // The fifth is handled late, but was made in time.
    expect(power.press(post(0), start + 9000, false, 4900)).toBe('cut');
  });

  it('blows the fuse of its block at the fifth click in five seconds, not at slower ones', () => {
    const press = (every: number) =>
      [0, 1, 2, 3, 4].map((i) => power.press(post(0), start + i * every, false));
    expect(press(1300)).toEqual(['off', 'on', 'off', 'on', 'off']);
    power = new Power();
    expect(press(1000)).toEqual(['off', 'on', 'off', 'on', 'cut']);
    // It is the block that is without power now, and with it the lamp comes back.
    power.cut(post(0), [], start + 4000, false);
    // Not at once: whoever clicked so quickly has not seen it yet.
    for (const later of [180, 360, 1400])
      expect(power.press(post(0), start + 4000 + later, false)).toBeUndefined();
    power.tick(start + 5500, false);
    expect(burns(0)).toBe(0);
    expect(power.press(post(0), start + 6000, false)).toBe('back');
    power.tick(start + 6100 + BLINK_MS, false);
    expect(burns(0)).toBe(1);
  });
});

describe('a brownout', () => {
  const cut = (still = false) => power.cut(post(0), [], start, still);

  it('takes every light on the mains in the block as the dark runs over it', () => {
    cut();
    power.tick(start + OUTAGE.darkMs / 4, false);
    expect([burns(0), burns(80), burns(150)]).toEqual([0, 1, 1]);
    power.tick(start + OUTAGE.darkMs, false);
    expect([burns(0), burns(80), burns(150)]).toEqual([0, 0, 1]);
    for (const state of [LampState.shop, LampState.flood, LampState.flicker])
      expect(burns(40, { state })).toBe(0);
    expect(burns(40, { state: LampState.flood, own: true })).toBe(1);
    expect(burns(40, { state: LampState.candle })).toBe(1);
  });

  it('darkens what hangs over the streets, and lays nothing out again while no more goes dark', () => {
    const tree = { kind: 'season-installation', record: { kind: 'christmas-tree', at: at(20) } };
    const string = {
      kind: 'season-installation',
      record: { kind: 'light-string', from: at(130), to: at(170) },
    };
    const parol = { kind: 'season-lantern', lamp: post(30) };
    const hardware = [post(0), tree, string, parol] as unknown as StreetFixture[];
    cut();
    power.tick(start + OUTAGE.darkMs, false);
    const out = power.fixtures(hardware);
    expect(out.map((fixture) => 'out' in fixture)).toEqual([true, true, false, true]);
    // Candles are lit meanwhile: another picture, but not of the hardware.
    const { version } = power;
    power.tick(start + 6000, false);
    expect(power.version).toBeGreaterThan(version);
    expect(power.fixtures(hardware)).toBe(out);
  });

  it('is over after 40 s, and the light comes back from where it began', () => {
    cut();
    let told: number[] = [];
    for (let now = start; now < start + 42_000; now += 50)
      if (power.tick(now, false)) told = [...told, now - start];
    expect(told).toEqual([40_000]);
    // With no house about, 60 m at 45 m/s take 1.3 s, and each lamp stays on once the light gets there.
    expect([burns(0), burns(85)]).toEqual([1, 0]);
    const { burned } = watch(60, start + 41_000, start + 44_000);
    expect(burned.filter((on, i) => i && on !== burned[i - 1]).length).toBe(1);
    expect(burned.at(-1) && burns(85)).toBeTruthy();
    // Whoever has a candle still puts it out, and then there is nothing left of it.
    expect(power.busy).toBe(true);
    power.tick(start + 48_000, false);
    expect([power.busy, power.outage]).toEqual([false, undefined]);
  });

  it('lights the rest of the block when nobody was there to see the light come back', () => {
    cut();
    power.press(post(0), start + 5000, false);
    power.tick(start + 6000, false);
    expect([burns(0), burns(80)]).toEqual([1, 0]);
    const { version } = power;
    power.tick(start + 15_000, false);
    expect([burns(80), power.busy]).toEqual([1, false]);
    expect(power.version).toBeGreaterThan(version);
  });

  it('draws nothing new while the block just lies in the dark', () => {
    cut();
    expect(watch(0, start, start + 10_000).pictures).toBeGreaterThan(10);
    expect(watch(0, start + 10_000, start + 39_000, 100).pictures).toBe(0);
  });

  it('ends at a click on one of its dark lamps, and there is another only when all is lit', () => {
    cut();
    power.tick(start + 5000, false);
    expect([power.mayCut(post(0)), power.mayCut(post(150))]).toEqual([false, false]);
    expect(power.press(post(150), start + 5000, false)).toBe('off');
    expect(power.press(post(80), start + 5000, false)).toBe('back');
    // On its way there already.
    expect(power.press(post(80), start + 5100, false)).toBeUndefined();
    power.tick(start + 6000, false);
    expect(power.mayCut(post(0))).toBe(false);
    power.tick(start + 9000, false);
    expect(power.mayCut(post(0))).toBe(true);
    // One that is off has no power to take.
    expect(power.mayCut(post(150))).toBe(false);
  });

  it('is gone at once and without a word when the hour is another, or nobody was there', () => {
    cut();
    power.end();
    expect([burns(0), power.busy]).toEqual([1, false]);
    cut();
    power.tick(start + 100, false);
    expect(power.tick(start + 60_000, false)).toBeUndefined();
    expect([burns(0), power.busy]).toEqual([1, false]);
  });

  it('goes on by day, and darkens nothing in the sun', () => {
    const [x, y] = project(...at(0), 0);
    const marked = () => {
      const texels = new Uint8Array(4);
      const world = [1e6, 1e6, x * 1e6, y * 1e6] as const;
      power.mark(texels, { cols: 1, rows: 1, world } as unknown as LightGrid);
      return texels[2]! > 0;
    };
    cut();
    power.tick(start + 1000, false);
    expect(marked()).toBe(true);
    const { version } = power;
    power.dawn(0.9);
    power.dawn(1);
    expect([marked(), power.busy, power.version - version]).toEqual([false, true, 1]);
    power.dawn(0.5);
    expect(marked()).toBe(true);
    // What a storm leaves in the dark is dark by day as well.
    power.cut(post(0), [], start + 2000, false, { at: at(6) });
    power.tick(start + 5000, false);
    power.dawn(1);
    expect(marked()).toBe(true);
  });

  it('has only its two pictures where nothing moves', () => {
    cut(true);
    expect([burns(0), burns(85)]).toEqual([0, 0]);
    expect(watch(0, start, start + 39_900, 100).pictures).toBe(0);
    expect(power.tick(start + 40_000, true)).toBe(power.outage);
    expect([burns(0), burns(85)]).toEqual([1, 1]);
    power.press(post(150), start + 40_000, true);
    power.press(post(150), start + 41_000, true);
    expect(watch(150, start + 41_000, start + 42_000)).toMatchObject({ pictures: 0 });
    expect(burns(150)).toBe(1);
  });

  it('is loud where people are about, on foot and near', () => {
    cut();
    const [lng, lat] = at(50);
    const person = { kind: 'person', lng, lat, flap: 0 } as const;
    const far = at(70);
    expect(power.crowd([person], power.outage!)).toBe(true);
    expect(power.crowd([{ ...person, lng: far[0], lat: far[1] }], power.outage!)).toBe(false);
    expect(power.crowd([{ ...person, kind: 'dog' }], power.outage!)).toBe(false);
  });
});

describe('the traffic lights at the corners of a block', () => {
  /** A street to the west and one to the north, whose corner has the block south and east of it. */
  const town = [gridOf(LifeLine.roadMid, 90, 90)];
  const spot = (east: number, south: number) => place([east - 45, south - 86]);
  const head = (east: number, south: number, seed = 1, midBlock = false) =>
    ({ kind: 'signal', base: spot(east, south), seed, group: 'a', midBlock }) as unknown as StreetFixture; // prettier-ignore
  /** Eight meters from the middle of its junction each way, on the corners of the blocks round it. */
  const corners = (east: number, south: number, seed = 1) =>
    [[8, 8], [-8, 8], [8, -8], [-8, -8]].map(([x, y]) => head(east + x!, south + y!, seed)); // prettier-ignore
  const crossing = corners(0, 0);
  const light = { seed: 1, midBlock: false };
  const beside = (east: number, south: number, street: readonly [number, number]) => ({
    base: spot(east, south),
    roadCenter: spot(...street),
  });
  /** A lamp on the street along the north of the block, 40 m from the crossing. */
  const cut = (now = start, still = false) => power.cut(beside(40, 5, [40, 0]), town, now, still);
  const dark = (fixtures: readonly StreetFixture[] = crossing) =>
    power.unlit(fixtures)?.length ?? 0;
  /** Every step of the way, and how long it was dark. */
  const lasts = (step: (now: number) => boolean) => {
    for (let now = start; now <= start + 400_000; now += 50) if (step(now)) return now - start;
    return undefined;
  };

  it('are out at every corner, though only one stands in the dark', () => {
    cut();
    expect(dark()).toBe(0);
    power.tick(start + OUTAGE.darkMs, false);
    expect(power.unlit(crossing)).toEqual([light]);
    // One with none of its lights on the block, as where one-way streets meet; and the next one but one.
    expect(dark([head(-8, -8), head(8, -8)])).toBe(1);
    expect(dark(corners(180, 0, 2))).toBe(1);
    expect(dark(corners(0, 0, 3).slice(1))).toBe(2);
    // Across the street from the middle of the block, where people have a light of their own.
    expect(dark([head(45, -6, 4, true), head(45, 6, 4, true)])).toBe(3);
  });

  it('stay out until the end, wherever the view goes, and then come back once', () => {
    cut();
    power.tick(start + 1000, false);
    expect(dark()).toBe(1);
    const others = corners(500, 500, 9);
    const seen = new Set<number>();
    let turns = 0;
    let last = 1;
    for (let now = start + 1000; now <= start + 125_000; now += 250) {
      power.tick(now, false);
      // In view, somewhere else, or from so far out that there is nothing.
      const count = dark([crossing, others, []][(now / 250) % 3]);
      seen.add(count);
      turns += +(count !== last);
      last = count;
    }
    expect([[...seen], turns, last]).toEqual([[1, 0], 1, 0]);
    expect(power.unlit(crossing)).toBeUndefined();
  });

  it('keep the power away for as long as it takes to get through there by hand', () => {
    cut();
    const lit = lasts((now) => {
      dark();
      return !!power.tick(now, false);
    });
    expect(lit).toBeGreaterThanOrEqual(100_000);
    expect(lit).toBeLessThanOrEqual(120_000);
    // On a map at rest nothing jams.
    power = new Power();
    cut(start, true);
    expect(lasts((now) => (dark(), !!power.tick(now, true)))).toBe(40_000);
    // Nor where no light is, though one may come into view with its tile.
    power = new Power();
    cut();
    expect(lasts((now) => (dark(now > start + 30_000 ? crossing : []), !!power.tick(now, false)))).toBe(lit); // prettier-ignore
  });

  it('go by the clock of whoever drives there', () => {
    cut();
    // Held still for a minute, and half as fast afterwards.
    const lived = (now: number) => Math.max(0, now - start - 60_000) / 2;
    const lit = lasts((now) => (dark(), !!power.tick(now, false, lived(now))));
    expect(lit! - 60_000).toBeCloseTo(2 * 110_000, -3);
  });

  it('have their power back at a click on one of them, once it has been away for a moment', () => {
    expect(power.pressLight(light, start, false)).toBe(false);
    cut();
    dark();
    const press = (after: number, { seed } = light) => {
      power.tick(start + after, false);
      return power.pressLight({ seed, midBlock: false }, start + after, false);
    };
    expect([press(1000), press(2000, { ...light, seed: 5 })]).toEqual([false, false]);
    expect([press(2000), press(2050)]).toEqual([true, false]);
    // What a storm did is for the crew.
    power.cut(post(0), [], start, false, { at: at(6) });
    dark([signal(0, 1)]);
    expect([press(5000), dark([signal(0, 1)])]).toEqual([false, 1]);
  });

  it('can each take the power of the block at their corner, by day as well', () => {
    power.dawn(1);
    const mains = power.mainsOf({ ...light, base: spot(8, 8) }, crossing)!;
    power.cut(mains, town, start, false);
    power.tick(start + 1000, false);
    const { block } = power.outage!;
    // It is the one south and east of them.
    expect([[40, 40], [-40, 40], [40, -40]].map(([x, y]) => orderAt(block, spot(x!, y!)) > 0)).toEqual([true, false, false]); // prettier-ignore
    expect(dark()).toBe(1);
    expect(power.mainsOf({ ...light, base: spot(8, 8) }, crossing)).toBeUndefined();
    // The one for people says which junction it is.
    power = new Power();
    const { roadCenter } = power.mainsOf({ ...light, base: spot(-10, 9) }, crossing)!;
    expect(Math.hypot(...localMetricProjection(spot(0, 0)).to(roadCenter))).toBeLessThan(0.1);
    expect(power.mainsOf({ ...light, seed: 7, base: spot(8, 8) }, crossing)).toBeUndefined();
  });

  it('are dark for whoever draws a map at rest too', () => {
    const told = { '5/0': { ahead: 3 } };
    expect(power.shifts(told, crossing)).toBe(told);
    cut(start, true);
    expect(power.shifts(told, crossing)).toEqual({
      ...told,
      '1/0': { ahead: 0, broken: Infinity },
    });
    power.pressLight(light, start + 5000, true);
    expect(power.shifts(undefined, crossing)).toBeUndefined();
  });
});

describe('lightning that a visitor calls down', () => {
  const town = [gridOf(LifeLine.roadMinor, 120, 80)];

  it('darkens the block, by day too, and its light comes back by itself', () => {
    expect(power.strike(at(0), town, start)).toBeDefined();
    power.tick(start + 500, true);
    expect([power.veiled, power.darkAt(at(0)), power.darkAt(at(120))]).toEqual([true, true, false]);
    // Not a second one beside it.
    expect(power.strike(at(240), town, start + 600)).toBeUndefined();
    for (let now = start + 1000; now < start + 120_000; now += 500) power.tick(now, true);
    expect([power.veiled, power.whole]).toEqual([false, true]);
  });
  it('leaves it dark until the line is mended if that came down', () => {
    power.strike(at(0), town, start, { at: at(6) });
    for (let now = start; now < start + 120_000; now += 500) power.tick(now, false);
    expect(power.darkAt(at(0))).toBe(true);
  });
});

describe('a line that a storm brings down', () => {
  const cut = () => power.cut(post(0), [], start, false, { at: at(6) });
  /** What the flash lights besides the lamps. */
  const flash = () => power.lit([]);

  it('flares up before the block goes dark', () => {
    cut();
    // One steady light, as there may be lightning too.
    for (const ms of [0, 150, 240]) {
      power.tick(start + ms, false);
      expect(flash()).toMatchObject([{ lng: at(6)[0], own: true, headless: true, by: 'flare' }]);
      expect(burns(0)).toBe(2);
    }
    // The dark is a new picture the moment it begins.
    const { version } = power;
    power.tick(start + 260, false);
    expect([power.version, burns(0)]).toEqual([version + 1, 1]);
    power.tick(start + 700, false);
    expect([flash().length, burns(0), burns(80)]).toEqual([0, 0, 0]);
    power.tick(start + 10_000, false);
    expect(watch(0, start + 10_000, start + 60_000, 100).pictures).toBe(0);
  });

  it('has the lamp of whoever mends it for a light of its own', () => {
    cut();
    power.outage!.fault!.tended = true;
    power.tick(start + 5000, false);
    expect(flash()).toMatchObject([{ lng: at(6)[0], own: true, by: 'work' }]);
  });

  it('has no arc left as it was once nobody watches', () => {
    cut();
    const { fault } = power.outage!;
    fault!.burst = { count: 1, since: start + 3000, kind: 'strike', at: [at(6)], lit: [0, 260], size: 1, was: 0, sway: 0 }; // prettier-ignore
    power.tick(start + 3050, false);
    expect(flash()).toMatchObject([{ seed: ARC_LIGHT.seed }]);
    const { version } = power;
    power.douse();
    expect([flash(), power.version, fault!.burst.count]).toEqual([[], version + 1, 1]);
  });

  describe('over a whole neighborhood', () => {
    /** Lamps every 40 m over all of it, and on beyond. */
    const lamps = Array.from({ length: 21 * 21 }, (_, i) => {
      const spot = from([-400 + 40 * (i % 21), -400 + 40 * Math.floor(i / 21)]);
      return light(0, { lng: spot[0], lat: spot[1], center: spot, pool: spot });
    });
    const { to } = localMetricProjection([123, 13]);
    const away = ({ lng, lat }: VisibleLamp) => Math.hypot(...to([lng, lat]));
    /** For how long from `from` on each lamp is off, ms, in steps of 20. */
    const turns = (start: number, ms: number, on: boolean) => {
      const at = new Map<VisibleLamp, number>();
      const turned = new Map<VisibleLamp, number>();
      for (let now = start; now <= start + ms; now += 20) {
        power.tick(now, false);
        const burning = new Set(power.lit(lamps));
        for (const lamp of lamps)
          if (burning.has(lamp) === on) {
            if (!at.has(lamp)) at.set(lamp, now - start);
          } else if (at.delete(lamp)) turned.set(lamp, (turned.get(lamp) ?? 0) + 1);
      }
      // None of them blinks.
      expect(turned.size).toBe(0);
      return at;
    };

    it('goes dark block after block from the pole, within a second and a half', () => {
      cut();
      const dark = turns(start, 3000, false);
      expect(dark.size).toBeGreaterThan(70);
      expect(Math.max(...dark.values())).toBeGreaterThan(1200);
      expect(Math.max(...dark.values())).toBeLessThan(1750);
      const mean = (those: VisibleLamp[]) => those.reduce((sum, lamp) => sum + away(lamp), 0) / those.length; // prettier-ignore
      const [soon, late] = [true, false].map((early) => [...dark.keys()].filter((lamp) => dark.get(lamp)! < 800 === early)); // prettier-ignore
      expect(mean(soon!)).toBeLessThan(mean(late!) - 50);
      expect(new Set(dark.values()).size).toBeGreaterThan(6);
    });

    it('has light again in the same order within eight seconds, no place brighter too often', () => {
      cut();
      const dark = turns(start, 3000, false);
      power.repaired(start + 60_000, false);
      const back = turns(start + 60_000, 9000, true);
      expect(back.size).toBe(lamps.length);
      expect(Math.max(...back.values())).toBeGreaterThan(4000);
      expect(Math.max(...back.values())).toBeLessThan(8000);
      const order = [...dark.keys()];
      for (const [i, one] of order.entries())
        for (const other of order.slice(i + 1))
          if (dark.get(one)! < dark.get(other)!)
            expect(back.get(one)!).toBeLessThan(back.get(other)!);
      // Wherever a place is lit from, that is at most twice in any second.
      const times = [...new Set(back.values())].sort((a, b) => a - b);
      times.slice(2).forEach((time, i) => expect(time - times[i]!).toBeGreaterThan(1000));
    });

    it('leaves no light on the mains there, nor a candle in any window', () => {
      cut();
      power.tick(start + 20_000, false);
      for (const state of [LampState.shop, LampState.flood, LampState.flicker, LampState.working])
        for (const east of [0, 80, 150]) expect(burns(east, { state }), `${state}`).toBe(0);
      expect(burns(400)).toBe(1);
      const tree = { kind: 'season-installation', record: { kind: 'christmas-tree', at: at(150) } };
      const string = { kind: 'season-installation', record: { kind: 'light-string', from: at(100), to: at(140) } }; // prettier-ignore
      const parol = { kind: 'season-lantern', lamp: post(130) };
      const hardware = [post(150), tree, string, parol] as unknown as StreetFixture[];
      for (const fixture of power.fixtures(hardware)) expect(fixture).toMatchObject({ out: true });
      const [x, y] = project(...at(0), 0);
      const texels = new Uint8Array(4);
      const world = [1e6, 1e6, x * 1e6, y * 1e6] as const;
      power.mark(texels, { cols: 1, rows: 1, world } as unknown as LightGrid);
      expect(texels[2]).toBe(markOf(0));
    });

    it('takes the traffic lights with it, one block after another', () => {
      const heads = [signal(0, 1), signal(5, 1), signal(130, 2), signal(400, 3)];
      cut();
      power.tick(start + 300, false);
      expect(power.unlit(heads)).toEqual([{ seed: 1, midBlock: false }]);
      power.tick(start + 3000, false);
      const all = power.unlit(heads);
      expect(all).toHaveLength(2);
      expect(power.unlit(heads)).toBe(all);
      power.repaired(start + 9000, false);
      power.tick(start + 20_000, false);
      expect(power.unlit(heads)).toBeUndefined();
    });
  });

  it('keeps the block dark until it is mended, whatever the hour and whoever clicks', () => {
    cut();
    let told = 0;
    for (let now = start; now < start + 400_000; now += 500) told += +!!power.tick(now, false);
    power.dawn(1);
    expect(power.press(post(0), start + 400_000, false)).toBeUndefined();
    expect([told, burns(0), power.mayCut(post(150))]).toEqual([0, 0, false]);
    expect(power.repaired(start + 400_000, false)).toBe(true);
    expect(power.repaired(start + 400_100, false)).toBe(false);
    const { burned } = watch(0, start + 400_100, start + 409_000);
    expect([burned.at(-1), power.outage, power.mayCut(post(0))]).toEqual([true, undefined, true]);
  });

  it('lights the ground, the walls and the roofs with every burst of its arcs', () => {
    cut();
    // Once the last candle is lit.
    const now = start + 60_000;
    const places = [at(6), at(16)];
    const burst = { count: 1, since: now, kind: 'strike', at: places, lit: [0, 220, 380, 640], size: 1, was: 0, sway: 0 } as const; // prettier-ignore
    const { fault } = power.outage!;
    fault!.burst = burst;
    const versions = new Set<number>();
    let [reach, ups] = [0, 0];
    for (let ms = 0; ms < 1000; ms += 10) {
      power.tick(now + ms, false);
      versions.add(power.version);
      const [lamp] = flash();
      const next = lamp ? localMetricProjection([lamp.lng, lamp.lat]).to(lamp.east)[0] : 0;
      if (next > reach + 0.01) ups++;
      reach = next;
    }
    // It dies down each time it is on, and never goes up but when it comes on.
    expect(ups).toBe(2);
    expect(versions.size).toBe(8);
    power.tick(now + 100, false);
    expect(flash()).toMatchObject(
      places.map(([lng]) => ({ lng, own: true, state: LampState.beam, seed: ARC_LIGHT.seed })),
    );
    // One leaps up at the pole, the other from the ground (life/light-sources.ts).
    expect(flash().map(({ by }) => by)).toEqual(['arc', 'spark']);
    expect(ARC_LIGHT.reach).toBeGreaterThanOrEqual(12);
    expect(ARC_LIGHT.reach).toBeLessThanOrEqual(18);
    power.tick(now + 300, false);
    expect(flash()).toEqual([]);
    // The next one counts on from there, and there is none once they are at it.
    const { version } = power;
    fault!.burst = { ...burst, count: 2, since: now + 2000 };
    power.tick(now + 2000, false);
    expect([power.version > version, flash().length]).toEqual([true, 2]);
    power.tend(true);
    expect(flash().map(({ state }) => state)).not.toContain(LampState.beam);
  });

  it('hums for as long as it has power', () => {
    cut();
    power.tick(start + 5000, false);
    expect(power.running()).toEqual([{ kind: 'wire', lng: at(6)[0], lat: at(6)[1] }]);
    power.tend(true);
    expect(power.running()).toEqual([]);
    power.tend(false);
    power.repaired(start + 9000, false);
    expect(power.running()).toEqual([]);
  });

  it('has the crew work by a lamp of their own', () => {
    cut();
    power.tick(start + 5000, false);
    const { version } = power;
    power.tend(true);
    power.tend(true);
    expect([power.version - version, flash()]).toMatchObject([1, [{ lng: at(6)[0], own: true }]]);
    power.tend(false);
    expect(flash()).toEqual([]);
  });

  it('takes down the wire that ran the way it lies, and no other', () => {
    const span = (from: number, to: number) =>
      ({ kind: 'utility-span', span: { from: { at: at(from) }, to: { at: at(to) } } }) as unknown as StreetFixture; // prettier-ignore
    const wires = [span(6, 36), span(-24, 6), span(36, 66)];
    const wire = { toward: [1, 0], way: [[0, 4], [1, 4]], length: 10, street: 4 } as const; // prettier-ignore
    power.cut(post(0), [], start, false, { at: at(6), wire });
    const shown = () => power.fixtures(wires).map((fixture) => !('out' in fixture));
    expect(shown()).toEqual([false, true, true]);
    power.repaired(start + 5000, false);
    expect(shown()).toEqual([true, true, true]);
  });

  it('leaves light where a generator runs, and a new picture for each time it falters', () => {
    cut();
    const { x, y } = { x: project(...at(0), 0)[0], y: project(...at(0), 0)[1] };
    const meter = project(...at(1), 0)[0] - x;
    const [west, east, reach] = [x - 5 * meter, x + 5 * meter, 5 * meter];
    const ring = [[west, y - reach], [east, y - reach], [east, y + reach], [west, y + reach]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
    const generator: Generator = {
      at: at(8),
      out: [1, 0],
      middle: at(0),
      glow: [at(0)],
      parts: [[ring]],
      box: [west, y - reach, east, y + reach],
      // In the middle of the ground that a line takes with it.
      cell: (AREA.size * (AREA.size + 1)) / 2,
      starts: 9000,
      seed: 1,
    };
    power.supply([generator]);
    const shop = (east: number) => burns(east, { state: LampState.shop }) - flash().length;
    power.tick(start + 8900, false);
    const running = () => power.running().filter(({ kind }) => kind === 'generator');
    expect([shop(0), shop(20), flash().length, running()]).toEqual([0, 0, 0, []]);
    const { version } = power;
    const { pictures } = watch(0, start + 9000, start + 12_000);
    expect([pictures, power.version - version]).toEqual([5, 5]);
    expect([shop(0), shop(20)]).toEqual([1, 0]);
    expect(flash()).toMatchObject([{ lng: at(0)[0], state: LampState.shop, own: true }]);
    expect(running()).toMatchObject([{ kind: 'generator', lng: at(8)[0] }]);
    // It runs on until there is light from outside again.
    power.repaired(start + 20_000, false);
    expect(running()).toHaveLength(1);
    power.tick(start + 22_000, false);
    expect(power.running()).toEqual([]);
  });

  it('is no matter for a crew when a visitor blew the fuse', () => {
    power.cut(post(0), [], start, false);
    expect(power.repaired(start + 5000, false)).toBe(false);
    expect(power.repaired(start + 5000, false)).toBe(false);
    power.dawn(1);
    expect(power.repaired(start + 5000, false)).toBe(false);
  });
});
