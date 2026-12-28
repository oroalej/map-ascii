/**
 * What all road accidents have in common (SPEC.md §4 "Road accidents"), whichever way they come about
 * (life/crash-scene.ts, life/crash-called.ts): two who have bumped and get out of their vehicles, what
 * they and their neighbors make of it, and how a tow truck loads one of them. Each part is told as a
 * task that goes on a little with every step.
 */
import type { DialogueWork, EmojiMood } from '@atlas/shared';
import { smooth } from '../math';
import { thingAgent, Someone, type Bubble, type Car, type Thing } from './crash-actors';
import { TOW_BED } from './crash-look';
import type { CrashStreet, Spot } from './crash-street';
import { walkRound } from './crash-walk';
import type { Point } from './occupancy';
import { SHIRT_PAINTS } from './people';
import { drawSeedOf, sample } from './random';
import type { Mover, TileLife, VisibleAgent } from './simulate';
import { Paint } from './vehicles';

export const PLAY = {
  /** So far beyond the curb, m, next to the street, those wait who took part in it. */
  verge: 0.25,
  /** A bubble shows for so long, s. */
  bubble: 2.8,
  /** The bed takes so long out or back, s, and the winch pulls so fast, m/s. */
  bed: 4.5,
  winch: 0.55,
  /** Over so many m of being pulled a car lines up with the bed. */
  linesUp: 2.2,
} as const;

export const LABELS = {
  driver: 'Driver (simulated)',
  officer: 'Police officer (simulated)',
  crew: 'Tow truck driver (simulated)',
  car: 'Damaged',
} as const;

/** The neighbors who came to look. */
export type Gathering = {
  /** Sends them on their way as soon as it is known who could come. */
  step(): void;
  /** Those who are there by now, as whoever they are drawn. */
  there(): object[];
  leave(): void;
};
/** What it needs of the world (life/simulate.ts `LifeWorld`). */
export type PlayWorld = {
  /** One that is out of the traffic for it is gone for good. */
  forget(m: Mover): void;
  /** Has neighbors come to places beside the street, m in the tile, who look at `sight`. */
  gather(life: TileLife, places: readonly Point[], sight: Point, seed: number): Gathering;
};

export type Task = Generator<void, void, void>;
export type Wait<T = void> = Generator<void, T, void>;

export abstract class CrashPlay {
  /** Since it began, s. */
  time = 0;
  readonly cars: Car[];
  people: Someone[] = [];
  things: Thing[] = [];
  gathering?: Gathering | undefined;
  protected readonly tasks = new Set<Task>();
  protected dt = 0;
  /** The car is up on the truck: from here on nobody else comes along for this. */
  clears = false;
  /** What they say and show, by whoever does. */
  readonly bubbles = new Map<object, Bubble>();
  /** Off the middle of the street, m: their lane, and its edge. */
  protected readonly lane: number;
  protected readonly curb: number;
  /** Where those who took part wait, beside the street. */
  protected readonly verge: number;

  constructor(
    protected readonly play: PlayWorld,
    /** Its own name: every bubble has one that begins with it. */
    readonly id: string,
    readonly street: CrashStreet,
    /** From where to where nobody drives across the street, m, or their lane reaches. */
    protected readonly inner: number,
    curb: number,
    protected readonly lead: Car,
    protected readonly rear: Car,
    readonly seed: number,
  ) {
    this.cars = [lead, rear];
    this.curb = curb;
    this.verge = curb + PLAY.verge;
    this.lane = street.lane('car', 0);
  }

  /** Whether one is out of the traffic for this. */
  has(m: Mover) {
    return this.cars.some(({ mover }) => mover === m);
  }

  /** What everyone does in the next `dt` s; whether anything is left to do. */
  protected goesOn(dt: number): boolean {
    for (const one of this.people) one.step(dt);
    this.gathering?.step();
    for (const task of [...this.tasks]) if (task.next().done) this.tasks.delete(task);
    for (const [who, { until }] of this.bubbles) if (this.time >= until) this.bubbles.delete(who);
    return this.tasks.size > 0;
  }

