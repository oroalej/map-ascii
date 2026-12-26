/** One step of a tile's agents. */
import { DEFAULT_CELLS } from '../../density';
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import {
  type AgentKind,
  CAT,
  DRIVE,
  FILLET,
  FILTER,
  FOLLOW,
  isWalker,
  JUNCTION,
  kinematicsOf,
  LANE,
  OVERTAKE,
  PERSON_PAUSE,
  PERSON_TURN,
  POINTER,
  RECOVERY,
  ROAD_AVOID,
  RUN,
  SQUEEZE,
  SWING,
  TRAIN,
  WALK_LANE,
  WALK_PACE,
  WALK_RECOVERY,
} from '../config';
import type { Pose } from '../curves';
import type { ContinuityRejection } from '../diagnostics';
import { EMERGENCY, emergencyParked, isUrgent } from '../emergency';
import { EMOJI } from '../emoji';
import { traitShare } from '../gatherer-motion';
import { inTile } from '../geometry';
import { askAside } from '../in-the-way';
import { headlightsOn } from '../lamps';
import { MAKE_WAY } from '../make-way';
import { MOMENTS } from '../moments';
import { approach, nextSpeed, stopBefore } from '../motion';
import { faceGroup, headFor, restoreMover, snapshotMover, turnsSharply } from '../mover-pose';
import { animalSize, bodyCorners } from '../occupancy';
import { endFlash } from '../overtaking-moods';
import type { PedestrianView } from '../pedestrians';
import { headHome, markTurn } from '../pet-habits';
import { stepCat } from '../pet-motion';
import { runPace } from '../running';
import { STARTLE } from '../startle';
import { speaksUp } from '../tarps';
import { brakeShare, greenReaction, hasTemperament, launchAccel } from '../temperament';
import { crossingStates, trainLimits } from '../train-motion';
import { VEHICLES } from '../vehicles';
import { turnedBy } from '../waders';
import { elderRest, familyPace, hurriedPace, pauseShare, walkerKind } from '../walker-kinds';
import {
  easeBend,
  easeSpeed,
  facingNow,
  homeOffset,
  lateralStep,
  paceShare,
  strolling,
} from '../walking';
import {
  between,
  creepOf,
  type GroundAgent,
  type GroundGuard,
  isOut,
  legOf,
  type LifeEnv,
  type Mover,
  setCreep,
  type StepPass,
  twoWheels,
} from './actors';
import { clearPastCurve, innerPace, matchesCurve } from './corners';
import { captureEffects } from './effects';
import { clearBirdEmojiOwners, releaseEmojiInputs } from './emoji-input';
import { filterCap, recordFilterStep } from './filtering';
import { capJunction, movementOrder, terminalLimits } from './following';
import { stepGatherers } from './gatherers';
import { pinned, updateLane } from './lane-changes';
import { segment } from './lines';
import { cruiseOf } from './pace';
import { pedestrianControl } from './pedestrian-way';
import {
  comeAbout,
  dogSpeed,
  followPointer,
  habitOf,
  homeFor,
  lookAbout,
  lookAhead,
  reconcileRush,
  runSpeed,
  stopRun,
} from './pets';
import {
  backUpToTurn,
  bodyCentresOwned,
  makesRoom,
  recoverySearchReady,
  stoppedForGood,
  trafficTooClose,
  turnAnimal,
} from './recovery';
import {
  abandonManeuver,
  commitBackoff,
  finishLateral,
  makeRoomBehind,
  reverse,
  steerForward,
  steerMoved,
  steerOut,
  steerShift,
  tickRoadTimers,
  touchesTerrain,
} from './steering';
import type { TileLife } from './tile-life';
import { atStation, moveTrain, reverseTrain } from './trains';

/** `TileLife.motionFits`. */
export function motionFits(
  life: TileLife,
  m: Mover,
  before: Mover,
  distance: number,
  dt: number,
  guarded: boolean,
  fitsGround: GroundGuard,
  rejected: (reason: ContinuityRejection) => void,
  trial: { origin?: Pose; varies?: boolean },
) {
  if (
    guarded &&
    m.kind === 'vehicle' &&
    m.vehicle &&
    (m.roadShift !== undefined ||
      m.curveLengthM !== undefined ||
      (trial.varies ??= life.offsetVaries(before, distance / life.perMeter))) &&
    m.line === before.line &&
    m.from === before.from &&
    m.dir === before.dir
  ) {
    const origin = (trial.origin ??= life.pose(before, undefined, m)),
      pose = life.pose(m);
    if (
      Math.hypot(pose.x - origin.x, pose.y - origin.y) >
      Math.max(distance, m.speed * dt) + 1e-8 * life.perMeter
    )
      return false;
  }
  return fitsGround(m, before, undefined, rejected);
}

