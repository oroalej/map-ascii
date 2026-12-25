/** One step of a tile's birds: flying, landing, feeding and taking off. */
import { lngLatToTile } from '../../raster/tile-space';
import { birdFlightMargin, stepBirdFlight } from '../bird-flight';
import { BIRD_SPECIES, type BirdSpecies, Habitat, HABITAT_NAMES } from '../birds';
import {
  BIRD_COVER,
  BIRD_FLIGHT,
  BIRD_POINTER,
  BIRD_SWAY,
  BIRD_TAKEOFF,
  BIRD_WEATHER,
  FORAGE,
  PERCH,
} from '../config';
import { feedSpot } from '../feed';
import {
  FORAGE_SPECIES,
  forageable,
  forageOffsets,
  forageSpot,
  isForager,
  rebaseForagers,
  stepForager,
} from '../forage';
import type { Point } from '../occupancy';
import { gustStrength, metricGust } from '../pointer';
import { between, type FlockPointer, type LifeEnv } from './actors';
import {
  birdFormationOffset,
  birdOffset,
  birdSpread,
  birdTurn,
  type Flock,
  flyingBirdNear,
  ownOf,
} from './flock-shape';
import type { TileLife } from './tile-life';

export function toNearestRoost(life: TileLife, flock: Flock) {
  let closest = Infinity;
  for (let i = 0; i < life.geo.roosts.length / 2; i++) {
    const distance = Math.hypot(
      life.geo.roosts[i * 2]! - flock.x,
      life.geo.roosts[i * 2 + 1]! - flock.y,
    );
    if (distance < closest) {
      closest = distance;
      flock.roost = i;
    }
  }
}

/** `TileLife.prepareFeedLanding`. */
export function prepareFeedLanding(life: TileLife, flock: Flock, at: Point) {
  const spec = FORAGE_SPECIES[flock.species],
    terrain = life.forageTerrain;
  if (!spec || !terrain) return false;
  const habitat = (life.geo.roostHabitats[flock.roost] ?? Habitat.park) as Habitat;
  const ok = (p: Point) => {
    life.forageCheckCount++;
    return (
      forageable(flock.species, habitat, p.x, p.y, terrain, life.perMeter, life.river) &&
      (!life.forageGuard || life.forageGuard(p, p))
    );
  };
  const radius = Math.min(2, spec.patch) * life.perMeter;
  const center = feedSpot(at, radius, ok);
  if (!center) return false;
  const placements: Point[] = [];
  for (let i = 0; i < flock.birds.length; i++) {
    const bird = flock.birds[i]!,
      angle = bird.phase * 2 * Math.PI + i * 2.399963229728653;
    const desired = {
      x: center.x + Math.cos(angle) * radius * 0.5,
      y: center.y + Math.sin(angle) * radius * 0.5,
    };
    const fits = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y) <= radius && ok(p);
    const p = fits(desired) ? desired : feedSpot(center, radius, fits, angle);
    if (!p) return false;
    placements.push({ x: p.x - center.x, y: p.y - center.y });
  }
  if (flock.perched || flock.landed) beginPointerTakeoff(life, flock);
  beginDeparture(life, flock);
  for (let i = 0; i < flock.birds.length; i++) {
    const bird = flock.birds[i]!,
      p = placements[i]!;
    bird.gx = bird.tx = p.x;
    bird.gy = bird.ty = p.y;
    bird.face = bird.phase * 2 * Math.PI;
    bird.wait = 0;
  }
  flock.lx = center.x;
  flock.ly = center.y;
  flock.landing = true;
  flock.tapLanding = true;
  flock.landingBlend = 0;
  flock.landed = flock.perched = false;
  flock.perch = -1;
  flock.home = -1;
  return true;
}

