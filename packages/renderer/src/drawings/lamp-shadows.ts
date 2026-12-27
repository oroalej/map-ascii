/**
 * The shadows of whoever moves in the lights of the night: streetlights, open shops, vendors' bulbs,
 * LED screens, sirens, a train's lamps, fires, and a full moon. Each goes away from its light, so it
 * turns and stretches as somebody walks past (life/lamp-shadows.ts). They are cast by whoever casts
 * one by day (shade.ts), and put on the ground's characters before those are drawn over them.
 * Headlights have a drawing of their own (headlight-shadows.ts).
 */
import { characterMeters, ramp } from '../characters';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { BULB, FLOOD, ROW_PAIR, SHOP } from '../life/config';
import { tileAt } from '../life/headlight-shadows';
import { LAMP_SHADE, shadesOf, type Light, type TellShade } from '../life/lamp-shadows';
import { LampState, type VisibleLamp } from '../life/lights';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { roadPlace } from '../roads';
import { lampShadedFragment, lampShadeFragment, lampShadeVertex } from '../shaders/drawings/lamp-shadows'; // prettier-ignore
import { fullscreenVertex } from '../shaders/fullscreen';
import { shadowFall } from '../sunlight';
import type { TileId } from '../tiles';
import { moonShade } from './clouds';
import { coverUniforms } from './cover';
import { drawingUniforms, OFF_GROUND, type Drawing, type DrawingFrame } from './frame';
import { casters, DIMS, nightly, STRIDE as CASTER } from './shade';

/** From how large a character is, m, they go, to where they would be specks. */
const FAR = [1.5, 2] as const;
/** From how much daylight of the lamps on they fade, and where they are gone. */
const DAY = [0.25, 0.75] as const;
/** At most so many lights a frame, so many `lamps` and shops among them, and so many shadows. */
export const MOST = { lights: 400, lamps: 240, shades: 600 } as const;
/** How far off the screen a light may be, m, that somebody on it has a shadow of. */
const OUT = 14;
/** And somebody whose shadow still comes onto it. */
const OFF = LAMP_SHADE.longest + 3;
/** Two lights nearer to each other than this, m, are one: a lone lamp's pool, and its color. */
const SAME = 1.5;
/** So far beside a promenade's lamps, m, their pair's color lies from afar: it is no light of its own. */
const BESIDE = 9;

/** Numbers a shadow: `a_at`, `a_reach`, `a_high`, `a_fall` and `a_light`. */
const PARTS = [2, 4, 3, 4, 4] as const;
export const STRIDE = 17;
const list = new Float32Array(MOST.shades * STRIDE);
/** Everybody's first shadow, then their second and so on: if there is no room for all, the faintest are left out. */
const ranks = Array.from({ length: LAMP_SHADE.each + 1 }, () => new Float32Array(MOST.shades * STRIDE)); // prettier-ignore
const filled = ranks.map(() => 0);

/** How much of the lamps' light there is to have a shadow in, 0-1. */
export function lampLight({ view, weather, daylight, focused, beams }: DrawingFrame): number {
  if (focused || beams === false) return 0;
  const lit = 1 - ramp(weather.lampDay ?? daylight, DAY);
  return lit && lit * (1 - ramp(characterMeters(view.camera), FAR));
}
/** And how much of the moon's: from no farther than that of the lamps, which outshine it. */
const moonLight = (frame: DrawingFrame): number =>
  frame.beams === false ? 0 : moonShade(frame) * (1 - ramp(characterMeters(frame.view.camera), FAR)); // prettier-ignore
/** Whether whoever moves has a shadow by night now, of a lamp or of the moon. */
export const shadedByNight = (frame: DrawingFrame): boolean =>
  lampLight(frame) > 0 || moonLight(frame) > 0;

/** The lights of the frame: the same objects each time, of which so many count. */
const lights: Light[] = [];
let found = 0;
const DARK: Light = {
  ...{ x: 0, y: 0, wayX: 0, wayY: 0, half: 0, reach: 0, high: 0, bright: 0, widens: 0 },
  ...{ both: false, wash: false, inside: false, carried: false, soft: false },
};
function another(): Light | undefined {
  if (found === MOST.lights) return undefined;
  return Object.assign((lights[found++] ??= { ...DARK }), DARK);
}

