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
import { LONGEST } from '../life/headlight-looks';
import { SHADE } from '../life/headlight-shadows';
import {
  driversDay,
  IN_EYES,
  hasHeadlights,
  HEADLIGHTS,
  headlightsOf,
  IN_WAY,
  inTheEyes,
  inTheWay,
  leaning,
  type Headlights,
  type Stander,
} from '../life/headlights';
import { between, sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { blindIn } from '../life/street-fog';
import { VEHICLES } from '../life/vehicles';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { headlightFragment, headlightVertex, litFragment } from '../shaders/drawings/headlights';
import { fullscreenVertex } from '../shaders/fullscreen';
import { coverUniforms } from './cover';
import { drawingUniforms, type Drawing, type DrawingFrame } from './frame';
import { placeUniforms } from './streets';

/** From how many m a character their light takes over from the cells' beams, to where it is all there. */
const FAR = [3.5, 2.8] as const;
/** So far off the screen a vehicle's light may still come onto it, m: what the longest shows of shadows, and half a bus. */
const OUT = HEADLIGHTS.reach * LONGEST * SHADE.ahead + 6;
/** At most so many beams a frame: those nearest to the middle of the view. */
export const MOST = 60;
/** Numbers a beam: `a_lamp`, `a_light`, `a_fog`, `a_look` and `a_ways`. */
export const STRIDE = 16 + 4 * IN_WAY;
const ATTRIBUTES = STRIDE / 4;
const list = new Float32Array(MOST * STRIDE);

/** A vehicle's lamps: the middle between them, m from the canvas's corner, the way they shine and how. */
export type Lamps = Pick<Stander, 'x' | 'y' | 'way'> & { light: Headlights };
/** Those of the frame, and who stands about, for the shadows they throw (headlight-shadows.ts). */
let [shining, about]: [Lamps[], Stander[]] = [[], []];

/** Whoever stands on the ground, as wide as they are; a group on foot is one. */
const sizeOf = ({ kind, vehicle, people }: VisibleAgent): Stander['half'] | undefined => {
  if (vehicle) return [VEHICLES[vehicle].length / 2, VEHICLES[vehicle].width / 2];
  if (kind === 'person') return [0.35, 0.35 + 0.2 * ((people?.length ?? 1) - 1)];
  return kind === 'dog' || kind === 'cat' ? [0.4, 0.3] : undefined;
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

/** Packs the frame's beams into `out`; returns how many. Places are m from the canvas's corner. */
export function packHeadlights(out: Float32Array, frame: DrawingFrame): number {
  const { view, grid, placement, metersPerPx, daylight, weather, focused, agents } = frame;
  const near = ramp(characterMeters(view.camera), [FAR[1], FAR[0]]);
  [shining, about] = [[], []];
  if (focused || !frame.beams || near >= 1) return 0;
  const { fogLies } = weather;
  const lampDay = driversDay(weather.lampDay ?? daylight, weather.rain);
  // Most of the day there is nothing to do.
  if (!fogLies && lampDay >= 0.75) return 0;
  const placeOf = (lng: number, lat: number) => {
    const [col, row] = placement.toCell(lng, lat);
    return [(col * view.cellDev.w - grid.shiftX) * metersPerPx, (row * view.cellDev.h - grid.shiftY) * metersPerPx] as const; // prettier-ignore
  };
  const [wide, tall] = [view.width * metersPerPx, view.height * metersPerPx];
  const standing: Stander[] = [];
  const looks = frame.time >= glare.due || frame.time < glare.due - IN_EYES.apart[1];
  const afoot: { at: Stander; place: readonly [number, number] }[] = [],
    minding: typeof afoot = [];
  const beams: { at: Stander; light: Headlights; off: number }[] = [];
  for (const agent of agents) {
    const half = sizeOf(agent);
    if (!half) continue;
    const [x, y] = placeOf(agent.lng, agent.lat);
    if (Math.max(-x, -y, x - wide, y - tall) > OUT) continue;
    let way: Stander['way'] = [0, -1];
    if (agent.ahead) {
      const [fx, fy] = placeOf(...agent.ahead);
      const long = Math.hypot(fx - x, fy - y);
      if (long) way = [(fx - x) / long, (fy - y) / long];
    }
    const at = { x, y, half, way };
    standing.push(at);
    if (looks && agent.kind === 'person' && !agent.vehicle && agent.ahead)
      afoot.push({ at, place: [agent.lng, agent.lat] });
    if (!hasHeadlights(agent)) continue;
    const light = headlightsOf(agent, lampDay, daylight, blindIn(fogLies, [agent.lng, agent.lat]));
    if (light) beams.push({ at, light, off: Math.hypot(x - wide / 2, y - tall / 2) });
  }
  if (beams.length > MOST) beams.sort((a, b) => a.off - b.off).length = MOST;
  out.fill(0);
  beams.forEach(({ at: { x, y, half, way }, light }, i) => {
    const [from, to] = [i * STRIDE, 1 / metersPerPx];
    const front = {
      x: x + way[0] * half[0] - way[1] * light.side,
      y: y + way[1] * half[0] + way[0] * light.side,
      way,
    };
    out.set([front.x * to, front.y * to, ...way], from);
    out.set([light.off, light.reach, light.spread, light.strength * (1 - near)], from + 4);
    out.set([light.cone, light.fog * (1 - near), light.tail * (1 - near), 2 * half[0]], from + 8);
    out.set([light.cool, light.hard, ...light.lamps], from + 12);
    inTheWay(front, light, standing).forEach((one, k) => out.set(one, from + 16 + 4 * k));
    // What is thrown far goes by the one that burns, where the other is out.
    const by = leaning(light);
    shining.push({ x: front.x - way[1] * by, y: front.y + way[0] * by, way, light });
    for (const one of afoot) if (inTheEyes(front, light, one.at)) minding.push(one);
  });
  about = standing;
  if (looks) {
    const draw = () => sample(glare.count++, 0, 59);
    glare.at = minding[Math.floor(draw() * minding.length)]?.place;
    glare.due = frame.time + (glare.at ? between(draw, IN_EYES.apart) : IN_EYES.look);
  }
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
/** The same for whoever goes on from it: what is lit, the picks as they were before, and by whom. */
export const headlightsNow = () => shone && { beams: shone.beams, was: shone.was, lamps: shining, standing: about }; // prettier-ignore

/** The colored light that the frame has besides, a texel a character (screens/draw.ts). */
export const washed: { by?: WebGLTexture | undefined } = {};

/** What `beamGlsl` asks for; `none` is any texture, for a frame without beams. */
export const beamUniforms = (none: WebGLTexture) => ({
  u_wash: washed.by ?? none,
  u_washed: washed.by ? 1 : 0,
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
  setChangedUniforms(cast, { ...uniforms, u_slots: frame.slots }, programs.fullUniforms);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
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
      u_beams: target.beams,
      u_was: target.was,
      u_ground: frame.groundPicks,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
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
