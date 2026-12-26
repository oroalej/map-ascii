/**
 * Who bathes at hot springs (SPEC.md §4 "Hot springs"): people by themselves or a few together come in from
 * the gate, go down the steps of one pool, lie in it, wade to another place in it, walk over to the next
 * pool, and go home. Children splash where it is shallow or cool. In a storm and after closing they all
 * walk back to the gate, so nobody vanishes before the visitor's eyes; the steam (steam.ts) goes on.
 */
import type { Ground, Spot } from '../../fields/land';
import { hailReach } from '../../fields/scene';
import type { Seen } from '../../in-view';
import { PEOPLE } from '../../life/config';
import type { EmojiCue } from '../../life/emoji';
import { walkFlap } from '../../life/people';
import { drawSeedOf, sample } from '../../life/random';
import type { VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import { apart, clamp } from '../../math';
import type { LiveTouch } from '../../touch/touches';
import { hourTurned, type LngLat, type Troop, type Wild, type WildCue, type WildScene } from '../../wildlife/scene'; // prettier-ignore
import { inside } from '../../wildlife/plane';
import { alongLine, lengthsOf, minus, off, turned, unit } from '../ways';
import { POOL_FIGURES } from './figures';
import { placeIn, type Bath, type Pool } from './plan';
import { Steam } from './steam';

export const BATHERS = {
  /** Up to how much ground a character covers, m, one sees them; and how far out of the view they go on. */
  far: 1.9,
  beyond: 60,
  /** How many parties are there at most, by the hour: a few early, the most in the afternoon, some at night. */
  most: [[7, 1], [8, 3], [10, 5], [14, 6], [17, 6], [19, 4], [21, 2], [22, 0]], // prettier-ignore
  /** One party so soon after another, s. */
  gap: [9, 26],
  /** How fast they walk and wade, m/s, how far behind each other, m, and how fast they turn, radians a s. */
  walks: 0.95,
  wades: 0.42,
  behind: 1.25,
  turns: 2.6,
  /** How long they stay in a pool once they are all in it, and in one place of it, s; children sooner move on. */
  stays: [70, 170],
  rests: [14, 42],
  child: 0.45,
  /** How far from the rim they lie, m, from each other, and outside of it who sits there. */
  rim: 0.75,
  sits: 0.2,
  /** How warm a pool is that children splash in, at most. */
  mild: 0.6,
  /** This share of them sits on the rim, with their feet in the water. */
  dangles: 0.22,
  /** How often a child splashes, s, and for how long; and somebody lying moves their arms, s. */
  splash: { every: 5, seconds: 1.2 },
  arms: 7,
  /** How long somebody shows how the water is, s, and how many of them do. */
  tells: 3.2,
  tell: 0.55,
  minds: 2.8,
} as const;

const DRESS = [
  [Paint.white, 0xe9ebe8], [Paint.red, 0xe8564a], [Paint.blue, 0x5590ea], [Paint.yellow, 0xf4d552],
  [Paint.green, 0x55c274], [Paint.orange, 0xf0913f], [Paint.purple, 0xc27ad8], [Paint.teal, 0x34bcb4],
] as const; // prettier-ignore
const SKIN = 0xe0ab80,
  HAIR = 0x7d5c48;
const Dice = { size: 841, child: 842, pool: 843, stay: 844, rest: 845, dress: 846, sits: 847, tells: 848, pools: 849, gap: 850, walking: 851 } as const; // prettier-ignore

type Way = { line: Spot[]; far: Float64Array; at: number };
type Member = {
  id: number;
  child: boolean;
  dress: (typeof DRESS)[number];
  at: Spot;
  heads: Spot;
  /** Where they are going, after so many s; and until when they rest where they are. */
  way?: Way | undefined;
  waits: number;
  /** Whether they have got to the party's pool. */
  there: boolean;
  rests: number;
  /** The pool they are in, whether they sit on its rim, and how often they have moved. */
  pool: Pool | undefined;
  sits: boolean;
  /** Where on the rim they sit, or are about to. */
  seat?: { at: Spot; faces: Spot } | undefined;
  moves: number;
  walked: number;
  tells?: { at: number; mood: EmojiCue['mood']; poke?: true } | undefined;
};
/** `until` is known once all of them are in the pool. */
type Party = { seed: number; members: Member[]; pool: Pool; until?: number | undefined; left: number; goes: boolean }; // prettier-ignore
type Place = { bath: Bath; seed: number; steam: Steam; parties: Party[]; next: number; made: number; steams: boolean; peopled: boolean }; // prettier-ignore

const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;
/** How many parties there are at an hour, before the crowd's share. */
export function partiesAt(minutes: number, [opens, closes]: readonly [number, number]): number {
  const hour = minutes / 60;
  if (hour < opens || hour >= closes) return 0;
  const { most } = BATHERS;
  const i = most.findIndex(([at]) => at > hour);
  if (i < 1) return i < 0 ? most.at(-1)![1] : most[0][1];
  const [[from, a], [to, b]] = [most[i - 1]!, most[i]!];
  return Math.max(1, Math.round(a + ((b - a) * (hour - from)) / (to - from)));
}

export class Bathers implements Troop {
  readonly today = true;
  private readonly places: readonly Place[];
  private clock = -Infinity;
  private minutes: number | undefined;
  private poked: LngLat | undefined;

  constructor(
    baths: readonly Bath[],
    private readonly ground: Ground,
  ) {
    this.places = baths.map((bath, i) => {
      const seed = 7301 * (i + 1);
      return { bath, seed, steam: new Steam(bath, ground, drawSeedOf(seed, 0)), parties: [], next: 0, made: 0, steams: false, peopled: false }; // prettier-ignore
    });
  }

  update(scene: WildScene): Wild {
    const { clock, minutes, bounds } = scene;
    const poked = this.poked && this.ground.meters(this.poked);
    this.poked = undefined;
    const gone = clock - this.clock;
    // Whoever comes back after a while, or to another hour, finds them as they are by then.
    const since = gone >= 0 && gone < 2 && !hourTurned(this.minutes, minutes) ? gone : undefined;
    this.clock = clock;
    this.minutes = minutes;
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const seen = new Set<Seen>();
    let fastest = 0;
    for (const place of this.places) {
      const { bath, steam } = place;
      if (!inside(bounds, this.ground.lngLat(bath.middle), BATHERS.beyond + 60)) {
        this.leave(place);
        continue;
      }
      if (poked && bath.poolAt(poked)) steam.puff(poked);
      const cloud = steam.update(scene, place.steams ? since : undefined);
      place.steams = !!cloud;
      if (cloud) {
        touches.push(cloud);
        if (steam.shows(bounds)) seen.add('hot-springs');
      }
      if (scene.wide > BATHERS.far) {
        place.peopled = false;
        continue;
      }
      this.step(place, scene, place.peopled ? since : undefined, cues);
      place.peopled = true;
      let nearest: { far: number; member: Member } | undefined;
      for (const { members } of place.parties)
        for (const member of members) {
          // Not through the gate yet.
          if (member.at === bath.gate) continue;
          if (!inside(bounds, this.ground.lngLat(member.at), 3)) continue;
          if (poked) {
            const far = apart(poked, member.at);
            if (far < Math.min(hailReach(scene.wide), nearest?.far ?? Infinity)) nearest = { far, member }; // prettier-ignore
          }
          added.push(this.shown(member, clock));
          seen.add('soakers');
          if (member.way) fastest = Math.max(fastest, member.pool ? BATHERS.wades : BATHERS.walks);
        }
      if (nearest) nearest.member.tells = { at: clock, mood: moodIn(nearest.member), poke: true }; // prettier-ignore
    }
    return { added, touches, cues, seen: [...seen], fastest };
  }

  private step(place: Place, scene: WildScene, since: number | undefined, cues: WildCue[]) {
    const { bath } = place;
    const { minutes, clock, storm, crowd } = scene;
    const most = storm ? 0 : Math.ceil(partiesAt(minutes, bath.laid.hours) * Math.min(1, crowd));
    if (since === undefined) {
      place.parties = Array.from({ length: most }, () => this.party(place, clock, true));
      place.next = clock + between(BATHERS.gap, sample(place.seed, place.made, Dice.gap));
      return;
    }
    if (clock >= place.next) {
      const here = place.parties.filter(({ goes }) => !goes).length;
      if (here < most) place.parties.push(this.party(place, clock, false));
      place.next = clock + between(BATHERS.gap, sample(place.seed, place.made, Dice.gap));
    }
    for (const party of place.parties) {
      this.decide(place, party, clock, most === 0);
      for (const member of party.members) this.move(place, party, member, clock, since, cues);
    }
    // Each of them is gone once they are at the gate.
    for (const party of place.parties)
      if (party.goes) party.members = party.members.filter(({ way }) => way);
    place.parties = place.parties.filter(({ members }) => members.length);
  }

  /** Some who come together: at the gate, or `there` already. */
  private party(place: Place, clock: number, there: boolean): Party {
    const { bath } = place;
    const seed = drawSeedOf(place.seed, ++place.made);
    const own = (tag: number, nth = 0) => sample(seed, nth, tag);
    const many = 1 + Math.floor(3.2 * own(Dice.size) ** 1.4);
    const members = Array.from({ length: many }, (_, i): Member => {
      const child = i > 0 && own(Dice.child, i) < 0.5;
      return {
        ...{ id: drawSeedOf(seed & 0xffffff, i + 1), child, at: bath.gate, heads: [-1, 0], waits: i * (BATHERS.behind / BATHERS.walks) }, // prettier-ignore
        dress: DRESS[Math.floor(own(Dice.dress, i) * DRESS.length)]!,
        ...{ rests: 0, pool: undefined, sits: false, there: false, moves: 0, walked: 0 },
      };
    });
    const pool = this.choose(place, members, seed, 0);
    const party: Party = { seed, members, pool, left: 1 + Math.floor(3 * own(Dice.pools)), goes: false }; // prettier-ignore
    if (!there) {
      for (const member of members) this.send(place, party, member, pool);
      return party;
    }
    party.until = clock + between(BATHERS.stays, own(Dice.stay)) * (1 - 0.8 * own(Dice.stay, 1));
    for (const member of members) {
      member.waits = 0;
      this.settle(place, party, member, pool, clock);
    }
    return party;
  }

  /** Which pool they go to: children where it is not too hot, and each party to another than the last. */
  private choose(
    { bath, parties }: Place,
    members: readonly Member[],
    seed: number,
    nth: number,
    last?: Pool,
  ): Pool {
    // prettier-ignore
    const child = members.some((member) => member.child);
    const taken = (pool: Pool) => parties.reduce((sum, one) => sum + (one.pool === pool && !one.goes ? one.members.length : 0), 0); // prettier-ignore
    const weights = bath.pools.map((pool) => pool === last ? 0 : (child && pool.heat > BATHERS.mild ? 0.25 : 1) * (0.35 + pool.heat) * Math.max(0.04, pool.area / 14 - taken(pool))); // prettier-ignore
    let left = sample(seed, nth, Dice.pool) * weights.reduce((a, b) => a + b, 0);
    return bath.pools.find((_, i) => (left -= weights[i]!) <= 0) ?? bath.pools[0]!;
  }

  private decide(place: Place, party: Party, clock: number, closed: boolean) {
    if (party.goes) return;
    const { bath } = place;
    if (!closed) {
      if (party.until === undefined && party.members.every(({ there }) => there))
        party.until = clock + between(BATHERS.stays, sample(party.seed, party.left, Dice.stay));
      if (party.until === undefined || clock < party.until || party.members.some(({ way }) => way))
        return;
    }
    party.left--;
    party.goes = closed || party.left <= 0;
    if (party.goes) {
      party.members.forEach((member, i) => {
        // Who is not in yet turns round where they are.
        const out = outOf(member, party);
        const line = member.at === bath.gate ? [] : [...out, ...bath.way(out.at(-1)!, bath.gate)];
        member.waits = i * 1.5;
        this.lead(member, line);
      });
      return;
    }
    const next = this.choose(place, party.members, party.seed, party.left, party.pool);
    party.members.forEach((member, i) => {
      member.waits = i * 1.5;
      this.send(place, party, member, next);
    });
    party.pool = next;
    party.until = undefined;
  }

  /** Off to a place in a pool, by the paths. */
  private send(place: Place, party: Party, member: Member, pool: Pool) {
    const { bath } = place;
    const out = outOf(member, party);
    member.there = false;
    member.moves++;
    const to = placeIn(pool, member.id, member.moves, BATHERS.rim, othersIn(place, member));
    this.lead(member, [...out, ...bath.way(out.at(-1)!, pool.steps), off(pool.steps, pool.enters, 0.9), to]); // prettier-ignore
  }
  private lead(member: Member, line: readonly Spot[]) {
    // A corner that is hardly one would only make them stop and turn.
    const clean = line.filter((at, i) => !i || apart(at, line[i - 1]!) > 0.05);
    member.sits = false;
    member.seat = undefined;
    member.way = clean.length > 1 ? { line: clean, far: lengthsOf(clean), at: 0 } : undefined;
  }

  /** They are at their place in it: lying there, or on the rim beside it. */
  private settle(place: Place, party: Party, member: Member, pool: Pool, clock: number) {
    member.pool = pool;
    member.there = true;
    member.moves++;
    member.at = placeIn(pool, member.id, member.moves, BATHERS.rim, othersIn(place, member, party));
    const way = 2 * Math.PI * sample(member.id, member.moves, Dice.walking);
    member.heads = [Math.cos(way), Math.sin(way)];
    if (!member.child && sample(member.id, member.moves, Dice.sits) < BATHERS.dangles) this.sit(member, pool, true); // prettier-ignore
    this.rest(member, clock);
  }
  private rest(member: Member, clock: number) {
    const { rests, child } = BATHERS;
    member.rests = clock + between(rests, sample(member.id, member.moves, Dice.rest)) * (member.child ? child : 1); // prettier-ignore
  }
  /** To the rim next to them, where they sit down and look in: at once, or by wading there. */
  private sit(member: Member, pool: Pool, now: boolean) {
    const at = seatBy(pool, member.at);
    if (!at) return;
    const seat = { at, faces: unit(minus(pool.middle, at)) };
    if (!now) this.lead(member, [member.at, at]);
    member.seat = seat;
    if (!now) return;
    [member.at, member.heads] = [at, seat.faces];
    member.pool = undefined;
    member.sits = true;
  }

  private move(place: Place, party: Party, member: Member, clock: number, since: number, cues: WildCue[]) {
    const { way } = member;
    if (!way) {
      if (member.seat) member.heads = turned(member.heads, member.seat.faces, since * BATHERS.turns);
      if (member.child && member.pool && splashing(member.id, clock) && !splashing(member.id, clock - since)) // prettier-ignore
        this.hear(sample(member.id, Math.floor(clock), Dice.tells) < 0.3 ? 'frolic' : 'dip', member, cues);
      if (party.goes || clock < member.rests) return;
      // To another place in the same pool.
      const { pool } = party;
      member.moves++;
      const others = othersIn(place, member);
      const from = member.sits ? [member.at, off(member.at, member.seat!.faces, BATHERS.rim + 0.4)] : [member.at]; // prettier-ignore
      this.lead(member, [...from, placeIn(pool, member.id, member.moves, BATHERS.rim, others)]);
      this.rest(member, clock);
      return;
    }
    if (member.waits > 0) {
      member.waits -= since;
      return;
    }
    const long = way.far.at(-1)!;
    const step = Math.min(long - way.at, since * (member.pool ? BATHERS.wades : BATHERS.walks));
    way.at += step;
    member.walked += step;
    const now = alongLine(way.line, way.far, way.at);
    member.at = now.at;
    member.heads = turned(member.heads, now.way, since * BATHERS.turns);
    const pool = place.bath.poolAt(now.at);
    if (pool && !member.pool) {
      this.hear('dip', member, cues);
      if (sample(member.id, member.moves, Dice.tells) < BATHERS.tell) member.tells = { at: clock + 0.6, mood: moodIn({ pool, child: member.child }) }; // prettier-ignore
    }
    member.pool = pool;
    if (way.at < long) return;
    member.way = undefined;
    if (party.goes) return;
    member.there = true;
    this.rest(member, clock);
    if (member.seat) member.sits = true;
    else if (!member.child && pool && sample(member.id, member.moves, Dice.sits) < BATHERS.dangles) this.sit(member, pool, false); // prettier-ignore
  } // prettier-ignore

  private hear(kind: WildCue['kind'], { id, at }: Member, cues: WildCue[]) {
    const [lng, lat] = this.ground.lngLat(at);
    cues.push({ kind, id, lng, lat, calm: true });
  }

  private shown(member: Member, clock: number): VisibleAgent {
    const { id, at, heads, pool, child, dress, sits, way, walked, tells } = member;
    const { ground } = this;
    const [lng, lat] = ground.lngLat(at);
    const flap = way && !(member.waits > 0) ? walkFlap(walked, child ? 0.5 : PEOPLE.stride) : 0;
    const said = tells && clock >= tells.at && clock < tells.at + (tells.poke ? BATHERS.minds : BATHERS.tells); // prettier-ignore
    const all: VisibleAgent = {
      ...{ kind: 'person', lng, lat, flap, drawSeed: id, stays: true },
      // On the planks over the stream as well, and on the rim: no water hides them.
      bathing: true,
      ahead: ground.lngLat(off(at, heads, 1)),
      side: ground.lngLat(off(at, heads, 0, 1)),
      fieldLabel: pool || sits ? 'Bather in the hot springs (simulated)' : 'On the way to the hot springs (simulated)', // prettier-ignore
      ...(said && { emoji: { id: `springs/${id}/${tells.at}`, subject: 'person', mood: tells.mood, ...(tells.poke && { poke: true }) } }), // prettier-ignore
    };
    if (!pool) {
      const figure = sits ? 'seated' : child ? 'child' : 'adult';
      return { ...all, people: [{ figure, paint: dress[0], lateral: 0, back: 0, flap }] };
    }
    const own = (sample(id, 0, Dice.rest) + clock / BATHERS.arms) % 1;
    const step = way ? 1 + (Math.floor(walked / 0.35) & 1) : child ? splashing(id, clock) : own < 0.25 ? 1 + (Math.floor(own * 16) & 1) : 0; // prettier-ignore
    return {
      ...all,
      drawn: [{ figure: POOL_FIGURES[child ? 'kid' : 'soaks'], step, colors: [dress[1], SKIN, HAIR], bare: true, tall: 0.3 }], // prettier-ignore
    };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.clock = -Infinity;
    for (const place of this.places) this.leave(place);
  }
  /** Whoever comes back finds them all anew. */
  private leave(place: Place) {
    place.parties = [];
    place.steams = place.peopled = false;
    place.steam.clear();
  }
}

/** The place on a pool's rim nearest to somebody, a little outside of it; none by its steps, which stay free. */
function seatBy({ ring, middle, steps }: Pool, from: Spot): Spot | undefined {
  let [best, least]: [Spot | undefined, number] = [undefined, Infinity];
  ring.forEach((b, i) => {
    const a = ring[(i || ring.length) - 1]!;
    const [long, to] = [minus(b, a), minus(from, a)];
    const share = clamp((long[0] * to[0] + long[1] * to[1]) / (long[0] ** 2 + long[1] ** 2 || 1));
    const at = off(a, long, share);
    const far = apart(at, from);
    if (far < least && apart(at, steps) > 1.6) [best, least] = [at, far];
  });
  return best && off(best, unit(minus(middle, best)), -BATHERS.sits);
}

/** Which hand a child splashes with, or none. */
function splashing(id: number, clock: number): 0 | 1 | 2 {
  const { every, seconds } = BATHERS.splash;
  const now = (clock + every * sample(id, 1, Dice.rest)) % every;
  return now < seconds ? ((1 + (Math.floor(now * 5) & 1)) as 1 | 2) : 0;
}
const moodIn = ({ pool, child }: Pick<Member, 'pool' | 'child'>): EmojiCue['mood'] =>
  !pool ? 'wave' : pool.heat <= 0.1 ? 'icy' : child && pool.heat <= BATHERS.mild ? 'playful' : 'soaking'; // prettier-ignore

/** From where they are, in a pool or on its rim, to its steps; or just that place if they are on a path. */
const outOf = ({ pool, sits, at }: Member, party: Party): Spot[] => {
  const { steps, enters } = pool ?? party.pool;
  return pool || sits ? [at, off(steps, enters, 0.9), steps] : [at];
};

/** Where all the others are, or will be. */
const othersIn = ({ parties }: Place, but: Member, own?: Party): Spot[] =>
  [...parties, ...(own ? [own] : [])].flatMap(
    ({ members }) =>
    members.filter((one) => one !== but && (one.pool || one.way)).map(({ way, at }) => way?.line.at(-1) ?? at), // prettier-ignore
  );
