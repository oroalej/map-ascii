/**
 * What the bamboo along the rivers lets go (SPEC.md §4 "Wildlife"): narrow leaves that tumble down, one
 * now and then in still air and many as a gust bends the clumps, and those that land on the water open
 * a small ring there and float away with the river, rocked by the waves of the boats. The clumps
 * themselves are trees like any other (raster/bank-trees.ts, shaders/drawings/trees.ts); as a gust
 * bends them they creak.
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import { eachOfRing } from '../life/rings';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import { TREE_KINDS } from '../classes';
import type { TreeTile } from '../species';
import { between, faded } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { DRIFT } from './hyacinth-drift';
import { Waters, type Spot } from './hyacinth-waters';
import { inside } from './plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

export const LEAVES = {
  /** Where a character covers more ground than this, m, a leaf is no longer drawn: from zoom 18 on. */
  far: 1.95,
  /** How many there are at most. */
  most: 120,
  /** How many a clump lets go in a second: in still air, and more by the square of how hard it blows. */
  still: 0.1,
  blown: 6.5,
  /** From where in its crown, in radii, and how far around it the wind takes them, m/s in a wind of 1. */
  from: [0.35, 1.02],
  drift: 1.7,
  /** How long one falls, s; how far it swings to either side as it does, m, and how often a second. */
  falls: [2.6, 4.6],
  swings: [0.4, 1.2],
  turns: [0.5, 1.1],
  /** How often a second it spins about its length. */
  spins: [3.4, 7.2],
  /** How long it floats, and lies on the ground, s; and how long before the end it goes dim. */
  floats: [24, 42],
  lies: [4, 8],
  dims: 1.6,
  /** How much of the wind it feels on the water, m/s, and how soon it goes with the river, 1/s. */
  sails: 0.22,
  ease: 0.8,
  /** How long the ring is there that it opens, s, and how fast that widens, characters a second. */
  ring: 0.9,
  widens: 1.9,
  /** Straw yellow and pale green. */
  colors: [0xffee8a, 0xf6ff9a, 0xffdc62, 0xcfff70],
} as const;
export const CREAKS = {
  /** From how hard a gust presses on a clump it creaks, and down to where it has to ease off first. */
  from: 0.42,
  eased: 0.2,
  /** How soon the same one does again, and any other in the view, s. */
  own: 7,
  apart: 1.5,
} as const;
const RING = 0xbfe4f2;
/** A frame is taken as no longer than this, s; after a longer one all of them are gone. */
const STEP = 0.25,
  GAP = 5;
const BAMBOO = TREE_KINDS.indexOf('bamboo') + 1;
/** Not the strokes that the culms are made of: every way a leaf turns as it falls, one after the other; and how it lies, by the way it points. */
const TUMBLES = ["*~'~", 'x~+-', "~*,'"] as const;
const LIES = ['-', '/', '|', '\\'] as const;

/** A clump: where it stands, how far its tips reach, m, and which one it is. */
export type Clump = { at: LngLat; radius: number; id: number };
const known = new WeakMap<Float32Array, readonly Clump[]>();
/** The bamboo of a tile. */
export function clumpsOf({ tile, mesh }: TreeTile): readonly Clump[] {
  const records = mesh.trees?.records;
  if (!records) return [];
  let clumps = known.get(records);
  if (clumps) return clumps;
  const all: Clump[] = [];
  for (let i = 0; i < records.length; i += TREE_STRIDE) {
    if (records[i + 5] !== BAMBOO) continue;
    all.push({
      at: tileToLngLat(tile, { x: records[i]!, y: records[i + 1]! }),
      radius: records[i + 2]! * metersPerUnit(tile),
      id: records[i + 4]!,
    });
  }
  known.set(records, (clumps = all));
  return clumps;
}

type Leaf = Spot & {
  id: number;
  dice: number;
  /** When it came off, when it is down, and when it is gone. */
  born: number;
  down: number;
  ends: number;
  /** Which way it goes on its own, m/s east and south. */
  east: number;
  south: number;
  /** Whether it has landed, and then whether on the water. */
  lies?: 'water' | 'ground';
};

