/**
 * The lamp of a boat that fishes at night (wildlife/fishers.ts), and whoever comes to its light: small
 * fish that go round and round under it, bright silver close to it and a dim blue further out, and a
 * few moths. A click there sends the fish off, and they come back out of the dark one by one.
 * Meters are east and north of the lamp.
 */
import { ringPart, RINGS } from '../life/rings';
import { sample } from '../life/exhaust';
import { between, easeOut, faded } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { mixed } from './net';

export const SHOAL = {
  count: [8, 14],
  /** How far from the lamp one goes round, m, the way it likes best, and how far that shifts. */
  round: [1, 4],
  shifts: 0.5,
  /** m/s: going round, darting, and off in a scare. */
  cruise: [0.35, 0.7],
  dart: 2,
  flees: 3.4,
  /** How long until one darts again, and how long it does, s. */
  darts: [4, 15],
  darting: 0.4,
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
} as const;
/** Where a character covers more ground than this, m, they are too small to see. */
const FAR = 1.15;
/** From the lamp out into the dark: fish, and the light on the ripples. */
const SILVER = [0xf6fbff, 0x9dbfd6, 0x44657f, 0x16242f] as const;
const WARM = [0xffe9b8, 0xe0b878, 0x7d6848] as const;
const LAMP = 0xfff3cf,
  MOTH = 0xe9dcc0,
  RING = 0xc9e6ff;
/** Glints: how many, how far out, m, how long one takes to come again, s, and its share of that. */
const GLINTS = { count: 16, far: 4.4, every: [1.7, 3.4], shows: 0.55 } as const;
const MOTHS = { count: [2, 3], far: [0.45, 1.1], closest: 0.75 } as const;
/** The ring that a fish leaves where it darted off: how wide it opens, m, and for how long, s. */
const BURST = { opens: 1.3, seconds: 1 } as const;

type Spot = { x: number; y: number };
type Fish = Spot & {
  seed: number;
  vx: number;
  vy: number;
  /** Which way round it goes. */
  side: 1 | -1;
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

/** What the light does to a color so far from the lamp, m. */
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
    this.stayed = there;
    this.fish = Array.from({ length: count }, (_, i) => {
      const seed = Math.floor(sample(this.seed, i, 503) * 0x100000000);
      const [far, way] = [own(seed, 0, SHOAL.round), 2 * Math.PI * own(seed, 1)];
      // Every other one the other way round, near enough.
      const side = own(seed, 2) < (i % 2 ? 0.75 : 0.25) ? 1 : -1;
      const pace = own(seed, 3, SHOAL.cruise);
      const [x, y] = [Math.cos(way) * far, Math.sin(way) * far];
      const [vx, vy] = [-Math.sin(way) * side * pace, Math.cos(way) * side * pace];
      return {
        ...{ seed, x, y, vx, vy, side, rolls: 0 },
        mode: there ? 'round' : 'dark',
        until: there ? 0 : Infinity,
        darts: clock + between(SHOAL.darts, own(seed, 4)) * own(seed, 5),
        turn: Math.round((Math.atan2(vy, vx) * 4) / Math.PI),
      };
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
        ? own(fish.seed, 0, SHOAL.round) + SHOAL.shifts * Math.sin(clock * 0.23 + phase)
        : SHOAL.dark + 3;
      const pull = Math.max(-1.3, Math.min(1.3, (likes - far) * 0.9));
      // In no straight line: it noses to one side and the other.
      const noses = 0.55 * Math.sin(clock * (0.9 + own(fish.seed, 7)) + 2 * phase);
      const [cos, sin] = [Math.cos(noses), Math.sin(noses)];
      const [tx, ty] = [-uy * fish.side + ux * pull, ux * fish.side + uy * pull];
      const darts = clock >= fish.darts;
      if (clock >= fish.darts + SHOAL.darting) fish.darts = clock + roll(fish, SHOAL.darts);
      const pace = darts ? SHOAL.dart : own(fish.seed, 3, SHOAL.cruise);
      const per = pace / Math.hypot(tx, ty);
      [wx, wy] = [(tx * cos - ty * sin) * per, (tx * sin + ty * cos) * per];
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
    for (const fish of this.fish) {
      if (fish.mode !== 'round') continue;
      const [dx, dy] = [fish.x - at.x, fish.y - at.y];
      const near = Math.max(0.05, Math.hypot(dx, dy));
      fish.mode = 'off';
      // Away from the click at first, and then out of the light.
      [fish.vx, fish.vy] = [(dx / near) * SHOAL.flees, (dy / near) * SHOAL.flees];
      this.bursts.push({ x: fish.x, y: fish.y, at: clock });
    }
    return true;
  }

  /** What is drawn of it, at places so many meters from the lamp; `place` says where those are. */
  touches(clock: number, wide: number, place: (at: Spot) => LiveTouch['at']): LiveTouch[] {
    if (wide > FAR) return [];
    // Fewer where they would fill all of the light.
    const share = Math.min(1, Math.max(0.4, 1.45 - wide));
    const shown = this.fish.slice(0, Math.ceil(this.fish.length * share));
    const touches: LiveTouch[] = shown.flatMap((fish, id) =>
      fish.mode === 'dark'
        ? []
        : {
            ...{ id, at: place(fish), seconds: Infinity, age: 0 },
            ...{
              layer: 'water',
              glides: true,
              under: true,
              draw: (pen) => drawFish(pen, fish, clock),
            },
          },
    );
    this.bursts.forEach(({ x, y, at }, i) =>
      touches.push({
        ...{ id: 100 + i, at: place({ x, y }), seconds: Infinity, age: clock - at },
        ...{ layer: 'water', under: true, draw: drawBurst },
      }),
    );
    return touches;
  }
}

/** Its head by the way it goes, from the east round to the north; and where its tail is. */
const HEADS = ['>', '>', '^', '<', '<', '<', 'v', '>'] as const;
const TAILS = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]] as const; // prettier-ignore
/** What its tail and its back look like along, down and across. */
const BODY = { flat: '~-=', steep: "!'|", lean: '\',"' } as const;

