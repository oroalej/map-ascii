/**
 * The GPU resources the frame needs besides tile meshes: the three programs, the glyph atlases
 * and glyph table (theme resources, which depend on the device pixel ratio and, for the map's,
 * on the cell size, density.ts), and the cell-grid render targets. Each group is created and
 * deleted as a unit, so a lost WebGL context can be rebuilt from scratch (index.ts).
 */
import { coarse, releaseScene, type SceneTarget } from './scene';
import { asciiFragment, pickFragment } from './shaders/ascii';
import { FINE_CELL_WIDTH } from './density';
import type { ProgramInfo } from './program-info';
import {
  deleteFolklore,
  type FolkloreResources,
  type createHauntUniformScratch,
} from './folklore-pass';
import { MAX_CLASSES } from './classes';
import { buildGlyphAtlas, type GlyphAtlas } from './glyphs/atlas';
import { buildGlyphTables, MAX_GLYPHS, MAX_VARIANTS, type GlyphTables } from './glyphs/select';
import { createProgram, createTexture, prepareProgram, type GL, type PendingProgram } from './gpu';
import { morphFragment } from './morph';
import {
  deleteOptionalPrograms,
  linking,
  optionalProgram,
  type LinkQueue,
} from './optional-programs';
import { bootGlyphFragment, bootSelectFragment } from './shaders/boot';
import { cellFragment, cellVertex } from './shaders/cell';
import { fullscreenVertex } from './shaders/fullscreen';
import { glyphFragmentFor } from './shaders/glyph';
import { selectFragment, selectLiteFragment } from './shaders/select';
import { labelVertex, labelFragment } from './shaders/labels';
import { labelCharacters, mapGlyphs, type Theme } from './theme';
import { buildLifeGlyphs, type LifeGlyphs } from './life/draw';
import { waterGlyphs } from './life/water';
import type { CableBuffer } from './lines';
import type { RoadTarget } from './roads';
import type { AsciiTarget } from './ascii';
import type { ShadowTarget } from './shadows';
import type { CrownPictures } from './crowns';
import type { SurfaceTarget } from './road-letters';
import type { ThemeUniforms } from './theme-uniforms';
import { deleteFireworks, type FireworksResources } from './fireworks-pass';

/** The rotated street names' quads (labels.ts `rotatedLabelVertices`), rebuilt with placement. */
export type StreetTextMesh = {
  vao: WebGLVertexArrayObject | null;
  buffer: WebGLBuffer | null;
  /** Vertices uploaded. */
  count: number;
};

/** How one program's compile went on this device (`AtlasStats.shaders`). */
export type ShaderTiming = {
  name: string;
  /** Vertex and fragment source length. */
  chars: number;
  /** Since the program set was created, ms. */
  submittedMs: number;
  /** From submission until the link was first seen complete, ms; null until then. */
  readyMs: number | null;
  /** Main-thread time spent finishing the link, ms; null until it finished. */
  blockedMs: number | null;
};

/**
 * Where a frame stands while the full select and glyph programs compile: `wait`, nothing can draw
 * yet; `grace`, tiles load but the screen holds, since a warm cache finishes about now; `boot`,
 * draw from the boot shaders; `full`, they just swapped for the full programs.
 */
export type BootStage = 'wait' | 'grace' | 'boot' | 'full';
/** Long enough for a warm shader cache to skip the boot shaders; unnoticeable on a cold one. */
export const BOOT_GRACE_MS = 500;
/**
 * How long the glyph program, the first of the large ones, may take to link. Slower than this, the
 * machine is weak: the full select program is about twice the work, so it would hold a core for
 * 8 s or more of the visit, only to add shadows, party walls and water depth, which the lower
 * quality tiers such a machine settles on mostly drop. It keeps the lite select. A desktop of 2018
 * takes two to three seconds.
 */
export const SLOW_LINK_MS = 4000;
export type Boot = {
  /**
   * Once per frame, before drawing. Never waits on a link. `full` is whether this quality shows
   * what the full select program adds.
   */
  poll(now: number, full?: boolean): BootStage;
  /** After `poll` said `full`: drop the boot programs. Until now they are still the ones drawn. */
  commit(): void;
  /** A boot frame with tiles was drawn. Without parallel compile, the next poll links one more. */
  drewTiles(): void;
};

