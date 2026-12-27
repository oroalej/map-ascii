import { expect, it, vi } from 'vitest';
import type { GL } from '../gpu';
import { DIMS, SLACK } from '../shaders/drawings/glide';
import { hide, pack, readyTray, TRAY, type Mover } from './glide';
import {
  artStamp,
  craftStamp,
  isBlinker,
  lamped,
  Role,
  toLetters,
  trailed,
  type Stamp,
} from './stamps';

const box = [7, 12] as const;
const slots = [40, 20] as const;
const block = artStamp([
  ['###', 'ppp'],
  ['###', 'ppp'],
]);
const mover = (x: number, y: number, over: Partial<Mover> = {}): Mover => ({
  stamp: block,
  x,
  y,
  solid: false,
  bare: false,
  open: false,
  stands: false,
  whole: false,
  ...over,
});
/** The px of the characters of each that are to be seen, those in front first. */
const seen = (...movers: Mover[]) => {
  const starts: number[] = [];
  const bytes = hide(movers, box, slots, starts);
  return movers.map(({ stamp: { cols, rows, cells }, x, y }, one) =>
    Array.from({ length: cols * rows }, (_, at) => at)
      .filter((at) => cells[at * 2 + 1]! > Role.clear)
      .filter((at) => starts[one]! < 0 || !bytes[starts[one]! + at])
      .map((at) => [x + (at % cols) * box[0], y + Math.floor(at / cols) * box[1]] as const),
  );
};

it('hides whole characters behind whoever is in front, so that no two print over each other', () => {
  const alone = seen(mover(50, 40))[0]!;
  expect(alone).toHaveLength(6);
  for (let by = -40; by <= 40; by++)
    for (const solid of [false, true]) {
      const [front, back] = seen(mover(50, 40, { solid }), mover(50 + by, 40 + (by >> 2))) as [typeof alone, typeof alone]; // prettier-ignore
      expect(front).toEqual(alone);
      for (const [x, y] of front)
        for (const [u, v] of back) {
          const over = [box[0] - Math.abs(x - u), box[1] - Math.abs(y - v)];
          expect(over.every((px, i) => px > box[i]! * SLACK.movers + 1e-9)).toBe(false);
        }
      if (Math.abs(by) > 28) expect(back).toHaveLength(6);
    }
});

it('hides both lines of what lies under someone who is between them', () => {
  const lies = artStamp(Array(6).fill(['#####', 'ppppp']) as [string, string][]);
  const under = { stamp: lies, bare: true };
  for (let by = 0; by < 24; by++) {
    const [front, back] = seen(mover(52, 40 + by), mover(42, 24, under)) as [
      (readonly [number, number])[],
      (readonly [number, number])[],
    ];
    for (const [x, y] of front)
      for (const [u, v] of back)
        expect(Math.abs(x - u) < box[0] / 2 && Math.abs(y - v) < box[1] / 2, `${by}`).toBe(false);
  }
});

it("has a margin hide only those that are no vehicle's neighbors, and none if it is bare", () => {
  // Right beside it, a character along.
  const beside = 50 + 3 * box[0];
  const left = (front: Partial<Mover>, back: Partial<Mover> = {}) =>
    seen(mover(50, 40, front), mover(beside, 40, back))[1]!.length;
  expect(left({})).toBe(4);
  expect(left({ bare: true })).toBe(6);
  expect(left({ solid: true })).toBe(6);
  // Vehicles stand close together, and each is to be told whole.
  expect(left({ solid: true }, { solid: true })).toBe(6);
  expect(left({}, { solid: true })).toBe(6);
  // Whoever climbs into a boat takes their own characters of it, and no more.
  expect(left({}, { open: true })).toBe(6);
  // What is parked is on the ground, whoever is over it.
  expect(left({}, { stands: true })).toBe(6);
});

it('has whoever stands beside a car over its blinkers, which are over any ripple', () => {
  const stamp = lamped(block, 0, box[1] / box[0], { left: true, right: true, ends: 2 });
  toLetters(stamp.cells);
  const lit = Array.from({ length: stamp.cols * stamp.rows }, (_, at) => at).filter((at) => isBlinker(stamp, at)); // prettier-ignore
  expect(lit).toHaveLength(4);
  const car = mover(140, 120, { stamp, solid: true });
  // Its own margin is all round each of them.
  const [x, y] = [car.x + ((lit[0]! % stamp.cols) - 1) * box[0] + 2, car.y + (Math.floor(lit[0]! / stamp.cols) - 1) * box[1] - 3]; // prettier-ignore
  const left = (...movers: Mover[]) => seen(car, ...movers).map(({ length }) => length);
  expect(left(mover(x - box[0], y, { stamp: artStamp([['#@#', 'ppp']]), whole: true }))).toEqual([
    6 + 3,
    3,
  ]);
  expect(left(mover(x, y, { stamp: artStamp([['~', 'p']]) }))).toEqual([6 + 4, 0]);
});