export function stepFrame(
  life: TileLife,
  dt: number,
  gustAt?: (x: number, y: number) => number,
  shows?: (kind: AgentKind) => boolean,
  near?: (x: number, y: number) => boolean,
  env?: LifeEnv,
  guard?: GroundGuard,
  pass?: StepPass,
  pedestrianTarget?: (m: Mover, target: number) => { target: number; held: boolean },
) {
  if (dt <= 0) return;
  life.memos.step(life.movers.length);
  if (!env?.pointer) life.pointerInside = undefined;
  if (!env?.pointer) {
    life.catPointer = undefined;
    life.pointerEvents.length = 0;
  }
  life.tilePointer = undefined;
  if (env?.pointer) {
    const at = lngLatToTile(life.tile, ...env.pointer.lngLat);
    Object.assign(life.flockPointer, at, { cellMeters: env.pointer.cellMeters });
    life.tilePointer = life.flockPointer;
  }
  for (const dog of life.followedDogs)
    if (!env?.pointerDogs?.has(dog)) {
      if (dog.pointerDog === 'sit') {
        dog.pause = 0;
        dog.momentFacing = undefined;
      }
      delete dog.pointerDog;
      // Led into another tile, it stays where it was left: it can't walk back over the edge.
      if (dog.home && !inTile(dog.home)) dog.home = homeFor(life, dog);
      headHome(dog);
      life.followedDogs.delete(dog);
    }
  for (const dog of env?.pointerDogs ?? [])
    if (life.movers.includes(dog) && !dog.pointerDog) {
      dog.pointerDog = 'follow';
      dog.pause = 0;
      dog.lying = false;
      dog.trot = 0;
      dog.beat = dog.turning = undefined;
      dog.home ??= homeFor(life, dog);
      life.followedDogs.add(dog);
    }
  life.inspected = env?.inspecting;
  life.ownership = pass?.owns;
  life.seamLimits = pass?.seams;
  life.time += dt;
  const { rng } = life;
  const clock = env?.clock ?? life.time;
  life.crossingClock = clock;
  life.sight.step(life, env ?? {}, dt);
  const minimum = pass?.momentView?.cellWidth ?? 0;
  life.crossingMinimum = minimum;
  life.crossingWaits.beginStep();
  if (life.crossingWaits.records.length) {
    if (!guard || !pass?.crossingGuard) {
      const physical = guard ?? life.standaloneGround;
      guard = Object.assign(
        (
          owner: GroundAgent,
          before?: GroundAgent,
          reserve?: boolean,
          reject?: (reason: ContinuityRejection) => void,
        ) => {
          const trial = life.crossingWaits.prepare(owner, before, minimum);
          if (!life.crossingWaits.permits(owner, before, clock, minimum, trial)) return false;
          if (!physical(owner, before, reserve, reject)) return false;
          if (reserve !== false)
            life.crossingWaits.accept(
              owner,
              before,
              clock,
              minimum,
              () => life.movers.indexOf(owner as Mover),
              trial,
            );
          return true;
        },
        physical,
      );
    }
    for (const owner of life.movers) {
      if (
        owner === life.inspected ||
        (near && !near(owner.x, owner.y)) ||
        (pass?.owns && !pass.owns(owner))
      )
        continue;
      if (env?.levels && !isOut(owner, env.levels)) life.crossingWaits.stepAside(owner);
      else life.crossingWaits.tick(owner, dt, clock, minimum, guard);
    }
    for (const owner of life.gatherers) {
      if (
        owner === life.inspected ||
        (near && !near(owner.x, owner.y)) ||
        (pass?.owns && !pass.owns(owner))
      )
        continue;
      life.crossingWaits.tick(owner, dt, clock, minimum, guard);
    }
  }
  const walkDistance = (m: Mover, target: { x: number; y: number }, distance: number) =>
    life.crossingWaits.limit(m, target, distance, clock, minimum);

  if (life.tilePointer)
    for (const [m, visit] of life.scenes.visits) {
      if (
        m.kind !== 'cat' ||
        life.bolts.has(m) ||
        (pass?.owns && !pass.owns(m)) ||
        (near && !near(m.x, m.y)) ||
        (shows && !shows('cat'))
      )
        continue;
      let flee = life.catPointer?.get(m);
      if (
        !flee &&
        visit.state === 'rest' &&
        !env?.still?.has(m) &&
        life.shy(m, env) &&
        (m.x - life.tilePointer.x) ** 2 + (m.y - life.tilePointer.y) ** 2 <
          (POINTER.cat * life.tilePointer.cellMeters * life.perMeter) ** 2
      ) {
        flee = { left: POINTER.fleeSeconds };
        (life.catPointer ??= new WeakMap()).set(m, flee);
        life.pointerEvents.push({ owner: m, mood: 'scared' });
      }
      if (flee) flee.left = Math.max(0, flee.left - dt);
    }
  life.scenes.step(
    dt,
    life.movers,
    life.tilePointer || life.bolts.size
      ? { ...env, cursorCatFlee: (m: Mover) => life.fleeing(m) }
      : (env ?? {}),
    near,
    shows,
    guard,
    (m) => life.offsetOf(m),
    walkDistance,

    pass?.owns,
    life.inspected,
    env?.diagnostics,
  );
  const momentView = pass?.momentView;
  for (const m of life.scenes.cursorAdmissions)
    life.pointerEvents.push({ owner: m, mood: 'relaxed' });
  for (const stall of life.scenes.tarpsMoved)
    if (speaksUp(stall.rank, stall.tarp!.out))
      life.requestEmoji(
        stall,
        'person',
        stall.tarp!.out ? 'tarp' : 'cleared',
        env?.emojiTime?.clock ?? clock,
      );
  life.momentHost.step(
    dt,
    momentView?.zoom ?? (!shows || shows('person') ? MOMENTS.zoom : 0),
    env,
    pass?.owns ? (x, y) => (!near || near(x, y)) && pass.owns!({ x, y }) : near,
    guard,
    momentView?.cellWidth ?? 0,
    momentView?.cellAspect ?? DEFAULT_CELLS.aspect,
    life.inspected,
  );
  if (!shows || shows('person')) lookAbout(life, dt, clock, guard, near, pass?.owns);
  const emojiEnv = env ?? { rain: 0, clock };
  const emojiZoom = momentView?.zoom ?? (!shows || shows('person') ? MOMENTS.zoom : 0);
  const observing = life.emoji.observes(emojiZoom);
  if (life.inspected) endFlash(life.inspected);
  // Headlights blink also where no bubbles show.
  const night = headlightsOn(env?.sunAltitude) ? clock : undefined;
  const overtaking =
    observing || night !== undefined
      ? life.overtakes.drain(emojiEnv.emojiTime?.clock ?? clock, night)
      : [];
  if (observing) {
    for (const flock of life.startled) life.birdEmojiOwners.add(flock);
    const now = emojiEnv.emojiTime?.clock ?? clock;
    for (const { owner, mood, after } of overtaking)
      life.requestEmoji(owner, 'driver', mood, now, EMOJI.duration, after);
    for (const { owner, mood, after } of life.humps?.drain() ?? [])
      life.requestEmoji(owner, 'driver', mood, now, EMOJI.duration, after);
    life.emoji.step(
      dt,
      emojiZoom,
      emojiEnv,
      life.emojiObservations(emojiEnv, near, pass?.owns),
      life.scenes.purchaseCompletions,
      life.momentHost.voiceCompletions,
      life.startled,
      life.pointerEvents,
      life.tapRequests?.drain(
        emojiEnv.emojiTime?.clock ?? clock,
        (owner) => {
          const out = (m: { x: number; y: number }) =>
            m === owner && (!near || near(m.x, m.y)) && (!pass?.owns || pass.owns(m));
          return (
            life.emojiInputs.some((o) => o.owner === owner && o.eligible) ||
            life.movers.some((m) => (!!m.train || m.kind === 'boat') && out(m)) ||
            life.parked.some(out)
          );
        },
        (owner) => life.momentHost.speaking(owner),
      ),
    );
    for (const flock of life.birdEmojiOwners) {
      const track = life.emoji.memory.get(flock);
      if (!track?.edges.has('scared') && !track?.group) life.birdEmojiOwners.delete(flock);
    }
  } else {
    life.emoji.step(dt, emojiZoom, emojiEnv, []);
    life.tapRequests?.clear();
    life.overtakes.clear();
    life.humps?.drain();
    clearBirdEmojiOwners(life);
  }
  life.startled.length = 0;
  life.pointerEvents.length = 0;
  // Inputs are borrowed only for this observer call; do not retain actor references.
  releaseEmojiInputs(life);
  const table = pass?.junctions ?? life.localJunctions;
  let rushing = reconcileRush(life);
  if (!pass) life.prepareLocalTraffic(table, clock, shows, near, env);
  const speeds = life.followLimits(dt, table, env?.diagnostics);
  if (guard) terminalLimits(life, speeds);
  // Scenes can begin/end visits in this step. Share the main loop's eligibility after that.
  captureEffects(life, clock, dt, env, shows, near, pass, gustAt);
  life.minutes = env?.minutes;
  lookAhead(life, dt, env?.minutes);
  life.prepareRecovery();
  const trains = pass?.trains ?? trainLimits([life], dt);
  if (!pass?.trains && life.railCrossings.crossings.length) crossingStates([life]);
  const limit = { target: 0, cap: Infinity };
  let recoveredLines = pass?.recoveredLines;
  // Walkers get a chance to clear a crossing; waiting traffic wins ties among cars.
  const order = movementOrder(life);
  const motionTrial: { origin?: Pose; varies?: boolean } = {};
  let terrainRejected = false;
  const rejected = (reason: ContinuityRejection) => {
    terrainRejected ||= reason === 'terrain';
  };
  const physicalGuard = guard ?? life.standaloneGround;
  const fitsGround: GroundGuard = pass?.boatGuard
    ? (owner, before, reserve, reject) =>
        'kind' in owner && owner.kind === 'boat' && owner.boatShift !== undefined
          ? pass.boatGuard!(owner, before as Mover | undefined)
          : physicalGuard(owner, before, reserve, reject)
    : physicalGuard;
  let livePedestrians = pass?.pedestrians;

  // Scene visitors drop runs; other frozen runners keep their timer. Resumed runs share
  // the cap in stable mover order.
  let running = 0;
  for (let i = 0; i < life.movers.length; i++) {
    const m = life.movers[i]!;
    if ((m.run ?? 0) <= 0) continue;
    else if (life.scenes.visits.has(m)) stopRun(life, m);
    else if (life.eligible[i]) {
      if (running < RUN.maxPerTile) running++;
      else stopRun(life, m);
    }
  }
  if (!shows || shows('dog')) life.petCompany.look(dt, life.movers, life.eligible);
  for (let slot = 0; slot < life.movers.length; slot++) {
    const i = order?.[slot] ?? slot,
      m = life.movers[i]!;
    if (life.inspected === m) {
      env?.diagnostics?.eligible(m, m.kind);
      env?.diagnostics?.hold(m, 'inspection');
      continue;
    }
    if (env?.still?.has(m)) {
      m.v = 0;
      continue;
    }
    if (!life.eligible[i]) continue;
    env?.diagnostics?.eligible(m, m.kind);
    if (m.kind === 'person' && life.scenes.cursorHolding(m)) {
      m.waiting = 0;
      if (m.v) m.v = 0;
      running -= Number(stopRun(life, m));
      env?.diagnostics?.hold(m, 'pause');
      continue;
    }
    if (isWalker(m.kind) && life.scenes.yieldStep(m, dt, guard, walkDistance, pass?.owns)) continue;
    const maneuver = m.vehicle && life.recoveryLeaders.get(m.line);
    if (
      maneuver &&
      maneuver !== m &&
      maneuver.dir !== m.dir &&
      makesRoom(life, maneuver) &&
      Math.hypot(m.x - maneuver.x, m.y - maneuver.y) <
        ((VEHICLES[m.vehicle!].length + VEHICLES[maneuver.vehicle!].length) / 2 + 2) * life.perMeter
    ) {
      // The opposed actor retains its route while the selected recovery makes
      // room to rotate; advancing into the vacated retreat space would cancel it.
      m.v = 0;
      continue;
    }
    let intentionalHold = false;
    let turnsBack = false;
    if (m.kind === 'vehicle') {
      if (!life.scenes.held(m)) life.updateFilter(i, table, clock);
      if (m.vehicle) {
        limit.target =
          m.maneuver?.corridor !== undefined
            ? Math.min(speeds[i]!, filterCap(life, m, clock))
            : speeds[i]!;
        limit.cap = life.caps[i]!;
        life.scenes.limit(m, dt, kinematicsOf(m.vehicle).brake * life.perMeter, limit);
        if (m.emergency?.target) {
          const stop = life.emergencyArrival(m);
          if (stop) {
            const room = Math.max(0, stop.remaining) * life.perMeter;
            limit.target = Math.min(
              limit.target,
              stopBefore(room, 0, kinematicsOf(m.vehicle).brake * life.perMeter),
            );
            limit.cap = Math.min(limit.cap, room / dt);
            if (
              stop.remaining < EMERGENCY.approachM &&
              !stop.later &&
              Math.abs(stop.curb - life.offsetOf(m)) > EMERGENCY.curbToleranceM
            )
              limit.target = Math.min(limit.target, 1.2 * life.perMeter);
          }
        }
        const clearing = life.clearingJunctions;
        clearing.clear();
        for (const r of table.holds(m))
          if (r.inside && r.since !== undefined && r.authorizedOutside)
            clearing.add(r.movement.key);
        if (isUrgent(m))
          for (const r of table.holds(m)) {
            if (!r.authorizedOutside || r.since === undefined || !table.canEnter(m, r.movement.key))
              continue;
            clearing.add(r.movement.key);
            const path = r.movement;
            for (const key of life.signals.controllerKeys(path)) clearing.add(key);
            if (
              !life.signals.allows(
                m,
                path.entry?.x ?? path.junction.x,
                path.entry?.y ?? path.junction.y,
                clock,
                Math.max(0, path.ahead),
                path,
              )
            ) {
              const at = tileToLngLat(life.tile, path.junction),
                old = creepOf(m) ?? [];
              if (
                !old.some(
                  (p) => Math.abs(p.at[0] - at[0]) < 1e-9 && Math.abs(p.at[1] - at[1]) < 1e-9,
                )
              )
                setCreep(m, [
                  ...old,
                  {
                    at,
                    out: [path.outHx, path.outHy],
                    radiusM: Math.max(
                      path.junction.radius / life.perMeter,
                      life.signals.controllerRadius(path),
                    ),
                  },
                ]);
              limit.target = Math.min(limit.target, EMERGENCY.creepMps * life.perMeter);
              limit.cap = Math.min(limit.cap, EMERGENCY.creepMps * life.perMeter);
            }
          }
        const creep = creepOf(m);
        if (creep) {
          const retained = isUrgent(m)
            ? creep.filter((p) => {
                const center = lngLatToTile(life.tile, ...p.at);
                return life
                  .groundBodies(m)
                  .some((body) =>
                    bodyCorners(body).some(
                      (c) =>
                        ((c.x * life.perMeter - center.x) * p.out[0] +
                          (c.y * life.perMeter - center.y) * p.out[1]) /
                          life.perMeter <=
                        p.radiusM,
                    ),
                  );
              })
            : [];
          if (retained.length) {
            limit.target = Math.min(limit.target, EMERGENCY.creepMps * life.perMeter);
            limit.cap = Math.min(limit.cap, EMERGENCY.creepMps * life.perMeter);
          } else setCreep(m);
        }
        life.lots?.limit(m, dt, kinematicsOf(m.vehicle).brake * life.perMeter, limit);
        const driver = hasTemperament(m) ? life.driver : undefined;
        if (driver) {
          driver.brake = brakeShare(m);
          // Riders watch the light, and are off first.
          driver.reaction = greenReaction(m) * (twoWheels(m) ? FILTER.quick : 1);
        }
        intentionalHold = life.signals.vehicleLimit(
          m,
          dt,
          clock,
          limit,
          clearing,
          env?.diagnostics,
          driver,
        );
        if (life.railCrossings.vehicleLimit(m, dt, limit, env?.diagnostics, life.movers))
          intentionalHold = true;
        if (life.narrows?.vehicleLimit(m, dt, limit, env?.diagnostics)) intentionalHold = true;
        if (life.oncoming.vehicleLimit(m, dt, limit, env?.diagnostics)) intentionalHold = true;
        turnsBack = !!life.wading?.halt(m, dt, limit) && !m.maneuver;
        if (life.detours?.turnsBack(m) || life.oncoming.turnsBack(m)) {
          turnsBack = true;
          intentionalHold = false;
        } else if (life.recoveryApproaches.get(m)?.leaves) intentionalHold = false;
        const stalled = env?.stalled?.get(m);
        if (stalled !== undefined) {
          limit.target = Math.min(limit.target, stalled * life.perMeter);
          // Whoever pushes it steers round what is in its way.
          if (!stalled) intentionalHold = true;
          turnsBack = false;
        }
        const careful = life.signals.mute?.size
          ? life.signals.unlit!.pace(life, m, dt, clock)
          : undefined;
        if (careful !== undefined) limit.target = Math.min(limit.target, careful * life.perMeter);

        speeds[i] = limit.target;
        life.caps[i] = limit.cap;
      } else
        speeds[i] = Math.min(
          speeds[i]!,
          life.scenes.speed(m, dt),
          life.signals.vehicleSpeed(m, dt, clock),
        );
      if (m.swing && (m.swing.left -= dt) <= 0) m.swing = undefined;
      // On its way into a bay or out of one: lots/ moves it.
      if (m.offRoad) {
        m.waiting = 0;
        m.v = 0;
        continue;
      }
      if (life.scenes.held(m) || emergencyParked(m)) {
        m.waiting = 0;
        env?.diagnostics?.hold(m, 'service');
        if (m.vehicle) m.v = 0;
        continue;
      }
    }
    if (m.train) {
      if (m.train.edge) continue;
      if (m.pause > 0) {
        m.v = 0;
        m.pause -= dt;
        continue;
      }
      if (m.train.reverse) {
        reverseTrain(life, m);
        m.v = 0;
        continue;
      }
      const trainLimit = trains.get(m) ?? { target: m.speed, cap: Infinity, station: Infinity };
      if (atStation(life, m, trainLimit.station)) {
        m.pause = between(rng, TRAIN.dwell);
        m.v = 0;
        continue;
      }
      const v = nextSpeed(
        m.v ?? m.speed,
        trainLimit.target,
        trainLimit.cap,
        kinematicsOf('locomotive'),
        life.perMeter,
        dt,
      );
      const moved = moveTrain(life, m, v * dt);
      m.v = m.pause > 0 || m.train.reverse || m.train.edge ? 0 : moved / dt;
      continue;
    }
    if (m.kind === 'dog') {
      const speed =
        m.pointerDog && life.tilePointer
          ? followPointer(life, m, life.tilePointer, fitsGround, dt)
          : dogSpeed(
              life,
              m,
              dt,
              life.canIdle(m) && !life.wades(m) && !((life.tapWake?.get(m) ?? 0) > clock),
              fitsGround,
              env,
            );
      if (speed === undefined) {
        m.waiting = 0;
        continue;
      }
      speeds[i] = speed;
    }
    if (m.kind === 'cat') {
      const pointer = life.tilePointer;
      const bolt = life.bolts.get(m);
      let flee = bolt ?? life.catPointer?.get(m);
      if (pointer && !bolt) {
        const close =
          (m.x - pointer.x) ** 2 + (m.y - pointer.y) ** 2 <
          (POINTER.cat * pointer.cellMeters * life.perMeter) ** 2;
        if (!close && flee && flee.left <= 0) {
          life.catPointer!.delete(m);
          flee = undefined;
        }
        if (close && !flee && (m.pause > 0 || m.grooming) && life.shy(m, env)) {
          flee = { left: POINTER.fleeSeconds };
          (life.catPointer ??= new WeakMap()).set(m, flee);
          life.pointerEvents.push({ owner: m, mood: 'scared' });
        }
      }
      if (flee && flee.left > 0) {
        m.pause = 0;
        m.grooming = false;
        m.beat = m.turning = undefined;
        flee.left = Math.max(0, flee.left - dt);
        if (flee.left === 0) headHome(m);
        if (bolt?.left === 0) {
          life.bolts.delete(m);
          m.pause = STARTLE.cat.wary;
        }
        const from = bolt ? !bolt.off && bolt : pointer;
        if (from && (from.x - m.x) * m.hx + (from.y - m.y) * m.hy > 0) {
          const before = snapshotMover(m);
          life.turnBack(m);
          life.advance(m, 0, false);
          if (!fitsGround(m, before)) {
            restoreMover(m, before);
            // With no room to turn, a clicked one runs on past the click.
            if (!bolt) continue;
          }
        }
        if (bolt) bolt.off = true;
        const pace = bolt ? STARTLE.cat.pace : POINTER.fleePace;
        speeds[i] = m.v = Math.max(m.speed, pace * life.perMeter);
      } else if (m.pointerDog && pointer) {
        const speed = followPointer(life, m, pointer, fitsGround, dt);
        if (speed === undefined) continue;
        speeds[i] = speed;
      } else {
        const idle = life.canIdle(m) && !life.wades(m) && !((life.tapWake?.get(m) ?? 0) > clock);
        const habit = habitOf(life, m, env);
        // Not back past a mouse that is still where it chased the cat from.
        if (flee) habit.turn = false;
        const speed = stepCat(m, dt, idle, life.catRng, life.perMeter, habit);
        if (speed === 'turn') {
          life.turnForHome(m, fitsGround);
          continue;
        }
        if (speed === undefined) continue;
        speeds[i] = speed;
      }
    }
    let stopping = false;
    if (m.kind === 'person') {
      if (m.turning) {
        // Turning round on the spot (`beginTurn`).
        const stands = turnsSharply(m);
        if (stands && m.v) m.v = 0;
        m.turning.left -= dt;
        if (m.turning.left <= 0) m.turning = undefined;
        else if (stands) continue;
      }
      if (life.momentHost.holds(m)) {
        m.waiting = 0;
        env?.diagnostics?.hold(m, 'moment');
        m.pause = Math.max(0, m.pause - dt);
        running -= Number(stopRun(life, m));
        // The last step or two before standing still, and then they turn.
        stopping = (m.v ?? 0) > WALK_PACE.brake * dt * life.perMeter;
        if (!stopping) {
          m.v = 0;
          continue;
        }
      }
      const idle = life.canIdle(m) && !life.wades(m);
      const dash =
        life.scenes.dashPace(m) ??
        ((life.tapDash?.get(m) ?? 0) > clock ? runPace(m, RUN.speed, life.perMeter) : undefined);
      const dashing = dash !== undefined;
      if (!idle || dashing) m.pause = 0;
      if (m.pause > 0) {
        m.waiting = 0;
        env?.diagnostics?.hold(m, 'pause');
        // The last step or two before standing still.
        stopping = (m.v ?? 0) > WALK_PACE.brake * dt * life.perMeter;
        if (!stopping) {
          if (m.v) m.v = 0;
          m.pause -= dt;
          continue;
        }
      }
      const stroll = strolling(life.geo.kinds[m.line]);
      const kind = walkerKind(m, env?.minutes);
      const stops = pauseShare(kind);
      if (stopping) {
        // Neither pauses nor turns back again on the way to a standstill.
      } else if (
        idle &&
        life.walkerRng() < (stroll ? PERSON_PAUSE.stroll : PERSON_PAUSE.chance) * stops * dt
      ) {
        const pause = between(life.walkerRng, PERSON_PAUSE.seconds);
        if (!dashing) {
          m.waiting = 0;
          env?.diagnostics?.hold(m, 'pause');
          m.pause = pause;
          running -= Number(stopRun(life, m));
          stopping = !!m.v;
          if (!stopping) continue;
        }
      } else if (
        idle &&
        life.walkerRng() < (stroll ? PERSON_TURN.stroll : PERSON_TURN.chance) * stops * dt &&
        !dashing &&
        !m.crossingWait?.waiting
      ) {
        running -= Number(stopRun(life, m));
        const previous = snapshotMover(m);
        const heading = facingNow(m);
        life.beginTurn(m);
        life.turnBack(m);
        // The group turns round where it stands: the one on the right is now on the left.
        life.advance(m, 0, false);
        faceGroup(m, m.hx, m.hy, heading);
        if (guard && !guard(m, previous)) restoreMover(m, previous);
      }
      const was = (m.run ?? 0) > 0;
      const sheltered = life.scenes.cursorSheltered(m);
      const randomPace = sheltered
        ? (stopRun(life, m), m.speed)
        : runSpeed(life, m, dt, running < RUN.maxPerTile);
      const pace = dash ?? randomPace;
      running += Number((m.run ?? 0) > 0) - Number(was);
      if (pace !== undefined) speeds[i] = pace;
      const quick = dashing || pace !== undefined;
      if (!quick && kind === 'hurried') speeds[i] = speeds[i]! * hurriedPace(m);
      // Nobody dawdles on a crossing.
      const share =
        quick || !idle || kind === 'hurried'
          ? 1
          : paceShare(m) * (kind === 'family' ? familyPace(m) : 1);
      const behind = quick ? undefined : life.overtaking.of(m)?.pace;
      const target = stopping
        ? 0
        : Math.min(speeds[i]! * share, (behind ?? Infinity) * life.perMeter, life.stride(m));
      speeds[i] =
        easeSpeed(
          (m.v ?? target) / life.perMeter,
          target / life.perMeter,
          dt,
          quick ? WALK_PACE.dash : WALK_PACE.accel,
        ) * life.perMeter;
      m.v = speeds[i];
    }
    const walking = isWalker(m.kind);
    if (walking) {
      if (life.wading && m.kind !== 'person')
        speeds[i] = m.v = Math.min(speeds[i]!, life.stride(m));
      if (m.kind === 'person' && speeds[i]! > 0 && trafficTooClose(life, m, speeds[i]! * dt))
        speeds[i] = m.v = 0;
    }
    if (m.kind === 'boat' && (life.tilePointer || m.boatShift !== undefined)) {
      const p = life.tilePointer,
        pose = life.pose(m);
      const close =
        p &&
        (pose.x - p.x) ** 2 + (pose.y - p.y) ** 2 <
          (POINTER.boat * p.cellMeters * life.perMeter) ** 2;
      const before = { ...m },
        old = m.boatShift ?? 0;
      const side = p ? (p.x - m.x) * -m.hy + (p.y - m.y) * m.hx : 0;
      const target = close ? -(side >= 0 ? 1 : -1) * Math.min(3, p.cellMeters * 2) : 0;
      const shift = old + Math.sign(target - old) * Math.min(Math.abs(target - old), dt * 1.5);
      if (shift !== old) {
        m.boatShift = shift;
        if (!pass?.boatGuard?.(m, before)) {
          if (before.boatShift === undefined) delete m.boatShift;
          else m.boatShift = old;
        } else if (Math.abs(shift) < 1e-9) delete m.boatShift;
      }
      if (close) {
        speeds[i] = Math.min(speeds[i]!, life.perMeter);
        life.caps[i] = Math.min(life.caps[i]!, life.perMeter);
      }
    }
    let seamRoom = Infinity;
    if (m.vehicle) {
      life.motionStats.steps++;
      const seam = pass?.seams?.get(m);
      if (seam) seamRoom = Math.max(0, seam.room);
      if (seam && !seam.crossing)
        speeds[i] = Math.min(
          speeds[i]!,
          approach(seam.room, 0, kinematicsOf(m.vehicle).brake * life.perMeter),
        );
      if (m.kind === 'vehicle') {
        livePedestrians ??= life.standalonePedestrians(shows, near, env);
        let revoked = false;
        for (const r of table.holds(m)) {
          const p = r.movement;
          if (r.inside || r.since === undefined || life.junctionClear(p, livePedestrians, m))
            continue;
          table.revokeGrant(m, p.key);
          capJunction(life, i, p, dt);
          revoked = true;
        }
        if (revoked)
          for (const r of table.holds(m))
            if (!r.inside && !table.canEnter(m, r.movement.key))
              capJunction(life, i, r.movement, dt);
      }
      // Those who push it are all round it.
      if (pedestrianTarget && m.kind === 'vehicle' && !env?.stalled?.has(m)) {
        const decision = pedestrianTarget(m, speeds[i]!);
        speeds[i] = decision.target;
        intentionalHold ||= decision.held;
        if (decision.held) env?.diagnostics?.hold(m, 'signal');
      }

      if (m.v === undefined && (guard || pedestrianTarget || life.scenes.hasCurbScenes))
        m.v = Math.min(m.speed, speeds[i]!, life.caps[i]!);
      if (m.kind === 'vehicle') {
        const was = (m.rush ?? 0) > 0;
        const openRoad =
          !was &&
          rushing < DRIVE.rush.maxPerTile &&
          Math.min(speeds[i]!, life.caps[i]!) + 1e-8 * life.perMeter >= cruiseOf(life, m);
        life.rushTick(m, dt, openRoad);
        rushing += Number((m.rush ?? 0) > 0) - Number(was);
        // New starts keep this step's traffic limits; expiry eases back immediately.
        if (was && (m.rush ?? 0) <= 0) speeds[i] = Math.min(speeds[i]!, cruiseOf(life, m));
      }
      const next = nextSpeed(
        m.v ?? m.speed,
        speeds[i]!,
        Infinity,
        kinematicsOf(m.vehicle),
        life.perMeter,
        dt,
        hasTemperament(m)
          ? launchAccel(m, kinematicsOf(m.vehicle).accel, (m.v ?? m.speed) / life.perMeter)
          : undefined,
      );
      if (life.caps[i]! + 1e-9 < next) life.motionStats.hardCaps++;
      speeds[i] = Math.min(next, life.caps[i]!);
      speeds[i] = Math.min(speeds[i], seamRoom / dt);
    }
    let distance = speeds[i]! * dt;
    if (pass?.recoveredNow?.has(m)) {
      m.v = 0;
      continue;
    }
    const turning = life.recoveryApproaches.get(m);
    // As long as it is kept from making that room, others may pass.
    if (turning) turning.held = intentionalHold;
    if (turnsBack || turning) {
      // Retain the selected retreat instead of returning to the blocked nose
      // between attempts. Signal/service holds freeze it. A following cap
      // limits forward travel, while this already selected retreat stays swept.
      if (guard && m.speed > 0 && !intentionalHold && !pass?.recoveryAttempts?.has(m)) {
        recoveredLines ??= new Set();
        if (life.recoverVehicle(m, guard, table, recoveredLines, pass?.owns, dt)) {
          pass?.recovered?.(m);
          env?.diagnostics?.recovery(m, 'vehicle');
          life.wading?.turned(m);
          life.oncoming.turned(m);
          // A driver minds it who has to turn round for the water.
          const mood = turnsBack && turnedBy(m);
          if (mood && env?.emojiTime)
            life.requestEmoji(m, 'driver', mood, env.emojiTime.clock, 2.5, 0, 5, true);
        }
      }
      m.v = 0;
      continue;
    }
    life.enteredExits.clear();
    if (m.kind === 'vehicle') {
      tickRoadTimers(life, m, dt);
      // Nor does one that is pushed change lanes or overtake.
      const pushed = !!env?.stalled?.has(m);
      updateLane(life, i, dt, table, intentionalHold || pushed);
      if (!pushed || m.maneuver) life.passing.update(i, dt, table);
    }
    // What caps its step does so along the route.
    const inner =
      m.vehicle && distance > 0
        ? innerPace(life, m, distance, Math.min(life.caps[i]! * dt, seamRoom) / distance)
        : 1;
    const swung = Math.min(1, inner);
    // Unguarded craft have no rejected trials; avoid allocating rollback snapshots for them.
    if (
      m.vehicle &&
      (!guard || m.kind !== 'vehicle') &&
      !m.maneuver &&
      !m.latYaw &&
      m.boatShift === undefined
    ) {
      const ending = m.d + distance * inner >= segment(life, m.from, m.from + m.dir) && {
        ...life.pose(m),
      };
      m.v =
        distance === 0 && m.v === 0
          ? 0
          : life.advance(m, distance * inner, true, life.enteredExits) / inner / dt;
      if (ending) comeAbout(life, m, ending);
      m.waiting = 0;
      continue;
    }
    // A trial may re-seat a group: held by a moment, or turning round at the end of its line.
    const reseats =
      walking &&
      (!!m.momentFacing ||
        ((m.group?.length ?? 1) > 1 &&
          m.d + distance >= segment(life, m.from, m.from + m.dir) - 1e-9));
    const before = reseats ? snapshotMover(m) : { ...m };
    const backing = m.kind === 'vehicle' && (before.roadBackoff ?? 0) > 0;
    motionTrial.origin = undefined;
    motionTrial.varies = undefined;
    const restoreBlock = m.kind === 'vehicle' ? life.blockedRestoration.get(m) : undefined;
    if (
      restoreBlock &&
      (m.roadShift === undefined ||
        m.line !== restoreBlock.line ||
        m.dir !== restoreBlock.dir ||
        (m.x - restoreBlock.x) * restoreBlock.hx + (m.y - restoreBlock.y) * restoreBlock.hy >=
          ((m.vehicle ? VEHICLES[m.vehicle].length : 0) + FOLLOW.minGap) * life.perMeter)
    )
      life.blockedRestoration.delete(m);
    const parking = m.emergency?.target && life.emergencyArrival(m);
    const curbTarget =
      parking && parking.remaining < EMERGENCY.approachM && !parking.later
        ? parking.curb - (life.offsetOf(m) - (m.roadShift ?? 0))
        : // One that steers out round somebody gets past them first.
          life.urgentCount &&
            life.emergencyOffsets.has(m) &&
            !(m.siren === 'on' && m.roadSteering !== undefined)
          ? life.emergencyOffsets.get(m)! - (life.offsetOf(m) - (m.roadShift ?? 0))
          : undefined;
    if (
      curbTarget !== undefined &&
      !life.cornerWithin(m, m.from, m.d) &&
      !life.cornerWithin(m, m.from + m.dir, segment(life, m.from, m.from + m.dir) - m.d)
    ) {
      const old = m.roadShift ?? 0;
      const change = steerShift(
        life,
        m,
        before,
        distance / life.perMeter,
        curbTarget - old,
        (isUrgent(m) ? MAKE_WAY.lateral : ROAD_AVOID.restore) * dt,
      );
      if (change) m.roadShift = old + change;
    } else if (
      m.kind === 'vehicle' &&
      !m.maneuver &&
      m.roadSteering !== undefined &&
      !backing &&
      distance > 0 &&
      !life.cornerWithin(m, m.from, m.d) &&
      !life.cornerWithin(m, m.from + m.dir, segment(life, m.from, m.from + m.dir) - m.d)
    ) {
      // Drive out on full lock: slowly enough that the heading's limit, not its speed, decides.
      distance = Math.min(distance, (ROAD_AVOID.steer / ROAD_AVOID.slope) * dt * life.perMeter);
      m.roadShift = steerOut(life, m, before, m.roadSteering, distance / life.perMeter, dt);
    } else if (
      m.kind === 'vehicle' &&
      !m.maneuver &&
      m.speed > 0 &&
      m.roadShift !== undefined &&
      m.roadSteering === undefined &&
      !life.blockedRestoration.has(m) &&
      !life.cornerWithin(m, m.from, m.d) &&
      !life.cornerWithin(m, m.from + m.dir, segment(life, m.from, m.from + m.dir) - m.d)
    ) {
      m.roadShift += steerShift(
        life,
        m,
        before,
        distance / life.perMeter,
        -m.roadShift,
        ROAD_AVOID.restore * dt,
      );
      if (Math.abs(m.roadShift) < 1e-8 && m.roadYaw === undefined) m.roadShift = undefined;
    }
    const steering = m.kind === 'vehicle' && (!!before.maneuver || before.latYaw !== undefined);
    const passing = m.kind === 'person' ? life.overtaking.of(m) : undefined;
    const home = walking ? (passing?.offset ?? homeOffset(m, life.geo.widths[m.line] || 4)) : 0;
    let drift = 0;
    if (walking) {
      if (m.momentFacing) headFor(m, m.hx, m.hy);
      // Waiting at a crossing or just refused a place, they keep where they are on the line.
      if (!m.crossingWait && !((m.walked ?? 0) < (m.laneHeld ?? 0))) {
        drift = lateralStep(
          m.avoid ?? 0,
          home,
          distance / life.perMeter,
          passing?.offset === undefined ? undefined : OVERTAKE.restore,
        );
        if (drift) m.avoid = (m.avoid ?? 0) + drift;
      }
    }
    const restored =
      m.kind === 'vehicle' && before.roadShift !== m.roadShift
        ? Math.abs(life.offsetOf(m) - life.offsetOf(before, m)) * life.perMeter
        : drift * life.perMeter;
    const available = Math.sqrt(Math.max(0, distance * distance - restored * restored));
    const forwardDistance =
      (steering ? steerForward(life, m, before, available) : available) * inner;
    let moved =
      distance === 0 && m.vehicle && m.v === 0
        ? 0
        : life.advance(m, forwardDistance, true, life.enteredExits);
    if (steering) steerMoved(life, m, before, moved);
    if (
      guard &&
      m.kind === 'vehicle' &&
      (m.roadShift !== undefined ||
        m.curveLengthM !== undefined ||
        (motionTrial.varies ??= life.offsetVaries(before, distance / life.perMeter))) &&
      m.line === before.line &&
      m.from === before.from &&
      m.dir === before.dir
    ) {
      const origin = (motionTrial.origin ??= life.pose(before, undefined, m));
      for (let retry = 0; retry < 3; retry++) {
        const pose = life.pose(m);
        const travel = Math.hypot(pose.x - origin.x, pose.y - origin.y);
        if (travel <= distance + 1e-8 * life.perMeter || travel === 0) break;
        m.d = before.d + ((m.d - before.d) * distance) / travel;
        life.advance(m, 0, false);
        moved = Math.max(0, m.d - before.d);
        if (steering) steerMoved(life, m, before, moved);
      }
    }
    let curveForward = 0;
    terrainRejected = false;

    if (m.kind === 'vehicle' || walking) {
      trialYaw(life, m, before, moved, drift);
      // A committed reverse doesn't probe forward: the room it just made would cancel it.
      let fits =
        !backing &&
        life.motionFits(m, before, distance, dt, !!guard, fitsGround, rejected, motionTrial);
      // A parked vehicle won't go away either.
      terrainRejected ||= !fits && !backing && !walking && !!guard?.parkedAhead?.(m);
      const forwardTerrainRejected = terrainRejected;
      if (!fits && m.kind === 'vehicle' && guard?.eventDenied?.(m)) {
        // A live street closure is deliberate. Stop at its checked edge
        // instead of creeping sideways or entering blocked-road recovery.
        restoreMover(m, before);
        m.v = 0;
        env?.diagnostics?.tag(m, 'eventClosure');
        continue;
      }
      if (!fits && !backing && distance > 0 && guard?.contact) {
        const trial = snapshotMover(m);
        restoreMover(m, before);
        guard.contact(m, trial);
        // It may be the one that has to back up.
        const { roadBackoff } = m;
        restoreMover(m, trial);
        if (roadBackoff !== undefined) before.roadBackoff = m.roadBackoff = roadBackoff;
      }
      const correctingCurve =
        m.curveLengthM !== undefined &&
        m.curveCorner !== undefined &&
        m.vehicle &&
        (m.v ?? m.speed) < m.speed / 2 &&
        ((matchesCurve(life, m, before.from) &&
          life.cornerWithin(before, before.from, before.d, m)) ||
          (matchesCurve(life, m, before.from + before.dir) &&
            life.cornerWithin(
              before,
              before.from + before.dir,
              segment(life, before.from, before.from + before.dir) - before.d,
              m,
            )));
      if (!fits || correctingCurve) {
        if (!fits && !backing && m.kind === 'vehicle') {
          // Keep the checked bypass until its complete footprint has departed
          // this rejection. Recentering then uses the ordinary swept guard.
          life.blockedRestoration.set(m, {
            line: before.line,
            dir: before.dir,
            x: before.x,
            y: before.y,
            hx: before.hx,
            hy: before.hy,
          });
        }
        const ordinary = fits ? { ...m } : undefined,
          ordinaryMoved = moved;
        fits = false;
        // Vehicles creep; walkers also step aside, preferring the same side on successive
        // steps so detours don't oscillate. Each try is [side, share of the step].
        let tries = [
          [0, 0.5],
          [0, 0.25],
        ];
        if (m.kind === 'vehicle' && before.roadShift !== undefined) tries.unshift([0, 1]);
        let limit = 0;
        /** How fast somebody blocked steps aside, m/s: slower in water. */
        let aside = 1.5;
        const steeringSpeed = Math.min(ROAD_AVOID.steer, m.speed / life.perMeter / Math.SQRT2);
        if (
          m.kind === 'vehicle' &&
          !before.maneuver &&
          !backing &&
          m.vehicle &&
          life.curvable[m.line] &&
          distance > 1e-8 * life.perMeter &&
          !intentionalHold &&
          life.scenes.transferable(m)
        ) {
          const vertex = life.cornerWithin(before, before.from, before.d, m)
              ? before.from
              : before.from + before.dir,
            corner = {
              x: life.geo.coords[vertex * 2]!,
              y: life.geo.coords[vertex * 2 + 1]!,
            },
            length =
              !before.curveCorner ||
              (before.curveCorner.x === corner.x && before.curveCorner.y === corner.y)
                ? (before.curveLengthM ?? FILLET.maxM)
                : FILLET.maxM,
            shape = life.corner(before, vertex, m),
            // Short mapped segments can cap the arc below its retained maximum.
            // Start at that cap so accepted retries actually change the physical pose.
            effective =
              shape &&
              (vertex === before.from
                ? before.d <= shape.after
                : segment(life, before.from, before.from + before.dir) - before.d <=
                  shape.before) &&
              Math.min(length, Math.min(shape.before, shape.after) / life.perMeter);
          if (effective && effective > 2) {
            const oldPose = (motionTrial.origin ??= life.pose(before, undefined, m));
            for (const share of [1, 0.25]) {
              restoreMover(m, before);
              m.curveLengthM = Math.max(2, effective - dt * steeringSpeed);
              m.curveCorner = corner;
              moved = life.advance(m, distance * share * swung, true, life.enteredExits);
              trialYaw(life, m, before, moved);
              const pose = life.pose(m),
                spec = VEHICLES[m.vehicle];
              const cornerTravel =
                Math.hypot(pose.x - oldPose.x, pose.y - oldPose.y) +
                (Math.hypot(pose.hx - oldPose.hx, pose.hy - oldPose.hy) *
                  Math.hypot(spec.length, spec.width) *
                  life.perMeter) /
                  2;
              if (
                cornerTravel > 1e-8 * life.perMeter &&
                cornerTravel <= distance * share + dt * steeringSpeed * life.perMeter + 1e-8 &&
                bodyCentresOwned(life, m, pass?.owns) &&
                life.motionFits(m, before, distance, dt, !!guard, fitsGround, rejected, motionTrial)
              ) {
                fits = true;
                curveForward = Math.max(
                  0,
                  (pose.x - oldPose.x) * pose.hx + (pose.y - oldPose.y) * pose.hy,
                );
                break;
              }
            }
          }
        }
        if (!fits && ordinary) {
          restoreMover(m, ordinary);
          moved = ordinaryMoved;
          fits = true;
        }
        if (walking) {
          // Mapped sidewalk/path widths bound detours; unmeasured paths retain 1.5 m.
          const width = m.kind === 'dog' || m.kind === 'cat' ? animalSize(m.kind).width : 1;
          limit = Math.max(0, (life.geo.widths[m.line] || 4) / 2 - width / 2);
          const from = (before.avoid ?? 0) - home;
          // Past a wall or a curb they move in along the line; past each other, out from home.
          const side =
            forwardTerrainRejected && Math.abs(before.avoid ?? 0) > 0.05
              ? -Math.sign(before.avoid!)
              : (passing?.side ?? (Math.abs(from) > 0.05 ? Math.sign(from) : 1));
          tries = [
            [side, 0.5],
            [0, 0.5],
            [0, 0.25],
            [side, 0],
            [-side, 0.5],
            [-side, 0],
          ];
          // Refused only the way back to their own place: walk on at full pace beside it.
          if (drift) tries.unshift([0, 1]);
          aside = Math.min(aside, life.stride(m) / life.perMeter);
        } else if (
          m.kind === 'vehicle' &&
          (!before.maneuver || backing) &&
          m.vehicle &&
          (distance > 1e-8 * life.perMeter || backing) &&
          !intentionalHold &&
          life.scenes.transferable(m)
        ) {
          const side = before.roadSteering ?? (Math.sign(before.roadShift ?? 0) || -1);
          // Only fixed ground calls for reversing; other traffic gets waited out.
          tries = backing
            ? [[0, -1]]
            : [[side, 0.5], [-side, 0.5], ...tries, ...(forwardTerrainRejected ? [[0, -1]] : [])];
        }
        for (const [side, share] of tries) {
          if (fits) break;
          restoreMover(m, before);
          if (walking) {
            const was = before.avoid ?? 0;
            m.avoid = Math.max(
              Math.min(was, -limit),
              Math.min(Math.max(was, limit), was + side! * dt * aside),
            );
            drift = m.avoid - was;
            if (share === 0 && !drift) continue;
            m.walked = (m.walked ?? 0) + (distance * share!) / life.perMeter;
          } else if (side) {
            m.roadShift = steerOut(
              life,
              m,
              before,
              side as 1 | -1,
              (distance * share!) / life.perMeter,
              dt,
            );
            const lateral = Math.abs(life.offsetOf(m) - life.offsetOf(before, m));
            if (lateral < 1e-8 || lateral > dt * steeringSpeed + 1e-8) continue;
          }
          if (!walking && share! < 0) {
            const retreat = reverse(
              life,
              m,
              dt *
                life.perMeter *
                swung *
                Math.min(ROAD_AVOID.reverse, m.speed / life.perMeter / Math.SQRT2),
            );
            if (retreat <= 1e-8 * life.perMeter || life.railCrossings.backsOnto(m)) continue;
            life.advance(m, 0, false);
            moved = -retreat;
            if (steering) steerMoved(life, m, before, moved);
          } else {
            const portion = distance * share! * swung;
            moved = life.advance(
              m,
              steering ? steerForward(life, m, before, portion) : portion,
              true,
              life.enteredExits,
            );
            if (steering) steerMoved(life, m, before, moved);
          }
          trialYaw(life, m, before, moved, drift);
          // One whose middle is past the tile's edge already may still get out of someone's way.
          if (
            !walking &&
            (side || share! < 0) &&
            !bodyCentresOwned(life, m, pass?.owns) &&
            (side || bodyCentresOwned(life, before, pass?.owns))
          )
            continue;
          if (
            (fits = life.motionFits(
              m,
              before,
              distance,
              dt,
              !!guard,
              fitsGround,
              rejected,
              motionTrial,
            ))
          ) {
            if (walking && share === 1) m.laneHeld = (before.walked ?? 0) + WALK_LANE.holdM;
            if (!walking && side) m.roadSteering = side as 1 | -1;
            if (!walking && share! < 0)
              commitBackoff(life, m, before, -moved / life.perMeter, fitsGround);
            break;
          }
        }
      }
      if (!fits) {
        restoreMover(m, before);
        moved = 0;
        // Nowhere left to reverse into: steer out from here with the room it made.
        if (backing) {
          life.cornered.set(m, life.time);
          life.turnsAfter.delete(m);
          makeRoomBehind(life, i);
          if (guard?.makeRoomBehind) {
            reverse(life, m, FOLLOW.minGap * life.perMeter);
            life.advance(m, 0, false);
            guard.makeRoomBehind(m);
            restoreMover(m, before);
          }
          m.roadBackoff = undefined;
        }
      } else if (m.kind === 'vehicle') clearPastCurve(life, m);
      if (m.kind === 'vehicle') finishLateral(life, m, before);
      if (walking && fits) {
        m.walked = (before.walked ?? 0) + Math.max(0, moved) / life.perMeter;
        // Nobody is carried sideways through the water: that takes steps as well.
        if (drift && moved <= 0 && life.wades(m)) m.walked += Math.abs(drift);
        const rest = elderRest(m, before.walked ?? 0, m.walked);
        if (rest && life.canIdle(m)) m.pause = Math.max(m.pause, rest);
      }
      if (m.kind === 'vehicle' && !intentionalHold) {
        const refused = distance > 1e-8 * life.perMeter && (!fits || moved <= distance * 1e-6);
        // A recovery's forward run still hasn't passed what stopped it, so it keeps counting.
        const unresolved = distance > 1e-8 * life.perMeter && life.blockedProgress.has(m);
        m.terrainWait =
          (refused && terrainRejected) || ((unresolved || backing) && before.terrainWait)
            ? (before.terrainWait ?? 0) + dt
            : undefined;
        m.guardWait =
          refused || (unresolved && before.guardWait) ? (before.guardWait ?? 0) + dt : undefined;
        // Pinned beside something on its way into a junction, a vehicle between lanes can't
        // move until that body leaves, which its own grant may be preventing. It gives up its
        // place in the queue and goes after it; if the other is waiting on it regardless, it
        // backs up out of the way.
        if (before.roadBackoff !== undefined && m.roadBackoff === undefined)
          // Having reversed, it tries again from scratch.
          m.guardWait = undefined;
        else if (pinned(life, m)) {
          // Whoever is in a box keeps it: others would drive into it there.
          for (const r of [...table.holds(m)]) if (!r.inside) table.release(m, r.movement.key);
          if (m.roadBackoff === undefined && m.guardWait! >= 2 * LANE.yieldAfter)
            m.roadBackoff = ROAD_AVOID.room;
        }
        // Fixed ground won't move: stop reserving the lane and recover like any blocked vehicle.
        if (m.maneuver && (m.terrainWait ?? 0) >= LANE.yieldAfter) abandonManeuver(life, m);
        // Pinned both ways: whoever queued up behind backs off to give it room.
        if (!fits && !m.maneuver && (m.terrainWait ?? 0) >= LANE.yieldAfter)
          makeRoomBehind(life, i);
        // Two that have got caught on each other rub past as well.
        if (Math.max(m.terrainWait ?? 0, m.guardWait ?? 0) >= SQUEEZE.after) life.squeezes.add(m);
        else if (
          fits &&
          life.squeezes.has(m) &&
          !touchesTerrain(life, m) &&
          !guard?.parkedAhead?.(m, true)
        )
          life.squeezes.delete(m);
      }
      const commanded = distance;
      let ordinaryForward = false;
      if (!guard) {
        m.waiting =
          !intentionalHold &&
          commanded > 1e-8 * life.perMeter &&
          Math.max(moved, curveForward) < commanded * 0.25
            ? (before.waiting ?? 0) + dt
            : 0;
      } else if (!intentionalHold && commanded > 1e-8 * life.perMeter) {
        let progress = life.blockedProgress.get(m);
        const afterPose =
          fits && progress && (walking || m.kind === 'vehicle') ? life.pose(m) : undefined;
        const previousPose = afterPose && (motionTrial.origin ?? life.pose(before, undefined, m));
        const forward =
          afterPose && previousPose
            ? (afterPose.x - previousPose.x) * m.hx + (afterPose.y - previousPose.y) * m.hy
            : 0;
        if (
          progress &&
          m.kind === 'vehicle' &&
          moved > commanded * 0.25 &&
          forward >= commanded * 0.25 &&
          m.hx * progress.hx + m.hy * progress.hy < 0.95
        ) {
          // Accepted forward travel after a mapped turn changes route intent.
          // Keep its blockage age until half a metre in that new direction;
          // refused, sideways-only and backward trials cannot rearm recovery.
          progress.x = previousPose!.x;
          progress.y = previousPose!.y;
          progress.hx = m.hx;
          progress.hy = m.hy;
        }
        if (
          progress &&
          walking &&
          forward >= commanded * 0.25 &&
          ((!progress.ordinary &&
            !life.walkerRecoveryProgress.has(m) &&
            m.hx * progress.hx + m.hy * progress.hy < 0) ||
            // Round a corner, or let off elsewhere, the old way measures nothing.
            (legOf(m) !== progress.leg && legOf(m) !== -progress.leg))
        ) {
          // An accepted ordinary reversal changes route intent. Keep the
          // blockage age until half a metre of checked new forward travel.
          progress.x = previousPose!.x;
          progress.y = previousPose!.y;
          progress.hx = m.hx;
          progress.hy = m.hy;
          progress.leg = legOf(m);
          progress.ordinary = true;
        }
        ordinaryForward =
          !!progress?.ordinary &&
          m.hx * progress.hx + m.hy * progress.hy > 0.95 &&
          forward >= commanded * 0.25;
        if (
          !progress &&
          (m.roadSteering !== undefined || Math.max(moved, curveForward) < commanded * 0.25)
        ) {
          const pose = life.pose(before, undefined, m);
          progress = { x: pose.x, y: pose.y, hx: before.hx, hy: before.hy, leg: legOf(before) };
          life.blockedProgress.set(m, progress);
        }
        const pose = progress && (afterPose ?? life.pose(m));
        if (
          progress &&
          pose &&
          (pose.x - progress.x) * progress.hx + (pose.y - progress.y) * progress.hy <
            0.5 * life.perMeter
        ) {
          m.waiting = (before.waiting ?? 0) + dt;
        } else {
          m.waiting = 0;
          if (progress) life.blockedProgress.delete(m);
          life.fixedStops.delete(m);
          if (m.roadSteering !== undefined) m.roadSteering = undefined;
        }
      } else m.waiting = before.waiting ?? 0;

      if (m.kind === 'person' && moved <= 0)
        m.v = Math.min(m.v ?? 0, m.speed * WALK_PACE.blockedShare);
      const walledIn =
        forwardTerrainRejected &&
        // Someone to one side of the line still has its middle to walk on.
        !(walking && fits && Math.abs(before.avoid ?? 0) > 0.05) &&
        !(walking && fits && moved >= distance * 0.75) &&
        (m.turnedAt === undefined || (m.walked ?? 0) - m.turnedAt >= WALK_RECOVERY.terrainMinWalkM);
      if (
        (m.kind === 'person' || m.kind === 'dog') &&
        !m.crossingWait?.waiting &&
        (m.waiting >= WALK_RECOVERY.blockedTurnSeconds ||
          (m.kind === 'person' && walledIn && !m.momentFacing)) &&
        !life.walkerRecoveryProgress.has(m) &&
        !ordinaryForward &&
        recoverySearchReady(life, m, dt)
      ) {
        const accepted = snapshotMover(m);
        // Replace an unpublished sideways-only trial rather than adding a
        // retreat to a frame whose translation budget it already consumed.
        const snapshot = moved <= 1e-8 * life.perMeter ? snapshotMover(before) : accepted;
        snapshot.waiting = accepted.waiting;
        restoreMover(m, snapshot);
        const guardBefore = snapshot;
        const at = life.pose(snapshot, undefined, m),
          start = life.pose(before, undefined, m);
        const remaining = Math.max(0, speeds[i]! * dt - Math.hypot(at.x - start.x, at.y - start.y));
        let recovered = false;
        let lastRetreat = -1;
        for (const metres of RECOVERY.walkerRetreats) {
          const retreat = Math.min(metres * life.perMeter, remaining);
          if (retreat === lastRetreat) continue;
          lastRetreat = retreat;
          restoreMover(m, snapshot);
          // Just past the outside of a corner `d` is below 0, where turning in place still works.
          if (retreat > 0 && retreat > m.d) continue;
          m.d -= retreat;
          life.advance(m, 0, false);
          if (retreat && !fitsGround(m, guardBefore, false)) continue;
          const retreated = snapshotMover(m);
          const heading = facingNow(m);
          life.beginTurn(m);
          life.turnBack(m);
          life.advance(m, 0, false);
          faceGroup(m, m.hx, m.hy, heading);
          if (fitsGround(m, retreated)) {
            m.walked = (snapshot.walked ?? 0) + retreat / life.perMeter;
            recovered = true;
            break;
          }
        }
        if (!recovered && m.kind === 'person') {
          // A curbside walker can back away while retaining its physical facing,
          // then take the guarded rotation once there is enough room for it.
          restoreMover(m, snapshot);
          const heading = facingNow(m);
          const retreat = Math.min(remaining, m.d);
          if (retreat > 0) {
            m.d -= retreat;
            life.advance(m, 0, false);
            if (!fitsGround(m, guardBefore, false)) restoreMover(m, snapshot);
          }
          life.turnBack(m);
          life.advance(m, 0, false);
          m.momentFacing = { ...heading };
          m.bend = undefined;
          recovered = fitsGround(m, guardBefore);
          if (recovered) {
            const at = life.pose(m),
              start = life.pose(snapshot, undefined, m);
            m.walked =
              (snapshot.walked ?? 0) + Math.hypot(at.x - start.x, at.y - start.y) / life.perMeter;
          }
        }
        if (!recovered && m.kind === 'dog') {
          // Nose to nose with a car that waits for it, each would wait for the other for good.
          // Turned round it takes up the same square, so it may, as a cat does, without asking.
          restoreMover(m, snapshot);
          life.beginTurn(m);
          life.turnBack(m);
          life.advance(m, 0, false);
          recovered = true;
        }
        if (recovered) {
          if (
            m.kind === 'person' &&
            forwardTerrainRejected &&
            snapshot.turnedAt !== undefined &&
            (snapshot.walked ?? 0) - snapshot.turnedAt < WALK_RECOVERY.pocketM &&
            life.canIdle(m)
          ) {
            const [least, most] = WALK_RECOVERY.linger;
            m.pause = least + (most - least) * traitShare(m.rank, Math.floor(m.walked ?? 0));
          }
          m.turnedAt = m.walked ?? 0;
          life.walkerRecoveryProgress.set(m, { travelled: 0, blocked: 0 });
          const pose = life.pose(m);
          life.blockedProgress.set(m, {
            x: pose.x,
            y: pose.y,
            hx: m.hx,
            hy: m.hy,
            leg: legOf(m),
          });
          env?.diagnostics?.recovery(m, 'walker');
        } else {
          restoreMover(m, accepted);
          life.recoverySearchRetry.set(m, RECOVERY.contactRetrySeconds);
        }
      }
      if (!fits && m.kind === 'cat') {
        m.pause = CAT.blockedPause;
        markTurn(m);
        if (!turnAnimal(life, m, fitsGround)) life.turnBack(m);
      }
      const fixedAhead =
        m.kind === 'vehicle' && forwardTerrainRejected && stoppedForGood(life, before, m);
      if (
        m.kind === 'vehicle' &&
        // An unsafe lateral return holds its accepted body until the sweep opens;
        // ordinary give-up recovery would abandon that reserved pose mid-maneuver.
        !m.maneuver &&
        (life.turnsAfter.has(m)
          ? m.roadBackoff === undefined
          : m.waiting >= (life.wading?.giveUp(m) ?? JUNCTION.giveUp) || fixedAhead) &&
        !intentionalHold &&
        !env?.stalled?.has(m) &&
        !pass?.recoveryAttempts?.has(m) &&
        distance > 1e-8 * life.perMeter
      ) {
        recoveredLines ??= new Set();
        if (life.turnsAfter.delete(m)) {
          // It has backed up to where it can turn: from there, not from a step further on again.
          restoreMover(m, before);
          m.roadBackoff = undefined;
          m.waiting = JUNCTION.giveUp;
          moved = curveForward = 0;
          fitsGround(m, m);
        }
        if (life.recoverVehicle(m, fitsGround, table, recoveredLines, pass?.owns, dt)) {
          moved = 0;
          curveForward = 0;
          pass?.recovered?.(m);
          env?.diagnostics?.recovery(m, 'vehicle');
        } else if (life.recoverySearchRetry.get(m) === RECOVERY.contactRetrySeconds)
          // It has just looked for room to turn close by, and found none.
          backUpToTurn(life, m, fitsGround, pass?.owns);
      }
    }
    if (m.vehicle) {
      let travelled = Math.max(0, moved / inner, curveForward);
      if (guard && m.kind === 'vehicle' && travelled > 0 && motionTrial.origin) {
        // Expanded curves and merges can use the whole physical budget with
        // less cursor travel. Do not brake again for that accepted distance.
        const pose = life.pose(m);
        travelled = Math.max(
          travelled,
          Math.hypot(pose.x - motionTrial.origin.x, pose.y - motionTrial.origin.y),
        );
      }
      m.v = travelled / dt;
    }
    const walkingRecovery = isWalker(m.kind) ? life.walkerRecoveryProgress.get(m) : undefined;
    recordFilterStep(life, m, before);
    if (m.vehicle && m.hx * before.hx + m.hy * before.hy <= SWING.cos)
      comeAbout(life, m, { ...life.pose(before, undefined, m) });
    if (walkingRecovery !== undefined) {
      if (moved > 0) {
        walkingRecovery.travelled += moved / life.perMeter;
        walkingRecovery.blocked = 0;
        if (walkingRecovery.travelled >= 0.5) life.walkerRecoveryProgress.delete(m);
      } else if (!intentionalHold && distance > 1e-8 * life.perMeter) {
        // An accepted reversal can have a blocked departure too. Allow
        // another checked recovery after a full eligible wait, rather than
        // requiring forward progress that the new obstacle makes impossible.
        walkingRecovery.blocked += dt;
        if (walkingRecovery.blocked >= WALK_RECOVERY.blockedTurnSeconds)
          life.walkerRecoveryProgress.delete(m);
      }
    }
    const recoveryProgress = m.kind === 'vehicle' ? life.recoveryProgress.get(m) : undefined;
    if (recoveryProgress !== undefined && moved > 0) {
      const travel = recoveryProgress + moved / life.perMeter;
      if (travel >= VEHICLES[m.vehicle!].length) life.recoveryProgress.delete(m);
      else life.recoveryProgress.set(m, travel);
    }
    if (env?.diagnostics && m.kind === 'person') {
      const width = life.geo.widths[m.line] || 4;
      if (Math.abs(m.avoid ?? 0) >= Math.max(0, width / 2 - 0.5) - 1e-8)
        env.diagnostics.tag(m, 'avoidanceLimit');
    }
    if (m.vehicle && (m.waiting ?? 0) > 0) life.motionStats.waiting++;
  }
  if (!shows || shows('person')) stepGatherers(life, dt, near, guard);
  if (!shows || shows('bird')) life.stepFlocks(dt, gustAt, near, env, observing);
  if (!life.crossingWaits.shared) life.crossingWaits.registry.resolve();
  if (!pass) life.finishEffects(clock, dt, env?.wind, undefined, env?.gust);
}

