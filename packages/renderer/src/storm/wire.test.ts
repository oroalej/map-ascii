import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import type { Burst, FallenWire, Outage } from '../power/outage';
import type { StreetTile } from '../power/block';
import { lngLatToTile } from '../raster/tile-space';
import type { Pen } from '../touch/touches';
import type { SightScene } from './sights';
import type { Meters } from './street';
import { curveOf, downBy, fallen, lying, strokes, swayAt, Wire, WIRE } from './wire';

const POLE = [123, 13] as const;
const { from } = localMetricProjection(POLE);
const TILE = { z: 16, x: 0, y: 0 };
{
  const { x, y } = lngLatToTile(TILE, ...POLE);
  TILE.x = Math.floor(x / 4096);
  TILE.y = Math.floor(y / 4096);
}
/** Streets through points m east and south of the pole. */
const streets = (...lines: Meters[][]): StreetTile[] => {
  const points = lines.flat().map(([x, y]) => lngLatToTile(TILE, ...from([x, -y])));
  let at = 0;
  return [
    {
      tile: TILE,
      life: {
        coords: Float32Array.from(points.flatMap(({ x, y }) => [x, y])),
        starts: Uint32Array.from([0, ...lines.map((line) => (at += line.length))]),
        kinds: Uint8Array.from(lines.map(() => LifeLine.roadMinor)),
      },
    },
  ];
};
/** The middle of the street is 4 m to the south of it. */
const BESIDE = from([0, -4]);
const lie = (...lines: Meters[][]) => fallen(POLE, BESIDE, 3, streets(...lines));
const ends = (wire: FallenWire) => curveOf(wire, 3, 1).at(-1)!;

describe('how the wire lies', () => {
  it('runs on past the crew’s truck, along its side of the street and out onto it', () => {
    // With the pole to its right the truck comes from the east.
    const wire = lie([[-60, 4], [60, 4]]); // prettier-ignore
    expect(wire.toward[0]).toBeCloseTo(-1);
    expect(wire.length).toBeGreaterThanOrEqual(WIRE.length[0]);
    const curve = curveOf(wire, 3, 1);
    expect(Math.hypot(...curve[0]!)).toBeLessThan(0.5);
    expect(ends(wire)[0]).toBeLessThan(-0.8 * wire.length);
    const off = curve.map(([, south]) => south);
    expect(Math.min(...off)).toBeGreaterThan(-0.5);
    // Never as far as the lane beyond the middle.
    expect(Math.max(...off)).toBeLessThan(4.5);
    // It bends out, back and out again.
    const turns = off.filter((v, i) => i > 1 && Math.sign(v - off[i - 1]!) !== Math.sign(off[i - 1]! - off[i - 2]!)); // prettier-ignore
    expect(turns.length).toBeGreaterThanOrEqual(2);
  });

  it('goes the other way where the street ends, and round a bend with it', () => {
    expect(lie([[-3, 4], [60, 4]]).toward[0]).toBeCloseTo(1); // prettier-ignore
    const bend = lie([[60, 4], [-4, 4]], [[-4, 4], [-14, 10], [-30, 20]]); // prettier-ignore
    expect(bend.toward[0]).toBeCloseTo(-1);
    // Straight on it would lie in somebody's yard, 4 m further off the street.
    expect(ends(bend)[1]).toBeGreaterThan(4);
  });

  it('is there without any street to go by', () => {
    const wire = fallen(POLE, BESIDE, 3, []);
    expect(wire.length).toBe(WIRE.least);
    expect(curveOf(wire, 3, 1).flat().every(Number.isFinite)).toBe(true);
  });
});