  protected run(task: Task) {
    this.tasks.add(task);
  }

  protected *wait(seconds: number): Wait {
    for (let left = seconds; left > 0; left -= this.dt) yield;
  }

  /** Until something is so, but no longer than so many seconds; whether it is. */
  protected *until(is: () => boolean, within = Infinity): Wait<boolean> {
    for (let left = within; !is(); left -= this.dt) {
      if (left <= 0) return false;
      yield;
    }
    return true;
  }

  /** On foot from place to place, round whatever stands in the way. */
  protected *goes(one: Someone, ...way: Spot[]): Wait {
    const all = this.cars.flatMap(({ carried, stand, long, wide }) =>
      carried ? [] : [{ ...stand, long, wide }],
    );
    one.way = way.flatMap((to, i) => walkRound(way[i - 1] ?? one.at, to, all, this.inner));
    yield* this.until(() => !one.way.length);
  }

  protected bubble(who: object | undefined, mood: EmojiMood, says?: DialogueWork) {
    if (!who) return;
    const id = `${this.id}/${Math.round(this.time * 10)}`;
    this.bubbles.delete(who);
    this.bubbles.set(who, { id, mood, until: this.time + PLAY.bubble, ...(says && { says }) });
  }

  /** Whoever lives there comes to see what that was. */
  protected gathers() {
    const { street, seed, curb, play } = this,
      count = 3 + Math.floor(sample(seed, 1, 5) * 3);
    const places = [-1.6, 5.2, -8, 7.2, 1.7].slice(0, count).map((along, k) =>
      street.inTile({
        along: along + 0.8 * sample(seed, k, 9),
        right: curb + 1.2 + 0.8 * sample(seed, k, 10),
      }),
    );
    const sight = street.inTile({ along: 0, right: this.lane });
    this.gathering = play.gather(street.place.life, places, sight, seed);
  }

  protected shatter(along: number) {
    this.things.push({
      ...{ kind: 'shards', along, right: this.lane + 0.1, turn: 0 },
      ...{ length: 2.4, width: 3.1, amount: 1 },
    });
  }

  /** Steam comes out from under the hood, a lot at first and then less and less. */
  protected *steams(): Task {
    const { wreck } = this.rear;
    if (!wreck) return;
    for (let t = 0; t < 110; t += this.dt) {
      wreck.steam = Math.min(1, t / 2.5) * (t < 25 ? 1 : Math.max(0.2, 1 - (t - 25) / 45));
      yield;
    }
    delete wreck.steam;
  }

  /** Where one gets out of a vehicle: on the left at the wheel, or on the right. */
  protected door(car: Car, side: 1 | -1 = -1): Spot {
    const { along, right, turn } = car.stand,
      [c, s] = [Math.cos(turn), Math.sin(turn)];
    const seat = car.long > 5 ? car.long / 2 - 1.3 : 0.35,
      out = side * (car.wide / 2 + 0.32);
    return { along: along + seat * c - out * s, right: right + seat * s + out * c };
  }

  protected driverOf(car: Car, k: number): Someone {
    const { seed } = this;
    const paint = SHIRT_PAINTS[Math.floor(sample(seed, k, 6) * SHIRT_PAINTS.length)]!;
    const one = new Someone(drawSeedOf(seed, k), { paint }, LABELS.driver, this.door(car));
    one.faces = -Math.PI / 2;
    return one;
  }

  protected leaves(one: Someone) {
    // Whatever sent them somewhere is done with them too.
    one.way = [];
    this.people = this.people.filter((other) => other !== one);
  }

