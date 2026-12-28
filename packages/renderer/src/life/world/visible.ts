/** Everybody who is to be drawn now. */
import { bandVisibility, traitOf } from '@atlas/shared';
import { calmOf } from '../../characters';
import { RoadRank } from '../../raster/road-records';
import { EXTENT, lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { EMPTY_PUFFS } from '../agent-frame';
import { BIRD_SPECIES, BirdPose } from '../birds';
import { outsideView } from '../births';
import { showerOver } from '../cloudburst';
import {
  type Activity,
  activityLevels,
  type AgentKind,
  BIRD_BATH,
  BIRD_WEATHER,
  boatWake,
  CAT,
  DOG,
  LIFE_ZOOM,
  MAX_VISIBLE_AGENTS,
  PARKED,
  PEOPLE,
  UMBRELLA_MOTION,
  umbrellaShare,
  underUmbrella,
} from '../config';
import { CrowdCues } from '../crowds/cues';
import { dismissalLife } from '../dismissal';
import { emergencyParked, sirenBeacon } from '../emergency';
import { EMOJI } from '../emoji';
import { eventActor, identifyEventActor } from '../event-actors';
import { assignEventCues, eventCheers, hushNearImages } from '../event-cues';
import { PUFF, PUFF_STRIDE } from '../exhaust';
import { feedCrumbs } from '../feed';
import { workAnimal } from '../field-life';
import { flywayBirds } from '../flyways';
import { FOLKLORE } from '../folklore-config';
import { isForager } from '../forage';
import { gathererShare } from '../gatherer-share';
import { inTile } from '../geometry';
import { KITES } from '../kites';
import { hazard, visibleLamps } from '../lamps';
import { liftable } from '../lifting';
import { MOMENTS } from '../moments';
import { outForAWhile } from '../outings';
import { flashOf } from '../overtaking-moods';
import { type PersonLook, walkFlap } from '../people';
import { petRest } from '../pet-motion';
import { type LngLatBounds, PROCESSION } from '../procession';
import { ProcessionScene } from '../procession-scene';
import { GroundProcessionScene } from '../procession-street';
import { crossingBarriers, RAIL_CROSSING } from '../rail-crossings';
import { seedOf } from '../rides';
import { swingPose } from '../swing';
import { type Mover, vendorAttendance, VIEW_MARGIN_M, viewIn, type Walker } from '../tile/actors';
import {
  birdOffset,
  birdSpread,
  birdTurn,
  type Flock,
  flyingBirdNear,
  isCovered,
  peeking,
  perchSpread,
  takeoffProgress,
} from '../tile/flock-shape';
import type { TileLife } from '../tile/tile-life';
import { trainCars } from '../tile/trains';
import { rankOf } from '../tile/lines';
import { hasTurnSignals, visibleTurnSignal } from '../turn-signals';
import { SPRAY, vehicleEffects } from '../vehicle-effects';
import { STAMP_MIN_CELLS, VEHICLES } from '../vehicles';
import type { VisibleAgent } from '../visible-agent';
import { lookKind } from '../walker-kinds';
import { walkerFacing } from '../walking';
import { comeOut } from './crowd';
import { eventScope } from './events';
import type { LifeWorld } from './life-world';
import type { LifeWeather } from './shapes';
import { syncEventTaps } from './taps';
import { withWorks } from './works';

/** Fill a walker's ordinary look with its realised canopy, preserving seated figures. */
function umbrellaLook(
  world: LifeWorld,
  look: PersonLook,
  walker: Walker,
  share: number,
  zoom: number,
  clock: number,
): PersonLook {
  if (walker.figure !== 'adult') return look;
  const want = underUmbrella(walker, share);
  const open =
    zoom >= UMBRELLA_MOTION.zoom ? world.umbrellas.look(walker, want, clock) : Number(want);
  if (open > 0) {
    if (open < 1) look.canopy = { open, figure: look.figure, paint: look.paint };
    look.figure = 'umbrella';
    look.paint = walker.canopy;
  }
  return look;
}

/** `LifeWorld.visible`. */
export function visible(
  world: LifeWorld,
  zoom: number,
  levelsOrDaylight: Activity | number,
  center: [number, number],
  weather: LifeWeather = { rain: 0, sunAltitude: 0 },
  bounds?: LngLatBounds,
  crowd = 1,
  maxAgents = MAX_VISIBLE_AGENTS,
): VisibleAgent[] {
  const umbrellaMotionVisible = zoom >= UMBRELLA_MOTION.zoom;
  if (umbrellaMotionVisible && !world.umbrellaMotionVisible) world.umbrellas.reset();
  world.umbrellaMotionVisible = umbrellaMotionVisible;
  // A bare number is the daylight, with no clock (config.ts `activityLevels`).
  const levels =
    typeof levelsOrDaylight === 'number' ? activityLevels(levelsOrDaylight) : levelsOrDaylight;
  world.lastLevels = levels;
  world.lastCrowd = crowd;
  comeOut(world, zoom);
  world.lastRain = weather.rain;
  world.lots.fill(levels);
  const soaked = (weather.wet ?? weather.rain) > SPRAY.wet;
  const shows = (kind: AgentKind) => bandVisibility(LIFE_ZOOM[kind], zoom) >= 1;
  const calm = calmOf({ lng: center[0], lat: center[1], zoom });
  const out: VisibleAgent[] = [];
  const tapOwners = world.tapSources;
  tapOwners?.begin();
  const diagnostics = world.profiler?.lifeDiagnostics;
  diagnostics?.beginVisible();
  world.actorSources.clear();
  let collectPuffs = false;
  if (shows('vehicle') && levels.vehicle > 0)
    for (const life of world.tiles.values())
      if (life.puffs.size) {
        collectPuffs = true;
        break;
      }
  const inspection = world.inspection;
  inspection?.begin(world.clock);
  const share = (owner: object) => inspection?.crowd(owner, crowd) ?? crowd;
  // Choose the plain fallback once, outside the per-actor loop.
  const normalPush: (owner: object, agent: VisibleAgent) => number = inspection
    ? (owner, agent) => {
        tapOwners?.present(owner, agent);
        return out.push(inspection.present(owner, agent));
      }
    : (owner, agent) => {
        tapOwners?.present(owner, agent);
        return out.push(agent);
      };
  const present = diagnostics
    ? (owner: object, agent: VisibleAgent) => {
        const n = normalPush(owner, agent);
        diagnostics.view(owner, out[n - 1]!);
        return n;
      }
    : normalPush;
  const push = (owner: object, agent: VisibleAgent) => {
    const cue = world.emojiMemory.cue(owner);
    if (cue?.poke) delete agent.speech;
    if (
      cue &&
      !agent.speech &&
      !agent.aboard &&
      !agent.prop &&
      (!agent.consist ||
        (agent.vehicle === 'locomotive' && cue.subject === 'driver' && cue.mood === 'honk')) &&
      (cue.poke ||
        // A parked car has nobody in it, but may have an alarm.
        cue.mood === 'alarm' ||
        (!agent.parked && agent.vehicle !== 'carabao' && agent.vehicle !== 'hand-tractor'))
    )
      agent.emoji = cue;
    const { people } = agent;
    if (people?.length === 1 && 'rank' in owner && !agent.aboard && !agent.vehicle) {
      const trait = traitOf(owner.rank as number);
      if (trait) agent.trait = trait;
    }
    return present(owner, agent);
  };
  let birdCues: Map<VisibleAgent, Flock> | undefined;
  const owners = zoom >= MOMENTS.zoom ? new Map<object, VisibleAgent>() : undefined;
  const balls: { agent: VisibleAgent; a: object; b: object }[] = [];
  const umbrellas = umbrellaShare(weather.rain, weather.sunAltitude);
  const umbrellasUnder = (life: TileLife, m: Mover) =>
    life.scenes.underCloud(m)
      ? umbrellaShare(
          Math.max(weather.rain, showerOver(life.scenes.clouds, m)),
          weather.sunAltitude,
        )
      : umbrellas;
  // A procession closes the river to other boats, and always shows.
  const run = world.procession();
  const scene = run && world.scenes.get(run.id)!;
  const eventTaps = syncEventTaps(world);
  const staged =
    scene instanceof GroundProcessionScene
      ? world.eventAgents
          .filter(
            (a) =>
              shows(a.kind) &&
              (!bounds ||
                (a.lng >= bounds[0] &&
                  a.lng <= bounds[2] &&
                  a.lat >= bounds[1] &&
                  a.lat <= bounds[3])),
          )
          .slice(0, maxAgents)
          .map((raw) => {
            const a = eventTaps ? identifyEventActor({ ...raw }, eventActor(raw)!) : raw;
            const owner = world.eventOwners.get(eventActor(a)!)!;
            const agent = inspection
              ? identifyEventActor(inspection.present(owner, a), eventActor(a)!)
              : a;
            tapOwners?.present(owner, agent);
            return agent;
          })
      : scene
        ? scene.agents(run.progress, world.clock, {
            boats: shows('boat'),
            crowds: zoom >= PROCESSION.crowdZoom,
            crews: zoom >= PROCESSION.crewZoom,
            bounds,
            inspection,
            scope: eventScope(world, run),
            ...(tapOwners && {
              observe: (owner: object, agent: VisibleAgent) => {
                tapOwners.present(owner, agent);
              },
            }),
          })
        : [];
  for (const agent of staged) agent.event = true;
  // A few of the event's people pray, wave or call out its cheers, in turns.
  if (scene && staged.length) {
    world.cheers ??= eventCheers(
      world.momentOptions?.enabled === false ? undefined : world.momentOptions?.dialogue,
    );
    assignEventCues(staged, scene.route.kind, world.clock, {
      cheers: world.cheers[scene.route.kind],
      emoji: world.emojiObserver,
    });
  }
  // Explicit reactions take precedence over the running event's background cues.
  if (eventTaps && tapOwners)
    for (const agent of staged) {
      const owner = tapOwners.owner(agent);
      if (owner) eventTaps.attach(owner, agent);
    }
  for (const life of world.tiles.values()) {
    const { tile, perMeter } = life;
    if (life.tapFeed && world.emojiClock >= life.tapFeed.until) life.tapFeed = undefined;
    if (life.tapFeed && shows('bird')) {
      const feed = life.tapFeed;
      for (const offset of feedCrumbs(feed.seed)) {
        const [lng, lat] = tileToLngLat(tile, {
          x: feed.x + offset.x * perMeter,
          y: feed.y + offset.y * perMeter,
        });
        if (
          !bounds ||
          (lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3])
        )
          out.push({ kind: 'person', prop: 'event', glyph: '.', lng, lat, flap: 0 });
      }
    }
    const inView = viewIn(tile, bounds, VIEW_MARGIN_M * perMeter);
    for (const m of life.movers) {
      if (!world.owns(life, m)) continue;
      if (!shows(m.kind) || !life.visibleMover(m, levels, share(m))) continue;
      // From afar the small streets go (drawings/blocks.ts), and nobody drives where there is no
      // street to be seen. A siren shows wherever it goes, and so does whoever is followed.
      if (
        m.kind === 'vehicle' &&
        m.rank >= 1 - calm &&
        rankOf(life, m.line) < RoadRank.mid &&
        !(m.emergency || m.siren || inspection?.owner === m)
      )
        continue;
      if (scene instanceof ProcessionScene && m.kind === 'boat') continue;
      if (m.x < 0 || m.x >= EXTENT || m.y < 0 || m.y >= EXTENT) continue;
      if (m.train) {
        if (world.viewContext && !outsideView(life, life.birthBodies(m), world.viewContext, 0))
          world.previouslyVisible.add(m);
        // A train is long, and there are few: all its cars, wherever its head is.
        for (const car of trainCars(life, m))
          push(m, {
            ...car,
            consist: m.train,
            ...(car.vehicle === 'locomotive' && {
              speed: inspection?.owner === m ? 0 : (m.v ?? m.speed) / perMeter,
            }),
          });
        continue;
      }
      if (!inView(m.x, m.y)) continue;
      if (world.viewContext) world.previouslyVisible.add(m);
      world.profiler?.observeVisible(m, m.kind === 'vehicle' || m.kind === 'boat');
      // Keep right, in a lane that fits the road: offset to the right of the heading (tile y
      // points down).
      const pose = life.pose(m);
      const { x, y, hx, hy } = m.swing ? swingPose(m.swing, pose) : pose;
      const [lng, lat] = tileToLngLat(tile, { x, y });
      let ahead = tileToLngLat(tile, { x: x + hx * perMeter, y: y + hy * perMeter });
      const creature = world.folklore.manananggal;
      if (m.kind === 'dog' && creature && creature.alpha > 0.001) {
        const at = lngLatToTile(tile, creature.lng, creature.lat),
          dx = at.x - x,
          dy = at.y - y,
          distance = Math.hypot(dx, dy);
        if (distance > 1e-9 && distance <= FOLKLORE.dogRadius * perMeter)
          ahead = tileToLngLat(tile, {
            x: x + (dx / distance) * perMeter,
            y: y + (dy / distance) * perMeter,
          });
      }
      if (m.vehicle) {
        const side = tileToLngLat(tile, { x: x - hy * perMeter, y: y + hx * perMeter });
        const motor =
          m.kind === 'vehicle' &&
          hasTurnSignals(m.vehicle) &&
          VEHICLES[m.vehicle].length >= STAMP_MIN_CELLS * world.effectCellMeters;
        const effects = motor ? vehicleEffects(m) : undefined;
        const stalled = world.stalled.lookOf(m);
        const lamps = motor
          ? visibleLamps(
              m.vehicle,
              effects?.brake,
              life.scenes.held(m) || emergencyParked(m) || !!stalled?.hazards,
              m.routing,
              inspection?.clock(m, world.clock) ?? world.clock,
            )
          : undefined;
        const agent: VisibleAgent = {
          kind: m.kind,
          lng,
          lat,
          ahead,
          side,
          vehicle: m.vehicle,
          paint: m.paint,
          turnSignal:
            m.kind === 'vehicle' && lamps?.kind !== 'hazard'
              ? visibleTurnSignal(
                  m.routing,
                  inspection?.clock(m, world.clock) ?? world.clock,
                  m.laneSignal ?? life.zipper.signals.get(m),
                )
              : undefined,
          flap: 0,
        };
        if (m.kind === 'vehicle') world.rides?.dress(m, agent, seedOf(m));
        if (m.kind === 'boat') {
          const wake = boatWake(zoom, (m.v ?? m.speed) / perMeter, m.pause > 0);
          if (wake !== undefined) agent.wake = wake;
        }
        if (lamps) agent.lamps = lamps;
        if (m.hauls) agent.hauls = m.hauls;
        if (stalled?.engine) agent.engine = stalled.engine;
        if (stalled?.label) agent.fieldLabel = stalled.label;
        if (stalled?.dim) agent.dim = true;
        if (stalled?.empty) agent.empty = true;
        // From where a car has a shape, whatever is smaller.
        const blinks =
          m.kind === 'vehicle' &&
          VEHICLES.car.length >= STAMP_MIN_CELLS * world.effectCellMeters &&
          inspection?.owner !== m;
        const flash = blinks ? flashOf(m, world.clock) : undefined;
        if (flash !== undefined && !stalled) agent.flash = flash;
        if (m.roadBackoff && (m.vehicle === 'bus' || m.vehicle === 'truck')) agent.backing = true;
        const speed = (m.v ?? m.speed) / perMeter;
        if (
          m.kind === 'vehicle' &&
          hasTurnSignals(m.vehicle) &&
          speed > SPRAY.from &&
          inspection?.owner !== m &&
          (soaked || showerOver(life.scenes.clouds, m, 'wet') > SPRAY.wet)
        )
          agent.speed = speed;
        else if (m.kind === 'vehicle') {
          const wading = life.wading?.pace(m, inspection?.owner === m);
          if (wading !== undefined) agent.speed = wading;
        }
        const bump = life.humps?.under(m);
        if (bump) agent.bump = bump;
        if (m.emergency || m.siren) {
          if (emergencyParked(m)) agent.parked = true;
          if (!m.emergency || m.emergency.lights)
            agent.beacon = sirenBeacon(
              m.routing?.seed ?? 0,
              world.clock,
              inspection ? world.clock - inspection.clock(m, world.clock) : 0,
            );
        }
        if (m.service && world.service.get(m.service.id)?.loading) agent.loading = true;
        if (collectPuffs && effects?.sourceId !== undefined)
          world.actorSources.set(agent, effects.sourceId);
        if (world.still.has(m)) agent.dizzy = true;
        world.lots.dress(m, agent);
        world.works?.dress(m, agent);
        world.crash?.dress(m, agent, inspection?.clock(m, world.clock) ?? world.clock);
        push(m, agent);
        // Those who wait behind an accident have something to say as well.
        if (world.crash?.any) owners?.set(m, agent);
      } else if (m.group) {
        const clock = inspection?.clock(m, world.clock) ?? world.clock;
        const wading = life.wading?.pace(m, inspection?.owner === m || world.still.has(m));
        // Steering and turning change the drawn facing, while every member
        // retains the centre accepted in the physical formation's frame.
        const place = (w: { lateral: number; back: number }, member: number) => {
          const wait = m.crossingWait?.waiting?.poses[member];
          if (wait) {
            const dx = (m.x - x) / perMeter + wait.x,
              dy = (m.y - y) / perMeter + wait.y;
            return {
              lateral: -hy * dx + hx * dy,
              back: -(hx * dx + hy * dy),
            };
          }
          const formation = walkerFacing(m);
          if (formation.hx === hx && formation.hy === hy)
            return { lateral: w.lateral, back: w.back };
          const wx = -formation.hy * w.lateral - formation.hx * w.back,
            wy = formation.hx * w.lateral - formation.hy * w.back;
          return { lateral: -hy * wx + hx * wy, back: -(hx * wx + hy * wy) };
        };
        const kind = lookKind(m, life.minutes);
        const people = m.group.map((w, member) =>
          umbrellaLook(
            world,
            {
              figure: w.figure,
              paint: w.shirt,
              ...place(w, member),
              // Standing still, feet together.
              flap:
                (m.pause > 0 && !m.v) ||
                (m.crossingWait?.waiting && !m.crossingWait.waiting.releasing)
                  ? 0
                  : walkFlap(m.walked ?? 0, PEOPLE.stride, w.step),
              pose: life.momentHost.pose(m, member),
              ...(kind && { kind }),
            },
            w,
            umbrellasUnder(life, m),
            zoom,
            clock,
          ),
        );
        const speech = life.momentHost.moments.speech(m) ?? life.momentHost.scenes.speech(m);
        const agent: VisibleAgent = {
          kind: m.kind,
          lng,
          lat,
          ahead,
          flap: 0,
          people,
          ...(speech && {
            speech: { ...speech, id: `${tile.z}/${tile.x}/${tile.y}:${speech.id}` },
          }),
          mappedPersonMover:
            m.kind === 'person' &&
            people.every((look) => look.figure !== 'seated' && look.figure !== 'rower')
              ? true
              : undefined,
          ...world.blown?.look(m, world.clock),
          ...(world.dazzle?.shades(m, world.clock) && { brace: true }),
          ...world.holed.soaked.look(m, world.clock),
          ...(wading !== undefined && { speed: wading }),
        };
        if (world.still.has(m)) agent.dizzy = true;
        push(m, agent);
        owners?.set(m, agent);
      } else if (m.kind === 'dog' || m.kind === 'cat') {
        // Standing, sniffing, or lying down, it keeps still.
        const purrs = world.still.has(m);
        const gaze = world.dazzle?.look(m, world.clock);
        const still = purrs || !!gaze || m.pause > 0 || life.scenes.still(m);
        const cat = m.kind === 'cat';
        // Cats sit (2) or groom (3); lying dogs use their resting silhouette (2).
        const stillFlap = cat ? (m.grooming ? 3 : 2) : m.lying ? 2 : 0;
        const stride = cat ? CAT.stride : DOG.stride;
        const flap = still ? stillFlap : Math.floor((m.walked ?? 0) / stride) & 1;
        const wading = life.wading?.pace(m, still);
        const howls = still && (world.howling.get(m) ?? -Infinity) > world.emojiClock;
        push(m, {
          kind: m.kind,
          lng,
          lat,
          ahead,
          paint: m.paint,
          flap,
          ...(still && {
            rest: purrs ? 'purr' : (gaze ?? (howls ? 'sit' : petRest(m, life.scenes.still(m)))),
          }),
          ...((m.lying || m.pause > 0) && !m.pointerDog && { resting: true }),
          ...(world.drenched?.shakes(m, world.clock) && { shakes: true }),
          ...world.holed.soaked.look(m, world.clock),
          ...(wading !== undefined && { speed: wading }),
        });
      } else {
        push(m, {
          kind: m.kind,
          lng,
          lat,
          ahead,
          flap: 0,
          mappedPersonMover: m.kind === 'person' ? true : undefined,
        });
      }
    }
    if (shows('person')) {
      for (const s of life.seasonalStalls.length ? life.allStalls() : life.stalls) {
        if (!world.owns(life, s)) continue;
        if (!vendorAttendance(s, levels, share(s)) || !inTile(s)) continue;
        if (!inView(s.x, s.y)) continue;
        const [lng, lat] = tileToLngLat(tile, s);
        const speech = life.momentHost.scenes.speech(s);
        const agent: VisibleAgent = {
          kind: 'person',
          lng,
          lat,
          ahead: tileToLngLat(tile, { x: s.x + s.hx * perMeter, y: s.y + s.hy * perMeter }),
          side: tileToLngLat(tile, { x: s.x - s.hy * perMeter, y: s.y + s.hx * perMeter }),
          vehicle: 'cart',
          covered: s.covered,
          ...(s.cover && { cover: s.cover }),
          ...(s.tarp?.open && {
            tarp: { open: s.tarp.open, ...(!s.tarp.out && { folds: true }) },
          }),
          paint: s.paint,
          flap: 0,
          ...(life.seasonalStalls.includes(s) && { season: 'stalls' }),
          people: [
            {
              figure: 'adult',
              paint: s.shirt,
              ...(s.tucked ? { lateral: 0.2 * s.side, back: 1 } : { lateral: s.side, back: 0 }),
              flap: 0,
              pose: life.momentHost.pose(s),
            },
          ],
          ...world.holed.soaked.look(s, world.clock),
          ...(speech && {
            speech: { ...speech, id: `${tile.z}/${tile.x}/${tile.y}:${speech.id}` },
          }),
        };
        push(s, agent);
      }
    }
    if (shows('person')) {
      for (const g of life.gatherers) {
        if (!world.owns(life, g)) continue;
        if (g.rank >= gathererShare(g, levels) * share(g) || !inView(g.x, g.y)) continue;
        const w = g.walker;
        const figure = g.behavior === 'sit' ? 'seated' : w.figure;
        const still = g.pause > 0 || g.behavior === 'sit';
        const look = umbrellaLook(
          world,
          {
            figure,
            paint: w.shirt,
            lateral: 0,
            back: 0,
            // Standing still (or sitting), feet together.
            flap: still ? 0 : walkFlap(g.walked, PEOPLE.stride, w.step),
            pose: life.momentHost.pose(g) ?? (still && g.momentFacing ? 'attentive' : undefined),
          },
          w,
          // Under a little cloud all of those who stand about have one.
          life.scenes.underCloud(g) ? 1 : umbrellas,
          zoom,
          inspection?.clock(g, world.clock) ?? world.clock,
        );
        const at = (x: number, y: number) => tileToLngLat(tile, { x, y });
        if (g.carabao !== undefined) {
          // The carabao or hand tractor a pace ahead, its farmer walking beside it.
          const x = g.x + g.hx * 1.8 * perMeter;
          const y = g.y + g.hy * 1.8 * perMeter;
          const [lng, lat] = at(x, y);
          push(g, {
            kind: 'person',
            lng,
            lat,
            ahead: at(x + g.hx * perMeter, y + g.hy * perMeter),
            side: at(x - g.hy * perMeter, y + g.hx * perMeter),
            ...workAnimal(g.rank, g.carabao, levels.harvest?.tractors ?? 0),
            flap: 0,
            people: [{ ...look, lateral: 1 }],
          });
        } else {
          const wait = g.crossingWait?.waiting?.poses[0];
          const gx = g.x + (wait?.x ?? 0) * perMeter,
            gy = g.y + (wait?.y ?? 0) * perMeter;
          const [lng, lat] = at(gx, gy);
          const { hx, hy } = wait ?? g.momentFacing ?? g;
          const ahead = at(gx + hx * perMeter, gy + hy * perMeter);
          const wading = life.wading?.pace(g, still);
          const agent: VisibleAgent = {
            kind: 'person',
            lng,
            lat,
            ahead,
            flap: 0,
            ...(g.seasonal && { season: g.seasonal }),
            ...(wading !== undefined && { speed: wading }),
            people: [look],
            ...(g.buys?.holds && { holds: g.buys.holds }),
            ...(g.buys?.dropped && { dropped: at(g.buys.dropped.x, g.buys.dropped.y) }),
            ...(g.sent && outForAWhile(g, look)),
            ...(!liftable(g) && { stays: true }),
            ...world.blown?.look(g, world.clock),
            ...world.holed.soaked.look(g, world.clock),
          };
          const speech = life.momentHost.moments.speech(g) ?? life.momentHost.scenes.speech(g);
          if (speech)
            agent.speech = { ...speech, id: `${tile.z}/${tile.x}/${tile.y}:${speech.id}` };
          push(g, agent);
          owners?.set(g, agent);
        }
      }
    }
    if (zoom >= MOMENTS.zoom)
      for (const ball of life.momentHost.moments.balls()) {
        const [lng, lat] = tileToLngLat(tile, ball);
        balls.push({
          a: ball.a,
          b: ball.b,
          agent: { kind: 'person', prop: 'ball', glyph: '•', lng, lat, flap: 0 },
        });
      }
    if (bandVisibility(PARKED.zoom, zoom) >= 1) {
      for (const p of life.parked) {
        if (levels.parking && p.slot && p.share! >= levels.parking[p.slot]) continue;
        if (!world.owns(life, p)) continue;
        if (p.x < 0 || p.x >= EXTENT || p.y < 0 || p.y >= EXTENT || !inView(p.x, p.y)) continue;
        const [lng, lat] = tileToLngLat(tile, p);
        const alarm = world.alarms?.get(p);
        const rings = alarm && world.emojiClock >= alarm.from && world.emojiClock < alarm.until;
        const agent: VisibleAgent = {
          kind: 'vehicle',
          lng,
          lat,
          ahead: tileToLngLat(tile, { x: p.x + p.hx * perMeter, y: p.y + p.hy * perMeter }),
          side: tileToLngLat(tile, { x: p.x - p.hy * perMeter, y: p.y + p.hx * perMeter }),
          vehicle: p.vehicle,
          paint: p.paint,
          parked: true,
          ...(rings && { lamps: hazard(world.emojiClock - alarm.from) }),
          ...(rings && alarm.wails && { wails: true }),
          flap: 0,
        };
        world.rides?.dress(p, agent, p.x * 8191 + p.y);
        if (p.lot && !rings) world.lots.dress(p, agent);
        push(p, agent);
      }
    }
    // Standby trains: the tile that owns a siding draws its whole train, lamps off.
    if (shows('train')) {
      for (const p of life.standby) {
        if (!world.owns(life, p)) continue;
        const [lng, lat] = tileToLngLat(tile, p);
        push(p, {
          kind: 'train',
          lng,
          lat,
          ahead: tileToLngLat(tile, { x: p.x + p.hx * perMeter, y: p.y + p.hy * perMeter }),
          side: tileToLngLat(tile, { x: p.x - p.hy * perMeter, y: p.y + p.hx * perMeter }),
          vehicle: p.vehicle,
          paint: p.paint,
          parked: true,
          flap: 0,
        });
      }
    }
    if (!shows('bird')) continue;
    for (const flock of life.flocks) {
      if (!world.owns(life, flock)) continue;
      const spec = BIRD_SPECIES[flock.species];
      const flockCue = world.emojiMemory.cue(flock);
      const out_ = spec.nocturnal ? levels.night : levels.bird;
      if (
        flock.rank >= out_ * crowd ||
        (!inView(flock.x, flock.y) && !flyingBirdNear(flock, inView))
      )
        continue;
      const wobble = life.elapsed * 0.8;
      const sitting = flock.perched || flock.landed;
      const heading = Math.atan2(flock.hy, flock.hx);
      // Tree perching and scattered flight keep their original spread; ground has its own layout.
      const spread = birdSpread(flock);
      const peeks = peeking(flock, life.elapsed);
      const wet = (weather.wet ?? weather.rain) > BIRD_BATH.wet && weather.rain === 0;
      for (const bird of flock.birds) {
        const turn = birdTurn(flock, bird, wobble);
        const ground = isForager(bird) && flock.landed && !bird.flight;
        const peeker = peeks?.bird === bird;
        birdOffset(flock, bird, turn, peeker ? perchSpread(flock) : spread, world.birdOffset);
        const x = world.birdOffset.x + flock.x;
        const y = world.birdOffset.y + flock.y;
        if (!peeker && isCovered(flock, x, y)) continue;
        const [lng, lat] = tileToLngLat(tile, { x, y });
        const birdTime = life.elapsed;
        const waiting = bird.takeoff !== undefined && takeoffProgress(flock, bird) === 0;
        const resting = (sitting && !bird.flight) || waiting;
        const flap = resting ? 0 : Math.floor(birdTime * spec.flap + bird.phase * 2) & 1;
        const flees = !resting && !!(bird.flight ?? bird.takeoff);
        // It bursts out of the leaves, or shakes the drops off as it looks out; and it bathes.
        const { every, lasts } = BIRD_BATH;
        const bath = wet && ground && flock.bathes === 'now' && resting;
        const flutters =
          (flees && flock.cover?.stage === 'out') ||
          (peeker && Math.abs(peeks.at - 0.5) < 0.25) ||
          (bath && (birdTime + bird.phase * 7 * every) % every < lasts);
        const pose = flutters
          ? BirdPose.raised
          : resting
            ? BirdPose.perched
            : flap === 1
              ? BirdPose.raised
              : BirdPose.spread;
        // Flying, each faces a little off the flock's way; sitting, each its own way.
        const peck =
          ground && flock.feeding && bird.wait > 0 && weather.rain < BIRD_WEATHER.shelter
            ? Math.floor(birdTime * 3 + bird.phase * 7) & 1
              ? 0.25
              : -0.25
            : 0;
        const face = bird.flight
          ? Math.atan2(bird.flight.hy, bird.flight.hx)
          : bird.takeoff && flock.takeoff
            ? takeoffProgress(flock, bird) === 0
              ? bird.takeoff.face
              : Math.atan2(y - bird.takeoff.y, x - bird.takeoff.x)
            : ground
              ? bird.face + peck
              : sitting
                ? bird.phase * 2 * Math.PI
                : heading + (bird.phase - 0.5) * 0.6;
        const ahead = tileToLngLat(tile, {
          x: x + Math.cos(face) * perMeter,
          y: y + Math.sin(face) * perMeter,
        });
        const n = push(bird, {
          kind: 'bird',
          lng,
          lat,
          ahead,
          flap,
          bird: {
            species: flock.species,
            pose,
            ...(flees && { flees }),
            ...(flutters && { flutters }),
          },
        });
        if (flockCue) (birdCues ??= new Map()).set(out[n - 1]!, flock);
      }
    }
  }
  const withBirdCues = (admitted: VisibleAgent[]) => {
    if (!birdCues) return admitted;
    const anchors = new Map<Flock, VisibleAgent>();
    const inside = (a: VisibleAgent) =>
      !bounds ||
      (a.lng >= bounds[0] && a.lng <= bounds[2] && a.lat >= bounds[1] && a.lat <= bounds[3]);
    for (const agent of admitted) {
      const flock = birdCues.get(agent);
      if (!flock) continue;
      const prior = anchors.get(flock);
      if (!prior || (!inside(prior) && inside(agent))) anchors.set(flock, agent);
    }
    for (const [flock, agent] of anchors) agent.emoji = world.emojiMemory.cue(flock);
    return admitted;
  };
  const withBalls = (admitted: VisibleAgent[]) => {
    if (!balls.length) return admitted;
    const kept = new Set(admitted);
    // The cap counts ordinary records. Procession prefix and trains are protected.
    let count = 0;
    for (
      let i = scene instanceof GroundProcessionScene ? 0 : staged.length;
      i < admitted.length;
      i++
    )
      if (admitted[i]!.kind !== 'train') count++;
    let spare = Math.max(0, maxAgents - count);
    for (const ball of balls) {
      if (spare <= 0) break;
      const a = owners?.get(ball.a),
        b = owners?.get(ball.b);
      if (a && b && kept.has(a) && kept.has(b)) {
        admitted.push(ball.agent);
        spare--;
      }
    }
    return admitted;
  };
  const eventCount = scene instanceof GroundProcessionScene ? staged.length : 0;
  const withPeddlers = (admitted: VisibleAgent[]) => {
    if (!shows('person') || !world.peddlerWeather) return admitted;
    let speeches = admitted.filter((a) => a.speech).length,
      emojis = admitted.filter((a) => a.emoji).length;
    const extraPuffs: number[] = [];
    for (const life of world.tiles.values()) {
      const population = world.peddlers.get(life);
      if (!population) continue;
      for (const owner of population.owners) {
        if (
          admitted.length >= maxAgents ||
          !world.owns(life, { x: owner.x * life.perMeter, y: owner.y * life.perMeter })
        ) {
          population.hide(owner);
          continue;
        }
        const agent = population.visible(owner, {
          ...world.peddlerWeather,
          zoom,
          wet: life.scenes.raining,
        });
        if (
          bounds &&
          (agent.lng < bounds[0] ||
            agent.lng > bounds[2] ||
            agent.lat < bounds[1] ||
            agent.lat > bounds[3])
        ) {
          population.hide(owner);
          continue;
        }
        if (world.puffPacket.length + extraPuffs.length < PUFF.visible * PUFF_STRIDE)
          extraPuffs.push(...population.visiblePuff(owner, admitted.length));
        if (agent.speech) {
          if (speeches >= MOMENTS.scene.capacity) agent.speech = undefined;
          else speeches++;
        }
        if (agent.emoji) {
          if (emojis >= EMOJI.capacity && !agent.emoji.poke) agent.emoji = undefined;
          else emojis++;
        }
        tapOwners?.present(owner, agent);
        admitted.push(inspection ? inspection.present(owner, agent) : agent);
      }
    }
    if (extraPuffs.length) {
      const packet = new Float64Array(world.puffPacket.length + extraPuffs.length);
      packet.set(world.puffPacket);
      packet.set(extraPuffs, world.puffPacket.length);
      world.puffPacket = packet;
    }
    return admitted;
  };
  if (out.length + eventCount <= maxAgents) {
    const result = withBarriers(
      world,
      withPeddlers(withPuffs(world, withBirdCues(withBalls([...staged, ...out])), center, bounds)),
      zoom,
      bounds,
      maxAgents,
    );
    withDismissal(world, result, zoom, weather, center, bounds, crowd, maxAgents);
    withCrowds(world, result, zoom, bounds, crowd, maxAgents, weather.sunAltitude);
    withFlyways(world, result, zoom, weather, center, bounds, crowd, maxAgents);
    withKites(world, result, zoom, weather, bounds, maxAgents);
    withLots(world, result, zoom, weather, bounds, maxAgents);
    withWorks(world, result, zoom, bounds, owners);
    world.repair.show(result, zoom, bounds, maxAgents);
    world.branches.show(result, zoom, bounds, maxAgents);
    world.rescue.show(result, zoom, bounds, maxAgents, tapOwners);
    hushNearImages(result, staged);
    const admitted = inspection?.finish(result) ?? result;
    diagnostics?.admitted(admitted);
    tapOwners?.finish(admitted);
    return admitted;
  }
  const [cx, cy] = center;
  // Each one's distance worked out once, not in every comparison.
  const groups = new Map<object, { agents: VisibleAgent[]; d: number; index: number }>();
  for (let index = 0; index < out.length; index++) {
    const agent = out[index]!;
    const key = agent.consist ?? agent;
    const d = (agent.lng - cx) ** 2 + (agent.lat - cy) ** 2;
    const group = groups.get(key);
    if (group) {
      group.agents.push(agent);
      group.d = Math.min(group.d, d);
    } else groups.set(key, { agents: [agent], d, index });
  }
  const nearest = [...groups.values()].sort((a, b) => a.d - b.d);
  const kept = staged.slice();
  const selected: (typeof nearest)[number][] = [];
  let count = eventCount;
  for (const group of nearest) {
    if (group.agents[0]!.kind === 'train') {
      selected.push(group);
      continue;
    }
    if (count + group.agents.length > maxAgents) continue;
    selected.push(group);
    count += group.agents.length;
  }
  for (const group of selected.sort((a, b) => a.index - b.index)) kept.push(...group.agents);
  const result = withBarriers(
    world,
    withPeddlers(withPuffs(world, withBirdCues(withBalls(kept)), center, bounds)),
    zoom,
    bounds,
    maxAgents,
  );
  withDismissal(world, result, zoom, weather, center, bounds, crowd, maxAgents);
  withCrowds(world, result, zoom, bounds, crowd, maxAgents, weather.sunAltitude);
  withFlyways(world, result, zoom, weather, center, bounds, crowd, maxAgents);
  withKites(world, result, zoom, weather, bounds, maxAgents);
  withLots(world, result, zoom, weather, bounds, maxAgents);
  withWorks(world, result, zoom, bounds, owners);
  world.repair.show(result, zoom, bounds, maxAgents);
  world.branches.show(result, zoom, bounds, maxAgents);
  world.rescue.show(result, zoom, bounds, maxAgents, tapOwners);
  hushNearImages(result, staged);
  const admitted = inspection?.finish(result, true) ?? result;
  diagnostics?.admitted(admitted);
  tapOwners?.finish(admitted);
  return admitted;
}

