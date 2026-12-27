/**
 * The city's lights (SPEC.md §4 "City lights from afar"): how much light there is in each cell of a
 * coarse grid on the ground, by what the tiles say is lit there (raster/glow.ts) and by the hour, some
 * of it on whatever is around. By that the shader gives each character of the map its light
 * (shaders/drawings/glow.ts). Nobody says where a city is busy: its shops, malls and streets do.
 */
import {
  curveAt,
  shopHours,
  shopOpen,
  type CameraState,
  type RhythmCurve,
  type RuntimeCityLife,
} from '@atlas/shared';
import { calmOf, characterMeters, ramp, STUFFS } from '../characters';
import { classId, MAX_CLASSES } from '../classes';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { FolkloreQuad } from '../folklore-pass';
import type { Programs } from '../gpu-context';
import { sample } from '../life/random';
import { optionalProgram } from '../optional-programs';
import type { TileDraw } from '../passes';
import { GLOW_STRIDE, glowCells, Lit } from '../raster/glow';
import { EXTENT, metersPerUnit } from '../raster/tile-space';
import { roadPlace } from '../roads';
import { glowFragment } from '../shaders/drawings/glow';
import { fullscreenVertex } from '../shaders/fullscreen';
import { drawingUniforms, type Drawing } from './frame';
import { reached } from './homes';
import { quarterPlace } from './quarters';
import { nightAt } from './night';

/** From how close, m a character, windows and lamps say it all, to where only this does. */
const NEAR = [2.4, 4] as const;
/** The grid's corner is one of a tile at this zoom: no cell moves as tiles come and go. */
const PLACE_ZOOM = 16;
const PLACE = glowCells(PLACE_ZOOM);
/** How far light falls, m: most of it as far as the first, the rest as the second. */
const REACH = [45, 110] as const;
const NEARBY = 0.68;
/** So much light, in full cells, makes a place half as bright as it can be: a quiet one has far less. */
const HALF = 0.48;
/** A light that changes takes so long about most of it, s. */
const EASE = 0.7;
/** What is left of a closed shop: its sign for a while, each till an hour of its own, then a lamp. */
const CLOSED = { sign: 0.5, until: [22 * 60, 25.5 * 60], lamp: 0.1, takes: 40 } as const;
/** By when the smaller streets have fewer lamps, and so many of them. */
const FEWER = { mid: 0.75, minor: 0.3 } as const;
const LATE = [22 * 60, 25 * 60] as const;
/** How much of the dark an old night has whose only light is the moon: there is nothing to outshine it. */
const MOONLIT = 0.6;
/** When each has its lights on in a city that says nothing of its windows (`life.windows`). */
const USUAL: Record<'home' | 'market' | 'daytime', RhythmCurve> = {
  home: [[0, 0.2], [2, 0.06], [4, 0.1], [5.5, 0.5], [17, 0.3], [19, 1], [21.5, 1], [23, 0.4]], // prettier-ignore
  market: [
    [4, 0.1],
    [6, 0.5],
    [17, 1],
    [20.5, 1],
    [22, 0.1],
  ],
  daytime: [
    [5, 0.05],
    [6.5, 0.5],
    [17, 1],
    [18.5, 0.6],
    [20, 0.05],
  ],
};

export type GlowScene = {
  tiles: readonly TileDraw[];
  /** Minutes past the city's midnight, and real ms. */
  minutes: number;
  now: number;
  life?: Pick<RuntimeCityLife, 'windows' | 'evening' | 'schedules'> | undefined;
  /** The map is of a year before its own. */
  past: boolean;
  still: boolean;
  /** Who of folklore is about (folklore-pass.ts), in px of the canvas. */
  figures?: readonly FolkloreQuad[] | undefined;
};

type Cells = Float32Array<ArrayBuffer>;

const DAY = 1440;
/** Minutes past the noon before, as an evening runs on past midnight. */
const sinceNoon = (minutes: number) => ((minutes + DAY / 2) % DAY) + DAY / 2;

