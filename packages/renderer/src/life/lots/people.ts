import type { EmojiMood, ParkingAttendant } from '@atlas/shared';
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { inHours, LIFE_ZOOM, UMBRELLA_MOTION, umbrellaShare, underUmbrella } from '../config';
import type { Pose } from '../curves';
import { LifeLine } from '../geometry';
import { approach, type MotionLimit } from '../motion';
import type { Point } from '../occupancy';
import { SHIRT_PAINTS, UMBRELLA_PAINTS, walkFlap, type PersonLook } from '../people';
import { Patience, takesIt } from '../pokes';
import type { LngLatBounds } from '../procession';
import { drawSeedOf, hashString, sample } from '../random';
import type { LifeWeather, VisibleAgent, Walker } from '../simulate';
import type { TapReply } from '../tap';
import { UmbrellaMotion } from '../umbrellas';
import { VEHICLES, type CraftType } from '../vehicles';
import { AFOOT, lengthOf, Stroll, touches, type About, type Passing } from './afoot';
import { Attendant, ATTENDANT } from './attendant';
import { LotBubbles } from './bubbles';
import { bodyOf } from './lot-state';
import type {
  Bay,
  Lot,
  LotCar,
  LotConfig,
  LotDeed,
  LotSight,
  LotWorld,
  Mover,
  TileLife,
} from './types';
import { bayOf, Ground, LotGround, WAYS } from './ways';

export const LOT_PEOPLE = {
  /** So many cars at most have their people on foot at once, in a lot and in view. */
  perLot: 6,
  most: 14,
  /** How far beyond the view they still walk, m. */
  about: 40,
  /** How fast, m/s: each their own, and faster in the rain without an umbrella. */
  pace: [1.1, 1.35],
  wet: 1.35,
  /** How likely there is a second one and a third, and that either is a child. */
  second: 0.6,
  third: 0.3,
  child: 0.4,
  /** How many of those who come back carry what they bought. */
  bags: 0.55,
  /** They get out one after another, so long apart, s. */
  out: 0.7,
  /** Beside its doors, m from the car's side; and how far behind it they are out of the bay. */
  door: 0.38,
  tail: WAYS.behind.at,
  /** Side by side, or one behind the other, m. */
  abreast: 0.75,
  file: 0.95,
  /** Where there is no room for two, one stays behind the other for so long, s. */
  narrow: 1.5,
  /** A car waits for its people for so long, s, or for so much longer than their way takes. */
  waits: 40,
  spare: 15,
  /** And once more if they have no more than this left, m. */
  nearly: 15,
  /** Nobody walks farther than this, m. */
  far: 110,
  /** A car stops so far before someone, m, and looks out for them from so far. */
  stop: 0.9,
  sees: 18,
  /** So many of those who come in a car tell on the way what they think, so long after they set out,
   * s; and so many of them who aren't alone say it, the others show it. */
  tells: 0.6,
  after: [3, 9],
  words: 0.6,
  /** How long whoever was clicked waves, s. */
  waves: 2.5,
} as const;

export const LOT_LABELS = {
  in: 'Person who has just parked (simulated)',
  out: 'Person going to their car (simulated)',
} as const;

const SEED = hashString('parking-lot-people');

/** How they feel on the way to the door, back to the car, and back with what they bought. */
const MOODS = {
  in: ['happy', 'cool', 'relaxed'],
  out: ['confused', 'happy', 'tired'],
  bags: ['gift', 'happy', 'tired'],
} as const satisfies Record<string, readonly EmojiMood[]>;

/** One of those who came in a car. */
class Member {
  gone = false;
  /** For so long yet they walk behind the first, not beside them, s. */
  narrow = 0;
  waves?: { until: number; cue: NonNullable<VisibleAgent['emoji']> };
  constructor(
    readonly walk: Stroll,
    readonly look: Walker,
    readonly seed: number,
    /** Seconds until they set out. */
    public wait: number,
    readonly carries: boolean,
  ) {}
}
type Party = {
  life: TileLife;
  lot: Lot;
  car: LotCar;
  goes: 'in' | 'out';
  members: Member[];
  pace: number;
  since: number;
  /** After so long the car leaves without them. */
  limit: number;
  /** Whether it has waited longer already, as they were nearly there. */
  waited?: true;
  /** After so long one of them tells what they think, s; once. */
  tells: number;
};
/** Where people walk at a lot, and where to; ways are the same for every car of a bay. */
type Site = {
  ground: LotGround;
  goal: Point | undefined;
  ways: Map<string, readonly Point[] | undefined>;
};
const NOWHERE: Partial<Site> = {};
type View = { zoom: number | undefined; bounds: LngLatBounds | undefined };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const seatsOf = (vehicle: CraftType) =>
  vehicle === 'bicycle' ? 1 : vehicle === 'motorcycle' ? 2 : 3;

