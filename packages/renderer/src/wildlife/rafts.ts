/**
 * What the trees by the rivers let go onto the water (SPEC.md §4 "Water"): the petals of one in flower lie
 * on it in rafts of its color, thick in their middle and loose at their rim, and in the season of old leaves
 * a windy day leaves long lines of those. Some come from trees farther up than anybody sees. They go down the river as everything does (hyacinth-drift.ts), and
 * are held up for a while where the river bends, at its outer bank, and before the posts of a bridge.
 */
import { sample } from '../life/random';
import { piledAt } from '../river/jams';
import type { Post } from '../river/ways';
import { BAMBOO } from '../species';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { crownsIn } from './crowns';
import {
  afloat,
  drift,
  feel,
  hullsIn,
  launch,
  own,
  part,
  poked,
  rock,
  type Clump,
} from './hyacinth-drift';
import { Waters, within, type Box, type Course, type Spot } from './hyacinth-waters';
import { drawRaft, type RaftOf } from './raft-look';
import { Onlookers } from './onlookers';
import type { LngLat, Troop, Wild, WildScene } from './scene';

export const RAFTS = {
  /** Where a character covers more ground than this, m, there are none: from zoom 18 on. */
  far: 1.95,
  /** How many at once in a view and around it, and how many trees they come from. */
  most: { petals: 9, leaves: 5 },
  trees: 6,
  /** From how many of its flowers on a tree has petals to lose, and from how much of a season on leaves lie there. */
  blooms: 0.4,
  sheds: 0.12,
  /** How far beside the rim of its crown the water is at the most, m: petals are blown some way. */
  beside: { petals: 14, leaves: 5 },
  /**
   * Those from farther up: one for so many m of river when somebody comes, as long as they last, and then
   * one after so many s; leaves only while it blows harder than this.
   */
  strays: { apart: 62, every: [11, 24], windy: 0.3 },
  /** Until a tree has the next one ready, s; leaves need a wind for it. */
  every: { petals: [13, 27], leaves: [16, 36] },
  /** How long they are, m, and until they are strewn about, s, and how long they take to come and go. */
  long: { petals: [3.4, 7.2], leaves: [9, 17] },
  lasts: [90, 170],
  grows: 3.5,
  /** Those that a tree has sent down before anybody looks: how many, and how far apart, m. */
  before: 3,
  apart: 15,
  /** How often the trees are looked for, s, and how far the view moves before that, m. */
  looks: 3,
  moves: 10,
  margin: 24,
  /** How far before a bridge's posts they are held, m, how close to one, how many of them are, and how long, s. */
  posts: { near: 2.4, share: 0.7, stays: [16, 40] },
  /** How far ahead a bend is felt, m, from what turn on, rad, and how far off its bank, m. */
  bends: { ahead: 16, from: 0.22, near: 11, share: 0.75 },
  /** How often somebody by the river is taken with the petals, s, and from how near, m. */
  admired: { every: 8, reach: 26, chance: 0.6 },
} as const;
const STEP = 0.1,
  GAP = 5;
const TAG = 837;
const NOTHING: Wild = {};

/** A tree that has something to lose: where its crown meets the water, and what. */
type Source = Spot & { seed: number; of: RaftOf; color: number; due: number };
type Raft = Clump & {
  of: RaftOf;
  color: number;
  ends: number;
  bent: boolean;
  posted: number;
  lost: boolean;
};

export class Rafts implements Troop {
  readonly today = true;
  readonly afloat = true;
  private waters: Waters | undefined;
  private rafts: Raft[] = [];
  private sources = new Map<number, Source>();
  private clock = -Infinity;
  private looked = -Infinity;
  private box: Box | undefined;
  private read: WildScene['read'];
  private serial = 0;
  private asked: LngLat | undefined;
  private readonly admired = new Onlookers('blossom');
  private admires = -Infinity;
  /** What comes from farther up, by its color, and how likely each is; and when the next one does. */
  private upstream: { of: RaftOf; color: number; share: number }[] = [];
  private strays = -Infinity;
  /** The stretches in the view and around it that have had theirs. */
  private strewn = new Set<string>();
  /** The bridges' posts, as `waters` has them. */
  private posts: readonly Standing[] = [];
  private standing: readonly Post[] | undefined;

