import { shopHours, shopOpen, type CityLifeConfig } from '@atlas/shared';
import { ERRANDS, usableLines } from './config';
import { inTile, type LifeGeometry, type LifeLine } from './geometry';
import type { Site } from './interactions';
import { placeSeed, SHOP_STRIDE } from './lights';
import type { WalkingGraph, WalkPoint } from './navigation';
import { boundsOf, memberSize, pointInside, type Polygon } from './occupancy';
import { between, random } from './random';
import type { Mover } from './simulate';
import { walkerFacing } from './walking';

/**
 * Errands: people turn off their walk into the shops and homes beside it, stay a while, and come
 * back out of the same door. Doorways are found once per tile from its solid buildings; the visits
 * themselves run on `LocalScenes` (interactions.ts), like those to carts and stops.
 */

/** Where people go in and out of a building, in tile units. */
export type Doorway = {
  /** Where someone stands at the door, a step off the wall, and the way in (a unit vector). */
  x: number;
  y: number;
  hx: number;
  hy: number;
  home: boolean;
  /** A shop's own hours (lights.ts lights it by the same seed), and whether it is open now. */
  seed: number;
  early: boolean;
  open: boolean;
  /**
   * The point of the walk nearest the door: its line, the vertex its segment starts from in mapped
   * order, and how far along that segment it lies.
   */
  line: number;
  vertex: number;
  along: number;
  walk: WalkPoint;
};

type Walk = Pick<Doorway, 'line' | 'vertex' | 'along' | 'walk'> & { distance: number };

/** Mapped walks by the squares within `ERRANDS.reach` of them. */
class Walks {
  private readonly bins = new Map<number, number[]>();
  private readonly lines = new Map<number, number>();
  private readonly reach: number;

  constructor(
    private readonly geo: LifeGeometry,
    perMeter: number,
  ) {
    this.reach = ERRANDS.reach * perMeter;
    const { coords, starts, kinds } = geo;
    for (let line = 0; line < kinds.length; line++) {
      if (!usableLines.person.includes(kinds[line]! as LifeLine)) continue;
      for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
        this.lines.set(v, line);
        const [x0, y0, x1, y1] = boundsOf([
          { x: coords[v * 2]!, y: coords[v * 2 + 1]! },
          { x: coords[v * 2 + 2]!, y: coords[v * 2 + 3]! },
        ]);
        for (let bx = this.bin(x0 - this.reach); bx <= this.bin(x1 + this.reach); bx++)
          for (let by = this.bin(y0 - this.reach); by <= this.bin(y1 + this.reach); by++) {
            const key = this.key(bx, by),
              list = this.bins.get(key);
            if (list) list.push(v);
            else this.bins.set(key, [v]);
          }
      }
    }
  }
  private readonly bin = (at: number) => Math.floor(at / this.reach) + 512;
  private readonly key = (bx: number, by: number) => bx * 65536 + by;

  /** Whether any walk passes within reach of these bounds, roughly. */
  near([x0, y0, x1, y1]: readonly [number, number, number, number]): boolean {
    for (let bx = this.bin(x0); bx <= this.bin(x1); bx++)
      for (let by = this.bin(y0); by <= this.bin(y1); by++)
        if (this.bins.has(this.key(bx, by))) return true;
    return false;
  }

  /** The nearest walk before a door at `p`, on the side away from its wall. */
  before(p: WalkPoint, hx: number, hy: number, perMeter: number): Walk | undefined {
    const { coords } = this.geo;
    let best: Walk | undefined;
    for (const v of this.bins.get(this.key(this.bin(p.x), this.bin(p.y))) ?? []) {
      const ax = coords[v * 2]!,
        ay = coords[v * 2 + 1]!,
        dx = coords[v * 2 + 2]! - ax,
        dy = coords[v * 2 + 3]! - ay,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const along = Math.max(0, Math.min(length, ((p.x - ax) * dx + (p.y - ay) * dy) / length));
      const walk = { x: ax + (dx * along) / length, y: ay + (dy * along) / length };
      const distance = Math.hypot(walk.x - p.x, walk.y - p.y);
      if (distance > this.reach || distance >= (best?.distance ?? Infinity)) continue;
      // A walk may hug the wall closer than the door's own step, but not run behind it.
      if ((walk.x - p.x) * hx + (walk.y - p.y) * hy > 0.6 * perMeter) continue;
      best = { line: this.lines.get(v)!, vertex: v, along, walk, distance };
    }
    return best;
  }
}

