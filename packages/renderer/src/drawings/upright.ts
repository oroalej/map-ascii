/**
 * Whatever stands on the map and leans away from the middle of the screen as the buildings do (tilt.ts),
 * but is neither a building nor a tree: poles, wires, boards, stalls, walls. An `Uprights` is a list of
 * lines, flat pieces and stamps, each somewhere over the ground, which stays as it is while the map is
 * moved: the shader finds where all of it is seen (shaders/drawings/upright.ts). Nothing of this is
 * loaded onto the graphics card, linked or drawn until somebody tilts the map.
 */
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { roadPlace } from '../roads';
import {
  FITTED,
  HALVED,
  KINDS,
  NOTHING,
  PATTERN,
  PATTERNED,
  Upright,
  uprightFragment,
  uprightVertex,
} from '../shaders/drawings/upright';
import { sunward } from '../sunlight';
import type { TileId } from '../tiles';
import { copyPicks, drawingUniforms, Marked, windUniforms, type Drawing } from './frame';
import { stampSheet, stampSize, type Looks, type Stamp } from './furniture';
import { shownOf, tiltUniforms } from './tilt';

/** Tile units east and south, and m up. */
export type Spot = readonly [x: number, y: number, high: number];
/** Numbers a record: `a_at`, `a_along`, `a_up` and `a_look`. */
const PARTS = [3, 3, 3, 4] as const;
export const UPRIGHT_STRIDE = 13;
/** How wide a sheet of pictures is, characters: as the widest of them. */
const WIDE = 32;
/** How many straight pieces a wire that sags is of. */
const PIECES = 6;
const PALE = 0xd8d2c4;
/** More records than a list ever has. */
const MOST = 2 ** 20;

/**
 * A piece may be lit in parts, as a billboard is by its lamps: so many across, from where it begins, and so many
 * down, from its top, each in a step of `PATTERN`. All of them are one number below 0, for the `lit` of a flat
 * piece or a line; a line, and a flat piece from right above, has the upper ones.
 */
export const patterned = (steps: readonly number[]) =>
  -PATTERNED - steps.reduce((all, step, i) => all + step * (PATTERN.steps + 1) ** i, 0);

export { PATTERN };

/** What flat pieces and stamps are drawn with, by name: each in three sizes, as `Stamp`s are. */
export type Pictures<Name extends string = string> = {
  readonly names: readonly Name[];
  readonly texels: Uint8Array;
  /** Each picture's columns, rows and first row in a texel, and a row of those for each size. */
  readonly places: Uint8Array;
};
export function pictures<Name extends string>(
  stamps: Readonly<Record<Name, Stamp>>,
  looks: Looks = {},
): Pictures<Name> {
  const names = Object.keys(stamps) as Name[];
  if (names.length >= NOTHING) throw new Error('More pictures than a record can name');
  const { texels, places } = stampSheet(stamps, looks, WIDE);
  const at = places.slice(0, 3).flatMap((size) =>
    names.flatMap((_, i) => {
      const [columns, rows, first] = size.slice(i * 3, i * 3 + 3) as [number, number, number];
      return [columns, rows, first & 255, first >> 8];
    }),
  );
  return { names, texels, places: Uint8Array.from(at) };
}

export class Uprights<Name extends string = string> {
  /** The records, and how many numbers of it are used. */
  list = new Float32Array(64 * UPRIGHT_STRIDE);
  length = 0;
  /** Goes up whenever they are others. */
  version = 0;
  tile: TileId = { z: 16, x: 0, y: 0 };
  /** Tile units in a meter. */
  meter = 1;
  /** Whether any of them is a wire that sags. */
  hangs = false;
  /** Once they are `sorted`: where each begins, from north to south, and how far the longest goes on. */
  private tops?: { from: Float32Array; longest: number } | undefined;

  /** Those that are drawn `over` others lie right on what stands there already, as a picture on its board. */
  constructor(
    readonly pictures: Pictures<Name>,
    readonly over = false,
    /** Whether they hang so high that from right above they hide whoever goes by under them, as a crown does. */
    readonly aloft = false,
  ) {}

