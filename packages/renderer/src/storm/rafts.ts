/**
 * Rafts of what the flood has carried off (SPEC.md §4 "Storms"): leaves and twigs that have caught in
 * each other, with a basin or a slipper of somebody's among them. The wind takes them slowly along the
 * flooded streets and to their lee side, where they lie at the kerb until a gust frees them.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { ramp } from '../life/sky';
import { between, characterMeters } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import {
  beside,
  crossed,
  inView,
  lngLatOf,
  nearTo,
  onTile,
  placeBy,
  placeIn,
  placeOn,
  streetsOf,
  type Street,
} from './kerbs';
import type { Sight, SightScene, WideStreets } from './sights';
import { drainsOf, WHIRLS } from './whirls';

export const RAFTS = {
  /** At most so many in view, and how far they keep from each other, m. */
  most: 2,
  apart: 30,
  /** How long they are, m, and what share of that they are broad. */
  long: [3, 4.4],
  broad: 0.55,
  /** From farther up they are drawn no smaller than so many characters. */
  least: 4,
  /** The water has to stand so deep for one, m; where it is shallower it runs aground and goes. */
  deep: 0.2,
  aground: 0.1,
  /** How fast they drift, from a breath of wind to a storm, m/s, and how much of that to the lee side. */
  pace: [0.1, 0.3],
  aside: 0.35,
  /** How far their middle stays off the kerb, m; and how long one lies there, s, and is out again. */
  kerb: 0.9,
  lies: [9, 20],
  frees: [14, 30],
  /** How fast they turn, a turn in so many s, and in how many steps. */
  turn: [70, 130],
  steps: 24,
  /** How long one takes to gather, and to come apart, s. */
  grows: 2.5,
  /** From how much ground a character covers, m, there are none to be told: from about zoom 19 on. */
  far: 1.06,
  /** How often it looks for a place for another, s, how many it looks at, and how much of the view's rim it leaves out. */
  looks: 1.5,
  tries: 24,
  rim: 0.12,
  clear: 3,
  /** How far off the whirlpools they gather, and from how near one takes them, m. */
  drains: 9,
  drawn: 3,
} as const;

/** Dead leaves and green ones, twigs; and what somebody will miss: a basin, a slipper, a pail. */
const MATS = [
  [0x7d8a34, 0xa9773a],
  [0x8f7a2e, 0x6f9a3c],
  [0x6a8a3a, 0xb08a4a],
] as const;
const LOST = [0xff5a4a, 0x4aa8ff, 0xff7ac8, 0x5ae0d0] as const;
const ASPECT = 1.66;
const SHAPES = 6;

/**
 * One so many characters long, turned by so many of `steps`: leaves (`l`, `p` and `d`, by the light)
 * and twigs (`a`) lie where they are in it however it turns, and so does the one bright thing (`c`).
 */
export function raftArt(shape: number, cols: number, turn: number): Art {
  const way = (2 * Math.PI * turn) / RAFTS.steps;
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  const half = cols / 2;
  const [wide, rows] = [cols + 1, Math.max(1, Math.round((cols + 1) / ASPECT))];
  const dice = (i: number, tag: number) => sample(0x2b5d * (shape + 1), i, 530 + tag);
  /** Its bright thing, in half its length from its middle. */
  const own = { u: 0.5 * (dice(0, 1) - 0.5), v: 0.3 * (dice(0, 2) - 0.5) };
  let [best, nearest] = [-1, Infinity];
  const cells = Array.from({ length: wide * rows }, (_, i): [string, string] => {
    const [x, y] = [
      ((i % wide) + 0.5 - wide / 2) / half,
      ((Math.floor(i / wide) + 0.5 - rows / 2) * ASPECT) / half,
    ];
    const [u, v] = [x * cos + y * sin, y * cos - x * sin];
    const round = Math.atan2(v / RAFTS.broad, u);
    const rim =
      1 + 0.16 * Math.sin(3 * round + 6 * dice(1, 3)) + 0.1 * Math.sin(5 * round + 6 * dice(2, 3));
    const off = Math.hypot(u, v / RAFTS.broad) / rim;
    if (off > 1.05) return [' ', ' '];
    const near = Math.hypot(u - own.u, v - own.v);
    if (near < nearest) [best, nearest] = [i, near];
    // What it is made of lies in a grid of its own that turns with it.
    const bit = (Math.round((u + 1) * half) + 1) * 64 + Math.round(((v + 1) * half) / ASPECT);
    const what = dice(bit, 4);
    const tone = -0.5 * x - 0.6 * y + 0.5 * (dice(bit, 5) - 0.5);
    if (what < 0.26) {
      // A twig, the way it lies.
      const lean = (((way + Math.PI * dice(bit, 6)) / Math.PI) % 1) * 4;
      return ['-\\|/'[Math.round(lean) % 4]!, 'a'];
    }
    if (off > 0.86 && what < 0.6) return [dice(bit, 7) < 0.5 ? ',' : "'", 'p'];
    return [
      what < 0.62 ? '%' : what < 0.88 ? '&' : '*',
      tone > 0.1 ? 'l' : tone > -0.3 ? 'p' : 'd',
    ];
  });
  if (best >= 0) cells[best] = [cols > 6 ? 'O' : 'o', 'c'];
  return Array.from({ length: rows }, (_, row) => {
    const line = cells.slice(row * wide, (row + 1) * wide);
    return [line.map(([glyph]) => glyph).join(''), line.map(([, role]) => role).join('')] as const;
  });
}

