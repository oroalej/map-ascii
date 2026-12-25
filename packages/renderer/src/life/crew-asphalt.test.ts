import { describe, expect, it } from 'vitest';
import { GRAY, PATCH_STRIDE, PAVEMENT, type CrewAsphalt } from '../pavement';
import { lngLatToTile } from '../raster/tile-space';
import { complete } from './cooperate';
import { CrewStreets, crewWear } from './crew-asphalt';
import { spotIn } from './crew-look';
import { PIT } from './road-repair';
import {
  lookAround,
  REPAIR_SITES,
  repairSite,
  sectionsIn,
  type Section,
} from './road-repair-sites';
import type { TileLife } from './simulate';
import { TILE, town, worldOf } from './testing/road-repair';

const DAY = 20_811;
const config = { share: 1 };

function streets({ look = true } = {}) {
  const life = town();
  const { world, tiles } = worldOf(life);
  if (look) complete(lookAround(life));
  /** What the crews say of themselves. */
  const crew = { finished: false, surfaced: 0, digs: undefined as Section | undefined };
  const all = new CrewStreets(config, world, {
    ...{ digging: () => crew.digs },
    get finished() {
      return crew.finished;
    },
    get surfaced() {
      return crew.surfaced;
    },
  });
  const on = (today: number | undefined, now: Partial<typeof crew> = {}) => {
    Object.assign(crew, now);
    all.step({ today, minutes: 0, rain: 0 });
    return all.asphalt;
  };
  return { life, tiles, on };
}
/** Its patches in the units of the tile. */
const patchesOf = ({ patches }: CrewAsphalt) =>
  Array.from({ length: patches.length / PATCH_STRIDE }, (_, i) => {
    const [west, south, east, north, width, wear] = patches.subarray(i * PATCH_STRIDE);
    const [from, to] = [lngLatToTile(TILE, west!, south!), lngLatToTile(TILE, east!, north!)];
    return { from, to, width: width!, wear: wear! };
  });
/** The middle of a pit. */
const spotted = (digs: Section, life: TileLife) => ({ ...digs, ...spotIn(digs, life, [PIT, 0]) });
const siteOn = (life: TileLife, day: number) => repairSite(life, day, 1, { routes: [] })!.section;
/** How worn it is in the middle of where they dig: gray where there is no patch. */
const wearAt = (asphalt: CrewAsphalt, { x, y, hx }: Section, { perMeter }: TileLife) =>
  patchesOf(asphalt).find(
    ({ from, to }) =>
      Math.abs(from.y - y) < 3 * perMeter &&
      Math.sign(to.x - from.x) === Math.sign(hx) &&
      (x - hx * perMeter - from.x) * (x - hx * perMeter - to.x) < 0,
  )?.wear ?? GRAY;

describe('how worn a place is', () => {
  it('is black when the crew leaves, gray some months later, and cracked when it comes back', () => {
    const wears = Array.from({ length: 1001 }, (_, day) => crewWear(day, 0, 1000));
    expect(wears[0]).toBe(0);
    expect(wears[PAVEMENT.fades]).toBe(GRAY);
    expect(wears[500]).toBe(GRAY);
    expect(wears[1000]).toBe(1);
    for (const [i, wear] of wears.entries()) expect(wear).toBeGreaterThanOrEqual(wears[i - 1] ?? 0);
  });
  it('gets through all of that sooner where they come more often', () => {
    const wears = Array.from({ length: 61 }, (_, day) => crewWear(day, 0, 60));
    expect(wears[0]).toBe(0);
    expect(wears[30]).toBe(GRAY);
    expect(wears[60]).toBe(1);
  });
  it('is gray where they never come', () => {
    expect(crewWear(5)).toBe(GRAY);
  });
});

