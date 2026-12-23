import type { HistoryPosition, SceneActOf } from '@atlas/shared';
import type { Art } from '../../drawings/stamps';
import type { Act } from '../act';
import { bust, person, roomOf, type Shoulders } from '../people';
import { clamp, On, type Ink, type Stage } from '../stage';

/** Characters from one to the next in the thick of it, across the screen and down, closest first. */
const PITCHES = [
  [3, 1],
  [4, 1],
  [5, 1],
  [4, 2],
  [6, 2],
] as const;
/** Runners do so many m a second at least, and up to as much more. */
const RUN = [3.2, 2.4] as const;

/**
 * Where everyone is, in characters from the middle, and how: drawn whole, small, or packed. The
 * `area` they have, m², stays the same however near the map is.
 */
type Places = {
  key: string;
  area: number;
  drawn: 'whole' | 'small' | 'packed';
  spots: readonly Spot[];
};
type Spot = readonly [col: number, row: number];
const known = new WeakMap<SceneActOf<'crowd'>, Places>();

/** Whether a place is inside an outline. */
function inside(ring: readonly (readonly [number, number])[], x: number, y: number) {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      within = !within;
  }
  return within;
}

/** How far a place is from a line between two others. */
function apart(a: readonly [number, number], b: readonly [number, number], x: number, y: number) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const along = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(a[0] + dx * along - x, a[1] + dy * along - y);
}

/**
 * Ranks that fill a `wide` by `high` field, in characters, each person with `across` by `down` to
 * themselves; whoever is left over is in the middle of the last rank. Nothing if they don't fit.
 */
function ranksIn(
  [wide, high]: readonly [number, number],
  [across, down]: readonly [number, number],
  count: number,
  front: readonly [number, number],
): Spot[] | undefined {
  // Ranks run across the way they face: down the screen if that is to a side.
  const sideways = Math.abs(front[0]) > Math.abs(front[1]);
  const [long, deep] = sideways ? [high, wide] : [wide, high];
  const [apart, behind] = sideways ? [down, across] : [across, down];
  const most = Math.floor(long / apart) + 1;
  const ranks = Math.ceil(count / most);
  if ((ranks - 1) * behind > deep) return undefined;
  const each = Math.ceil(count / ranks);
  const roomy = (space: number, least: number, places: number) =>
    Math.round(clamp(space / Math.max(1, places - 1), least, least * 1.5));
  const [step, stride] = [roomy(long, apart, each), roomy(deep, behind, ranks)];
  const forward = Math.sign(sideways ? front[0] : front[1]) || -1;
  return Array.from({ length: count }, (_, n) => {
    const rank = Math.floor(n / each);
    const there = Math.min(each, count - rank * each);
    const along = Math.round(((n % each) - (there - 1) / 2) * step);
    const back = Math.round((rank - (ranks - 1) / 2) * stride) * -forward;
    return sideways ? [back, along] : [along, back];
  });
}

/** How many m² are open round a middle, by a sample of so many places each way. */
const SAMPLE = 40;
function areaOf(open: (dx: number, dy: number) => boolean, radius: number) {
  const step = (2 * radius) / SAMPLE;
  let found = 0;
  for (let i = 0; i < SAMPLE; i++)
    for (let j = 0; j < SAMPLE; j++)
      if (open((i + 0.5) * step - radius, (j + 0.5) * step - radius)) found++;
  return found * step ** 2;
}

/**
 * Finds a place for each of them on a grid of the ground: as large as there is room for, thick in
 * the middle and thinner to a ragged edge. It is the same wherever the map is panned to.
 */
