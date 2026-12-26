import { uprightStreetAngle } from './label-layout';
import { describe, expect, it } from 'vitest';
import {
  createOverlay,
  placeLabels,
  resetOverlay,
  rotatedLabelVertices,
  VIS_STEPS,
} from './labels';
import { CROWN_LIGHT, crownLight } from './glyphs/select';

describe('rotated street names', () => {
  const candidate = {
    id: 1,
    text: 'General Luna Street',
    rank: 4,
    col: 30,
    row: 15,
    mode: 'rotated' as const,
    angle: Math.PI / 2,
    runCells: 30,
  };
  it('rotates whole glyphs, rather than stacking upright letters', () => {
    const overlay = createOverlay(60, 30);
    expect(placeLabels(overlay, [candidate], () => 2)).toHaveLength(1);
    expect(overlay.rotated).toHaveLength(1);
    expect(overlay.glyphs.every((c) => c === 0)).toBe(true);
    const vertices = rotatedLabelVertices(overlay.rotated, 10, 18);
    expect(vertices.length).toBeGreaterThan(0);
    const quad = vertices.slice(30, 60); // the first character, after the one at the end
    expect(Math.abs(quad[0]! - quad[10]!)).toBeCloseTo(18 * 1.4); // its height and halo span screen x
    expect(quad[1]).toBeCloseTo(quad[11]!);
    expect(Math.abs(quad[6]! - quad[1]!)).toBeCloseTo(10); // baseline now runs along screen y
  });
  it('normalizes road directions to readable angles', () => {
    for (const a of [-7, -Math.PI, -Math.PI / 2, 0, 2, Math.PI, 7]) {
      const b = uprightStreetAngle(a);
      expect(b).toBeGreaterThanOrEqual(-Math.PI / 2);
      expect(b).toBeLessThan(Math.PI / 2);
      expect(Math.abs(Math.sin(a - b))).toBeLessThan(1e-12);
    }
  });
  it('waits where its street is too short, unless asked for, and respects label collisions', () => {
    const overlay = createOverlay(60, 30);
    placeLabels(overlay, [{ ...candidate, runCells: 5 }], () => 2);
    expect(overlay.rotated).toHaveLength(0);
    expect(overlay.glyphs.every((c) => c === 0)).toBe(true);
    const asked = { focus: [candidate.id] };
    placeLabels(overlay, [{ ...candidate, runCells: 5 }], () => 2, undefined, 1.8, asked);
    expect(overlay.rotated).toHaveLength(0);
    expect(overlay.glyphs.some((c) => c > 1)).toBe(true);
    resetOverlay(overlay);
    const placed = placeLabels(
      overlay,
      [candidate, { ...candidate, id: 2, text: 'A competing road' }],
      () => 2,
    );
    expect(overlay.rotated).toHaveLength(1);
    expect(placed[0]!.id).toBe(1);
  });
  it('clears rotated quads on reuse and fades a name as a whole', () => {
    const overlay = createOverlay(60, 30);
    placeLabels(overlay, [{ ...candidate, vis: 0.4 }], () => 2);
    const codes = (vis: number) =>
      [...rotatedLabelVertices([{ ...overlay.rotated[0]!, vis }], 10, 18)].filter(
        (_, i) => i % 5 === 4,
      );
    const [part, full] = [codes(0.4), codes(1)];
    expect(part).toHaveLength(full.length);
    part.forEach((code, i) => {
      expect(Math.floor(code / VIS_STEPS)).toBe(Math.floor(full[i]! / VIS_STEPS));
      expect((code % VIS_STEPS) / (VIS_STEPS - 1)).toBeCloseTo(0.4, 2);
    });
    resetOverlay(overlay);
    expect(overlay.rotated).toHaveLength(0);
  });
});

it('lights a rounded tree crown through its interior, with a shaded far side', () => {
  const sun: [number, number, number] = [-1, 0, 1];
  expect(crownLight(-0.5, 0, sun)).toBeGreaterThan(crownLight(0.5, 0, sun));
  expect(crownLight(0, 0, sun)).toBeGreaterThan(crownLight(0.95, 0, sun));
  expect(crownLight(0.5, 0, [1, 0, 1])).toBeCloseTo(crownLight(-0.5, 0, sun));
});

it('lights a crown dark at its rim, and never above the map', () => {
  const sun: [number, number, number] = [-1, 0, 1];
  expect(crownLight(0, 0, sun) / crownLight(0.98, 0, sun)).toBeGreaterThan(1.4);
  // Trees differ a little, in brightness and not in hue.
  expect(crownLight(0, 0, sun, 0)).toBeLessThan(crownLight(0, 0, sun, 2));
  for (let x = -1; x <= 1; x += 0.1)
    for (let y = -1; y <= 1; y += 0.1)
      for (const s of [sun, [1, 0, 1], [0, 0, 1], [0, 1, 0.1]])
        for (const tint of [0, 1, 2]) {
          const light = crownLight(x, y, s, tint);
          expect(light).toBeLessThanOrEqual(CROWN_LIGHT.max);
          expect(light).toBeGreaterThan(0.1);
        }
});
