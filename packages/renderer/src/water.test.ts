import { describe, expect, it } from 'vitest';
import { project } from './camera';
import { inkCellBits, inkLattice } from './ink';
import { classId } from './classes';
import { INK_KEEP_SHIFT, WAKE } from './life/config';
import type { VisibleAgent } from './life/simulate';
import { VEHICLES } from './life/vehicles';
import type { Programs } from './gpu-context';
import { WAKES } from './shaders/water';
import { packWakes, wakesDrawn, WATER, waterDrawn, waterRows, waterSky } from './water';

const camera = { lat: 13.62, lng: 123.19, zoom: 19 };
const view = (zoom: number, dLng = 0, dpr = 1) => ({
  camera: { ...camera, lng: camera.lng + dLng, zoom },
  dpr,
  width: 1280 * dpr,
  height: 800 * dpr,
});
const rowsAt = (v: ReturnType<typeof view>) => waterRows(v, inkLattice(v).char);

describe("the water's rows", () => {
  it('stay on the ground as the map pans', () => {
    const place = (v: ReturnType<typeof view>) => {
      const { base, gap, offset } = rowsAt(v);
      const [x] = project(v.camera.lng, v.camera.lat, v.camera.zoom);
      // The screen's left edge, in world px, from the letter it falls in.
      return [base[0] * gap[0] + offset[0], x * v.dpr - v.width / 2];
    };
    for (const v of [view(19), view(19, 0.0007), view(17.3, 0, 1.5)]) {
      const [found, edge] = place(v);
      expect(found).toBeCloseTo(edge!, 3);
    }
  });

  it('never stand closer than a letter needs, nor twice that apart, at any zoom', () => {
    for (let zoom = 15; zoom <= 21; zoom += 0.05)
      for (const dpr of [1, 1.5]) {
        const least = inkLattice(view(zoom, 0, dpr)).char[0] * WATER.letter;
        const { gap, fine, offset } = rowsAt(view(zoom, 0, dpr));
        expect(gap[0]).toBeGreaterThanOrEqual(least * 0.999);
        expect(gap[0]).toBeLessThan(least * 2.001);
        expect(fine).toBeGreaterThanOrEqual(0);
        expect(fine).toBeLessThanOrEqual(1);
        for (const i of [0, 1]) {
          expect(offset[i]).toBeGreaterThanOrEqual(0);
          expect(offset[i]).toBeLessThan(gap[i]!);
        }
      }
  });

  it('hand over to the rows between them without a jump', () => {
    let last = rowsAt(view(16));
    let handovers = 0;
    for (let zoom = 16; zoom <= 20; zoom += 0.001) {
      const now = rowsAt(view(zoom));
      if (now.gap[0] < last.gap[0] * 0.75) {
        handovers++;
        expect(last.fine).toBeGreaterThan(0.97);
        expect(now.fine).toBe(0);
        expect(now.gap[0]).toBeCloseTo(last.gap[0] / 2, 1);
      }
      last = now;
    }
    expect(handovers).toBeGreaterThan(1);
  });
});

/** Cells of 5 x 7 px, a metre to four px either way. */
const cellDev = { w: 5, h: 7 };
const toCell = (lng: number, lat: number): [number, number] => [(lng * 4) / 5, (lat * 4) / 7];
const boat = (x: number, y: number, heading: number, more: Partial<VisibleAgent> = {}) =>
  ({
    kind: 'boat',
    vehicle: 'banca',
    lng: x,
    lat: y,
    ahead: [x + Math.cos(heading), y + Math.sin(heading)],
    wake: 1,
    ...more,
  }) as VisibleAgent;
const pack = (agents: VisibleAgent[]) =>
  packWakes(
    agents,
    toCell,
    { width: 1200, height: 800, cellDev },
    { shiftX: 0, shiftY: 0 },
    { origin: [100, 200], step: [1.25, 1.75] },
  );

