/** The first agents of a tile, and where they start. */
import { BIRD_SPECIES, Habitat, pickSpecies } from '../birds';
import { CAT_PAINTS } from '../cats';
import {
  BIRDS,
  CARABAO_SHARE,
  CAT,
  MAX_TILE_AGENTS,
  MAX_TILE_GATHERERS,
  PEOPLE,
  PLACES,
  spawnRules,
  STALL_ROWS,
  TRAIN,
  usableLines,
  VENDORS,
} from '../config';
import { settleCircles } from '../gatherer-motion';
import { inTile, LifeLine, PLACE_CODES, PLACE_STRIDE } from '../geometry';
import { bornLane } from '../lane-choice';
import { coverOf, MARKET_STREET, sideOf, type MarketRow } from '../market-street';
import { type Belonging, inCentre } from '../mover-share';
import { paceOn } from '../newcomers';
import { PolygonIndex, segmentCrossing } from '../occupancy';
import { SHIRT_PAINTS, UMBRELLA_PAINTS } from '../people';
import { hashString, random } from '../random';
import { hasTurnSignals } from '../turn-signals';
import { pickVehicle, trafficRoadFor, TRAIN_PAINTS, VEHICLES } from '../vehicles';
import {
  between,
  consist,
  type Gatherer,
  GROUP_SLOTS,
  type Mover,
  type Stall,
  trainLength,
  type Walker,
} from './actors';
import type { Bird } from './flock-shape';
import { pickRoost } from './flocks';
import { nextSpot } from './gatherers';
import { lastVertex, segment } from './lines';
import { newMover } from './new-mover';
import type { TileLife } from './tile-life';

/** Marks someone starting among enough shops as belonging to a centre. */
export function placeInDistrict(
  life: TileLife,
  owner: { x: number; y: number; district?: Belonging },
) {
  if (inCentre(owner.x, owner.y, life.geo.commerce, life.perMeter)) owner.district = 'centre';
}

export function* spawnCats(life: TileLife): Generator<void, void, void> {
  const rng = life.catRng;
  let count = 0;
  for (let line = 0, end = 0; line < life.geo.kinds.length && count < CAT.maxPerTile; line = end) {
    const kind = life.geo.kinds[line];
    end =
      kind === LifeLine.path || kind === LifeLine.plaza ? life.populationRange(line).end : line + 1;
    yield;
    if (life.geo.navigationOnly?.[line]) continue;
    if (!usableLines.cat.includes(life.geo.kinds[line]! as LifeLine)) continue;
    const rule = spawnRules[life.geo.kinds[line]! as LifeLine].find((r) => r.kind === 'cat');
    if (!rule) continue;
    const length = life.populationLength(line, end);
    const cats = Math.floor(length / life.perMeter / rule.spacing + rng());
    for (let i = 0; i < cats && count < CAT.maxPerTile && life.population < MAX_TILE_AGENTS; i++) {
      yield;
      const dir = rng() < 0.5 ? 1 : -1;
      const m = newMover({
        kind: 'cat',
        line,
        from: dir === 1 ? life.first(line) : lastVertex(life, line),
        dir,
        d: 0,
        speed: between(rng, rule.speed) * life.perMeter,
        paint: CAT_PAINTS[Math.floor(rng() * CAT_PAINTS.length)]!,
        lane: 0,
        pause: between(rng, CAT.initialPause),
        rank: rng(),
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
        walked: 0,
      });
      const position = life.populationPiece(line, end, rng() * length, dir);
      m.line = position.line;
      m.from = dir === 1 ? life.first(position.line) : lastVertex(life, position.line);
      life.advance(m, position.distance, false);
      if (
        !inTile(m) ||
        !life.scenes.walkable(m, m) ||
        !life.roadTerrain.access.allows(life.groundBodies(m))
      )
        continue;
      life.movers.push(m);
      count++;
    }
  }
}

