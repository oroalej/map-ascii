/**
 * The billboards beside the streets and on the roofs (SPEC.md §4 "Billboards"): on a map that leans they stand
 * up, and from right above one is its top (drawings/board-top.ts). Nobody simulates them. In a storm their tarps are
 * rolled down in time, hold, or tear off at a gust and fly away; which, and where to, is hashed.
 */
import { utilitySeed, type BillboardLook } from '@atlas/shared';
import type { Drawing } from '../drawings/frame';
import { boxOf, steady, type Character } from '../drawings/board-top';
import { drawUprights, tileAround, Uprights } from '../drawings/upright';
import { gustAt } from '../life/gusts';
import { postsOf, type Board as Standing } from '../drawings/pole-shadows';
import type { LngLatBounds } from '../life/procession';
import type { Meters } from '../life/sky';
import type { Shine } from '../screens/sources';
import type { SightScene } from '../storm/sights';
import { metersOf, placeOf } from '../storm/below';
import { ADS, adOf, BOARD_PICTURES } from './ads';
import { raiseBoard, sizeOf, STEEL, waysOf, type Side, type Tarp, type Tarps } from './raise';

export const TORN = {
  /** Of so many boards in 1 the tarps are rolled down before the worst, and of so many one tears. */
  rolled: 0.3,
  tears: 0.45,
  /** Within so long of a storm's start they are rolled down, and how long that takes, s. */
  begins: 25,
  rolls: 9,
  /** So long after it, new ones are pulled up, s. */
  mends: [40, 120],
  /** From how close one goes, and how long it has to be in view; from which gust on, or after so long, s. */
  zoom: 18,
  first: 5,
  gust: 0.5,
  waits: 12,
  /** How long until the next one does, s. */
  next: 30,
  /** How long it flaps before one side is loose, and how long it hangs by the other, s. */
  flaps: 1.8,
  hangs: 3.2,
  /** How fast it flies, m/s, how far, how much higher it gets, m, and how often it turns over in a second. */
  speed: 9,
  far: [22, 40],
  soars: 4,
  turns: 0.35,
  /** How much of it is left to lie on the ground, along and across, m. */
  heap: [6, 4],
  /** Nobody may be so near to where it comes down, m. */
  clear: 7,
} as const;
/** How long after a storm all of them have new tarps, s. */
const ALL_MENDED = TORN.mends[1] + TORN.rolls;
/** From which gust on a tarp waves, and is heard; how often its waves move on in a second; and for how long after a click, s. */
const WAVE = { from: 0.22, heard: 0.6, rate: 5, quiet: 7, click: 1.6 } as const;
/**
 * What its lamps throw back off a tarp onto the ground before it by night: how far, m, and how bright,
 * from up to so high, m, and fainter from higher up; and how much of it has the color of the lamps and not of the ad.
 */
export const GLOW = { reach: 24, bright: 0.6, near: 9, lamps: 0.45, lamp: [1, 0.93, 0.8] } as const;
/** From how far out of view a tarp can still fly into it, m. */
const MARGIN = 60;

export type BoardScene = Pick<SightScene, 'time' | 'gustOffset' | 'anchor' | 'agents' | 'storm'> & {
  // prettier-ignore
  zoom: number;
  /** How wide and tall a character is there, m. */
  character: Character;
  wind: SightScene['wind'] | undefined;
  bounds: LngLatBounds;
  /** With reduced motion nothing of them moves, and no storm does anything to them. */
  still?: boolean;
  /** It has no power there. */
  dark: (at: readonly [number, number]) => boolean;
};
export type BoardSound = 'flaps' | 'tears' | 'lands';
export type BoardHeard = { did: BoardSound; at: readonly [number, number] };

type Board = Omit<BillboardLook, 'id' | 'width' | 'low' | 'top' | 'foot'> &
  ReturnType<typeof sizeOf> &
  Standing & {
    id: string;
    nth: number;
    /** Tears off since then, from that side, over there; and what of it has been heard. */
    torn?: { since: number; side: Side; to: Meters; heard: number } | undefined;
    /** What it does in the storm that blows, or has blown until lately. */
    fate?: 'rolled' | 'holds' | 'tears' | undefined;
    /** In view since then. */
    seen?: number | undefined;
    /** Was clicked then, and was last heard. */
    pressed: number;
    heard: number;
    /** How many tarps either side has had. */
    had: [number, number];
  };
