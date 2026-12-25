/**
 * The storm drains along the kerbs (SPEC.md §4 "Storm drains"). Close up each is a grate in the gutter.
 * In hard rain the water runs to it along the kerb from both sides, turns round it and goes down. Some
 * are clogged with leaves: there it stands instead (`Pond`, life/flood.ts), creeps out over the lane
 * and floats the leaves, until the rain is long over or somebody clicks them loose. Which ones are
 * clogged is always the same, and how much stands there is known from the rain of the last minutes.
 */
import { sample } from '../life/exhaust';
import { FLOOD, FOAM, metersFrom, PONDS, type Pond } from '../life/flood';
import { ramp } from '../life/sky';
import type { SoundingPlace } from '../surroundings';
import { between, characterMeters, easeOut, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';
import { drawLeaf, drawWhirl, NearDrains, type Drain } from './whirls';

export const DRAINS = {
  /** How many of them leaves have clogged. */
  clogged: 0.26,
  /** How long and how broad a grate is, m. */
  grate: [0.95, 0.55],
  /** From how much ground a character covers, m, there is none to be seen: from about zoom 18.7 on. */
  far: 1.25,
  /** How hard it rains as the first water runs into one, and as it does so with all its force, 0-1. */
  runs: [0.36, 0.9],
  /** How long that takes to come and to go, s. */
  eases: 5,
  /** Water on its way from either side, by which end of the street is higher: how many, from how far, m, and for how long, s. */
  threads: [5, 3],
  from: 6,
  takes: 3.2,
  /** What part of that it goes along the kerb, before it turns round the grate; and how far out it does, m. */
  along: 0.68,
  swirl: 0.95,
  /** Leaves on a clogged one, and how many more lie beside it in the gutter. */
  leaves: 11,
  strays: 5,
  /** Seconds of the hardest rain until all of the water stands over one, how late one begins, and how long the last of it stays. */
  fills: 75,
  late: 20,
  sinks: 190,
  /** How far it reaches along the street, m, and how deep it is in its middle, m, at first and at last. */
  long: [1.5, 8.2],
  deep: [0.07, 0.21],
  /** How long it takes to run off once the leaves are out, and until new ones have come, s. */
  empties: 12,
  stays: 480,
} as const;

/** `dt` seconds later, where it rains so hard: for how long it has poured into the gutters, s. */
export function stepGutter(was: number, rain: number, dt: number): number {
  const { fills, late, sinks } = DRAINS;
  const most = fills + late;
  return rain > FLOOD.runsOff
    ? Math.min(most, was + Math.min(1, rain) * dt)
    : Math.max(0, was - (most / sinks) * (1 - (0.6 * rain) / FLOOD.runsOff) * dt);
}

/** Whether leaves have clogged one, as nobody has cleared it. */
export const isClogged = ({ seed }: Drain) => sample(seed, 0, 520) < DRAINS.clogged;
/** How full the hollow round a clogged one is, 0-1, with so much in the gutters. */
export const filled = ({ seed }: Drain, gutter: number) =>
  ramp(gutter - DRAINS.late * sample(seed, 0, 521), 0, DRAINS.fills);

type Meters = readonly [number, number];
/** Dry leaves, by what they are and their color; wet ones are darker. */
const LEAVES = [
  ['%', 0xd68033],
  ['&', 0xb36b33],
  ['*', 0xf2b352],
  [';', 0xc75426],
  [',', 0xe0b880],
  ['%', 0xb36b33],
] as const;
const WET = [0xa8682c, 0x8c5529, 0xc08e42, 0x9c4522, 0xb0915f, 0x8c5529] as const;
const STEEL = 0x7b8694;
/** The water in the gutter, and where it breaks. */
const SILT = 0xb99a68;

const TRAIL = [
  ['~', FOAM.crest],
  ['~', SILT],
  ['-', SILT],
] as const;

/** The character for something that goes so many characters across and down. */
function strokeOf(across: number, down: number): string {
  const slope = Math.abs(down) / (Math.abs(across) || 1e-6);
  return slope < 0.4 ? '~' : slope > 2.4 ? '|' : across * down > 0 ? '\\' : '/';
}
/** So many m along the street and out from the kerb, in characters across and down. */
const placed = ({ way, out }: Drain, { wide, tall }: Pen, along: number, off: number) =>
  [
    (way[0] * along + out[0] * off) / wide,
    (way[1] * along + out[1] * off) / tall,
  ] as const satisfies Meters;

/** The grate in the gutter: bars in a frame, as many as there is room for. */
export function drawGrate(pen: Pen, { way }: Drain) {
  const flat = Math.abs(way[0]) >= Math.abs(way[1]);
  const [long, broad] = DRAINS.grate;
  const cols = Math.max(1, Math.round((flat ? long : broad) / pen.wide));
  const rows = Math.max(1, Math.round((flat ? broad : long) / pen.tall));
  if (cols < 3) {
    for (let x = 0; x < cols; x++)
      for (let y = 0; y < rows; y++) pen.mark('#', x - (cols - 1) / 2, y - (rows - 1) / 2, STEEL);
    return;
  }
  const bars = `[${(flat ? '|' : '=').repeat(cols - 2)}]`;
  const art = Array.from({ length: rows }, () => [bars, 'p'.repeat(cols)] as const);
  pen.art({ key: `grate/${cols}/${rows}/${+flat}`, art: () => art }, 0, 0, [STEEL]);
}

/**
 * Water on its way into the drain: thread number `i`, at a moment `time`, s, where it runs with so much
 * `force`. It comes faster the nearer it is, and turns once round the grate.
 */
export function drawThread(pen: Pen, drain: Drain, force: number, time: number, i: number) {
  const { threads, from, takes, along, swirl } = DRAINS;
  const { seed } = drain;
  const many = threads[0] + threads[1];
  const at = time / (takes / (0.6 + 0.4 * force)) + (i + 0.6 * sample(seed, i, 522)) / many;
  const [one, gone] = [Math.floor(at) * many + i, at % 1];
  // The higher end of the street sends more.
  const higher = sample(seed, 0, 523) < 0.5 ? -1 : 1;
  const side = i < threads[0] ? higher : -higher;
  const aside = 0.25 + 0.5 * sample(seed, one, 524);
  const place = (t: number) => {
    if (t < along) {
      const on = t / along;
      const left = swirl + (from - swirl) * (1 - on ** 1.6) * (0.6 + 0.4 * force);
      return placed(drain, pen, side * left, aside * (1 - on) + 0.2 * Math.sin(9 * on + one));
    }
    const round = (t - along) / (1 - along);
    const [near, turn] = [swirl * (1 - round) ** 0.8, 2 * Math.PI * 1.1 * round];
    // Past the kerb there is no room for it.
    const off = side * near * Math.sin(turn);
    return placed(drain, pen, side * near * Math.cos(turn), Math.max(-0.3, side * off));
  };
  // Its last bit is the whirl's own, whose middle it would hide.
  if (gone > 0.9) return;
  const leaf = sample(seed, one, 525) < 0.14;
  if (leaf) pen.mark(LEAVES[one % LEAVES.length]![0], ...place(gone), WET[one % WET.length]!);
  // A bright head, and the silt that TRAIL behind it.
  else
    for (let i = TRAIL.length - 1; i >= 0; i--) {
      const then = gone - 0.055 * i;
      if (then < 0) continue;
      const [here, next] = [place(then), place(then + 0.02)];
      const [slow, color] = TRAIL[i]!;
      const glyph = strokeOf(next[0] - here[0], next[1] - here[1]);
      pen.mark(glyph === '~' ? slow : glyph, ...here, gone < 0.12 ? faded(color, 1) : color);
    }
}

/** Leaf number `i` on a clogged one: `full` 0-1 of the water stands there, and `loose` 0-1 as they go down with it. */
export function drawLitter(
  pen: Pen,
  drain: Drain,
  { full, wet, loose, time }: { full: number; wet: boolean; loose: number; time: number },
  i: number,
) {
  const { seed } = drain;
  const { grate, leaves, long } = DRAINS;
  const stray = i >= leaves;
  const turn = 2 * Math.PI * sample(seed, i, 526);
  // Thickest over the grate, a few on their own along the gutter.
  const far = Math.sqrt(sample(seed, i, 527)) * (stray ? 1 : 0.85);
  let along = Math.cos(turn) * far * (stray ? 3.2 : grate[0]);
  let off = Math.sin(turn) * far * (stray ? 0.35 : grate[1]) + 0.05;
  if (full > 0) {
    // The water takes them along as it spreads, and they turn about in it.
    const drift = (stray ? 0.75 : 0.32 * sample(seed, i, 528)) * full;
    const period = 11 + 9 * sample(seed, i, 529);
    const sway = (2 * Math.PI * time) / period + turn;
    along += Math.cos(turn) * drift * long[1] * 0.62 + 0.35 * full * Math.cos(sway);
    off +=
      Math.abs(Math.sin(turn)) * drift * long[1] * PONDS.slim * 0.8 + 0.22 * full * Math.sin(sway);
  }
  if (loose > 0) {
    const late = 0.45 * sample(seed, i, 530);
    const gone = ramp(loose, late, late + 0.5);
    if (gone >= 1) return;
    const [near, round] = [1 - gone ** 0.7, 5 * gone];
    [along, off] = [
      near * (along * Math.cos(round) - off * Math.sin(round)),
      near * (off * Math.cos(round) + along * Math.sin(round)),
    ];
  }
  const kind = Math.floor(sample(seed, i, 531) * LEAVES.length);
  const [glyph, dry] = LEAVES[kind]!;
  pen.mark(glyph, ...placed(drain, pen, along, off), wet ? WET[kind]! : dry);
}

/** What a click on one came to: the water goes down, the leaves are out of a dry one, or it was open. */
export type DrainTap = { did: 'cleared' | 'raked' | 'plop'; at: readonly [number, number] };

export class Drains implements Sight {
  places: SoundingPlace[] = [];
  private readonly near = new NearDrains();
  /** When somebody cleared one, and how full it was then. */
  private readonly cleared = new Map<number, { at: number; full: number }>();
  private anchor: SightScene['anchor'] | undefined;
  /** The middle of the view, m from the anchor. */
  private middle: Meters = [0, 0];
  private gutter = 0;
  /** With how much force water runs into them, eased. */
  private run = 0;
  private now = 0;

  /** How full the hollow round one is just now, 0-1; 0 where water goes down. */
  private standing(drain: Drain): number {
    if (!isClogged(drain)) return 0;
    const cleared = this.cleared.get(drain.seed);
    if (!cleared) return filled(drain, this.gutter);
    return cleared.full * (1 - ramp(this.now - cleared.at, 400, DRAINS.empties * 1000));
  }
  /** Whether leaves are in the way still. */
  readonly stuck = (drain: Drain) => isClogged(drain) && !this.cleared.has(drain.seed);

  /** The water over the clogged ones that were in view a moment ago, with so much in the gutters. */
  ponds(gutter: number, now: number): Pond[] {
    this.gutter = gutter;
    this.now = now;
    const { anchor, middle } = this;
    if (!anchor) return [];
    const ponds = this.near.all.flatMap((drain) => {
      const full = this.standing(drain);
      if (full <= 0) return [];
      const long = between(DRAINS.long, full ** 0.7) * (0.8 + 0.4 * sample(drain.seed, 0, 532));
      const [east, south] = metersFrom(anchor, ...drain.kerb);
      // It has the kerb behind it, so it grows out over the lane.
      const out = 0.3 * long * PONDS.slim;
      return [
        {
          at: [east + drain.out[0] * out, south + drain.out[1] * out],
          way: [...drain.way],
          long,
          deep: between(DRAINS.deep, full ** 0.6) * Math.min(1, full * 8),
        },
      ] satisfies Pond[];
    });
    if (ponds.length <= PONDS.most) return ponds;
    const away = ({ at }: Pond) => Math.hypot(at[0] - middle[0], at[1] - middle[1]);
    return ponds.sort((one, other) => away(one) - away(other)).slice(0, PONDS.most);
  }

  step(scene: SightScene): LiveTouch[] {
    const { now, time, dt, rain, camera } = scene;
    this.anchor = scene.anchor;
    this.middle = metersFrom(scene.anchor, camera.lng, camera.lat);
    this.run += (ramp(rain, ...DRAINS.runs) - this.run) * Math.min(1, dt / DRAINS.eases);
    this.places = [];
    for (const [seed, { at }] of this.cleared)
      if (now - at > DRAINS.stays * 1000) this.cleared.delete(seed);
    const [wide] = characterMeters({ at: [camera.lng, camera.lat] }, camera);
    // Far up only the water is seen that stands over them.
    if (!scene.lively || wide > 2 * DRAINS.far) {
      this.near.clear();
      return [];
    }
    const all = this.near.look(scene);
    if (wide > DRAINS.far) return [];
    return all.flatMap((drain) => this.show(drain, scene, time));
  }

  private show(drain: Drain, { depth }: SightScene, time: number): LiveTouch[] {
    const { seed, kerb } = drain;
    const full = this.standing(drain);
    const cleared = this.cleared.get(seed);
    const [lng, lat] = kerb;
    const one = { at: kerb, age: time, seconds: Infinity, layer: 'flood', under: true } as const;
    const touches: LiveTouch[] = [];
    const add = (id: number, draw: (pen: Pen) => void, glides = false) =>
      touches.push({ ...one, id: seed + 20 + id, draw, ...(glides && { glides }) });
    // In a flood there is no telling where they are, but for the whirlpools over the open ones.
    const flooded = !full && depth(...kerb) > 0.08;
    const { leaves, strays, threads, empties } = DRAINS;
    const since = cleared ? (this.now - cleared.at) / 1000 : 0;
    if (this.stuck(drain) || (cleared && since < 0.6 * empties)) {
      if (flooded) return touches;
      const loose = cleared ? ramp(since, 0, 0.55 * empties) : 0;
      add(0, (pen) => drawGrate(pen, drain));
      const [wet, moves] = [this.gutter > 0 || full > 0 || this.run > 0.05, full > 0 || loose > 0];
      for (let i = 0; i < leaves + strays; i++)
        add(1 + i, (pen) => drawLitter(pen, drain, { full, wet, loose, time }, i), moves);
      if (!cleared) return touches;
    }
    if (cleared && full > 0) {
      const force = Math.min(1, 0.35 + full);
      this.places.push({ kind: 'whirl', lng, lat, force });
      add(40, (pen) => drawWhirl(pen, seed, force, time));
      for (let i = 0; i < 3; i++) add(41 + i, (pen) => drawLeaf(pen, seed, force, time, i), true);
      return touches;
    }
    if (flooded) return touches;
    const force = this.run;
    if (force < 0.08) {
      add(0, (pen) => drawGrate(pen, drain));
      return touches;
    }
    this.places.push({ kind: 'drain', lng, lat, force });
    add(40, (pen) => drawWhirl(pen, seed, 0.3 + 0.5 * force, time, DRAINS.swirl * easeOut(force)));
    const many = Math.ceil((threads[0] + threads[1]) * between([0.4, 1], force));
    for (let i = 0; i < many; i++)
      add(50 + i, (pen) => drawThread(pen, drain, force, time, i), true);
    return touches;
  }

  /** The one within so many m of a place. */
  private at([lng, lat]: readonly [number, number], within: number): Drain | undefined {
    const { anchor } = this;
    if (!anchor) return undefined;
    const [x, y] = metersFrom(anchor, lng, lat);
    return this.near.all.find(({ kerb }) => {
      const [east, south] = metersFrom(anchor, ...kerb);
      return Math.hypot(east - x, south - y) < within;
    });
  }
  /** A click at a place, with so many m to a character. */
  tap(at: readonly [number, number], wide: number): DrainTap | undefined {
    if (wide > DRAINS.far) return undefined;
    const drain = this.at(at, Math.max(1.3, 1.6 * wide));
    if (!drain) return undefined;
    if (!this.stuck(drain)) return { did: 'plop', at: drain.kerb };
    const full = this.standing(drain);
    this.cleared.set(drain.seed, { at: this.now, full });
    return { did: full > 0 ? 'cleared' : 'raked', at: drain.kerb };
  }
  labelAt(at: readonly [number, number], wide: number): string | undefined {
    if (wide > DRAINS.far) return undefined;
    const drain = this.at(at, Math.max(1.1, 1.3 * wide));
    if (!drain) return undefined;
    return this.stuck(drain) ? 'Clogged drain (simulated)' : 'Storm drain (simulated)';
  }
  clear() {
    this.places = [];
    this.cleared.clear();
    this.near.clear();
    this.run = 0;
  }
}
