/**
 * The whirlpools over the storm drains of the flooded streets (SPEC.md §4 "Storms"): at the kerb,
 * here and there, the water turns round and round down a drain, and takes leaves with it. Where the
 * drains are is always the same; whether one is to be seen is up to how deep the water stands there.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { FOAM } from '../life/flood';
import { hashString } from '../life/random';
import { ramp } from '../life/sky';
import type { SoundingPlace } from '../surroundings';
import { between, characterMeters } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { beside, crossed, inView, lngLatOf, onTile, placeOn, streetsOf } from './kerbs';
import type { Sight, SightScene, WideStreets } from './sights';

export const WHIRLS = {
  /** A drain every so many m along a street, and how much of that by chance: 30 to 60 m apart. */
  every: 45,
  strays: 0.33,
  /** How far its middle is from the kerb, and how far it keeps from junctions and the tile's edge, m. */
  kerb: 1.9,
  /** And the middle of its grate, m. */
  grate: 0.4,
  clear: 5,
  edge: 14,
  /** How deep the water has to stand for it to turn, and where it does so with all its force, m. */
  deep: [0.15, 0.24],
  /** How far it reaches at its weakest and its strongest, m, give or take a share. */
  reach: [1.4, 2],
  uneven: 0.06,
  /** It opens from a dimple over its drain, and closes to that: below so much force it is smaller. */
  opens: 0.25,
  /** How strong it is while the water rises, stands and goes down; and how long it takes to change, s. */
  force: { rising: 0.4, still: 0.65, falling: 1 },
  settles: 3,
  /** The level is told in steps: it stands still after so long without one, s. */
  stands: 9,
  /** Seconds for one turn: at its rim a brisk walk. */
  turn: 4.4,
  /** Arms of foam, and how far each winds round from its end to the middle, turns. */
  arms: 2,
  winds: 0.6,
  /**
   * Leaves in it at a time, how long one takes to be drawn in from outside its rim and down the drain,
   * s, and how much more often than the foam it goes round, nearly all of that at the end.
   */
  leaves: 3,
  sinks: 7,
  from: 1.45,
  rounds: 1.3,
  /** From how much ground a character covers, m, there is none to be seen: from about zoom 18.5 on. */
  far: 1.45,
  /** How often it looks for them, s, and how far beyond the view, degrees. */
  looks: 1,
  margin: 3e-5,
} as const;

type LngLat = readonly [number, number];
export type Drain = {
  /** Over it, where a whirlpool has room to turn, and at the kerb, where its grate is. */
  at: LngLat;
  kerb: LngLat;
  /** Which way the street runs there, and which way its middle is, east and south. */
  way: readonly [number, number];
  out: readonly [number, number];
  seed: number;
};
const known = new WeakMap<WideStreets['life'], readonly Drain[]>();

/** Where a tile's storm drains are. */
export function drainsOf(tile: WideStreets): readonly Drain[] {
  const before = known.get(tile.life);
  if (before) return before;
  const { every, strays, kerb, clear, edge } = WHIRLS;
  const streets = streetsOf(tile);
  const drains: (Drain & { x: number; y: number })[] = [];
  const { z, x, y } = tile.tile;
  for (const street of streets) {
    const seed = hashString(`drain:${z}/${x}/${y}/${street.line}`);
    const long = street.along.at(-1)!;
    for (let k = 0; (k + 0.5) * every < long; k++) {
      const far = (k + 0.5 + strays * (sample(seed, k, 501) - 0.5)) * every;
      const side = sample(seed, k, 502) < 0.5 ? -1 : 1;
      const middle = placeOn(street, far);
      const place = beside(middle, side * Math.max(0.4, street.half - kerb));
      if (!onTile(tile.tile, place, edge) || crossed(streets, street, place, clear)) continue;
      const near = (other: { x: number; y: number }) =>
        Math.hypot(other.x - place.x, other.y - place.y) < every * (1 - strays);
      if (drains.some(near)) continue;
      const { x: east, y: south } = middle.way;
      drains.push({
        ...place,
        at: lngLatOf(tile.tile, place),
        kerb: lngLatOf(tile.tile, beside(middle, side * (street.half - WHIRLS.grate))),
        way: [east, south],
        out: [side * south, -side * east],
        seed: Math.floor(sample(seed, k, 503) * 0x100000000),
      });
    }
  }
  known.set(tile.life, drains);
  return drains;
}

