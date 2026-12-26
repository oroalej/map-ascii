/**
 * Who comes to a garden with a maze while it is open (SPEC.md §4 "A garden with a maze"): families who
 * look for the middle of the maze, with wrong turns on the way, and children at the playground with
 * somebody who watches. Each comes in through the gate and leaves by it.
 */
import type { EmojiMood } from '@atlas/shared';
import { less, plus, Way } from '../../fields/way';
import type { Ground, Spot } from '../../fields/land';
import { SHIRT_PAINTS, walkFlap, type PersonLook } from '../../life/people';
import { random, sample } from '../../life/random';
import type { VisibleAgent } from '../../life/simulate';
import { apart } from '../../math';
import type { LiveTouch, Pen } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from '../../wildlife/scene';
import { insideOf } from '../sheet';
import { poseAlong, Rounds, type Out, type Round, type Stop } from '../rounds';
import { GEAR, SAND, type GardenPlan } from './layout';
import { longest, search } from './maze';

export const VISIT = {
  /** Up to how much ground a character covers they are out, m. */
  far: 3.2,
  pace: [0.85, 1.15],
  stride: 0.62,
  /** So many families are on their way through the maze and so many children at the playground at most. */
  mazes: 14,
  plays: 6,
  /** How many of them come at such a minute after the gate opens, 0-1: most in the middle of the morning and late in the day. Nobody sets out who couldn't be back before it closes. */
  busy: [[0, 0.35], [60, 0.8], [180, 0.55], [390, 1]], // prettier-ignore
  rain: 0.05,
  /** How long they stand where there is no way on, in the middle, and stay at the playground, s. */
  lost: 4.5,
  found: 26,
  plays_: [240, 520],
  /** How long they take from the path to what they play on, s. */
  over: 7,
  /** How far behind each other they walk, and to which side, m. */
  behind: 1.15,
  family: 4,
  aside: 0.38,
  /** Every so many s somebody shows what they think, for so long; and answers a click. */
  shows: { every: 23, lasts: 2.8 },
  waves: 2.8,
  near: [1.4, 2.5],
} as const;
const Dice = { many: 1, child: 2, shirt: 3, comes: 4, plays: 5, shows: 6, mood: 7 } as const;
const TAG = 0x3a2e;
type Does = 'lost' | 'found' | 'plays';
type Visitor = Out<Does>;

/** How a swing, a seesaw and the slide go: how long one time to and fro takes, s, and how far, m. */
const GAMES = { swing: [2.5, 1.25], seesaw: 2.8, slide: [2.6, 1.5, 5.2] } as const;
type Pose = { at: Spot; faces: Spot; up: number; sits: boolean; flap: number };

/** What somebody at the playground does there now: `who` of those on the same thing. */
export function playing(play: NonNullable<GardenPlan['play']>, slot: number, who: number, time: number): Pose {
  const { put } = play;
  const spot = ([x, y]: readonly [number, number], u: number, v: number) => put([x + u, y + v]);
  const facing = (u: number, v: number): Spot => {
    const [a, b] = [put([0, 0]), put([u, v])];
    return [b[0] - a[0], b[1] - a[1]];
  };
  const { swings, slide, seesaw, dome } = GEAR;
  if (slot < 2) {
    const [takes, far] = GAMES.swing;
    const swing = Math.sin((2 * Math.PI * time) / (takes + 0.12 * slot) + slot);
    const at = spot(swings.at, swings.seats[slot]!, far * swing);
    return { at, faces: facing(0, 1), up: 0.45 + 0.4 * swing * swing, sits: true, flap: 0 };
  }
  if (slot < 4) {
    // Up the ladder, down the chute, and round to the ladder again; two of them take turns.
    const [climbs, slides, runs] = GAMES.slide;
    const all = climbs + slides + runs;
    const t = (time + (slot - 2) * (all / 2)) % all;
    const [top, foot] = [-slide.long / 2 + 0.4, slide.long / 2 + 0.3];
    if (t < climbs) return { at: spot(slide.at, top - 0.6 * (1 - t / climbs), 0), faces: facing(1, 0), up: (slide.high * t) / climbs, sits: false, flap: walkFlap(t * 1.2, 0.5) };
    if (t < climbs + slides) {
      const s = ((t - climbs) / slides) ** 1.4;
      return { at: spot(slide.at, top + (foot - top) * s, 0), faces: facing(1, 0), up: slide.high * (1 - s), sits: true, flap: 0 };
    }
    const back = new Way([[foot, 0], [foot, 1.6], [top - 0.6, 1.6], [top - 0.6, 0]]);
    const pose = poseAlong(back, ((t - climbs - slides) / runs) * back.length);
    return { at: spot(slide.at, ...pose.at), faces: facing(...pose.way), up: 0, sits: false, flap: walkFlap(t * 2, 0.6) };
  }
  if (slot === 4) {
    const side = who === 0 ? -1 : 1;
    const up = seesaw.high * (1 + side * Math.sin((2 * Math.PI * time) / GAMES.seesaw));
    return { at: spot(seesaw.at, (side * (seesaw.long - 0.5)) / 2, 0), faces: facing(-side, 0), up: up + 0.2, sits: true, flap: 0 };
  }
  // On the bars, from hold to hold.
  const hold = Math.floor(time / 3) + 5 * who;
  const turn = 2 * Math.PI * sample(hold, 0, 1), far = dome.wide * 0.6 * sample(hold, 0, 2);
  const at = spot(dome.at, Math.cos(turn) * far, Math.sin(turn) * far);
  return { at, faces: facing(-Math.cos(turn), -Math.sin(turn)), up: dome.high * (1 - far / dome.wide), sits: false, flap: hold & 1 };
} // prettier-ignore

