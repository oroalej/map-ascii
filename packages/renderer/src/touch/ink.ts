/** What the touches of the ground share: how much ground a character covers, and how marks fade. */
import { asciiBox } from '../ascii';
import { metersPerCssPx } from '../grid';
import type { TouchedGround } from './ground';
import type { TouchScene } from './touches';

/** Ground meters in a character, across and down, at the zoom of the click. */
export function characterMeters(
  { at: [lng, lat] }: Pick<TouchedGround, 'at'>,
  { zoom }: Pick<TouchScene, 'zoom'>,
): [number, number] {
  const perPx = metersPerCssPx({ lng, lat, zoom });
  const [wide, tall] = asciiBox(zoom, 1);
  return [wide * perPx, tall * perPx];
}

/** What is left of a color at each step on its way out. */
const STEPS = [1, 0.64, 0.4] as const;
/** A color 0xRRGGBB, `step` steps dimmer: whole steps, as a character has no half light. */
export function faded(color: number, step: number): number {
  const share = STEPS[Math.min(STEPS.length - 1, Math.max(0, step))]!;
  return [16, 8, 0].reduce(
    (out, shift) => out * 256 + Math.round(((color >> shift) & 255) * share),
    0,
  );
}

/** So far from one to the other. */
export const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;

/** Quick at first, then slower, 0-1; `sharp` 1 is even. */
export const easeOut = (t: number, sharp = 2) => 1 - (1 - Math.min(1, Math.max(0, t))) ** sharp;