/** What of the water faces that way round the middle, from the right on over the bottom: left, right, up, down. */
const ROUND = [')', '/', '-', '\\', '(', '/', '-', '\\'] as const;
/** Foam on an arm, what trails behind it, and the drain. */
const PAINTS = [FOAM.crest, 0x94774c, 0x9a7a4a] as const;
/** In how many steps an arm goes round to where the next one was. */
const STEPS = 24;
/** So far to each side of its middle, characters; `spin` 1 turns clockwise. Between its arms it is a dark hole in the waves. */
export function whirlArt(
  cols: number,
  rows: number,
  spin: number,
  step: number,
  strong: boolean,
): Art {
  const [across, down] = [cols + 0.5, rows + 0.5];
  return Array.from({ length: 2 * rows + 1 }, (_, line) => {
    const cells = Array.from({ length: 2 * cols + 1 }, (_, at): readonly [string, string] => {
      const [x, y] = [(at - cols) / across, (line - rows) / down];
      const away = Math.hypot(x, y);
      if (!away) return [strong ? '@' : 'o', 'c'];
      if (away > 1) return [' ', ' '];
      // How far round it is, in turns the way the water goes; and how far behind the foam of an arm.
      const way = Math.atan2(y, x) / (2 * Math.PI);
      const arm = 1 - fraction((spin * way + WHIRLS.winds * away) * WHIRLS.arms - step / STEPS);
      const glyph = ROUND[(Math.round(way * 8) + 8) % 8]!;
      if (arm > 0.72) return [' ', 'p'];
      // Its own flat strokes would be lost among those of the waves.
      return arm < 0.38 ? [glyph === '-' ? '~' : glyph, 'p'] : [glyph === '-' ? '.' : glyph, 'a'];
    });
    return [
      cells.map(([glyph]) => glyph).join(''),
      cells.map(([, role]) => role).join(''),
    ] as const;
  });
}
const fraction = (n: number) => n - Math.floor(n);

/** What floats round in it. */
export const WHIRL_LEAVES = [
  ['%', 0x86b83a],
  ['*', 0xc99a35],
  ["'", 0xa7c653],
  ['&', 0x9a7434],
] as const;

/** How many characters it reaches to each side, and up and down. */
function reachOf({ wide, tall }: Pen, seed: number, force: number): [number, number] {
  const { reach, uneven, opens } = WHIRLS;
  const own = 1 + uneven * (2 * sample(seed, 0, 511) - 1);
  const size = between(reach, force) * ramp(force, 0, opens) * own;
  return [size / wide, size / tall];
}
const spinOf = (seed: number) => (sample(seed, 0, 512) < 0.5 ? -1 : 1);
/** The foam of one of them, `force` strong, at a moment `time`, s; it may reach only so far, m. */
export function drawWhirl(pen: Pen, seed: number, force: number, time: number, only?: number) {
  const { turn, arms } = WHIRLS;
  const [across, down] = only ? [only / pen.wide, only / pen.tall] : reachOf(pen, seed, force);
  // Never less than the drain with water on both of its sides.
  const [cols, rows] = [Math.max(1, Math.round(across)), Math.round(down + 0.1)];
  const spin = spinOf(seed);
  const turned = time / turn + sample(seed, 0, 513);
  const step = Math.floor(fraction(turned * arms) * STEPS);
  const strong = force > 0.55;
  const key = `whirl/${cols}/${rows}/${spin}/${step}/${+strong}`;
  pen.art({ key, art: () => whirlArt(cols, rows, spin, step, strong), bare: true }, 0, 0, PAINTS);
}
/** And the leaf number `i` in it. */
export function drawLeaf(pen: Pen, seed: number, force: number, time: number, i: number) {
  const { turn, leaves, sinks, from, rounds } = WHIRLS;
  const [cols, rows] = reachOf(pen, seed, force);
  // From farther up it is so small that more of them would hide it.
  if (i && cols < 2.5) return;
  const at = time / sinks + (i + sample(seed, i, 514)) / leaves;
  const [one, gone] = [Math.floor(at) * leaves + i, at % 1];
  const [glyph, color] = WHIRL_LEAVES[Math.floor(sample(seed, one, 515) * WHIRL_LEAVES.length)]!;
  const far = from * (1 - gone) ** 0.8;
  // Down the drain with it, which it never hides.
  if (far * Math.min(cols, 1.7 * rows) < 1.3) return;
  const turns = sample(seed, one, 516) + (gone * sinks) / turn + rounds * gone ** 3;
  const way = spinOf(seed) * 2 * Math.PI * turns;
  // It comes up out of the murk.
  pen.mark(
    gone < 0.07 ? '.' : glyph,
    Math.cos(way) * far * cols,
    Math.sin(way) * far * rows,
    color,
  );
}

