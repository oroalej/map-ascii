/**
 * Stands up those who were laid out flat (movers/list.ts), once all of them are: whatever goes by the
 * ground they cover, such as who gives way to whom and what they shade, is found before this. And it
 * says who of them hides whom, character by character: the higher of two in one place is nearer to the
 * eye, wherever they stand (`hideStanding`).
 */
import type { GL } from '../../gpu';
import { CellBit } from '../../life/config';
import { standingOn } from '../../life/pointed';
import { Flag } from '../../shaders/drawings/agents';
import { SLACK } from '../../shaders/drawings/glide';
import { HIGH } from '../../shaders/tilt';
import { liftOf, raisedOf } from '../../tilt';
import type { DrawingFrame } from '../frame';
import { Concealed, type Mover } from '../glide';
import { leaveOut } from '../movers/broken';
import { dim, fits, lightOf } from '../movers/crowd';
import { count, flagsOf, forms, drawn, limbOf, list, owners, rides } from '../movers/list';
import { placeRaised, type RaisedSlot, type Sheet, type Slot, STRIDE } from '../movers/sheet';
import { isBlinker, Role } from '../stamps';
import type { Lean, Raised } from './board';

/** How something stands up: what makes it, by what that depends on, and from how high up to how high, m. */
export type Form = {
  key: string;
  from: number;
  to: number;
  /** How far aside its top is tipped, and all of it that has no foot of its own, px. */
  tips?: readonly [number, number] | undefined;
  make: (flat: Slot, lean: Lean) => Raised;
};

/** How many characters may be stood up anew in a frame: the rest are as they were a frame before. */
const FRESH = 9000;

/** What was stood up of each drawing, by how far it leans. */
const known = new WeakMap<Slot, Map<string, RaisedSlot>>();
/** What each mover was last, part by part: they are laid out in the same order in every frame. */
let before = new Map<number, RaisedSlot>(),
  now = new Map<number, RaisedSlot>();
/** The first instance of each mover, and which of all each is but for hands and feet, which come and go. */
const firsts = new Map<number, number>();
const nth: number[] = [];
/** More than any of them has. */
const PARTS = 4096;

/** How far from the middle of the screen each instance stands, px. */
const far: number[] = [];

const STILL = [0, 0] as const;

export type Standing = {
  /** Those that are to be painted over others: whoever stands nearer to the middle is in front. */
  inTurn: (group: number[]) => number[];
  /** Whether some have to wait for the next frame. */
  late: boolean;
};

/** By how many characters the top of an instance that is laid out will be seen away from its foot. */
export function awayOf(
  { tilt, box, offset }: DrawingFrame,
  one: number,
): readonly [number, number] {
  const [form, at] = [forms[one], one * STRIDE];
  if (!form) return STILL;
  const foot = [0, 1].map((i) => (list[at + i]! + list[at + 4 + i]! / 2) * box[i]! - offset[i]!);
  const by = liftOf(tilt!, foot as [number, number], raisedOf(form.to));
  return [Math.round(by[0] / box[0]), Math.round(by[1] / box[1])];
}

