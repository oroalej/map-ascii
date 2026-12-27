/**
 * The frame's instances, as they are laid out (layout.ts): each is one drawing, somewhere on the
 * screen. There is one list, reused from frame to frame, which only the functions in here make longer
 * or shorter: `add` puts a drawing in.
 */
import { CellBit } from '../../life/config';
import { HEADS } from '../../life/headlight-looks';
import { Flag } from '../../shaders/drawings/agents';
import type { Beside } from '../beside';
import { casters, DIMS } from '../shade';
import type { Form } from '../stand';
import { Role, type Stamp } from '../stamps';
import { leaveOut } from './broken';
import { inPx, middleOf } from './facing';
import type { Casting, Pen } from './pen';
import { place, type Slot, STRIDE } from './sheet';

/** How much of a parked one its neighbors may have, 0-1. */
const PACKED = 0.25;

/** What it may step aside to keep clear of them, in characters. */
const ASIDE = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** How far from its middle someone's drawing shades the ground, as a share of how large it is. */
const SHADES = 0.4;

/** What each instance of the frame draws. */
export const drawn: Slot[] = [];

/** How each stands up on a map that leans (drawings/stand), if it does. */
export const forms: (Form | undefined)[] = [];

/** Which of them people can't be seen under: vehicles and stalls. */
export const solid: boolean[] = [];

/** And which of them people climb in and out of, and are always over. */
export const opens: boolean[] = [];

/** Which one it rides on, or -1: it stays on top of that. */
export const rides: number[] = [];

/** Whether it is only the lamps of the one before it: whoever is where they shine stands before them. */
export const lights: boolean[] = [];

/** Which of them are part of the ground, and keep to its characters: what is parked, and stages. */
export const stands: boolean[] = [];

/** And which of those everybody else is over. */
export const lowest: boolean[] = [];

/** Whether each stays whole where it meets another of them (glide.ts `Mover`). */
export const mixes: boolean[] = [];
/** Whether each keeps no ground clear and is left out all the same where others are in its way. */
export const yields: boolean[] = [];

/** Which one each is a hand or a foot of (gait.ts), or -1. */
export const limbOf: number[] = [];

/** How long a shadow each has in the visitor's flashlight (flashlight.ts `Stander`), if any. */
export const longs: number[] = [];

/** Whom each of them belongs to, by what they are known by, or -1. */
export const owners: number[] = [];

/** The same of anybody, those of a crowd too, who are known by nothing else (known.ts `idOf`). */
export const ids: (number | undefined)[] = [];

/** The frame's vehicles, as beside.ts asks for them. */
export const abreast: Beside[] = [];

/** Which of the instances are drops that fell off somebody (soaked-drips.ts). */
export const dripped: number[] = [];

/** Which of the instances each of `abreast` is. */
export const vehicles: number[] = [];

/** Those on foot who are there for a while: whose they are, and which instances of the frame's they are. */
export const folk: { id: number; from: number; end: number }[] = [];

export const lingers = (one: number) => folk.some(({ from, end }) => one >= from && one < end);

/** The steam of damaged cars. */
export const vapor: number[] = [];

/** Into how many parts of a row those on foot are told apart by how far down they are. */
const ROW_PARTS = 16;

/** What `order` counts one part of a row as: under it is which of the instances it is. */
export const KEY = 65536;

/** What birds are drawn after, and by how many rows whoever is over all vehicles is before them. */
export const OVER_ALL = 1 << 12,
  OVER_CARS = 1000;

/**
 * Two parts of one mover that are exactly half a character apart are always rounded the same way,
 * wherever it is, by this much of one.
 */
export const TIE = 1e-3;

/** Their numbers (sheet.ts `PARTS`), by which they are drawn, and how many there are now. */
export let list = new Float32Array(512 * STRIDE);
export let order = new Float64Array(512);
export let count = 0;

/** Whether these are the flags of a parked vehicle. */
export const isParkedCar = (flags: number) => !!(flags & Flag.off) && !!(flags & CellBit.vehicle);