describe('how it is drawn', () => {
  it('is one thin line of strokes that lean as it does', () => {
    const line = strokes(curveOf(lie([[-60, 4], [60, 4]]), 3, 1), 0.55, 1.1); // prettier-ignore
    expect(line.length).toBeGreaterThan(12);
    line.slice(1).forEach(({ col, row }, i) => {
      const last = line[i]!;
      expect(Math.max(Math.abs(col - last.col), Math.abs(row - last.row))).toBe(1);
    });
    const glyphs = (...points: Meters[]) => new Set(strokes(points, 0.5, 1).map(({ glyph }) => glyph)); // prettier-ignore
    const way = (x: number, y: number) =>
      Array.from({ length: 30 }, (_, i): Meters => [(x * i) / 4, (y * i) / 4]);
    expect(glyphs(...way(1, 0))).toEqual(new Set(['-']));
    expect(glyphs(...way(0, 1))).toEqual(new Set(['|']));
    expect(glyphs(...way(1, 1))).toEqual(new Set(['\\']));
    expect(glyphs(...way(1, -1))).toEqual(new Set(['/']));
  });

  it('is taken in pull by pull, and is gone before the crew folds up', () => {
    expect(lying(undefined)).toBe(1);
    expect(lying(0)).toBe(1);
    const shares = Array.from({ length: 200 }, (_, i) => lying(i / 10));
    shares.slice(1).forEach((share, i) => expect(share).toBeLessThanOrEqual(shares[i]!));
    expect(lying(WIRE.hauled.to)).toBe(0);
    expect(lying((WIRE.hauled.from + WIRE.hauled.to) / 2)).toBeCloseTo(0.5, 0);
  });
});