/** Stands up those `kept` of the frame's instances that have a form. */
export function standUp(
  gl: GL,
  sheet: Sheet,
  { tilt, box, offset }: DrawingFrame,
  kept: readonly number[],
): Standing {
  [before, now] = [now, before];
  now.clear();
  told = undefined;
  firsts.clear();
  far.length = 0;
  for (let one = 0, limbs = 0; one < count; one++) {
    if (limbOf[one]! >= 0) limbs++;
    nth[one] = one - limbs;
    if (owners[one]! >= 0 && !firsts.has(owners[one]!)) firsts.set(owners[one]!, nth[one]!);
  }
  let fresh = FRESH,
    late = false;
  for (const one of kept) {
    const at = one * STRIDE,
      form = forms[one],
      flat = drawn[one]!;
    // A hand or a foot leans as the body does that it is of.
    const foot = [
      (list[at]! + flat.cols / 2 + list[at + 13]!) * box[0] - offset[0]!,
      (list[at + 1]! + flat.rows / 2 + list[at + 14]!) * box[1] - offset[1]!,
    ] as const;
    // What rides on another, as a tarp on a stall, is over that from wherever one looks.
    const own = Math.hypot(foot[0] - tilt!.middle[0], foot[1] - tilt!.middle[1]);
    far[one] = Math.min(own, (far[rides[one]!] ?? Infinity) - 0.01);
    if (!form) continue;
    const { from, to, tips = STILL } = form;
    /** By how many characters what is so high up is seen away from its foot. */
    const away = (high: number, tipped: boolean) => {
      const by = liftOf(tilt!, foot, raisedOf(high));
      return [0, 1].map((i) => Math.round((by[i]! + (tipped ? tips[i]! : 0)) / box[i]!));
    };
    const [dx, dy] = away(from, from === to) as [number, number];
    const [mostX, mostY] = away(to, true) as [number, number];
    const lean = [mostX - dx, mostY - dy] as const;
    // Even where it is seen from straight above it is in front of what is lower.
    const key = `${lean[0]},${lean[1]},${Math.round(from * 10)},${Math.round(to * 10)},${form.key}`;
    let all = known.get(flat);
    if (!all) known.set(flat, (all = new Map<string, RaisedSlot>()));
    let slot = all.get(key);
    const owner = limbOf[one]! < 0 ? owners[one]! : -1;
    const mover = owner * PARTS + nth[one]! - (firsts.get(owner) ?? 0);
    if (!slot) {
      const was = owner >= 0 ? before.get(mover) : undefined;
      if (fresh <= 0 && was && sheet.raised.has(was)) [slot, late] = [was, true];
      else {
        let raised;
        try {
          raised = form.make(flat, lean);
        } catch (error) {
          leaveOut(error as Error, form.key);
          continue;
        }
        slot = placeRaised(gl, sheet, raised, flat, raisedOf(from));
        fresh -= slot.cells.length / 2;
        all.set(key, slot);
      }
    }
    if (owner >= 0) now.set(mover, slot);
    drawn[one] = slot;
    list[at] = list[at]! + dx + slot.from[0];
    list[at + 1] = list[at + 1]! + dy + slot.from[1];
    // With how dim they are (movers/crowd.ts `dim`), and what their headlights are like.
    list[at + 2] = slot.x + (list[at + 2]! % 1);
    list[at + 3] = slot.y + (list[at + 3]! % 1);
    list[at + 4] = slot.cols;
    list[at + 5] = slot.rows;
    list[at + 9]! |= Flag.stands;
  }
  return { late, inTurn: (group) => group.sort((a, b) => far[b]! - far[a]!) };
}

/** Who has the character that starts in each of the ground's, plus one, and how far in front that is. */
let whose = new Int32Array(0),
  front = new Int32Array(0);
/** Birds, and whatever else is up in the air, are over all who stand. */
const ALOFT = 1 << 9;

/**
 * Which characters are behind another mover's, as glide.ts `hide` finds it for a map that is seen from
 * straight above: `movers` come front to back, which decides between two that are as high. Of a crowd
 * whoever the others leave little of is not there at all (movers/crowd.ts), at this `time`, s.
 */
