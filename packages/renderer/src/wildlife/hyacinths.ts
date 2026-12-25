/**
 * Water hyacinths (SPEC.md §4 "Wildlife"): green clumps that drift down the rivers, under the
 * bridges, and are pushed aside by the boats and rocked by their waves. A place on the river always
 * starts with the same ones, from a lattice over the whole world; from then on they float by
 * themselves (wildlife/hyacinth-drift.ts), and for each that leaves the view another comes down the
 * river.
 */
import { project, unproject } from '../camera';
import { cellHash } from '../glyphs/select';
import type { ClassRead } from '../in-view';
import { sample } from '../life/exhaust';
import type { LifeTile } from '../life/simulate';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import {
  afloat,
  CAUGHT,
  DRIFT,
  drift,
  feel,
  hullsIn,
  launch,
  own,
  part,
  poked,
  rock,
  taken,
  type Clump,
  type Hull,
} from './hyacinth-drift';
import { drawClump, type Washed } from './hyacinth-look';
import { rippled, SWELLS, type Moves } from './hyacinth-swell';
import {
  BED,
  Waters,
  within,
  type Box,
  type Course,
  type Mouth,
  type Spot,
} from './hyacinth-waters';
import { Onlookers } from './onlookers';
import { piledAt } from '../river/jams';
import { currentAt, RUNS } from './river';
import type { LngLat, Troop, Wild, WildScene } from './scene';

/** How often somebody by the river says how purple it is, s, how many are in flower then, 0-1, and how near, m. */
const ADMIRED = { every: 9, from: 0.55, reach: 30, chance: 0.6 } as const;
export const HYACINTHS = {
  /** River to each clump, m2, and how many are shown at most: a few, not many. */
  each: 700,
  most: 10,
  /**
   * Where a character covers more ground than this, m, there are none: from zoom 18 on; and how many
   * times that is until the last of them have had the time to go.
   */
  far: 1.95,
  going: 1.25,
  /** From how many characters long one shows: what is smaller reads as stray punctuation. */
  least: 3.1,
  /**
   * The share that are whole mats, and how long those are and the others, m, the rarest first; and up
   * to what share of the river's width one is, or it would dam a narrow one.
   */
  mats: 0.25,
  sizes: { mats: [7.5, 4.2], others: [4, 2] },
  narrow: 0.35,
  /** How far around the view they drift, m: there they come and go. */
  margin: 30,
  /**
   * So many px of the map at this zoom are a cell of their lattice, about 26 m a side in the tropics:
   * as much river as one has, so they lie evenly from the start.
   */
  zoom: 13,
  cell: 2.75,
  /** How far the view moves before new ground is looked at, m. */
  moves: 8,
  /** How soon after another the next one comes in, of the time it takes the river on average. */
  gap: [0.35, 0.75],
  /** How long one that is new in the view takes to spread, or to go, s. */
  grows: 0.9,
  /**
   * So many more things come down the river while rain from the mountain does, and what they are: a
   * share of branches, and the rest foam. So many of the branches come up anywhere on the water, as
   * all of the foam does, and one of all these comes every so many s at most, or whoever comes to see
   * the flood would wait a minute for the first.
   */
  rush: 16,
  branches: 0.5,
  surface: 0.6,
  soon: 1.2,
  /** How long those too small to show are remembered, s, for whoever comes closer again. */
  kept: 20,
} as const;
/** A frame is taken in steps of so many s; after so long without one everybody starts afresh. */
const STEP = 0.05,
  GAP = 5;

/** How long the one is that a share `rank` of them, 0-1, is longer than, m. */
export function sizeOf(rank: number): number {
  const { mats, sizes } = HYACINTHS;
  return rank < mats
    ? between(sizes.mats, rank / mats)
    : between(sizes.others, (rank - mats) / (1 - mats));
}
/** The share of them that is longer than so many m: `sizeOf` the other way round. */
export function rankOf(size: number): number {
  const { mats, sizes } = HYACINTHS;
  const past = ([most, least]: readonly [number, number]) =>
    Math.min(1, Math.max(0, (most - size) / (most - least)));
  return mats * past(sizes.mats) + (1 - mats) * past(sizes.others);
}
/** The share of them that shows where a character covers so many m. */
export const shareAt = (wide: number) =>
  wide > HYACINTHS.far ? 0 : rankOf(HYACINTHS.least * wide);