/** How long any round of theirs may take, s: each sets out again after so long. */
export function longestVisit({ walk, maze }: GardenPlan): number {
  const inside_ = longest(maze) + maze.way(maze.door, maze.middle).length;
  const far = 2 * new Way(walk).length + (inside_ + 2) * maze.pitch + VISIT.family * VISIT.behind;
  const stays = Math.max(VISIT.found + 4 * VISIT.lost, VISIT.plays_[1]);
  return Math.ceil(far / VISIT.pace[0] + stays);
}

/** The round of a family through the maze, or of children to the playground and back. */
export function visitOf(plan: GardenPlan, slot: number, id: number, trip: number): Round<Does> {
  const { walk, maze, cell, play } = plan;
  const dice = random(id * 31 + trip);
  if (slot >= VISIT.mazes && play) {
    const near = walk.reduce((best, at, i) => (apart(at, play.at) < apart(walk[best]!, play.at) ? i : best), 0); // prettier-ignore
    const [from, seat] = [walk.slice(0, near + 1), playing(play, slot - VISIT.mazes, 0, 0).at];
    const there = new Way([...from, seat]);
    const lasts = VISIT.plays_[0] + dice() * (VISIT.plays_[1] - VISIT.plays_[0]);
    return { way: new Way([...from, seat, ...[...from].reverse()]), stops: [{ along: there.length, lasts, does: 'plays' }] }; // prettier-ignore
  }
  const { cells, turns } = search(maze, dice);
  // Everybody stands somewhere else round the middle.
  const turn = 2 * Math.PI * dice();
  const middle = plus(cell(maze.middle), [Math.cos(turn), Math.sin(turn)], 1.7);
  const inside_ = [...cells.slice(0, -1).map(cell), middle];
  const out = maze.way(maze.door, maze.middle).slice(0, -1).reverse().map(cell);
  const way = new Way([...walk, ...inside_, ...out, ...[...walk].reverse()]);
  const at = (i: number) => way.far[walk.length + i]!;
  const stops: Stop<Does>[] = turns.map((i) => ({ along: at(i), lasts: VISIT.lost, does: 'lost' }));
  return { way, stops: [...stops, { along: at(inside_.length - 1), lasts: VISIT.found, does: 'found' }] }; // prettier-ignore
}

type Open = { plan: GardenPlan; rounds: Rounds<Does> };

export class Visitors implements Troop {
  private readonly open: readonly Open[];
  private poked: LngLat | undefined;
  private waved: { id: number; since: number } | undefined;
  private rustled: { at: Spot; since: number; id: number } | undefined;
  /** At which stop each was in the last frame, and how it swung. */
  private heard = new Map<number, string>();