export function hideStanding(
  movers: readonly Mover[],
  ones: readonly number[],
  [w, h]: readonly [number, number],
  [wide, tall]: readonly [number, number],
  starts: number[],
  time = 0,
): Uint8Array {
  const [across, down] = [wide + 2, tall + 2];
  if (whose.length < across * down)
    [whose, front] = [new Int32Array(across * down), new Int32Array(across * down)];
  whose.fill(0);
  const [mostX, mostY] = [w - w * SLACK.movers, h - h * SLACK.movers];
  const concealed = new Concealed(movers, starts);
  /** How far in front one of its characters is. */
  const highOf = (one: number, at: number) => {
    const { stamp } = movers[one]!;
    if (stamp.cells[at * 2 + 1] === Role.trail) return -one;
    const high =
      flagsOf(ones[one]!) & CellBit.bird
        ? ALOFT
        : 'highs' in stamp
          ? (stamp as RaisedSlot).highs[at]!
          : 0;
    return (high + 1) * 4096 - one;
  };
  const each = (one: number, visit: (at: number, place: number) => void) => {
    const { stamp, x, y, of } = movers[one]!;
    const [col, row] = [Math.floor(x / w) + 1, Math.floor(y / h) + 1];
    const { cols, rows, cells } = stamp;
    for (let r = Math.max(0, -row); r < Math.min(rows, down - row); r++)
      for (let c = Math.max(0, -col); c < Math.min(cols, across - col); c++) {
        const at = r * cols + c,
          role = cells[at * 2 + 1]!;
        // The margin round a hand would take a piece out of whose it is.
        if (role === Role.clear && of! >= 0) continue;
        // The road lit up by a brake lamp has a character too.
        if (role > Role.clear || (role === Role.clear && cells[at * 2]))
          visit(at, (row + r) * across + col + c);
      }
  };
  movers.forEach(({ stamp }, one) => {
    starts[one] = -1;
    each(one, (at, place) => {
      if (isBlinker(stamp, at)) return;
      const high = highOf(one, at);
      if (whose[place] && front[place]! >= high) return;
      [whose[place], front[place]] = [one + 1, high];
    });
  });
  /** How much of their light those have who are on their way in or out, for their hands and feet. */
  const lights = new Map<number, number>();
  movers.forEach((mover, one) => {
    if (mover.stands) return;
    const { stamp, x, y, whole, mingles } = mover;
    const [intoX, intoY] = [x - Math.floor(x / w) * w, y - Math.floor(y / h) * h];
    let [all, seen] = [0, 0];
    each(one, (at, place) => {
      const high = highOf(one, at),
        blinks = isBlinker(stamp, at);
      const counts = +(stamp.cells[at * 2 + 1] !== Role.trail);
      all += counts;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const near = place + dy * across + dx,
            other = (whose[near] ?? 0) - 1;
          if (other < 0 || other === one || (front[near]! <= high && !blinks)) continue;
          const its = movers[other]!;
          if (mingles && its.mingles) continue;
          const [offX, offY] = [
            dx * w + its.x - Math.floor(its.x / w) * w - intoX,
            dy * h + its.y - Math.floor(its.y / h) * h - intoY,
          ];
          if (Math.abs(offX) >= mostX || Math.abs(offY) >= mostY) continue;
          concealed.add(one, at);
          return;
        }
      seen += counts;
    });
    const column = ones[one]! * STRIDE + 2;
    // Their body is before them, as they are under it.
    const theirs = mover.of! >= 0 ? lights.get(mover.of!) : undefined;
    if (theirs === 0) each(one, (at) => concealed.add(one, at));
    else if (theirs) list[column] = dim(Math.floor(list[column]!), theirs);
    if (mover.of! >= 0) return;
    // Whoever is under something is on their way out already (movers/shown.ts).
    if (!whole || !all || list[column]! % 1) return;
    const light = lightOf(ones[one]!, fits(ones[one]!, 1 - seen / all, false, time), time);
    if (light < 1) lights.set(ones[one]!, light);
    if (!light) each(one, (at) => concealed.add(one, at));
    else list[column] = dim(list[column]!, light);
  });
  told = { movers, ones, box: [w, h], across, down };
  return concealed.bytes;
}

/** What `hideStanding` found last, for the pointer. */
let told:
  | {
      movers: readonly Mover[];
      ones: readonly number[];
      box: readonly [number, number];
      across: number;
      down: number;
    }
  | undefined;

/** Lets the pointer ask who is seen where in the picture on these targets (life/pointed.ts). */
export function tellStanding(targets: object, [offX, offY]: readonly [number, number]) {
  const mine = told;
  if (!mine) return void standingOn.delete(targets);
  const { movers, ones, box, across, down } = mine;
  // Whoever is laid out next takes their places in the lists.
  const theirs = ones.map((one) => owners[one]!);
  standingOn.set(targets, ([x, y]) => {
    // Another map has been drawn since.
    if (told !== mine) return undefined;
    const [px, py] = [x + offX, y + offY];
    const [col, row] = [Math.floor(px / box[0]) + 1, Math.floor(py / box[1]) + 1];
    let [found, most] = [-1, -1];
    for (const r of [row - 1, row])
      for (const c of [col - 1, col]) {
        if (c < 0 || r < 0 || c >= across || r >= down) continue;
        const at = r * across + c,
          one = whose[at]! - 1;
        if (one < 0 || front[at]! <= most) continue;
        const mover = movers[one]!;
        const left = (c - 1) * box[0] + mover.x - Math.floor(mover.x / box[0]) * box[0],
          top = (r - 1) * box[1] + mover.y - Math.floor(mover.y / box[1]) * box[1];
        if (px < left || py < top || px >= left + box[0] || py >= top + box[1]) continue;
        [found, most] = [one, front[at]!];
      }
    if (found < 0 || theirs[found]! < 0) return undefined;
    return { id: theirs[found]!, high: Math.floor(most / 4096) / HIGH };
  });
}
