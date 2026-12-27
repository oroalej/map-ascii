/** Streetlights as the visitor finds and switches them (power.ts). */
import type { StreetFixture } from '../life/fixtures';
import { DUSK } from '../life/lamp-day';
import { LampState } from '../life/lights';
import { awayFrom, isOn, nearer, type Sight } from '../street-heads';

export { DUSK };
export type LampFixture = Extract<StreetFixture, { kind: 'streetlight' }>;

/** How far beside its drawing a click may still be: CSS px, and m. A finger is not as sure as a mouse. */
const REACH = { mouse: 14, finger: 20, meters: 4 } as const;

/**
 * The streetlight a click is on, by its head as it is drawn, if it burns by now: by `lampDay`
 * (life/lamp-day.ts) some do, and those that don't yet are `out`. How far `off` its drawing that is,
 * CSS px, and whether right `on` it.
 */
export function lampUnder(
  fixtures: readonly StreetFixture[],
  point: readonly [number, number],
  sight: Sight,
  finger: boolean,
  lampDay: number,
): { lamp: LampFixture; off: number; on: boolean } | undefined {
  if (1 - lampDay < DUSK) return undefined;
  // From far out more would be most of the street, and the houses along it.
  let least = Math.min(finger ? REACH.finger : REACH.mouse, REACH.meters / sight.meters),
    lamp: LampFixture | undefined;
  for (const fixture of fixtures) {
    if (fixture.kind !== 'streetlight' || !isDrawn(fixture) || fixture.out) continue;
    const off = awayFrom(point, fixture, sight, least);
    if (off > least || (lamp && off === least && !nearer(point, fixture, lamp, sight))) continue;
    least = off;
    lamp = fixture;
  }
  return lamp && { lamp, off: least, on: isOn(least, sight) };
}
/** One that is broken is not. */
const isDrawn = ({ state }: LampFixture) => state !== LampState.dead;

/** When a lamp that comes on goes off and on again, ms: it is lit at first, and at last it stays so. */
const BLINKS = [60, 140, 320, 380, 700, 780] as const;
export const BLINK_MS = BLINKS[5];
/** How many times it has by `ms`: every other time it is dark. */
export const blinks = (ms: number) => BLINKS.filter((at) => ms >= at).length;
export const blinksDark = (ms: number) => blinks(ms) % 2 === 1;
