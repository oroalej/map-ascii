import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { ASCII, characterMeters } from '../characters';
import { Power, type LampFixture } from '../power';
import { LampState } from '../life/lights';
import type { FallenWire, Outage } from '../power/outage';
import type { LiveTouch, Pen } from '../touch/touches';
import type { SightScene } from './sights';
import { ARCS, bang, burstOf, Sparks } from './sparks';
import { Wire } from './wire';

const POLE = [123, 13] as const;
const { from, to } = localMetricProjection(POLE);
/** The street goes on to the east, 4 m to the south of the pole. */
const wire: FallenWire = {
  toward: [1, 0],
  way: Array.from({ length: 12 }, (_, i) => [i, 4] as const),
  length: 11,
  street: 4,
};
const outageOf = (id = 3) =>
  ({ id, since: 250, fault: { at: POLE, since: 0, wire } }) as unknown as Outage & {
    fault: NonNullable<Outage['fault']>;
  };
type Shown = { glyph: string; col: number; row: number; color: number; glows: boolean };
/** Every character the line gives off at a moment, as wide and tall as they are at a zoom. */
function seen(
  sights: readonly { step: (scene: SightScene) => readonly LiveTouch[] }[],
  outage: Outage,
  now: number,
  zoom: number,
  night = 1,
): Shown[] {
  const camera = { lng: POLE[0], lat: POLE[1], zoom };
  const wide = characterMeters(camera);
  const tall = wide * ASCII.tall;
  const scene = {
    ...{ now, time: now / 1000, camera, outage, night },
    bounds: [122.99, 12.99, 123.01, 13.01],
    wind: { dir: [0.8, 0.6], strength: 1.8 + 0.4 * Math.sin(now / 700) },
  } as unknown as SightScene;
  const out: Shown[] = [];
  for (const { at, age, draw } of sights.flatMap((sight) => sight.step(scene))) {
    const [east, north] = to(at);
    draw!({
      ...{ age, wide, tall, night },
      mark: (glyph: string, across: number, down: number, color: number, glows = false) =>
        out.push({
          ...{ glyph, color, glows },
          col: Math.round(east / wide + across),
          row: Math.round(down - north / tall),
        }),
    } as unknown as Pen);
  }
  return out;
}
/** A line that comes down, and its bursts for so long, one after another as storm/cuts.ts has them. */
function play(
  seconds: number,
  step: number,
  frame: (outage: Outage, now: number, lights: ReturnType<Power['lit']>) => void,
  id: number,
) {
  const power = new Power();
  const lamp = { base: POLE, roadCenter: from([0, -4]), state: LampState.working } as LampFixture;
  power.cut(lamp, [], 0, false, { at: POLE, wire });
  const outage = Object.assign(power.outage!, { id });
  let next: number = ARCS.first[0];
  for (let now = 0; now < seconds * 1000; now += step) {
    if (now >= next) ({ burst: outage.fault!.burst, next } = burstOf(outage.fault!, id, now));
    power.tick(now, false);
    frame(outage, now, power.lit([]));
  }
}
const bursts = (count: number, id = 3) => {
  const outage = outageOf(id);
  let now: number = ARCS.first[0];
  return Array.from({ length: count }, () => {
    const all = burstOf(outage.fault, id, now);
    outage.fault.burst = all.burst;
    now = all.next;
    return all;
  });
};

