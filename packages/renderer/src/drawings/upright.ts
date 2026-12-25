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
import { roadPlace } from '../roads';
import {
  KINDS,
  NOTHING,
  Upright,
  uprightFragment,
  uprightVertex,
} from '../shaders/drawings/upright';
import { sunward } from '../sunlight';
import type { TileId } from '../tiles';
import { drawingUniforms, Marked, type Drawing } from './frame';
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

  constructor(readonly pictures: Pictures<Name>) {}

  /** Starts over, for things in and around a tile: any that is near will do. */
  begin(tile: TileId) {
    this.tile = tile;
    this.meter = 1 / metersPerUnit(tile);
    this.length = 0;
    this.version++;
  }

  /** Somewhere on the ground, or so many m over it. */
  at(lngLat: readonly [number, number], high = 0): Spot {
    const { x, y } = lngLatToTile(this.tile, ...lngLat);
    return [x, y, high];
  }

  /**
   * A line a character wide, as a pole or a wire, which sags so many m in its middle. One that is
   * `thick` keeps the ground beside it clear.
   */
  line(from: Spot, to: Spot, { ink = PALE, sag = 0, glyph = 0, thick = false } = {}) {
    const way = apart(from, to);
    const pieces = sag ? PIECES : 1;
    for (let i = 0; i < pieces; i++)
      this.add(
        from,
        way,
        [i / pieces, (i + 1) / pieces, sag],
        [Upright.line, glyph, Number(thick), ink],
      );
  }

  /**
   * A flat piece: from a corner to the next, and from there to the one beside. A wall goes along its
   * foot and up; a roof along and across. Its `front` is the side on which it runs to the right, or for
   * what lies flat the one that is seen; without a `back` it is the same from both. The picture is
   * stretched over all of it, or repeats every so many m.
   */
  sheet(
    [x, y, high]: Spot,
    next: Spot,
    beside: Spot,
    look: { front: Name | null; back?: Name | null; ink?: number; every?: number },
  ) {
    const { front, back = front, ink = PALE, every } = look;
    const along = apart([x, y, high], next);
    const long = Math.hypot(along[0], along[1]) / this.meter;
    const times = every ? Math.max(1, Math.min(250, Math.round(long / every))) : 0;
    const drawn = this.named(front) + 256 * this.named(back);
    this.add([x, y, high], along, apart([x, y, high], beside), [Upright.sheet + KINDS * times, drawn, 0, ink]); // prettier-ignore
  }

  /**
   * A picture that is upright on the screen, with its middle there. `on` as for what stands on a flat
   * map: 1 shines day and night, 0 with the streetlights, -1 not at all; `tint` is life/lights.ts's.
   */
  stamp(at: Spot, picture: Name, { ink = PALE, on = 0, tint = 0, look = 0 } = {}) {
    this.add(at, NOWHERE, NOWHERE, [Upright.stamp + KINDS * tint, this.named(picture) + 256 * look, on, ink]); // prettier-ignore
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
    let from = 0;
    PARTS.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, UPRIGHT_STRIDE * 4, from);
      from += size * 4;
    });
    own = {
      vao,
      buffer,
      stamps: createTexture(gl, gl.RGBA8, gl.RGBA, WIDE, texels.length / 4 / WIDE, texels),
      places: createTexture(gl, gl.RGBA8, gl.RGBA, names.length, 3, places),
      sent: -1,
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
  if (!uprights.length || !frame.shown) return;
  const info = linkUprights(gl, programs);
  const shown = shownOf(programs);
  if (!info || !shown) return;
  const { vao, stamps, places } = ready(gl, programs, uprights);
  const { view, grid, lighting } = frame;
  gl.useProgram(info.program);
  const uniforms = {
    ...drawingUniforms(targets, frame),
    ...tiltUniforms(targets, frame),
    u_slots: frame.slots,
    u_place: roadPlace(frame.placement.tileMatrix(uprights.tile), targets, view, grid),
    u_sun: sunward(frame.sun),
    u_stamps: stamps,
    u_places: places,
    u_large: Math.min(stampSize(frame.metersPerPx * frame.box[0]), 2),
    u_lamps: lighting.u_lampShow * Math.min(1, Math.max(0, 1.5 - 2 * lighting.u_lampDay)),
    u_day: frame.daylight * (1 - 0.4 * (frame.weather.gloom ?? frame.weather.rain)),
    u_tells: false,
  };
  setChangedUniforms(info, uniforms, programs.fullUniforms);
  gl.bindVertexArray(vao);
  const count = uprights.length / UPRIGHT_STRIDE;
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.STENCIL_TEST);
  const mark = Marked.stands | Marked.leans;
  gl.stencilFunc(gl.ALWAYS, mark, mark);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.disable(gl.STENCIL_TEST);
  if (tells) {
    // The same characters once more, those that nothing else of it was drawn over.
    gl.bindFramebuffer(gl.FRAMEBUFFER, shown.framebuffer);
    gl.depthFunc(gl.EQUAL);
    // It is what is drawn into, so it can't be read.
    setChangedUniforms(info, { u_shown: targets.glyphTex, u_tells: true }, programs.fullUniforms);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  }
  gl.depthFunc(gl.LESS);
  gl.disable(gl.DEPTH_TEST);
  gl.bindVertexArray(null);
}
