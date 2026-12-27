import { expect, it } from 'vitest';
import type { StreetFixture } from './fixtures';
import { headlightLook } from './headlight-looks';
import { BEACON_COLORS } from './lamps';
import { LampState } from './lights';
import { signalLight, signalState } from './signals';
import type { VisibleAgent } from './simulate';
import { Source, STREAK, STREAK_STRIDE, Streaks, type StreakView } from './streaks';
import { TURN_SIGNAL_COLOR } from './turn-signals';
import { VEHICLES } from './vehicles';

/** A place is where it is in px, y down, and four px are a meter. */
const VIEW: StreakView = {
  toPx: (lng, lat) => [lng, lat],
  width: 800,
  height: 600,
  metersPerPx: 0.25,
  size: 0.5,
};
const CLOCK = { at: 3 };
const read = (streaks: Streaks) =>
  Array.from({ length: streaks.count }, (_, i) => {
    const [x, y, wayX, wayY, length, half, glow, , r, g, b, source] = streaks.list.subarray(
      i * STREAK_STRIDE,
      (i + 1) * STREAK_STRIDE,
    ) as unknown as number[];
    return {
      ...{ x: x!, y: y!, way: [wayX! + 0, wayY! + 0], length: length! * VIEW.metersPerPx },
      ...{ half: half!, glow: glow!, color: [r!, g!, b!], source: source! },
    };
  });
const fixtures = (list: StreetFixture[], view = VIEW, clock = CLOCK) =>
  read(new Streaks(view).look(view).fixtures(list, clock));
const agents = (list: VisibleAgent[], view = VIEW) =>
  read(new Streaks(view).look(view).agents(list));

const lamp = {
  ...{ kind: 'streetlight', style: 'streetlight', base: [100, 100], tip: [110, 100] },
  ...{ forward: [111, 100], right: [100, 101], seed: 7, state: LampState.working, site: false },
} as unknown as Extract<StreetFixture, { kind: 'streetlight' }>;
const signal = {
  ...{ kind: 'signal', base: [200, 200], tip: [201, 200], forward: [201, 200] },
  ...{ right: [200, 201], seed: 7, group: 'a', midBlock: false },
} as unknown as Extract<StreetFixture, { kind: 'signal' }>;
/** Heading right. */
const car = {
  ...{ kind: 'vehicle', vehicle: 'car', lng: 300, lat: 300, ahead: [310, 300], side: [300, 310] },
} as unknown as VisibleAgent;
const close = (color: readonly number[], to: readonly number[]) =>
  color.every((part, i) => Math.abs(part - to[i]!) < 1e-6);

it('draws a lamp out down the screen from its head, and a little up', () => {
  const [down, up, ...more] = fixtures([lamp]);
  expect(more).toEqual([]);
  expect(down).toMatchObject({ x: 110, y: 100, way: [0, 1], source: Source.lamp });
  expect(up).toMatchObject({ x: 110, y: 100, way: [0, -1] });
  expect(down!.length).toBeGreaterThan(2 * up!.length);
  // A lantern hangs over its own post.
  expect(fixtures([{ ...lamp, style: 'lantern' }])[0]).toMatchObject({ x: 100 });
});

it('has a short one of a lone lamp', () => {
  const [down] = fixtures([{ ...lamp, style: 'bulb' }]);
  expect(down).toMatchObject({ x: 110, y: 100, length: STREAK.bulb.down, source: Source.lamp });
});

it('has one for each color of a screen, side by side, the way it shines, and none of a dark one', () => {
  const [red, blue] = [[1, 0, 0], [0, 0, 1]]; // prettier-ignore
  const screen = { at: [100, 100], way: [0, 1], width: 8, tall: 5, high: 9, foot: 0 } as const;
  const of = (columns: (typeof red)[] | undefined) =>
    read(new Streaks(VIEW).look(VIEW).screens([{ ...screen, columns: columns }]));
  // Whoever looks at it from the south has its left in the west.
  expect(of([red, blue])).toMatchObject([
    { x: 92, y: 100, way: [0, 1], half: 8, color: red, length: STREAK.screen.length },
    { x: 108, y: 100, way: [0, 1], half: 8, color: blue },
  ]);
  expect(of(undefined)).toEqual([]);
});

