/** Puts the paddies on the map (shader.ts), over the farmland's own characters. */
import { characterMeters } from '../characters';
import type { DrawingFrame } from '../drawings/frame';
import { drawingUniforms, windUniforms } from '../drawings/frame';
import { soilUniforms } from '../drawings/quarters';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { frontUniforms } from '../life/rain-front';
import { SKY } from '../life/sky';
import { EVERGREEN, type YearNow } from '../life/year';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { mirrorUniforms, type Moment } from './mirror';
import { hedgeUniforms } from './hedges';
import type { FieldLay } from './lay';
import { ARCS, packArcs, SQUARES } from './lay-glsl';
import type { Box, Ground } from './land';
import { PATCH, placeOf, sheetOf } from './plots';
import { paddyFragment } from './shader';
import { drawStanding } from './stand/drawing';

/** Up to so much ground to a character, m, a plot is still a patch of more than one. */
export const FARTHEST = 12;

/** The place of a block in view (lay.ts `slotOf`), and its texels, which nobody changes any more: new ones are another array. */
export type Patch = { slot: number; texels: Uint8Array };

type Held = {
  lay: FieldLay;
  texture: WebGLTexture;
  sent: Map<number, Uint8Array>;
  /** What was asked of it last: the same array again has nothing new. */
  last?: readonly Patch[];
  arcs: WebGLTexture;
  near: WebGLTexture;
  /** The squares whose arcs it knows. */
  known: Set<number>;
};
/** Goes with the program, and so with the context. */
const holds = new WeakMap<ProgramInfo, Held>();

function hold(gl: GL, lay: FieldLay): Held {
  const { cols, rows } = sheetOf(lay.slots);
  const { texels, rows: down } = packArcs(lay);
  const near = createTexture(gl, gl.RGBA16UI, gl.RGBA_INTEGER, Math.max(1, lay.cols) * SQUARES.texels, Math.max(1, lay.rows), null, gl.UNSIGNED_SHORT); // prettier-ignore
  const blank = new Uint16Array(Math.max(1, lay.cols * lay.rows) * SQUARES.texels * 4).fill(SQUARES.bare); // prettier-ignore
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, Math.max(1, lay.cols) * SQUARES.texels, Math.max(1, lay.rows), gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, blank); // prettier-ignore
  return {
    lay,
    texture: createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows),
    sent: new Map(),
    arcs: createTexture(gl, gl.RGBA32F, gl.RGBA, ARCS.across * ARCS.texels, down, texels, gl.FLOAT),
    near,
    known: new Set(),
  };
}
/** Tells it of the arcs near each square in view, the first time that is. */
function sendSquares(gl: GL, { lay, near, known }: Held, view: Box) {
  const texels = new Uint16Array(SQUARES.texels * 4);
  let bound = false;
  for (const square of lay.squares(view)) {
    // Until there is time for it, plain farmland is seen there.
    if (known.has(square) || !lay.ready(square)) continue;
    known.add(square);
    texels.fill(0);
    lay.nearTo(square).forEach((arc, i) => (texels[i] = arc + 1));
    if (!bound) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, near);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      bound = true;
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, (square % lay.cols) * SQUARES.texels, Math.floor(square / lay.cols), SQUARES.texels, 1, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, texels); // prettier-ignore
  }
}
/** Who lives in the fields goes to bed early and gets up before it is light, minutes past midnight. */
const AWAKE = { from: 4.5 * 60, to: 21 * 60 } as const;
const homeLight = (daylight: number, minutes: number) =>
  minutes >= AWAKE.from && minutes < AWAKE.to ? Math.max(0, 1 - 2 * daylight) : 0;
/** The sky's meters go round (life/sky.ts); the ground's do not, and the view says where they are. */
const unwrapped = (origin: readonly number[], [x0, y0, x1, y1]: Box) =>
  [(x0 + x1) / 2, (y0 + y1) / 2].map(
    (middle, axis) => origin[axis]! + SKY.wrap * Math.round((middle - origin[axis]!) / SKY.wrap),
  );

export const linkPaddies = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ink-paddies', fullscreenVertex, paddyFragment);

export function drawPaddies(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  /** Given how much ground a character has, m. */
  patches: (wide: number) => readonly Patch[],
  moment: Moment,
  ground: Ground,
  /** What is in view, or may be before the next picture, m. */
  view: Box,
  /** How the plants stand, of which kind of tree the hedges are, and how well straw burns, 0-1. */
  { nature, hedge, heat = 0 }: { nature: YearNow; hedge?: string | undefined; heat?: number } = { nature: EVERGREEN }, // prettier-ignore
  /** Whether any of the ground in view may be farmland: asked only where crops stand. */
  farmed: () => boolean = () => true,
): void {
  const wide = characterMeters(frame.view.camera);
  if (wide > FARTHEST) return;
  const info = linkPaddies(gl, programs);
  if (!info) return;
  const { lay } = ground;
  let held = holds.get(info);
  if (held?.lay !== lay) {
    for (const old of held ? [held.texture, held.arcs, held.near] : []) gl.deleteTexture(old);
    holds.set(info, (held = hold(gl, lay)));
  }
  const { texture, sent, arcs, near } = held;
  sendSquares(gl, held, view);
  let bound = false;
  const now = patches(wide);
  for (const { slot, texels } of now === held.last ? [] : now) {
    const [x, y] = placeOf(slot);
    const known = sent.get(slot);
    if (known === texels || known?.every((byte, i) => byte === texels[i])) continue;
    if (!bound) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      bound = true;
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, PATCH.cols, PATCH.rows, gl.RGBA, gl.UNSIGNED_BYTE, texels); // prettier-ignore
    sent.set(slot, texels);
  }
  held.last = now;
  gl.useProgram(info.program);
  const uniforms = {
    ...drawingUniforms(targets, frame),
    ...windUniforms(frame),
    ...mirrorUniforms(frame, moment),
    u_rain: frame.time && !frame.weather.front ? frame.weather.rain : 0,
    ...frontUniforms(frame),
    u_plots: texture,
    u_arcs: arcs,
    u_near: near,
    u_lay: [...lay.corner, lay.cols, lay.rows],
    ...hedgeUniforms(hedge, frame.species, nature),
    u_dry: nature.dry,
    u_heat: heat,
    u_day: frame.daylight,
    u_home: homeLight(frame.daylight, moment.minutes),
    u_ground: unwrapped(frame.lighting.u_meterOrigin, view),
    ...soilUniforms(gl, info, frame),
  };
  setChangedUniforms(info, uniforms, programs.fullUniforms);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // On a map that leans they stand up.
  if (frame.shown && farmed()) drawStanding(gl, programs, targets, frame, now, uniforms);
}
