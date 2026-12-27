import type { Singing } from './crickets';
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import type { RuntimeLifeSounds } from '@atlas/shared';
import { airOf, habit } from './air';
import { groundCalls, groundLoops, type LocalGrounds } from './grounds';
import { kiteHeard } from './kites';
import { carryOf, FARTHEST } from './carry';
import { rainLoops } from './rain-kinds';
import { floodAbout, pushes } from './wading';
import { EVENTS, TURNS, turnAt } from './events';
import { FIELDS, GREEN, LAWNS, PAVED, ROOFS, SHRUBS, TREES } from './cover';
import { cloudFalls, rainfall } from './rainfall';
import { festiveLoops } from './festive';
import { HUSHED, isHushed } from './festive/gatherings';
import { FESTIVE_LOOP_GAIN, FESTIVE_SHOT_GAIN } from './festive/tables';
import { batch, mixes } from './sites';
import type { Standstill } from './standstill';
import { heights, roadside } from './travel';
import {
  atHand,
  clamp,
  closeness,
  fade,
  hearFrom,
  inHours,
  nearness,
  ramp,
  share,
  spread,
} from './view';
import type { Heard as From } from './view';
import type { LoopName, ShotName } from './synth';

/**
 * How loud, 0-1, and where from: -1 (left) to 1 (right). `near` is how close it is, 1 right here
 * (the default) to 0 at the end of its reach: far sounds lose their bright end. `rate` is how fast
 * a loop runs, where that isn't always the same, and `take` the one that plays, where that isn't for
 * the player to choose. A loop that is `ending` stops where its lap does, and doesn't start.
 * `pitch` shifts what comes closer or drives off (passing.ts).
 */
export type Level = {
  gain: number;
  pan: number;
  near?: number;
  rate?: number;
  take?: number;
  /** The take on the right, where `take` is on the left, of what is all around (player.ts `AROUND`). */
  right?: number;
  ending?: boolean;
  pitch?: number;
};
/** What a set of agents adds up to: `power` grows with how many there are and how near. */
type Crowd = {
  power: number;
  pan: number;
  near: number;
  /** The nearest that makes a sound of `PASSES`. */
  who?: SoundingAgent;
  /** One of them, who calls if anybody does: the loudest are the likeliest. */
  caller?: { pan: number; near: number };
};
type Heard = LoopName | ShotName;

