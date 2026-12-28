import { EMPTY_PUFFS } from './agent-frame';
import { LifeWorld } from './simulate';
import { configureLifeWorld, runLifeFrame } from './worker-api';
import { simulationSeasons } from './seasonal-simulation';
import { EMPTY_FOLKLORE, runtimeFolklore } from './folklore-config';
import { makeCellGuard } from './cell-guard';
import { spawnMargin } from './config';
import { LifePreparation } from './preparation';
import { isEmergencyCraft } from './emergency';
import type { FrameProfiler } from '../profile';
import { restoreAreas } from './areas';
import type { LifeStages } from './stages';
import {
  allocateLifeGeneration,
  retainOrdinary,
  type FrameView,
  type LifeHost,
  type LifeHostOptions,
} from './host';
import type { ProcessionRoute } from '@atlas/shared';

export function createConfiguredInlineHost(
  options: LifeHostOptions,
  processions: readonly ProcessionRoute[],
  profiler?: FrameProfiler,
): LifeHost {
  const world = new LifeWorld(
    options.traffic,
    profiler,
    options.moments,
    options.itemInspection,
    options.emojiObserver,
  );
  world.enableTaps();
  const config = {
    processions,
    seasons: simulationSeasons(options.cityLife?.seasons),
    shopSchedule: options.cityLife?.schedules?.shops,
    routes: options.cityLife?.routes,
    stallRows: options.cityLife?.stalls,
    flyways: options.cityLife?.flyways,
    parking: options.cityLife?.parking,
    farmland: options.farmland,
    peddlers: options.cityLife?.peddlers,
    works: options.cityLife?.works,
    waving: options.cityLife?.waving,
    crowds: options.cityLife?.crowds,
    rides: options.cityLife?.rides,
    signalRest: options.cityLife?.signals?.rest?.hours,
    folklore: runtimeFolklore(options.cityLife),
    emergencyConfig: options.cityLife?.emergency,
    emergency: options.emergency,
    staged: options.staged,
  };
  const stages = configureLifeWorld(world, config);
  const host = createInlineHost(world, profiler, undefined, stages);
  return {
    ...host,
    setEmergency(data) {
      // Its stage may be still to come.
      config.emergency = data;
      host.setEmergency(data);
    },
  };
}

export function createInlineHost(
  world: LifeWorld,
  profiler?: FrameProfiler,
  preparationClock?: () => number,
  stages?: LifeStages,
): LifeHost {
  let view: FrameView | undefined;
  const preparation = new LifePreparation(world, profiler, preparationClock);
  let disposed = false;
  let acceptedPost: number | undefined;
  let tookMs = 0;
  let generation = allocateLifeGeneration();
  let liveIdentity: { id?: string; occurrence?: string } = {};
  return {
    invalidateFrame() {
      if (view)
        view = {
          ...view,
          agents: [],
          folklore: EMPTY_FOLKLORE,
          tapReceipts: undefined,
          hold: undefined,
          repair: undefined,
          fires: undefined,
          orders: undefined,
          tapFrame: undefined,
          throngRun: undefined,
        };
      acceptedPost = undefined;
    },
    invalidateFolklore() {
      if (view) view = { ...view, folklore: EMPTY_FOLKLORE };
    },
    sync: (tiles, focus, context) => {
      if (disposed) return;
      for (const { life } of tiles) restoreAreas(life);
      preparation.sync(tiles, focus, context);
      if (!tiles.length) view = undefined;
    },
    clearTiles() {
      generation = allocateLifeGeneration();
      world.clearTiles();
      preparation.clear();
      view = undefined;
      acceptedPost = undefined;
    },
    request(input) {
      if (disposed) return false;
      const asked = performance.now();
      acceptedPost = profiler?.time();
      preparation.camera(
        input.step.bounds,
        spawnMargin(input.step.cellMeters ?? 0, input.gust.cssCell.h / input.gust.cssCell.w),
      );
      preparation.commit();
      stages?.step(input.step.dt, preparation.idle);
      const result = runLifeFrame(
        world,
        {
          ...input,
          step: {
            ...input.step,
            ...(input.step.taps && {
              taps: input.step.taps.filter((tap) => tap.generation === generation),
            }),
          },
        },
        profiler,
      );
      const terrain = world.cellTerrain();
      view = {
        ...result,
        asphalt: world.crewAsphalt,
        generation,
        at: input.at,
        throngRun: result.procession,
        cellGuard: (toCell, terrainOnly) =>
          terrain &&
          makeCellGuard(
            terrain.ref,
            { roads: terrain.roads, forbidden: terrain.forbidden },
            terrain.trees,
            toCell,
            terrain.events,
            terrain.blocked,
            terrain.hardBlocked,
            terrainOnly,
          ),
      };
      preparation.schedule();
      tookMs = performance.now() - asked;
      return true;
    },
    tookMs: () => tookMs,
    latest: () => {
      if (acceptedPost !== undefined)
        profiler!.gauge('acceptedFrameAge', profiler!.time() - acceptedPost);
      return {
        folklore: EMPTY_FOLKLORE,
        agents: [],
        puffs: EMPTY_PUFFS,
        signalClock: world.signalClock,
        cellGuard: () => undefined,
        ...view,
        procession: world.procession(),
      };
    },
    setProcessions(routes) {
      if (disposed) return;
      world.setProcessions(routes);
      view = retainOrdinary(view);
      acceptedPost = undefined;
    },
    setAreas(areas) {
      if (!disposed) world.rides?.setAreas(areas);
    },
    setFarmland(farmland) {
      if (!disposed) world.setFarmland(farmland);
    },
    setGrounds(grounds) {
      if (!disposed) world.setGrounds(grounds);
    },
    setStreets(...streets) {
      if (!disposed) world.setStreets(...streets);
    },
    setEmergency(data) {
      if (disposed) return;
      world.setEmergency(data);
      if (view)
        view = {
          ...view,
          agents: view.agents.filter((agent) => !isEmergencyCraft(agent.vehicle)),
          puffs: EMPTY_PUFFS,
          tapFrame: undefined,
        };
      acceptedPost = undefined;
    },
    setLive: (id, progress, occurrence) => {
      const previous = world.procession();
      const occurrenceChanged = liveIdentity.id !== id || liveIdentity.occurrence !== occurrence;
      liveIdentity = { id, occurrence };
      world.setLive(id, progress, occurrence);
      const next = world.procession();
      if (
        previous?.id !== next?.id ||
        previous?.live !== next?.live ||
        (next?.live && occurrenceChanged)
      ) {
        view = retainOrdinary(view, world.processionRoute(next?.id));
        acceptedPost = undefined;
      }
    },
    play: (id, timing) => {
      if (!world.play(id, timing)) return false;
      view = retainOrdinary(view, world.processionRoute(id));
      return true;
    },
    stop: () => {
      world.stop();
      view = retainOrdinary(view, world.processionRoute(world.procession()?.id));
    },
    dispose: () => {
      disposed = true;
      world.clearTiles();
      preparation.clear();
      view = undefined;
    },
  };
}