describe('when it bursts', () => {
  it('does again and again, a second or two apart, and each time in another way', () => {
    const all = bursts(400);
    const apart = all.slice(1).map(({ burst }, i) => burst.since - all[i]!.burst.since);
    expect(Math.min(...apart)).toBeGreaterThan(1100);
    expect(Math.max(...apart)).toBeLessThan(4100);
    const mean = apart.reduce((sum, ms) => sum + ms, 0) / apart.length;
    expect(mean).toBeGreaterThan(1300);
    expect(mean).toBeLessThan(2400);
    const share = (kind: string) => all.filter(({ burst }) => burst.kind === kind).length / 400;
    expect(share('strike')).toBeGreaterThan(0.35);
    for (const kind of ['run', 'shower']) expect(share(kind), kind).toBeGreaterThan(0.08);
    // At the pole and at the wire's end, and some at both.
    const pole = all.filter(({ burst }) => burst.at.includes(POLE)).length / 400;
    expect(pole).toBeGreaterThan(0.35);
    expect(pole).toBeLessThan(0.75);
    expect(all.some(({ burst }) => burst.at.length === 2)).toBe(true);
    // No two are as large, nor on for as long; and the larger, the louder.
    const strikes = all.filter(({ burst }) => burst.kind === 'strike' && burst.lit.length === 4);
    for (const by of [
      ({ burst }: (typeof all)[0]) => burst.size,
      ({ burst }: (typeof all)[0]) => burst.lit[1]!,
    ]) {
      const each = strikes.map(by);
      expect(Math.max(...each) / Math.min(...each)).toBeGreaterThan(1.3);
    }
    const [small, big] = [Math.min, Math.max].map((most) => strikes.find(({ burst }) => burst.size === most(...strikes.map(({ burst }) => burst.size)))!); // prettier-ignore
    expect(big!.loud).toBeGreaterThan(small!.loud);
    const loud = all.map(({ loud }) => loud);
    expect(Math.min(...loud)).toBeLessThan(0.3);
    expect(Math.max(...loud)).toBeGreaterThan(0.9);
    expect(bursts(9, 4)).not.toEqual(bursts(9, 5));
  });

  it('is long enough over for lightning that nobody foresaw, and leaves room for some', () => {
    const all = bursts(400);
    // Whatever lights up later than the first second before that would be the third in a second.
    for (const { burst, calm, next } of all) {
      expect(calm - 1000).toBeGreaterThanOrEqual(burst.since + burst.lit.at(-1)!);
      expect(next).toBeGreaterThan(calm);
    }
    const room = all.reduce((sum, { calm, next }) => sum + next - calm, 0) / all.length;
    expect(room).toBeGreaterThan(300);
  });

  it('is at the pole alone where no wire lies', () => {
    const fault = { at: POLE, since: 0 };
    for (let id = 1; id < 60; id++) {
      const { burst } = burstOf(fault, id, 5000);
      expect(burst.at).toEqual([POLE]);
      expect(['strike', 'shower']).toContain(burst.kind);
    }
  });

  it('has the wire jerk to one side and the other, never far, and stay there', () => {
    let [last, jerks] = [0, 0];
    for (const { burst } of bursts(200)) {
      if (burst.sway !== last) {
        expect(Math.sign(burst.sway)).toBe(last > 0 ? -1 : 1);
        expect([burst.kind, Math.abs(burst.sway) < 2]).toEqual(['strike', true]);
        jerks++;
      }
      last = burst.sway;
    }
    expect(jerks).toBeGreaterThan(15);
  });
});

/** From the first burst of a kind on, `ms` after it began. */
function during(kind: string, ms: number, more: object = {}, id = 3) {
  const outage = outageOf(id);
  Object.assign(outage.fault, more);
  let now: number = ARCS.first[0];
  for (;;) {
    const { burst, next } = burstOf(outage.fault, id, now);
    outage.fault.burst = burst;
    if (burst.kind === kind) break;
    now = next;
  }
  const at = outage.fault.burst.since + ms;
  return { outage, at, see: (zoom: number, night = 1) => seen([new Sparks()], outage, at, zoom, night) }; // prettier-ignore
}
/** How many characters all of that goes across. */
const across = (all: Shown[]) =>
  Math.max(...all.map(({ col }) => col)) - Math.min(...all.map(({ col }) => col)) + 1;
/** And how far, m, whichever way it leaps. */
const extent = (all: Shown[], wide: number) =>
  Math.max(
    across(all) * wide,
    across(all.map((it) => ({ ...it, col: it.row }))) * wide * ASCII.tall,
  );
/** What shines of it: its smoke has no light of its own. */
const shining = (all: Shown[]) => all.filter(({ glows }) => glows);

