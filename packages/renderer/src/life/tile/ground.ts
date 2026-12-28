/** What takes up ground in a tile, and finding everybody a free place on it. */
import { COMMERCE, MAX_TILE_AGENTS, PEOPLE, VENDORS } from '../config';
import type { CrossingCursor } from '../crossing-wait';
import { inTile, LifeLine } from '../geometry';
import { closeIn, vendorAt } from '../market-street';
import { animalSize, type Body, BODY_KIND, memberSize } from '../occupancy';
import { SHIRT_PAINTS, UMBRELLA_PAINTS } from '../people';
import { Paint, VEHICLES } from '../vehicles';
import { homeOffset } from '../walking';
import type { GroundAgent, GroundGuard, Stall } from './actors';
import { lastVertex } from './lines';
import { newMover } from './new-mover';
import { placeInDistrict } from './spawn';
import type { TileLife } from './tile-life';

/** `TileLife.groundBodies`. */
export function groundBodies(
  life: TileLife,
  a: GroundAgent,
  minimum = 0,
  out: Body[] = [],
  identity: GroundAgent = a,
  cursor: CrossingCursor = a,
): Body[] {
  if (!('kind' in a) && !('walker' in a)) {
    const cart = VEHICLES.cart;
    const put = (i: number, x: number, y: number, length: number, width: number) => {
      const b = out[i] ?? (out[i] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
      Object.assign(b, {
        x,
        y,
        hx: a.hx,
        hy: a.hy,
        length: Math.max(length, minimum),
        width: Math.max(width, minimum),
        kind: i === 0 ? BODY_KIND.fixed : BODY_KIND.human,
      });
    };
    put(0, a.x / life.perMeter, a.y / life.perMeter, cart.length, cart.width);
    const [along, across] = vendorAt(a);
    put(
      1,
      a.x / life.perMeter - a.hy * across + a.hx * along,
      a.y / life.perMeter + a.hx * across + a.hy * along,
      memberSize('adult').length,
      memberSize('adult').width,
    );
    out.length = 2;
    return out;
  }
  const mover = 'kind' in a;
  if (mover && a.train) {
    const train = life.birthBodies(a);
    out.length = train.length;
    train.forEach((b, i) => {
      out[i] = { ...b, length: Math.max(b.length, minimum), kind: BODY_KIND.vehicle };
    });
    return out;
  }
  const sceneOwner = 'kind' in identity ? identity : undefined;
  const lane = mover ? life.offsetOf(a, sceneOwner) : 0;
  const x = cursor.x / life.perMeter - cursor.hy * lane;
  const y = cursor.y / life.perMeter + cursor.hx * lane;

  if (mover && (a.kind === 'dog' || a.kind === 'cat')) {
    const size = animalSize(a.kind);
    const b = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
    Object.assign(b, {
      x,
      y,
      hx: cursor.hx,
      hy: cursor.hy,
      length: Math.max(size.length, minimum),
      width: Math.max(size.width, minimum),
      kind: BODY_KIND.animal,
    });
    const waiting = a.crossingWait?.waiting?.poses[0];
    if (waiting)
      Object.assign(b, waiting, {
        x: cursor.x / life.perMeter + waiting.x,
        y: cursor.y / life.perMeter + waiting.y,
      });
    out.length = 1;
    return out;
  }
  if (mover && a.vehicle) {
    const s = VEHICLES[a.vehicle];
    const b = out[0] ?? (out[0] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
    life.pose(a, b, sceneOwner);
    b.x /= life.perMeter;
    b.y /= life.perMeter;
    b.length = Math.max(s.length, minimum);
    b.width = Math.max(s.width, minimum);
    b.kind = BODY_KIND.vehicle;
    out.length = 1;
    return out;
  }
  const sent = mover ? undefined : a.sent;
  const walkers = mover ? (a.group ?? []) : (sent?.company ?? [a.walker]);
  // Whoever is out to do something takes no more room than they do, however wide a character is,
  // and nobody brakes for them unless they are in the street.
  if (sent) minimum = 0;
  let { hx, hy } = a.momentFacing ?? cursor;
  if (mover && a.bend && !a.momentFacing) {
    // The company swings round a bend with its leader (life/walking.ts).
    const c = Math.cos(a.bend),
      s = Math.sin(a.bend),
      x = hx;
    hx = x * c - hy * s;
    hy = x * s + hy * c;
  }

  for (let i = 0; i < walkers.length; i++) {
    const w = walkers[i]!;
    const b = out[i] ?? (out[i] = { x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 });
    b.x = x - hy * w.lateral - hx * w.back;
    b.y = y + hx * w.lateral - hy * w.back;
    b.hx = hx;
    b.hy = hy;
    b.length = Math.max(memberSize(w.figure).length, minimum);
    b.width = Math.max(memberSize(w.figure).width, minimum);
    b.kind = sent && !sent.inStreet ? BODY_KIND.fixed : BODY_KIND.human;
    // Right at what they push they leave it room to go.
    if (sent?.work === 'push' || sent?.slim) b.length = b.width = 0.6;
    const waiting = a.crossingWait?.waiting?.poses[i];
    if (waiting)
      Object.assign(b, waiting, {
        x: cursor.x / life.perMeter + waiting.x,
        y: cursor.y / life.perMeter + waiting.y,
      });
  }
  out.length = walkers.length;
  return out;
}

/** Conservative complete formation radius, without constructing individual bodies. */
export function crossingRadius(life: TileLife, a: GroundAgent, minimum: number): number {
  const mover = 'kind' in a;
  const lane = mover ? Math.abs(life.offsetOf(a)) : 0;
  if (mover && (a.kind === 'dog' || a.kind === 'cat')) {
    const size = animalSize(a.kind);
    return lane + Math.hypot(Math.max(size.length, minimum), Math.max(size.width, minimum)) / 2;
  }
  if (!mover && !('walker' in a)) return 0;
  const facing = a.momentFacing ?? a;
  const scale = Math.hypot(facing.hx, facing.hy);
  let radius = 0;
  const count = mover ? (a.group?.length ?? 0) : 1;
  for (let i = 0; i < count; i++) {
    const w = mover ? a.group![i]! : a.walker;
    const size = memberSize(w.figure);
    const footprint = Math.hypot(Math.max(size.length, minimum), Math.max(size.width, minimum)) / 2;
    const extent = lane + Math.hypot(w.lateral, w.back) * scale + footprint;
    radius = Math.max(radius, extent);
  }
  return radius;
}

export function* settleGroundSteps(
  life: TileLife,
  guard: GroundGuard,
): Generator<void, void, void> {
  for (let i = life.stalls.length - 1; i >= 0; i--)
    if (!guard(life.stalls[i]!)) {
      const stall = life.stalls[i]!;
      life.scenes.removeStall(stall);
      if (closeIn(stall, () => inTile(stall) && guard(stall))) life.scenes.addStall(stall);
      else life.stalls.splice(i, 1);
    }
  for (let i = life.movers.length - 1; i >= 0; i--) {
    yield;
    const m = life.movers[i]!;
    if (m.kind !== 'vehicle' && m.kind !== 'person') continue;
    if (m.kind === 'person' && m.avoid === undefined) {
      // Already on their own part of the width, where it is free.
      m.avoid = homeOffset(m, life.geo.widths[m.line] || 4);
      if (guard(m)) continue;
      m.avoid = undefined;
    }
    let fits = (m.kind !== 'vehicle' || life.junctionIndex.canSpawnVehicle(m)) && guard(m);

    for (let attempt = 0; !fits && attempt < 24; attempt++) {
      yield;
      life.advance(m, (3 + attempt) * life.perMeter, false);
      fits =
        inTile(m) && (m.kind !== 'vehicle' || life.junctionIndex.canSpawnVehicle(m)) && guard(m);
    }
    if (!fits) life.movers.splice(i, 1);
  }
  for (let i = life.gatherers.length - 1; i >= 0; i--) {
    yield;
    const g = life.gatherers[i]!;
    let fits = life.canIdle(g) && guard(g);
    for (let attempt = 0; !fits && g.behavior !== 'sit' && attempt < 24; attempt++) {
      yield;
      life.nextTarget(g);
      g.x = g.tx;
      g.y = g.ty;
      fits = life.canIdle(g) && guard(g);
    }
    if (!fits) life.gatherers.splice(i, 1);
  }
}

/** `TileLife.admitCommerceSteps`. */
export function* admitCommerceSteps(
  life: TileLife,
  guard: GroundGuard,
): Generator<void, void, void> {
  if (life.commerceAdmitted) return;
  const commerce = life.geo.commerce ?? [];
  if (!commerce.length) {
    life.commerceAdmitted = true;
    return;
  }
  for (const shoppers of [false, true]) {
    const rng = shoppers ? life.commercePeopleRng : life.commerceStallsRng;
    for (let line = 0, end = 0; line < life.geo.kinds.length; line = end) {
      end = life.populationRange(line).end;
      if (life.geo.navigationOnly?.[line]) continue;
      yield;
      const kind = life.geo.kinds[line];
      if (kind !== LifeLine.path && kind !== LifeLine.plaza) continue;
      const length = life.populationLength(line, end),
        meters = length / life.perMeter;
      if (!length) continue;
      let shops = 0;
      for (let i = 0; i < commerce.length; i += 2) {
        const p = { x: commerce[i]!, y: commerce[i + 1]! };
        let matched = false;
        for (let piece = line; piece < end; piece++) {
          for (let v = life.first(piece); v < lastVertex(life, piece); v++) {
            if ((v & 63) === 0) yield;
            const x = life.geo.coords[v * 2]!,
              y = life.geo.coords[v * 2 + 1]!,
              dx = life.geo.coords[(v + 1) * 2]! - x,
              dy = life.geo.coords[(v + 1) * 2 + 1]! - y;
            const t = Math.max(
              0,
              Math.min(1, ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy || 1)),
            );
            if (Math.hypot(p.x - x - dx * t, p.y - y - dy * t) <= COMMERCE.reach * life.perMeter) {
              shops++;
              matched = true;
              break;
            }
          }
          if (matched) break;
        }
      }
      const count = Math.min(
        shoppers ? 40 : 20,
        Math.floor((meters / 100) * Math.min(COMMERCE.max, shops * COMMERCE.perShop) + rng()),
      );
      for (let i = 0; i < count; i++) {
        yield;
        if (
          shoppers ? life.population >= MAX_TILE_AGENTS : life.stalls.length >= VENDORS.maxPerTile
        )
          break;
        const dir = rng() < 0.5 ? 1 : -1;
        const m = newMover({
          kind: 'person',
          line,
          from: dir === 1 ? life.first(line) : lastVertex(life, line),
          dir,
          d: 0,
          speed: (1 + rng() * 0.5) * life.perMeter,
          paint: 0,
          lane: 0,
          pause: 0,
          rank: rng(),
          x: 0,
          y: 0,
          hx: 1,
          hy: 0,
          walked: rng() * 2 * PEOPLE.stride,
        });
        const position = life.populationPiece(line, end, rng() * length, dir);
        m.line = position.line;
        m.from = dir === 1 ? life.first(position.line) : lastVertex(life, position.line);
        life.advance(m, position.distance, false);
        if (!inTile(m)) continue;
        let close = false;
        for (let j = 0; j < commerce.length; j += 2)
          if (
            Math.hypot(m.x - commerce[j]!, m.y - commerce[j + 1]!) <
            COMMERCE.reach * life.perMeter
          )
            close = true;
        if (!close) continue;
        if (shoppers) {
          m.group = [
            {
              figure: 'adult',
              shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
              umbrella: rng(),
              canopy: UMBRELLA_PAINTS[Math.floor(rng() * UMBRELLA_PAINTS.length)]!,
              lateral: 0,
              back: 0,
              step: rng() < 0.5 ? 0 : 1,
            },
          ];
          placeInDistrict(life, m);
          if (!life.strandedWalk(m.line) && guard(m)) life.movers.push(m);
        } else {
          let market = false;
          for (let j = 0; j < life.geo.markets.length; j += 2)
            if (
              Math.hypot(m.x - life.geo.markets[j]!, m.y - life.geo.markets[j + 1]!) <
              VENDORS.marketReach * life.perMeter
            )
              market = true;
          if (market) continue;
          const side = dir;
          const stall: Stall = {
            x: m.x - m.hy * VENDORS.beside * life.perMeter,
            y: m.y + m.hx * VENDORS.beside * life.perMeter,
            hx: m.hx,
            hy: m.hy,
            paint: Paint.cream,
            shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
            side,
            rank: rng(),
          };
          placeInDistrict(life, stall);
          if (!life.vendorRestrictedLineIds.has(life.geo.lineIds?.[line] ?? -1) && guard(stall)) {
            life.stalls.push(stall);
            life.scenes.addStall(stall);
          }
        }
      }
    }
  }
  life.commerceAdmitted = true;
}