  /**
   * They meet where nobody drives, out of the steam and so far apart that both can be seen, are upset,
   * and call the police.
   */
  protected *quarrel(first: Someone, second: Someone): Wait {
    const { lead, rear } = this,
      at = lead.tail;
    this.run(this.toTheCurb(lead, first, at + 3.2));
    yield* this.toTheCurb(rear, second, at + 0.9);
    yield* this.until(() => !first.way.length, 6);
    first.looksAt(rear.stand);
    second.looksAt(lead.stand);
    this.bubble(first, 'scared', 'bumped');
    yield* this.wait(PLAY.bubble + 0.4);
    first.looksAt(second.at);
    second.looksAt(first.at);
    first.pose = 'gesture';
    this.bubble(first, 'angry');
    yield* this.wait(2.2);
    second.pose = 'gesture';
    this.bubble(second, 'sorry', 'sorry');
    yield* this.wait(PLAY.bubble + 0.4);
    delete first.pose;
    // Somebody who looks on knows what to do.
    const [neighbor] = this.gathering?.there() ?? [];
    this.bubble(neighbor ?? second, 'scared', 'call-police');
    yield* this.wait(1.8);
    delete second.pose;
    first.work = 'phone';
    this.bubble(first, 'call');
    // And then they wait.
    yield* this.wait(0.8);
    this.run(this.goes(second, { along: -3.6, right: this.verge }));
    yield* this.wait(3.6);
    delete first.work;
    this.run(this.goes(first, { along: 2.2, right: this.verge }));
  }

  /** Round the free end of their vehicle to the side of the street. */
  protected *toTheCurb(car: Car, one: Someone, along: number): Task {
    const front = car === this.lead,
      round = front ? car.nose + 0.7 : car.tail - 0.7,
      { right } = one.at,
      { verge } = this;
    yield* this.goes(one, { along: round, right }, { along: round, right: verge }, { along, right: verge }); // prettier-ignore
    one.faces = -Math.PI / 2;
  }

  /** Back from the side of the street to the wheel. */
  protected *getsIn(car: Car, one: Someone): Task {
    const front = car === this.lead,
      round = front ? car.nose + 0.7 : car.tail - 0.7,
      door = this.door(car);
    yield* this.goes(
      one,
      ...[{ along: round, right: one.at.right }, { along: round, right: door.right }, door],
    );
    this.leaves(one);
  }

  /** The neighbors have something to look at. */
  protected *gossips(): Task {
    const moods = ['gossip', 'scared', 'photo', 'confused', 'photo', 'gossip'] as const;
    for (let k = 0; this.gathering && k < 12; k++) {
      yield* this.wait(5 + 7 * sample(this.seed, k, 7));
      const there = this.gathering?.there().filter((one) => !this.bubbles.has(one)) ?? [];
      this.bubble(there[k % Math.max(1, there.length)], moods[k % moods.length]!);
    }
  }

  protected *boards(one: Someone, truck: Car, side: number): Task {
    const door = this.door(truck, 1);
    yield* this.goes(one, { along: door.along - 1.8, right: Math.max(side, one.at.right) }, { along: door.along - 0.4, right: door.right }); // prettier-ignore
    this.leaves(one);
  }

  /** The bed goes out, `to` 1, or home, 0, with whatever is on it. */
  protected *slides(truck: Car, to: 0 | 1, load?: { back: number }): Wait {
    const tow = truck.tow!,
      from = tow.bed,
      back = load?.back ?? 0;
    for (let t = 0; t < PLAY.bed;) {
      yield;
      t += this.dt;
      tow.bed = from + (to - from) * smooth(t / PLAY.bed);
      if (load) load.back = back - (from - tow.bed) * TOW_BED.slides;
    }
    tow.bed = to;
  }

