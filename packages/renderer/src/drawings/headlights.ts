/**
 * Headlights that go where their vehicle goes: every frame each vehicle's light is worked out from
 * where it is drawn, a character at a time, and what it falls on is lit: the road, the near edge of a
 * roof, the rim of a crown, and whoever is in front (shaders/drawings/headlights.ts). In fog it is a
 * short cone that shows by day too. Over the light of the cells' own beams (life/lights.ts), which
 * is all there is from afar. Without a beam there is no program and no target.
 */
import type { EmojiMood } from '@atlas/shared';
import { characterMeters, ramp } from '../characters';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { reachOf, SEEN, SOURCES } from '../life/light-sources';
import {
  driversDay,
  IN_EYES,
  hasHeadlights,
  headlightsOf,
  IN_WAY,
  inTheEyes,
  inTheWay,
  powerOf,
  type Headlights,
  type Stander,
} from '../life/headlights';
import { FIGURE_HEIGHT_M } from '../life/people';
import { between, sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { blindIn } from '../life/street-fog';
import { VEHICLES } from '../life/vehicles';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { headlightFragment, headlightVertex, litFragment } from '../shaders/drawings/headlights';
import { fullscreenVertex } from '../shaders/fullscreen';
import { coverUniforms } from './cover';
import { belowBoards, drawingUniforms, type Drawing, type DrawingFrame } from './frame';
import { TALL } from './movers/figures';
import { feetUniforms, nightly } from './shade';
import { placeUniforms } from './streets';

/** From how many m a character their light takes over from the cells' beams, to where it is all there. */
const FAR = [3.5, 2.8] as const;
/** So far on the ground is seen in the brightest pair, m, and so far that light is followed (light-field.ts). */
const LIGHTS = Math.ceil(reachOf({ high: SOURCES.headlight.high, candela: 4 * SOURCES.headlight.candela }, SEEN.from)); // prettier-ignore
/** How far their light on the road is seen, m. */
const seenTo = (light: Headlights) =>
  reachOf({ high: SOURCES.headlight.high, candela: powerOf(light) * SOURCES.headlight.candela }, SEEN.from); // prettier-ignore
/** So far off the screen a vehicle's light may still come onto it, m, and half a bus. */
const OUT = LIGHTS + 12;
/** At most so many beams a frame: those nearest to the middle of the view. */
export const MOST = 60;
/** Numbers a beam: `a_lamp`, `a_light`, `a_fog`, `a_look` and `a_ways`. */
export const STRIDE = 16 + 4 * IN_WAY;
const ATTRIBUTES = STRIDE / 4;
const list = new Float32Array(MOST * STRIDE);

/** A vehicle's lamps: the middle between them, m from the canvas's corner, the way they shine and how. */
export type Lamps = Pick<Stander, 'x' | 'y' | 'way'> & { light: Headlights };
/** A frame's lamps and who stands about, for the light there is (light-field.ts). */
type Beams = { of: readonly unknown[]; beams: readonly (Lamps & { long: number })[]; standing: readonly Stander[] }; // prettier-ignore
let known: Beams = { of: [], beams: [], standing: [] };

/** Whoever stands on the ground, as wide as they are; a group on foot is one. */
const sizeOf = ({
  kind,
  vehicle,
  people,
}: VisibleAgent): Pick<Stander, 'half' | 'tall'> | undefined => {
  if (vehicle) {
    const { length, width, height } = VEHICLES[vehicle];
    return { half: [length / 2, width / 2], tall: height };
  }
  if (kind === 'person')
    return { half: [0.35, 0.35 + 0.2 * ((people?.length ?? 1) - 1)], tall: FIGURE_HEIGHT_M.adult };
  return kind === 'dog' || kind === 'cat' ? { half: [0.4, 0.3], tall: TALL[kind] } : undefined;
};

/** Where someone has a light in their eyes that nobody has been told of yet, and when it is looked at again, s. */
const glare = { at: undefined as readonly [number, number] | undefined, due: -Infinity, count: 0 };
/** Lets whoever has just had one in their eyes mind it, one now and then. */
export function tellGlare(
  feel: (
    at: readonly [number, number],
    moods: readonly EmojiMood[],
    reach: number,
    cap: number,
  ) => void,
) {
  if (glare.at) feel(glare.at, ['dazzled'], 0.5, 1);
  glare.at = undefined;
}

/** The lamps of the frame's vehicles, and who stands in the streets; worked out once a frame. */
export function headBeams(frame: DrawingFrame): Beams {
  const { view, grid, placement, metersPerPx, daylight, weather, focused, agents, time } = frame;
  const of = [agents, time, view.camera, metersPerPx, daylight, focused, weather.fogLies];
  if (known.of.length && of.every((one, i) => one === known.of[i])) return known;
  const standing: Stander[] = [];
  const beams: (Lamps & { long: number; off: number })[] = [];
  known = { of, beams, standing };
  const near = ramp(characterMeters(view.camera), [FAR[1], FAR[0]]);
  if (focused || !frame.beams || near >= 1) return known;
  const { fogLies } = weather;
  const lampDay = driversDay(weather.lampDay ?? daylight, weather.rain);
  // Most of the day there is nothing to do.
  if (!fogLies && lampDay >= 0.75) return known;
  const placeOf = (lng: number, lat: number) => {
    const [col, row] = placement.toCell(lng, lat);
    return [(col * view.cellDev.w - grid.shiftX) * metersPerPx, (row * view.cellDev.h - grid.shiftY) * metersPerPx] as const; // prettier-ignore
  };
  const [wide, tall] = [view.width * metersPerPx, view.height * metersPerPx];
  const looks = time >= glare.due || time < glare.due - IN_EYES.apart[1];
  const afoot: { at: Stander; place: readonly [number, number] }[] = [],
    minding: typeof afoot = [];
  for (const agent of agents) {
    const size = sizeOf(agent);
    if (!size) continue;
    const [x, y] = placeOf(agent.lng, agent.lat);
    if (Math.max(-x, -y, x - wide, y - tall) > OUT) continue;
    let way: Stander['way'] = [0, -1];
    if (agent.ahead) {
      const [fx, fy] = placeOf(...agent.ahead);
      const long = Math.hypot(fx - x, fy - y);
      if (long) way = [(fx - x) / long, (fy - y) / long];
    }
    const at = { x, y, ...size, way };
    standing.push(at);
    if (looks && agent.kind === 'person' && !agent.vehicle && agent.ahead)
      afoot.push({ at, place: [agent.lng, agent.lat] });
    if (!hasHeadlights(agent)) continue;
    const light = headlightsOf(agent, lampDay, daylight, blindIn(fogLies, [agent.lng, agent.lat]));
    if (!light) continue;
    const { side } = light;
    const [ahead] = size.half;
    beams.push({
      x: x + way[0] * ahead - way[1] * side,
      y: y + way[1] * ahead + way[0] * side,
      way,
      light: { ...light, strength: light.strength * (1 - near), fog: light.fog * (1 - near), tail: light.tail * (1 - near) }, // prettier-ignore
      long: 2 * ahead,
      off: Math.hypot(x - wide / 2, y - tall / 2),
    });
  }
  if (beams.length > MOST) beams.sort((a, b) => a.off - b.off).length = MOST;
  if (looks) {
    for (const one of afoot) if (beams.some((lamps) => inTheEyes(lamps, lamps.light, one.at))) minding.push(one); // prettier-ignore
    const draw = () => sample(glare.count++, 0, 59);
    glare.at = minding[Math.floor(draw() * minding.length)]?.place;
    glare.due = time + (glare.at ? between(draw, IN_EYES.apart) : IN_EYES.look);
  }
  return known;
}

/** Packs the frame's beams into `out`; returns how many. Places are m from the canvas's corner. */
export function packHeadlights(out: Float32Array, frame: DrawingFrame): number {
  const { beams, standing } = headBeams(frame);
  if (!beams.length) return 0;
  out.fill(0);
  const to = 1 / frame.metersPerPx;
  beams.forEach((lamps, i) => {
    const { x, y, way, light, long } = lamps;
    const from = i * STRIDE;
    out.set([x * to, y * to, ...way], from);
    // With both its lamps, how strong each of them is tells `a_look`.
    out.set(
      [light.off, seenTo(light), light.spread, powerOf({ ...light, lamps: [1, 0] })],
      from + 4,
    );
    out.set([light.cone, light.fog, light.tail, long], from + 8);
    out.set([light.cool, light.hard, ...light.lamps], from + 12);
    inTheWay(lamps, { ...light, reach: LIGHTS }, standing).forEach((one, k) => out.set(one, from + 16 + 4 * k)); // prettier-ignore
  });
  return beams.length;
}

type Target = {
  slots: string;
  /** How strongly each character is lit, and a copy of the picks to light them from. */
  beams: WebGLTexture;
  was: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();
/** What is lit in this frame, once it is drawn. */
let shone: Target | undefined;

/** The colored light that the frame has besides, a texel a character (screens/draw.ts). */
export const washed: { by?: WebGLTexture | undefined } = {};

/** What is kept off of it, and of the screens' light, by whoever stands in it (lamp-shadows.ts). */
const lostUniforms = (none: WebGLTexture) => ({
  u_lost: nightly.lost ?? none,
  u_kept: nightly.kept ?? none,
  u_losing: nightly.lost ? 1 : 0,
});

/** What `beamGlsl` asks for; `none` is any texture, for a frame without beams. */
export const beamUniforms = (none: WebGLTexture) => ({
  u_wash: washed.by ?? none,
  u_washed: washed.by ? 1 : 0,
  ...lostUniforms(none),
  u_beams: shone?.beams ?? none,
  u_beamed: shone ? 1 : 0,
});

export const linkBeams = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'headlights', headlightVertex, headlightFragment);
export const linkLit = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'headlit', fullscreenVertex, litFragment);

