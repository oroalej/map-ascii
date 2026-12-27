/** What a click on somebody or something does. */
import type { DialogueProfile, EmojiMood } from '@atlas/shared';
import { lngLatToTile, MERCATOR_METERS, tileToLngLat } from '../../raster/tile-space';
import { BACKS_AWAY, Bystanders, type Heard, LOOKS } from '../bystander';
import { Dazzle, type LifeLight } from '../dazzle';
import type { Bough } from '../bough-spots';
import { EMOJI } from '../emoji';
import { EventTaps } from '../event-taps';
import { inTile } from '../geometry';
import { MOMENTS } from '../moments';
import { isPet } from '../petting';
import { HAILED, POKED, takesIt } from '../pokes';
import type { LngLatBounds } from '../procession';
import { ProcessionGlyph } from '../procession-glyphs';
import { type SignalStreets, SignalTaps } from '../signal-taps';
import type { SignalWent } from '../signals';
import { STARTLE } from '../startle';
import { type LifeTap, resolveTap, type TapReply, type TapTarget } from '../tap';
import { THUNDER, thunderstruck } from '../thunder';
import { type Gatherer, type Mover, type Stall, viewIn } from '../tile/actors';
import type { Flock } from '../tile/flock-shape';
import type { TileLife } from '../tile/tile-life';
import { hasTurnSignals } from '../turn-signals';
import type { VisibleAgent } from '../visible-agent';
import { eventScope } from './events';
import type { LifeWorld } from './life-world';
import { hushAlarm } from './noise';

/** So many of those within so many m of its crown look up at a tree that creaks. */
const LOOKS_UP = { reach: 5, most: 2 } as const;

export function signalStreets(world: LifeWorld): SignalStreets {
  const { clock, emojiClock } = world;
  return {
    clock,
    emojiClock,
    tiles: () => world.tiles.values(),
    shown: (life, owner) => standsFree(world, life, owner),
    temper: (owner, from) => world.patience.poke(owner, emojiClock, from),
    people: (at, reach, moods) => tapPeople(world, { at }, reach, moods.length, moods),
  };
}

/** The same for whatever only happens where the visitor looks. */
export function streetsIn(world: LifeWorld, bounds: LngLatBounds | undefined): SignalStreets {
  const streets = signalStreets(world);
  return {
    ...streets,
    shown: (life, owner) =>
      viewIn(life.tile, bounds, 0)(owner.x, owner.y) && streets.shown(life, owner),
  };
}

function tapSignal(world: LifeWorld, { signal }: LifeTap): SignalWent | undefined {
  return signal && (world.signalTaps ??= new SignalTaps()).tap(signal, signalStreets(world));
}

/** Whether someone is there to be seen, and nobody has a hand on them. */
export function standsFree(
  world: LifeWorld,
  life: TileLife,
  owner: Mover | Gatherer | Stall | Flock,
) {
  return (
    world.owns(life, owner) &&
    !world.inspection?.held(owner) &&
    !world.keepsStill(owner) &&
    (!('kind' in owner) || life.visibleMover(owner, world.lastLevels, world.lastCrowd))
  );
}

export function tapOwner(world: LifeWorld, owner: object) {
  for (const life of world.tiles.values()) {
    const mover = life.movers.find((m) => m === owner);
    if (mover) return { life, mover };
  }
}

export function tapPerson(world: LifeWorld, owner: object) {
  for (const life of world.tiles.values()) {
    const person =
      life.movers.find((m) => m === owner && m.kind === 'person') ??
      life.gatherers.find((g) => g === owner);
    if (person) return { life, person };
  }
}

export function syncEventTaps(world: LifeWorld, create = false) {
  if (!create && !world.eventTaps) return;
  const run = world.procession();
  const scope = run && `${run.id}/${eventScope(world, run)}`;
  if (world.eventTaps && world.eventTaps.scope !== scope) {
    world.eventTaps.clear();
    world.eventTaps = undefined;
  }
  if (create && scope)
    world.eventTaps ??= new EventTaps(
      scope,
      world.momentOptions,
      world.emojiMemory,
      world.emojiObserver,
      world.scenes.get(run.id)!.route.kind,
    );
  return world.eventTaps;
}