/** `TileLife.placeSeed`. */
export function seedOfPlace(life: TileLife, m: Mover, distance: number): Mover | undefined {
  const line = m.line,
    first = life.first(line),
    last = lastVertex(life, line);
  const d = Math.max(0, Math.min(life.lineLength(line), distance));
  let v = first;
  while (v < last - 1 && life.along[v + 1]! <= d) v++;
  const length = segment(life, v, v + 1);
  if (!length) return;
  const point = life.pointAt(line, d);
  const candidate = newMover({
    ...m,
    ...point,
    hx: point.hx * m.dir,
    hy: point.hy * m.dir,
    from: m.dir === 1 ? v : v + 1,
    d: m.dir === 1 ? d - life.along[v]! : life.along[v + 1]! - d,
    v: 0,
    next: undefined,
    came: undefined,
    junctionRoute: undefined,
  });
  if (m.routing) candidate.routing = { seed: m.routing.seed, turns: m.routing.turns };
  if (m.train) {
    const length = trainLength(m.train.cars) * life.perMeter;
    if (m.dir === 1 ? d < length : life.lineLength(line) - d < length) return;
    const trail: number[] = [];
    for (
      let back = TRAIN.crumb * life.perMeter;
      back < length + TRAIN.crumb * life.perMeter;
      back += TRAIN.crumb * life.perMeter
    ) {
      const p = life.pointAt(line, d - m.dir * Math.min(length, back));
      trail.push(p.x, p.y);
    }
    candidate.train = { ...m.train, trail, stopX: NaN, stopY: NaN, edge: false, reverse: false };
  }
  return candidate;
}

/** Somebody new who drives along `line` there, already at the pace of that street. */
export function newcomer(
  life: TileLife,
  line: number,
  distance: number,
  dir: 1 | -1,
  rank: number,
  rng: () => number,
): Mover | undefined {
  const kind = life.geo.kinds[line]! as LifeLine,
    road = trafficRoadFor[kind];
  if (!road) return;
  const vehicle = pickVehicle(life.traffic[road], rng()),
    spec = VEHICLES[vehicle],
    speed = Math.min(paceOn(kind, rng) * spec.speed, spec.maxSpeed ?? Infinity) * life.perMeter;
  const m = life.placeSeed(
    {
      kind: 'vehicle',
      vehicle,
      line,
      from: 0,
      dir,
      d: 0,
      speed,
      paint: spec.paints[Math.floor(rng() * spec.paints.length)]!,
      lane: bornLane(vehicle, rng()),
      pause: 0,
      rank,
      x: 0,
      y: 0,
      hx: 1,
      hy: 0,
    },
    distance,
  );
  if (!m) return;
  m.v = speed;
  if (hasTurnSignals(vehicle)) m.routing = { seed: Math.floor(rng() * 2 ** 32), turns: 0 };
  life.pedicabs?.takeOver(m, (m.routing?.seed ?? 0) / 2 ** 32);
  return m;
}

/** Who walks together (config.ts `PEOPLE`): one to four, led by an adult. */
export function spawnGroup(life: TileLife): Walker[] {
  const { looks } = life;
  const pick = (paints: readonly number[]) => paints[Math.floor(looks() * paints.length)]!;
  const r = looks();
  const size = PEOPLE.groups.findIndex((upTo) => r < upTo) + 1;
  return GROUP_SLOTS.slice(0, size).map(([lateral, back], i) => ({
    figure: i > 0 && looks() < PEOPLE.child ? 'child' : 'adult',
    shirt: pick(SHIRT_PAINTS),
    umbrella: looks(),
    canopy: pick(UMBRELLA_PAINTS),
    lateral,
    back,
    step: looks() < 0.5 ? 0 : 1,
  }));
}

/**
 * Street vendors beside walking paths and parks. Legacy road candidates consume their
 * appearance stream but are omitted, keeping the other vendors deterministic.
 */
