/** The ground a carnival stands on, the bulbs strung round it, which run, and its gate. */
import { dimmed, mix, On, type Stage } from '../../scenes/stage';
import { swung, yields } from '../shelter';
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
export function ground(stage: Stage, lot: Stand, night: number, wet = 0, time = 0) {
  const place = placed(stage, lot.at, lot.angle);
  // At night it takes on the color of whatever ride shines on it (rides.ts `shine`).
  const dark = night > 0.3;
  const bare: Mark = [' ', 0],
    earth: Mark = ['.', dark ? 0xb8a084 : 0x5c4e38],
    straw: Mark = [dark ? ':' : ',', dark ? 0xa08a70 : 0x74603e];
  if (night > 0.05) stage.glow(place.x, place.y, 1.1 * Math.hypot(...lot.half), 0xffb468, 0.4 * night); // prettier-ignore
  const empty = dark ? 0.52 : 0.7;
  fill(stage, place, lot.half, (u, v, col, row) => {
    const grain = stage.grain(col, row, 57);
    if (wet > 0.15) {
      // Where the ground is lowest water stands, more of it the longer it rains, and has the lamps in it.
      const deep = Math.sin(u * 0.62 + 2.1 * Math.sin(v * 0.31)) + Math.sin(v * 0.47 + 1.8 * Math.sin(u * 0.4)); // prettier-ignore
      if (deep > 1.9 - 0.75 * wet) {
        const at = Math.floor(v / 5) + Math.floor(u / 6);
        const glints = stage.dice(at & 0xffff, 63) < 0.6 && stage.grain(col, row, 64 + (Math.floor(time * 1.4 + grain * 8) & 15)) < 0.4; // prettier-ignore
        return dark && glints
          ? ['~', dimmed(MIRRORS[at & 3]!, 0.25), On.lit]
          : [grain < 0.5 ? '~' : '-', dark ? 0x35507c : 0x5f86ac, dark ? On.lit : 0];
      }
    }
    return grain < empty ? bare : grain < 0.88 ? earth : straw;
  });
}

/** What the puddles have of the lamps over them. */
const MIRRORS = [RIDES.gold, RIDES.red, RIDES.teal, RIDES.pink] as const;
/** Of its bulbs a storm puts out so many. */
const FAILS = 0.7;

export function lamps(stage: Stage, lot: Stand, frame: FestiveFrame, out = false) {
  const { time, weather } = frame;
  const night = out ? 0 : frame.night;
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
    const [sx, sy] = weather.cover ? swung(frame, time, n * 3, 1.6) : [0, 0];
    const count = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / each));
    for (let i = 0; i <= count; i++) {
      if (out || yields(n * 256 + (i >> 2), 188, FAILS * weather.gale)) continue;
      // They hang from pole to pole, eight of them to each.
      const slack = Math.sin(((i % 8) / 8) * Math.PI);
      const runs = (((i + n - step) % 4) + 4) % 4 === 0;
      const ink = bright[i & 3]!;
      stage.mark(a[0] + ((b[0] - a[0]) * i) / count + sx * slack, a[1] + ((b[1] - a[1]) * i) / count + sy * slack, '*', runs ? 0xfff6d8 : dimmed(ink, night > 0.3 ? 0.05 : 0.35), on); // prettier-ignore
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
