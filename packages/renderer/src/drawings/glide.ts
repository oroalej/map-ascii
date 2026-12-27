/**
 * Gliding: whoever moves goes over the ground by device px, not from one character to the next. The
 * ground's characters stay where they are, and a mover's own keep their places among each other. A
 * frame with movers takes three small draws more, none of them over the whole canvas
 * (shaders/drawings/glide.ts):
 *
 * - each mover's characters, one texel each, side by side on a sheet of their own (`Tray`);
 * - over the picks, a blank wherever they touch a character of the ground, dimmed where they nearly do;
 * - over the printed map, those characters, to the px.
 */
import { createTexture, type GL } from '../gpu';
import type { VisibleAgent } from '../life/simulate';
import { optionalProgram, type LinkQueue } from '../optional-programs';
import { glideFragment, glideVertex, SLACK } from '../shaders/drawings/glide';
import { isBlinker, Role, type Stamp } from './stamps';

/** Who glides. The rest step from one character of the ground to the next. */
export const GLIDES = {
  vehicles: true,
  people: true,
  animals: true,
  birds: true,
  boats: true,
  trains: true,
  /** What is drawn of the main thread's own (touch/touches.ts), where it says so. */
  touches: true,
};
export function gliderOf({ kind, vehicle, fowl }: VisibleAgent): keyof typeof GLIDES {
  if (kind === 'boat') return 'boats';
  if (kind === 'train') return 'trains';
  if (kind === 'dog' || kind === 'cat' || fowl) return 'animals';
  if (kind === 'bird') return 'birds';
  return kind === 'vehicle' || vehicle ? 'vehicles' : 'people';
}

/** Their program, once it has linked: until then everybody steps. */
export const linkGlide = (gl: GL, programs: LinkQueue) =>
  optionalProgram(gl, programs, 'glide', glideVertex, glideFragment);

/** One that is laid out: its drawing, and the px of its top left from the ground's first character. */
export type Mover = {
  stamp: Stamp;
  x: number;
  y: number;
  /** People are never over it: a vehicle, a stall. */
  solid: boolean;
  /** It clears no margin round itself. */
  bare: boolean;
  /** Nor does the margin of whoever is over it clear any of it: a boat they climb in and out of. */
  open?: boolean;
  /** It is part of the ground's picks, so nobody hides it here: what is parked. */
  stands: boolean;
  /** It and others like it are all to be seen where they meet: a leaf in a whirl (wildlife/leaf-whirls.ts). */
  mingles?: boolean;
  /** What it is known by, and whose hand or foot it is (movers/gait.ts), whose margin doesn't hide it: or -1. */
  self?: number;
  of?: number;
  /** Somebody, who is over the blinkers of the car they stand beside. */
  whole?: boolean;
  /**
   * It hides as many characters as it has, however it lies between them: smoke over a train. Those
   * next to it would come and go else as the train passes under it.
   */
  airy?: boolean;
};

/** How many characters wide the sheet is, and the bytes of which ones are hidden. */
export const TRAY = 1024;

/** Whose character starts in each of the ground's, plus one, and whether it is only their margin. */
let board = new Int32Array(0);
const MARGIN = 1 << 30;
/** How far into one of the ground's characters each mover's own begin, px. */
let into = new Float64Array(512);
/** What `hide` found: a byte a character of those that somebody is in front of. */
let hidden = new Uint8Array(4 * TRAY);
/**
 * Whether it shines and has no margin: a bird of the flock at sunset (wildlife/swallows.ts), a star round
 * someone dizzy. They pass each other whole: with hundreds of them, each on its own way, there would
 * be some that blink at any time if one gave way wherever two meet.
 */
const isFree = ({ stamp, bare, mingles }: Mover) =>
  mingles || (bare && stamp.cells.includes(Role.glow));
const rowsOf = (bytes: number) => Math.ceil(bytes / TRAY);

/** Marks characters as hidden, one mover's after the other's (`hidden`). */
export class Concealed {
  private used = 0;

  /** Sets in `starts` where in the bytes each one's are. */
  constructor(
    private readonly movers: readonly Mover[],
    private readonly starts: number[],
  ) {}