/** Gains that make the sounds equally loud to the ear, then set how far each stands out. */
const LOOP_GAIN: Record<LoopName, number> = {
  rain: 0.55,
  tarpRain: 0.22,
  drizzle: 0.24,
  downpour: 0.47,
  tinDrops: 0.22,
  rainLeaves: 0.42,
  rainWater: 0.4,
  rainStreet: 0.3,
  wind: 0.6,
  heights: 0.55,
  gale: 0.42,
  leaves: 0.6,
  grass: 0.4,
  rice: 0.45,
  hedge: 0.4,
  water: 0.45,
  crickets: 0.1,
  frogs: 0.22,
  tricycle: 0.3,
  motorcycle: 0.28,
  car: 0.3,
  diesel: 0.23,
  motorboat: 0.34,
  paddle: 0.4,
  train: 0.7,
  crowd: 0.16,
  siren: 0.18,
  yelp: 0.14,
  sizzle: 0.14,
  crossingBell: 0.2,
  tinRoof: 0.4,
  cicadas: 0.12,
  // The shuffle of slippers, hardly more than felt.
  steps: 0.06,
  carnival: 0.24,
  musicBox: 0.16,
  drums: 0.6,
  cityHum: 0.2,
  wetRoad: 0.09,
  stream: 0.4,
  torrent: 0.7,
  waves: 0.5,
  pond: 0.2,
  flood: 0.16,
  wade: 0.2,
  whirl: 0.2,
  drain: 0.17,
  trimmer: 0.11,
  generator: 0.08,
  homes: 0.22,
  schoolyard: 0.2,
  lesson: 0.2,
  market: 0.3,
  mall: 0.18,
  hymn: 0.3,
  carols: 0.3,
  chant: 0.26,
  organ: 0.24,
  reading: 0.2,
  response: 0.24,
  peace: 0.16,
  graveTalk: 0.16,
  videoke: 0.2,
  fireSiren: 0.2,
  bus: 0.24,
  truck: 0.28,
  bicycle: 0.08,
  march: 0.42,
  marching: 0.24,
  throng: 0.36,
  rosary: 0.36,
  devotees: 0.4,
  paddles: 0.36,
  openMass: 0.36,
  purr: 0.16,
  kite: 0.18,
  roller: 0.17,
  mixer: 0.16,
  flock: 0.5,
  gabble: 0.14,
  ...FESTIVE_LOOP_GAIN,
  // Papery wings, and a room next door: both for whoever comes close.
  swarm: 0.17,
  television: 0.13,
  // A line that is down (power.ts): lower than a generator, right beside it.
  buzz: 0.055,
  // A power station (power.ts): a low hum that lies under everything else, and what its wet wires add.
  transformer: 0.05,
  corona: 0.03,
  // Large slow fans on a roof (power.ts): mostly air.
  fans: 0.06,
  // A tow truck at work (`towing`). Between its beeps it is quiet, so they are louder than this.
  beeper: 0.1,
  hydraulics: 0.13,
  winch: 0.12,
  // A house on fire: it crackles, roars at its worst, and water slaps on its roof.
  fireCrackle: 0.34,
  fireRoar: 0.36,
  hose: 0.2,
};
export const SHOT_GAIN: Record<ShotName, number> = {
  bell: 0.6,
  rooster: 0.3,
  cluck: 0.22,
  cackle: 0.2,
  peep: 0.1,
  bark: 0.3,
  meow: 0.2,
  chirp: 0.12,
  coo: 0.22,
  quack: 0.25,
  jeepHorn: 0.13,
  tricycleHorn: 0.1,
  bikeBell: 0.16,
  vendorBell: 0.2,
  takatak: 0.3,
  trainHorn: 0.28,
  moo: 0.4,
  bounce: 0.4,
  burst: 0.5,
  thunder: 0.9,
  thunderclap: 1,
  farThunder: 0.8,
  thunderTail: 0.5,
  gecko: 0.3,
  schoolBell: 0.16,
  airBrake: 0.07,
  twitter: 0.1,
  ghost: 0.25,
  carHorn: 0.15,
  truckHorn: 0.2,
  ambulanceCall: 0.12,
  policeWhoop: 0.14,
  fireHorn: 0.2,
  greeting: 0.2,
  coins: 0.2,
  cheer: 0.25,
  rideBell: 0.15,
  flame: 0.2,
  ignite: 0.32,
  wingsSmall: 0.2,
  wingsPigeon: 0.25,
  wingsBroad: 0.3,
  launch: 0.18,
  grains: 0.25,
  button: 0.1,
  screech: 0.2,
  splash: 0.25,
  yawn: 0.16,
  broom: 0.18,
  pots: 0.14,
  kids: 0.2,
  vendorCall: 0.2,
  chime: 0.12,
  whistle: 0.08,
  flagWhistle: 0.05,
  // Whoever directs the traffic: under any horn, though the drivers are meant to hear it.
  haltWhistle: 0.05,
  goWhistle: 0.04,
  viva: 0.3,
  amen: 0.39,
  handbells: 0.12,
  creak: 0.2,
  rattle: 0.2,
  plop: 0.2,
  shake: 0.2,
  // A branch that a storm breaks off (branches.ts), over the wind, and whoever drags it under it.
  limbFall: 0.34,
  limbDrag: 0.12,
  sheetRattle: 0.18,
  sheetClang: 0.24,
  // A car that dies in the flood, and those who push it (stranded.ts).
  sputter: 0.2,
  crank: 0.15,
  restart: 0.14,
  hup: 0.17,
  swish: 0.14,
  whoosh: 0.16,
  waft: 0.16,
  gurgle: 0.24,
  kiteLoop: 0.3,
  knock: 0.4,
  grumble: 0.2,
  alarm: 0.08,
  // It goes on for a while, so it stays under the street's own voices.
  carAlarm: 0.05,
  keyFob: 0.07,
  howl: 0.34,
  hiss: 0.18,
  skitter: 0.2,
  // What wheels do to the holes and the leaves in the street (wild.ts `CUES`): under every voice there.
  puddle: 0.2,
  jolt: 0.17,
  scatter: 0.11,
  gravel: 0.1,
  // Evened out by how loud each is measured to be: soft ground a little under a sidewalk.
  stepConcrete: 0.45,
  stepAsphalt: 0.48,
  stepTile: 0.32,
  stepWood: 0.4,
  stepGravel: 0.24,
  stepEarth: 0.42,
  stepGrass: 0.1,
  stepLeaves: 0.17,
  stepMud: 0.14,
  stepWet: 0.22,
  stepWade: 0.17,
  lift: 0.12,
  thump: 0.3,
  lampSwitch: 0.1,
  golfHit: 0.12,
  golfCup: 0.09,
  ballast: 0.06,
  jingle: 0.07,
  clunk: 0.2,
  bang: 0.34,
  arc: 0.05,
  aww: 0.14,
  hum: 0.12,
  relay: 0.25,
  falter: 0.24,
  flasher: 0.14,
  torch: 0.1,
  mrr: 0.14,
  shout: 0.2,
  scoop: 0.12,
  tarpPull: 0.3,
  tarpFlap: 0.17,
  mm: 0.08,
  crack: 0.07,
  // The wild ones are soft (wild.ts), and nobody is softer than a bat, unless it is shooed.
  frogCroak: 0.15,
  frogPip: 0.07,
  frogHop: 0.1,
  egretCroak: 0.2,
  wingsBat: 0.1,
  batChirp: 0.03,
  batFlurry: 0.2,
  batScold: 0.08,
  // Work on the streets (crews.ts). A bell that is meant to be heard; the rest stays under voices.
  truckBell: 0.11,
  reverseBeep: 0.05,
  bagThud: 0.3,
  compactor: 0.14,
  jackhammer: 0.16,
  shovel: 0.1,
  hammering: 0.12,
  clank: 0.1,
  flockRush: 0.36,
  // Nor does the river make a fuss: heavy as it is, a carabao's flop is no louder than an oar's slap.
  wallow: 0.36,
  snort: 0.14,
  castNet: 0.18,
  haul: 0.13,
  // Hardly over the river's own water, and softer than a net that lands on it.
  lap: 0.13,
  // A whole clump leans on itself, from behind the leaves that the same gust stirs.
  bamboo: 0.15,
  wingsFlock: 0.17,
  // Nor is work in the fields ever loud (wild.ts `CUES`): it is there for whoever comes close.
  gate: 0.17,
  squelch: 0.14,
  seedling: 0.08,
  sickle: 0.14,
  bees: 0.05,
  quacks: 0.24,
  sweep: 0.15,
  applause: 0.2,
  // Life behind the walls stays there.
  laugh: 0.11,
  baby: 0.07,
  cough: 0.06,
  shiver: 0.09,
  pour: 0.1,
  saw: 0.06,
  drip: 0.09,
  dogYawn: 0.16,
  carnivalLaugh: 0.09,
  newYearRoar: 0.25,
  ...FESTIVE_SHOT_GAIN,
  // A line that is down: most of its arcs are heard no more than a twig.
  snap: 0.04,
  // Parking is a background: a car that backs up is no alarm, and its doors are padded (lots.ts).
  backBeep: 0.032,
  carDoor: 0.25,
  // A road accident (accidents.ts): plain to hear, but nothing to be frightened of.
  skid: 0.16,
  bump: 0.3,
  bedClank: 0.17,
  sweepUp: 0.12,
  // A house on fire. What steams off it is hardly more than a breath.
  steam: 0.09,
  glass: 0.15,
  timber: 0.3,
};