/**
 * Whoever walks between a parked car and the door, and the attendant who waves cars in and out.
 * Tells nobody how cars move; it only slows down those who have people ahead of them.
 */
export class LotPeople {
  private attendant?: ParkingAttendant | undefined;
  private readonly parties = new Map<LotCar, Party>();
  private readonly attendants = new Map<Lot, Attendant>();
  /** Who came in which car, for when they go back to it. */
  private crews = new WeakMap<LotCar, number>();
  private sites = new WeakMap<Lot, Site>();
  /** Where cars are now and where they were a step ago, m, for which way they go. */
  private passed = new Map<object, Point>();
  private was = new Map<object, Point>();
  /** The lots without a place for one. */
  private unmanned = new WeakSet<Lot>();
  /** The lots in view whose attendant has not come yet. */
  private readonly before = new Set<Lot>();
  /** Everyone on foot, for those who drive there. */
  private walkers = new Map<TileLife, Stroll[]>();
  private readonly umbrellas = new UmbrellaMotion();
  private readonly patience = new Patience();
  private view: View = { zoom: undefined, bounds: undefined };
  private serial = 0;
  /** How many are out under an umbrella, 0-1, if it rains. */
  private wet?: number | undefined;

  constructor(
    private readonly world: LotWorld,
    private readonly bubbles = new LotBubbles(world),
  ) {}

  configure(config: LotConfig | undefined) {
    this.attendant = config?.attendant;
    this.attendants.clear();
  }

  /** Who came in this car gets out and walks to the door of the lot. */
  getOut(life: TileLife, lot: Lot, car: LotCar): void {
    this.crews.set(car, this.crewOf(life, car, ++this.serial));
    this.setOut(life, lot, car, 'in');
  }

  /** Who this car belongs to sets off for it from the door. */
  fetch(life: TileLife, lot: Lot, car: LotCar): void {
    const party = this.parties.get(car);
    if (!party) this.setOut(life, lot, car, 'out');
    else if (party.goes === 'in') this.turnBack(party);
  }

  /** Whether those who were on their way to it sit in it now, or never were. */
  aboard(car: LotCar): boolean {
    const party = this.parties.get(car);
    return party?.goes !== 'out' || party.since > party.limit;
  }

  /** A car does something at a bay: the attendant, if one is near, sees to it. Each step it does. */
  guide(life: TileLife, lot: Lot, car: object, at: Point, deed: LotDeed, bay?: Bay): void {
    const { perMeter } = life;
    this.attendants.get(lot)?.sees(car, { x: at.x / perMeter, y: at.y / perMeter }, deed, bay);
  }

  /** Slows down who has any of them ahead. */
  limit(life: TileLife, m: Mover, dt: number, brake: number, out: MotionLimit): void {
    const walkers = this.walkers.get(life);
    if (!walkers?.length || !m.vehicle || m.offRoad) return;
    const { perMeter } = life;
    const { sees, stop } = LOT_PEOPLE;
    const near = (p: Point) =>
      Math.abs(p.x * perMeter - m.x) + Math.abs(p.y * perMeter - m.y) < 1.5 * sees * perMeter;
    if (!walkers.some(near)) return;
    const { x, y, hx, hy } = life.pose(m);
    const { length, width } = VEHICLES[m.vehicle];
    for (const walker of walkers) {
      const dx = walker.x - x / perMeter,
        dy = walker.y - y / perMeter;
      const gap = dx * hx + dy * hy - length / 2 - AFOOT.half;
      if (gap < -length / 2 || gap > sees) continue;
      if (Math.abs(dy * hx - dx * hy) > width / 2 + AFOOT.half + 0.05) continue;
      // Behind someone who walks the same way it goes on as slowly as they do.
      const lead = walker.moves ? Math.max(0, walker.hx * hx + walker.hy * hy) : 0;
      const room = Math.max(0, gap - stop) * perMeter;
      out.target = Math.min(out.target, approach(room, lead * perMeter, brake));
      if (dt > 0) out.cap = Math.min(out.cap, (Math.max(0, gap - 0.2) * perMeter) / dt);
    }
  }