/** The characters of the screen that are somebody's (2), with a margin round them (1). */
export let taken = new Uint8Array(0);

/** What `taken` has of one: a character of the margin round it, or of its own. */
export const MARGIN = 1,
  OWN = 2;

/**
 * Takes the ground a drawing covers; `own`, only counts how much of it somebody has, 0-1, with their
 * margins or, from 2, without.
 */
export function covered(
  { cols, rows, cells }: Slot,
  col: number,
  row: number,
  slots: readonly [number, number],
  own = 0,
): number {
  const wide = slots[0],
    tall = slots[1];
  let all = 0,
    lost = 0;
  // Every character of everybody, more than once a frame: nothing is made anew for one here.
  for (let j = 0, at = 0; j < rows; j++) {
    const r = row + j;
    for (let i = 0; i < cols; i++, at++) {
      const role = cells[at * 2 + 1]!,
        c = col + i;
      if (role === Role.none || role === Role.trail || c < 0 || r < 0 || c >= wide || r >= tall)
        continue;
      if (!own) taken[r * wide + c]! |= role === Role.clear ? MARGIN : OWN;
      else if (role !== Role.clear) {
        all++;
        if (taken[r * wide + c]! >= own) lost++;
      }
    }
  }
  return lost / Math.max(1, all);
}

/** Whether a drawing there would keep the ground clear right where somebody already is. */
function wipes({ cols, rows, cells }: Slot, col: number, row: number, wide: number, tall: number) {
  for (let at = 0; at < cols * rows; at++) {
    const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
    if (cells[at * 2 + 1] !== Role.clear || c < 0 || r < 0 || c >= wide || r >= tall) continue;
    if (taken[r * wide + c]! & OWN) return true;
  }
  return false;
}

/** Makes room for one more. */
function grow() {
  if (count < order.length) return;
  const [shorter, less] = [list, order];
  (list = new Float32Array(shorter.length * 2)).set(shorter);
  (order = new Float64Array(less.length * 2)).set(less);
}

/**
 * On a full lot the margin of one is right where the next one's own characters are. Of the first `most`
 * that are laid out, whoever is parked and has lost some that way is drawn once more, over all margins.
 */
export function again(most: number, [wide, tall]: readonly [number, number]) {
  for (let one = 0; one < most; one++) {
    const from = one * STRIDE;
    if (!isParkedCar(list[from + 9]!) || list[from + 9]! & Flag.bare) continue;
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = [list[from]!, list[from + 1]!];
    let met = false;
    for (let at = 0; at < cols * rows && !met; at++) {
      const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
      if (cells[at * 2 + 1]! <= Role.clear || c < 0 || r < 0 || c >= wide || r >= tall) continue;
      met = !!(taken[r * wide + c]! & MARGIN);
    }
    if (!met) continue;
    grow();
    order[count] = KEY + count;
    drawn[count] = drawn[one]!;
    forms[count] = forms[one];
    solid[count] = stands[count] = true;
    lowest[count] = false;
    rides[count] = limbOf[count] = -1;
    longs[count] = 0;
    [owners[count], opens[count], ids[count]] = [owners[one]!, opens[one]!, ids[one]];
    yields[count] = false;
    list.copyWithin(count * STRIDE, from, from + STRIDE);
    list[count++ * STRIDE + 9]! |= Flag.bare;
  }
}

/** What a drawing there shades, and which of the instances it is, if it is on the screen. */
export function cast(
  pen: Pen,
  casts: Casting,
  col: number,
  row: number,
  cols: number,
  rows: number,
  one = -1,
) {
  const { box } = pen;
  const { height, length, width = 0, up = 0, rim = 1, dims } = casts;
  // Whoever rides is in the shadow of what they ride on, but for what is up over it.
  if (!pen.shines || pen.aloft || pen.alarmed || (pen.riding && !up)) return;
  const [ahead, side] = [(length ?? 0) / 2, width / 2];
  const plain = length === undefined;
  casters.add(
    one,
    dims ? DIMS : pen.flags & Flag.whole ? pen.flags : 0,
    col + cols / 2,
    row + rows / 2,
    plain ? Math.max(cols - 2 * rim, 1) * SHADES : (pen.fx * ahead) / box[0],
    plain ? 0 : (pen.fy * ahead) / box[1],
    plain ? 0 : (pen.rx * side) / box[0],
    plain ? Math.max(rows - 2 * rim, 1) * SHADES : (pen.ry * side) / box[1],
    up,
    up + height,
  );
}

