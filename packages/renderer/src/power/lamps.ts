/** Streetlights as the visitor finds and switches them (power.ts). */
import type { StreetFixture } from '../life/fixtures';
import { DUSK } from '../life/lamp-day';
import { LampState } from '../life/lights';

export { DUSK };
export type LampFixture = Extract<StreetFixture, { kind: 'streetlight' }>;

/**
 * The streetlight nearest to a point, within `reach` cells across and down, if it burns by now: by
 * `lampDay` (life/lamp-day.ts) some do, and those that don't yet are `out`.
 */
export function lampUnder(
  fixtures: readonly StreetFixture[],
  point: readonly [number, number],
  toCell: (lng: number, lat: number) => [number, number],
  reach: readonly [number, number],
  lampDay: number,
): LampFixture | undefined {
  if (1 - lampDay < DUSK) return undefined;
  const [x, y] = toCell(...point);
  let nearest = 1,
    found: LampFixture | undefined;
  for (const fixture of fixtures) {
    // One that is broken is not drawn.
    if (fixture.kind !== 'streetlight' || fixture.state === LampState.dead || fixture.out) continue;
    const [u, v] = toCell(...(fixture.style === 'lantern' ? fixture.base : fixture.tip));
    const away = Math.max(Math.abs(u - x) / reach[0], Math.abs(v - y) / reach[1]);
    if (away > nearest) continue;
    nearest = away;
    found = fixture;
  }
  return found;
}

/** When a lamp that comes on goes off and on again, ms: it is lit at first, and at last it stays so. */
const BLINKS = [60, 140, 320, 380, 700, 780] as const;
export const BLINK_MS = BLINKS[5];
/** How many times it has by `ms`: every other time it is dark. */
export const blinks = (ms: number) => BLINKS.filter((at) => ms >= at).length;
export const blinksDark = (ms: number) => blinks(ms) % 2 === 1;
