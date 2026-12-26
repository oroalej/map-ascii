/**
 * The packed grandstand of a sports meet, from above: between two stairs sits a school with its color,
 * and a wave of raised arms goes along with whoever leads down the straight.
 */
import type { RuntimeVenue } from '@atlas/shared';
import { frameAt, standSide } from '../../gatherings/oval';
import { sample } from '../../life/random';
import { isMark } from '../../scenes/people';
import { dimmed, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { yields } from '../shelter';
import { RAINCOATS, raincoatsOf, UMBRELLAS, umbrellasOf, type FestiveWeather } from '../weather';
import { TEAMS } from './field';

/** How full it is, and how many wear the color of the school they are for. */
const FULL = 0.86,
  LOYAL = 0.72;
/** How far apart its stairs are, m (gatherings/ground.ts), and how much of the edge above and below nobody sits on. */
const AISLE = 13,
  EDGE = 1;
const SHIRTS: readonly Ink[] = [0xf4f6fa, 0xe4d8c4, 0x9fb8f0, 0xf0b0b8, 0xb8d890];
const HAIR: readonly Ink[] = [0x9a7c68, 0x86665a, 0xb08c68];
/** How far on either side of a runner they are on their feet, m. */
const WAVES = 11;

/** Which school sits there, so far along it, m from its middle. */
export const blockAt = (along: number, long: number) =>
  Math.floor((along + long / 2) / AISLE) % TEAMS.length;

export type Cheers = {
  /** Where along the stand a runner passes, m, or a click has sent a wave through it from, and how far that has come. */
  passes?: number | undefined;
  wave?: { from: number; gone: number } | undefined;
  /** The school whose runner has won, and how much of that is left, 0-1. */
  won?: number | undefined;
  joy: number;
  /** How lively all of them are, 0-1. */
  lively: number;
};

export function drawCrowd(
  stage: Stage,
  { stand, track }: RuntimeVenue,
  weather: FestiveWeather,
  { passes, wave, won, joy, lively }: Cheers,
): { sits: boolean; covered: boolean } {
  const seen = { sits: false, covered: false };
  const middle = stage.spot(stand.center);
  const reach = Math.hypot(stand.length_m, stand.depth_m) / 2;
  if (!stage.sees(...middle, reach + 60)) return seen;
  const side = standSide({ stand, track } as RuntimeVenue);
  const frame = frameAt(middle, track.bearing);
  // As its tiers are drawn (gatherings/ground.ts).
  const from = stage.roofAt(0, 0, stand.height_m);
  const grown = stage.roofAt(1, 0, stand.height_m)[0] - from[0];
  const [mx, my] = stage.roofAt(...middle, stand.height_m);
  const { wide, tall, cols, rows } = stage;
  const single = isMark(stage);
  /** Characters from one to the next: a head between two shoulders, and a gap. */
  const each = single ? 1 : 4;
  const far = reach * grown;
  const [left, right] = [Math.floor((mx - far) / wide), Math.ceil((mx + far) / wide)];
  const [top, bottom] = [Math.max(0, Math.floor((my - far) / tall)), Math.min(rows, Math.ceil((my + far) / tall))]; // prettier-ignore
  // They keep their seats as the map is moved: counted from the middle, not from the screen's edge.
  const home = [Math.floor(mx / wide), Math.floor(my / tall)] as const;
  const [coats, brollies] = [raincoatsOf(weather), umbrellasOf(0.6, weather)];
  const clap = stage.beat(4);

  for (let row = top; row < bottom; row++)
    for (let n = Math.ceil((left - home[0]) / each); home[0] + n * each < right; n++) {
      const col = home[0] + n * each;
      if (col < -1 || col > cols) continue;
      const [x, y] = frame.back(((col + 0.5) * wide - from[0]) / grown, ((row + 0.5) * tall - from[1]) / grown); // prettier-ignore
      if (Math.abs(x) > stand.depth_m / 2 - EDGE || Math.abs(y) > stand.length_m / 2 - 0.5)
        continue;
      const stairs = (y + stand.length_m / 2) % AISLE;
      if (stairs < Math.max(1.4, single ? tall : 0.7 * tall)) continue;
      const own = ((n & 127) << 7) | ((row - home[1]) & 127);
      const dice = sample(own, 1, 711);
      if (dice > FULL || yields(own, 713, 0.35 * weather.cover + 0.65 * weather.gale)) continue;
      seen.sits = true;
      const team = blockAt(y, stand.length_m);
      const loyal = sample(own, 2, 711) < LOYAL;
      let coat = loyal ? TEAMS[team]! : SHIRTS[own % SHIRTS.length]!;
      if (sample(own, 3, 711) < coats) coat = RAINCOATS[own & 3]!;
      const passed = passes !== undefined && Math.abs(y - passes) < WAVES;
      const waved = wave && Math.abs(Math.abs(y - wave.from) - wave.gone) < 4;
      const cheers = won === team && joy > 0;
      const share = waved ? 1 : passed ? 0.75 : cheers ? 0.8 : 0.05 + 0.12 * lively;
      // Each has moments of their own, but in a wave.
      const up = sample(own, waved ? 5 : 16 + ((clap >> 1) & 255), 715) < share && (waved || !((clap + own) & 1) || passed); // prettier-ignore
      if (sample(own, 4, 711) < brollies) {
        const ink = UMBRELLAS[own & 7]!;
        seen.covered = true;
        if (single) stage.set(col, row, 'O', ink, On.roofs);
        else for (const [i, glyph] of ['(', '*', ')'].entries()) stage.set(col + i - 1, row, glyph, ink, On.roofs); // prettier-ignore
        continue;
      }
      // From tier to tier one row is a little darker than the next, or they were one mass.
      const deep = n & 1 ? coat : dimmed(coat, 0.16);
      if (single) {
        stage.set(col, row, up ? 'Y' : 'o', up ? mix(coat, 0xffffff, 0.35) : deep, On.roofs);
        continue;
      }
      stage.set(col - 1, row, up ? '\\' : '#', up ? mix(coat, 0xffffff, 0.3) : deep, On.roofs);
      stage.set(col, row, side > 0 || dice < 0.5 ? '@' : 'o', HAIR[own % HAIR.length]!, On.roofs);
      stage.set(col + 1, row, up ? '/' : '#', up ? mix(coat, 0xffffff, 0.3) : dimmed(deep, 0.2), On.roofs); // prettier-ignore
    }
  return seen;
}
