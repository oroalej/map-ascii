/** Who is held, lifted up or set down by the visitor. */
import { lngLatToTile } from '../../raster/tile-space';
import { MAX_TILE_AGENTS } from '../config';
import { inTile } from '../geometry';
import type { LifeHold } from '../hold';
import {
  type Lifted,
  LIFTING,
  onTracks,
  overWater,
  type Place,
  placesNear,
  standAt,
} from '../lifting';
import { segmentBody } from '../occupancy';
import { isPet, PETTING } from '../petting';
import { isBed, isFlooded } from '../river-level';
import type { LifeWorld } from './life-world';
import type { WorldGroundGuard } from './shapes';
import { tapOwner } from './taps';
import { canIdle } from './tiles';

/** Takes up, goes on with or ends what the visitor holds, and says how that stands. */
export function resolveHold(world: LifeWorld, hold: LifeHold | undefined) {
  if (hold?.id !== world.holdReceipt?.id) {
    // Whatever isn't sent any more was let go, even if nobody said so.
    if (world.petting.pet) stopPetting(world);
    for (const lifted of world.lifted) letGo(world, lifted, 'back');
    world.holdReceipt = hold && { id: hold.id, state: takeUp(world, hold) ? 'held' : 'refused' };
  }
  if (hold && world.holdReceipt?.state === 'held') goOn(world, hold);
}

function takeUp(world: LifeWorld, { id, act, who, pointer }: LifeHold) {
  const owner = world.inspection?.ownerOf(who);
  if (!owner) return false;
  if (act === 'lift') return world.lift(id, owner);
  const found = tapOwner(world, owner);
  if (!found || !isPet(found.mover)) return false;
  const { life, mover } = found;
  life.calm(mover);
  world.called.forget(mover);
  world.petting.begin(mover, pointer === 'mouse', world.emojiClock);
  world.still.set(mover, Infinity);
  return true;
}

function goOn(world: LifeWorld, { id, at, done }: LifeHold) {
  const { pet } = world.petting;
  if (!pet) {
    if (done)
      for (const lifted of world.lifted) if (lifted.id === id) letGo(world, lifted, done, at);
    return;
  }
  const life = tapOwner(world, pet)?.life;
  if (!life || done) {
    stopPetting(world);
    world.holdReceipt = { id, state: 'over' };
  } else if (world.petting.heart(world.emojiClock))
    life.pokeEmoji(pet, pet.kind, 'love', world.emojiClock);
}

function stopPetting(world: LifeWorld) {
  world.still.set(world.petting.pet!, world.emojiClock + PETTING.after);
  world.petting.end(world.called, world.emojiClock);
}

/** Whoever kept still for long enough goes on. */
export function rouse(world: LifeWorld) {
  for (const [m, until] of world.still) {
    if (until > world.emojiClock) continue;
    world.still.delete(m);
    m.pause = 0;
    if (!isPet(m)) continue;
    m.lying = false;
    tapOwner(world, m)?.life.wake(m, world.clock);
  }
  world.petting.tick(world.emojiClock);
}

function letGo(world: LifeWorld, lifted: Lifted, done: 'down' | 'back', at = lifted.from.at) {
  const back = done === 'back';
  const spot = back ? lifted.from : { ...lifted.from, at };
  lifted.drop ??= { ...spot, back, since: world.emojiClock, next: 0 };
}

/** Sets whoever was let go down on the best place that is free, a few tries in each step. */
export function setDown(world: LifeWorld, guard: WorldGroundGuard) {
  let tries: number = LIFTING.tries;
  for (const lifted of world.lifted) {
    const { drop, id } = lifted;
    if (!drop) continue;
    drop.places ??= placesNear(world.tiles.values(), lifted.mover, drop);
    let place: Place | undefined;
    while (!place && tries-- > 0 && drop.next < drop.places.length) {
      const next = drop.places[drop.next++]!;
      if (standsAt(world, lifted, next, guard)) place = next;
    }
    if (!place) {
      if (drop.next < drop.places.length) continue;
      if (drop.places.length && world.emojiClock - drop.since < LIFTING.patience) {
        drop.next = 0;
        drop.places = undefined;
        continue;
      }
      if (!drop.back) {
        lifted.drop = undefined;
        letGo(world, lifted, 'back');
        continue;
      }
      // No room even there: they turn up again out of sight, like anyone new.
      lifted.life.pending.push({ mover: lifted.mover, at: lifted.life.elapsed });
    }
    world.lifted.delete(lifted);
    if (world.holdReceipt?.id === id)
      world.holdReceipt = { id, state: 'over', landed: world.landing(drop, place) };
  }
}

export function inWater(world: LifeWorld, at: readonly [number, number]) {
  // A bar or high water at a tile's edge may be the next one's, whose bank it is.
  for (const { tile, geo } of world.tiles.values()) {
    const { x, y } = lngLatToTile(tile, ...at);
    if (isBed(geo.banks, x, y, world.river)) return false;
    if (isFlooded(geo.banks, x, y, world.river)) return true;
  }
  for (const life of world.tiles.values()) {
    const p = lngLatToTile(life.tile, ...at);
    if (!inTile(p) || !world.owns(life, p)) continue;
    const o = world.groundTerrain!.origins.get(life)!;
    const { perMeter } = life;
    const body = segmentBody(p, p);
    body.x = o.x + (p.x / perMeter) * o.scale;
    body.y = o.y + (p.y / perMeter) * o.scale;
    return world.groundTerrain!.water.hits([body]) || overWater(life, p, p);
  }
  return false;
}

/** Whether there is room for them at a place, and if so they stand there, dazed. */
function standsAt(
  world: LifeWorld,
  { mover, pace, drop }: Lifted,
  place: Place,
  guard: WorldGroundGuard,
) {
  const { life, open } = place;
  const trial = standAt(mover, place, drop!);
  if (!trial || !inTile(trial) || !world.owns(life, trial)) return false;
  if (life.population >= MAX_TILE_AGENTS) return false;
  if (mover.kind === 'vehicle' && !life.junctionIndex.canSpawnVehicle(trial)) return false;
  if (mover.kind === 'person' && !canIdle(world, life, trial)) return false;
  if (onTracks(life, trial)) return false;
  if (open && !life.scenes.canCross(trial, place)) return false;
  // Drawn larger than life where cells are wide, they only need the room they really take up.
  if (!guard(life, trial, trial, undefined, false, mover)) return false;
  Object.assign(mover, trial, { speed: pace * life.perMeter, pause: LIFTING.dizzy });
  life.movers.push(mover);
  if (open) life.scenes.setDown(mover, place);
  guard.remove(mover);
  guard(life, mover, mover);
  world.still.set(mover, world.emojiClock + LIFTING.dizzy);
  const subject = mover.kind === 'person' ? 'person' : 'driver';
  life.pokeEmoji(mover, subject, 'dizzy', world.emojiClock);
  return true;
}
