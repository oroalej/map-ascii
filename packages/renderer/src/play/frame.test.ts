import { describe, expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { createPlayFrame } from './frame';

describe('play meters', () => {
  const places: [lng: number, lat: number][] = [
    [120, 14],
    [-70.5, -33.4],
    [10.75, 59.9],
    [0, 0],
  ];

  it('begin at the fixed spot, with north up the screen', () => {
    for (const [lng, lat] of places) {
      const frame = createPlayFrame(lng, lat);
      const at = frame.toMeters(lng, lat);
      expect(Math.hypot(at.x, at.y)).toBeLessThan(1e-6);
      expect(frame.toMeters(lng + 0.001, lat).x).toBeGreaterThan(0);
      expect(frame.toMeters(lng, lat + 0.001).y).toBeLessThan(0);
    }
  });

  it('come back as the place they were', () => {
    for (const [lng, lat] of places) {
      const frame = createPlayFrame(lng, lat);
      for (const [dx, dy] of [
        [0, 0],
        [0.03, -0.04],
        [-0.2, 0.15],
      ] as const) {
        const [backLng, backLat] = frame.toLngLat(frame.toMeters(lng + dx, lat + dy));
        expect(backLng).toBeCloseTo(lng + dx, 10);
        expect(backLat).toBeCloseTo(lat + dy, 10);
      }
      for (const at of [
        { x: 0, y: 0 },
        { x: 1234.5, y: -987.6 },
        { x: -15000, y: 15000 },
      ]) {
        const back = frame.toMeters(...frame.toLngLat(at));
        expect(back.x).toBeCloseTo(at.x, 6);
        expect(back.y).toBeCloseTo(at.y, 6);
      }
    }
  });

  it('are as long as the meters of a tile there', () => {
    const tile = { z: 16, x: 54613, y: 30190 };
    const middle = { x: 2048, y: 2048 };
    const frame = createPlayFrame(...tileToLngLat(tile, middle));
    const at = frame.toMeters(...tileToLngLat(tile, { x: 3048, y: 1048 }));
    expect(at.x).toBeCloseTo(1000 * metersPerUnit(tile), 6);
    expect(at.y).toBeCloseTo(-1000 * metersPerUnit(tile), 6);
  });
});