/** How many of the lights of each kind (`Lit`) are on at an hour, 0–1; a shop has its own. */
export function sharesAt(minutes: number, life?: GlowScene['life']): number[] {
  const usual = (group: keyof typeof USUAL) => {
    const curve = life?.windows?.[group] ?? USUAL[group];
    return curveAt(curve, minutes) / Math.max(...curve.map(([, share]) => share));
  };
  const night = sinceNoon(minutes);
  const late = 1 - ramp(night, LATE);
  const evening = life?.evening;
  const hour = night / 60;
  const shares: number[] = [];
  shares[Lit.home] = evening
    ? Math.min(
        1,
        reached(evening.home, hour) - reached(evening.bed, hour) + reached(evening.rise, hour),
      )
    : usual('home');
  shares[Lit.shop] = 1;
  shares[Lit.market] = Math.max(usual('market'), CLOSED.lamp + (CLOSED.sign - CLOSED.lamp) * late);
  shares[Lit.day] = Math.max(usual('daytime'), CLOSED.lamp);
  shares[Lit.always] = 1;
  shares[Lit.major] = 1;
  shares[Lit.mid] = FEWER.mid + (1 - FEWER.mid) * late;
  shares[Lit.minor] = FEWER.minor + (1 - FEWER.minor) * late;
  return shares;
}

/** How brightly the shop `seed` is lit: while it is open, by its sign for a while, and by one lamp. */
export function shopLight(seed: number, minutes: number, life?: GlowScene['life']): number {
  const hours = shopHours(seed, life);
  if (shopOpen(hours, minutes)) return 1;
  const night = sinceNoon(minutes);
  // One that opens in the morning is dark till then; what follows is about the night.
  const closed = sinceNoon(hours.close);
  const [from, to] = CLOSED.until;
  const off = Math.max(closed, from + (to - from) * sample(seed, 0, 31));
  const dims = (at: number) => ramp(night, [at, at + CLOSED.takes]);
  return 1 - (1 - CLOSED.sign) * dims(closed) - (CLOSED.sign - CLOSED.lamp) * dims(off);
}

/** The mean of what lies `reach` cells or less to either side of each cell in its row, into `out`. */
function spreadAlong(from: Cells, out: Cells, wide: number, high: number, reach: number) {
  const of = 2 * reach + 1;
  for (let first = 0; first < wide * high; first += wide) {
    let sum = 0;
    for (let k = 0; k < Math.min(reach, wide); k++) sum += from[first + k]!;
    for (let k = 0; k < wide; k++) {
      if (k + reach < wide) sum += from[first + k + reach]!;
      if (k - reach > 0) sum -= from[first + k - reach - 1]!;
      out[first + k] = sum / of;
    }
  }
}

/** The same down its column. All columns go down together: one after another misses the cache. */
function spreadDown(from: Cells, out: Cells, wide: number, high: number, reach: number) {
  const of = 2 * reach + 1;
  const sums = new Float64Array(wide);
  for (let k = 0; k < Math.min(reach, high); k++)
    for (let i = 0; i < wide; i++) sums[i]! += from[k * wide + i]!;
  for (let k = 0; k < high; k++) {
    const [row, next, last] = [k * wide, (k + reach) * wide, (k - reach - 1) * wide];
    if (k + reach < high) for (let i = 0; i < wide; i++) sums[i]! += from[next + i]!;
    if (last >= 0) for (let i = 0; i < wide; i++) sums[i]! -= from[last + i]!;
    for (let i = 0; i < wide; i++) out[row + i] = sums[i]! / of;
  }
}

/** An old year had electric light if streets with lamps are on its map; before, it has only paths. */
const wired = (tiles: readonly TileDraw[]) =>
  tiles.some(({ mesh: { glow = [] } }) => {
    for (let i = 2; i < glow.length; i += GLOW_STRIDE)
      if (glow[i] === Lit.major || glow[i] === Lit.mid) return true;
    return false;
  });