/** Where the lamps that burn are, in the units of a tile, and how they are: worked out once a list. */
type Placed = { tile: TileId; at: Float64Array };
const LAMP = 5;
const placed = new WeakMap<readonly VisibleLamp[], Placed>();
function placeLamps(lamps: readonly VisibleLamp[]): Placed {
  let own = placed.get(lamps);
  if (own) return own;
  const tile = tileAt(...(lamps[0]?.pool ?? [0, 0]));
  const at = new Float64Array(lamps.length * LAMP);
  let i = 0;
  for (const { state, pool, east, level = 1 } of lamps) {
    // Of a crowd's candles each is too faint, and there are too many.
    if (state === LampState.dead || state === LampState.candle) continue;
    const { x, y } = lngLatToTile(tile, ...pool);
    at[i++] = x;
    at[i++] = y;
    at[i++] = lngLatToTile(tile, ...east).x - x;
    at[i++] = state === LampState.shop ? SHOP.strength : state === LampState.flood ? FLOOD.strength : level; // prettier-ignore
    at[i++] = state;
  }
  placed.set(lamps, (own = { tile, at: at.subarray(0, i) }));
  return own;
}

/** Lists the frame's lights, in m from the canvas's corner. */
function findLights(frame: DrawingFrame, place: (tile: TileId) => ReturnType<typeof roadPlace>) {
  const { lamps, fires = [], agents, placement, grid, view, metersPerPx, colored } = frame;
  found = 0;
  const [east, south] = [view.width * metersPerPx, view.height * metersPerPx];
  const seen = (x: number, y: number, by: number) =>
    x > -by && y > -by && x < east + by && y < south + by;
  if (lamps?.length) {
    const { tile, at } = placeLamps(lamps);
    const [wide, tall, left, top] = place(tile);
    const unit = metersPerUnit(tile);
    for (let i = 0; i < at.length; i += LAMP) {
      const [x, y] = [
        (at[i]! * wide + left) * metersPerPx,
        (at[i + 1]! * tall + top) * metersPerPx,
      ];
      const reach = at[i + 2]! * unit;
      if (!seen(x, y, Math.min(reach, OUT))) continue;
      const light = found < MOST.lamps && another();
      if (!light) break;
      const state = at[i + 4]!;
      const inside = state === LampState.shop;
      Object.assign(light, { x, y, reach, bright: at[i + 3]!, inside, soft: state === LampState.flood }); // prettier-ignore
      light.high = inside ? LAMP_SHADE.high.low : LAMP_SHADE.high.lamp;
    }
  }
  const spot = (at: readonly [number, number]) => {
    const [col, row] = placement.toCell(...at);
    return [(col * view.cellDev.w - grid.shiftX) * metersPerPx, (row * view.cellDev.h - grid.shiftY) * metersPerPx] as const; // prettier-ignore
  };
  const { low } = LAMP_SHADE.high;
  for (const fire of fires) {
    const [x, y] = spot(fire.at);
    const light = seen(x, y, OUT) && another();
    // The house that burns stands round it.
    if (light) Object.assign(light, { x, y, reach: fire.reach, high: low, bright: fire.strength, inside: true }); // prettier-ignore
  }
  for (const { kind, vehicle, peddler, lng, lat } of agents) {
    if (kind !== 'person' || (vehicle !== 'cart' && !peddler?.lamp)) continue;
    const [x, y] = spot([lng, lat]);
    if (!seen(x, y, BULB.radius)) continue;
    const light = another();
    if (!light) return;
    const bright = BULB.strength * (peddler?.lamp || 1);
    Object.assign(light, { x, y, reach: BULB.radius, high: low, bright, carried: true });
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
    if (light) light.bright = Math.max(light.bright, bright);
    else if (!(light = another())) return;
    else Object.assign(light, { x, y, bright, wayX: all[at + 2]!, wayY: all[at + 3]!, reach: all[at + 4]!, half: all[at + 5]!, high: Math.min(all[at + 6]!, LAMP_SHADE.high.lamp), widens: all[at + 14]!, both: !!all[at + 16] }); // prettier-ignore
    light.wash = true;
  }
}

