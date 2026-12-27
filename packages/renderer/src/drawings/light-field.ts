/**
 * How much light comes to each character of the ground by night, from all that shines there: streetlights,
 * lanterns, open shops, vendors' bulbs, LED screens, sirens, trains, fires, and what a season hangs out. A shadow in one of them is
 * as dark as the share of the light that it takes (life/lamp-shadows.ts `RULE`), so the shadows of leaves
 * (leaf-shadows.ts), of whoever moves (lamp-shadows.ts) and in headlights (headlight-shadows.ts) all ask
 * here how much of it is left. A house stops the light of what is lower than its roof.
 */
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { BULB, FLOOD, ROW_PAIR, SHOP } from '../life/config';
import { tileAt } from '../life/headlight-shadows';
import { LAMP_SHADE, RULE, TAIL, type Light } from '../life/lamp-shadows';
import { LampState, type VisibleLamp } from '../life/lights';
import { smoothstep } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { roadPlace } from '../roads';
import { lightFieldFragment, lightFieldVertex, Walls } from '../shaders/drawings/light-field';
import type { TileId } from '../tiles';
import { coverUniforms } from './cover';
import { drawingUniforms, type DrawingFrame } from './frame';
import { POLE } from './poles';

/** At most so many lights a frame, and so many lamps and shops among them. */
export const MOST = { lights: 400, lamps: 240 } as const;
/** From how dark it is on the lamps shine, to where they are at full. */
const COMES = [0.25, 0.8] as const;
/** Two lights nearer to each other than this, m, are one: a lone lamp's pool, and its color. */
const SAME = 1.5;
/** The heads of one post, which come one after the other, are one light too: less far apart than this, m. */
const HEADS = { apart: 2.5, each: 4 } as const;
/** So far beside a promenade's lamps, m, their pair's color lies from afar: it is no light of its own. */
const BESIDE = 9;

/** The lights of the frame: the same objects each time, of which so many count. */
const lights: Light[] = [];
let found = 0,
  /** The first so many of them stay as they are until the ground is drawn anew: the lamps and shops. */
  still = 0;
const DARK: Light = {
  ...{ x: 0, y: 0, wayX: 0, wayY: 0, half: 0, reach: 0, high: 0, up: 0, bright: 0, widens: 0 },
  ...{ both: false, wash: false, inside: false, carried: false, soft: false },
};
function another(): Light | undefined {
  if (found === MOST.lights) return undefined;
  return Object.assign((lights[found++] ??= { ...DARK }), DARK);
}

/** Where the lamps that burn are, in the units of a tile, and how they are: worked out once a list. */
type Placed = { tile: TileId; at: Float64Array };
const LAMP = 6;
const placed = new WeakMap<readonly VisibleLamp[], Placed>();
function placeLamps(lamps: readonly VisibleLamp[]): Placed {
  let own = placed.get(lamps);
  if (own) return own;
  const tile = tileAt(...(lamps[0]?.pool ?? [0, 0]));
  const unit = metersPerUnit(tile);
  const at = new Float64Array(lamps.length * LAMP);
  let i = 0;
  for (const { state, pool, east, low, level = 1 } of lamps) {
    // Of a crowd's candles each is too faint, and there are too many.
    if (state === LampState.dead || state === LampState.candle) continue;
    const { x, y } = lngLatToTile(tile, ...pool);
    const [shop, flood] = [state === LampState.shop, state === LampState.flood];
    if (!shop && !flood) {
      let one = false;
      for (let k = Math.max(0, i - HEADS.each * LAMP); k < i && !one; k += LAMP)
        one = Math.hypot(at[k]! - x, at[k + 1]! - y) * unit < HEADS.apart;
      if (one) continue;
    }
    at[i++] = x;
    at[i++] = y;
    const tail = flood ? 1 : shop || low ? TAIL.low : TAIL.lamp;
    at[i++] = (lngLatToTile(tile, ...east).x - x) * tail;
    at[i++] = shop ? SHOP.strength : flood ? FLOOD.strength * RULE.soft : level;
    at[i++] = state;
    at[i++] = shop || flood ? LAMP_SHADE.high.low : low ? POLE.lantern : POLE.lamp;
  }
  placed.set(lamps, (own = { tile, at: at.subarray(0, i) }));
  return own;
}