export function stepEventTaps(world: LifeWorld, dt: number, zoom = 19) {
  world.worksCues?.stepTaps(dt, zoom, world.emojiClock);
  world.crowds?.cues?.step(dt, zoom, world.emojiClock);
  const state = syncEventTaps(world);
  if (!state) return;
  const visible = new Set(
    (world.tapSources?.latest() ?? []).flatMap((t) => (t?.agent.event ? [t.owner] : [])),
  );
  state.step(dt, zoom, world.emojiClock, visible);
  if (state.idle) {
    state.clear();
    world.eventTaps = undefined;
  }
}

function tapProcession(world: LifeWorld, tap: LifeTap, minutes: number, zoom: number) {
  if (!world.procession()) return false;
  const targets = world.tapSources?.read(tap)?.targets ?? [];
  const distance = (agent: VisibleAgent) => {
    return (
      (Math.hypot(
        (agent.lng - tap.at[0]) * Math.cos((tap.at[1] * Math.PI) / 180),
        agent.lat - tap.at[1],
      ) *
        MERCATOR_METERS) /
      360
    );
  };
  if (
    !targets.some(
      (t) =>
        t?.agent.event &&
        (t.agent.vehicle === 'pagoda' || t.agent.glyph === ProcessionGlyph.andas) &&
        distance(t.agent) <= 6 * tap.cellMeters,
    )
  )
    return tap.crowd === true;
  if (zoom < MOMENTS.zoom) return true;
  const seen = new Set<object>();
  const crowd = targets
    .flatMap((target, index) => {
      if (
        !target?.agent.event ||
        target.agent.kind !== 'person' ||
        target.agent.prop ||
        target.agent.vehicle ||
        target.agent.aboard ||
        seen.has(target.owner)
      )
        return [];
      seen.add(target.owner);
      return [{ target, index, distance: distance(target.agent) }];
    })
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .slice(0, 8);
  const state = syncEventTaps(world, true)!;
  for (const { target } of crowd) state.react(target.owner, world.emojiClock, 'festive', 3);
  for (const { target } of crowd)
    if (state.request(target, world.emojiClock, minutes, 'procession-cheer')) break;
  return true;
}

export function tapPeople(
  world: LifeWorld,
  tap: Pick<LifeTap, 'at'>,
  reach: number,
  cap: number,
  moods: EmojiMood | readonly EmojiMood[],
  how: {
    eligible?: (target: TapTarget) => boolean;
    /** The nearest one who can says a line of this scene instead, at this time of day. */
    says?: readonly [minutes: number, scene: DialogueProfile] | undefined;
  } = {},
) {
  const ref = world.tiles.values().next().value;
  if (!ref) return;
  const at = lngLatToTile(ref.tile, ...tap.at),
    seen = new Set<object>();
  const people = (world.tapSources?.latest() ?? [])
    .flatMap((target, index) => {
      if (
        !target ||
        target.agent.kind !== 'person' ||
        target.agent.vehicle ||
        target.agent.prop ||
        target.agent.aboard ||
        target.agent.peddler ||
        (how.eligible && !how.eligible(target)) ||
        seen.has(target.owner)
      )
        return [];
      seen.add(target.owner);
      const p = lngLatToTile(ref.tile, target.agent.lng, target.agent.lat),
        distance = Math.hypot(p.x - at.x, p.y - at.y) / ref.perMeter;
      return distance <= reach ? [{ target, distance, index }] : [];
    })
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .slice(0, cap);
  let { says } = how;
  const duration = 2.5;
  for (const [i, { target }] of people.entries()) {
    const found = tapPerson(world, target.owner);
    const host = found?.life.momentHost.sceneHost;
    if (says && host?.request(found!.person, world.emojiClock, ...says)) {
      says = undefined;
      continue;
    }
    let mood = typeof moods === 'string' ? moods : moods[i % moods.length]!;
    // It takes more than that to frighten a firefighter.
    const { people: looks } = target.agent;
    if (mood === 'scared' && looks?.[0]?.kind === 'firefighter') mood = 'working';
    found?.life.requestEmoji(target.owner, 'person', mood, world.emojiClock, duration);
    world.worksCues?.react(target.owner, world.emojiClock, mood, duration);
    world.crowds?.cues?.react(target.owner, world.emojiClock, mood, duration);
  }
}

