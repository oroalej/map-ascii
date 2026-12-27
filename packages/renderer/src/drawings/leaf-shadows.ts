/**
 * The shadows of leaves in a streetlight by night (shaders/drawings/leaf-shadows.ts): each lamp that
 * burns throws those of the crowns beside it over the ground behind them. Which tree is beside which
 * lamp is worked out here, and again only when the street hardware, the tiles or the leaves are
 * others. They are put on the ground as dark as the share of its light that they keep off (light-field.ts),
 * so another lamp that shines there makes them fainter, or leaves none; and so is what a house shades.
 */
import { TREE_LOOKS } from '@atlas/shared';
import { characterMeters, isFar, ramp } from '../characters';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { STREETLIGHT } from '../life/config';
import type { StreetFixture } from '../life/fixtures';
import { TAIL } from '../life/lamp-shadows';
import { LampState, lightByte } from '../life/lights';
import type { YearNow } from '../life/year';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import { roadPlace } from '../roads';
import { leafShadedFragment, leafShadowFragment, leafShadowVertex, SHAKEN } from '../shaders/drawings/leaf-shadows'; // prettier-ignore
import { fullscreenVertex } from '../shaders/fullscreen';
import { treeLook, treeNow, type CityTrees, type TreeTile } from '../species';
import type { TileId } from '../tiles';
import { eased } from '../touch/swing';
import { crownOver, FLOOR } from '../trees';
import { copyPicks, drawingUniforms, windUniforms, type Drawing, type DrawingFrame } from './frame';
import { forgetField, lightField, linkField } from './light-field';

/** Which trees are beside a lamp, m. */
export const PAIR = {
  /** From its head to their rim, and to their middle, at most. */
  rim: 8,
  middle: 14,
  /** Heads as close together as this throw one shadow of a tree. */
  heads: 3,
  /**
   * How much farther than a crown's far rim its shadow goes, of the way there from the lamp. A lantern
   * hangs lower and throws it farther; a tree of less than so many m, less far.
   */
  past: { streetlight: 0.48, lantern: 0.62 },
  tall: 5,
} as const;
/**
 * The boughs of a tree whose rim is no more than so far from a head, m, hang about it, and throw their
 * leaves over the road too: how far round it they reach, m, how far the light throws them, and how
 * many leaves they have to the crown's.
 */
export const BOUGHS = { rim: 3.5, radius: 2.9, reach: 9.5, leaves: 0.8 } as const;
/** From how large a character is, m, the shadows go, to where they would be specks. */
const FAR = [1.36, 1.6] as const;
/** How far the leaves of a shaken tree swing, m, and how much later some boughs do, s. */
const SWING = { far: 1.4, late: 0.07 } as const;

/** Numbers a pair: the lamp, its byte and how far it would throw the shadow, m; the tree; how it is; the light. */
const PARTS = [4, 4, 4, 2] as const;
export const STRIDE = 14;

/** The pairs as the shader reads them (`leafShadowVertex`), with places in the units of the tile `on`. */
export function leafPairs(
  fixtures: readonly StreetFixture[],
  tiles: readonly TreeTile[],
  on: TileId,
  city: CityTrees,
  year?: YearNow,
): number[] {
  const unit = metersPerUnit(on);
  const lamps = fixtures.flatMap((fixture) => {
    if (fixture.kind !== 'streetlight' || fixture.out || fixture.state === LampState.dead)
      return [];
    const { style = 'streetlight' } = fixture;
    // A lone bulb is too dim for one.
    if (style === 'bulb') return [];
    const { x, y } = lngLatToTile(on, ...fixture.tip);
    const past = PAIR.past[style];
    // No shadow goes farther than the light itself.
    const reach = STREETLIGHT.radius * (style === 'lantern' ? TAIL.low : TAIL.lamp);
    return [{ x, y, past, reach, byte: lightByte(fixture.state, fixture.seed) }];
  });
  const out: number[] = [];
  // Whose light already falls through a tree. Its seed is the same in each tile that has it.
  const lit = new Map<number, (typeof lamps)[number][]>();
  if (lamps.length)
    for (const { tile, mesh } of tiles) {
      const { records = [] } = mesh.trees ?? {};
      for (let i = 0; i < records.length; i += TREE_STRIDE) {
        const at = tileToLngLat(tile, { x: records[i]!, y: records[i + 1]! });
        const { x, y } = lngLatToTile(on, ...at);
        const [radius, tall] = [records[i + 2]! * metersPerUnit(tile), records[i + 3]!];
        const seed = records[i + 4]!;
        for (const lamp of lamps) {
          const far = Math.hypot(lamp.x - x, lamp.y - y) * unit;
          // One may hang under a crown that is wider than that.
          if (far > Math.max(PAIR.middle, radius) || far - radius > PAIR.rim) continue;
          const others = lit.get(seed) ?? [];
          if (others.some((o) => Math.hypot(o.x - lamp.x, o.y - lamp.y) * unit < PAIR.heads))
            continue;
          lit.set(seed, [...others, lamp]);
          const { look, kind } = treeLook(city, seed, records[i + 5]!);
          const past = 1 + lamp.past * Math.min(1, tall / PAIR.tall);
          const palm = Number(TREE_LOOKS[look] === 'palm');
          const leaves = year ? treeNow(year, kind, seed).leaves : 1;
          out.push(lamp.x, lamp.y, lamp.byte, (far + radius) * past, x, y, radius, seed);
          out.push(palm, leaves, 0, 0, lamp.reach, 1);
          if (palm || far - radius > BOUGHS.rim) continue;
          // They grow from its side of the head.
          const [east, south] = [x - lamp.x, y - lamp.y].map((way) => (way * unit) / (far || 1));
          const [bx, by] = [lamp.x + east! / unit, lamp.y + south! / unit];
          out.push(lamp.x, lamp.y, lamp.byte, BOUGHS.reach, bx, by, BOUGHS.radius, seed ^ 0x5a5a5a);
          out.push(0, leaves * BOUGHS.leaves, (x - bx) * unit, (y - by) * unit, lamp.reach, 1);
        }
      }
    }
  return out;
}

