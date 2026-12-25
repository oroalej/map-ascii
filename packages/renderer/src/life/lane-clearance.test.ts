import { describe, expect, it } from 'vitest';
import { laneOffset } from './config';
import {
  bendAt,
  bendClears,
  bendSlope,
  giveRoom,
  laneBend,
  LANE_BEND,
  laneSweep,
  taper,
  type LaneTerrain,
} from './lane-clearance';
import { bodyHitsPolygon, type Body } from './occupancy';
import { VEHICLES } from './vehicles';

/** A box obstacle in metres, x along the road (y is metres right of its centre line). */
function boxTerrain(x0: number, x1: number, y0: number, y1: number): LaneTerrain {
  const polygon = [
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
      { x: x0, y: y0 },
    ],
  ];
  return {
    near: (a, b, c, d) => a <= x1 && c >= x0 && b <= y1 && d >= y0,
    hits: (body: Body) => bodyHitsPolygon(body, polygon),
  };
}

// A straight 160 m road along +x in tile units of 2 per metre; travel right is +y (y points down).
const perMeter = 2;
const road = { points: [0, 0, 160 * perMeter, 0], perMeter, base: 2, lo: -4, hi: 4 };
const car = { ...road, length: 4.4, width: 1.8 };

describe('lane bends', () => {
  it('skips profile samples for a long clear lane beside off-road buildings', () => {
    const terrain = boxTerrain(20, 30, 6, 10);
    let near = 0,
      hits = 0;
    const bend = laneBend(
      { ...car, points: [0, 0, 1000 * perMeter, 0] },
      {
        near: (...bounds) => {
          near++;
          return terrain.near(...bounds);
        },
        hits: (body) => {
          hits++;
          return terrain.hits(body);
        },
      },
    );
    expect(bend).toBeUndefined();
    expect(near).toBeLessThanOrEqual(2);
    expect(hits).toBeLessThanOrEqual(2);
  });

  it('leaves a clear lane alone', () => {
    expect(laneBend(car, boxTerrain(20, 30, 10, 12))).toBeUndefined();
  });

  it('bends early and gently around a curb in the lane, clear at every sample', () => {
    // A curb covering the right half of the road from 25 to 35 m.
    const terrain = boxTerrain(25, 35, 0.5, 4);
    const bend = laneBend(car, terrain)!;
    expect(bend).toBeDefined();
    const at = (s: number) => bendAt(bend, s);
    // Clear of the curb alongside it, with the body's half width.
    for (let s = 25 - car.length / 2; s <= 35 + car.length / 2; s += 0.5)
      expect(car.base + at(s) + car.width / 2).toBeLessThanOrEqual(0.5);
    // It starts moving over before the curb, and never steeper than a lane bend.
    expect(at(25 - car.length / 2 - 4)).toBeLessThan(-0.5);
    for (let i = 1; i < bend.length; i++)
      expect(Math.abs(bend[i]! - bend[i - 1]!)).toBeLessThanOrEqual(
        LANE_BEND.slope * LANE_BEND.sampleM + 1e-6,
      );
    // Back in its lane well past the curb.
    expect(at(road.points[2]! / perMeter)).toBe(0);
  });

  it('moves over gently where there is room, and more steeply where there is not', () => {
    const curb = boxTerrain(80, 90, 0.5, 4);
    const steepest = (terrain: LaneTerrain) => {
      const bend = laneBend(car, terrain)!;
      return Math.max(...bend.slice(1).map((shift, i) => Math.abs(shift - bend[i]!)));
    };
    expect(steepest(curb)).toBeLessThanOrEqual(LANE_BEND.gentle[0].slope + 1e-6);
    // Something on the other side, too close to move over that slowly.
    const other = boxTerrain(64, 70, -4, 0.4);
    const both: LaneTerrain = {
      near: (...at) => curb.near(...at) || other.near(...at),
      hits: (body) => curb.hits(body) || other.hits(body),
    };
    expect(steepest(both)).toBeGreaterThan(LANE_BEND.gentle[0].slope);
    const bend = laneBend(car, both)!;
    const clear = (x: number) =>
      !both.hits({ ...car, x, y: car.base + bendAt(bend, x), hx: 1, hy: 0 });
    expect([67, 85].map(clear)).toEqual([true, true]);
  });

  it('stays within the road and keeps its lane where nothing clears', () => {
    const wall = boxTerrain(25, 35, -5, 5);
    expect(laneBend(car, wall)).toBeUndefined();
  });

  it('holds a bend across a short gap instead of weaving', () => {
    const need = new Float32Array(30);
    need[5] = -3;
    need[12] = -3;
    const profile = taper(need, 0.25);
    for (let i = 5; i <= 12; i++) expect(profile[i]).toBe(-3);
  });

  it('holds one longer while that keeps it on its own side of the road', () => {
    const need = new Float32Array(60);
    need[5] = need[45] = -3;
    const [weaves, holds] = [0, 1].map((own) => taper(need, 0.25, 2, own)[25]);
    expect(weaves).toBeCloseTo(0);
    expect(holds).toBeCloseTo(-1);
  });

  it('crosses from one side to the other no more steeply than it bends', () => {
    // An obstacle on the right, then one on the left: the lane swings across in between.
    for (const gap of [1, 4, 12, 30]) {
      const need = new Float32Array(80);
      need[20] = -2.5;
      need[20 + gap] = 1.5;
      const profile = taper(need, LANE_BEND.slope);
      for (let i = 1; i < profile.length; i++)
        expect(Math.abs(profile[i]! - profile[i - 1]!)).toBeLessThanOrEqual(LANE_BEND.slope + 1e-6);
      // With room for it, it still keeps clear of both.
      if (gap === 30) {
        expect(profile[20]).toBeLessThanOrEqual(-2.5 + LANE_BEND.slope);
        expect(profile[20 + gap]).toBeGreaterThanOrEqual(1.5 - LANE_BEND.slope);
      }
    }
  });

  it('finds its way between things on both sides instead of keeping to one', () => {
    // Two cars parked on the right close enough to stay out between them, and one across from there.
    const parked = [
      boxTerrain(40, 44, -0.5, 4),
      boxTerrain(53, 55, -4, -2.2),
      boxTerrain(64, 68, -0.5, 4),
    ];
    const terrain: LaneTerrain = {
      near: (...bounds) => parked.some((box) => box.near(...bounds)),
      hits: (body) => parked.some((box) => box.hits(body)),
    };
    const bend = laneBend({ ...car, shared: true }, terrain)!;
    expect(bendClears(car, bend, terrain, 0, 160)).toBe(true);
    for (let i = 1; i < bend.length; i++)
      expect(Math.abs(bend[i]! - bend[i - 1]!)).toBeLessThanOrEqual(LANE_BEND.slope + 1e-6);
    // In its lane well before and well after them.
    expect(bendAt(bend, 10)).toBeCloseTo(0);
    expect(bendAt(bend, 100)).toBeCloseTo(0);
  });

  it('turns the nose a little at a time along a bend', () => {
    const need = new Float32Array(80);
    for (let i = 20; i < 26; i++) need[i] = -2.5;
    for (let i = 50; i < 53; i++) need[i] = 1.5;
    const profile = taper(need, LANE_BEND.slope);
    let last = bendSlope(profile, 0);
    for (let s = 0.1; s <= 80; s += 0.1) {
      const slope = bendSlope(profile, s);
      expect(Math.abs(slope - last)).toBeLessThan(0.02);
      expect(Math.abs(slope)).toBeLessThanOrEqual(LANE_BEND.slope + 1e-6);
      last = slope;
    }
  });
});