type Window = { x: number; y: number; wide: number; high: number };
const rectOf = ({ tile: { z, x, y } }: TileDraw): Window => {
  const cells = glowCells(z);
  return { x: x * cells, y: y * cells, wide: cells, high: cells };
};
/** The cells of all of them, and round them; its corner is that of a tile. */
function around(rects: readonly Window[]): Window {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y, wide, high } of rects) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + wide);
    y1 = Math.max(y1, y + high);
  }
  const [x, y] = [x0, y0].map((at) => (Math.floor(at / PLACE) - 1) * PLACE) as [number, number];
  return { x, y, wide: Math.ceil(x1 + PLACE - x), high: Math.ceil(y1 + PLACE - y) };
}
const inside = ({ x, y, wide, high }: Window, column: number, row: number) =>
  column >= x && row >= y && column < x + wide && row < y + high;

export class Glow {
  private window: Window = { x: 0, y: 0, wide: 0, high: 0 };
  /** The tiles without any light: it is dark there, past the window too. */
  private dark: Window[] = [];
  /** What each cell is lit by, and what of that shows by now; under 0 where nothing is known yet. */
  private target: Cells = new Float32Array(0);
  private shown: Cells = new Float32Array(0);
  /** Whether the two differ anywhere. */
  private easing = false;
  /** What it is worked out in, by use: a zoom does that for picture after picture. */
  private readonly room = new Map<string, Cells>();
  private bytes = new Uint8Array(0);
  /** What it was last worked out for. */
  private made:
    { tiles: readonly (Float32Array | undefined)[]; minutes: number; past: boolean } | undefined;
  private at = 0;
  private held: { texture: WebGLTexture; wide: number; high: number } | undefined;
  private dirty = false;
  /** Which of the two rooms for `shown` it is in: the other is for the next. */
  private turn = false;
  /** Whether there is electric light at all (`wired`). */
  electric = true;

  /** Works out the light anew where the tiles or the minute have changed, and eases it in. */
  update(scene: GlowScene): void {
    const minutes = Math.floor(scene.minutes);
    const { made } = this;
    const { tiles, past, now, still } = scene;
    if (
      !made ||
      made.minutes !== minutes ||
      made.past !== past ||
      made.tiles.length !== tiles.length ||
      tiles.some(({ mesh }, i) => mesh.glow !== made.tiles[i])
    ) {
      this.made = { tiles: tiles.map(({ mesh }) => mesh.glow), minutes, past };
      this.light(scene);
    }
    const share = still ? 1 : 1 - Math.exp(-Math.max(0, now - this.at) / 1000 / EASE);
    this.at = now;
    if (!this.easing) return;
    const { shown, target } = this;
    this.easing = false;
    for (let i = 0; i < target.length; i++) {
      const off = target[i]! - shown[i]!;
      if (!off) continue;
      shown[i] = Math.abs(off) < 0.004 ? target[i]! : shown[i]! + off * share;
      this.easing = this.dirty = true;
    }
  }

  /** How bright it is in a cell of the grid now, 0–1, by its place in the world (`GLOW_ZOOM`). */
  lightAt(x: number, y: number): number {
    const { window, shown } = this;
    const [column, row] = [Math.floor(x), Math.floor(y)];
    if (!inside(window, column, row)) return 0;
    return Math.max(0, shown[(row - window.y) * window.wide + column - window.x]!);
  }

  /** The grid's corner, as a tile, and its size. */
  get place() {
    const { x, y, wide, high } = this.window;
    return { tile: { z: PLACE_ZOOM, x: x / PLACE, y: y / PLACE }, wide, high };
  }

  /** So many cells to work with, with what was last in them. */
  private cells(use: string, count: number): Cells {
    let room = this.room.get(use);
    // Some more than it takes now: the next step of a zoom takes a few more.
    if (!room || room.length < count)
      this.room.set(use, (room = new Float32Array(Math.ceil(1.25 * count))));
    return room.subarray(0, count);
  }

