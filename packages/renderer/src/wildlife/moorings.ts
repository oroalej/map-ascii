/**
 * Boats that are tied by the banks (SPEC.md §4 "Wildlife"), two or three in a row, each by its bow to a
 * bamboo post. The water does the rest: they lie down the river from their posts with their bows into
 * the current, and when the tide turns it they swing round, one after the other, over the open side of
 * the river, until they point the other way. While it stands still their ropes hang slack.
 *
 * Which places have some is always the same: a lattice of its own like the fishers' (fishing-spots.ts).
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { drawSeedOf, sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { flowBy, from, Lattice, SPOTS, type Spot } from './fishing-spots';
import { Underfoot } from './frog-sites';
import { SWELLS } from './hyacinth-swell';
import { drawLine } from './net';
import { apart, clamp, inside, off, type Spot as Place } from './plane';
import { currentAt, Rivers } from './river';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';
import { Shore } from './shore';
import { SITES, WallowSites } from './wallow-sites';

export const MOORINGS = {
  /** The share of the lattice's places that have some, how many, and how many are in a view at most. */
  share: 0.6,
  row: [2, 3],
  most: 6,
  /** Where a character covers more ground than this, m, there are none: from zoom 18 on. */
  far: 2,
  /** How far off the bank a post stands, m; and what is left free between a boat and the next post. */
  post: 2.6,
  between: 0.8,
  /** How long the ropes are, m, and how much of the river's width a boat may swing over: boats go by. */
  rope: [1.1, 1.8],
  across: 0.45,
  /** So far outside the view, m, they are already there, and are forgotten. */
  comes: 15,
  stays: 60,
  /** How close to the view an event on the river may be, m, and to a post another boat or where animals bathe. */
  event: 300,
  room: 9,
  /** How often it is looked round, s; after what way, m; and how many cells in a frame. */
  looks: 1,
  moves: 8,
  cells: 2,
} as const;
/**
 * How far a boat turns for each m of water that goes by, radians, in the middle of its way and at its
 * ends, where the water is right behind it; and how soon it takes up a speed, 1/s.
 */
const SWINGS = { most: 0.42, least: 0.08, soon: 0.5 } as const;
/** How far it yaws by itself, radians, and how long that takes, s; and how far the waves turn it. */
const YAWS = { by: [0.03, 0.08], lasts: [7, 13], waves: 0.2 } as const;
/** From what speed of the water on the rope is taut, m/s. */
const TAUT = 0.12;
/** The strong current that is heard along a hull, m/s, and how long it is till it is again, s. */
const HEARD = { from: 0.7, every: [14, 30] } as const;
/** A click pushes one that is so close, m, so hard, radians/s; and it creaks. */
const POKE = { near: 3, push: 0.35 } as const;
const SALT = 0x51ed270b;
const STEP = 0.1,
  GAP = 5;
const POST = 0xc9a46a,
  LABEL = 'Tied boat (simulated)';
const NOTHING: Wild = {};
const AT_POST: Place = { x: 0, y: 0 };

/** A post and the boat on it; ways are radians from the east to the north. */
type Mooring = {
  seed: number;
  post: LngLat;
  /** Down the river, and which way round from there the open water is, 1 or -1. */
  way: number;
  open: 1 | -1;
  vehicle: 'banca' | 'baroto' | 'rowboat';
  /** From the post to the boat's middle, m, and to its bow. */
  long: number;
  rope: number;
  /** How far round it has swung: 0 down the river from its post, π up it; and how fast it does. */
  turn: number;
  turning: number;
  /** When the water is next heard along it. */
  laps: number;
  /** What is its own and stays so: how soon it comes round, how it yaws, and its paint. */
  pace: number;
  yaws: { by: number; lasts: number; since: number };
  paint: number;
  /** The place so many m east and north of its post. */
  from: (at: Place) => [number, number];
  /** Where its bow is, from the post, and whether the rope is taut; and post and rope as drawn. */
  bow: Place;
  taut: boolean;
  lines: LiveTouch[];
};
type Row = { spot: Spot; boats: Mooring[] };

