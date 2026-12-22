import { describe, expect, it } from 'vitest';
import { project } from './camera';
import { classId, ROOF_PAINT_COUNT, roofClasses } from './classes';
import {
  charScale,
  INK,
  INK_TABLES,
  inkArrival,
  inkCellBits,
  inkLattice,
  inkStrength,
} from './ink';
import { INK_KEEP_SHIFT } from './life/config';
import { lifeCellBits } from './passes';
import { CROP_STAGE } from './glyphs/select';
import { INK_COLUMNS, INK_GLYPHS, INK_ROWS, Matter } from './shaders/ink';
import { roofLettersFragment } from './shaders/roof-letters';
import { themes } from './theme';

const at = { lat: 13.62, lng: 123.19 };
const view = (zoom: number, dLng = 0, dpr = 1) => ({
  camera: { ...at, lng: at.lng + dLng, zoom },
  dpr,
  width: 1280 * dpr,
  height: 800 * dpr,
});

/** Where a lattice site is on the ground, in world px at `zoom`. */
const ground = (v: ReturnType<typeof view>, spread = 1) => {
  const l = inkLattice(v, spread);
  const [x, y] = project(v.camera.lng, v.camera.lat, v.camera.zoom);
  return {
    l,
    of: (i: number, j: number) => [
      x + (l.first[0] + ((i - l.site0[0]) / l.step[0]) * l.pitch[0] - v.width / 2) / v.dpr,
      y + (l.first[1] + ((j - l.site0[1]) / l.step[1]) * l.pitch[1] - v.height / 2) / v.dpr,
    ],
  };
};

describe('the ink lattice', () => {
  it('stays on the ground as the map pans', () => {
    const a = ground(view(18.4)),
      b = ground(view(18.4, 0.0004));
    const [i, j] = b.l.site0;
    expect(i).toBeGreaterThan(a.l.site0[0]);
    for (const k of [0, 1])
      expect(Math.abs(a.of(i, j)[k]! - b.of(i, j)[k]!)).toBeLessThanOrEqual(1.01);
  });

  it('keeps every established site as rows and columns come in, one axis at a time', () => {
    const doubled = [0, 0];
    const by = 2 ** 0.05;
    for (let zoom = 16; zoom < 20.5; zoom += 0.05) {
      const a = ground(view(zoom)),
        b = ground(view(zoom + 0.05));
      const site = a.l.site0.map((s, k) => s + 8 * a.l.step[k]!) as [number, number];
      const from = a.of(...site);
      // A site keeps its index, or where its axis starts a level, takes twice it.
      const level = [0, 1].map((k) => {
        const [same, twice] = [1, 2].map((times) =>
          Math.abs(b.of(site[0] * times, site[1] * times)[k]! - from[k]! * by),
        );
        expect(Math.min(same!, twice!)).toBeLessThan(2.1);
        return twice! < same!;
      });
      expect(level[0] && level[1]).toBe(false);
      level.forEach((on, k) => (doubled[k]! += Number(on)));
    }
    for (const times of doubled) expect(times).toBeGreaterThanOrEqual(2);
  });

  it('draws characters larger as the zoom goes in, packed like type at every zoom', () => {
    let last = 0;
    for (let zoom = 15; zoom <= 21; zoom += 0.05) {
      const l = inkLattice(view(zoom));
      expect(l.char[0]).toBeGreaterThanOrEqual(last);
      last = l.char[0];
      expect(l.char[0]).toBeGreaterThanOrEqual(INK.char.size[0]);
      for (const k of [0, 1] as const) {
        // Plants stand twice as close along a row as the others do (shaders/ink.ts).
        const apart = ((l.pitch[k] / l.step[k]) * (k ? 1 : 2)) / l.char[k];
        // Established ones never touch, and a gap wide enough for another has one coming in.
        expect(apart * 2).toBeGreaterThanOrEqual(1);
        if (apart * 2 > INK.arrive[1]) expect(l.fade[k]).toBe(1);
        if (l.step[k] === 2) expect(l.fade[k]).toBeLessThanOrEqual(INK.minFade);
      }
    }
    expect(charScale(16)).toBe(1);
    expect(charScale(18)).toBeCloseTo(INK.char.grow ** 2);
    expect(charScale(24)).toBe(INK.char.most);
  });

  it('covers the screen past its edges at every zoom and density, with a bounded count', () => {
    for (const zoom of [15.2, 16, 17.5, 18.99, 21])
      for (const dpr of [1, 1.5, 2]) {
        const v = view(zoom, 0, dpr);
        const l = inkLattice(v);
        for (const k of [0, 1] as const) {
          expect(l.first[k]).toBeLessThanOrEqual(-l.pitch[k] * (INK.margin - 1));
          expect(l.first[k] + l.pitch[k] * l.sites[k]).toBeGreaterThan([v.width, v.height][k]!);
        }
        // Sharper screens draw the same characters sharper, not more of them.
        expect(l.sites[0] * l.sites[1]).toBeLessThan(INK.sites * 1.1);
        expect(l.char[0] / dpr).toBeCloseTo(inkLattice(view(zoom)).char[0]);
        // A lower tier draws fewer, of the same size.
        const fewer = inkLattice(v, 1.2);
        expect(fewer.char).toEqual(l.char);
        expect(fewer.sites[0] * fewer.sites[1]).toBeLessThanOrEqual(l.sites[0] * l.sites[1]);
      }
  });

  it('draws no more on a wall of a screen, nor any larger', () => {
    const wall = (zoom: number) => ({ ...view(zoom), width: 5120, height: 2880 });
    for (const zoom of [15.5, 16.4, 17.1, 17.5, 17.9]) {
      const l = inkLattice(wall(zoom));
      expect(l.sites[0] * l.sites[1]).toBeLessThan(INK.sites * 1.1);
    }
    // A large window shows more of the city, not bigger letters.
    for (const zoom of [16, 18, 19.6, 21])
      expect(inkLattice(wall(zoom)).char).toEqual(inkLattice(view(zoom)).char);
  });

  it('comes in with the zoom, and with time when it first draws', () => {
    expect(inkArrival(0)).toBe(0);
    expect(inkArrival(INK.arriveMs)).toBe(1);
    expect(inkStrength(14)).toBe(0);
    expect(inkStrength(15.5)).toBeCloseTo(0.5);
    expect(inkStrength(18)).toBe(1);
  });
});

