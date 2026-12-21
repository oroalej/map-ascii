import { describe, expect, it } from 'vitest';
import { project } from './camera';
import { classId, ROOF_PAINT_COUNT, roofClasses } from './classes';
import { INK, INK_TABLES, inkArrival, inkCellBits, inkLattice, inkStrength } from './ink';
import { INK_KEEP_SHIFT } from './life/config';
import { lifeCellBits } from './passes';
import { CROP_STAGE } from './glyphs/select';
import { INK_COLUMNS, INK_GLYPHS, INK_ROWS, inkVertex, Matter } from './shaders/ink';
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
      x + (l.first[0] + (i - l.site0[0]) * l.pitch[0] - v.width / 2) / v.dpr,
      y + (l.first[1] + (j - l.site0[1]) * l.pitch[1] - v.height / 2) / v.dpr,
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

  it('keeps every site across a whole zoom level', () => {
    const before = ground(view(18 - 1e-9)),
      after = ground(view(18));
    const [i, j] = before.l.site0;
    // The level's own sites are fully in before it ends; the next one's aren't drawn until they show.
    expect(before.l.fade).toBeCloseTo(1);
    expect(after.l).toMatchObject({ fade: 1, whole: true });
    expect(before.l.pitch[0]).toBeCloseTo(after.l.pitch[0], 3);
    for (const k of [0, 1])
      expect(Math.abs(before.of(i, j)[k]! - after.of(i, j)[k]!)).toBeLessThanOrEqual(1.01);
  });

  it("puts the next level's sites between the ones already there", () => {
    const coarse = ground(view(18)),
      fine = ground(view(18.2));
    expect(fine.l.whole).toBe(false);
    const [i, j] = coarse.l.site0;
    const grown = 2 ** 0.2;
    for (const k of [0, 1])
      expect(
        Math.abs(coarse.of(i + 9, j + 9)[k]! - fine.of(2 * i + 18, 2 * j + 18)[k]! / grown),
      ).toBeLessThanOrEqual(1.01);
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
        expect(inkLattice(v, 1.8).sites[0]).toBeLessThan(l.sites[0] * 1.2);
      }
  });

  it('draws no more on a wall of a screen, and keeps its sites still there as it zooms', () => {
    const wall = (zoom: number) => ({ ...view(zoom), width: 5120, height: 2880 });
    for (const zoom of [17.1, 17.5, 17.9]) {
      const l = inkLattice(wall(zoom));
      expect(l.sites[0] * l.sites[1]).toBeLessThan(INK.sites * 1.1);
    }
    const a = inkLattice(wall(17.3)),
      b = inkLattice(wall(17.6));
    expect(b.pitch[0] / a.pitch[0]).toBeCloseTo(2 ** 0.3, 5);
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
    expect(inkVertex).toContain(`u_roofs[${ROOF_PAINT_COUNT}]`);
  });
});