/** The storm drains in view, looked for only now and then. */
export class NearDrains {
  all: readonly Drain[] = [];
  private looked = { at: -Infinity, view: '' };

  look({ now, bounds, streets }: Pick<SightScene, 'now' | 'bounds' | 'streets'>) {
    const view = bounds.map((side) => side.toFixed(5)).join();
    const { looks, margin } = WHIRLS;
    if (view === this.looked.view && now - this.looked.at < looks * 1000) return this.all;
    this.looked = { at: now, view };
    const [west, south, east, north] = bounds;
    this.all = streets()
      .filter(({ tile }) => inView(tile, bounds))
      .flatMap(drainsOf)
      .filter(
        ({ at: [lng, lat] }) =>
          lng > west - margin &&
          lng < east + margin &&
          lat > south - margin &&
          lat < north + margin,
      );
    return this.all;
  }
  clear() {
    this.all = [];
    this.looked = { at: -Infinity, view: '' };
  }
}

export class Whirls implements Sight {
  places: SoundingPlace[] = [];
  private readonly near = new NearDrains();
  private level = 0;
  private moved = { at: -Infinity, by: 0 };
  /** How strong the water turns by which way it goes, eased. */
  private pull: number = WHIRLS.force.still;

  /** Down a clogged drain nothing goes (storm/drains.ts). */
  constructor(private readonly stuck: (drain: Drain) => boolean = () => false) {}

  step(scene: SightScene): LiveTouch[] {
    const { now, time, dt, level, depth } = scene;
    this.feel(now, dt, level);
    this.places = [];
    const [wide] = characterMeters({ at: [scene.camera.lng, scene.camera.lat] }, scene.camera);
    if (!level || !scene.lively || wide > WHIRLS.far) return [];
    const touches: LiveTouch[] = [];
    for (const drain of this.near.look(scene)) {
      const { at, seed } = drain;
      if (this.stuck(drain)) continue;
      const force = this.pull * ramp(depth(...at), ...WHIRLS.deep);
      if (force <= 0.05) continue;
      this.places.push({ kind: 'whirl', lng: at[0], lat: at[1], force });
      const one = { at, age: time, seconds: Infinity, layer: 'flood', under: true } as const;
      touches.push({ ...one, id: seed, draw: (pen) => drawWhirl(pen, seed, force, time) });
      for (let i = 0; i < WHIRLS.leaves; i++)
        touches.push({
          ...{ ...one, id: seed + i + 1, glides: true },
          draw: (pen) => drawLeaf(pen, seed, force, time, i),
        });
    }
    return touches;
  }
  clear() {
    this.places = [];
    this.near.clear();
  }

  private feel(now: number, dt: number, level: number) {
    if (level !== this.level) {
      this.moved = { at: now, by: this.level && Math.sign(level - this.level) };
      this.level = level;
    }
    const { force, settles, stands } = WHIRLS;
    const by = now - this.moved.at > stands * 1000 ? 0 : this.moved.by;
    const to = by < 0 ? force.falling : by > 0 ? force.rising : force.still;
    this.pull += (to - this.pull) * Math.min(1, dt / settles);
  }
}
