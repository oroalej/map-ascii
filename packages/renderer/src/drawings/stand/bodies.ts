/**
 * What is drawn by hand and has a body of its own, stood up: motorcycles and tricycles with their
 * riders, a vendor's cart, and animals on their four legs.
 */
import { letter } from '../../shaders/drawings';
import { type FigureName, Role, type Stamp } from '../stamps';
import { extrude, type Lean, postOf, type Raised, type Reach, type Solid } from './board';

type Setting = {
  flat: Stamp;
  /** Which way it heads, 1 long, in characters. */
  heading: readonly [number, number];
  /** Whether its front is to be seen, from the middle of the screen: 1, or its back, -1. */
  toward: number;
  /** What draws a leg or a post (`postOf`). */
  post: string;
};

/** How far a character of it is from its middle, along the way it heads and across, in characters. */
const placeIn = ({ flat, heading: [hx, hy] }: Setting, at: number) => {
  const x = (at % flat.cols) - (flat.cols - 1) / 2,
    y = Math.floor(at / flat.cols) - (flat.rows - 1) / 2;
  return [x * hx + y * hy, y * hx - x * hy] as const;
};

/** Whether there is a head (`Role.crown`) at a place, or right beside it. */
const beside = ({ cells, cols, rows }: Stamp, at: number, role: Role) => {
  const [col, row] = [at % cols, Math.floor(at / cols)];
  for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++)
    for (let c = Math.max(0, col - 1); c <= Math.min(cols - 1, col + 1); c++)
      if (cells[(r * cols + c) * 2 + 1] === role) return true;
  return false;
};

const HEAD = letter('@'),
  SHOULDER = letter('8');
/**
 * Whether it is the head or a shoulder of whoever rides. They are seen from above, as all people are
 * (people.ts): their shoulders stay beside their head.
 */
const isRider = ({ cells }: Stamp, at: number, role: Role) =>
  cells[at * 2] === HEAD ||
  (cells[at * 2] === SHOULDER && (role === Role.accent || role === Role.under));

/** Two wheels, and whoever sits between them. */
const cycle = (setting: Setting): Solid => ({
  top(at, role) {
    if (role === Role.clear) return 0;
    if (role === Role.crown || isRider(setting.flat, at, role)) return 1;
    if (role === Role.wheel) return 0.4;
    if (role === Role.signal || role === Role.tail || role === Role.brake) return 0.45;
    return beside(setting.flat, at, Role.crown) ? 0.75 : 0.55;
  },
  side(at, role, share) {
    if (role === Role.wheel) return [Role.wheel, 'O'];
    if (role === Role.crown || setting.flat.cells[at * 2] === HEAD)
      return share > 0.45 ? [Role.shade, '#'] : [Role.paint, '='];
    if (role === Role.paint || role === Role.trim)
      return share > 0.2 ? [Role.paint, '='] : undefined;
    return undefined;
  },
});

/** The same with a sidecar under a roof: windows all round, and painted sides. */
const tricycle = (setting: Setting): Solid => {
  const own = cycle(setting);
  const car = (at: number, role: Role) =>
    (role === Role.accent ||
      role === Role.lit ||
      role === Role.shade ||
      role === Role.roof ||
      role === Role.glass ||
      role === Role.skin) &&
    !isRider(setting.flat, at, role) &&
    !beside(setting.flat, at, Role.crown);
  return {
    top: (at, role) => (car(at, role) ? 0.95 : own.top(at, role)),
    side(at, role, share) {
      if (!car(at, role)) return own.side(at, role, share);
      if (share > 0.82) return [Role.accent, '='];
      const post = (at + Math.floor(at / setting.flat.cols)) % 4 === 0;
      if (share > 0.5) return post ? [Role.lit, setting.post] : [Role.glass, '#'];
      if (share > 0.32) return [Role.accent, '='];
      return share > 0.12 ? [Role.paint, '#'] : [Role.wheel, 'o'];
    },
  };
};

/** A box on wheels, with what it sells painted round it. */
const box = (): Solid => ({
  top: (_, role) =>
    role === Role.clear ? 0 : role === Role.wheel ? 0.3 : role === Role.trim ? 0.8 : 1,
  side: (_, role, share) =>
    role === Role.wheel || share < 0.22
      ? [Role.wheel, role === Role.wheel ? 'O' : ':']
      : role === Role.trim
        ? undefined
        : share > 0.75
          ? [Role.lit, '=']
          : share > 0.5
            ? [Role.accent, '#']
            : [Role.paint, '#'],
});

/** A cloth on a pole. */
const parasol = ({ flat, post }: Setting): Solid => ({
  top: (_, role) => (role === Role.clear ? 0 : 1),
  side: (at) =>
    at === (flat.rows >> 1) * flat.cols + (flat.cols >> 1) ? [Role.pale, post] : undefined,
});