it('has none of a lamp that is dead or switched off, nor of one far beside the view', () => {
  expect(fixtures([{ ...lamp, state: LampState.dead }])).toEqual([]);
  expect(fixtures([{ ...lamp, out: true }])).toEqual([]);
  expect(fixtures([{ ...lamp, tip: [110, 5000] }])).toEqual([]);
  // Its streak still reaches in from just above.
  expect(fixtures([{ ...lamp, tip: [110, -30] }]).length).toBeGreaterThan(0);
});

it('has none on a pole where the power is out', () => {
  const lit = (out: number) =>
    read(new Streaks(VIEW).look(VIEW).fixtures([lamp, signal], CLOCK, ([lng]) => lng < out));
  const all = lit(0).length;
  expect(all).toBe(fixtures([lamp, signal]).length);
  expect(lit(150)).toHaveLength(all / 2);
  expect(lit(250)).toEqual([]);
});

it('takes the color of a traffic light, as it changes', () => {
  const seen = new Set<string>();
  for (let at = 0; at < 120; at++) {
    const light = signalLight(signalState(signal.seed, at, false), signal.group);
    const [down] = fixtures([signal], VIEW, { at });
    if (light === 'dark') expect(down).toBeUndefined();
    else {
      expect(close(down!.color, STREAK.colors[light])).toBe(true);
      seen.add(light);
    }
  }
  expect([...seen].sort()).toEqual(['amber', 'green', 'red']);
});

it('gives each its own color, and none to a lamp that is out or dimmed', () => {
  const ahead = (one: VisibleAgent, view = VIEW) =>
    agents([one], view).filter(({ way }) => way[0] === 1);
  const cars = Array.from({ length: 300 }, (_, inspectionId) => ({ ...car, inspectionId }));
  const find = (of: (look: ReturnType<typeof headlightLook>) => boolean) =>
    cars.find((one) => of(headlightLook(one)))!;
  const [icy, old] = [find(({ kind }) => kind === 'icy'), find(({ kind }) => kind === 'old')];
  expect(ahead(icy)[0]!.color[2]).toBeGreaterThan(ahead(icy)[0]!.color[0]!);
  expect(ahead(old)[0]!.color[2]).toBeLessThan(0.6);
  const lone = find(({ lamps }) => !lamps[0]);
  expect(ahead(lone).map(({ y }) => y > 300)).toEqual([true]);
  // From farther up what is left is the one streak of both.
  expect(ahead(lone, { ...VIEW, size: 1.5 })).toHaveLength(1);
  expect(ahead({ ...icy, dim: true })).toEqual([]);
});

it('throws headlights ahead of a vehicle and its tail lights behind, one from each lamp', () => {
  const list = agents([car]);
  const ahead = list.filter(({ way }) => way[0] === 1),
    behind = list.filter(({ way }) => way[0] === -1);
  expect(ahead).toHaveLength(2);
  expect(behind).toHaveLength(2);
  const nose = 300 + VEHICLES.car.length / 2 / VIEW.metersPerPx;
  for (const { x, color, length } of ahead) {
    expect(x).toBeCloseTo(nose, 3);
    expect(close(color, headlightLook(car).tint)).toBe(true);
    expect(length).toBeCloseTo(STREAK.head.length);
  }
  expect(ahead[0]!.y).toBeLessThan(300);
  expect(ahead[1]!.y).toBeGreaterThan(300);
  for (const { x, color } of behind) {
    expect(x).toBeLessThan(300);
    expect(color[0]).toBeGreaterThan(4 * color[1]!);
  }
  // From farther up the two are one.
  expect(agents([car], { ...VIEW, size: 1.5 })).toHaveLength(2);
  expect(agents([{ ...car, vehicle: 'motorcycle' }])).toHaveLength(2);
});