/** The loop each craft runs on; the ones that aren't here pass in silence. */
const CRAFT_LOOPS: Partial<Record<NonNullable<SoundingAgent['vehicle']>, LoopName>> = {
  car: 'car',
  ambulance: 'car',
  police: 'car',
  motorcycle: 'motorcycle',
  tricycle: 'tricycle',
  jeepney: 'diesel',
  van: 'diesel',
  bus: 'bus',
  truck: 'truck',
  firetruck: 'truck',
  garbagetruck: 'truck',
  roller: 'roller',
  linetruck: 'truck',
  towtruck: 'truck',
  tractor: 'truck',
  harvester: 'truck',
  bulldozer: 'truck',
  excavator: 'truck',
  // Its drum is louder than its engine.
  mixertruck: 'mixer',
  dumptruck: 'truck',
  grader: 'truck',
  container: 'truck',
  forklift: 'diesel',
  bicycle: 'bicycle',
  pedicab: 'bicycle',
  motorboat: 'motorboat',
  banca: 'paddle',
  rowboat: 'paddle',
  baroto: 'paddle',
  voyador: 'paddle',
  rescueboat: 'paddle',
};
/** How much of its engine is heard of one that works the same ground, or goes to and fro, all day: it is no more than a hum. */
const HUMS: Partial<Record<NonNullable<SoundingAgent['vehicle']>, number>> = {
  tractor: 0.3,
  harvester: 0.35,
  bulldozer: 0.35,
  excavator: 0.3,
  forklift: 0.2,
};
/** The side of the nearest rooster that is drawn, if one is: whoever sees it expects that one to crow. */
function sideOfRooster(s: Surroundings): number | null {
  const near = s.agents
    .filter(({ fowl }) => fowl?.who === 'rooster')
    .map((agent) => hearFrom(s, agent))
    .sort((a, b) => a.meters - b.meters)[0];
  return near ? near.pan : null;
}
/** The siren of each vehicle that has one, with its lights on. */
const SIRENS: Partial<Record<NonNullable<SoundingAgent['vehicle']>, LoopName>> = {
  ambulance: 'siren',
  police: 'yelp',
  firetruck: 'fireSiren',
};
/** A carabao that bathes calls only this share as often as one at work. */
const BATHES = 0.3;
/** An event's people walk in a throng that is drawn around them but not simulated. */
const THRONG = 4;
/** Times a minute one of them at the middle of a close view calls or sounds its horn. */
const CALLS_A_MINUTE = {
  bark: 1.5,
  meow: 0.7,
  chirp: 2,
  coo: 1.5,
  quack: 3,
  jeepHorn: 0.15,
  tricycleHorn: 0.12,
  bikeBell: 0.6,
  vendorBell: 5,
  takatak: 5,
  moo: 1.5,
  bounce: 14,
  airBrake: 0.3,
  twitter: 2,
  ghost: 3,
  steam: 16,
} as const satisfies Partial<Record<ShotName, number>>;
const VEHICLE_CALLS: Partial<Record<string, ShotName>> = {
  jeepney: 'jeepHorn',
  tricycle: 'tricycleHorn',
  bicycle: 'bikeBell',
  pedicab: 'bikeBell',
  bus: 'airBrake',
  truck: 'airBrake',
  garbagetruck: 'airBrake',
  dumptruck: 'airBrake',
  container: 'airBrake',
  // One without its farmer, however it is packed.
  carabao: 'moo',
};
const BIRD_CALLS: Partial<Record<string, ShotName>> = {
  maya: 'chirp',
  swallow: 'twitter',
  pigeon: 'coo',
  duck: 'quack',
};
/** However many of a kind there are, together they call no more often than this, times a minute. */
const MOST_A_MINUTE = 14;
/** A flock of ducks has its murmur (`gabble`): a few stand out from it, and not fifty. */
const MOST: Partial<Record<ShotName, number>> = { quack: 5 };
/** So many ducks close by are still a few ducks; and how many more make half of the murmur. */
const GABBLE = { from: 3, half: 14 } as const;
const ROOSTERS_A_MINUTE = { dawn: 9, day: 0.8 };
const LEAF_BIRDS_A_MINUTE = 5;
/**
 * They were silent all through the rain (air.ts), and sing it out: so many times a minute with trees
 * all around, right after the last drops, and only a third of that a minute later. From how much rain
 * on they start, 0-1, and in how little all of them are at it.
 */
const CHORUS = { calls: { chirp: 34, twitter: 6 }, rain: [0.15, 0.02] } as const;
const GECKOS_A_MINUTE = 1.5;
/**
 * All geckos are heard with at most `all`, none from `none` on: of the share of the ground around
 * that is settled (quarters), and of the buildings close by and round about (`HOUSES_M`), which
 * tell a town that no quarter does, as past the city's line.
 */
const GECKO_SETTLED = { all: 0.1, none: 0.3 } as const;
const GECKO_HOUSES = { near: { all: 15, none: 30 }, wide: { all: 60, none: 120 } } as const;

/** How far out of town the view's middle is for a gecko, 0 (among people) to 1. */
function outOfTown(s: Surroundings) {
  const settled = ramp(GECKO_SETTLED.none, GECKO_SETTLED.all, s.settled());
  // The houses are counted one by one, so only where the quarters leave a chance.
  if (settled <= 0) return 0;
  const { near, wide } = s.houses();
  return (
    settled *
    ramp(GECKO_HOUSES.near.none, GECKO_HOUSES.near.all, near) *
    ramp(GECKO_HOUSES.wide.none, GECKO_HOUSES.wide.all, wide)
  );
}
/** From a forest that stands in a cloud and combs the water out of it. */
const DRIPS_A_MINUTE = 4;
/** How many of a field's frogs call on a dry night, and after rain in the light of day, 0-1. */
const FROGS = { dry: 0.65, day: 0.18 } as const;
/** Of the children under a kite. */
const KITE_KIDS_A_MINUTE = 1.2;
/**
 * What each place sounds like; the pump of a fire truck would only be a drone. Water in flood is heard
 * with the river's (`torrent` in `loops`).
 */
const PLACE_SOUNDS: Record<Surroundings['places'][number]['kind'], Heard | undefined> = {
  carnival: 'carnival',
  'christmas-tree': 'musicBox',
  ghost: 'ghost',
  generator: 'generator',
  whirl: 'whirl',
  drain: 'drain',
  eddy: 'whirl',
  wire: 'buzz',
  substation: 'transformer',
  corona: 'corona',
  fans: 'fans',
  fire: 'fireCrackle',
  stubble: 'fireCrackle',
  // The same small diesel as a boat's or a hand tractor's.
  thresher: 'motorboat',
  hose: 'hose',
  steam: 'steam',
  grill: 'sizzle',
  tables: 'crowd',
  pump: undefined,
  torrent: undefined,
  // Heard with the neighborhood's own (grounds.ts).
  karaoke: undefined,
};

/** So many people talk where all the tables outside are taken (nightlife/). */
const TABLES = 20;

/** Each water sounds by what holds it; the smaller, the less of the view it needs. */
const WATERS = [
  ['water', ['water_river'], 4],
  ['stream', ['water_stream'], 40],
  ['waves', ['water_sea'], 3],
  ['pond', ['water_area'], 6],
] as const;
/** A river's own class is only its middle line; the water between its banks is an area. */
const RIVER_IN_VIEW = [
  ['water', ['water_river', 'water_area'], 4],
  ...WATERS.filter(([name]) => name === 'stream' || name === 'waves'),
] as const;
const ROAD_LOOPS = ['tricycle', 'motorcycle', 'car', 'diesel', 'bus', 'truck'] as const;
/**
 * Heard by the nearest of its kind, however many there are: a street of engines is a drone. So is the
 * water they push through.
 */
const ENGINES: ReadonlySet<Heard> = new Set([
  ...ROAD_LOOPS,
  'motorboat',
  'roller',
  'mixer',
  'wade',
  'generator',
]);
/** What goes past, and is heard to: its pitch falls as it leaves (passing.ts). */
const PASSES: ReadonlySet<Heard> = new Set([
  ...ROAD_LOOPS,
  'motorboat',
  'siren',
  'yelp',
  'fireSiren',
]);
/** What the wind bends, and how much more of it than its share of the ground is heard. */
const PLANTS = [
  ['leaves', TREES, 4],
  ['grass', LAWNS, 3],
  ['rice', FIELDS, 3],
  ['hedge', SHRUBS, 6],
] as const;

