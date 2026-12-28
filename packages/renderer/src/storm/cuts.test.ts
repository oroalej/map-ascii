import { localMetricProjection, type UtilityPole } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { type RepairReceipt, SHIFT } from '../life/line-repair';
import { Power, type LampFixture } from '../power';
import { HOLDS_MS, type Generator } from '../power/generators';
import { gridOf, place as onGrid } from '../power/testing/streets';
import type { Touch } from '../touch/touches';
import { Cuts, CUTS, type StormScene } from './cuts';
import { ARCS } from './sparks';

const MIDDLE = [123, 13] as const;
const { from, to } = localMetricProjection(MIDDLE);
const place = (x: number, y: number) => from([x, y]);
/** Lamps along a street 4 m to their south. */
const post = (x: number, y = 0, state: LampState = LampState.working): LampFixture => ({
  kind: 'streetlight',
  base: place(x, y),
  tip: place(x, y),
  forward: place(x, y),
  right: place(x, y),
  roadCenter: place(x, y - 4),
  state,
  seed: 0,
});
const signal = (x: number, y = 0): StreetFixture => ({
  ...post(x, y),
  kind: 'signal',
  group: 'a',
  midBlock: false,
});
const pole = (x: number, y = 0, more: Partial<UtilityPole> = {}): UtilityPole => ({
  id: `${x}/${y}`,
  road: 'road',
  component: 'road',
  at: place(x, y),
  heading: [1, 0],
  normal: [0, 1],
  transformer: false,
  ...more,
});
/** 300 m by 200 m around the middle. */
const bounds = [...place(-150, -100), ...place(150, 100)] as unknown as StormScene['bounds'];
const camera = { lng: MIDDLE[0], lat: MIDDLE[1], zoom: 18 };

let power: Power;
let cuts: Cuts;
let fixtures: StreetFixture[];
let poles: UtilityPole[];
let touches: Touch[];
let streets: ConstructorParameters<typeof Cuts>[0]['streets'];
const report = vi.fn();
const crackled = vi.fn();
let time: number;
let scene: Partial<StormScene>;
/** What a crew says when it is asked about a line, by how far east it is, m. */
let scouts: (x: number) => RepairReceipt['state'] | undefined;
beforeEach(() => {
  report.mockClear();
  crackled.mockClear();
  power = new Power();
  fixtures = [post(0), post(45), post(-45)];
  poles = [];
  touches = [];
  streets = () => [];
  scene = {};
  scouts = () => 'able';
  time = 0;
  cuts = open();
});
const open = (seed = 7) =>
  new Cuts({
    power,
    seed,
    fixtures: () => fixtures,
    poles: () => [
      { utilities: poles.map((pole) => ({ version: 1 as const, kind: 'pole' as const, pole })) },
    ],
    streets: () => streets(),
    stir: (touch) => touches.push(touch),
    report,
    crackled,
  });
/** So many seconds later; `until` ends it early. */
const run = (seconds: number, until = () => false) => {
  for (const end = time + seconds; time < end && !until();) {
    time += 0.25;
    const now = time * 1000;
    const { call } = cuts;
    const state = call?.scout && scouts(Math.round(to(call.at)[0]));
    cuts.step({
      time,
      now,
      camera,
      bounds,
      lively: true,
      open: true,
      storm: true,
      moment: time,
      ...scene,
      ...(state && { receipt: { id: call.id, state } }),
    });
    power.tick(now, false);
  }
};
const cut = () => power.outage !== undefined;
/** When the first one comes, s. */
const first = () => (run(400, cut), cut() ? time : undefined);
const receipt = (state: RepairReceipt['state']) =>
  (scene.receipt = { id: power.outage!.id, state });

