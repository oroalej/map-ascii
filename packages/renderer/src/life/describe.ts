import type { Trait } from '@atlas/shared';
import type { AgentKind } from './config';
import type { BirdSpecies } from './birds';
import type { PersonFigure } from './people';
import type { VisibleAgent } from './simulate';
import type { CraftType } from './vehicles';
import type { FolkloreSprite } from './folklore';

const crafts: Record<CraftType, string> = {
  car: 'Car',
  motorcycle: 'Motorcycle',
  tricycle: 'Tricycle',
  jeepney: 'Jeepney',
  van: 'Van',
  bus: 'Bus',
  truck: 'Truck',
  bicycle: 'Bicycle',
  pedicab: 'Pedicab',
  rowboat: 'Rowboat',
  motorboat: 'Motorboat',
  banca: 'Banca',
  locomotive: 'Locomotive',
  coach: 'Train coach',
  pagoda: 'Pagoda',
  voyador: 'Voyador',
  baroto: 'Baroto',
  sailboat: 'Sailboat',
  cart: "Street vendor's cart",
  carabao: 'Carabao',
  'hand-tractor': 'Hand tractor',
  ambulance: 'Ambulance',
  police: 'Police car',
  firetruck: 'Fire truck',
  'box-cart': 'Pushcart',
  'fry-cart': 'Frying cart',
  'flatbed-cart': 'Flatbed cart',
  garbagetruck: 'Garbage truck',
  linetruck: 'Repair truck',
  towtruck: 'Tow truck',
  roller: 'Road roller',
  tractor: 'Tractor',
  harvester: 'Harvester',
  bulldozer: 'Bulldozer',
  excavator: 'Excavator',
  mixertruck: 'Concrete mixer truck',
  dumptruck: 'Dump truck',
  grader: 'Road grader',
  container: 'Container truck',
  forklift: 'Forklift',
  golfcart: 'Golf cart',
  rescueboat: 'Rescue boat',
};
const figures: Record<PersonFigure, string> = {
  adult: 'Person',
  child: 'Child',
  umbrella: 'Person with an umbrella',
  rower: 'Paddler',
  seated: 'Person sitting',
  'pole-buckets': 'Person carrying buckets',
  basket: 'Person carrying a basket',
  'head-tray': 'Person carrying a head tray',
  'chest-tray': 'Person carrying a chest tray',
};
const birds: Record<BirdSpecies, string> = {
  maya: 'Maya',
  swallow: 'Swallow',
  pigeon: 'Pigeon',
  egret: 'Egret',
  duck: 'Duck',
  bat: 'Bat',
};
const kinds: Record<AgentKind, string> = {
  vehicle: 'Vehicle',
  person: 'Person',
  boat: 'Boat',
  train: 'Train',
  bird: 'Bird',
  dog: 'Dog',
  cat: 'Cat',
};

const traits: Record<Trait, string> = {
  joker: 'a joker',
  shy: 'shy',
  grumbler: 'a grumbler',
  chatty: 'chatty',
  sleepyhead: 'a sleepyhead',
  singer: 'loves to sing',
};

/** A decorative agent's public name; ropes and poles are not independent subjects. */
export function describeAgent(agent: VisibleAgent): string | null {
  if (agent.fieldLabel) return agent.fieldLabel;
  if (agent.branch) return 'Fallen branch (simulated)';
  if (agent.line || agent.prop) return null;
  if (agent.peddler) return `${agent.peddler.label} (simulated)`;
  let name = kinds[agent.kind];
  if (agent.vehicle && ['vehicle', 'boat', 'train'].includes(agent.kind)) {
    name = agent.craftName ?? crafts[agent.vehicle];
    const load = agent.tow?.load;
    if (load) name += ` with a damaged ${crafts[load.vehicle].toLowerCase()}`;
    if (agent.wreck) name = `Damaged ${name.toLowerCase()}`;
    // One that stands there with its lights on is at work.
    else if (agent.parked && agent.kind === 'vehicle' && !agent.beacon)
      name = `Parked ${name.toLowerCase()}`;
  } else if (agent.kind === 'person') {
    const group = (agent.people?.length ?? 0) > 1;
    if (agent.vehicle === 'cart') name = 'Street vendor';
    else if (agent.vehicle === 'carabao') name = 'Carabao';
    else if (agent.vehicle === 'hand-tractor') name = 'Hand tractor';
    else if (agent.aboard) name = group ? 'Paddlers' : 'Paddler';
    else if (agent.candle) name = group ? 'People with candles' : 'Person with a candle';
    else if (group) name = 'People together';
    else if (agent.bag) name = 'Person with a bag of garbage';
    else if (agent.people?.[0]?.kind === 'officer') name = 'Police officer';
    else if (agent.people?.[0]?.kind === 'firefighter') name = 'Firefighter';
    else if (agent.work === 'bucket') name = 'Neighbor with a bucket';
    else name = figures[agent.people?.[0]?.figure ?? 'adult'];
  } else if (agent.kind === 'bird' && agent.bird) name = birds[agent.bird.species];
  return `${name}${agent.trait ? `, ${traits[agent.trait]}` : ''} (simulated)`;
}

/** Owners are positions in this packed frame's array, never stable simulation identities. */
export function agentAt(
  owners: Uint32Array,
  cols: number,
  rows: number,
  agents: readonly VisibleAgent[],
  [col, row]: readonly [number, number],
): VisibleAgent | null {
  if (
    !Number.isInteger(col) ||
    !Number.isInteger(row) ||
    col < 0 ||
    row < 0 ||
    col >= cols ||
    row >= rows
  )
    return null;
  const owner = owners[row * cols + col] ?? 0;
  return owner > 0 ? (agents[owner - 1] ?? null) : null;
}
export function describeFolklore(sprite: Pick<FolkloreSprite, 'kind'>) {
  return sprite.kind === 'ghost'
    ? 'Ghost (folklore, simulated)'
    : 'Manananggal (folklore, simulated)';
}
