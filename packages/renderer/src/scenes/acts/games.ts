import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { closeOf, shouldered, uniformed } from '../ranks';
import { clamp, ease, leanOf, mix, type Ink, type Stage } from '../stage';
import { streamer } from '../vessels';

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
/** So many walk in each, how many side by side, and how many so once they are there. */
const EACH = 24,
  FILES = 2,
  ABREAST = 6;
/** How long a flag is, m, and which way it flies over a team that stands. */
const FLAG = 2.4,
  FLIES = -0.4;
/** How fast they march, m a second, and how long it takes one team to come in from the track, s. */
const MARCH = 2.2,
  COMES = 8;
/** How far from the middle of the field the middle of a team is, in its breadths. */
const PLACE = 0.68;
/** How far they keep from the track, m. */
const INSIDE = 7;
const TRACK: Ink = 0xa85238,
  LANES: Ink = 0xe8a888,
  EDGE: Ink = 0xf4e4d8;
/** From how many m a character on one sees only every other line of them. */
const LANE_COUNT = 8,
  BLURS = 0.75;
/**
 * How many run at once, for each takes the room of two lanes; how fast the first of them is, m/s,
 * how much slower each of the others, and how long they take to get there.
 */
const RUNNERS = 4,
  RUNS = 8.4,
  SLOWER = 0.2,
  BURST = 1.6;
/** A race is over after so many s, and the next one starts. */
const RACE = 24;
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
  if (time > seconds) runners(stage, oval, act.band, time - seconds, seed);
  const placed = all.map((team) => {
    const since = time - early - team.enters;
    const turn = team.side ? oval.round / 2 : 0;
    const from = oval.after(turn + team.goes + Math.min(0, since) * MARCH);
    const across = PLACE * ABREAST * closeOf(stage)[0];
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

const HAIR: readonly Ink[] = [0x86665a, 0x6a524a, 0x9a7458];

/** One team and its flag: two by two on the track, and in two rows once they are there. */
function block(stage: Stage, { n, x, y, down, share, from }: Placed, seed: number) {
  const [wide, tall] = closeOf(stage);
  if (!stage.sees(x, y, wide * EACH)) return;
  const [shirt, other] = TEAMS[n % TEAMS.length]!;
  const there = share >= 1;
  const [cos, sin] = [Math.cos(from.angle), Math.sin(from.angle)];
  /** How far apart they walk behind each other, and beside each other, m. */
  const behind = Math.abs(cos) * wide + Math.abs(sin) * tall,
    beside = Math.abs(sin) * wide + Math.abs(cos) * tall;
  const ranks = EACH / FILES;
  const waved = there && (stage.time - down / SWEEPS) % WAVE < 0.7;
  /** From its place on the track, `ahead` ranks and `aside`, to a column and a row in the field. */
  const place = (ahead: number, aside: number, col: number, row: number): [number, number] => {
    const [mx, my] = [cos * ahead * behind - sin * aside * beside, sin * ahead * behind + cos * aside * beside]; // prettier-ignore
    return [x + mx + (col * wide - mx) * share, y + my + (row * tall - my) * share];
  };
  for (let i = 0; i < EACH; i++) {
    const [rank, file] = [Math.floor(i / FILES), i % FILES];
    const at = place((ranks - 1) / 2 - rank, file - (FILES - 1) / 2, (i % ABREAST) - (ABREAST - 1) / 2, Math.floor(i / ABREAST) - (EACH / ABREAST - 1) / 2); // prettier-ignore
    const coat = mix(shirt, 0xffffff, waved ? 0.6 : 0);
    const hair = HAIR[Math.floor(stage.dice(n * EACH + i, 144) * HAIR.length)]!;
    shouldered(stage, [coat, other, hair], ...at, there ? '##' : stage.beat(3.2) & 3, 0, `${seed}/${n}/${i}`); // prettier-ignore
  }
  // The flag goes ahead of them, and stands beside them later.
  const holds = place(ranks / 2 + 2, 0, -ABREAST / 2 - 0.8, 0);
  uniformed(stage, [0xf4f6fa, shirt, other], ...holds, from.angle, there ? undefined : stage.beat(3.2) & 3, false, `${seed}/${n}`); // prettier-ignore
  streamer(stage, holds, there ? FLIES : from.angle + Math.PI, FLAG, [shirt, other], seed * 64 + n, 0, there ? undefined : `flag${seed}/${n}`); // prettier-ignore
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
      const seen = edge || wide < BLURS || Math.round(lane) % 2 === 0;
      const flat = Math.abs(dy) * 0.6 > Math.abs(dx);
      const lean = flat ? '-' : leanOf(-dy * wide * 2, dx * tall);
      if (near < reach && seen && (edge || (flat ? col : row) % 3))
        stage.set(col, row, lean, edge ? EDGE : LANES); // prettier-ignore
      else stage.set(col, row, stage.grain(col, row, 142) < 0.5 ? '.' : ':', TRACK);
    }
}

/** One race after another: each runner has a lane, a pace and a color of their own. */
function runners(stage: Stage, oval: Oval, band: number, time: number, seed: number) {
  const race = Math.floor(time / RACE);
  const since = time % RACE;
  for (let i = 0; i < RUNNERS; i++) {
    const own = seed * 64 + race * RUNNERS + i;
    const pace = RUNS - SLOWER * Math.floor(stage.dice(own, 145) * RUNNERS);
    // They get up from the line, and are at full speed a little later.
    const gone = since < BURST ? (pace * since ** 2) / (2 * BURST) : pace * (since - BURST / 2);
    const { x, y, angle } = oval.after(gone, ((i + 0.5) / RUNNERS - 0.5) * band);
    const shirt = TEAMS[(i * 5 + race * 3 + 1) % TEAMS.length]![0];
    const step = since > 0.3 ? stage.beat(7, stage.dice(own, 143)) & 3 : undefined;
    uniformed(stage, [shirt, 0xf4f0e4, 0x5a4030], x, y, angle, step, false, `runs${own}`);
  }
}