it('has the blinker of a vehicle give way to whoever is beside it, never the other way round', () => {
  const stamp = artStamp([
    ['###', 'ppp'],
    ['  *', '  p'],
  ]);
  const cells = stamp.cells.slice();
  const blinker = cells.findIndex((glyph, i) => !(i & 1) && glyph === 42 && !!cells[i + 1]);
  cells[blinker + 1] = Role.signal;
  toLetters(cells);
  const blinks = (y: number) =>
    seen(mover(50, 40, { stamp: { ...stamp, cells }, solid: true }), mover(50, y, { solid: true })).map(({ length }) => length); // prettier-ignore
  // Its blinker is where the other one is, or just clear of it.
  expect(blinks(40 + box[1])).toEqual([3, 6]);
  expect(blinks(40 + 2 * box[1])).toEqual([4, 6]);
  // The ones a turning vehicle really has are told apart from the rest of it.
  const lit = lamped(stamp, 0, box[1] / box[0], { left: true, right: true });
  toLetters(lit.cells);
  const count = lit.cells.length / 2;
  expect(Array.from({ length: count }, (_, at) => isBlinker(lit, at)).filter(Boolean)).toHaveLength(4); // prettier-ignore
});

it('has smoke hide as many characters as it has, however a train lies under it', () => {
  const roof = { stamp: artStamp(Array(5).fill(['#########', 'ppppppppp'])), solid: true };
  const puff = { stamp: artStamp([['(~)', 'plp']]), bare: true, airy: true };
  for (let by = 0; by < 24; by++)
    expect(seen(mover(60, 50 + (by >> 1), puff), mover(38 + by, 30, roof))[1]).toHaveLength(45 - 3);
});

it('has birds of a flock pass each other whole, but nobody else', () => {
  const mark = (role: string, over: Partial<Mover> = {}) => mover(50, 40, { stamp: artStamp([['^', role]]), bare: true, ...over }); // prettier-ignore
  const left = (front: Mover, back: Mover) => seen(front, back)[1]!.length;
  expect(left(mark('G'), mark('G'))).toBe(1);
  // A rope, a drop, whoever is on foot under them, and a bird with a margin of its own.
  expect(left(mark('p'), mark('p'))).toBe(0);
  expect(left(mark('p'), mark('G'))).toBe(0);
  expect(left(mark('G'), mark('p'))).toBe(0);
  expect(left(mark('G', { bare: false }), mark('G'))).toBe(0);
  expect(left(mark('G'), mover(50, 40))).toBeLessThan(6);
});

it('has the leaves of a whirl pass each other whole, but not whoever goes by over them', () => {
  const leaf = (over: Partial<Mover> = {}) => mover(50, 40, { stamp: artStamp([['%', 'p']]), bare: true, mingles: true, ...over }); // prettier-ignore
  expect(seen(leaf(), leaf())[1]).toHaveLength(1);
  expect(seen(leaf(), leaf({ mingles: false }))[1]).toHaveLength(0);
  expect(seen(mover(50, 40), leaf({ x: 57, y: 52 }))[1]).toHaveLength(0);
});

it('takes those at the edge of the screen', () => {
  for (const [x, y] of [
    [-20, -30],
    [-60, 0],
    [40 * 7 - 3, 20 * 12 - 3],
    [400, 400],
  ] as const)
    // prettier-ignore
    expect(seen(mover(x, y), mover(x, y)).map(({ length }) => length)[0]).toBe(6);
});

/** What is left of the ground's characters by the shader (shaders/drawings/glide.ts), told once more. */
const dimmed = (x: number, y: number) => {
  const { cols, rows, cells } = block;
  const slack = box.map((size) => Math.floor(size * SLACK.ground));
  const role = (col: number, row: number) =>
    col < 0 || row < 0 || col >= cols || row >= rows ? 0 : cells[(row * cols + col) * 2 + 1]!;
  const all = new Map<string, number>();
  for (let row = Math.floor(y / box[1]); row * box[1] < y + rows * box[1]; row++)
    for (let col = Math.floor(x / box[0]); col * box[0] < x + cols * box[0]; col++) {
      const from = [col * box[0] - x, row * box[1] - y] as const;
      const cell = from.map((at, i) => Math.floor(at / box[i]!));
      const into = from.map((at, i) => at - cell[i]! * box[i]!);
      let [theirs, covered] = [false, 0];
      for (let i = 0; i < 4; i++) {
        const next = [i & 1, i >> 1];
        const share = next.map((n, axis) => (n ? into[axis]! : box[axis]! - into[axis]!));
        const has = role(cell[0]! + next[0]!, cell[1]! + next[1]!);
        if (has > Role.clear && share.every((px, axis) => px > slack[axis]!)) theirs = true;
        if (has >= Role.clear) covered += (share[0]! * share[1]!) / (box[0] * box[1]);
      }
      const left = theirs ? 0 : (DIMS.to - covered) / (DIMS.to - DIMS.from);
      all.set(`${col} ${row}`, Math.min(1, Math.max(0, left)));
    }
  return all;
};
const cleared = (x: number, y: number) =>
  new Set([...dimmed(x, y)].flatMap(([at, left]) => (left ? [] : [at])));