/** From above: its head, its back where a character is small enough, and its tail, which flicks. */
function drawFish({ mark, wide }: Pen, fish: Fish, clock: number) {
  const { x, y, vx, vy, seed, mode } = fish;
  const turn = ((fish.turn % 8) + 8) % 8;
  const far = Math.hypot(x, y);
  const pace = Math.hypot(vx, vy);
  // A flash of its side as it darts.
  const shines = pace > 1.1 && mode === 'round' ? 0.5 : 1;
  const color = lit(SILVER, far * shines, SHOAL.dark);
  const head = HEADS[turn]!;
  mark(head, 0, 0, color, true);
  if (wide > 0.8) return;
  const [dx, dy] = TAILS[turn]!;
  const [flicks, rests, back] = BODY[dy ? (dx ? 'lean' : 'steep') : 'flat'];
  const flick = Math.floor(clock * (3 + 5 * Math.min(2, pace)) + 7 * own(seed, 8)) & 1;
  const long = wide < 0.4 && own(seed, 9) < 0.6 ? 2 : 1;
  if (long > 1) mark(back!, dx, dy, color, true);
  mark((flick ? flicks : rests)!, dx * long, dy * long, faded(color, 1), true);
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
  pen.mark(Math.floor(age * 3.5) & 1 ? '<' : '>', 0, 0, SILVER[0], true);
}

/** The light on the ripples, `glow` 0-1 of it: warm glints that come and go all round the pen. */
export function drawGlints({ mark, wide, tall }: Pen, clock: number, glow: number, seed: number) {
  const count = Math.round(GLINTS.count * Math.min(1, Math.max(0.3, 1.5 - wide)));
  for (let i = 0; i < count; i++) {
    const beat = clock / own(seed, 10 + i, GLINTS.every) + own(seed, 40 + i);
    const [turn, at] = [Math.floor(beat), beat % 1];
    if (at > GLINTS.shows) continue;
    const dice = (tag: number) => sample(seed, turn * 32 + i, 504 + tag);
    const far = GLINTS.far * Math.sqrt(dice(0));
    if (far > GLINTS.far * (0.3 + 0.7 * glow)) continue;
    const way = 2 * Math.PI * dice(1);
    // Brightest halfway through.
    const dims = Math.abs(at / GLINTS.shows - 0.5) > 0.3 ? 1 : 0;
    const color = lit(WARM, far, GLINTS.far);
    const glyph = dims ? '.' : dice(2) < 0.6 ? '-' : "'";
    mark(
      glyph,
      Math.round((Math.cos(way) * far) / wide),
      Math.round((Math.sin(way) * far) / tall),
      faded(color, dims + (glow < 0.5 ? 1 : 0)),
      true,
    );
  }
}

/** The lamp itself, with its glow round it where there is room for that. */
export function drawLamp({ mark, wide }: Pen, glow: number) {
  if (glow <= 0.05) {
    if (wide < 0.6) mark('o', 0, 0, 0x8b8f92);
    return;
  }
  const dims = glow < 0.35 ? 2 : glow < 0.7 ? 1 : 0;
  mark('*', 0, 0, faded(LAMP, dims), true);
  if (wide > 0.4) return;
  mark('(', -1, 0, faded(WARM[1], dims), true);
  mark(')', 1, 0, faded(WARM[1], dims), true);
}

/** The moths round the lamp: each a touch of its own, as `Shoal.touches`. */
export function moths(
  seed: number,
  clock: number,
  wide: number,
  place: (at: Spot) => LiveTouch['at'],
): LiveTouch[] {
  if (wide > MOTHS.closest) return [];
  return Array.from({ length: Math.round(own(seed, 60, MOTHS.count)) }, (_, i): LiveTouch => {
    const [far, pace] = [own(seed, 61 + i, MOTHS.far), own(seed, 64 + i, [1.3, 2.1])];
    const [t, phase] = [clock * pace * (i % 2 ? 1 : -1), 6.3 * own(seed, 67 + i)];
    // Round and round, but never twice the same way.
    const out = far * (1 + 0.45 * Math.sin(2.7 * t + phase));
    const way = t + phase + 0.6 * Math.sin(1.7 * t);
    const wings = Math.floor(clock * 7 + 3 * i) & 1;
    return {
      ...{ id: 200 + i, at: place({ x: Math.cos(way) * out, y: Math.sin(way) * out }) },
      ...{ seconds: Infinity, age: 0, layer: 'over', glides: true },
      draw: ({ mark }) => mark(wings ? "'" : ',', 0, 0, MOTH, true),
    };
  });
}