export function* spawnStalls(life: TileLife): Generator<void, void, void> {
  const { geo, looks, perMeter } = life;
  const grounds = new PolygonIndex();
  for (const area of geo.areas ?? [])
    if (area.kind === 'peddler-exclusion')
      grounds.add(
        area.rings.map((ring) => ring.map((p) => ({ x: p.x / perMeter, y: p.y / perMeter }))),
      );
  const reach = VENDORS.marketReach * perMeter;
  const nearMarket = (x: number, y: number) => {
    for (let i = 0; i < geo.markets.length; i += 2) {
      if (Math.hypot(geo.markets[i]! - x, geo.markets[i + 1]! - y) <= reach) return true;
    }
    return false;
  };
  const paints = VEHICLES.cart.paints;
  for (let line = 0, end = 0; line < geo.kinds.length; line = end) {
    end = life.populationRange(line).end;
    if (geo.navigationOnly?.[line]) continue;
    const kind = geo.kinds[line]! as LifeLine;
    const spacing = VENDORS.spacing[kind];
    const length = life.populationLength(line, end);
    if (!spacing || length === 0) continue;
    const point = (distance: number) => {
      const position = life.populationPiece(line, end, distance, 1);
      return life.pointAt(position.line, position.distance);
    };
    const middle = point(length / 2);
    const boost = nearMarket(middle.x, middle.y) ? VENDORS.marketBoost : 1;
    const count = Math.floor(((length / perMeter) * boost) / spacing + looks());
    for (let i = 0; i < count && life.stalls.length < VENDORS.maxPerTile; i++) {
      yield;
      const p = point(looks() * length);
      const side = looks() < 0.5 ? 1 : -1;
      // Right of the line's direction for `side` 1; the vendor stands on the far side.
      const o = VENDORS.beside * perMeter * side;
      const stall: Stall = {
        x: p.x - p.hy * o,
        y: p.y + p.hx * o,
        hx: p.hx,
        hy: p.hy,
        paint: paints[Math.floor(looks() * paints.length)]!,
        shirt: SHIRT_PAINTS[Math.floor(looks() * SHIRT_PAINTS.length)]!,
        side,
        rank: looks(),
      };
      const bodies = life.groundBodies(stall);
      if (
        kind !== LifeLine.roadMinor &&
        !life.vendorRestrictedLineIds.has(geo.lineIds?.[line] ?? -1) &&
        life.roadTerrain.access.allows(bodies, false) &&
        !grounds.hits(bodies)
      ) {
        placeInDistrict(life, stall);
        life.stalls.push(stall);
      }
    }
  }
}

/**
 * The stalls that line a street on both sides, just off its curbs, with their goods to the street
 * and the vendor behind them. Each row has a stream of its own: nobody else changes for it.
 */
export function* spawnStallRows(life: TileLife): Generator<void, void, void> {
  const { geo, perMeter } = life;
  const paints = VEHICLES.cart.paints;
  const rows = life.stallRows.map((row) => ({ row, roads: new Set(row.roads.map(hashString)) }));
  for (const { row, roads } of rows) {
    if (!row.shoppers) continue;
    const market: MarketRow = { row, full: 0 };
    for (let line = 0; line < geo.kinds.length; line++)
      if (roads.has(geo.lineIds?.[line] ?? -1)) life.marketLines.set(line, market);
  }
  for (const { row, roads } of rows) {
    if (!row.spacing_m) continue;
    const rng = random(life.routingSeed ^ hashString(row.id));
    const hours = [row.hours.from * 60, row.hours.to * 60] as const;
    const { apart, least, back } = MARKET_STREET;
    const market = !!row.shoppers;
    const [close, far] = market ? apart : [0.9, 1.1];
    const spacing = row.spacing_m * perMeter;
    const pick = <T>(among: readonly T[]) => among[Math.floor(rng() * among.length)]!;
    for (const side of [1, -1] as const) {
      /** How far on along the road the next one stands: it goes on over the road's next piece. */
      let ahead = rng() * spacing;
      for (let line = 0; line < geo.kinds.length; line++) {
        if (!roads.has(geo.lineIds?.[line] ?? -1) || geo.navigationOnly?.[line]) continue;
        const length = life.along[lastVertex(life, line)]!;
        for (; ahead < length; ahead += spacing * (close + (far - close) * rng())) {
          if (life.stalls.length >= STALL_ROWS.maxPerTile) return;
          yield;
          const p = life.pointAt(line, ahead);
          if (row.side && sideOf(row.side, p) !== side) continue;
          const more = market ? back * rng() : 0;
          const out = (geo.widths[line]! / 2 + STALL_ROWS.curb + more) * perMeter * side;
          const stall: Stall = {
            x: p.x - p.hy * out,
            y: p.y + p.hx * out,
            hx: p.hx,
            hy: p.hy,
            side,
            paint: pick(paints),
            shirt: pick(SHIRT_PAINTS),
            rank: STALL_ROWS.rank * rng(),
            district: 'city',
            hours,
          };
          const cover = market ? coverOf(rng) : undefined;
          if (cover) stall.cover = cover;
          if (market) stall.room = (STALL_ROWS.curb + more - MARKET_STREET.close) * perMeter;
          if (
            inTile(stall) &&
            !(market && life.junctionIndex.near(line, ahead, MARKET_STREET.corner * perMeter)) &&
            life.roadTerrain.access.allows(life.groundBodies(stall), false) &&
            life.stalls.every(
              (s) => Math.hypot(s.x - stall.x, s.y - stall.y) > (market ? least : 0.8) * spacing,
            )
          )
            life.stalls.push(stall);
        }
        ahead -= length;
      }
    }
  }
}

