/**
 * The rivers under the streets on a map that leans (shaders/drawings/low.ts). The ground's pass draws
 * them flat; `drawLow` keeps those characters, and puts what is seen of them in their place. What runs
 * on the water in every frame is drawn on the flat ones too (`flatRiver`) and then seen as they are
 * (`layRiver`), so that nobody who draws on a river needs to know how low it lies. Whatever stands or
 * floats there by itself asks `lowOf`.
 */
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { roadPlace } from '../roads';
import { records, slotOf, type Records } from '../river/strips';
import { decksFragment, decksVertex, lowFragment, lowRunFragment } from '../shaders/drawings/low';
import { fullscreenVertex } from '../shaders/fullscreen';
import { raisedOf } from '../tilt';
import { drawingUniforms, Marked, type Drawing, type DrawingFrame } from './frame';
import { shoreUniforms } from './shore';
import { shownOf, tiltUniforms } from './tilt';

type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
type Held = {
  slots: string;
  /** The decks and posts over the water, its own characters, and those with what runs on them. */
  over: Target;
  flat: Target;
  run: Target;
  posts: Records;
  /** How low the river was drawn last, m. */
  sunk: number;
};
const holds = new WeakMap<Programs, Held>();
/** Half as thick as a post of a bridge is, m, and how far past the bridge its line goes on: only under it is it seen. */
const POST = { half: 0.8, past: 6 } as const;

const linkDecks = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'low-decks', decksVertex, decksFragment);
const linkRiver = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-low', fullscreenVertex, lowFragment);
const linkRun = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'low-run', fullscreenVertex, lowRunFragment);

/** What the water of a frame lies under the streets, as much as that counts (tilt.ts). */
export const lowOf = ({ tilt, sunk = 0 }: Pick<DrawingFrame, 'tilt' | 'sunk'>) =>
  tilt ? raisedOf(sunk) : 0;
/** How low the rivers of the picture on screen lie, m: whoever is drawn over it goes by that. */
export const sunkShown = (programs: Programs) => holds.get(programs)?.sunk ?? 0;

function heldBy(gl: GL, programs: Programs, slots: readonly [number, number]): Held {
  const old = holds.get(programs);
  if (old?.slots === slots.join()) return old;
  const target = (last?: Target): Target => {
    if (last) gl.deleteTexture(last.texture);
    const framebuffer = last?.framebuffer ?? gl.createFramebuffer();
    const texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer };
  };
  const held = {
    slots: slots.join(),
    over: target(old?.over),
    flat: target(old?.flat),
    run: target(old?.run),
    posts: old?.posts ?? records(gl, [4, 3, 3], true),
    sunk: 0,
  };
  holds.set(programs, held);
  return held;
}

/**
 * How low the rivers of this frame are to be drawn, m: 0 until all that takes has linked. Finds what
 * goes over them first; the picks of what stands still are bound again after it.
 */
