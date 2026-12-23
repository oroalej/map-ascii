import type { HistoryPosition, SceneActOf, ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { bust, parasol, person, roomOf, type Doing, type Shoulders } from '../people';
import { sprite } from '../sprite';
import { clamp, mix, On, type Plan, type Stage } from '../stage';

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
/** How fast they walk back, m a second, and to what share of how far they ran. */
const STEPS = 2.4,
  NEARER = 0.6;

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
  const { at, radius, who, count, faces, holds = 0, gathers = 0 } = act;
  const does = time < holds && !stage.still ? 'stands' : (act.does ?? 'stands');
  const [cx, cy] = stage.spot(at);
  const wanders = does === 'flees' ? 200 : gathers * COMES;
  if (!stage.sees(cx, cy, radius + wanders)) return;
  const { wide, tall } = stage;
  const front = faces && stage.spot(faces);
  if (does === 'plays') return chase(stage, act, cx, cy, time, seed);
  if (does === 'teaches') lesson(stage, cx, cy, time);
  const { drawn, spots } = placesOf(stage, act);
  const [midCol, midRow] = [Math.floor(cx / wide), Math.floor(cy / tall)];

  /** How far up a wave has their arms that runs through the crowd, 0-1, for one at a place. */
  const swell = (dx: number, dy: number, own: number) =>
    0.5 + 0.5 * Math.sin(stage.time * 1.5 - (dx * 0.8 + dy * 0.6) / 9 + stage.dice(own, 13) * 1.6);
  /** How far from their place they still are as they come, m. */
  const awayOf = (own: number) =>
    stage.still ? 0 : Math.max(0, gathers * (0.5 + 0.5 * stage.dice(own, 30)) - time) * COMES;

  spots.forEach(([col, row], n) => {
    const own = seed * 4096 + n;
    let [x, y] = [(midCol + col + 0.5) * wide, (midRow + row + 0.5) * tall];
    const [dx, dy] = [x - cx, y - cy];
    const turn = stage.beat(0.13 + 0.1 * stage.dice(own, 14), stage.dice(own, 15));
    const mood = stage.dice(own * 17 + turn, 16);

    if (does === 'flees') {
      // Straight away from the middle, give or take, and for good unless they come back.
      const away = Math.atan2(dy, dx) + (stage.dice(own, 17) - 0.5) * 0.7;
      const runs = Math.max(0, time - holds - stage.dice(own, 18) * 0.8);
      const fast = RUN[0] + RUN[1] * stage.dice(own, 19);
      const turned = act.returns === undefined ? Infinity : Math.max(0, act.returns - holds);
      const farthest = Math.min(runs, turned) * fast;
      const gone = Math.max(farthest * (runs > turned ? NEARER : 0), farthest - Math.max(0, runs - turned) * STEPS); // prettier-ignore
      [x, y] = [x + Math.cos(away) * gone, y + Math.sin(away) * gone];
      if (gone > radius + 160) return;
      const home = runs > turned;
      const there = home && gone <= farthest * NEARER;
      const [tx, ty] = front ?? [cx, cy];
      const kneels = stage.dice(own, 20) < 0.25;
      person(stage, who, own, x, y, home ? Math.atan2(ty - y, tx - x) : away, {
        small: drawn !== 'whole',
        on: On.land,
        ...(there
          ? kneels
            ? { does: 'kneels' }
            : mood < 0.3
              ? { does: 'points' }
              : { stands: 0 }
          : gone
            ? { walks: stage.beat(home ? 4 : 7, stage.dice(own, 2)) & 3 }
            : { stands: 0 }),
      });
      return;
    }

    const teaches = does === 'teaches' && n === 0;
    // Beside the board, not behind it.
    if (teaches) [x, y] = [x + 11 * wide, y - tall];
    const left = gathers ? awayOf(own) : 0;
    if (left > 0) {
      const from = teaches ? 0.5 : Math.atan2(dy, dx) + (stage.dice(own, 17) - 0.5) * 1.2;
      [x, y] = [x + Math.cos(from) * left, y + Math.sin(from) * left];
      const walks = stage.beat(5, stage.dice(own, 2)) & 3;
      if (drawn === 'packed') bust(stage, who, own, Math.floor(x / wide), Math.floor(y / tall), walks & 1 ? '/#' : '##', On.land); // prettier-ignore
      else person(stage, who, own, x, y, from + Math.PI, { small: drawn === 'small', walks, on: On.land }); // prettier-ignore
      return;
    }

    const up = does === 'cheers' || does === 'waves' ? swell(dx, dy, own) : 0;
    if (drawn !== 'packed') {
      if (teaches) return teacher(stage, who, own, x, y, front, time);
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
        ...(does === 'waves' && up > 0.55
          ? { does: 'kerchief', stands: stage.beat(3, stage.dice(own, 21)) & 1 }
          : busy(does, mood)),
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
          : does === 'claps'
            ? stage.beat(5, stage.dice(own, 29)) & 1
              ? '()'
              : '\\/'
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
  for (let n = 0; n < Math.min(act.torches ?? 0, spots.length); n++) {
    const [col, row] = spots[n]!;
    const own = seed * 4096 + n;
    const lit = clamp((time - (n / act.torches!) * KINDLED) / 0.8);
    if (stage.still || lit > 0) torch(stage, midCol + col + 1, midRow + row - (drawn === 'packed' ? 1 : 3), own, stage.still ? 1 : lit); // prettier-ignore
  }
  if (
    drawn === 'packed' &&
    count > SHADED &&
    !stage.night &&
    who !== 'mourner' &&
    does !== 'kneels' &&
    does !== 'rows'
  )
    spots.forEach(([col, row], n) => {
      const own = seed * 4096 + n;
      if (stage.dice(own, 25) * SHADED > 1 || (gathers && awayOf(own) > 0)) return;
      const [x, y] = [(midCol + col + 0.5) * wide, (midRow + row + 0.5) * tall];
      if (stage.sees(x, y, wide * 3)) parasol(stage, own, x, y, On.land | On.under);
    });
};

/** What the hands of a whole figure do; `mood`, 0-1, is anew for each of them now and then. */
const busy = (does: SceneActOf<'crowd'>['does'], mood: number): Doing => {
  if (does === 'kneels' || does === 'claps') return { does };
  if (does === 'points' && mood < 0.6) return { does };
  return does === 'works' && mood < 0.85 ? { does: 'hammers' } : {};
};

/** Seconds until the last torch of a crowd burns. */
const KINDLED = 7;
/** A torch held up over the heads round it, and the light it throws on them, 0-1 of it. */
function torch(stage: Stage, col: number, row: number, own: number, lit: number) {
  const lick = stage.dice(own, 700 + (stage.beat(6, stage.dice(own, 34)) & 255));
  stage.set(col, row, lick < 0.45 ? '*' : lick < 0.8 ? '^' : "'", mix(0xffb040, 0xfff2c0, lick), On.lit); // prettier-ignore
  stage.set(col, row + 1, lick < 0.6 ? '#' : '&', mix(0xe86a20, 0xffc050, lick), On.lit);
  stage.set(col, row + 2, '|', 0xb08a58, On.lit);
  const [x, y] = [(col + 0.5) * stage.wide, (row + 0.5) * stage.tall];
  stage.glow(x, y, Math.max(16, stage.wide * 9), 0xff9a3a, (0.5 + 0.12 * lick) * lit);
}

/** One in so many of a daytime crowd is under a parasol. */
const SHADED = 38;
/** How fast they come, m a second. */
const COMES = 3.4;

/** So many children chase each other, each so many s behind the next. */
const TAG = 3,
  BEHIND = 0.62;
/** Round and round, never twice the same way, and at the edge as often as in the middle. */
function chase(
  stage: Stage,
  act: SceneActOf<'crowd'>,
  cx: number,
  cy: number,
  time: number,
  seed: number,
) {
  // prettier-ignore
  const { count, radius, who } = act;
  const games = Math.ceil(count / TAG);
  const own = seed * 4096;
  const reach = games > 1 ? radius * 0.55 : radius;
  // As fast on a large ground as on a small one.
  const pace = clamp(6 / reach, 0.35, 1.3);
  for (let n = 0; n < count; n++) {
    const game = n % games;
    const turn = ((game + stage.dice(own + game, 31)) / games) * 2 * Math.PI;
    const [mx, my] = [cx + Math.cos(turn) * (radius - reach), cy + Math.sin(turn) * (radius - reach)]; // prettier-ignore
    const [a, b] = [stage.dice(own + game, 32) * 6.3, stage.dice(own + game, 33) * 6.3];
    const placeAt = (when: number): [number, number] => [
      mx + reach * 0.95 * Math.sin(when * pace + a),
      my + reach * 0.8 * Math.sin(when * pace * 1.43 + b),
    ];
    const when = time - Math.floor(n / games) * BEHIND;
    const [x, y] = placeAt(when);
    const [nx, ny] = placeAt(when + 0.1);
    person(stage, who, own + n, x, y, Math.atan2(ny - y, nx - x), {
      walks: stage.beat(6, stage.dice(own + n, 2)) & 3,
      on: On.land,
    });
  }
}

/** A blackboard on its easel, seen from the front, and what is written on it, one after another. */
const BOARD: Plan = {
  glyphs: [
    '#=============#',
    '#             #',
    '#             #',
    '#             #',
    '#=============#',
    '  /         \\  ',
  ],
  parts: [
    'fffffffffffffff',
    'f_____________f',
    'f_____________f',
    'f_____________f',
    'fffffffffffffff',
    '  l         l  ',
  ],
  inks: { f: 0xb07840, l: 0x8a6034 },
};
const LESSONS = [
  ['A B C D E', 'a b c d e'],
  ['1 2 3 4 5', '2 + 1 = 3'],
] as const;
/** Seconds for one lesson, of which so many go by until it is written down. */
const LESSON = 11,
  WRITTEN = 5.5;
/** Which lesson it is, and how much of it is on the board, 0-1. */
const lessonAt = (stage: Stage, time: number) => ({
  now: Math.floor(time / LESSON) % LESSONS.length,
  share: stage.still ? 1 : clamp((time % LESSON) / WRITTEN),
});

function lesson(stage: Stage, x: number, y: number, time: number) {
  const [left, top] = [Math.floor(x / stage.wide) - 7, Math.floor(y / stage.tall) - 4];
  sprite(stage, BOARD, left, top, 0);
  const { now, share } = lessonAt(stage, time);
  const lines = LESSONS[now]!;
  const written = Math.round(share * lines.length * lines[0].length);
  lines.forEach((line, i) =>
    [...line].forEach((letter, at) => {
      if (letter === ' ' || i * line.length + at >= written) return;
      stage.set(left + 3 + at, top + 1 + i * 2, letter, 0xffffff);
    }),
  );
}
/** Beside the board: they point at it as it is written on, and then turn to the class. */
function teacher(
  stage: Stage,
  who: ScenePerson,
  own: number,
  x: number,
  y: number,
  front: readonly [number, number] | undefined,
  time: number,
) {
  // prettier-ignore
  const writes = !stage.still && lessonAt(stage, time).share < 1;
  const toClass = front ? Math.atan2(front[1] - y, front[0] - x) : Math.PI / 2;
  const asks = stage.beat(0.7, stage.dice(own, 14)) & 1;
  person(stage, who, own, x, y, writes ? Math.PI : toClass, writes || asks ? { does: 'points' } : { stands: 0 }); // prettier-ignore
}
