import { localMetricProjection } from '@atlas/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { project } from './camera';
import type { StreetFixture } from './life/fixtures';
import { LampState, type LightGrid, type VisibleLamp } from './life/lights';
import { Power, type LampFixture } from './power';
import type { Generator } from './power/generators';
import { BLINK_MS } from './power/lamps';
import { ARC_LIGHT, markOf } from './power/mark';
import { OUTAGE } from './power/outage';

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

describe('a switched streetlight', () => {
  it('goes dark with its head and its copy in the next tile, and no other does', () => {
    const lamps = [light(0), light(1), light(12)],
      posts = [post(0), post(1), post(12)];
    expect(power.lit(lamps)).toBe(lamps);
    expect(power.fixtures(posts)).toBe(posts);
    expect(power.press(post(0), start, false)).toBe('off');
    expect(power.lit(lamps)).toEqual([light(12)]);
    expect(power.fixtures(posts).map((fixture) => 'out' in fixture)).toEqual([true, true, false]);
    expect(power.press(post(1), start + 2000, false)).toBe('on');
    expect(power.lit(lamps)).toHaveLength(3);
    expect(power.busy).toBe(true);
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

  it('is over after 40 s, and the light comes back street by street', () => {
    cut();
    let told: number[] = [];
    for (let now = start; now < start + 42_000; now += 50)
      if (power.tick(now, false)) told = [...told, now - start];
    expect(told).toEqual([40_000]);
    // 60 m at 45 m/s take 1.3 s, and each lamp blinks as the light gets there.
    expect([burns(0), burns(85)]).toEqual([1, 0]);
    const { burned } = watch(60, start + 41_000, start + 44_000);
    expect(burned.filter((on, i) => i && on !== burned[i - 1]).length).toBeGreaterThan(5);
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

  it('is gone at once and without a word when the hour or the day is another, or nobody was there', () => {
    cut();
    power.end();
    expect([burns(0), power.busy]).toEqual([1, false]);
    cut();
    power.dawn(1);
    expect([burns(0), power.busy]).toEqual([1, false]);
    cut();
    power.tick(start + 100, false);
    expect(power.tick(start + 60_000, false)).toBe(false);
    expect([burns(0), power.busy]).toEqual([1, false]);
  });

  it('has only its two pictures where nothing moves', () => {
    cut(true);
    expect([burns(0), burns(85)]).toEqual([0, 0]);
    expect(watch(0, start, start + 39_900, 100).pictures).toBe(0);
    expect(power.tick(start + 40_000, true)).toBe(true);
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
    expect(power.crowd([person])).toBe(true);
    expect(power.crowd([{ ...person, lng: far[0], lat: far[1] }])).toBe(false);
    expect(power.crowd([{ ...person, kind: 'dog' }])).toBe(false);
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
      expect(flash()).toMatchObject([{ lng: at(6)[0], own: true, headless: true }]);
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

    it('has light again in the same order within six seconds, no place brighter too often', () => {
      cut();
      const dark = turns(start, 3000, false);
      power.repaired(start + 60_000, false);
      const back = turns(start + 60_000, 7000, true);
      expect(back.size).toBe(lamps.length);
      expect(Math.max(...back.values())).toBeGreaterThan(4000);
      expect(Math.max(...back.values())).toBeLessThan(6000);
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

    it('takes the traffic lights with it, which a visitor’s own brownout does not', () => {
      const signal = (east: number, seed: number, group: 'a' | 'b') =>
        ({
          ...post(east),
          kind: 'signal',
          seed,
          group,
          midBlock: false,
        }) as unknown as StreetFixture;
      const heads = [
        signal(0, 1, 'a'),
        signal(5, 1, 'b'),
        signal(130, 2, 'a'),
        signal(400, 3, 'a'),
      ];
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
      power.cut(post(0), [], start + 30_000, false);
      power.tick(start + 31_000, false);
      expect(power.unlit(heads)).toBeUndefined();
    });
  });

  it('keeps the block dark until it is mended, whatever the hour and whoever clicks', () => {
    cut();
    let told = 0;
    for (let now = start; now < start + 400_000; now += 500) told += +power.tick(now, false);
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
      order: 1,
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
    power.repaired(start + 20_000, false);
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
