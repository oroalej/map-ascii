/**
 * Ducks on the rivers (SPEC.md §4 "Wildlife"): a flock lets the water take it down the middle of the river
 * in one raft, and paddles back up beside the bank, where the current is weak, in a long file. They part
 * round a boat, or the visitor's cursor, and close again behind it. In the dark, and while the river is
 * wild, they rest by the bank with their bills in their feathers. Which places have a flock is always the
 * same: a lattice like the fishers' (fishing-spots.ts).
 */
import { localMetricProjection } from '@atlas/shared';
import { BirdPose } from '../life/birds';
import { drawSeedOf, sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { smooth } from '../river/ways';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { DUCKS } from '../fields/figures/ducks';
import { DUCK_COLORS } from '../fields/duck-colors';
import { SWIMMING } from './duck-swims';
import { bankWay, flowBy, from, Lattice, SPOTS, type Spot } from './fishing-spots';
import { Onlookers } from './onlookers';
import { apart, inside, type Spot as Place } from './plane';
import { currentAt, Rivers } from './river';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';
import { Shore } from './shore';
import { drawVee } from './vee';

export const RIVER_DUCKS = {
  /** The share of the lattice's places with a flock, how many ducks it has, and how many flocks a view has at most. */
  share: 0.62,
  size: [8, 14],
  most: 2,
  /** Where a character covers more ground than this, m, there are none: from zoom 18 on. */
  far: 1.95,
  /** How long their stretch of the river is, m, and how short it may be; and how far out they drift, and paddle back, m from the bank. */
  long: [54, 78],
  least: 30,
  out: [11, 20],
  calm: 4,
  /** How far from a bridge they turn, m: what piles up there reaches so far (river/jams.ts). */
  bridge: 24,
  /** How fast they paddle, m/s, and at most when the river carries them off; and how soon they take up a speed, 1/s. */
  paddles: 0.42,
  fastest: 1.7,
  soon: 0.7,
  /** From what current on they stay by the bank, m/s, and from how low a sun, degrees. */
  wild: 1.25,
  dark: -3,
  /** The raft, m: half its length and width; and as a file on the way back. */
  raft: [2.7, 1.55],
  file: [4.4, 0.62],
  /** How far each strays about its place, m, and how long that takes, s. */
  strays: [0.16, 0.34],
  every: [7, 13],
  /** So far outside the view, m, they are already there, and are forgotten. */
  comes: 20,
  stays: 90,
  looks: 1,
  moves: 0.00008,
  cells: 2,
  /** How often one of them says something, s. */
  talks: [14, 34],
} as const;
/** How much room they keep, m: beside a hull and ahead of it, and round the cursor, at least and in characters. */
const ROOM = { hull: 1, ahead: 2.4, cursor: 1.7, characters: 2.2, most: 3.6 } as const;
/** What a click does: so far off, m, so fast, m/s; they beat their wings for so long, s, so often a second. */
const FRIGHT = { near: 7, speed: [2.6, 4.4], flaps: [0.7, 1.4], beats: 9 } as const;
/** How soon they are back in their places, 1/s, and how the push on them dies down, 1/s. */
const BACK = { soon: 0.7, calms: 1.4 } as const;
const SALT = 0x2c1b3c6d;
const GAP = 5,
  STEP = 0.1;
const LABEL = 'Ducks on the river (simulated)';
const NOTHING: Wild = {};
const pick = (seed: number, tag: number) => sample(seed, tag, 871);

type Duck = {
  drawSeed: number;
  /** Its place in the flock, of half its length and width, -1 to 1. */
  ahead: number;
  side: number;
  colors: readonly [number, number, number];
  /** How far the visitor or a boat has moved it off that, m, and how fast it goes there. */
  off: Place;
  push: Place;
  flaps: number;
};
type Flock = {
  spot: Spot;
  to: (at: LngLat) => Place;
  from: (at: Place) => [number, number];
  /** Their round: down the river, across to the bank, up along it and out again; and how long it is so far, m. */
  round: readonly Place[];
  far: readonly number[];
  /** From here to there on it they are out on the river, m. */
  drifts: readonly [number, number];
  /** Where the middle of the flock is on it, m, how fast it goes, and how much of a file it is, 0-1. */
  at: number;
  speed: number;
  file: number;
  ducks: Duck[];
  says: number;
};

/** Their stretch of the river, if there is one there: a round between the bank and the open water. */
export function roundAt(spot: Spot, rivers: Rivers, shore: Shore) {
  const { seed, side, at } = spot;
  const { to, from: back } = localMetricProjection([...at]);
  const wants = between(RIVER_DUCKS.long, pick(seed, 1));
  const bank: Place[] = [],
    open: Place[] = [];
  for (const here of bankWay(at, side, 1, wants, rivers, shore)) {
    const flow = flowBy(rivers, here, side, SPOTS.bank);
    const banks = flow && shore.reach(here, flow.out, SPOTS.bank);
    if (!banks || shore.bridged(here, RIVER_DUCKS.bridge)) break;
    // Hardly past the middle, or it would be the other bank's calm side.
    const past = banks[1] - 0.6 * (banks[1] - banks[0]);
    const out = Math.max(past, banks[1] - between(RIVER_DUCKS.out, pick(seed, 2)));
    const calm = Math.max(0, banks[1] - RIVER_DUCKS.calm);
    const by = (off: number): Place => {
      const [x, y] = to([...from(here, flow.out[0] * off, flow.out[1] * off)]);
      return { x, y };
    };
    bank.push(by(calm));
    open.push(by(out));
  }
  if (bank.length * SPOTS.step < RIVER_DUCKS.least) return undefined;
  // Its corners are cut, so that they turn in a bend.
  const half = [...open, ...bank.reverse()];
  const line = smooth([...half, half[0]!].map(({ x, y }) => [x, y] as const));
  const round = line.map(([x, y]): Place => ({ x, y }));
  const far = [0];
  for (let i = 1; i < round.length; i++) far.push(far[i - 1]! + apart(round[i - 1]!, round[i]!));
  const share = far.at(-1)!;
  const across = apart(open.at(-1)!, bank[0]!);
  const out = (share - 2 * across) / 2;
  return {
    ...{ round, far, drifts: [0, out] as const },
    from: ({ x, y }: Place): [number, number] => back([x, y]),
    to: (place: LngLat): Place => {
      const [x, y] = to([...place]);
      return { x, y };
    },
  };
}

/** Where one is so far round it, and which way it goes on there. */
export function placeOn(round: readonly Place[], far: readonly number[], gone: number) {
  const whole = far.at(-1)!;
  const at = ((gone % whole) + whole) % whole;
  let [low, high] = [0, far.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (far[middle]! <= at) low = middle;
    else high = middle;
  }
  const [a, b] = [round[low]!, round[high]!];
  const long = far[high]! - far[low]! || 1;
  const t = (at - far[low]!) / long;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    way: { x: (b.x - a.x) / long, y: (b.y - a.y) / long },
  };
}

