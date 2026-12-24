/** The ground a carnival stands on, the bulbs strung round it, which run, and its gate. */
import { dimmed, mix, On, type Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import type { Stand } from './lanes';
import { fill, outOf, placed, put, type Mark } from './place';
import { RIDES } from './rides';

/** Bulbs hang so many m from each other. */
const BULBS = 1.8;
/** Where its gate is on its southern side, from its middle, and half as wide, m. */
const GATE = 2 / 9,
  GATE_WIDE = 4;
/** Where that is on the lot, m to the right and down. */
export const gateOf = ({ half: [wide, tall] }: Stand) => [GATE * wide, tall] as const;

/** Trodden bare: nothing grows there, so what stands on it stands apart. */
export function ground(stage: Stage, lot: Stand, night: number) {
  const place = placed(stage, lot.at, lot.angle);
  // At night it takes on the color of whatever ride shines on it (rides.ts `shine`).
  const dark = night > 0.3;
  const bare: Mark = [' ', 0],
    earth: Mark = ['.', dark ? 0xb8a084 : 0x5c4e38],
    straw: Mark = [dark ? ':' : ',', dark ? 0xa08a70 : 0x74603e];
  if (night > 0.05) stage.glow(place.x, place.y, 1.1 * Math.hypot(...lot.half), 0xffb468, 0.4 * night); // prettier-ignore
  const empty = dark ? 0.52 : 0.7;
  fill(stage, place, lot.half, (_u, _v, col, row) => {
    const grain = stage.grain(col, row, 57);
    return grain < empty ? bare : grain < 0.88 ? earth : straw;
  });
}

export function lamps(stage: Stage, lot: Stand, { time, night }: FestiveFrame) {
  const place = placed(stage, lot.at, lot.angle);
  const [wide, tall] = lot.half;
  const on = night > 0.3 ? On.lit : 0;
  const step = Math.floor(time * 2);
  const [gate] = gateOf(lot);
  const each = Math.max(BULBS, 2 * stage.wide);
  const bright = [RIDES.gold, RIDES.red, RIDES.gold, RIDES.teal] as const;
  const string = (from: readonly [number, number], to: readonly [number, number], n: number) => {
    const [a, b] = [outOf(place, ...from), outOf(place, ...to)];
    stage.line(a, b, night > 0.3 ? 0x7a6448 : 0x8d7a5e, { on });
    const count = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / each));
    for (let i = 0; i <= count; i++) {
      const runs = (((i + n - step) % 4) + 4) % 4 === 0;
      const ink = bright[i & 3]!;
      stage.mark(a[0] + ((b[0] - a[0]) * i) / count, a[1] + ((b[1] - a[1]) * i) / count, '*', runs ? 0xfff6d8 : dimmed(ink, night > 0.3 ? 0.05 : 0.35), on); // prettier-ignore
    }
  };
  string([-wide, -tall], [wide, -tall], 0);
  string([wide, -tall], [wide, tall], 1);
  string([wide, tall], [gate + GATE_WIDE, tall], 2);
  string([gate - GATE_WIDE, tall], [-wide, tall], 3);
  string([-wide, tall], [-wide, -tall], 0);
  // Two posts, and a beam of lamps from one to the other.
  for (let i = -1; i <= 1; i++) {
    const v = tall + i * 0.8;
    for (let u = gate - GATE_WIDE; u <= gate + GATE_WIDE; u += Math.max(0.8, stage.wide)) {
      const bulb = Math.floor(u / Math.max(0.8, stage.wide)) + i + step;
      put(stage, place, u, v, [bulb & 1 ? '*' : '=', bulb & 1 ? mix(RIDES.gold, 0xffffff, 0.6) : RIDES.red, on]); // prettier-ignore
    }
  }
}
