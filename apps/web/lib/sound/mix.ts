import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import type { LoopName, ShotName } from './synth';

/** How loud, 0-1, and where from: -1 (left) to 1 (right). */
export type Level = { gain: number; pan: number };
/** What a set of agents adds up to: `power` grows with how many there are and how near. */
type Crowd = { power: number; pan: number };
type Heard = LoopName | ShotName;

/** Gains that make the sounds equally loud to the ear, then set how far each stands out. */
const LOOP_GAIN: Record<LoopName, number> = {
  rain: 0.55,
  wind: 0.35,
  water: 0.45,
  crickets: 0.1,
  frogs: 0.16,
  tricycle: 0.34,
  motorcycle: 0.32,
  car: 0.22,
  diesel: 0.38,
  motorboat: 0.45,
  paddle: 0.4,
  train: 0.95,
  crowd: 0.16,
};
export const SHOT_GAIN: Record<ShotName, number> = {
  bell: 0.6,
  rooster: 0.3,
  bark: 0.3,
  meow: 0.2,
  chirp: 0.12,
  coo: 0.4,
  quack: 0.25,
  jeepHorn: 0.22,
  tricycleHorn: 0.16,
  bikeBell: 0.16,
};

/** The loop each craft runs on; the ones that aren't here pass in silence. */
const CRAFT_LOOPS: Partial<Record<NonNullable<SoundingAgent['vehicle']>, LoopName>> = {
  car: 'car',
  ambulance: 'car',
  police: 'car',
  motorcycle: 'motorcycle',
  tricycle: 'tricycle',
  jeepney: 'diesel',
  bus: 'diesel',
  truck: 'diesel',
  firetruck: 'diesel',
  motorboat: 'motorboat',
  'hand-tractor': 'motorboat',
  banca: 'paddle',
  rowboat: 'paddle',
  baroto: 'paddle',
  voyador: 'paddle',
};
/** An event's people walk in a throng that is drawn around them but not simulated. */
const THRONG = 4;
/** Times a minute one of them at the middle of a close view calls or sounds its horn. */
const CALLS_A_MINUTE = {
  bark: 1.5,
  meow: 0.7,
  chirp: 2,
  coo: 1.5,
  quack: 3,
  jeepHorn: 0.8,
  tricycleHorn: 0.7,
  bikeBell: 1.2,
} as const satisfies Partial<Record<ShotName, number>>;
const VEHICLE_CALLS: Partial<Record<string, ShotName>> = {
  jeepney: 'jeepHorn',
  tricycle: 'tricycleHorn',
  bicycle: 'bikeBell',
};
const BIRD_CALLS: Partial<Record<string, ShotName>> = {
  maya: 'chirp',
  swallow: 'chirp',
  pigeon: 'coo',
  duck: 'quack',
};
const ROOSTERS_A_MINUTE = { dawn: 9, day: 0.8 };
const LEAF_BIRDS_A_MINUTE = 5;

const WATER = ['water_river', 'water_stream', 'water_sea'] as const;
const GREEN = [
  'trees',
  'tree',
  'tree_crown',
  'grass',
  'park',
  'shrubs',
  'planting',
  'farmland',
] as const;

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const ramp = (from: number, to: number, x: number) => clamp((x - from) / (to - from));

/** How close to the ground the view is: silent streets from far up, all there at z19. */
export const nearness = (zoom: number) => ramp(13.5, 19, zoom);

const share = (cover: Surroundings['cover'], classes: readonly (keyof Surroundings['cover'])[]) =>
  classes.reduce((sum, cls) => sum + (cover[cls] ?? 0), 0);

/** A place in half-views from the center: x and y run -1 to 1 across the view. */
export function offset(bounds: Surroundings['bounds'], lng: number, lat: number): [number, number] {
  const [west, south, east, north] = bounds;
  return [(2 * (lng - west)) / (east - west) - 1, (2 * (lat - south)) / (north - south) - 1];
}

const loopOf = (agent: SoundingAgent): LoopName | undefined => {
  // A ball or a crumb is packed as a person too.
  if (agent.kind === 'person') return agent.prop ? undefined : 'crowd';
  if (agent.kind === 'train') return 'train';
  // A boat is heard while it makes way; an event's boats leave no wake.
  if (agent.parked || (agent.kind === 'boat' && !agent.wake && !agent.event)) return undefined;
  return agent.vehicle && CRAFT_LOOPS[agent.vehicle];
};
const callOf = (agent: SoundingAgent): ShotName | undefined => {
  if (agent.kind === 'dog') return 'bark';
  if (agent.kind === 'cat') return 'meow';
  if (agent.bird) return BIRD_CALLS[agent.bird.species];
  return agent.vehicle && !agent.parked ? VEHICLE_CALLS[agent.vehicle] : undefined;
};