describe('when a line comes down', () => {
  it('is never before the storm has blown for a while, and not in step with another storm', () => {
    const times = [1, 2, 3, 4, 5].map((seed) => {
      [power, time] = [new Power(), 0];
      cuts = open(seed);
      return first()!;
    });
    expect(Math.min(...times)).toBeGreaterThan(CUTS.first[0]);
    expect(Math.max(...times)).toBeLessThan(CUTS.first[1] + 0.5);
    expect(new Set(times).size).toBeGreaterThan(3);
  });

  it.each<[string, Partial<StormScene>]>([
    ['without a storm', { storm: false }],
    ['in the past, from afar, in flight or with nobody watching', { open: false }],
    [
      'in steady rain',
      { storm: false, shower: { rain: 0.6, clouds: 1, front: 1, kind: 'steady' } },
    ],
    ['once a shower’s first gust is over', { storm: false, shower: { rain: 1, clouds: 1, front: 0, kind: 'downpour' } }], // prettier-ignore
  ])('is never %s', (_name, more) => {
    scene = more;
    expect(first()).toBeUndefined();
  });

  it('is after the view has come to rest, and once more after it is another one', () => {
    run(20);
    const elsewhere = { ...camera, lng: place(200, 0)[0] };
    scene = { camera: elsewhere };
    fixtures = fixtures.map((_, i) => post(200 + i));
    scene.bounds = [...place(50, -100), ...place(350, 100)] as unknown as StormScene['bounds'];
    expect(first()).toBeGreaterThan(20 + CUTS.first[0]);

    [power, time, scene, fixtures] = [new Power(), 0, {}, [post(0)]];
    cuts = open();
    // Someone pans a little all the time.
    for (let i = 0; i < 100; i++) {
      scene = { camera: { ...camera, lng: place(i % 2, 0)[0] } };
      run(1);
    }
    expect(cut()).toBe(false);
    run(CUTS.still + 0.5);
    expect(cut()).toBe(true);
  });

  it('is in one hard shower of four, at its first gust, once', () => {
    const shower = { rain: 0.9, clouds: 1, front: 0.8, kind: 'downpour' as const };
    let hit = 0;
    for (let slot = 0; slot < 200; slot++) {
      [power, time] = [new Power(), 0];
      cuts = open();
      scene = { storm: false, shower, moment: slot * 720 + 100 };
      run(30, cut);
      if (!cut()) continue;
      hit++;
      expect(time).toBeGreaterThan(CUTS.shower.after);
      receipt('done');
      run(400);
      expect(report).toHaveBeenCalledTimes(2);
      report.mockClear();
    }
    expect(hit).toBeGreaterThan(30);
    expect(hit).toBeLessThan(70);
  });

  it('waits until a visitor’s own brownout is over', () => {
    power.cut(post(0), [], 1000, false);
    run(30);
    power.end();
    power.cut(post(0), [], time * 1000, false);
    const { id } = power.outage!;
    run(30);
    expect(power.outage).toMatchObject({ id });
    expect(report).not.toHaveBeenCalled();
  });
});

describe('where it comes down', () => {
  const where = () => (first(), power.outage?.fault && to(power.outage.fault.at).map(Math.round));

  it('is at a pole near a lamp, one with a transformer before all, and never a drop pole', () => {
    poles = [pole(55), pole(-35, 0, { transformer: true }), pole(2, 0, { partner: 'x' })];
    expect(where()).toEqual([-35, 0]);
    run(20);
    const { at, street } = cuts.call!;
    expect(to(at).map(Math.round)).toEqual([-35, 0]);
    expect(to(street).map(Math.round)).toEqual([-35, -4]);
    expect(power.outage!.lamp).toEqual(post(-45).base);
  });

  it('is at a lamp where there are no poles, or none beside its own street', () => {
    fixtures = [post(0)];
    poles = [pole(5, 14)];
    expect(where()).toEqual([0, 0]);
    run(20);
    expect(cuts.call).toMatchObject({ at: post(0).base, street: post(0).roadCenter });
  });

  it('is well in view, at a lamp that burns, with a traffic light beside it or not', () => {
    // At the edge, under the menu; and broken.
    fixtures = [post(120), post(0, 80), post(0, 0, LampState.dead)];
    expect(first()).toBeUndefined();
    fixtures = [...fixtures, post(75), signal(80)];
    expect(where()).toEqual([75, 0]);
    run(5);
    expect(power.unlit(fixtures)).toEqual([{ seed: 0, midBlock: false }]);
  });

  it('is seen from as far out as the lamps of a neighborhood are, and no farther', () => {
    scene = { camera: { ...camera, zoom: CUTS.zoom - 0.1 } };
    expect(first()).toBeUndefined();
    scene = { camera: { ...camera, zoom: CUTS.zoom } };
    expect(where()).toBeDefined();
  });

  it('is nearer to the middle if there is a lamp', () => {
    fixtures = [80, -80, 85, -85, 90, -90, 50].map((x) => post(x));
    expect(where()).toEqual([50, 0]);
  });
});

