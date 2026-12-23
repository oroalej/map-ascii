import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { folk } from '../folk';
import { clamp, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';

/** Every team's shirts, and the other color of its flag: made up, and no two of them alike. */
const TEAMS: readonly (readonly [Ink, Ink])[] = [
  [0xf0503c, 0xfff0c8],
  [0x4f8cf0, 0xffffff],
  [0xf6c62c, 0x3c78d8],
  [0x44b864, 0xfff08a],
  [0xf4f6fa, 0xe0483c],
  [0xb070f0, 0xffe070],
  [0xff9238, 0x3a5ac0],
  [0x3cc8d0, 0xffffff],
  [0xf078b0, 0x7848c0],
  [0xa8d848, 0xe85840],
  [0x9ab0ff, 0xf6d040],
  [0xd89858, 0xffffff],
  [0x58e0a8, 0x30589c],
  [0xff7878, 0x38a0e0],
  [0xe0d8a0, 0x48a058],
  [0x7890a8, 0xff9850],
  [0xe05cd8, 0xc8f070],
];
/** So many walk in each, and how they stand once they are there: characters for each of them. */
const EACH = 10,
  ABREAST = 5,
  BROAD = 3;
/** How fast they march, m a second, and how long it takes one team to come in from the track, s. */
const MARCH = 11,
  COMES = 2.6;
/** Characters a place in the middle takes across, and how far they keep from the track, m. */
const PLACE = 15.6,
  INSIDE = 7;
const TRACK: Ink = 0xa85238,
  LANES: Ink = 0xe8a888,
  EDGE: Ink = 0xf4e4d8;
const LANE_COUNT = 4;
/** Runners in a race, how fast the first is, m a second, and how much each is slower. */
const RUNNERS = 8,
  RUNS = 13,
  SLOWER = 0.22;
/** Every so many s arms go up from one end of the field to the other, so fast, m a second. */
const WAVE = 6,
  SWEEPS = 60;

/** A running track: two straights between the middles of its curves. */
type Oval = {
  round: number;
  /** Where one is `gone` m along the middle of the track and `aside` to its outside; the way on. */
  after(gone: number, aside?: number): { x: number; y: number; angle: number };
  /** From the middle of the field: along its length, and across. */
  field(along: number, across: number): readonly [number, number];
  /** How far a place is from the middle of the track, m: more than 0 outside. */
  off(x: number, y: number): number;
  straight: number;
};

function ovalOf(stage: Stage, { line, width, band }: SceneActOf<'games'>): Oval {
  const [ax, ay] = stage.spot(line[0]!);
  const [bx, by] = stage.spot(line[1]!);
  const straight = Math.hypot(bx - ax, by - ay) || 1;
  const [ux, uy] = [(bx - ax) / straight, (by - ay) / straight];
  const radius = (width - band) / 2;
  const curve = Math.PI * radius;
  const round = 2 * (straight + curve);
  return {
    round,
    straight,
    after(gone, aside = 0) {
      const at = ((gone % round) + round) % round;
      const half = straight + curve;
      // Down one side and back up the other: the second half is the first one turned about.
      const back = at >= half ? -1 : 1;
      const on = at % half;
      const out = radius + aside;
      const turn = Math.max(0, on - straight) / radius;
      const along = on < straight ? on - straight / 2 : straight / 2 + Math.sin(turn) * out;
      const across = Math.cos(turn) * out;
      const [midX, midY] = [(ax + bx) / 2, (ay + by) / 2];
      return {
        x: midX + back * (ux * along - uy * across),
        y: midY + back * (uy * along + ux * across),
        angle: Math.atan2(uy, ux) - turn + (back < 0 ? Math.PI : 0),
      };
    },
    field: (along, across) => [
      (ax + bx) / 2 + ux * along - uy * across,
      (ay + by) / 2 + uy * along + ux * across,
    ],
    off(x, y) {
      const along = clamp(((x - ax) * ux + (y - ay) * uy) / straight) * straight;
      return Math.hypot(x - ax - ux * along, y - ay - uy * along) - radius;
    },
  };
}

/**
 * The games open: teams march round a running track, each behind its flag, until all of them have
 * their place in the middle of it, after `seconds`. Then the track is free for a race.
 */
export const games: Act<'games'> = (stage, act, time, seed) => {
  const oval = ovalOf(stage, act);
  const { x, y } = oval.after(0);
  if (!stage.sees(x, y, act.width * 3)) return;
  surface(stage, oval, act.band);
  const { teams, seconds } = act;
  const left = Math.ceil(teams / 2);
  // Those with a place on one side come in from that side of the track.
  const spaced = Math.min(oval.round / teams, oval.round / 2 / left);
  const pitch = (oval.straight + act.width - 2 * act.band - INSIDE * 2) / left;
  const all = Array.from({ length: teams }, (_, n) => {
    const side = n % 2;
    const k = n >> 1;
    const count = side ? teams - left : left;
    /** From the far end of its side, where the first of them goes. */
    const along = (count - 1) * pitch * 0.5 - k * pitch;
    // It leaves the track where it is abreast of its place.
    const goes = along + oval.straight / 2;
    return { n, side, along, goes, enters: (goes + k * spaced) / MARCH };
  });
  const early = seconds - COMES - Math.max(...all.map(({ enters }) => enters));
  const race = time - seconds - 0.4;
  if (race > 0) runners(stage, oval, race, seed);
  const placed = all.map((team) => {
    const since = time - early - team.enters;
    const turn = team.side ? oval.round / 2 : 0;
    const from = oval.after(turn + team.goes + Math.min(0, since) * MARCH);
    const across = (PLACE / 2) * stage.wide;
    const down = team.side ? -team.along : team.along;
    const to = oval.field(down, team.side ? -across : across);
    const share = ease(0, COMES, since);
    return { n: team.n, down, from, share, x: from.x + (to[0] - from.x) * share, y: from.y + (to[1] - from.y) * share }; // prettier-ignore
  });
  // Whoever is further down the screen is before the others.
  for (const team of placed.sort((a, b) => a.y - b.y)) block(stage, team, seed);
};

type Placed = {
  n: number;
  x: number;
  y: number;
  /** Where its place is along the field, m from the middle. */
  down: number;
  /** 0–1: how far it has come in from the track, where it went a certain way. */
  share: number;
  from: { angle: number };
};

/** One team and its flag: two by two on the straights, broader where the track turns. */
function block(stage: Stage, { n, x, y, down, share, from }: Placed, seed: number) {
  const { wide, tall } = stage;
  if (!stage.sees(x, y, wide * PLACE)) return;
  const [shirt, other] = TEAMS[n % TEAMS.length]!;
  const [mid, foot] = [x / wide, y / tall];
  const level = Math.cos(from.angle);
  const there = share >= 1;
  // Up and down the screen they go two abreast; across it, four.
  const across = Math.abs(level) > 0.7 ? 4 : 2;
  const ranks = Math.ceil(EACH / across);
  const step = stage.beat(3.2);
  const [headX, headY] = [Math.cos(from.angle), Math.sin(from.angle)];
  const waved = there && (stage.time - down / SWEEPS) % WAVE < 0.7;
  for (let i = 0; i < EACH; i++) {
    const [rank, file] = [Math.floor(i / across), i % across];
    // Behind the flag the way they go, and side by side in the end.
    const back = (ranks - 1) / 2 - rank;
    const [marchCol, marchRow] = across === 4 ? [back * BROAD * Math.sign(headX), file - 1.5] : [(file - 0.5) * BROAD, back * Math.sign(headY)]; // prettier-ignore
    const [col, row] = [((i % ABREAST) - (ABREAST - 1) / 2) * BROAD, Math.floor(i / ABREAST) + 0.5];
    athlete(
      stage,
      Math.round(mid + marchCol + (col - marchCol) * share),
      Math.round(foot + marchRow + (row - marchRow) * share),
      shirt,
      there ? (waved ? 'up' : 'still') : (step + rank) & 1 ? 'left' : 'right',
    );
  }
  // The flag goes ahead of them, and stands over them later.
  const ahead = across === 4 ? [(ranks / 2 + 0.6) * BROAD * Math.sign(headX), -1] : [BROAD + 0.5, (ranks / 2) * Math.sign(headY)]; // prettier-ignore
  const [col, row] = [-(ABREAST / 2) * BROAD - 0.6, 1];
  flag(
    stage,
    Math.round(mid + ahead[0]! + (col - ahead[0]!) * share),
    Math.round(foot + ahead[1]! + (row - ahead[1]!) * share),
    seed * 64 + n,
    shirt,
    other,
  );
}

/** A cap and two shoulders in the team's color, with arms that swing, hang or go up. */
function athlete(
  stage: Stage,
  col: number,
  row: number,
  shirt: Ink,
  arms: 'left' | 'right' | 'still' | 'up',
) {
  const glyphs = { left: '/@)', right: '(@\\', still: '(@)', up: '\\@/' }[arms];
  stage.set(col - 1, row, glyphs[0]!, mix(shirt, 0xffffff, 0.15), On.lit);
  stage.set(col, row, '@', mix(shirt, 0xffffff, 0.45), On.lit);
  stage.set(col + 1, row, glyphs[2]!, mix(shirt, 0, 0.15), On.lit);
}

/** A flag of two colors on its pole that streams in the wind, with its foot in a place. */
function flag(stage: Stage, col: number, foot: number, own: number, ink: Ink, other: Ink) {
  for (let up = 0; up < 4; up++) stage.set(col, foot - up, '|', 0xe8e0d0, On.lit);
  const wave = stage.time * 5 + own * 1.7;
  for (let i = 0; i < 6; i++) {
    const lift = Math.sin(i * 0.9 - wave);
    for (let row = 0; row < 2; row++) {
      const paint = row ? other : ink;
      const glyph = lift > 0.35 ? '#' : lift > -0.4 ? '=' : '%';
      stage.set(col + 1 + i, foot - 3 + row, glyph, mix(paint, 0, 0.16 * (1 - lift)), On.lit);
    }
  }
}

/** The track itself: red, with white lines between its lanes. */
function surface(stage: Stage, oval: Oval, band: number) {
  const { cols, rows, wide, tall } = stage;
  const [midX, midY] = oval.field(0, 0);
  const far = oval.round / 4 + band;
  const [left, right] = [Math.floor((midX - far) / wide), Math.ceil((midX + far) / wide)];
  const [top, bottom] = [Math.floor((midY - far) / tall), Math.ceil((midY + far) / tall)];
  for (let row = Math.max(0, top); row < Math.min(rows, bottom); row++)
    for (let col = Math.max(0, left); col < Math.min(cols, right); col++) {
      const [x, y] = [(col + 0.5) * wide, (row + 0.5) * tall];
      const off = oval.off(x, y) + band / 2;
      if (off < -wide / 2 || off > band + wide / 2) continue;
      // Which way the line runs here, from how fast it gets further away.
      const [dx, dy] = [oval.off(x + wide, y) - oval.off(x - wide, y), oval.off(x, y + tall) - oval.off(x, y - tall)]; // prettier-ignore
      const lane = (off / band) * LANE_COUNT;
      const near = Math.abs(lane - Math.round(lane)) * (band / LANE_COUNT);
      const reach = Math.max(Math.abs(dx), Math.abs(dy)) / 4;
      const edge = Math.round(lane) === 0 || Math.round(lane) === LANE_COUNT;
      const flat = Math.abs(dy) * 0.6 > Math.abs(dx);
      const lean = flat ? '-' : leanOf(-dy * wide * 2, dx * tall);
      if (near < reach && (edge || (flat ? col : row) % 3))
        stage.set(col, row, lean, edge ? EDGE : LANES); // prettier-ignore
      else stage.set(col, row, stage.grain(col, row, 142) < 0.5 ? '.' : ':', TRACK);
    }
}

/** A race that goes on: each has a lane, a pace and a color of their own. */
function runners(stage: Stage, oval: Oval, time: number, seed: number) {
  const { wide, tall } = stage;
  for (let i = 0; i < RUNNERS; i++) {
    const gone = -10 - i * 9 + time * (RUNS - i * SLOWER);
    const { x, y } = oval.after(gone, (i % 2) * 6 - 3);
    if (!stage.sees(x, y, wide * 3)) continue;
    const step = stage.beat(7, stage.dice(seed * 8 + i, 143));
    const shirt = TEAMS[(i * 5 + 1) % TEAMS.length]![0];
    folk(stage, seed * 64 + i, Math.floor(x / wide), Math.floor(y / tall) + 1, { does: 'walks', step, shirt }); // prettier-ignore
  }
}
