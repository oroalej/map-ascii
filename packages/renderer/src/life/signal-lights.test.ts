import { expect, it } from 'vitest';
import { LifeBuilder } from './geometry';
import { packFixtures, tileFixtures, updateFixtureSignals, type StreetFixture } from './fixtures';
import { signalState } from './signals';

it('points mapped curb fixtures outward along each road approach', () => {
  const b = new LifeBuilder();
  b.signal({ x: 2000, y: 2000 }, 8, 45, 135, true);
  const fixtures = tileFixtures({ z: 16, x: 33000, y: 32000 }, b.finish());
  for (const [i, fixture] of fixtures.entries()) {
    const bearing = i < 2 ? 45 : 135;
    const sign = i % 2 === 0 ? -1 : 1;
    const dx = (fixture.right[0] - fixture.base[0]) * Math.cos((fixture.base[1] * Math.PI) / 180);
    const dy = -(fixture.right[1] - fixture.base[1]);
    const length = Math.hypot(dx, dy);
    expect(dx / length).toBeCloseTo(sign * Math.sin((bearing * Math.PI) / 180), 4);
    expect(dy / length).toBeCloseTo(-sign * Math.cos((bearing * Math.PI) / 180), 4);
  }
});

it('shows its phase in its own cell alone, and throws no light on the ground', () => {
  // A lens is seen from far off, but aims along the road: under a tenth of a lux gets to the ground.
  const signal: StreetFixture = {
    kind: 'signal',
    base: [20.5, 20.5],
    tip: [21.5, 20.5],
    forward: [21.5, 20.5],
    right: [20.5, 21.5],
    seed: 7,
    group: 'a',
    midBlock: false,
  };
  const grid = { cols: 50, rows: 50, cellWidth: 5, cellHeight: 9, toCell: (x: number, y: number): [number, number] => [x, y] }; // prettier-ignore
  const packed = packFixtures(new Uint8Array(50 * 50 * 4), grid, [signal], 19, () => 300, 0);
  const own = (20 * 50 + 20) * 4;
  for (const [info, color] of (['red', 'amber', 'green'] as const).entries()) {
    const clock = Array.from({ length: 100 }, (_, i) => i).find(
      (t) => signalState(7, t).a === color,
    )!;
    updateFixtureSignals(packed, clock);
    expect(packed.texels[own + 2]).toBe(info);
    expect(updateFixtureSignals(packed, clock)).toBe(false);
    expect(packed.texels.some((byte, at) => byte > 0 && (at < own || at > own + 3))).toBe(false);
  }
});