describe('whom it asks first', () => {
  const at = () => power.outage?.fault && Math.round(to(power.outage.fault.at)[0]);

  it('is a crew, about each line until they could get to one', () => {
    const asked: number[] = [];
    scouts = (x) => (asked.push(x), x === 45 ? 'able' : 'refused');
    first();
    expect(at()).toBe(45);
    expect(asked.at(-1)).toBe(45);
    expect(new Set(asked).size).toBe(asked.length);
    // Nobody is on their way yet.
    expect(cuts.call).toBeUndefined();
  });

  it('brings one down all the same if they can get to none, or don’t say', () => {
    const asked: number[] = [];
    scouts = (x) => (asked.push(x), 'refused');
    first();
    expect(asked).toHaveLength(3);
    expect(at()).toBe(asked[0]);

    [power, time] = [new Power(), 0];
    cuts = open();
    scouts = () => undefined;
    run(400, () => !!cuts.call?.scout);
    const since = time;
    run(400, cut);
    expect(time - since).toBeCloseTo(CUTS.asks, 0);
  });

  it('asks no more once the view moves or the storm is over', () => {
    scouts = () => undefined;
    run(400, () => !!cuts.call?.scout);
    scene = { storm: false };
    run(0.25);
    expect(cuts.call).toBeUndefined();
    run(CUTS.asks + 1);
    expect(cut()).toBe(false);
  });
});

describe('where a visitor has lightning strike a pole', () => {
  const strike = (x: number) => cuts.strike(onGrid([x, 0]), { time, now: time * 1000 });
  /** A street 4 m to the south of the poles. */
  const street = () => {
    const { tile, life } = gridOf(LifeLine.roadMinor, 120, 80);
    const none = { shops: new Float32Array(), places: new Float32Array(), areas: [] };
    streets = () => [{ tile, life: { ...life, ...none } as unknown as LifeGeometry }];
  };

  it('comes down there and then, without a storm, and a crew is soon sent for', () => {
    street();
    scene = { storm: false };
    run(5);
    const start = time;
    expect(strike(0)).toBe(true);
    expect(report.mock.calls).toEqual([[true]]);
    expect(power.outage!.fault!.wire).toBeDefined();
    expect(power.outage!.fault!.at[0]).toBeCloseTo(onGrid([0, 0])[0], 6);
    run(60, () => !!cuts.call);
    expect(time - start).toBeLessThan(CUTS.struck[1] + 0.5);
    receipt('done');
    run(30);
    expect(power.whole).toBe(true);
  });
  it('doesn’t while another is down, nor where there is no street', () => {
    expect(strike(0)).toBe(false);
    street();
    expect(strike(0)).toBe(true);
    run(1);
    expect(strike(120)).toBe(false);
  });
});

describe('beside lightning', () => {
  it('comes down only once that is over, and has light again only then', () => {
    run(400, () => !!cuts.call?.scout);
    scene.bright = true;
    run(3);
    expect(cut()).toBe(false);
    scene.bright = false;
    run(0.5);
    expect(cut()).toBe(true);
    run(20);
    scene.bright = true;
    receipt('done');
    run(3);
    expect(report.mock.calls).toEqual([[true]]);
    expect(cuts.calm).toBeLessThan(time * 1000);
    scene.bright = false;
    run(0.25);
    expect(report.mock.lastCall).toEqual([false]);
    // And no strike is seen until the last block has its light.
    expect(cuts.calm).toBeGreaterThan(time * 1000 + 1000);
  });
});

