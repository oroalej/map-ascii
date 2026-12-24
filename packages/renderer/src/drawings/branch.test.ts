import { describe, expect, it } from 'vitest';
import { BRANCH, branchColors, branchPlan, branchStamp, witheredIn } from './branch';
import { Role, type Stamp } from './stamps';

const SEEDS = Array.from({ length: 12 }, (_, i) => 1 + 7919 * i);
const LIMB = { seed: 7, length: 5, width: 2.3 };
/** How big a character is where one is looked at from up close, and where it is hardly drawn, m. */
const NEAR = [0.26, 0.43] as const;
const FAR = [1.2, 2] as const;
const lines = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) =>
      String.fromCharCode(cells[(row * cols + col) * 2] || 32),
    ).join(''),
  );
const count = (stamp: Stamp, glyphs: RegExp) => lines(stamp).join('').match(glyphs)?.length ?? 0;
/** What of it is drawn, from where to where, m. */
const extent = (stamp: Stamp, [wide, tall]: readonly [number, number]) => {
  const all = lines(stamp);
  const inked = all.flatMap((line, row) =>
    [...line].flatMap((glyph, col) => (glyph === ' ' ? [] : [[col, row] as const])),
  );
  const span = (axis: 0 | 1) => {
    const at = inked.map((cell) => cell[axis]);
    return Math.max(...at) - Math.min(...at) + 1;
  };
  return [span(0) * wide, span(1) * tall] as const;
};

describe('a branch on the ground', () => {
  it('is as big as it is, however it lies and from wherever it is seen', () => {
    for (const box of [NEAR, [0.42, 0.7], [0.72, 1.2]] as const)
      for (const [angle, across, down] of [
        [0, LIMB.length, LIMB.width],
        [Math.PI, LIMB.length, LIMB.width],
        [Math.PI / 2, LIMB.width, LIMB.length],
      ] as const) {
        const [x, y] = extent(branchStamp(LIMB, angle, box), box);
        expect(Math.abs(x - across), `${box[0]} ${angle}`).toBeLessThan(1.5 * box[0] + 0.5);
        expect(Math.abs(y - down), `${box[1]} ${angle}`).toBeLessThan(1.5 * box[1] + 0.5);
      }
  });

  it('has its pale butt at one end and its leaves at the other', () => {
    for (const seed of SEEDS)
      for (const box of [NEAR, FAR]) {
        const stamp = branchStamp({ ...LIMB, seed }, 0, box);
        const roles = (role: number) =>
          Array.from({ length: stamp.cols * stamp.rows }, (_, i) => i)
            .filter((i) => stamp.cells[i * 2] && stamp.cells[i * 2 + 1] === role)
            .map((i) => i % stamp.cols);
        const [butt] = roles(Role.pale);
        const leaves = lines(stamp).flatMap((line) =>
          [...line].flatMap((glyph, col) => (/[%&",]/.test(glyph) ? [col] : [])),
        );
        expect(butt).toBeLessThan(stamp.cols / 4);
        expect(leaves.length).toBeGreaterThan(1);
        expect(Math.min(...leaves)).toBeGreaterThan(butt!);
      }
  });

  it('is full of leaves from where the whole street is in view, however long it is', () => {
    for (const seed of SEEDS)
      for (const length of [5.2, 7]) {
        const stamp = branchStamp({ ...LIMB, seed, length }, 0, [0.6, 1.2]);
        // Of its half with the twigs.
        const half = lines(stamp)
          .map((line) => line.slice(stamp.cols / 2))
          .join('');
        expect(half.replace(/[^%&"]/g, '').length).toBeGreaterThan(
          3 * half.replace(/[^-=/\\|]/g, '').length,
        );
      }
  });

  it('dries: its leaves turn and go, and the wood stays', () => {
    for (const seed of SEEDS) {
      const [fresh, half, dry] = [0, 0.6, 0.9].map((withered) =>
        branchStamp({ ...LIMB, seed }, 0.4, NEAR, withered),
      ) as [Stamp, Stamp, Stamp];
      const thick = [fresh, half, dry].map((stamp) => count(stamp, /[%&]/g));
      expect(thick[1]).toBeLessThan(thick[0]!);
      expect(thick[2]).toBeLessThan(0.4 * thick[0]!);
      expect(count(dry, /[-=/\\|]/g)).toBeGreaterThan(count(fresh, /[-=/\\|]/g));
      expect([half.cols, half.rows]).toEqual([fresh.cols, fresh.rows]);
    }
    const [leaves, bark, young] = branchColors(0);
    expect([leaves, bark, young]).toEqual([BRANCH.leaves, BRANCH.bark, BRANCH.young]);
    expect(branchColors(BRANCH.fades)).toEqual([BRANCH.dry, BRANCH.bark, BRANCH.dead]);
  });

  it('goes bit by bit in the end, and grows paler, so that nobody sees it vanish', () => {
    // A frame at a time, for as long as that takes.
    const frames = Array.from({ length: 240 }, (_, i) => witheredIn(0.9 + (0.1 * i) / 240));
    for (const seed of SEEDS) {
      const left = frames.map((withered) =>
        count(branchStamp({ ...LIMB, seed }, 0.4, [0.6, 1.2], withered), /\S/g),
      );
      const most = Math.max(...left.slice(1).map((now, i) => left[i]! - now));
      expect(Math.min(...left.slice(1).map((now, i) => left[i]! - now))).toBe(0);
      expect(most).toBeLessThanOrEqual(0.4 * left[0]!);
      expect(left.at(-1)).toBeLessThanOrEqual(0.3 * left[0]!);
    }
    const [, bark] = branchColors(0.999);
    expect(bark >> 16).toBeLessThan(0.5 * (BRANCH.bark >> 16));
    const last = branchStamp(LIMB, 0, NEAR, BRANCH.fades);
    expect(last.cells.filter((role, i) => i % 2 && role === Role.pale)).toHaveLength(0);
  });

  it('is another one for each tree, and always the same one', () => {
    const drawn = SEEDS.map((seed) => lines(branchStamp({ ...LIMB, seed }, 0, NEAR)).join('\n'));
    expect(new Set(drawn).size).toBe(SEEDS.length);
    expect(branchPlan(LIMB)).toEqual(branchPlan(LIMB));
  });
});