/** A place in the lattice where there is one when the view first comes there. */
type Cell = Spot & {
  seed: number;
  rank: number;
  /** How the river flows there, if there is one within reach, by the tiles so far. */
  course: Course | undefined;
  /** Whether it is on the river, and whether its clump is under way. */
  wet: boolean;
  taken: boolean;
  /** How close the map was when there were too many for it, m to a character, or 0. */
  over: number;
};

const NOTHING: Wild = {};

export class Hyacinths implements Troop {
  readonly today = true;
  readonly afloat = true;
  private waters: Waters | undefined;
  private clumps: Clump[] = [];
  private cells = new Map<number, Cell>();
  private clock = -Infinity;
  private time = -Infinity;
  private serial = 0;
  private poked: LngLat | undefined;
  /** What was last looked at: the ground, by what, and how close. */
  private box: Box | undefined;
  private tiles: readonly LifeTile[] | undefined;
  private read: ClassRead | undefined;
  private wide = 0;
  /** Whether the map comes from further off than that, where there were none. */
  private afar = false;
  private crowd = 1;
  /** The share of them that shows, and since when it is no longer more. */
  private shows = 0;
  private readonly admired = new Onlookers('purple');
  private admires = -Infinity;
  private fewer = Infinity;
  /** How many the river there has, and what each has of it, m2. */
  private wanted = 0;
  private each: number = HYACINTHS.each;
  /** Where the next one comes in, if that was looked for, and when. */
  private mouths: Mouth[] | undefined;
  private next = -Infinity;
  /** How much rain from the mountain comes down the river, 0-1. */
  private rush = 0;
  /** Whether the tide takes the river back up, in the middle of the view. */
  private back = false;

