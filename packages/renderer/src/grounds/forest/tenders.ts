/**
 * Who looks after a young forest (SPEC.md §4 "A young forest"): early in the morning and late in the
 * day they come in by the gate with a can, go along a row from tree to tree, and leave again.
 */
import type { EmojiMood, YoungForest } from '@atlas/shared';
import type { Ground, Spot } from '../../fields/land';
import { shower } from '../../fields/crews/growers';
import { less, plus, unit, Way } from '../../fields/way';
import { Paint } from '../../life/vehicles';
import { walkFlap } from '../../life/people';
import { sample } from '../../life/random';
import type { VisibleAgent } from '../../life/simulate';
import { apart } from '../../math';
import type { LiveTouch } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from '../../wildlife/scene';
import { poseAlong, Rounds, type Out, type Round, type Stop } from '../rounds';
import { footpath } from './index';
import { PLANTED, plantedTrees, rowsOf } from './planted';

export const TEND = {
  far: 3.2,
  many: 6,
  every: 760,
  pace: [0.85, 1.05],
  stride: 0.65,
  /** Between such minutes of the day they set out, and how many of them, 0-1; nobody does while it rains. */
  hours: [[5 * 60, 8.8 * 60], [15.3 * 60, 18 * 60]], // prettier-ignore
  share: 0.85,
  rain: 0.03,
  /** Each goes along so many trees of a row, at least so many if there are such rows, and gives every so many of them water, for so long, s, from so far beside them, m. */
  most: 12,
  least: 6,
  trees: 2,
  waters: 7,
  beside: 1.1,
  shows: { every: 31, lasts: 2.8 },
  waves: 2.8,
  near: [1.4, 2.5],
} as const;
const Dice = { row: 1, starts: 2, comes: 3, shows: 4, mood: 5 } as const;
const TAG = 0x7f02;
const SHIRTS = [Paint.white, Paint.green, Paint.sky, Paint.yellow, Paint.white] as const;
type Tender = Out<'waters'>;

/** Trees of a row, from its start on: how far along it and to the right of the first row each is, m. */
type Row = readonly Spot[];
/** The rows with something in them to water: saplings, as long as there are any. */
export function rowsToTend(forest: YoungForest): Row[] {
  const { on } = rowsOf(forest);
  const all = plantedTrees(forest, forest.seen);
  const small = all.filter(({ crown }) => crown <= PLANTED.sapling);
  const rows = new Map<number, Spot[]>();
  for (const { row, at } of small.length ? small : all) {
    const there = rows.get(row) ?? [];
    rows.set(row, there);
    there.push([...on(at)]);
  }
  const long = [...rows.values()].filter((row) => row.length >= TEND.least);
  return long.length ? long : [...rows.values()];
}

/** Along the footpath, across to a row, along that from tree to tree, and back the same way. */
export function tendingOf(
  forest: YoungForest,
  rows: readonly Row[],
  meters: (at: readonly [number, number]) => Spot,
  id: number,
  trip: number,
): Round<'waters'> {
  const { back } = rowsOf(forest);
  const path = footpath(forest, meters);
  const row = rows[Math.floor(sample(id, trip, Dice.row) * rows.length)]!;
  const first = Math.floor(sample(id, trip, Dice.starts) * Math.max(1, row.length - TEND.most));
  const trees = row.slice(first, first + TEND.most).filter((_, i) => i % TEND.trees === 0);
  // Between two rows, so nobody walks over a tree.
  const beside = trees.map(([u, v]) => meters(back([u, v + TEND.beside])));
  const joins = plus(path[1]!, less(path[2]!, path[1]!), 0.5);
  if (apart(beside[0]!, joins) > apart(beside.at(-1)!, joins)) beside.reverse();
  const before = [...path.slice(0, 2), joins];
  const way = new Way([...before, ...beside, joins, path[1]!, path[0]!]);
  const stops = beside.map((_, i): Stop<'waters'> => ({ along: way.far[before.length + i]!, lasts: TEND.waters, does: 'waters' })); // prettier-ignore
  return { way, stops };
}

function treesFrom(forest: YoungForest, meters: (at: readonly [number, number]) => Spot): Spot {
  const { back } = rowsOf(forest);
  return unit(less(meters(back([0, -1])), meters(back([0, 0]))));
}

export class Tenders implements Troop {
  /**
   * Each with the way from somebody in a row to its trees. Who goes round in it is worked out when it
   * is first in view: for that every tree has to be found.
   */
  private readonly forests: readonly {
    ring: LngLat[];
    trees: Spot;
    rounds: () => Rounds<'waters'> | undefined;
    clear: () => void;
  }[];
  private rain = 0;
  private poked: LngLat | undefined;
  private waved: { id: number; since: number } | undefined;
  private heard = new Map<number, string>();

