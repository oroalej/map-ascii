/** Small WebGL2 helpers: programs, textures, framebuffers, and per-tile meshes. */
import { createProgramInfo, setUniforms, type ProgramInfo } from './program-info';
import { SUB } from './glyphs/select';
import { BANK_KIND, BANK_STRIDE } from './life/river-look';
import type { GeometryArrays, GroundGeometry, TileGeometry } from './raster/geometry';
import { ROAD_STRIDE, type RoadMesh } from './raster/road-records';
import { TREE_STRIDE } from './raster/tree-records';
import { haveShops, WALL_STRIDE } from './raster/wall-records';

export type GL = WebGL2RenderingContext;

export function createProgram(gl: GL, vertex: string, fragment: string): ProgramInfo {
  return prepareProgram(gl, vertex, fragment).finish();
}

/** The numbers last uploaded to each program; a new variant or restored context starts empty. */
const uploadedUniforms = new WeakMap<ProgramInfo, Map<string, unknown>>();
const isNumeric = (value: unknown) => typeof value === 'number' || typeof value === 'boolean';
const numericList = (value: unknown): ArrayLike<unknown> | undefined =>
  Array.isArray(value) ? value : ArrayBuffer.isView(value) ? (value as Uint8Array) : undefined;

function sameUniform(uploaded: unknown, value: unknown) {
  if (uploaded === value) return true;
  const a = numericList(uploaded),
    b = numericList(value);
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * `setUniforms` for a program drawn every frame, skipping numbers and numeric lists that
 * haven't changed. A uniform keeps its value in its program, and each program's uniforms are set
 * only here. Everything else (textures above all, whose units other passes rebind) always goes
 * through. `uploadAll` is for harnesses that override values as they're uploaded
 * (`AtlasOptions.fullUniforms`), which need an upload to intercept on every draw.
 */
export function setChangedUniforms(
  program: ProgramInfo,
  values: Record<string, unknown>,
  uploadAll = false,
) {
  if (uploadAll) {
    setUniforms(program, values);
    return;
  }
  let uploaded = uploadedUniforms.get(program);
  if (!uploaded) uploadedUniforms.set(program, (uploaded = new Map<string, unknown>()));
  const changed: Record<string, unknown> = {};
  for (const name in values) {
    const value = values[name];
    if (uploaded.has(name) && sameUniform(uploaded.get(name), value)) continue;
    changed[name] = value;
    if (isNumeric(value)) uploaded.set(name, value);
    else {
      const list = numericList(value);
      // Keep a copy: callers reuse scratch arrays, which would otherwise always compare equal.
      if (list && Array.prototype.every.call(list, isNumeric))
        uploaded.set(name, (list as unknown as number[]).slice());
      else uploaded.delete(name);
    }
  }
  setUniforms(program, changed);
}

export type PendingProgram = {
  ready(): boolean;
  finish(): ProgramInfo;
  cancel(): void;
};

/** How often a cancelled link is checked for completion before its program is deleted. */
const CANCEL_POLL_MS = 250;

/** Link without querying status until parallel compilation completes (or input needs it). */
export function prepareProgram(gl: GL, vertex: string, fragment: string): PendingProgram {
  const extension = gl.getExtension('KHR_parallel_shader_compile');
  const program = gl.createProgram();
  if (!program) throw new Error('ASCII Atlas: cannot allocate shader program');
  const shaders: WebGLShader[] = [];
  let info: ProgramInfo | undefined;
  let cancelled = false;
  const deleteShaders = () => {
    for (const shader of shaders) gl.deleteShader(shader);
    shaders.length = 0;
  };
  const cancel = (linked = false) => {
    if (cancelled || info) return;
    cancelled = true;
    if (gl.isContextLost()) return;
    deleteShaders();
    if (linked) {
      gl.deleteProgram(program);
      return;
    }
    // Deleting a program whose link is still running holds the browser's whole GPU process until
    // that compile ends (7 s measured for the lite select on ANGLE Direct3D11): every tab stalls.
    // So the program is dropped only once its link has completed.
    const drop = () => {
      if (gl.isContextLost()) return;
      if (!extension || gl.getProgramParameter(program, extension.COMPLETION_STATUS_KHR))
        gl.deleteProgram(program);
      else setTimeout(drop, CANCEL_POLL_MS);
    };
    drop();
  };
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('ASCII Atlas: cannot allocate shader');
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
  } catch (error) {
    cancel();
    throw error;
  }
  return {
    ready: () =>
      !cancelled &&
      !gl.isContextLost() &&
      (!extension || Boolean(gl.getProgramParameter(program, extension.COMPLETION_STATUS_KHR))),
    finish: () => {
      if (cancelled || gl.isContextLost())
        throw new Error('ASCII Atlas: shader compilation cancelled');
      if (info) return info;
      try {
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          const details = [
            gl.getProgramInfoLog(program),
            ...shaders.map((s) => gl.getShaderInfoLog(s)),
          ];
          throw new Error(`ASCII Atlas shader error: ${details.filter(Boolean).join('\n')}`);
        }
        info = createProgramInfo(gl, program);
        deleteShaders();
        return info;
      } catch (error) {
        // The status query above waited for the link, so nothing is compiling any more.
        cancel(true);
        throw error;
      }
    },
    cancel: () => cancel(),
  };
}