  /** `full`: the lots without a free bay. */
  step(
    dt: number,
    zoom: number | undefined,
    bounds: LngLatBounds | undefined,
    minutes: number | undefined,
    full: ReadonlySet<Lot>,
  ): void {
    this.view = { zoom, bounds };
    this.walkers = new Map();
    if (dt > 0) {
      [this.was, this.passed] = [this.passed, this.was];
      this.passed.clear();
    }
    if (!this.closeUp()) {
      this.parties.clear();
      this.attendants.clear();
      this.before.clear();
      return;
    }
    const tiles = new Set(this.world.tiles());
    for (const [car, party] of this.parties)
      if (
        !tiles.has(party.life) ||
        !this.seen(party) ||
        // The hour was changed, and their car is gone.
        (party.goes === 'out' && !party.life.parked.includes(car))
      )
        this.parties.delete(car);
    for (const [lot, { life }] of this.attendants)
      if (!tiles.has(life) || !this.inView(life, lot.middle)) this.attendants.delete(lot);
    this.post(tiles, minutes);
    if (!this.parties.size && !this.attendants.size) return;
    const abouts = new Map<Lot, About>();
    const about = (life: TileLife, lot: Lot) => {
      let known = abouts.get(lot);
      if (!known) abouts.set(lot, (known = this.about(life, lot, dt)));
      return known;
    };
    if (dt > 0) {
      const { world } = this;
      for (const [car, party] of this.parties) {
        // Whoever the visitor looks at keeps still, and so do those with them.
        if (party.members.some((member) => world.held(member))) continue;
        if (!this.walk(party, dt, about(party.life, party.lot))) this.parties.delete(car);
        else if (party.since > party.tells) this.tell(party, minutes);
      }
      for (const [lot, one] of this.attendants) {
        if (world.held(one)) continue;
        const said = {
          full: full.has(lot),
          minutes,
          clock: this.world.emojiClock(),
          bubbles: this.bubbles,
        };
        if (!one.step(dt, () => about(one.life, lot), said)) this.attendants.delete(lot);
      }
    }
    for (const { life, members } of this.parties.values())
      for (const { walk, wait, gone } of members) if (!gone && wait <= 0) this.onFoot(life, walk);
    for (const { life, walk } of this.attendants.values()) this.onFoot(life, walk);
  }
  private onFoot(life: TileLife, walk: Stroll) {
    const all = this.walkers.get(life);
    if (all) all.push(walk);
    else this.walkers.set(life, [walk]);
  }

  show(weather: LifeWeather, bounds: LngLatBounds | undefined, room: number): LotSight[] {
    const all: LotSight[] = [];
    if (!this.closeUp()) return all;
    const share = umbrellaShare(weather.rain, weather.sunAltitude);
    this.wet = weather.rain > 0.3 ? share : undefined;
    const clock = this.world.emojiClock();
    const offer = (life: TileLife, owner: object, walk: Stroll, agent: Partial<VisibleAgent>) => {
      const { perMeter, tile } = life;
      const p = { x: walk.x * perMeter, y: walk.y * perMeter };
      if (all.length >= room || !this.world.owns(life, p)) return;
      const [lng, lat] = tileToLngLat(tile, p);
      const [west, south, east, north] = bounds ?? [-180, -90, 180, 90];
      if (lng < west || lng > east || lat < south || lat > north) return;
      const ahead = tileToLngLat(tile, {
        x: p.x + walk.hx * perMeter,
        y: p.y + walk.hy * perMeter,
      });
      const shown: VisibleAgent = {
        kind: 'person',
        lng,
        lat,
        ahead,
        flap: 0,
        stays: true,
        ...agent,
      };
      this.bubbles.dress(owner, shown, clock);
      all.push({ owner, agent: shown });
    };
    for (const { life, goes, members } of this.parties.values())
      for (const member of members) {
        const { walk, look, seed, wait, gone, carries, waves } = member;
        if (gone || wait > 0) continue;
        const flap = walk.moves ? walkFlap(walk.walked, look.figure === 'child' ? 0.5 : 0.6, look.step) : 0; // prettier-ignore
        const person: PersonLook = {
          figure: carries && goes === 'out' ? 'basket' : look.figure,
          ...{ paint: look.shirt, lateral: 0, back: 0, flap },
        };
        const waving = waves && clock < waves.until;
        if (waving && !walk.moves) person.pose = 'hail';
        offer(life, member, walk, {
          flap,
          people: [this.under(person, look, share, clock)],
          fieldLabel: LOT_LABELS[goes],
          drawSeed: drawSeedOf(seed, 0),
          ...(waving && { emoji: waves.cue }),
        });
      }
    for (const one of this.attendants.values()) offer(one.life, one, one.walk, one.look(clock));
    return all;
  }