type BaseName =
  | 'pick'
  | 'print'
  | 'labels'
  | 'cell'
  | 'select'
  | 'selectLite'
  | 'glyph'
  | 'bootSelect'
  | 'bootGlyph';
/** The first to link: with them the map draws. */
const SMALL = ['bootSelect', 'bootGlyph', 'labels', 'cell', 'print', 'pick'] as const;
type BaseLinks = {
  pending: Map<BaseName, PendingProgram>;
  finished: Map<BaseName, ProgramInfo>;
};

export type Programs = LinkQueue & {
  /** Present until the full programs are in use; the `select` and `glyph` getters draw boot. */
  boot?: Boot;
  /**
   * The lite select program is drawing (shaders/select.ts `selectLiteFragment`): no shadows,
   * party walls or water depth yet.
   */
  lite?: boolean;
  /** The glyph program took longer than `SLOW_LINK_MS`: `lite` is all this machine gets unasked. */
  weak?: boolean;
  /**
   * While `lite`: once per frame. True when the full select program has just taken over. It is
   * submitted by the first call with `wanted` that finds nothing else compiling.
   */
  upgrade?(wanted?: boolean): boolean;
  /** The ink layer's characters (ink.ts), built on its first draw. */
  inkAtlas?: WebGLTexture;
  /** The trees' pictures (crowns.ts), while they are painted and after. */
  crowns?: CrownPictures;
  /** Its quads: the indices of as many sites as it has yet drawn. */
  inkQuads?: { vao: WebGLVertexArrayObject | null; indices: WebGLBuffer | null; sites: number };
  /** The road layer's strips (roads.ts), as large as the canvas. */
  roads?: RoadTarget;
  /** The streets' characters and slabs (road-letters.ts). */
  roadSurface?: SurfaceTarget;
  /** What buildings and trees cast (shadows.ts), as large as the canvas. */
  shadows?: ShadowTarget;
  /** The map's characters (ascii.ts). */
  ascii?: AsciiTarget;
  plainAtlas?: Map<number, WebGLTexture>;
  /** The utility cables over the streets (lines.ts). */
  cables?: CableBuffer;
  /** The water's texture (water.ts), as large as the canvas needs. */
  waterField?: {
    width: number;
    height: number;
    texture: WebGLTexture;
    framebuffer: WebGLFramebuffer | null;
  };
  /** Separate ownership lets teardown cancel links without resolving lazy getters. */
  baseLinks?: BaseLinks;
  folklore?: FolkloreResources;
  folkloreUniforms?: ReturnType<typeof createHauntUniformScratch>;
  /** Lazy seasonal effect; recreated normally after context loss. */
  fireworks?: FireworksResources;
  /** The characters are picked, then printed (ascii.ts). */
  pick: ProgramInfo;
  print: ProgramInfo;
  /** What they are picked from (scene.ts). */
  scene?: SceneTarget;
  labels: ProgramInfo;
  streetText: StreetTextMesh;
  cell: ProgramInfo;
  select: ProgramInfo;
  glyph: ProgramInfo;
  /** The minimal glyph program (0) and the variants frames have asked for, by feature bits. */
  glyphVariants?: Map<number, ProgramInfo>;
  /** For the full-screen passes, which have no vertex attributes. */
  emptyVao: WebGLVertexArrayObject;
  /** Upload every select and glyph uniform each draw (`AtlasOptions.fullUniforms`). */
  fullUniforms?: boolean;
};

