/**
 * The map as characters: the last thing drawn. Everything before it is the scene the characters are
 * picked from (shaders/ascii.ts), and none of it is left on the screen: each cell of one even grid
 * holds one character on near-black. The grid is pinned to the ground, so panning slides the same
 * characters along instead of picking new ones.
 */
import { classId, markerClasses, MAX_CLASSES } from './classes';
import { context2d } from './glyphs/atlas';
import { metersPerCssPx, type Grid, type View } from './grid';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import type { SceneTarget } from './scene';
import { LETTERS, Stuff } from './shaders/ascii';

export const ASCII = {
  /** A character's width, CSS px, at `zoom` and below; it grows by `grow` a level to `most`. */
  char: { width: 7, zoom: 16, grow: 0.45, most: 9 },
  /** From where houses and lanes are too small for an outline, to where none has one: m a character. */
  far: [2.6, 4.4],
  /** From where lanes and traffic start to step aside for the blocks they run through, to where they are gone. */
  wide: [18, 36],
  /** Its height, in widths. */
  tall: 1.65,
  /** What shows between the characters. */
  paper: [0.02, 0.022, 0.03] as const,
  /** Gain, gamma and colorfulness for each stuff, in the order of `Stuff`. */
  tone: [
    [1.5, 1.4, 1.3],
    [2.3, 1.25, 1.5],
    [1.65, 1.15, 1.5],
    [1.7, 1.3, 1.1],
    [1.5, 1.3, 1.2],
    [1.08, 1.3, 2.3],
    [2.3, 1.5, 1.4],
    [1.3, 1.3, 1.5],
    [1.4, 0.9, 1.6],
    [1.6, 1.3, 1.1],
  ],
  /** The color each leans to, and how far. */
  tint: [
    [0.72, 0.56, 0.38, 0.4],
    [0.36, 0.85, 0.3, 0.45],
    [0.4, 0.95, 0.35, 0.15],
    [0.55, 0.68, 0.95, 0.6],
    [0.95, 0.78, 0.55, 0.45],
    [1, 0.7, 0.45, 0],
    [0.3, 0.7, 1, 0.55],
    [0.7, 0.95, 0.3, 0.3],
    [1, 1, 1, 0],
    [0.55, 0.68, 0.95, 0.6],
  ],
  columns: 16,
} as const;

const ramp = (at: number, [from, to]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));

/** One character's box, in whole device px, so its strokes stay sharp. */
export function asciiBox(zoom: number, dpr: number): [number, number] {
  const { width, zoom: from, grow, most } = ASCII.char;
  const wide = Math.min(most, width + grow * Math.max(0, zoom - from)) * dpr;
  return [Math.round(wide), Math.round(wide * ASCII.tall)];
}

/**
 * The characters over the screen, pinned to the ground like the cells (`grid`): the box of one,
 * how many it takes (`slots`), which one on the ground the screen's top left is in (`base`), and
 * how many px into it (`offset`).
 */
export function asciiGrid(
  { camera, dpr, cellDev, width, height }: View,
  { originCol, originRow, shiftX, shiftY }: Grid,
) {
  const box = asciiBox(camera.zoom, dpr);
  const slots: [number, number] = [Math.ceil(width / box[0]) + 1, Math.ceil(height / box[1]) + 1];
  const corner = [originCol * cellDev.w + shiftX, originRow * cellDev.h + shiftY];
  const base = corner.map((at, i) => Math.floor(at / box[i]!));
  const offset = corner.map((at, i) => at - base[i]! * box[i]!);
  return { box, slots, base, offset };
}

const STUFFS: Readonly<Record<string, number>> = {
  tree: Stuff.tree,
  tree_crown: Stuff.tree,
  trees: Stuff.tree,
  shrubs: Stuff.tree,
  grass: Stuff.grass,
  park: Stuff.grass,
  planting: Stuff.grass,
  pitch: Stuff.grass,
  farmland: Stuff.crop,
  road_major: Stuff.road,
  road_mid: Stuff.road,
  road_minor: Stuff.lane,
  rail: Stuff.road,
  path: Stuff.paving,
  paving: Stuff.paving,
  parking: Stuff.paving,
  seating: Stuff.paving,
  water_river: Stuff.water,
  water_stream: Stuff.water,
  water_area: Stuff.water,
  water_sea: Stuff.water,
  building: Stuff.roof,
  building_daytime: Stuff.roof,
  building_religious: Stuff.roof,
  building_school: Stuff.roof,
  building_hospital: Stuff.roof,
  building_market: Stuff.roof,
  building_station: Stuff.roof,
  building_part: Stuff.roof,
  building_woodwork: Stuff.roof,
  monument: Stuff.thing,
  furniture: Stuff.thing,
  barrier: Stuff.thing,
  entrance: Stuff.thing,
};
const stuffs = new Int32Array(MAX_CLASSES);
for (const name of markerClasses) stuffs[classId(name)] = Stuff.thing;
for (const [name, stuff] of Object.entries(STUFFS)) stuffs[classId(name)] = stuff;