/** How much of a city the whole view holds, 0-1: a house or two among fields is none. */
export const built = ({ cover }: Surroundings) =>
  ramp(
    0.03,
    0.25,
    ROOFS.reduce((sum, cls) => sum + (cover[cls] ?? 0), 0),
  );

/** How many homes there are around the visitor, 0-1. */
export const houses = (s: Surroundings) => clamp(4 * share(s, ['building']));

/** How thick the crowd of an event is around the visitor, 0-1. */
export const gathering = (heard: ReadonlyMap<Heard, Crowd>) =>
  ramp(4, 90, heard.get('throng')?.power ?? 0);

/** The sounds the city pack times, its peddlers who ring a bell, and what the others call out. */
export type LocalSounds = Omit<RuntimeLifeSounds, 'bells' | 'market'> &
  LocalGrounds & {
    bellRingers?: ReadonlySet<string>;
    /** The syllables of each peddler's call, as in `he-yo`. */
    shouts?: ReadonlyMap<string, string>;
    /** Who of the traffic stands, and is heard less for it. */
    standstill?: Standstill;
  };

/** Tell `hear` each sound an agent makes, and how many times over. */
function listen(
  agent: SoundingAgent,
  s: Pick<Surroundings, 'event' | 'flooded' | 'agents'>,
  { bellRingers, standstill }: LocalSounds,
  hear: (name: Heard, times?: number) => void,
) {
  const { kind, vehicle, peddler } = agent;
  const { event, agents } = s;
  // Only the nearest is heard, by how hard it pulls (kites.ts).
  if (agent.kite) return;
  // Up to its back in the river it is content, and mostly heard as it flops over (wild.ts).
  if (vehicle === 'carabao' && agent.known === 'bathers') return hear('moo', BATHES);
  // A closed crossing's barrier: the one line that is drawn however short, but for a kite's string.
  if (agent.line) {
    if (agent.line.short && !agent.line.layer?.string) hear('crossingBell');
    return;
  }
  if (agent.works?.kind === 'mixer' && mixes(agent, agents)) return hear('mixer');
  if (kind === 'person') {
    // A ball or a crumb is packed as a person too.
    // So is an ember of burning straw, which has a name of its own.
    if (agent.prop === 'ball' && !agent.fieldLabel) hear('bounce');
    if (agent.prop && agent.prop !== 'event') return;
    // What a farmer leads or drives comes with the farmer.
    if (vehicle === 'carabao') hear('moo');
    if (vehicle === 'hand-tractor') hear('motorboat');
    // A carabao by itself is nobody to talk to.
    if (vehicle === 'carabao' && !agent.people) return;
    if (agent.tarp && !agent.tarp.folds) hear('tarpRain', agent.tarp.open);
    const people = agent.people?.length ?? 1;
    if (agent.event) {
      hear('throng', people * THRONG);
      if (event) for (const [name] of EVENTS[event].turns) hear(name, people);
    } else {
      hear('crowd', people);
      // Whoever stands or sits keeps both feet still.
      const walking = agent.people?.filter((look) => look.flap !== 0).length ?? 0;
      if (walking && !agent.aboard) hear('steps', walking);
      if (agent.work === 'mow') hear('trimmer');
    }
    if (peddler?.prop === 'fry-cart') hear('sizzle');
    if (peddler?.prop === 'chest-tray') hear('takatak');
    if (peddler && bellRingers?.has(peddler.id)) hear('vendorBell');
  } else if (kind === 'dog') {
    // While it is petted it has nothing to bark at.
    if (agent.rest !== 'purr') hear('bark');
  } else if (kind === 'cat') hear(agent.rest === 'purr' ? 'purr' : 'meow');
  else if (kind === 'train') {
    if (agent.parked) return;
    // Its horn is heard at the crossings (trains.ts).
    hear('train');
  } else if (agent.bird) {
    const { species, mark } = agent.bird;
    // The pigeons of a plaza, which nobody can inspect, are heard as they coo (wild.ts `Cues`), and
    // the flock at sunset has twitters of its own (`Swarms`).
    const apart = !!mark || (species === 'pigeon' && agent.drawSeed !== undefined);
    const call = BIRD_CALLS[species];
    if (call && !apart) hear(call);
    if (call === 'quack') hear('gabble');
  } else if (vehicle) {
    towing(agent, hear);
    // A police car that has got there has its engine and its siren off, with its lamps on.
    if (agent.parked || (agent.dim && !agent.engine)) return;
    const siren = agent.beacon && SIRENS[vehicle];
    if (siren) hear(siren);
    // Twenty paddlers a boat pull a fluvial procession's barge.
    if (agent.event && vehicle === 'voyador') return hear('paddles');
    // A boat is heard while it makes way; an event's boats leave no wake.
    if (kind === 'boat' && !agent.wake && !agent.event) return;
    const loop = CRAFT_LOOPS[vehicle];
    // An event's flotilla idles along behind the prayer, and whoever waits for a bay under all who pass.
    // An engine that has died is heard only as it coughs and is tried (stranded.ts).
    const drives = standstill?.drives(agent) ?? 1;
    if (loop && !agent.engine)
      hear(loop, agent.event || agent.parking === 'waits' ? 0.1 : drives * (HUMS[vehicle] ?? 1));
    const call = VEHICLE_CALLS[vehicle];
    if (call) hear(call, drives);
    const push = kind === 'vehicle' && pushes(agent, s);
    if (push) hear('wade', push);
    // What it throws up of the water that is still on the street (life/vehicle-effects.ts).
    const sprays = kind === 'vehicle' && !push && ramp(2.5, 8, agent.speed ?? 0);
    if (sprays) hear('wetRoad', sprays);
  }
}

/** A tow truck is at work with its engine off, too: as it backs, and as its bed or its winch moves. */
function towing({ vehicle, backs, tow }: SoundingAgent, hear: (name: LoopName) => void) {
  if (vehicle !== 'towtruck') return;
  if (backs) hear('beeper');
  if (tow?.winds) hear('winch');
  if (tow && tow.bed > 0 && tow.bed < 1) hear('hydraulics');
}

