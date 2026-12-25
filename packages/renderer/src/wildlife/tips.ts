/**
 * Branches that hang into the rivers (SPEC.md §4 "Water"): where the crown of a tree or a clump of bamboo
 * reaches over the water, some of its tips trail in it. They swing with the current, and from each of them a
 * V of ripples opens down the river: a long one in a strong current, none while the tide holds it still.
 */
import { sample } from '../life/random';
import { BAMBOO } from '../species';
import { between, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { crownsIn } from './crowns';
import { Waters, type Spot } from './hyacinth-waters';
import { inside } from './plane';
import { currentAt } from './river';
import type { LngLat, Troop, Wild, WildScene } from './scene';
import { drawVee } from './vee';

export const TIPS = {
  /** Where a character covers more ground than this, m, nobody could tell them from the waves. */
  far: 1.15,
  /** The share of the trees over water that have some, how many each has, and of how many trees at once. */
  share: 0.75,
  each: [1, 2],
  most: 20,
  /** How far from each other they are at least, m, so that each has its V to itself. */
  apart: 4.5,
  /** How far past the rim of the crown one hangs, m, and how long it is in the water, m. */
  past: [0.6, 2],
  long: [1.3, 2.6],
  /** How far it swings, m, and how often a second it does, in still water and for each m/s. */
  swings: 0.32,
  beats: [0.12, 0.5],
  /** From what speed of the water on it draws a V, m/s, and how long that is in a slow one, for each
   *  m/s more, and at most, m. */
  runs: 0.1,
  vee: [2.2, 3.4],
  longest: 5.5,
  opens: 0.42,
  /** How often the trees are looked at, s, and how far the view moves before that, degrees. */
  looks: 3,
  moves: 0.00006,
  margin: 6,
} as const;
const TAG = 853;
const GAP = 5;
const NOTHING: Wild = {};
/** The green of bamboo, and of the rest: a little brighter than the weeds under water. */
const GREENS = { bamboo: 0xc3dc5a, tree: 0x6fc24f } as const;

/**
 * `down` is the way of the river there; how far the water has gone past it, m, and how often it has beaten
 * to and fro are added up, so that neither jumps as the current changes.
 */
type Tip = { at: LngLat; spot: Spot; seed: number; color: number; down: Spot; went: number; beat: number }; // prettier-ignore

export class Tips implements Troop {
  readonly today = true;
  readonly afloat = true;
  private waters: Waters | undefined;
  private tips: Tip[] = [];
  private clock = -Infinity;
  private looked = -Infinity;
  private bounds: WildScene['bounds'] | undefined;
  private read: WildScene['read'];

  update(scene: WildScene): Wild {
    const { clock, wide, bounds, trees, year, species, read } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (wide > TIPS.far || !read || !trees?.length || !year || !species) {
      if (this.waters) this.clear();
      return NOTHING;
    }
    const waters = (this.waters ??= new Waters(bounds));
    waters.run(scene);
    const { bounds: was } = this;
    const moved = !was || bounds.some((side, i) => Math.abs(side - was[i]!) > TIPS.moves);
    if (moved || read !== this.read || Math.abs(clock - this.looked) > TIPS.looks) {
      waters.update(scene);
      this.look(scene, waters);
    }
    if (!this.tips.length) return NOTHING;
    const passed = gone > 0 && gone < GAP ? gone : 0;
    const touches: LiveTouch[] = [];
    for (const tip of this.tips) {
      const { at, seed, color, down } = tip;
      const runs = currentAt(scene, at);
      const speed = Math.abs(runs);
      const long = between(TIPS.long, sample(seed, 1, TAG));
      // The stronger the water runs, the faster it beats from side to side, and the less far.
      const beats = TIPS.beats[0] + TIPS.beats[1] * Math.min(2.5, speed);
      tip.beat += beats * passed;
      tip.went += speed * passed;
      if (!inside(bounds, at, 2)) continue;
      const swing = TIPS.swings * Math.sin(2 * Math.PI * tip.beat);
      const { went } = tip;
      touches.push({
        ...{ id: 0x6000_0000 + (seed & 0xfff_ffff), at, seconds: Infinity, age: 0 },
        ...{ layer: 'water', under: true },
        draw: (pen) => {
          const way = runs < 0 ? { x: -down.x, y: -down.y } : down;
          if (speed > TIPS.runs) {
            const far = Math.min(TIPS.longest, TIPS.vee[0] + TIPS.vee[1] * speed);
            const vee = { way, from: long * 0.5, long: far, opens: TIPS.opens };
            drawVee(pen, { ...vee, went });
          }
          drawTip(pen, way, long, swing, color, seed);
        },
      });
    }
    return touches.length ? { touches } : NOTHING;
  }

  private look(scene: WildScene, waters: Waters) {
    const { clock, trees = [], species, year, bounds, read } = scene;
    [this.bounds, this.read, this.looked] = [bounds, read, clock];
    const known = new Map(this.tips.map((tip) => [tip.seed, tip]));
    this.tips = [];
    if (!species || !year) return;
    let count = 0;
    crownsIn(trees, bounds, species, year, TIPS.margin, (crown, now) => {
      const { seed, radius, look } = crown;
      if (count >= TIPS.most || now.leaves < 0.3 || sample(seed, 4, TAG) >= TIPS.share)
        return false;
      const middle = waters.to(crown.at);
      const wants = Math.round(between(TIPS.each, sample(seed, 5, TAG)));
      let has = 0;
      // Round its rim, from anywhere on: where that is over a river, one hangs in it.
      for (let i = 0; i < 16 && has < wants; i++) {
        const turn = 2 * Math.PI * (sample(seed, 6, TAG) + (i * 5) / 16);
        const far = radius + between(TIPS.past, sample(seed, 10 + i, TAG));
        const spot = { x: middle.x + Math.cos(turn) * far, y: middle.y + Math.sin(turn) * far };
        if (waters.ground(spot) !== 'water') continue;
        const course = waters.course(spot);
        if (!course || !waters.floats(spot, course)) continue;
        if (this.tips.some((tip) => Math.hypot(tip.spot.x - spot.x, tip.spot.y - spot.y) < TIPS.apart)) continue; // prettier-ignore
        has++;
        const color = look === BAMBOO ? GREENS.bamboo : GREENS.tree;
        const own = seed + i * 7919;
        const back = course.back ? -1 : 1;
        const { went = 7 * sample(own, 3, TAG), beat = sample(own, 2, TAG) } = known.get(own) ?? {};
        const down = { x: course.x * back, y: course.y * back };
        this.tips.push({ at: waters.from(spot), spot, seed: own, color, down, went, beat });
      }
      if (has) count++;
      return false;
    });
  }
  clear() {
    this.waters = this.bounds = this.read = undefined;
    this.tips = [];
    this.clock = this.looked = -Infinity;
  }
}

/** A tip as it lies in the water: a few leaves in a row, that swing out more the farther down they are. */
function drawTip(pen: Pen, way: Spot, long: number, swing: number, color: number, seed: number) {
  const { wide, tall } = pen;
  const step = 1 / Math.max(Math.abs(way.x) / wide, Math.abs(way.y) / tall);
  const count = Math.max(1, Math.round(long / step));
  const glyphs =
    Math.abs(way.x) / wide > Math.abs(way.y) / tall ? ['=', '~', '-'] : ['%', '"', "'"];
  for (let i = 0; i < count; i++) {
    const [far, off] = [(i - 0.5) * step, swing * ((i + 1) / count) ** 2];
    const glyph =
      glyphs[Math.min(2, Math.floor((3 * i) / count) + (seed & 1 && count > 2 ? 1 : 0))]!;
    pen.mark(glyph, (way.x * far - way.y * off) / wide, (way.y * far + way.x * off) / tall, faded(color, i > 1 && i === count - 1 ? 1 : 0)); // prettier-ignore
  }
}