function placesOf(stage: Stage, act: SceneActOf<'crowd'>): Places {
  const { at, radius, count, does, ring, lane, faces } = act;
  const { wide, tall } = stage;
  const key = `${wide}/${tall}`;
  const before = known.get(act);
  if (before?.key === key) return before;
  const [x, y] = stage.spot(at);
  const fromMiddle = (point: HistoryPosition) => {
    const [px, py] = stage.spot(point);
    return [px - x, py - y] as const;
  };
  const outline = ring?.map(fromMiddle);
  const way = lane?.path.map(fromMiddle) ?? [];
  /** Whether someone may stand there: within the outline, and not in anyone's way. */
  const open = (dx: number, dy: number) =>
    Math.hypot(dx, dy) <= radius &&
    (!outline || inside(outline, dx, dy)) &&
    !way.some((b, i) => i > 0 && apart(way[i - 1]!, b, dx, dy) < lane!.width / 2);
  const area = before?.area ?? areaOf(open, radius);
  const slotsOf = (across: number, down: number) => {
    const slots: { spot: Spot; order: number }[] = [];
    const [cols, rows] = [Math.ceil(radius / wide / across), Math.ceil(radius / tall / down)];
    for (let j = -rows; j <= rows; j++)
      for (let i = -cols; i <= cols; i++) {
        const own = (j + 512) * 1024 + i + 512;
        // Every row a little further along than the last, or they would stand in columns.
        const off = Math.floor(stage.dice(j + 512, 11) * across);
        // Nor do those who have room stand on a grid.
        const loose = across > 5 ? Math.floor(stage.dice(own, 27) * 3) - 1 : 0;
        const [col, row] = [i * across + off + loose, j * down];
        if (!open(col * wide, row * tall)) continue;
        const far = Math.hypot(col * wide, row * tall) / radius;
        const order = (outline ? 0 : far ** 2) + stage.dice(own, 12) * (outline ? 1 : 0.55);
        slots.push({ spot: [col, row], order });
      }
    return slots.sort((a, b) => a.order - b.order);
  };
  const reach = (axis: 0 | 1) =>
    2 * Math.min(...(outline ? [0, 1].map((side) => Math.max(...outline.map((p) => (side ? 1 : -1) * p[axis]))) : [radius * 0.7])); // prettier-ignore
  const field = [reach(0) / wide, reach(1) / tall] as const;
  const front = faces ? fromMiddle(faces) : ([0, -1] as const);
  const fit = (across: number, down: number): readonly Spot[] | undefined => {
    if (does === 'rows') return ranksIn(field, [across, down], count, front);
    // Not worth a look if there clearly isn't the room.
    if (area < count * across * wide * down * tall * 0.9) return undefined;
    const slots = slotsOf(across, down);
    return slots.length >= count ? slots.map(({ spot }) => spot) : undefined;
  };
  let drawn: Places['drawn'] = 'whole';
  let slots: readonly Spot[] | undefined;
  for (const small of [false, true]) {
    const [w, h] = roomOf(stage, small);
    slots ??= fit(Math.round(w / wide), Math.round(h / tall));
    if (slots) break;
    drawn = small ? 'packed' : 'small';
  }
  // Runners need no room between them.
  if (!slots && does === 'flees') [drawn, slots] = ['small', slotsOf(3, 2).map(({ spot }) => spot)];
  for (const [across, down] of [...PITCHES].reverse()) slots ??= fit(across, down);
  slots ??= slotsOf(...PITCHES[0]).map(({ spot }) => spot);
  const places = { key, area, drawn, spots: slots.slice(0, count) };
  known.set(act, places);
  return places;
}

/** Heads and shoulders that turn a little; most of the time they are still. */
const STILL: readonly Shoulders[] = ['##', '##', '##', '##', '/#', '#\\', '()'];

