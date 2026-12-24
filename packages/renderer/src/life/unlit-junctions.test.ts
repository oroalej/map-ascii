import { describe, expect, it, vi } from 'vitest';
import { bodiesOverlap } from './occupancy';
import type { Mover } from './simulate';
import { signalState, type SignalPhase } from './signals';
import { Enforcers } from './enforcers';
import { signalJunction } from './testing/signal-junction';

const HZ = 10;
type How = 'lit' | 'dark' | 'resting';

/** What goes on at a busy junction for a while, with nobody to direct it. */
function watch(how: How, seconds: number) {
  const nobody = vi.spyOn(Enforcers.prototype, 'step').mockImplementation(() => {});
  const f = signalJunction([20, 32, 46, 60, 75]);
  const { world, life, cars, far } = f;
  if (how === 'resting') world.setSignalRest({ from: 0, to: 5 });
  const inside = new Set<Mover>(),
    ungranted = new Set<Mover>(),
    met = new Set<string>(),
    moods: string[] = [];
  let through = 0,
    waits = 0,
    fastest = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    f.step(1 / HZ, undefined, how === 'dark' ? { unlit: [f.light] } : undefined, 60);
    if (i % 3) continue;
    const near = cars.filter((m) => far(m) < 22).map((m) => ({ m, bodies: life.groundBodies(m) }));
    near.forEach(({ m, bodies }, at) => {
      for (const other of near.slice(at + 1))
        if (bodies.some((a) => other.bodies.some((b) => bodiesOverlap(a, b, -0.05))))
          met.add(`${m.vehicle} ${other.m.vehicle} ${i / HZ}`);
      for (const hold of life.junctionTable.holds(m))
        if (hold.inside && !hold.authorizedOutside) ungranted.add(m);
      const v = (m.v ?? 0) / life.perMeter;
      const line = life.signals.approach(m, f.light.seed, false);
      if (line && v < 0.3) waits++;
      if (i > 15 * HZ && far(m) < 5) fastest = Math.max(fastest, v);
      if (far(m) < 8) inside.add(m);
      else if (far(m) > 14 && inside.delete(m)) through++;
      const mood = world.emojiMemory.cue(m)?.mood;
      if (mood && !moods.includes(mood)) moods.push(mood);
    });
  }
  nobody.mockRestore();
  const phase: SignalPhase = signalState(
    f.light.seed,
    world.signalClock,
    false,
    world.signalOffsets,
  );
  return { met, ungranted, through, waits: (3 * waits) / seconds / HZ, fastest, moods, phase };
}

describe('a junction whose lights tell nobody who goes', () => {
  /** So many get over it with its lights in the time that the other tests watch it for. */
  const LIT = 7;
  it('has its lights keep it going', () => {
    expect(watch('lit', 45).through).toBeGreaterThanOrEqual(LIT);
  });
  it('jams without power: few get through, slowly, and the others wait', () => {
    const { met, ungranted, through, waits, fastest, phase } = watch('dark', 45);
    expect(met).toEqual(new Set());
    expect(ungranted).toEqual(new Set());
    expect(phase).toMatchObject({ a: 'blink', left: Infinity });
    // Somebody does get over it all the time.
    expect(through).toBeGreaterThanOrEqual(2);
    expect(through).toBeLessThanOrEqual(0.7 * LIT);
    expect(waits).toBeGreaterThan(5);
    expect(fastest).toBeLessThan(6.5);
  });
  it('goes on by turns where they only blink, late at night, and nobody minds', () => {
    const { met, ungranted, through, phase, moods } = watch('resting', 40);
    expect(met).toEqual(new Set());
    expect(ungranted).toEqual(new Set());
    expect(phase).toMatchObject({ a: 'blink', b: 'blink' });
    expect(phase.left).toBeLessThanOrEqual(1);
    expect(through).toBeGreaterThanOrEqual(6);
    expect(moods).not.toContain('honk');
    expect(moods).not.toContain('confused');
    // Somebody waves another on.
    expect(moods).toContain('wave');
  });
});
