import { describe, expect, it } from 'vitest';
import type { Meters } from '../life/sky';
import { heightOf, raisedOf } from '../tilt';
import type { Blaze } from './blaze';
import { Cells } from './cells';
import { blazeOf } from './testing';
import { drawWalls, facing, type Hit, hitOf, seenOn, type Stand } from './walls';

const [WIDE, TALL] = [0.5, 0.83];
const tilt = { middle: [0, 0], each: 0.006 } as const;
/** The house (testing.ts: 12 by 9 m), 8 m high, with its south-east corner away from the middle of the screen. */
const burning = (more: Partial<Blaze> = {}): Blaze => {
  const blaze = blazeOf({ heat: 0.9, burnt: 0.5, ...more });
  return { ...blaze, house: { ...blaze.house, high: 8 } };
};
const stand = (from: Meters, seen?: Stand['seen']): Stand => ({ tilt, from, seen });
type Mark = { x: number; y: number; glyph: string; color: number; glows: boolean };
function drawn(
  blaze: Blaze,
  there: Stand,
  { hits = [], time = 100 }: { hits?: Hit[]; time?: number } = {},
) {
  // prettier-ignore
  const cells = new Cells(WIDE, TALL);
  const view = { time, zoom: 20, night: 0, lean: [0, 0] as Meters };
  drawWalls(cells, blaze, view, there, [0, 0], hits);
  const marks: Mark[] = [];
  cells.draw({ night: 0, mark: (glyph, col, row, color, glows = false) => marks.push({ x: col * WIDE, y: row * TALL, glyph, color, glows }) }); // prettier-ignore
  return marks;
}
const flames = (marks: readonly Mark[]) => marks.filter(({ color }) => color >> 16 > 0xd0);

describe('the walls that are seen', () => {
  it('are those toward the middle of the screen', () => {
    const { house } = burning();
    const outs = (from: Meters) =>
      facing(house, from).map(({ out }) => out.map((way) => Math.round(way) + 0));
    expect(outs([0, 30])).toEqual([[0, -1]]);
    expect(outs([-30, 0])).toEqual([[1, 0]]);
    expect(outs([30, 30]).length).toBe(2);
    expect(outs([0, 0])).toEqual([]);
    // Whichever way round its outline goes.
    const turned = { ...house, id: 'other', ring: [...house.ring].reverse() };
    expect(facing(turned, [0, 30]).map(({ out }) => out.map((way) => Math.round(way) + 0))).toEqual(
      [[0, -1]],
    );
  });

  it('know how high up something is by where it is seen', () => {
    for (const high of [0, 1, 4, 8, 20]) expect(heightOf(raisedOf(high))).toBeCloseTo(high);
  });
});

describe('a fire from the side', () => {
  it('burns on the wall alone, from its foot to a little over its eaves', () => {
    const there = stand([0, 30]);
    const marks = drawn(burning(), there);
    expect(flames(marks).length).toBeGreaterThan(15);
    const [wall] = facing(burning().house, there.from);
    const [foot, eaves] = [seenOn(wall!, there, 0, 0)[1], seenOn(wall!, there, 0, 9.2)[1]];
    expect(eaves).toBeGreaterThan(foot + 3);
    for (const { y } of marks) {
      expect(y).toBeGreaterThan(foot - TALL);
      expect(y).toBeLessThan(eaves + TALL);
    }
    expect(drawn(burning(), stand([0, 0]))).toEqual([]);
  });

  it('comes to one window after the other, the lower floor first', () => {
    const there = stand([0, 30]);
    const [wall] = facing(burning().house, there.from);
    const upper = seenOn(wall!, there, 0, 4.5)[1];
    const counts = [0.05, 0.3, 0.9].map((share) => {
      const all = flames(drawn(burning({ heat: share, burnt: 0.6 * share }), there));
      return [all.length, all.filter(({ y }) => y > upper).length];
    });
    expect(counts[0]![0]).toBeLessThan(counts[1]![0]!);
    expect(counts[1]![0]).toBeLessThan(counts[2]![0]!);
    expect(counts[2]![1]).toBeGreaterThan(5);
  });

  it('leaves soot over the windows once it is out, until the house is whole again', () => {
    const blaze = burning();
    const there = stand([0, 30]);
    drawn(blaze, there);
    Object.assign(blaze, { heat: 0, out: 40 });
    const left = drawn(blaze, there, { time: 200 });
    expect(left.length).toBeGreaterThan(15);
    expect(left.every(({ color, glows }) => color >> 16 < 0x60 && !glows)).toBe(true);
    blaze.faded = 1;
    expect(drawn(blaze, there, { time: 600 })).toEqual([]);
  });

  it('is hidden by a house before it, and not by its own', () => {
    const open = drawn(burning(), stand([0, 30]));
    expect(
      drawn(
        burning(),
        stand([0, 30], ([x]) => [x, 12]),
      ),
    ).toEqual([]);
    const own = drawn(
      burning(),
      stand([0, 30], ([x]) => [x, 25.5]),
    );
    expect(own.length).toBe(open.length);
  });
});

describe('the water', () => {
  it('comes down on the wall toward whoever holds the hose, and runs down it', () => {
    const { house } = burning();
    const there = stand([20, 30]);
    const hit = hitOf(house, there, [2, -14], [1, 0])!;
    expect(hit.wall.out.map((way) => Math.round(way) + 0)).toEqual([0, -1]);
    expect([hit.u, hit.high]).toEqual([7, 0.55 * 8]);
    // From behind the house it only gets to the roof.
    expect(hitOf(house, there, [0, 20], [0, 0])).toBeUndefined();
    const blue = drawn(burning({ heat: 0.2, burnt: 0.02 }), there, { hits: [hit] }).filter(({ color }) => (color & 255) > 0xc0); // prettier-ignore
    expect(blue.length).toBeGreaterThan(5);
    const at = seenOn(hit.wall, there, hit.u, hit.high);
    for (const { x, y } of blue) expect(Math.hypot(x - at[0], y - at[1])).toBeLessThan(8);
  });
});