/** Packs the shadows of all `casters` into `out`; returns how many. */
export function packLampShadows(
  out: Float32Array,
  frame: DrawingFrame,
  place: (tile: TileId) => ReturnType<typeof roadPlace>,
): number {
  const { box, offset, metersPerPx, moonCast, view } = frame;
  const strength = lampLight(frame);
  const shine = moonLight(frame);
  const [moonX, moonY, long] = shadowFall(moonCast);
  const moon = shine > 0 && long ? { east: moonX * long, south: moonY * long, dark: LAMP_SHADE.moon * shine } : undefined; // prettier-ignore
  found = 0;
  if (strength > 0) findLights(frame, place);
  if (!found && !moon) return 0;
  const { list: all, count } = casters.now();
  const [across, down] = [box[0] * metersPerPx, box[1] * metersPerPx];
  const [right, bottom] = [view.width * metersPerPx + OFF, view.height * metersPerPx + OFF];
  let at = 0;
  filled.fill(0);
  const tell: TellShade = (east, south, dark, wash, of, rank) => {
    const [own, many] = [ranks[rank]!, filled[rank]!];
    if (many === MOST.shades) return;
    filled[rank] = many + 1;
    const to = many * STRIDE;
    for (let i = 0; i < CASTER; i++) own[to + i] = all[at + i]!;
    own[to + 9] = east / across;
    own[to + 10] = south / down;
    own[to + 11] = of ? dark * strength : dark;
    own[to + 12] = wash * strength;
    own[to + 13] = of ? (of.x / metersPerPx + offset[0]!) / box[0] : 0;
    own[to + 14] = of ? (of.y / metersPerPx + offset[1]!) / box[1] : 0;
    own[to + 15] = of ? of.reach + of.half : 0;
    own[to + 16] = of && !of.inside ? 1 : 0;
  };
  for (let i = 0; i < count; i++) {
    at = i * CASTER;
    // What is up over the lights has none of them, nor has a building.
    if (all[at + 8] === DIMS || all[at + 6]! > LAMP_SHADE.aloft) continue;
    const x = (all[at]! * box[0] - offset[0]!) * metersPerPx;
    const y = (all[at + 1]! * box[1] - offset[1]!) * metersPerPx;
    if (x < -OFF || y < -OFF || x > right || y > bottom) continue;
    shadesOf(x, y, all[at + 7]!, lights, found, moon, tell);
  }
  let shades = 0;
  filled.forEach((many, rank) => {
    const more = Math.min(many, MOST.shades - shades);
    out.set(ranks[rank]!.subarray(0, more * STRIDE), shades * STRIDE);
    shades += more;
  });
  return shades;
}

type Target = {
  slots: string;
  shade: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

const linkCast = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'lamp-shade', lampShadeVertex, lampShadeFragment);
const linkShaded = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'lamp-shaded', fullscreenVertex, lampShadedFragment);
export const LAMP_SHADOWS_AHEAD: readonly AheadLink[] = [linkCast, linkShaded];

/** Puts them on the ground's copy, which is bound, once all who cast one are laid out (`layMoving`). */
export const drawLampShadows: Drawing = (gl, programs, targets, frame) => {
  if (programs.lite || !casters.now().count || !shadedByNight(frame)) return;
  const { placement, view, grid, slots } = frame;
  const count = packLampShadows(list, frame, (tile) => roadPlace(placement.tileMatrix(tile), targets, view, grid)); // prettier-ignore
  if (!count) return;
  const [cast, shaded] = [linkCast(gl, programs), linkShaded(gl, programs)];
  if (!cast || !shaded) return;
  const target = readyTarget(gl, cast, slots);
  const uniforms = { ...drawingUniforms(targets, frame), ...coverUniforms(targets, frame) };

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.bindVertexArray(target.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
  gl.useProgram(cast.program);
  setChangedUniforms(cast, { ...uniforms, u_slots: slots }, programs.fullUniforms);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.useProgram(shaded.program);
  setChangedUniforms(shaded, { ...uniforms, u_shade: target.shade, u_ground: frame.groundPicks }, programs.fullUniforms); // prettier-ignore
  gl.bindVertexArray(programs.emptyVao);
  // The crowns are over them, and what stands in the street stays as it is.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  nightly.cast = target.shade;
};

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let at = 0;
    PARTS.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at * 4);
      at += size;
    });
    held.set(info, (target = { slots: '', shade: {}, framebuffer: gl.createFramebuffer(), vao, buffer })); // prettier-ignore
  }
  if (target.slots !== slots.join()) {
    if (target.slots) gl.deleteTexture(target.shade);
    target.slots = slots.join();
    target.shade = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.shade, 0);
  }
  return target;
}