function ducksOf(seed: number): Duck[] {
  const count = Math.round(between(RIVER_DUCKS.size, pick(seed, 3)));
  // Spread like the seeds of a sunflower, so that however few there are they lie evenly.
  const turn = 2.39996,
    first = 2 * Math.PI * pick(seed, 4);
  return Array.from({ length: count }, (_, i) => {
    const out = Math.sqrt((i + 0.5) / count);
    const look = sample(seed, i, 872);
    const { white, drake, brown } = DUCK_COLORS;
    const colors = look < 0.14 ? white : look < 0.46 ? drake : brown[i % brown.length]!;
    return {
      ...{ drawSeed: drawSeedOf(seed, i + 1), colors, flaps: -Infinity },
      ahead: out * Math.cos(first + i * turn),
      side: out * Math.sin(first + i * turn),
      ...{ off: { x: 0, y: 0 }, push: { x: 0, y: 0 } },
    };
  });
}

type Hull = Place & { way: Place; long: number; broad: number };

export class RiverDucks implements Troop {
  readonly today = true;
  readonly afloat = true;
  private readonly rivers = new Rivers();
  private readonly shore = new Shore();
  private readonly lattice = new Lattice(this.rivers, this.shore, RIVER_DUCKS.cells, SALT);
  private readonly watched = new Onlookers('paddling');
  private flocks = new Map<number, Flock | null>();
  private clock = -Infinity;
  private looked: LngLatBounds | undefined;
  private lookedAt = -Infinity;
  private asked: LngLat | undefined;

