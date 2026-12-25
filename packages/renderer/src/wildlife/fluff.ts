/**
 * The fluff of old kapok trees (SPEC.md §4 "Kapok fluff"): in the hot months their pods burst open on
 * bare boughs, and white tufts sail over the blocks downwind of them, sinking and rising and sinking
 * again, until they come down somewhere. The tufts that still hang in the crown are the tree's own
 * (shaders/drawings/trees.ts).
 */
import { sample } from '../life/random';
import { treeNow } from '../species';
import { between, faded } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { giantsOf, type Crown } from './crowns';
import { Onlookers } from './onlookers';
import { inside, placed } from './plane';
import type { LngLat, Troop, Wild, WildScene } from './scene';

export const FLUFF = {
  /** From so many m to a character on it is too small to see. */
  far: 2.6,
  /** From how many open pods on a tree lets any go, 0-1; how many it lets go a second, and in a gust more. */
  open: 0.25,
  each: 1.5,
  blown: 4.5,
  /** How many there are at most in all. */
  most: 120,
  /** How long one sails, s, and how fast, m/s: in still air, and with a wind of 1. */
  sails: [24, 52],
  still: 0.45,
  wind: [1.5, 2.9],
  /** How far it is carried aside, m, by two slow swings that take so many s each. */
  sways: [2.8, 1.1],
  takes: [11, 4.3],
  /** It fades in and out for so long, s. */
  dims: 2.4,
  /** How far outside the view a tree still sends some into it, m. */
  beyond: 130,
  /** How often somebody it passes is asked, s, how near, m, and how many show it, 0-1. */
  asks: 3,
  notice: { reach: 5, chance: 0.6 },
  /** After so long without a frame all of it starts anew, s. */
  gap: 3,
  step: 0.25,
  fastest: 5,
} as const;
const COLORS = [0xffffff, 0xf4f1e4, 0xe8e6da];
const TAG = 641;

type Tuft = {
  born: number;
  ends: number;
  /** Where it would be without its swings, m east and south of its tree. */
  east: number;
  south: number;
  pace: number;
  dice: number;
};
const NOTHING: Wild = {};

export class KapokFluff implements Troop {
  readonly today = true;
  private readonly trees = new Map<number, { crown: Crown; tufts: Tuft[]; owed: number }>();
  private clock = -Infinity;
  private asked = -Infinity;
  private serial = 0;
  private readonly others = new Onlookers('fluffy');

