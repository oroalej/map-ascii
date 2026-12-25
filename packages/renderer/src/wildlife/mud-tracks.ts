/**
 * The tracks that muddy tires leave on the pavement (SPEC.md §4 "Muddy tires"): whoever drives off a
 * dirt road after rain lays one behind their rear wheels, heavy at first and fainter with every meter.
 * It dries, others take some of it along under their own wheels, and the next rain washes it off. Where
 * nobody has looked yet there are some already, of those who came by before. The simulation knows
 * nothing of it. Drawn by drawings/mud.ts.
 */
import { MUD, MUD_STRIDE, type MudView } from '../life/mud';
import { hashString, sample } from '../life/random';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { Onlookers, free, idOf } from './onlookers';
import { onDirt } from './dust-trails';
import { mouthsOf, Plane, wayOut, type Mouth, type Spot } from './mud-mouths';
import { mudSticks, mudTaken, wheelsOf, type Wheels } from './mud-tires';
import type { Troop, Wild, WildCue, WildScene } from './scene';

export const MUD_TRACKS = {
  /** How far a vehicle goes from one look at what it drives over to the next, m. */
  step: 0.9,
  /** A track gets a corner where it has turned by so much, radians, but at least so often, m. */
  turns: 0.09,
  piece: [1, 7],
  /** The same for those that are there already. */
  pieces: 10,
  /** How much of it on the dirt road behind a vehicle is still known, m. */
  tail: 9,
  /** Whoever was off the dirt road for no more than this never left it, m. */
  off: 4,
  /** Its front end is so far ahead of the rear wheels as they get until it is drawn again, s. */
  leads: 0.12,
  /** Faster than this it was only put somewhere else, m/s. */
  leaps: 40,
  /** How large a character may be, m across, for any to show: from farther up streets are lines. */
  wide: 3.2,
  /**
   * With how much mud on them, 0-1, tires are heard as they come off it; and how near whoever has
   * something to say about it is, m, and how many of them do, 0-1: the driver, or somebody on foot.
   */
  squelch: 0.3,
  grumbles: { reach: 7, chance: 0.4 },
  /** How far beyond the view they are laid and known, m. */
  beyond: 16,
  /** After so long without a frame whoever drives is met anew, s. */
  gap: 1,
  /** With more corners than this the faintest goes, and how long that takes, s. */
  most: 900,
  /** So many are the most that are there already, which leaves room for those still to come. */
  first: 720,
  leaves: 2.5,
  /** When what a wheel has taken is gone, behind it, s, and how fast it goes, of all there can be a s. */
  behind: 0.45,
  goes: 0.6,
  /** How long those take to come that are there already in a view at rest, s. */
  comes: 1.4,
  /** How many of them a mouth has, from the mud's least to its most, and one of a farm track. */
  earlier: [2, 5],
  /** How long a mouth out of view is still as it was left, s. */
  known: 90,
} as const;
const TAGS = { many: 461, arm: 462, out: 463, craft: 464, aside: 465, age: 466, worn: 467, wash: 468 } as const; // prettier-ignore
/** Who has come out of it before. */
const EARLIER = [
  'motorcycle',
  'tricycle',
  'car',
  'motorcycle',
  'truck',
  'tricycle',
  'car',
] as const;

/** A corner of a track: where, how far along it, m, which way, how much mud, and how much of that is worn off, left and right. */
type Corner = Spot & { run: number; turn: number; much: number; worn: [number, number]; due: [number, number]; at: number }; // prettier-ignore
type Track = {
  id: number;
  wheels: Wheels;
  corners: Corner[];
  /** What the box round it is, m. */
  box: [number, number, number, number];
  /** How much of it time and rain have taken, and how dry it is, 0-1. */
  gone: number;
  dry: number;
  /** Whether wheels have taken some that is not gone yet. */
  taken: boolean;
  /** How much of it has come into view, 0-1, and whether it has to make room. */
  come: number;
  leaves: boolean;
};
/** Whoever drives by: their middle at the last look, how full of mud the tires are and how far they came. */
type Driver = Spot & {
  since: number;
  seen: number;
  pace: number;
  load: number;
  went: number;
  track?: Track | undefined;
};
type Bounds = WildScene['bounds'];

const NOTHING: Wild = {};
const SHOWN: Wild = { seen: ['treads'] };

