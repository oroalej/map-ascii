import { gzipSync } from 'node:zlib';
import { holdsMeets } from '@atlas/shared';
import { City, CityGatheringsFile } from '@atlas/shared/schemas';
import { describe, expect, it } from 'vitest';
import { YARD } from './lib/yards';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.gatherings.json', {
  eager: true,
  import: 'default',
});
const packs = import.meta.glob('../../content/cities/naga/city.json', {
  eager: true,
  import: 'default',
});
const file = CityGatheringsFile.parse(Object.values(generated)[0]);

describe('the gatherings that are shipped', () => {
  it('is small, for whoever comes near a school waits for it', () => {
    expect(gzipSync(JSON.stringify(file)).length).toBeLessThan(8 * 1024);
  });

  it('has a yard for most schools, each with room for rows, a flag within it and doors around it', () => {
    expect(file.yards.length).toBeGreaterThan(50);
    expect(new Set(file.yards.map(({ school }) => school)).size).toBe(file.yards.length);
    for (const { size, pole, doors, faces } of file.yards) {
      expect(Math.min(...size)).toBeGreaterThanOrEqual(8);
      expect(Math.max(...size)).toBeLessThanOrEqual(Math.max(...YARD.most));
      const [east, south] = [pole[0] / size[0], pole[1] / size[1]];
      expect(Math.max(Math.abs(east), Math.abs(south))).toBeLessThan(0.5);
      // At the edge that they look to.
      expect([-south, east, south, -east][faces]).toBeGreaterThan(0.1);
      expect(doors.length).toBeLessThanOrEqual(4);
    }
  });

  it('has the high schools of the universities too, one of them in its own colors', () => {
    const pack = City.parse(Object.values(packs)[0]);
    const { also = [], uniforms = [] } = pack.gatherings!.ceremony!;
    const yards = new Map(file.yards.map((yard) => [yard.school, yard]));
    expect(also.length).toBeGreaterThan(3);
    for (const { school } of also) expect(yards.has(school)).toBe(true);
    for (const { school } of uniforms) expect(yards.get(school)!.wears).toHaveLength(2);
    expect(file.yards.filter(({ wears }) => wears)).toHaveLength(uniforms.length);
  });

  it('has the oval beside its stand', () => {
    const { track, stand, field } = file.venues.find(holdsMeets)!;
    // Once round the first lane is the 400 m of such a track.
    const inner = track.width_m / 2 - track.lanes * track.lane_m + track.lane_m / 2;
    const lap = 2 * (track.length_m - track.width_m) + 2 * Math.PI * inner;
    expect(lap).toBeGreaterThan(375);
    expect(lap).toBeLessThan(425);
    const metre = 111_320 * Math.cos((track.center[1] * Math.PI) / 180);
    const off = Math.abs(stand.center[0] - track.center[0]) * metre;
    expect(off).toBeGreaterThan((track.width_m + stand.depth_m) / 2);
    expect(field.width_m).toBeLessThan(track.width_m - 2 * track.lanes * track.lane_m);
  });

  it('has the ovals that schools train on, each with a field within its lanes and hours in daylight', () => {
    const ovals = file.venues.filter(({ practice }) => practice?.classes);
    expect(ovals.map(({ track }) => track.surface).sort()).toEqual(['concrete', 'dirt']);
    for (const { track, field, practice } of ovals) {
      const inner = track.width_m - 2 * track.lanes * track.lane_m;
      expect(field.width_m).toBeLessThan(inner);
      expect(field.length_m / 2).toBeLessThan((track.length_m - track.width_m + inner) / 2);
      const hours = Object.values(practice!);
      for (const [i, [from, to]] of hours.entries()) {
        expect(from).toBeGreaterThanOrEqual(5 * 60);
        expect(to).toBeLessThanOrEqual(18 * 60);
        // One after the other.
        if (i) expect(from).toBeGreaterThanOrEqual(hours[i - 1]![1]);
      }
    }
  });
});