  /** The same person with their umbrella as far open as it is. */
  private under(look: PersonLook, walker: Walker, share: number, clock: number): PersonLook {
    if (walker.figure !== 'adult') return look;
    const { zoom } = this.view;
    const want = underUmbrella(walker, share);
    const open =
      zoom === undefined || zoom >= UMBRELLA_MOTION.zoom
        ? this.umbrellas.look(walker, want, clock)
        : Number(want);
    if (open <= 0) return look;
    const { figure, paint } = look;
    return {
      ...{ ...look, figure: 'umbrella', paint: walker.canopy },
      ...(open < 1 && { canopy: { open, figure, paint } }),
    };
  }

  /**
   * Whether one of them stands where a car would be: `pose` in units of the tile. For whoever turns
   * into a bay or out of one, who waits then for a moment.
   */
  inTheWay(life: TileLife, pose: Pose, vehicle: CraftType): boolean {
    const walkers = this.walkers.get(life);
    if (!walkers) return false;
    const body = bodyOf(pose, vehicle, life.perMeter);
    return walkers.some((walker) => touches(body, walker, 0));
  }

  /** Whoever was clicked waves or calls out, if it is one of them. */
  wave(owner: object): TapReply | undefined {
    const clock = this.world.emojiClock();
    if (owner instanceof Attendant)
      return this.attendants.get(owner.lot) === owner
        ? owner.waves(clock, this.patience.poke(owner, clock))
        : undefined;
    if (!(owner instanceof Member)) return;
    if (![...this.parties.values()].some(({ members }) => members.includes(owner))) return;
    const reply = takesIt(owner.look.figure, this.patience.poke(owner, clock));
    const id = `lot/tap/${++this.serial}`;
    const cue = { id, subject: 'person', mood: reply.mood, poke: true } as const;
    owner.waves = { until: clock + LOT_PEOPLE.waves, cue };
    return reply;
  }

  clear(): void {
    this.parties.clear();
    this.attendants.clear();
    this.walkers.clear();
    this.passed.clear();
    this.was.clear();
    this.before.clear();
    this.crews = new WeakMap();
    this.sites = new WeakMap();
    this.unmanned = new WeakSet();
    this.bubbles.clear();
    this.serial = 0;
  }

  private closeUp() {
    const { zoom } = this.view;
    return zoom === undefined || zoom >= LIFE_ZOOM.person.min;
  }
  private inView(life: TileLife, p: Point): boolean {
    const { bounds } = this.view;
    if (!bounds) return true;
    const about = LOT_PEOPLE.about * life.perMeter;
    const a = lngLatToTile(life.tile, bounds[0], bounds[3]),
      b = lngLatToTile(life.tile, bounds[2], bounds[1]);
    return p.x > a.x - about && p.x < b.x + about && p.y > a.y - about && p.y < b.y + about;
  }

  /** Whether any of them who are still on their way is in view, or their car. */
  private seen({ life, car, members }: Party): boolean {
    if (this.inView(life, car)) return true;
    const { perMeter } = life;
    return members.some(
      ({ gone, walk }) =>
        !gone && this.inView(life, { x: walk.x * perMeter, y: walk.y * perMeter }),
    );
  }