export class MudTracks implements Troop, MudView {
  readonly today = true;
  plane: Plane | undefined;
  private tracks: Track[] = [];
  private readonly drivers = new Map<number, Driver>();
  /**
   * When each mouth was last in the view, how much of its mud has come by now, 0-1, and whether there
   * was no room for the tracks it should have had.
   */
  private readonly met = new Map<string, { seen: number; come: number; bare: boolean }>();
  private mouths: readonly Mouth[] = [];
  private inView: Mouth[] = [];
  private tiles: readonly LifeTile[] | undefined;
  private clock = -Infinity;
  private bounds: Bounds | undefined;
  private view: [number, number, number, number] = [0, 0, 0, 0];
  private level = 0;
  /** Whether it was dry in the last frame, in a view that would have shown it. */
  private dry = false;
  private near = false;
  private records = new Float32Array(64 * MUD_STRIDE);
  private cues: WildCue[] = [];
  private readonly others = new Onlookers('mired');

  update(scene: WildScene): Wild {
    const { clock, mud, wide, tiles } = scene;
    const gone = clock - this.clock,
      steady = gone >= 0 && gone <= MUD_TRACKS.gap;
    this.clock = clock;
    this.cues = [];
    if (gone < 0) this.clear();
    this.level = mud?.level ?? 0;
    this.near = wide <= MUD_TRACKS.wide;
    if (!steady || !this.near) this.drivers.clear();
    if (!this.level && !this.tracks.length) {
      this.met.clear();
      this.inView = [];
      this.dry = this.near;
      return NOTHING;
    }
    if (gone > 0 && Number.isFinite(gone)) this.age(gone, scene);
    if (!this.near) {
      this.dry = false;
      return NOTHING;
    }
    this.look(scene, steady);
    this.dry = false;
    if (!this.inView.length && !this.tracks.length) {
      this.drivers.clear();
      return NOTHING;
    }
    if (steady && tiles.length) {
      for (const agent of scene.agents) this.follow(agent, scene);
      for (const [id, { seen, track, went }] of this.drivers) {
        if (seen === clock) continue;
        this.drivers.delete(id);
        // Whoever never got off the dirt road has left nothing to see.
        if (track && !went) this.tracks = this.tracks.filter((one) => one !== track);
      }
    }
    this.thin();
    const wild = this.tracks.some((track) => this.shows(track, 0)) ? SHOWN : NOTHING;
    const { cues } = this,
      changed = this.others.show(scene);
    if (!cues.length && !changed) return wild;
    return { ...wild, ...(cues.length && { cues }), ...(changed && { changed }) };
  }
  clear() {
    this.tracks = [];
    this.inView = [];
    this.drivers.clear();
    this.met.clear();
    this.others.clear();
    this.dry = false;
  }

  pack() {
    let count = 0;
    /** Room for one more: where its numbers go. */
    const next = () => {
      if ((count + 1) * MUD_STRIDE > this.records.length) {
        const more = new Float32Array(2 * this.records.length);
        more.set(this.records);
        this.records = more;
      }
      return count++ * MUD_STRIDE;
    };
    if (!this.near) return { records: this.records, count };
    const { level } = this;
    // The mud of the road itself is under what the wheels draw out of it.
    for (const { key, seed, heaps } of this.inView) {
      const come = level * this.met.get(key)!.come;
      if (!come) continue;
      for (const { x, y, long, deep, turn } of heaps)
        this.records.set(
          [x, y, long, deep, turn, 0, 0, 0, come, 0, 0, 0, 1 - level, seed, 1, 1],
          next(),
        );
    }
    for (const track of this.tracks) {
      if (!this.shows(track)) continue;
      const { corners, wheels, dry, come, id } = track,
        whole = 1 - track.gone;
      for (let i = 1; i < corners.length; i++) {
        const [a, b] = [corners[i - 1]!, corners[i]!];
        const l0 = Math.max(0, a.much * (whole - a.worn[0])),
          l1 = Math.max(0, b.much * (whole - b.worn[0])),
          r0 = Math.max(0, a.much * (whole - a.worn[1])) * wheels.right,
          r1 = Math.max(0, b.much * (whole - b.worn[1])) * wheels.right;
        if (l0 + l1 + r0 + r1 <= 0) continue;
        const at = next(),
          to = this.records;
        to[at] = a.x;
        to[at + 1] = a.y;
        to[at + 2] = b.x;
        to[at + 3] = b.y;
        to[at + 4] = a.turn;
        to[at + 5] = b.turn;
        to[at + 6] = wheels.gauge;
        to[at + 7] = wheels.tire;
        to[at + 8] = l0;
        to[at + 9] = l1;
        to[at + 10] = r0;
        to[at + 11] = r1;
        to[at + 12] = dry;
        to[at + 13] = id & 1023;
        to[at + 14] = come;
        to[at + 15] = -a.run;
      }
    }
    return { records: this.records, count };
  }

