/**
 * A name in large letters over the map, each made of many characters: petals that the wind lets
 * settle, lights that come on, or ink that a pen leaves. It can turn into another name, out of the
 * same pieces.
 */
import type { Act } from '../act';
import { bloomingTree, CROWN, PETALS } from '../blossoms';
import { fitted } from '../fit';
import { wordOf, type Piece, type Word } from '../font';
import { drawQuill } from '../quill';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../stage';

type Look = {
  /** From the top of a letter to its foot, and the side that no light falls on. */
  top: Ink;
  foot: Ink;
  shade: Ink;
};
const LOOKS: Readonly<Record<'petals' | 'light' | 'ink' | 'old', Look>> = {
  petals: { top: 0xffe05a, foot: 0xfbb024, shade: 0x4a340a },
  light: { top: 0xfff4c9, foot: 0xffb443, shade: 0x4a2f0e },
  ink: { top: 0xfbf3dc, foot: 0xd9c08c, shade: 0x4a4030 },
  // The name that goes, before it takes the color of the one that comes.
  old: { top: 0xd9e2f2, foot: 0x8798b8, shade: 0x2c3448 },
};
/** What a letter is filled with, and what a piece of it looks like on its way. */
const DENSE = '##@#8#%#';
const BLOSSOM = '@8&@%8&@';
const TUMBLES = '*o*%\'*"o';

/** A word of petals: seconds it takes to form, how long it stays, and until the next one forms. */
const FORMS = 6.4;
const STAYS = 20;
const AGAIN = 24;
/** Seconds between two gusts, and how many of the petals one lifts for a moment. */
const GUST = 5;
const LIFTED = 0.07;
/** Seconds the pieces of a name leave one after another, and are under way to the next name. */
const LEAVES = 2.4;
const TRAVELS = 2.2;
/** When a name is to turn into the next one, if nothing is said. */
const HOLDS = 8;

/** A word on the map: its top left character. */
type Placed = { word: Word; left: number; top: number };

/** The letters that stand, all their characters with the ground kept dark round them. */
class Standing {
  private readonly cells: { col: number; row: number; glyph: string; color: Ink; shade: Ink }[] =
    [];
  constructor(private readonly stage: Stage) {}
  add(at: Placed, { col, row }: Piece, glyph: string, color: Ink, shade: Ink) {
    this.cells.push({ col: at.left + col, row: at.top + row, glyph, color, shade });
  }
  draw() {
    const { stage, cells } = this;
    for (const { col, row } of cells)
      for (let down = -1; down <= 1; down++)
        for (let side = -4; side <= 4; side++) stage.clear(col + side, row + down, On.lit);
    // Their side below and to the right makes them solid.
    for (const { col, row, shade } of cells) {
      stage.set(col + 1, row, '%', shade, On.lit);
      stage.set(col, row + 1, '%', shade, On.lit);
      stage.set(col + 1, row + 1, '%', shade, On.lit);
    }
    for (const { col, row, glyph, color } of cells) stage.set(col, row, glyph, color, On.lit);
  }
}

/** The color of a piece of a letter at rest, with a gleam that goes over the word now and then. */
function faceOf({ top, foot }: Look, { word }: Placed, piece: Piece, time: number): Ink {
  const line = word.scale * 7;
  const color = mix(top, foot, clamp((piece.row % (line + word.scale + 1)) / line));
  const gleam = ((time * 20) % (word.cols + 90)) - piece.col - piece.row;
  const shine = clamp(1 - Math.abs(gleam - 4) / 5);
  return mix(piece.dark && !piece.bright ? dimmed(color, 0.18) : color, 0xffffff, 0.6 * shine);
}

/** Where a petal is at a share of its way: it sways from side to side, less and less. */
function drift(
  from: readonly [number, number],
  to: readonly [number, number],
  share: number,
  own: number,
) {
  const settle = 1 - (1 - share) ** 1.7;
  const sway = (1 - share) * Math.sin(share * 9 + own * 20);
  return [
    from[0] + (to[0] - from[0]) * settle + sway * 4,
    from[1] + (to[1] - from[1]) * settle - Math.sin(Math.PI * share) * 3 + sway * 1.2,
  ] as const;
}

