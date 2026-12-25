import { localMetricProjection, type RunoffNetwork } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { Flow } from '../life/runoff';
import type { VisibleAgent } from '../life/simulate';
import { flowsAt, FLOWS } from './flood-flow';
import { fullOf, Reach } from './reach';

type Point = [number, number];
const { from } = localMetricProjection([123.19, 13.62]);
/** So many meters east and north of where the two streets below meet. */
const at = (east: number, north: number): Point => from([east, north]);

/**
 * A street that falls eastward, 200 m long, with twice the ground at its end, into a larger one that
 * runs south to the river; and far off a lane with next to nothing.
 */
const TOWN: Pick<RunoffNetwork, 'streams' | 'mouths'> = {
  streams: [
    { line: [at(0, 0), at(0, -300)], area: [12, 16], slope: 4, half: 5 },
    { line: [at(-200, 0), at(-100, 0), at(0, 0)], next: 0, area: [1, 2], slope: 20, half: 3.5 },
    { line: [at(900, 0), at(900, 40)], area: [0.3, 0.3], slope: 5, half: 3 },
  ],
  mouths: [{ into: 'water', from: 0, at: at(0, -320), way: 180, area: 16 }],
};
const VIEW = [...at(-250, -300), ...at(100, 100)] as const;
const FULL: Flow = { small: 1, large: 1 };
const leastArea = (meters: number) => (meters < 2 ? 0.2 : 0.5);
const reachOf = (network: typeof TOWN, flow: Flow | undefined = FULL, random?: () => number) =>
  new Reach(network, () => flow, leastArea, random);
const town = (flow?: Flow, random?: () => number) => reachOf(TOWN, flow, random);

it('has the large streams wait for the small ones, as the shader has it', () => {
  const rising: Flow = { small: 0.8, large: 0.2 };
  expect(fullOf(0.5, rising)).toBeCloseTo(0.4);
  expect(fullOf(60, rising)).toBeCloseTo(12);
  const between = fullOf(5, rising) / 5;
  expect(between).toBeGreaterThan(0.2);
  expect(between).toBeLessThan(0.8);
  expect(fullOf(7, FULL)).toBeCloseTo(7);
});

it('knows the stream under a point, and nothing beside the street', () => {
  const reach = town();
  const here = reach.at(...at(-50, 2))!;
  expect(here).toMatchObject({ slope: 20, half: 3.5 });
  expect(here.area).toBeCloseTo(1.75);
  expect(here.way[0]).toBeCloseTo(1);
  expect(here.way[1]).toBeCloseTo(0);
  // North of a street that runs east is to the left of whoever looks downstream.
  expect(here.aside).toBeCloseTo(-2);
  expect(reach.at(...at(2, -100))!.way[1]).toBeCloseTo(1);
  expect(reach.at(...at(2, -100))!.aside).toBeCloseTo(-2);
  expect(reach.at(...at(-50, 4))).toBeUndefined();
  expect(reach.at(...at(-50, 4), 0, 1)).toBeDefined();
  // Where they meet it is the larger one's.
  expect(reach.at(...at(-1, 0))!.half).toBe(5);
  // The river answers by itself.
  expect(reach.at(...at(0, -320))).toBeUndefined();
});

it('leaves out from far up what is not drawn there', () => {
  const [near, far] = [1, 3];
  const lane = at(900, 20);
  const around = [...at(850, -50), ...at(950, 90)] as const;
  expect(town().at(...lane, near)).toBeDefined();
  expect(town().at(...lane, far)).toBeUndefined();
  expect(town().shows(around, near)).toBe(true);
  expect(town().shows(around, far)).toBe(false);
});

it('has nothing within reach while the streets are dry', () => {
  for (const flow of [undefined, { small: 0, large: 0 }]) {
    const reach = new Reach(TOWN, () => flow, leastArea);
    expect(reach.at(...at(-50, 0))).toBeUndefined();
    expect(reach.heard(...at(-50, 0))).toBeUndefined();
    expect(reach.shows([...at(-300, -300), ...at(300, 300)])).toBe(false);
    expect(reach.remark([someone(-50, 0)], VIEW, 0)).toBeUndefined();
  }
});

