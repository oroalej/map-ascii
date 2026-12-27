/** One step of the whole city. */
import { worksDay } from '../rebuilding';
import { bandVisibility } from '@atlas/shared';
import { DEFAULT_CELLS } from '../../density';
import type { ProfileStage } from '../../profile';
import { EXTENT, lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { outsideView } from '../births';
import {
  type AgentKind,
  DRIVE,
  FOLLOW,
  inHours,
  kinematicsOf,
  LANE,
  LIFE_ZOOM,
  MAX_STEP_S,
  MAX_TILE_AGENTS,
  POINTER,
  SQUEEZE,
  TRAIN,
} from '../config';
import type { ContinuityRejection } from '../diagnostics';
import { EMERGENCY } from '../emergency';
import type { TapPointer } from '../feed';
import { frameBetween } from '../frames';
import { inTile } from '../geometry';
import { eventGroundBounds } from '../ground-events';
import type { VisitorActs } from '../hold';
import { MOMENTS } from '../moments';
import { restoreMover } from '../mover-pose';
import { moverShare } from '../mover-share';
import type { CursorGust } from '../pointer';
import type { LngLatBounds } from '../procession';
import { GroundProcessionScene } from '../procession-street';
import { seamAhead, SEAMS } from '../seams';
import { SignalTaps } from '../signal-taps';
import type { LifeTap } from '../tap';
import { THUNDER } from '../thunder';
import { barkOn, hearNoises } from './noise';
import { type GroundAgent, type LifeEnv, type Mover, type SeamLimit, viewIn } from '../tile/actors';
import { adopt } from '../tile/population';
import type { TileLife } from '../tile/tile-life';
import { crossingStates, trainLimits } from '../train-motion';
import { VEHICLES } from '../vehicles';
import { Orders } from '../orders';
import { leaveRim, newcomerWorld, retireStalled, stepArrivals } from './arrivals';
import { boatSweep, boatTransfer } from './boats';
import {
  activityNear,
  emergencyOwners,
  releaseEmergency,
  retainCrossingClaims,
  spawnEmergency,
  takeAway,
} from './emergencies';
import { trimSeasonalStalls } from './events';
import { resolveHold, rouse, setDown } from './holds';
import type { LifeWorld } from './life-world';
import { syncSeason } from './seasons';
import { RIM, STEP_MARGIN_M } from './shapes';
import {
  barkAtThunder,
  comingAlong,
  notice,
  resolveTaps,
  shine,
  signalStreets,
  stepEventTaps,
  streetsIn,
  tapPeople,
} from './taps';
import { clearSeamRecovery, pruneRetired, seamRejectionKey } from './tiles';
import { dropVehicle, narrowWorld } from './works';

/** `LifeWorld.step`. */
/** Whether a vehicle has to stop for a junction that it comes to within `distance`. */
function waitsBefore({ junctions }: LifeWorld, m: Mover, distance: number): boolean {
  for (const { inside, movement } of junctions.holds(m))
    if (
      !inside &&
      movement.ahead >= 0 &&
      movement.ahead < distance &&
      !junctions.canEnter(m, movement.key)
    )
      return true;
  return false;
}

export function step(
  world: LifeWorld,
  dt: number,
  gustAt?: (lng: number, lat: number) => number,
  zoom?: number,
  bounds?: LngLatBounds,
  wind?: LifeEnv['wind'],
  weather?: Pick<
    LifeEnv,
    | 'rain'
    | 'fog'
    | 'falls'
    | 'wetStreets'
    | 'rainfall'
    | 'river'
    | 'minutes'
    | 'season'
    | 'date'
    | 'folkloreDate'
    | 'today'
    | 'ahead'
    | 'sunAltitude'
    | 'cover'
    | 'sky'
    | 'windPreset'
    | 'chill'
    | 'sprouts'
    | 'storms'
    | 'flood'
    | 'slopes'
    | 'mountainRain'
    | 'thunder'
    | 'bolt'
  >,
  cellMeters = 0,
  cellAspect = DEFAULT_CELLS.aspect,
  effectCellMeters = cellMeters,
  pointer?: readonly [number, number],
  pointerRest?: number,
  gust?: CursorGust,
  taps?: readonly LifeTap[],
  tapPointer?: TapPointer,
  acts?: VisitorActs,
) {
  world.tapReceipts = undefined;
  world.kites.blow({ gustAt, wind, showers: acts?.showers });
  world.river = weather?.river ?? 0;
  syncSeason(world, weather?.season);
  if (world.seasonalConfig)
    for (const tile of world.tiles.values()) trimSeasonalStalls(world, tile);
  const clamped = Math.min(MAX_STEP_S, Math.max(0, dt));
  // Profiling splits the step into its sections (profile.ts `step*` stages).
  const profiler = world.profiler;
  let sectionStart = profiler?.time() ?? 0;
  const section = (stage: ProfileStage) => {
    if (!profiler) return;
    const at = profiler.time();
    profiler.add(stage, at - sectionStart);
    sectionStart = at;
  };
  // Timed playback follows accepted viewer time, while physical movement keeps its safe step.
  // Otherwise a slow drawing frame stretches the scheduled event and its displayed clock.
  if (world.played?.timing) world.played.elapsed += Math.max(0, dt);
  if (world.live) world.live.since += Math.max(0, dt);
  world.effectCellMeters = effectCellMeters;
  world.crossingCellMeters = cellMeters;
  if (clamped === 0) {
    resolveTaps(world, taps, weather?.minutes, zoom, weather?.rain ?? world.lastRain);
    resolveHold(world, acts?.hold);
    stepEventTaps(world, 0, zoom);
    world.sampleFolklore(weather, 0, pointer, cellMeters);
    return;
  }
  if (bounds && world.viewContext) world.viewContext = { ...world.viewContext, bounds };
  world.clock += clamped;
  world.emojiClock += Math.max(0, dt);
  resolveTaps(world, taps, weather?.minutes, zoom, weather?.rain ?? world.lastRain);
  const resting = !!world.signalRest && inHours(weather?.minutes, world.signalRest);
  if (acts?.unlit || resting || world.signalTaps?.busy) {
    const [taps, streets] = [(world.signalTaps ??= new SignalTaps()), signalStreets(world)];
    taps.rest(resting, streets);
    taps.unlight(acts?.unlit ?? [], streets);
    taps.step(streets);
  }
  if (weather?.fog || (weather?.rainfall ?? 0) > DRIVE.downpour.from)
    world.fogMoods.step(
      weather?.fog,
      streetsIn(world, bounds),
      (weather?.sunAltitude ?? 90) < 0 ? world.roadLights?.along : undefined,
    );
  if (gust?.roll !== undefined) world.blow(gust, gust.roll);
  else if (world.blown?.over(world.clock)) world.blown = undefined;
  resolveHold(world, acts?.hold);
  if (world.still.size || world.petting.fond.size) rouse(world);
  stepEventTaps(world, Math.max(0, dt), zoom);
  world.shower(acts?.showers, zoom, cellMeters);
  shine(world, acts?.light, weather?.minutes);
  world.repair.answer(acts?.repair);
  world.fire.answer(acts?.fires);
  notice(world, acts?.heard, weather?.sunAltitude, bounds, weather?.minutes);
  hearNoises(world, acts?.noises, bounds, cellMeters, zoom);
  pruneRetired(world);
  if (!world.tiles.size) {
    world.folklore.clear(true);
    world.arrivals.clear();
    if (!world.retired.size) {
      world.buyers.clear();
      world.outings.clear();
    }
    return;
  }
  if (world.emergencyDispatch) {
    world.emergencyRegions = [
      ...emergencyOwners(world)
        .filter((o) => [...world.tiles.values()].includes(o.life))
        .map((o) => tileToLngLat(o.life.tile, o.mover)),
      ...world
        .emergencyRouter!.network.targets.filter((t) => t.kind === 'fire' || t.kind === 'police')
        .filter((t) =>
          [...world.tiles.values()].some((life) => {
            const p = lngLatToTile(life.tile, ...t.at);
            return inTile(p) && world.owns(life, p);
          }),
        )
        .map((t) => t.at),
    ];
  }
  const shows =
    zoom === undefined
      ? undefined
      : (kind: AgentKind) => bandVisibility(LIFE_ZOOM[kind], zoom) >= 1;
  if (world.thunder.comes(weather?.thunder) && bounds) {
    if (!shows || shows('dog')) {
      barkAtThunder(world, bounds);
      const [west, south, east, north] = bounds;
      const middle = { lng: (west + east) / 2, lat: (south + north) / 2 };
      world.barking.rouse(middle, world.emojiClock, THUNDER.goesOn);
    }
    if (weather?.bolt && (!shows || shows('person'))) {
      const [west, south, east, north] = bounds;
      const middle = [(west + east) / 2, (south + north) / 2] as const;
      const at = weather.bolt === true ? middle : weather.bolt;
      tapPeople(world, { at }, THUNDER.reach, THUNDER.people, 'scared');
    }
  }
  barkOn(world, weather, bounds, !shows || shows('dog'));
  const env: LifeEnv = {
    inspecting: world.inspection?.owner,
    clock: world.clock,
    emojiTime: { clock: world.emojiClock, dt: Math.max(0, dt) },
    levels: world.outLevels,
    rain: world.lastRain,
    wind,
    effectCellMeters,
    nextSourceId: world.nextSourceId,
    ...weather,
    diagnostics: world.profiler?.lifeDiagnostics,
    cityLife: world.cityLife,
    emojiSeasons: world.seasons,
    emojiView: world.emojiView,
    ...(pointer ? { pointer: { lngLat: pointer, cellMeters } } : {}),
    ...(tapPointer ? { tapPointer } : {}),
    ...(pointer && pointerRest !== undefined ? { pointerRest } : {}),
    ...(gust ? { gust } : {}),
  };
  world.sampleFolklore(weather, Math.max(0, dt), pointer, cellMeters);
  const folklore = world.folklore.manananggal;
  if (folklore && folklore.alpha > 0.001) env.folkloreDisturber = folklore;
  const staring = world.dazzle?.staring;
  if (staring?.size) env.still = { has: (m) => world.still.has(m) || staring.has(m) };
  else if (world.still.size) env.still = world.still;
  if (world.petting.fond.size) env.fond = world.petting.fond;
  if (world.stalled.paces.size) env.stalled = world.stalled.paces;
  const held = world.crash?.paces;
  if (held?.size) env.stalled = env.stalled ? new Map([...env.stalled, ...held]) : held;
  const { paces } = world.service;
  if (paces.size) env.stalled = env.stalled ? new Map([...env.stalled, ...paces]) : paces;
  for (const life of world.tiles.values()) life.rams = world.crash?.rams;
  const event = world.procession();
  const eventScene = event && world.scenes.get(event.id);
  const groundEvent = eventScene instanceof GroundProcessionScene;
  // Global event admission needs every body rank; ordinary movement retains its normal
  // activity, view and query-only attendant rules while replaying those reservations. Whoever
  // isn't out at this hour is in nobody's way: nobody sees what a car would stop for.
  const guard = world.groundGuard(
    cellMeters,
    undefined,
    bounds,
    false,
    undefined,
    true,
    groundEvent ? eventGroundBounds(eventScene.ground) : undefined,
    shows,
  );
  const owners = [...world.tiles.values()].sort((a, b) => b.tile.z - a.tile.z);
  if (pointer) env.pointerPeople = guard.pointerPeople(pointer, POINTER.person * cellMeters);
  const called = comingAlong(world);
  if (pointer && (!shows || shows('dog'))) {
    const candidates: { mover: Mover; tile: string; index: number; distance: number }[] = [];
    for (const [key, life] of world.tiles) {
      const p = lngLatToTile(life.tile, ...pointer),
        radius = POINTER.dog * cellMeters * life.perMeter;
      for (let index = 0; index < life.movers.length; index++) {
        const m = life.movers[index]!;
        if (
          m.kind !== 'dog' ||
          called.includes(m) ||
          world.still.has(m) ||
          !world.owns(life, m) ||
          !life.visibleMover(m, world.lastLevels, world.lastCrowd) ||
          life.scenes.visits.has(m)
        )
          continue;
        const pose = life.pose(m),
          distance = (pose.x - p.x) ** 2 + (pose.y - p.y) ** 2;
        if (distance < radius ** 2)
          candidates.push({
            mover: m,
            tile: key,
            index,
            distance: distance / life.perMeter ** 2,
          });
      }
    }
    candidates.sort(
      (a, b) =>
        a.distance - b.distance ||
        a.mover.rank - b.mover.rank ||
        a.tile.localeCompare(b.tile) ||
        a.index - b.index,
    );
    const others = candidates.slice(0, Math.max(0, 2 - called.length));
    env.pointerDogs = new Set([...called, ...others.map((c) => c.mover)]);
  }
  const ownerAt = (source: TileLife, p: { x: number; y: number }) =>
    owners.find((life) => {
      const f = frameBetween(source.tile, life.tile);
      const q = { x: f.x + p.x * f.scale, y: f.y + p.y * f.scale };
      return inTile(q) && world.owns(life, q);
    });
  const seamQueue = (source: TileLife, m: Mover) => {
    if (m.kind !== 'vehicle') return false;
    const seam = seamAhead(source, m, world.covers.get(source) ?? [], 12 * source.perMeter);
    const target = seam && ownerAt(source, seam.preview);
    if (!seam || !target || target === source) return false;
    const preview = target.projectFrom(seam.preview, source, { insideTile: true });
    return !!preview && guard.roadQueue(target, preview, m);
  };
  world.junctions.begin(new Set(world.tiles.values()));
  const eligibility = new Map<TileLife, (m: Mover) => boolean>();
  const recoveries = new Map<TileLife, Set<number>>();
  const recoveryAttempts = new Set<Mover>();
  let recoveredNow: Set<Mover> | undefined;
  const heldForRecovery = (life: TileLife, m: Mover) => {
    if (
      !life.scenes.transferable(m) ||
      (m.kind === 'vehicle' &&
        (life.signals.vehicleLimit(m, clamped, world.clock, { target: m.speed, cap: Infinity }) ||
          life.narrows?.holds(m) ||
          life.oncoming.holds(m) ||
          life.courtesyHeld(m, guard.pedestrians(life), clamped)))
    )
      return true;
    if (!seamQueue(life, m)) return false;
    // A mapped leader owns this queue. Its ordinary recovery remains eligible.
    clearSeamRecovery(world, m);
    return true;
  };
  if (env.flood)
    for (const tile of world.tiles.values())
      for (const m of tile.comesUnder(env.flood)) {
        guard.remove(m);
        takeAway(world, tile, m);
      }
  if (world.narrows.size)
    world.narrows.step(
      narrowWorld(
        world,
        !shows || shows('vehicle'),
        (life, m) => {
          guard.remove(m);
          dropVehicle(world, life, m);
        },
        bounds,
      ),
    );
  section('stepSetup');
  for (const tile of world.tiles.values()) {
    const near = activityNear(world, tile, bounds, STEP_MARGIN_M * tile.perMeter);
    const active = (m: Mover) =>
      world.owns(tile, m) &&
      (!shows || shows(m.kind)) &&
      near(m.x, m.y) &&
      (!env.levels || m.rank < moverShare(m, env.levels)) &&
      !tile.scenes.hidden(m);
    eligibility.set(tile, active);
    tile.prepareRecovery(active, env.inspecting);
  }
  for (const [m, tile] of world.queuedSeams) {
    const active = eligibility.get(tile);
    if (!active || !tile.movers.includes(m) || !world.rejectedSeams.get(m)?.queued) {
      clearSeamRecovery(world, m);
      continue;
    }
    if (env.inspecting === m || !active(m) || heldForRecovery(tile, m)) continue;
    let lines = recoveries.get(tile);
    if (!lines) recoveries.set(tile, (lines = new Set()));
    recoveryAttempts.add(m);
    if (
      tile.recoverVehicle(
        m,
        (owner, before, reserve) =>
          world.owns(tile, owner) && guard(tile, owner, before, undefined, reserve),
        world.junctions,
        lines,
        (p) => world.owns(tile, p),
        clamped,
      )
    ) {
      (recoveredNow ??= new Set()).add(m);
      clearSeamRecovery(world, m);
      world.seamWait.delete(m);
      env.diagnostics?.recovery(m, 'seam');
    }
  }
  section('stepEligibility');
  for (const tile of world.tiles.values()) tile.prepareTraffic(eligibility.get(tile)!, env.flood);
  world.junctionTraffic.begin(world.tiles.values().next().value!);
  /** Who may drive out of the part of the map that moves in this step. */
  const rim: { life: TileLife; m: Mover; near: boolean }[] = [];
  for (const tile of world.tiles.values()) {
    const band = RIM.band * tile.perMeter,
      margin = STEP_MARGIN_M * tile.perMeter,
      within = activityNear(world, tile, bounds, margin - band, band),
      near = viewIn(tile.tile, bounds, margin);
    for (const m of tile.movers)
      if (eligibility.get(tile)!(m)) {
        world.junctionTraffic.add(tile, m);
        if (bounds && m.kind === 'vehicle' && !within(m.x, m.y))
          rim.push({ life: tile, m, near: near(m.x, m.y) });
      }
  }
  const crossingGeometryChanged = world.preparedCrossingVersion !== world.crossingGeometryVersion;
  if (crossingGeometryChanged || world.dirtyCrossingConsumers.size) {
    const sources = [...world.tiles.values()];
    for (const tile of sources) {
      if (!crossingGeometryChanged && !world.dirtyCrossingConsumers.has(tile)) continue;
      const bounds = tile.junctionCrossings.bounds(world.junctions);
      tile.junctionCrossings.prepare(
        sources.filter((source) => tile.junctionCrossings.relevant(source, bounds)),
        crossingGeometryChanged ? world.crossingGeometryVersion : undefined,
        bounds,
      );
    }
    world.dirtyCrossingConsumers.clear();
    world.preparedCrossingVersion = world.crossingGeometryVersion;
  }

  for (const [key, tile] of world.tiles)
    tile.requestJunctions(
      world.junctions,
      eligibility.get(tile)!,
      world.clock,
      key,
      world.junctionTraffic,
      guard.pedestrians(tile),
    );
  world.junctions.resolve(world.clock);
  const trains = trainLimits(
    [...world.tiles.values()],
    clamped,
    world.mixedZoom ? (life, m) => world.owns(life, m) : undefined,
    env.inspecting,
  );
  const blows = crossingStates(
    [...world.tiles.values()],
    world.mixedZoom ? (life, m) => world.owns(life, m) : undefined,
    env.inspecting,
  );
  // Whoever drives it leans on it, which is no word to anyone.
  for (const { life, m } of world.horns.step(blows, world.clock))
    life.requestEmoji(m, 'driver', 'honk', world.emojiClock, 2.5, 0, 1, true);
  for (const life of world.tiles.values()) life.railCrossings.sweep(clamped);
  const seamLimits = new Map<Mover, SeamLimit>();
  const intents: {
    source: TileLife;
    target: TileLife;
    m: Mover;
    before: Mover;
    boundary: Mover;
  }[] = [];
  const inbound = new Map<TileLife, number>();
  const rejected = (life: TileLife, m: Mover, key: string, final = false) => {
    if (heldForRecovery(life, m)) return;
    let history = world.rejectedSeams.get(m);
    if (history?.key !== key) {
      history = { key, seconds: 0, at: -1, queued: false, final };
      world.rejectedSeams.set(m, history);
    } else if (final) history.final = true;
    if (history.at !== world.clock) {
      history.seconds += clamped;
      history.at = world.clock;
    }
    history.queued = history.seconds >= SEAMS.rejectedSeconds;
    if (history.queued) world.queuedSeams.set(m, life);
  };
  section('stepTraffic');
  const crossing: {
    source: TileLife;
    m: Mover;
    seam: NonNullable<ReturnType<typeof seamAhead>>;
  }[] = [];
  for (const source of world.tiles.values())
    for (const m of source.movers) {
      if (
        env.inspecting === m ||
        (m.kind !== 'vehicle' && m.kind !== 'boat') ||
        !eligibility.get(source)!(m) ||
        !source.scenes.transferable(m)
      )
        continue;
      const history = world.rejectedSeams.get(m);
      const pm = source.perMeter,
        k = kinematicsOf(m.vehicle);
      const length = m.vehicle ? VEHICLES[m.vehicle].length : 0;
      const reach = Math.max(
        12 * pm,
        (m.v ?? m.speed) ** 2 / (2 * k.brake * pm) + (length + 2) * pm,
      );
      // Cheap uniform-tile rejection keeps the additional work off ordinary inner-tile traffic.
      if (!world.covers.has(source) && Math.min(m.x, m.y, EXTENT - m.x, EXTENT - m.y) > reach) {
        if (history) clearSeamRecovery(world, m);
        continue;
      }
      const seam = seamAhead(source, m, world.covers.get(source) ?? [], reach);
      if (!seam) {
        world.seamWait.delete(m);
        world.seamSqueezes.delete(m);
        if (history) clearSeamRecovery(world, m);
        continue;
      }
      // Whoever has to wait for a junction before it doesn't get there yet, and doesn't keep the
      // place beyond from somebody who is on the way out of that junction.
      if (m.kind === 'vehicle' && waitsBefore(world, m, seam.distance)) {
        if (history) clearSeamRecovery(world, m);
        continue;
      }
      crossing.push({ source, m, seam });
    }
  // The first in line goes first, whatever its place in the tile's list.
  crossing.sort(
    (a, b) => a.seam.distance / a.source.perMeter - b.seam.distance / b.source.perMeter,
  );
  for (const { source, m, seam } of crossing) {
    const history = world.rejectedSeams.get(m);
    const pm = source.perMeter;
    const length = m.vehicle ? VEHICLES[m.vehicle].length : 0;
    const stops = Math.max(0, seam.distance - (length / 2 + FOLLOW.minGap) * pm);
    if (source.lots?.waits(m, seam.distance)) {
      seamLimits.set(m, { room: stops, crossing: false });
      continue;
    }
    world.profiler?.countContinuity('attempts');
    const target = ownerAt(source, seam.preview);
    let rejectionKey: string | undefined;
    if (history) {
      rejectionKey = seamRejectionKey(world, source, m, target);
      if (history.key !== rejectionKey) clearSeamRecovery(world, m);
    }
    if (!target || target === source) {
      const key = `${source.tile.z}/${source.tile.x}/${source.tile.y}/${seam.preview.line}/${seam.preview.dir}`;
      let wait = world.seamWait.get(m);
      if (wait?.key !== key) {
        wait = { key, at: source.elapsed };
        world.seamWait.set(m, wait);
      }
      if (source.elapsed - wait.at >= SEAMS.missingSeconds) continue;
    } else world.seamWait.delete(m);
    let caught = false;
    const reject = (reason: ContinuityRejection) => {
      caught ||= reason === 'terrain' || reason === 'occupancy';
      world.profiler?.countContinuity(reason);
      world.profiler?.lifeDiagnostics?.tag(m, 'rejectedSeam');
      world.profiler?.lifeDiagnostics?.tag(m, `seam:${reason}`);
    };
    let preview: Mover | undefined;
    if (!target || target === source) reject('ownership');
    else if (target.population + (inbound.get(target) ?? 0) >= MAX_TILE_AGENTS) reject('capQuota');
    else preview = target.projectFrom(seam.preview, source, { reject, insideTile: true });
    const safe =
      preview &&
      target &&
      (m.kind === 'boat'
        ? boatTransfer(world, target, preview, m, source, seam.preview, intents)
        : guard.clearSeam(target, preview, m, reject) &&
          guard(target, preview, seam.preview, undefined, false, m, reject, source));
    if (safe && target && preview) {
      // A successful preflight ends preflight refusals. Final handover
      // refusals end only when adoption succeeds, not at its next preview.
      if (history && !history.final) clearSeamRecovery(world, m);
      guard.reserveSeam(target, preview, m);
      inbound.set(target, (inbound.get(target) ?? 0) + 1);
      intents.push({ source, target, m, before: { ...m }, boundary: seam.preview });
      seamLimits.set(m, { room: Infinity, crossing: true, boundary: seam.preview });
    } else {
      if (target && target !== source)
        rejected(source, m, rejectionKey ?? seamRejectionKey(world, source, m, target));
      // A corner on the border is as tight as any other: it squeezes past that one as well, and
      // past whoever it has got caught on there.
      const refused = world.rejectedSeams.get(m)?.seconds ?? 0;
      if (caught && refused >= SQUEEZE.after) world.seamSqueezes.add(m);
      if (preview && target && m.kind === 'vehicle' && refused >= LANE.yieldAfter)
        guard.makeWayOut(target, preview, m, source);
      seamLimits.set(m, { room: stops, crossing: false });
    }
  }
  section('stepSeams');
  for (const tile of world.tiles.values()) {
    const inTile = gustAt
      ? (x: number, y: number) => gustAt(...tileToLngLat(tile.tile, { x, y }))
      : undefined;
    const near = bounds && activityNear(world, tile, bounds, STEP_MARGIN_M * tile.perMeter);
    tile.step(
      clamped,
      inTile,
      shows,
      near,
      env,
      Object.assign(
        (
          owner: GroundAgent,
          before?: GroundAgent,
          reserve?: boolean,
          reject?: (reason: ContinuityRejection) => void,
        ) => guard(tile, owner, before, undefined, reserve, owner, reject),
        {
          eventDenied: (owner: object) => guard.eventDenied(owner),
          parkedAhead: (trial: Mover, standing?: boolean) =>
            guard.parkedAhead(tile, trial, standing),
          pedestrians: guard.pedestrians(tile),
          makeRoomBehind: (trial: Mover) => guard.makeRoomBehind(tile, trial),
          contact: (mover: Mover, trial?: Mover) => guard.contact(tile, mover, trial),
          holding: (mover: Mover, changedOnly?: boolean) => guard.holding(tile, mover, changedOnly),
          holdingCorridor: (mover: Mover, before: Mover) =>
            guard.holdingCorridor(tile, mover, before),
          passing: (mover: Mover) => guard.passing(mover),
          cancelYield: (mover: Mover) => guard.cancelYield(mover),
          yielding: (mover: Mover) => guard.yielding(mover),
        },
      ),
      {
        crossingGuard: true,
        boatGuard: (m, before) => boatSweep(world, tile, m, before),
        pedestrians: guard.pedestrians(tile),
        junctions: world.junctions,
        trains,
        momentView: { zoom: zoom ?? MOMENTS.zoom, cellWidth: cellMeters, cellAspect },
        seams: seamLimits,
        owns: world.covers.has(tile) ? (p) => world.owns(tile, p) : undefined,
        recoveredLines: recoveries.get(tile),
        recoveryAttempts,
        recoveredNow,
        recovered: (m) => clearSeamRecovery(world, m),
      },
    );
  }
  section('stepTiles');
  // All original owners have stepped once. New owners start stepping on the next frame.
  const effectOwners = intents.length ? new Map<Mover, TileLife>() : undefined;
  for (const { source, target, m, before, boundary } of intents) {
    // The preview is already 1 mm beyond the boundary. Do not attempt early
    // adoption while the matching nudge still leaves the cursor source-owned.
    const clipped =
      Math.hypot(m.x - boundary.x, m.y - boundary.y) <= (0.001 + 1e-8) * source.perMeter;
    if (ownerAt(source, m) !== target && !clipped) continue;
    const held = world.junctions.movement(m);
    const reject =
      world.profiler?.lifeDiagnostics &&
      ((reason: ContinuityRejection) => world.profiler!.lifeDiagnostics!.tag(m, `seam:${reason}`));
    if (
      target.adoptFrom(
        m,
        source,
        {
          nudgeM: clipped ? 0.001 : 0,
          reject,
          insideTile: true,
          crossingClock: world.clock,
          crossingMinimum: cellMeters,
        },

        (preview) =>
          inTile(preview) &&
          world.owns(target, preview) &&
          (m.kind === 'boat'
            ? boatTransfer(world, target, preview, m, source)
            : guard(target, preview, m, undefined, false, m, reject, source)),
      )
    ) {
      world.profiler?.countContinuity('transfers');
      clearSeamRecovery(world, m);
      if (world.seamSqueezes.delete(m)) target.squeezes.add(m);
      effectOwners!.set(m, target);
      if (held) {
        world.junctions.rebind(
          m,
          target,
          [...world.tiles].find(([, life]) => life === target)![0],
          source,
        );
        world.dirtyCrossingConsumers.add(target);
      }
      guard.remove(m);
      if (m.kind === 'vehicle') guard(target, m, m);
    } else {
      // A final pose/clearance check can fail after a bend or another actor's accepted step.
      world.profiler?.lifeDiagnostics?.tag(m, 'rejectedSeam');
      rejected(source, m, seamRejectionKey(world, source, before, target), true);
      // Keep the original owner at its last safe pose instead of hiding it beyond the seam.
      restoreMover(m, before);
      m.v = 0;
      guard.remove(m);
      if (m.kind === 'vehicle') guard(source, m);
    }
  }
  // Whoever comes along goes on into the next tile, so the visitor can lead them around the city.
  for (const dog of called) {
    const source = owners.find((life) => life.movers.includes(dog));
    const target = source && ownerAt(source, dog);
    if (!target || target === source) continue;
    const moved = target.adoptFrom(
      dog,
      source,
      { insideTile: true, crossingClock: world.clock, crossingMinimum: cellMeters },
      (preview) =>
        world.owns(target, preview) &&
        guard(target, preview, dog, undefined, false, dog, undefined, source),
    );
    if (moved) guard.remove(dog);
  }
  for (const tile of world.tiles.values())
    tile.finishEffects(world.clock, clamped, wind, effectOwners, gust);
  // Trains run on from tile to tile; one leaving the tiles on screen is gone.
  let leaving: { from: TileLife; m: Mover }[] | undefined;
  for (const tile of world.tiles.values()) {
    for (const m of tile.takeLeavers(
      world.mixedZoom ? (m) => trains.has(m) && !world.owns(tile, m) : undefined,
    ))
      (leaving ??= []).push({ from: tile, m });
  }
  for (const { from, m } of leaving ?? []) {
    const dx = m.x < 0 ? -1 : m.x >= EXTENT ? 1 : 0;
    const dy = m.y < 0 ? -1 : m.y >= EXTENT ? 1 : 0;
    const destinations = world.mixedZoom
      ? [...world.tiles.values()].sort((a, b) => b.tile.z - a.tile.z)
      : world.tiles.values();
    for (const next of destinations) {
      const { tile } = next;
      if (world.mixedZoom) {
        if (next === from) continue;
        const f = frameBetween(from.tile, tile);
        const p = { x: f.x + m.x * f.scale, y: f.y + m.y * f.scale };
        if (!inTile(p) || !world.owns(next, p)) continue;
        if (tile.z === from.tile.z) adopt(next, m, dx, dy);
        else {
          // takeLeavers releases array ownership; restore it for transactional zoom admission.
          from.movers.push(m);
          if (!next.adoptFrom(m, from, { snapM: TRAIN.handover })) from.release(m);
        }
        break;
      }
      if (tile.z === from.tile.z && tile.x === from.tile.x + dx && tile.y === from.tile.y + dy) {
        adopt(next, m, dx, dy);
        break;
      }
    }
  }
  section('stepTransfers');
  if (!shows || shows('train')) stepArrivals(world, clamped);
  retireStalled(world);
  for (const { life, m, near } of rim)
    if (!eligibility.get(life)!(m)) leaveRim(world, life, m, near);
  if (bounds && (!shows || shows('vehicle')))
    world.newcomers.step(clamped, () => newcomerWorld(world, bounds, guard, eligibility));
  if (world.lifted.size) setDown(world, guard);
  world.admitBirths(clamped);
  if (world.emergencyDispatch && (!shows || shows('vehicle')) && world.viewContext) {
    const owners = emergencyOwners(world);
    world.emergencyDispatch.step(
      clamped,
      owners,
      ({ life, mover }) =>
        [...world.tiles.values()].includes(life) &&
        life.movers.includes(mover) &&
        world.owns(life, mover) &&
        !!eligibility.get(life)?.(mover) &&
        !world.inspection?.held(mover) &&
        !life.scenes.hidden(mover),
      ({ life, mover }) => outsideView(life, life.groundBodies(mover), world.viewContext!, 0),
      ({ life, mover }) => {
        const stop = life.emergencyArrival(mover);
        return (
          !!stop &&
          stop.remaining <= EMERGENCY.arrivalM &&
          (mover.v ?? 0) <= 0.1 * life.perMeter &&
          Math.abs(life.offsetOf(mover) - stop.curb) <= EMERGENCY.curbToleranceM
        );
      },
      (request) => spawnEmergency(world, request),
      (owner) => releaseEmergency(world, owner),
    );
  }
  if (!world.service.idle && (!shows || shows('vehicle'))) world.service.step(clamped);
  retainCrossingClaims(world);
  world.crossingReservations.resolve();
  if (world.seasonalConfig)
    for (const tile of world.tiles.values()) trimSeasonalStalls(world, tile);
  world.lots.step(clamped, guard, zoom, bounds, weather?.minutes);
  section('stepTail');
  world.stepPeddlers(clamped, zoom, env);
  const near = zoom === undefined || zoom >= LIFE_ZOOM.person.min;
  if (!world.buyers.idle && near) world.buyers.step(clamped, guard);
  if (!world.outings.idle) world.outings.step(clamped, guard, near);
  world.works?.step(clamped, env, zoom, world.viewContext);
  for (const landfill of world.landfills ?? []) landfill.step(clamped, env, zoom);
  world.rebuilding?.step(worksDay(env), world.clock);
  for (const depot of world.depots) depot.step(clamped, env, zoom);
  for (const yard of world.docks ?? []) yard.step(clamped, env, zoom);
  for (const building of world.buildings ?? []) building.step(clamped, env, zoom);
  world.greeting?.step(clamped, env, zoom);
  world.crowds?.step(clamped, env, guard, !shows || shows('person'));
  if (zoom === undefined || zoom >= MOMENTS.zoom)
    world.roadTalk.step(world.tiles.values(), {
      ...(env.today !== undefined && { day: env.today + (env.ahead ?? 0) }),
      ...{ crews: world.crewAsphalt, clock: world.emojiClock },
    });
  world.repair.step();
  world.fire.step(clamped);
  world.branches.step(clamped, env, zoom, gustAt);
  world.rescue.step(clamped, env, zoom);
  world.stalled.step(clamped, env, zoom, bounds);
  world.enforcers.step(clamped, env, bounds);
  if (acts?.orders?.length || world.orders)
    (world.orders ??= new Orders(world)).take(acts?.orders, env);
  world.crash?.step(clamped, env, zoom);
  world.orders?.step(clamped, env);
  world.waders.step(env, zoom, bounds);
  world.worksEnv = env;
  section('stepPeddlers');
  if (world.profiler)
    for (const [key, life] of world.tiles)
      for (const m of life.movers) {
        const diagnostics = world.profiler.lifeDiagnostics;
        if (!world.profiler.tracing(m) && !diagnostics?.tracks(m)) continue;
        const [lng, lat] = tileToLngLat(life.tile, life.pose(m));
        if (diagnostics?.position(m, lng, lat, key)) {
          if (world.seamWait.has(m)) diagnostics.tag(m, 'rejectedSeam');
          if (life.junctionFootprint(m)) diagnostics.tag(m, 'junctionFootprint');
        }
        world.profiler.traceTraveler(m, { at: world.clock, tile: key, event: 'step', lng, lat });
      }
}