  /** Starts over, for things in and around a tile: any that is near will do. */
  begin(tile: TileId) {
    this.tile = tile;
    this.meter = 1 / metersPerUnit(tile);
    this.length = 0;
    this.hangs = false;
    this.version++;
    this.tops = undefined;
  }

  /**
   * Puts them from north to south, so that of many, which are far more than fit on the screen, only
   * those around it are drawn (`between`). For what doesn't overlap at one height, since it changes
   * which is over which there.
   */
  sort() {
    const count = this.length / UPRIGHT_STRIDE, { list } = this; // prettier-ignore
    const [tops, order] = [new Float32Array(count), new Float64Array(count)];
    let longest = 0;
    for (let i = 0, at = 0; i < count; i++, at += UPRIGHT_STRIDE) {
      const [y, kind] = [list[at + 1]!, list[at + 9]! % KINDS];
      const along = kind === Upright.stamp ? 0 : list[at + 4]!;
      const up = kind === Upright.sheet ? list[at + 7]! : 0;
      // A sheet that lies flat goes both ways, and its far corner as far as the two together.
      tops[i] = y + Math.min(0, along) + Math.min(0, up);
      longest = Math.max(longest, Math.abs(along) + Math.abs(up));
      // Numbers sort many times faster than whatever has to be compared: the top, and then which it is.
      order[i] = Math.round(tops[i]! * 8) * MOST + i;
    }
    order.sort();
    const sorted = new Float32Array(list.length), from = new Float32Array(count); // prettier-ignore
    for (let to = 0; to < count; to++) {
      const i = ((order[to]! % MOST) + MOST) % MOST;
      from[to] = tops[i]!;
      sorted.set(list.subarray(i * UPRIGHT_STRIDE, (i + 1) * UPRIGHT_STRIDE), to * UPRIGHT_STRIDE);
    }
    this.list = sorted;
    this.tops = { from, longest };
  }

  /** The first record that may reach into a strip of the ground, and how many from there on: all, unless `sorted`. */
  between(north: number, south: number): { first: number; count: number } {
    const { tops } = this;
    if (!tops) return { first: 0, count: this.length / UPRIGHT_STRIDE };
    const before = (y: number) => {
      let [low, high] = [0, tops.from.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (tops.from[middle]! < y) low = middle + 1;
        else high = middle;
      }
      return low;
    };
    const first = before(north - tops.longest);
    return { first, count: before(south) - first };
  }

  /** Somewhere on the ground, or so many m over it. */
  at(lngLat: readonly [number, number], high = 0): Spot {
    const { x, y } = lngLatToTile(this.tile, ...lngLat);
    return [x, y, high];
  }

  /**
   * A line a character wide, as a pole or a wire, which sags so many m in its middle. One that is
   * `thick` keeps the ground beside it clear, and may be `lit` as a flat piece is.
   * It is of the characters of a stroke, of one `glyph`, or has the words of a picture (its large one's
   * first row) in its middle, and to its ends what they begin with: from right above, and not where the
   * map leans so far that what hangs from it, on its right, is seen.
   */
  line(
    from: Spot,
    to: Spot,
    {
      ink = PALE,
      sag = 0,
      glyph = 0,
      words,
      thick = false,
      lit = 0,
    }: {
      ink?: number;
      sag?: number;
      glyph?: number;
      words?: Name | undefined;
      thick?: boolean;
      lit?: number;
    } = {},
  ) {
    const drawn = words === undefined ? glyph : 256 + this.named(words);
    const way = apart(from, to);
    const pieces = sag ? PIECES : 1;
    this.hangs ||= sag > 0;
    for (let i = 0; i < pieces; i++)
      this.add(
        from,
        way,
        [i / pieces, (i + 1) / pieces, sag],
        [Upright.line, drawn, lit < 0 ? lit : thick ? 1 + lit : -lit, ink],
      );
  }

