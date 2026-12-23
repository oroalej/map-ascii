import { describe, expect, it } from 'vitest';
import { CAT, DOG } from './config';
import { petRest, stepCat, stepDog } from './pet-motion';
import { random } from './random';
import type { Mover } from './simulate';
import { petPointer } from './testing/pet-pointer';

const dt = 0.05;
const pet = (kind: 'dog' | 'cat') =>
  ({ kind, speed: 0.8, pause: 0, rank: 0.3, v: 0, hx: 1, hy: 0 }) as Mover;

describe('dogs', () => {
  it('ease between walk, trot and stops, and sniff in clusters', () => {
    const m = pet('dog'),
      rng = random(5);
    let v = 0,
      since = 0,
      walk = 0,
      turns = 0,
      settled = 0;
    let trotted = false;
    const gaps: number[] = [];
    for (let i = 0; i < 3600 / dt; i++) {
      const speed = stepDog(m, dt, true, rng, 1);
      if (speed === 'turn') turns++;
      const now = typeof speed === 'number' ? speed : 0;
      expect(now - v).toBeLessThanOrEqual(DOG.ease.up * dt + 1e-9);
      // Slow already whenever it stops of its own accord.
      if (speed === undefined && v > 0) {
        expect(v).toBeLessThan(DOG.trot.speed / 2);
        gaps.push(since);
        since = 0;
      }
      if (now > 0) {
        since += dt;
        walk++;
      }
      if (now > 2.5) trotted = true;
      if (trotted && Math.abs(now - m.speed) < 1e-9) {
        settled++;
        trotted = false;
      }
      v = now;
    }
    const close = gaps.filter((g) => g <= DOG.sniff.apart[1] + 0.1).length / gaps.length;
    expect(gaps.length).toBeGreaterThan(50);
    expect(close).toBeGreaterThan(0.35);
    expect(close).toBeLessThan(0.75);
    expect(settled).toBeGreaterThan(5);
    expect(walk * dt).toBeGreaterThan(600);
    // Less than once in a minute of walking.
    expect(turns).toBeGreaterThan(0);
    expect(turns / ((walk * dt) / 60)).toBeLessThan(1);
  });

  it('turn back on the spot, through every heading between', () => {
    const f = petPointer('dog');
    // No sniff, then a turn, then nothing more.
    const rolls = [1, 0];
    f.stream.dogRng = () => rolls.shift() ?? 1;
    const { x, y } = f.pet;
    f.step(undefined, undefined, dt);
    expect(f.pet.hx).toBe(-1);
    const headings: number[] = [];
    while (f.pet.turning) {
      headings.push(f.life.pose(f.pet).hx);
      expect([f.pet.x, f.pet.y]).toEqual([x, y]);
      f.step(undefined, undefined, dt);
    }
    expect(headings.some((h) => Math.abs(h) < 0.6)).toBe(true);
    for (let i = 1; i < headings.length; i++) expect(headings[i]).toBeLessThan(headings[i - 1]!);
    for (let i = 0; i < 20; i++) f.step(undefined, undefined, dt);
    expect(f.pet.x).toBeLessThan(x);
  });
});

describe('cats', () => {
  it('rest long, hold still before setting off, then ease into a short walk', () => {
    const m = pet('cat'),
      rng = random(3);
    m.pause = 1;
    let still = 0,
      walked = 0,
      rested = 0,
      v = 0;
    const freezes: number[] = [],
      walks: number[] = [];
    for (let i = 0; i < 7200 / dt; i++) {
      const speed = stepCat(m, dt, true, rng, 1);
      if (speed === undefined) {
        if (walked) walks.push(walked);
        walked = 0;
        if (m.pause > 0) {
          rested += dt;
          still = 0;
        } else still += dt;
      } else {
        if (!walked) {
          freezes.push(still);
          expect(speed).toBeLessThanOrEqual(CAT.ease * dt + 1e-9);
        }
        still = 0;
        walked += dt;
        expect(speed - v).toBeLessThanOrEqual(CAT.ease * dt + 1e-9);
      }
      v = speed ?? 0;
    }
    expect(Math.min(...freezes)).toBeGreaterThanOrEqual(CAT.freeze[0] - dt);
    expect(Math.max(...freezes)).toBeLessThanOrEqual(CAT.freeze[1] + 2 * dt);
    expect(walks.reduce((a, b) => a + b, 0) / walks.length).toBeLessThan(12);
    expect(rested / 7200).toBeGreaterThan(0.7);
  });
});

it('a dog after the cursor turns round as it goes, never left facing backwards', () => {
  const { pet, at, step, life } = petPointer('dog');
  step(at(8), 0);
  for (let i = 0; i < 5; i++) step(at(8), i * 0.1);
  expect(pet.pointerDog).toBeDefined();
  // Its way is blocked, so it turns back: what the recovery does.
  const turns = life as unknown as { beginTurn(m: object): void; turnBack(m: object): void };
  turns.beginTurn(pet);
  turns.turnBack(pet);
  expect(pet.turning).toBeUndefined();
  for (let i = 0; i < 40; i++) step(at(-20), 1 + i * 0.1);
  const pose = life.pose(pet);
  expect(pose.hx * pet.hx + pose.hy * pet.hy).toBeGreaterThan(0.95);
});

it('says how a dog or cat that keeps still holds itself', () => {
  const at = (kind: Mover['kind'], more: Partial<Mover> = {}, settled = false) =>
    petRest({ kind, ...more } as Mover, settled);
  expect(at('cat')).toBe('sit');
  expect(at('cat', { grooming: true }, true)).toBe('groom');
  expect(at('cat', {}, true)).toBe('lie');
  expect(at('dog')).toBe('sniff');
  expect(at('dog', { lying: true }, true)).toBe('lie');
  expect(at('dog', { pointerDog: 'sit' })).toBe('sit');
});
