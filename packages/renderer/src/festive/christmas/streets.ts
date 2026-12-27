/**
 * What hangs along the streets: a star lantern at a gate here and there, and garlands across the
 * street with a large one in their middle, each with room round it. From afar it is a sparse glitter.
 */
import { clamp, type Stage } from '../../scenes/stage';
import { swung } from '../shelter';
import type { FestiveFrame } from '../types';
import type { Glow } from './parol';
import { gatesOf, ontoStage, placeOf } from './places';
import { failed, FAR, makeOf, string, type Bulbs } from './strings';

/** What lies between a street and the gates, m. */
export const VERGE = 1.4;
/** A garland for every so many gates along a street, those of the larger ones and of the others. */
const LARGER = 6,
  SMALLER = 9;
/** What share of the gates has a lantern: as many as one can tell apart, and by fours fewer from afar. */
const NEAR = 0.16,
  GLITTER = 0.5;
/** How far a storm swings a garland's middle, and a lantern on its hook, m. */
const SWINGS = 2.2;
export const SWAYS = 1.5;
const NONE = [0, 0] as const;
/** So many characters across at the least, or it would not be a star. */
const STAR = 2.75;

/** A lantern to be drawn: which it is (`key` where many share their `own`), where, and how large. */
export type Star = { own: number; key?: number; x: number; y: number; size: number; look: Glow };
/** How much a lantern at a place plays for a click, 0-1. */
export type Shows = (x: number, y: number) => number;

/** Draws the garlands, and tells `hang` of the lanterns, which are over all of those; `quiet` has only glitter. */
export function streets(
  stage: Stage,
  frame: FestiveFrame,
  shows: Shows,
  hang: (star: Star) => void,
  quiet = false,
) {
  const { wide } = stage;
  const { night, tiles, dark, time, weather } = frame;
  const { gale, cover } = weather;
  const lit = night > 0.3;
  // From afar only a few of them, or it would be all lights and no city.
  const far = quiet || wide >= FAR;
  const share = far
    ? GLITTER / (quiet ? 7 : 1) / Math.max(1, wide / 4)
    : NEAR * clamp(1.5 - wide / 2, 0.45, 1);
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
      const own = gates.own[i]!,
        dice = (own % 1009) / 1009;
      if (far && dice > share) continue;
      const mx = onto.x + gates.x[i]! * onto.by,
        my = onto.y + gates.y[i]! * onto.down;
      if (!stage.sees(mx, my, 16)) continue;
      const row = gates.row[i]!,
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

      if (far) {
        if (lit && !failed(own, gale)) put(own, x, y, 0);
        continue;
      }
      if (gates.right[i]) {
        const each = large ? LARGER : SMALLER;
        if (((row % each) + each) % each === gates.street[i]! % each) {
          bulbs.own = row;
          bulbs.make = makeOf(gates.street[i]!);
          bulbs.out = out || failed(own, gale);
          bulbs.swing = cover ? swung(frame, time, own, SWINGS) : undefined;
          string(stage, x, y, mx - nx * half, my - ny * half, bulbs);
          if (large) {
            look.reach = 8;
            look.star = true;
            look.out = bulbs.out;
            const [dx, dy] = bulbs.swing ?? NONE;
            put(own >> 1, mx + dx, my + dy, Math.max(2.2, STAR * wide));
            look.out = out;
            look.star = false;
          }
        }
      }
      // One of a meter or two is not to be seen by day from where it takes no three characters.
      if (dice > share || (!lit && wide > 1.6)) continue;
      const size = 0.9 + (((own >> 3) % 89) / 89) * 0.5;
      look.reach = 3 + size;
      look.out = out || failed(own, gale, 0.3);
      const [dx, dy] = cover ? swung(frame, time, own, SWAYS) : NONE;
      put(own, x + dx, y + dy, wide > 1.6 ? 0 : Math.max(size, STAR * wide));
    }
  }
}
