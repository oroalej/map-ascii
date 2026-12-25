import { describe, expect, it } from 'vitest';
import { LotFront } from './empty-lots';
import { barrierKind, gateAcross, lotFronts, openRoof, packRaised, Raised, raisedIn, type RaisedRecord } from './raised-records'; // prettier-ignore
import { ROAD_STRIDE } from './road-records';

describe('openRoof', () => {
  it('knows what stands on columns by what the map says of it', () => {
    expect(openRoof('building', { kind: 'amenity=fuel' }, 6)).toBe(Raised.fuel);
    expect(openRoof('building', { kind: 'building=roof' }, 6)).toBe(Raised.shelter);
    expect(openRoof('building', { kind: 'leisure=pitch' }, 6)).toBe(Raised.court);
    expect(openRoof('building', { name: 'A Covered Court' }, 6)).toBe(Raised.court);
    expect(openRoof('building_part', { detail_overhead: true }, 3)).toBe(Raised.walk);
  });
  it('leaves every other building its walls', () => {
    expect(openRoof('building', {}, 6)).toBeUndefined();
    expect(openRoof('building', { name: 'Court of Appeals' }, 6)).toBeUndefined();
    expect(openRoof('building', { kind: 'amenity=fuel' }, 0)).toBeUndefined();
    expect(openRoof('building_part', { detail_overhead: true }, 9)).toBeUndefined();
    expect(openRoof('road_major', { kind: 'amenity=fuel' }, 6)).toBeUndefined();
  });
});

it('tells walls, hedges, gates and fences apart', () => {
  const kinds = [['garden_wall', undefined], [undefined, 'barrier=hedge'], ['lift_gate', undefined], [undefined, undefined]] as const; // prettier-ignore
  expect(kinds.map(([variant, kind]) => barrierKind(variant, kind))).toEqual([Raised.wall, Raised.hedge, Raised.gate, Raised.fence]); // prettier-ignore
});

it('packs records and reads them again', () => {
  const records: RaisedRecord[] = [
    { kind: Raised.court, own: 0xfffffe, size: 6, points: [{ x: 1, y: 2 }, { x: 30, y: 2 }, { x: 30, y: 9 }] }, // prettier-ignore
    { kind: Raised.gate, own: 3, size: 0, points: [{ x: -4, y: 0 }, { x: 4, y: 0 }] }, // prettier-ignore
  ];
  expect([...raisedIn(packRaised(records)!)]).toEqual(records);
  expect(packRaised([])).toBeUndefined();
});

describe('gateAcross', () => {
  const street = { points: [{ x: 0, y: -50 }, { x: 0, y: 50 }], width: 6 }; // prettier-ignore
  it('goes along the wall it is in', () => {
    const [a, b] = gateAcross({ x: 5, y: 1 }, [[{ x: 0, y: 0 }, { x: 40, y: 0 }]], [street], 0.5) as [{ x: number; y: number }, { x: number; y: number }]; // prettier-ignore
    expect([a.y, b.y]).toEqual([1, 1]);
    expect((b.x - a.x) * 0.5).toBeCloseTo(3.6);
  });
  it('goes across the street without one, as wide as that is', () => {
    const [a, b] = gateAcross({ x: 0, y: 10 }, [], [street], 1) as [{ x: number; y: number }, { x: number; y: number }]; // prettier-ignore
    expect(Math.abs(b.x - a.x)).toBeCloseTo(6);
    expect(b.y - a.y).toBeCloseTo(0);
  });
});

it('closes lots off that are not open to the street', () => {
  const lot = (front: number) => [0, 0, 0, 20, 8, 0, front, 32, 20, ...Array.from({ length: ROAD_STRIDE - 9 }, () => 0)]; // prettier-ignore
  const fronts = lotFronts(Float32Array.from([LotFront.open, LotFront.wall].flatMap(lot)));
  expect(fronts).toHaveLength(1);
  const [{ kind, size, points }] = fronts as [RaisedRecord];
  expect([kind, size]).toEqual([Raised.lot, 0]);
  // Down one side, along the street, and up the other.
  expect(points.map(({ y }) => y)).toEqual([12, 0, 0, 12]);
  expect(Math.abs(points[2]!.x - points[1]!.x)).toBe(16);
});