  constructor(
    plans: readonly GardenPlan[],
    private readonly ground: Ground,
  ) {
    this.open = plans.map((plan, i) => ({
      plan,
      rounds: new Rounds<Does>({
        tag: TAG + i,
        many: VISIT.mazes + (plan.play ? VISIT.plays : 0),
        ...{ every: longestVisit(plan), pace: VISIT.pace, behind: (VISIT.family - 1) * VISIT.behind }, // prettier-ignore
        round: (slot, id, trip) => visitOf(plan, slot, id, trip),
        sets: (began, id, trip) => {
          const since = began - plan.hours[0] * 60;
          const left = plan.hours[1] * 60 - began;
          const busy = VISIT.busy.filter(([from]) => since >= from).at(-1)?.[1] ?? 0;
          return (
            left > longestVisit(plan) / 60 &&
            this.rain < VISIT.rain &&
            sample(id, trip, Dice.comes) < busy
          );
        },
      }),
    }));
  }
  private rain = 0;

  update(scene: WildScene): Wild {
    const { wide, bounds, clock, time, minutes, midnight, storm, rain } = scene;
    const poked = this.poked && this.ground.meters(this.poked);
    this.poked = undefined;
    if (!this.open.length || wide > VISIT.far || storm) {
      this.rustled = undefined;
      return {};
    }
    this.rain = rain;
    const added: VisibleAgent[] = [];
    const cues: WildCue[] = [];
    const heard = new Map<number, string>();
    const touches: LiveTouch[] = [];
    for (const { plan, rounds } of this.open) {
      const { corners, play } = plan;
      // Nobody works out who is where in a garden that is out of sight.
      if (![...corners, plan.walk[0]!, ...(play ? [play.at] : [])].some((at) => inside(bounds, this.lngLat(at), 160))) continue; // prettier-ignore
      const out = rounds.on(time, minutes, midnight === undefined);
      const first = added.length;
      for (const one of out) this.family(plan, one, time, added, cues, heard);
      if (poked) cues.push(...this.touched(plan, poked, added.slice(first), wide, time, clock));
      if (play) touches.push(this.seats(play, out, time));
    }
    this.heard = heard;
    const { rustled } = this;
    if (rustled && Math.abs(clock - rustled.since) > RUSTLE.seconds) this.rustled = undefined;
    if (this.rustled) touches.push(flutter(this.rustled, this.ground.lngLat(this.rustled.at), clock)); // prettier-ignore
    const seen = added.filter(({ lng, lat }) => inside(bounds, [lng, lat], 6));
    return { added: seen, touches, cues };
  }