const share = (id: string) => utilitySeed(id) / 0x1_0000_0000;
const within = ([from, to]: readonly [number, number], by: number) => from + (to - from) * by;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

export class Billboards {
  /** Something of them moves as fast as the wind. */
  lively = false;
  private readonly boards: Board[];
  private readonly list = new Uprights(BOARD_PICTURES, false, true);
  private key = '';
  private shown: readonly Board[] = [];
  /** What those near the view throw on the ground after dark (screens/sources.ts), the same until their tarps change. */
  glow: readonly Shine[] = [];
  /** Where those that stand on the ground have their posts, for the shadows in headlights: always the same ones. */
  readonly posts: readonly (readonly [number, number])[];
  /** How many storms there have been. */
  private nth = 0;
  /** When the storm began, and when it was over. */
  private storm: { since: number; over?: number } | undefined;
  private nextTear = 0;
  /** When it was last stepped on. */
  private last = -Infinity;

  constructor(
    looks: readonly BillboardLook[],
    private readonly seed: number,
  ) {
    this.boards = looks.map((look, nth) => {
      const size = sizeOf(look);
      return {
        ...look,
        ...size,
        along: waysOf(look).along,
        half: size.width / 2,
        posts: (size.width / 2) * STEEL.posts,
        nth,
        pressed: -9,
        heard: -99,
        had: [0, 0],
      };
    });
    this.posts = this.boards.filter(({ foot }) => !foot).flatMap(postsOf);
  }

  /** Those that stand in or near the view, for what they shade (drawings/pole-shadows.ts). */
  get standing(): readonly Standing[] {
    return this.shown;
  }
  get any() {
    return this.shown.length > 0;
  }

  /** On to this moment, and what is heard of it. Without a `scene` there are none. */
  step(scene: BoardScene | undefined): BoardHeard[] {
    this.lively = false;
    if (!scene) {
      this.shown = [];
      this.glow = [];
      this.key = '';
      return [];
    }
    const { time } = scene;
    this.weather(scene);
    this.shown = this.boards.filter(({ at }) => near(at, scene.bounds, MARGIN));
    for (const board of this.boards)
      if (near(board.at, scene.bounds)) board.seen ??= time;
      else board.seen = undefined;
    const heard: BoardHeard[] = [];
    const poses = this.shown.map((board) => {
      const at = metersOf(scene.anchor, board.at);
      const gust = scene.wind ? gustAt(at, scene.gustOffset, scene.wind.dir) : 0;
      if (scene.storm && !scene.still) this.tear(board, scene, at, gust);
      this.hear(board, scene, gust, heard);
      const powered = !scene.dark(board.at);
      return { board, powered, tarps: this.tarpsOf(board, scene, gust) };
    });
    this.last = time;
    const character = steady(scene.character);
    const key = JSON.stringify([
      character,
      poses.map(({ board, powered, tarps }) => [board.id, powered, tarps]),
    ]);
    if (key !== this.key) {
      this.key = key;
      const [first] = this.shown;
      if (first) this.list.begin(tileAround({ lng: first.at[0], lat: first.at[1] }));
      for (const { board, powered, tarps } of poses)
        raiseBoard(this.list, board, tarps, powered, character);
      this.glow = poses.flatMap(({ board, powered, tarps }) =>
        powered ? glowOf(board, tarps) : [],
      );
    }
    return heard;
  }

  draw: Drawing = (gl, programs, targets, frame) => {
    // A flat map has nobody behind them to be told where they are seen.
    if (this.shown.length) drawUprights(this.list, !!frame.shown, gl, programs, targets, frame);
  };

  within([west, south, east, north]: LngLatBounds) {
    return this.shown.some(({ at: [lng, lat] }) => lng > west && lng < east && lat > south && lat < north); // prettier-ignore
  }

  /** The one with tarps that stands there, or `slack` m beside it: of two over each other, the first. */
  at(
    place: readonly [number, number],
    anchor: SightScene['anchor'],
    slack: number,
    character: Character,
  ) {
    const [x, y] = metersOf(anchor, place);
    return this.shown.find((board) => {
      if (board.empty) return false;
      const [bx, by] = metersOf(anchor, board.at);
      const { along, out } = waysOf(board);
      const [dx, dy] = [x - bx, y - by];
      const { half, deep } = boxOf(board.half, character);
      return (
        Math.abs(dx * along[0] + dy * along[1]) < half + slack &&
        Math.abs(dx * out[0] + dy * out[1]) < Math.max(1.5, deep) + slack
      );
    });
  }

