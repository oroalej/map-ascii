import { describe, expect, it } from 'vitest';
import { complete } from './cooperate';
import { holesOn, POTHOLE_SITES, type Pothole } from './pothole-sites';
import { laneOf, PIT } from './road-repair';
import { lookAround, repaired } from './road-repair-sites';
import type { TileLife } from './simulate';
import { TILE, town } from './testing/road-repair';

const DAY = 20_811;
const YEAR = Array<number>(12).fill(1);
const rules = { share: 1, kept: { routes: [] }, months: YEAR };
/** A tile the crews have looked round. */
const known = (life = town()) => {
  complete(lookAround(life));
  return life;
};
const on = (life: TileLife, day = DAY, finished = false, months: readonly number[] = YEAR) =>
  holesOn(life, day, finished, { ...rules, months }).sort((a, b) => (a.id < b.id ? -1 : 1));
const ids = (holes: readonly Pothole[]) => holes.map(({ id }) => id).sort();
const month = (day: number) => new Date(day * 86_400_000).getUTCMonth();

describe('where the potholes are', () => {
  it('is known once it is known where the crews go, and not before', () => {
    const life = town();
    expect(on(life)).toEqual([]);
    expect(on(known(life)).length).toBeGreaterThan(10);
  });

  it('is the same for everyone, whatever they looked at before', () => {
    const [here, there] = [known(), known()];
    // One has been a year ahead, and has seen the tile beside it first.
    on(known(town({ tile: { ...TILE, x: TILE.x + 1 } })), DAY);
    for (const day of [DAY + 365, DAY + 90, DAY - 40]) on(there, day);
    expect(on(there)).toEqual(on(here));
    // Another tile has others.
    const beside = known(town({ tile: { ...TILE, x: TILE.x + 1 } }));
    expect(ids(on(beside)).filter((id) => ids(on(here)).includes(id))).toEqual([]);
  });

  it('is inside the asphalt that is to cover them, each with some to spare and apart from the next', () => {
    const life = known();
    for (const day of [DAY, DAY + 60, DAY + 200]) {
      const bySection = new Map<Pothole['section'], Pothole[]>();
      for (const hole of on(life, day)) {
        const { section, x, y, hx, hy, across, length, width } = hole;
        const { lane, width: asphalt } = laneOf(section.width);
        const [dx, dy] = [(x - section.x) / life.perMeter, (y - section.y) / life.perMeter];
        const [along, right] = [dx * hx + dy * hy, dy * hx - dx * hy];
        expect(Math.abs(along - PIT) + length / 2).toBeLessThanOrEqual(section.dig / 2);
        expect(Math.abs(right - lane) + width / 2).toBeLessThan(asphalt / 2);
        // What drivers go by is what is drawn.
        expect((across[0] + across[1]) / 2).toBeCloseTo(right, 6);
        expect(hole.to - hole.from).toBeCloseTo(length, 6);
        expect(length).toBeLessThanOrEqual(POTHOLE_SITES.length[1]);
        expect(width).toBeLessThanOrEqual(POTHOLE_SITES.width[1]);
        bySection.set(section, [...(bySection.get(section) ?? []), hole]);
      }
      for (const holes of bySection.values()) {
        const sorted = holes.sort((a, b) => a.from - b.from);
        sorted.slice(1).forEach((hole, i) => {
          expect(hole.from - sorted[i]!.to).toBeGreaterThan(POTHOLE_SITES.apart - 0.2);
        });
      }
    }
  });
});

describe('the potholes through the year', () => {
  it('are gone when a crew is done, and only then: with new asphalt over each', () => {
    const life = known();
    let gone = 0;
    for (let ahead = 0; ahead < 240; ahead += 15) {
      const [before, after] = [on(life, DAY + ahead), on(life, DAY + ahead + 15)];
      const left = new Set(ids(after));
      const patched = new Set<Pothole['section']>();
      const range = [DAY + ahead, DAY + ahead + 14] as const;
      repaired(life, range, rules, (_, section) => void patched.add(section));
      for (const { id, section } of before) {
        expect(left.has(id), id).toBe(!patched.has(section));
        gone += +!left.has(id);
      }
    }
    expect(gone).toBeGreaterThan(20);
  });

  it('are there on the day of the crew until it has finished', () => {
    const life = known();
    const days = Array.from({ length: 40 }, (_, i) => DAY + i);
    const filled = days.filter((day) => on(life, day, true).length < on(life, day).length);
    expect(filled.length).toBeGreaterThan(5);
    // The next morning is as that evening was, but for those that have opened since.
    for (const day of filled) {
      const evening = new Set(ids(on(life, day, true)));
      const lost = ids(on(life, day)).filter((id) => !evening.has(id));
      expect(ids(on(life, day + 1)).filter((id) => lost.includes(id))).toEqual([]);
    }
  });

  it('are as they were when the months go forward and back again', () => {
    const life = known();
    const days = [0, 30, 60, 150, 330, 700];
    const forward = days.map((ahead) => on(life, DAY + ahead));
    const back = [...days].reverse().map((ahead) => on(life, DAY + ahead));
    expect(back.reverse()).toEqual(forward);
  });

  it('stay where they are, and only grow', () => {
    const life = known();
    const [now, later] = [on(life), new Map(on(life, DAY + 20).map((hole) => [hole.id, hole]))];
    const both = now.flatMap((hole) => (later.has(hole.id) ? [[hole, later.get(hole.id)!]] : []));
    expect(both.length).toBeGreaterThan(5);
    for (const [was, is] of both) {
      expect([is!.x, is!.y]).toEqual([was!.x, was!.y]);
      expect(is!.length).toBeGreaterThanOrEqual(was!.length);
      expect(is!.depth).toBeGreaterThanOrEqual(was!.depth);
    }
  });

  it('open in the wet months, and hardly in the dry ones', () => {
    const life = known();
    // From when it rains until it is dry: those left are the ones that opened by then.
    const dry = YEAR.map((_, i) => (i === month(DAY) || i === month(DAY - 31) ? 0 : 1));
    expect(on(life, DAY, false, dry).length).toBeLessThan(on(life).length);
    expect(on(life, DAY, false, YEAR.map(() => 0))).toEqual([]); // prettier-ignore
    const some = on(life, DAY, false, YEAR.map(() => 0.4)); // prettier-ignore
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(on(life).length * 0.7);
  });
});
