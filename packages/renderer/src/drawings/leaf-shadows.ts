/**
 * The shadows of leaves in a streetlight by night (shaders/drawings/leaf-shadows.ts): each lamp that
 * burns throws those of the leaves that hang lower than itself over the ground behind them; the trunks
 * have theirs with all else that stands there (lamp-shadows.ts). Which tree is beside which
 * lamp is worked out here, and again only when the street hardware, the tiles or the leaves are
 * others. They are put on the ground as dark as the share of its light that they keep off (light-field.ts),
 * so another lamp that shines there makes them fainter, or leaves none; and so is what a house shades.
 */
import { TREE_LOOKS } from '@atlas/shared';
import { characterMeters, isFar, ramp } from '../characters';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { StreetFixture } from '../life/fixtures';
import { ENDS, groundLight, reachOf, SOURCES } from '../life/light-sources';
import { LampState, lightByte } from '../life/lights';
import { CROWN_FROM, PALM_FROM } from '../life/still-casters';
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

/** Which trees throw one in a lamp's light. */
export const PAIR = {
  /** There is to be so much of it where the shadow begins, lux. */
  least: 1,
  /** Heads as close together as this, m, throw one shadow of a tree. */
  heads: 3,
  /** The leaves are in two layers: how far up they are of the part of a crown that is lower than the lamp. */
  layers: [0.2, 0.7],
  /** Of the way up to the lamp more than this counts for none: they would lie farther than its light goes. */
  under: 0.92,
  /** How large the sprays are that the shadow is drawn with, m: what a wide lamp blurs more than that is fainter. */
  spray: 0.85,
} as const;
/** The lamps by the style of what they hang on. */
const LAMPS = { streetlight: 'streetlight', lantern: 'lantern', bulb: 'lone' } as const;
/** From how large a character is, m, the shadows go, to where they would be specks. */
const FAR = [1.36, 1.6] as const;
/** How far the leaves of a shaken tree swing, m, and how much later some boughs do, s. */
const SWING = { far: 1.4, late: 0.07 } as const;

/** Numbers a layer: the lamp, its byte and height; the tree; its leaves; the light (`leafShadowVertex`). */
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
    const { style = 'streetlight', state, seed, tip } = fixture;
    const { x, y } = lngLatToTile(on, ...tip);
    const source = SOURCES[LAMPS[style]];
    return [{ x, y, source, reach: reachOf(source, ENDS), byte: lightByte(state, seed) }];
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
        const { look, kind } = treeLook(city, seed, records[i + 5]!);
        const palm = TREE_LOOKS[look] === 'palm';
        const from = tall * (palm ? PALM_FROM : CROWN_FROM);
        const leaves = year ? treeNow(year, kind, seed).leaves : 1;
        for (const lamp of lamps) {
          const { source, reach, byte } = lamp;
          const { high, size, candela } = source;
          // Leaves over a lamp shade the sky, and not the ground: of such a tree only the trunk is seen.
          const top = Math.min(tall, PAIR.under * high);
          if (from >= top) continue;
          const [dx, dy] = [(lamp.x - x) * unit, (lamp.y - y) * unit];
          if (Math.abs(dx) > reach + radius || Math.abs(dy) > reach + radius) continue;
          const far = Math.hypot(dx, dy);
          const layers = (palm ? [0] : PAIR.layers).flatMap((up) => {
            const z = from + (top - from) * up;
            // A crown is as round upright as it is from above.
            const out = palm ? 0 : (2 * (z - from)) / (tall - from) - 1;
            const wide = radius * Math.sqrt(Math.max(0, 1 - out * out));
            const times = high / (high - z);
            if (groundLight(source, Math.max(0, far - wide) * times) < PAIR.least) return [];
            const blur = (size * z) / (high - z);
            const plain = (PAIR.spray * times) / (PAIR.spray * times + blur);
            return [[lamp.x, lamp.y, byte, high, x, y, wide, seed, +palm, leaves, z, plain, reach, candela]]; // prettier-ignore
          });
          if (!layers.length) continue;
          const others = lit.get(seed) ?? [];
          if (others.some((o) => Math.hypot(o.x - lamp.x, o.y - lamp.y) * unit < PAIR.heads))
            continue;
          lit.set(seed, [...others, lamp]);
          for (const layer of layers) out.push(...layer);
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
        u_field: field.field,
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
      u_field: field.field,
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
