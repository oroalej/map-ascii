/**
 * What the gusts of a storm carry over the city (SPEC.md §4 "Storms"): leaves and twigs from under the
 * trees, scraps of paper from the streets. A character each, that goes up as a gust reaches it
 * (life/gusts.ts, the same gusts that bend the crowns), tumbles along with it, and lies where it is
 * once the gust is past, until the next one takes it or it is gone. So one sees the wind go by.
 */
import { ramp } from '../characters';
import { sample } from '../life/exhaust';
import { gustAt } from '../life/gusts';
import { LampState } from '../life/lights';
import type { Meters } from '../life/sky';
import { between, faded } from '../touch/ink';
import type { Patch } from '../touch/ground';
import type { LiveTouch } from '../touch/touches';
import { type Below, inWindow, metersOf, placeOf } from './below';
import type { Sight, SightScene } from './sights';

export const LITTER = {
  /** The most of it at once, and one for so many m² of the view. */
  most: 90,
  each: 34,
  /** How much of that a gusty wind has that is no storm, at its hardest; and from how hard a wind on, up to where. */
  gusty: 0.4,
  winds: [0.95, 1.2],
  /** From how close there is some, and all of it, zoom. */
  zooms: [17.4, 18.3],
  /** How many places are looked at in a second for something to fly from; how far apart they are, m, and at most how many. */
  looks: 170,
  apart: 3,
  places: 6000,
  /** How hard a gust has to blow to take something along, 0-1, and when it lets go of it. */
  lifts: [0.25, 0.55],
  drops: 0.12,
  /**
   * How fast it flies, m/s: just carried, and at a gust's crest; and how fast it takes that up, 1/s, in
   * the open and before a wall.
   */
  speeds: [4.5, 9],
  takes: 3.2,
  turns: 8,
  /** How fast it sways from side to side, m/s, and how often in a second; and how many m it goes for each time over. */
  sways: 1.9,
  often: [0.28, 0.6],
  over: 1.1,
  /** From how far off a house turns it, m, and by how much, rad; and how much of it that sends up and over. */
  sees: 3.6,
  round: [0.8, 1.6],
  climbs: 0.35,
  /** How long it takes to be seen as it goes up, s. */
  rises: 0.24,
  /** How long it lies there before it is gone, s, of which it fades for so long. */
  lies: [3.5, 9],
  fades: 1.6,
  /** How far beyond the view it still counts, m; and how far the light of a streetlight reaches. */
  past: 5,
  lamp: 9,
} as const;

/** Where the wind goes round in a corner between houses, and takes some of it round with it. */
export const EDDY = {
  most: 2,
  /**
   * How many go round, one more every so many s; for how long, s, how far from the middle, m, and how
   * long once round takes, s.
   */
  leaves: [7, 10],
  joins: 0.13,
  seconds: [3.5, 6],
  radius: [0.7, 1.6],
  round: 1.25,
  /** How hard the gust has to be for one; how long until the next, s; how far apart two are, and how far off a wall may be, m. */
  gust: 0.45,
  every: 3,
  apart: 15,
  wall: 4.5,
  /** It is dragged along a little, m/s. */
  drifts: 0.35,
} as const;

/** How each tumbles, the last as it lies, and its colors: nothing else here is as bright a green or yellow. */
const KINDS = {
  leaf: { turns: "~*',~,", colors: [0x9bee3f, 0x74dc48, 0xcdf542] },
  dry: { turns: "*~',-,", colors: [0xffc63d, 0xe8953a, 0xc97b3a] },
  twig: { turns: '-\\|-~-', colors: [0xb98a58] },
  scrap: { turns: '=-"~"=', colors: [0xdfe3e6, 0xb9d3e6] },
} as const;
type Kind = keyof typeof KINDS;
/** What there is to take from under trees, from a lawn or a field, and from a street or a yard. */
const FROM: Record<'crown' | 'grass' | 'street', readonly (readonly [Kind, number])[]> = {
  crown: [['leaf', 0.72], ['dry', 0.2], ['twig', 0.08]], // prettier-ignore
  grass: [['leaf', 0.45], ['dry', 0.45], ['twig', 0.1]], // prettier-ignore
  street: [['scrap', 0.24], ['dry', 0.4], ['leaf', 0.26], ['twig', 0.1]], // prettier-ignore
};
/** How readily something flies from there. */
const LOOSE = { crown: 1, grass: 0.45, street: 0.3 } as const;

