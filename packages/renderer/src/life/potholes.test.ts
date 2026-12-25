import { describe, expect, it } from 'vitest';
import { Potholes, POTHOLES, type PotholeWorld } from './potholes';
import { lngLatToTile } from '../raster/tile-space';
import { complete } from './cooperate';
import { holesOn } from './pothole-sites';
import { lookAround, type Section } from './road-repair-sites';
import type { LifeWorld, VisibleAgent } from './simulate';
import { Soaked } from './soaked';
import { StreetWorks, type WorksEnv } from './street-works';
import { town, worldOf } from './testing/road-repair';

const DAY = 20_811;
const WET = Array<number>(12).fill(1),
  // They open all year, and it never stays wet.
  DRY = WET.map(() => POTHOLES.damp);

function street(months: readonly number[] = DRY) {
  const life = town();
  complete(lookAround(life));
  let clock = 100;
  const { world, tiles } = worldOf(life);
  const soaked = new Soaked();
  const holed = {
    ...{ clock: () => clock, emojiClock: () => clock, tiles: () => tiles.values() },
    ...{ free: () => true, soaked },
  } as unknown as PotholeWorld['holed'];
  const repairs = { finished: false, digging: (): Section | undefined => undefined };
  const config = { share: 1, potholes: { months: [...months] } };
  const outings = {} as PotholeWorld['outings'];
  const potholes = new Potholes(config, { ...world, holed, outings }, repairs);
  const step = (seconds: number, rain = 0, now: Partial<WorksEnv> = {}, dt = 0.5) => {
    for (let t = 0; t < seconds; t += dt) {
      clock += dt;
      potholes.step(dt, { today: DAY, rain, ...now }, undefined, false);
    }
  };
  const show = (zoom = 20, bounds?: Parameters<Potholes['show']>[2]) => {
    const agents: VisibleAgent[] = [];
    potholes.show(agents, zoom, bounds);
    return agents;
  };
  const levels = () => show().map(({ works }) => works!.amount!);
  return { potholes, tiles, step, show, levels, repairs, life };
}
const mean = (all: readonly number[]) => all.reduce((sum, n) => sum + n, 0) / all.length;

describe('the water in potholes', () => {
  it('rises while it rains and is slowly gone after, the deep ones last', () => {
    const { step, levels, show } = street();
    step(1);
    expect(new Set(levels())).toEqual(new Set([0]));
    step(12, 1);
    const rising = levels();
    expect(mean(rising)).toBeGreaterThan(0.1);
    expect(mean(rising)).toBeLessThan(0.9);
    step(POTHOLES.fills[1], 1);
    expect(new Set(levels())).toEqual(new Set([1]));
    // Long after the street round them.
    step(200);
    const left = levels();
    expect(mean(left)).toBeGreaterThan(0.4);
    const depths = show().map(({ works }) => works!.depth!);
    const [deepest, shallowest] = [Math.max(...depths), Math.min(...depths)];
    expect(left[depths.indexOf(deepest)]).toBeGreaterThan(left[depths.indexOf(shallowest)]!);
    step(POTHOLES.dries[1]);
    expect(new Set(levels())).toEqual(new Set([0]));
  });

  it('is in steps, so that it is not drawn anew all the time', () => {
    const { step, levels } = street();
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      step(1, 1);
      levels().forEach((level) => seen.add(level));
    }
    expect(seen.size).toBeLessThanOrEqual(9);
  });

  it('stays in some of them all through the wettest month', () => {
    const { step, levels } = street(WET);
    step(1);
    expect(mean(levels())).toBeGreaterThan(0.2);
    expect(new Set(levels()).size).toBeGreaterThan(2);
  });

  it("comes from a visitor's little cloud only to those under it", () => {
    const { step, show, life } = street();
    step(1);
    const all = show();
    const { x, y } = lngLatToTile(life.tile, all[0]!.lng, all[0]!.lat);
    life.scenes.clouds = [{ id: 1, x, y, reach: 20 * life.perMeter, rain: 1, wet: 1 }];
    step(60);
    const wet = show().filter(({ works }) => works!.amount! > 0.5);
    expect(wet.length).toBeGreaterThan(0);
    expect(wet.length).toBeLessThan(all.length / 2);
  });
});

describe('what shows of the potholes', () => {
  it('is nothing under a crew at work, nor in an earlier year, nor from afar', () => {
    const { step, show, repairs, life } = street();
    step(1);
    const all = show();
    expect(all.length).toBeGreaterThan(10);
    expect(show(POTHOLES.near - 0.1)).toEqual([]);
    const rules = { share: 1, kept: { routes: [] }, months: DRY };
    const [hole] = holesOn(life, DAY, false, rules);
    repairs.digging = () => hole!.section;
    step(0.5);
    expect(show().length).toBeLessThan(all.length);
    step(0.5, 0, { today: undefined });
    expect(show()).toEqual([]);
    expect(life.holes).toBeUndefined();
  });

  it('is what lies in the view, each once', () => {
    const { step, show } = street();
    step(1);
    const all = show();
    expect(new Set(all.map(({ drawSeed }) => drawSeed)).size).toBe(all.length);
    const { lng, lat } = all[0]!;
    const near = show(20, [lng - 1e-4, lat - 1e-4, lng + 1e-4, lat + 1e-4]);
    expect(near).toContainEqual(all[0]);
    expect(near.length).toBeLessThan(all.length);
    expect(show(20, [lng + 1, lat, lng + 1.1, lat])).toEqual([]);
  });

  it('is only in a city that has them', () => {
    const show = (potholes: boolean) => {
      const life = town();
      complete(lookAround(life));
      const { world } = worldOf(life);
      const holed = { clock: () => 0, emojiClock: () => 0, tiles: () => [], soaked: new Soaked() };
      const repairs = { share: 1, hours: { from: 7, to: 17 }, ...(potholes && { potholes: { months: WET } }) }; // prettier-ignore
      const works = new StreetWorks({ repairs }, { ...world, holed } as unknown as LifeWorld); // prettier-ignore
      const agents: VisibleAgent[] = [];
      works.step(0.1, { today: DAY, minutes: 5 * 60, rain: 0 }); // prettier-ignore
      works.show(agents, 20, undefined);
      return agents.filter(({ works }) => works?.kind === 'pothole').length;
    };
    expect(show(false)).toBe(0);
    expect(show(true)).toBeGreaterThan(10);
  });
});
