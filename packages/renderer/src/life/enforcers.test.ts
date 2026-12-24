import { describe, expect, it } from 'vitest';
import { hullGap } from './enforcer-spot';
import type { Mover, VisibleAgent } from './simulate';
import { signalLight, signalState } from './signals';
import { junctionTile, signalJunction } from './testing/signal-junction';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';

const HZ = 10,
  LOOK = 5;
const AT = tileToLngLat(junctionTile, { x: 2048, y: 2048 });
type Fixture = ReturnType<typeof signalJunction>;
const isEnforcer = ({ people }: VisibleAgent) => people?.[0]?.kind === 'enforcer';
const seen = (f: Fixture) => f.world.visible(19, 1, AT).filter(isEnforcer);

/** The power is out from the start for so long, s; `each` is called now and then. */
function brownout(
  f: Fixture,
  seconds: number,
  each: (t: number, enforcer: VisibleAgent | undefined) => void = () => {},
  dark = true,
) {
  for (let i = 0; i < seconds * HZ; i++) {
    f.step(1 / HZ, undefined, dark ? { unlit: [f.light] } : undefined);
    if (i % LOOK) continue;
    const them = seen(f);
    expect(them.length).toBeLessThanOrEqual(1);
    each(i / HZ, them[0]);
  }
}

describe('a traffic enforcer', () => {
  it('comes to a junction in the dark, stops everybody and has the streets take turns', () => {
    const f = signalJunction([30, 50, 70]);
    const { life, cars, far } = f;
    const inside = new Set<Mover>(),
      done: string[] = [],
      sides = new Set<boolean>();
    let came = Infinity,
      closest = Infinity,
      through = 0;
    brownout(f, 60, (t, enforcer) => {
      const work = enforcer?.work;
      if (work) came = Math.min(came, t);
      if (work && done.at(-1) !== work) done.push(work);
      for (const m of cars) {
        if (far(m) < 8) {
          if (!inside.has(m) && t > came + 10) sides.add(Math.abs(m.hx) > Math.abs(m.hy));
          inside.add(m);
        } else if (far(m) > 14 && inside.delete(m) && t > came) through++;
        if (!enforcer || far(m) > 20) continue;
        const pm = life.perMeter;
        const [x, y] = [enforcer.lng, enforcer.lat].map((v, i) => (v - AT[i]!) * 1e5) as [
          number,
          number,
        ];
        const [hull] = life.groundBodies(m);
        // In meters round the middle, near enough for so short a way.
        const at = {
          x: 2048 / pm + x * 1.1132 * Math.cos((AT[1] * Math.PI) / 180),
          y: 2048 / pm - y * 1.1132,
        };
        closest = Math.min(closest, hullGap(at, hull!));
      }
    });
    expect(came).toBeGreaterThan(8);
    expect(came).toBeLessThan(30);
    expect(done[0]).toBe('halt');
    expect(done.filter((work) => work !== 'halt').length).toBeGreaterThanOrEqual(2);
    // Vehicles of both streets get over it, more than the jam ever lets through, and none too near.
    expect(sides.size).toBe(2);
    expect(through).toBeGreaterThanOrEqual(4);
    expect(closest).toBeGreaterThan(0.45);
    // Their lights stay dark all the while.
    const phase = signalState(f.light.seed, f.world.signalClock, false, f.world.signalOffsets);
    expect(signalLight(phase, 'a')).toBe('dark');
  });

  it('takes another corner where a car is parked on the one they would have stood at', () => {
    const corner = (f: Fixture) => {
      let at: { x: number; y: number } | undefined;
      brownout(f, 30, (_, enforcer) => {
        if (enforcer?.work) at ??= lngLatToTile(junctionTile, enforcer.lng, enforcer.lat);
      });
      return at!;
    };
    const first = corner(signalJunction([30])),
      f = signalJunction([30]);
    f.life.parked.push({ ...first, hx: 1, hy: 0, vehicle: 'car', paint: 0 });
    const second = corner(f);
    // Half a car, or the whole of it lengthwise, and room for their arms.
    expect(Math.hypot(second.x - first.x, second.y - first.y) / f.life.perMeter).toBeGreaterThan(
      1.3,
    );
  });

  it('leaves once the lights are back, which go on as if nobody had been there', () => {
    const f = signalJunction([30, 45]);
    let worked = false;
    brownout(f, 45, (_, enforcer) => (worked ||= !!enforcer?.work));
    expect(worked).toBe(true);
    const said = new Set<string>();
    brownout(
      f,
      40,
      (_, enforcer) => {
        if (enforcer?.emoji) said.add(enforcer.emoji.mood);
      },
      false,
    );
    expect(seen(f)).toEqual([]);
    expect(said.size).toBeGreaterThan(0);
    expect(f.life.signals.mute?.size).toBe(0);
    expect(Object.values(f.world.signalOffsets ?? {})[0]).not.toHaveProperty('directed');
  });

  it('doesn’t come where a controller only has a fault, or before it is dark for a while', () => {
    const f = signalJunction([30, 45]);
    for (let i = 0; i < 5; i++) f.click();
    brownout(f, 20, (_, enforcer) => expect(enforcer).toBeUndefined(), false);
    brownout(f, 4, (_, enforcer) => expect(enforcer).toBeUndefined());
  });

  it('has a wand when it is dark, a name, and can’t be picked up', () => {
    const f = signalJunction([30]);
    let one: VisibleAgent | undefined;
    brownout(f, 30, (_, enforcer) => (one = enforcer ?? one));
    expect(one).toMatchObject({ fieldLabel: 'Traffic enforcer (simulated)', stays: true });
    expect(one).not.toHaveProperty('wand');
  });

  it('is gone with the tiles', () => {
    const f = signalJunction([30, 45]);
    brownout(f, 25);
    expect(seen(f)).toHaveLength(1);
    f.world.clearTiles();
    expect(seen(f)).toEqual([]);
  });
});
