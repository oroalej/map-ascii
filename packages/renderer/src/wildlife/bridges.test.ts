import { describe, expect, it } from 'vitest';
import type { LifeGeometry } from '../life/geometry';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { lngLatToTile } from '../raster/tile-space';
import { Bridges } from './bridges';
import type { WildScene } from './scene';

const tile = { z: 16, x: 55200, y: 30250 };
const M = 1 / 110_574;
const [LNG, LAT] = [123.225, 13.655];
/** A joint across a road that goes north, 10 m wide. */
const joint = [-5, 5].flatMap((x) => {
  const { x: tx, y } = lngLatToTile(tile, LNG + x * M, LAT);
  return [tx, y];
});
const tiles = (joints?: number[]): LifeTile[] => [
  { tile, life: { ...(joints && { joints: Float32Array.from(joints) }) } as LifeGeometry } as LifeTile, // prettier-ignore
];
const here = tiles(joint);
const scene = (agents: VisibleAgent[], more: Partial<WildScene> = {}) =>
  ({
    ...{ agents, tiles: here, clock: 100, rain: 0, sunAltitude: 40 },
    ...{ bounds: [LNG - 0.01, LAT - 0.01, LNG + 0.01, LAT + 0.01] },
    ...more,
  }) as unknown as WildScene;
const car = (north: number, id = 7, east = 0) =>
  ({ kind: 'vehicle', vehicle: 'car', inspectionId: id, lng: LNG + east * M, lat: LAT + north * M }) as VisibleAgent; // prettier-ignore

describe('Bridges', () => {
  /** What is heard of a car that is so far on at each look, m. */
  const drive = (way: number[], east = 0, more?: Partial<WildScene>) => {
    const bridges = new Bridges();
    return way.map((north) => bridges.update(scene([car(north, 7, east)], more)).cues?.length ?? 0);
  };
  const way = Array.from({ length: 16 }, (_, i) => i - 7.6);

  it('slaps once under the front wheels, and once under the rear ones', () => {
    const heard = drive(way);
    expect(heard.reduce((a, b) => a + b)).toBe(2);
    expect(heard.indexOf(1)).toBeLessThan(way.findIndex((north) => north > 0));
    expect(heard.lastIndexOf(1)).toBeGreaterThan(way.findIndex((north) => north > 0));
  });

  it('is silent beside the road, while a car stands there, and where there is no bridge', () => {
    expect(drive(way, 9).some(Boolean)).toBe(false);
    expect(drive([-1.3, -1.3, -1.3, -1.3]).some(Boolean)).toBe(false);
    expect(drive(way, 0, { tiles: tiles() }).some(Boolean)).toBe(false);
    // One that is somewhere else at the next look has not driven there.
    expect(drive([-20, -19, 20, 21]).some(Boolean)).toBe(false);
  });

  it('has somebody take a picture of the river now and then, by day and when it is dry', () => {
    const pictures = (more: Partial<WildScene>) => {
      const bridges = new Bridges();
      let count = 0;
      for (let clock = 100; clock < 1500; clock++) {
        const walker = { kind: 'person', inspectionId: clock >> 3, lng: LNG, lat: LAT + 2 * M };
        const { changed } = bridges.update(scene([walker as VisibleAgent], { clock, ...more }));
        if (changed) expect(changed.get(0)!.emoji!.mood).toBe('photo');
        if (changed) count++;
      }
      return count;
    };
    expect(pictures({})).toBeGreaterThan(0);
    expect(pictures({ rain: 0.4 })).toBe(0);
    expect(pictures({ sunAltitude: -20 })).toBe(0);
  });
});