/**
 * Puts one more drawing in the list, with its middle there on the canvas, px: `draw` makes it, unless
 * the sheet has it by its `key`.
 */
export function add(
  pen: Pen,
  key: string,
  draw: () => Stamp,
  x: number,
  y: number,
  paint: number,
  accent: number,
  crown: number,
  /** For drawings that are made for the size of the characters. */
  scale = 0,
  /** Whose it is, if it is drawn anew as it gets on: it is as it was until there is time for that. */
  whose = '',
) {
  const { box, sheet, slots } = pen;
  const casts = pen.casting;
  const form =
    pen.stand && pen.size < 4 && !pen.aloft && (pen.base || !(pen.flags & CellBit.bird))
      ? (pen.form ?? pen.stand.liftedForm(pen, casts))
      : undefined;
  pen.casting = pen.form = undefined;
  if (!Number.isFinite(x + y)) return leaveOut(new Error('It has no place on the screen'), key);
  let slot = sheet.slots.get(key);
  if (slot?.scale !== scale) {
    if (scale && pen.fresh <= 0) {
      pen.late = true;
      slot ??= sheet.slots.get(whose);
      if (!slot || Math.abs(Math.log2(slot.scale / scale)) > 0.4) return;
    } else {
      sheet.slots.set(key, (slot = place(pen.gl, sheet, draw(), scale)));
      if (scale) pen.fresh -= slot.cells.length / 2;
    }
  }
  if (whose) sheet.slots.set(whose, slot);
  const { cols, rows } = slot;
  // Up in the hand it stands clear of its shadow, however tall it is.
  const up = pen.aloft
    ? (pen.carried ?? pen.aloft.up * ((rows + 1) / 2 + (pen.aloft.clear * pen.view.dpr) / box[1]))
    : 0;
  pen.lifted = up;
  const u = (x + pen.offset[0]!) / box[0] - cols / 2,
    v = (y + pen.offset[1]!) / box[1] - rows / 2 - up;
  let col = Math.round(u),
    row = Math.round(v);
  if (pen.glides) {
    pen.anchor ??= [u, v, inPx(pen, u, 0), inPx(pen, v, 1)];
    const [across, down] = [u - pen.anchor[0], v - pen.anchor[1]];
    col =
      pen.anchor[2] +
      (pen.limbOf >= 0 ? Math.round(across * box[0]) / box[0] : Math.round(across + TIE));
    row =
      pen.anchor[3] +
      (pen.limbOf >= 0 ? Math.round(down * box[1]) / box[1] : Math.round(down + TIE));
  }
  if (col >= slots[0] || row >= slots[1] || col + cols <= 0 || row + rows <= 0) {
    if (casts) cast(pen, casts, col, row, cols, rows);
    return;
  }
  const parked = isParkedCar(pen.flags);
  if (pen.alarmed) {
    const under = (count - 1) * STRIDE;
    col = list[under]! - ((cols - list[under + 4]!) >> 1);
    row = list[under + 1]! - ((rows - list[under + 5]!) >> 1);
  } else if (parked) {
    // On a full lot they share the clear ground between them, and each stays where it is while most of
    // it is to be seen; from afar they step aside, and the ones that find no room are left out.
    const by = ASIDE.find(([dx, dy]) => covered(slot, col + dx, row + dy, slots, OWN) <= PACKED);
    // Never one with its beacon on.
    if (!by && pen.wide > 0.4 && !((pen.flags >> Flag.beacon) & 15)) return;
    col += by?.[0] ?? 0;
    row += by?.[1] ?? 0;
    covered(slot, col, row, slots);
  }
  if (casts) cast(pen, casts, col, row, cols, rows, count);
  // Its margin would take the sides off the cars it squeezes in between. Once it has met one, it goes
  // without to the end of its turn: a blinker makes it wider, and the ground would blink with it.
  const bare =
    pen.squeezes && (pen.course?.bare || wipes(slot, Math.round(col), Math.round(row), ...slots));
  if (pen.course) pen.course.bare = bare;
  grow();
  // What moves over what is parked, and people after both, always in the same order: each clears
  // a margin round itself, so the last is whole.
  const over =
      pen.tied ?? (pen.flags & CellBit.bird ? OVER_ALL : pen.body ? (parked && !pen.alarmed ? 0 : 1 + pen.nearer) : pen.flags & Flag.whole ? row + rows + 1 + pen.nearer : pen.below ? 0 : 1); // prettier-ignore
  if (pen.tying) pen.tied = over;
  // By parts of a row: of two who go down a street side by side, the same one stays in front. Hands and
  // feet are under all who are as far down.
  order[count] = (Math.floor(over * ROW_PARTS) * 2 + +(pen.limbOf < 0)) * KEY + count;
  drawn[count] = slot!;
  forms[count] = form;
  solid[count] = pen.body;
  opens[count] = pen.open;
  rides[count] = pen.riding || pen.alarmed ? count - 1 : -1;
  lights[count] = pen.alarmed;
  stands[count] = pen.standing;
  lowest[count] = pen.flat;
  mixes[count] = pen.mingles;
  yields[count] = pen.yields;
  limbOf[count] = pen.limbOf;
  longs[count] = pen.flags & (Flag.bare | CellBit.bird) ? 0 : pen.long;
  owners[count] = pen.owner;
  ids[count] = pen.who;
  let at = count++ * STRIDE;
  list[at++] = col;
  list[at++] = row;
  list[at++] = slot.x;
  list[at++] = slot.y + pen.heads / HEADS.all;
  list[at++] = cols;
  list[at++] = rows;
  list[at++] = paint;
  list[at++] = accent;
  list[at++] = crown;
  list[at++] = bare ? pen.flags | Flag.bare : pen.flags;
  list[at++] = list[at++] = 0;
  list[at++] = -1;
  // Whoever is under a roof or a crown has their hands and feet there too.
  const body = pen.limbOf * STRIDE;
  list[at++] = body < 0 ? 0 : middleAt(body, 0) - col - cols / 2;
  list[at] = body < 0 ? 0 : middleAt(body, 1) - row - rows / 2;
}