export function createPrograms(gl: GL, fullUniforms = false, holdBoot = false): Programs {
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // Position, UV, glyph index (shaders/labels.ts), 5 floats a vertex.
  for (const [slot, size, offset] of [
    [0, 2, 0],
    [1, 2, 8],
    [2, 1, 16],
  ]) {
    gl.enableVertexAttribArray(slot!);
    gl.vertexAttribPointer(slot!, size!, gl.FLOAT, false, 20, offset!);
  }
  gl.bindVertexArray(null);
  const links: BaseLinks = { pending: new Map(), finished: new Map() };
  const created = performance.now();
  const timings: ShaderTiming[] = [];
  // The small programs go first: drivers can work through links one at a time.
  const sources = {
    bootSelect: [fullscreenVertex, bootSelectFragment],
    bootGlyph: [fullscreenVertex, coarse(bootGlyphFragment)],
    labels: [labelVertex, labelFragment],
    cell: [cellVertex, cellFragment],
    select: [fullscreenVertex, selectFragment],
    selectLite: [fullscreenVertex, selectLiteFragment],
    glyph: [
      fullscreenVertex,
      coarse(
        glyphFragmentFor({ focus: false, effectClocks: false, seasonal: false, field: false }),
      ),
    ],
    pick: [fullscreenVertex, pickFragment],
    print: [fullscreenVertex, asciiFragment],
  } as const;
  const parallel = !!gl.getExtension('KHR_parallel_shader_compile');
  const variants = new Map<number, ProgramInfo>();
  let emptyVao: WebGLVertexArrayObject | null = null;
  const timingOf = (name: BaseName) => timings.find((t) => t.name === name);
  const finish = (name: BaseName) => {
    let info = links.finished.get(name);
    if (!info) {
      const pending = links.pending.get(name);
      if (!pending) throw new Error('ASCII Atlas: program set disposed');
      const start = performance.now();
      info = pending.finish();
      const end = performance.now();
      const timing = timingOf(name);
      if (timing) {
        timing.blockedMs = end - start;
        timing.readyMs ??= end - created - timing.submittedMs;
      }
      links.pending.delete(name);
      links.finished.set(name, info);
      if (name === 'glyph') variants.set(0, info);
    }
    return info;
  };
  const submit = (name: BaseName) => {
    const [vertex, fragment] = sources[name];
    const submitted = performance.now();
    const timing: ShaderTiming = {
      name,
      chars: vertex.length + fragment.length,
      submittedMs: submitted - created,
      readyMs: null,
      blockedMs: null,
    };
    timings.push(timing);
    if (parallel) links.pending.set(name, prepareProgram(gl, vertex, fragment));
    else {
      links.finished.set(name, createProgram(gl, vertex, fragment));
      timing.readyMs = timing.blockedMs = performance.now() - submitted;
      if (name === 'glyph') variants.set(0, links.finished.get('glyph')!);
    }
  };
  /** Whether a link has finished, without waiting; records when it was first seen done. */
  const linked = (name: BaseName) => {
    if (links.finished.has(name)) return true;
    const pending = links.pending.get(name);
    if (!pending?.ready()) return false;
    const timing = timingOf(name);
    if (timing) timing.readyMs ??= performance.now() - created - timing.submittedMs;
    return true;
  };
  let drewBootTiles = false;
  let glyphWaitMs = 0;
  let lastPoll = 0;
  let bootFailed = false;
  const dropBootPrograms = () => {
    for (const name of ['bootSelect', 'bootGlyph'] as const) {
      links.pending.get(name)?.cancel();
      links.pending.delete(name);
      const info = links.finished.get(name);
      if (info) gl.deleteProgram(info.program);
      links.finished.delete(name);
    }
  };
  const boot = (programs: Programs): Boot => ({
    poll(now, full = true) {
      const small = SMALL.map(linked);
      if (!small.every(Boolean)) return 'wait';
      if (!holdBoot) {
        // One large link at a time, so the driver's compiler never has more than one core: once
        // the small ones are done, the glyph program, then the lite select (the full one follows
        // in `upgrade`). They start with the first frames, not with the program set: a set that is
        // disposed at once (React's development double mount) never starts them, and a background
        // tab starts them only when it is shown. Without parallel compile each one blocks, so the
        // boot shaders draw a frame before each.
        const next = (name: BaseName) => {
          if (timingOf(name) || !(parallel || drewBootTiles || bootFailed)) return;
          drewBootTiles = false;
          submit(name);
        };
        next('glyph');
        const cold = links.finished.has('bootSelect') || now - created >= BOOT_GRACE_MS;
        if (linked('glyph')) {
          finish('glyph');
          programs.weak ??= (parallel ? glyphWaitMs : timingOf('glyph')!.readyMs!) > SLOW_LINK_MS;
          const lite = programs.weak || !full;
          const first = parallel || lite ? 'selectLite' : 'select';
          next(first);
          if (linked(first)) {
            if (first === 'selectLite') {
              if (!cold && !lite && !timingOf('select')) submit('select');
              if (linked('select')) {
                // A warm cache: the lite program is never drawn.
                links.pending.get('selectLite')?.cancel();
                links.pending.delete('selectLite');
              } else if (!cold && !lite) {
                // Nothing drawn yet, and a warm cache finishes about now.
                return 'grace';
              } else {
                finish('selectLite');
                programs.lite = true;
              }
            }
            if (!programs.lite) finish('select');
            return 'full';
          }
        } else {
          // A hidden tab isn't polled: count no more than a second for a gap.
          glyphWaitMs += Math.min(now - (lastPoll || now), 1000);
          lastPoll = now;
        }
      }
      if (bootFailed) return 'wait';
      if (!holdBoot && now - created < BOOT_GRACE_MS) return 'grace';
      try {
        finish('bootSelect');
        finish('bootGlyph');
      } catch {
        // A driver that rejects these still gets the full programs; only the early map is lost.
        bootFailed = true;
        return 'wait';
      }
      return 'boot';
    },
    commit() {
      programs.boot = undefined;
      dropBootPrograms();
    },
    drewTiles() {
      drewBootTiles = true;
    },
  });
  try {
    for (const name of SMALL) submit(name);
    // The full programs are submitted from `poll`: with parallel compile on the first frame,
    // without it once a boot frame is on screen.
    emptyVao = gl.createVertexArray();
    if (!emptyVao) throw new Error('ASCII Atlas: cannot allocate vertex array');
    const programs: Programs = {
      timings,
      timingsStart: created,
      baseLinks: links,
      get labels() {
        return finish('labels');
      },
      get pick() {
        return finish('pick');
      },
      get print() {
        return finish('print');
      },
      get cell() {
        return finish('cell');
      },
      get select() {
        if (programs.boot) return finish('bootSelect');
        return finish(programs.lite ? 'selectLite' : 'select');
      },
      upgrade(wanted = false) {
        if (!programs.lite) return false;
        if (wanted && !timingOf('select') && !linking(programs)) submit('select');
        if (!linked('select')) return false;
        finish('select');
        programs.lite = false;
        const lite = links.finished.get('selectLite');
        links.finished.delete('selectLite');
        if (lite) gl.deleteProgram(lite.program);
        return true;
      },
      get glyph() {
        return finish(programs.boot ? 'bootGlyph' : 'glyph');
      },
      streetText: { vao, buffer, count: 0 },
      glyphVariants: variants,
      // Small, and used at the swap to the full programs, so it links with the boot programs.
      optional: new Map([
        ['morph', { pending: prepareProgram(gl, fullscreenVertex, morphFragment) }],
      ]),
      emptyVao,
      fullUniforms,
    };
    programs.boot = boot(programs);
    return programs;
  } catch (error) {
    for (const pending of links.pending.values()) pending.cancel();
    if (!gl.isContextLost()) {
      for (const info of links.finished.values()) gl.deleteProgram(info.program);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
      if (emptyVao) gl.deleteVertexArray(emptyVao);
    }
    throw error;
  }
}