export const crowd: Act<'crowd'> = (stage, act, time, seed) => {
  const { at, radius, who, faces, holds = 0 } = act;
  const does = time < holds && !stage.still ? 'stands' : (act.does ?? 'stands');
  const [cx, cy] = stage.spot(at);
  if (!stage.sees(cx, cy, radius + (does === 'flees' ? 200 : 0))) return;
  const { wide, tall } = stage;
  const { drawn, spots } = placesOf(stage, act);
  const [midCol, midRow] = [Math.floor(cx / wide), Math.floor(cy / tall)];
  const front = faces && stage.spot(faces);

  /** How far up a wave has their arms that runs through the crowd, 0-1, for one at a place. */
  const swell = (dx: number, dy: number, own: number) =>
    0.5 + 0.5 * Math.sin(stage.time * 1.5 - (dx * 0.8 + dy * 0.6) / 9 + stage.dice(own, 13) * 1.6);

  spots.forEach(([col, row], n) => {
    const own = seed * 4096 + n;
    let [x, y] = [(midCol + col + 0.5) * wide, (midRow + row + 0.5) * tall];
    const [dx, dy] = [x - cx, y - cy];
    const turn = stage.beat(0.13 + 0.1 * stage.dice(own, 14), stage.dice(own, 15));
    const mood = stage.dice(own * 17 + turn, 16);

    if (does === 'flees') {
      // Straight away from the middle, give or take, for good.
      const away = Math.atan2(dy, dx) + (stage.dice(own, 17) - 0.5) * 0.7;
      const startled = stage.dice(own, 18) * 0.8;
      const gone = Math.max(0, time - holds - startled) * (RUN[0] + RUN[1] * stage.dice(own, 19));
      [x, y] = [x + Math.cos(away) * gone, y + Math.sin(away) * gone];
      if (gone > radius + 160) return;
      person(stage, who, own, x, y, away, {
        small: drawn !== 'whole',
        on: On.land,
        ...(gone ? { walks: stage.beat(7, stage.dice(own, 2)) & 3 } : { stands: 0 }),
      });
      return;
    }

    const up = does === 'cheers' || does === 'waves' ? swell(dx, dy, own) : 0;
    if (drawn !== 'packed') {
      // Those in lines all face the same way.
      const [fx, fy] = does === 'rows' ? [cx, cy] : [x, y];
      const toward = front ? Math.atan2(front[1] - fy, front[0] - fx) : stage.dice(own, 20) * 6.3;
      const angle = toward + (does === 'rows' || front ? 0 : (mood - 0.5) * 0.8);
      const stands =
        does === 'cheers'
          ? up > 0.62 ? 5 : up > 0.4 ? 8 : 0 // prettier-ignore
          : does === 'rows'
            ? 0
            : mood < 0.62 ? 0 : mood < 0.8 ? 1 : mood < 0.94 ? 2 : 6; // prettier-ignore
      person(stage, who, own, x, y, angle, {
        small: drawn === 'small',
        stands,
        ...(does === 'kneels' && { does: 'kneels' }),
        ...(does === 'waves' && up > 0.55 && { does: 'kerchief', stands: stage.beat(3, stage.dice(own, 21)) & 1 }), // prettier-ignore
      });
      return;
    }

    const on = On.land | On.under;
    const [c, r] = [midCol + col, midRow + row];
    const arms: Shoulders =
      does === 'kneels'
        ? '()'
        : does === 'cheers' && up > 0.6
          ? '\\/'
          : does === 'rows'
            ? '##'
            : STILL[Math.floor(mood * STILL.length)]!;
    bust(stage, who, own, c, r, arms, on);
    if (does === 'waves' && up > 0.45 + 0.5 * stage.dice(own, 22)) {
      // It flutters from one side to the other over their shoulder.
      const over = stage.beat(3, stage.dice(own, 21)) & 1;
      stage.set(c + (over ? 1 : -1), r, over ? '%' : '~', 0xffffff, on);
    }
  });
  if (
    drawn === 'packed' &&
    !stage.night &&
    who !== 'mourner' &&
    does !== 'kneels' &&
    does !== 'rows'
  )
    parasols(stage, spots, midCol, midRow, seed);
};

/** One in so many of a daytime crowd is under a parasol. */
const SHADED = 38;
const PARASOL: Art = [
  ['/=#=\\', 'lplpl'],
  ['#(*)#', 'phhhp'],
  ['\\=#=/', 'dpdpd'],
];
const PARASOLS: readonly Ink[] = [0xf4d8a0, 0xe88a7a, 0x8fc8e8, 0xf0eadc, 0xb0d890, 0xd8a8e0];
function parasols(
  stage: Stage,
  spots: readonly Spot[],
  midCol: number,
  midRow: number,
  seed: number,
) {
  spots.forEach(([col, row], n) => {
    const own = seed * 4096 + n;
    if (stage.dice(own, 25) * SHADED > 1) return;
    const [x, y] = [(midCol + col + 0.5) * stage.wide, (midRow + row + 0.5) * stage.tall];
    if (!stage.sees(x, y, stage.wide * 3)) return;
    const paint = PARASOLS[Math.floor(stage.dice(own, 26) * PARASOLS.length)]!;
    stage.art('parasol', PARASOL, x, y, { paint, crown: 0xffffff }, { on: On.land | On.under, bare: true }); // prettier-ignore
  });
}