  /**
   * A flat piece: from a corner to the next, and from there to the one beside. A wall goes along its
   * foot and up; a roof along and across. Its `front` is the side on which it runs to the right, or for
   * what lies flat the one that is seen; without a `back` it is the same from both. The picture is
   * stretched over all of it, or repeats every so many m, or is as large as it was drawn if it `fits`, for
   * words: what is in its corner fills the rest. Once the streetlights are on it is so brightly
   * `lit`, as by lamps of its own, or in parts (`patterned`).
   */
  sheet(
    [x, y, high]: Spot,
    next: Spot,
    beside: Spot,
    look: {
      front: Name | null;
      back?: Name | null;
      ink?: number;
      every?: number;
      fits?: boolean;
      lit?: number;
    },
  ) {
    const { front, back = front, ink = PALE, every, fits, lit = 0 } = look;
    const along = apart([x, y, high], next);
    const long = Math.hypot(along[0], along[1]) / this.meter;
    const repeats = every ? Math.max(1, Math.min(250, Math.round(long / every))) : 0;
    const times = fits ? FITTED : repeats;
    const drawn = this.named(front) + 256 * this.named(back);
    this.add([x, y, high], along, apart([x, y, high], beside), [Upright.sheet + KINDS * times, drawn, lit, ink]); // prettier-ignore
  }

  /** A flat piece with three corners, such as one side of a cone, from its foot to its top. Its picture is stretched over it. */
  facet([x, y, high]: Spot, next: Spot, top: Spot, front: Name, ink = PALE) {
    const drawn = this.named(front) * 257;
    this.add([x, y, high], apart([x, y, high], next), apart([x, y, high], top), [Upright.sheet + KINDS * HALVED, drawn, 0, ink]); // prettier-ignore
  }

  /**
   * A picture that is upright on the screen, with its middle there. `on` as for what stands on a flat
   * map: 1 shines day and night, 0 with the streetlights, -1 not at all; `tint` is life/lights.ts's.
   * One that `moves` (shaders/drawings/streets.ts `Moves`) goes through its `looks`, each `seed` on its own.
   */
  stamp(
    at: Spot,
    picture: Name,
    { ink = PALE, on = 0, tint = 0, look = 0, moves = 0, seed = 0, looks = 1 } = {},
  ) {
    this.add(at, [moves, seed & 31, looks], NOWHERE, [Upright.stamp + KINDS * tint, this.named(picture) + 256 * look, on, ink]); // prettier-ignore
  }

  private named(name: Name | null) {
    return name === null ? NOTHING : this.pictures.names.indexOf(name);
  }

  private add(...parts: readonly (readonly number[])[]) {
    if (this.length + UPRIGHT_STRIDE > this.list.length) {
      const { list } = this;
      (this.list = new Float32Array(list.length * 2)).set(list);
    }
    for (const part of parts) {
      this.list.set(part, this.length);
      this.length += part.length;
    }
  }
}
const NOWHERE = [0, 0, 0] as const;
const apart = (a: Spot, b: Spot): Spot => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];

/** The tile that a view's middle is in, to `begin` with: its units are fine enough for all around it. */
export function tileAround({ lng, lat }: { lng: number; lat: number }): TileId {
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, lng, lat);
  return { z: 16, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
}

export const linkUprights = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-uprights', uprightVertex, uprightFragment);

type Held = {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  stamps: WebGLTexture;
  places: WebGLTexture;
  sent: number;
  first: number;
};
/** Goes with the programs, and so with the context. */
const held = new WeakMap<Programs, WeakMap<Uprights, Held>>();

function ready(gl: GL, programs: Programs, uprights: Uprights): Held {
  let all = held.get(programs);
  if (!all) held.set(programs, (all = new WeakMap()));
  let own = all.get(uprights);
  if (!own) {
    const { names, texels, places } = uprights.pictures;
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    PARTS.forEach((_, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    });
    own = {
      vao,
      buffer,
      stamps: createTexture(gl, gl.RGBA8, gl.RGBA, WIDE, texels.length / 4 / WIDE, texels),
      places: createTexture(gl, gl.RGBA8, gl.RGBA, names.length, 3, places),
      sent: -1,
      first: -1,
    };
    all.set(uprights, own);
  }
  if (own.sent !== uprights.version) {
    gl.bindBuffer(gl.ARRAY_BUFFER, own.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, uprights.list.subarray(0, uprights.length), gl.DYNAMIC_DRAW);
    own.sent = uprights.version;
  }
  return own;
}

/** Starts with another record. */
function startAt(gl: GL, own: Held, first: number) {
  if (own.first === first) return;
  own.first = first;
  gl.bindVertexArray(own.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, own.buffer);
  let from = first * UPRIGHT_STRIDE * 4;
  PARTS.forEach((size, i) => {
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, UPRIGHT_STRIDE * 4, from);
    from += size * 4;
  });
}