/**
 * The glyph program for what this frame shows. A variant compiles only once a frame wants it
 * (`focus` when the legend is first used), and no frame waits for it: until it has linked, the
 * nearest linked variant draws.
 */
export function glyphProgram(
  gl: GL,
  programs: Programs,
  focus: boolean,
  effectClocks: boolean,
  seasonal = false,
  /** Palay or mist is on screen. */
  field = false,
) {
  // Manually supplied program sets may already contain the full-feature shader.
  const variants = programs.glyphVariants;
  // No variant is compiled for the boot shaders, which have none of these features.
  if (!variants || programs.boot) return programs.glyph;
  const key =
    Number(focus) | (Number(effectClocks) << 1) | (Number(seasonal) << 2) | (Number(field) << 5);
  if (key === 0) return programs.glyph;
  const have = variants.get(key);
  if (have) return have;
  const name = `glyph:${key}`;
  const linked = optionalProgram(gl, programs, name, fullscreenVertex, () =>
    coarse(glyphFragmentFor({ focus, effectClocks, seasonal, field })),
  );
  if (!linked) return standIn(programs, variants, key);
  // `glyphVariants` owns it from here.
  programs.optional!.delete(name);
  variants.set(key, linked);
  // One more frame: this one's ink layer was already chosen (`focusLinked`).
  programs.waiting = true;
  return linked;
}