type Raft = {
  id: number;
  seed: number;
  tile: WideStreets;
  street: Street;
  /** How far along its street, and to the right of its middle, m. */
  far: number;
  right: number;
  /** Which way along the street the wind takes it, and to which side. */
  ahead: number;
  way: number;
  /** Until when it lies at the kerb, or keeps clear of it, by Life's clock, s. */
  lies: number;
  free: number;
  /** 0-1: how much of it there is, and whether it is coming apart. */
  grown: number;
  goes: boolean;
};

export class Rafts implements Sight {
  private rafts: Raft[] = [];
  private serial = 0;
  private looks = -Infinity;
  private fresh = true;

  step(scene: SightScene): LiveTouch[] {
    const { time, dt, level, lively, camera } = scene;
    const [wide] = characterMeters({ at: [camera.lng, camera.lat] }, camera);
    if (!level || !lively || wide > RAFTS.far) {
      this.clear();
      return [];
    }
    // After a pause they are where they were.
    const passed = Math.min(dt, 0.25);
    for (const raft of this.rafts) this.drift(raft, scene, passed);
    this.rafts = this.rafts.filter(({ goes, grown }) => !goes || grown > 0);
    if (time < this.looks - 2 * RAFTS.looks || time >= this.looks) {
      this.looks = time + RAFTS.looks;
      if (this.rafts.length < RAFTS.most) this.gather(scene);
      this.fresh = false;
    }
    return this.rafts.map((raft) => ({
      ...{ id: raft.id, at: this.placeOf(raft), age: time, seconds: Infinity },
      ...{ layer: 'flood', glides: true, under: true },
      draw: (pen) => drawRaft(pen, raft),
    }));
  }
  clear() {
    this.rafts = [];
    this.looks = -Infinity;
    this.fresh = true;
  }

  private placeOf({ tile, street, far, right }: Raft) {
    return lngLatOf(tile.tile, beside(placeOn(street, far), right));
  }

  private drift(raft: Raft, { time, wind, depth, bounds }: SightScene, dt: number) {
    const { street, seed } = raft;
    const { pace, aside, kerb, lies, frees, turn, grows, aground, drawn } = RAFTS;
    const { way } = placeOn(street, raft.far);
    const [east, south] = wind ? wind.dir : [1, 0];
    const strength = Math.min(1, wind?.strength ?? 0);
    const along = east * way.x + south * way.y;
    // The wind has to be clearly the other way before one that goes with it turns back.
    if (Math.abs(along) > 0.35) raft.ahead = Math.sign(along);
    const speed = between(pace, strength * (0.4 + 0.6 * Math.abs(along)));
    const room = Math.max(0.2, street.half - kerb);
    const caught = time < raft.lies;
    if (!caught) {
      const lee = Math.sign(south * way.x - east * way.y) || 1;
      const free = time < raft.free;
      raft.far += raft.ahead * speed * dt;
      // Out in the water again it is taken toward the middle at first.
      raft.right += (free ? -Math.sign(raft.right) : lee) * aside * speed * dt;
      raft.way += ((2 * Math.PI) / between(turn, sample(seed, 1, 551))) * dt * (seed & 1 ? 1 : -1);
      if (Math.abs(raft.right) >= room && !free) {
        raft.right = Math.sign(raft.right) * room;
        const count = Math.floor(raft.far);
        raft.lies = time + between(lies, sample(seed, count, 552));
        raft.free = raft.lies + between(frees, sample(seed, count, 553));
      }
    }
    const at = this.placeOf(raft);
    const long = street.along.at(-1)!;
    const [west, low, right, top] = bounds;
    const gone =
      at[0] < west - 1e-4 || at[0] > right + 1e-4 || at[1] < low - 1e-4 || at[1] > top + 1e-4;
    if (gone || raft.far < 1 || raft.far > long - 1 || depth(...at) < aground) raft.goes = true;
    // A whirlpool takes it, or it would lie on top of that.
    if (nearDrain(raft.tile, at, drawn, (drain) => depth(...drain) > WHIRLS.deep[0]))
      raft.goes = true;
    raft.grown = gone ? 0 : ramp(raft.grown + (raft.goes ? -dt : dt) / grows, 0, 1);
  }