/** Students walking home and the tricycles waiting for them, while school lets out. */
function withDismissal(
  world: LifeWorld,
  admitted: VisibleAgent[],
  zoom: number,
  weather: LifeWeather,
  center: [number, number],
  bounds: LngLatBounds | undefined,
  crowd: number,
  maxAgents: number,
) {
  const field = weather.field;
  // By then there are some at every school.
  const called = field?.dismissal === undefined ? world.crowds?.freed : undefined;
  if (bandVisibility(LIFE_ZOOM.person, zoom) < 1) return admitted;
  if (field?.dismissal === undefined && !called?.length) return admitted;
  const frame = dismissalLife({
    tiles: [...world.tiles.values()].map((life) => ({ tile: life.tile, geo: life.geo })),
    after: field?.dismissal ?? 0,
    time: field?.time ?? 0,
    ...(called && { called, others: admitted }),
    center,
    bounds,
    crowd,
    ...(world.mixedZoom && {
      owns: ({ geo }, p) => {
        for (const life of world.tiles.values()) if (life.geo === geo) return world.owns(life, p);
        return false;
      },
    }),
  });
  for (const agent of frame) {
    if (admitted.length >= maxAgents) break;
    if (agent.vehicle === 'tricycle')
      world.rides?.dress({ vehicle: 'tricycle' }, agent, agent.drawSeed!);
    admitted.push(agent);
  }
  return admitted;
}