/** `TileLife.prepareLanding`. */
export function prepareLanding(life: TileLife, flock: Flock, preferred?: Point): boolean {
  flock.landingAttempted = true;
  const spec = FORAGE_SPECIES[flock.species];
  if (!spec || !life.geo.roosts.length) return false;
  const terrain = life.forageTerrain;
  if (!terrain) return false;
  const habitat = (life.geo.roostHabitats[flock.roost] ?? Habitat.park) as Habitat;
  const ok = (p: Point) => {
    life.forageCheckCount++;
    return (
      forageable(flock.species, habitat, p.x, p.y, terrain, life.perMeter, life.river) &&
      (!life.forageGuard || life.forageGuard(p, p))
    );
  };
  const origin = {
    x: life.geo.roosts[flock.roost * 2]!,
    y: life.geo.roosts[flock.roost * 2 + 1]!,
  };
  const centre = forageSpot(
    flock.species,
    habitat,
    origin,
    terrain,
    life.perMeter,
    life.forageRng,
    // A tree return retains the exact saved patch. An unsafe saved anchor declines the return.
    (p) => ok(p) && (!preferred || (p.x === preferred.x && p.y === preferred.y)),
    preferred,
    life.river,
  );
  if (!centre) return false;
  const patch = spec.patch * life.perMeter;
  const pickOffset = forageOffsets(
    flock.species,
    habitat,
    centre,
    terrain,
    life.perMeter,
    life.forageRng,
    life.river,
  );
  const placements: Point[] = [];
  for (const bird of flock.birds) {
    const turn = bird.phase * 6;
    let offset = {
      x: bird.ox * Math.cos(turn) - bird.oy * Math.sin(turn),
      y: bird.ox * Math.sin(turn) + bird.oy * Math.cos(turn),
    };
    const fits = (p: Point) =>
      ok({ x: centre.x + p.x, y: centre.y + p.y }) && Math.hypot(p.x, p.y) <= patch;
    if (!fits(offset)) {
      let found = false;
      for (let attempt = 0; attempt < FORAGE.attempts; attempt++) {
        const candidate = pickOffset();
        if (!candidate) continue;
        offset = candidate;
        if (fits(offset)) {
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
    placements.push(offset);
  }
  for (let i = 0; i < flock.birds.length; i++) {
    const bird = flock.birds[i]!,
      p = placements[i]!;
    bird.gx = bird.tx = p.x;
    bird.gy = bird.ty = p.y;
    bird.face = bird.phase * 2 * Math.PI;
    bird.wait = 0;
  }
  flock.lx = centre.x;
  flock.ly = centre.y;
  flock.landing = true;
  delete flock.tapLanding;
  flock.landingBlend = 0;
  flock.landed = flock.perched = false;
  flock.perch = -1;
  return true;
}

/** Capture the visible layout before destination selection can replace ground offsets. */
export function beginDeparture(life: TileLife, flock: Flock): void {
  if (!flock.landed && !flock.landing) return;
  const approach = flock.landed ? 1 : flock.landingBlend;
  const departure = flock.departureBlend ?? 0;
  const spread = flock.landed ? 1 : 1 + (3 * flock.scatter) / PERCH.scatter;
  for (const bird of flock.birds) {
    const turn = (flock.landed ? 0 : life.time * 0.8) + bird.phase * 6;
    const cos = Math.cos(turn) * spread,
      sin = Math.sin(turn) * spread;
    const ox = bird.ox * cos - bird.oy * sin,
      oy = bird.ox * sin + bird.oy * cos;
    let x = ox + ((bird.gx ?? ox) - ox) * approach,
      y = oy + ((bird.gy ?? oy) - oy) * approach;
    if (bird.departure && departure > 0) {
      x += (bird.departure.x - x) * departure;
      y += (bird.departure.y - y) * departure;
    }
    bird.departure = { x, y };
  }
  flock.departureBlend = 1;
}

function stepGroundFlock(life: TileLife, flock: Flock, dt: number): void {
  const spec = FORAGE_SPECIES[flock.species];
  if (!spec) return;
  flock.bout -= dt;
  if (flock.bout <= 0) {
    flock.feeding = !flock.feeding;
    flock.bout = between(life.forageRng, flock.feeding ? spec.feed : spec.rest);
    if (!flock.feeding) {
      for (const bird of flock.birds)
        if (isForager(bird)) {
          bird.tx = bird.gx;
          bird.ty = bird.gy;
        }
      let nearest = -1,
        reach = FORAGE.reach * life.perMeter;
      if (spec.treeRest > 0 && life.geo.perches.length > 0 && life.forageRng() < spec.treeRest)
        for (let i = 0; i < life.geo.perches.length / 2; i++) {
          const distance = Math.hypot(
            life.geo.perches[i * 2]! - flock.x,
            life.geo.perches[i * 2 + 1]! - flock.y,
          );
          if (distance <= reach) {
            nearest = i;
            reach = distance;
          }
        }
      if (nearest >= 0) {
        beginDeparture(life, flock);
        flock.home = flock.roost;
        flock.landed = flock.perched = flock.landing = false;
        flock.perch = nearest;
        return;
      }
    }
  }
  if (!flock.feeding) return;
  const terrain = life.forageTerrain;
  if (!terrain) return;
  const habitat = (life.geo.roostHabitats[flock.roost] ?? Habitat.park) as Habitat;
  const context = life.forageContext;
  context.x = flock.x;
  context.y = flock.y;
  context.lx = flock.lx;
  context.ly = flock.ly;
  context.perMeter = life.perMeter;
  context.species = flock.species;
  context.habitat = habitat;
  context.terrain = terrain;
  for (const bird of flock.birds)
    if (isForager(bird)) stepForager(bird, spec, dt, life.forageRng, context);
  rebaseForagers(flock, flock.birds, spec.patch * life.perMeter);
}

/** A roost for a flock of `species`, weighted by how much it favors each one's habitat. */
export function pickRoost(life: TileLife, species: BirdSpecies, rng: () => number): number {
  const { habitats } = BIRD_SPECIES[species];
  const kinds = life.geo.roostHabitats;
  const weight = (i: number) =>
    // Any roost now and then, so a flock is never stuck over one.
    0.1 + habitats[HABITAT_NAMES[kinds[i] ?? Habitat.park]!];
  let total = 0;
  for (let i = 0; i < kinds.length; i++) total += weight(i);
  let pick = rng() * total;
  for (let i = 0; i < kinds.length; i++) {
    pick -= weight(i);
    if (pick < 0) return i;
  }
  return kinds.length - 1;
}

/** Whether one of the visitor's little clouds rains on a flock, or so close to it that it minds. */
function isRainedOn(life: TileLife, flock: Flock) {
  const minds = +!!flock.cover;
  const beyond = BIRD_COVER.cloud[minds]! * life.perMeter;
  return life.scenes.clouds.some(
    ({ x, y, reach, rain }) =>
      rain >= BIRD_COVER.rain[minds]! && Math.hypot(flock.x - x, flock.y - y) < reach + beyond,
  );
}

/** It makes for the nearest tree, or stays in its own; none that the pointer is over. */
function chooseCover(life: TileLife, flock: Flock, pointer?: FlockPointer) {
  const { perches } = life.geo;
  let [closest, tree] = [Infinity, flock.perched ? flock.perch : -1];
  if (tree < 0)
    for (let i = 0; i < perches.length / 2; i++) {
      const at = { x: perches[i * 2]!, y: perches[i * 2 + 1]! };
      const distance = Math.hypot(at.x - flock.x, at.y - flock.y);
      if (distance >= closest || (pointer && pointerNear(life, flock, pointer, at, true))) continue;
      [closest, tree] = [distance, i];
    }
  if (tree < 0) return;
  flock.cover = {
    x: perches[tree * 2]!,
    y: perches[tree * 2 + 1]!,
    reach: BIRD_COVER.leaves * life.perMeter,
    stage: 'soon',
    wait: BIRD_COVER.starts * ownOf(flock, 1),
    open: 1,
  };
  return tree;
}

/**
 * From the first drops on, whoever perches is in the leaves of a tree, and nothing brings it out
 * until the rain is over and it is day: then the whole flock bursts out, one bird after another.
 * Whether it sits in there, and the rest of its step is off.
 */
function stepCover(life: TileLife, flock: Flock, dt: number, sheltering: boolean, env?: LifeEnv) {
  const cover = flock.cover!;
  if (cover.stage === 'soon') {
    if (!sheltering) delete flock.cover;
    else if ((cover.wait -= dt) <= 0) {
      const { perches } = life.geo;
      for (let i = 0; i < perches.length / 2; i++)
        if (perches[i * 2] === cover.x && perches[i * 2 + 1] === cover.y) {
          beginDeparture(life, flock);
          flock.landing = flock.landed = flock.feeding = false;
          flock.home = -1;
          flock.perched &&= flock.perch === i;
          flock.perch = i;
        }
      const [least, most] = BIRD_COVER.leaving;
      cover.wait = least + (most - least) * ownOf(flock, 2);
      cover.stage = 'in';
      delete flock.bathes;
    }
    return false;
  }
  if (cover.stage === 'out') return false;
  cover.open = Math.max(0, cover.open - dt);
  if (!flock.perched) return false;
  if (!sheltering && (env?.levels?.bird ?? 1) > flock.rank && (cover.wait -= dt) <= 0)
    burstOut(life, flock);
  return true;
}

function burstOut(life: TileLife, flock: Flock) {
  beginPointerTakeoff(life, flock, BIRD_COVER.apart);
  flock.perched = false;
  flock.perch = flock.home = -1;
  flock.landingAttempted = false;
  flock.scatter = PERCH.scatter;
  flock.cover!.stage = 'out';
  flock.bathes = 'soon';
  const [least, most] = BIRD_COVER.round;
  flock.stay = least + (most - least) * ownOf(flock, 4);
  toNearestRoost(life, flock);
  const { roosts } = life.geo;
  if (roosts.length)
    flock.angle = Math.atan2(
      flock.y - roosts[flock.roost * 2 + 1]!,
      flock.x - roosts[flock.roost * 2]!,
    );
}

/** `TileLife.stepFlocks`. */
export function stepFlocks(
  life: TileLife,
  dt: number,
  gustAt?: (x: number, y: number) => number,
  near?: (x: number, y: number) => boolean,
  env?: LifeEnv,
  observing = false,
) {
  const { roosts, perches } = life.geo;
  life.river = env?.river ?? 0;
  const count = roosts.length / 2;
  const rains = env?.rainfall ?? env?.rain ?? 0;
  const [hard, over] = BIRD_COVER.rain;
  // The wind, scaled by its strength, in tile axes.
  const wind = env?.wind;
  const wx = wind ? wind.dir[0] * wind.strength : 0;
  const wy = wind ? wind.dir[1] * wind.strength : 0;
  const folklore =
    env?.folkloreDisturber &&
    lngLatToTile(life.tile, env.folkloreDisturber.lng, env.folkloreDisturber.lat);
  const mouse = life.tilePointer;
  const front =
    env?.gust?.roll === undefined ? undefined : metricGust(env.gust, life.tile, life.perMeter);
  life.birdFlightStep.dt = dt;
  let feed = life.tapFeed;
  if (feed && (env?.emojiTime?.clock ?? env?.clock ?? life.time) >= feed.until)
    life.tapFeed = feed = undefined;
  if (feed?.inhibited && env?.tapPointer && env.tapPointer.revision > feed.revision) {
    const reach =
      Math.max(
        ...life.flocks
          .filter((f) => !!FORAGE_SPECIES[f.species])
          .map((f) => BIRD_SPECIES[f.species].wary + life.flockExtent(f) / life.perMeter),
        BIRD_POINTER.cells * feed.cellMeters,
      ) * life.perMeter;
    if (env.tapPointer.left || (mouse && Math.hypot(mouse.x - feed.x, mouse.y - feed.y) > reach))
      feed.inhibited = false;
  }
  for (const flock of life.flocks) {
    const pointer = flock.fright ?? mouse;
    if (pointer) {
      life.pointerInside ??= new WeakSet();
      pointer.radius = undefined;
    }
    if (near && !near(flock.x, flock.y) && !flyingBirdNear(flock, near)) continue;
    if (life.ownership && !life.ownership(flock)) continue;
    if (flock.fright && (flock.fright.left -= dt) <= 0) delete flock.fright;
    const spec = BIRD_SPECIES[flock.species];
    const sheltering =
      rains >= (flock.cover ? over : hard) ||
      (life.scenes.clouds.length > 0 && isRainedOn(life, flock));
    const hides = sheltering && spec.perch > 0 && perches.length > 0;
    if (hides && !flock.cover && !flock.takeoff && flock.scatter === 0)
      chooseCover(life, flock, pointer);
    if (flock.cover && stepCover(life, flock, dt, sheltering, env)) {
      if (flock.flightBounds) stepBirdFlights(life, flock);
      continue;
    }
    if (
      feed &&
      !flock.cover &&
      !feed.inhibited &&
      FORAGE_SPECIES[flock.species] &&
      !flock.landing &&
      !flock.landed &&
      !flock.takeoff &&
      flock.scatter <= 0 &&
      !flock.birds.some((b) => !!b.flight) &&
      Math.hypot(flock.x - feed.x, flock.y - feed.y) <= FORAGE.reach * life.perMeter &&
      (!pointer || !pointerNear(life, flock, pointer, feed, true))
    )
      life.prepareFeedLanding(flock, feed);
    if (flock.takeoff) {
      flock.takeoff.age += dt;
      if (flock.takeoff.age >= flock.takeoff.seconds) {
        delete flock.takeoff;
        for (const bird of flock.birds) delete bird.takeoff;
        if (flock.cover?.stage === 'out') {
          delete flock.cover;
          if (observing && ownOf(flock, 5) < BIRD_COVER.sings) sing(life, flock, env);
        }
      }
    }
    if (flock.departureBlend)
      flock.departureBlend = Math.max(0, flock.departureBlend - dt / FORAGE.settleSeconds);
    const speed = spec.speed * life.perMeter;
    const sitting = flock.perched || flock.landed;
    if (pointer && !sitting && !flock.takeoff) beginBirdFlights(life, flock, pointer, observing);
    flock.scatter = Math.max(0, flock.scatter - dt);
    // Sitting out the rain, a flock doesn't count down its stay.
    const committed =
      flock.landing ||
      (flock.perch >= 0 && !flock.perched && (flock.home >= 0 || flock.cover?.stage === 'in'));
    if (!(sheltering && sitting) && !committed) flock.stay -= dt;
    if (sitting) {
      // On the ground they mind only the visitor's gust.
      const gust = flock.perched
        ? (gustAt?.(flock.x, flock.y) ?? 0)
        : gustStrength(front, flock.x, flock.y);
      const pointerFlush = pointer ? pointerNear(life, flock, pointer) : false;
      if (pointerFlush) recordStartle(life, flock, observing);
      const flushed =
        gust >= PERCH.flush || life.disturbed(flock, env?.levels, folklore) || pointerFlush;
      if (flushed || (!sheltering && flock.stay <= 0)) {
        if (!flushed && flock.perched && flock.home >= 0) {
          flock.roost = flock.home;
          if (
            life.forageRng() < FORAGE.returnChance &&
            life.prepareLanding(flock, { x: flock.lx, y: flock.ly })
          ) {
            flock.home = -1;
            if (flock.flightBounds) stepBirdFlights(life, flock, pointer);
            continue;
          }
        }
        if (pointerFlush) beginPointerTakeoff(life, flock);
        beginDeparture(life, flock);
        flock.perched = false;
        flock.landed = false;
        if (flushed) flock.scatter = PERCH.scatter;
        life.pickDestination(flock, { prepare: !flushed });
        // Flushed, it keeps clear a while (circling a roost, or hovering where it is if the
        // tile has none) before settling again.
        if (flushed) {
          flock.perch = -1;
          flock.landing = false;
          flock.landingAttempted = false;
        }
      } else if (flock.landed && !sheltering) {
        stepGroundFlock(life, flock, dt);
      }
      if (flock.flightBounds) stepBirdFlights(life, flock, pointer);
      continue;
    }
    if (
      !committed &&
      flock.stay <= 0 &&
      (count > 1 || perches.length > 0 || (spec.ground > 0 && count > 0))
    ) {
      life.pickDestination(flock);
    }
    // Rain, and no tree to hide in: those that land seek a safe ground patch.
    if (sheltering && !hides && flock.scatter === 0 && flock.perch < 0 && !flock.landing) {
      if (spec.ground > 0 && count > 0 && !flock.landingAttempted) life.prepareLanding(flock);
    }
    if (flock.landing)
      flock.landingBlend = Math.min(1, flock.landingBlend + dt / FORAGE.settleSeconds);
    // Flying to a tree or prepared ground patch: straight there, nudged downwind, then settle.
    let to =
      flock.perch >= 0
        ? { x: perches[flock.perch * 2]!, y: perches[flock.perch * 2 + 1]! }
        : flock.landing && (count > 0 || flock.tapLanding)
          ? { x: flock.lx, y: flock.ly }
          : undefined;
    if (pointer && to && pointerNear(life, flock, pointer, to, true)) {
      recordStartle(life, flock, observing);
      pointer.radius = undefined;
      beginDeparture(life, flock);
      flock.scatter = PERCH.scatter;
      life.pickDestination(flock, { prepare: false });
      delete flock.cover;
      flock.perch = -1;
      flock.landing = false;
      flock.landingAttempted = false;
      to = undefined;
    }
    if (to) {
      const dx = to.x - flock.x;
      const dy = to.y - flock.y;
      const distance = Math.hypot(dx, dy);
      const step = speed * 1.4 * dt;
      const detour =
        pointer && distance > step
          ? pointerDetour(life, flock, pointer, step, dx / distance, dy / distance)
          : undefined;
      if (detour) {
        flock.x += detour.x * step;
        flock.y += detour.y * step;
        [flock.hx, flock.hy] = [detour.x, detour.y];
      } else if (distance <= step) {
        if (pointer) pointer.radius = undefined;
        flock.x = to.x;
        flock.y = to.y;
        if (flock.perch >= 0) {
          flock.perched = true;
          if (flock.home >= 0)
            flock.stay = between(life.forageRng, FORAGE_SPECIES[flock.species]!.rest);
        } else if (flock.landingBlend === 1) {
          flock.landed = true;
          flock.landing = false;
          const forage = FORAGE_SPECIES[flock.species]!;
          flock.stay = between(life.forageRng, FORAGE.visit);
          flock.feeding = true;
          flock.bout = between(life.forageRng, forage.feed);
          for (const bird of flock.birds)
            if (isForager(bird)) {
              bird.tx = bird.gx;
              bird.ty = bird.gy;
              bird.face = life.forageRng() * 2 * Math.PI;
              bird.wait = between(life.forageRng, forage.peck);
            }
        }
      } else {
        // Less as it comes in, so it still arrives.
        const nudge = speed * 0.2 * dt * Math.min(1, distance / (20 * life.perMeter));
        flock.x += (dx / distance) * step + wx * nudge;
        flock.y += (dy / distance) * step + wy * nudge;
      }
      if (distance > 0 && !detour) [flock.hx, flock.hy] = [dx / distance, dy / distance];
      if (pointer) avoidPointer(life, flock, pointer, dt, speed, observing);
      if (flock.flightBounds) stepBirdFlights(life, flock, pointer);
      continue;
    }
    if (count === 0) {
      if (pointer) avoidPointer(life, flock, pointer, dt, speed, observing);
      if (flock.flightBounds) stepBirdFlights(life, flock, pointer);
      continue;
    }
    // Circle the roost, its circle pushed downwind; the flock's center chases the point on the
    // circle a little faster than it moves, so it catches up after moving on to another roost.
    const drift = BIRD_WEATHER.drift * life.perMeter;
    // Round either way, at a pace and width that drift, each flock in its own time (bats have
    // their own flit below).
    const way = flock.rank < 0.5 ? 1 : -1;
    const loose = spec.nocturnal ? 0 : 1;
    const sway = life.time * BIRD_SWAY.rate + flock.rank * 40;
    const along = way * (-Math.sin(flock.angle) * wx + Math.cos(flock.angle) * wy);
    flock.angle +=
      ((way * speed) / flock.radius) *
      dt *
      (1 + BIRD_WEATHER.push * Math.max(0, along) + loose * BIRD_SWAY.pace * Math.sin(sway * 1.7));
    let radius =
      flock.radius *
      (1 + loose * BIRD_SWAY.width * (Math.sin(sway) + Math.sin(sway * 2.3 + 1)) * 0.5);
    let jx = 0;
    let jy = 0;
    if (spec.nocturnal) {
      // Bats flit: the circle breathes, and they jink side to side.
      radius *= 1 + 0.3 * Math.sin(life.time * 2.3 + flock.rank * 17);
      jx = Math.sin(life.time * 7 + flock.rank * 31) * 2 * life.perMeter;
      jy = Math.cos(life.time * 5 + flock.rank * 23) * 2 * life.perMeter;
    }
    const tx = roosts[flock.roost * 2]! + wx * drift + Math.cos(flock.angle) * radius + jx;
    const ty = roosts[flock.roost * 2 + 1]! + wy * drift + Math.sin(flock.angle) * radius + jy;
    const dx = tx - flock.x;
    const dy = ty - flock.y;
    const distance = Math.hypot(dx, dy);
    // Not off yet while some are still in the leaves.
    const off = flock.cover?.stage === 'out' && flock.takeoff ? flock.takeoff.age / flock.takeoff.seconds : 1; // prettier-ignore
    const reach = Math.min(distance, speed * 1.4 * dt * Math.min(1, off));
    if (distance > 0) {
      flock.x += (dx / distance) * reach;
      flock.y += (dy / distance) * reach;
      [flock.hx, flock.hy] = [dx / distance, dy / distance];
    }
    if (pointer) avoidPointer(life, flock, pointer, dt, speed, observing);
    if (flock.flightBounds) stepBirdFlights(life, flock, pointer);
  }
}

/** Nearby airborne birds retain their velocity and respond individually, without RNG draws. */
export function beginBirdFlights(
  life: TileLife,
  flock: Flock,
  pointer: FlockPointer,
  observing: boolean,
) {
  const spec = BIRD_SPECIES[flock.species];
  const speed = spec.speed * life.perMeter * 1.4;
  const reach = Math.max(spec.wary, BIRD_POINTER.cells * pointer.cellMeters) * life.perMeter;
  const margin = birdFlightMargin(speed, BIRD_FLIGHT);
  const bound = flockBound(life, flock);
  const bounds = flock.flightBounds;
  if (
    (flock.x - pointer.x) ** 2 + (flock.y - pointer.y) ** 2 > (reach + margin + bound) ** 2 &&
    (!bounds ||
      pointer.x < bounds.minX - reach - margin ||
      pointer.x > bounds.maxX + reach + margin ||
      pointer.y < bounds.minY - reach - margin ||
      pointer.y > bounds.maxY + reach + margin)
  )
    return;
  const spread = birdSpread(flock);
  const wobble = life.time * 0.8;
  for (let i = 0; i < flock.birds.length; i++) {
    const bird = flock.birds[i]!;
    if (bird.flight) continue;
    birdOffset(flock, bird, birdTurn(flock, bird, wobble), spread, life.birdOffset);
    const x = flock.x + life.birdOffset.x;
    const y = flock.y + life.birdOffset.y;
    const distance2 = (x - pointer.x) ** 2 + (y - pointer.y) ** 2;
    if (distance2 >= (reach + margin) ** 2) continue;
    bird.flight = {
      x,
      y,
      hx: flock.hx,
      hy: flock.hy,
      speed,
      phase: (bird.phase + i * 0.61803398875) % 1,
    };
    flock.flightBounds ??= { minX: x, minY: y, maxX: x, maxY: y };
    if (distance2 < reach * reach) recordStartle(life, flock, observing);
  }
}

/** Follow independent escape curves, then rejoin the moving formation when the route is clear. */
function stepBirdFlights(life: TileLife, flock: Flock, pointer?: FlockPointer) {
  const step = life.birdFlightStep;
  const spec = BIRD_SPECIES[flock.species];
  step.speed = spec.speed * life.perMeter * 1.4;
  step.resting = flock.perched || flock.landed;
  if (pointer) {
    step.pointer = life.birdFlightPointer;
    step.pointer.x = pointer.x;
    step.pointer.y = pointer.y;
    step.pointer.reach =
      Math.max(spec.wary, BIRD_POINTER.cells * pointer.cellMeters) * life.perMeter;
  } else step.pointer = undefined;
  const bounds = flock.flightBounds!;
  bounds.minX = bounds.minY = Infinity;
  bounds.maxX = bounds.maxY = -Infinity;
  const spread = birdSpread(flock);
  const wobble = life.time * 0.8;
  for (const bird of flock.birds) {
    if (!bird.flight) continue;
    birdFormationOffset(flock, bird, birdTurn(flock, bird, wobble), spread, life.birdOffset);
    step.targetX = flock.x + life.birdOffset.x;
    step.targetY = flock.y + life.birdOffset.y;
    if (stepBirdFlight(bird.flight, step, BIRD_FLIGHT)) {
      delete bird.flight;
      continue;
    }
    bounds.minX = Math.min(bounds.minX, bird.flight.x);
    bounds.minY = Math.min(bounds.minY, bird.flight.y);
    bounds.maxX = Math.max(bounds.maxX, bird.flight.x);
    bounds.maxY = Math.max(bounds.maxY, bird.flight.y);
  }
  if (bounds.minX === Infinity) delete flock.flightBounds;
}

/** One of a flock that is out again sings, next to those that show how scared they are. */
function sing(life: TileLife, flock: Flock, env?: LifeEnv) {
  life.birdEmojiOwners.add(flock);
  life.requestEmoji(flock, 'bird', 'music', env?.emojiTime?.clock ?? env?.clock ?? life.time);
}

/** Preserve each bird's position through a staggered, smoothly accelerated mouse flush. */
export function beginPointerTakeoff(
  life: TileLife,
  flock: Flock,
  stagger: number = BIRD_TAKEOFF.stagger,
) {
  const spread = birdSpread(flock);
  const wobble = life.time * 0.8;
  let seconds = 0;
  let extent = 0;
  for (let i = 0; i < flock.birds.length; i++) {
    const bird = flock.birds[i]!;
    if (bird.flight) continue;
    const turn = birdTurn(flock, bird, wobble);
    birdOffset(flock, bird, turn, spread, life.birdOffset);
    // Existing phase plus slot identity separates even coincident birds without RNG draws.
    const reaction = (bird.phase + i * 0.61803398875) % 1;
    const delay = reaction * stagger;
    const duration =
      BIRD_TAKEOFF.seconds[0] +
      (BIRD_TAKEOFF.seconds[1] - BIRD_TAKEOFF.seconds[0]) * ((reaction * 1.7) % 1);
    bird.takeoff = {
      x: flock.x + life.birdOffset.x,
      y: flock.y + life.birdOffset.y,
      delay,
      seconds: duration,
      face: isForager(bird) && flock.landed ? bird.face : bird.phase * 2 * Math.PI,
    };
    extent = Math.max(extent, Math.hypot(life.birdOffset.x, life.birdOffset.y));
    seconds = Math.max(seconds, delay + duration);
  }
  flock.takeoff = { x: flock.x, y: flock.y, age: 0, seconds, extent };
}

/** Conservative formation envelope, including resting birds still waiting to take off. */
function flockBound(life: TileLife, flock: Flock) {
  const spec = BIRD_SPECIES[flock.species];
  let bound =
    Math.max(4 * spec.spread[1], 2 * (FORAGE_SPECIES[flock.species]?.patch ?? 0), PERCH.spread) *
    life.perMeter;
  if (flock.takeoff)
    bound = Math.max(
      bound,
      Math.hypot(flock.x - flock.takeoff.x, flock.y - flock.takeoff.y) + flock.takeoff.extent,
    );
  return bound;
}

function pointerRadius(
  life: TileLife,
  flock: Flock,
  pointer: FlockPointer,
  target?: Point,
  destination = false,
) {
  const spec = BIRD_SPECIES[flock.species];
  const reach = Math.max(spec.wary, BIRD_POINTER.cells * pointer.cellMeters) * life.perMeter;
  const margin =
    flock.flightBounds && (!target || destination)
      ? birdFlightMargin(spec.speed * life.perMeter * 1.4, BIRD_FLIGHT)
      : 0;
  const bound = flockBound(life, flock);
  const distance2 = (flock.x - pointer.x) ** 2 + (flock.y - pointer.y) ** 2;
  if (
    distance2 > (reach + margin + bound) ** 2 &&
    (!target ||
      (target.x - pointer.x) ** 2 + (target.y - pointer.y) ** 2 > (reach + margin + bound) ** 2)
  )
    return 0;
  // The navigation anchor stays clear, while each independent bird steers around the mouse.
  return (
    (pointer.radius ??= reach + life.flockExtent(flock, flock.flightBounds !== undefined)) + margin
  );
}

function pointerNear(
  life: TileLife,
  flock: Flock,
  pointer: FlockPointer,
  target?: Point,
  destination = false,
) {
  const radius = pointerRadius(life, flock, pointer, target, destination);
  const at = target ?? flock;
  return radius > 0 && (at.x - pointer.x) ** 2 + (at.y - pointer.y) ** 2 < radius ** 2;
}

export function recordStartle(life: TileLife, flock: Flock, observing: boolean) {
  if (observing && !life.startled.includes(flock)) life.startled.push(flock);
}

function avoidPointer(
  life: TileLife,
  flock: Flock,
  pointer: FlockPointer,
  dt: number,
  speed: number,
  observing: boolean,
) {
  const radius = pointerRadius(life, flock, pointer);
  const dx = flock.x - pointer.x;
  const dy = flock.y - pointer.y;
  const distance2 = dx * dx + dy * dy;
  if (radius <= 0 || distance2 >= radius * radius) {
    life.pointerInside!.delete(flock);
    return;
  }
  if (!life.pointerInside!.has(flock)) recordStartle(life, flock, observing);
  life.pointerInside!.add(flock);
  const distance = Math.sqrt(distance2);
  const hx = distance > 1e-8 ? dx / distance : flock.hx;
  const hy = distance > 1e-8 ? dy / distance : flock.hy;
  const move = Math.min(radius - distance, BIRD_POINTER.flee * speed * 1.4 * dt);
  flock.x += hx * move;
  flock.y += hy * move;
  [flock.hx, flock.hy] = [hx, hy];
}

/** A blocked target leg spends its normal flight step tangentially instead of stalling. */
function pointerDetour(
  life: TileLife,
  flock: Flock,
  pointer: FlockPointer,
  step: number,
  hx: number,
  hy: number,
): Point | undefined {
  const radius = pointerRadius(life, flock, pointer);
  if (radius === 0) return;
  const dx = flock.x - pointer.x;
  const dy = flock.y - pointer.y;
  const distance2 = dx * dx + dy * dy;
  if (distance2 < radius * radius) {
    // Independent flyers need room to bank, even before the navigation anchor clears that margin.
    const physical = pointerRadius(life, flock, pointer, flock);
    if (!flock.flightBounds || distance2 < physical * physical || dx * hx + dy * hy >= 0) return;
  } else if ((dx + hx * step) ** 2 + (dy + hy * step) ** 2 >= radius * radius) return;
  const distance = Math.sqrt(distance2);
  const cross = dx * hy - dy * hx;
  const side = Math.abs(cross) > 1e-8 ? Math.sign(cross) : flock.rank < 0.5 ? 1 : -1;
  life.flockDetour.x = (-dy / distance) * side;
  life.flockDetour.y = (dx / distance) * side;
  return life.flockDetour;
}
