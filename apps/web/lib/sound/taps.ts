import type { FeatureInfo, Interaction, SoundingAgent, Surroundings } from '@atlas/renderer';
import type { RuntimeLifeSounds } from '@atlas/shared';
import { castOf } from './bells';
import { cheerOf } from './events';
import type { LocalSounds } from './mix';
import type { ShotName } from './synth';

/** A sound that answers a click, and how fast to play it: faster is higher and smaller. */
export type Answer = { name: ShotName; rate?: number };

const HORNS: Partial<Record<NonNullable<SoundingAgent['vehicle']>, Answer>> = {
  car: { name: 'carHorn' },
  motorcycle: { name: 'tricycleHorn', rate: 1.2 },
  tricycle: { name: 'tricycleHorn' },
  jeepney: { name: 'jeepHorn' },
  bus: { name: 'truckHorn' },
  truck: { name: 'truckHorn', rate: 0.9 },
  bicycle: { name: 'bikeBell' },
  ambulance: { name: 'ambulanceCall' },
  police: { name: 'policeWhoop' },
  firetruck: { name: 'fireHorn' },
};
const BIRDS: Record<NonNullable<SoundingAgent['bird']>['species'], Answer> = {
  maya: { name: 'chirp' },
  swallow: { name: 'twitter' },
  pigeon: { name: 'coo' },
  duck: { name: 'quack' },
  egret: { name: 'quack', rate: 0.7 },
  bat: { name: 'screech', rate: 1.6 },
};
const PLACES: Record<Exclude<Interaction['kind'], 'agent' | 'folklore' | 'procession'>, Answer> = {
  signal: { name: 'button' },
  carnival: { name: 'rideBell' },
  candle: { name: 'flame' },
  tree: { name: 'flutter' },
  firework: { name: 'launch' },
  rice: { name: 'grains' },
  crown: { name: 'flutter' },
  water: { name: 'splash' },
  grass: { name: 'grains' },
  knock: { name: 'button' },
  bell: { name: 'bell' },
};

/** What a vehicle, a train or an animal says for itself; nothing while parked. */
export function voiceOf(agent: SoundingAgent): Answer | undefined {
  const { kind, vehicle } = agent;
  if (agent.parked) return;
  if (kind === 'dog') return { name: 'bark' };
  if (kind === 'cat') return { name: 'meow' };
  if (kind === 'train') return { name: 'trainHorn' };
  if (kind === 'bird') return agent.bird && BIRDS[agent.bird.species];
  if (kind === 'vehicle') return vehicle && HORNS[vehicle];
}

/** What answers a click, if anything on the map did. */
export function answer(
  tap: Interaction,
  { bellRingers }: LocalSounds = {},
  { rain, event }: Partial<Pick<Surroundings, 'rain' | 'event'>> = {},
): Answer | undefined {
  if (tap.kind === 'folklore') return { name: tap.figure === 'ghost' ? 'ghost' : 'screech' };
  if (tap.kind === 'procession') return { name: cheerOf(event) };
  if (tap.kind !== 'agent') return PLACES[tap.kind];
  const { agent } = tap;
  const { kind, vehicle, peddler } = agent;
  if (agent.line || (agent.prop && agent.prop !== 'event')) return;
  // In the rain an open cart sells nothing.
  const sale: Answer | undefined = (rain ?? 0) < 0.5 ? { name: 'coins' } : undefined;
  if (vehicle === 'cart') return sale;
  if (kind === 'boat') {
    if (agent.event) return { name: cheerOf(event) };
    return vehicle === 'motorboat' ? { name: 'carHorn', rate: 0.8 } : { name: 'splash' };
  }
  // A sleeping dog wakes with a yawn.
  if (kind === 'dog' && agent.resting) return { name: 'yawn' };
  if (kind !== 'person') return voiceOf(agent);
  if (vehicle === 'carabao') return { name: 'moo' };
  if (agent.event) return { name: cheerOf(event) };
  if (peddler) {
    if (bellRingers?.has(peddler.id)) return { name: 'vendorBell' };
    if (peddler.prop === 'chest-tray') return { name: 'takatak' };
    if (peddler.prop === 'fry-cart' || peddler.prop === 'flatbed-cart') return sale;
  }
  // A child's voice is higher.
  return { name: 'greeting', rate: agent.people?.[0]?.figure === 'child' ? 1.4 : 1 };
}

/** What is heard when a mood shows over an agent's head (its bubble), clicked or not. */
export function moodSound(agent: SoundingAgent): Answer | undefined {
  const mood = agent.emoji?.mood;
  if (mood === 'honk' || mood === 'bark' || (mood === 'scared' && agent.kind === 'cat'))
    return voiceOf(agent);
}

/** What a landmark sounds when its facts open. */
export function landmarkSound(
  { id, class: cls }: Pick<FeatureInfo, 'id' | 'class'>,
  { bells, market }: RuntimeLifeSounds = {},
): Answer | undefined {
  if (bells?.places.includes(id)) return { name: 'bell', rate: castOf(id) };
  if (market?.places.includes(id)) return { name: 'vendorCall' };
  if (cls === 'building_school') return { name: 'schoolBell' };
  if (cls === 'building_market' || cls === 'building_station') return { name: 'chime' };
}
