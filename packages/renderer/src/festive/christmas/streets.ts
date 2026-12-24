/**
 * What hangs along the streets: a lantern at most gates, a garland from one gate to the next, others
 * across the street with a large star in their middle.
 */
import { clamp, type Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import type { Glow } from './parol';
import { gatesOf, ontoStage, placeOf } from './places';
import { bulb, FAR, string, type Bulbs } from './strings';

/** What lies between a street and the gates, m. */
export const VERGE = 1.4;
/** Of so many streets in seven a side has a garland. */
const GARLANDS = 5;

/** A lantern to be drawn: which it is, where, and how large. */
export type Star = { own: number; x: number; y: number; size: number; look: Glow };
/** How much a lantern at a place plays for a click, 0-1. */
export type Shows = (x: number, y: number) => number;

/** Draws the strings, and tells `hang` of the lanterns, which are over all of those. */
export function streets(
  stage: Stage,
  { night, tiles, dark }: FestiveFrame,
  shows: Shows,
  hang: (star: Star) => void,
) {
  const { wide } = stage;
  const lit = night > 0.3;
  // From afar only some of them, or it would be all lights and no city.
  const far = wide >= FAR,
    farthest = wide >= 2 * FAR;
  const share = farthest ? 0.45 : clamp(1.15 - wide / 3.2, 0.42, 0.75);
  // There are thousands of them, so they all share these.
  const bulbs: Bulbs = { night, own: 0, reach: 4 };
  const look: Glow = { night };
  const star: Star = { own: 0, x: 0, y: 0, size: 0, look };
  const put = (own: number, x: number, y: number, size: number) => {
    star.own = own;
    star.x = x;
    star.y = y;
    star.size = size;
    hang(star);
  };
  for (const tile of tiles) {
    const gates = gatesOf(tile);
    const onto = ontoStage(stage, tile);
    let out = false,
      asked = -1;
    for (let i = 0; i < gates.count; i++) {
      // Only every other pair of them, once they are within a character or two.
      if (farthest && !(gates.row[i]! & 1)) continue;
      const mx = onto.x + gates.x[i]! * onto.by,
        my = onto.y + gates.y[i]! * onto.down;
      if (!stage.sees(mx, my, 16)) continue;
      const own = gates.own[i]!,
        row = gates.row[i]!,
        large = gates.large[i]!,
        half = gates.half[i]! + VERGE,
        nx = gates.nx[i]!,
        ny = gates.ny[i]!;
      // Next to each other they have the same power.
      if (lit && i >> 3 !== asked) {
        asked = i >> 3;
        out = dark(placeOf(tile, gates, i));
      }
      const x = mx + nx * half,
        y = my + ny * half;
      const now = shows(x, y);
      look.out = bulbs.out = out;
      look.shows = bulbs.shows = now;
      look.late = row * 0.09;

      // On some streets it has one color, and on others all.
      const street = gates.street[i]! + gates.right[i]!;
      if (gates.goes[i] && street % 7 < GARLANDS && (lit || !far)) {
        const j = i + 2,
          off = gates.half[j]! + VERGE;
        const toX = onto.x + gates.x[j]! * onto.by + gates.nx[j]! * off,
          toY = onto.y + gates.y[j]! * onto.down + gates.ny[j]! * off;
        bulbs.own = row * 3;
        bulbs.make = street & 3;
        if (!far) string(stage, x, y, toX, toY, bulbs);
        else if (!out) {
          bulb(stage, x + (toX - x) * 0.35, y + (toY - y) * 0.35, street & 3, row * 2, now);
          if (!farthest)
            bulb(stage, x + (toX - x) * 0.7, y + (toY - y) * 0.7, street & 3, row * 2 + 1, now);
        }
      }
      if (gates.right[i]) {
        const over = ((row % 6) + 6) % 6;
        if (!far && (large ? over === 0 : over === 1 || over === 4)) {
          bulbs.own = row;
          bulbs.make = row & 3;
          string(stage, x, y, mx - nx * half, my - ny * half, bulbs);
        }
        if (large ? over === 0 || over === 3 : over === 1 || over === 4) {
          look.reach = large ? 11 : 7;
          put(own >> 1, mx, my, large ? 4.6 : 3);
        }
      }
      const dice = (own % 1009) / 1009;
      const size = 1.1 + 1.1 * (((own >> 3) % 89) / 89);
      // By day a star of paper of a meter is not to be seen from afar.
      if (dice > share || (!lit && size / wide < 0.4)) continue;
      look.reach = 2.4 + 1.8 * size;
      put(own, x, y, size);
    }
  }
}