  add(one: number, at: number) {
    let start = this.starts[one]!;
    if (start < 0) {
      const { cols, rows } = this.movers[one]!.stamp;
      this.starts[one] = start = this.used;
      this.used += cols * rows;
      if (this.used > hidden.length) {
        const less = hidden;
        (hidden = new Uint8Array(rowsOf(this.used) * 2 * TRAY)).set(less);
      }
      hidden.fill(0, start, this.used);
    }
    hidden[start + at] = 255;
  }

  /** The bytes, by whole rows of `TRAY`. */
  get bytes() {
    return hidden.subarray(0, rowsOf(this.used) * TRAY);
  }
}

/**
 * Which characters are behind another mover's, whole ones only: each drawing is printed by itself,
 * and none is cut. `movers` come front to back. Sets in `starts` where in the bytes each one's are,
 * or -1 where it is all to be seen, and returns the bytes, by whole rows of `TRAY`.
 */
export function hide(
  movers: readonly Mover[],
  [w, h]: readonly [number, number],
  [wide, tall]: readonly [number, number],
  starts: number[],
): Uint8Array {
  // One more all round, for those that are partly off the screen.
  const [across, down] = [wide + 2, tall + 2];
  if (board.length < across * down) board = new Int32Array(across * down);
  board.fill(0);
  if (into.length < movers.length * 2) into = new Float64Array(movers.length * 4);
  const [mostX, mostY] = [w - w * SLACK.movers, h - h * SLACK.movers],
    [nearX, nearY] = [w - w * SLACK.ground, h - h * SLACK.ground];
  const concealed = new Concealed(movers, starts);
  /** Whose blinkers there are, which character each is, and its column and row. */
  const blinkers: (readonly [one: number, at: number, col: number, row: number])[] = [],
    /** And which are the street behind one. */
    trails: typeof blinkers = [];

  /** Whether somebody already has a character that starts in these columns and rows. */
  const met = (left: number, top: number, right: number, bottom: number) => {
    for (let r = Math.max(0, top); r <= Math.min(down - 1, bottom); r++)
      for (let c = Math.max(0, left); c <= Math.min(across - 1, right); c++)
        if (board[r * across + c]) return true;
    return false;
  };
  /** Hides a character of one of them. */
  const conceal = (one: number, at: number) => concealed.add(one, at);
  /** Whether one of the characters near this one of `one`'s is in front of it. */
  const behind = (one: number, c: number, r: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (c + dx < 0 || c + dx >= across || r + dy < 0 || r + dy >= down) continue;
        const who = board[(r + dy) * across + c + dx]!;
        const other = (who & ~MARGIN) - 1;
        if (!who || other === one) continue;
        const own = movers[one]!,
          its = movers[other]!;
        // Of what is behind it, only somebody and other vehicles are over its blinkers.
        if (other > one && !its.whole && !its.solid) continue;
        const x = dx * w + into[other * 2]! - into[one * 2]!,
          y = dy * h + into[other * 2 + 1]! - into[one * 2 + 1]!;
        const offX = Math.abs(x),
          offY = Math.abs(y);
        // A margin hides what has its middle in it, but nobody beside a vehicle, nor the vehicle beside
        // someone: only a character that is on another gives way there.
        // A vehicle blanks what is under its characters (shaders/drawings/glide.ts `u_over`).
        const blanks = its.solid && !its.stands;
        if (who & MARGIN) {
          const theirs = own.of !== undefined && own.of === its.self;
          if (offX * 2 < w && offY * 2 < h && !own.open && !theirs && !own.solid && !its.solid)
            return true;
        } else if (
          (its.airy
            ? x * 2 > -w && x * 2 <= w && y * 2 > -h && y * 2 <= h
            : offX < (blanks ? nearX : mostX) && offY < (blanks ? nearY : mostY)) &&
          !(isFree(own) && isFree(its))
        )
          return true;
      }
    return false;
  };

  for (let one = 0; one < movers.length; one++) {
    const { stamp, x, y, bare, stands } = movers[one]!;
    const { cols, rows, cells } = stamp;
    const col = Math.floor(x / w),
      row = Math.floor(y / h);
    into[one * 2] = x - col * w;
    into[one * 2 + 1] = y - row * h;
    // Most have nobody near them, but a hand or a foot is always by its body.
    const crowded =
      !stands && (movers[one]!.of! >= 0 || met(col, row, col + cols + 1, row + rows + 1));
    starts[one] = -1;
    for (let at = 0; at < cols * rows; at++) {
      const role = cells[at * 2 + 1]!;
      const c = col + (at % cols) + 1,
        r = row + Math.floor(at / cols) + 1;
      if (role === Role.none || c < 0 || r < 0 || c >= across || r >= down) continue;
      // The road lit up by a brake lamp has a character too.
      if (isBlinker(stamp, at)) {
        if (!stands) blinkers.push([one, at, c, r]);
      } else if (role === Role.trail) trails.push([one, at, c, r]);
      else if (crowded && (role > Role.clear || cells[at * 2]) && behind(one, c, r)) {
        conceal(one, at);
      } else if (role > Role.clear) {
        // Whoever is in front hides the character on the next line as well.
        const who = board[r * across + c]!;
        if (!who || who & MARGIN) board[r * across + c] = one + 1;
      } else if (!bare) board[r * across + c] ||= (one + 1) | MARGIN;
    }
  }
  // Nobody's head goes out with a blinker, nor any of another vehicle, but ripples and leaves give way.
  for (const [one, at, c, r] of blinkers) {
    if (behind(one, c, r)) {
      conceal(one, at);
      continue;
    }
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (c + dx < 0 || c + dx >= across || r + dy < 0 || r + dy >= down) continue;
        const who = board[(r + dy) * across + c + dx]!;
        if (!who || who & MARGIN || who - 1 <= one) continue;
        const other = who - 1;
        if (Math.abs(dx * w + into[other * 2]! - into[one * 2]!) >= mostX) continue;
        if (Math.abs(dy * h + into[other * 2 + 1]! - into[one * 2 + 1]!) >= mostY) continue;
        const { stamp, x, y } = movers[other]!;
        const [col, row] = [c + dx - 1 - Math.floor(x / w), r + dy - 1 - Math.floor(y / h)];
        conceal(other, row * stamp.cols + col);
      }
  }
  // A car in a line is never lost under the trail of the one ahead.
  for (const [one, at, c, r] of trails)
    if (behind(one, c, r)) conceal(one, at);
    else board[r * across + c] = one + 1;
  return concealed.bytes;
}