  /**
   * The cells to work out: those of the tiles with lights, and any others with light left to go out.
   * A tile from far out that stands in for others has none, and is many times as large as the screen.
   */
  private around(tiles: readonly TileDraw[]): Window {
    const rects = tiles.filter(({ mesh }) => mesh.glow).map(rectOf);
    const { shown, window } = this;
    for (const dark of tiles.filter(({ mesh }) => !mesh.glow).map(rectOf)) {
      const [left, top] = [Math.max(window.x, dark.x), Math.max(window.y, dark.y)];
      const right = Math.min(window.x + window.wide, dark.x + dark.wide);
      const bottom = Math.min(window.y + window.high, dark.y + dark.high);
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let y = top; y < bottom; y++) {
        const first = (y - window.y) * window.wide - window.x;
        for (let x = left; x < right; x++) {
          if (shown[first + x]! <= 0) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 1);
          y0 = Math.min(y0, y);
          y1 = y + 1;
        }
      }
      if (x1 > x0) rects.push({ x: x0, y: y0, wide: x1 - x0, high: y1 - y0 });
    }
    return around(rects.length ? rects : [{ ...rectOf(tiles[0]!), wide: 1, high: 1 }]);
  }

  private light({ tiles, minutes, life, past }: GlowScene) {
    if (!tiles.length) return;
    this.electric = !past || wired(tiles);
    const window = this.around(tiles);
    const { x, y, wide, high } = window;
    const count = wide * high;
    const raw = this.cells('raw', count).fill(0);
    const known = this.cells('known', count).fill(0);
    const shares = sharesAt(minutes, life);
    // The finest tile of a place has the say: a coarser one may stand in for its neighbors.
    for (const draw of [...tiles].sort((a, b) => a.tile.z - b.tile.z)) {
      const rect = rectOf(draw);
      if (rect.wide < 1) continue;
      const [left, top] = [rect.x - x, rect.y - y];
      const [from, to] = [Math.max(0, left), Math.min(wide, left + rect.wide)];
      for (let row = Math.max(0, top); from < to && row < Math.min(high, top + rect.high); row++) {
        raw.fill(0, row * wide + from, row * wide + to);
        known.fill(1, row * wide + from, row * wide + to);
      }
      const corner = top * wide + left;
      const { glow } = draw.mesh;
      for (let i = 0; glow && this.electric && i < glow.length; i += GLOW_STRIDE) {
        const lit = glow[i + 2]!;
        const on = lit === Lit.shop ? shopLight(glow[i + 4]!, minutes, life) : shares[lit]!;
        raw[corner + glow[i + 1]! * wide + glow[i]!]! += glow[i + 3]! * on;
      }
    }
    const meters = metersPerUnit(tiles[0]!.tile) * (EXTENT / glowCells(tiles[0]!.tile.z));
    const [near, far] = REACH.map((reach) => Math.max(1, Math.round(reach / meters))) as [
      number,
      number,
    ];
    const between = this.cells('between', count);
    const blur = (into: Cells, reach: number) => {
      spreadAlong(raw, between, wide, high, reach);
      spreadDown(between, into, wide, high, reach);
      spreadAlong(into, between, wide, high, reach);
      spreadDown(between, into, wide, high, reach);
      return into;
    };
    const close = blur(this.cells('close', count), near);
    const wider = blur(this.cells('wider', count), far);
    // Where a tile was before, its light changes slowly; where there was none, it comes with it.
    const [old, from] = [this.window, this.shown];
    this.turn = !this.turn;
    const shown = this.cells(`shown ${this.turn}`, count);
    const target = this.cells('target', count);
    for (let row = 0, i = 0; row < high; row++) {
      const above = row + y - old.y;
      const was = above >= 0 && above < old.high ? above * old.wide + x - old.x : undefined;
      for (let column = 0; column < wide; column++, i++) {
        const all = NEARBY * close[i]! + (1 - NEARBY) * wider[i]!;
        target[i] = all < 1e-3 ? 0 : all ** 2 / (all ** 2 + HALF ** 2);
        const across = column + x - old.x;
        let light =
          was !== undefined && across >= 0 && across < old.wide ? from[was + column]! : -1;
        if (light < 0 && this.dark.some((rect) => inside(rect, column + x, row + y))) light = 0;
        shown[i] = light;
        if (!known[i]) target[i] = light;
        else if (light < 0) shown[i] = target[i]!;
      }
    }
    [this.shown, this.target, this.easing] = [shown, target, true];
    this.window = window;
    this.dark = tiles.filter(({ mesh }) => !mesh.glow).map(rectOf);
    this.dirty = true;
  }

  /** The texture the shader looks it up in: one of these serves one context. */
  texture(gl: GL): WebGLTexture {
    const { wide, high } = this.window;
    let { held } = this;
    if (!this.dirty && held) return held.texture;
    this.dirty = false;
    const { shown } = this;
    if (this.bytes.length !== shown.length) this.bytes = new Uint8Array(shown.length);
    const { bytes } = this;
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(255 * Math.max(0, shown[i]!));
    if (held?.wide !== wide || held.high !== high) {
      if (held) gl.deleteTexture(held.texture);
      const texture = createTexture(gl, gl.R8, gl.RED, wide, high, bytes);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.held = held = { texture, wide, high };
    } else {
      gl.bindTexture(gl.TEXTURE_2D, held.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, wide, high, gl.RED, gl.UNSIGNED_BYTE, bytes);
    }
    return held.texture;
  }
}