/** The middle of the instance whose numbers start there, across (0) or down (1), in characters. */
export const middleAt = (from: number, axis: 0 | 1) =>
  list[from + axis]! + list[from + 4 + axis]! / 2;

/** Where the middle of an instance is that keeps to the ground's characters, canvas px. */
export function centerOf(pen: Pen, one: number) {
  const [col, row, , , cols, rows] = list.subarray(one * STRIDE);
  return middleOf(pen, col!, row!, cols!, rows!);
}

/** The nearest character of the ground to where an instance is. */
export const placeOf = (one: number) =>
  [Math.round(list[one * STRIDE]!), Math.round(list[one * STRIDE + 1]!)] as const;

export const flagsOf = (one: number) => list[one * STRIDE + 9]!;

/** Whether it is a parked vehicle, or a train that waits. */
export const isParked = (one: number) =>
  !!(flagsOf(one) & Flag.off) && !!(flagsOf(one) & (CellBit.vehicle | CellBit.train));

/** Empties the list for the next frame. */
export function startOver() {
  count = abreast.length = vehicles.length = dripped.length = folk.length = vapor.length = 0;
}

/** Takes back everything from the instance `from` on. */
export function takeBack(from: number) {
  count = from;
}

/** Has nobody anywhere on a screen of so many characters. */
export function clearTaken([wide, tall]: readonly [number, number]) {
  if (taken.length < wide * tall) taken = new Uint8Array(wide * tall);
  taken.fill(0);
}