  update(scene: WildScene): Wild {
    const { clock, wide, bounds, heaves, read, trees, year, species } = scene;
    const gone = clock - this.clock;
    const { asked } = this;
    this.clock = clock;
    this.asked = undefined;
    if (wide > RAFTS.far || !read || !trees || !year || !species) {
      if (this.waters) this.clear();
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.clear();
    this.clock = clock;
    const waters = (this.waters ??= new Waters(bounds));
    waters.run(scene);
    const view = waters.boxOf(bounds);
    const { margin, moves } = RAFTS;
    const box: Box = [view[0] - margin, view[1] - margin, view[2] + margin, view[3] + margin];
    const moved = !this.box || box.some((side, i) => Math.abs(side - this.box![i]!) > moves);
    if (moved || read !== this.read || Math.abs(clock - this.looked) > RAFTS.looks) {
      waters.update(scene);
      this.look(scene, waters, box);
      this.scatter(waters, scene, box);
    }
    if (!this.rafts.length && !this.sources.size && !this.upstream.length) return NOTHING;

    if (asked) for (const raft of this.rafts) poked(raft, waters.to(asked), clock);
    const steps = gone > 0 && gone <= GAP ? Math.ceil(gone / STEP) : 0;
    if (steps) this.send(waters, scene, view);
    if (!this.rafts.length) return NOTHING;
    for (const raft of this.rafts) rock(raft, heaves?.(waters.from(raft)), clock);
    const jams = scene.rivers?.jams ?? [];
    if (steps && jams.length)
      for (const raft of this.rafts) raft.lost ||= piledAt(jams, waters.from(raft));
    const hulls = steps ? hullsIn(scene.agents, waters) : [];
    const { posts = [] } = scene.rivers ?? {};
    if (posts !== this.standing) {
      this.standing = posts;
      this.posts = posts.map((post) => ({ ...post, ...waters.to(post.at) }));
    }
    for (let i = 1; i <= steps; i++) {
      const [now, dt] = [clock - gone + (i * gone) / steps, gone / steps];
      for (const raft of this.rafts) {
        if (now >= raft.feels) {
          feel(raft, waters, now);
          bendsAt(raft, waters, now);
        }
        heldBy(raft, this.posts, now);
        drift(raft, hulls, now, dt);
        const goes = raft.goes || now > raft.ends || raft.lost;
        const more = dt / RAFTS.grows;
        raft.grown = Math.min(1, Math.max(0, raft.grown + (goes ? -more : more)));
      }
      part(this.rafts, dt);
    }
    this.rafts = this.rafts.filter(
      (raft) =>
        within(raft, box, raft.size) &&
        (raft.grown > 0 || (clock < raft.ends && !raft.lost && !raft.goes)),
    );
    const touches: LiveTouch[] = [];
    for (const raft of this.rafts) {
      if (raft.wet !== true || !within(raft, view, raft.size)) continue;
      const { sways } = raft;
      touches.push({
        ...{ id: raft.id, seconds: Infinity, age: 0, layer: 'water', glides: true, under: true },
        at: waters.from({ x: raft.x + sways.x, y: raft.y + sways.y }),
        draw: (pen) => drawRaft(pen, raft),
      });
    }
    if (!touches.length) return NOTHING;
    const petals = this.rafts.find(({ of, wet }) => of === 'petals' && wet);
    if (petals && clock > this.admires && scene.sunAltitude > 0) {
      this.admires = clock + RAFTS.admired.every;
      this.admired.ask(scene, waters.from(petals), RAFTS.admired);
    }
    const changed = this.admired.show(scene);
    return { touches, seen: ['rafts'], ...(changed && { changed }) };
  }

  /** The trees in the view and around it that have something to lose onto a river. */
  private look(scene: WildScene, waters: Waters, box: Box) {
    const { clock, trees = [], species, year, bounds, crowd } = scene;
    const first = !this.box;
    [this.box, this.read, this.looked] = [box, scene.read, clock];
    if (!species || !year) return;
    const [sheds, { kinds }] = [year.sheds ?? 0, species];
    const flowers = kinds.map((kind, i) =>
      kind.carpet > 0 && !kind.fluff && (year.kinds[i]?.flowers ?? 0) > 0
        ? kind.flowers
        : undefined,
    );
    const known = this.sources;
    this.sources = new Map();
    this.upstream = flowers.flatMap((color, i) => {
      const share = (year.kinds[i]?.flowers ?? 0) * kinds[i]!.carpet;
      const out = color !== undefined && year.kinds[i]!.flowers >= RAFTS.blooms;
      return out ? [{ of: 'petals' as const, color, share }] : [];
    });
    if (sheds >= RAFTS.sheds) this.upstream.push({ of: 'leaves', color: 0, share: sheds });
    if (sheds < RAFTS.sheds && flowers.every((color) => color === undefined)) return;
    const { trees: most, beside } = RAFTS;
    crownsIn(trees, bounds, species, year, RAFTS.margin, (crown, now) => {
      if (this.sources.size >= 2 * most) return false;
      const color = now.flowers >= RAFTS.blooms ? flowers[crown.kind] : undefined;
      const of: RaftOf = color !== undefined ? 'petals' : 'leaves';
      if (of === 'leaves' && (sheds < RAFTS.sheds || crown.look === BAMBOO || now.leaves < 0.3))
        return false;
      const seed = crown.seed;
      const old = known.get(seed);
      if (old?.of === of) this.sources.set(seed, old);
      if (this.sources.has(seed) || sample(seed, 3, TAG) >= crowd) return false;
      const at = byWater(waters, waters.to(crown.at), crown.radius + beside[of]);
      if (!at) return false;
      // Few trees lose all their leaves into the river.
      if (of === 'leaves' && sample(seed, 4, TAG) > 0.25 + 0.6 * sheds) return false;
      const every = between(RAFTS.every[of], sample(seed, 1, TAG));
      const source = { ...at, seed, of, color: color ?? 0, due: clock + every * sample(seed, 2, TAG) }; // prettier-ignore
      this.sources.set(seed, source);
      if (first) this.sent(waters, source);
      return false;
    });
  }
  /** What a tree has sent down the river by the time somebody comes. */
  private sent(waters: Waters, source: Source) {
    let at: Spot = source;
    for (let i = 0; i < RAFTS.before; i++) {
      const course = waters.course(at);
      if (!course) return;
      const far = RAFTS.apart * (i ? 1 : 0.4 + 0.6 * sample(source.seed, 5, TAG));
      // Out into the river, and down it.
      const off = -Math.sign(course.aside) * (i ? 1 : 2);
      at = {
        x: at.x + course.x * far - course.y * off,
        y: at.y + course.y * far + course.x * off,
      };
      this.add(waters, source, at, 1);
    }
  }
  /** What the trees farther up have sent down before anybody came: here and there along the rivers. */
  private scatter(waters: Waters, scene: WildScene, box: Box) {
    const { apart } = RAFTS.strays;
    const last = this.strewn;
    this.strewn = new Set();
    if (!this.upstream.length) return;
    for (const { seed, start, steps } of scene.rivers?.ways ?? [])
      for (const { at, along } of steps) {
        const spot = waters.to(at);
        if (!within(spot, box)) continue;
        const place = `${seed}:${Math.floor((start + along) / apart)}`;
        if (this.strewn.has(place)) continue;
        this.strewn.add(place);
        if (!last.has(place)) this.stray(waters, scene, spot, 1);
      }
  }
  private stray(waters: Waters, { wind }: WildScene, at: Spot, grown: number) {
    const dice = sample(++this.serial, 7, TAG);
    let left = dice * this.upstream.reduce((sum, { share }) => sum + share, 0);
    const what = this.upstream.find(({ share }) => (left -= share) <= 0);
    if (!what || (what.of === 'leaves' && (wind?.strength ?? 0) < RAFTS.strays.windy)) return;
    this.add(waters, { ...what, seed: this.serial }, at, grown);
  }
  /** One comes round the bend above the view. */
  private arrive(waters: Waters, scene: WildScene, view: Box) {
    const { margin, strays } = RAFTS;
    if (!this.upstream.length || scene.clock < this.strays) return;
    this.strays = scene.clock + between(strays.every, sample(++this.serial, 8, TAG));
    const comes = (scene.rivers?.ways ?? []).flatMap(({ steps }) =>
      steps.flatMap((step) => {
        const at = waters.to(step.at);
        if (within(at, view, 1) || !within(at, view, margin - 2)) return [];
        const course = waters.course(at);
        const next = course && { x: at.x + course.x * margin, y: at.y + course.y * margin };
        return next && within(next, view, 1) ? [at] : [];
      }),
    );
    const at = comes[Math.floor(sample(this.serial, 9, TAG) * comes.length)];
    if (at) this.stray(waters, scene, at, 0);
  }
  private send(waters: Waters, scene: WildScene, view: Box) {
    const { clock, wind, year } = scene;
    this.arrive(waters, scene, view);
    for (const source of this.sources.values()) {
      if (clock < source.due) continue;
      const every = between(RAFTS.every[source.of], sample(source.seed, ++this.serial, TAG));
      // The harder it blows the sooner there are enough of them.
      const blown = source.of === 'petals' ? 1 : (wind?.strength ?? 0) * (0.4 + (year?.sheds ?? 0));
      source.due = clock + every / Math.max(0.25, blown);
      this.add(waters, source, source, 0);
    }
  }
  private add(
    waters: Waters,
    { seed, of, color }: Pick<Source, 'seed' | 'of' | 'color'>,
    at: Spot,
    grown: number,
  ) {
    if (this.rafts.filter((raft) => raft.of === of).length >= RAFTS.most[of]) return;
    const course: Course | undefined = waters.course(at);
    // Off the screen nobody knows, until it comes into the view.
    if (!course || (waters.ground(at) ?? 'water') !== 'water') return;
    if (waters.ground(at) && !waters.floats(at, course)) return;
    const id = ++this.serial;
    const mine = (seed ^ Math.imul(id, 0x9e3779b1)) >>> 0;
    const size = between(RAFTS.long[of], sample(mine, 6, TAG));
    if (this.rafts.some((other) => Math.hypot(other.x - at.x, other.y - at.y) < 0.4 * (size + other.size))) return; // prettier-ignore
    const [left, right] = waters.halves(at, course);
    const room: [number, number] = [Math.max(0.5, left + course.aside), Math.max(0.5, right - course.aside)]; // prettier-ignore
    const what = {
      id: 0x5000_0000 + id,
      seed: mine,
      rank: 0,
      size,
      kind: 0,
      washed: undefined,
    } as const;
    const { clock } = this;
    const raft: Raft = Object.assign(afloat(what, at, course, room, grown, waters, clock), {
      ...{ of, color, ends: clock + own({ seed: mine }, 20, RAFTS.lasts) },
      ...{ bent: false, posted: NaN, lost: false },
    });
    launch(raft);
    this.rafts.push(raft);
  }

  poke(at: LngLat) {
    this.asked = at;
  }
  clear() {
    this.waters = this.box = this.read = this.asked = undefined;
    this.rafts = [];
    this.sources = new Map();
    this.upstream = [];
    this.strewn = new Set();
    this.standing = undefined;
    this.clock = this.looked = this.admires = this.strays = -Infinity;
    this.admired.clear();
  }
}

/** The closest water to a trunk within so many m, if it is a river's. */
export function byWater(waters: Waters, trunk: Spot, far: number): Spot | undefined {
  for (let off = 1; off <= far; off += 1.5)
    for (let i = 0; i < 8; i++) {
      const turn = (i * Math.PI) / 4;
      const at = { x: trunk.x + Math.cos(turn) * off, y: trunk.y + Math.sin(turn) * off };
      if (waters.ground(at) !== 'water') continue;
      // A step farther out, or it would hang on the bank from the start.
      const out = { x: at.x + Math.cos(turn) * 1.5, y: at.y + Math.sin(turn) * 1.5 };
      const course = waters.course(out);
      if (course && waters.ground(out) === 'water' && waters.floats(out, course)) return out;
    }
  return undefined;
}

/** Where the river turns away from its way, that takes it to the outer bank. */
function bendsAt(raft: Raft, waters: Waters, clock: number) {
  if (raft.caught || raft.seeks) return;
  const { ahead, from, near, share } = RAFTS.bends;
  const { course } = raft;
  const next = waters.course({ x: raft.x + course.x * ahead, y: raft.y + course.y * ahead });
  const turn = next && next.back === course.back ? course.x * next.y - course.y * next.x : 0;
  const bends = Math.abs(turn) > from;
  // Asked once for each bend.
  if (bends && !raft.bent && sample(raft.seed, Math.floor(clock), TAG) < share) {
    const outer = turn > 0 ? 0 : 1;
    if (raft.room[outer] < near) raft.seeks = outer ? 1 : -1;
  }
  raft.bent = bends;
}

type Standing = Spot & { east: number; south: number; deck: number; seed: number };
/** Before a post it comes to a stop, as far as one still sees it, and goes on beside it after a while. */
function heldBy(raft: Raft, posts: readonly Standing[], clock: number) {
  if (raft.caught) return;
  const { near, share, stays } = RAFTS.posts;
  for (const post of posts) {
    const key = post.seed + post.x;
    const back = raft.course.back ? -1 : 1;
    const [dx, dy] = [raft.x - post.x, raft.y - post.y];
    const up = -(dx * post.east + dy * post.south) * back - post.deck - 0.3 * raft.size;
    if (up < -1 || up > 1 || Math.abs(dx * post.south - dy * post.east) > near) continue;
    if (raft.posted === key) return;
    raft.posted = key;
    if (sample(raft.seed, Math.round(post.x), TAG + 1) >= share) return;
    raft.caught = true;
    raft.seeks = 0;
    raft.until = clock + between(stays, sample(raft.seed, Math.round(post.y), TAG + 2));
    return;
  }
}