/** Twice a ring's signed area. */
const shoelace = (ring: readonly WalkPoint[]) => {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!,
      b = ring[(i + 1) % ring.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
};

/** Houses by their size alone: too narrow is a parked bus or a wall, too big is no home. */
export function homely(
  ring: readonly WalkPoint[],
  perMeter: number,
  most: number = ERRANDS.homeArea[1],
): boolean {
  const area = Math.abs(shoelace(ring)) / 2 / perMeter ** 2;
  if (area < ERRANDS.homeArea[0] || area > most) return false;
  let around = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!,
      b = ring[(i + 1) % ring.length]!;
    around += Math.hypot(b.x - a.x, b.y - a.y) / perMeter;
  }
  // The short side of the rectangle with this outline's area and perimeter.
  const half = around / 2;
  return (half - Math.sqrt(Math.max(0, half * half - 4 * area))) / 2 >= ERRANDS.homeWidth;
}

/**
 * The doorways of a tile's shops, and of the homes whose walls face a mapped walk. A shop drawn out
 * in the open has no wall to go in by, so it gets none. Every doorway has a clear way to its walk
 * for one body, and room to stand off the carriageway. `origin` is the tile's own place in the
 * world, tile units.
 */
export function* findDoorways(
  geo: LifeGeometry,
  perMeter: number,
  graph: WalkingGraph,
  origin: WalkPoint = { x: 0, y: 0 },
): Generator<void, Doorway[], void> {
  const doors: Doorway[] = [];
  if (!geo.areas?.length) return doors;
  const walks = new Walks(geo, perMeter);
  yield;
  const front = ERRANDS.front * perMeter,
    step = ERRANDS.step * perMeter;
  const body = memberSize('adult');
  let homes = 0;

  const usable = (p: WalkPoint, hx: number, hy: number, walk: Walk): boolean => {
    if (!inTile(p) || !inTile(walk.walk)) return false;
    if (doors.some((d) => Math.hypot(d.x - p.x, d.y - p.y) < 2 * front)) return false;
    if (geo.cemeteryAreas?.some((area) => pointInside(p, area.rings))) return false;
    // The wall runs across the way in; keep a body's width free on both sides of the way.
    for (const side of [0, -front, front]) {
      const from = { x: p.x - hy * side, y: p.y + hx * side };
      if (!graph.clear(p, from)) return false;
      if (!graph.clear(from, { x: walk.walk.x - hy * side, y: walk.walk.y + hx * side }))
        return false;
    }
    return graph.allowsBodies(
      [{ ...p, hx, hy, length: body.length * perMeter, width: body.width * perMeter }],
      false,
    );
  };

  const open = (rings: Polygon, shop?: number): void => {
    const ring = rings[0]!,
      turn = Math.sign(shoelace(ring));
    const from = shop === undefined ? undefined : { x: geo.shops[shop]!, y: geo.shops[shop + 1]! };
    const tries: { p: WalkPoint; hx: number; hy: number; walk: Walk; score: number }[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        b = ring[(i + 1) % ring.length]!,
        length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 2.2 * front) continue;
      const hx = (-(b.y - a.y) / length) * turn,
        hy = ((b.x - a.x) / length) * turn;
      const count = Math.min(9, Math.round(length / (ERRANDS.wall * perMeter)) | 1);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const p = {
          x: a.x + (b.x - a.x) * t - hx * step,
          y: a.y + (b.y - a.y) * t - hy * step,
        };
        const walk = walks.before(p, hx, hy, perMeter);
        if (walk)
          tries.push({
            p,
            hx,
            hy,
            walk,
            // A shop's door is the one nearest its sign, a home's the one nearest the walk, both
            // rather in the middle of the wall.
            score:
              walk.distance +
              (from ? Math.hypot(p.x - from.x, p.y - from.y) : Math.abs(t - 0.5) * length * 0.2),
          });
      }
    }
    tries.sort((a, b) => a.score - b.score);
    for (const { p, hx, hy, walk } of tries.slice(0, 4)) {
      if (!usable(p, hx, hy, walk)) continue;
      const { line, vertex, along } = walk;
      doors.push({
        ...p,
        hx,
        hy,
        home: shop === undefined,
        seed: from ? placeSeed((origin.x + from.x) / perMeter, (origin.y + from.y) / perMeter) : 0,
        early: shop !== undefined && geo.shops[shop + 3] === 1,
        open: true,
        line,
        vertex,
        along,
        walk: walk.walk,
      });
      if (shop === undefined) homes++;
      return;
    }
  };

  for (let i = 0; i < geo.areas.length; i++) {
    if ((i & 15) === 0) yield;
    const { kind, rings, water, seating } = geo.areas[i]!;
    const ring = rings[0];
    if (kind !== 'blocked' || water || seating || !ring || ring.length < 3) continue;
    const [x0, y0, x1, y1] = boundsOf(ring);
    if (!walks.near([x0 - step, y0 - step, x1 + step, y1 + step])) continue;
    yield;
    let shops = 0;
    for (let s = 0; s < geo.shops.length; s += SHOP_STRIDE) {
      const p = { x: geo.shops[s]!, y: geo.shops[s + 1]! };
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1 || !pointInside(p, rings)) continue;
      if (++shops <= ERRANDS.shopsPerBuilding) open(rings, s);
    }
    if (!shops && homes < ERRANDS.maxHomes && homely(ring, perMeter)) open(rings);
  }
  return doors;
}