/**
 * People at places (config.ts `PLACES`): around churches and schools (on their grounds, or
 * around their buildings), running about pitches, at monuments and fountains, on benches, and
 * working the fields, at most `MAX_TILE_GATHERERS`. At a school, most are children.
 */
export function* spawnGatherers(life: TileLife): Generator<void, void, void> {
  const { geo, perMeter } = life;
  const rng = life.placeRng;
  for (let i = 0; i < geo.places.length; i += PLACE_STRIDE) {
    yield;
    const place = PLACE_CODES[geo.places[i + 2]!];
    if (!place) continue;
    const rule = PLACES[place];
    const cx = geo.places[i]!;
    const cy = geo.places[i + 1]!;
    const radius = geo.places[i + 3]!;
    // Around a building, a monument, or a fountain, never on it; else anywhere on the area.
    const around = geo.places[i + 4] === 1 || place === 'monument' || place === 'fountain';
    const inner = around ? radius + 1.5 * perMeter : 0;
    const outer = around ? radius + (1.5 + rule.wander) * perMeter : radius * 0.85;
    const count = Math.min(
      rule.max,
      Math.floor(rule.base + (rule.perMeter * radius) / perMeter + rng()),
    );
    const row = rng() * Math.PI;
    const first = life.gatherers.length;
    for (
      let n = 0;
      n < count &&
      life.gatherers.length + (life.suppressedGround?.gatherers.hidden.length ?? 0) <
        MAX_TILE_GATHERERS;
      n++
    ) {
      yield;
      const figure = place === 'school' && rng() < 0.6 ? 'child' : 'adult';
      const g: Gatherer = {
        source: i / PLACE_STRIDE,
        place,
        behavior: rule.behavior,
        cx,
        cy,
        inner,
        outer,
        x: cx,
        y: cy,
        hx: 1,
        hy: 0,
        tx: cx,
        ty: cy,
        speed: between(rng, rule.speed) * perMeter,
        pause: between(rng, rule.pause),
        walked: 0,
        rank: rng(),
        walker: {
          figure,
          shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
          umbrella: rng(),
          canopy: UMBRELLA_PAINTS[Math.floor(rng() * UMBRELLA_PAINTS.length)]!,
          lateral: 0,
          back: 0,
          step: rng() < 0.5 ? 0 : 1,
        },
        rx: Math.cos(row),
        ry: Math.sin(row),
        sign: rng() < 0.5 ? 1 : -1,
      };
      if (g.behavior === 'sit') {
        // Side by side on the bench.
        const bearing = geo.seatBearings?.[i / PLACE_STRIDE];
        const offset = (n - (count - 1) / 2) * 0.5 * perMeter;
        if (bearing !== undefined && Number.isFinite(bearing)) {
          const angle = (bearing * Math.PI) / 180;
          g.hx = Math.sin(angle);
          g.hy = -Math.cos(angle);
          g.x = cx - g.hy * offset;
          g.y = cy + g.hx * offset;
        } else g.x = cx + offset;
      } else {
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(inner * inner + rng() * (outer * outer - inner * inner));
        g.x = cx + Math.cos(a) * d;
        g.y = cy + Math.sin(a) * d;
        g.hx = -Math.sin(a);
        g.hy = Math.cos(a);
        if (g.behavior === 'work') {
          g.hx = g.rx;
          g.hy = g.ry;
          if (rng() < CARABAO_SHARE) {
            const paints = VEHICLES.carabao.paints;
            g.carabao = paints[Math.floor(rng() * paints.length)]!;
          }
        }
        nextSpot(life, g);
      }
      if (life.canIdle(g)) life.gatherers.push(g);
    }
    if (rule.behavior === 'gather') settleCircles(life.gatherers, first, perMeter, life.circleFits);
  }
}

