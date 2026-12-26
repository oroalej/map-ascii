/**
 * Creeks in flood (SPEC.md §4 "Storms"): the map has them as lines only, and that is all there is to see
 * of one, until it pours. Then what runs off the streets and the hills makes a torrent of it within half a
 * minute, brown and full of foam, that spills over its banks, and over the paths and the footbridges
 * that cross it; streets go over it on their culverts. A few minutes after the rain it is a line again.
 *
 * How high they stand is the city's rain (life/flood.ts `swellOf`), and up from the city that on the
 * mountain, as its mud comes by (silt/). Here are their ways, and what of them is on screen;
 * `creekFragment` draws it.
 */
import type { Hills, Relief } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import { Marked } from '../drawings/frame';
import { placeUniforms } from '../drawings/streets';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { CREEK_STRIDE, type LifeGeometry } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import { ramp } from '../life/sky';
import { clamp } from '../math';
import { optionalProgram } from '../optional-programs';
import { tileToLngLat } from '../raster/tile-space';
import { inside } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';
import { rapidsAt } from './brooks';
import { ravinesOf } from './ravines';
import { creekFragment, creekVertex } from './creek-shader';
import { slotOf, Strips } from './strips';
import {
  joined,
  MARGIN,
  meet,
  ownOf,
  seedOf,
  spanOf,
  stepsAlong,
  type Step,
  type Way,
} from './ways';

export const CREEKS = {
  /** How far it is from one point of a creek's way to the next, m. */
  step: 6,
  /** How far one in flood reaches to either side of its line, m, and in how many m it is wider and narrower. */
  half: [3, 5.4],
  uneven: 26,
  /** How fast its water goes, m/s. */
  pace: 2.7,
  /** How much mud from the mountain comes by where one begins to rise from that, and stands at its highest. */
  mud: [0.12, 0.55],
  /** How long it takes at least to rise and to drop, s, and how often it is asked how high it should stand. */
  rises: 14,
  falls: 50,
  asks: 0.5,
  /** From how much of it on people mind it, and how far from its water they still do, m. */
  minds: 0.35,
  near: 9,
} as const;

export type Creek = Way & {
  /** What it spans. */
  box: LngLatBounds;
  /** How high it stands, 0-1, and whether that has not been asked yet. */
  risen: number;
  fresh: boolean;
  /** How much of the mountain's mud is in its middle, once that was asked for. */
  mud?: () => number;
  /** Of a stream in a ravine: half as wide as it is, m. The rest are as wide as creeks are. */
  half?: number;
};
/** Which steps of a creek lie so many m apart, whatever its own are. */
function* spread(steps: readonly Step[], apart: number) {
  const long = steps.at(-1)!.along - steps[0]!.along;
  const every = Math.max(1, Math.round((apart * (steps.length - 1)) / long));
  for (let i = every >> 1; i < steps.length; i += every) yield i;
}

/** A tile's or a mountain's (ravines.ts), laid out once; `share` of a step is how much of it is rapids there (brooks.ts). */
export type LaidCreeks = {
  tile: Pick<LifeTile, 'tile'>;
  creeks: readonly Creek[];
  /** By what they were measured. */
  relief: Relief | undefined;
};
/** How muddy a place is just now, 0-1: where that is on the rivers is looked up only once. */
export type MudAt = (place: LngLat) => () => number;
/** Where a creek is close to somebody: its water, and how far off that is, m. */
export type CreekSide = { at: LngLat; away: number };

/** A bank's distance, the same whichever tile asks: up and down between the two of `half`, m. */
function bankAt([lng, lat]: LngLat, side: number): number {
  const [least, most] = CREEKS.half;
  const round = (2 * Math.PI * 111_320) / CREEKS.uneven;
  const wave = Math.sin(lng * round + side) * Math.cos(1.3 * lat * round - side);
  return least + (most - least) * (0.5 + 0.5 * wave);
}

/** Every creek of a tile, down its line, in the tile's own square. */
export function creeksOf(tile: LifeTile, relief?: Relief): Creek[] {
  const { creeks } = tile.life;
  if (!creeks) return [];
  const all: Creek[] = [];
  let line: LngLat[] = [];
  const add = () => {
    if (line.length < 2) return;
    const steps = stepsAlong(line, CREEKS.step, (at) => ({ left: bankAt(at, 0), right: bankAt(at, 2), share: 0 })); // prettier-ignore
    if (relief) for (const step of steps) step.share = rapidsAt(relief, step);
    for (const own of ownOf(tile, steps))
      if (own.length > 1)
        all.push({
          seed: seedOf(own[0]!.at),
          start: 0,
          steps: own,
          box: spanOf(own),
          risen: 0,
          fresh: true,
        });
  };
  for (let i = 0; i < creeks.length; i += CREEK_STRIDE) {
    if (creeks[i + 2]) {
      add();
      line = [];
    }
    line.push(tileToLngLat(tile.tile, { x: creeks[i]!, y: creeks[i + 1]! }));
  }
  add();
  return all;
}

