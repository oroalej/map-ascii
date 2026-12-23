import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import type { RuntimeCityLife, RuntimeLifeSounds } from '@atlas/shared';
import { airOf, habit } from './air';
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
  siren: 0.2,
  yelp: 0.16,
  sizzle: 0.14,
  crossingBell: 0.2,
  tinRoof: 0.4,
  cicadas: 0.12,
  steps: 0.2,
  carnival: 0.24,
  musicBox: 0.16,
  drums: 0.6,
  cityHum: 0.3,
  wetRoad: 0.16,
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
  vendorBell: 0.2,
  takatak: 0.3,
  trainHorn: 0.4,
  moo: 0.4,
  bounce: 0.4,
  burst: 0.5,
  thunder: 0.9,
  gecko: 0.3,
  schoolBell: 0.16,
  airBrake: 0.12,
  twitter: 0.1,
  ghost: 0.25,
  carHorn: 0.26,
  truckHorn: 0.34,
  whoop: 0.1,
  greeting: 0.2,
  coins: 0.2,
  cheer: 0.25,
  rideBell: 0.15,
  flame: 0.2,
  flutter: 0.25,
  launch: 0.18,
  grains: 0.25,
  button: 0.1,
  screech: 0.2,
  splash: 0.25,
  yawn: 0.16,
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
  vendorBell: 5,
  takatak: 5,
  trainHorn: 1.5,
  moo: 1.5,
  bounce: 14,
  airBrake: 0.8,
  twitter: 2,
  ghost: 3,
} as const satisfies Partial<Record<ShotName, number>>;
const VEHICLE_CALLS: Partial<Record<string, ShotName>> = {
  jeepney: 'jeepHorn',
  tricycle: 'tricycleHorn',
  bicycle: 'bikeBell',
  bus: 'airBrake',
  truck: 'airBrake',
};
const BIRD_CALLS: Partial<Record<string, ShotName>> = {
  maya: 'chirp',
  swallow: 'twitter',
  pigeon: 'coo',
  duck: 'quack',
};
const ROOSTERS_A_MINUTE = { dawn: 9, day: 0.8 };
const LEAF_BIRDS_A_MINUTE = 5;
const GECKOS_A_MINUTE = 1.5;
const THUNDER_A_MINUTE = 1.8;
const PLACE_SOUNDS = {
  carnival: 'carnival',
  'christmas-tree': 'musicBox',
  ghost: 'ghost',
} as const;

const WATER = ['water_river', 'water_stream', 'water_sea'] as const;
const ROOFS = [
  'building',
  'building_daytime',
  'building_school',
  'building_market',
  'building_religious',
  'building_hospital',
  'building_station',
] as const;
const ROAD_LOOPS = ['tricycle', 'motorcycle', 'car', 'diesel'] as const;
const TREES = ['trees', 'tree', 'tree_crown'] as const;
const GREEN = [...TREES, 'grass', 'park', 'shrubs', 'planting', 'farmland'] as const;

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const ramp = (from: number, to: number, x: number) => clamp((x - from) / (to - from));

/** How close to the ground the view is: silent streets from far up, all there at z19. */
export const nearness = (zoom: number) => ramp(13.5, 19, zoom);

const share = (cover: Surroundings['cover'], classes: readonly (keyof Surroundings['cover'])[]) =>
  classes.reduce((sum, cls) => sum + (cover[cls] ?? 0), 0);

/** How much of a city the view holds, 0-1. */
const built = (s: Surroundings) => Math.sqrt(clamp(3 * share(s.cover, ROOFS)));

/** A place in half-views from the center: x and y run -1 to 1 across the view. */
export function offset(bounds: Surroundings['bounds'], lng: number, lat: number): [number, number] {
  const [west, south, east, north] = bounds;
  return [(2 * (lng - west)) / (east - west) - 1, (2 * (lat - south)) / (north - south) - 1];
}

/** The sounds the city pack times, and its peddlers who ring a bell. */
export type LocalSounds = Omit<RuntimeLifeSounds, 'bells'> &
  Pick<RuntimeCityLife, 'rhythm' | 'rhythm_days'> & { bellRingers?: ReadonlySet<string> };