/** A nearest-filtered, edge-clamped 2D texture. */
export function createTexture(
  gl: GL,
  internalFormat: number,
  format: number,
  width: number,
  height: number,
  data: ArrayBufferView | null = null,
  type: number = gl.UNSIGNED_BYTE,
): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/** The cell-resolution render targets: the map's grid, and the labels' coarser one. */
export type CellTargets = {
  cols: number;
  rows: number;
  /** The label grid (density.ts: labels keep their own cell size). */
  labelCols: number;
  labelRows: number;
  classTex: WebGLTexture;
  attrTex: WebGLTexture;
  idTex: WebGLTexture;
  glyphTex: WebGLTexture;
  /**
   * RGBA8 per-cell light (shaders/cell-light.ts, glyphs/select.ts `shadeTexel`: red the ground's,
   * green the cell's own), water depth (blue, `waterDepth`) and the light grass ink follows (alpha);
   * LINEAR, so the ground can read it filtered.
   */
  shadeTex: WebGLTexture;
  /** RGBA8 overlay on the label grid: 16-bit label glyph code, color index (labels.ts). */
  overlayTex: WebGLTexture;
  /** RGBA8: the shadows and wakes of whoever moves (passes.ts `lifePass`), their sextants and foam. */
  lifeTex: WebGLTexture;
  /** Lazy R32F per-item candle clock tokens; never a render attachment. */
  effectClockTex?: WebGLTexture;
  /** RGBA8 streetlights (passes.ts `lightPass`): pool of light, lamp state and seed, lamp head. */
  lightTex: WebGLTexture;
  /** Static fixtures: ten-bit glyph, part, lamp/phase state, opacity. */
  fixtureTex: WebGLTexture;
  /** Signal light source offsets, approach direction, and occupancy. */
  signalLightTex: WebGLTexture;
  depth: WebGLRenderbuffer;
  cellFbo: WebGLFramebuffer;
  glyphFbo: WebGLFramebuffer;
  shadeFbo: WebGLFramebuffer;
  /**
   * The cell pass again at `SUB.cols × SUB.rows` samples per cell, for sub-cell
   * edges: class, attributes, and feature id, like the cell-resolution targets.
   */
  sub: RasterTargets;
  /**
   * The cell pass without tree crowns, at cell and sub-cell resolution: the crown pass copies
   * them into the live targets and draws the crowns over them, every frame they sway.
   */
  base: RasterTargets;
  subBase: RasterTargets;
};

/** Class, attribute, and id textures with a depth buffer, drawn to together by the cell pass. */
export type RasterTargets = {
  width: number;
  height: number;
  classTex: WebGLTexture;
  attrTex: WebGLTexture;
  idTex: WebGLTexture;
  depth: WebGLRenderbuffer;
  fbo: WebGLFramebuffer;
};

/** The framebuffers that a context is known to take. */
const complete = new WeakMap<GL, Set<string>>();

/**
 * Asks once for each kind of framebuffer, as the size makes no difference: the answer has to come
 * from the GPU's process, once that is through with all it was given, which in a zoom takes a while.
 */
function checkComplete(gl: GL, what: string) {
  let known = complete.get(gl);
  if (!known) complete.set(gl, (known = new Set()));
  if (known.has(what)) return;
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error(`ASCII Atlas: ${what} framebuffer incomplete (0x${status.toString(16)})`);
  }
  known.add(what);
}

function createRasterTargets(gl: GL, width: number, height: number, what: string): RasterTargets {
  // RGBA8 rather than R8 (only red is used): the legend reads it back as RGBA, which then needs
  // no format conversion.
  const classTex = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  const attrTex = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  const idTex = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, classTex, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, attrTex, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, idTex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
  checkComplete(gl, what);
  return { width, height, classTex, attrTex, idTex, depth, fbo };
}