  /** All who came together. */
  private family(plan: GardenPlan, one: Visitor, time: number, added: VisibleAgent[], cues: WildCue[], heard: Map<number, string>) {
    const { slot, id, trip, round, along, stop } = one;
    const dice = (tag: number, who = 0) => sample(id + trip * 64, who, tag);
    const toy = slot - VISIT.mazes;
    const many = toy === 4 ? 3 : toy >= 0 ? 2 : 1 + Math.floor(dice(Dice.many) * (VISIT.family - 0.6));
    const does = round.stops[stop]?.does;
    for (let who = 0; who < many; who++) {
      // At the playground the children are first, and the one who watches is last.
      const child = toy >= 0 ? who < many - 1 : many > 1 && who !== 0 && dice(Dice.child, who) < 0.7;
      let pose: Pose | undefined;
      const lag = along - who * VISIT.behind;
      const side = VISIT.aside * (many === 1 ? 0 : who % 2 ? 1 : -1);
      const walks = poseAlong(round.way, lag, side);
      let { at, way: faces } = walks;
      let flap = stop >= 0 ? 0 : walkFlap(Math.max(0, lag), VISIT.stride);
      if (does === 'plays' && plan.play) {
        if (child) {
          pose = playing(plan.play, toy, who, time);
          ({ at, faces, flap } = pose);
        } else {
          // Beside the sand's edge, with an eye on them.
          const turn = 1.05 * toy + 0.5;
          at = plan.play.put([Math.cos(turn) * (SAND - 0.8), Math.sin(turn) * (SAND - 0.8)]);
          faces = less(plan.play.at, at);
          flap = 0;
        }
        // First they walk over to it from where they came in, and back at the end.
        const { since } = one;
        const there = Math.min(1, since / VISIT.over, (round.stops[stop]!.lasts - since) / VISIT.over);
        if (there < 1) {
          const from = walks.at;
          const over = less(at, from);
          at = plus(from, over, there);
          faces = since < VISIT.over ? over : [-over[0], -over[1]];
          flap = walkFlap(there * Math.hypot(...over), VISIT.stride);
          pose = undefined;
        }
      }
      const drawSeed = who === 0 ? id : id - 0x2000000 * who;
      const paint = SHIRT_PAINTS[Math.floor(dice(Dice.shirt, who) * SHIRT_PAINTS.length)]!;
      const look: PersonLook = { figure: pose?.sits ? 'seated' : child ? 'child' : 'adult', paint, lateral: 0, back: 0, flap };
      const agent: VisibleAgent = {
        ...{ kind: 'person', ...this.place(at), ahead: this.ground.lngLat(plus(at, faces, 1 / (Math.hypot(...faces) || 1))) },
        ...{ flap, drawSeed, stays: true, people: [look] },
        fieldLabel: toy >= 0 ? (child ? 'Child at the playground (simulated)' : 'Watching the children (simulated)') : 'Visitor of the maze (simulated)',
        ...(pose?.up && { up: pose.up }),
      };
      const emoji = this.shows(one, who, drawSeed, does, time);
      if (emoji) agent.emoji = emoji;
      added.push(agent);
    }
    // What is heard of them, as it begins.
    const swings = toy >= 0 && toy < 2 && does === 'plays' ? Math.floor((2 * time) / GAMES.swing[0]) : 0;
    const now = `${trip}/${stop}/${swings}/${does === 'plays' ? Math.floor(time / 11 + toy / 6) : 0}`;
    heard.set(id, now);
    const before = this.heard.get(id);
    if (before === undefined || before === now || !does) return;
    const [, , swung] = before.split('/');
    const kind = does === 'found' ? 'found' : does === 'plays' ? (Number(swung) !== swings ? 'swing' : 'giggle') : undefined;
    if (kind) cues.push({ kind, id, ...this.place(plan.play && does === 'plays' ? plan.play.at : round.way.spot(along)), calm: true });
  } // prettier-ignore

  private shows({ stop, since, trip }: Visitor, who: number, id: number, does: Does | undefined, time: number): VisibleAgent['emoji'] {
    const { waved } = this;
    if (waved?.id === id && time >= waved.since && time - waved.since < VISIT.waves) return { id: `garden/${id}/${waved.since}`, subject: 'person', mood: 'wave', poke: true };
    const show = (name: string, mood: EmojiMood) => ({ id: `garden/${id}/${name}`, subject: 'person' as const, mood });
    if (does === 'lost' && who === 0 && since > 0.6 && since < 0.6 + VISIT.shows.lasts) return show(`${trip}/${stop}`, 'lost');
    if (does === 'found' && since > 1 + 4 * who && since < 1 + 4 * who + VISIT.shows.lasts) return show(`${trip}/${stop}`, who ? 'happy' : 'found');
    const turn = Math.floor(time / VISIT.shows.every + 5 * sample(id, 0, Dice.shows));
    const into = time - (turn - 5 * sample(id, 0, Dice.shows)) * VISIT.shows.every;
    if (into > VISIT.shows.lasts || sample(id, turn, Dice.shows) > 0.3) return undefined;
    const moods: readonly EmojiMood[] = does === 'plays' ? ['playful', 'laugh', 'happy'] : ['laugh', 'photo', 'relaxed', 'curious'];
    return show(`${turn}`, moods[Math.floor(sample(id, turn, Dice.mood) * moods.length)]!);
  } // prettier-ignore

  /** The visitor touched somebody, who waves, or a hedge, which rustles. */
  private touched({ corners, walls }: GardenPlan, at: Spot, there: readonly VisibleAgent[], wide: number, time: number, clock: number): WildCue[] {
    const reach = Math.max(VISIT.near[0], VISIT.near[1] * wide);
    const far = ({ lng, lat }: VisibleAgent) => apart(this.ground.meters([lng, lat]), at);
    const near = there.reduce<VisibleAgent | undefined>((best, one) => (far(one) < Math.min(reach, best ? far(best) : Infinity) ? one : best), undefined);
    if (near) {
      this.waved = { id: near.drawSeed!, since: time };
      return [];
    }
    if (insideOf(corners, ...at) < -1 || !walls.length) return [];
    const id = Math.floor(clock * 10);
    this.rustled = { at, since: clock, id };
    const [lng, lat] = this.ground.lngLat(at);
    return [{ kind: 'rustle', id, lng, lat, asked: true }];
  } // prettier-ignore