describe('until it is mended', () => {
  beforeEach(() => void first());

  /** How often it has burst, and how often there was a sign over it. */
  const bursts = () => power.outage!.fault!.burst?.count ?? 0;
  const signs = () => touches.filter(({ bubble }) => bubble?.mood === 'zap').length;

  it('sparks at once, goes dark, bursts again and again, and sends for the crew', () => {
    const start = time;
    expect(report.mock.calls).toEqual([[true]]);
    expect([touches.length, bursts()]).toEqual([1, 0]);
    expect(cuts.call).toBeUndefined();
    run(60, () => bursts() > 0);
    expect(time - start).toBeGreaterThan(ARCS.first[0] / 1000 - 0.25);
    expect(time - start).toBeLessThan(ARCS.first[1] / 1000 + 0.5);
    run(60, () => !!cuts.call);
    expect(time - start).toBeGreaterThan(CUTS.sends[0]);
    expect(time - start).toBeLessThan(CUTS.sends[1] + 0.5);
    const { call } = cuts;
    receipt('coming');
    run(start + 60 - time);
    // The same one with every step, and it is heard as often as it is seen.
    expect(cuts.call).toBe(call);
    expect(bursts()).toBeGreaterThan(20);
    expect(bursts()).toBeLessThan(40);
    expect(crackled).toHaveBeenCalledTimes(bursts());
    expect(new Set(crackled.mock.calls.map(([, loud]) => loud as number)).size).toBeGreaterThan(15);
  });

  it('has a sign over it once the bang is over and every so often, until they are at it', () => {
    run(CUTS.sign.first - 0.3);
    expect(signs()).toBe(0);
    run(0.6);
    expect(signs()).toBe(1);
    expect(touches.at(-1)).toMatchObject({ at: power.outage!.fault!.at, key: 'sign' });
    run(60);
    expect(signs()).toBeGreaterThan(3);
    expect(signs()).toBeLessThan(6);
    const [burst, sign] = [bursts(), signs()];
    receipt('working');
    run(40);
    // While they are at it the sparks are drawn with them, and only heard from here.
    expect([bursts(), signs()]).toEqual([burst, sign]);
    expect(crackled.mock.calls.length).toBeGreaterThan(burst + 7);
    expect(crackled.mock.lastCall).toEqual([power.outage!.fault!.at, 0.8]);
  });

  it('waits with its bursts while lightning flashes, and once the lamp of their truck is near', () => {
    run(10);
    const { fault } = power.outage!;
    const before = bursts();
    scene.bright = true;
    run(5);
    expect(bursts()).toBe(before);
    scene.bright = false;
    run(5);
    const after = bursts();
    expect(after).toBeGreaterThan(before);
    const [x, y] = to(fault!.at);
    power.outage!.beacon = { at: place(x + 20, y), turn: 0 };
    run(5);
    expect(bursts()).toBe(after);
    power.outage!.beacon = { at: place(x + 60, y), turn: 0 };
    run(5);
    expect(bursts()).toBeGreaterThan(after);
  });

  it('has no burst just before the light is back, nor beside a generator that starts', () => {
    run(16);
    receipt('refused');
    let last = 0;
    run(60, () => {
      last = power.outage?.fault?.burst?.since ?? last;
      return report.mock.calls.length > 1;
    });
    expect(time * 1000 - last).toBeGreaterThan(1000 * CUTS.hushes);

    [power, time, scene] = [new Power(), 0, {}];
    cuts = open();
    first();
    run(10);
    const { outage } = power;
    const [x, y] = to(outage!.fault!.at);
    const starts = 1000 * time + 6000 - outage!.since;
    const generator = (glow: (readonly [number, number])[]) =>
      [{ starts, glow }] as unknown as Generator[];
    const during = (glow: (readonly [number, number])[]) => {
      power.supply(generator(glow));
      const [from, to] = [outage!.since + starts - 1000 * CUTS.hushes, outage!.since + starts + HOLDS_MS + 1000]; // prettier-ignore
      let count = 0;
      run((to + 1000) / 1000 - time, () => {
        const { since } = outage!.fault!.burst!;
        if (since > from && since < to) count++;
        return false;
      });
      return count;
    };
    expect(during([place(x + 200, y), place(x + 20, y)])).toBe(0);
  });

  it('says until when its last burst leaves no room for a flash', () => {
    expect(cuts.arcs).toBe(-Infinity);
    run(20);
    const { burst } = power.outage!.fault!;
    expect(cuts.arcs).toBeGreaterThanOrEqual(burst!.since + burst!.lit.at(-1)! + 1000);
    // A storm's own lightning is known beforehand, and doesn't wait.
    expect(cuts.calm).toBe(-Infinity);
  });

  it('stands still with the map', () => {
    run(10);
    const [burst, sign, now] = [bursts(), signs(), time * 1000];
    for (let ms = 0; ms < 20_000; ms += 250)
      cuts.step({ ...{ time, now: now + ms, camera, bounds, lively: true, open: false }, storm: true, moment: 0 }); // prettier-ignore
    expect([bursts(), signs()]).toEqual([burst, sign]);
    run(5);
    expect(bursts()).toBeGreaterThan(burst);
  });

  it('is hard work for the crew, who show it once, once they are up there', () => {
    run(30);
    receipt('working');
    const before = touches.length;
    run(20);
    const theirs = touches.slice(before).filter(({ bubble }) => bubble);
    expect(theirs).toMatchObject([{ key: 'sign', bubble: { mood: 'working' } }]);
    expect(theirs[0]!.bubble!.from).toBeGreaterThan(SHIFT.up);
    expect(theirs[0]!.bubble!.to).toBeLessThan(SHIFT.folds);
  });

  it('comes back when they are done, and leaves the city in peace for a while', () => {
    run(30);
    receipt('done');
    run(1);
    expect([report.mock.lastCall, cuts.call]).toEqual([[false], undefined]);
    // Its sign goes with it, and the crew is pleased.
    expect(touches.at(-1)).toMatchObject({
      key: 'sign',
      bubble: { mood: 'thumbs', wordless: true },
    });
    run(20);
    expect(power.outage).toBeUndefined();
    const over = time;
    expect(first()! - over).toBeGreaterThan(CUTS.next[0] - 25);
  });

  it('comes back a little later when nobody can come, who is not asked again', () => {
    run(16);
    const start = time;
    receipt('refused');
    run(0.5);
    expect([cuts.call, report.mock.calls.length]).toEqual([undefined, 1]);
    scene.receipt = undefined;
    run(60, () => report.mock.calls.length > 1);
    expect(time - start).toBeGreaterThan(CUTS.alone[0] - 0.5);
    expect(time - start).toBeLessThan(CUTS.alone[1] + 1);
    // Nobody has mended it, so nobody is pleased.
    expect(touches.at(-1)).toMatchObject({ key: 'sign', seconds: 0 });
  });

  it('comes back in any case, but not over those who are at it', () => {
    const start = time;
    receipt('coming');
    run(400, () => report.mock.calls.length > 1);
    expect(time - start).toBeCloseTo(CUTS.most, 0);
    [power, time, scene] = [new Power(), 0, {}];
    cuts = open();
    first();
    receipt('working');
    run(CUTS.most + 20);
    expect(report.mock.lastCall).toEqual([true]);
    run(CUTS.finish);
    expect(report.mock.lastCall).toEqual([false]);
  });

  it.each([
    ['Life goes off or the year changes', { lively: false }, 1],
    [
      'it has been out of view for long',
      {
        camera: { ...camera, lng: place(650, 0)[0] },
        bounds: [...place(500, 0), ...place(800, 200)] as unknown as StormScene['bounds'],
      },
      CUTS.away + 1,
    ],
  ])('is as if nothing had been once %s', (_name, more, after) => {
    run(20);
    scene = more;
    run(after);
    expect([power.outage, cuts.call]).toEqual([undefined, undefined]);
    expect(report.mock.calls).toEqual([[true]]);
  });

  it('goes on for as long as the view is in the dark, wherever the pole is', () => {
    run(20);
    scene = {
      camera: { ...camera, lng: place(80, 0)[0], zoom: 20 },
      bounds: [...place(60, -15), ...place(100, 15)] as unknown as StormScene['bounds'],
    };
    run(CUTS.away + 20);
    expect(cut()).toBe(true);
  });

  it('calls the crew off when the map moves on to another hour', () => {
    run(20);
    expect(cuts.call).toBeDefined();
    power.end();
    run(0.25);
    expect(cuts.call).toBeUndefined();
  });
});