/** Those who go somewhere in a crowd, and what they say. */
function withCrowds(
  world: LifeWorld,
  admitted: VisibleAgent[],
  zoom: number,
  bounds: LngLatBounds | undefined,
  crowd: number,
  maxAgents: number,
  sun: number | undefined,
) {
  const { crowds, tapSources, emojiClock, inspection } = world;
  if (!crowds || bandVisibility(LIFE_ZOOM.person, zoom) < 1) return;
  // The vehicles are there however many others are, as those drive around them.
  const cabs = crowds.cabs(bounds),
    room = maxAgents - admitted.length - cabs.length,
    shown = [...cabs, ...crowds.onFoot(bounds, crowd, room)];
  if (zoom >= MOMENTS.zoom)
    (crowds.cues ??= new CrowdCues(
      world.momentOptions,
      world.emojiMemory,
      world.emojiObserver,
    )).show(shown, admitted, emojiClock, sun);
  else crowds.cues?.clear();
  for (const { owner, agent } of shown) {
    // Those on foot are nobody to follow, but whoever is in line was in the traffic, or will be.
    const one = agent.kind === 'vehicle' ? (inspection?.present(owner, agent) ?? agent) : agent;
    admitted.push(one);
    tapSources?.present(owner, one);
  }
}

/** Birds commuting to and from their roosts, seen from the same zoom as other birds. */
function withFlyways(
  world: LifeWorld,
  admitted: VisibleAgent[],
  zoom: number,
  weather: LifeWeather,
  center: [number, number],
  bounds: LngLatBounds | undefined,
  crowd: number,
  maxAgents: number,
) {
  const field = weather.field;
  if (
    !world.flyways.length ||
    field?.minutes === undefined ||
    weather.rain >= BIRD_WEATHER.shelter ||
    bandVisibility(LIFE_ZOOM.bird, zoom) < 1
  )
    return admitted;
  for (const bird of flywayBirds({
    flyways: world.flyways,
    minutes: field.minutes,
    time: field.time,
    center,
    bounds,
    crowd,
  })) {
    if (admitted.length >= maxAgents) break;
    admitted.push(bird);
  }
  return admitted;
}

