/** Processions and parades: starting, playing and stopping them. */
import { MAX_TILE_AGENTS } from '../config';
import { ProcessionScene } from '../procession-scene';
import { GroundProcessionScene } from '../procession-street';
import type { TileLife } from '../tile/tile-life';
import { reconcileEventTraffic } from './ground';
import type { LifeWorld } from './life-world';
import type { ProcessionRun } from './shapes';

export function finishPlayback(world: LifeWorld) {
  const scene = world.played && world.scenes.get(world.played.id);
  if (world.played?.id !== world.live?.id && scene instanceof GroundProcessionScene) scene.reset();
  world.played = undefined;
  releaseEventActors(world, false);
  const saved = world.suspendedLiveOwners;
  if (
    saved &&
    world.live &&
    saved.id === world.live.id &&
    saved.occurrence === world.live.occurrence
  ) {
    if (saved.adoption) saved.adoption.scene.restoreAdoption(saved.adoption.state);
    for (const [id, owner] of saved.owners) world.eventOwners.set(id, owner);
  }
  world.suspendedLiveOwners = undefined;
  reconcileEventTraffic(world);
}

export function eventScope(world: LifeWorld, run: ProcessionRun) {
  return run.live ? `live/${world.live?.occurrence ?? run.id}` : `play/${world.played?.start}`;
}

export function handover(world: LifeWorld, id: string) {
  const previous = world.procession();
  const next = world.scenes.get(id);
  if (
    next instanceof GroundProcessionScene &&
    next.route.kind === 'mass' &&
    previous &&
    next.route.follows === previous.id
  ) {
    const old = world.scenes.get(previous.id);
    const scope = eventScope(world, previous);
    next.adopt(
      old instanceof ProcessionScene
        ? old.arrivalCrowd(previous.progress, world.clock, scope, world.inspection)
        : world.eventAgents,
    );
    if (old instanceof ProcessionScene)
      for (const [id, owner] of old.arrivalOwners(scope)) world.eventOwners.set(id, owner);
    return true;
  } else if (next instanceof GroundProcessionScene) next.reset();
  return false;
}

export function trimSeasonalStalls(world: LifeWorld, life: TileLife) {
  const before = life.seasonalStalls.length;
  life.clearSeasonalStalls(Math.max(0, MAX_TILE_AGENTS - life.population));
  if (life.eventPopulation && life.seasonalStalls.length < before)
    world.eventTrimmedStalls.add(life);
}

export function releaseEventActors(world: LifeWorld, reset = true, retainOwners = false) {
  world.eventAgents = [];
  world.eventReservations = undefined;
  if (!retainOwners) world.eventOwners.clear();
  for (const life of world.tiles.values()) life.eventPopulation = 0;
  // Re-admit trimmed sites once capacity returns, even when season and quota agree
  // with the inputs saved before the event. Keep the shared budget during playback.
  for (const life of world.eventTrimmedStalls) world.stallInputs.delete(life);
  if (world.eventTrimmedStalls.size) world.seasonsDirty = true;
  world.eventTrimmedStalls.clear();
  if (reset)
    for (const scene of world.scenes.values())
      if (scene instanceof GroundProcessionScene) scene.reset();
}