/** Of a stall's height, how high its table is, and how much of its awning hangs down. */
const TABLE = 0.36,
  HEM = 0.12;
const OPENS = letter('{');
/**
 * An awning on four posts, and before it and on under it the table with what it sells, so that one
 * looks in below the awning, at the goods and at whoever stands there.
 */
const stall = ({ flat: { cols, rows, cells }, post }: Setting): Solid => {
  // Where it is in its drawing, and its table there: the first of those rows opens with a brace.
  let [left, right, front] = [cols, 0, rows];
  for (let at = 0; at < cols * rows; at++) {
    if (cells[at * 2 + 1]! <= Role.clear) continue;
    const [col, row] = [at % cols, Math.floor(at / cols)];
    [left, right] = [Math.min(left, col), Math.max(right, col)];
    if (cells[at * 2] === OPENS) front = Math.min(front, row);
  }
  return {
    top: (at, role) => (role === Role.clear ? 0 : at >= front * cols ? TABLE : 1),
    side(at, role, share) {
      const [col, row] = [at % cols, Math.floor(at / cols)];
      const ends = col === left || col === right;
      if (row >= front) return share > TABLE / 2 ? [Role.trim, '='] : ends ? [Role.trim, post] : undefined; // prettier-ignore
      if (share > 1 - HEM) return [role === Role.accent ? Role.accent : Role.shade, 'v'];
      if (ends && row === front - 1) return [Role.trim, post];
      if (ends || share > TABLE || row < front - 1) return undefined;
      // The table goes on under it a little, with more of the same.
      const sold = front < rows ? cells[(front * cols + col) * 2 + 1]! : Role.crown;
      return share > TABLE / 2 ? [sold, col % 2 ? 'o' : '%'] : [Role.trim, '='];
    },
  };
};

/** How much of an animal's height is its legs, and which of its parts are its body. */
const LEGS = 0.45;
const animal = (setting: Setting): Solid => {
  const { flat, toward, post } = setting;
  const body = (role: Role) =>
    role === Role.paint || role === Role.crown || role === Role.lit || role === Role.shade;
  // From its rump to its nose.
  let [least, most] = [Infinity, -Infinity];
  for (let at = 0; at < flat.cols * flat.rows; at++)
    if (body(flat.cells[at * 2 + 1]!)) {
      const [along] = placeIn(setting, at);
      [least, most] = [Math.min(least, along), Math.max(most, along)];
    }
  const alongOf = (at: number) => (placeIn(setting, at)[0] - least) / Math.max(1, most - least);
  return {
    // Its feet are on the ground, where they are seen from above too.
    top(at, role) {
      if (role === Role.pale || role === Role.eyes) return 1;
      if (!body(role)) return role === Role.under ? 0.85 : 0;
      const along = alongOf(at);
      return along < 0.06 ? 0.7 : 0.92;
    },
    side(at, role, share) {
      if (!body(role)) return undefined;
      const along = alongOf(at);
      if (along > 0.86) {
        // Its head, which is all it has in front of its forelegs.
        if (share < 0.5) return undefined;
        return toward > 0.3 && share > 0.72 ? [Role.eyes, '"'] : [Role.accent, 'u'];
      }
      if (share > LEGS) return [share > 0.7 ? role : Role.shade, '#'];
      const leg = (along > 0.12 && along < 0.3) || (along > 0.62 && along < 0.8);
      return leg ? [Role.faint, post] : undefined;
    },
  };
};

const SOLIDS: Partial<Record<FigureName, (setting: Setting) => Solid>> = {
  motorcycle: cycle,
  bicycle: cycle,
  tricycle,
  pedicab: tricycle,
  'hand-tractor': box,
  'box-cart': box,
  'fry-cart': box,
  'flatbed-cart': box,
  cart: stall,
  parasol,
  dog: animal,
  'dog-sit': animal,
  cat: animal,
  'cat-sit': animal,
  'cat-groom': animal,
  carabao: animal,
  rooster: animal,
  'rooster-pecks': animal,
  'rooster-crows': animal,
  hen: animal,
  'hen-pecks': animal,
};

export const hasBody = (name: string) => name in SOLIDS;

/** Stands one of those up, `angle` radians clockwise from facing right. */
export function standBody(
  flat: Stamp,
  name: string,
  angle: number,
  [wide, tall]: readonly [number, number],
  lean: Lean,
  reach: Reach,
): Raised {
  const [ex, ey] = [-lean[0] * wide, -lean[1] * tall];
  const [x, y] = [Math.cos(angle) / wide, Math.sin(angle) / tall],
    far = Math.hypot(x, y);
  const toward = (Math.cos(angle) * ex + Math.sin(angle) * ey) / (Math.hypot(ex, ey) || 1);
  return extrude(
    flat,
    lean,
    reach,
    SOLIDS[name as FigureName]!({ flat, heading: [x / far, y / far], toward, post: postOf(lean) }),
  );
}