/** Children who fly kites over the fields while the wind and the weather are fair for it. */
function withKites(
  world: LifeWorld,
  admitted: VisibleAgent[],
  zoom: number,
  weather: LifeWeather,
  bounds: LngLatBounds | undefined,
  maxAgents: number,
) {
  const { kites: day, minutes, time, wind } = weather.field ?? {};
  if (!day || minutes === undefined || time === undefined || !wind) return;
  const dry = weather.rain === 0 && weather.sunAltitude > KITES.sun;
  world.kites.watch(time, minutes, day.windy && dry, day.gusty, dry);
  if (bandVisibility(LIFE_ZOOM.person, zoom) < 1) return;
  const shown = world.kites.show({
    tiles: [...world.tiles.values()],
    time,
    wind,
    day,
    bounds,
    room: maxAgents - admitted.length,
    ...(world.mixedZoom && {
      owns: ({ geo }, p) => {
        for (const life of world.tiles.values()) if (life.geo === geo) return world.owns(life, p);
        return false;
      },
    }),
    ...(world.works && {
      fenced: ({ geo }, from, to, room) => {
        for (const life of world.tiles.values())
          if (life.geo === geo) return world.works!.crossed(life, from, to, room);
        return false;
      },
    }),
  });
  for (const { owner, agent } of shown) {
    world.tapSources?.present(owner, agent);
    admitted.push(agent);
  }
}