/** Whether anybody at all was seen so near a place in meters of a tile, at the last look. */
export const nearby = (
  { tapSources }: LifeWorld,
  life: TileLife,
  at: { x: number; y: number },
  reach: number,
) =>
  !!tapSources?.latest().some((target) => {
    if (!target || target.agent.kind === 'bird' || target.agent.prop === 'branch') return false;
    const { x, y } = lngLatToTile(life.tile, target.agent.lng, target.agent.lat);
    return Math.hypot(x / life.perMeter - at.x, y / life.perMeter - at.y) <= reach;
  });
/** Whoever stands about so near a place goes to stand somewhere else, before something comes down there. */
export function clearsAway(
  world: LifeWorld,
  life: TileLife,
  at: { x: number; y: number },
  reach: number,
) {
  for (const g of life.gatherers) {
    if (Math.hypot(g.x / life.perMeter - at.x, g.y / life.perMeter - at.y) > reach) continue;
    if (!standsFree(world, life, g) || life.engaged(g)) continue;
    life.shoo(g, false);
    life.requestEmoji(g, 'person', 'rushing', world.emojiClock);
  }
}

/** A bough of a clicked tree gives way: whoever is near looks up at first, and then it comes down. */
function tapBough(world: LifeWorld, bough: Bough) {
  if (bough.does === 'breaks' && world.branches.shaken(bough)) return;
  tapPeople(world, { at: [...bough.at] }, bough.radius + LOOKS_UP.reach, LOOKS_UP.most, 'curious');
}

/** How an animal takes a click, or nothing if it wasn't on one. */
function tapAnimal(
  world: LifeWorld,
  { owner, agent }: TapTarget,
  tap: LifeTap,
  zoom = 19,
): TapReply | undefined {
  for (const life of world.tiles.values()) {
    const at = lngLatToTile(life.tile, ...tap.at);
    const flock =
      agent.kind === 'bird' &&
      life.flocks.find(({ birds }) => birds.some((bird) => bird === owner));
    if (flock) {
      life.frighten(flock, at, tap.cellMeters, zoom);
      return { mood: 'scared', temper: 1 };
    }
    const grazer =
      agent.vehicle === 'carabao' && life.gatherers.find((gatherer) => gatherer === owner);
    if (grazer) {
      // Nothing frightens it: it takes a step, or stops one and swishes its tail.
      grazer.pause = grazer.pause > 0 ? 0 : STARTLE.carabao;
      return { mood: 'sideeye', temper: 0 };
    }
    const pet = life.movers.find((m) => m === owner);
    if (pet?.kind === 'dog') return tapDog(world, life, pet, tap);
    if (pet?.kind === 'cat') {
      if (world.petting.likes(pet)) {
        life.pokeEmoji(pet, 'cat', 'happy', world.emojiClock);
        return { mood: 'happy', temper: 0 };
      }
      world.called.forget(pet);
      if (world.still.delete(pet)) pet.lying = false;
      life.bolt(pet, at);
      life.pokeEmoji(pet, 'cat', 'scared', world.emojiClock);
      return { mood: 'scared', temper: 1 };
    }
  }
}