/** Add up the agents and places around the view by what they sound like. */
export function crowds(s: Surroundings, local: LocalSounds = {}) {
  const out = new Map<Heard, Crowd>();
  let from: From;
  let agent: SoundingAgent | undefined;
  const nearest = new Map<Crowd, number>();
  const hear = (name: Heard, times = 1) => {
    // A cat purrs only for whoever pets it.
    const near = (name === 'purr' ? atHand : closeness)(from, carryOf(name));
    if (near <= 0) return;
    // Here a call only gets rarer farther out. `calls` makes it quieter.
    const power = (name in CALLS_A_MINUTE ? near : fade(near)) ** 2 * times;
    let crowd = out.get(name);
    if (!crowd) out.set(name, (crowd = { power: 0, pan: 0, near: 0 }));
    if (agent && PASSES.has(name) && power > (nearest.get(crowd) ?? 0)) {
      nearest.set(crowd, power);
      crowd.who = agent;
    }
    if (ENGINES.has(name) || name === 'wetRoad') {
      if (power > crowd.power) Object.assign(crowd, { power, pan: from.pan, near });
      return;
    }
    const part = power / (crowd.power + power);
    if (name in CALLS_A_MINUTE && Math.random() < part) crowd.caller = { pan: from.pan, near };
    crowd.pan += (from.pan - crowd.pan) * part;
    crowd.near += (near - crowd.near) * part;
    crowd.power += power;
  };
  const moveTo = (at: { lng: number; lat: number }) => {
    from = hearFrom(s, at, !!agent?.bird);
    return from.seen > 0 && from.heavy < FARTHEST;
  };
  for (agent of s.agents) if (moveTo(agent)) listen(agent, s, local, hear);
  agent = undefined;
  for (const place of s.places) {
    const { kind, force = 1 } = place;
    const name = PLACE_SOUNDS[kind];
    if (!name || !moveTo(place)) continue;
    // A front with all its tables taken is a crowd by itself.
    hear(name, kind === 'tables' ? TABLES * force : force ** 2);
    // A small fire crackles; only a big one roars.
    if (kind === 'fire') hear('fireRoar', force ** 4);
  }
  for (const part of s.formation) {
    if (!moveTo(part)) continue;
    hear('throng', part.people);
    // A parade's bands are agents. Between them its contingents march to the drums.
    if (s.event === 'parade') {
      hear('marching', part.people);
      hear('drums', part.people / 4);
    } else if (s.event) for (const [name] of EVENTS[s.event].turns) hear(name, part.people);
  }
  return out;
}

/** A flock at sunset is heard from this zoom on, and as loud as it gets at the other. */
const SWARMS_FROM = [15.5, 18] as const;
/** So many birds are all of it. Straight on it is heard this much, 0-1, and in full once so many bank. */
const FULL = { birds: 300, turns: 0.35, straight: 0.4 } as const;
/** How much there is to hear of a flock, 0-1, however far off it is. */
export const swarming = ({ birds }: Surroundings['swarms'][number], zoom: number) =>
  ramp(...SWARMS_FROM, zoom) * Math.sqrt(Math.min(1, birds / FULL.birds));

/** How loud the visitor's own little cloud rains, beside the city's rain. */
const CLOUD = 0.45;
/** From these zooms on the wings round a streetlight are heard, and a television in a room; in full at the others. */
const LAMPS_FROM = [16.8, 18.5] as const;
const ROOMS_FROM = [18.3, 19.2] as const;
/** The talk behind the walls makes room for a television right here by this much. */
const TALK_YIELDS = 0.4;
/** So many of the lamps with wings around them, or of the televisions, are heard at once: the loudest. */
const AT_ONCE = 2;

/** Places that sound alike, each as `loud` as that of its own, 0-1, as one: the loudest of them add up. */
function together(
  s: Surroundings,
  name: LoopName,
  sites: readonly { at: readonly [number, number]; loud: number }[],
) {
  const heard = sites
    .map(({ at: [lng, lat], loud }) => {
      const from = hearFrom(s, { lng, lat });
      const near = closeness(from, carryOf(name));
      return { near, pan: from.pan, power: (loud * fade(near)) ** 2 };
    })
    .sort((a, b) => b.power - a.power || b.near - a.near)
    .slice(0, AT_ONCE);
  const power = heard.reduce((sum, site) => sum + site.power, 0);
  const pan = power && heard.reduce((sum, site) => sum + site.pan * site.power, 0) / power;
  return { level: Math.min(1, Math.sqrt(power)), pan, near: heard[0]?.near ?? 0 };
}
/**
 * The zooms over which the wind around a mountain's clouds comes in, which are seen from far up, and
 * over which it gets softer again, down on the ground under them.
 */
const ALOFT = { clouds: [12, 16.5], ground: [18, 19.5] } as const;
/**
 * Rain on a mountain's slopes, seen from above: the zooms over which it comes in, how loud it gets
 * beside the city's own, and how near it sounds. It falls on a forest far below. Heard like that, the
 * takes of `rain` with single drops in them are still rain, and the others are close to plain noise:
 * those two take turns, each for so many s.
 */
const SLOPES = { zooms: [13.5, 16], level: 0.45, near: 0.6, takes: [2, 1], turn: 40 } as const;
/**
 * A river that such rain has raised: the zooms over which it comes in, farther up than a calm one,
 * how much of it is heard where it is only somewhere in view, how much is left of its lapping, and
 * how fast it runs as it begins to rise and at its highest.
 */
const SPATE = { zooms: [14, 17.5], inView: 0.5, lapping: 0.4, rate: [0.88, 1] } as const;
/** The zooms over which a creek or a street in flood comes in: they are small beside it. */
const RUSHING = [16, 18.8] as const;
/**
 * A waterfall (mountain/falls.ts): how loud its little water is, from a trickle to all that a month
 * brings; from where to where the roar takes over; and how much faster than a creek and a river both run.
 */
const FALLS = { trickle: [0.3, 0.9], roar: [0.45, 0.8], rate: [1.12, 1.06] } as const;
/** The share of a view that a river's middle line takes, if one runs through it. */
const RIVER_LINE = 0.003;

/** Loops below this gain are left out: they add work, and nothing anyone would hear. */
const AUDIBLE = 0.008;

/** Many sources get louder ever more slowly: one at the center is 0.66, ten are nearly 1. */
const loudness = (power: number) => Math.sqrt(power / (power + 1.3));

/**
 * How loud each loop plays now, `seconds` into the sound; the ones left out are silent. `hush` is the
 * share of the frogs that the cursor has hushed (wild.ts), `singing` how many crickets nobody has
 * silenced (crickets.ts), and `pitches` how the ones that go past
 * sound for it, by who they are (passing.ts).
 */
