import type { SimulationSeason } from './seasonal-simulation';
import type { LitRoad } from './road-lights';
import * as Comlink from 'comlink';
import type {
  CameraState,
  EmergencyConfig,
  EmergencyData,
  EventTiming,
  ProcessionRoute,
  ShopSchedule,
  TrafficMix,
  FlywayConfig,
  WorkedGrounds,
  RebuiltStreet,
  PeddlerConfig,
  RuntimeAccidents,
  RuntimeCrowds,
  RuntimeRides,
  RuntimeStreetWorks,
  RuntimeWaving,
  SubdivisionArea,
  SignalRestConfig,
} from '@atlas/shared';
import type { DialogueChoice, GreetingPeriods, RuntimeRoutes, StallRow } from '@atlas/shared';
import type { CrewAsphalt } from '../pavement';
import { FrameProfiler, type ProfileSample } from '../profile';
import { placeGrid, metersPerCssPx } from '../grid';
import { gustOverMap, type CarriedGusts } from './gusts';
import { gustStrength } from './pointer';
import { LifeWorld, type LifeTile, type VisibleAgent, type ProcessionRun } from './simulate';
import type { LifeGeometry } from './geometry';
import type { WindNow } from './wind';
import { snapshotOf, type TerrainSnapshot } from './terrain-snapshot';
import { packAgents, packedTransferables, unpackAgents, type PackedAgents } from './agent-frame';
import { RecentKeys } from './recent-keys';
import type { LifeViewContext } from './births';
import { spawnMargin } from './config';
import { LifePreparation } from './preparation';
import type { HoldReceipt, VisitorActs } from './hold';
import type { FireReceipt } from './fire-call';
import type { OrderReceipt } from './orders';
import type { RepairReceipt } from './line-repair';
import type { InspectionCommand } from './inspection';
import type { SignalOffsets } from './signals';
import type { TrainHorn } from './train-horns';
import type { DogVoice } from './barking';
import type { RuntimeFolklore } from './folklore-config';
import type { FolklorePacket } from './folklore';
import type { LotConfig } from './lots/types';
import type { LifeTap, TapReceipt } from './tap';
import type { TapPointer } from './feed';
import { restoreAreas } from './areas';
import { LifeStages } from './stages';

type Step = Parameters<LifeWorld['step']>;
export type FrameInput = {
  /** When it is asked for on the viewer's Life clock, s: where this step brings everyone. */
  at?: number;
  inspection?: InspectionCommand;
  gust: {
    camera: CameraState;
    size: { width: number; height: number };
    cssCell: { w: number; h: number };
    time: number;
    wind: Pick<WindNow, 'dir' | 'strength'>;
    /** The gusts everyone sees in the trees; absent, the wind is even. */
    carried?: CarriedGusts;
  };
  step: {
    dt: Step[0];
    zoom: Step[2];
    bounds: Step[3];
    wind: Step[4];
    weather: Step[5];
    cellMeters: Step[6];
    /** Actual rounded render grid scale; movement still uses CSS clearance. */
    effectCellMeters?: number;
    /** Mouse hover in longitude/latitude; absent after hover clears. */
    pointer?: readonly [number, number];
    pointerRest?: Step[10];
    gust?: Step[11];
    taps?: readonly LifeTap[];
    tapPointer?: TapPointer;
    acts?: VisitorActs;
  };
  visible: Parameters<LifeWorld['visible']>;
};
export type FrameResult = {
  folklore: FolklorePacket;
  agents: VisibleAgent[];
  puffs: Float64Array;
  procession: ProcessionRun | undefined;
  signalClock: number;
  signalOffsets?: SignalOffsets;
  /** The horns that trains have just blown, in view or not. */
  horns?: readonly TrainHorn[];
  /** The dogs that have just barked in a round at night, or howled at a siren, in view or not. */
  dogs?: readonly DogVoice[];
  tapFrame?: number;
  tapReceipts?: readonly TapReceipt[];
  hold?: HoldReceipt;
  repair?: RepairReceipt;
  fires?: readonly FireReceipt[];
  orders?: readonly OrderReceipt[];
  terrain?: TerrainSnapshot | null;
  /** Only when it has changed, like the terrain; null where no crews are. */
  asphalt?: CrewAsphalt | null;
  profile?: ProfileSample;
};
/**
 * A worker reply on the wire: the frame with its agents packed into transferred columns
 * (agent-frame.ts); `frameFromReply` restores the object frame.
 */
