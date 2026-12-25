import { gzipSync } from 'node:zlib';
import { decodeRunoff, type LngLat } from '@atlas/shared';
import { CityRunoff } from '@atlas/shared/schemas';
import { describe, expect, it } from 'vitest';
import { localFrame } from './lib/geo';
import { LEAST_HA } from './lib/runoff-network';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.runoff.json', {
  eager: true,
  import: 'default',
});
const data = CityRunoff.parse(Object.values(generated)[0]);
const { streams, mouths } = decodeRunoff(data);

const { toMeters } = localFrame([123.19, 13.62]);
const apart = (a: LngLat, b: LngLat) => {
  const [p, q] = [toMeters(a), toMeters(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
};
/** Areas come in steps of a twelfth of a doubling. */
const STEP = 2 ** (1 / 12);

describe("Naga's streams", () => {
  it('fit their file, which credits the heights', () => {
    expect(gzipSync(JSON.stringify(data) + '\n').length).toBeLessThanOrEqual(60 * 1024);
    expect(data.source).toContain('GLO-30');
    expect(data.source).toContain('Airbus Defence and Space');
    expect(streams.length).toBeGreaterThan(1000);
  });

  it('all run to a mouth, but for the few that leave the map', () => {
    const at = new Set(mouths.map(({ from }) => streams[from]!.line.at(-1)!.join()));
    const lost = streams.filter((_, start) => {
      let [i, steps] = [start, 0];
      for (let next = streams[i]!.next; next !== undefined; next = streams[i]!.next) {
        i = next;
        if (++steps > streams.length) throw new Error('runs in a circle');
      }
      return !at.has(streams[i]!.line.at(-1)!.join());
    });
    const ends = lost.filter(({ next }) => next === undefined);
    expect(ends.length).toBeLessThanOrEqual(5);
    for (const { from } of mouths) expect(streams[from]!.next).toBeUndefined();
  });

  it('go on where the last one ended, with no less water', () => {
    const wrong = streams.filter(({ line, next, area, half }) => {
      if (area[1] < area[0] || area[1] < LEAST_HA / STEP || half <= 0) return true;
      if (next === undefined) return false;
      const on = streams[next]!;
      return line.at(-1)!.join() !== on.line[0]!.join() || on.area[0] < area[1] / STEP;
    });
    expect(wrong).toEqual([]);
  });

  it('leave each corner by one street', () => {
    expect(new Set(streams.map(({ line }) => line[0]!.join())).size).toBe(streams.length);
  });

  it('pour where the land says', () => {
    const at = (lng: number, lat: number) =>
      mouths.filter((mouth) => apart(mouth.at, [lng, lat]) < 15);
    // The Bicol River at its esplanade, the Naga River at Fraternidad Street, a creek at the highway.
    for (const [lng, lat, what] of [
      [123.18552, 13.61404, 'water'],
      [123.18165, 13.61785, 'water'],
      [123.19384, 13.61405, 'creek'],
    ] as const)
      expect(at(lng, lat).map(({ into }) => into)).toEqual([what]);
    // The rice fields west of Abella have no mapped water.
    expect(at(123.17386, 13.6249).map(({ into }) => into)).toEqual(['land']);
  });

  it('run down the steep road to Cararayan, and along Panganiban Drive', () => {
    const near = (place: LngLat) =>
      streams.filter(({ line }) => line.some((point) => apart(point, place) < 20));
    const steep = near([123.24497, 13.62819]).filter(({ slope }) => slope > 30);
    expect(steep.length).toBeGreaterThan(0);
    for (const { line } of steep) expect(line.at(-1)![0]).toBeLessThan(line[0]![0]);
    // Known to run like a creek in typhoons (the pack's `climate.runoff.source`).
    const drive = near([123.19912, 13.62134]).filter(({ half }) => half === 5);
    expect(Math.max(...drive.map(({ area }) => area[1]))).toBeGreaterThan(20);
  });
});
