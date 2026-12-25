/** The people of the street works at each of their moments, as a frame shows them, for the tests of what they say. */
import type { WorksMoment } from '@atlas/shared';
import type { StreetWork } from '../street-works';
import type { Gatherer, VisibleAgent } from '../simulate';
import type { WorksFrame } from '../works-cues';

/** So many m east and north of a corner of the map. */
export const at = (east: number, north = 0) => ({ lng: east / 111_320, lat: north / 111_320 });
export const thing = (east: number, rest: Partial<VisibleAgent>): VisibleAgent => ({
  ...{ kind: 'person', ...at(east), flap: 0 },
  ...rest,
});
export const person = (
  east: number,
  rest: Partial<VisibleAgent> = {},
  figure: 'adult' | 'child' = 'adult',
) => thing(east, { people: [{ figure, paint: 0, lateral: 0, back: 0, flap: 0 }], ...rest });
/** One of a crew that is only drawn: the `i`th, so many m from the first. */
export const worker = (i: number, work?: StreetWork, rest: Partial<VisibleAgent> = {}) =>
  thing(2 * i, {
    people: [{ figure: 'adult', kind: 'crew', paint: 0, lateral: 0, back: 0, flap: 0 }],
    ...{ drawSeed: -100 - i, stays: true, ...(work && { work }) },
    ...rest,
  });
/** Someone who was sent out, and how they are drawn. */
export function sent(agent: VisibleAgent, rest: Partial<Gatherer['sent']> = {}, stands = false) {
  const looks = [{}];
  const owner = { pause: Number(stands), rank: 0.3, sent: { looks, ...rest } };
  return { owner, looks, agent };
}
type Sent = ReturnType<typeof sent>;

export const NOON = { rain: 0, minutes: 720 } as const;
/** A frame with those who are only drawn and those who were sent out, with others there before. */
export const frameOf = (
  clock: number,
  works: VisibleAgent[],
  out: readonly Sent[] = [],
  rest: Partial<WorksFrame> = {},
  others: VisibleAgent[] = [],
): WorksFrame => ({
  agents: [...others, ...out.map(({ agent }) => agent), ...works],
  from: others.length + out.length,
  owners: new Map(out.map(({ owner, agent }) => [owner, agent])),
  ...{ clock, env: NOON },
  ...rest,
});

const bagged = sent(person(20, { bag: true, ...{ ahead: [19 / 111_320, 0] } }), { bag: true });
const lifter = sent(worker(1, 'lift'), { work: 'lift' });
const [mother, child] = [
  sent(person(0), { pose: 'wave' }, true),
  sent(person(3, {}, 'child'), { pose: 'wave' }, true),
];
const truck = () => thing(0, { kind: 'vehicle', vehicle: 'garbagetruck' });
/** Everyone is drawn anew for each frame. */
const again = (one: Sent): Sent => {
  const { speech: _speech, emoji: _emoji, ...agent } = one.agent;
  return { ...one, agent };
};
const wavers = (coming: boolean) => new Map([mother, child].map(({ looks }) => [looks, coming]));
/** How long each side has the street, s. */
export const TURNS = 12;
/** An officer at a checkpoint, who has a look at a driver or not. */
const officer = (looks: boolean) =>
  thing(0, {
    people: [{ figure: 'adult', kind: 'officer', paint: 0, lateral: 0, back: 0, flap: 0 }],
    ...{ drawSeed: -200, stays: true, wand: true, ...(looks ? { torch: true } : { work: 'halt' }) },
  });
const flagger = (clock: number) => [worker(0, Math.floor(clock / TURNS) % 2 ? 'go' : 'stop')];

/** What there is to see at each moment. */
export const WORKS_MOMENTS: Record<WorksMoment, (clock: number) => WorksFrame> = {
  'truck-here': (clock) => frameOf(clock, [], [again(bagged)], {}, [truck()]),
  'bag-taken': (clock) => frameOf(clock, [], [again(lifter)], {}, [truck()]),
  'flag-stop': (clock) => frameOf(clock, flagger(clock)),
  'flag-go': (clock) => frameOf(clock, flagger(clock)),
  'nearly-done': (clock) =>
    frameOf(clock, [worker(1, 'rake'), thing(9, { kind: 'vehicle', vehicle: 'roller' })]),
  pouring: (clock) => frameOf(clock, [worker(1, 'rake', { builds: true })]),
  'wet-cement': (clock) =>
    frameOf(clock, [
      worker(1, 'sweep'),
      thing(6, { works: { kind: 'slab', length: 18, width: 2.8, amount: 0.1 } }),
    ]),
  checkpoint: (clock) => frameOf(clock, [officer(Math.floor(clock / 6) % 3 !== 0)]),
  'train-coming': (clock) =>
    frameOf(clock, [], [again(mother), again(child)], { wavers: wavers(true) }),
  'train-passing': (clock) =>
    frameOf(clock, [], [again(mother), again(child)], { wavers: wavers(false) }),
};