/** It barks, or yawns first if it was resting, and comes along with the mouse if there is one. */
function tapDog(world: LifeWorld, life: TileLife, dog: Mover, tap: LifeTap): TapReply {
  const clock = world.emojiClock;
  const resting = !dog.pointerDog && (dog.lying || dog.pause > 0);
  const clicks = world.called.click(dog, clock, tap.pointer !== 'mouse');
  world.still.delete(dog);
  if (resting) {
    life.wake(dog, world.clock);
    life.pokeEmoji(dog, 'dog', 'yawn', clock);
    return { mood: 'yawn', temper: 0 };
  }
  life.scenes.wake(dog);
  if (clicks > 2) {
    life.pokeEmoji(dog, 'dog', 'furious', clock);
    return { mood: 'furious', temper: 3 };
  }
  barkBack(world, life, dog);
  const [lng, lat] = tileToLngLat(life.tile, dog);
  world.barking.rouse({ lng, lat }, clock, 2);
  return { mood: 'bark', temper: clicks > 1 ? 2 : 0 };
}

/** The other dogs around answer it, the nearest first. */
function barkBack(world: LifeWorld, life: TileLife, dog: Mover) {
  const barking = (m: Mover) => (world.barkUntil?.get(m) ?? 0) > world.emojiClock;
  if (barking(dog)) return;
  const dogs = life.movers
    .map((m, index) => ({ m, index, distance: Math.hypot(m.x - dog.x, m.y - dog.y) }))
    .filter(({ m, distance }) => m.kind === 'dog' && distance <= 40 * life.perMeter && !barking(m))
    .sort(
      (a, b) =>
        Number(b.m === dog) - Number(a.m === dog) ||
        a.distance - b.distance ||
        a.m.rank - b.m.rank ||
        a.index - b.index,
    )
    .slice(0, 6);
  barkInTurn(
    world,
    dogs.map(({ m }) => ({ life, dog: m })),
    dog,
  );
}

/** They bark one after another, the first in `after` seconds. The `clicked` one does so at once. */
function barkInTurn(
  world: LifeWorld,
  dogs: readonly { life: TileLife; dog: Mover }[],
  clicked?: Mover,
  after = 0,
) {
  const clock = world.emojiClock;
  world.barkUntil ??= new WeakMap();
  dogs.forEach(({ life, dog }, index) => {
    const delay =
      after + (index === 0 ? 0 : 0.4 + ((index - 1) * 0.8) / Math.max(1, dogs.length - 2));
    world.barkUntil!.set(dog, clock + delay + 2.5);
    if (dog === clicked) life.pokeEmoji(dog, 'dog', 'bark', clock);
    else life.requestEmoji(dog, 'dog', 'bark', clock, 2.5, delay);
  });
}

/** The dogs around a place take up the noise there, the nearest first. */
function barkAt(world: LifeWorld, { at: [lng, lat] }: Pick<LifeTap, 'at'>, reach: number) {
  const first = dogNear(world, { lng, lat }, reach);
  if (first) barkBack(world, first.life, first.dog);
}

/** The dog nearest to a place, no more than so many m off. */
export function dogNear(
  world: LifeWorld,
  { lng, lat }: { lng: number; lat: number },
  reach: number,
  fit = (life: TileLife, dog: Mover) => world.owns(life, dog),
) {
  let first: { life: TileLife; dog: Mover; far: number } | undefined;
  for (const life of world.tiles.values()) {
    const from = lngLatToTile(life.tile, lng, lat);
    for (const dog of life.movers) {
      if (dog.kind !== 'dog') continue;
      const far = Math.hypot(dog.x - from.x, dog.y - from.y) / life.perMeter;
      if (far <= (first?.far ?? reach) && fit(life, dog)) first = { life, dog, far };
    }
  }
  return first;
}

/** The dogs bark at the thunder that has just come. One that shelters or rests by a stall stays there. */
export function barkAtThunder(world: LifeWorld, view: LngLatBounds) {
  const dogs = thunderstruck(world.tiles.values(), view, (life, dog) =>
    standsFree(world, life, dog),
  );
  for (const { life, dog } of dogs) if (!life.engaged(dog)) life.wake(dog, world.clock);
  barkInTurn(world, dogs, undefined, THUNDER.after);
}

