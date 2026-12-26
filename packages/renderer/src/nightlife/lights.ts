/**
 * What hangs over a front and what rises from it: strings of bulbs from the wall to the poles at the
 * curb and back, and the smoke of a grill. Both are characters over the ground (touch/touches.ts), as
 * high as they are where the map leans; the light that the bulbs throw is one of all others by night
 * (screens/sources.ts).
 */
import { mixed } from '../drawings/movers/looks';
import { sample } from '../life/random';
import type { WindNow } from '../life/wind';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Front } from './fronts';

const STRINGS = {
  /** The poles at the curb, m from it, and so far apart along the front at most. */
  curb: 0.5,
  apart: 5,
  /** How high it hangs, and how much lower in the middle, m. */
  high: 3.3,
  sags: 0.6,
  /** From one bulb to the next, m, or so many characters. */
  bulbs: 1.1,
  characters: 2,
  /** One in so many places has them in colors. */
  colorful: 0.35,
} as const;
const WARM = [0xfff2c4, 0xffe6a0] as const,
  COLORS = [0xff7a6a, 0xffeca8, 0x7ae89a, 0x7ac4ff] as const,
  WIRE = 0x9a8a62,
  OUT = 0x6c6c66;

const SMOKE = {
  /** How many wisps are over a grill, how long one is there, s, and how high and far it gets, m. */
  wisps: 9,
  life: 5.5,
  climbs: 3.6,
  drifts: [1.2, 4.5],
  /** From the coals up. */
  marks: ['(', '~', 's', "'", '.'],
  colors: [0xc9b8a4, 0x57534f],
  high: 1,
} as const;
const TAGS = { colorful: 61, starts: 62, wavers: 63 } as const;

/** What the light of a front is, 0-1 a color, and how far it reaches, m. */
export type NightLight = {
  at: readonly [number, number];
  reach: number;
  bright: number;
  color: readonly [number, number, number];
};
const AMBER = [1, 0.76, 0.42] as const,
  ROSE = [1, 0.5, 0.55] as const;
/**
 * Up close it is no brighter than the people in it; from afar, `wide` m a character, it is most of what is
 * seen of a place. Some bars have the red of a sign, and everywhere else it is as warm as the bulbs.
 */
export function lightOf({ own, kind, plot, half, deep }: Front, wide: number): NightLight {
  const color = kind === 'bar' && own % 5 < 2 ? ROSE : AMBER;
  return {
    at: plot.at(0, deep * 0.55),
    reach: half + 3,
    bright: Math.min(2, Math.max(1.05, 0.5 + 1.1 * wide)),
    color,
  };
}

type Mark = { glyph: string; x: number; y: number; up: number; color: number; glows: boolean };
/** The string of a front, m east and south of its middle: up and down between the wall and its poles. */
function hang(front: Front, lit: boolean, wide: number, tall: number): Mark[] {
  const { own, half, deep, plot } = front;
  const { curb, apart, high, sags, bulbs, characters, colorful } = STRINGS;
  const count = Math.max(2, Math.ceil((2 * half) / apart));
  const corners = Array.from({ length: count + 1 }, (_, i) => {
    const [x, y] = [-half + (2 * half * i) / count, i % 2 ? curb : deep - 0.2];
    const [wx, wy] = plot.way;
    return [x * wx - y * wy, x * wy + y * wx] as const;
  });
  const colors = sample(own, 0, TAGS.colorful) < colorful ? COLORS : WARM;
  const marks: Mark[] = [];
  let nth = 0,
    carry = 0;
  for (let i = 1; i < corners.length; i++) {
    const [[ax, ay], [bx, by]] = [corners[i - 1]!, corners[i]!];
    const [dx, dy] = [bx - ax, by - ay];
    const long = Math.hypot(dx, dy) || 1;
    // The wire is a character after another, and a bulb takes the place of some.
    const steps = Math.max(1, Math.round(Math.max(Math.abs(dx) / wide, Math.abs(dy) / tall)));
    const slope = Math.abs(dy / tall) / Math.max(Math.abs(dx / wide), 1e-6);
    const wire = slope < 0.4 ? '-' : slope > 2.5 ? '|' : dx * dy < 0 ? '/' : '\\';
    const every = Math.max(characters, Math.round(bulbs / (long / steps)));
    for (let k = i > 1 ? 1 : 0; k <= steps; k++) {
      const share = k / steps;
      const up = high - sags * 4 * share * (1 - share);
      const bulb = carry++ % every === 0;
      const color = bulb ? (lit ? colors[nth++ % colors.length]! : OUT) : WIRE;
      if (bulb || every > 2) marks.push({ glyph: bulb ? 'O' : wire, x: ax + dx * share, y: ay + dy * share, up, color, glows: bulb && lit }); // prettier-ignore
    }
  }
  return marks;
}

const hung = new WeakMap<Front, { key: string; marks: readonly Mark[] }>();
export function strings(front: Front, lit: boolean, id: number): LiveTouch {
  return {
    ...{ id, age: 0, at: front.plot.middle, seconds: Infinity, layer: 'flood' },
    draw({ wide, tall, mark }: Pen) {
      const key = `${lit}/${wide.toFixed(3)}`;
      let one = hung.get(front);
      if (one?.key !== key) hung.set(front, (one = { key, marks: hang(front, lit, wide, tall) }));
      for (const { glyph, x, y, up, color, glows } of one!.marks)
        mark(glyph, x / wide, y / tall, color, glows, up);
    },
  };
}

export function smoke(
  front: Front,
  time: number,
  wind: WindNow | undefined,
  id: number,
): LiveTouch {
  // prettier-ignore
  const { own, plot, grill } = front;
  return {
    ...{ id, age: 0, at: plot.at(...grill!), seconds: Infinity, layer: 'over' },
    draw({ wide, tall, mark }: Pen) {
      const { wisps, life, climbs, drifts, marks, colors, high } = SMOKE;
      const { dir, strength } = wind ?? { dir: [1, 0], strength: 0 };
      // Of a small one a few are enough.
      const count = wide > 1.2 ? 4 : wisps;
      for (let i = 0; i < count; i++) {
        const turn = time / life + i / count + sample(own, 0, TAGS.starts);
        const age = turn % 1;
        const off = age * (drifts[0] + drifts[1] * Math.min(1, strength));
        const aside = Math.sin(5 * age + 6 * sample(own + i, Math.floor(turn), TAGS.wavers)) * age * 0.9; // prettier-ignore
        const [x, y] = [dir[0] * off - dir[1] * aside, dir[1] * off + dir[0] * aside];
        mark(marks[Math.floor(age * marks.length)]!, x / wide, y / tall, mixed(...colors, age), false, high + climbs * Math.sqrt(age)); // prettier-ignore
      }
    },
  };
}
