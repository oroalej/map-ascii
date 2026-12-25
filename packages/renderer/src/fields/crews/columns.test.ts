import { describe, expect, it } from 'vitest';
import { drawnBy, Flashes } from '../../rise/testing';
import type { FieldScene } from '../scene';
import { farmsOn, farmWith, fieldOn } from '../testing';
import { Fires } from './fires';

const farms = farmsOn();
const farm = farmWith('burn', 0, farms);
const tilt = { middle: [500, 400], each: 0.005 } as const;
const wind = (strength: number) => ({ from: 270, dir: [1, 0] as [number, number], strength });
/** A view with the farm to the south of its middle, in the afternoon. */
function scene(more: Partial<FieldScene> = {}): FieldScene {
  const base = fieldOn(farm, { minutes: 15 * 60, sunAltitude: 40, gust: () => 0, wind: wind(0.2) });
  const [west, south, east, north] = base.bounds;
  return { ...base, bounds: [west, south, east, north + (north - south)], tilt, ...more };
}
/** The smoke after some seconds, each character m from its heap. */
function smoke(
  more: Partial<FieldScene> = {},
  seconds = 5,
  each?: (seen: ReturnType<typeof drawnBy>, time: number) => void,
) {
  // prettier-ignore
  const fires = new Fires();
  let now = scene(more),
    shown = fires.update(now);
  for (let i = 0; i < seconds * 20; i++) {
    now = { ...now, clock: now.clock + 0.05, time: now.time + 0.05 };
    shown = fires.update(now);
    each?.(over(), now.clock);
  }
  function over() {
    const touches = (shown.touches ?? []).filter(({ seconds: lasts }) => lasts === Infinity);
    return drawnBy(touches.slice(0, 1), { wide: 0.8, tall: 1.3 });
  }
  return { shown, marks: over().map((one) => ({ ...one, x: one.col * 0.8, y: one.row * 1.3 })) };
}
const mean = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;

describe('burning straw on a map that leans', () => {
  it('has the puffs of the flat map there, and columns only where it leans', () => {
    const flat = new Fires().update(scene({ tilt: undefined }));
    expect(flat.puffs!.length).toBeGreaterThan(0);
    expect((flat.touches ?? []).filter(({ seconds }) => seconds === Infinity)).toEqual([]);
    const { shown, marks } = smoke();
    expect(shown.puffs).toEqual([]);
    expect(marks.length).toBeGreaterThan(60);
  });

  it('stands away from the middle of the view, and farther with more wind', () => {
    const { marks } = smoke();
    expect(mean(marks.map(({ y }) => y))).toBeGreaterThan(1.5);
    expect(mean(smoke({ wind: wind(0.9) }).marks.map(({ x }) => x))).toBeGreaterThan(mean(marks.map(({ x }) => x)) + 3); // prettier-ignore
  });

  it('gets no place brighter more than twice a second', () => {
    for (const night of [0, 1]) {
      const flashes = new Flashes();
      smoke({ wind: wind(0.8), gust: (lng) => 0.5 + 0.5 * Math.sin(lng * 30000) }, 6, (seen, time) => flashes.see(seen, time, night)); // prettier-ignore
      expect(flashes.worst).toBeLessThanOrEqual(2);
    }
  });
});