/** The clicked and petted ones on the map that are free to come; one that got there shows it is happy. */
export function comingAlong(world: LifeWorld) {
  const dogs = world.called.coming(world.emojiClock);
  if (!dogs.length) return dogs;
  const here = new Set<Mover>();
  for (const life of world.tiles.values())
    for (const m of life.movers) {
      if (!isPet(m) || !dogs.includes(m) || !world.owns(life, m) || world.still.has(m)) continue;
      const wait = world.called.greeting(m, world.emojiClock);
      if (wait !== undefined) life.requestEmoji(m, m.kind, 'happy', world.emojiClock, 2.5, wait);
      // One that was with a cart or a tree is on its way from there first (`LocalScenes.wake`).
      if ((life.scenes.visits.get(m)?.state ?? 'return') === 'return') here.add(m);
    }
  return dogs.filter((dog) => here.has(dog));
}

/** Someone on foot greets the visitor once, and then wants to be left alone. */
function pokePerson(
  world: LifeWorld,
  life: TileLife,
  person: Mover | Gatherer,
  minutes: number,
): TapReply {
  const clock = world.emojiClock;
  const mover = 'kind' in person;
  const engaged = life.engaged(person);
  const steady = person.pause > 0 || (mover && person.v === 0);
  const inRoad = steady && !engaged && !life.canIdle(person, POKED.roadM);
  const figure = (mover ? person.group?.[0] : person.walker)?.figure ?? 'adult';
  const reply = takesIt(figure, world.patience.poke(person, clock, inRoad ? 1 : 0), inRoad);
  if (reply.temper && !engaged) {
    if (mover) life.hurry(person, world.clock, POKED.hurryS + reply.temper - 1);
    else life.shoo(person);
  }
  if (!reply.temper && life.momentHost.sceneHost.request(person, clock, minutes))
    life.requestEmoji(person, 'person', reply.mood, clock, 2.5, 0, 8);
  else life.pokeEmoji(person, 'person', reply.mood, clock);
  return reply;
}

/** `LifeWorld.hurryAhead`. */
export function hurryAhead(
  world: LifeWorld,
  life: TileLife,
  at: { x: number; y: number },
  { hx, hy }: { hx: number; hy: number },
  side = 3,
) {
  const seen = new Set<object>();
  let count = 0;
  for (const candidate of world.tapSources?.latest() ?? []) {
    if (
      !candidate ||
      candidate.agent.kind !== 'person' ||
      candidate.agent.vehicle ||
      seen.has(candidate.owner)
    )
      continue;
    seen.add(candidate.owner);
    const p = lngLatToTile(life.tile, candidate.agent.lng, candidate.agent.lat);
    const dx = p.x - at.x,
      dy = p.y - at.y;
    const ahead = (dx * hx + dy * hy) / life.perMeter;
    const off = Math.abs(dx * hy - dy * hx) / life.perMeter;
    if (ahead < 0 || ahead > 25 || off > side) continue;
    const found = tapPerson(world, candidate.owner);
    if (!found) continue;
    const { life: tile, person } = found;
    if ('kind' in person) {
      if (tile.scenes.visits.has(person)) continue;
      tile.hurry(person, world.clock);
    } else {
      const { before } = POKED;
      if (ahead > before.ahead || off > before.side || tile.engaged(person)) continue;
      tile.shoo(person);
    }
    tile.requestEmoji(person, 'person', 'rushing', world.emojiClock);
    if (++count >= 8) break;
  }
}

/** Off from water in flood: whoever was on their way to it turns round, and all of them hurry. */
function backAway(life: TileLife, person: Mover | Gatherer, { lng, lat }: Heard, clock: number) {
  if (life.engaged(person)) return;
  if (!('kind' in person)) return life.shoo(person);
  const water = lngLatToTile(life.tile, lng, lat);
  const nearer = (water.x - person.x) * person.hx + (water.y - person.y) * person.hy > 0;
  if (nearer && !person.crossingWait && !person.turning && life.canIdle(person)) {
    life.beginTurn(person);
    life.turnBack(person);
  }
  life.hurry(person, clock, BACKS_AWAY);
}