export function sink(gl: GL, programs: Programs, targets: CellTargets, frame: DrawingFrame) {
  const last = holds.get(programs);
  if (last) last.sunk = 0;
  const { slots, box, offset, metersPerPx, layers, placement, view, grid } = frame;
  if (!frame.sunk || !programs.roads) return 0;
  const [decks, river, run] = [linkDecks, linkRiver, linkRun].map((link) => link(gl, programs));
  if (!decks || !river || !run) return 0;
  const held = heldBy(gl, programs, slots);
  gl.bindFramebuffer(gl.FRAMEBUFFER, held.over.framebuffer);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.useProgram(decks.program);
  const same = {
    ...{ u_box: box, u_offset: offset, u_slots: slots, u_perMeter: 1 / metersPerPx },
    u_fall: [0, 0, 0],
  };
  gl.colorMask(true, false, false, false);
  for (const { tile, bridges } of [
    ...layers.region.map(({ tile, mesh }) => ({ tile, bridges: mesh.region.roads?.bridges })),
    ...layers.tiles.map(({ tile, mesh }) => ({ tile, bridges: mesh.roads?.bridges })),
  ]) {
    if (!bridges?.count) continue;
    const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
    setChangedUniforms(decks, { ...same, u_place, u_posts: false }, programs.fullUniforms);
    gl.bindVertexArray(bridges.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bridges.count);
  }
  const posts = (frame.posts ?? []).flatMap(({ at, east, south, deck }) => {
    const [col, row] = slotOf(frame, ...at);
    const [x, y] = [col * box[0] - offset[0]!, row * box[1] - offset[1]!];
    const [across, down] = [east, south].map((way) => (way * (deck + POST.past)) / metersPerPx) as [
      number,
      number,
    ];
    return [x - across, y - down, x + across, y + down, POST.half, 0, 0, 0, 0, 0];
  });
  if (posts.length) {
    gl.colorMask(false, true, false, false);
    setChangedUniforms(decks, { ...same, u_place: [1, 1, 0, 0], u_posts: true }, programs.fullUniforms); // prettier-ignore
    gl.bindVertexArray(held.posts.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, held.posts.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(posts), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, posts.length / 10);
  }
  gl.colorMask(true, true, true, true);
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  return (held.sunk = frame.sunk);
}

/** What `lowGlsl` asks for (shaders/drawings/low.ts). */
export const lowUniforms = (programs: Programs, targets: CellTargets, frame: DrawingFrame) => ({
  u_low: lowOf(frame),
  u_over: holds.get(programs)?.over.texture ?? targets.glyphTex,
});

const copy = (
  gl: GL,
  from: WebGLFramebuffer,
  to: WebGLFramebuffer,
  [cols, rows]: readonly [number, number],
) => {
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
  gl.blitFramebuffer(0, 0, cols, rows, 0, 0, cols, rows, gl.COLOR_BUFFER_BIT, gl.NEAREST);
};
const given = (programs: Programs, targets: CellTargets, frame: DrawingFrame) => ({
  ...drawingUniforms(targets, frame),
  ...tiltUniforms(targets, frame),
  ...lowUniforms(programs, targets, frame),
  u_subClass: targets.subBase.classTex,
});

/** Over the streets, whose pass has drawn the rivers and their bridges flat, and under all else. */
export const drawLow: Drawing = (gl, programs, targets, frame) => {
  const held = holds.get(programs);
  const program = frame.shown && frame.sunk && held && linkRiver(gl, programs);
  if (!program) return;
  copy(gl, frame.ground, held.flat.framebuffer, frame.slots);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  gl.useProgram(program.program);
  const { u_shore, u_shored, u_lit } = shoreUniforms(programs, frame, targets.glyphTex);
  setChangedUniforms(
    program,
    {
      ...given(programs, targets, frame),
      ...{
        u_shore,
        u_shored,
        u_lit,
        u_flat: held.flat.texture,
        u_time: frame.time,
        u_daylight: frame.daylight,
      },
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

/** The frame for what runs on the rivers where they lie low: it draws them flat, as they were drawn. */
export function flatRiver(gl: GL, programs: Programs, frame: DrawingFrame) {
  const held = holds.get(programs);
  if (!frame.tilt || !held?.sunk || held.slots !== frame.slots.join()) return undefined;
  copy(gl, held.flat.framebuffer, held.run.framebuffer, frame.slots);
  return { ...frame, framebuffer: held.run.framebuffer, groundPicks: held.flat.texture };
}

/** And puts that where it is seen, in the picks of whoever moves: under the trees, and behind houses. */
export function layRiver(gl: GL, programs: Programs, targets: CellTargets, now: DrawingFrame) {
  const held = holds.get(programs)!,
    program = linkRun(gl, programs)!;
  // As the ground was last drawn, which may be an earlier frame's.
  const frame = { ...now, shown: shownOf(programs)?.texture, sunk: held.sunk };
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees | Marked.leans);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...given(programs, targets, frame),
      ...{ u_flat: held.flat.texture, u_run: held.run.texture, u_ground: frame.groundPicks },
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  gl.bindVertexArray(null);
}