describe('the asphalt of the crews', () => {
  it('is black where they have been, and cracked where they come next', () => {
    const { life, on } = streets();
    for (const day of [DAY, DAY + 30, DAY + 330]) {
      const [before, next] = [siteOn(life, day - 1), siteOn(life, day)];
      const asphalt = on(day)!;
      expect(wearAt(asphalt, before, life)).toBeLessThan(0.1);
      expect(wearAt(asphalt, next, life)).toBe(1);
      // By the evening that is done as well.
      expect(wearAt(on(day, { finished: true })!, next, life)).toBe(0);
      on(day, { finished: false });
    }
  });

  it('is new under a crew from when it has laid it', () => {
    const { life, on } = streets();
    const digs = siteOn(life, DAY);
    expect(wearAt(on(DAY, { digs })!, digs, life)).toBe(1);
    // It gets on from one end of the pit to the other.
    const half = patchesOf(on(DAY, { surfaced: 0.5 })!);
    const { x, y, hx, hy } = spotted(digs, life);
    const along = (at: { x: number; y: number }) => ((at.x - x) * hx + (at.y - y) * hy) / life.perMeter; // prettier-ignore
    const parts = half
      .map(({ from, to, wear }) => [along(from), along(to), wear] as const)
      .filter(([from, to]) => Math.abs(from) < 0.01 !== Math.abs(to) < 0.01)
      .filter(([from, to]) => Math.abs(to - from) < REPAIR_SITES.section / 2 + 0.01);
    expect(parts.map(([from, to, wear]) => [Math.round(from), Math.round(to), wear])).toEqual([[-4, 0, 0], [0, 4, 1]]); // prettier-ignore
    expect(wearAt(on(DAY, { surfaced: 1 })!, digs, life)).toBe(0);
  });

  it('is laid over the whole of the lane they dug up, and nowhere twice', () => {
    const { life, on } = streets();
    const patches = patchesOf(on(DAY + 330)!);
    expect(patches.length).toBeGreaterThan(20);
    const lanes = new Map<string, [number, number][]>();
    for (const { from, to, width, wear } of patches) {
      expect(wear).not.toBe(GRAY);
      const street = [800, 1700, 2500, 3300].find((at) => Math.abs(at - from.y) < 100)!;
      const east = Math.sign(to.x - from.x),
        across = ((from.y - street) / life.perMeter) * east;
      expect(across - width / 2).toBeGreaterThan(0);
      // The street is 6 m wide.
      expect(across + width / 2).toBeLessThan(3);
      expect(width).toBeGreaterThan(2.7);
      const lane = `${street}/${east}`;
      const ends = [from.x, to.x].sort((a, b) => a - b) as [number, number];
      lanes.set(lane, [...(lanes.get(lane) ?? []), ends]);
    }
    for (const lane of lanes.values()) {
      lane.sort(([a], [b]) => a - b);
      // They touch at the most.
      for (const [i, [from]] of lane.entries())
        expect(from).toBeGreaterThan((lane[i - 1]?.[1] ?? -Infinity) - 0.01);
    }
  });

  it('is the same object until something of it changes, and the same on the same day again', () => {
    const { life, on } = streets();
    const today = on(DAY)!;
    expect(on(DAY)).toBe(today);
    expect(today.streets).toEqual([...new Set(sectionsIn(life).map(({ line }) => life.geo.lineIds![line]))]); // prettier-ignore
    expect(on(DAY + 30)).not.toEqual(today);
    expect(on(DAY)).toEqual(today);
    // Nobody knows what it was like in an earlier year.
    expect(on(undefined)).toBeUndefined();
    expect(on(DAY)).toEqual(today);
  });

  it('keeps the streets gray whose tile has gone, and waits for one that nobody has looked at', () => {
    const { life, tiles, on } = streets({ look: false });
    expect(on(DAY)).toEqual({ streets: [], patches: new Float64Array() });
    complete(lookAround(life));
    const { streets: known } = on(DAY)!;
    expect(known.length).toBeGreaterThan(0);
    tiles.clear();
    expect(on(DAY)).toEqual({ streets: known, patches: new Float64Array() });
  });
});