  update(scene: WildScene): Wild {
    const { clock, wide, bounds } = scene;
    const gone = clock - this.clock;
    const { asked } = this;
    this.clock = clock;
    this.asked = undefined;
    if (wide > RIVER_DUCKS.far) {
      this.flocks.clear();
      this.looked = undefined;
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.flocks.clear();
    this.lookRound(scene);
    const steps = gone > 0 && gone <= GAP ? Math.ceil(gone / STEP) : 0;
    const added: VisibleAgent[] = [],
      touches: LiveTouch[] = [],
      cues: WildCue[] = [];
    let fastest = 0;
    for (const flock of this.flocks.values()) {
      if (!flock || !inside(bounds, flock.spot.at, RIVER_DUCKS.stays)) continue;
      const runs = currentAt(scene, flock.spot.at);
      const rests = scene.sunAltitude < RIVER_DUCKS.dark || Math.abs(runs) > RIVER_DUCKS.wild;
      const hulls = hullsBy(scene.agents, flock);
      const cursor = scene.cursor && flock.to(scene.cursor);
      const stone = Math.min(ROOM.most, Math.max(ROOM.cursor, ROOM.characters * wide));
      if (asked && scare(flock, flock.to(asked), clock)) {
        const [lng, lat] = asked;
        cues.push({ kind: 'quacks', id: flock.spot.seed, lng, lat, asked: true });
      }
      for (let i = 1; i <= steps; i++) {
        const dt = gone / steps;
        go(flock, runs, rests, dt);
        const now = clock - gone + i * dt;
        for (const duck of flock.ducks)
          giveWay(duck, wanted(flock, duck, now), hulls, cursor, stone, dt);
      }
      const shown = this.show(flock, scene, rests, added, touches);
      fastest = Math.max(fastest, shown.fastest);
      if (!shown.seen) continue;
      const { x, y } = placeOn(flock.round, flock.far, flock.at);
      const [lng, lat] = flock.from({ x, y });
      if (!rests && clock >= flock.says) {
        if (flock.says) {
          cues.push({ kind: 'quacks', id: flock.spot.seed, lng, lat });
          this.watched.ask(scene, [lng, lat], { reach: 26, chance: 0.8 });
        }
        flock.says = clock + between(RIVER_DUCKS.talks, pick(flock.spot.seed, Math.floor(clock)));
      }
    }
    const changed = this.watched.show(scene);
    if (!added.length && !changed) return NOTHING;
    return {
      ...{ added, touches },
      ...(changed && { changed }),
      ...(cues.length && { cues }),
      ...(fastest > 1 && { fastest }),
    };
  }

  private show(
    flock: Flock,
    { clock, bounds, wide, crowd }: WildScene,
    rests: boolean,
    added: VisibleAgent[],
    touches: LiveTouch[],
  ) {
    const { ducks, speed } = flock;
    const paddles = flock.file > 0.5 && speed !== 0;
    const count = Math.ceil(ducks.length * Math.max(0.5, Math.min(1, crowd)));
    let [seen, fastest] = [false, 0];
    for (let i = 0; i < count; i++) {
      const duck = ducks[i]!;
      const place = wanted(flock, duck, clock);
      const at = { x: place.x + duck.off.x, y: place.y + duck.off.y };
      const here = flock.from(at);
      if (!inside(bounds, here, 3)) continue;
      seen = true;
      const flees = clock < duck.flaps;
      const pushed = Math.hypot(duck.push.x, duck.push.y);
      fastest = Math.max(fastest, pushed);
      const sleeps = rests && !flees && Math.abs(speed) < 0.05 && pushed < 0.1;
      // As they drift each looks about; when they paddle all look ahead.
      const own = drawSeedOf(duck.drawSeed, 1);
      const looks = (1 - flock.file) * 0.9 * Math.sin(clock / between([3, 6], sample(own, 1, 873)) + own); // prettier-ignore
      const heads = flees || pushed > 0.5 ? Math.atan2(duck.push.y, duck.push.x) : Math.atan2(place.way.y, place.way.x) + looks; // prettier-ignore
      const way = { x: Math.cos(heads), y: Math.sin(heads) };
      const beat = paddles ? clock * 2.6 : clock * 0.5;
      const [figure, step] = flees
        ? [DUCKS['duck-flaps'], clock * FRIGHT.beats + i / 3]
        : [SWIMMING[sleeps ? 'duck-tucks' : 'duck-swims'], beat + sample(own, 2, 873)];
      added.push({
        ...{ kind: 'bird', lng: here[0], lat: here[1], flap: 0, drawSeed: duck.drawSeed },
        ahead: flock.from({ x: at.x + way.x, y: at.y + way.y }),
        ...{ known: 'river-ducks', fieldLabel: LABEL },
        floats: true,
        bird: { species: 'duck', pose: BirdPose.perched, swims: true },
        drawn: [{ figure, step: Math.floor(step) & 1, colors: duck.colors, bare: true }],
      });
      // Behind those that paddle the water parts; of a file, only the first is seen to do it.
      if (paddles && wide < 0.6 && i % 3 === 0)
        touches.push({
          ...{ id: duck.drawSeed, at: here, seconds: Infinity, age: 0 },
          ...{ layer: 'water', glides: true, under: true },
          draw: (pen) =>
            drawVee(pen, {
              way: { x: -way.x, y: way.y },
              ...{ from: 0.45, long: 1.7, opens: 0.5, went: clock * 0.7, dim: 1 },
            }),
        });
    }
    return { seen, fastest };
  }

  private lookRound(scene: WildScene) {
    const { bounds, time, tiles, river, agents } = scene;
    if (this.shore.update(tiles, river)) {
      this.rivers.update(tiles);
      this.lattice.retry();
      this.looked = undefined;
      for (const [key, flock] of this.flocks) if (!flock) this.flocks.delete(key);
      // Everyone looks at new tiles at once: the rest has time until the next frame.
      return;
    }
    const { moves, looks, stays, comes, most, share } = RIVER_DUCKS;
    const moved =
      !this.looked || bounds.some((side, i) => Math.abs(side - this.looked![i]!) > moves);
    if (!moved && Math.abs(time - this.lookedAt) < looks) return;
    // A procession on the river has it to itself.
    for (const { kind, event, line, lng, lat } of agents)
      if (event && (kind === 'boat' || line) && inside(bounds, [lng, lat], 300)) {
        this.flocks.clear();
        return;
      }
    for (const [key, flock] of this.flocks)
      if (flock && !inside(bounds, flock.spot.at, stays)) this.flocks.delete(key);
    if (!this.lattice.survey(bounds)) return;
    [this.looked, this.lookedAt] = [[...bounds], time];
    // Those out of the view leave room for the ones in it.
    const count = [...this.flocks.values()].filter((flock) => flock && inside(bounds, flock.spot.at, comes)).length; // prettier-ignore
    for (const spot of this.lattice.spots) {
      if (count >= most || this.flocks.has(spot.key)) continue;
      if (pick(spot.seed, 0) >= share || !inside(bounds, spot.at, comes)) continue;
      const way = roundAt(spot, this.rivers, this.shore);
      this.flocks.set(spot.key, way ? this.settle(spot, way, scene) : null);
      // One in a frame is enough.
      this.looked = undefined;
      return;
    }
  }
  private settle(
    spot: Spot,
    way: NonNullable<ReturnType<typeof roundAt>>,
    scene: WildScene,
  ): Flock {
    const whole = way.far.at(-1)!;
    const rests =
      scene.sunAltitude < RIVER_DUCKS.dark ||
      Math.abs(currentAt(scene, spot.at)) > RIVER_DUCKS.wild;
    const first = pick(spot.seed, 5);
    // By the bank already, where they would rest.
    const at = rests
      ? way.drifts[1] + (whole - way.drifts[1]) * (0.3 + 0.4 * first)
      : first * whole;
    return {
      ...{ spot, ...way, at, speed: 0, file: at > way.drifts[1] ? 1 : 0 },
      ...{ ducks: ducksOf(spot.seed), says: 0 },
    };
  }

  poke(at: LngLat) {
    this.asked = at;
  }
  clear() {
    this.flocks.clear();
    this.lattice.clear();
    this.watched.clear();
    this.clock = this.lookedAt = -Infinity;
    this.looked = this.asked = undefined;
    this.shore.update([]);
  }
}

/** One step of the flock on its round. While the tide takes the river up, it goes round the other way. */
export function go(
  flock: Pick<Flock, 'at' | 'speed' | 'file' | 'far' | 'drifts'>,
  runs: number,
  rests: boolean,
  dt: number,
) {
  const whole = flock.far.at(-1)!;
  const [, drifts] = flock.drifts;
  const at = ((flock.at % whole) + whole) % whole;
  const down = runs < 0 ? -1 : 1;
  const { paddles, fastest, soon } = RIVER_DUCKS;
  const open = at < drifts;
  // From the bank they leave only if they may; until they are there they go on.
  const calm = !open && at > drifts + 0.22 * (whole - drifts) && at < whole - 0.22 * (whole - drifts); // prettier-ignore
  const wants = open
    ? Math.min(fastest, Math.max(rests ? 0.8 : 0.1, 0.9 * Math.abs(runs)))
    : rests && calm
      ? 0
      : paddles;
  flock.speed += (wants * down - flock.speed) * (1 - Math.exp(-soon * dt));
  if (!wants && Math.abs(flock.speed) < 0.01) flock.speed = 0;
  flock.at = (((flock.at + flock.speed * dt) % whole) + whole) % whole;
  flock.file += ((open || (rests && calm) ? 0 : 1) - flock.file) * (1 - Math.exp(-0.35 * dt));
}

/** Where a duck would be by itself: its place in the raft, or in the file, and a little way round that. */
function wanted({ round, far, at, file, speed }: Flock, duck: Duck, clock: number) {
  const { raft, file: long, strays, every } = RIVER_DUCKS;
  const sense = speed < 0 ? -1 : 1;
  const ahead = duck.ahead * (raft[0] + (long[0] - raft[0]) * file);
  const side = duck.side * (raft[1] + (long[1] - raft[1]) * file);
  const { x, y, way } = placeOn(round, far, at + ahead * sense);
  const own = duck.drawSeed;
  const by = between(strays, sample(own, 3, 873)) * (1 - 0.5 * file);
  const turn = (tag: number) =>
    2 * Math.PI * (clock / between(every, sample(own, tag, 873)) + sample(own, tag + 1, 873));
  return {
    x: x - way.y * side + by * Math.sin(turn(4)),
    y: y + way.x * side + by * Math.sin(turn(6)),
    way: { x: way.x * sense, y: way.y * sense },
  };
}

/** The boats near a flock, m from its middle. */
function hullsBy(agents: readonly VisibleAgent[], { to, spot }: Flock): Hull[] {
  const hulls: Hull[] = [];
  for (const { kind, line, vehicle, lng, lat, ahead } of agents) {
    if (kind !== 'boat' || line || !vehicle || Math.abs(lat - spot.at[1]) > 0.0011) continue;
    const at = to([lng, lat]);
    const next = ahead ? to(ahead) : { x: at.x + 1, y: at.y };
    const long = apart(at, next) || 1;
    const { length, width } = VEHICLES[vehicle];
    hulls.push({
      ...{ ...at, way: { x: (next.x - at.x) / long, y: (next.y - at.y) / long } },
      ...{ long: length / 2, broad: width / 2 },
    });
  }
  return hulls;
}

/** One step of a duck off its place: out of the way of what comes too close, and back once it has gone by. */
function giveWay(
  duck: Duck,
  place: Place,
  hulls: readonly Hull[],
  cursor: Place | undefined,
  stone: number,
  dt: number,
) {
  const { off, push } = duck;
  const at = { x: place.x + off.x, y: place.y + off.y };
  let [x, y] = [0, 0];
  const from = (dx: number, dy: number, room: number, hard: number) => {
    const far = Math.hypot(dx, dy);
    if (far >= room) return;
    const by = (hard * (room - far)) / room;
    x += (far > 0.05 ? dx / far : 1) * by;
    y += (far > 0.05 ? dy / far : 0) * by;
  };
  for (const { x: hx, y: hy, way, long, broad } of hulls) {
    const [dx, dy] = [at.x - hx, at.y - hy];
    if (Math.abs(dx) + Math.abs(dy) > 14) continue;
    const along = dx * way.x + dy * way.y,
      across = dy * way.x - dx * way.y;
    if (along > long + ROOM.ahead || along < -long - 0.5) continue;
    // To its sides, not ahead of it, or it would push them along.
    const side = across < 0 ? -1 : 1;
    const less = broad + ROOM.hull - Math.abs(across);
    if (less > 0) [x, y] = [x - way.y * side * less * 5, y + way.x * side * less * 5];
  }
  if (cursor) from(at.x - cursor.x, at.y - cursor.y, stone, 6);
  const calms = Math.exp(-BACK.calms * dt);
  push.x = push.x * calms + x * dt * 3;
  push.y = push.y * calms + y * dt * 3;
  const back = Math.exp(-BACK.soon * dt);
  off.x = off.x * back + push.x * dt;
  off.y = off.y * back + push.y * dt;
  const far = Math.hypot(off.x, off.y);
  if (far > ROOM.most) [off.x, off.y] = [(off.x * ROOM.most) / far, (off.y * ROOM.most) / far];
}

/** The visitor clicked there: those near it flap away over the water. Whether there were any. */
function scare(flock: Flock, at: Place, clock: number): boolean {
  let any = false;
  for (const duck of flock.ducks) {
    const place = wanted(flock, duck, clock);
    const [dx, dy] = [place.x + duck.off.x - at.x, place.y + duck.off.y - at.y];
    const far = Math.hypot(dx, dy);
    if (far > FRIGHT.near) continue;
    any = true;
    const speed = between(FRIGHT.speed, 1 - far / FRIGHT.near);
    duck.push.x += (far > 0.05 ? dx / far : 1) * speed;
    duck.push.y += (far > 0.05 ? dy / far : 0) * speed;
    duck.flaps = clock + between(FRIGHT.flaps, sample(duck.drawSeed, Math.floor(clock), 874));
  }
  return any;
}