/** Tell `hear` each sound an agent makes, and how many times over. */
function listen(
  agent: SoundingAgent,
  { event }: Pick<Surroundings, 'event'>,
  { bellRingers }: LocalSounds,
  hear: (name: Heard, times?: number) => void,
) {
  const { kind, vehicle, peddler } = agent;
  // A closed crossing's barrier: the one line that is drawn however short.
  if (agent.line) {
    if (agent.line.short) hear('crossingBell');
    return;
  }
  if (kind === 'person') {
    // A ball or a crumb is packed as a person too.
    // So is an ember of burning straw, which has a name of its own.
    if (agent.prop === 'ball' && !agent.fieldLabel) hear('bounce');
    if (agent.prop) return;
    // What a farmer leads or drives comes with the farmer.
    if (vehicle === 'carabao') hear('moo');
    if (vehicle === 'hand-tractor') hear('motorboat');
    const people = agent.people?.length ?? 1;
    hear('crowd', people * (agent.event ? THRONG : 1));
    if (agent.event) {
      if (event === 'parade') hear('drums');
    } else {
      // Whoever stands or sits keeps both feet still.
      const walking = agent.people?.filter((look) => look.flap !== 0).length ?? 0;
      if (walking) hear('steps', walking);
    }
    if (peddler?.prop === 'fry-cart') hear('sizzle');
    if (peddler?.prop === 'chest-tray') hear('takatak');
    if (peddler && bellRingers?.has(peddler.id)) hear('vendorBell');
  } else if (kind === 'dog') hear('bark');
  else if (kind === 'cat') hear('meow');
  else if (kind === 'train') {
    if (agent.parked) return;
    hear('train');
    // Its cars come one by one, and only the first of them blows.
    if (vehicle === 'locomotive') hear('trainHorn');
  } else if (agent.bird) {
    const call = BIRD_CALLS[agent.bird.species];
    if (call) hear(call);
  } else if (vehicle && !agent.parked) {
    if (agent.beacon) hear(vehicle === 'police' ? 'yelp' : 'siren');
    // A boat is heard while it makes way; an event's boats leave no wake.
    if (kind === 'boat' && !agent.wake && !agent.event) return;
    const loop = CRAFT_LOOPS[vehicle];
    if (loop) hear(loop);
    const call = VEHICLE_CALLS[vehicle];
    if (call) hear(call);
  }
}

/** Add up the agents and places around the view by what they sound like. */
export function crowds(s: Surroundings, local: LocalSounds = {}) {
  const out = new Map<Heard, Crowd>();
  let x = 0;
  let near = 0;
  const hear = (name: Heard, times = 1) => {
    const power = near * times;
    let crowd = out.get(name);
    if (!crowd) out.set(name, (crowd = { power: 0, pan: 0 }));
    crowd.pan = (crowd.pan * crowd.power + clamp(x, -1, 1) * power) / (crowd.power + power);
    crowd.power += power;
  };
  const moveTo = ({ lng, lat }: { lng: number; lat: number }) => {
    const at = offset(s.bounds, lng, lat);
    x = at[0];
    near = clamp(1 - Math.hypot(...at) / 1.5) ** 2;
    return near > 0;
  };
  for (const agent of s.agents) if (moveTo(agent)) listen(agent, s, local, hear);
  for (const place of s.places) if (moveTo(place)) hear(PLACE_SOUNDS[place.kind]);
  return out;
}

/** Many sources get louder ever more slowly: one at the center is 0.66, ten are nearly 1. */
const loudness = (power: number) => Math.sqrt(power / (power + 1.3));

const inHours = ({ from, to }: { from: number; to: number }, hour: number) =>
  from <= to ? hour >= from && hour < to : hour >= from || hour < to;

