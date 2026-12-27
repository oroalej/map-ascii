/**
 * The map as characters: the last thing drawn. Everything before it is the scene the characters are
 * picked from (shaders/ascii.ts), and none of it is left on the screen: each cell of one even grid
 * holds one character on near-black. The grid is pinned to the ground, so panning slides the same
 * characters along instead of picking new ones.
 */
import { ASCII, bandOf, characterWidth, ramp, STUFFS } from './characters';
import { classId, MAX_CLASSES } from './classes';
import type { PickGrid } from './drawings/frame';
import { context2d } from './glyphs/atlas';
import { metersPerCssPx, type Grid, type GridPlacement, type View } from './grid';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import { weedsDry } from './life/patches';
import { RAINS } from './life/showers';
import { muddyUniforms, riverTone } from './life/river-look';
import { dropsOf, sheetScale } from './life/drops';
import { frontUniforms } from './life/rain-front';
import { strawUniforms } from './life/year';
import type { Weather } from './passes';
import type { SceneTarget } from './scene';
import type { Tilt } from './tilt';
import type { Beam } from './touch/flashlight';
import { optionalProgram } from './optional-programs';
import { dropsFragment, dropUniforms, leaningUniforms, LETTERS, PRINTED } from './shaders/ascii';
import { fullscreenVertex } from './shaders/fullscreen';

/**
 * One character's box, in whole device px, so its strokes stay sharp. Its height goes by its width, so
 * that both take their steps at one zoom.
 */
export function asciiBox(zoom: number, dpr: number): [number, number] {
  const wide = Math.round(characterWidth(zoom) * dpr);
  return [wide, Math.round(wide * ASCII.tall)];
}

/**
 * The characters over the screen, pinned to the ground like the cells (`grid`): the box of one,
 * how many it takes (`slots`), which one on the ground the screen's top left is in (`base`), and
 * how many px into it (`offset`). While the camera zooms they stay where they are (hold.ts).
 */
export function asciiGrid(
  { camera, dpr, cellDev, width, height }: View,
  { originCol, originRow, shiftX, shiftY, slip = [0, 0], letters = slip }: Grid,
) {
  const box = asciiBox(camera.zoom, dpr);
  const slots: [number, number] = [Math.ceil(width / box[0]) + 1, Math.ceil(height / box[1]) + 1];
  const corner = [
    originCol * cellDev.w + shiftX - slip[0] + letters[0],
    originRow * cellDev.h + shiftY - slip[1] + letters[1],
  ];
  const base = corner.map((at, i) => Math.floor(at / box[i]!)) as [number, number];
  const offset = corner.map((at, i) => at - base[i]! * box[i]!) as [number, number];
  return { box, slots, base, offset };
}

const stuffs = new Int32Array(MAX_CLASSES);
/** Every class's roofs with all of their light (`awake`). */
export const ALL_UP = new Float32Array(MAX_CLASSES).fill(1);
for (const [name, stuff] of Object.entries(STUFFS)) stuffs[classId(name)] = stuff;

type Picks = { picks: WebGLTexture; framebuffer: WebGLFramebuffer };
type Letters = { size: string; ink: WebGLTexture; shapes: WebGLTexture };
export type AsciiTarget = {
  /** What stands still, and that with the clouds' shadows and whoever moves over it. */
  ground: WebGLFramebuffer;
  groundPicks: WebGLTexture;
  marks: WebGLRenderbuffer;
  framebuffer: WebGLFramebuffer;
  picks: WebGLTexture;
  /** Takes it all off the GPU. */
  release: () => void;
  slots: [number, number];
  letters?: Letters | undefined;
  /** The mud in the rivers when the ground was drawn (drawings/frame.ts `PickGrid.mud`). */
  mud?: WebGLTexture | undefined;
  /** The rain in each character, once it has rained (`dropsFragment`). */
  drops?: Picks | undefined;
};