type Source = { x: number; y: number; from: keyof typeof FROM };
/** One piece of it. It is drawn as it is, so there is one object for as long as it flies. */
type Piece = LiveTouch & {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: Kind;
  color: number;
  /** Its own, 0-1: how fast it is, which way round a house, and where in its turns. */
  own: number;
  /** Above the roofs. */
  aloft: boolean;
  /** Since when it has lain there, and until when, s; it flies as long as there is none. */
  lain: number | undefined;
  lies: number;
  /** It came down in a crown, and not on the ground. */
  caught: boolean;
  /** How often it has turned over. */
  turned: number;
  glyph: string;
  ink: number;
  eddy: Eddy | undefined;
};
type Eddy = {
  x: number;
  y: number;
  until: number;
  turns: 1 | -1;
  /** How many more it will take up, and when the next one, s. */
  left: number;
  next: number;
};

const pick = <T>(of: readonly T[], share: number) => of[Math.floor(share * of.length)]!;
function kindFrom(from: keyof typeof FROM, share: number): Kind {
  let left = share;
  for (const [kind, part] of FROM[from]) if ((left -= part) < 0) return kind;
  return FROM[from][0]![0];
}
/** What of `FROM` the ground is, if anything flies from it: not from roofs, nor from water. */
function sourceAt(patch: Patch, x: number, y: number): Source['from'] | undefined {
  const kind = patch.kindAt(x, y);
  if (kind === 'crown' || kind === 'grass') return kind;
  return kind || !patch.classAt(x, y) ? undefined : 'street';
}

/** How much of `LITTER.most` flies in this wind, seen from here. */
export function shareOf({ storm, wind, camera }: Pick<SightScene, 'storm' | 'wind' | 'camera'>) {
  const blows = storm ? 1 : LITTER.gusty * ramp(wind?.strength ?? 0, LITTER.winds);
  return blows * ramp(camera.zoom, LITTER.zooms);
}

export class Litter implements Sight {
  private pieces: Piece[] = [];
  private eddies: Eddy[] = [];
  private serial = 0;
  private time = 0;
  private looked = 0;
  private eddied = -Infinity;
  /** Of the ground that was read last: where something can fly from, and where the wind goes round. */
  private sources: Source[] = [];
  private corners: Meters[] = [];
  private of = 0;
  private lamps: Meters[] = [];
  private lampsAt = -Infinity;