const strips = new Strips();

export class Creeks {
  private tiles: readonly LifeTile[] = [];
  private known = new Map<LifeGeometry, LaidCreeks>();
  private relief: Relief | undefined;
  /** The streams of the mountain, and what they were laid by. */
  private ravines: LaidCreeks | undefined;
  private hills: Hills | undefined;
  private went = 0;
  private asked = -Infinity;
  /** Whether tiles have come since. */
  private anew = true;
  /** Whether any in the tiles there are stands higher than it always does. */
  private up = false;
  get high() {
    return this.up;
  }

  update(tiles: readonly LifeTile[]) {
    this.tiles = tiles;
    const old = this.known;
    this.known = new Map();
    this.all = undefined;
    for (const { life } of tiles) {
      const had = old.get(life);
      if (had) this.known.set(life, had);
    }
    this.anew = true;
  }

  /**
   * Lays out what is not yet, a tile at a time or all at once, by the lie of the land once that is
   * known: true if there was any. `hills` has the streams of the mountain, while there is one.
   */
  lay(relief: Relief | undefined, all = false, hills?: Hills): boolean {
    this.relief = relief;
    let laid = false;
    if (hills !== this.hills || (hills && this.ravines?.relief !== relief)) {
      this.hills = hills;
      this.ravines = hills && ravinesOf(hills, relief);
      this.all = undefined;
      if (!all) return true;
      laid = true;
    }
    for (const tile of this.tiles) {
      const had = this.known.get(tile.life);
      if (had && had.relief === relief) continue;
      if (laid && !all) return true;
      laid = true;
      const creeks = creeksOf(tile, relief);
      const others = [...this.known.values()].flatMap((other) => other.creeks);
      for (const creek of creeks) {
        const before = had?.creeks.find(({ steps }) => steps[0]!.at.join() === creek.steps[0]!.at.join()); // prettier-ignore
        if (before)
          Object.assign(creek, { seed: before.seed, start: before.start, risen: before.risen, fresh: before.fresh }); // prettier-ignore
        else joined(creek, [], others);
        others.push(creek);
      }
      this.known.set(tile.life, { tile, creeks, relief });
      this.all = undefined;
    }
    return laid;
  }
  /** Those that are laid out. */
  get laid(): readonly LaidCreeks[] {
    return (this.all ??= [...(this.ravines ? [this.ravines] : []), ...this.known.values()]);
  }
  private all: readonly LaidCreeks[] | undefined;

  /**
   * On to this frame, `dt` s later: `swell` is the city's rain in them, 0-1, and `mud` how much of the
   * mountain's is at a place; `pours` is how hard it rains on the mountain, 0-1, where its own streams
   * rise. At first they stand as high as they should, and else they take their time.
   */
  step(clock: number, dt: number, swell: number, mud?: MudAt, pours = 0) {
    if (!swell && !mud && !pours && !this.up) return;
    this.went += CREEKS.pace * dt;
    if (!this.anew && Math.abs(clock - this.asked) < CREEKS.asks) return;
    const passed = Math.max(0, clock - this.asked);
    this.asked = clock;
    this.anew = false;
    this.up = false;
    this.lay(this.relief, true, this.hills);
    for (const laid of this.laid)
      for (const creek of laid.creeks) {
        const { steps } = creek;
        const own = laid === this.ravines;
        if (mud && !own) creek.mud ??= mud(steps[steps.length >> 1]!.at);
        const to = Math.max(swell, own ? pours : mud ? ramp(creek.mud!(), ...CREEKS.mud) : 0);
        const most = passed / (to > creek.risen ? CREEKS.rises : CREEKS.falls);
        creek.risen = creek.fresh ? to : creek.risen + clamp(to - creek.risen, -most, most);
        creek.fresh = false;
        this.up ||= creek.risen > 0;
      }
  }
  /** A still map has none. */
  clear() {
    if (this.up)
      for (const { creeks } of this.laid)
        for (const creek of creeks) Object.assign(creek, { risen: 0, fresh: true });
    this.up = false;
    this.anew = true;
    this.asked = -Infinity;
  }