/** Someone near to what was heard at the banks looks up (life/bystander.ts). */
export function notice(
  world: LifeWorld,
  heard: readonly Heard[] = [],
  sunAltitude = 90,
  view?: LngLatBounds,
  minutes = 720,
) {
  for (const cue of heard) {
    const bystanders = (world.bystanders ??= new Bystanders());
    const people = world.tapSources?.latest() ?? [];
    for (const { owner } of bystanders.near(cue, people, world.emojiClock, view)) {
      const found = tapPerson(world, owner);
      if (!found || world.keepsStill(owner)) continue;
      const { life, person } = found;
      if (life.momentHost.moments.busy(person) || person.crossingWait?.waiting) continue;
      if (cue.kind === 'torrent') {
        backAway(life, person, cue, world.clock);
        const { sceneHost } = life.momentHost;
        if (!sceneHost.request(person, world.emojiClock, minutes, 'torrent'))
          life.requestEmoji(person, 'person', 'scared', world.emojiClock);
        bystanders.noticed(cue, owner, world.emojiClock);
        break;
      }
      const spooked =
        cue.kind === 'slump' || (sunAltitude < LOOKS.dark && cue.kind === 'creak' && !cue.calm);
      // Whoever sits, works or waits for something only looks up from it.
      if (!life.engaged(person)) {
        if (spooked && 'kind' in person) life.hurry(person, world.clock);
        else if (life.canIdle(person, LOOKS.room))
          person.pause = Math.max(person.pause, LOOKS.seconds);
      }
      life.requestEmoji(person, 'person', spooked ? 'scared' : 'curious', world.emojiClock);
      bystanders.noticed(cue, owner, world.emojiClock);
      break;
    }
  }
}