/** Add up the agents by what they sound like. */
export function crowds({ agents, bounds }: Pick<Surroundings, 'agents' | 'bounds'>) {
  const out = new Map<Heard, Crowd>();
  const add = (name: Heard, power: number, x: number) => {
    let crowd = out.get(name);
    if (!crowd) out.set(name, (crowd = { power: 0, pan: 0 }));
    crowd.pan = (crowd.pan * crowd.power + clamp(x, -1, 1) * power) / (crowd.power + power);
    crowd.power += power;
  };
  for (const agent of agents) {
    const loop = loopOf(agent);
    const call = callOf(agent);
    if (!loop && !call) continue;
    const [x, y] = offset(bounds, agent.lng, agent.lat);
    const near = clamp(1 - Math.hypot(x, y) / 1.5) ** 2;
    if (near === 0) continue;
    const people = loop === 'crowd' ? (agent.people?.length ?? 1) * (agent.event ? THRONG : 1) : 1;
    if (loop) add(loop, near * people, x);
    if (call) add(call, near, x);
  }
  return out;
}

/** Many sources get louder ever more slowly: one at the center is 0.66, ten are nearly 1. */
const loudness = (power: number) => Math.sqrt(power / (power + 1.3));

/** How loud each loop plays now; the ones left out are silent. */
export function loopLevels(s: Surroundings, heard = crowds(s)): Map<LoopName, Level> {
  const out = new Map<LoopName, Level>();
  const set = (name: LoopName, level: number, pan = 0) => {
    const gain = LOOP_GAIN[name] * clamp(level);
    if (gain > 0.004) out.set(name, { gain, pan: pan * 0.7 });
  };
  const near = nearness(s.zoom);
  for (const [name, { power, pan }] of heard)
    // A murmur takes a crowd: one or two people pass in silence.
    if (name === 'crowd') set(name, near * ramp(2, 25, power), pan);
    else if (name in LOOP_GAIN) set(name as LoopName, near * loudness(power), pan);
  const green = share(s.cover, GREEN);
  const night = ramp(-3, -9, s.sunAltitude);
  const dry = 1 - 0.8 * s.rain;
  set('rain', s.rain * (0.6 + 0.4 * near));
  // Up high there is little but wind; on the ground it is in the leaves.
  set('wind', s.wind * (0.35 * (1 - near) + near * (0.12 + 0.5 * Math.sqrt(green))));
  set('water', ramp(14.5, 19, s.zoom) * Math.sqrt(3 * share(s.cover, WATER)));
  set('crickets', night * dry * ramp(15, 18, s.zoom) * Math.sqrt(green + 0.05));
  set('frogs', night * ramp(15, 18, s.zoom) * Math.sqrt(2 * (s.cover.farmland ?? 0)));
  return out;
}

const inHours = ({ from, to }: { from: number; to: number }, hour: number) =>
  from <= to ? hour >= from && hour < to : hour >= from || hour < to;

/** A `pan` of null is anywhere in view. */
export type Call = { name: ShotName; perMinute: number; pan: number | null; gain: number };

/** What may call out now, and how often. */
export function calls(
  s: Surroundings,
  roosters: { from: number; to: number } | undefined,
  heard = crowds(s),
): Call[] {
  const near = nearness(s.zoom);
  const out: Call[] = [];
  for (const [name, { power, pan }] of heard) {
    if (!(name in CALLS_A_MINUTE)) continue;
    const call = name as keyof typeof CALLS_A_MINUTE;
    const perMinute = Math.min(8, CALLS_A_MINUTE[call] * power);
    out.push({ name: call, perMinute, pan, gain: SHOT_GAIN[call] * near });
  }
  const day = ramp(-4, 2, s.sunAltitude);
  const green = share(s.cover, GREEN);
  const close = ramp(15, 18, s.zoom);
  if (s.rain === 0 && close > 0) {
    // Roosters live around houses, whether or not one is drawn.
    const homes = clamp(4 * (s.cover.building ?? 0));
    const dawn = roosters && inHours(roosters, s.minutes / 60);
    if (roosters && homes > 0.1 && (dawn || day > 0.5))
      out.push({
        name: 'rooster',
        perMinute: homes * (dawn ? ROOSTERS_A_MINUTE.dawn : ROOSTERS_A_MINUTE.day),
        pan: null,
        gain: SHOT_GAIN.rooster * (0.3 + 0.7 * close),
      });
    if (day > 0.5 && green > 0.05)
      out.push({
        name: 'chirp',
        perMinute: LEAF_BIRDS_A_MINUTE * clamp(2 * green),
        pan: null,
        gain: SHOT_GAIN.chirp * close,
      });
  }
  return out;
}