it('sees a stream that only comes through a corner of the view, and none that passes by it', () => {
  const slanted = reachOf({
    streams: [{ ...TOWN.streams[1]!, line: [at(0, 0), at(100, 100)] }],
    mouths: [],
  });
  expect(slanted.shows([...at(40, 0), ...at(100, 60)])).toBe(true);
  expect(slanted.shows([...at(60, 0), ...at(100, 40)])).toBe(false);
});

it('is louder the closer, the larger and the steeper the water, on the side where it runs', () => {
  const loud = (east: number, north: number, reach = town()) =>
    reach.heard(...at(east, north))?.loud ?? 0;
  expect(loud(-100, 5)).toBeGreaterThan(loud(-100, 25));
  expect(loud(-100, 25)).toBeGreaterThan(0);
  expect(loud(-100, 61)).toBe(0);
  // Twice as much ground, on the same slope.
  expect(loud(-60, 0)).toBeGreaterThan(loud(-190, 0));
  const flat = { ...TOWN, streams: TOWN.streams.map((stream) => ({ ...stream, slope: 0 })) };
  expect(loud(-100, 5)).toBeGreaterThan(loud(-100, 5, reachOf(flat)));
  expect(loud(-100, 5)).toBeGreaterThan(loud(-100, 5, town({ small: 0.2, large: 0 })));
  expect(loud(0, -315)).toBeGreaterThan(loud(0, -200));
  expect(loud(0, -320)).toBeLessThanOrEqual(1);

  expect(town().heard(...at(20, -150))!.side).toBeCloseTo(-20 / 60);
  expect(town().heard(...at(-20, -150))!.side).toBeCloseTo(20 / 60);
  expect(town().heard(...at(0, -150))!.side).toBeCloseTo(0);
});

const someone = (
  east: number,
  north: number,
  inspectionId = 1,
  more: Partial<VisibleAgent> = {},
): VisibleAgent => {
  const [lng, lat] = at(east, north);
  const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 1 } as const;
  return { kind: 'person', lng, lat, flap: 0, people: [look], inspectionId, ...more };
};

it('has one of those with wet feet say so now and then, without an umbrella and never twice', () => {
  const under = [{ figure: 'umbrella', paint: 0, lateral: 0, back: 0, flap: 1 }] as const;
  const dry = [
    someone(-50, 30),
    someone(-50, 0, 2, { people: [...under] }),
    someone(-50, 0, 3, { kind: 'vehicle', vehicle: 'jeepney' }),
    // Out of sight.
    someone(900, 20, 6),
  ];
  const reach = town(FULL, () => 0);
  expect(reach.remark(dry, VIEW, 0)).toBeUndefined();
  const [one, other] = [someone(-60, 4.5, 4), someone(-70, 0, 5)];
  // It looks again only a little later, and is quiet for a while after each.
  expect(reach.remark([...dry, one], VIEW, 100)).toBeUndefined();
  expect(reach.remark([...dry, one], VIEW, 2000)).toBe(one);
  expect(reach.remark([...dry, other], VIEW, 3000)).toBeUndefined();
  expect(reach.remark([...dry, one], VIEW, 20_000)).toBeUndefined();
  expect(reach.remark([...dry, one, other], VIEW, 40_000)).toBe(other);
});

it('knows which way a flood runs down a street, also once the streams are dry', () => {
  const reach = reachOf(TOWN, { small: 0, large: 0 });
  expect(reach.at(...at(-50, 2))).toBeUndefined();
  const down = reach.down(...at(-50, 2))!;
  expect(down).toMatchObject({ slope: 20 });
  expect(down.way[0]).toBeCloseTo(1);
  expect(down.aside).toBeCloseTo(-2);
  expect(reach.down(...at(-50, 5))).toBeUndefined();
  expect(reach.down(...at(-50, 5), 2)!.way[0]).toBeCloseTo(1);
  // Where the water spreads past the last street nobody knows.
  expect(reach.down(...at(0, -315), 1)).toBeUndefined();
});

it('runs faster the deeper it is and the steeper the street, and not where it is dry', () => {
  expect(flowsAt(0, 10)).toBe(0);
  expect(flowsAt(0.4, 10)).toBeGreaterThan(flowsAt(0.1, 10));
  expect(flowsAt(0.2, 20)).toBeGreaterThan(flowsAt(0.2, 2));
  expect(flowsAt(0.5, 500)).toBeLessThanOrEqual(FLOWS.most);
});
