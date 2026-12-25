import { beforeEach, expect, it, vi } from 'vitest';
import type { DrawingFrame } from '../../drawings/frame';
import type { CellTargets, GL } from '../../gpu';
import type { Programs } from '../../gpu-context';
import { optionalProgram } from '../../optional-programs';
import { float } from '../../shaders/float';
import { Look } from '../farms';
import { HEDGE_TEXEL } from '../hedges';
import { PATCH } from '../plots';
import { drawStanding, highestIn } from './drawing';
import { FALLS, HEDGE_HIGH, HUT_HIGH, STANDS, tallestOf, tallGlsl, tallOf } from './heights';

vi.mock('../../optional-programs', () => ({ optionalProgram: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

const LOOKS = Object.values(Look).filter((look): look is Look => typeof look === 'number');
const block = (look: number, hedged = 0) => {
  const texels = new Uint8Array(PATCH.cols * PATCH.rows * 4);
  for (let row = 0; row < PATCH.rows; row++)
    for (let col = 0; col < 3; col++) {
      const at = (row * PATCH.cols + col * PATCH.plot) * 4;
      texels[at] = texels[at + 6] = look;
    }
  texels[HEDGE_TEXEL * 4] = hedged;
  return texels;
};

it('has crops grow to their height and stay there, and nothing else stand at all', () => {
  for (const look of LOOKS) {
    let before = 0;
    for (let tone = 0; tone <= 1.001; tone += 0.05) {
      const high = tallOf(look, tone);
      expect(high).toBeGreaterThanOrEqual(before);
      before = high;
    }
    expect(before).toBe(tallestOf(look));
  }
  for (const flat of [Look.water, Look.mud, Look.stubble, Look.stalks, Look.trash, Look.pasture])
    expect(tallestOf(flat)).toBe(0);
  // Whoever walks in it is hidden by corn, and not by rice.
  expect(tallestOf(Look.gold)).toBeLessThan(1.3);
  expect(tallestOf(Look.tassels)).toBeGreaterThan(1.8);
  for (const look of Object.keys(FALLS)) expect(tallestOf(+look)).toBeGreaterThan(0);
});

it('is the same sum in the shader', () => {
  for (const [look, { least, most }] of Object.entries(STANDS))
    expect(tallGlsl).toContain(`if (look == ${look}) return mix(${float(least)}, ${float(most)}`);
  expect(tallGlsl.match(/if \(look ==/g)).toHaveLength(Object.keys(STANDS).length);
});

it('knows the highest thing in a block', () => {
  expect(highestIn(block(Look.water))).toBe(0);
  expect(highestIn(block(Look.water, 9))).toBe(HEDGE_HIGH);
  expect(highestIn(block(Look.plumes))).toBe(tallestOf(Look.plumes));
  expect(highestIn(block(Look.yard))).toBe(HUT_HIGH.ridge);
});

it('links and draws nothing where nothing stands, or the map is flat', () => {
  const draw = (look: number) => drawStanding({} as GL, {} as Programs, {} as CellTargets, {} as DrawingFrame, [{ texels: block(look) }], {}); // prettier-ignore
  draw(Look.water);
  draw(Look.stubble);
  // Without the tilt's own targets there is nothing to draw it in.
  draw(Look.plumes);
  expect(optionalProgram).not.toHaveBeenCalled();
});