/** Whether a frame that dims all but one class can draw it yet (`glyphProgram` `focus`). */
export const focusLinked = ({ glyphVariants }: Programs) =>
  !glyphVariants || [...glyphVariants.keys()].some((key) => (key & 1) !== 0);

const bits = (n: number) => {
  let count = 0;
  for (; n; n &= n - 1) count++;
  return count;
};

/**
 * The linked variant nearest to `key`: one with every asked feature and the fewest others, since
 * uniforms switch the others off; failing that, the one missing the fewest.
 */
function standIn(programs: Programs, variants: Map<number, ProgramInfo>, key: number) {
  let best = programs.glyph;
  let score = -Infinity;
  for (const [have, program] of variants) {
    const missing = bits(key & ~have);
    const extra = bits(have & ~key);
    const s = missing === 0 ? 100 - extra : -missing;
    if (s > score) {
      score = s;
      best = program;
    }
  }
  return best;
}

/**
 * The fireworks (key 8) or folklore (key 16) program, once linked. The pass never waits for it:
 * until then this returns undefined and the pass skips its frame.
 */
export function effectProgram(
  gl: GL,
  programs: Programs,
  key: 8 | 16,
  vertex: string,
  fragment: string,
): ProgramInfo | undefined {
  // A manually supplied program set has no queue.
  if (!programs.optional) return createProgram(gl, vertex, fragment);
  const name = key === 16 ? 'folklore' : 'fireworks';
  const program = optionalProgram(gl, programs, name, vertex, fragment);
  // The effect's own resources own it from here.
  if (program) programs.optional.delete(name);
  return program;
}

export function deletePrograms(gl: GL, p: Programs) {
  p.boot = undefined;
  deleteOptionalPrograms(gl, p.optional);
  for (const pending of p.baseLinks?.pending.values() ?? []) pending.cancel();
  p.baseLinks?.pending.clear();
  if (!gl.isContextLost()) {
    if (p.inkAtlas) gl.deleteTexture(p.inkAtlas);
    if (p.crowns) for (const texture of [p.crowns.forms, p.crowns.hues]) gl.deleteTexture(texture);
    if (p.inkQuads) {
      gl.deleteVertexArray(p.inkQuads.vao);
      gl.deleteBuffer(p.inkQuads.indices);
    }
    if (p.roads) {
      gl.deleteFramebuffer(p.roads.framebuffer);
      gl.deleteTexture(p.roads.texture);
    }
    if (p.roadSurface) {
      gl.deleteFramebuffer(p.roadSurface.framebuffer);
      gl.deleteRenderbuffer(p.roadSurface.depth);
      gl.deleteTexture(p.roadSurface.texture);
    }
    if (p.shadows) {
      gl.deleteFramebuffer(p.shadows.framebuffer);
      gl.deleteTexture(p.shadows.texture);
      gl.deleteTexture(p.shadows.leaves);
    }
    for (const texture of p.plainAtlas?.values() ?? []) gl.deleteTexture(texture);
    if (p.scene) releaseScene(gl, p.scene);
    if (p.ascii) {
      const { picks, framebuffer, letters } = p.ascii;
      for (const texture of [picks, letters?.ink ?? null, letters?.shapes ?? null])
        gl.deleteTexture(texture);
      gl.deleteFramebuffer(framebuffer);
    }
    if (p.cables) {
      gl.deleteVertexArray(p.cables.vao);
      gl.deleteBuffer(p.cables.buffer);
    }
    if (p.waterField) {
      gl.deleteTexture(p.waterField.texture);
      gl.deleteFramebuffer(p.waterField.framebuffer);
    }
    if (p.folklore) deleteFolklore(gl, p.folklore);
    if (p.fireworks) deleteFireworks(gl, p.fireworks);
    const owned = new Set([
      ...(p.baseLinks ? p.baseLinks.finished.values() : [p.labels, p.cell, p.select, p.glyph]),
      ...(p.glyphVariants?.values() ?? []),
    ]);
    for (const info of owned) gl.deleteProgram(info.program);
    gl.deleteVertexArray(p.streetText.vao);
    gl.deleteBuffer(p.streetText.buffer);
    gl.deleteVertexArray(p.emptyVao);
  }
  p.inkAtlas = undefined;
  p.crowns = undefined;
  p.inkQuads = undefined;
  p.roads = undefined;
  p.roadSurface = undefined;
  p.shadows = undefined;
  p.ascii = undefined;
  p.scene = undefined;
  p.plainAtlas = undefined;
  p.cables = undefined;
  p.waterField = undefined;
  p.baseLinks?.finished.clear();
  p.glyphVariants?.clear();
}

