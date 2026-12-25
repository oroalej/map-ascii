/**
 * People on a map that leans: their legs, their shirt, arms and face, and what they carry, along the
 * line from their feet to the top of their head. Which side of them one sees goes by where they head:
 * whoever walks to the middle of the screen shows their face, whoever walks away the back of their head.
 */
import { FIGURE_HEIGHT_M } from '../../life/people';
import { raisedOf } from '../../tilt';
import { WORN } from '../movers/wear';
import { type FigureName, Role, type Stamp } from '../stamps';
import {
  Board,
  extrude,
  highIn,
  type Lean,
  lifted,
  type Mark,
  type Raised,
  type Reach,
} from './board';

export type Look = {
  name: FigureName | undefined;
  /** Which of the sizes it is drawn in, the closest first, and which of its steps. */
  size: number;
  step: number;
  /** Bits of `WORN`. */
  worn: number;
  /** Which way they head, in eighths of a turn clockwise from the right of the screen. */
  way: number;
  /** How large a character is, m. */
  cell: readonly [wide: number, tall: number];
};

type Arms = 'down' | 'up' | 'one' | 'out';
/** What the steps of `idle` do with their arms (movers/wear.ts `IDLE`); in the others they are down. */
const IDLES: Partial<Record<number, Arms>> = {
  3: 'one',
  4: 'out',
  5: 'up',
  6: 'one',
  7: 'one',
  8: 'one',
  9: 'one',
  10: 'out',
};
/** Those who are drawn from their feet up; anybody else is raised as they are drawn (`raise`). */
const UPRIGHT = new Set<string>(['adult', 'child', 'idle', 'child-idle', 'haul', 'wave', 'wave-one', 'seated', 'umbrella']); // prettier-ignore

/** Of so many characters from their feet to the top of their head, how many are their legs and their head. */
const BUILDS: readonly (readonly [legs: number, head: number])[] = [
  [0, 1],
  [0, 1],
  [0, 1],
  [1, 1],
  [1, 1],
  [2, 1],
  [2, 2],
  [3, 2],
  [3, 2],
];

/** The same line seen head down, as whoever stands at the bottom of the screen is. */
const DOWN: Readonly<Record<string, string>> = {
  '/': '\\',
  '\\': '/',
  '^': 'v',
  _: '"',
  '.': "'",
  ',': "'",
};

/** What people hold up in front of them, in the order of `WORN`. */
const HELD: readonly (readonly [bit: number, mark: Mark])[] = [
  [WORN.phone, [Role.glow, '#']],
  [WORN.candle, [Role.flame, '*']],
  [WORN.cup, [Role.food, 'u']],
  [WORN.cone, [Role.food, 'v']],
  [WORN.stick, [Role.food, '-']],
  [WORN.egg, [Role.food, '0']],
];

/** Draws somebody from their feet up to `lean`, a character for each step of the way. */
class Body {
  /** How many steps there are over their feet, and whether those go up or down the screen, not across. */
  readonly far: number;
  readonly upright: boolean;
  private readonly foot: readonly [number, number];
  private readonly flips: boolean;
  /** The way to the middle of the screen, from where one looks at them. */
  readonly eye: readonly [number, number];

  constructor(
    private readonly board: Board,
    flat: Stamp,
    private readonly lean: Lean,
    private readonly reach: Reach,
    [wide, tall]: Look['cell'],
  ) {
    const [across, down] = [Math.abs(lean[0]), Math.abs(lean[1])];
    // Further aslant than this, one row of them would no longer touch the next.
    this.upright = 1.4 * down >= across;
    this.far = this.upright ? down : across;
    this.flips = lean[1] > 0;
    this.foot = [(flat.cols - 1) >> 1, (flat.rows - 1) >> 1];
    const long = Math.hypot(lean[0] * wide, lean[1] * tall) || 1;
    this.eye = [(-lean[0] * wide) / long, (-lean[1] * tall) / long];
  }

  /** Whether their head is to the right of their feet, where they lie across the screen. */
  get right() {
    return this.lean[0] > 0;
  }

  /** So many steps up from their feet, and so many characters across, to the right or down. */
  put(up: number, across: number, [role, glyph]: Mark, high = up) {
    const [x, y] = this.foot,
      share = up / this.far;
    const [col, row] = this.upright
      ? [x + Math.round(this.lean[0] * share) + across, y + Math.sign(this.lean[1]) * up]
      : [x + Math.sign(this.lean[0]) * up, y + Math.round(this.lean[1] * share) + across];
    const seen = this.upright && this.flips ? (DOWN[glyph] ?? glyph) : glyph;
    this.board.mark(col, row, highIn(this.reach, high / this.far), [role, seen]);
  }

  /** A row of them, its middle over their feet; a blank leaves what is there. */
  row(up: number, marks: readonly (Mark | undefined)[]) {
    marks.forEach((mark, i) => mark && this.put(up, i - (marks.length - 1) / 2, mark));
  }
}