type DoorSite = Site & { door: Doorway };

/** Who goes in where: a tile's doors, and how many of its people may be indoors at once. */
export class Errands {
  readonly doors: DoorSite[] = [];
  /** Doors by the line they open on: a walker only ever looks at those of their own. */
  private readonly byLine = new Map<number, DoorSite[]>();
  /** A stream of its own, so errands never shift anyone else's draws. */
  readonly rng: () => number;
  private readonly rested = new WeakMap<Mover, number>();
  private elapsed = 0;
  private seen = 0;
  private scanned = 0;
  private people = 0;
  private phase = 0;
  private phaseUntil = 0;
  /** People indoors or on their way in, among those out at this hour. */
  inside = 0;

  constructor(
    seed: number,
    private readonly perMeter: number,
    private readonly coords: Float32Array,
  ) {
    this.rng = random(seed ^ 0x1d8af066);
  }

  add(door: Doorway) {
    const site: DoorSite = {
      x: door.x,
      y: door.y,
      hx: door.hx,
      hy: door.hy,
      kind: 'door',
      door,
      modes: 0,
      covered: false,
      queue: [],
      capacity: door.home ? ERRANDS.places.home : ERRANDS.places.shop,
      road: -1,
      roadWidth: 6,
      direction: 1,
    };
    this.doors.push(site);
    const list = this.byLine.get(door.line);
    if (list) list.push(site);
    else this.byLine.set(door.line, [site]);
  }

  on(line: number): readonly DoorSite[] | undefined {
    return this.byLine.get(line);
  }

  /** Shops open and close by the hours that light them. */
  schedule(minutes: number | undefined, life: Pick<CityLifeConfig, 'schedules'> | undefined) {
    for (const { door } of this.doors)
      if (!door.home)
        door.open =
          minutes === undefined || shopOpen(shopHours(door.seed, life, door.early), minutes);
  }

  tick(dt: number) {
    this.elapsed += dt;
    this.inside = 0;
  }

  /** One of the scan's walkers: `person` when they are out at this hour. */
  count(person: boolean, movers: number) {
    if (person) this.seen++;
    if (++this.scanned < movers) return;
    this.people = this.seen;
    this.seen = this.scanned = 0;
  }