/**
 * Copy one set of raster targets (class, attribute, and id textures and depth) into another of
 * the same size.
 */
export function copyRaster(
  gl: GL,
  from: WebGLFramebuffer,
  to: WebGLFramebuffer,
  width: number,
  height: number,
) {
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
  const all = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2];
  // A blit copies the read buffer to every draw buffer, so one attachment at a time.
  all.forEach((attachment, i) => {
    gl.readBuffer(attachment);
    gl.drawBuffers(all.map((a, j) => (j === i ? a : gl.NONE)));
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  });
  gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  gl.drawBuffers(all);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
}

function deleteRasterTargets(gl: GL, t: RasterTargets) {
  for (const tex of [t.classTex, t.attrTex, t.idTex]) gl.deleteTexture(tex);
  gl.deleteRenderbuffer(t.depth);
  gl.deleteFramebuffer(t.fbo);
}

export function createCellTargets(
  gl: GL,
  cols: number,
  rows: number,
  labelCols: number,
  labelRows: number,
): CellTargets {
  const cell = createRasterTargets(gl, cols, rows, 'cell');
  const sub = createRasterTargets(gl, cols * SUB.cols, rows * SUB.rows, 'sub-cell');
  const base = createRasterTargets(gl, cols, rows, 'cell base');
  const subBase = createRasterTargets(gl, cols * SUB.cols, rows * SUB.rows, 'sub-cell base');
  const glyphTex = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);
  const shadeTex = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const overlayTex = createTexture(gl, gl.RGBA8, gl.RGBA, labelCols, labelRows);
  const lifeTex = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);
  const lightTex = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);
  // Filtered, so the pools fade smoothly across cells (the glyph pass reads the rest unfiltered).
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const fixtureTex = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);
  const signalLightTex = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);

  const [glyphFbo, shadeFbo] = (
    [
      ['glyph', glyphTex],
      ['cell light', shadeTex],
    ] as const
  ).map(([what, texture]) => {
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    checkComplete(gl, what);
    return fbo;
  }) as [WebGLFramebuffer, WebGLFramebuffer];
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return {
    cols,
    rows,
    labelCols,
    labelRows,
    classTex: cell.classTex,
    attrTex: cell.attrTex,
    idTex: cell.idTex,
    glyphTex,
    shadeTex,
    overlayTex,
    lifeTex,
    lightTex,
    fixtureTex,
    signalLightTex,
    depth: cell.depth,
    cellFbo: cell.fbo,
    glyphFbo,
    shadeFbo,
    sub,
    base,
    subBase,
  };
}

export function deleteCellTargets(gl: GL, t: CellTargets) {
  if (t.effectClockTex) gl.deleteTexture(t.effectClockTex);
  for (const tex of [
    t.classTex,
    t.attrTex,
    t.idTex,
    t.glyphTex,
    t.shadeTex,
    t.overlayTex,
    t.lifeTex,
    t.lightTex,
    t.fixtureTex,
    t.signalLightTex,
  ]) {
    gl.deleteTexture(tex);
  }
  gl.deleteRenderbuffer(t.depth);
  gl.deleteFramebuffer(t.cellFbo);
  gl.deleteFramebuffer(t.glyphFbo);
  gl.deleteFramebuffer(t.shadeFbo);
  deleteRasterTargets(gl, t.sub);
  deleteRasterTargets(gl, t.base);
  deleteRasterTargets(gl, t.subBase);
}

/** Replace the overlay's contents (RGBA8 texels from labels.ts `packOverlay`). */
export function uploadOverlay(gl: GL, t: CellTargets, texels: Uint8Array) {
  gl.bindTexture(gl.TEXTURE_2D, t.overlayTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    0,
    t.labelCols,
    t.labelRows,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    texels,
  );
}

/** Replace rows `first` to `end` of the shadows and wakes (RGBA8 texels from passes.ts `lifePass`). */
export function uploadLife(
  gl: GL,
  t: CellTargets,
  texels: Uint8Array,
  [first, end]: readonly [number, number] = [0, t.rows],
) {
  gl.bindTexture(gl.TEXTURE_2D, t.lifeTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const rows = texels.subarray(first * t.cols * 4, end * t.cols * 4);
  gl.texSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    first,
    t.cols,
    end - first,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    rows,
  );
}