describe('what carries ink', () => {
  it('gives every surface its characters, and lets them show over the cells', () => {
    const { matter, keep } = INK_TABLES;
    expect(matter[0]).toBe(Matter.bare);
    expect(matter[classId('grass')]).toBe(Matter.grass);
    expect(matter[classId('tree_crown')]).toBe(Matter.crown);
    expect(matter[classId('water_river')]).toBe(Matter.water);
    for (const cls of roofClasses) expect(matter[classId(cls)]).toBe(Matter.roof);
    // Streets stay clear for traffic.
    expect(matter[classId('road_major')]).toBe(Matter.none);
    for (let i = 1; i < matter.length; i++)
      if (matter[i] !== Matter.none) expect(keep[i]).toBeLessThan(1);
  });

  it('hands the glyph pass each share over its cell bits, and leaves fields whole without blades', () => {
    const field = classId('farmland'),
      grass = classId('grass');
    const share = (stage: number, id: number) => (inkCellBits(stage)[id]! >> INK_KEEP_SHIFT) / 127;
    expect(share(CROP_STAGE.growing, field)).toBeCloseTo(INK_TABLES.keep[field]!, 1);
    expect(share(CROP_STAGE.flooded, field)).toBe(1);
    expect(share(CROP_STAGE.flooded, grass)).toBeCloseTo(INK_TABLES.keep[grass]!, 1);
    inkCellBits(-1).forEach((bits, id) =>
      expect(bits & ((1 << INK_KEEP_SHIFT) - 1)).toBe(lifeCellBits[id]),
    );
  });

  it('fits its atlas, and has a paint for every number a roof can hold', () => {
    expect(INK_GLYPHS.length + 1).toBeLessThanOrEqual(INK_COLUMNS * INK_ROWS);
    for (const theme of [themes.dark, themes.light])
      expect(theme.roofPaints).toHaveLength(ROOF_PAINT_COUNT);
    expect(roofLettersFragment).toContain(`u_roofs[${ROOF_PAINT_COUNT}]`);
  });
});