  /** Whether any of it is in the view, or no more than so many m beside it. */
  private shows({ box, gone }: Track, beside: number = MUD_TRACKS.beyond) {
    const [west, north, east, south] = this.view,
      by = beside - MUD_TRACKS.beyond;
    return (
      gone < 1 &&
      box[0] < east + by &&
      box[2] > west - by &&
      box[1] < south + by &&
      box[3] > north - by
    );
  }

  /** What the view has now: its mouths, and at one that nobody has seen yet the tracks it has already. */
  private look(scene: WildScene, steady: boolean) {
    const { bounds, tiles, clock, mud } = scene;
    const [west, south, east, north] = bounds;
    if (!this.plane) this.plane = new Plane([(west + east) / 2, (south + north) / 2]);
    const { plane } = this;
    const moved = !this.bounds || bounds.some((at, i) => at !== this.bounds![i]);
    this.bounds = bounds;
    const [from, to] = [plane.at([west, north]), plane.at([east, south])];
    const by = MUD_TRACKS.beyond;
    this.view = [from.x - by, from.y - by, to.x + by, to.y + by];
    const changed = tiles !== this.tiles;
    if (changed) {
      this.tiles = tiles;
      this.mouths = tiles.flatMap((tile) => mouthsOf(tile, plane));
    }
    if (!this.level) {
      this.inView = [];
      return;
    }
    const { view } = this;
    if (moved || changed || !this.inView.length)
      this.inView = this.mouths.filter(
        ({ at: { x, y } }) => x > view[0] && y > view[1] && x < view[2] && y < view[3],
      );
    const { known: long, gap } = MUD_TRACKS;
    for (const mouth of this.inView) {
      const known = this.met.get(mouth.key);
      if (known) {
        const back = clock - known.seen > (known.bare ? gap : long);
        known.seen = clock;
        if (back) known.bare = !this.earlier(mouth, mud!.shower, scene, 1);
        continue;
      }
      // The rain has only just begun before the visitor's eyes: whoever brings some is still to come.
      const fresh = this.dry && steady,
        come = moved || fresh ? 1 : 0;
      const bare = !fresh && !this.earlier(mouth, mud!.shower, scene, come);
      this.met.set(mouth.key, { seen: clock, come, bare });
    }
  }

  /** The tracks a mouth has already, always the same ones in the same shower; false without room for them. */
  private earlier(mouth: Mouth, shower: number, scene: WildScene, come: number): boolean {
    const { dirt, paved } = mouth,
      { level } = this;
    const sticks = mudSticks(level);
    if (!sticks || !dirt.length || !paved.length) return true;
    if (this.corners() > MUD_TRACKS.first) return false;
    const seed = (hashString(mouth.key) ^ Math.imul(shower + 1, 0x9e3779b1)) >>> 0;
    const [least, most] = MUD_TRACKS.earlier;
    const many = Math.round((least + (most - least) * sample(seed, 0, TAGS.many)) * sticks);
    const rains = scene.rain > 0.1;
    for (let i = 0; i < many; i++) {
      const dice = (tag: number) => sample(seed, i, tag);
      const vehicle = EARLIER[Math.floor(dice(TAGS.craft) * EARLIER.length)]!;
      const { width } = VEHICLES[vehicle];
      const wheels = wheelsOf(vehicle);
      const from = dirt[Math.floor(dice(TAGS.arm) * dirt.length)]!;
      // One after the other they turn to either side.
      const to = paved[(Math.floor(dice(TAGS.out) * paved.length) + i) % paved.length]!;
      const out = wayOut(from, to, width, 0.5 * (dice(TAGS.aside) - 0.5));
      if (!out) continue;
      // How long ago, s: since the rain has stopped, or no longer than it leaves them.
      const since = (1 - level) * MUD.dries;
      const age = rains ? 0 : dice(TAGS.age) * Math.min(since, 0.8 * MUD.lies);
      const id = -1 - ((seed + i) & 0xffffff);
      if (this.tracks.some((track) => track.id === id)) continue;
      const track = this.lay(id, wheels, come);
      track.gone = age / MUD.lies + (rains ? 0.55 * dice(TAGS.wash) : 0);
      track.dry = scene.wet > 0.3 ? 0 : Math.min(1, age / MUD.sets);
      const worn = 0.55 * dice(TAGS.worn) ** 2;
      spread(track, out.way, out.before, sticks, worn);
      if (!track.corners.length) this.tracks.pop();
    }
    return true;
  }
  private corners() {
    let many = 0;
    for (const { corners, leaves } of this.tracks) if (!leaves) many += corners.length;
    return many;
  }