  /** It was clicked: its tarps wave for a moment, with those of the one over it. */
  press(board: { at: readonly [number, number] }, time: number) {
    const [lng, lat] = board.at;
    for (const own of this.shown) if (own.at[0] === lng && own.at[1] === lat) own.pressed = time;
  }

  /** A storm comes or is over; and once it is, long enough, all is as it was, with new ads. */
  private weather({ storm, time, still }: BoardScene) {
    if (still) {
      for (const board of this.boards) this.mend(board);
      this.storm = undefined;
    } else if (storm && this.storm?.over !== undefined && time < this.storm.over + ALL_MENDED) {
      // It blows up again before all is mended: what is as it left it stays so.
      for (const board of this.boards)
        if (time > this.mendsAt(board)) {
          this.mend(board);
          board.fate = 'holds';
        }
      delete this.storm.over;
      this.nextTear = Math.max(this.nextTear, time + TORN.first);
    } else if (storm && (!this.storm || this.storm.over !== undefined)) {
      for (const board of this.boards) this.mend(board);
      this.storm = { since: time };
      this.nth++;
      for (const board of this.boards) {
        if (board.empty) continue;
        const dice = share(`${this.nth}/${board.id}/${this.seed}`);
        board.fate = dice < TORN.rolled ? 'rolled' : dice < TORN.rolled + TORN.tears ? 'tears' : 'holds'; // prettier-ignore
      }
      this.nextTear = time + TORN.first;
    } else if (!storm && this.storm) {
      // It may have been over for long, if nobody has looked since.
      this.storm.over ??= Math.min(time, this.last);
      if (time > this.storm.over + ALL_MENDED) for (const board of this.boards) this.mend(board);
    }
  }
  private mend(board: Board) {
    if (board.torn) board.had[board.torn.side]++;
    board.torn = board.fate = undefined;
  }

  /** When new tarps are pulled up on it, once the storm is over. */
  private mendsAt({ id }: Board) {
    return (this.storm?.over ?? Infinity) + within(TORN.mends, share(`${id}/rolls`));
  }