/** The pairs on the GPU, and what they were worked out from. */
type Held = {
  buffer: WebGLBuffer | null;
  vao: WebGLVertexArrayObject | null;
  count: number;
  tile: TileId;
  of: readonly unknown[];
};
const holds = new WeakMap<Programs, Held>();

function pairs(gl: GL, programs: Programs, frame: DrawingFrame): Held {
  const { fixtures, species, weather, view, layers } = frame;
  const of = [
    fixtures,
    species,
    weather.year?.kinds.map(({ leaves }) => leaves).join(),
    ...layers.tiles.map(({ mesh }) => mesh.trees?.records),
  ];
  let held = holds.get(programs);
  if (held && held.of.length === of.length && held.of.every((one, i) => one === of[i])) return held;
  if (!held) {
    const [buffer, vao] = [gl.createBuffer(), gl.createVertexArray()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let at = 0;
    PARTS.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at * 4);
      at += size;
    });
    holds.set(programs, (held = { buffer, vao, count: 0, tile: { z: 16, x: 0, y: 0 }, of }));
  }
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, view.camera.lng, view.camera.lat);
  const tile = { z: 16, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
  const records = leafPairs(fixtures, layers.tiles, tile, species, weather.year);
  gl.bindBuffer(gl.ARRAY_BUFFER, held.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(records), gl.STATIC_DRAW);
  return Object.assign(held, { tile, of, count: records.length / STRIDE });
}

/** Which trees the visitor shakes: where, canvas px, and how far they lean by now and its late boughs, m. */
function shaken({ touches = [], placement, grid, view }: DrawingFrame): number[] {
  const now = touches.flatMap(({ crown, age, shake }) => {
    if (!shake || !crown) return [];
    const [col, row] = placement.toCell(...crown.at);
    const at = [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
    return [[...at, ...[age, age - SWING.late].map((then) => SWING.far * eased(shake, then))]];
  });
  return Array.from({ length: SHAKEN }, (_, i) => now.at(-1 - i) ?? [0, 0, 0, 0]).flat();
}

/** How much of the leaves' shadows there is: none by day, from afar, in the legend's focus, or on a slow machine. */
export const leafShade = ({ view, lighting, focused, crowned, beams }: DrawingFrame): number =>
  focused || crowned || beams === false || isFar(view.camera) || lighting.u_lampDay > 0.75
    ? 0
    : lighting.u_lampShow * (1 - ramp(characterMeters(view.camera), FAR));

type Target = { slots: string; leaf: WebGLTexture; framebuffer: WebGLFramebuffer };
/** Goes with the program, and so with the context. */
const drawn = new WeakMap<ProgramInfo, Target>();

const linkLeaf = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'leaf-shadows', leafShadowVertex, leafShadowFragment);
const linkShaded = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'leaf-shaded', fullscreenVertex, leafShadedFragment);
export const LEAF_SHADOWS_AHEAD: readonly AheadLink[] = [linkField, linkLeaf, linkShaded];

export const drawLeafShadows: Drawing = (gl, programs, targets, frame) => {
  forgetField(programs);
  const { view, grid, placement, slots, ground } = frame;
  const u_near = programs.lite ? 0 : leafShade(frame);
  if (u_near <= 0) return;
  const held = pairs(gl, programs, frame);
  const [info, shaded] = [linkLeaf(gl, programs), linkShaded(gl, programs)];
  const field = lightField(gl, programs, targets, frame);
  if (field) gl.bindFramebuffer(gl.FRAMEBUFFER, ground);
  if (!info || !shaded || !field) return;
  const target = readyTarget(gl, info, slots);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  if (held.count) {
    gl.useProgram(info.program);
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        ...windUniforms(frame),
        u_place: roadPlace(placement.tileMatrix(held.tile), targets, view, grid),
        u_slots: slots,
        u_light: targets.lightTex,
        u_lampDay: frame.lighting.u_lampDay,
        u_shimmer: frame.lighting.u_shimmer,
        u_near,
        u_shaken: shaken(frame),
        u_field: field,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(held.vao);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, held.count);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }
  // The ground under them is read from the characters of whoever moves, which start as a copy of it.
  gl.bindFramebuffer(gl.FRAMEBUFFER, ground);
  copyPicks(gl, frame);
  gl.useProgram(shaded.program);
  setChangedUniforms(
    shaded,
    {
      ...drawingUniforms(targets, frame),
      u_picks: frame.picks,
      u_leaf: target.leaf,
      u_field: field,
      u_near,
      u_floor: FLOOR,
      u_over: crownOver(),
      u_subAttr: targets.subBase.attrTex,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = drawn.get(info);
  if (!target) drawn.set(info, (target = { slots: '', leaf: {}, framebuffer: gl.createFramebuffer() })); // prettier-ignore
  if (target.slots !== slots.join()) {
    if (target.slots) gl.deleteTexture(target.leaf);
    target.slots = slots.join();
    target.leaf = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.leaf, 0);
  }
  return target;
}