  private lay(id: number, wheels: Wheels, come: number): Track {
    const box: Track['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    const track = {
      id,
      wheels,
      corners: [],
      box,
      gone: 0,
      dry: 0,
      taken: false,
      come,
      leaves: false,
    };
    this.tracks.push(track);
    return track;
  }

  /** Time goes by, s: they dry, or the rain washes them off, and what wheels have taken is gone. */
  private age(gone: number, { rain, wet, showers }: WildScene) {
    const { plane } = this,
      { leaves, comes } = MUD_TRACKS;
    const clouds = plane && showers ? showers.map((one) => ({ ...one, ...plane.at(one.at) })) : [];
    let some = false;
    for (const track of this.tracks) {
      const { box } = track;
      let [pours, soaked] = [rain, wet];
      for (const { x, y, radiusM, ...cloud } of clouds)
        if (Math.hypot(x - (box[0] + box[2]) / 2, y - (box[1] + box[3]) / 2) < radiusM + 5)
          [pours, soaked] = [Math.max(pours, cloud.rain), Math.max(soaked, cloud.wet)];
      const washed = pours >= MUD.rains ? pours / MUD.washes : 0;
      track.gone += gone * (1 / MUD.lies + washed + (track.leaves ? 1 / leaves : 0));
      track.dry =
        washed || soaked > 0.5
          ? Math.max(0, track.dry - gone / MUD.soaks)
          : Math.min(1, track.dry + (gone * (1 - soaked)) / MUD.sets);
      track.come = Math.min(1, track.come + gone / comes);
      if (track.taken) track.taken = goes(track, this.clock, gone);
      some ||= track.gone >= 1;
    }
    for (const known of this.met.values()) known.come = Math.min(1, known.come + gone / comes);
    if (some) this.tracks = this.tracks.filter((track) => track.gone < 1);
  }

  /** Someone drives on: what they lay behind them, and what they take along of what lies there. */
  private follow(agent: VisibleAgent, scene: WildScene) {
    const { kind, parked, vehicle, lng, lat, ahead } = agent;
    if (kind !== 'vehicle' || parked || !vehicle || !ahead) return;
    const id = idOf(agent);
    if (id === undefined) return;
    const { clock } = scene,
      { view, plane } = this;
    const at = plane!.at([lng, lat]);
    if (at.x < view[0] || at.y < view[1] || at.x > view[2] || at.y > view[3]) return;
    const known = this.drivers.get(id);
    if (!known) {
      const nothing = { load: -1, went: 0, pace: 0, track: undefined };
      this.drivers.set(id, { x: at.x, y: at.y, since: clock, seen: clock, ...nothing });
      return;
    }
    known.seen = clock;
    const { step, leaps, leads } = MUD_TRACKS;
    const [dx, dy] = [at.x - known.x, at.y - known.y];
    const went = Math.sqrt(dx * dx + dy * dy);
    if (went < step && !known.track) return;
    const east = ahead[0] - lng,
      south = (lat - ahead[1]) / plane!.squeeze;
    const long = Math.sqrt(east * east + south * south);
    if (!long) return;
    const way: Spot = { x: east / long, y: south / long };
    const wheels = wheelsOf(vehicle);
    if (went >= step) {
      known.pace = went / Math.max(clock - known.since, 1e-3);
      known.x = at.x;
      known.y = at.y;
      known.since = clock;
      if (known.pace > leaps) {
        known.track = undefined;
        known.load = 0;
        return;
      }
      this.wear(known, way, wheels, went);
      this.load(id, known, way, { x: at.x - way.x * wheels.back, y: at.y - way.y * wheels.back }, wheels, went, scene); // prettier-ignore
    }
    if (!known.track) return;
    // As far as they get until the ground is drawn again, and still under them.
    const on = Math.min(wheels.back, leads * known.pace);
    const front = known.track.corners.at(-1)!;
    front.x = at.x + way.x * (on - wheels.back);
    front.y = at.y + way.y * (on - wheels.back);
    front.turn = Math.atan2(way.y, way.x);
    front.much = this.much(known, wheels, Math.max(0, known.went + (went < step ? went : 0) + on));
    reach(known.track, front);
  }
  /** How much is left on the tires after so many m of pavement. */
  private much({ load }: Driver, { reach }: Wheels, run: number) {
    return load * Math.max(0, 1 - run / reach);
  }