/** Who walks between their car and the door at a parking lot, and who waves the cars in. */
function withLots(
  world: LifeWorld,
  admitted: VisibleAgent[],
  zoom: number,
  weather: LifeWeather,
  bounds: LngLatBounds | undefined,
  maxAgents: number,
) {
  if (bandVisibility(LIFE_ZOOM.person, zoom) < 1) return;
  for (const { owner, agent } of world.lots.show(weather, bounds, maxAgents - admitted.length)) {
    world.tapSources?.present(owner, agent);
    admitted.push(world.inspection?.present(owner, agent) ?? agent);
  }
}

/** The barriers at closed crossings: after the movers they hold, within the cap. */
function withBarriers(
  world: LifeWorld,
  admitted: VisibleAgent[],
  zoom: number,
  bounds: LngLatBounds | undefined,
  maxAgents: number,
) {
  if (bandVisibility(RAIL_CROSSING.barrierZoom, zoom) < 1) return admitted;
  for (const life of world.tiles.values()) {
    if (!life.railCrossings.crossings.length) continue;
    const inView = viewIn(life.tile, bounds, 0);
    crossingBarriers(
      life.railCrossings.crossings,
      life.tile,
      life.perMeter,
      world.clock,
      (p) => inView(p.x, p.y) && world.owns(life, p),
      admitted,
      maxAgents,
    );
  }
  return admitted;
}

function withPuffs(
  world: LifeWorld,
  agents: VisibleAgent[],
  center: [number, number],
  bounds: LngLatBounds | undefined,
) {
  const sources = world.puffSources;
  sources.clear();
  if (!world.actorSources.size) {
    world.puffPacket = EMPTY_PUFFS;
    return agents;
  }
  for (let i = 0; i < agents.length; i++) {
    const source = world.actorSources.get(agents[i]!);
    if (source !== undefined) sources.set(source, i);
  }
  world.actorSources.clear();
  world.puffPacket = world.puffSelector.select(
    world.tiles.values(),
    sources,
    center,
    world.clock,
    (tile) => viewIn(tile, bounds, 0),
  );
  return agents;
}