  /** The seats and the plank that move under the children. */
  private seats(
    play: NonNullable<GardenPlan['play']>,
    out: readonly Visitor[],
    time: number,
  ): LiveTouch {
    const busy = new Set(out.filter(({ round, stop, since }) => round.stops[stop]?.does === 'plays' && since > VISIT.over && since < round.stops[stop].lasts - VISIT.over).map(({ slot }) => slot - VISIT.mazes)); // prettier-ignore
    const [lng, lat] = this.ground.lngLat(play.at);
    return {
      ...{ id: TAG, at: [lng, lat], age: 0, seconds: Infinity, layer: 'over' },
      draw({ wide, tall, mark }: Pen) {
        if (wide > 1.3) return;
        const line = (
          from: Spot,
          to: Spot,
          glyph: string,
          color: number,
          up: (t: number) => number,
        ) => {
          const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
          const many = Math.ceil(Math.max(Math.abs(dx) / wide, Math.abs(dy) / tall, 1));
          for (let i = 0; i <= many; i++) {
            const [x, y] = plus(from, [dx, dy], i / many);
            mark(glyph, (x - play.at[0]) / wide, (y - play.at[1]) / tall, color, false, up(i / many)); // prettier-ignore
          }
        };
        const { swings, seesaw } = GEAR;
        for (const [n, u] of swings.seats.entries()) {
          const top = play.put([swings.at[0] + u, swings.at[1]]);
          const seat = busy.has(n) ? playing(play, n, 0, time) : { at: top, up: 0.45 };
          line(top, seat.at, "'", 0xc8ccd4, (t) => swings.high + (seat.up - swings.high) * t);
          if (!busy.has(n)) mark('-', (top[0] - play.at[0]) / wide, (top[1] - play.at[1]) / tall, 0xff6a4a, false, 0.45); // prettier-ignore
        }
        const half = seesaw.long / 2;
        const lift = busy.has(4) ? playing(play, 4, 0, time).up - 0.2 : 0;
        const ends = [-half, half].map((u) => play.put([seesaw.at[0] + u, seesaw.at[1]])) as [Spot, Spot]; // prettier-ignore
        line(...ends, '=', 0xd890ff, (t) => lift + (2 * seesaw.high - 2 * lift) * t);
      },
    };
  }

  private lngLat(at: Spot): LngLat {
    return this.ground.lngLat(at);
  }
  private place(at: Spot) {
    const [lng, lat] = this.ground.lngLat(at);
    return { lng, lat };
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    for (const { rounds } of this.open) rounds.clear();
    this.poked = this.waved = this.rustled = undefined;
    this.heard.clear();
  }
}

/** Leaves that come off a hedge that is touched. */
const RUSTLE = { seconds: 1.3, many: 10, far: 1.6 } as const;
const LEAVES = [0x7fe05a, 0x4fb84a, 0xb8e070] as const;
function flutter(
  { since, id }: { since: number; id: number },
  [lng, lat]: LngLat,
  clock: number,
): LiveTouch {
  const age = clock - since;
  return {
    ...{ id, at: [lng, lat], age: 0, seconds: Infinity, layer: 'over' },
    draw({ wide, tall, mark }) {
      for (let i = 0; i < RUSTLE.many; i++) {
        const dice = (tag: number) => sample(id, i, tag);
        const gone = age / RUSTLE.seconds - 0.3 * dice(1);
        if (gone < 0 || gone > 0.7) continue;
        const angle = 2 * Math.PI * dice(2) + gone;
        const far = (0.3 + dice(3)) * Math.max(RUSTLE.far, 2 * wide) * Math.sqrt(gone);
        mark(gone < 0.3 ? '*' : gone < 0.5 ? '%' : ',', (Math.cos(angle) * far) / wide, (Math.sin(angle) * far) / tall, LEAVES[i % LEAVES.length]!); // prettier-ignore
      }
    },
  };
}