export type FrameReply = Omit<FrameResult, 'agents'> & { packed: PackedAgents };

/** The object frame of a delivered reply, with fresh agents. */
export function frameFromReply({ packed, ...rest }: FrameReply): FrameResult {
  return { ...rest, agents: unpackAgents(packed) };
}
export type LifeInit = {
  peddlers?: readonly PeddlerConfig[];
  flyways?: readonly FlywayConfig[];
  works?: RuntimeStreetWorks;
  accidents?: RuntimeAccidents;
  waving?: RuntimeWaving;
  crowds?: RuntimeCrowds;
  rides?: RuntimeRides;
  /** The hours in which the traffic lights only blink. */
  signalRest?: SignalRestConfig['hours'];
  parking?: LotConfig;
  farmland?: Parameters<LifeWorld['setFarmland']>[0];
  folklore?: RuntimeFolklore;
  emergencyConfig?: EmergencyConfig;
  emergency?: EmergencyData;
  seasons?: readonly SimulationSeason[];
  shopSchedule?: ShopSchedule;
  itemInspection?: boolean;
  tapTargets?: boolean;
  /** Bring the city's own additions in one at a time, after its tiles (stages.ts). */
  staged?: boolean;
  /** Internal isolation switch; public emoji display preferences never reach it. */
  emojiObserver?: boolean;
  dialogue?: readonly DialogueChoice[];
  periods?: Readonly<GreetingPeriods>;
  routes?: RuntimeRoutes;
  stallRows?: readonly StallRow[];
  traffic?: TrafficMix;
  processions: readonly ProcessionRoute[];
  profiling?: boolean;
};
export type SyncTile = Omit<LifeTile, 'life'> & { life?: LifeGeometry };

/**
 * Give a world its city. Staged, only what the tiles need at once: the parts of the stages it
 * returns bring in the rest, read from `options` as each comes due.
 */
export function configureLifeWorld(
  world: LifeWorld,
  options: Pick<
    LifeInit,
    | 'processions'
    | 'seasons'
    | 'shopSchedule'
    | 'routes'
    | 'stallRows'
    | 'folklore'
    | 'emergencyConfig'
    | 'emergency'
    | 'peddlers'
    | 'flyways'
    | 'works'
    | 'accidents'
    | 'waving'
    | 'crowds'
    | 'rides'
    | 'signalRest'
    | 'parking'
    | 'farmland'
    | 'staged'
  >,
): LifeStages {
  world.setProcessions(options.processions);
  world.setShopSchedule(options.shopSchedule);
  world.setRoutes(options.routes);
  world.setSignalRest(options.signalRest);
  world.setStallRows(options.stallRows);
  // A street that is dug up is so from the start; nobody is to see it happen.
  world.setWorks(options.works);
  world.setAccidents(options.accidents);
  // Before the first of them comes, or they would be somewhere else a moment later.
  world.setFarmland(options.farmland);
  world.setRides(options.rides);
  if (options.parking) world.setParking(options.parking, options.crowds?.terminals);
  const stages = new LifeStages([
    () => world.setSeasons(options.seasons ?? []),
    () => {
      world.setPeddlers(options.peddlers);
      world.setFlyways(options.flyways);
    },
    () => {
      world.setFolklore(options.folklore);
      world.configureEmergency(options.emergencyConfig, options.emergency);
    },
    () => {
      world.setWaving(options.waving);
      world.setCrowds(options.crowds);
    },
  ]);
  if (!options.staged) while (!stages.done) stages.step(Infinity, true);
  return stages;
}

