import { describe, expect, it } from 'vitest';
import { letter } from '../shaders/drawings';
import {
  firstForm,
  formPart,
  FORMS,
  frondForm,
  LEAVES,
  leafyForm,
  SHEET,
  stampOf,
  stampPart,
  STAMPS,
} from './foliage';

const { size } = FORMS;
/** A form's texel at a place, radii from the trunk. */
const at = (texels: Uint8Array, x: number, y: number) => {
  const [i, j] = [x, y].map((v) => Math.floor(((v / FORMS.reach + 1) / 2) * size));
  return [...texels.subarray(4 * (j! * size + i!), 4 * (j! * size + i!) + 4)];
};

describe('leafy forms', () => {
  it('are full in the middle, and end about a radius from the trunk', () => {
    for (const sort of ['leafy', 'umbrella', 'dense'] as const)
      for (let seed = 1; seed < 9; seed++) {
        const form = leafyForm(seed, sort);
        for (let k = 0; k < 16; k++) {
          const [x, y] = [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)];
          expect(at(form, 0.4 * x, 0.4 * y)[0]).toBeLessThan(128);
          expect(at(form, 1.15 * x, 1.15 * y)[0]).toBeGreaterThan(128);
        }
      }
  });

  it('face away from it along their rim', () => {
    const form = leafyForm(3, 'leafy');
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const [r, nx, ny] = form.subarray(4 * (j * size + i));
        if (Math.abs(r! - 128) > 5) continue;
        expect(Math.hypot(nx! - 128, ny! - 128)).toBeGreaterThan(100);
      }
  });

  it('are none alike', () => {
    const first = Array.from({ length: 8 }, (_, i) => formPart(i).texels.join());
    expect(new Set(first).size).toBe(8);
  });
});

it('a frond says how far off its rib is, and how far out along it', () => {
  const form = frondForm([{ x: 0, y: 0, way: 0, long: 1, bend: () => 0, leaf: () => 0.1 }]);
  const [near, far] = [at(form, 0.2, 0.05), at(form, 0.9, 0.05)];
  expect(near[0]).toBeCloseTo(255 * 0.55, -1);
  expect([near[1], near[2]]).toEqual([128, 255]);
  expect(near[3]).toBeLessThan(far[3]!);
  // Beside its leaves only the rib counts, and past that nothing.
  expect(at(form, 0.5, -0.2)[3]).toBeGreaterThan(128);
  expect(at(form, 0.5, 0.6)[3]).toBe(0);
});

describe('the sheet', () => {
  it('has a place for every form', () => {
    expect(firstForm('bamboo')).toBeLessThan(SHEET.forms);
    const { x, y, width, height } = formPart(SHEET.forms - 1);
    expect(x + width).toBeLessThanOrEqual(SHEET.width);
    expect(y + height).toBeLessThanOrEqual(stampPart().y);
  });

  it('keeps every stamp within its own characters', () => {
    const sizes = Object.values(STAMPS).flat();
    expect(sizes.length * 8).toBeLessThanOrEqual(SHEET.width);
    for (const art of sizes) {
      const lines = art.split('\n');
      expect(lines.length).toBeLessThanOrEqual(6);
      expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(8);
    }
    const { width, height, texels } = stampPart();
    const drawn = texels.filter((value, i) => i % 4 === 3 && value > 0).length;
    const written = sizes.join('').replace(/\s/g, '').length + LEAVES.flat().join('').length;
    expect(drawn).toBe(written);
    expect(height * width * 4).toBe(texels.length);
  });

  it('stands a stamp on the middle of its last row', () => {
    const { width, height, texels } = stampPart();
    const glyph = (stamp: number, column: number, up: number) =>
      texels[4 * ((height - 2 - up) * width + stamp * 8 + column) + 3];
    expect(glyph(stampOf('pot', 2), 4, 0)).toBe(letter('u'));
    expect(glyph(stampOf('palm0'), 4, 2)).toBe(letter('*'));
  });

  it('has four of every leaf, in the shade, between and in the sun', () => {
    for (const tones of LEAVES) expect(tones.map((leaves) => leaves.length)).toEqual([4, 4, 4]);
  });
});