describe('the two lanes of a street', () => {
  /** The lane the other way: the same road from its far end, with its obstacles mirrored. */
  const other = (corner: LaneTerrain): LaneTerrain => {
    const turned = (v: number) => road.points[2]! / perMeter - v;
    return {
      near: (a, b, c, d) => corner.near(turned(c), -d, turned(a), -b),
      hits: (b) => corner.hits({ ...b, x: turned(b.x), y: -b.y, hx: -b.hx, hy: -b.hy }),
    };
  };

  it('fit past each other beside something on one side, as far as the curb allows', () => {
    const corner = boxTerrain(70, 80, 1.6, 4),
      lane = { ...car, base: 1.5, hi: 2.4, shared: true };
    const own = laneBend(lane, corner)!,
      over = laneSweep(lane, own);
    expect(Math.min(...over)).toBeLessThan(0);
    const room = giveRoom(lane, undefined, over, other(corner))!,
      left = laneSweep(lane, room);
    over.forEach((reach, i) =>
      expect(reach + left[left.length - 1 - i]!, `${i} m`).toBeGreaterThanOrEqual(0.2),
    );
    expect(Math.max(...room)).toBeLessThanOrEqual(0.9 + 1e-6);
    // Where nobody comes over the middle it stays where it was.
    expect(room[0]).toBe(0);
    expect(giveRoom(lane, undefined, new Float32Array(over.length).fill(1), corner)).toBe(
      undefined,
    );
  });

  it('keep each on their own side of a narrow street', () => {
    for (const { width } of [VEHICLES.car, VEHICLES.tricycle, VEHICLES.motorcycle])
      for (const road of [4, 5, 6, 8])
        expect(laneOffset(road, width, 0.5) - width / 2, `${width} m on ${road} m`).toBeGreaterThan(
          0.1,
        );
  });
});