/** Shared synchronous execution keeps the fallback's order and arguments identical. */
export function runLifeFrame(world: LifeWorld, input: FrameInput, profiler?: FrameProfiler) {
  const { gust, step } = input;
  if (input.inspection) world.inspection?.select(input.inspection, world.signalClock);
  const { toCell } = placeGrid({ camera: gust.camera, dpr: 1, ...gust.size }, gust.cssCell, 1, 1);
  const gustOver = gust.carried ? gustOverMap(gust.carried, gust.wind) : () => 0;
  // The visitor's own, in meters from its middle.
  const stir = step.gust && { ...step.gust, x: 0, y: 0, radius: step.gust.radiusM };
  const start = profiler?.time();
  world.setEmojiView(input.visible);
  world.step(
    step.dt,
    (lng, lat) => {
      const global = gustOver(lng, lat);
      if (!stir) return global;
      const [col, row] = toCell(lng, lat);
      const [cx, cy] = toCell(...stir.lngLat);
      const across = step.cellMeters ?? 0,
        down = (across * gust.cssCell.h) / gust.cssCell.w;
      return global + gustStrength(stir, (col - cx) * across, (row - cy) * down);
    },
    step.zoom,
    step.bounds,
    step.wind,
    step.weather,
    step.cellMeters,
    gust.cssCell.h / gust.cssCell.w,
    step.effectCellMeters ?? metersPerCssPx(gust.camera) * Math.min(gust.cssCell.w, gust.cssCell.h),
    step.pointer,
    step.pointerRest,
    step.gust,
    step.taps,
    step.tapPointer,
    step.acts,
  );
  if (start !== undefined) profiler!.add('step', profiler!.time() - start);
  const visibleStart = profiler?.time();
  const agents = world.visible(...input.visible);
  const horns = world.horns.recent;
  const dogs = world.barking.recent;
  if (visibleStart !== undefined) profiler!.add('visible', profiler!.time() - visibleStart);
  return {
    folklore: world.visibleFolklore(input.visible[0], input.visible[2]),
    agents,
    puffs: world.visiblePuffs,
    procession: world.procession(),
    signalClock: world.signalClock,
    ...(world.signalOffsets && { signalOffsets: world.signalOffsets }),
    ...(horns && { horns }),
    ...(dogs && { dogs }),
    ...(world.tapSources && { tapFrame: world.tapSources.frame }),
    ...(world.tapReceipts && { tapReceipts: world.tapReceipts }),
    ...(world.holdReceipt && { hold: world.holdReceipt }),
    ...(world.repair.receipt && { repair: world.repair.receipt }),
    ...(world.fire.receipts.length && { fires: world.fire.receipts }),
    ...(world.orders?.receipts.length && { orders: world.orders.receipts }),
  };
}

