/**
 * What passers-by think of the trees through the year (SPEC.md §4 "Trees through the year"): somebody
 * beside one in full flower, beside bamboo that has turned yellow, or in the deep shade of an old giant
 * or of another wide crown, like those along a highway, while it is hot shows it in a bubble now and then. Up close, bees are heard in the flowers.
 */
import { sample } from '../life/random';
import { BAMBOO, OLD } from '../species';
import { between } from '../touch/ink';
import { crownsIn, type Crown } from './crowns';
import { Onlookers } from './onlookers';
import type { VisibleAgent } from '../life/simulate';
import type { KindNow } from '../life/year';
import type { Troop, Wild, WildCue, WildScene } from './scene';

export const TREE_TALK = {
  /** From so many m to a character on nobody could tell who is under which tree. */
  far: 1.7,
  /** How often one of the trees in the view is looked at, s, and how many of those near it say so, 0-1. */
  every: [3, 6],
  chance: 0.6,
  /** How far past its crown they notice, m. */
  beside: 4,
  /** From how many flowers on, and how much yellow, 0-1. */
  blooms: 0.45,
  yellow: 0.5,
  /** How far a crown reaches whose shade is as deep as an old giant's, m. */
  wide: 5.5,
  /** How often those are asked for theirs: along a highway they would leave no turn to any other. */
  common: 0.35,
  /** How high the sun is while its shade is welcome, degrees. */
  high: 35,
  /** Bees: how high the sun has to be, how near one has to look, m to a character, and how often, s. */
  bees: { high: 12, near: 0.62, every: [3.5, 7.5] },
  gap: 3,
} as const;
const TAG = 691;
type Sight = 'blossom' | 'strawy' | 'shady';
const NOTHING: Wild = {};

export class TreeTalk implements Troop {
  readonly today = true;
  private clock = -Infinity;
  private due = -Infinity;
  private hums = -Infinity;
  private serial = 0;
  private readonly others: Readonly<Record<Sight, Onlookers>> = {
    blossom: new Onlookers('blossom'),
    strawy: new Onlookers('strawy'),
    shady: new Onlookers('shady'),
  };

  update(scene: WildScene): Wild {
    const { clock, trees, species, year, wide, sunAltitude, rain, wet, bounds } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > TREE_TALK.gap) this.clear();
    if (!trees?.length || !species || !year || wide > TREE_TALK.far || rain || sunAltitude <= 0) {
      this.clear();
      return NOTHING;
    }
    const { bees } = TREE_TALK;
    const { kinds } = species;
    // Most of the year there is nothing to say, and no tree has to be asked.
    const shades = sunAltitude > TREE_TALK.high && kinds.length > 0;
    let [blooms, yellows] = [false, false];
    for (const [i, { flowers, turning }] of year.kinds.entries()) {
      blooms ||= flowers > 0 && !kinds[i]?.fluff;
      yellows ||= turning > 0 && kinds[i]?.from === BAMBOO;
    }
    const talks = (blooms || yellows || shades) && clock >= this.due;
    const hums =
      blooms && clock >= this.hums && wide <= bees.near && sunAltitude > bees.high && wet < 0.3;
    const cues: WildCue[] = [];
    if (talks || hums) {
      const dice = (tag: number) => sample(this.serial, tag, TAG);
      this.serial++;
      const common = dice(4) < TREE_TALK.common;
      const sightOf = (crown: Crown, now: KindNow): Sight | undefined =>
        now.flowers >= TREE_TALK.blooms && !species.kinds[crown.kind]?.fluff
          ? 'blossom'
          : crown.look === BAMBOO
            ? now.turning >= TREE_TALK.yellow
              ? 'strawy'
              : undefined
            : shades &&
                (crown.look >= OLD || (common && crown.radius >= TREE_TALK.wide)) &&
                now.leaves > 0.6
              ? 'shady'
              : undefined;
      const found: { crown: Crown; sight: Sight }[] = [];
      crownsIn(trees, bounds, species, year, 0, (crown, now) => {
        const sight = sightOf(crown, now);
        if (sight) found.push({ crown, sight });
        return false;
      });
      if (talks) {
        this.due = clock + between(TREE_TALK.every, dice(1));
        // One after the other, from any of them on, until somebody is near.
        const from = Math.floor(dice(2) * found.length);
        for (let i = 0; i < Math.min(found.length, 24); i++) {
          const { crown, sight } = found[(from + i) % found.length]!;
          const reach = crown.radius + (sight === 'shady' ? -1 : TREE_TALK.beside);
          if (this.others[sight].ask(scene, crown.at, { reach, chance: TREE_TALK.chance })) break;
        }
      }
      if (hums) {
        this.hums = clock + between(bees.every, dice(3));
        const blooms = found.filter(({ sight }) => sight === 'blossom');
        const one = blooms[Math.floor(dice(4) * blooms.length)]?.crown;
        if (one) cues.push({ kind: 'bees', id: one.seed, lng: one.at[0], lat: one.at[1] });
      }
    }
    let changed: Map<number, VisibleAgent> | undefined;
    for (const sight of ['blossom', 'strawy', 'shady'] as const) {
      const more = this.others[sight].show(scene);
      if (more) changed = new Map([...(changed ?? []), ...more]);
    }
    return { ...(cues.length && { cues }), ...(changed && { changed }) };
  }

  clear() {
    this.due = this.hums = -Infinity;
    for (const one of Object.values(this.others)) one.clear();
  }
}