  private load(
    id: number,
    driver: Driver,
    way: Spot,
    axle: Spot,
    wheels: Wheels,
    went: number,
    scene: WildScene,
  ) {
    // prettier-ignore
    const place = this.plane!.lngLat(axle);
    const sticks = mudSticks(this.level);
    const dirt = onDirt(scene.tiles, place, [way.x, way.y]);
    if (dirt) {
      // One that comes into view on a dirt road has been on it for a while.
      const full = driver.load < 0;
      // Where the road only bends or goes on as another it is the same one.
      if (driver.went > MUD_TRACKS.off) driver.track = undefined;
      driver.went = 0;
      driver.load = Math.min(sticks, full ? 1 : driver.load + went / MUD.picks);
    } else {
      driver.load = Math.max(0, driver.load);
      if (driver.track) {
        // Really off it by now, and not only between two pieces of the same dirt road.
        const { off, squelch, grumbles } = MUD_TRACKS;
        if (driver.went <= off && driver.went + went > off && driver.load > squelch) {
          this.cues.push({ kind: 'mire', id, lng: place[0], lat: place[1] });
          const who = (one: VisibleAgent) => idOf(one) === id && free(one);
          if (!this.others.ask(scene, place, grumbles))
            this.others.ask(scene, place, { ...grumbles, who });
        }
        driver.went += went;
      }
    }
    if (driver.track && (driver.went >= wheels.reach || !driver.load)) {
      driver.track = undefined;
      driver.load = 0;
    }
    if (!driver.load) return;
    const turn = Math.atan2(way.y, way.x);
    const corner = (run: number): Corner => ({
      ...{ x: axle.x, y: axle.y, run },
      ...{ turn, much: this.much(driver, wheels, driver.went) },
      ...{ worn: [0, 0], due: [0, 0], at: 0 },
    });
    if (!driver.track) {
      // On the pavement already, with nothing known of where the tires come from.
      if (!dirt) {
        driver.load = 0;
        return;
      }
      driver.track = this.lay(id, wheels, 1);
      driver.track.corners.push(corner(0), corner(0));
      return;
    }
    const { corners } = driver.track;
    const last = corners.at(-2)!,
      apart = Math.sqrt((last.x - axle.x) ** 2 + (last.y - axle.y) ** 2);
    const [least, most] = MUD_TRACKS.piece;
    const turned = Math.abs(Math.atan2(Math.sin(turn - last.turn), Math.cos(turn - last.turn)));
    if (apart > most || (apart > least && turned > MUD_TRACKS.turns))
      corners.splice(-1, 0, corner(last.run + apart));
    // On the dirt road itself it is only known until they are off it.
    while (dirt && corners.length > 2) {
      const next = corners[1]!;
      if (Math.sqrt((next.x - axle.x) ** 2 + (next.y - axle.y) ** 2) < MUD_TRACKS.tail) break;
      corners.shift();
    }
  }