/** Lists the frame's lights, in m from the canvas's corner. */
export function findLights(
  frame: DrawingFrame,
  place: (tile: TileId) => ReturnType<typeof roadPlace>,
) {
  const { lamps, fires = [], agents, placement, grid, view, metersPerPx, colored } = frame;
  found = still = 0;
  const [east, south] = [view.width * metersPerPx, view.height * metersPerPx];
  const seen = (x: number, y: number, by: number) =>
    x > -by && y > -by && x < east + by && y < south + by;
  // They come on as their pools do (shaders/glyph.ts `lamps`).
  const lit = smoothstep(...COMES, 1 - (frame.weather.lampDay ?? frame.daylight));
  if (lamps?.length && lit > 0) {
    const { tile, at } = placeLamps(lamps);
    const [wide, tall, left, top] = place(tile);
    const unit = metersPerUnit(tile);
    for (let i = 0; i < at.length; i += LAMP) {
      const [x, y] = [
        (at[i]! * wide + left) * metersPerPx,
        (at[i + 1]! * tall + top) * metersPerPx,
      ];
      const reach = at[i + 2]! * unit;
      if (!seen(x, y, reach)) continue;
      const light = found < MOST.lamps && another();
      if (!light) break;
      const state = at[i + 4]!;
      const inside = state === LampState.shop;
      Object.assign(light, { x, y, reach, bright: at[i + 3]! * lit, inside, soft: state === LampState.flood }); // prettier-ignore
      light.high = inside ? LAMP_SHADE.high.low : LAMP_SHADE.high.lamp;
      light.up = at[i + 5]!;
    }
  }
  still = found;
  const spot = (at: readonly [number, number]) => {
    const [col, row] = placement.toCell(...at);
    return [(col * view.cellDev.w - grid.shiftX) * metersPerPx, (row * view.cellDev.h - grid.shiftY) * metersPerPx] as const; // prettier-ignore
  };
  const { low } = LAMP_SHADE.high;
  for (const fire of fires) {
    const [x, y] = spot(fire.at);
    const reach = fire.reach * TAIL.low;
    const light = seen(x, y, reach) && another();
    // The house that burns stands round it.
    if (light) Object.assign(light, { x, y, reach, high: low, up: low, bright: fire.strength, inside: true }); // prettier-ignore
  }
  for (const { kind, vehicle, peddler, lng, lat } of agents) {
    if (kind !== 'person' || (vehicle !== 'cart' && !peddler?.lamp)) continue;
    const [x, y] = spot([lng, lat]);
    if (!seen(x, y, BULB.radius)) continue;
    const light = another();
    if (!light) return;
    const bright = BULB.strength * (peddler?.lamp || 1);
    Object.assign(light, {
      x,
      y,
      reach: BULB.radius * TAIL.low,
      high: low,
      up: low,
      bright,
      carried: true,
    });
  }
  if (!colored) return;
  const { list: all, stride, count } = colored(frame);
  const pools = found;
  for (let i = 0; i < count; i++) {
    const at = i * stride;
    const [x, y, bright] = [all[at]! * metersPerPx, all[at + 1]! * metersPerPx, all[at + 7]!];
    const round = !all[at + 2] && !all[at + 3];
    let light: Light | undefined;
    for (let k = 0; round && k < pools && !light; k++) {
      const one = lights[k]!;
      if (Math.abs(one.x - x) < SAME && Math.abs(one.y - y) < SAME && !one.inside) light = one;
    }
    if (!light && round && all[at + 4] === ROW_PAIR.radius) {
      let pair = false;
      for (let k = 0; k < pools; k++) {
        const one = lights[k]!;
        if (one.inside || Math.hypot(one.x - x, one.y - y) > BESIDE) continue;
        one.wash = pair = true;
      }
      if (pair) continue;
    }
    if (light) Object.assign(light, { bright: Math.max(light.bright, bright) });
    else if (!(light = another())) return;
    else Object.assign(light, { x, y, bright, wayX: all[at + 2]!, wayY: all[at + 3]!, reach: all[at + 4]! * (round ? TAIL.low : 1), half: all[at + 5]!, high: Math.min(all[at + 6]!, LAMP_SHADE.high.lamp), up: all[at + 6]!, widens: all[at + 14]!, both: !!all[at + 16] }); // prettier-ignore
    light.wash = true;
  }
}

/** The lights of the frame, once they are found, of which so many count. */
export const lightsFound = () => ({ lights, count: found });

/** Numbers a light: `a_at`, `a_size` and `a_form`. */
const STRIDE = 12,
  /** The one that says that it is the light of the season's stage. */
  STAGE = 10;