const STUFF_OF = new Int32Array(MAX_CLASSES);
for (const [name, stuff] of Object.entries(STUFFS)) STUFF_OF[classId(name)] = stuff;

/** How much of the picture is its lights, 0–1: all of it on a night from afar, and none by day. */
export const glowShown = (camera: CameraState, daylight: number): number =>
  nightAt(daylight) * ramp(characterMeters(camera), NEAR);

/** As the shader has them: the streets of afar, from the least. */
const STREETS = [Lit.minor, Lit.mid, Lit.major];
const glows = new WeakMap<Programs, Glow>();

export const linkGlow = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-glow', fullscreenVertex, glowFragment);

/** Gives the characters of all that stands still their light, once they are drawn. */
export const drawGlow: Drawing = (gl, programs, targets, frame) => {
  const { glow: scene, view, grid, placement, slots } = frame;
  const night = glowShown(view.camera, frame.daylight);
  // In the legend's focus only what it has in focus is bright.
  if (!scene?.tiles.length || night <= 0 || frame.focused) return;
  const program = linkGlow(gl, programs);
  if (!program) return;
  let glow = glows.get(programs);
  if (!glow) glows.set(programs, (glow = new Glow()));
  glow.update(scene);
  const { tile, wide, high } = glow.place;
  const [sx, sy, dx, dy] = roadPlace(placement.tileMatrix(tile), targets, view, grid);
  // From px of the canvas to 0–1 across the grid.
  const across = [PLACE / EXTENT / wide / sx, PLACE / EXTENT / high / sy];
  const shares = sharesAt(scene.minutes, scene.life);
  // The monster over the roofs, and what it left behind, are as bright as ever.
  const figures = (scene.figures ?? []).filter(({ sprite }) => sprite.kind !== 'ghost').slice(0, 2);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...drawingUniforms(targets, frame),
      ...quarterPlace(gl, program, frame),
      u_ground: frame.groundPicks,
      u_glow: glow.texture(gl),
      u_cells: [...across, -dx * across[0]!, -dy * across[1]!],
      u_blocks: calmOf(frame.view.camera) > 0,
      u_dark: glow.electric ? night : night * MOONLIT,
      u_streets: STREETS.map((lit) => (glow.electric ? shares[lit]! : 0)),
      u_stuff: STUFF_OF,
      u_light: targets.lightTex,
      u_cut: frame.cut,
      u_figures: [0, 1].flatMap((i) => {
        const { x, y, w, h } = figures[i] ?? { x: 0, y: 0, w: 0, h: 0 };
        return [x, y, w / 2, h / 2];
      }),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  // The picture with whoever moves is drawn anew after this, so it could be written there first.
  const [columns, rows] = slots;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frame.framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame.ground);
  gl.blitFramebuffer(0, 0, columns, rows, 0, 0, columns, rows, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
};