/** How far off the screen something may stand and still be seen on it, characters: half a large stamp. */
const ASIDE = 8;

/**
 * Draws them into the picks that are bound, over the ground and the roofs. What stands still `tells`
 * where it is seen (`u_shown`), and then trees, whoever goes by, light and the pointer mind it as they
 * do a building; for what is drawn anew in every frame, after the ground, it only is to be seen.
 */
export function drawUprights(
  uprights: Uprights,
  tells: boolean,
  ...[gl, programs, targets, frame]: Parameters<Drawing>
): void {
  if (!uprights.length || (tells && !frame.shown)) return;
  const info = linkUprights(gl, programs);
  if (!info || (tells && !shownOf(programs))) return;
  const u_place = roadPlace(frame.placement.tileMatrix(uprights.tile), targets, frame.view, frame.grid); // prettier-ignore
  // They lean outward, so what is seen on the screen stands there too.
  const [, tall, , top] = u_place, aside = ASIDE * frame.box[1]; // prettier-ignore
  const { first, count } = uprights.between((-aside - top) / tall, (frame.slots[1] * frame.box[1] + aside - top) / tall); // prettier-ignore
  if (!count) return;
  const own = ready(gl, programs, uprights);
  startAt(gl, own, first);
  const { vao, stamps, places } = own;
  // Wires hang before many a wall, and would cut the names on it to pieces.
  const yields = tells && uprights.hangs;
  if (yields) copyPicks(gl, frame);
  raise(info, { vao, count, tells, aloft: uprights.aloft }, gl, programs, targets, frame, {
    u_place,
    u_stamps: stamps,
    u_places: places,
    u_over: uprights.over,
    ...(yields && { u_yields: true, u_flat: frame.picks }),
  });
}

/** The same for records that `info` finds by itself (roof-things.ts), with what it asks for besides. */
export function raise(
  info: ProgramInfo,
  {
    vao,
    count,
    tells,
    bare,
    aloft,
  }: {
    vao: WebGLVertexArrayObject;
    count: number;
    tells: boolean;
    bare?: boolean;
    aloft?: boolean;
  },
  ...[gl, programs, targets, frame, given]: [
    ...Parameters<Drawing>,
    Parameters<typeof setChangedUniforms>[1],
  ]
): void {
  const shown = tells ? shownOf(programs) : undefined;
  if (tells && !shown) return;
  // Without attributes, triangles of one draw cost a fraction of as many instances.
  const draw = () =>
    bare
      ? gl.drawArrays(gl.TRIANGLES, 0, 6 * count)
      : gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  const { lighting } = frame;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...windUniforms(frame),
      ...tiltUniforms(targets, frame),
      u_slots: frame.slots,
      u_sun: sunward(frame.sun),
      u_large: Math.min(stampSize(frame.metersPerPx * frame.box[0]), 2),
      u_lamps: lighting.u_lampShow * Math.min(1, Math.max(0, 1.5 - 2 * lighting.u_lampDay)),
      u_day: frame.daylight * (1 - 0.4 * (frame.weather.gloom ?? frame.weather.rain)),
      u_tells: false,
      u_over: false,
      u_yields: false,
      u_flat: targets.glyphTex,
      ...given,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(vao);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.STENCIL_TEST);
  const mark = Marked.stands | (frame.shown ? Marked.leans : aloft ? Marked.trees : 0);
  gl.stencilFunc(gl.ALWAYS, mark, mark);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  draw();
  gl.disable(gl.STENCIL_TEST);
  if (shown) {
    shown.told = (shown.told ?? 0) + count;
    // The same characters once more, those that nothing else of it was drawn over.
    gl.bindFramebuffer(gl.FRAMEBUFFER, shown.framebuffer);
    gl.depthFunc(gl.EQUAL);
    // It is what is drawn into, so it can't be read.
    setChangedUniforms(info, { u_shown: targets.glyphTex, u_tells: true }, programs.fullUniforms);
    draw();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  }
  gl.depthFunc(gl.LESS);
  gl.disable(gl.DEPTH_TEST);
  gl.bindVertexArray(null);
}
