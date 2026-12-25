import { describe, expect, it } from 'vitest';
import { tileToLngLat } from '../raster/tile-space';
import type { LngLatBounds } from './procession';
import type { Call, Outing, OutingState } from './outings';
import type { Hole } from './potholes';
import { PASSERS, PotholeWalks, type PasserWorld } from './pothole-walks';
import type { Mover } from './simulate';
import { TILE, town } from './testing/road-repair';

const pm = town().perMeter;
/** The hole is in the right wheel's track of whoever drives east on a street that runs so. */
const hole = (id: string, x: number, over: Partial<Hole> = {}) =>
  ({
    ...{ id, x, y: 800 + 1.8 * pm, hx: 1, hy: 0, line: 0, side: 1, across: [1, 2.6] },
    ...{ depth: 0.8, level: 1, seed: x, shut: false, section: { width: 6 }, ...over },
  }) as unknown as Hole;
const ALL: LngLatBounds = [-180, -90, 180, 90];

function street(holes: readonly Hole[], doors: Call['doors'] = [{ x: 300, y: 240, way: 20 }]) {
  const life = town();
  const sent: { outing: Outing; how: OutingState }[] = [];
  const asked: Call[] = [];
  const recalled: OutingState[] = [];
  const outings: PasserWorld['outings'] = {
    callOut(_life, at) {
      const call: Call = { at };
      asked.push(call);
      return call;
    },
    send(outing) {
      const how: OutingState = { state: 'going', stop: 0, x: 0, y: 0, hx: 1, hy: 0, bag: false, out: true, pulls: 0 }; // prettier-ignore
      sent.push({ outing, how });
      return how;
    },
    recall: (how) => void recalled.push(how),
  };
  const walks = new PotholeWalks({ outings, owns: () => true });
  const run = (seconds: number, minutes: number | undefined = 600, bounds = ALL) => {
    for (let t = 0; t < seconds; t += 0.5) {
      walks.step(0.5, minutes, bounds, [[life, holes]]);
      for (const call of asked) Object.assign(call, { doors, leadsTo: () => true });
    }
  };
  return { life, walks, sent, asked, recalled, run };
}

describe('neighbors beside a pothole', () => {
  it('come to the curb by a full one, or go along the street past it', () => {
    const { sent, run } = street([hole('a', 1000), hole('b', 1200), hole('c', 1400)]);
    for (let i = 0; i < 40; i++) {
      run(10);
      for (const { how } of sent) how.state = 'over';
    }
    const waits = sent.filter(({ outing }) => outing.stops.length === 1);
    const strolls = sent.filter(({ outing }) => outing.stops.length === 2);
    expect(waits.length).toBeGreaterThan(2);
    expect(strolls.length).toBeGreaterThan(2);
    const curb = 800 / pm + 3 + PASSERS.beside;
    for (const { outing } of sent) {
      expect(outing).toMatchObject({ who: 'neighbor', idles: true });
      for (const { to } of outing.stops) expect(to.y).toBeCloseTo(curb);
    }
    // Past it: from one side of it to the other.
    for (const { outing } of strolls) {
      const [from, to] = outing.stops.map(({ to }) => to.x);
      const between = [1000, 1200, 1400].map((x) => x / pm).filter((x) => (x - from!) * (x - to!) < 0); // prettier-ignore
      expect(between.length).toBeGreaterThan(0);
    }
  });

  it('are only a few at a time, and not at the same hole again right away', () => {
    const many = Array.from({ length: 12 }, (_, i) => hole(`h${i}`, 400 + 200 * i));
    const { sent, asked, run } = street(many);
    run(120);
    expect(sent.length).toBe(PASSERS.most);
    expect(new Set(asked.map(({ at }) => at.x)).size).toBe(asked.length);
  });

  it('come above all to one that somebody is about to drive through', () => {
    const holes = [600, 1000, 1400, 3000].map((x) => hole(`h${x}`, x));
    const { life, asked, run } = street(holes);
    life.movers.splice(0, Infinity, { kind: 'vehicle', vehicle: 'garbagetruck', line: 0, dir: 1, x: 3000 - 60 * pm, y: 800, rank: 0.5 } as Mover); // prettier-ignore
    run(1);
    expect(asked[0]!.at.x).toBeCloseTo(3000 / pm);
  });

  it('do not come to a dry one, a shut one, one out of view, where nobody lives or late at night', () => {
    const from = (
      holes: Hole[],
      minutes?: number,
      bounds?: LngLatBounds,
      doors?: Call['doors'],
    ) => {
      const { sent, asked, run } = street(holes, doors);
      run(60, minutes, bounds);
      return { sent: sent.length, asked: asked.length };
    };
    const one = hole('a', 1000);
    expect(from([one]).sent).toBe(1);
    expect(from([hole('a', 1000, { level: 0.1 })])).toEqual({ sent: 0, asked: 0 });
    expect(from([hole('a', 1000, { shut: true })])).toEqual({ sent: 0, asked: 0 });
    expect(from([one], 60)).toEqual({ sent: 0, asked: 0 });
    const [lng, lat] = tileToLngLat(TILE, one);
    expect(from([one], 600, [lng + 1, lat, lng + 2, lat + 1])).toEqual({ sent: 0, asked: 0 });
    expect(from([one], 600, ALL, [])).toEqual({ sent: 0, asked: 1 });
  });

  it('go home when all of it is over', () => {
    const { walks, sent, recalled, run } = street([hole('a', 1000)]);
    run(10);
    walks.clear();
    expect(recalled).toEqual(sent.map(({ how }) => how));
  });
});