  constructor(
    forests: readonly YoungForest[],
    private readonly ground: Ground,
  ) {
    const meters = (at: readonly [number, number]) => ground.meters(at);
    this.forests = forests.map((forest, i) => {
      let rows: Row[] | undefined;
      const rounds = new Rounds<'waters'>({
        ...{ tag: TAG + i, many: TEND.many, every: TEND.every, pace: TEND.pace },
        round: (_, id, trip) => tendingOf(forest, rows!, meters, id, trip),
        sets: (began, id, trip) =>
          this.rain < TEND.rain &&
          TEND.hours.some(([from, to]) => began >= from && began < to) &&
          sample(id, trip, Dice.comes) < TEND.share,
      });
      // Nobody waters what isn't there yet.
      const own = () => ((rows ??= rowsToTend(forest)).length ? rounds : undefined);
      return { ring: forest.ring, trees: treesFrom(forest, meters), rounds: own, clear: () => rounds.clear() }; // prettier-ignore
    });
  }

  update(scene: WildScene): Wild {
    const { wide, bounds, clock, time, minutes, midnight, storm, rain } = scene;
    const poked = this.poked && this.ground.meters(this.poked);
    this.poked = undefined;
    if (!this.forests.length || wide > TEND.far || storm) return {};
    this.rain = rain;
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const heard = new Map<number, string>();
    for (const { ring, trees, rounds: roundsOf } of this.forests) {
      const rounds = ring.some((at) => inside(bounds, at, 160)) && roundsOf();
      if (!rounds) continue;
      for (const one of rounds.on(time, minutes, midnight === undefined)) {
        const { id, slot, trip, round, along, stop } = one;
        const { at, way } = poseAlong(round.way, along);
        const [lng, lat] = this.ground.lngLat(at);
        if (!inside(bounds, [lng, lat], 4)) continue;
        const waters = stop >= 0;
        const faces = waters ? trees : way;
        const flap = waters ? 0 : walkFlap(along, TEND.stride);
        if (poked && apart(at, poked) < Math.max(TEND.near[0], TEND.near[1] * wide)) this.waved = { id, since: time }; // prettier-ignore
        const emoji = this.shows(one, time);
        added.push({
          ...{ kind: 'person', lng, lat, ahead: this.ground.lngLat(plus(at, faces)) },
          ...{ flap, drawSeed: id, stays: true },
          fieldLabel: waters ? 'Watering young trees (simulated)' : 'Caretaker of the forest (simulated)', // prettier-ignore
          people: [{ figure: 'adult', kind: 'farmer', paint: SHIRTS[slot % SHIRTS.length]!, lateral: 0, back: 0, flap }], // prettier-ignore
          ...(emoji && { emoji }),
        });
        if (!waters) continue;
        touches.push({ id, at: [lng, lat], age: 0, seconds: Infinity, layer: 'over', draw: shower(id, clock, faces) }); // prettier-ignore
        const now = `${trip}/${stop}`;
        heard.set(id, now);
        const before = this.heard.get(id);
        if (before !== undefined && before !== now) cues.push({ kind: 'sprinkle', id, lng, lat });
      }
    }
    // Whoever walks to the next tree is still known.
    for (const { drawSeed } of added)
      if (!heard.has(drawSeed!)) heard.set(drawSeed!, this.heard.get(drawSeed!) ?? '');
    this.heard = heard;
    return { added, touches, cues };
  }

  private shows({ id, stop, trip }: Tender, time: number): VisibleAgent['emoji'] {
    const { waved } = this;
    if (waved?.id === id && time >= waved.since && time - waved.since < TEND.waves)
      return { id: `forest/${id}/${waved.since}`, subject: 'person', mood: 'wave', poke: true };
    const own = 5 * sample(id, 0, Dice.shows);
    const turn = Math.floor(time / TEND.shows.every + own);
    if (time - (turn - own) * TEND.shows.every > TEND.shows.lasts || sample(id, turn, Dice.shows) > 0.5) return undefined; // prettier-ignore
    const moods: readonly EmojiMood[] = stop >= 0 ? ['sapling', 'sapling', 'relaxed'] : ['sapling', 'hot', 'working']; // prettier-ignore
    return { id: `forest/${trip}/${id}/${turn}`, subject: 'person', mood: moods[Math.floor(sample(id, turn, Dice.mood) * moods.length)]! }; // prettier-ignore
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    for (const { clear } of this.forests) clear();
    this.poked = this.waved = undefined;
    this.heard.clear();
  }
}