describe('at a frame', () => {
  const wire = lie([[-60, 4], [60, 4]]); // prettier-ignore
  const outage = (more: Partial<NonNullable<Outage['fault']>> = {}, back?: number) =>
    ({ id: 1, since: 0, back, fault: { at: POLE, since: 0, wire, ...more } }) as unknown as Outage;
  const scene = (now: number, more: Partial<SightScene> = {}) =>
    ({
      now,
      time: now / 1000,
      camera: { lng: POLE[0], lat: POLE[1], zoom: 19.5 },
      bounds: [122.999, 12.999, 123.001, 13.001],
      ...more,
    }) as SightScene;
  /** Its characters at an age, as they are at z19.5. */
  const marks = (sight: Wire, at: SightScene, night = 0) => {
    const out: { glyph: string; across: number; down: number; color: number }[] = [];
    for (const { age, draw } of sight.step(at))
      draw!({
        age,
        wide: 0.55,
        tall: 1.1,
        night,
        mark: (glyph: string, across: number, down: number, color: number) =>
          out.push({ glyph, across, down, color }),
      } as unknown as Pen);
    return out;
  };

  const run: Burst = {
    count: 1,
    since: 6000,
    kind: 'run',
    at: [],
    lit: [0, 260],
    size: 1,
    was: 1.5,
    sway: 1.5,
  };

  /** Its own characters, but for the glow of its end. */
  const line = (now: number, burst?: Burst) =>
    marks(new Wire(), scene(now, { outage: outage(burst && { burst }) }))
      .filter(({ glyph }) => '-|/\\'.includes(glyph))
      .map(({ across, down }) => `${across} ${down}`)
      .join();

  it('comes down from where it hung, faster and faster, slides to rest and lies still', () => {
    // It hangs straight along the street, level with its pole.
    expect(
      line(0)
        .split(',')
        .every((place) => place.endsWith(' 0')),
    ).toBe(true);
    const ways = [0, 0.2, 0.4, 0.6, 0.7].map((fell) => downBy(1, fell));
    ways.slice(2).forEach((way, i) => expect(way - ways[i + 1]!).toBeGreaterThan(0.02));
    expect(ways[2]! - ways[1]!).toBeGreaterThan(ways[1]! - ways[0]!);
    // Its loose end is ahead of the rest.
    expect(downBy(1, 0.4)).toBeGreaterThan(downBy(0.3, 0.4));
    expect(line(400)).not.toBe(line(500));
    expect(line(1200)).toBe(line(9000));
  });

  it('is thrown to its other side by a strike, its end first, and stays there', () => {
    const jerk = { ...run, since: 9000, kind: 'strike', was: -1.5, sway: 1.5 } as const;
    const before = line(9000, { ...run, sway: -1.5, was: -1.5 });
    const after = line(12_000, jerk);
    // Nothing of it jumps as that starts.
    const starts = line(9000, jerk).split(',');
    for (const place of before.split(',')) expect(starts).toContain(place);
    expect([before, after]).not.toContain(line(9200, jerk));
    expect(line(9700, jerk)).toBe(after);
    const by = swayAt(jerk, 9150);
    expect(by(1)).toBeGreaterThan(by(0.5));
    expect(by(0)).toBe(-1.5);
  });

  it('lights up no place more than twice a second, as it falls or when a spark runs down it', () => {
    const sight = new Wire();
    const ups = new Map<string, number[]>();
    let before = new Set<string>();
    for (let now = 0; now < 10_000; now += 33) {
      const burst = now >= 6000 ? { burst: run } : {};
      const all = new Map<string, boolean>();
      // The last one on a place is seen there. Whatever is white or blue shines, the wire itself does not.
      for (const { glyph, across, down, color } of marks(sight, scene(now, { outage: outage(burst) }), 1)) // prettier-ignore
        all.set(`${Math.round(across)} ${Math.round(down)}`, glyph !== ' ' && (color & 255) >= color >> 16); // prettier-ignore
      const lit = new Set([...all].flatMap(([place, shines]) => (shines ? [place] : [])));
      for (const place of lit)
        if (!before.has(place)) ups.set(place, [...(ups.get(place) ?? []), now]);
      before = lit;
    }
    expect(ups.size).toBeGreaterThan(20);
    for (const [place, times] of ups)
      times.slice(2).forEach((at, i) => expect(at - times[i]!, place).toBeGreaterThan(1000));
  });

  it('is all plain ASCII, and glows on the ground round its end only in the dark', () => {
    const [day, night] = [0, 1].map((dark) => marks(new Wire(), scene(5000, { outage: outage() }), dark)); // prettier-ignore
    expect(night!.length).toBeGreaterThan(day!.length + 8);
    for (const { glyph } of night!) expect(glyph).toMatch(/^[ -~]$/);
  });

  it('gets shorter while they are at it, and is gone with the light back', () => {
    const sight = new Wire();
    const long = marks(sight, scene(10_000, { outage: outage({ tended: true }) })).length;
    const half = marks(sight, scene(20_000, { outage: outage({ tended: true }) })).length;
    expect(half).toBeLessThan(0.7 * long);
    expect(marks(sight, scene(29_000, { outage: outage({ tended: true }) }))).toEqual([]);
    expect(marks(new Wire(), scene(30_000, { outage: outage({}, 29_000) }))).toEqual([]);
    expect(marks(new Wire(), scene(5000))).toEqual([]);
  });

  it('stays as it is when they have to leave before it is all in', () => {
    const sight = new Wire();
    const at = (now: number, tended: boolean) => marks(sight, scene(now, { outage: outage({ tended }) })); // prettier-ignore
    const long = at(10_000, false).length;
    at(10_000, true);
    const half = at(20_000, true).length;
    expect(half).toBeLessThan(long);
    const left = at(20_500, false).filter(({ color }) => color === 0xff4a1c).length;
    expect(left).toBeGreaterThan(3);
    expect(at(40_000, false).filter(({ color }) => color === 0xff4a1c)).toHaveLength(left);
  });

  it('is left out from afar and out of view', () => {
    const far = { lng: POLE[0], lat: POLE[1], zoom: 17 };
    expect(new Wire().step(scene(5000, { outage: outage(), camera: far }))).toEqual([]);
    const elsewhere = [123.01, 12.999, 123.012, 13.001] as SightScene['bounds'];
    expect(new Wire().step(scene(5000, { outage: outage(), bounds: elsewhere }))).toEqual([]);
  });
});
