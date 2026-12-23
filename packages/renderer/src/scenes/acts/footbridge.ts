import type { Act } from '../act';
import { person } from '../people';
import { dimmed, ease, leanOf, mix, On, type Ink } from '../stage';

const POLE: Ink = 0xf0d084,
  POST: Ink = 0xffe9b0,
  PLANK: Ink = 0xb88a50,
  FRESH: Ink = 0xf6d79a;
const FOAM: Ink = 0xbfe2ff,
  SHADE: Ink = 0x1c3a5c;
/** m between two posts, and how far they stand out from under it. */
const POSTS = 4.6,
  JUTS = 1.7;
/** Seconds a plank takes to be laid and nailed down. */
const LAYS = 0.6;
/** Poles and planks by the way they lie. */
const PLANKS: Readonly<Record<string, string>> = { '-': '=', '|': 'H', '/': '/', '\\': '\\' };

/**
 * A narrow bridge of wood and bamboo on posts, seen from above. Some of its planks are gone, each
 * gap with somebody who mends it.
 */
export const footbridge: Act<'footbridge'> = (
  stage,
  { line, width, gaps = 0, mends = 0 },
  time,
  seed,
) => {
  const [[ax, ay], [bx, by]] = [stage.spot(line[0]!), stage.spot(line.at(-1)!)];
  const long = Math.hypot(bx - ax, by - ay);
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  if (!stage.sees(mx, my, long)) return;
  const { wide, tall } = stage;
  const [dx, dy] = [(bx - ax) / long, (by - ay) / long];
  const half = width / 2;
  /** How much of its width, and of its length, a character covers. */
  const [across, ahead] = [Math.abs(dy) * wide + Math.abs(dx) * tall, Math.abs(dx) * wide + Math.abs(dy) * tall]; // prettier-ignore
  const place = (u: number, v: number) => [ax + dx * u - dy * v, ay + dy * u + dx * v] as const;

  // Its posts stand in the water on both sides, with the stream around them.
  const posts = Math.max(2, Math.round(long / POSTS));
  const lean = leanOf(dx, dy);
  for (let n = 0; n <= posts; n++)
    for (const side of [-1, 1]) {
      const [x, y] = place((n / posts) * long, side * (half + across + JUTS));
      const wash = stage.beat(1.6, stage.dice(n * 2 + side, seed + 1)) & 1;
      stage.mark(x, y, '#', POST, On.water);
      stage.mark(x + wide, y, wash ? '=' : '-', FOAM, On.water);
      stage.mark(x - wide, y, wash ? '-' : '~', dimmed(FOAM, 0.3), On.water);
      stage.mark(x + wide * (1 + wash), y + tall, '-', SHADE, On.water);
    }

  // Planks across it, one a character thick, and a rail of poles down each side.
  const plank = Math.max(1.2, ahead);
  const planks = Math.floor(long / plank);
  /** The gaps are spread along it, now on one side of it and now on the other. */
  const holes = Array.from({ length: gaps }, (_, n) => ({
    at: Math.floor(((n + 0.7) / (gaps + 0.4)) * planks),
    side: n & 1 ? 1 : -1,
    laid: mends * ((n + 1) / gaps),
  }));
  const board = PLANKS[leanOf(-dy, dx)]!;
  const [spanX, spanY] = [
    Math.abs(dx) * (long / 2) + Math.abs(dy) * (half + across) + wide,
    Math.abs(dy) * (long / 2) + Math.abs(dx) * (half + across) + tall,
  ];
  const [midCol, midRow] = [Math.floor(mx / wide), Math.floor(my / tall)];
  for (let row = midRow - Math.ceil(spanY / tall); row <= midRow + spanY / tall; row++)
    for (let col = midCol - Math.ceil(spanX / wide); col <= midCol + spanX / wide; col++) {
      const [x, y] = [(col + 0.5) * wide - ax, (row + 0.5) * tall - ay];
      const [u, v] = [x * dx + y * dy, y * dx - x * dy];
      if (u < 0 || u > long || Math.abs(v) > half + across) continue;
      if (Math.abs(v) > half) {
        const tied = Math.floor(u / POSTS) !== Math.floor((u - ahead) / POSTS);
        stage.set(col, row, tied ? '#' : lean, tied ? POST : POLE);
        continue;
      }
      const which = Math.floor(u / plank);
      const own = stage.dice(which, seed + 2);
      const hole = holes.find(({ at, side }) => which >= at && which < at + 2 && v * side > 0);
      const laid = !hole || time > hole.laid + (which - hole.at) * LAYS;
      const fresh = hole && laid ? 1 - ease(0, 12, time - hole.laid) : 0;
      if (laid)
        stage.set(col, row, board, mix(dimmed(PLANK, 0.35 * own), FRESH, 0.35 * fresh + (hole ? 0.4 : 0))); // prettier-ignore
      else stage.set(col, row, stage.dice(which, col & 7) > 0.6 ? '~' : ' ', SHADE);
    }

  holes.forEach(({ at, side, laid }, n) => {
    const [x, y] = place((at - 1.2) * plank, side * half * 0.5);
    const works = time < laid + 2 * LAYS;
    const angle = Math.atan2(dy, dx) + (works ? 0 : side * 1.2);
    person(stage, 'villager', seed * 16 + n, x, y, angle, works ? { does: 'hammers' } : {});
  });
};