export function loopLevels(
  s: Surroundings,
  local: LocalSounds = {},
  heard = crowds(s, local),
  seconds = 0,
  hush = s.frogs.hush,
  singing: Singing = { level: 1, pan: 0 },
  pitches: ReadonlyMap<number, number> = new Map(),
): Map<LoopName, Level> {
  const out = new Map<LoopName, Level>();
  const air = airOf(s, local);
  const set = (
    name: LoopName,
    level: number,
    pan = 0,
    close?: number,
    rate?: number,
    turn?: Pick<Level, 'take' | 'right' | 'ending' | 'pitch'>,
  ) => {
    const gain = LOOP_GAIN[name] * clamp(level * habit(name, air));
    if (gain > AUDIBLE)
      out.set(name, {
        ...{ gain, pan: pan * 0.7 },
        ...(close !== undefined && { near: close }),
        ...(rate !== undefined && { rate }),
        ...turn,
      });
  };
  const near = nearness(s.zoom);
  const event = gathering(heard);
  const turn = s.event && turnAt(s.event, seconds, heard);
  for (const [name, { power, pan, near: close, who }] of heard) {
    let level = near * loudness(power);
    // A murmur takes a crowd: one or two people pass in silence.
    if (name === 'crowd') level = near * ramp(1.5, 20, power);
    else if (name === 'throng') level = near * event;
    // The nearest few are heard step by step (walkers.ts). This is the shuffle of all the others.
    else if (name === 'steps')
      level = ramp(17, 19.5, s.zoom) * loudness(Math.max(0, power - 3) / 6);
    else if (name === 'gabble')
      level = near * loudness(Math.max(0, power - GABBLE.from) / GABBLE.half);
    // Music is for those who come close.
    // Its organ turns with the carousel, which stands still in a storm.
    else if (name === 'carnival')
      level = ramp(16, 19, s.zoom) * loudness(power) * (1 - s.rain * ramp(0.9, 1.05, s.wind));
    else if (name === 'trimmer') level = ramp(17.8, 19, s.zoom) * loudness(power);
    else if (name === 'generator') level = ramp(16.5, 19, s.zoom) * loudness(power);
    else if (name === 'whirl' || name === 'drain')
      level = ramp(17.5, 19.5, s.zoom) * loudness(power);
    else if (name === 'hose') level = ramp(16, 19, s.zoom) * loudness(power);
    else if (name === 'buzz') level = ramp(17, 19.5, s.zoom) * loudness(power);
    else if (name === 'transformer' || name === 'corona' || name === 'fans')
      level = ramp(16, 18.5, s.zoom) * loudness(power);
    else if (name === 'musicBox') level = ramp(17.5, 19.5, s.zoom) * loudness(power);
    else if (name === 'marching') level = near * loudness(power / 8);
    else if (name === 'mixer') level = near * loudness(power) * batch(seconds);
    // As hard as it falls; a visitor's own cloud, out of any rain, pours.
    else if (name === 'tarpRain') level = near * loudness(power) * (s.rain || 1) ** 0.7;
    else if (TURNS.has(name)) level = name === turn ? near * loudness(power / 3) : 0;
    const pitch = who?.inspectionId !== undefined && pitches.get(who.inspectionId);
    if (name in LOOP_GAIN && name !== 'wetRoad')
      set(name as LoopName, level, pan, close, undefined, pitch ? { pitch } : undefined);
  }
  // Together the engines are no louder than the one that is passing.
  const running = [...out].filter(([name]) => ENGINES.has(name));
  const total = Math.hypot(...running.map(([, { gain }]) => gain));
  for (const [name, level] of running) {
    const gain = level.gain ** 2 / total;
    if (gain > AUDIBLE) out.set(name, { ...level, gain });
    else out.delete(name);
  }
  const kite = kiteHeard(s);
  if (kite) {
    // In a lull it hangs almost silent.
    const { pull } = kite;
    set(
      'kite',
      near * fade(kite.near) * (0.06 + 0.94 * pull),
      kite.pan,
      kite.near,
      0.85 + 0.3 * pull,
    );
  }
  const green = share(s, GREEN);
  const night = ramp(-3, -9, s.sunAltitude);
  const dry = 1 - 0.8 * air.rain;
  // The city as a whole, from too far up to tell one engine from another; by its own rhythm.
  // Down there it is what is left of the main road in the next alley (travel.ts).
  const { low: street, high } = heights(s.zoom);
  const town = s.past ? 0 : (1 - 0.8 * street) * (1 - 0.9 * high) * air.busy * built(s);
  set('cityHum', town * (1 - street * (1 - roadside(s))));
  const wheels = ROAD_LOOPS.reduce((sum, name) => sum + (heard.get(name)?.power ?? 0), 0);
  // In the rain all the wheels hiss together, and while the street dries only whoever is nearest.
  const hiss = s.rain * loudness(wheels);
  const passing = heard.get('wetRoad');
  const wash = 0.6 * ramp(0.35, 1, s.wet) * loudness(passing?.power ?? 0);
  if (wash > hiss) set('wetRoad', near * wash, passing!.pan, passing!.near);
  else set('wetRoad', near * hiss);
  const away = 0.6 + 0.4 * near;
  // Over a roof, trees or water the rain is heard on them, more than in the air.
  const { bare, loops } = rainfall(s);
  const lands = new Map(loops.map((fall) => [fall.name, fall]));
  const falls = rainLoops(s.rain, s.zoom);
  // Its bright end hardly fades from afar, or it is a waterfall.
  const bright = 0.75 + 0.25 * near;
  let rain: { level: number; pan: number; near: number; takes?: Pick<Level, 'take' | 'right'> } = {
    level: falls.rain * away * bare,
    pan: 0,
    near: bright,
  };
  let loudest = s.rain * away;
  // On a mountain's slopes it is the same rain, heard from above until the visitor is down in it.
  const slopes = SLOPES.level * s.mountainRain.rain * ramp(...SLOPES.zooms, s.zoom);
  const above = slopes > loudest;
  if (above) {
    const turned = Math.floor(seconds / SLOPES.turn) % 2;
    const takes = { take: SLOPES.takes[turned]!, right: SLOPES.takes[1 - turned]! };
    rain = { level: slopes, pan: 0, near: Math.max(SLOPES.near, near), takes };
    loudest = slopes;
  }
  // The visitor's little clouds are softer, and only heard where the city's own rain is not louder.
  for (const shower of s.showers) {
    const from = hearFrom(s, shower);
    const level = CLOUD * shower.rain * near * fade(atHand(from, carryOf('rain')));
    if (level > loudest) [rain, loudest] = [{ level, pan: from.pan, near: bright }, level];
    for (const fall of cloudFalls(s, shower)) {
      const level = CLOUD * fall.level * fade(atHand(from, carryOf('rain')));
      if (level > (lands.get(fall.name)?.level ?? 0))
        lands.set(fall.name, { name: fall.name, level, pan: from.pan, near: 1 });
    }
  }
  set('rain', rain.level, rain.pan, rain.near, undefined, rain.takes);
  // Of the slopes' rain and the city's only the louder is heard.
  const city = above ? 0 : away * bare;
  set('drizzle', falls.drizzle * city);
  // In strong wind it comes in sheets: each is heard as it sweeps past with its gust.
  const lull = near * s.wind * (1 - ramp(0.2, 1, air.gust));
  set('downpour', falls.downpour * city * (1 - 0.4 * lull), 0, bright);
  for (const { name, level, pan, near } of lands.values()) set(name, level, pan, near);
  const { cicadas } = local;
  if (
    cicadas &&
    inHours(cicadas.hours, s.minutes / 60) &&
    cicadas.months?.includes(s.month) !== false
  )
    set('cicadas', dry * ramp(15, 18, s.zoom) * Math.sqrt(2 * share(s, TREES)));
  // Up high there is little but wind. On the ground a gust is heard as it crosses the view (it is
  // the one that bends what is drawn there), and most of all in what it bends.
  // Zoomed all the way out there is always some, unless there is none at all (reduced motion).
  const least = s.wind > 0 ? 0.6 * high : 0;
  const blows = Math.max(s.wind, least) * (0.5 - 0.15 * near);
  // Around the clouds on a mountain it is another wind, far off and calm, most of all inside them. The
  // street's own makes room for it: together they are no louder than that one was.
  const aloft = s.cloud * ramp(...ALOFT.clouds, s.zoom) * (1 - 0.4 * ramp(...ALOFT.ground, s.zoom));
  // Where the city hums it makes room for that.
  set('wind', blows * (1 - 0.4 * aloft) * (1 - 0.6 * town));
  set('heights', blows * 0.6 * aloft);
  const low = ramp(14.5, 18, s.zoom);
  set('gale', low * ramp(0.2, 1.4, air.gust));
  const bends = (0.25 * s.wind + air.gust) / 1.8;
  for (const [name, classes, more] of PLANTS) {
    const { share, pan } = spread(s, classes);
    // In a lull they only whisper: the top of the sound opens up as they bend.
    set(name, low * bends * clamp(more * share) ** 0.75, pan, 0.6 + 0.4 * ramp(0.05, 0.6, bends));
  }
  const { loud = 0, side = 0 } = s.runoff ?? {};
  const runoff = loud * ramp(15.5, 18.5, s.zoom);
  const { rise } = s.mountainRain;
  const river = !!s.nearby.water_river;
  let bank = { near: 0, pan: 0 };
  for (const [name, classes, reach] of river ? RIVER_IN_VIEW : WATERS) {
    const { share, pan } = spread(s, classes);
    // Not the last trickle at the edge of earshot.
    const near = ramp(0.05, 1, reach * share);
    let level = ramp(14.5, 18.5, s.zoom) * near;
    if (river && name === 'water') {
      bank = { near, pan };
      level *= 1 - (1 - SPATE.lapping) * rise;
    }
    // Rainwater in the streets sounds like a creek. Only the louder of the two is heard.
    if (name === 'stream' && runoff > level) set(name, runoff, side, 0.3 + 0.7 * loud);
    else set(name, level, pan, 0.3 + 0.7 * near);
  }
  const { televisions = [], lampSwarms = [] } = s;
  const sets = together(
    s,
    'television',
    televisions.map((at) => ({ at, loud: 1 })),
  );
  const watching = ramp(...ROOMS_FROM, s.zoom) * sets.level;
  if (rise > 0) {
    // So much water is heard wherever it is in view, and most of all from its bank.
    const seen = SPATE.inView * ramp(0, RIVER_LINE, s.cover.water_river ?? 0);
    const close = Math.max(bank.near, seen);
    const [slow, fast] = SPATE.rate;
    const level = Math.sqrt(rise) * ramp(...SPATE.zooms, s.zoom) * close;
    set('torrent', level, bank.pan, 0.3 + 0.7 * close, slow + (fast - slow) * rise);
  }
  // Of creeks and streets in flood and of the river only the loudest is heard.
  const rushing = together(
    s,
    'torrent',
    s.places.flatMap(({ kind, lng, lat, force = 1 }) =>
      kind === 'torrent' ? [{ at: [lng, lat] as const, loud: force }] : [],
    ),
  );
  const rush = rushing.level * ramp(...RUSHING, s.zoom);
  if (LOOP_GAIN.torrent * rush > (out.get('torrent')?.gain ?? 0))
    set('torrent', rush, rushing.pan, 0.3 + 0.7 * rushing.near);
  // A waterfall trickles like a small creek, and thunders like a river in spate, only brighter.
  if (s.falls.near > 0) {
    const { near, flow } = s.falls;
    const [low, high] = FALLS.trickle;
    const full = ramp(...FALLS.roar, flow);
    // Beside a creek or a river whichever is louder is heard.
    const over = (name: 'stream' | 'torrent', level: number, rate: number) => {
      if (LOOP_GAIN[name] * level > (out.get(name)?.gain ?? 0))
        set(name, level, 0, 0.3 + 0.7 * near, rate);
    };
    const little = low + (high - low) * ramp(0, FALLS.roar[0], flow);
    over('stream', near * little * (1 - full), FALLS.rate[0]);
    over('torrent', near * full, FALLS.rate[1]);
  }
  const flood = floodAbout(s);
  // A puddle or two make no sound.
  const stands = ramp(0.12, 0.7, flood.share);
  set('flood', ramp(15, 18.5, s.zoom) * stands, flood.pan, 0.3 + 0.7 * stands);
  // The crowd of an event drowns out what goes on behind the walls.
  set('television', watching * (1 - event), sets.pan, sets.near);
  for (const [name, level, pan, near, turn] of groundLoops(s, local, air, seconds)) {
    const talk = name === 'homes' ? 1 - TALK_YIELDS * watching : 1;
    set(name, level * talk * (1 - event), pan, near, undefined, turn);
  }
  set(
    'crickets',
    night * dry * ramp(15, 18, s.zoom) * Math.sqrt(green + 0.05) * singing.level,
    singing.pan,
  );
  // Rain brings them out, for as long as the ground is wet, and a few of them by day.
  const damp = ramp(0.05, 0.5, s.wet);
  const calling = night * (FROGS.dry + (1 - FROGS.dry) * damp) + (1 - night) * FROGS.day * damp;
  // The field behind them takes note: with one in eight hushed, it is down to a third.
  const calm = (1 - hush) ** 8;
  set('frogs', calm * calling * ramp(15, 18, s.zoom) * Math.sqrt(2 * share(s, FIELDS)));
  // The loudest of them: at sunset the birds of an old tree are out as well as the swallows.
  for (const swarm of s.swarms) {
    const from = hearFrom(s, swarm, true);
    const close = closeness(from, carryOf('flock'));
    const turns = FULL.straight + (1 - FULL.straight) * ramp(0, FULL.turns, swarm.turns);
    const here = out.get('flock');
    set('flock', swarming(swarm, s.zoom) * fade(close) * turns, from.pan, close);
    if (here && here.gain > (out.get('flock')?.gain ?? 0)) out.set('flock', here);
  }
  if (isHushed(s.festive))
    for (const name of ['schoolyard', 'lesson'] as const) {
      const own = out.get(name);
      if (own) out.set(name, { ...own, gain: own.gain * HUSHED });
    }
  for (const [name, { level, pan, near: close, rate }] of festiveLoops(s)) {
    // One hymn at a time, and one drum line: the band waits while the devotees sing, and the
    // nearest school's drummers while all the parade's drums beat.
    if (name === 'bandHymn' && turn === 'devotees') continue;
    if (name === 'paradeCadence' && turn === 'drums') continue;
    // A crowd farther off never quiets the one right here.
    const here = out.get(name);
    set(name, near * level, pan, close, rate);
    if (here && here.gain > (out.get(name)?.gain ?? 0)) out.set(name, here);
  }
  const wings = together(
    s,
    'swarm',
    lampSwarms.map(({ at, strength }) => ({ at, loud: Math.sqrt(strength) })),
  );
  set('swarm', ramp(...LAMPS_FROM, s.zoom) * wings.level, wings.pan, wings.near);
  return out;
}

