/** Draws the mud of the rivers (shader.ts) into its texture, a texel to a character of the map. */
import { siltLine, SILT_STEP, type LngLat, type Silt } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import type { Fall } from './flow';
import { FALLS, SILT_STRIDE, siltFragment, siltVertex } from './shader';

/** A river that goes on is never near its end, m. */
const ON = 1e6;
const DEGREE = 111_320;

export type SiltRecords = { corner: LngLat; list: Float32Array; count: number };

/** Each stretch of each reach (shader.ts `SILT_STRIDE`), in steps from a corner of them all. */
export function siltRecords({ reaches }: Silt): SiltRecords {
  const lines = reaches.map(siltLine);
  const corner = [0, 1].map((axis) =>
    lines.reduce(
      (least, line) => line.reduce((of, at) => Math.min(of, at[axis]!), least),
      Infinity,
    ),
  ) as [number, number];
  const steps = ([lng, lat]: LngLat) =>
    [lng - corner[0], lat - corner[1]].map((off) => Math.round(off / SILT_STEP)) as [
      number,
      number,
    ];
  const east = Math.cos((corner[1] * Math.PI) / 180) * DEGREE;
  const list = reaches.flatMap(({ half, own, joins, ends }, i) => {
    const line = lines[i]!;
    const along = line.reduce<number[]>((all, at, k) => {
      const last = line[k - 1];
      const step = last ? Math.hypot((at[0] - last[0]) * east, (at[1] - last[1]) * DEGREE) : 0;
      return [...all, (all.at(-1) ?? 0) + step];
    }, []);
    const long = ends ? along.at(-1)! : ON;
    return line
      .slice(1)
      .flatMap((to, k) => [
        ...[...steps(line[k]!), ...steps(to)],
        ...[half[k]! / 10, half[k + 1]! / 10, along[k]!, along[k + 1]!],
        ...[own?.from ?? 0, own?.part ?? 0, long, 0],
        ...(joins ? [joins.from, joins.part, joins.bank * joins.share, joins.since] : [0, 0, 0, 0]),
      ]);
  });
  return { corner, list: Float32Array.from(list), count: list.length / SILT_STRIDE };
}

type Target = { mud: WebGLTexture; framebuffer: WebGLFramebuffer; depth: WebGLRenderbuffer };
type Held = { vao: WebGLVertexArrayObject; of: SiltRecords; size?: string; target?: Target };
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();

function layOut(gl: GL, info: ProgramInfo, records: SiltRecords): Held {
  const known = held.get(info);
  if (known?.of === records) return known;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, records.list, gl.STATIC_DRAW);
  for (let at = 0; at < SILT_STRIDE / 4; at++) {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, SILT_STRIDE * 4, at * 16);
    gl.vertexAttribDivisor(at, 1);
  }
  const anew: Held = { vao, of: records };
  held.set(info, anew);
  return anew;
}

function targetOf(gl: GL, of: Held, slots: readonly [number, number]): Target {
  const size = slots.join();
  if (of.target && of.size === size) return of.target;
  if (of.target) {
    gl.deleteTexture(of.target.mud);
    gl.deleteFramebuffer(of.target.framebuffer);
    gl.deleteRenderbuffer(of.target.depth);
  }
  gl.activeTexture(gl.TEXTURE0);
  const mud = createTexture(gl, gl.RG8, gl.RG, ...slots);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, ...slots);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mud, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  of.size = size;
  return (of.target = { mud, framebuffer, depth });
}

export type MudFrame = {
  records: SiltRecords;
  falls: readonly Fall[];
  seconds: number;
  way: number;
};

/** The mud there is now; nothing until its program has linked. */
export function drawSilt(
  gl: GL,
  programs: Programs,
  frame: DrawingFrame,
  { records, falls, seconds, way }: MudFrame,
): WebGLTexture | undefined {
  const info = optionalProgram(gl, programs, 'ascii-silt', siltVertex, siltFragment);
  if (!info) return undefined;
  const { view, grid, placement, slots, box, offset, base } = frame;
  const { lng, lat } = view.camera;
  const px = (at: LngLat) => {
    const [col, row] = placement.toCell(...at);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY] as const;
  };
  const middle = px([lng, lat]);
  const [east, north] = [px([lng + 0.001, lat])[0], px([lng, lat + 0.001])[1]];
  const all = layOut(gl, info, records);
  const { mud, framebuffer } = targetOf(gl, all, slots);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.disable(gl.BLEND);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.clearBufferfv(gl.DEPTH, 0, [1]);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      u_box: box,
      u_offset: offset,
      u_slots: slots,
      u_perMeter: 1 / frame.metersPerPx,
      u_here: [(lng - records.corner[0]) / SILT_STEP, (lat - records.corner[1]) / SILT_STEP],
      u_middle: middle,
      u_perStep: [
        ((east - middle[0]) * SILT_STEP) / 0.001,
        ((north - middle[1]) * SILT_STEP) / 0.001,
      ],
      u_base: base.map((at) => at & 4095),
      u_time: frame.time,
      u_way: way,
      u_falls: Array.from({ length: FALLS }, (_, i) => {
        const fall = falls.at(-1 - i);
        // One that never was: not begun, and long over.
        return fall ? [seconds - fall.from, Math.max(-1, seconds - fall.until)] : [-1, 1e6];
      }).flat(),
    },
    programs.fullUniforms,
  );
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.depthMask(true);
  gl.bindVertexArray(all.vao);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, records.count);
  gl.disable(gl.DEPTH_TEST);
  gl.bindVertexArray(null);
  return mud;
}
