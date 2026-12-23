import type { HistoryPosition, SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { fitted } from '../fit';
import { wordOf } from '../font';
import { dimmed, ease, mix, On, type Ink, type Route, type Stage } from '../stage';

/** How long each is on the way, s, in a lane so broad, m. */
const WALKS = 4.6,
  LANE = 7;
/** Seconds until the last one has left, and until they come again. */
const LEAVES = 4,
  PAUSE = 2.5;
/** Every so many s arms go up from one side to the other, so fast, characters a second. */
const WAVE = 5,
  RUNS = 34,
  BROAD = 3;
const SHIRTS: readonly Ink[] = [
  0xffffff, 0xffe27a, 0x9fd0ff, 0xffb0c4, 0xb4e8a8, 0xffffff, 0xffc890, 0xd8c0ff,
];
const HAIR: readonly Ink[] = [0xd89a6c, 0xb07850, 0xc88a60];

/** Where one of them stands in the number, characters from its top left, and when its stroke is due. */
type Spot = { col: number; row: number; order: number; bright: boolean; dark: boolean };
const known = new WeakMap<
  SceneActOf<'headcount'>,
  { key: string; cols: number; rows: number; spots: Spot[] }
>();

/** A place for each: in the strokes of the number, and in ranks before it for whoever is left over. */
function numberOf(stage: Stage, act: SceneActOf<'headcount'>) {
  const key = `${stage.wide}/${stage.cols}`;
  const before = known.get(act);
  if (before?.key === key) return before;
  const word = wordOf(String(act.count), act.tall / stage.tall, stage.cols - 3);
  const strokes = word.pieces.length;
  // If there are fewer of them than it takes, they stand less close.
  const spots = Array.from({ length: Math.min(act.count, strokes) }, (_, n): Spot => {
    const piece = word.pieces[Math.floor((n * strokes) / Math.min(act.count, strokes))]!;
    return { col: piece.col, row: piece.row, order: piece.order, bright: piece.bright, dark: piece.dark }; // prettier-ignore
  });
  const left = act.count - spots.length;
  const abreast = Math.min(left, word.cols);
  for (let n = 0; n < left; n++) {
    const rank = Math.floor(n / abreast);
    const there = Math.min(abreast, left - rank * abreast);
    spots.push({
      col: Math.round(
        word.cols / 2 + ((n % abreast) - there / 2) * Math.max(1, Math.min(2, word.cols / there)),
      ),
      row: word.rows + 1 + rank,
      order: 1,
      bright: true,
      dark: false,
    });
  }
  const number = { key, cols: word.cols, rows: word.rows, spots };
  known.set(act, number);
  return number;
}

/** Where someone is on a street and the last bit off it, 0-1 of the way; `aside` -0.5 to 0.5. */
function along(route: Route, [x, y]: readonly [number, number], share: number, aside: number) {
  const end = route.after(route.length);
  const rest = Math.hypot(x - end.x, y - end.y);
  const gone = share * (route.length + rest);
  if (gone > route.length) {
    const at = (gone - route.length) / (rest || 1);
    const [ox, oy] = [-Math.sin(end.angle) * aside * LANE, Math.cos(end.angle) * aside * LANE];
    return [end.x + ox + (x - end.x - ox) * at, end.y + oy + (y - end.y - oy) * at] as const;
  }
  const { x: px, y: py, angle } = route.after(gone);
  return [px - Math.sin(angle) * aside * LANE, py + Math.cos(angle) * aside * LANE] as const;
}

export const headcount: Act<'headcount'> = (stage, act, time, seed) => {
  const { at, count, comes, goes, seconds, holds } = act;
  const { wide, tall } = stage;
  const { cols, rows, spots } = numberOf(stage, act);
  const [left, top] = fitted(stage, ...stage.spot(at), cols, rows);
  const lap = 2 * WALKS + seconds + holds + LEAVES + PAUSE;
  // The first of them are on their way already when it begins.
  const turn = ((time + WALKS) % lap) - WALKS;
  const ways = (paths: readonly (readonly HistoryPosition[])[]) => paths.map((path) => stage.route(path)); // prettier-ignore
  const into = ways(comes);
  // The way out is walked from its other end, as the way in is.
  const out = ways(goes.map((path) => [...path].reverse()));
  const doors = out.map((route) => route.after(route.length));
  const parts = seconds + holds;
  const wave = ((turn - seconds) % WAVE) * RUNS;

  const stands: { col: number; row: number; glyph: string; ink: Ink }[] = [];
  const walk = (own: number, x: number, y: number) => {
    const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
    const hop = (stage.beat(6, stage.dice(own, 2)) & 1) === 0;
    stage.set(col, row, 'o', HAIR[own % HAIR.length]!, On.land);
    stage.set(
      col,
      row + 1,
      hop ? '#' : '%',
      SHIRTS[Math.floor(stage.dice(own, 52) * SHIRTS.length)]!,
      On.land,
    );
  };
  for (let n = 0; n < count; n++) {
    const own = (seed * 1024 + n) & 0xffff;
    const { col, row, order, bright, dark } = spots[n]!;
    const loose = stage.dice(own, 51);
    const aside = stage.dice(own, 54) - 0.5;
    const [x, y] = [(left + col + 0.5) * wide, (top + row + 0.5) * tall];
    // As if somebody wrote the number with them, stroke by stroke.
    const there = seconds * (0.12 + 0.88 * (0.8 * order + 0.2 * loose));
    if (turn < there) {
      const share = 1 - (there - turn) / WALKS;
      if (share > 0)
        walk(own, ...along(into[Math.floor(loose * 97) % into.length]!, [x, y], share, aside));
      continue;
    }
    const gone = (turn - parts - LEAVES * (0.7 * order + 0.3 * loose)) / WALKS;
    if (gone >= 1) continue;
    if (gone > 0) {
      let near = 0;
      doors.forEach((door, i) => {
        if (Math.hypot(door.x - x, door.y - y) < Math.hypot(doors[near]!.x - x, doors[near]!.y - y))
          near = i;
      });
      walk(own, ...along(out[near]!, [x, y], 1 - gone, aside));
      continue;
    }
    const shirt = SHIRTS[Math.floor(stage.dice(own, 52) * SHIRTS.length)]!;
    const cheers = turn > seconds && turn < parts && Math.abs(col - row * 0.4 - wave) < BROAD;
    const settles = ease(there + 0.5, there, turn);
    const ink = bright ? mix(shirt, 0xffffff, 0.35) : dark ? dimmed(shirt, 0.3) : shirt;
    stands.push({
      col: left + col,
      row: top + row,
      glyph: cheers ? 'Y' : '@8@&'[own & 3]!,
      ink: mix(ink, 0xffffff, cheers ? 0.6 : settles * 0.6),
    });
  }
  // The ground is dark round it, so one reads it on whatever is there.
  for (const { col, row } of stands)
    for (let i = 0; i < 15; i++) stage.clear(col - 2 + (i % 5), row - 1 + Math.floor(i / 5));
  for (const { col, row, glyph, ink } of stands) stage.set(col, row, glyph, ink);
};