/** Trial heading is part of the body accepted by the guard, including retry and rollback. */
function trialYaw(life: TileLife, m: Mover, before: Mover, moved: number, sideways = 0) {
  if (m.kind === 'vehicle') {
    // A retained heading keeps carrying the body sideways until driving straightens it out.
    const steered = life.shiftSteered;
    life.shiftSteered = false;
    if (steered) return;
    m.roadYaw = before.roadYaw;
    if (moved < 0 && before.roadShift && life.turnsAfter.has(m)) {
      // Backing up a long way it steers to the middle of its lane, off whatever it scraped along.
      const shift = before.roadShift,
        back = Math.min(Math.abs(shift), (-moved / life.perMeter) * ROAD_AVOID.straighten);
      m.roadShift = shift - Math.sign(shift) * back;
      m.roadYaw = undefined;
      return;
    }
    if (!before.roadYaw) return;
    if (moved < 0) {
      // Backing straight out along its heading: the body retraces its path without turning.
      m.roadShift = (before.roadShift ?? 0) + (moved / life.perMeter) * before.roadYaw;
      return;
    }
    const change = steerShift(life, m, before, moved / life.perMeter, undefined, Infinity);
    life.shiftSteered = false;
    if (change) m.roadShift = (before.roadShift ?? 0) + change;
    return;
  }
  m.roadYaw = before.roadYaw;
  if (!isWalker(m.kind)) return;
  const forward = moved / life.perMeter;
  if (m.bend) m.bend = easeBend(m, forward);
  if (!sideways && before.roadYaw === undefined) return;
  const target =
    forward > 1e-4
      ? Math.max(-2 * ROAD_AVOID.slope, Math.min(2 * ROAD_AVOID.slope, sideways / forward))
      : 0;
  const previous = before.roadYaw ?? 0;
  // Distance easing leaves stopped actors' headings unchanged.
  const yaw = previous + (target - previous) * Math.max(0, Math.min(1, forward * 1.5));
  m.roadYaw = !sideways && Math.abs(yaw) < 1e-3 ? undefined : yaw;
}

export function pedestrianLimiter(
  life: TileLife,
  dt: number,
  view?: PedestrianView,
  shows?: (kind: AgentKind) => boolean,
  near?: (x: number, y: number) => boolean,
  env?: LifeEnv,
): ((m: Mover, target: number) => { target: number; held: boolean }) | undefined {
  const localHumans = !shows || shows('person');
  // World occupancy can gain a returning person during scene stepping; keep its reader live.
  if ((!view || view.empty) && (!localHumans || (!life.gatherers.length && !life.stalls.length))) {
    let present = false;
    for (const m of life.movers)
      if (m.pedestrianHolds !== undefined || (localHumans && m.kind === 'person')) {
        present = true;
        break;
      }
    if (!present) return;
  }
  return (m, target) => {
    view ??= life.standalonePedestrians(shows, near, env);
    if (view.empty && !m.pedestrianHolds) return { target, held: false };
    const decision = pedestrianControl(life, m, target, view, dt);
    // A courtesy at the stripes is another matter.
    const slow = 0.05 * life.perMeter;
    const waits = !decision.held && decision.target < slow && target > slow && (m.v ?? m.speed) < slow; // prettier-ignore
    askAside(life, m, waits, dt, env?.emojiTime?.clock);
    return decision;
  };
}