  /** What never changes about those who came in a car. */
  private crewOf(life: TileLife, { x, y, paint, vehicle }: LotCar, visit: number) {
    const { tile } = life;
    const place = `${tile.x}/${tile.y}/${Math.round(x)}/${Math.round(y)}/${paint}/${vehicle}`;
    return (hashString(place) ^ Math.imul(visit, 0x9e3779b9) ^ SEED) >>> 0;
  }

  private siteOf(life: TileLife, lot: Lot): Site {
    let site = this.sites.get(lot);
    if (!site) {
      const ground = new LotGround(life, lot);
      const { perMeter } = life;
      const goal = lot.door
        ? { x: lot.door.x / perMeter, y: lot.door.y / perMeter }
        : wayOut(life, lot, ground);
      this.sites.set(lot, (site = { ground, goal, ways: new Map() }));
    }
    return site;
  }

  private setOut(life: TileLife, lot: Lot, car: LotCar, goes: Party['goes']) {
    const { perLot, most, pace, far, waits, spare, out } = LOT_PEOPLE;
    if (!this.closeUp() || !this.inView(life, car) || this.parties.size >= most) return;
    let here = 0;
    for (const party of this.parties.values()) if (party.lot === lot) here++;
    if (here >= perLot) return;
    let seed = this.crews.get(car);
    if (seed === undefined) this.crews.set(car, (seed = this.crewOf(life, car, 0)));
    const own = (tag: number) => sample(seed, 0, tag);
    const members: Member[] = [];
    const speed = pace[0] + (pace[1] - pace[0]) * own(1);
    let longest = 0;
    const seats = seatsOf(car.vehicle);
    const count = 1 + +(seats > 1 && own(2) < LOT_PEOPLE.second) + +(seats > 2 && own(2) < LOT_PEOPLE.third); // prettier-ignore
    for (let i = 0; i < count; i++) {
      const way = this.wayFrom(life, lot, car, i ? 1 : -1, i === 2) ?? this.wayFrom(life, lot, car, i ? -1 : 1, i === 2); // prettier-ignore
      if (!way) continue;
      const path = goes === 'in' ? way : [...way].reverse();
      const length = lengthOf(path);
      if (length > far) continue;
      longest = Math.max(longest, length);
      const [from, to] = [path[0]!, path[1]!];
      const reach = distance(from, to) || 1;
      const walk = new Stroll(from, (to.x - from.x) / reach, (to.y - from.y) / reach);
      walk.goes(path);
      const looks = (tag: number) => sample(seed, i, tag);
      const child = i > 0 && looks(3) < LOT_PEOPLE.child;
      const look: Walker = {
        figure: child ? 'child' : 'adult',
        shirt: SHIRT_PAINTS[Math.floor(looks(4) * SHIRT_PAINTS.length)]!,
        umbrella: looks(5),
        canopy: UMBRELLA_PAINTS[Math.floor(looks(6) * UMBRELLA_PAINTS.length)]!,
        ...{ lateral: 0, back: 0, step: looks(7) < 0.5 ? 0 : 1 },
      };
      // One of them has it all.
      const carries = i === Math.min(1, count - 1) && !child && own(8) < LOT_PEOPLE.bags;
      members.push(new Member(walk, look, seed ^ Math.imul(i + 1, 0x51ed270b), out * (i + 0.6), carries)); // prettier-ignore
    }
    if (!members.length) return;
    const limit = Math.max(waits, longest / speed + spare);
    const [soon, late] = LOT_PEOPLE.after;
    const back = goes === 'out' ? 20 : 0;
    const tells = own(9 + back) < LOT_PEOPLE.tells ? soon + (late - soon) * own(10 + back) : Infinity; // prettier-ignore
    this.parties.set(car, { life, lot, car, goes, members, pace: speed, since: 0, limit, tells });
  }