  update(scene: WildScene): Wild {
    const { clock, wide, read, heaves } = scene;
    const gone = clock - this.clock;
    const passed = Math.max(gone, scene.time - this.time);
    const at = this.poked;
    this.poked = undefined;
    this.clock = clock;
    this.time = scene.time;
    this.rush = scene.rush ?? 0;
    if (wide > HYACINTHS.far * HYACINTHS.going || (!read && !this.waters)) {
      if (this.waters) this.clear();
      this.afar = wide > HYACINTHS.far;
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.clear();
    const waters = (this.waters ??= new Waters(scene.bounds));
    waters.run(scene);
    const [west, south, east, north] = scene.bounds;
    const back = currentAt(scene, [(west + east) / 2, (south + north) / 2]) < 0;
    const turns = back !== this.back;
    // They come in where they left.
    if (turns) this.mouths = undefined;
    this.back = back;
    const view = waters.boxOf(scene.bounds);
    const { margin, moves } = HYACINTHS;
    const box: Box = [view[0] - margin, view[1] - margin, view[2] + margin, view[3] + margin];
    const hulls = hullsIn(scene.agents, waters).filter((hull) => within(hull, box, hull.long));
    const moved = !this.box || box.some((side, i) => Math.abs(side - this.box![i]!) > moves);
    if (
      moved ||
      turns ||
      read !== this.read ||
      scene.tiles !== this.tiles ||
      scene.crowd !== this.crowd ||
      Math.abs(Math.log2(wide / this.wide)) > 0.05
    )
      this.look(scene, waters, box, view, hulls, turns);

    if (at) for (const clump of this.clumps) poked(clump, waters.to(at), clock);
    const heaveAt: Moves | undefined = heaves && ((x, y) => heaves(waters.from({ x, y })));
    for (const clump of this.clumps) rock(clump, heaveAt?.(clump.x, clump.y), clock);
    const steps = gone > 0 && gone <= GAP ? Math.ceil(gone / STEP) : 0;
    if (this.clumps.length)
      for (let i = 1; i <= steps; i++) {
        const [now, dt] = [clock - gone + (i * gone) / steps, gone / steps];
        for (const clump of this.clumps) {
          if (now >= clump.feels) feel(clump, waters, now);
          drift(clump, hulls, now, dt);
        }
        part(this.clumps, dt);
      }
    // What comes down to a bridge that is full of them stays there with the rest (river/jams.ts).
    if (scene.rivers?.jams.length)
      for (const clump of this.clumps)
        clump.goes ||= !clump.washed && piledAt(scene.rivers.jams, waters.from(clump));
    this.sort(box, passed);
    if (steps) this.enter(waters, box, clock);

    const touches: LiveTouch[] = [];
    let [seen, fastest] = [false, 0];
    for (const clump of this.clumps) {
      if (!clump.grown || !within(clump, view, clump.size)) continue;
      seen ||= clump.wet === true && !clump.washed && within(clump, view);
      const { sways, size } = clump;
      const drawn = { x: clump.x + sways.x, y: clump.y + sways.y };
      clump.swell =
        heaveAt && sways.size >= SWELLS.shows
          ? rippled(clump.swell, size, clump, drawn, [wide, scene.tall], heaveAt, clock)
          : undefined;
      fastest = Math.max(fastest, SWELLS.pace * sways.size);
      const draw: LiveTouch['draw'] = (pen) => drawClump(pen, clump, clock, scene.year?.bloom);
      touches.push({
        ...{ id: clump.id, at: waters.from(drawn), seconds: Infinity, age: 0 },
        ...{ layer: 'water', glides: true, under: true, draw },
      });
    }
    if (!touches.length) return NOTHING;
    const { bloom = 0 } = scene.year ?? {};
    if (seen && bloom > ADMIRED.from && clock > this.admires && scene.sunAltitude > 0) {
      this.admires = clock + ADMIRED.every;
      const one = this.clumps.find((clump) => clump.wet && within(clump, view));
      if (one) this.admired.ask(scene, waters.from(one), ADMIRED);
    }
    const changed = this.admired.show(scene);
    return {
      touches,
      ...(changed && { changed }),
      ...(seen && { seen: ['hyacinths'] }),
      ...(fastest && { fastest }),
    };
  }

  /** Finds the river in the view and around it, and what has always been on the part that is new. */
  private look(
    scene: WildScene,
    waters: Waters,
    box: Box,
    view: Box,
    hulls: readonly Hull[],
    turns: boolean,
  ) {
    const { clock, wide, tiles, read, crowd } = scene;
    const { zoom, each, most } = HYACINTHS;
    const { box: before } = this;
    const shows = shareAt(wide);
    const closer = shows > this.shows;
    if (shows < this.shows) this.fewer = clock;
    const fresh = turns || tiles !== this.tiles;
    if (waters.update(scene) || this.box?.some((side, i) => Math.abs(side - box[i]!) > 1))
      this.mouths = undefined;
    [this.box, this.tiles, this.read] = [box, tiles, read];
    [this.wide, this.crowd, this.shows] = [wide, crowd, shows];

    const [[x0, y0], [x1, y1]] = [box.slice(0, 2), box.slice(2)].map(([x, y]) =>
      project(...waters.from({ x: x!, y: y! }), zoom).map((px) => px / HYACINTHS.cell),
    ) as [[number, number], [number, number]];
    /** The chance that a cell has one. */
    const has = Math.min(1, ((box[2] - box[0]) / (x1 - x0)) ** 2 / each);
    const cells = new Map<number, Cell>();
    const kept = clock - this.fewer < HYACINTHS.kept;
    const born: Cell[] = [];
    let wanted = 0;
    for (let row = Math.floor(y0); row < y1; row++)
      for (let col = Math.floor(x0); col < x1; col++) {
        const seed = cellHash(col, row);
        const rank = sample(seed, 0, 401) / has;
        if (rank >= 1) continue;
        const key = row * 2 ** 22 + col;
        const known = this.cells.get(key);
        // Too small for the view, unless it has just been there.
        if (rank >= shows && !(kept && known?.taken)) continue;
        if (sample(seed, 1, 401) >= crowd) continue;
        const one = known ?? this.sow(waters, seed, rank, col, row, box);
        if (!one) continue;
        if (!known || fresh) one.course = waters.course(one);
        if (!one.taken) {
          one.wet = !!one.course && waters.floats(one, one.course);
          one.rank = one.wet ? this.fits(rank, waters.halves(one, one.course!)) : rank;
        }
        // Closer, there is room for more of them.
        if (wide < 0.93 * one.over) one.over = 0;
        cells.set(key, one);
        if (!one.wet || one.rank >= shows) continue;
        wanted++;
        if (one.taken || one.over) continue;
        born.push(one);
      }
    this.cells = cells;
    const cap = Math.round(most * Math.min(1, crowd));
    this.wanted = Math.min(cap, wanted);
    this.each = (each / Math.max(0.01, shows * crowd)) * (wanted / Math.max(1, this.wanted));
    // The rarest first, if there is not room for all.
    born.sort((a, b) => a.rank - b.rank);
    let count = this.clumps.filter(({ rank }) => rank < shows).length;
    const room = closer ? this.wanted : cap;
    for (const one of born) {
      if (count >= room) {
        one.over = wide;
        continue;
      }
      one.taken = true;
      if (taken(one, sizeOf(one.rank), hulls)) continue;
      // It comes with its ground, but where that has been in the view it spreads there.
      const there = before ? !within(one, view, 5) || !within(one, before) : !this.afar;
      if (this.add(waters, one, one.course!, one.seed, one.rank, +there)) count++;
    }
  }

  /** How rare one is that finds so much room to its left and right: no larger than the river lets it. */
  private fits(rank: number, [left, right]: readonly [number, number]): number {
    return Math.max(rank, rankOf(HYACINTHS.narrow * (left + right)));
  }

  private sow(
    waters: Waters,
    seed: number,
    rank: number,
    col: number,
    row: number,
    box: Box,
  ): Cell | undefined {
    const at = waters.to(
      unproject(
        (col + 0.1 + 0.8 * sample(seed, 2, 401)) * HYACINTHS.cell,
        (row + 0.1 + 0.8 * sample(seed, 3, 401)) * HYACINTHS.cell,
        HYACINTHS.zoom,
      ),
    );
    if (!within(at, box)) return undefined;
    return { ...at, seed, rank, course: undefined, wet: false, taken: false, over: 0 };
  }

  /** One more, unless there is another in its place. */
  private add(
    waters: Waters,
    at: Spot,
    course: Course,
    seed: number,
    rank: number,
    grown: number,
    room?: readonly [number, number],
    washed?: Washed,
  ): boolean {
    const size = sizeOf(rank);
    for (const other of this.clumps)
      if (Math.hypot(other.x - at.x, other.y - at.y) < 0.5 * (size + other.size) + 0.5)
        return false;
    const { clock } = this;
    const [left, right] = room ?? waters.halves(at, course);
    const banks: [number, number] = room
      ? [left, right]
      : [Math.max(0.5, left + course.aside), Math.max(0.5, right - course.aside)];
    const kind = rank < HYACINTHS.mats ? 2 : size > 2.8 ? 1 : 0;
    const what = { id: ++this.serial, seed, rank, size, kind, washed } as const;
    const clump = afloat(what, at, course, banks, grown, waters, clock);
    const [a, b] = clump.room;
    const near = Math.min(a, b);
    if (!room && !washed && clump.wet && near < size / 2 + 3 && own(clump, 15) < CAUGHT.share) {
      const side = near === a ? -1 : 1;
      const by = Math.max(0, near - size * 0.4);
      clump.x -= clump.flow.y * side * by;
      clump.y += clump.flow.x * side * by;
      clump.room = side < 0 ? [a - by, b + by] : [a + by, b - by];
      clump.felt = [...clump.room];
      clump.caught = true;
      clump.until = clock + own(clump, 16) * CAUGHT.stays[1];
    }
    launch(clump);
    this.clumps.push(clump);
    return true;
  }

  /** Lets those go that have left, or whose river ends, and the small ones as the map gets smaller. */
  private sort(box: Box, passed: number) {
    const { clock, shows } = this;
    const more = Math.min(0.25, passed) / HYACINTHS.grows;
    if (clock - this.fewer >= HYACINTHS.kept) {
      this.fewer = Infinity;
      this.clumps = this.clumps.filter(({ rank }) => rank < shows);
      for (const [key, { rank }] of this.cells) if (rank >= shows) this.cells.delete(key);
    }
    let left = false;
    for (const clump of this.clumps) {
      // One under a bridge comes out again; one that does not is lost under something else.
      if (clock - clump.dry > 150) clump.goes = true;
      // Foam dissolves once the water is calm again.
      if (clump.washed === 'foam' && this.rush < 0.5 * own(clump, 17)) clump.goes = true;
      const stays = !clump.goes && clump.rank < shows;
      clump.grown = Math.max(0, Math.min(1, clump.grown + (stays ? more : -more)));
      left ||= !within(clump, box) || (clump.goes && !clump.grown);
    }
    if (left)
      this.clumps = this.clumps.filter(
        (clump) => within(clump, box) && !(clump.goes && !clump.grown),
      );
  }

  /** Another one comes down the river, out of sight, for one that has left. */
  private enter(waters: Waters, box: Box, clock: number) {
    if (clock < this.next) return;
    const { rush } = this;
    const more = Math.round(HYACINTHS.rush * rush * Math.min(1, this.crowd));
    const here = this.clumps.filter(({ rank, goes }) => rank < this.shows && !goes).length;
    const short = this.wanted + more - here;
    if (short <= 0) return;
    const mouths = (this.mouths ??= waters.mouths(box));
    // m2 of river that come in each second.
    const inflow = mouths.reduce((sum, mouth) => sum + mouth.inflow, 0);
    const turn = ++this.serial;
    const dice = (tag: number) => sample(0x5bd1e995, turn, 440 + tag);
    if (!inflow) {
      this.next = clock + 5;
      return;
    }
    // As the tide turns hardly anything comes: then it is looked at again before long.
    const runs = Math.max(...mouths.map(({ at }) => waters.course(at)?.speed ?? 0)) / RUNS.river;
    const speed = between(DRIFT.pace, 0.5) * Math.max(0.1, runs);
    const gap = this.each / (inflow * BED.edge * speed) / Math.max(1, short / 2);
    const soon = rush > 0 ? HYACINTHS.soon / rush : Infinity;
    this.next = clock + Math.min(soon, gap * between(HYACINTHS.gap, dice(0)));
    const washed = dice(11) >= rush ? undefined : dice(12) < HYACINTHS.branches ? 'branch' : 'foam';
    if (washed === 'foam' || (washed && dice(14) < HYACINTHS.surface)) {
      const [west, north, east, south] = box;
      const [seed, rank] = [Math.floor(dice(9) * 0x100000000), dice(10) * this.shows];
      for (let i = 0; i < 8; i++) {
        const at = {
          x: west + dice(20 + i) * (east - west),
          y: north + dice(30 + i) * (south - north),
        };
        const course = waters.ground(at) === 'water' && waters.course(at);
        if (!course || !waters.floats(at, course)) continue;
        if (this.add(waters, at, course, seed, rank, 0, undefined, washed)) return;
      }
    }
    for (let i = 0; i < 4; i++) {
      let at = dice(1 + i) * inflow;
      const mouth = mouths.find(({ inflow }) => (at -= inflow) <= 0) ?? mouths[0]!;
      const seed = Math.floor(dice(9) * 0x100000000);
      const rank = this.fits(dice(10) * this.shows, mouth.room);
      if (rank >= this.shows) continue;
      if (this.add(waters, mouth.at, mouth.course, seed, rank, 1, mouth.room, washed)) return;
    }
    this.next = clock + 2;
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.waters = undefined;
    this.afar = false;
    this.clumps = [];
    this.cells = new Map();
    this.box = this.tiles = this.read = this.mouths = this.poked = undefined;
    this.wide = this.shows = this.wanted = 0;
    this.fewer = Infinity;
    this.next = this.admires = -Infinity;
    this.admired.clear();
  }
}
