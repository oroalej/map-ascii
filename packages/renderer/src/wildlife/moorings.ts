/**
 * Boats that are tied by the banks (SPEC.md §4 "Wildlife"), two or three in a row, each by its bow to a
 * bamboo post. The water does the rest: they lie down the river from their posts with their bows into
 * the current, and when the tide turns it they swing round, one after the other, over the open side of
 * the river, until they point the other way. While it stands still their ropes hang slack.
 *
 * Which places have some is always the same: a lattice of its own like the fishers' (fishing-spots.ts).
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { project } from '../camera';
import { drawSeedOf, sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { flowBy, from, SPOTS, spotIn, type Spot } from './fishing-spots';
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
    boats.push({
      ...{ seed: own, post, way, open: side, vehicle, long: rope + length / 2, rope },
      ...{ turn: 0, turning: 0, laps: 0 },
    });
    // Neither they nor the next one may reach the other's post, whichever way round they lie.
    const next = wished(drawSeedOf(seed, i + 1), () => true);
    const beam = Math.max(width, VEHICLES[next.vehicle].width) / 2;
    const step = Math.max(reach, next.reach) + beam + MOORINGS.between;
    at = from(at, flow.along[0] * step, flow.along[1] * step);
  }
  return boats;
}

/** One step of a boat's way round its post, in water that runs so fast, m/s, less than 0 up the river. */
export function swing(boat: Pick<Mooring, 'seed' | 'turn' | 'turning'>, runs: number, dt: number) {
  const round = Math.max(SWINGS.least, SWINGS.most * Math.sin(boat.turn));
  // No two of them take the same time over it.
  const wants = -runs * round * between([0.8, 1.2], pick(boat.seed, 3));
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
  /** The lattice as far as it is known, and the places in view whose boats are out. */
  private cells = new Map<number, Spot | null | undefined>();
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
        const seen = inside(bounds, [lng, lat]);
        const tell = (kind: 'creak' | 'lap', asks = false) => {
          if (seen)
            cues.push({ kind, id: boat.seed, lng, lat, calm: true, ...(asks && { asked: true }) });
        };
        // Its rope and post creak as it is halfway round, right across the current.
        if (before > Math.PI / 2 !== boat.turn > Math.PI / 2) tell('creak');
        if (Math.abs(runs) < HEARD.from) boat.laps = 0;
        else if (clock >= boat.laps) {
          if (boat.laps) tell('lap');
          boat.laps = clock + between(HEARD.every, pick(boat.seed, Math.floor(clock)));
        }
        if (asked && this.pushed(boat, place, asked)) tell('creak', true);
        added.push(place.agent);
        if (inside(bounds, boat.post, 4)) touches.push(...lines(boat, place));
        fastest = Math.max(fastest, SWELLS.pace * place.size, Math.abs(boat.turning) * boat.long);
      }
    }
    return { added, touches, ...(cues.length && { cues }), ...(fastest && { fastest }) };
  }

  /** Where a boat lies now, with what the waves do to it. */
  private placeOf(boat: Mooring, { clock, heaves }: WildScene, runs: number) {
    const { seed, post, way, open, turn, long, vehicle } = boat;
    const metric = localMetricProjection([...post]);
    const to = ({ x, y }: Place): [number, number] => metric.from([x, y]);
    const period = between(YAWS.lasts, pick(seed, 4));
    const yaws =
      between(YAWS.by, pick(seed, 5)) *
      Math.sin((2 * Math.PI * clock) / period + 7 * pick(seed, 6));
    // At either end the bank is right beside it: it only yaws away from there.
    const round = Math.min(Math.PI - 0.02, Math.max(0.02, turn + yaws + (turn < 1 ? 0.06 : turn > 2 ? -0.06 : 0))); // prettier-ignore
    let lies = way + open * round;
    const heave = heaves?.(to(off({ x: 0, y: 0 }, lies, long)));
    if (heave) lies += open * clamp((heave.east * Math.sin(lies) + heave.south * Math.cos(lies)) / long, YAWS.waves); // prettier-ignore
    // On a slack rope it lies a little closer.
    const taut = Math.min(1, Math.abs(runs) / TAUT);
    const near = boat.rope * 0.3 * (1 - taut);
    const middle = off({ x: 0, y: 0 }, lies, long - near);
    const { length } = VEHICLES[vehicle];
    const bow = off({ x: 0, y: 0 }, lies, long - near - length / 2);
    const [cos, sin] = [-Math.cos(lies), -Math.sin(lies)];
    const [lng, lat] = to(middle);
    const agent: VisibleAgent = {
      ...{ kind: 'boat', vehicle, lng, lat, flap: 0, fieldLabel: LABEL },
      ahead: to({ x: middle.x + cos, y: middle.y + sin }),
      side: to({ x: middle.x + sin, y: middle.y - cos }),
      paint: VEHICLES[vehicle].paints[Math.floor(VEHICLES[vehicle].paints.length * pick(seed, 7))]!,
      drawSeed: seed,
    };
    return { agent, middle: [lng, lat] as const, bow, taut: taut === 1, size: heave?.size ?? 0 };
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
      for (const [key, spot] of this.cells) if (!spot) this.cells.delete(key);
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
    if (!this.survey(bounds)) return;
    this.looked = [...bounds];
    this.lookedAt = time;
    let count = [...this.rows.values()].reduce((sum, row) => sum + row.boats.length, 0);
    const most = Math.round(MOORINGS.most * Math.min(1, scene.crowd));
    for (const [key, spot] of this.cells) {
      if (!spot || this.rows.has(key) || pick(spot.seed, 8) >= MOORINGS.share) continue;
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
  /** Looks at a few more cells of the lattice: true once all of them in the view are known. */
  private survey([west, south, east, north]: LngLatBounds): boolean {
    const [x0, y0] = project(west, north, SPOTS.zoom),
      [x1, y1] = project(east, south, SPOTS.zoom);
    if (this.cells.size > 400) this.cells.clear();
    let left: number = MOORINGS.cells;
    for (let row = Math.floor(y0 - 0.2); row < y1 + 0.2; row++)
      for (let col = Math.floor(x0 - 0.2); col < x1 + 0.2; col++) {
        const key = row * 2 ** 20 + col;
        if (this.cells.has(key)) continue;
        if (!left--) return false;
        this.cells.set(key, spotIn(col, row, this.rivers, this.shore, SALT));
      }
    return true;
  }

  poke(at: LngLat) {
    this.asked = at;
  }
  clear() {
    this.rows.clear();
    this.cells.clear();
    this.clock = this.lookedAt = -Infinity;
    this.looked = this.asked = undefined;
    this.shore.update([]);
  }
}

/** Its post, and the rope from there to its bow. */
function lines({ seed, post }: Mooring, { bow, taut }: { bow: Place; taut: boolean }): LiveTouch[] {
  const at = { at: post, seconds: Infinity, age: 0, layer: 'water', glides: true } as const;
  return [
    { ...at, id: seed, draw: (pen) => drawLine(pen, [bow.x, -bow.y], !taut) },
    {
      ...{ ...at, id: seed + 1 },
      draw: ({ mark }) => mark('o', 0, 0, POST),
    },
  ];
}
