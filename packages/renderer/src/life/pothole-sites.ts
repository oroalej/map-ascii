/**
 * Where the street has holes on a day (SPEC.md §4 "Potholes"). They come before the repair crew does:
 * each opens some days or months ahead of its visit (road-repair-sites.ts), only grows, and is under
 * the new asphalt from that day on. So the streets a crew is on its way to are rough and those it
 * comes from are smooth, any day can be told without the days before it, and every visitor finds the
 * same ones.
 */
import { between } from '../math';
import { sample } from './random';
import { spotIn } from './crew-look';
import { laneOf, PIT } from './road-repair';
import { lookedAround, visits, type Rules, type Section } from './road-repair-sites';
import type { TileLife } from './simulate';

export const POTHOLE_SITES = {
  /** From how many days before the crew comes there can be holes, if it wasn't there since. */
  lead: 200,
  /** So many m of new asphalt have room for one hole each; and how many of those have one, 0-1. */
  slot: 2,
  share: 0.7,
  /** How rough a stretch is, as a share of that, from one row of sections to the next. */
  rough: [0.3, 1.2],
  /** How many days one takes until it is as large as it gets, and how large it opens, 0-1. */
  grows: 45,
  opens: 0.45,
  /** How large it gets, m along the street and across; most are among the smaller ones. */
  length: [0.7, 2],
  width: [0.6, 1.5],
  /** How far it keeps from the edge of the asphalt that is to cover it, and from the next one, m: the
   * asphalt round it is broken too. */
  rim: 0.25,
  apart: 0.5,
} as const;

export type Pothole = {
  /** Of the hole, not of the day. */
  id: string;
  seed: number;
  section: Section;
  /** Its middle, in the tile's units, and the way of its lane: x east and y south. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  /** Its line, which way its lane goes, and from where to where it is, m from that lane's start. */
  line: number;
  side: 1 | -1;
  from: number;
  to: number;
  /** m right of the center line, its edges. */
  across: readonly [inner: number, outer: number];
  /** How large it is on that day, m. */
  length: number;
  width: number;
  /** How deep it is, 0-1: the larger, the deeper. */
  depth: number;
};

const TAGS = { rough: 41, slot: 42, lead: 43, month: 44, large: 45, shape: 46, along: 47, across: 48, id: 49 } as const; // prettier-ignore

/** When the crew comes to each section of a tile, day by day, within a window of days. */
type Visits = { from: number; to: number; rules: Rules; of: Map<Section, number[]> };
const seen = new WeakMap<TileLife['geo'], Visits>();
/** How many days either way a window reaches past the day it is made for, so that it lasts a while. */
const SPAN = 60;
export function visitsOf(life: TileLife, day: number, rules: Rules): Visits['of'] {
  const [before, after] = [day - POTHOLE_SITES.lead, day + POTHOLE_SITES.lead];
  const saved = seen.get(life.geo);
  if (
    saved &&
    saved.from <= before &&
    saved.to >= after &&
    saved.rules.share === rules.share &&
    saved.rules.kept.routes === rules.kept.routes &&
    saved.rules.kept.targets === rules.kept.targets
  )
    return saved.of;
  const [from, to] = [before - SPAN, after + SPAN],
    of: Visits['of'] = new Map();
  for (const { day, section } of visits(life, [from, to], rules)) {
    const days = of.get(section);
    if (days) days.push(day);
    else of.set(section, [day]);
  }
  seen.set(life.geo, { from, to, rules: { share: rules.share, kept: { ...rules.kept } }, of });
  return of;
}

const monthOf = (day: number) => new Date(day * 86_400_000).getUTCMonth();

/**
 * The holes of a tile on a day, in no order. `finished`: whether that day's crew is done, and what it
 * came for is under the new asphalt. `months` is how many open in each, 0-1. There are none until it
 * is known where the crews go (`lookedAround`).
 */
export function holesOn(
  life: TileLife,
  day: number,
  finished: boolean,
  { months, ...rules }: Rules & { months: readonly number[] },
): Pothole[] {
  const out: Pothole[] = [];
  if (!lookedAround(life)) return out;
  const { lead, slot, share, rough, grows, opens, rim, apart } = POTHOLE_SITES;
  const seedOfTile = (life.tile.x * 73_856_093) ^ (life.tile.y * 19_349_663);
  for (const [section, days] of visitsOf(life, day, rules)) {
    const i = days.findIndex((visit) => visit > day || (visit === day && !finished));
    if (i < 0) continue;
    const next = days[i]!,
      last = days[i - 1] ?? -Infinity;
    // Where the crew comes often, they have less time to open.
    const wait = Math.min(lead, next - last);
    if (next - day > wait) continue;
    const { seed, dig, width: street, line, at, side } = section;
    // Neighbors in a row are as rough as each other, and each has a little of its own.
    const wears = between(rough, sample(seedOfTile, section.row, TAGS.rough)) * share;
    const slots = Math.floor(dig / slot);
    const { lane, width: asphalt } = laneOf(street);
    for (let n = 0; n < slots; n++) {
      // Each visit has holes of its own.
      const own = (tag: number) => sample(seed ^ Math.imul(next, 0x9e3779b1), n, tag);
      if (own(TAGS.slot) >= wears) continue;
      const opened = next - Math.ceil(between([0.05, 0.95], own(TAGS.lead) ** 0.7) * wait);
      if (opened > day) continue;
      if (own(TAGS.month) >= months[monthOf(opened)]!) continue;
      const large = own(TAGS.large) ** 2,
        shape = own(TAGS.shape);
      const grown = opens + (1 - opens) * Math.min(1, (day - opened) / grows);
      // As large as it gets: where it is doesn't change while it grows.
      const [longest, widest] = [
        between(POTHOLE_SITES.length, large * 0.75 + shape * 0.25),
        Math.min(
          between(POTHOLE_SITES.width, large * 0.75 + (1 - shape) * 0.25),
          asphalt - 2 * rim,
        ),
      ];
      const [length, width] = [longest * grown, widest * grown];
      // Inside its slot, and inside the asphalt to come. Most lie where the outer wheels go.
      const pitch = dig / slots,
        slack = Math.max(0, (pitch - longest - apart) / 2);
      const along = PIT - dig / 2 + pitch * (n + 0.5) + (own(TAGS.along) * 2 - 1) * slack;
      const free = Math.max(0, asphalt / 2 - rim - widest / 2);
      const across = lane + free * (1 - 2 * own(TAGS.across) ** 1.6);
      const total = life.lineLength(line) / life.perMeter;
      const middle = (side > 0 ? at : total - at) + along;
      out.push({
        id: `pothole/${life.tile.x}/${life.tile.y}/${seed}/${next}/${n}`,
        seed: Math.floor(own(TAGS.id) * 0x1_0000_0000),
        section,
        ...spotIn(section, life, [along, across]),
        ...{ hx: section.hx, hy: section.hy, line, side },
        ...{ from: middle - length / 2, to: middle + length / 2 },
        across: [across - width / 2, across + width / 2],
        ...{ length, width, depth: 0.35 + 0.65 * large * grown },
      });
    }
  }
  return out;
}
