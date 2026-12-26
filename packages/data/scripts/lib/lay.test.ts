import { arcsOf, decodeLay, encodeLay, onArc, SHARPEST } from '@atlas/shared';
import type { Feature, Position } from 'geojson';
import { describe, expect, it } from 'vitest';
import { localFrame } from './geo';
import { bendsAlong, joined, layOf, nearestArc, waysOf } from './lay';

type Point = [number, number];
const CENTER: Point = [123.2, 13.62];
const frame = localFrame(CENTER);
/** East and south, m. */
const place = ([x, y]: readonly [number, number]) => frame.toLngLat([x, -y]);
const meters = (at: Position): Point => {
  const [x, y] = frame.toMeters(at);
  return [x, -y];
};
const line = (kind: string, at: readonly Point[]): Feature => ({
  type: 'Feature',
  properties: { class: kind },
  geometry: { type: 'LineString', coordinates: at.map(place) },
});
const field = (x0: number, y0: number, x1: number, y1: number): Feature => ({
  type: 'Feature',
  properties: { class: 'farmland' },
  geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map((at) => place(at as Point))] }, // prettier-ignore
});
const lineOf = (kind: 'road' | 'water', ...at: Point[]) => ({ kind, at });

describe('ways', () => {
  it('are the roads, creeks and rails, and nothing else', () => {
    const at: Point[] = [[0, 0], [50, 0]]; // prettier-ignore
    const ways = waysOf(
      [
        line('road_minor', at),
        line('water_stream', at),
        line('rail', at),
        line('path', at),
        field(0, 0, 9, 9),
      ],
      meters,
    );
    expect(ways.map(({ kind }) => kind)).toEqual(['road', 'water', 'rail']);
  });

  it('go on into each other where they turn least, whichever way each is mapped', () => {
    const all = joined([
      lineOf('road', [0, 0], [100, 0]),
      // The one that goes straight on, drawn the other way, and one that turns off.
      lineOf('road', [200, 5], [100, 0]),
      lineOf('road', [100, 0], [100, 90]),
      // Of another kind.
      lineOf('water', [200, 5], [300, 5]),
    ]);
    expect(all).toHaveLength(3);
    const long = all.find(({ at }) => at.length === 3)!;
    expect([long.at[0], long.at.at(-1)].sort()).toEqual([[0, 0], [200, 5]]); // prettier-ignore
  });

  it('are followed once round where they close', () => {
    const ring = Array.from({ length: 13 }, (_, i): Point => [Math.round(100 * Math.cos((i * Math.PI) / 6)), Math.round(100 * Math.sin((i * Math.PI) / 6))]); // prettier-ignore
    const all = joined([
      { kind: 'road', at: ring.slice(0, 7) },
      { kind: 'road', at: ring.slice(6) },
    ]);
    expect(all).toHaveLength(1);
    expect(all[0]!.at).toHaveLength(13);
  });
});

it('bends arcs along a line without leaving it, nor more sharply than plots have room for', () => {
  const at = Array.from({ length: 120 }, (_, i): Point => [i * 8, 60 * Math.sin((i * 8) / 160)]);
  const laid = bendsAlong(at, place, meters);
  expect(Math.max(...laid.bends.map(Math.abs))).toBeLessThanOrEqual(SHARPEST + 1e-9);
  const nearest = nearestArc(arcsOf(laid, meters(laid.from)));
  for (const point of at) expect(Math.abs(nearest(point)!.across)).toBeLessThan(2);
});

describe('how a city lies', () => {
  const road = Array.from({ length: 41 }, (_, i): Point => [i * 25, 0]);
  const features = [
    line('road_minor', road),
    field(200, 20, 700, 260),
    // Far from any field, and too short to lay any by.
    line('road_minor', [[-3000, 3000], [-2000, 3000]]), // prettier-ignore
    line('road_minor', [[300, 40], [340, 80]]), // prettier-ignore
  ];
  const lay = layOf(features, CENTER)!;

  it('goes by the road beside a field, and only as far as that', () => {
    expect(lay.lines).toHaveLength(1);
    const [only] = lay.lines;
    const from = meters(only!.from);
    expect(from[0]).toBeGreaterThan(40);
    expect(from[0]).toBeLessThan(200);
    expect(Math.abs(from[1])).toBeLessThan(2);
    expect(only!.bends.length * 48).toBeLessThan(720);
    for (const bend of only!.bends) expect(Math.abs(bend)).toBeLessThan(3e-4);
  });

  it('keeps no line for fields that are long strips and lie along none', () => {
    const strips = [
      { middle: place([450, 140]), bearing: 90, size: [820, 410] as [number, number] },
    ];
    const long = layOf(features, CENTER, undefined, strips)!;
    expect(long.lines).toEqual([]);
    expect([...long.farmed]).toEqual([...lay.farmed]);
  });

  it('says which lines are water', () => {
    expect(lay.lines[0]!.water).toBeUndefined();
    const creek = layOf([line('water_stream', road), field(200, 20, 700, 260)], CENTER)!;
    expect(creek.lines.map(({ water }) => water)).toEqual([true]);
  });

  it('knows each square with farmland, and leaves out the rest', () => {
    const [x0, y0] = meters(lay.corner);
    const on = (x: number, y: number) => lay.farmed[Math.floor((y - y0) / 64) * lay.cols + Math.floor((x - x0) / 64)]; // prettier-ignore
    for (let x = 201; x < 700; x += 13) for (let y = 21; y < 260; y += 13) expect(on(x, y)).toBe(1);
    expect(lay.farmed.some((square) => !square)).toBe(true);
    const back = decodeLay(encodeLay(lay));
    expect([...back.farmed]).toEqual([...lay.farmed]);
  });

  it('ends a line at a corner, so that fields do not bend round it', () => {
    const corner = layOf(
      [
        line('road_minor', [[0, 0], [400, 0], [400, 400]]), // prettier-ignore
        field(20, 10, 390, 390),
      ],
      CENTER,
    )!;
    expect(corner.lines).toHaveLength(2);
    for (const { bends } of corner.lines) for (const bend of bends) expect(Math.abs(bend)).toBeLessThan(2e-3); // prettier-ignore
  });

  it('is none without farmland, and straight without any line near it', () => {
    expect(layOf([line('road_minor', road)], CENTER)).toBeUndefined();
    expect(layOf([field(0, 0, 200, 200)], CENTER)!.lines).toEqual([]);
  });
});

it('measures as the browser does', () => {
  const [, arc] = arcsOf({ heading: 0, bends: [0.004] }, [0, 0]);
  expect(nearestArc([arc!])([20, 30])).toMatchObject(onArc(arc!, 20, 30)!);
  expect(nearestArc([arc!])([20, 5000])).toBeUndefined();
});