function tapAgent(
  world: LifeWorld,
  target: TapTarget,
  minutes = 720,
  zoom = 19,
  rain = 0,
): TapReply | undefined {
  const clock = world.emojiClock;
  if (target.agent.peddler) {
    for (const [life, population] of world.peddlers) {
      const owner = population.owners.find((o) => o === target.owner);
      if (!owner) continue;
      // They call for whoever asks, and only find it funny.
      const mood = HAILED[world.patience.poke(owner, clock)]!;
      owner.hailed = mood;
      if (!life.scenes.raining && world.buyers.call(life, owner)) {
        // In the dark a dog has something to say about it, once the call has died away.
        const dark = (world.peddlerWeather?.sunAltitude ?? 0) < 0;
        const near = dark && dogNear(world, target.agent, 120);
        if (near) near.life.requestEmoji(near.dog, 'dog', 'bark', clock, 2.5, 3.5);
      }
      return { mood, temper: 0 };
    }
    return;
  }
  const crowd = world.crowds?.cues?.tapped(target, clock, minutes, world.patience);
  if (crowd) return crowd;
  if (target.agent.vehicle === 'cart') {
    for (const life of world.tiles.values()) {
      const stall = [...life.allStalls()].find((s) => s === target.owner);
      if (!stall) continue;
      if (stall.open === false) return;
      const { tarp } = stall;
      if (!tarp?.open && rain >= MOMENTS.rain) return;
      const reply = takesIt('adult', world.patience.poke(stall, clock));
      // They sell nothing from under a tarp, and talk of the weather instead.
      if (tarp?.open && !reply.temper)
        reply.mood = !tarp.out ? 'cleared' : tarp.open < 1 ? 'tarp' : 'rained';
      else if (!reply.temper) {
        const visible = new Set(
          world.tapSources?.latest().flatMap((t) => (t ? [t.owner] : [])) ?? [],
        );
        life.scenes.purchase(
          stall,
          life.movers.filter((m) => visible.has(m) && world.owns(life, m)),
        );
      }
      life.pokeEmoji(stall, 'person', reply.mood, clock);
      return reply;
    }
  }
  if (target.agent.kind === 'person' && !target.agent.vehicle && zoom >= MOMENTS.zoom) {
    if (target.agent.event && !target.agent.prop)
      return syncEventTaps(world, true)?.answer(target, clock, minutes, world.patience);
    const crew = world.worksCues?.tapped(target, clock, minutes, world.patience);
    if (crew) return crew;
    for (const life of world.tiles.values()) {
      const person =
        life.movers.find((m) => m === target.owner && m.kind === 'person') ??
        life.gatherers.find((g) => g === target.owner);
      if (person) return pokePerson(world, life, person, minutes);
    }
  }
  for (const life of target.agent.parked ? world.tiles.values() : []) {
    const parked = life.parked.find((p) => p === target.owner);
    if (!parked) continue;
    if (!hasTurnSignals(parked.vehicle) || parked.vehicle === 'tricycle') return;
    if (hushAlarm(world, parked)) {
      life.pokeEmoji(parked, 'driver', 'hush', clock);
      return { mood: 'hush', temper: 0 };
    }
    const seconds = POKED.alarmS[world.patience.poke(parked, clock) ? 1 : 0];
    (world.alarms ??= new WeakMap()).set(parked, { from: clock, until: clock + seconds });
    life.pokeEmoji(parked, 'driver', 'honk', clock);
    return { mood: 'honk', temper: 1 };
  }
  const owned = tapOwner(world, target.owner);
  if (!owned) {
    for (const place of [
      ...(world.landfills ?? []),
      ...(world.docks ?? []),
      ...(world.buildings ?? []),
      ...world.depots,
    ]) {
      const reply = place.tapped(target.owner);
      if (reply) return reply;
    }
    return world.crash?.tapped(target.owner);
  }
  const { life, mover } = owned;
  if (mover.kind === 'boat') {
    const reply = takesIt('adult', world.patience.poke(mover, clock));
    life.pokeEmoji(mover, 'person', reply.mood, clock);
    return reply;
  }
  if (mover.kind !== 'vehicle' && !mover.train) return;
  const stopped = !mover.train && (mover.v ?? mover.speed) < EMOJI.stoppedSpeed * life.perMeter;
  const temper = mover.train ? 0 : world.patience.poke(mover, clock, stopped ? 1 : 0);
  const reply = takesIt('driver', temper);
  life.pokeEmoji(mover, 'driver', reply.mood, clock);
  if (stopped) life.moveOn(mover);
  const at = mover.train
    ? life.pose(mover)
    : lngLatToTile(life.tile, target.agent.lng, target.agent.lat);
  const forward = mover.train
    ? { x: at.x + mover.hx, y: at.y + mover.hy }
    : lngLatToTile(life.tile, ...(target.agent.ahead ?? [target.agent.lng, target.agent.lat]));
  const distance = Math.hypot(forward.x - at.x, forward.y - at.y) || 1;
  const hx = (forward.x - at.x) / distance,
    hy = (forward.y - at.y) / distance;
  world.hurryAhead(life, at, { hx, hy }, mover.train ? 8 : 3);
  return reply;
}

function tapTree(world: LifeWorld, tap: LifeTap, zoom: number) {
  let selected: { life: TileLife; perch: number; distance: number } | undefined;
  const offer = (life: TileLife, perch: number, x: number, y: number, reach: number) => {
    const at = lngLatToTile(life.tile, ...tap.at);
    const distance = Math.hypot(x - at.x, y - at.y) / life.perMeter;
    if (distance <= reach && (!selected || distance < selected.distance))
      selected = { life, perch, distance };
  };
  for (const life of world.tiles.values()) {
    const { perches } = life.geo;
    // On a crown it is on the nearest tree, whoever sits in it; else on a flock.
    if (tap.ground === 'crown')
      for (let i = 0; i < perches.length; i += 2) {
        const [x, y] = [perches[i]!, perches[i + 1]!];
        if (world.owns(life, { x, y })) offer(life, i / 2, x, y, STARTLE.crown);
      }
    else
      for (const flock of life.flocks)
        if (flock.perched && world.owns(life, flock))
          offer(life, flock.perch, flock.x, flock.y, 1.5 * tap.cellMeters);
  }
  if (!selected) return false;
  const { life, perch } = selected;
  const flocks = life.flocks.filter((f) => f.perched && f.perch === perch && world.owns(life, f));
  for (const flock of flocks)
    if (tap.ground === 'crown') life.frighten(flock, flock, tap.cellMeters, zoom);
    else life.flushFlock(flock, zoom);
  return flocks.length > 0;
}