/** Replace the streetlights' contents (RGBA8 texels from passes.ts `lightPass`). */
export function uploadLights(gl: GL, t: CellTargets, texels: Uint8Array) {
  gl.bindTexture(gl.TEXTURE_2D, t.lightTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.cols, t.rows, gl.RGBA, gl.UNSIGNED_BYTE, texels);
}

export function uploadEffectClocks(gl: GL, targets: CellTargets, values: Float32Array | undefined) {
  if (!values) {
    if (targets.effectClockTex) gl.deleteTexture(targets.effectClockTex);
    targets.effectClockTex = undefined;
    return;
  }
  if (!targets.effectClockTex) {
    targets.effectClockTex = createTexture(
      gl,
      gl.R32F,
      gl.RED,
      targets.cols,
      targets.rows,
      values,
      gl.FLOAT,
    );
  } else {
    gl.bindTexture(gl.TEXTURE_2D, targets.effectClockTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, targets.cols, targets.rows, gl.RED, gl.FLOAT, values);
  }
}

/** Replace the independent street-hardware texture. */
export function uploadFixtures(gl: GL, t: CellTargets, texels: Uint8Array) {
  gl.bindTexture(gl.TEXTURE_2D, t.fixtureTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.cols, t.rows, gl.RGBA, gl.UNSIGNED_BYTE, texels);
}

/** Replace the cached signal-light source lookup. */
export function uploadSignalLights(gl: GL, t: CellTargets, texels: Uint8Array) {
  gl.bindTexture(gl.TEXTURE_2D, t.signalLightTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.cols, t.rows, gl.RGBA, gl.UNSIGNED_BYTE, texels);
}

export type Mesh = {
  vao: WebGLVertexArrayObject | null;
  buffers: WebGLBuffer[];
  count: number;
  surfaceScale?: number;
  /** The same buffers, an instance for each line or point (drawings/streets.ts). */
  instances?: WebGLVertexArrayObject | null;
};

type GroundMesh = { fills: Mesh; lines: Mesh; points: Mesh };

/** A tile's geometry on the GPU; `region` holds its region-only features. */
export type TileMesh = GroundMesh & {
  crowns: Mesh;
  /** Its rivers' banks (raster/banks.ts), and how many of the indices are the bed's. */
  banks?: Mesh & { bed: number };
  /** A record for each stretch of those banks, for the ground (drawings/shore.ts). */
  shore?: RecordBuffer;
  region: GroundMesh & { roads?: RoadBuffer };
  roads?: RoadBuffer;
  /** Its trees, and their records as well, to look one up (species.ts `treesOf`). */
  trees?: RecordBuffer & { records?: Float32Array };
  /** Its buildings' walls, an instance each (shaders/shadows.ts). */
  walls?: RecordBuffer & { shops: boolean };
  woods?: true;
  /** Where its street paint and furniture are (raster/tile-marks.ts), for the legend. */
  marks?: Float32Array;
  /** Its crowns beside water (raster/shore-trees.ts), where fireflies gather. */
  shoreTrees?: Float32Array;
  /** Its homes (raster/homes.ts), and all that is lit in it at night (raster/glow.ts). */
  homes?: Float32Array;
  /** Its roofs on columns, walls and gates (raster/raised-records.ts). */
  raised?: Float32Array;
  glow?: Float32Array;
};

/** A tile's trees or walls, an instance each (shaders/trees.ts, shaders/shadows.ts). */
export type RecordBuffer = {
  vao: WebGLVertexArrayObject | null;
  buffer: WebGLBuffer | null;
  count: number;
};

/** A tile's road records, an instance each (shaders/roads.ts), and its tracks'. */
export type RoadBuffer = {
  vao: WebGLVertexArrayObject | null;
  rails?: { vao: WebGLVertexArrayObject | null; count: number };
  /** The bridges' (raster/deck-records.ts), in a buffer of their own. */
  bridges?: RecordBuffer;
  /** The drives' to them (raster/driveways.ts). */
  drives?: RecordBuffer;
  /** The empty lots along them (raster/empty-lots.ts). */
  lots?: RecordBuffer;
  buffer: WebGLBuffer | null;
  count: number;
  unitMeters: number;
  /** Which street each is of (`RoadMesh.keys`), and how worn it is on a day (roads.ts). */
  keys?: Uint32Array;
  /** Which are of concrete. */
  concrete?: Uint8Array;
  wear?: { buffer: WebGLBuffer | null; for?: unknown };
};

