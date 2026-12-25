import { expect, it } from 'vitest';
import { riverOn } from '../wildlife/fishing-testing';
import { placeAt } from '../wildlife/frog-testing';
import { Shore } from '../wildlife/shore';
import { atBridge, JAMS, Jams, piledAt, type Jam } from './jams';
import { Ways, type Bridge } from './ways';

/** The bridges of a river that flows to the east, 44 m wide. */
const bridgesOn = (degrees = 0, ...bridges: number[]) => {
  const { tile, at } = riverOn({ degrees, wide: 44, bridges });
  const shore = new Shore();
  shore.update([tile]);
  const ways = new Ways(() => 0.5);
  ways.update([tile]);
  ways.lay(shore);
  return { bridges: ways.bridges, at };
};
/** As many bridges as one likes, all the same but for their number. */
const many = (count: number): Bridge[] =>
  Array.from({ length: count }, (_, i) => ({ ...bridgesOn(0, 20).bridges[0]!, seed: 1000 + i }));

it('piles hyacinths up at most bridges, until they cover the river and a crew has cleared them', () => {
  const [jams, bridges] = [new Jams(), many(40)];
  jams.update(bridges, 0, 1, true);
  expect(jams.all.length).toBeGreaterThan(40 * JAMS.share * 0.6);
  expect(jams.all.length).toBeLessThan(40);
  expect(jams.all.every(({ cleared }) => cleared === 0)).toBe(true);
  const { seed } = jams.all[0]!.bridge;
  const seen: { up: number; cleared: number }[] = [];
  for (let t = 0; t < JAMS.grows + JAMS.stays + JAMS.clears + JAMS.open; t++) {
    jams.update(bridges, 1, 1, true);
    const jam = jams.all.find(({ bridge }) => bridge.seed === seed);
    seen.push({ up: jam?.up ?? 0, cleared: jam?.cleared ?? 0 });
  }
  const full = seen.findIndex(({ up }) => up === 1),
    begins = seen.findIndex(({ cleared }) => cleared > 0),
    open = seen.findIndex(({ up }) => up === 0);
  expect(full).toBeGreaterThanOrEqual(0);
  expect(begins).toBeGreaterThanOrEqual(full);
  expect(open - begins).toBeCloseTo(JAMS.clears, -1);
  // The crew never goes back over what it has done.
  for (let i = begins + 1; i < open; i++)
    expect(seen[i]!.cleared).toBeGreaterThan(seen[i - 1]!.cleared);
});

it('has none in a month with few of them, and no crew by night or for a low pile', () => {
  const [jams, bridges] = [new Jams(), many(12)];
  jams.update(bridges, 0, 0.1, true);
  expect(jams.all).toEqual([]);
  for (let t = 0; t < 600; t++) jams.update(bridges, 1, 1, false);
  expect(jams.all.every(({ up, cleared }) => up === 1 && !cleared)).toBe(true);
  for (let t = 0; t < 600; t++) jams.update(bridges, 1, 0.5, true);
  expect(jams.all.every(({ up, cleared }) => up === 0.5 && !cleared)).toBe(true);
});

for (const degrees of [0, 130, 250])
  it(`knows what lies in a pile on a river that flows ${degrees}°`, () => {
    const { bridges, at } = bridgesOn(degrees, 20);
    const jam: Jam = { bridge: bridges[0]!, up: 1, cleared: 0 };
    const place = (down: number, right: number) => placeAt(...at(down, right));
    const { up, left, wide } = atBridge(jam.bridge, place(10, 5));
    expect(up).toBeCloseTo(10, 0);
    expect(left).toBeCloseTo(27, 0);
    expect(wide).toBeCloseTo(44, 0);
    expect(piledAt([jam], place(10, 5))).toBe(true);
    // Not down the river from the bridge, nor far above it, nor where the crew has been.
    expect(piledAt([jam], place(26, 5))).toBe(false);
    expect(piledAt([jam], place(-20, 5))).toBe(false);
    expect(piledAt([{ ...jam, cleared: 0.4 }], place(10, -12))).toBe(false);
    expect(piledAt([{ ...jam, cleared: 0.4 }], place(10, 5))).toBe(true);
  });