  /** The nearest water of a creek in flood within so many m of a place, if there is any. */
  beside(place: LngLat, within: number = CREEKS.near): CreekSide | undefined {
    if (!this.up) return undefined;
    const perLat = 111_320,
      perLng = perLat * Math.cos((place[1] * Math.PI) / 180);
    let best: CreekSide | undefined;
    for (const { creeks } of this.laid)
      for (const { risen, box, steps } of creeks) {
        if (risen < CREEKS.minds || !meet(box, [...place, ...place], MARGIN)) continue;
        for (const { at, left, right } of steps) {
          const [x, y] = [(at[0] - place[0]) * perLng, (at[1] - place[1]) * perLat];
          const reach = (0.5 * (left + right) + 0.5 * CREEKS.step) * risen;
          if (Math.abs(x) > within + reach || Math.abs(y) > within + reach) continue;
          const away = Math.max(0, Math.hypot(x, y) - reach);
          if (away <= (best?.away ?? within)) best = { at, away };
        }
      }
    return best;
  }
  /** Those in view, a place every so many m, for sound: how high the creek stands there. */
  places(bounds: LngLatBounds, apart = 36): { at: LngLat; risen: number }[] {
    const found: { at: LngLat; risen: number }[] = [];
    if (!this.up) return found;
    for (const { creeks } of this.laid)
      for (const { risen, box, steps } of creeks)
        if (risen > 0.1 && meet(box, bounds, MARGIN))
          for (const i of spread(steps, apart))
            if (inside(bounds, steps[i]!.at, 40)) found.push({ at: steps[i]!.at, risen });
    return found;
  }

  /** The rapids in view, a place every so many m, and how much white water there is. */
  rapids(bounds: LngLatBounds, apart = 36): { at: LngLat; white: number }[] {
    const found: { at: LngLat; white: number }[] = [];
    for (const { creeks } of this.laid)
      for (const { box, steps } of creeks)
        if (meet(box, bounds, MARGIN))
          for (const i of spread(steps, apart)) {
            const { at, share } = steps[i]!;
            if (share > 0.2 && inside(bounds, at, 40)) found.push({ at, white: share });
          }
    return found;
  }

  /** Lays those out that are on screen: whether there are any. */
  private layOut(frame: DrawingFrame, bounds: LngLatBounds): boolean {
    const [wide, tall] = frame.box.map((px) => px * frame.metersPerPx) as [number, number];
    strips.clear();
    for (const { creeks } of this.laid)
      for (const { risen, box, seed, start, steps } of creeks) {
        if (!risen || !meet(box, bounds, MARGIN)) continue;
        for (const { at, east, south, along, left, right } of steps) {
          if (!inside(bounds, at, 30)) {
            strips.end();
            continue;
          }
          const [x, y] = slotOf(frame, at[0], at[1]);
          strips.room(2);
          for (let side = 0; side < 2; side++) {
            const half = (side ? right : left) * risen;
            // Its edge runs in and out, and it is never thinner than a character.
            const off = (side ? 1 : -1) * (1.25 * half + Math.max(wide, tall));
            strips.point(x - (south * off) / wide, y + (east * off) / tall, start + along, off, left * risen, right * risen, east, south, risen, seed); // prettier-ignore
          }
        }
        strips.end();
      }
    return strips.all.length > 0;
  }

  /** `near`, 0-1: how far the water is drawn at all at this zoom (river/draw.ts `waterLit`). */
  draw(
    gl: GL,
    programs: Programs,
    targets: CellTargets,
    frame: DrawingFrame,
    bounds: LngLatBounds,
    near: number,
  ) {
    if (!this.up || !near || !programs.roads || !this.layOut(frame, bounds)) return;
    const info = optionalProgram(gl, programs, 'creeks', creekVertex, creekFragment);
    if (!info) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
    gl.viewport(0, 0, ...frame.slots);
    gl.disable(gl.BLEND);
    // Not over the crowns that hang over it, nor over a building that leans.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.stencilFunc(gl.EQUAL, 0, Marked.trees | Marked.leans);
    strips.draw(gl, programs, info, {
      ...placeUniforms(programs.roads, targets, frame),
      u_slots: frame.slots,
      // Only ever doubled, or the lanes would slide as the zoom changes.
      u_lane: 1.4 * 2 ** Math.round(Math.log2(frame.box[1] * frame.metersPerPx)),
      u_unit: 2 ** Math.ceil(Math.log2(Math.max(frame.box[0] * frame.metersPerPx, 0.25))),
      u_went: this.went,
      u_near: near,
    });
    gl.disable(gl.STENCIL_TEST);
    gl.bindVertexArray(null);
  }
}