const shirt: Mark = [Role.paint, '#'],
  leg = (glyph: string): Mark => [Role.accent, glyph],
  arm = (glyph: string): Mark => [Role.lit, glyph],
  hair = (glyph: string): Mark => [Role.crown, glyph],
  hand: Mark = [Role.skin, "'"];

type Row = readonly (Mark | undefined)[];

/** Somebody, from their shoes to their hat, `child` or not. */
function draw(body: Body, { name, size, step, worn, way }: Look, child: boolean) {
  const { upright, far, eye, right } = body;
  const count = far + 1,
    [least, head] = BUILDS[Math.min(count, BUILDS.length - 1)]!,
    legs = count < BUILDS.length ? least : Math.round(count * 0.42),
    top = far - head;
  // How much of their face one sees, 1 to -1, and else which side of them it is.
  const [hx, hy] = [Math.cos((way * Math.PI) / 4), Math.sin((way * Math.PI) / 4)];
  const toward = hx * eye[0] + hy * eye[1];
  const front = toward > 0.5,
    back = toward < -0.5,
    side = front || back ? 0 : Math.sign(upright ? hx : hy);
  const arms: Arms =
    name === 'wave'
      ? 'up'
      : name === 'wave-one'
        ? 'one'
        : name === 'haul'
          ? 'out'
          : (name === 'idle' && IDLES[step]) || 'down';
  /** How many characters there are at each side of their middle. */
  const wide = Math.max(0, 2 - size - +child);
  const stride =
    name === 'adult' || name === 'child' || name === 'haul' ? Math.min(step & 3, 2) : 2;

  for (let up = 0; up < legs; up++)
    if (name === 'seated') body.row(up, Array<Mark>(wide ? 3 : 1).fill(leg('=')));
    else if (!upright) body.row(up, [leg(up || stride > 1 ? '=' : stride ? '-' : '~')]);
    else if (!wide) body.row(up, [leg('/\\|'[stride]!)]);
    else
      body.row(up, [
        leg(up || stride ? '|' : '/'),
        undefined,
        leg(up || stride !== 1 ? '|' : '\\'),
      ]);

  for (let up = legs; up <= top; up++) {
    const shoulders = up === top;
    const cloth: Mark =
      (worn & WORN.bands && (top - up) & 1) || (back && worn & WORN.backpack && (!shoulders || top === legs)) // prettier-ignore
        ? [Role.accent, worn & WORN.bands ? '=' : '#']
        : shirt;
    const all = Array<Mark>(upright && wide > 1 ? 3 : 1).fill(cloth);
    let sides: Row = [];
    if (wide && arms !== 'up') {
      if (!upright) sides = wide > 1 || shoulders ? [arm('_'), arm('"')] : [];
      else if (shoulders) sides = arms === 'out' ? [arm('-'), arm('-')] : [arm('/'), arm('\\')];
      else if (wide > 1 && up === top - 1 && arms !== 'out') sides = [hand, hand];
    }
    if (arms === 'one') sides = [sides[0], undefined];
    body.row(up, [sides[0], ...all, sides[1]]);
  }

  // From behind, hair is all there is of their head.
  const face: Mark = back ? hair('@') : front && head > 1 && wide > 1 ? [Role.skin, '"'] : [Role.skin, '@']; // prettier-ignore
  const chin = top + 1;
  const locks: Row =
    upright && wide > 1
      ? [side < 0 ? undefined : hair('('), side > 0 ? undefined : hair(')')]
      : [undefined, undefined];
  body.row(chin, [locks[0], face, locks[1]]);
  const crown: Row = !upright
    ? [hair(right ? ')' : '(')]
    : wide > 1
      ? [hair('.'), hair('-'), hair('.')]
      : [hair('_')];
  if (head > 1) body.row(far, crown);
  if (arms === 'up' || arms === 'one') {
    // Hands in the air are beside their head.
    const out = upright && wide > 1 ? 2 : 1;
    if (arms === 'up') body.put(chin, -out, arm(upright ? '\\' : '-'));
    body.put(chin, out, arm(upright ? '/' : '-'));
  }

  // What they wear and carry. In front of them is to the side they face, or in the middle.
  const before = side * (1 + wide),
    hips = Math.min(legs, top);
  if (worn & WORN.backpack && side) body.put(top, -side * (wide > 1 ? 2 : 1), [Role.accent, '#']);
  if (worn & WORN.hat && size < 3) {
    const brim: Row = upright
      ? wide
        ? [hair('/'), hair('^'), hair('\\')]
        : [hair('^')]
      : Array<Mark>(wide ? 3 : 1).fill(hair('|'));
    body.row(count - +(head > 1), brim);
  }
  if (worn & WORN.bag) body.put(hips, 1 + +(wide > 1), [Role.accent, '&']);
  if (worn & WORN.cane)
    for (let up = 0; up <= hips; up++)
      body.put(up, (side || 1) * (2 + +(wide > 1)), [Role.beak, upright ? '|' : '-']);
  if (worn & WORN.sack)
    body.row(chin, [...Array<undefined>(wide + 3).fill(undefined), [Role.wheel, '&']]);
  if (worn & WORN.basket)
    [Role.trim, Role.beak, Role.trim].forEach((role, i) =>
      body.put(hips, before + i - 1, [role, '(%)'[i]!]),
    );
  if (worn & WORN['chest-tray'])
    [Role.trim, Role.beak, Role.trim].forEach((role, i) =>
      body.put(Math.max(legs, top - 1), (back ? 9 : before) + i - 1, [role, '[%]'[i]!]),
    );
  if (worn & WORN['head-tray'])
    (wide > 1 ? '[%%%]' : '[%]').split('').forEach((glyph, i, { length }) => {
      body.put(count, i - (length >> 1), [glyph === '%' ? Role.beak : Role.trim, glyph]);
    });
  if (worn & WORN['pole-buckets'] && size < 3) {
    const out = wide + 2,
      down = Math.max(0, top - Math.max(1, Math.round(far * 0.3)));
    for (let x = -out; x <= out; x++)
      if (Math.abs(x) > wide) body.put(top, x, [Role.beak, upright ? '-' : '|']);
    for (const x of [-out, out]) {
      for (let up = down + 1; up < top; up++) body.put(up, x, [Role.beak, upright ? '|' : '-']);
      body.put(down, x, [Role.trim, 'O']);
    }
  }
  if (worn & WORN.buckets) for (const x of [-2 - wide, 2 + wide]) body.put(0, x, [Role.trim, 'O']);
  if (!back)
    for (const [bit, mark] of HELD) if (worn & bit) body.put(top, side ? before : 1 + wide, mark);
}