  /** Another one, where the water in view is deep enough for it. */
  private gather({ time, bounds, streets, depth }: SightScene) {
    const { tries, rim, apart, clear, deep, frees, kerb, drains } = RAFTS;
    const tiles = streets().filter(({ tile }) => inView(tile, bounds));
    const [west, south, east, north] = bounds;
    const turn = ++this.serial;
    const dice = (i: number, tag: number) => sample(0x51f15e, turn * tries + i, 560 + tag);
    for (let i = 0; i < tries && this.rafts.length < RAFTS.most; i++) {
      const at = [
        between([west, east], between([rim, 1 - rim], dice(i, 1))),
        between([south, north], between([rim, 1 - rim], dice(i, 2))),
      ] as const;
      if (depth(...at) < deep) continue;
      if (this.rafts.some((other) => metersApart(this.placeOf(other), at) < apart)) continue;
      const found = this.streetAt(tiles, at);
      if (found && nearDrain(found.tile, at, drains)) continue;
      if (!found || crossed(streetsOf(found.tile), found.street, found.place, clear)) continue;
      const room = Math.max(0, found.street.half - kerb);
      this.rafts.push({
        ...{ id: 0x7000_0000 + turn * tries + i, seed: Math.floor(dice(i, 4) * 0x100000000) },
        ...{ tile: found.tile, street: found.street, far: found.far },
        right: Math.max(-room, Math.min(room, found.right)),
        ...{ ahead: dice(i, 6) < 0.5 ? -1 : 1, way: 2 * Math.PI * dice(i, 5) },
        ...{ lies: -Infinity, free: time + between(frees, dice(i, 7)) },
        // What is there when the map comes here has been there before.
        ...{ grown: this.fresh ? 1 : 0, goes: false },
      });
      if (!this.fresh) return;
    }
  }
  private streetAt(tiles: readonly WideStreets[], at: readonly [number, number]) {
    for (const tile of tiles) {
      const place = placeIn(tile.tile, at);
      if (!onTile(tile.tile, place, 0)) continue;
      for (const street of streetsOf(tile)) {
        if (!nearTo(street, place, 0)) continue;
        const { far, right } = placeBy(street, place);
        return { tile, street, place, far, right };
      }
    }
    return undefined;
  }
}
type LngLat = readonly [number, number];
const metersApart = (a: LngLat, b: LngLat) =>
  Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111_320;
const nearDrain = (
  tile: WideStreets,
  at: LngLat,
  within: number,
  is: (drain: LngLat) => boolean = () => true,
) => drainsOf(tile).some((drain) => metersApart(drain.at, at) < within && is(drain.at));

/** One, as it lies just now. */
export function drawRaft(
  { wide, art }: Pen,
  { seed, way, grown }: Pick<Raft, 'seed' | 'way' | 'grown'>,
) {
  const long = Math.max(RAFTS.least * wide, between(RAFTS.long, sample(seed, 0, 555)));
  const cols = Math.max(1, Math.round((long * Math.sqrt(grown)) / wide));
  const shape = seed % SHAPES;
  const turn =
    ((Math.round((way / (2 * Math.PI)) * RAFTS.steps) % RAFTS.steps) + RAFTS.steps) % RAFTS.steps;
  const [leaves, twigs] = MATS[(seed >>> 8) % MATS.length]!;
  const lost = LOST[(seed >>> 12) % LOST.length]!;
  art({ key: `raft/${shape}/${cols}/${turn}`, art: () => raftArt(shape, cols, turn) }, 0, 0, [
    leaves,
    twigs,
    lost,
  ]);
}