const pick = (seed: number, tag: number) => sample(seed, tag, 811);

/** The boats of a place: those that have the room to swing round there. */
function rowAt(spot: Spot, rivers: Rivers, shore: Shore): Mooring[] {
  const { seed, side } = spot;
  const count = Math.round(between(MOORINGS.row, pick(seed, 0)));
  const boats: Mooring[] = [];
  /** What would lie at the next post: the wide ones with outriggers only where there is a lot of room. */
  const wished = (own: number, fits: (vehicle: Mooring['vehicle'], rope: number) => boolean) => {
    const [rope, dice] = [between(MOORINGS.rope, pick(own, 1)), pick(own, 2)];
    const vehicle =
      dice < 0.45 && fits('banca', rope) ? 'banca' : dice < 0.75 ? 'baroto' : 'rowboat';
    return { rope, vehicle, reach: rope + VEHICLES[vehicle].length } as const;
  };
  let at = spot.at;
  for (let i = 0; i < count; i++) {
    const own = drawSeedOf(seed, i);
    const flow = flowBy(rivers, at, side, SPOTS.bank);
    const banks = flow && shore.reach(at, flow.out, SPOTS.bank);
    if (!banks) break;
    const wide = banks[1] - banks[0];
    const fits = (vehicle: Mooring['vehicle'], rope: number) =>
      MOORINGS.post + rope + VEHICLES[vehicle].length < MOORINGS.across * wide;
    const { rope, vehicle, reach } = wished(own, fits);
    if (!fits(vehicle, rope)) break;
    const { length, width } = VEHICLES[vehicle];
    const post = from(
      at,
      flow.out[0] * (banks[1] - MOORINGS.post),
      flow.out[1] * (banks[1] - MOORINGS.post),
    );
    if (!shore.knows(post) || shore.bridged(post, reach + 3)) break;
    const way = Math.atan2(flow.along[1], flow.along[0]);
    const { paints } = VEHICLES[vehicle];
    const metric = localMetricProjection([...post]);
    const boat: Mooring = {
      ...{ seed: own, post, way, open: side, vehicle, long: rope + length / 2, rope },
      ...{ turn: 0, turning: 0, laps: 0, bow: { x: 0, y: 0 }, taut: true, lines: [] },
      // No two of them take the same time over it.
      pace: between([0.8, 1.2], pick(own, 3)),
      yaws: {
        by: between(YAWS.by, pick(own, 5)),
        lasts: between(YAWS.lasts, pick(own, 4)),
        since: 7 * pick(own, 6),
      },
      paint: paints[Math.floor(paints.length * pick(own, 7))]!,
      from: ({ x, y }) => metric.from([x, y]),
    };
    boat.lines = lines(boat);
    boats.push(boat);
    // Neither they nor the next one may reach the other's post, whichever way round they lie.
    const next = wished(drawSeedOf(seed, i + 1), () => true);
    const beam = Math.max(width, VEHICLES[next.vehicle].width) / 2;
    const step = Math.max(reach, next.reach) + beam + MOORINGS.between;
    at = from(at, flow.along[0] * step, flow.along[1] * step);
  }
  return boats;
}

/** One step of a boat's way round its post, in water that runs so fast, m/s, less than 0 up the river. */
export function swing(boat: Pick<Mooring, 'pace' | 'turn' | 'turning'>, runs: number, dt: number) {
  const round = Math.max(SWINGS.least, SWINGS.most * Math.sin(boat.turn));
  const wants = -runs * round * boat.pace;
  boat.turning += (wants - boat.turning) * (1 - Math.exp(-SWINGS.soon * dt));
  boat.turn += boat.turning * dt;
  if (boat.turn > 0 && boat.turn < Math.PI) return;
  // It has come round, or a push has taken it to the bank.
  boat.turn = Math.min(Math.PI, Math.max(0, boat.turn));
  boat.turning = 0;
}

