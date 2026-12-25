/**
 * Rafts of what the flood has carried off (SPEC.md §4 "Storms"): leaves and twigs that have caught in
 * each other, with a basin or a slipper of somebody's among them. The wind takes them slowly along the
 * flooded streets and to their lee side, where they lie at the kerb until a gust frees them. Whoever
 * drives by pushes them aside, and round what is parked they find their way.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { ramp } from '../life/sky';
import { VEHICLES } from '../life/vehicles';
import { between, characterMeters } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import {
  beside,
  crossed,
  inView,
  lngLatOf,
  metersApart,
  nearTo,
  onTile,
  placeBy,
  placeIn,
  placeOn,
  streetsOf,
  type Street,
} from './kerbs';
import type { Flowing, Sight, SightScene, WideStreets } from './sights';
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
  /** And in water that runs down the street, of its own speed. */
  carried: 0.5,
  /** That is looked up only so often, s: it is searched for among all of the city's streets. */
  asks: 0.5,
  aside: 0.35,
  /** How long it takes them to be on their way, s: they are heavy with water. */
  eases: 1.4,
  /** How fast a vehicle pushes one aside, or one that is parked, m/s, and from how far ahead of it and beside it, m. */
  shove: [1.5, 0.5],
  room: [2.6, 1.7],
  /** How far their middle stays off the kerb, m; and how long one lies there, s, and is out again. */
  kerb: 0.9,
  lies: [9, 20],
  frees: [14, 30],
  /** How fast they turn, a turn in so many s, and in how many steps: in few, most of one changes at once. */
  turn: [70, 130],
  steps: 96,
  /** How long one takes to gather, and to come apart, s; and how fast a whirlpool draws it in, m/s. */
  grows: 5,
  sucks: 0.5,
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
  /** Which way along the street the wind takes it, and how fast it goes, m/s along it and to its right. */
  ahead: number;
  going: [along: number, right: number];
  /** How the water there runs down the street, and when that was looked up. */
  runs?: Flowing | undefined;
  asked?: number;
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
    for (const raft of this.rafts) this.drift(raft, scene, passed, wide);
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

  private drift(
    raft: Raft,
    { time, wind, depth, flow, bounds, agents }: SightScene,
    dt: number,
    wide: number,
  ) {
    const { street, seed, going } = raft;
    const { pace, aside, eases, kerb, lies, frees, turn, grows, aground, drawn, sucks } = RAFTS;
    const place = placeOn(street, raft.far);
    const { way } = place;
    const before = this.placeOf(raft);
    const [east, south] = wind ? wind.dir : [1, 0];
    const strength = Math.min(1, wind?.strength ?? 0);
    const along = east * way.x + south * way.y;
    // The wind has to be clearly the other way before one that goes with it turns back.
    if (Math.abs(along) > 0.35) raft.ahead = Math.sign(along);
    // Where the water runs down the street, that takes it along, whatever the wind does.
    if (flow && Math.abs(time - (raft.asked ?? -Infinity)) > RAFTS.asks) {
      raft.asked = time;
      raft.runs = flow(...before, 0);
    }
    const { runs } = raft;
    if (runs) raft.ahead = Math.sign(runs.way[0] * way.x + runs.way[1] * way.y) || 1;
    const blown = between(pace, strength * (0.4 + 0.6 * Math.abs(along)));
    const speed = runs ? Math.max(blown, RAFTS.carried * runs.pace) : blown;
    const room = Math.max(0.2, street.half - kerb);
    const caught = time < raft.lies;
    const lee = Math.sign(south * way.x - east * way.y) || 1;
    const free = time < raft.free;
    let to = caught
      ? [0, 0]
      : // Out in the water again it is taken toward the middle at first.
        [raft.ahead * speed, (free ? -raft.right / room : lee) * aside * speed];
    // A whirlpool takes it, or it would lie on top of that.
    const drain = nearDrain(raft.tile, before, drawn, (at) => depth(...at) > WHIRLS.deep[0]);
    if (drain) {
      raft.goes = true;
      const at = placeBy(street, placeIn(raft.tile.tile, drain.at));
      const [on, off] = [at.far - raft.far, at.right - raft.right];
      const far = Math.max(1, Math.hypot(on, off));
      to = [(on / far) * sucks, (off / far) * sucks];
    }
    const pushed = shoved(before, way, agents, wide);
    for (const i of [0, 1] as const) {
      going[i] += (to[i]! + pushed[i] - going[i]) * Math.min(1, dt / (pushed[i] ? 0.3 : eases));
      if (Math.abs(going[i]) < 0.002) going[i] = 0;
    }
    raft.far += going[0] * dt;
    raft.right += going[1] * dt;
    if (!caught) raft.way += ((2 * Math.PI) / between(turn, sample(seed, 1, 551))) * dt * (seed & 1 ? 1 : -1); // prettier-ignore
    if (Math.abs(raft.right) >= room && !drain) {
      raft.right = Math.sign(raft.right) * room;
      going[1] = 0;
      if (!caught && !free) {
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
        ...{ ahead: dice(i, 6) < 0.5 ? -1 : 1, going: [0, 0], way: 2 * Math.PI * dice(i, 5) },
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
type Two = [number, number];
const nearDrain = (
  tile: WideStreets,
  at: LngLat,
  within: number,
  is: (drain: LngLat) => boolean = () => true,
) => drainsOf(tile).find((drain) => metersApart(drain.at, at) < within && is(drain.at));
/**
 * How fast those who drive or stand by push one that is there, m/s along a street that goes that
 * `way`, and to its right, where a character covers so much ground.
 */
function shoved(
  at: LngLat,
  way: { x: number; y: number },
  agents: SightScene['agents'],
  wide: number,
) {
  const pushed: Two = [0, 0];
  const east = 111_320 * Math.cos((at[1] * Math.PI) / 180);
  for (const { kind, vehicle, lng, lat, ahead, parked, rescue } of agents) {
    if (kind !== 'vehicle' || !vehicle || !ahead) continue;
    const [x, y] = [(at[0] - lng) * east, (lat - at[1]) * 111_320];
    if (Math.abs(x) + Math.abs(y) > 18) continue;
    const [hx, hy] = [(ahead[0] - lng) * east, (lat - ahead[1]) * 111_320];
    // The boat is larger than life (drawings/rescue-boat.ts `hullOf`).
    const [real, boat] = [VEHICLES[vehicle], rescue ? wide : 0];
    const [length, width] = [Math.max(real.length, 12 * boat), Math.max(real.width, 5 * boat)];
    const [far, off] = [x * hx + y * hy, y * hx - x * hy];
    const on = Math.max(0, Math.abs(far) - length / 2) * Math.sign(far);
    const [before, beside] = RAFTS.room;
    const by =
      RAFTS.shove[parked ? 1 : 0] *
      ramp(Math.abs(on), before, 0.4) *
      ramp(Math.abs(off) - width / 2, beside, 0.4);
    if (!by) continue;
    // Away from it: to its side, and ahead of its nose, or it would be run over where the kerb is close.
    const aside = off + (off < 0 ? -0.6 : 0.6);
    const [forth, out] = [on, aside].map((part) => (part * by) / Math.hypot(on, aside)) as Two;
    const [px, py] = [hx * forth - hy * out, hy * forth + hx * out];
    pushed[0] += px * way.x + py * way.y;
    pushed[1] += py * way.x - px * way.y;
  }
  return pushed;
}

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