/** With room for the light of the season's stage. */
const list = new Float32Array((MOST.lights + 1) * STRIDE);
/** Packs those from one to another; returns how many. */
export function packField(out: Float32Array, frame: DrawingFrame, from: number, to: number) {
  const { box, offset, metersPerPx } = frame;
  for (let i = from; i < to; i++) {
    const one = lights[i]!;
    let at = (i - from) * STRIDE;
    out[at++] = (one.x / metersPerPx + offset[0]!) / box[0];
    out[at++] = (one.y / metersPerPx + offset[1]!) / box[1];
    out[at++] = one.wayX;
    out[at++] = one.wayY;
    out[at++] = one.reach;
    out[at++] = one.half;
    out[at++] = one.up;
    out[at++] = one.bright;
    out[at++] = one.widens;
    out[at++] = one.both ? 1 : 0;
    out[at++] = 0;
    out[at] = one.soft ? Walls.none : one.inside ? Walls.others : Walls.all;
  }
  return Math.max(0, to - from);
}

type Sheet = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
type Target = {
  slots: string;
  /** What stands still, kept until the ground is drawn anew, and with it all that moves. */
  still: Sheet;
  all: Sheet;
  /** Whether `still` is of the ground as it is now, and `all` of this very frame. */
  kept: boolean;
  now: boolean;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

export const linkField = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'light-field', lightFieldVertex, lightFieldFragment);

const known = (programs: Programs): Target | undefined => {
  const info = programs.optional?.get('light-field')?.info;
  return info && held.get(info);
};
/** The ground is drawn anew: what is known of it holds no longer. */
export function forgetField(programs: Programs) {
  const target = known(programs);
  if (target) target.kept = target.now = false;
}
/** That of this frame, if somebody has asked for it. */
export const fieldNow = (programs: Programs): WebGLTexture | undefined => {
  const target = known(programs);
  return target?.now ? target.all.texture : undefined;
};
/** Another frame begins, whose ground may be the same. */
export function nextField(programs: Programs) {
  const target = known(programs);
  if (target) target.now = false;
}

/** Draws it, unless this frame has it already; undefined while its program links. Leaves its target bound. */
export function lightField(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
): WebGLTexture | undefined {
  const info = linkField(gl, programs);
  if (!info) return undefined;
  const { slots, placement, view, grid } = frame;
  const target = readyTarget(gl, info, slots);
  if (target.now) return target.all.texture;
  findLights(frame, (tile) => roadPlace(placement.tileMatrix(tile), targets, view, grid));
  gl.useProgram(info.program);
  const festal = frame.festal?.(programs, frame);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...coverUniforms(targets, frame),
      u_slots: slots,
      // Nothing reads it while there is none, and any texture will do.
      u_festal: festal?.texture ?? targets.glyphTex,
      u_moved: festal?.moved ?? [0, 0],
    },
    programs.fullUniforms,
  );
  gl.viewport(0, 0, ...slots);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  const draw = (count: number) => {
    if (!count) return;
    gl.bindVertexArray(target.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };
  if (!target.kept) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.still.framebuffer);
    gl.clearBufferfv(gl.COLOR, 0, DARKNESS);
    draw(packField(list, frame, 0, still));
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.still.framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.all.framebuffer);
  gl.blitFramebuffer(0, 0, ...slots, 0, 0, ...slots, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.all.framebuffer);
  const moving = packField(list, frame, still, found);
  if (festal) list.fill(0, moving * STRIDE, (moving + 1) * STRIDE)[moving * STRIDE + STAGE] = 1;
  draw(moving + (festal ? 1 : 0));
  gl.disable(gl.BLEND);
  target.kept = target.now = true;
  return target.all.texture;
}
const DARKNESS = [0, 0, 0, 0] as const;

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  const sheet = (): Sheet => ({ texture: {}, framebuffer: gl.createFramebuffer() });
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < STRIDE / 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
    }
    target = { slots: '', still: sheet(), all: sheet(), kept: false, now: false, vao, buffer };
    held.set(info, target);
  }
  if (target.slots !== slots.join()) {
    for (const one of [target.still, target.all]) {
      if (target.slots) gl.deleteTexture(one.texture);
      one.texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
      gl.bindFramebuffer(gl.FRAMEBUFFER, one.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, one.texture, 0);
    }
    target.slots = slots.join();
    target.kept = target.now = false;
  }
  return target;
}