  /** One of those that are to tear does, on the side that is seen, where it comes down on nobody. */
  private tear(board: Board, scene: BoardScene, at: Meters, gust: number) {
    const { time, zoom, wind, bounds, anchor, agents } = scene;
    // Only one that is in view, or nobody would see it go.
    if (board.fate !== 'tears' || board.torn || !wind || zoom < TORN.zoom || board.seen === undefined) return; // prettier-ignore
    const waited = time - Math.max(board.seen + TORN.first, this.nextTear);
    if (waited < 0 || (gust < TORN.gust && waited < TORN.waits)) return;
    const middle = metersOf(anchor, [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
    const { out } = waysOf(board);
    const side: Side = (middle[0] - at[0]) * out[0] + (middle[1] - at[1]) * out[1] > 0 ? 0 : 1;
    if (side && board.single) return;
    const people = agents.map(({ lng, lat }) => metersOf(anchor, [lng, lat]));
    const dice = share(`${this.seed}/${board.id}/way`);
    const to = [0, 0.4, 0.8, 0.2, 0.6]
      .map((by): Meters => {
        const far = within(TORN.far, (dice + by) % 1);
        return [at[0] + wind.dir[0] * far, at[1] + wind.dir[1] * far];
      })
      .find(([x, y]) => people.every(([px, py]) => Math.hypot(px - x, py - y) > TORN.clear));
    if (!to) return;
    board.torn = { since: time, side, to, heard: 0 };
    this.nextTear = time + TORN.next;
  }

  private hear(board: Board, scene: BoardScene, gust: number, heard: BoardHeard[]) {
    const { time, storm, anchor } = scene;
    const { torn } = board;
    if (torn) {
      const flight = flightOf(torn.to, metersOf(anchor, board.at));
      const steps = [0, TORN.flaps, TORN.flaps + TORN.hangs, TORN.flaps + TORN.hangs + flight];
      const did = (['flaps', 'tears', 'flaps', 'lands'] as const)[torn.heard];
      if (!did || time < torn.since + steps[torn.heard]!) return;
      torn.heard++;
      // Long over: it was out of view, or the city was.
      if (time > torn.since + steps.at(-1)! + 2) return;
      heard.push({ did, at: did === 'lands' ? placeOf(anchor, torn.to) : board.at });
    } else if (
      storm &&
      !board.empty &&
      gust > WAVE.heard &&
      board.seen !== undefined &&
      time > board.heard + WAVE.quiet &&
      this.upOf(board, time) === 1
    ) {
      // prettier-ignore
      board.heard = time;
      heard.push({ did: 'flaps', at: board.at });
    }
  }

  /** How much of its tarps is up: they are rolled down in a storm, and pulled up after it. */
  private upOf(board: Board, time: number): number {
    if (board.fate !== 'rolled' || !this.storm) return 1;
    const { since, over } = this.storm;
    const dice = share(`${board.id}/rolls`);
    if (over !== undefined) return clamp((time - this.mendsAt(board)) / TORN.rolls);
    return 1 - clamp((time - since - TORN.begins * dice) / TORN.rolls);
  }

  private tarpsOf(board: Board, scene: BoardScene, gust: number): Tarps {
    const { time, storm, anchor, wind } = scene;
    const up = this.upOf(board, time);
    const waves =
      time < board.pressed + WAVE.click ||
      (storm && gust > WAVE.from) ||
      (!!board.torn && time < board.torn.since + TORN.flaps);
    const wave = waves && !scene.still ? Math.floor(time * WAVE.rate) % 3 : undefined;
    const sides: Side[] = board.empty ? [] : board.single ? [0] : [0, 1];
    const [front, back] = sides.map((side): Tarp => {
      // Its two sides, and its neighbors, have others.
      const ad = adOf(board.nth * 3 + side * 4 + board.had[side] + Math.floor(ADS.length * share(`${this.seed}/ads`))); // prettier-ignore
      if (board.torn?.side !== side)
        return { ad, ...(wave !== undefined && { wave }), ...(up < 1 && { up: Math.round(up * 24) / 24 }) }; // prettier-ignore
      const age = time - board.torn.since;
      // A new one comes up, and the old one is gone.
      const mends = clamp((time - this.mendsAt(board)) / TORN.rolls);
      if (mends > 0) return { ad: adOf(ad + 1), up: Math.round(mends * 24) / 24 };
      if (age < TORN.flaps) return { ad, ...(wave !== undefined && { wave }) };
      const at = metersOf(anchor, board.at);
      const { loose, moves } = looseAt(board, at, board.torn, age - TORN.flaps, wind?.dir ?? [1, 0]); // prettier-ignore
      this.lively ||= moves && time > this.last;
      const flaps = Math.floor(time * WAVE.rate);
      return {
        ad,
        ...(moves && { wave: flaps % 3 }),
        ...(age >= TORN.flaps + TORN.hangs && { torn: storm && gust > WAVE.from ? ((flaps % 2) as 0 | 1) : 0 }), // prettier-ignore
        loose,
      };
    });
    return [front, back];
  }
}

/** The light that comes off its tarps, to either side: none off one that is rolled down or gone. */
function glowOf(board: Board, tarps: Tarps): Shine[] {
  const { out } = waysOf(board);
  const { at, half, low, top } = board;
  const high = (low + top) / 2;
  return tarps.flatMap((tarp, side): Shine[] => {
    if (!tarp || tarp.loose || tarp.torn !== undefined) return [];
    const bright = GLOW.bright * (tarp.up ?? 1) * Math.min(1, GLOW.near / high);
    if (bright < 0.05) return [];
    const { ink } = ADS[tarp.ad]!;
    const color = [ink >> 16, (ink >> 8) & 255, ink & 255].map((one, i) => within([one / 255, GLOW.lamp[i]!], GLOW.lamps)); // prettier-ignore
    const way = side ? ([-out[0], -out[1]] as const) : out;
    return [{ at, way, half, reach: GLOW.reach, high, bright, colors: [color, color] }];
  });
}

/** How long it is in the air that comes down there, s. */
const flightOf = (to: Meters, at: Meters) =>
  Math.hypot(to[0] - at[0], to[1] - at[1]) / TORN.speed + 0.6;

/** Where a tarp is `age` s after one of its sides came loose: it hangs by the other, flies, and lies there. */
export function looseAt(
  board: Pick<BillboardLook, 'facing' | 'width' | 'low' | 'top'>,
  at: Meters,
  { to, side }: { to: Meters; side: Side },
  age: number,
  wind: Meters,
): { loose: NonNullable<Tarp['loose']>; moves: boolean } {
  const { width, low, top } = sizeOf(board);
  const { along, out: ahead } = waysOf(board);
  const faces: Meters = side ? [-ahead[0], -ahead[1]] : [ahead[0], ahead[1]];
  const tall = top - low;
  // As whoever is before that side has it, to the right.
  const right: Meters = side ? [-along[0], -along[1]] : [along[0], along[1]];
  if (age < TORN.hangs) {
    // Never into its frame, where it would be hidden.
    const against = Math.min(0, wind[0] * faces[0] + wind[1] * faces[1]);
    const blows = [0, 1].map((i) => wind[i]! - 2 * against * faces[i]!) as [number, number];
    // It holds on by its edge to windward, and streams out from there: farther with every slap.
    const down = right[0] * blows[0] + right[1] * blows[1] > 0;
    const from = down ? -width / 2 : width / 2;
    // Not all the way: with the wind toward or away from the eye there would be only its edge to see.
    const out = clamp(age / 0.7) * (0.5 + 0.2 * Math.sin(age * 9));
    const way = [0, 1].map((i) => (down ? 1 : -1) * right[i]! * (1 - out) + blows[i]! * out) as [number, number]; // prettier-ignore
    const long = Math.hypot(...way) || 1;
    const run = [0, 1].map((i) => (way[i]! / long) * width * (1 - 0.15 * out)) as [number, number];
    const lifts = 1.5 * Math.sin(age * 7) * out;
    const edge: Meters = [right[0] * from, right[1] * from];
    return {
      moves: true,
      // Its picture runs from its left side to its right one still.
      loose: down
        ? { corner: [...edge, low], along: [...run, lifts], up: [0, 0, tall] }
        : { corner: [edge[0] + run[0], edge[1] + run[1], low + lifts], along: [-run[0], -run[1], -lifts], up: [0, 0, tall] }, // prettier-ignore
    };
  }
  const way: Meters = [to[0] - at[0], to[1] - at[1]];
  const share = clamp((age - TORN.hangs) / flightOf(to, at));
  if (share >= 1) {
    const [long, wide] = TORN.heap;
    return {
      moves: false,
      loose: { corner: [way[0] - long / 2, way[1] + wide / 2, 0], along: [long, 0, 0], up: [0, -wide, 0], lies: true }, // prettier-ignore
    };
  }
  // It gathers way, tumbles over and over, crumples, and comes down.
  const gone = share ** 1.3;
  const middle = [way[0] * gone, way[1] * gone];
  const high = (low + tall / 2) * (1 - share ** 2) + TORN.soars * Math.sin(Math.PI * share);
  const turn = 2 * Math.PI * TORN.turns * (age - TORN.hangs);
  const [long, wide] = [width * (1 - 0.45 * share), tall * (1 - 0.45 * share)];
  const yaw = Math.atan2(right[1], right[0]) + 0.8 * turn;
  const run: Meters = [Math.cos(yaw) * long, Math.sin(yaw) * long];
  const over: [number, number, number] = [
    Math.sin(yaw) * Math.sin(turn) * wide,
    -Math.cos(yaw) * Math.sin(turn) * wide,
    Math.cos(turn) * wide * 0.6,
  ];
  return {
    moves: true,
    loose: {
      corner: [middle[0]! - (run[0] + over[0]) / 2, middle[1]! - (run[1] + over[1]) / 2, Math.max(0.2, high - Math.abs(over[2]) / 2 - Math.min(0, over[2]))], // prettier-ignore
      along: [...run, 0],
      up: over,
    },
  };
}

/** Whether a board stands in a view, or so many m beside it. What leans, leans outward. */
function near(
  [lng, lat]: readonly [number, number],
  [west, south, east, north]: LngLatBounds,
  by = 0,
) {
  // prettier-ignore
  const up = by / 111_320,
    across = up / Math.cos((lat * Math.PI) / 180);
  return lng > west - across && lng < east + across && lat > south - up && lat < north + up;
}