  /** From the doors on a side of a car, out behind it and to where they all go. */
  private wayFrom(life: TileLife, lot: Lot, car: LotCar, side: 1 | -1, back: boolean) {
    const { ground, goal, ways } = this.siteOf(life, lot);
    const bay = bayOf(lot, car);
    if (!goal || !bay) return;
    const { perMeter } = life;
    const { length, width } = VEHICLES[car.vehicle];
    const across = side * (width / 2 + LOT_PEOPLE.door);
    // Along the car, from its middle to its nose.
    const at = (along: number): Point => ({
      x: car.x / perMeter + car.hx * along - car.hy * across,
      y: car.y / perMeter + car.hy * along + car.hx * across,
    });
    const doors = at(back ? -0.1 * length : 0.08 * length);
    if (ground.at(doors) === Ground.shut) return;
    // Cars that were backed in have their nose at the aisle.
    const nose = car.hx * bay.hx + car.hy * bay.hy > 0 ? -1 : 1;
    const out = at(nose * (length / 2 + LOT_PEOPLE.tail));
    const key = `${lot.bays.indexOf(bay)}/${side * nose}/${car.vehicle}`;
    if (!ways.has(key)) ways.set(key, ground.route(out, goal));
    const way = ways.get(key);
    return way && [doors, ...way];
  }

  private turnBack(party: Party) {
    party.goes = party.goes === 'in' ? 'out' : 'in';
    party.since = 0;
    // Whoever is inside already stays there; if all are, they come out again.
    party.members = party.members.filter(({ gone }) => !gone);
    for (const { walk } of party.members) walk.turnsBack();
  }

  /** Moves everyone of a car on; false once they are where they go. */
  private walk(party: Party, dt: number, about: About): boolean {
    const { goes, members, pace } = party;
    party.since += dt;
    if (goes === 'out' && party.since > party.limit) {
      const left = Math.max(...members.map(({ gone, walk }) => (gone ? 0 : walk.left)));
      // Whoever is nearly there, and was only kept by the traffic, is waited for.
      if (left < LOT_PEOPLE.nearly && !party.waited) {
        party.waited = true;
        party.limit = party.since + left / pace + LOT_PEOPLE.spare;
      } else this.turnBack(party);
    }
    const out = members.filter(({ gone, wait }) => !gone && wait <= 0);
    const [first] = out;
    const most = Math.max(...out.map(({ walk }) => walk.left));
    const hurried = this.wet !== undefined && !underUmbrella(members[0]!.look, this.wet);
    for (const member of members) {
      if (member.gone) continue;
      if (member.wait > 0) {
        member.wait -= dt;
        continue;
      }
      const { walk } = member;
      let speed = pace;
      if (hurried) speed *= LOT_PEOPLE.wet;
      let wish = 0;
      if (member === first) {
        // Whoever goes first waits for the others.
        if (most > walk.left + 2.5) speed *= 0.6;
      } else if (first) {
        const i = out.indexOf(member);
        const right = (i % 2 ? 1 : -1) * LOT_PEOPLE.abreast;
        member.narrow = walk.hasRoom(about.ground, right) ? member.narrow - dt : LOT_PEOPLE.narrow;
        if (member.narrow <= 0) wish = right;
        const behind = walk.left - first.walk.left - (wish ? 0.1 : LOT_PEOPLE.file * i);
        speed *= Math.max(0.55, Math.min(1.35, 1 + 0.5 * behind));
      }
      walk.step(dt, speed, about, wish);
      // On the way to the car, the last corner is right behind it.
      const { ahead } = walk;
      const last = goes === 'out' ? ahead.at(-1) : undefined;
      const to = ahead.at(last ? -2 : -1);
      if (to) {
        const { left } = walk;
        walk.goesRound(about, to, last);
        // Whoever has a longer way now, round a car, gets the time for it.
        if (walk.left > left + 1)
          party.limit = Math.max(party.limit, party.since + walk.left / pace + LOT_PEOPLE.spare);
      }
      if (walk.there) member.gone = true;
    }
    return members.some(({ gone }) => !gone);
  }