/** A vertex array over the bound buffer's road records, from the given one on. */
export function roadRecords(gl: GL, first = 0): WebGLVertexArrayObject | null {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  // From and to; half widths and code; along, paint from and paint to.
  [4, 3, 3].reduce(
    (at, size, index) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, ROAD_STRIDE * 4, at);
      gl.vertexAttribDivisor(index, 1);
      return at + size * 4;
    },
    first * ROAD_STRIDE * 4,
  );
  gl.bindVertexArray(null);
  return vao;
}

function uploadRoads(
  gl: GL,
  { records, rails, keys, concrete, bridges, drives, lots, unitMeters }: RoadMesh,
): RoadBuffer {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.STATIC_DRAW);
  const count = records.length / ROAD_STRIDE - rails;
  const [vao, tracks] = [roadRecords(gl), rails ? roadRecords(gl, count) : null];
  return {
    vao,
    ...(tracks && { rails: { vao: tracks, count: rails } }),
    ...(bridges && { bridges: uploadBeside(gl, bridges) }),
    ...(drives && { drives: uploadBeside(gl, drives) }),
    ...(lots && { lots: uploadBeside(gl, lots) }),
    buffer,
    count,
    unitMeters,
    ...(keys && { keys }),
    ...(concrete && { concrete }),
  };
}

/** What goes with a tile's streets, in records as long as theirs. */
function uploadBeside(gl: GL, records: Float32Array): RecordBuffer {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.STATIC_DRAW);
  return { vao: roadRecords(gl), buffer, count: records.length / ROAD_STRIDE };
}

/** Records of a vec4, then a vec2, an instance each; whole numbers go as shares (shaders/packed.ts). */
function uploadRecords(gl: GL, records: Float32Array | Int16Array, stride: number): RecordBuffer {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.STATIC_DRAW);
  const bytes = records.BYTES_PER_ELEMENT;
  const type = records instanceof Int16Array ? gl.SHORT : gl.FLOAT;
  for (const [index, size, at] of [
    [0, 4, 0],
    [1, 2, 4],
  ] as const) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, type, type === gl.SHORT, stride * bytes, at * bytes);
    gl.vertexAttribDivisor(index, 1);
  }
  gl.bindVertexArray(null);
  return { vao, buffer, count: records.length / stride };
}

/** The banks as Life has them (life/river-level.ts `BANK_STRIDE`): an instance to a sample and the next. */
function uploadShore(gl: GL, banks: Float32Array): RecordBuffer {
  const vao = gl.createVertexArray(),
    buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, banks, gl.STATIC_DRAW);
  for (const next of [0, 1])
    for (const [index, size, at] of [
      [0, 4, 0],
      [1, 4, 4],
      [2, 1, BANK_KIND],
    ] as const) {
      const slot = next * 3 + index;
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, BANK_STRIDE * 4, (next * BANK_STRIDE + at) * 4); // prettier-ignore
      gl.vertexAttribDivisor(slot, 1);
    }
  gl.bindVertexArray(null);
  return { vao, buffer, count: Math.max(0, banks.length / BANK_STRIDE - 1) };
}

/** Its whole numbers go to the shaders as shares (shaders/packed.ts). */
function uploadMesh(gl: GL, arrays: GeometryArrays, indices?: Uint32Array): Mesh {
  const count = indices ? indices.length : arrays.ids.length;
  if (count === 0) return { vao: null, buffers: [], count };
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = (target: number, data: ArrayBufferView) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return b;
  };
  const buffers = [
    buffer(gl.ARRAY_BUFFER, arrays.positions),
    buffer(gl.ARRAY_BUFFER, arrays.meta),
    buffer(gl.ARRAY_BUFFER, arrays.ids),
    buffer(gl.ARRAY_BUFFER, arrays.ridge),
  ];
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]!);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.SHORT, true, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[1]!);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[2]!);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_INT, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[3]!);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.SHORT, true, 0, 0);
  if (arrays.surface) {
    buffers.push(buffer(gl.ARRAY_BUFFER, arrays.surface));
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(
      4,
      arrays.surfaceSize ?? 2,
      arrays.surface instanceof Int16Array ? gl.SHORT : gl.FLOAT,
      arrays.surface instanceof Int16Array,
      0,
      0,
    );
  }
  if (indices) buffers.push(buffer(gl.ELEMENT_ARRAY_BUFFER, indices));
  gl.bindVertexArray(null);
  return {
    vao,
    buffers,
    count,
    ...(arrays.surfaceScale !== undefined ? { surfaceScale: arrays.surfaceScale } : {}),
  };
}