type Letters = { size: string; ink: WebGLTexture; shapes: WebGLTexture };
export type AsciiTarget = {
  picks: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  slots: [number, number];
  letters?: Letters;
};

function buildLetters(gl: GL, [w, h]: readonly [number, number], font: string): Letters {
  const { columns } = ASCII;
  const [width, height] = [columns * w, Math.ceil(LETTERS.length / columns) * h];
  const ctx = context2d(width, height);
  ctx.font = `bold ${Math.floor(Math.min(h * 0.86, w / 0.58))}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  LETTERS.forEach((letter, i) => {
    const [x, y] = [(i % columns) * w, Math.floor(i / columns) * h];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillText(letter, x + w / 2, y + h / 2 + 0.5);
    ctx.restore();
  });
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const ink = Uint8Array.from({ length: width * height }, (_, i) => pixels[i * 4 + 3]!);
  // How much ink is in each half of each third of each box.
  const parts = LETTERS.map((_, i) => {
    const sums = new Float32Array(6);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const part = Math.floor((y * 3) / h) * 2 + Math.floor((x * 2) / w);
        sums[part]! += ink[(Math.floor(i / columns) * h + y) * width + (i % columns) * w + x]!;
      }
    return sums;
  });
  const most = Math.max(...parts.map((sums) => Math.max(...sums)));
  const shapes = new Uint8Array(LETTERS.length * 8);
  parts.forEach((sums, i) =>
    sums.forEach((sum, k) => {
      shapes[(k < 4 ? i : LETTERS.length + i) * 4 + (k & 3)] = Math.round((sum / most) * 255);
    }),
  );
  return {
    size: `${w}/${h}/${font}`,
    ink: createTexture(gl, gl.R8, gl.RED, width, height, ink),
    shapes: createTexture(gl, gl.RGBA8, gl.RGBA, LETTERS.length, 2, shapes),
  };
}

export type AsciiFrame = {
  /** The canvas's own view and grids, not the scene's. */
  view: View;
  grid: Grid;
  labelGrid: Grid;
  label: ThemeResources['label'];
  labelColor: ArrayLike<number>;
  font: string;
};

/** Turn the scene into characters, on the canvas, and set the names over them. */
export function asciiPass(
  gl: GL,
  programs: Programs,
  scene: SceneTarget,
  targets: CellTargets,
  frame: AsciiFrame,
): void {
  const { view, grid, labelGrid, label, font } = frame;
  const { pick, print } = programs;
  const { width, height, dpr } = view;
  const { box, slots, base, offset } = asciiGrid(view, grid);
  const meters = (metersPerCssPx(view.camera) * box[0]) / dpr;
  let target = programs.ascii;
  if (target?.slots.join() !== slots.join()) {
    if (target) {
      gl.deleteTexture(target.picks);
      gl.deleteFramebuffer(target.framebuffer);
    }
    const picks = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picks, 0);
    target = programs.ascii = { picks, framebuffer, slots, letters: target?.letters };
  }
  if (target.letters?.size !== `${box[0]}/${box[1]}/${font}`) {
    gl.deleteTexture(target.letters?.ink ?? null);
    gl.deleteTexture(target.letters?.shapes ?? null);
    target.letters = buildLetters(gl, box, font);
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, scene.texture);
  gl.generateMipmap(gl.TEXTURE_2D);

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.useProgram(pick.program);
  setChangedUniforms(
    pick,
    {
      u_scene: scene.texture,
      u_shapes: target.letters.shapes,
      u_subClass: targets.sub.classTex,
      u_life: targets.lifeTex,
      u_size: [scene.width, scene.height],
      u_box: box,
      u_offset: offset,
      u_base: base.map((at) => at & 4095),
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_far: ramp(meters, ASCII.far),
      u_wide: ramp(meters, ASCII.wide),
      u_stuff: stuffs,
      u_tone: ASCII.tone.flat(),
      u_tint: ASCII.tint.flat(),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, width, height);
  gl.useProgram(print.program);
  setChangedUniforms(
    print,
    {
      u_picks: target.picks,
      u_letters: target.letters.ink,
      u_overlay: targets.overlayTex,
      u_height: height,
      u_box: box,
      u_offset: offset,
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_paper: ASCII.paper,
      u_columns: ASCII.columns,
      u_labels: label.atlasTex,
      u_labelColumns: label.atlas.columns,
      u_labelColor: frame.labelColor,
      u_dpr: dpr,
    },
    programs.fullUniforms,
  );
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}