describe('how large it is', () => {
  it.each([17.8, 18.4, 19.2, 20.2, 21])('is plain to see at z%s, whatever it does', (zoom) => {
    const wide = characterMeters({ lng: POLE[0], lat: POLE[1], zoom });
    for (const id of [3, 4, 5, 8]) {
      const strike = during('strike', 50, { wire: undefined }, id).see(zoom);
      expect(shining(strike).length).toBeGreaterThanOrEqual(12);
      expect(extent(shining(strike), wide)).toBeGreaterThan(Math.max(2.2, 6 * wide));
      // It leaves the houses and the other side of the street alone.
      expect(extent(shining(strike), wide)).toBeLessThan(Math.max(8, 15 * wide));
      const shower = during('shower', 500, {}, id).see(zoom);
      expect(across(shining(shower))).toBeGreaterThanOrEqual(9);
    }
  });

  it('is a small star that flashes from farther off, and nothing from high up', () => {
    for (const zoom of [15.5, 16.5, 17.7]) {
      const strike = across(during('strike', 50).see(zoom));
      expect(strike).toBeGreaterThanOrEqual(3);
      expect(strike).toBeLessThan(8);
      const { burst } = during('strike', 0).outage.fault;
      const rests = during('strike', burst!.lit.at(-1)! + 1000).see(zoom);
      expect(rests.map(({ glyph }) => glyph).join('')).toBe('*');
    }
    expect(during('strike', 50).see(15.4)).toEqual([]);
  });

  it('is all plain ASCII, blue-white and yellow, with gray smoke that drifts downwind', () => {
    for (const kind of ['strike', 'run', 'shower'])
      for (const ms of [0, 150, 500, 700, 900]) {
        const all = during(kind, ms).see(19.2);
        for (const { glyph } of all) expect(glyph).toMatch(/^[!-~]$/);
        const smoke = all.filter(({ glows }) => !glows);
        expect(smoke.length).toBeGreaterThan(4);
        for (const { col, row } of smoke) expect(0.8 * col + 0.6 * row).toBeGreaterThan(0);
      }
  });

  it('crackles on at the pole for a moment, less and less, until only its middle glows', () => {
    const alone = { wire: undefined };
    const ends = during('strike', 0, alone).outage.fault.burst!.lit.at(-1)!;
    const left = [150, 400, 700, 1000].map((ms) =>
      shining(during('strike', ends + ms, alone).see(19.2)),
    );
    for (const { col, row } of left.flat())
      expect(Math.abs(col) + Math.abs(row)).toBeLessThanOrEqual(2);
    const counts = left.map((all) => all.length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[0]).toBeGreaterThan(2);
    expect(counts[3]).toBe(1);
  });
});

describe('how it moves', () => {
  const shape = (ms: number) =>
    shining(during('strike', ms, { wire: undefined }, 5).see(19.2)).map(({ glyph, col, row }) => `${glyph}${col} ${row}`).sort().join(); // prettier-ignore

  it('leaps anew every moment, as nothing that blinks does', () => {
    const { lit } = during('strike', 0, { wire: undefined }, 5).outage.fault.burst!;
    const shapes = new Set<string>();
    for (let ms = 0; ms < lit[1]!; ms += 10) shapes.add(shape(ms));
    expect(shapes.size).toBeGreaterThanOrEqual(lit[1]! / 90);
  });

  it('has smoke that winds and goes on downwind, a bit with every frame', () => {
    const outage = outageOf(4);
    const sight = new Sparks();
    let last: string | undefined;
    let changes = 0;
    for (let now = 9000; now < 11_000; now += 33) {
      const cells = seen([sight], outage, now, 19.2).filter(({ glows }) => !glows);
      const places = new Set(cells.map(({ col, row }) => `${col} ${row}`));
      const own = [...places].join();
      if (last !== undefined && own !== last) changes++;
      // Never all of it at once.
      const kept = last?.split(',').filter((place) => places.has(place)).length ?? places.size;
      expect(kept / places.size).toBeGreaterThan(0.6);
      last = own;
    }
    expect(changes).toBeGreaterThan(20);
  });
});

describe('when it ends', () => {
  it.each([
    ['the crew is at it', { tended: true }, undefined],
    ['the light is back', {}, 100],
  ])('is at once when %s, and its smoke soon after', (_name, more, back) => {
    const { outage, at } = during('strike', 100, more);
    outage.back = back;
    const sight = new Sparks();
    const see = (ms: number, zoom = 19.2) => seen([sight], outage, at + ms, zoom);
    expect(shining(see(0))).toEqual([]);
    const left = [0, 1000, 2000].map((ms) => see(ms).length);
    expect(left[0]).toBeGreaterThan(left[1]!);
    expect(left[1]).toBeGreaterThan(left[2]!);
    expect([see(2500), see(60_000), see(2500, 17)]).toEqual([[], [], []]);
  });
});