/** The sheet of a frame's movers (`rows` high), and which of their characters are hidden. */
export type Tray = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  rows: number;
  hidden: WebGLTexture;
  hiddenRows: number;
};

/** Lays drawings side by side in rows as wide as the tray; returns how many characters high it is. */
export function pack(stamps: readonly Stamp[], places: [number, number][]): number {
  let [x, y, tallest] = [0, 0, 0];
  stamps.forEach(({ cols, rows }, i) => {
    if (x + cols > TRAY) [x, y, tallest] = [0, y + tallest, 0];
    places[i] = [x, y];
    x += cols;
    tallest = Math.max(tallest, rows);
  });
  return y + tallest;
}

const roomFor = (rows: number) => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, rows))));

/** Readies the tray for a frame: large enough, bound, and blank in the `rows` it will use. */
export function readyTray(gl: GL, held: Tray | undefined, rows: number, behind: Uint8Array): Tray {
  const blank = () => createTexture(gl, gl.RGBA8, gl.RGBA, TRAY, roomFor(rows));
  const bytes = (rows: number) => createTexture(gl, gl.R8, gl.RED, TRAY, rows);
  const tray: Tray = held ?? {
    texture: blank(),
    framebuffer: gl.createFramebuffer(),
    rows: roomFor(rows),
    hidden: bytes(roomFor(0)),
    hiddenRows: roomFor(0),
  };
  if (tray.rows < rows) {
    gl.deleteTexture(tray.texture);
    tray.texture = blank();
    tray.rows = roomFor(rows);
  }
  const lines = behind.length / TRAY;
  if (tray.hiddenRows < lines) {
    gl.deleteTexture(tray.hidden);
    tray.hidden = bytes((tray.hiddenRows = roomFor(lines)));
  }
  if (lines) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tray.hidden);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TRAY, lines, gl.RED, gl.UNSIGNED_BYTE, behind);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, tray.framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tray.texture, 0);
  gl.viewport(0, 0, TRAY, tray.rows);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, 0, TRAY, rows);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.disable(gl.SCISSOR_TEST);
  return tray;
}