it("clears the ground under all of its characters, wherever between the ground's it is", () => {
  for (let x = 30; x < 30 + box[0]; x++)
    for (let y = 30; y < 30 + box[1]; y++) {
      const gone = cleared(x, y);
      const slack = box.map((size) => Math.floor(size * SLACK.ground)) as [number, number];
      for (const [u, v] of seen(mover(x, y))[0]!)
        for (let px = slack[0]; px < box[0] - slack[0]; px++)
          for (let py = slack[1]; py < box[1] - slack[1]; py++)
            expect(gone.has(`${Math.floor((u + px) / box[0])} ${Math.floor((v + py) / box[1])}`)).toBe(true); // prettier-ignore
      // As much as when it is right on them, but for the corners: its three by two, and one all
      // round, with those it covers in part dimmed.
      const lost = [...dimmed(x, y).values()].reduce((sum, left) => sum + 1 - left, 0);
      expect(Math.abs(lost - 5 * 4)).toBeLessThan(1.1);
    }
  expect(cleared(28, 36).size).toBe(5 * 4);
});

it('dims the ground beside it bit by bit as it comes, never at once', () => {
  let before = dimmed(30, 30);
  for (let px = 1; px <= 3 * box[0]; px++) {
    const after = dimmed(30 + px, 30 + (px >> 1));
    for (const at of new Set([...before.keys(), ...after.keys()])) {
      const change = Math.abs((after.get(at) ?? 1) - (before.get(at) ?? 1));
      // A px further is a seventh of a character's width, and at most a twelfth of its height.
      expect(change).toBeLessThanOrEqual((1 / box[0] + 1 / box[1]) / (DIMS.to - DIMS.from) + 1e-9);
    }
    before = after;
  }
});

it('gives everybody a place of their own on the tray, which grows with them', () => {
  const places: [number, number][] = [];
  const many = Array.from({ length: 500 }, () => block);
  const rows = pack(many, places);
  expect(rows).toBe(Math.ceil(500 / Math.floor(TRAY / block.cols)) * block.rows);
  expect(new Set(places.map(String)).size).toBe(500);
  const made = vi.fn();
  const gl = new Proxy({}, { get: (_, name) => (/^[A-Z]/.test(String(name)) ? name : name === 'texImage2D' ? made : () => ({})) }) as unknown as GL; // prettier-ignore
  const tray = readyTray(gl, undefined, 10, new Uint8Array(0));
  expect(made).toHaveBeenCalledTimes(2);
  expect(readyTray(gl, tray, tray.rows, new Uint8Array(TRAY))).toBe(tray);
  expect(made).toHaveBeenCalledTimes(2);
  readyTray(gl, tray, tray.rows + 1, new Uint8Array((tray.hiddenRows + 1) * TRAY));
  expect(made).toHaveBeenCalledTimes(4);
});

it('never has the trail of a car hide the one behind it, nor two trails print over each other', () => {
  const car = trailed(craftStamp('car', 0, 0, [6, 10]), 0, 10 / 6);
  const own = (stamp: Stamp) => {
    const at = stamp.cells.findIndex((role, i) => i % 2 === 1 && role > Role.clear && role !== Role.trail); // prettier-ignore
    return ((at - 1) / 2) % stamp.cols;
  };
  const drives = { stamp: car, solid: true, whole: true };
  for (let by = 0; by <= 40; by++) {
    const cars = seen(mover(120, 60, drives), mover(120 - by, 60, drives));
    for (const [i, shown] of cars.entries()) {
      const at = 120 - i * by + own(car) * box[0];
      // Its own character is there, unless the two cars themselves are on each other.
      if (!i || by >= box[0]) expect(shown.some(([x]) => x === at), `${by}`).toBe(true); // prettier-ignore
    }
    for (const [x] of cars[0]!)
      for (const [u] of cars[1]!) expect(Math.abs(x - u)).toBeGreaterThan(box[0] * 0.5);
  }
  // On an empty street all of it is to be seen.
  expect(seen(mover(120, 60, drives))[0]).toHaveLength(3);
});