  /** The driver of a truck that stands right ahead of a car gets that on its bed, and both drivers get in. */
  protected *loads(truck: Car, rear: Car, second?: Someone): Wait {
    const { seed } = this,
      { slides, front, end } = TOW_BED;
    const tow = (truck.tow ??= { bed: 0 });
    const crew = new Someone(
      drawSeedOf(seed, 21),
      { paint: Paint.orange, kind: 'crew' },
      LABELS.crew,
      this.door(truck, 1),
    );
    crew.faces = Math.PI / 2;
    this.people.push(crew);
    const side = truck.stand.right + truck.wide / 2 + 0.75,
      lever = { along: truck.stand.along - 0.6, right: side };
    yield* this.goes(crew, { along: crew.at.along, right: side }, lever);
    crew.faces = -Math.PI / 2;
    yield* this.slides(truck, 1);

    // The hook goes from the winch, over the bed, to the bumper.
    const hold = truck.stand.along - (end + slides) - 0.7;
    yield* this.goes(crew, { along: hold, right: side }, { along: hold, right: rear.stand.right + 0.45 }); // prettier-ignore
    crew.looksAt(rear.stand);
    crew.work = 'hook';
    const place = () => {
      const { along, right: at, turn } = rear.stand;
      return {
        back: truck.stand.along - along,
        right: at - truck.stand.right,
        turn: turn - truck.stand.turn,
      };
    };
    const winch = front + slides,
      nose = place().back - rear.long / 2;
    for (let t = 0; t < 2.2; t += this.dt) {
      const share = smooth(t / 1.6);
      tow.hook = { back: winch + (nose - winch) * share, right: place().right * share };
      yield;
    }
    delete crew.work;
    yield* this.goes(crew, { along: hold, right: side }, lever);
    crew.faces = -Math.PI / 2;
    this.bubble(crew, 'working', 'towing');
    yield* this.wait(0.8);

    // Up it goes, and home with the bed.
    rear.hazards = false;
    const load = {
      ...{ vehicle: rear.craft, paint: rear.mover.paint, ...place() },
      ...(rear.look !== undefined && { look: rear.look }),
      ...(rear.wreck && { wreck: rear.wreck }),
    };
    tow.load = load;
    tow.winds = true;
    rear.carried = true;
    const middle = (front + end) / 2;
    let pace = 0;
    while (load.back > middle + slides + 0.01) {
      yield;
      const left = load.back - middle - slides;
      pace = Math.min(PLAY.winch, pace + 0.5 * this.dt, Math.sqrt(0.5 * left) + 0.02);
      const by = Math.min(left, pace * this.dt),
        rest = Math.exp(-by / PLAY.linesUp);
      load.back -= by;
      load.right *= rest;
      load.turn *= rest;
      tow.hook = { back: load.back - rear.long / 2, right: load.right };
    }
    delete tow.winds;
    delete tow.hook;
    yield* this.wait(0.9);
    yield* this.slides(truck, 0, load);
    this.clears = true;
    this.bubble(crew, 'thumbs');
    yield* this.wait(0.6);

    // The driver rides along.
    if (second) this.run(this.boards(second, truck, side));
    yield* this.goes(crew, { along: this.door(truck, 1).along - 0.9, right: side }, this.door(truck, 1)); // prettier-ignore
    this.leaves(crew);
    yield* this.until(() => !second || !this.people.includes(second), 20);
    if (second) this.leaves(second);
    yield* this.wait(0.6);
    this.cars.splice(this.cars.indexOf(rear), 1);
    this.play.forget(rear.mover);
  }

  /** Whoever and whatever is there beside the vehicles, from the ground up. */
  protected *extras(near: boolean): Generator<{ owner: object; agent: VisibleAgent }> {
    const { street, seed } = this;
    for (const [i, thing] of this.things.entries()) {
      if (!near && thing.kind !== 'skid') continue;
      const own = thing.kind === 'cone' ? 40 + Math.round((thing.along + 20) * 10) : 30 + i;
      yield { owner: thing, agent: thingAgent(street, thing, seed, own) };
    }
  }
  /** One was seen like this: it looks the same on the bed of a truck. */
  seen(m: Mover, look: number | undefined) {
    const car = this.cars.find(({ mover }) => mover === m);
    if (car && look !== undefined) car.look = look;
  }
}