/** Lights the picks, with whoever stands among them; those who glide are lit as they are printed. */
export const drawHeadlights: Drawing = (gl, programs, targets, frame) => {
  shone = washed.by = undefined;
  const count = programs.lite ? 0 : packHeadlights(list, frame);
  if (!count) return;
  const cast = linkBeams(gl, programs);
  const lit = linkLit(gl, programs);
  if (!cast || !lit) return;
  const target = readyTarget(gl, cast, frame.slots);
  const uniforms = { ...drawingUniforms(targets, frame), ...coverUniforms(targets, frame) };

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...frame.slots);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.bindVertexArray(target.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
  gl.useProgram(cast.program);
  setChangedUniforms(
    cast,
    { ...uniforms, u_slots: frame.slots, u_losing: nightly.lost ? 1 : 0 },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  // Where two shine there is the light of both, in the color of both.
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, target.was);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, ...frame.slots);
  gl.useProgram(lit.program);
  setChangedUniforms(
    lit,
    {
      ...uniforms,
      // Without the streets' strips there is no paint either: any texture will do.
      ...placeUniforms(programs.roads ?? { texture: target.was }, targets, frame),
      ...feetUniforms(frame, target.was),
      ...lostUniforms(target.was),
      u_beams: target.beams,
      u_was: target.was,
      u_ground: frame.groundPicks,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  belowBoards(gl, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
  shone = target;
};

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < ATTRIBUTES; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
    }
    held.set(info, (target = { slots: '', beams: {}, was: {}, framebuffer: gl.createFramebuffer(), vao, buffer })); // prettier-ignore
  }
  if (target.slots !== slots.join()) {
    if (target.slots) for (const old of [target.beams, target.was]) gl.deleteTexture(old);
    target.slots = slots.join();
    target.beams = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    target.was = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.beams, 0);
  }
  return target;
}