const uploadGround = (gl: GL, g: GroundGeometry): GroundMesh => ({
  fills: uploadMesh(gl, g.fills, g.fills.indices),
  lines: uploadMesh(gl, g.lines),
  points: uploadMesh(gl, g.points),
});

export function uploadTile(gl: GL, geometry: TileGeometry): TileMesh {
  return {
    ...uploadGround(gl, geometry),
    crowns: uploadMesh(gl, geometry.crowns, geometry.crowns.indices),
    ...(geometry.banks && {
      banks: { ...uploadMesh(gl, geometry.banks, geometry.banks.indices), bed: geometry.banks.bed },
    }),
    ...(geometry.life.banks && { shore: uploadShore(gl, geometry.life.banks) }),
    region: {
      ...uploadGround(gl, geometry.region),
      ...(geometry.region.roads && { roads: uploadRoads(gl, geometry.region.roads) }),
    },
    ...(geometry.roads && { roads: uploadRoads(gl, geometry.roads) }),
    ...(geometry.trees && {
      trees: { ...uploadRecords(gl, geometry.trees, TREE_STRIDE), records: geometry.trees },
    }),
    ...(geometry.walls && {
      walls: {
        ...uploadRecords(gl, geometry.walls, WALL_STRIDE),
        shops: haveShops(geometry.walls),
      },
    }),
    ...(geometry.woods && { woods: geometry.woods }),
    ...(geometry.marks && { marks: geometry.marks }),
    ...(geometry.shoreTrees && { shoreTrees: geometry.shoreTrees }),
    ...(geometry.homes && { homes: geometry.homes }),
    ...(geometry.raised && { raised: geometry.raised }),
    ...(geometry.glow && { glow: geometry.glow }),
  };
}

export function deleteTile(gl: GL, mesh: TileMesh) {
  const { region, banks } = mesh;
  for (const m of [
    ...(banks ? [banks] : []),
    mesh.fills,
    mesh.crowns,
    mesh.lines,
    mesh.points,
    region.fills,
    region.lines,
    region.points,
  ]) {
    if (m.vao) gl.deleteVertexArray(m.vao);
    if (m.instances) gl.deleteVertexArray(m.instances);
    for (const b of m.buffers) gl.deleteBuffer(b);
  }
  for (const records of [mesh.trees, mesh.walls, mesh.shore])
    if (records) {
      gl.deleteVertexArray(records.vao);
      gl.deleteBuffer(records.buffer);
    }
  for (const roads of [mesh.roads, region.roads])
    if (roads) {
      gl.deleteVertexArray(roads.vao);
      if (roads.rails) gl.deleteVertexArray(roads.rails.vao);
      for (const { vao, buffer } of [roads.bridges, roads.drives, roads.lots].filter(
        (of) => of !== undefined,
      )) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
      }
      gl.deleteBuffer(roads.buffer);
      if (roads.wear) gl.deleteBuffer(roads.wear.buffer);
    }
}

/** Draw a tile's tree crowns. */
export function drawCrowns(gl: GL, mesh: TileMesh) {
  const { crowns } = mesh;
  if (crowns.count === 0) return;
  gl.bindVertexArray(crowns.vao);
  gl.drawElements(gl.TRIANGLES, crowns.count, gl.UNSIGNED_INT, 0);
}

/** Draw what the rivers leave dry, or cover, at this level (life/year.ts `YearNow.river`). */
export function drawBanks(gl: GL, { banks }: TileMesh, river: number) {
  // Rivers that are only lines have none to draw.
  if (!banks?.count || river === 0) return;
  gl.bindVertexArray(banks.vao);
  const [first, count] = river < 0 ? [0, banks.bed] : [banks.bed, banks.count - banks.bed];
  gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
}

/**
 * Draw ground features (areas, lines, and points): a tile's own, or its region-only ones
 * (`mesh.region`).
 */
export function drawGround(gl: GL, mesh: GroundMesh) {
  if (mesh.fills.count > 0) {
    gl.bindVertexArray(mesh.fills.vao);
    gl.drawElements(gl.TRIANGLES, mesh.fills.count, gl.UNSIGNED_INT, 0);
  }
  if (mesh.lines.count > 0) {
    gl.bindVertexArray(mesh.lines.vao);
    gl.drawArrays(gl.LINES, 0, mesh.lines.count);
  }
  if (mesh.points.count > 0) {
    gl.bindVertexArray(mesh.points.vao);
    gl.drawArrays(gl.POINTS, 0, mesh.points.count);
  }
}