  /** Wheels go over what lies there, and take some of it along. */
  private wear(at: Driver, way: Spot, wheels: Wheels, went: number) {
    for (const track of this.tracks) {
      const { box } = track;
      if (track === at.track) continue;
      if (at.x < box[0] - 2 || at.x > box[2] + 2 || at.y < box[1] - 2 || at.y > box[3] + 2)
        continue;
      for (const corner of track.corners) {
        const dx = corner.x - at.x,
          dy = corner.y - at.y;
        const along = dx * way.x + dy * way.y;
        if (along > 0 || along <= -went) continue;
        const cos = Math.cos(corner.turn) * way.x + Math.sin(corner.turn) * way.y;
        if (Math.abs(cos) < 0.7) continue;
        const right = dy * way.x - dx * way.y;
        for (const side of [0, 1] as const) {
          // Where this line of the track is beside the vehicle, and how far its nearest wheel is.
          const line = right + Math.sign(cos) * (side - 0.5) * track.wheels.gauge;
          const off = Math.min(
            Math.abs(line - wheels.gauge / 2),
            Math.abs(line + wheels.gauge / 2),
          );
          const taken = (mudTaken(off) * wheels.takes) / MUD.passes;
          if (!taken) continue;
          corner.due[side] += taken;
          corner.at = this.clock;
          track.taken = true;
        }
      }
    }
  }

  /** With too many of them the faintest makes room. */
  private thin() {
    if (this.corners() <= MUD_TRACKS.most) return;
    const laid = new Set([...this.drivers.values()].map(({ track }) => track));
    let [least, faintest]: [number, Track | undefined] = [Infinity, undefined];
    for (const track of this.tracks) {
      if (track.leaves || laid.has(track)) continue;
      const { worn } = track.corners[track.corners.length >> 1]!;
      const left = 1 - track.gone - (worn[0] + worn[1]) / 2 + (this.shows(track) ? 1 : 0);
      if (left < least) [least, faintest] = [left, track];
    }
    if (faintest) faintest.leaves = true;
  }
}

/** What wheels have taken of a track is gone behind them, bit by bit; whether there is more of it. */
function goes({ corners }: Track, clock: number, gone: number): boolean {
  const { behind, goes } = MUD_TRACKS;
  let more = false;
  for (const { worn, due, at } of corners) {
    if (!due[0] && !due[1]) continue;
    more = true;
    if (clock < at + behind) continue;
    for (const side of [0, 1] as const) {
      const by = Math.min(due[side], gone * goes);
      due[side] -= by;
      worn[side] += by;
    }
  }
  return more;
}

const reach = ({ box }: Track, { x, y }: Spot) => {
  box[0] = Math.min(box[0], x);
  box[1] = Math.min(box[1], y);
  box[2] = Math.max(box[2], x);
  box[3] = Math.max(box[3], y);
};

/** A track all along a way, `before` m of it still on the dirt. */
function spread(track: Track, way: readonly Spot[], before: number, load: number, worn: number) {
  let whole = 0;
  for (let i = 1; i < way.length; i++) whole += Math.hypot(way[i]!.x - way[i - 1]!.x, way[i]!.y - way[i - 1]!.y); // prettier-ignore
  // Where the street is not known any further, the mud is used up by then.
  const most = Math.min(track.wheels.reach, whole - before);
  if (most < 5) return;
  let run = -before;
  const corner = (at: Spot, turn: number) => {
    const much = load * Math.min(1, Math.max(0, 1 - run / most));
    track.corners.push({
      ...at,
      run: run + before,
      turn,
      much,
      worn: [worn, worn],
      due: [0, 0],
      at: 0,
    });
    reach(track, at);
  };
  const turns = way.slice(1).map((to, i) => Math.atan2(to.y - way[i]!.y, to.x - way[i]!.x));
  for (let i = 0; i < way.length && run < most; i++) {
    const [into, after] = [turns[Math.max(0, i - 1)]!, turns[Math.min(i, turns.length - 1)]!];
    corner(way[i]!, into + Math.atan2(Math.sin(after - into), Math.cos(after - into)) / 2);
    const next = way[i + 1];
    if (!next) break;
    const long = Math.hypot(next.x - way[i]!.x, next.y - way[i]!.y);
    // One long piece is several, so that what wears off does so where the wheels go.
    const parts = Math.ceil(Math.min(long, most - run) / MUD_TRACKS.pieces),
      each = Math.min(long, most - run) / parts;
    const from = run;
    for (let j = 1; j <= parts; j++) {
      run = from + j * each;
      if (j * each >= long - 1e-3) break;
      const t = (j * each) / long;
      corner({ x: way[i]!.x + (next.x - way[i]!.x) * t, y: way[i]!.y + (next.y - way[i]!.y) * t }, after); // prettier-ignore
    }
    run = from + Math.min(long, most - from);
  }
}