function tapRice(world: LifeWorld, tap: LifeTap) {
  for (const life of world.tiles.values()) {
    const at = lngLatToTile(life.tile, ...tap.at);
    if (inTile(at) && world.owns(life, at)) return life.scatterFeed(at, tap, world.emojiClock);
  }
  return false;
}

export function resolveTaps(
  world: LifeWorld,
  taps: readonly LifeTap[] | undefined,
  minutes = 720,
  zoom = 19,
  rain = 0,
) {
  for (const { bough } of taps ?? []) if (bough) tapBough(world, bough);
  world.tapReceipts =
    taps?.length && world.tapSources
      ? taps.slice(0, 4).map((tap) =>
          resolveTap(tap, world.tapSources!, {
            folklore: (id, tap) => {
              if (!world.folklore.tap(id, world.emojiClock)) return false;
              tapPeople(world, tap, 10, 6, 'scared');
              return true;
            },
            agent: (target, tap) =>
              world.kites.wave(target.owner, target.agent) ??
              world.lots.people.wave(target.owner) ??
              world.rescue.wave(target.owner) ??
              tapAnimal(world, target, tap, zoom) ??
              tapAgent(world, target, minutes, zoom, rain),
            signal: (tap) => tapSignal(world, tap),
            procession: (tap) => tapProcession(world, tap, minutes, zoom),
            carnival: (tap) => tapPeople(world, { ...tap, at: tap.carnival!.at }, 15, 8, 'party'),
            candle: (tap) => {
              if (!world.seasonalConfig?.visitors) return;
              tapPeople(world, { ...tap, at: tap.candle!.at }, 6, 8, 'pray', {
                eligible: (target) => {
                  const person = tapPerson(world, target.owner)?.person;
                  return !!person && 'seasonal' in person && person.seasonal === 'visitors';
                },
              });
            },
            tree: (tap) => tapTree(world, tap, zoom),
            rice: (tap) => tapRice(world, tap),
            feel: (tap, { moods, reach, cap, says }) =>
              moods[0] === 'bark'
                ? barkAt(world, tap, reach)
                : tapPeople(world, tap, reach, cap, moods, { says: says && [minutes, says] }),
          }),
        )
      : undefined;
}

/** The visitor's flashlight falls on whoever is in it, until the last has got over it. */
export function shine(world: LifeWorld, light: LifeLight | undefined, minutes = 720) {
  if (!light && !world.dazzle) return;
  world.dazzle ??= new Dazzle();
  const along = light ? world.called.coming(world.emojiClock) : [];
  world.dazzle.step(light, world.tiles.values(), {
    clock: world.clock,
    emojiClock: world.emojiClock,
    minutes,
    free: (life, m) =>
      world.owns(life, m) &&
      !world.inspection?.held(m) &&
      !world.keepsStill(m) &&
      life.visibleMover(m, world.lastLevels, world.lastCrowd) &&
      (m.kind === 'cat'
        ? !life.fleeing(m) && !world.petting.fond.has(m) && !along.includes(m)
        : !m.vehicle &&
          !m.crossingWait?.commitments.length &&
          !life.engaged(m) &&
          !life.scenes.held(m)),
  });
  if (!light && world.dazzle.over(world.clock)) world.dazzle = undefined;
}
