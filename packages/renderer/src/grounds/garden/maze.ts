/**
 * How a maze of hedges goes (`Garden.maze`): which of its cells open onto which, by its garden's name
 * alone, so nothing of it has to be stored and it is the same for everybody. There is one way from
 * anywhere to anywhere else in it. Its middle is a clearing of nine cells, and what opens onto that is
 * as far from the way in as anything.
 */
import { hashString, random } from '../../life/random';
import type { Spot } from '../../fields/land';

export const MAZE = {
  /** How thick a hedge is, and how high, m. */
  thick: 1.4,
  high: 2.2,
} as const;

/** One of its cells, counted row by row. */
export type Cell = number;
/** Along its columns and to the right of that, m from its middle. */
export type Wall = readonly [from: Spot, to: Spot];

export class Maze {
  /** Which cells open onto a cell. */
  private readonly onto: readonly Set<Cell>[];
  /** Where one comes in, and the cell in the middle of the clearing. */
  readonly door: Cell;
  readonly middle: Cell;

  constructor(
    id: string,
    readonly columns: number,
    readonly rows: number,
    /** From the middle of one hedge to that of the next, m. */
    readonly pitch: number,
  ) {
    const dice = random(hashString(id));
    const { onto, beside } = { onto: Array.from({ length: columns * rows }, () => new Set<Cell>()), beside: (cell: Cell) => this.around(cell) }; // prettier-ignore
    this.onto = onto;
    const join = (a: Cell, b: Cell) => {
      onto[a]!.add(b);
      onto[b]!.add(a);
    };
    this.door = this.cell(columns - 1, rows >> 1);
    this.middle = this.cell(columns >> 1, rows >> 1);
    const clearing = new Set([this.middle]);
    for (const y of [-1, 0, 1])
      for (const x of [-1, 0, 1]) clearing.add(this.cell((columns >> 1) + x, (rows >> 1) + y));
    for (const cell of clearing) for (const next of beside(cell)) if (clearing.has(next)) join(cell, next); // prettier-ignore
    const seen = new Set([...clearing, this.door]);
    const trail = [this.door];
    while (trail.length) {
      const cell = trail.at(-1)!;
      const open = beside(cell).filter((next) => !seen.has(next));
      const next = open[Math.floor(dice() * open.length)];
      if (next === undefined) trail.pop();
      else {
        join(cell, next);
        seen.add(next);
        trail.push(next);
      }
    }
    const from = this.steps(this.door);
    const gaps = [...clearing].flatMap((cell) => beside(cell).filter((next) => !clearing.has(next)).map((next) => [cell, next] as const)); // prettier-ignore
    const [inside, outside] = gaps.reduce((best, gap) => (from[gap[1]]! > from[best[1]]! ? gap : best)); // prettier-ignore
    join(inside, outside);
  }

  private cell(column: number, row: number): Cell {
    return row * this.columns + column;
  }
  private around(cell: Cell): Cell[] {
    const { columns, rows } = this;
    const [column, row] = [cell % columns, Math.floor(cell / columns)];
    return [
      ...(column > 0 ? [cell - 1] : []),
      ...(column < columns - 1 ? [cell + 1] : []),
      ...(row > 0 ? [cell - columns] : []),
      ...(row < rows - 1 ? [cell + columns] : []),
    ];
  }
  opens(cell: Cell): ReadonlySet<Cell> {
    return this.onto[cell]!;
  }
  /** How many cells every one is from here. */
  private steps(from: Cell): number[] {
    const far = Array.from({ length: this.onto.length }, () => Infinity);
    far[from] = 0;
    for (const queue = [from]; queue.length;) {
      const cell = queue.shift()!;
      for (const next of this.onto[cell]!)
        if (far[next] === Infinity) {
          far[next] = far[cell]! + 1;
          queue.push(next);
        }
    }
    return far;
  }
  /** The shortest way from a cell to another, with both. */
  way(from: Cell, to: Cell): Cell[] {
    const far = this.steps(to);
    const cells = [from];
    while (cells.at(-1) !== to) {
      const next = [...this.onto[cells.at(-1)!]!].find((one) => far[one]! < far[cells.at(-1)!]!);
      if (next === undefined) break;
      cells.push(next);
    }
    return cells;
  }