describe('packWakes', () => {
  it("starts at the bow, along the boat's heading in px, whatever the cells' shape", () => {
    for (const heading of [0, 0.7, 2.4]) {
      const { boats, hulls, waves, count } = pack([boat(100, 50, heading)]);
      expect(count).toBe(1);
      const { length, width } = VEHICLES.banca;
      const [x, y, ax, ay] = boats;
      expect(ax).toBeCloseTo(4 * Math.cos(heading), 3);
      expect(ay).toBeCloseTo(4 * Math.sin(heading), 3);
      expect(x).toBeCloseTo(400 + (ax! * length) / 2, 2);
      expect(y).toBeCloseTo(200 + (ay! * length) / 2, 2);
      expect([hulls[0], hulls[1]]).toEqual([length, Math.fround(width)]);
      expect(hulls[2]).toBe(WAKE.length.banca);
      // The bow on the ground, which holds the foam still as the boat leaves it.
      expect(waves[0]).toBeCloseTo(100 + x! / 4, 2);
      expect(waves[1]).toBeCloseTo(200 + y! / 4, 2);
    }
  });

  it('skips what leaves no wake and what is out of sight, and keeps to its room', () => {
    expect(
      pack([
        boat(100, 50, 0, { wake: undefined }),
        boat(100, 50, 0, { ahead: undefined }),
        boat(100, 50, 0, { vehicle: 'car' as VisibleAgent['vehicle'] }),
        boat(900, 50, 0),
      ]).count,
    ).toBe(0);
    // Its bow is past the edge, but the wake still reaches back into view.
    expect(pack([boat(305, 50, 0)]).count).toBe(1);
    expect(pack(Array.from({ length: WAKES + 5 }, () => boat(100, 50, 0))).count).toBe(WAKES);
  });

  it('is longer and stronger behind a faster boat', () => {
    const fast = pack([boat(100, 50, 0)]);
    const [reach, strength, waves] = [fast.hulls[2]!, fast.hulls[3]!, fast.waves[2]!];
    const slow = pack([boat(100, 50, 0, { wake: 0.3 })]);
    expect(slow.hulls[2]).toBeLessThan(reach);
    expect(slow.hulls[3]).toBeLessThan(strength);
    expect(slow.waves[2]).toBeLessThan(waves);
  });
});

describe('the sky in the water', () => {
  const v = { width: 1280, height: 800, dpr: 1 };
  it('holds the moon by night, and the sun’s glare by day', () => {
    expect(waterSky(v, 0, 0.8, 0, 10).u_sky[0]).toBeCloseTo(0.8);
    expect(waterSky(v, 1, 0.8, 0.5, 10).u_sky).toEqual([0, 0.5]);
    expect(waterSky(v, 0, 0, 0, 10).u_sky).toEqual([0, 0]);
  });
  it('keeps the moon wide enough for its letters', () => {
    expect(waterSky(v, 0, 1, 0, 24).u_disc[2]).toBeGreaterThan(waterSky(v, 0, 1, 0, 10).u_disc[2]);
  });
});

it('leaves the cells their own glyphs and wakes until it draws them itself', () => {
  const linked = (...names: string[]) =>
    ({ optional: new Map(names.map((name) => [name, { info: {} }])) }) as unknown as Programs;
  expect(waterDrawn(linked('water field'))).toBe(false);
  expect(waterDrawn(linked('water field', 'water'))).toBe(true);
  expect(wakesDrawn(linked('water field', 'water'))).toBe(false);
  expect(wakesDrawn(linked('water field', 'water', 'wake'))).toBe(true);
  const keep = (name: string, water: boolean) =>
    (inkCellBits(-1, water)[classId(name)]! >>> INK_KEEP_SHIFT) / 127;
  expect(keep('water_river', false)).toBeGreaterThan(0.2);
  expect(keep('water_river', true)).toBe(0);
  // A stream is too thin for the surface: its strokes stay.
  expect(keep('water_stream', true)).toBeGreaterThan(0.8);
  expect(keep('grass', true)).toBe(keep('grass', false));
});