/** Cell size in device pixels. */
export type CellSize = { w: number; h: number };

const toDevice = (css: { width: number; height: number }, dpr: number): CellSize => ({
  w: Math.max(1, Math.round(css.width * dpr)),
  h: Math.max(1, Math.round(css.height * dpr)),
});

/** The map's glyphs at one cell size: the atlas and the select pass's glyph table. */
export type MapGlyphs = {
  cellDev: CellSize;
  atlas: GlyphAtlas;
  atlasTex: WebGLTexture;
  tables: GlyphTables;
  tableTex: WebGLTexture;
  lifeGlyphs: LifeGlyphs;
  /** The water effects' glyph indices (life/water.ts `waterGlyphs`). */
  waterGlyphs: number[];
};

export function createMapGlyphs(
  gl: GL,
  theme: Theme,
  cellCss: { width: number; height: number },
  dpr: number,
  font: string,
): MapGlyphs {
  const cellDev = toDevice(cellCss, dpr);
  const atlas = buildGlyphAtlas(
    mapGlyphs(theme),
    cellDev.w,
    cellDev.h,
    font,
    MAX_GLYPHS + 1,
    cellCss.width < FINE_CELL_WIDTH,
  );
  const atlasTex = createTexture(gl, gl.R8, gl.RED, atlas.width, atlas.height, atlas.data);
  const tables = buildGlyphTables(theme, atlas.index);
  const tableTex = createTexture(gl, gl.RG8, gl.RG, MAX_VARIANTS, MAX_CLASSES, tables.table);
  return {
    cellDev,
    atlas,
    atlasTex,
    tables,
    tableTex,
    lifeGlyphs: buildLifeGlyphs(atlas.index),
    waterGlyphs: waterGlyphs.map((g) => atlas.index(g)),
  };
}

export function deleteMapGlyphs(gl: GL, r: MapGlyphs) {
  gl.deleteTexture(r.atlasTex);
  gl.deleteTexture(r.tableTex);
}

/** Label text at the label cell size, which stays readable whatever the map's density. */
export type LabelGlyphs = { cellDev: CellSize; atlas: GlyphAtlas; atlasTex: WebGLTexture };

export function createLabelGlyphs(
  gl: GL,
  cellCss: { width: number; height: number },
  dpr: number,
  font: string,
): LabelGlyphs {
  const cellDev = toDevice(cellCss, dpr);
  const atlas = buildGlyphAtlas(labelCharacters, cellDev.w, cellDev.h, font);
  const atlasTex = createTexture(gl, gl.R8, gl.RED, atlas.width, atlas.height, atlas.data);
  // The street text pass samples it between texels as it rotates (the others fetch texels).
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return { cellDev, atlas, atlasTex };
}

export function deleteLabelGlyphs(gl: GL, r: LabelGlyphs) {
  gl.deleteTexture(r.atlasTex);
}

/** The glyphs a frame draws with: the map's at the current cell size, and the labels'. */
export type ThemeResources = { map: MapGlyphs; label: LabelGlyphs; uniforms: ThemeUniforms };
