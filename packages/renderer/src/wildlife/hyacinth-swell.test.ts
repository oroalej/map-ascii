import { expect, it } from 'vitest';
import { marksAt } from '../touch/testing';
import { CAUGHT } from './hyacinth-drift';
import { clumpArt, rocked } from './hyacinth-look';
import { rippled, SWELLS, type Moves, type Swell } from './hyacinth-swell';
import { clumpsOf, sceneOf, seen, STRAIGHT } from './hyacinth-testing';
import { Hyacinths } from './hyacinths';
import type { WildScene } from './scene';
import { heaveAt, heavesAt, turnAt, WAVES } from './wave-testing';

/**
 * Two rivers with the same clumps on them, side by side: one in waves `size` high, as it says for a
 * moment, and one without. `each` has both after every frame.
 */
function sideBySide(
  seconds: number,
  size: (clock: number) => number,
  eighths: number,
  each: (rocks: Hyacinths, calm: Hyacinths, scene: WildScene, clock: number) => void,
) {
  const scene = sceneOf(STRAIGHT);
  const [rocks, calm] = [new Hyacinths(), new Hyacinths()];
  for (let i = 0; i <= seconds * 20; i++) {
    const clock = i / 20;
    each(rocks, calm, { ...scene, clock, heaves: heavesAt(clock, size(clock), eighths) }, clock);
  }
}

it('sways with the waves of a boat, and floats on as if there had been none', () => {
  const swayed = new Map<number, number>();
  let [bobbed, bobs, after] = [0, 0, 0];
  // As high as they get without washing any off a bank.
  const size = (clock: number) => (clock > 2 && clock < 12 ? 0.42 : 0);
  sideBySide(16, size, 1, (rocks, calm, scene, clock) => {
    const { clock: _, heaves, ...rest } = scene;
    const now = seen(rocks.update({ ...rest, clock, heaves }));
    const still = seen(calm.update({ ...rest, clock }));
    expect(now.map(({ id }) => id)).toEqual(still.map(({ id }) => id));
    now.forEach(({ id, x, y }, i) => {
      const { x: east, y: south } = still[i]!;
      const off = Math.hypot(x - east, y - south);
      swayed.set(id, Math.max(swayed.get(id) ?? 0, off));
      expect(off).toBeLessThan(WAVES.far * 0.42 + 0.01);
      if (size(clock)) return;
      expect(off).toBeLessThan(1e-6);
      after++;
    });
    // What it drifts by never has the waves in it.
    const places = [rocks, calm].map((them) => clumpsOf(them).map(({ x, y, vx }) => [x, y, vx]));
    expect(places[0]).toEqual(places[1]);
    [bobbed, bobs] = [rocks, calm].map((them) =>
      clumpsOf(them).reduce((sum, clump) => sum + clump.bobs, 0),
    ) as [number, number];
  });
  expect(after).toBeGreaterThan(100);
  expect(swayed.size).toBeGreaterThan(2);
  for (const off of swayed.values()) expect(off).toBeGreaterThan(0.15);
  // Its leaves are shaken by them.
  expect(bobbed).toBeGreaterThan(1.2 * bobs);
});

it('looks and floats the same where there are no waves, or nobody knows of any', () => {
  const drawn = (them: Hyacinths, scene: WildScene) => {
    const { touches = [], fastest } = them.update(scene);
    expect(fastest).toBeUndefined();
    return marksAt(touches, 0);
  };
  sideBySide(
    3,
    () => 0,
    0,
    (rocks, calm, scene) => {
      const { heaves: _, ...without } = scene;
      expect(drawn(rocks, scene)).toEqual(drawn(calm, without));
    },
  );
});

it('is not thrown ashore, however high they go', () => {
  let [most, near] = [0, 0];
  sideBySide(
    12,
    () => 1,
    2,
    (rocks, _, scene) => {
      const { fastest } = rocks.update(scene);
      expect(fastest).toBe(SWELLS.pace);
      for (const { x, y, size, sways } of clumpsOf(rocks)) {
        expect(STRAIGHT.land(x + sways.x, y + sways.y)).toBe('water_river');
        most = Math.max(most, Math.abs(sways.y));
        near = Math.max(near, Math.abs(y + sways.y) + 0.3 * size);
      }
    },
  );
  expect(most).toBeGreaterThan(0.9 * WAVES.far);
  // Most of each stays on the water.
  expect(near).toBeLessThan(15.6);
});

