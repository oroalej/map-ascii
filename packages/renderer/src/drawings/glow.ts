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

/** The mean of what lies `reach` cells or less to either side, along rows (`step` 1) or down columns. */
function spread(from: Float32Array, wide: number, high: number, reach: number, down: boolean) {
  const out = new Float32Array(from.length);
  const [lines, long, line, step] = down ? [wide, high, 1, wide] : [high, wide, wide, 1];
  for (let i = 0; i < lines; i++) {
    const first = i * line;
    let sum = 0;
    for (let k = 0; k < Math.min(reach, long); k++) sum += from[first + k * step]!;
    for (let k = 0; k < long; k++) {
      if (k + reach < long) sum += from[first + (k + reach) * step]!;
      if (k - reach > 0) sum -= from[first + (k - reach - 1) * step]!;
      out[first + k * step] = sum / (2 * reach + 1);
    }
  }
  return out;
}

/** An old year had electric light if streets with lamps are on its map; before, it has only paths. */
const wired = (tiles: readonly TileDraw[]) =>
  tiles.some(({ mesh: { glow = [] } }) => {
    for (let i = 2; i < glow.length; i += GLOW_STRIDE)
      if (glow[i] === Lit.major || glow[i] === Lit.mid) return true;
    return false;
  });

type Window = { x: number; y: number; wide: number; high: number };
/** The cells of all the tiles, and round them; its corner is that of a tile. */
function around(tiles: readonly TileDraw[]): Window {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { tile } of tiles) {
    const cells = glowCells(tile.z);
    x0 = Math.min(x0, tile.x * cells);
    y0 = Math.min(y0, tile.y * cells);
    x1 = Math.max(x1, (tile.x + 1) * cells);
    y1 = Math.max(y1, (tile.y + 1) * cells);
  }
  const [x, y] = [x0, y0].map((at) => (Math.floor(at / PLACE) - 1) * PLACE) as [number, number];
  return { x, y, wide: Math.ceil(x1 + PLACE - x), high: Math.ceil(y1 + PLACE - y) };
}

export class Glow {
  private window: Window = { x: 0, y: 0, wide: 0, high: 0 };
  /** What each cell is lit by, and what of that shows by now; under 0 where nothing is known yet. */
  private target = new Float32Array(0);
  private shown = new Float32Array(0);
  /** What it was last worked out for. */
  private made:
    { tiles: readonly (Float32Array | undefined)[]; minutes: number; past: boolean } | undefined;
  private at = 0;
  private held: { texture: WebGLTexture; wide: number; high: number } | undefined;
  private dirty = false;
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
    const { shown, target } = this;
    for (let i = 0; i < target.length; i++) {
      const off = target[i]! - shown[i]!;
      if (!off) continue;
      shown[i] = Math.abs(off) < 0.004 ? target[i]! : shown[i]! + off * share;
      this.dirty = true;
    }
  }

  /** How bright it is in a cell of the grid now, 0–1, by its place in the world (`GLOW_ZOOM`). */
  lightAt(x: number, y: number): number {
    const { window, shown } = this;
    const [column, row] = [Math.floor(x) - window.x, Math.floor(y) - window.y];
    const inside = column >= 0 && row >= 0 && column < window.wide && row < window.high;
    return inside ? Math.max(0, shown[row * window.wide + column]!) : 0;
  }

  /** The grid's corner, as a tile, and its size. */
  get place() {
    const { x, y, wide, high } = this.window;
    return { tile: { z: PLACE_ZOOM, x: x / PLACE, y: y / PLACE }, wide, high };
  }

  private light({ tiles, minutes, life, past }: GlowScene) {
    if (!tiles.length) return;
    this.electric = !past || wired(tiles);
    const window = around(tiles);
    const { x, y, wide, high } = window;
    const raw = new Float32Array(wide * high);
    const known = new Uint8Array(wide * high);
    const shares = sharesAt(minutes, life);
    // The finest tile of a place has the say: a coarser one may stand in for its neighbors.
    for (const { tile, mesh } of [...tiles].sort((a, b) => a.tile.z - b.tile.z)) {
      const cells = glowCells(tile.z);
      if (cells < 1) continue;
      const corner = (tile.y * cells - y) * wide + tile.x * cells - x;
      for (let row = 0; row < cells; row++) {
        raw.fill(0, corner + row * wide, corner + row * wide + cells);
        known.fill(1, corner + row * wide, corner + row * wide + cells);
      }
      const { glow } = mesh;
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
    const blur = (cells: Float32Array, reach: number) =>
      [false, true, false, true].reduce((all, down) => spread(all, wide, high, reach, down), cells);
    const close = blur(raw, near);
    const wider = blur(raw, far);
    const target = close.map((light, i) => {
      const all = NEARBY * light + (1 - NEARBY) * wider[i]!;
      return all < 1e-3 ? 0 : all ** 2 / (all ** 2 + HALF ** 2);
    });
    // Where a tile was before, its light changes slowly; where there was none, it comes with it.
    const [old, from] = [this.window, this.shown];
    this.shown = target.map((light, i) => {
      const [column, row] = [(i % wide) + x - old.x, Math.floor(i / wide) + y - old.y];
      const inside = column >= 0 && row >= 0 && column < old.wide && row < old.high;
      const was = inside ? from[row * old.wide + column]! : -1;
      return was < 0 ? (known[i] ? light : -1) : was;
    });
    this.target = target.map((light, i) => (known[i] ? light : this.shown[i]!));
    this.window = window;
    this.dirty = true;
  }

  /** The texture the shader looks it up in: one of these serves one context. */
  texture(gl: GL): WebGLTexture {
    const { wide, high } = this.window;
    let { held } = this;
    if (!this.dirty && held) return held.texture;
    this.dirty = false;
    const bytes = Uint8Array.from(this.shown, (light) => Math.round(255 * Math.max(0, light)));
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