  /** Room indoors: a share of the people about, a tile with few of them taking turns at one. */
  private get full(): boolean {
    if (this.elapsed >= this.phaseUntil) {
      this.phase = this.rng();
      this.phaseUntil = this.elapsed + ERRANDS.window;
    }
    return this.inside >= Math.floor(this.people * ERRANDS.share + this.phase);
  }

  /** The next door ahead that this walker feels like going in by, if any. */
  pick(m: Mover, caught: boolean, owns?: (p: WalkPoint) => boolean): DoorSite | undefined {
    const doors = this.byLine.get(m.line);
    if (!doors || this.full || (this.rested.get(m) ?? 0) > this.elapsed) return;
    const { chance } = ERRANDS;
    const u = this.rng();
    if (u >= (caught ? chance.rain : Math.max(chance.shop, chance.home))) return;
    const at = m.dir === 1 ? m.from : m.from - 1;
    let best: DoorSite | undefined,
      nearest = ERRANDS.sight * this.perMeter;
    for (const site of doors) {
      const { door } = site;
      const segments = (door.vertex - at) * m.dir;
      if (segments < 0 || !door.open || (owns && !owns(site))) continue;
      if (u >= (caught ? chance.rain : door.home ? chance.home : chance.shop)) continue;
      if (segments === 0 && this.travelled(door, m.dir) <= m.d) continue;
      const d = Math.hypot(door.walk.x - m.x, door.walk.y - m.y);
      if (d >= nearest) continue;
      nearest = d;
      best = site;
    }
    return best;
  }

  private length(door: Doorway): number {
    const c = this.coords,
      v = door.vertex * 2;
    return Math.hypot(c[v + 2]! - c[v]!, c[v + 3]! - c[v + 1]!);
  }

  /** How far along its segment a door's walk point lies for someone going `dir`. */
  private travelled(door: Doorway, dir: 1 | -1): number {
    return dir === 1 ? door.along : this.length(door) - door.along;
  }

  /**
   * Where a company's leader stands at the door: companions who walk between them and the wall need
   * the leader that much further out.
   */
  standing(m: Mover, door: Doorway): WalkPoint {
    const { hx, hy } = walkerFacing(m);
    let out = 0;
    for (const w of m.group ?? []) {
      const x = -hy * w.lateral - hx * w.back,
        y = hx * w.lateral - hy * w.back;
      out = Math.max(out, x * door.hx + y * door.hy);
    }
    return {
      x: door.x - door.hx * out * this.perMeter,
      y: door.y - door.hy * out * this.perMeter,
    };
  }

  /**
   * Where someone going their way could step back onto the walk before a door: a pace or two on, or
   * straight in front of it. `d` is that point's distance along the segment they walk.
   */
  rejoins(m: Mover, door: Doorway): (WalkPoint & { d: number })[] {
    const c = this.coords,
      length = this.length(door),
      from = m.dir === 1 ? door.vertex : door.vertex + 1,
      to = from + m.dir,
      at = this.travelled(door, m.dir),
      on = Math.max(at, Math.min(at + ERRANDS.onward * this.perMeter, length * 0.95));
    return [on, at].map((d) => ({
      x: c[from * 2]! + ((c[to * 2]! - c[from * 2]!) * d) / length,
      y: c[from * 2 + 1]! + ((c[to * 2 + 1]! - c[from * 2 + 1]!) * d) / length,
      d,
    }));
  }

  /** Bring someone's place on their line up to a door's segment. Only while nobody can see them. */
  moveUp(m: Mover, door: Doorway, d: number) {
    m.line = door.line;
    m.from = m.dir === 1 ? door.vertex : door.vertex + 1;
    m.d = d;
  }

  stay(door: Doorway): number {
    return between(this.rng, door.home ? ERRANDS.stay.home : ERRANDS.stay.shop);
  }

  /** Back on their walk: nobody goes straight in at the next door. */
  rest(m: Mover) {
    this.rested.set(m, this.elapsed + between(this.rng, ERRANDS.again));
  }
}