it('is washed off a bank by high waves, now and then, and never by low ones', () => {
  const loose = (size: number) => {
    let [caught, freed] = [0, 0];
    sideBySide(
      20,
      () => size,
      1,
      (rocks, _, scene, clock) => {
        const before = clumpsOf(rocks).filter((clump) => clump.caught);
        rocks.update(scene);
        for (const clump of clumpsOf(rocks))
          if (!clock && clump.size > 2) {
            // All of them lie at a bank, for good.
            clump.caught = true;
            clump.until = Infinity;
            clump.vx = clump.vy = 0;
            caught++;
          }
        freed += before.filter((clump) => !clump.caught).length;
      },
    );
    return freed / caught;
  };
  expect(loose(CAUGHT.waves[0] - 0.05)).toBe(0);
  expect(loose(0.8)).toBeGreaterThan(0.2);
  expect(loose(0.8)).toBeLessThan(1);
});

/** What a clump `size` m long knows of waves that have gone by for so long. */
const watched = (eighths: number, seconds: number, size: number, wide: number, high = 0.6) => {
  let swell: Swell | undefined;
  const middle = { x: 3, y: -2 };
  for (let i = 0; i <= seconds * 20; i++) {
    const moves: Moves = (x, y) => heaveAt(x, y, i / 20, high, eighths);
    swell = rippled(swell, size, middle, middle, [wide, 1.65 * wide], moves, i / 20);
  }
  return swell;
};

it('has a crest run through it the way the waves go, where the water has it', () => {
  for (let eighths = 0; eighths < 8; eighths++)
    for (const seconds of [1, 1.7, 3.2, 4.1]) {
      const { way, crests, full } = watched(eighths, seconds, 7, 0.3)!;
      expect(way).toBe(eighths);
      expect(full).toBe(true);
      expect(crests.length).toBeGreaterThan(9);
      expect(crests).toContain('^');
      expect(crests).toContain('v');
      [...crests].forEach((here, i) => {
        const off = ((i + 0.5) / crests.length - 0.5) * 7;
        const turn = (way * Math.PI) / 4;
        const [east, south] = [3 + Math.cos(turn) * off, -2 + Math.sin(turn) * off];
        // What was seen last may be a moment old by now.
        const high = Math.cos(2 * Math.PI * turnAt(east, south, seconds, eighths));
        if (here === '^') expect(high).toBeGreaterThan(-0.1);
        if (here === 'v') expect(high).toBeLessThan(0.1);
      });
    }
});

it('knows nothing of waves too low to show, and forgets them once they are', () => {
  expect(watched(0, 2, 5, 0.3, SWELLS.shows / 2)).toBeUndefined();
  expect(watched(0, 2, 5, 0.3, 0.2)!.full).toBe(false);
  const known = watched(0, 2, 5, 0.3);
  const at = { x: 0, y: 0 };
  expect(rippled(known, 5, at, at, [0.3, 0.5], () => undefined, 3)).toBeUndefined();
});

it('has its leaves in the light on a crest and dark in a trough, in the same outline', () => {
  const [cols, look] = [20, { kind: 2, shape: 2, turn: 5, step: 0 } as const];
  const art = clumpArt({ ...look, cols });
  const swell = { way: 0, crests: '^^^^vvvv--', full: true } as Swell;
  const waves = rocked(art, cols, swell);
  const partOf = (col: number) =>
    swell.crests[Math.min(9, Math.max(0, Math.floor(((col - 1) / cols) * 10)))]!;
  let leans = 0;
  waves.forEach(([glyphs, roles], row) =>
    [...roles].forEach((role, col) => {
      const [glyph, was] = [art[row]![0][col]!, art[row]![1][col]!];
      if (was === ' ' || was === 'a' || partOf(col) === '-') {
        expect(glyphs[col]! + role).toBe(glyph + was);
        return;
      }
      expect(role).toBe(partOf(col) === '^' ? 'l' : 'd');
      if (glyphs[col] === ')' && glyph !== ')') leans++;
    }),
  );
  // At the front of it they lean the way it goes.
  expect(leans).toBeGreaterThan(4);
  // A low one only takes them a tone that way.
  const low = rocked(art, cols, { ...swell, crests: 'v', full: false });
  low.forEach(([, roles], row) =>
    [...roles].forEach((role, col) => {
      const was = art[row]![1][col]!;
      expect(role).toBe(({ l: 'p', p: 'd' } as Record<string, string>)[was] ?? was);
    }),
  );
});