/** How loud each loop plays now; the ones left out are silent. */
export function loopLevels(
  s: Surroundings,
  local: LocalSounds = {},
  heard = crowds(s, local),
): Map<LoopName, Level> {
  const out = new Map<LoopName, Level>();
  const air = airOf(s, local);
  const set = (name: LoopName, level: number, pan = 0) => {
    const gain = LOOP_GAIN[name] * clamp(level * habit(name, air));
    if (gain > 0.004) out.set(name, { gain, pan: pan * 0.7 });
  };
  const near = nearness(s.zoom);
  for (const [name, { power, pan }] of heard)
    // A murmur takes a crowd: one or two people pass in silence.
    if (name === 'crowd') set(name, near * ramp(2, 25, power), pan);
    else if (name === 'steps') set(name, ramp(17.5, 20.5, s.zoom) * loudness(power / 3), pan);
    // Music is for those who come close.
    else if (name === 'carnival') set(name, ramp(16, 19, s.zoom) * loudness(power), pan);
    else if (name === 'musicBox') set(name, ramp(17.5, 19.5, s.zoom) * loudness(power), pan);
    else if (name in LOOP_GAIN) set(name as LoopName, near * loudness(power), pan);
  const green = share(s.cover, GREEN);
  const night = ramp(-3, -9, s.sunAltitude);
  const dry = 1 - 0.8 * s.rain;
  // The city as a whole, from too far up to tell one engine from another; by its own rhythm.
  set('cityHum', (1 - 0.8 * near) * air.busy * built(s));
  const wheels = ROAD_LOOPS.reduce((sum, name) => sum + (heard.get(name)?.power ?? 0), 0);
  set('wetRoad', s.rain * near * loudness(wheels));
  set('rain', s.rain * (0.6 + 0.4 * near));
  set('tinRoof', s.rain * ramp(15.5, 19, s.zoom) * Math.sqrt(2 * share(s.cover, ROOFS)));
  const { cicadas } = local;
  if (
    cicadas &&
    inHours(cicadas.hours, s.minutes / 60) &&
    cicadas.months?.includes(s.month) !== false
  )
    set('cicadas', dry * ramp(15, 18, s.zoom) * Math.sqrt(2 * share(s.cover, TREES)));
  // Up high there is little but wind; on the ground it is in the leaves.
  set('wind', s.wind * (0.35 * (1 - near) + near * (0.12 + 0.5 * Math.sqrt(green))));
  set('water', ramp(14.5, 19, s.zoom) * Math.sqrt(3 * share(s.cover, WATER)));
  set('crickets', night * dry * ramp(15, 18, s.zoom) * Math.sqrt(green + 0.05));
  set('frogs', night * ramp(15, 18, s.zoom) * Math.sqrt(2 * (s.cover.farmland ?? 0)));
  return out;
}

/** A `pan` of null is anywhere in view. */
export type Call = { name: ShotName; perMinute: number; pan: number | null; gain: number };

/** What may call out now, and how often. */
export function calls(s: Surroundings, local: LocalSounds = {}, heard = crowds(s, local)): Call[] {
  const near = nearness(s.zoom);
  const air = airOf(s, local);
  const out: Call[] = [];
  for (const [name, { power, pan }] of heard) {
    if (!(name in CALLS_A_MINUTE)) continue;
    const call = name as keyof typeof CALLS_A_MINUTE;
    const perMinute = Math.min(14, CALLS_A_MINUTE[call] * power * habit(call, air));
    out.push({ name: call, perMinute, pan, gain: SHOT_GAIN[call] * near });
  }
  const day = ramp(-4, 2, s.sunAltitude);
  const green = share(s.cover, GREEN);
  const close = ramp(15, 18, s.zoom);
  const homes = clamp(4 * (s.cover.building ?? 0));
  const { roosters, geckos } = local;
  if (s.rain > 0)
    out.push({
      name: 'thunder',
      perMinute: THUNDER_A_MINUTE,
      pan: null,
      gain: SHOT_GAIN.thunder * s.rain,
    });
  else if (close > 0) {
    // Roosters live around houses, whether or not one is drawn.
    const dawn = roosters && inHours(roosters.hours, s.minutes / 60);
    if (roosters && homes > 0.1 && (dawn || day > 0.5))
      out.push({
        name: 'rooster',
        perMinute: homes * (dawn ? ROOSTERS_A_MINUTE.dawn : ROOSTERS_A_MINUTE.day),
        pan: null,
        gain: SHOT_GAIN.rooster * (0.3 + 0.7 * close),
      });
    // Geckos keep to walls and the trees by them.
    if (geckos && homes > 0.1 && inHours(geckos.hours, s.minutes / 60))
      out.push({
        name: 'gecko',
        perMinute: homes * GECKOS_A_MINUTE,
        pan: null,
        gain: SHOT_GAIN.gecko * (0.3 + 0.7 * close),
      });
    if (day > 0.2 && green > 0.05)
      out.push({
        name: 'chirp',
        perMinute: LEAF_BIRDS_A_MINUTE * clamp(2 * green) * habit('chirp', air),
        pan: null,
        gain: SHOT_GAIN.chirp * close,
      });
  }
  return out;
}