/** Shared vertices, T-junctions and crossings; two continuation arms are just a bend. */
export function* findJunctions(life: TileLife): Generator<void, void, void> {
  const { geo } = life;
  const segments: {
    line: number;
    a: { x: number; y: number };
    b: { x: number; y: number };
    width: number;
  }[] = [];
  for (let line = 0; line < geo.kinds.length; line++) {
    if (geo.kinds[line]! > LifeLine.roadMinor) continue;
    for (let v = life.first(line); v < lastVertex(life, line); v++) {
      if ((v & 127) === 0) yield;
      segments.push({
        line,
        a: { x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! },
        b: { x: geo.coords[v * 2 + 2]!, y: geo.coords[v * 2 + 3]! },
        width: (geo.widths[line]! / 2) * life.perMeter,
      });
    }
  }
  const found = new Map<string, { x: number; y: number; radius: number; arms: Set<number> }>();
  let pairs = 0;
  for (let i = 0; i < segments.length; i++)
    for (let j = i + 1; j < segments.length; j++) {
      if ((++pairs & 127) === 0) yield;
      const a = segments[i]!,
        b = segments[j]!;
      if (a.line === b.line) continue;
      if (
        Math.max(a.a.x, a.b.x) < Math.min(b.a.x, b.b.x) ||
        Math.max(b.a.x, b.b.x) < Math.min(a.a.x, a.b.x) ||
        Math.max(a.a.y, a.b.y) < Math.min(b.a.y, b.b.y) ||
        Math.max(b.a.y, b.b.y) < Math.min(a.a.y, a.b.y)
      )
        continue;
      const p = segmentCrossing(a.a, a.b, b.a, b.b);
      if (!p) continue;
      const key = `${Math.round(p.x)}/${Math.round(p.y)}`;
      let hit = found.get(key);
      if (!hit) found.set(key, (hit = { ...p, radius: 0, arms: new Set() }));
      hit.radius = Math.max(hit.radius, a.width, b.width);
      for (const q of [a.a, a.b, b.a, b.b]) {
        if (Math.hypot(q.x - p.x, q.y - p.y) < 1) continue;
        hit.arms.add(
          Math.round((Math.atan2(q.y - p.y, q.x - p.x) + Math.PI) / (Math.PI / 16)) % 32,
        );
      }
    }
  life.junctions = [...found.values()].filter((j) => j.arms.size >= 3);
}

/**
 * A train standing by on each siding, spur, or yard track (config.ts `TRAIN.standby`): a
 * locomotive and as many coaches as fit, from `margin` m in from the siding's start. A siding
 * belongs to the tile holding its first vertex, so each gets one train, however many tiles'
 * buffers it reaches into.
 */