/** Plain API for both Comlink and deterministic tests; no DOM or GL dependencies. */
export function createLifeWorkerApi(
  preparationClock?: () => number,
  worldFactory = (options: LifeInit, profiler?: FrameProfiler) =>
    new LifeWorld(
      options.traffic,
      profiler,
      {
        dialogue: options.dialogue,
        periods: options.periods,
      },
      options.itemInspection,
      options.emojiObserver,
    ),
) {
  let world: LifeWorld;
  let profiler: FrameProfiler | undefined;
  let preparation: LifePreparation;
  let stages: LifeStages;
  let config: LifeInit;
  let lastTerrain: object | undefined;
  let terrainSent = false;
  let lastAsphalt: CrewAsphalt | undefined | null = null;
  const geometries = new Map<string, LifeGeometry>();
  /** Mirrors the host's record of which geometry is held here (recent-keys.ts). */
  const held = new RecentKeys();
  return {
    init(options: LifeInit) {
      preparation?.clear();
      profiler = options.profiling ? new FrameProfiler() : undefined;
      world = worldFactory(options, profiler);
      if (options.tapTargets) world.enableTaps();
      preparation = new LifePreparation(world, profiler, preparationClock);
      config = { ...options };
      stages = configureLifeWorld(world, config);
      geometries.clear();
      held.clear();
      lastTerrain = undefined;
      terrainSent = false;
      lastAsphalt = null;
    },
    sync(tiles: readonly SyncTile[], focus?: readonly [number, number], view?: LifeViewContext) {
      const resolved = tiles.map(({ key, tile, life }) => {
        const geometry = life ? restoreAreas(life) : geometries.get(key);
        if (!geometry) throw new Error(`Missing Life geometry for ${key}`);
        geometries.set(key, geometry);
        return { key, tile, life: geometry };
      });
      for (const key of held.touch(tiles.map((t) => t.key))) geometries.delete(key);
      // Sync happens between frame requests. Carry its timing into the next frame result.
      profiler?.begin(0);
      preparation.sync(resolved, focus, view);
      const sample = profiler?.drain();
      if (sample) profiler!.merge(sample);
      if (!tiles.length) {
        terrainSent = false;
        lastAsphalt = null;
      }
    },
    clearTiles() {
      world.clearTiles();
      preparation.clear();
      geometries.clear();
      held.clear();
      lastTerrain = undefined;
      terrainSent = false;
      lastAsphalt = null;
    },
    frame(input: FrameInput): FrameReply {
      profiler?.begin(input.gust.time * 1000);
      preparation.camera(
        input.step.bounds,
        spawnMargin(input.step.cellMeters ?? 0, input.gust.cssCell.h / input.gust.cssCell.w),
      );
      preparation.commit();
      stages.step(input.step.dt, preparation.idle);
      const { agents, ...frame } = runLifeFrame(world, input, profiler);
      for (const agent of agents) delete agent.consist;
      const result: FrameReply = { ...frame, packed: packAgents(agents) };
      const buffers: ArrayBuffer[] = packedTransferables(result.packed);
      if (result.puffs.length) buffers.push(result.puffs.buffer as ArrayBuffer);
      const terrain = world.cellTerrain();
      if (!terrainSent || terrain?.version !== lastTerrain) {
        terrainSent = true;
        lastTerrain = terrain?.version;
        if (terrain) {
          const start = profiler?.time();
          const encoded = snapshotOf(terrain);
          if (start !== undefined) profiler!.add('terrainEncode', profiler!.time() - start);
          result.terrain = encoded.snapshot;
          buffers.push(...encoded.transferables);
        } else result.terrain = null;
      }
      const { crewAsphalt } = world;
      // Null: nothing was sent yet.
      if (crewAsphalt !== lastAsphalt) result.asphalt = (lastAsphalt = crewAsphalt) ?? null;
      if (profiler) {
        // Profiling overhead, not transport latency: cloning what the reply copies rather than
        // transfers (its string table and sidecars) bounds its serialization cost.
        const start = profiler.time();
        structuredClone({
          table: result.packed.table,
          extras: result.packed.extras,
          procession: result.procession,
          folklore: result.folklore,
          tapReceipts: result.tapReceipts,
          hold: result.hold,
          repair: result.repair,
          fires: result.fires,
          orders: result.orders,
          signalOffsets: result.signalOffsets,
        });
        profiler.add('replyClone', profiler.time() - start);
      }
      preparation.schedule();
      if (profiler) result.profile = profiler.drain();
      return Comlink.transfer(result, buffers);
    },
    setProcessions(routes: readonly ProcessionRoute[]) {
      world.setProcessions(routes);
    },
    setFarmland(farmland: LifeInit['farmland']) {
      world.setFarmland(farmland);
    },
    setGrounds(grounds: WorkedGrounds) {
      world.setGrounds(grounds);
    },
    setStreets(streets: readonly RebuiltStreet[], day?: number, lit?: readonly LitRoad[]) {
      world.setStreets(streets, day, lit);
    },
    setAreas(areas: readonly SubdivisionArea[]) {
      world.rides?.setAreas(areas);
    },
    setEmergency(data?: EmergencyData) {
      // Its stage may be still to come.
      config.emergency = data;
      world.setEmergency(data);
    },
    setLive(id: string | undefined, progress?: number, occurrence?: string) {
      world.setLive(id, progress, occurrence);
    },
    play(id: string, timing?: EventTiming) {
      return world.play(id, timing);
    },
    stop() {
      world.stop();
    },
  };
}
export type LifeWorkerApi = ReturnType<typeof createLifeWorkerApi>;
