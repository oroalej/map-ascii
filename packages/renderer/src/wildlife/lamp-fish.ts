/**
 * The fish that gather round the lamp of a boat at night (wildlife/fishers.ts): small ones that swim
 * round and round in its light, all the same way, a few close to it and the rest in a wider round. Now
 * and then one of those close by turns its side to the light and flashes. A click there sends them
 * off, and they come back out of the dark one by one. Meters are east and north of the lamp.
 */
import type { Art } from '../drawings/stamps';
import { ringPart, RINGS } from '../life/rings';
import { sample } from '../life/exhaust';
import { between, easeOut, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { mixed } from './net';

export const SHOAL = {
  count: [7, 9],
  /** The rounds they swim: how far from the lamp, m, how fast, m/s, and one's share of the shoal. */
  rounds: [
    { far: 1.95, pace: 0.6, share: 0.35 },
    { far: 3.5, pace: 0.8, share: 0.65 },
  ],
  /** How far one keeps off its round, m, and how far that shifts. */
  off: 0.3,
  shifts: 0.25,
  /** m/s: darting, and off in a scare. */
  dart: 1.9,
  flees: 3.4,
  /** How long until one darts again, and how long it does, s. */
  darts: [6, 20],
  darting: 0.35,
  /** How soon it takes another way and pace, 1/s, and in a hurry. */
  turns: 2.4,
  hurries: 9,
  /** This far out, m, nobody sees them any more. */
  dark: 5.8,
  /** How long after the lamp is lit they come, and after a scare, s: one by one. */
  gather: [1.5, 14],
  back: [5, 10],
  /** How close to the lamp the cursor has to be, and how close to it they slip aside, m. */
  cursor: 2.5,
  aside: 1.8,
  /** How far from the lamp a click still scares them, m. */
  click: 4.5,
  /** How often one of those close by flashes, s, and for how long. */
  flashes: [3, 6],
  flash: 0.35,
} as const;
/**
 * Up to how much ground in a character, m, one is all of a fish, or only its head and back. In a single
 * character it would be a stray mark in the light, so further out there are none.
 */
const SIZES = { whole: 0.45, short: 1.12 } as const;
/**
 * From how much ground in a character on, m, those close to the lamp would hide it; and how many
 * characters across the round of the others is at least from its middle, so that it stays one.
 */
const FROM_AFAR = { close: 0.6, least: 4.6 } as const;
/** From the lamp out into the dark, and the side of one that flashes. */
const SILVER = [0xe2f4ff, 0xb6d9ec, 0x86aec6, 0x1a2934] as const;
const FLASH = 0xffffff,
  RING = 0xc9e6ff;
/** The ring that a fish leaves where it darted off: how wide it opens, m, and for how long, s. */
const BURST = { opens: 1.3, seconds: 1 } as const;

type Spot = { x: number; y: number };
type Fish = Spot & {
  seed: number;
  vx: number;
  vy: number;
  /** Which round it swims, how far out, m, and its place in it, radians from the east to the north. */
  round: 0 | 1;
  far: number;
  place: number;
  /** It is `round` the lamp, on its way out in a scare (`off`), or out in the `dark`. */
  mode: 'round' | 'off' | 'dark';
  /** When it is out of the dark again; and when it darts next, s. */
  until: number;
  darts: number;
  /** How many dice it has rolled. */
  rolls: number;
  /** Which of eight ways it is drawn, turning from the east to the north. */
  turn: number;
};
/** Where one was when it took fright, and when that was, s. */
type Burst = Spot & { at: number };

type Range = readonly [number, number];
const own = (seed: number, tag: number, range: Range = [0, 1]) =>
  between(range, sample(seed, tag, 501));
const roll = (fish: Fish, range: Range = [0, 1]) =>
  between(range, sample(fish.seed, fish.rolls++, 502));

/** What the light leaves of a color so far from the lamp, m. */
const lit = (colors: readonly number[], far: number, dark: number) => {
  const at = Math.min(colors.length - 1.001, Math.max(0, (far / dark) * (colors.length - 1)));
  return mixed(colors[Math.floor(at)]!, colors[Math.floor(at) + 1]!, at % 1);
};

/** What the shoal goes by in a step. */
export type Light = {
  clock: number;
  dt: number;
  /** Whether the lamp is lit and the water calm: else they leave. */
  stays: boolean;
  cursor: Spot | undefined;
  /** Whether there is water at a place. */
  wet: (at: Spot) => boolean;
};

export class Shoal {
  private readonly fish: Fish[];
  private bursts: Burst[] = [];
  private stayed: boolean;
  /** Which way round they all swim. */
  readonly sense: 1 | -1;
  /**
   * `there`: they have come already, or else they come to a lamp that is just being lit. `crowd`: the
   * share of them to show (quality.ts).
   */
  constructor(
    private readonly seed: number,
    clock: number,
    there: boolean,
    crowd = 1,
  ) {
    const count = Math.max(3, Math.round(own(seed, 0, SHOAL.count) * crowd));
    const close = Math.round(count * SHOAL.rounds[0].share);
    this.stayed = there;
    this.sense = own(seed, 1) < 0.5 ? 1 : -1;
    this.fish = Array.from({ length: count }, (_, i) => {
      const seed = Math.floor(sample(this.seed, i, 503) * 0x100000000);
      // Those of the wider round come first: from afar only they are shown.
      const round = i < count - close ? 1 : 0;
      const [at, of] = round ? [i, count - close] : [i - (count - close), close];
      const fish: Fish = {
        ...{ seed, round, rolls: 0, x: 0, y: 0, vx: 0, vy: 0, turn: 0 },
        far: SHOAL.rounds[round].far + SHOAL.off * (2 * own(seed, 0) - 1),
        // Spread round it, but not evenly.
        place: (2 * Math.PI * (at + 0.5 * own(seed, 2))) / of,
        mode: there ? 'round' : 'dark',
        until: there ? 0 : Infinity,
        darts: clock + between(SHOAL.darts, own(seed, 4)) * own(seed, 5),
      };
      const way = this.placeOf(fish, clock);
      [fish.x, fish.y] = [Math.cos(way) * fish.far, Math.sin(way) * fish.far];
      const pace = this.sense * SHOAL.rounds[round].pace;
      [fish.vx, fish.vy] = [-Math.sin(way) * pace, Math.cos(way) * pace];
      fish.turn = Math.round((Math.atan2(fish.vy, fish.vx) * 4) / Math.PI);
      return fish;
    });
  }

  get count(): number {
    return this.fish.length;
  }
  /** Where those are that can be seen. */
  get about(): readonly Readonly<Spot>[] {
    return this.fish.filter(({ mode }) => mode !== 'dark');
  }
  /** Whether any is on its way off in a scare. */
  get scared(): boolean {
    return this.fish.some(({ mode }) => mode === 'off');
  }
  /** Where round the lamp its own place is by now: they all go on, as far from each other as before. */
  private placeOf({ place, round }: Fish, clock: number) {
    const { far, pace } = SHOAL.rounds[round];
    return place + ((this.sense * pace) / far) * clock;
  }

  step(light: Light) {
    const { clock, dt, stays } = light;
    if (stays !== this.stayed) {
      this.stayed = stays;
      for (const fish of this.fish)
        if (fish.mode === 'dark') fish.until = stays ? clock + roll(fish, SHOAL.gather) : Infinity;
    }
    for (const fish of this.fish) this.move(fish, light);
    if (this.bursts.length)
      this.bursts = this.bursts.filter(({ at }) => clock - at < BURST.seconds + dt);
  }

  private move(fish: Fish, { clock, dt, stays, cursor, wet }: Light) {
    if (fish.mode === 'dark') {
      if (clock < fish.until || !stays) return;
      // From some side or other where there is water.
      for (let i = 0; i < 6; i++) {
        const way = 2 * Math.PI * roll(fish);
        [fish.x, fish.y] = [Math.cos(way) * SHOAL.dark, Math.sin(way) * SHOAL.dark];
        if (wet(fish)) break;
      }
      [fish.vx, fish.vy] = [-fish.x * 0.15, -fish.y * 0.15];
      fish.mode = 'round';
      fish.darts = clock + roll(fish, SHOAL.darts);
    }
    const far = Math.max(0.01, Math.hypot(fish.x, fish.y));
    const [ux, uy] = [fish.x / far, fish.y / far];
    if (far > SHOAL.dark + 0.05 && ux * fish.vx + uy * fish.vy > 0) {
      fish.until = stays ? clock + roll(fish, SHOAL.back) : Infinity;
      fish.mode = 'dark';
      return;
    }
    let [wx, wy]: [number, number] = [ux * SHOAL.flees, uy * SHOAL.flees];
    let soon: number = SHOAL.hurries;
    if (fish.mode === 'round') {
      const phase = 6.3 * own(fish.seed, 6);
      const likes = stays
        ? fish.far + SHOAL.shifts * Math.sin(clock * 0.23 + phase)
        : SHOAL.dark + 3;
      const pull = Math.max(-1.3, Math.min(1.3, (likes - far) * 0.9));
      // How far ahead of it its place is, radians: whoever is behind hurries, and nobody turns back.
      const gap = (this.placeOf(fish, clock) - Math.atan2(fish.y, fish.x)) * this.sense;
      const lags = stays ? Math.atan2(Math.sin(gap), Math.cos(gap)) : 0;
      const [tx, ty] = [-uy * this.sense + ux * pull, ux * this.sense + uy * pull];
      const darts = clock >= fish.darts;
      if (clock >= fish.darts + SHOAL.darting) fish.darts = clock + roll(fish, SHOAL.darts);
      const { pace: even } = SHOAL.rounds[fish.round];
      const pace = darts ? SHOAL.dart : even * (1 + Math.max(-0.5, Math.min(0.8, lags)));
      const per = pace / Math.hypot(tx, ty);
      [wx, wy] = [tx * per, ty * per];
      soon = darts ? SHOAL.hurries : SHOAL.turns;
      if (cursor && Math.hypot(cursor.x, cursor.y) < SHOAL.cursor + 0.5) {
        const [dx, dy] = [fish.x - cursor.x, fish.y - cursor.y];
        const near = Math.max(0.05, Math.hypot(dx, dy));
        const shy = Math.max(0, 1 - near / SHOAL.aside);
        wx += (dx / near) * shy * 2.6;
        wy += (dy / near) * shy * 2.6;
        soon += 4 * shy;
      }
    }
    const share = 1 - Math.exp(-soon * dt);
    fish.vx += (wx - fish.vx) * share;
    fish.vy += (wy - fish.vy) * share;
    fish.x += fish.vx * dt;
    fish.y += fish.vy * dt;
    // It keeps to the way it is drawn until it is well on another: else it would flicker in between.
    const way = (Math.atan2(fish.vy, fish.vx) * 4) / Math.PI;
    const turned = (((way - fish.turn + 4) % 8) + 8) % 8;
    if (Math.abs(turned - 4) > 0.68) fish.turn = Math.round(way);
  }

  /** The visitor clicked there: whether that scared them. */
  scare(clock: number, at: Spot): boolean {
    if (Math.hypot(at.x, at.y) > SHOAL.click) return false;
    let scared = false;
    for (const fish of this.fish) {
      if (fish.mode !== 'round') continue;
      const [dx, dy] = [fish.x - at.x, fish.y - at.y];
      const near = Math.max(0.05, Math.hypot(dx, dy));
      fish.mode = 'off';
      // Away from the click at first, and then out of the light.
      [fish.vx, fish.vy] = [(dx / near) * SHOAL.flees, (dy / near) * SHOAL.flees];
      this.bursts.push({ x: fish.x, y: fish.y, at: clock });
      scared = true;
    }
    return scared;
  }

  /** What is drawn of it, at places so many meters from the lamp; `place` says where those are. */
  touches(clock: number, wide: number, place: (at: Spot) => LiveTouch['at']): LiveTouch[] {
    if (wide > SIZES.short) return [];
    const touches: LiveTouch[] = [];
    const wider = Math.max(1, (FROM_AFAR.least * wide) / SHOAL.rounds[1].far);
    this.fish.forEach((fish, id) => {
      if (fish.mode === 'dark' || (wide > FROM_AFAR.close && !fish.round)) return;
      const at = place({ x: fish.x * wider, y: fish.y * wider });
      touches.push({
        ...{ id, at, seconds: Infinity, age: 0 },
        ...{ layer: 'water', glides: true, under: true, draw: (pen) => drawFish(pen, fish, clock) },
      });
    });
    this.bursts.forEach(({ x, y, at }, i) =>
      touches.push({
        ...{
          id: 100 + i,
          at: place({ x: x * wider, y: y * wider }),
          seconds: Infinity,
          age: clock - at,
        },
        ...{ layer: 'water', under: true, draw: drawBurst },
      }),
    );
    return touches;
  }
}

/**
 * One from above, by the way it swims, from the east round to the north: its head, its back and its
 * tail, which beats from one step to the other. A row is as high as two characters are wide, so one
 * that swims up or down has no more than its head and its back.
 */
const WHOLE: readonly (readonly [Art, Art])[] = [
  [[['~0>', 'cap']], [['-0>', 'cap']]],
  [[[' 0>', ' ap'], ['~  ', 'c  ']], [[' 0>', ' ap'], [',  ', 'c  ']]],
  [[['^', 'p'], ['0', 'a']], [['^', 'p'], ['0', 'a']]],
  [[['<0 ', 'pa '], ['  ~', '  c']], [['<0 ', 'pa '], ['  .', '  c']]],
  [[['<0~', 'pac']], [['<0-', 'pac']]],
  [[['  ~', '  c'], ['<0 ', 'pa ']], [["  '", '  c'], ['<0 ', 'pa ']]],
  [[['0', 'a'], ['v', 'p']], [['0', 'a'], ['v', 'p']]],
  [[['~  ', 'c  '], [' 0>', ' ap']], [["'  ", 'c  '], [' 0>', ' ap']]],
]; // prettier-ignore
const EAST: Art = [['0>', 'ap']],
  WEST: Art = [['<0', 'pa']];
const SHORT: readonly Art[] = [EAST, EAST, WHOLE[2]![0], WEST, WEST, WEST, WHOLE[6]![0], EAST];

function drawFish({ art, wide }: Pen, fish: Fish, clock: number) {
  const { x, y, vx, vy, seed, mode, round } = fish;
  const turn = ((fish.turn % 8) + 8) % 8;
  const beats = clock / own(seed, 10, SHOAL.flashes) + own(seed, 11);
  // As long for one that flashes often as for one that seldom does.
  const flashes =
    mode === 'round' && !round && (beats % 1) * own(seed, 10, SHOAL.flashes) < SHOAL.flash;
  const color = flashes ? FLASH : lit(SILVER, Math.hypot(x, y), SHOAL.dark);
  const whole = wide <= SIZES.whole;
  // Twice as fast in a hurry, and never in between: a pace that shifts would make it tremble.
  const beat = clock * (Math.hypot(vx, vy) > 1.2 ? 9 : 4.5) + 7 * own(seed, 8);
  const flick = Math.floor(beat) & 1;
  const drawing = {
    key: `lampfish${turn}${whole ? flick : 's'}`,
    art: () => (whole ? WHOLE[turn]![flick]! : SHORT[turn]!),
    // Close up it keeps the lit ripples off itself; further out that would put out the light.
    bare: !whole,
  };
  art(drawing, 0, 0, [color, color, faded(color, flashes ? 0 : 1)]);
}

function drawBurst(pen: Pen) {
  drawRing(pen, pen.age / BURST.seconds, BURST.opens);
}
/** A ring on the water, `t` 0-1 of the way out to so many m. */
function drawRing({ mark, wide }: Pen, t: number, opens: number) {
  if (t < 0 || t >= 1) return;
  const radius = 0.4 + (opens / wide) * easeOut(t, 1.5);
  const color = faded(RING, t < 0.35 ? 0 : t < 0.7 ? 1 : 2);
  const [cols, rows] = [Math.ceil(radius), Math.ceil(radius / RINGS.aspect)];
  for (let dy = -rows; dy <= rows; dy++)
    for (let dx = -cols; dx <= cols; dx++) {
      const part = ringPart(dx, dy, radius);
      if (part) mark(part, dx, dy, color, true);
    }
}

/** A small hand net goes into the water, `age` s ago, and comes up with a fish that flashes in it. */
export function drawDip(pen: Pen, age: number) {
  drawRing(pen, age / 1.3, 0.9);
  drawRing(pen, (age - 1) / 1.1, 0.7);
  const up = (age - 0.9) / 1.2;
  if (up < 0 || up >= 1 || Math.floor(age * 7) & 1) return;
  pen.mark(Math.floor(age * 3.5) & 1 ? '<' : '>', 0, 0, FLASH, true);
}