const share = (dice: number, tag: number) => (cellHash(dice, tag) & 0xffff) / 0xffff;
const NOTHING: Wild = {};
/** How far to its side one that falls has swung, m. */
const asideOf = ({ dice, born }: Leaf, clock: number) =>
  between(LEAVES.swings, share(dice, 8)) *
  Math.sin(
    2 * Math.PI * (between(LEAVES.turns, share(dice, 10)) * (clock - born) + share(dice, 6)),
  ) *
  Math.min(1, clock - born);

export class Bamboo implements Troop {
  readonly today = true;
  private waters: Waters | undefined;
  private leaves: Leaf[] = [];
  private clock = -Infinity;
  private serial = 0;
  /** By clump: when it last creaked, and whether the gust that made it is still on. */
  private readonly creaked = new Map<number, { at: number; bent: boolean }>();
  private last = -Infinity;

  update(scene: WildScene): Wild {
    const { clock, wide, trees, wind, gust, bounds } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    const clumps = trees?.flatMap(clumpsOf) ?? [];
    if (!clumps.length || !gust || !wind) {
      if (this.leaves.length || this.waters) this.clear();
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.clear();
    const near = clumps.filter(({ at }) => inside(bounds, at));
    const dt = Math.min(STEP, Math.max(0, gone));
    const cues: WildCue[] = [];
    const fall = wide <= LEAVES.far && dt > 0;
    const waters = (this.waters ??= new Waters(bounds));
    if (wide <= LEAVES.far) waters.update(scene);
    else this.leaves = [];
    for (const { at, radius, id } of near) {
      const press = gust(...at) + this.stirred(scene, at);
      this.creak(id, at, press, clock, cues);
      if (!fall || this.leaves.length >= LEAVES.most) continue;
      const chance = (LEAVES.still + LEAVES.blown * press * press) * dt;
      const dice = cellHash(id, ++this.serial);
      if ((dice & 0xffff) / 0xffff >= chance) continue;
      this.leaves.push(this.drop(waters.to(at), radius, press, dice, wind.dir, clock));
    }
    if (dt > 0) for (const leaf of this.leaves) this.move(leaf, waters, wind, dt, clock);
    this.leaves = this.leaves.filter(({ ends }) => clock < ends);
    const touches = this.leaves.map((leaf) => this.touch(leaf, waters, scene));
    if (!touches.length && !cues.length) return NOTHING;
    return { ...(touches.length && { touches }), ...(cues.length && { cues }) };
  }

  /** How hard the visitor's own gust blows there, 0-1. */
  private stirred({ front }: WildScene, [lng, lat]: LngLat): number {
    if (!front) return 0;
    const east = (front.lngLat[0] - lng) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
      north = (front.lngLat[1] - lat) * METERS_PER_DEGREE;
    return Math.max(0, 1 - Math.hypot(east, north) / Math.max(front.radiusM, 1));
  }

  private creak(id: number, [lng, lat]: LngLat, press: number, clock: number, cues: WildCue[]) {
    const was = this.creaked.get(id) ?? { at: -Infinity, bent: false };
    if (press < CREAKS.eased) was.bent = false;
    else if (press > CREAKS.from && !was.bent) {
      // Those that bend at the same moment are heard one after the other.
      if (clock - was.at > CREAKS.own && clock - this.last > CREAKS.apart) {
        was.at = this.last = clock;
        was.bent = true;
        cues.push({ kind: 'creak', id, lng, lat });
      }
    }
    this.creaked.set(id, was);
    if (this.creaked.size > 512) this.creaked.clear();
  }

  private drop(
    { x, y }: Spot,
    radius: number,
    press: number,
    dice: number,
    [dx, dy]: readonly [number, number],
    clock: number,
  ): Leaf {
    // Off its lee side, as the wind bends it that way.
    const way = Math.atan2(dy, dx) + (share(dice, 1) - 0.5) * Math.PI * (press > 0.3 ? 1.3 : 2);
    const far = radius * between(LEAVES.from, Math.sqrt(share(dice, 2)));
    const down = clock + between(LEAVES.falls, share(dice, 3));
    const pace = LEAVES.drift * press * (0.7 + 0.6 * share(dice, 4));
    return {
      ...{ id: dice, dice, born: clock, down, ends: Infinity },
      ...{ x: x + Math.cos(way) * far, y: y + Math.sin(way) * far },
      ...{ east: dx * pace, south: dy * pace },
    };
  }

  private move(
    leaf: Leaf,
    waters: Waters,
    { dir, strength }: NonNullable<WildScene['wind']>,
    dt: number,
    clock: number,
  ) {
    if (!leaf.lies && clock >= leaf.down) {
      leaf.lies = waters.ground(leaf) === 'water' ? 'water' : 'ground';
      // It lies where its last swing has taken it.
      leaf.x += asideOf(leaf, leaf.down);
      const lasts = leaf.lies === 'water' ? LEAVES.floats : LEAVES.lies;
      leaf.ends = leaf.down + between(lasts, share(leaf.dice, 5));
    }
    if (leaf.lies === 'ground') return;
    if (leaf.lies === 'water') {
      const flow = waters.course(leaf);
      const sails = LEAVES.sails * strength;
      const ease = Math.min(1, LEAVES.ease * dt);
      leaf.east += ((flow?.x ?? 0) * DRIFT.river + dir[0] * sails - leaf.east) * ease;
      leaf.south += ((flow?.y ?? 0) * DRIFT.river + dir[1] * sails - leaf.south) * ease;
      const next = { x: leaf.x + leaf.east * dt, y: leaf.y + leaf.south * dt };
      // Against a bank it stays where it is, and only goes along it.
      if (waters.ground(next) !== 'water') {
        leaf.east *= 0.5;
        leaf.south *= 0.5;
        return;
      }
    }
    leaf.x += leaf.east * dt;
    leaf.y += leaf.south * dt;
  }

  private touch(leaf: Leaf, waters: Waters, { clock, heaves }: WildScene): LiveTouch {
    const { id, dice, born, down, ends, lies } = leaf;
    const place = { x: leaf.x + (lies ? 0 : asideOf(leaf, clock)), y: leaf.y };
    const heave = lies === 'water' ? heaves?.(waters.from(place)) : undefined;
    const at = waters.from({ x: place.x + (heave?.east ?? 0), y: place.y + (heave?.south ?? 0) });
    const color = LEAVES.colors[dice % LEAVES.colors.length]!;
    const draw: LiveTouch['draw'] = (pen) => {
      if (!lies) {
        const tumble = TUMBLES[dice % TUMBLES.length]!;
        const spins = between(LEAVES.spins, share(dice, 9));
        const step = Math.floor((clock - born) * spins + share(dice, 7) * 4) % tumble.length;
        return pen.mark(tumble[step]!, 0, 0, color);
      }
      const since = clock - down;
      if (lies === 'water' && since < LEAVES.ring) {
        const dim = Math.floor((3 * since) / LEAVES.ring);
        eachOfRing(0.4 + since * LEAVES.widens, (part, dx, dy) => {
          if (part !== ' ' && (dx || dy)) pen.mark(part, dx, dy, faded(RING, dim));
        });
      }
      // On the water it turns slowly, and lies over with each wave.
      const slow = lies === 'water' ? Math.floor(since / 2.4 + (heave?.size ?? 0) * 3) : 0;
      const left = ends - clock;
      const step = left > LEAVES.dims ? 0 : left > LEAVES.dims / 2 ? 1 : 2;
      pen.mark(LIES[(dice + slow) % LIES.length]!, 0, 0, faded(color, step));
    };
    const layer = lies === 'water' ? 'water' : lies ? 'ground' : 'over';
    return { id, at, seconds: Infinity, age: 0, layer, glides: true, under: !!lies, draw };
  }

  clear() {
    this.leaves = [];
    this.waters = undefined;
    this.creaked.clear();
    this.last = -Infinity;
  }
}