/** A `pan` of null is anywhere in view. */
export type Call = {
  name: ShotName;
  perMinute: number;
  pan: number | null;
  gain: number;
  near?: number;
};

/** What may call out now, and how often. */
export function calls(s: Surroundings, local: LocalSounds = {}, heard = crowds(s, local)): Call[] {
  const near = nearness(s.zoom);
  const air = airOf(s, local);
  const out: Call[] = [];
  for (const [name, { power, ...middle }] of heard) {
    if (!(name in CALLS_A_MINUTE)) continue;
    // It is one of them who calls, not something in the middle of them all.
    const { pan, near: close } = middle.caller ?? middle;
    const call = name as keyof typeof CALLS_A_MINUTE;
    const perMinute = Math.min(
      MOST[call] ?? MOST_A_MINUTE,
      CALLS_A_MINUTE[call] * power * habit(call, air),
    );
    out.push({
      name: call,
      perMinute,
      pan,
      gain: SHOT_GAIN[call] * near * fade(close),
      near: close,
    });
  }
  const throng = heard.get('throng');
  const event = gathering(heard);
  if (s.event && throng)
    for (const [name, perMinute] of Object.entries(EVENTS[s.event].calls)) {
      const call = name as ShotName;
      out.push({
        name: call,
        perMinute: perMinute * event,
        pan: throng.pan,
        near: throng.near,
        gain: SHOT_GAIN[call] * near * (0.4 + 0.6 * event),
      });
    }
  for (const { name, perMinute, level, pan } of groundCalls(s, local, air))
    if (perMinute > 0 && level > 0)
      out.push({
        name,
        pan,
        perMinute: perMinute * habit(name, air) * (1 - event),
        gain: SHOT_GAIN[name] * level,
      });
  const flier = kiteHeard(s)?.child;
  if (flier)
    out.push({
      name: 'kids',
      perMinute: KITE_KIDS_A_MINUTE * (1 - s.rain) * habit('kids', air) * (1 - event),
      pan: flier.pan,
      gain: SHOT_GAIN.kids * near * fade(flier.near),
      near: flier.near,
    });
  const day = ramp(-4, 2, s.sunAltitude);
  const green = share(s, GREEN);
  const close = ramp(15, 18, s.zoom);
  const homes = houses(s);
  // What a gust bends or shakes complains while it passes.
  const strain = close * ramp(0.75, 1.4, air.gust);
  const litter = clamp(3 * share(s, TREES)) * clamp(3 * share(s, PAVED));
  const lifts = close * ramp(0.4, 1, air.gust) * (1 - Math.max(s.rain, s.wet));
  if (litter * lifts > 0)
    out.push({
      name: 'skitter',
      perMinute: 14 * Math.sqrt(litter),
      pan: null,
      gain: SHOT_GAIN.skitter * lifts,
    });
  if (strain > 0)
    for (const [name, perMinute] of [
      ['creak', 16 * Math.sqrt(clamp(3 * share(s, TREES)))],
      ['rattle', 14 * homes],
    ] as const)
      out.push({ name, perMinute, pan: null, gain: SHOT_GAIN[name] * strain });
  // The streets dry as evenly as time goes by, so how wet they are says how long it has been over.
  const chorus =
    day * ramp(...CHORUS.rain, s.rain) * s.wet ** 2 * clamp(3 * share(s, TREES)) * close;
  if (chorus > 0)
    for (const [name, perMinute] of Object.entries(CHORUS.calls) as [ShotName, number][])
      out.push({
        name,
        perMinute: perMinute * chorus * habit(name, { ...air, noon: 0, rain: 0 }),
        pan: null,
        gain: SHOT_GAIN[name] * close,
      });
  const combed = s.cloud * clamp(2 * share(s, TREES)) * (1 - air.rain);
  const under = ramp(16.5, 18.5, s.zoom);
  if (combed * under > 0)
    out.push({
      name: 'drip',
      perMinute: DRIPS_A_MINUTE * combed,
      pan: null,
      gain: SHOT_GAIN.drip * under,
    });
  const { roosters, geckos } = local;
  if (air.rain < 0.25 && close > 0) {
    // Roosters live around houses, whether or not one is drawn.
    const dawn = roosters && inHours(roosters.hours, s.minutes / 60);
    if (roosters && homes > 0.1 && (dawn || day > 0.5))
      out.push({
        name: 'rooster',
        perMinute: homes * (dawn ? ROOSTERS_A_MINUTE.dawn : ROOSTERS_A_MINUTE.day),
        pan: sideOfRooster(s),
        gain: SHOT_GAIN.rooster * (0.3 + 0.7 * close),
      });
    // Geckos call from the walls of a few houses and from the trees, out of town: none downtown,
    // nor anywhere that many people live.
    const perch = Math.max(homes, clamp(3 * share(s, TREES)));
    if (geckos && perch > 0.1 && inHours(geckos.hours, s.minutes / 60)) {
      const quiet = outOfTown(s);
      if (quiet > 0)
        out.push({
          name: 'gecko',
          perMinute: perch * quiet * GECKOS_A_MINUTE,
          pan: null,
          gain: SHOT_GAIN.gecko * (0.3 + 0.7 * close),
        });
    }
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