describe('what it is called', () => {
  it('is a broken power line, at the pole and along its wire', () => {
    const { outage, at } = during('shower', 100);
    const sight = new Sparks();
    const label = (east: number, north: number, wide = 0.9) =>
      sight.labelAt(from([east, north]), wide);
    expect(label(0, 0)).toBeUndefined();
    seen([sight], outage, at, 19.2);
    const name = 'Broken power line (simulated)';
    expect([label(0.5, 0.5), label(9, -3), label(12, 6)]).toEqual([name, name, undefined]);
    // From farther off there is only the star.
    seen([sight], outage, at, 17);
    expect([label(4, 0, 3.5), label(9, -3, 3.5)]).toEqual([name, undefined]);
    outage.back = at;
    seen([sight], outage, at, 19.2);
    expect(label(0, 0)).toBeUndefined();
  });
});

/** How bright a color is to the eye, 0-1. */
const luminance = (color: number) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
    const part = ((color >> (16 - 8 * i)) & 255) / 255;
    return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  }, 0);

describe('how safe it is', () => {
  // From a star to the closest zoom.
  it.each([15.6, 17, 17.8, 18.4, 19.2, 20.2, 21])(
    'lights up no place more than twice a second at z%s, with its light on the ground',
    (zoom) => {
      const wide = characterMeters({ lng: POLE[0], lat: POLE[1], zoom });
      // Each lies in another way, and bursts in its own.
      for (const [night, ids] of [
        [0, [3, 77]],
        [1, [8, 37]],
      ] as const)
        for (const id of ids) {
          const falls = bang(POLE, id, wire);
          const down = {
            step: ({ now }: SightScene) =>
              now < 1000 * falls.seconds ? [{ ...falls, id: 0, age: now / 1000 }] : [],
          };
          const sights = [new Wire(), down, new Sparks()];
          type Place = { up: boolean; edge: number; ups: number[] };
          const places = new Map<string, Place>();
          play(
            15,
            20,
            (outage, now, lights) => {
              const lit = night ? lights.map(({ lng, lat, east }) => ({ at: to([lng, lat]), reach: localMetricProjection([lng, lat]).to(east)[0] })) : []; // prettier-ignore
              const marks = new Map<string, number>();
              // What has no light of its own is as dark as the night.
              for (const { glyph, col, row, color, glows } of seen(sights, outage, now, zoom, night))
                marks.set(`${col} ${row}`, glyph === ' ' ? 0 : luminance(color) * (night && !glows ? 0.2 : 1)); // prettier-ignore
              for (const at of marks.keys())
                if (!places.has(at)) places.set(at, { up: false, edge: 0, ups: [] });
              for (const [at, place] of places) {
                const [col, row] = at.split(' ').map(Number) as [number, number];
                const ground = lit.map(({ at: [east, north], reach }) => {
                  const far = Math.hypot(col * wide - east, row * wide * ASCII.tall + north);
                  return 0.5 * Math.max(0, 1 - far / reach) ** 1.5;
                });
                const bright = marks.get(at) ?? Math.max(0.02, ...ground);
                // As WCAG has it: up by a tenth of all there is, and down again before the next.
                if (place.up) {
                  place.edge = Math.max(place.edge, bright);
                  if (bright < place.edge - 0.1) Object.assign(place, { up: false, edge: bright });
                } else {
                  place.edge = Math.min(place.edge, bright);
                  if (bright <= place.edge + 0.1) continue;
                  Object.assign(place, { up: true, edge: bright });
                  place.ups.push(now);
                }
              }
            },
            id,
          );
          expect(places.size).toBeGreaterThan(8);
          for (const [at, { ups }] of places)
            for (let i = 2; i < ups.length; i++)
              expect(ups[i]! - ups[i - 2]!, `${at} at ${ups[i]!} ms`).toBeGreaterThan(1000);
        }
    },
  );
});