  constructor(
    private readonly below: Pick<Below, 'lie' | 'window'>,
    private readonly seed: number,
  ) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { wind, gustOffset, night, now, lively } = scene;
    const dt = Math.min(0.25, Math.max(0, scene.dt));
    this.time += dt;
    const { lie } = this.below;
    const share = shareOf(scene);
    if (!lively || !lie || !wind || (!share && !this.pieces.length)) {
      if (this.pieces.length) this.clear();
      return this.pieces;
    }
    if (this.of !== lie.serial) this.survey(lie.serial);
    if (night > 0.4 && now - this.lampsAt > 1000) this.light(scene);
    const gust = (at: Meters) => gustAt(at, gustOffset, wind.dir);
    this.whirl(gust, dt, wind.dir);
    const [across, down] = this.below.window.reach;
    this.raise(Math.min(LITTER.most, (4 * across * down) / LITTER.each) * share, gust, dt);
    this.pieces = this.pieces.filter((piece) => this.move(piece, gust, wind.dir, dt));
    for (const piece of this.pieces) this.dress(piece, scene);
    return this.pieces;
  }

  private dice(tag: number, serial = this.serial) {
    return sample(this.seed, serial, tag);
  }

  /** Looks over the ground that has just been read. */
  private survey(serial: number) {
    this.of = serial;
    const { patch, at, reach } = this.below.lie!;
    this.sources = [];
    const corners: Meters[] = [];
    const apart = Math.max(LITTER.apart, Math.sqrt((4 * reach[0] * reach[1]) / LITTER.places));
    const roof = (x: number, y: number) => patch.kindAt(x, y) === 'building';
    for (let i = 0, y = -reach[1]; y < reach[1]; y += apart)
      for (let x = -reach[0]; x < reach[0]; x += apart, i++) {
        const [px, py] = [x + apart * sample(this.seed, i, 1), y + apart * sample(this.seed, i, 2)];
        const from = sourceAt(patch, px, py);
        if (!from) continue;
        this.sources.push({ x: at[0] + px, y: at[1] + py, from });
        if (from !== 'street') continue;
        // Room for it to go round, with a wall to the one side of it and to the other.
        const free = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => {
          const turn = (k * Math.PI) / 4;
          return !patch.kindAt(px + 2 * Math.cos(turn), py + 2 * Math.sin(turn));
        });
        const { wall } = EDDY;
        if (
          free &&
          roof(px - wall, py) !== roof(px + wall, py) &&
          roof(px, py - wall) !== roof(px, py + wall)
        )
          corners.push([at[0] + px, at[1] + py]);
      }
    this.corners = corners;
  }

  private light({ fixtures, anchor, now }: SightScene) {
    this.lampsAt = now;
    this.lamps = fixtures().flatMap((fixture) => {
      if (fixture.kind !== 'streetlight' || fixture.out || fixture.state === LampState.dead)
        return [];
      const at = metersOf(anchor, fixture.tip);
      // Only those that light any of it: there are hundreds beyond the view.
      return inWindow(this.below.window, at, -2 * LITTER.lamp) ? [at] : [];
    });
  }
  private lit({ x, y }: Piece) {
    return this.lamps.some(([lx, ly]) => (lx - x) ** 2 + (ly - y) ** 2 < LITTER.lamp ** 2);
  }

  private piece(x: number, y: number, from: keyof typeof FROM): Piece {
    this.serial++;
    const kind = kindFrom(from, this.dice(3));
    const piece: Piece = {
      id: this.serial,
      age: 0,
      seconds: Infinity,
      at: [0, 0],
      layer: 'over',
      draw: ({ mark }) => mark(piece.glyph, 0, 0, piece.ink),
      ...{ x, y, vx: 0, vy: 0, kind },
      color: pick(KINDS[kind].colors, this.dice(4)),
      own: this.dice(5),
      aloft: from === 'crown' && this.dice(6) < 0.5,
      lain: undefined,
      lies: between(LITTER.lies, this.dice(7)),
      caught: false,
      turned: 9 * this.dice(17),
      glyph: ' ',
      ink: 0,
      eddy: undefined,
    };
    return piece;
  }

  /** New ones, where a gust blows just now, until there are `most`. */
  private raise(most: number, gust: (at: Meters) => number, dt: number) {
    this.looked += LITTER.looks * dt;
    const { sources, pieces } = this;
    for (; this.looked >= 1; this.looked--) {
      this.serial++;
      if (pieces.length >= most || !sources.length) continue;
      const { x, y, from } = pick(sources, this.dice(8));
      if (this.dice(9) >= LOOSE[from]) continue;
      const at: Meters = [x + 2 * this.dice(10) - 1, y + 2 * this.dice(11) - 1];
      if (
        inWindow(this.below.window, at, -LITTER.past) &&
        gust(at) > between(LITTER.lifts, this.dice(12))
      )
        pieces.push(this.piece(...at, from));
    }
  }

  /** Has the wind go round in a corner as a gust gets there. */
  private whirl(gust: (at: Meters) => number, dt: number, dir: Meters) {
    this.eddies = this.eddies.filter((eddy) => {
      eddy.x += EDDY.drifts * dir[0] * dt;
      eddy.y += EDDY.drifts * dir[1] * dt;
      if (eddy.left && this.time >= eddy.next) {
        eddy.next += EDDY.joins;
        const piece = this.piece(eddy.x, eddy.y, eddy.left-- % 3 ? 'crown' : 'street');
        this.pieces.push(Object.assign(piece, { eddy, aloft: false }));
      }
      return this.time < eddy.until;
    });
    if (this.eddies.length >= EDDY.most || this.time - this.eddied < EDDY.every) return;
    if (!this.corners.length || !this.pieces.length) return;
    this.serial++;
    const at = pick(this.corners, this.dice(13));
    if (!inWindow(this.below.window, at, 3) || gust(at) < EDDY.gust) return;
    if (this.eddies.some(({ x, y }) => Math.hypot(x - at[0], y - at[1]) < EDDY.apart)) return;
    this.eddied = this.time;
    this.eddies.push({
      ...{ x: at[0], y: at[1] },
      until: this.time + between(EDDY.seconds, this.dice(14)),
      turns: this.dice(15) < 0.5 ? 1 : -1,
      left: Math.round(between(EDDY.leaves, this.dice(16))),
      next: this.time,
    });
  }

  /** `dt` seconds on. False once it is gone. */
  private move(piece: Piece, gust: (at: Meters) => number, dir: Meters, dt: number): boolean {
    piece.age += dt;
    const { patch, at } = this.below.lie!;
    const kindAt = (x: number, y: number) => patch.kindAt(x - at[0], y - at[1]);
    if (piece.eddy) {
      const { eddy } = piece;
      if (this.time < eddy.until) {
        // It widens as the wind gets into the corner.
        const radius = between(EDDY.radius, piece.own) * (0.35 + 0.65 * Math.min(1, piece.age));
        const turn =
          eddy.turns * 2 * Math.PI * (piece.age / EDDY.round + piece.id * 0.382) * (1.25 - 0.4 * piece.own); // prettier-ignore
        const [x, y] = [eddy.x + radius * Math.cos(turn), eddy.y + radius * Math.sin(turn)];
        if (piece.age > dt) [piece.vx, piece.vy] = [(x - piece.x) / dt, (y - piece.y) / dt];
        [piece.x, piece.y] = [x, y];
        piece.turned += (radius * 2 * Math.PI * dt) / EDDY.round / LITTER.over;
        return true;
      }
      piece.eddy = undefined;
    }
    const blows = gust([piece.x, piece.y]);
    const { lifts, speeds, takes, turns, sways, often, drops, sees, round, climbs } = LITTER;
    if (piece.lain !== undefined) {
      if (blows < between(lifts, piece.own)) return piece.age - piece.lain < piece.lies;
      piece.lain = undefined;
    }
    const roof = kindAt(piece.x, piece.y) === 'building';
    // Over a roof it goes on until it is past that.
    const speed = between(speeds, roof ? Math.max(0.3, blows) : blows) * (0.8 + 0.4 * piece.own);
    const calm = blows < drops && !roof;
    const sway =
      sways *
      Math.sin(2 * Math.PI * between(often, (piece.own * 13) % 1) * piece.age + 40 * piece.own);
    let share = Math.min(1, takes * dt);
    let [wx, wy] = calm ? [0, 0] : [dir[0] * speed - dir[1] * sway, dir[1] * speed + dir[0] * sway];
    if (!piece.aloft && !roof && !calm) {
      const way = Math.atan2(wy, wx);
      const blocked = (turn: number, ahead: number) =>
        kindAt(piece.x + ahead * Math.cos(way + turn), piece.y + ahead * Math.sin(way + turn)) ===
        'building';
      if (blocked(0, sees) || blocked(0, sees / 2)) {
        // It keeps to one side of it.
        const side = piece.own < 0.5 ? 1 : -1;
        const turn = round.find((turn) => !blocked(side * turn, sees / 2));
        if (turn === undefined || (piece.own * 7) % 1 < climbs) piece.aloft = true;
        else {
          [wx, wy] = [speed * Math.cos(way + side * turn), speed * Math.sin(way + side * turn)];
          share = Math.min(1, turns * dt);
        }
      }
    }
    piece.vx += (wx - piece.vx) * share;
    piece.vy += (wy - piece.vy) * share;
    piece.x += piece.vx * dt;
    piece.y += piece.vy * dt;
    // The slower it is, the slower it tumbles.
    piece.turned += (Math.hypot(piece.vx, piece.vy) * dt) / LITTER.over;
    if (calm && Math.hypot(piece.vx, piece.vy) < 0.7) {
      piece.lain = piece.age;
      piece.aloft = false;
      const on = kindAt(piece.x, piece.y);
      // What comes down on the water is soon gone with it, and in a crown among its leaves.
      piece.caught = on === 'crown';
      if (piece.caught || on === 'water') piece.lies = LITTER.fades;
    }
    return inWindow(this.below.window, [piece.x, piece.y], -LITTER.past);
  }

  /** How it looks in this frame. */
  private dress(piece: Piece, { anchor, night }: SightScene) {
    const { turns } = KINDS[piece.kind];
    const { lain } = piece;
    piece.at = placeOf(anchor, [piece.x, piece.y]);
    piece.glides = lain === undefined || piece.caught;
    piece.under = !piece.glides;
    piece.layer = piece.glides ? 'over' : 'flood';
    piece.glyph =
      lain !== undefined ? turns.at(-1)! : turns[Math.floor(piece.turned) % (turns.length - 1)]!;
    // It comes into sight and goes from it step by step.
    const { rises, fades } = LITTER;
    const left = lain === undefined ? piece.age / rises : (piece.lies - (piece.age - lain)) / fades;
    const dim = night > 0.4 && !this.lit(piece) ? 1 : 0;
    piece.ink = faded(piece.color, dim + (left < 0.5 ? 2 : left < 1 ? 1 : 0));
  }

  clear() {
    this.pieces = [];
    this.eddies = [];
    this.of = 0;
    this.sources = [];
    this.corners = [];
  }
}