/**
 * Somebody with nothing said about their legs, from how they are drawn from above: their head and
 * shoulders up there, what they hold at their hands' height, and under it a face, a shirt and legs.
 */
function raise(flat: Stamp, { way, cell }: Look, lean: Lean, reach: Reach): Raised {
  const [x, y] = [(flat.cols - 1) / 2, (flat.rows - 1) / 2];
  const [ex, ey] = [-lean[0] * cell[0], -lean[1] * cell[1]];
  const toward =
    (Math.cos((way * Math.PI) / 4) * ex + Math.sin((way * Math.PI) / 4) * ey) / Math.hypot(ex, ey);
  const nearTo = (at: number) =>
    Math.max(Math.abs((at % flat.cols) - x), Math.abs(Math.floor(at / flat.cols) - y));
  const theirs = (role: Role) =>
    role === Role.paint || role === Role.crown || role === Role.lit || role === Role.shade;
  return extrude(flat, lean, reach, {
    top: (at, role) =>
      role === Role.clear ? 0 : nearTo(at) < 0.6 ? 1 : theirs(role) && nearTo(at) < 1.6 ? 0.8 : 0.6,
    side(at, _role, share) {
      if (nearTo(at) >= 0.6) return;
      if (share > 0.8) return toward < -0.5 ? hair('@') : [Role.skin, '@'];
      return share > 0.45 ? shirt : leg('|');
    },
  });
}

/** Whoever is drawn as `flat` from above, standing `reach` m up. */
export function standPerson(flat: Stamp, look: Look, lean: Lean, reach: Reach): Raised {
  const { name, cell } = look;
  const steps = Math.max(Math.abs(lean[0]), Math.abs(lean[1]));
  if (!steps) return lifted(flat, lean, raisedOf(reach[1]));
  if (!name || !UPRIGHT.has(name)) return raise(flat, look, lean, reach);
  // Room for what they carry, and for a hat.
  const [x, y] = [(flat.cols - 1) >> 1, (flat.rows - 1) >> 1],
    room = name === 'umbrella' ? Math.max(x, y) : 5;
  const spans = [x, y].map(
    (at, i) => [at + Math.min(0, lean[i]!) - room, Math.abs(lean[i]!) + 2 * room + 1] as const,
  );
  const board = new Board(spans[0]![0], spans[1]![0], spans[0]![1], spans[1]![1]);
  const child = name === 'child' || name === 'child-idle';
  if (name !== 'umbrella') {
    draw(new Body(board, flat, lean, reach, cell), look, child);
    return board.finish();
  }
  // Their umbrella is over them, and they are as far under it as there is room for.
  const share = raisedOf(FIGURE_HEIGHT_M.adult) / raisedOf(reach[1]);
  const under = [Math.round(lean[0] * share), Math.round(lean[1] * share)] as const;
  if (under[0] || under[1])
    draw(new Body(board, flat, under, [reach[0], reach[1] * 0.8], cell), { ...look, step: 2 }, false); // prettier-ignore
  const high = highIn(reach, 1);
  for (let at = 0; at < flat.cols * flat.rows; at++)
    if (flat.cells[at * 2 + 1]! > Role.clear)
      board.put((at % flat.cols) + lean[0], Math.floor(at / flat.cols) + lean[1], high, flat.cells[at * 2 + 1]!, flat.cells[at * 2]!); // prettier-ignore
  return board.finish();
}