export class Moorings implements Troop {
  readonly today = true;
  readonly afloat = true;
  private readonly rivers = new Rivers();
  private readonly shore = new Shore();
  private readonly baths = new WallowSites();
  private readonly lattice = new Lattice(this.rivers, this.shore, MOORINGS.cells, SALT);
  /** The places in view whose boats are out. */
  private rows = new Map<number, Row>();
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
    if (wide > MOORINGS.far) {
      this.rows.clear();
      this.looked = undefined;
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.rows.clear();
    this.lookRound(scene);
    if (!this.rows.size) return NOTHING;

    const steps = gone > 0 && gone <= GAP ? Math.ceil(gone / STEP) : 0;
    const [added, touches, cues]: [VisibleAgent[], LiveTouch[], WildCue[]] = [[], [], []];
    let fastest = 0;
    for (const { spot, boats } of this.rows.values()) {
      const runs = currentAt(scene, spot.at);
      for (const boat of boats) {
        const before = boat.turn;
        for (let i = 0; i < steps; i++) swing(boat, runs, gone / steps);
        const place = this.placeOf(boat, scene, runs);
        const [lng, lat] = place.middle;
        const heard = { id: boat.seed, lng, lat, calm: true } as const;
        const seen = inside(bounds, place.middle);
        // Its rope and post creak as it is halfway round, right across the current.
        if (seen && before > Math.PI / 2 !== boat.turn > Math.PI / 2)
          cues.push({ kind: 'creak', ...heard });
        if (Math.abs(runs) < HEARD.from) boat.laps = 0;
        else if (clock >= boat.laps) {
          if (boat.laps && seen) cues.push({ kind: 'lap', ...heard });
          boat.laps = clock + between(HEARD.every, pick(boat.seed, Math.floor(clock)));
        }
        if (asked && this.pushed(boat, place, asked) && seen)
          cues.push({ kind: 'creak', ...heard, asked: true });
        added.push(place.agent);
        if (inside(bounds, boat.post, 4)) touches.push(...boat.lines);
        fastest = Math.max(fastest, SWELLS.pace * place.size, Math.abs(boat.turning) * boat.long);
      }
    }
    return { added, touches, ...(cues.length && { cues }), ...(fastest && { fastest }) };
  }

  /** Where a boat lies now, with what the waves do to it, and where its rope goes. */
  private placeOf(boat: Mooring, { clock, heaves }: WildScene, runs: number) {
    const { seed, way, open, turn, long, vehicle, paint } = boat;
    const { by, lasts, since } = boat.yaws;
    const yaws = by * Math.sin((2 * Math.PI * clock) / lasts + since);
    // At either end the bank is right beside it: it only yaws away from there.
    const round = Math.min(Math.PI - 0.02, Math.max(0.02, turn + yaws + (turn < 1 ? 0.06 : turn > 2 ? -0.06 : 0))); // prettier-ignore
    let lies = way + open * round;
    const heave = heaves?.(boat.from(off(AT_POST, lies, long)));
    if (heave) lies += open * clamp((heave.east * Math.sin(lies) + heave.south * Math.cos(lies)) / long, YAWS.waves); // prettier-ignore
    // On a slack rope it lies a little closer.
    const taut = Math.min(1, Math.abs(runs) / TAUT);
    const near = boat.rope * 0.3 * (1 - taut);
    const middle = off(AT_POST, lies, long - near);
    const { length } = VEHICLES[vehicle];
    boat.bow = off(AT_POST, lies, long - near - length / 2);
    boat.taut = taut === 1;
    const [cos, sin] = [-Math.cos(lies), -Math.sin(lies)];
    const [lng, lat] = boat.from(middle);
    const agent: VisibleAgent = {
      ...{ kind: 'boat', vehicle, lng, lat, flap: 0, empty: true, fieldLabel: LABEL },
      ahead: boat.from({ x: middle.x + cos, y: middle.y + sin }),
      side: boat.from({ x: middle.x + sin, y: middle.y - cos }),
      paint,
      drawSeed: seed,
    };
    return { agent, middle: [lng, lat] as const, size: heave?.size ?? 0 };
  }