  update(scene: WildScene): Wild {
    const { clock, trees, species, year, wind, wide, bounds, rain, wet } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > FLUFF.gap) this.clear();
    if (
      !species?.kinds.some(({ fluff }) => fluff) ||
      !trees ||
      !year ||
      !wind ||
      wide > FLUFF.far
    ) {
      if (this.trees.size) this.clear();
      return NOTHING;
    }
    const open = (crown: Crown) =>
      species.kinds[crown.kind]?.fluff ? treeNow(year, crown.kind, crown.seed).flowers : 0;
    const near = giantsOf(trees, species).filter(
      (crown) => open(crown) >= FLUFF.open && inside(bounds, crown.at, FLUFF.beyond),
    );
    for (const [seed, { crown }] of this.trees)
      if (!inside(bounds, crown.at, 2 * FLUFF.beyond)) this.trees.delete(seed);
    // Rain beats it down, and wet pods let none go.
    const dry = !rain && wet < 0.4;
    const dt = Math.min(FLUFF.step, Math.max(0, gone));
    let all = 0;
    for (const { tufts } of this.trees.values()) all += tufts.length;
    for (const crown of near) {
      const { seed, at, radius } = crown;
      let one = this.trees.get(seed);
      const fresh = !one;
      if (!one) this.trees.set(seed, (one = { crown, tufts: [], owed: 0 }));
      if (!dry) continue;
      const press = scene.gust?.(...at) ?? 0;
      const rate = open(crown) * (FLUFF.each + FLUFF.blown * press * press) * scene.crowd;
      // A tree that comes into view has been at it for a while.
      const mean = between(FLUFF.sails, 0.5);
      one.owed += fresh ? rate * mean * 0.9 : rate * dt;
      for (; one.owed >= 1; one.owed--) {
        if (all >= FLUFF.most) continue;
        all++;
        const dice = ++this.serial;
        const own = (tag: number) => sample(dice, seed & 0xffff, TAG + tag);
        const sails = between(FLUFF.sails, own(0));
        const age = fresh ? sails * 0.95 * own(1) : 0;
        const [round, off] = [2 * Math.PI * own(2), radius * Math.sqrt(own(3))];
        const pace = between(FLUFF.wind, own(4));
        const went = (FLUFF.still + pace * wind.strength) * age;
        one.tufts.push({
          ...{ born: clock - age, ends: clock - age + sails, pace, dice },
          east: Math.cos(round) * off + wind.dir[0] * went,
          south: Math.sin(round) * off + wind.dir[1] * went,
        });
      }
    }
    const touches: LiveTouch[] = [];
    let passes: LngLat | undefined;
    for (const [seed, one] of this.trees) {
      one.tufts = one.tufts.filter(({ ends }) => clock < ends);
      if (!one.tufts.length) continue;
      for (const tuft of one.tufts) {
        const pace = (FLUFF.still + tuft.pace * wind.strength) * dt;
        tuft.east += wind.dir[0] * pace;
        tuft.south += wind.dir[1] * pace;
        if (!dry) tuft.ends = Math.min(tuft.ends, clock + FLUFF.dims);
      }
      const places = one.tufts.map((tuft) => swayed(tuft, clock));
      const which = this.serial % places.length;
      passes ??= placed(one.crown.at, places[which]!);
      const tufts = one.tufts;
      touches.push({
        ...{
          id: seed,
          at: one.crown.at,
          seconds: Infinity,
          age: 0,
          layer: 'over',
          glides: 'apart',
        },
        draw: (pen) =>
          tufts.forEach(({ born, ends, dice }, i) => {
            const [east, south] = places[i]!;
            const near = Math.min(clock - born, ends - clock);
            // It turns slowly: now all of it shows, and now its edge.
            const turns = Math.floor((clock - born) / 1.7 + dice) & 3;
            const small = near < FLUFF.dims || dice % 3 === 0;
            const glyph = small ? (turns & 1 ? "'" : '.') : turns === 3 ? '"' : turns === 1 ? '+' : '*'; // prettier-ignore
            pen.mark(glyph, east / pen.wide, south / pen.tall, faded(COLORS[dice % 3]!, near < FLUFF.dims / 2 ? 2 : near < FLUFF.dims ? 1 : 0)); // prettier-ignore
          }),
      });
    }
    if (passes && clock - this.asked > FLUFF.asks) {
      this.asked = clock;
      this.serial++;
      this.others.ask(scene, passes, FLUFF.notice);
    }
    const changed = this.others.show(scene);
    if (!touches.length) return changed ? { changed } : NOTHING;
    return { touches, fastest: FLUFF.fastest, seen: ['fluff'], ...(changed && { changed }) };
  }

  clear() {
    this.trees.clear();
    this.asked = -Infinity;
    this.others.clear();
  }
}

/** Where a tuft is, with its swings, m east and south of its tree. */
function swayed({ born, east, south, dice }: Tuft, clock: number): [number, number] {
  const age = clock - born;
  const grows = Math.min(1, age / 4);
  const wave = (i: 0 | 1, tag: number) =>
    FLUFF.sways[i] *
    Math.sin((2 * Math.PI * age) / FLUFF.takes[i] / (0.8 + 0.4 * sample(dice, tag, TAG + 9)) + tag);
  return [
    east + grows * (wave(0, dice % 7) + wave(1, 11)),
    south + grows * (wave(0, 8 + (dice % 5)) + wave(1, 14)),
  ];
}
