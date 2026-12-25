/**
 * Rainwater that runs down the streets to the river (SPEC.md §4 "Rainwater"): in hard rain it gathers
 * along the kerbs, follows the measured lie of the land (`CityRunoff`, step 10 of the pipeline),
 * grows where streets join, and pours into the water. Loaded by itself once it rains hard.
 */
import { decodeRunoff, type RunoffData, type RunoffNetwork } from '@atlas/shared';
import { characterMeters, isFar } from '../characters';
import { drawingUniforms, type Drawing } from '../drawings/frame';
import { placeUniforms } from '../drawings/streets';
import { setChangedUniforms, type GL } from '../gpu';
import { optionalProgram } from '../optional-programs';
import type { Programs } from '../gpu-context';
import { floodUniforms } from '../life/flood';
import { rainMid } from '../life/rain-front';
import type { Flow } from '../life/runoff';
import { roadPlace } from '../roads';
import type { TileId } from '../tiles';
import { flowsAt } from './flood-flow';
import { Reach } from './reach';
import { homeOf, runoffRecords, STRIDE } from './records';
import { runoffFarFragment, runoffFarVertex, runoffFragment, runoffVertex } from './shader';

/** Its program from close by. */
const NEAR = 'ink-runoff';
type Held = { vao: WebGLVertexArrayObject | null; count: number };

/** The least ground a stream drains to be drawn, ha, by how much of the ground a character covers, m. */
const leastArea = (meters: number) => Math.min(5, Math.max(0.2, 0.07 * meters ** 1.5));

export class Runoff {
  /** How full they run now (life/runoff.ts). */
  flow: Flow | undefined;
  private readonly network: RunoffNetwork;
  private readonly tile: TileId;
  /** Made with the first drawing, not in the same turn as the file is read. */
  private records: Float32Array | undefined;
  /** What of it can be pointed at and heard. */
  readonly reach: Reach;
  /** How fast the water of a flood runs, m/s. */
  readonly pace = flowsAt;
  /** Goes with the context, as its programs do. */
  private readonly held = new WeakMap<Programs, Held>();

  constructor(data: RunoffData) {
    this.network = decodeRunoff(data);
    this.tile = homeOf(data.origin);
    this.reach = new Reach(this.network, () => this.flow, leastArea);
  }

  /** Over the characters of the streets; and there the water of a flood runs, too (flood-flow.ts). */
  readonly near: Drawing = (gl, programs, targets, frame) => {
    if (!programs.roads || isFar(frame.view.camera)) return;
    const { roads } = programs;
    const near = [NEAR, runoffVertex, runoffFragment] as const;
    this.draw([gl, programs, targets, frame], near, () => ({
      ...placeUniforms(roads, targets, frame),
      u_rain: rainMid(frame),
    }));
  };

  /** Over the lines that streets are from afar. */
  readonly far: Drawing = (gl, programs, targets, frame) => {
    if (!isFar(frame.view.camera)) return;
    const far = ['ink-runoff-far', runoffFarVertex, runoffFarFragment] as const;
    this.draw([gl, programs, targets, frame], far);
  };

  private draw(
    [gl, programs, targets, frame]: Parameters<Drawing>,
    [id, vertex, fragment]: readonly [id: string, vertex: string, fragment: string],
    more?: () => Record<string, unknown>,
  ) {
    const { flow, tile } = this;
    const flooded = id === NEAR && (frame.weather.flood?.level ?? 0) > 0;
    if (!flow || (flow.small + flow.large <= 0 && !flooded)) return;
    const info = optionalProgram(gl, programs, id, vertex, fragment);
    if (!info) return;
    let held = this.held.get(programs);
    if (!held) {
      this.records ??= runoffRecords(this.network, this.tile);
      this.held.set(programs, (held = upload(gl, this.records)));
    }
    const { placement, view, grid, slots } = frame;
    const meters = characterMeters(view.camera);
    gl.useProgram(info.program);
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        ...more?.(),
        ...floodUniforms(frame.weather.flood),
        u_meterOrigin: frame.lighting.u_meterOrigin,
        u_meterStep: frame.lighting.u_meterStep,
        u_place: roadPlace(placement.tileMatrix(tile), targets, view, grid),
        u_slots: slots,
        u_flow: [flow.small, flow.large],
        u_least: leastArea(meters),
        u_unit: 2 ** (Math.round(2 * Math.log2(meters)) / 2),
        u_time: frame.time,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(held.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, held.count);
    gl.bindVertexArray(null);
  }
}

function upload(gl: GL, records: Float32Array): Held {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.STATIC_DRAW);
  for (let index = 0; index < 4; index++) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, 4, gl.FLOAT, false, STRIDE * 4, index * 16);
    gl.vertexAttribDivisor(index, 1);
  }
  gl.bindVertexArray(null);
  return { vao, count: records.length / STRIDE };
}
