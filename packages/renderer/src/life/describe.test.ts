import { expect, it } from 'vitest';
import { agentAt, describeAgent } from './describe';
import { BIRD_SPECIES, BirdPose } from './birds';
import { VEHICLES } from './vehicles';
import type { VisibleAgent } from './simulate';

const person: VisibleAgent = { kind: 'person', lng: 0, lat: 0, flap: 0 };
it('uses a generic pack label for an owned peddler', () => {
  expect(
    describeAgent({
      ...person,
      peddler: {
        id: 'unrelated-goods',
        label: 'Local seller',
        prop: 'basket',
        parasol: 0,
        lamp: 0,
      },
    }),
  ).toBe('Local seller (simulated)');
});
it('names a branch that a storm broke off', () => {
  const branch = { length: 4, width: 2, seed: 7, fallen: 1, withered: 0, tree: [0, 0], crown: 4 } as const; // prettier-ignore
  const fallen = { ...person, kind: 'vehicle', prop: 'branch', branch } as VisibleAgent;
  expect(describeAgent(fallen)).toBe('Fallen branch (simulated)');
});
it('names every craft, species, pet and figure as simulated', () => {
  for (const [vehicle, name] of [
    ['ambulance', 'Ambulance'],
    ['police', 'Police car'],
    ['firetruck', 'Fire truck'],
    ['garbagetruck', 'Garbage truck'],
    ['linetruck', 'Repair truck'],
  ] as const)
    expect(describeAgent({ ...person, kind: 'vehicle', vehicle })).toBe(`${name} (simulated)`);
  expect(describeAgent({ ...person, kind: 'vehicle', vehicle: 'ambulance', parked: true })).toBe(
    'Parked ambulance (simulated)',
  );
  for (const vehicle of Object.keys(VEHICLES) as (keyof typeof VEHICLES)[]) {
    expect(describeAgent({ ...person, kind: 'vehicle', vehicle })).toMatch(/^.+ \(simulated\)$/);
  }
  for (const species of Object.keys(BIRD_SPECIES) as (keyof typeof BIRD_SPECIES)[]) {
    expect(
      describeAgent({ ...person, kind: 'bird', bird: { species, pose: BirdPose.spread } }),
    ).toMatch(/^.+ \(simulated\)$/);
  }
  expect(describeAgent({ ...person, kind: 'cat' })).toBe('Cat (simulated)');
  expect(describeAgent({ ...person, kind: 'dog' })).toBe('Dog (simulated)');
  expect(describeAgent({ ...person, kind: 'vehicle', vehicle: 'jeepney', parked: true })).toBe(
    'Parked jeepney (simulated)',
  );
});
it('uses vendor, carabao, paddler and candle precedence, and omits lines', () => {
  const people = [
    { figure: 'child' as const, paint: 0, flap: 0, lateral: 0, back: 0 },
    { figure: 'adult' as const, paint: 1, flap: 0, lateral: 1, back: 0 },
  ];
  expect(describeAgent({ ...person, people })).toBe('People together (simulated)');
  expect(describeAgent({ ...person, people, candle: true })).toBe(
    'People with candles (simulated)',
  );
  expect(describeAgent({ ...person, people, candle: true, aboard: true })).toBe(
    'Paddlers (simulated)',
  );
  expect(describeAgent({ ...person, vehicle: 'cart', candle: true })).toBe(
    'Street vendor (simulated)',
  );
  expect(describeAgent({ ...person, vehicle: 'carabao' })).toBe('Carabao (simulated)');
  expect(describeAgent({ ...person, vehicle: 'hand-tractor' })).toBe('Hand tractor (simulated)');
  expect(
    describeAgent({
      ...person,
      line: {
        points: [
          [0, 0],
          [1, 1],
        ],
        paints: [0],
      },
    }),
  ).toBeNull();
});
it('names who brings out their garbage, and leaves the names of a crew and its things to them', () => {
  expect(describeAgent({ ...person, bag: true })).toBe('Person with a bag of garbage (simulated)');
  const works = { kind: 'pit', length: 1, width: 1 } as const;
  expect(describeAgent({ ...person, prop: 'works', works, fieldLabel: 'Mine' })).toBe('Mine');
});
it('names who puts out a fire, and never calls a truck parked while its lights are on', () => {
  const look = { figure: 'adult', paint: 0, flap: 0, lateral: 0, back: 0 } as const;
  const people = [{ ...look, kind: 'firefighter' } as const];
  expect(describeAgent({ ...person, people })).toBe('Firefighter (simulated)');
  expect(describeAgent({ ...person, people, work: 'hose' })).toBe('Firefighter (simulated)');
  expect(describeAgent({ ...person, people: [look], work: 'bucket' })).toBe(
    'Neighbor with a bucket (simulated)',
  );
  const truck = { ...person, kind: 'vehicle', vehicle: 'firetruck', parked: true } as const;
  expect(describeAgent(truck)).toBe('Parked fire truck (simulated)');
  expect(describeAgent({ ...truck, beacon: { half: 0, colors: [0, 2] } })).toBe(
    'Fire truck (simulated)',
  );
});
it('names what an accident did, who comes to it and what the tow truck takes away', () => {
  const wreck = { end: 'nose', since: 3 } as const;
  const car = { ...person, kind: 'vehicle', vehicle: 'car', wreck, parked: true } as const;
  expect(describeAgent(car)).toBe('Damaged car (simulated)');
  const truck = { ...person, kind: 'vehicle', vehicle: 'towtruck' } as const;
  expect(describeAgent({ ...truck, tow: { bed: 0 } })).toBe('Tow truck (simulated)');
  const load = { vehicle: 'jeepney', paint: 1, back: 1, right: 0, turn: 0, wreck } as const;
  expect(describeAgent({ ...truck, tow: { bed: 0, load } })).toBe(
    'Tow truck with a damaged jeepney (simulated)',
  );
  const people = [{ figure: 'adult', kind: 'officer', paint: 0, flap: 0, lateral: 0, back: 0 }] as const; // prettier-ignore
  expect(describeAgent({ ...person, people: [...people] })).toBe('Police officer (simulated)');
});
it('omits airborne props from independent inspection', () => {
  expect(describeAgent({ ...person, prop: 'ball' })).toBeNull();
});
it('bounds checks frame-local ownership', () => {
  const owners = new Uint32Array([0, 2, 1, 99]);
  const agents = [person, { ...person, kind: 'cat' as const }];
  expect(agentAt(owners, 2, 2, agents, [1, 0])).toBe(agents[1]);
  for (const point of [
    [0, 0],
    [1, 1],
    [-1, 1],
    [2, 0],
    [0.5, 0],
  ] as [number, number][])
    expect(agentAt(owners, 2, 2, agents, point)).toBeNull();
});
it('says what somebody is like', () => {
  expect(describeAgent({ ...person, trait: 'joker' })).toBe('Person, a joker (simulated)');
  expect(describeAgent({ ...person, trait: 'shy' })).toBe('Person, shy (simulated)');
});