it('is longer and brighter as it brakes, and blinks amber on the side it turns to', () => {
  const rear = (over: Partial<VisibleAgent>) =>
    agents([{ ...car, ...over }]).filter(({ way }) => way[0] === -1);
  const [tail] = rear({}),
    [brake] = rear({ lamps: { kind: 'brake' } });
  expect(brake!.length).toBeGreaterThan(tail!.length);
  expect(brake!.glow).toBeGreaterThan(tail!.glow);
  const turning = rear({ turnSignal: { side: 'right', on: true } });
  expect(turning.map(({ color }) => close(color, TURN_SIGNAL_COLOR))).toEqual([false, true]);
  expect(turning[1]!.y).toBeGreaterThan(300);
  const between = rear({ turnSignal: { side: 'right', on: false } });
  expect(between.some(({ color }) => close(color, TURN_SIGNAL_COLOR))).toBe(false);
});

it('has none of what is parked, but for its hazard lights, and none of what has no lamps', () => {
  expect(agents([{ ...car, parked: true }])).toEqual([]);
  const hazard = agents([{ ...car, parked: true, lamps: { kind: 'hazard', on: true } }]);
  expect(hazard).toHaveLength(2);
  expect(hazard.every(({ color }) => close(color, TURN_SIGNAL_COLOR))).toBe(true);
  expect(agents([{ ...car, vehicle: 'bicycle' }])).toEqual([]);
  expect(agents([{ ...car, kind: 'person', vehicle: undefined }])).toEqual([]);
});

it('has what the season hangs up, and a vendor’s bulb, unless they are out or covered', () => {
  const parol = { kind: 'season-lantern', lamp: { forward: [50, 60], seed: 3 }, out: false };
  const tree = {
    ...{ kind: 'season-installation', out: false },
    record: { kind: 'christmas-tree', at: [70, 80], seed: 4 },
  };
  for (const [fixture, [x, y]] of [
    [parol, [50, 60]],
    [tree, [70, 80]],
  ] as [object, number[]][]) {
    const lit = fixtures([fixture as StreetFixture]);
    expect(lit).toHaveLength(2);
    // It takes the color of what is drawn there.
    expect(lit[0]).toMatchObject({ x, y, way: [0, 1], source: Source.drawn });
    expect(fixtures([{ ...fixture, out: true } as unknown as StreetFixture])).toEqual([]);
  }
  const cart = { ...car, kind: 'person', vehicle: 'cart' } as VisibleAgent;
  expect(agents([cart])).toHaveLength(2);
  expect(agents([{ ...cart, covered: true }])).toEqual([]);
  const peddler = { ...cart, vehicle: undefined, peddler: { lamp: true } };
  expect(agents([peddler as unknown as VisibleAgent])).toHaveLength(2);
});

it('flashes with a beacon as it changes, also where its vehicle stands', () => {
  for (const parked of [false, true])
    for (const half of [0, 1] as const) {
      const beacon = { half, colors: [0, 2] as const };
      const list = agents([{ ...car, parked, beacon, lamps: { kind: 'hazard', on: false } }]);
      const down = list.filter(({ way }) => way[1] === 1);
      expect(down).toHaveLength(1);
      expect(close(down[0]!.color, BEACON_COLORS[half ? 2 : 0])).toBe(true);
      expect(list).toHaveLength(parked ? 2 : 6);
    }
});

it('starts over with each look, and grows as long as it has to', () => {
  const streaks = new Streaks(VIEW);
  expect(streaks.look(VIEW).agents(Array<VisibleAgent>(400).fill(car)).count).toBe(1600);
  expect(read(streaks).at(-1)!.way).toEqual([-1, 0]);
  expect(streaks.look(VIEW).agents([car]).count).toBe(4);
});