function buildLetters(gl: GL, [w, h]: readonly [number, number], font: string): Letters {
  const { columns } = ASCII;
  const [width, height] = [columns * w, Math.ceil(PRINTED.length / columns) * h];
  const ctx = context2d(width, height);
  ctx.font = `bold ${Math.floor(Math.min(h * 0.86, w / 0.58))}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  PRINTED.forEach((letter, i) => {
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
  rainColor: ArrayLike<number>;
  /** Whether the scene has the trees' crowns; not once they draw themselves (drawings/trees.ts). */
  crowned: boolean;
  /** Whether the streets are drawn as lines (drawings/streets.ts), and left out of the ground. */
  lined: boolean;
  /** It may have bands of trees, along creeks (raster/creek-trees.ts) or as walls, which show from afar. */
  creeks?: boolean;
  weather: Weather;
  /** Where on the grid a place is, for the edge of a rain; and how the map leans. */
  placement?: GridPlacement | undefined;
  tilt?: Tilt | undefined;
  /** How much the moon lights the ground (life/moon.ts `moonShown`). */
  moonlight: number;
  /**
   * How bright each class's roofs are (drawings/roofs.ts `awakeRoofs`), in a fresh frame once that has
   * loaded; all alike with something in focus.
   */
  awake?: Float32Array | undefined;
  time: number;
  /** 0 at night to 1 by day. */
  daylight: number;
  /** The visitor's flashlight, while it shines. */
  light?: Beam | undefined;
  /** 0-1: how dark it is for the rain, and how far the streetlights are on. */
  dark?: readonly [number, number];
  /** What headlights light, once whoever moves is drawn (drawings/headlights.ts `beamUniforms`). */
  beams?: ((none: WebGLTexture) => Record<string, unknown>) | undefined;
  /** How bright a storm's lightning is, 0–1 (life/lightning.ts). */
  flash: number;
  /** Whether the legend has anything in focus, and the color of what it has. */
  focused: boolean;
  accent: ArrayLike<number>;
  /**
   * Whether what stands still is picked and drawn anew, or kept from the last time, with the same
   * camera. Whoever moves is drawn every time.
   */
  fresh: boolean;
  /** Told before it is drawn anew, while the characters it had are still there (drawings/handover.ts). */
  keepGround?: () => void;
  /** Draws how muddy the rivers are (silt/) before all else, or nothing where none is. */
  drawMud?: (grid: PickGrid) => WebGLTexture | undefined;
  /** The ASCII drawings over the ground's characters (drawings.ts), once they have loaded. */
  drawGround?: (grid: PickGrid) => void;
  /** Copies them (a texture), moved by `shake`, into the bound picks under the clouds' shadows; false where there are none. */
  shadeGround?: (grid: PickGrid, ground: WebGLTexture, shake: readonly [number, number]) => boolean;
  /** What wet ground shows, over the shadows and under whoever moves (drawings/streaks.ts, drawings/steam.ts). */
  drawWet?: (grid: PickGrid) => void;
  /** The light and the boats' waves on the water (river/), once that has loaded. */
  drawRiver?: (grid: PickGrid) => void;
  drawMoving?: (grid: PickGrid) => void;
  /** How many characters what stands still is off its place, while the ground shakes (scenes.ts). */
  shake?: readonly [number, number];
  /** Whoever glides between those characters, over the printed map, with what the print is given. */
  printMoving?: (grid: PickGrid, given: Record<string, unknown>) => void;
  font: string;
};

/** The characters of what stands still, and of everything; both know where the trees are. */
function createPicks(gl: GL, slots: [number, number], letters?: Letters): AsciiTarget {
  const stencil = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, stencil);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, ...slots);
  const [ground, all] = [0, 1].map(() => {
    const picks = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picks, 0);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_STENCIL_ATTACHMENT,
      gl.RENDERBUFFER,
      stencil,
    );
    return { picks, framebuffer };
  }) as [Picks, Picks];
  const target: AsciiTarget = {
    ...all,
    ground: ground.framebuffer,
    groundPicks: ground.picks,
    marks: stencil,
    slots,
    letters,
    release: () => {
      for (const { picks, framebuffer } of [ground, all, target.drops ?? []].flat()) {
        gl.deleteTexture(picks);
        gl.deleteFramebuffer(framebuffer);
      }
      gl.deleteRenderbuffer(stencil);
    },
  };
  return target;
}

/** One texel a character, to draw into. */
function createDrops(gl: GL, slots: readonly [number, number]): Picks {
  const picks = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picks, 0);
  return { picks, framebuffer };
}

/**
 * Works out the rain in each character, `meters` across, and gives what the print asks for of it.
 * `lights` are the cells'. A program that is still linking leaves the rain out.
 */
function dropsPass(
  gl: GL,
  programs: Programs,
  target: AsciiTarget,
  frame: AsciiFrame,
  { box, slots, base, offset }: PickGrid,
  meters: number,
  lights: WebGLTexture,
) {
  const { weather, grid, view, rainColor, time, tilt } = frame;
  const { wind, gustOffset, meterOrigin, meterStep } = weather;
  // Behind the edge of a rain that comes over the city it pours at once.
  const rain = weather.front?.rain ?? weather.rain;
  const info = rain > 0 && optionalProgram(gl, programs, 'drops', fullscreenVertex, dropsFragment);
  if (!info) return { u_rains: false, u_drops: lights, u_veil: 0 };
  const px = metersPerCssPx(view.camera) / view.dpr;
  const middle = tilt?.middle.map((at, i) => (at + offset[i]!) / box[i]! - 0.5) as [number, number];
  const falls = weather.kind ?? 'downpour';
  const { base: kind, share } = weather.drops ?? { base: falls, share: 1 };
  const full = share * Math.min(1, rain / RAINS[falls].rain[0]);
  const drops = dropsOf(
    kind,
    full * RAINS[kind].rain[0],
    wind,
    meters,
    tilt && {
      middle,
      box,
      corner: Math.hypot(...tilt.middle) / box[0],
      // The tangent of how far the corners are seen from straight down (tilt.ts `tiltOf`).
      steep: tilt.each * Math.hypot(...tilt.middle) * px,
    },
  );
  const scale = sheetScale(meters);
  const [w, h] = [view.cellDev.w, view.cellDev.h];
  const from = (axis: 0 | 1, shift: number, size: number) =>
    ((meterOrigin?.[axis] ?? 0) +
      ((box[axis] / 2 - offset[axis]! + shift) / size) * (meterStep?.[axis] ?? 0) -
      (gustOffset?.[axis] ?? 0)) /
    scale;
  target.drops ??= createDrops(gl, slots);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.drops.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      u_picks: target.picks,
      u_box: box,
      u_offset: offset,
      u_base: base.map((at) => at & 4095),
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [w, h],
      u_shines: frame.dark ?? [0, 0],
      u_lights: lights,
      ...(frame.beams?.(lights) ?? { u_beams: lights, u_beamed: 0 }),
      u_time: time,
      u_dense: [drops.dense, drops.gusts],
      ...dropUniforms(drops),
      ...leaningUniforms(drops),
      ...frontUniforms({ weather, view, grid, metersPerPx: px, placement: frame.placement }),
      u_sheets: [
        from(0, grid.shiftX, w),
        from(1, grid.shiftY, h),
        ((box[0] / w) * (meterStep?.[0] ?? 0)) / scale,
        ((box[1] / h) * (meterStep?.[1] ?? 0)) / scale,
      ],
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return {
    u_rains: true,
    u_drops: target.drops.picks,
    u_rainColor: drops.ink.map((part, i) => part * rainColor[i]!),
    // The lamps of the city shine through it.
    u_veil: ramp(meters, ASCII.veil) * (weather.gloom ?? rain) * (1 - 0.6 * (frame.dark?.[0] ?? 0)),
  };
}

/**
 * Turn the scene into characters, on the canvas, and set the names over them. Whoever glides comes
 * last, and keeps off the names (drawings/glide.ts).
 */
export function asciiPass(
  gl: GL,
  programs: Programs,
  scene: SceneTarget,
  targets: CellTargets,
  frame: AsciiFrame,
): void {
  const { view, grid, labelGrid, label, font, weather, light } = frame;
  const { pick, print } = programs;
  const { width, height, dpr } = view;
  const { box, slots, base, offset } = asciiGrid(view, grid);
  const meters = (metersPerCssPx(view.camera) * box[0]) / dpr;
  const ground = base.map((at) => at & 4095);
  if (frame.fresh) frame.keepGround?.();
  let target = programs.ascii;
  if (target?.slots.join() !== slots.join()) {
    target?.release();
    target = programs.ascii = createPicks(gl, slots, target?.letters);
  }
  if (target.letters?.size !== `${box[0]}/${box[1]}/${font}`) {
    gl.deleteTexture(target.letters?.ink ?? null);
    gl.deleteTexture(target.letters?.shapes ?? null);
    target.letters = buildLetters(gl, box, font);
  }
  const at: PickGrid = {
    scene,
    crowned: frame.crowned,
    box,
    slots,
    base,
    offset,
    metersPerPx: metersPerCssPx(view.camera) / dpr,
    picks: target.picks,
    framebuffer: target.framebuffer,
    ground: target.ground,
    groundPicks: target.groundPicks,
    marks: target.marks,
    fresh: frame.fresh,
  };
  // It is drawn with the ground, but the light on the water is anew each frame.
  if (frame.fresh) target.mud = frame.drawMud?.(at);
  at.mud = target.mud;
  if (frame.fresh) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.ground);
    gl.viewport(0, 0, ...slots);
    gl.clearBufferfi(gl.DEPTH_STENCIL, 0, 1, 0);
    gl.useProgram(pick.program);
    setChangedUniforms(
      pick,
      {
        u_scene: scene.texture,
        u_shapes: target.letters.shapes,
        u_subClass: (frame.crowned ? targets.sub : targets.subBase).classTex,
        u_size: [scene.width, scene.height],
        u_box: box,
        u_offset: offset,
        u_base: ground,
        u_shift: [grid.shiftX, grid.shiftY],
        u_cell: [view.cellDev.w, view.cellDev.h],
        u_far: ramp(meters, ASCII.far),
        u_wide: ramp(meters, ASCII.wide),
        u_band: bandOf(view.camera),
        u_day: frame.daylight,
        u_focus: frame.focused,
        u_accent: frame.accent,
        u_lined: frame.lined,
        u_creeks: frame.creeks ?? false,
        u_moonlight: frame.moonlight,
        u_awake: frame.awake ?? ALL_UP,
        u_stuff: stuffs,
        u_tone: ASCII.tone.flat(),
        u_tint: ASCII.tint.flat(),
        u_meterOrigin: weather.meterOrigin ?? [0, 0],
        u_meterStep: weather.meterStep ?? [0, 0],
        ...strawUniforms(weather.year),
        u_weeds: weedsDry(weather.year?.dry ?? 0, view.camera.zoom),
        u_riverTone: riverTone(weather.year),
        ...muddyUniforms(at.mud, scene.texture),
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frame.drawGround?.(at);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  const [aside, down] = frame.shake ?? [0, 0];
  if (!frame.shadeGround?.(at, target.groundPicks, [aside, down])) {
    const [cols, rows] = slots;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.ground);
    gl.blitFramebuffer(0, 0, cols, rows, 0, 0, cols, rows, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // What has no ground to come from keeps what it had, so no edge of the screen goes blank.
    if (aside || down)
      gl.blitFramebuffer(
        ...[Math.max(0, -aside), Math.max(0, -down)],
        ...[cols - Math.max(0, aside), rows - Math.max(0, down)],
        ...[Math.max(0, aside), Math.max(0, down)],
        ...[cols + Math.min(0, aside), rows + Math.min(0, down)],
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  }
  frame.drawWet?.(at);
  frame.drawRiver?.(at);
  frame.drawMoving?.(at);
  const rain = dropsPass(gl, programs, target, frame, at, meters, targets.lightTex);
  gl.bindVertexArray(programs.emptyVao);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, width, height);
  gl.useProgram(print.program);
  const given = {
    u_picks: target.picks,
    u_scene: scene.texture,
    u_size: [scene.width, scene.height],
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
    u_base: ground,
    ...rain,
    u_dark: 1 - frame.daylight,
    u_light: light ? [...light.at, light.reach, light.strength] : [0, 0, 1, 0],
    u_lightDay: light?.day ?? [1, 1, 1],
    u_flash: frame.flash,
    u_dpr: dpr,
  };
  setChangedUniforms(print, given, programs.fullUniforms);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  frame.printMoving?.(at, given);
  gl.bindVertexArray(null);
}