export const letters: Act<'letters'> = (
  stage,
  { at, text, into, holds = HOLDS, tall, of, trees = [] },
  time,
  seed,
) => {
  const [x, y] = stage.spot(at);
  const place = (what: string): Placed => {
    const word = wordOf(what, tall / stage.tall, stage.cols - 1);
    const [left, top] = fitted(stage, x, y, word.cols, word.rows);
    return { word, left, top };
  };
  const roots = trees.map((tree) => stage.spot(tree));
  roots.forEach(([tx, ty], n) => bloomingTree(stage, tx, ty, seed * 64 + n));

  const first = place(text);
  const next = into === undefined ? undefined : place(into);
  const reach = Math.max(first.word.cols, next?.word.cols ?? 0) * stage.wide;
  if (!roots.length && !stage.sees(x, y, reach)) return;
  const standing = new Standing(stage);
  /** What is on its way goes over the letters: a column, a row, a character and its color. */
  const flying: [number, number, string, Ink][] = [];
  const glyphs = of === 'petals' ? BLOSSOM : DENSE;
  const glyphOf = (n: number) => glyphs[Math.floor(stage.dice(n, 21) * glyphs.length)]!;
  const petal = (n: number) => PETALS[Math.floor(stage.dice(n, 22) * PETALS.length)]!;
  const look = LOOKS[next ? 'old' : of];

  /** A piece at rest: a petal is lifted by a gust now and then, and comes down again. */
  const rest = (word: Placed, style: Look, n: number) => {
    const piece = word.word.pieces[n]!;
    const face = faceOf(style, word, piece, time);
    if (of === 'petals') {
      const gust = Math.floor(time / GUST);
      const since = time / GUST - gust - 0.35 * (piece.col / word.word.cols);
      if (since > 0 && since < 0.4 && stage.dice(n, 700 + (gust & 255)) < LIFTED) {
        const share = Math.sin((since / 0.4) * Math.PI);
        const at = [word.left + piece.col + share * 5, word.top + piece.row - share * 2.4] as const;
        flying.push([at[0], at[1], TUMBLES[stage.beat(7, stage.dice(n, 23)) & 7]!, petal(n)]);
        return;
      }
    }
    const color = of === 'petals' ? mix(face, petal(n), 0.45) : face;
    standing.add(word, piece, glyphOf(n), color, style.shade);
  };

  /** The petals of one word, `now` s after it began to form; the wind takes them at the end. */
  const petals = (now: number, turn: number) => {
    const { word, left, top } = first;
    word.pieces.forEach((piece, n) => {
      const own = stage.dice(n, 24 + turn);
      const lands = 1.4 + (FORMS - 1.4) * (0.55 * (piece.letter / word.letters) + 0.45 * own);
      const takes = 2.2 + 1.6 * stage.dice(n, 25);
      const share = (now - lands) / takes + 1;
      if (share < 0) return;
      const home = [left + piece.col, top + piece.row] as const;
      const glyph = TUMBLES[stage.beat(7, own) & 7]!;
      if (share < 1) {
        const root = roots[Math.floor(stage.dice(n, 26) * roots.length)];
        const [across, down] = [stage.dice(n, 27) - 0.5, stage.dice(n, 28) - 0.5];
        const from = root
          ? ([root[0] / stage.wide + across * CROWN * 1.6, root[1] / stage.tall + down * CROWN * 0.9] as const) // prettier-ignore
          : ([home[0] - 30 - 40 * own, home[1] - 12 + down * 20] as const);
        const [col, row] = drift(from, home, share, own);
        flying.push([col, row, glyph, petal(n)]);
        return;
      }
      const leaves = STAYS + 2.4 * (0.7 * (piece.col / word.cols) + 0.3 * own);
      const gone = next ? 0 : now - leaves;
      if (gone <= 0) return rest(first, look, n);
      // Off with the wind, faster and faster, and further down.
      const far = gone * 9 + gone * gone * 9;
      if (gone < 2.6)
        flying.push([home[0] + far, home[1] - Math.sin(gone * 3 + own * 6) * 1.6 + gone * 2.5 * (own - 0.3), glyph, dimmed(petal(n), clamp(gone / 2.6) * 0.75)]); // prettier-ignore
    });
  };

  /** Lights come on letter by letter: first their dark glass, then a flicker, then they burn. */
  const light = () => {
    const { word } = first;
    const each = Math.min(0.5, 4.5 / word.letters);
    word.pieces.forEach((piece, n) => {
      const since = time - 0.5 - piece.letter * each;
      const on = since > 0.45 || (since > 0 && Math.sin(since * 34 + piece.letter) > 0);
      if (on) rest(first, look, n);
      else standing.add(first, piece, ':', dimmed(look.foot, 0.5), 0);
    });
  };

  /** Ink that runs along the strokes behind a pen. */
  const ink = () => {
    const { word, left, top } = first;
    const each = Math.min(0.9, 6.5 / word.letters);
    let pen: Piece | undefined;
    word.pieces.forEach((piece, n) => {
      const since = time - 0.4 - (piece.letter + piece.order * 0.9) * each;
      if (since < 0) return;
      if (since < 0.09 && (!pen || piece.order >= pen.order)) pen = piece;
      // Wet for a moment.
      if (since < 0.5)
        standing.add(first, piece, '#', mix(0x9fd0ff, look.top, since * 2), look.shade);
      else rest(first, look, n);
    });
    return pen && (() => drawQuill(stage, left + pen!.col, top + pen!.row));
  };

  let after: (() => void) | undefined;
  if (next && time > holds) {
    // Each piece of the old name flies to its place in the new one, some of them in halves.
    const byColumn = ({ pieces, cols }: Word) =>
      pieces.map((_, n) => n).sort((a, b) => pieces[a]!.col / cols + 0.25 * stage.dice(a, 30) - pieces[b]!.col / cols - 0.25 * stage.dice(b, 30)); // prettier-ignore
    const [from, to] = [byColumn(first.word), byColumn(next.word)];
    const many = Math.max(from.length, to.length);
    const left = new Set<number>(),
      there = new Set<number>();
    for (let g = 0; g < many; g++) {
      const a = from[Math.floor((g * from.length) / many)]!,
        b = to[Math.floor((g * to.length) / many)]!;
      const [old, fresh] = [first.word.pieces[a]!, next.word.pieces[b]!];
      const own = stage.dice(a, 31);
      const leaves = holds + LEAVES * (0.6 * (old.col / first.word.cols) + 0.4 * own);
      const share = (time - leaves) / (TRAVELS * (0.75 + 0.5 * stage.dice(g, 32)));
      if (share <= 0) {
        if (!left.has(a)) rest(first, look, a);
        left.add(a);
        continue;
      }
      if (share >= 1) {
        if (!there.has(b)) rest(next, LOOKS[of], b);
        there.add(b);
        continue;
      }
      const eased = ease(0, 1, share);
      const turn = own * 6.28 + share * 4;
      const out = Math.sin(Math.PI * share) * (3 + 7 * stage.dice(g, 33));
      flying.push([
        first.left + old.col + (next.left + fresh.col - first.left - old.col) * eased + Math.cos(turn) * out, // prettier-ignore
        first.top + old.row + (next.top + fresh.row - first.top - old.row) * eased + Math.sin(turn) * out * 0.5, // prettier-ignore
        TUMBLES[stage.beat(8, own) & 7]!,
        mix(look.top, of === 'petals' ? petal(g) : LOOKS[of].foot, clamp(share * 1.6)),
      ]);
    }
  } else if (of === 'petals') {
    if (next) petals(time, 0);
    else {
      const turn = Math.floor(time / AGAIN);
      petals(time - turn * AGAIN, turn & 63);
      // The first of the next word are in the air already.
      petals(time - (turn + 1) * AGAIN, (turn + 1) & 63);
    }
  } else if (of === 'light') light();
  else after = ink();

  if (of === 'light')
    stage.glow(
      x,
      y,
      reach * 0.62,
      LOOKS.light.foot,
      0.3 * clamp(time / 3) + 0.03 * Math.sin(time * 2),
    );
  standing.draw();
  for (const [col, row, glyph, color] of flying)
    stage.set(Math.round(col), Math.round(row), glyph, color, On.lit);
  after?.();
};