  /** The visitor clicked there: they push it off, if it is this one. */
  private pushed(boat: Mooring, { middle }: { middle: LngLat }, at: LngLat): boolean {
    const [x, y] = localMetricProjection([...middle]).to([...at]);
    if (Math.hypot(x, y) > POKE.near) return false;
    boat.turning += (boat.turn < Math.PI / 2 ? 1 : -1) * POKE.push;
    return true;
  }

  private lookRound(scene: WildScene) {
    const { bounds, time, tiles, river, agents } = scene;
    if (this.shore.update(tiles, river)) {
      this.rivers.update(tiles);
      this.baths.update(tiles, river);
      this.lattice.retry();
      this.looked = undefined;
      // Everyone looks at new tiles at once: the rest has time until the next frame.
      return;
    }
    const far = MOORINGS.moves / METERS_PER_DEGREE;
    const moved = !this.looked || bounds.some((side, i) => Math.abs(side - this.looked![i]!) > far);
    if (!moved && Math.abs(time - this.lookedAt) < MOORINGS.looks) return;
    const boats: LngLat[] = [];
    for (const { kind, event, line, lng, lat, known } of agents) {
      const boat = kind === 'boat';
      // A procession on the river has the banks to itself.
      if (event && (boat || line) && inside(bounds, [lng, lat], MOORINGS.event)) {
        this.rows.clear();
        return;
      }
      if (boat || known === 'bathers') boats.push([lng, lat]);
    }
    for (const [key, { spot }] of this.rows)
      if (!inside(bounds, spot.at, MOORINGS.stays)) this.rows.delete(key);
    if (!this.lattice.survey(bounds)) return;
    this.looked = [...bounds];
    this.lookedAt = time;
    let count = [...this.rows.values()].reduce((sum, row) => sum + row.boats.length, 0);
    const most = Math.round(MOORINGS.most * Math.min(1, scene.crowd));
    for (const spot of this.lattice.spots) {
      const { key } = spot;
      if (this.rows.has(key) || pick(spot.seed, 8) >= MOORINGS.share) continue;
      if (!inside(bounds, spot.at, MOORINGS.comes)) continue;
      const bath = this.baths.isBy(spot.at, MOORINGS.room, SITES.atOnce[0]);
      if (bath === undefined) {
        // That can't be told yet: again in the next frame.
        this.looked = undefined;
        return;
      }
      const row = bath ? [] : this.settle(spot, scene, boats).slice(0, Math.max(0, most - count));
      count += row.length;
      this.rows.set(key, { spot, boats: row });
    }
  }
  /** Those of a place, where nobody else lies already, round where the water has them. */
  private settle(spot: Spot, scene: WildScene, boats: readonly LngLat[]): Mooring[] {
    const { to } = localMetricProjection([...spot.at]);
    const others = boats.map((at) => {
      const [x, y] = to([...at]);
      return { x, y };
    });
    const back = currentAt(scene, spot.at) < 0;
    return rowAt(spot, this.rivers, this.shore).filter((boat) => {
      const [x, y] = to([...boat.post]);
      if (others.some((other) => apart(other, { x, y }) < MOORINGS.room)) return false;
      if (scene.read && new Underfoot(scene.read, boat.post).at(0, 0) === 'street') return false;
      boat.turn = back ? Math.PI : 0;
      return true;
    });
  }

  poke(at: LngLat) {
    this.asked = at;
  }
  clear() {
    this.rows.clear();
    this.lattice.clear();
    this.clock = this.lookedAt = -Infinity;
    this.looked = this.asked = undefined;
    this.shore.update([]);
  }
}

/** Its post, and the rope from there to its bow, wherever that is as they are drawn. */
function lines(boat: Mooring): LiveTouch[] {
  const at = { at: boat.post, seconds: Infinity, age: 0, layer: 'water', glides: true } as const;
  return [
    {
      ...{ ...at, id: boat.seed },
      draw: (pen) => drawLine(pen, [boat.bow.x, -boat.bow.y], !boat.taut),
    },
    { ...at, id: boat.seed + 1, draw: ({ mark }) => mark('o', 0, 0, POST) },
  ];
}