export function* spawnStandby(life: TileLife, rng: () => number): Generator<void, void, void> {
  const { geo, perMeter } = life;
  const { margin, coaches } = TRAIN.standby;
  for (let line = 0; line < geo.kinds.length; line++) {
    yield;
    if (geo.kinds[line] !== LifeLine.siding) continue;
    const x = geo.coords[life.first(line) * 2]!;
    const y = geo.coords[life.first(line) * 2 + 1]!;
    if (!inTile({ x, y })) continue;
    const cars = consist(Math.round(between(rng, coaches)));
    const paint = TRAIN_PAINTS[Math.floor(rng() * TRAIN_PAINTS.length)]!;
    const room = life.along[lastVertex(life, line)]! / perMeter - margin;
    let at = margin;
    for (const car of cars) {
      const { length } = VEHICLES[car];
      if (at + length > room) break;
      const p = life.pointAt(line, (at + length / 2) * perMeter);
      // Facing back toward the siding's start, the way it would pull out.
      life.standby.push({ x: p.x, y: p.y, hx: -p.hx, hy: -p.hy, vehicle: car, paint });
      at += length + TRAIN.coupling;
    }
  }
}

export function* spawnFlocks(life: TileLife): Generator<void, void, void> {
  const { rng, geo } = life;
  const roosts = geo.roosts.length / 2;
  const perches = geo.perches.length / 2;
  const flocks = Math.min(BIRDS.flocksPerTile, roosts + perches);
  for (let f = 0; f < flocks; f++) {
    yield;
    // A tile with only trees starts its flocks in them.
    const inTree = roosts === 0;
    const roost = inTree ? 0 : Math.floor(rng() * roosts);
    const perch = inTree ? Math.floor(rng() * perches) : -1;
    const home = inTree ? geo.perches : geo.roosts;
    const at = inTree ? perch : roost;
    // The species that gather over its home.
    const habitat = inTree ? Habitat.trees : ((geo.roostHabitats[roost] ?? 0) as Habitat);
    const species = pickSpecies(habitat, life.birdRng);
    const spec = BIRD_SPECIES[species];
    const size = Math.round(between(rng, spec.flockSize));
    const birds: Bird[] = [];
    for (let b = 0; b < size; b++) {
      const angle = rng() * 2 * Math.PI;
      const spread = between(rng, spec.spread) * life.perMeter;
      birds.push({ ox: Math.cos(angle) * spread, oy: Math.sin(angle) * spread, phase: rng() });
    }
    life.flocks.push({
      species,
      x: home[at * 2]!,
      y: home[at * 2 + 1]!,
      hx: 0,
      hy: -1,
      roost,
      perch,
      perched: inTree,
      landing: false,
      landed: false,
      feeding: false,
      bout: 0,
      lx: NaN,
      ly: NaN,
      home: -1,
      landingAttempted: false,
      landingBlend: 0,
      scatter: 0,
      angle: rng() * 2 * Math.PI,
      radius: between(rng, spec.orbit) * life.perMeter,
      stay: between(rng, BIRDS.stay),
      rank: rng(),
      birds,
    });
  }
  // By night, bats: a few flocks over the tile's roosts (the trees and water they favor), on
  // their own stream.
  if (roosts === 0) return;
  const brng = life.birdRng;
  const bats = Math.floor(brng() * 3);
  const spec = BIRD_SPECIES.bat;
  for (let f = 0; f < bats; f++) {
    const roost = pickRoost(life, 'bat', brng);
    const birds: Bird[] = [];
    const size = Math.round(between(brng, spec.flockSize));
    for (let b = 0; b < size; b++) {
      const angle = brng() * 2 * Math.PI;
      const spread = between(brng, spec.spread) * life.perMeter;
      birds.push({ ox: Math.cos(angle) * spread, oy: Math.sin(angle) * spread, phase: brng() });
    }
    life.flocks.push({
      species: 'bat',
      x: geo.roosts[roost * 2]!,
      y: geo.roosts[roost * 2 + 1]!,
      hx: 0,
      hy: -1,
      roost,
      perch: -1,
      perched: false,
      landing: false,
      landed: false,
      feeding: false,
      bout: 0,
      lx: NaN,
      ly: NaN,
      home: -1,
      landingAttempted: false,
      landingBlend: 0,
      scatter: 0,
      angle: brng() * 2 * Math.PI,
      radius: between(brng, spec.orbit) * life.perMeter,
      stay: between(brng, BIRDS.stay),
      rank: brng(),
      birds,
    });
  }
}