  /** The middle of a cell. */
  spot(cell: Cell): Spot {
    const { columns, rows, pitch } = this;
    return [
      ((cell % columns) + 0.5 - columns / 2) * pitch,
      (Math.floor(cell / columns) + 0.5 - rows / 2) * pitch,
    ];
  }
  /** Half as long and as wide as it is, m, to the middle of its outermost hedges. */
  get half(): Spot {
    return [(this.columns * this.pitch) / 2, (this.rows * this.pitch) / 2];
  }

  /** Its hedges, each as long as it goes straight on. */
  walls(): Wall[] {
    const { columns, rows, onto, half, pitch } = this;
    const at = (column: number, row: number): Spot => [column * pitch - half[0], row * pitch - half[1]]; // prettier-ignore
    const walls: Wall[] = [];
    // Along each line between two rows, and then between two columns: runs without a gap.
    const runs = (many: number, stands: (i: number) => boolean, put: (from: number, to: number) => void) => {
      for (let i = 0, from = -1; i <= many; i++) {
        const wall = i < many && stands(i);
        if (wall && from < 0) from = i;
        if (!wall && from >= 0) {
          put(from, i);
          from = -1;
        }
      }
    }; // prettier-ignore
    for (let row = 0; row <= rows; row++)
      runs(
        columns,
        (i) => row === 0 || row === rows || !onto[this.cell(i, row - 1)]!.has(this.cell(i, row)),
        (from, to) => walls.push([at(from, row), at(to, row)]),
      );
    const doorway = Math.floor(this.door / columns);
    for (let column = 0; column <= columns; column++)
      runs(
        rows,
        (i) =>
          column === 0 ||
          (column === columns
            ? i !== doorway
            : !onto[this.cell(column - 1, i)]!.has(this.cell(column, i))),
        (from, to) => walls.push([at(column, from), at(column, to)]),
      );
    return walls;
  }
}

/** Where somebody goes who doesn't know the way, and at which of those cells they turn back. */
export type Search = { cells: Cell[]; turns: number[] };
const WRONG = {
  /** How likely they take a wrong turn where there is one, how often at most, and how far it may lead at most, cells. */
  chance: 0.5,
  most: 4,
  far: 9,
} as const;

/** No search is longer than this, cells. */
export const longest = (maze: Maze) =>
  maze.way(maze.door, maze.middle).length + 2 * WRONG.most * WRONG.far;

/** From the way in to the clearing, with wrong turns to dead ends on the way. */
export function search(maze: Maze, dice: () => number): Search {
  const right = maze.way(maze.door, maze.middle);
  const known = new Set(right);
  const cells: Cell[] = [];
  const turns: number[] = [];
  for (const cell of right) {
    cells.push(cell);
    const wrong = [...maze.opens(cell)].filter((next) => !known.has(next));
    // In the clearing everybody sees where the middle is.
    const last = cells.length > 1 && maze.opens(maze.middle).has(cell);
    if (!wrong.length || last || turns.length >= WRONG.most || dice() >= WRONG.chance) continue;
    const trail = [cell, wrong[Math.floor(dice() * wrong.length)]!];
    let ends = false;
    while (!ends && trail.length <= WRONG.far) {
      const before = trail.at(-2)!;
      const on = [...maze.opens(trail.at(-1)!)].filter((next) => next !== before);
      ends = !on.length;
      if (!ends) trail.push(on[Math.floor(dice() * on.length)]!);
    }
    // One that goes on for longer they leave alone.
    if (!ends) continue;
    cells.push(...trail.slice(1));
    turns.push(cells.length - 1);
    cells.push(...trail.slice(0, -1).reverse());
  }
  return { cells, turns };
}