  /** One of them says what they think as they walk, or shows it. */
  private tell(party: Party, minutes: number | undefined) {
    party.tells = Infinity;
    const { goes, members } = party;
    const [first] = members;
    if (!first || first.gone || first.wait > 0) return;
    const own = (tag: number) => sample(first.seed, goes === 'out' ? 1 : 0, tag);
    const what = goes === 'out' && members.some(({ carries }) => carries) && own(11) < 0.6 ? 'bags' : goes; // prettier-ignore
    const clock = this.world.emojiClock();
    const talks = members.length > 1 && first.look.figure === 'adult' && own(12) < LOT_PEOPLE.words;
    if (talks && this.bubbles.says(first, `parking-${what}`, clock, minutes)) return;
    const moods = MOODS[what];
    const mood = this.wet === undefined ? moods[Math.floor(own(13) * moods.length)]! : 'rained';
    this.bubbles.feels(first, mood, clock, 'person');
  }

  /** What stands and drives about a lot now. */
  private about(life: TileLife, lot: Lot, dt: number): About {
    const { perMeter } = life;
    const { ground } = this.siteOf(life, lot);
    const [left, top, right, bottom] = ground.bounds(perMeter);
    const near = ({ x, y }: Point) => x > left && y > top && x < right && y < bottom;
    const cars: Passing[] = [];
    for (const m of life.movers) {
      if (!m.vehicle || m.kind !== 'vehicle' || !near(m)) continue;
      const body = bodyOf(life.pose(m), m.vehicle, perMeter);
      const before = this.was.get(m);
      const speed = (m.v ?? 0) / perMeter;
      let [vx, vy] = [body.hx * speed, body.hy * speed];
      if (before && dt > 0) {
        const [dx, dy] = [(body.x - before.x) / dt, (body.y - before.y) / dt];
        // It has not been seen for a while, or was put somewhere else.
        if (Math.hypot(dx, dy) < 25) [vx, vy] = [dx, dy];
      }
      this.passed.set(m, body);
      cars.push({ ...body, owner: m, vx, vy });
    }
    const standing = life.parked.filter(near).map((p) => bodyOf(p, p.vehicle, perMeter));
    return { ground, standing, cars };
  }

  /** At the lots of the malls in view somebody is there to wave the cars about, in their hours. */
  private post(tiles: Iterable<TileLife>, minutes: number | undefined) {
    const { attendant, before } = this;
    if (!attendant) return;
    const { from, to } = attendant.hours;
    const duty = inHours(minutes, [from * 60, to * 60]);
    if (!duty) for (const one of this.attendants.values()) one.goesHome();
    for (const life of tiles)
      for (const lot of life.lots?.plan?.lots ?? []) {
        if (lot.kind !== 'mall' || lot.bays.length < ATTENDANT.bays) continue;
        if (this.attendants.has(lot) || this.unmanned.has(lot)) continue;
        const inView = this.inView(life, lot.middle);
        const { ground, goal } = inView && duty ? this.siteOf(life, lot) : NOWHERE;
        // Whoever looks when their hours begin sees them come.
        const one = ground && Attendant.at(life, lot, ground, goal, before.has(lot));
        if (one) this.attendants.set(lot, one);
        else if (ground) this.unmanned.add(lot);
        if (inView && !duty) before.add(lot);
        else before.delete(lot);
        // The ground of a lot takes a moment to look over: one at a time.
        if (ground) return;
      }
  }
}

/** Where people leave a lot that has no door: the nearest walk by it, on the lot's own tile. */
function wayOut({ geo, perMeter }: TileLife, lot: Lot, ground: LotGround): Point | undefined {
  const { x, y } = lot.middle;
  let best: Point | undefined,
    least = Infinity;
  for (let line = 0; line < geo.kinds.length; line++) {
    if (geo.kinds[line] !== LifeLine.path && geo.kinds[line] !== LifeLine.plaza) continue;
    for (let v = geo.starts[line]!; v + 1 < geo.starts[line + 1]!; v++) {
      const [ax, ay] = [geo.coords[v * 2]!, geo.coords[v * 2 + 1]!];
      const [dx, dy] = [geo.coords[v * 2 + 2]! - ax, geo.coords[v * 2 + 3]! - ay];
      const share = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
      const t = Math.max(0, Math.min(1, share));
      const p = { x: ax + dx * t, y: ay + dy * t };
      const far = distance(p, lot.middle);
      if (far >= least) continue;
      const at = { x: p.x / perMeter, y: p.y / perMeter };
      if (ground.at(at) !== Ground.open) continue;
      [best, least] = [at, far];
    }
  }
  return best;
}
