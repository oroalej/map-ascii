import type { PlaceKind } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { GATHERER_MOTION, MINGLE } from './config';
import { playPoint } from './gatherer-motion';
import { LifeBuilder } from './geometry';
import { TileLife, type Gatherer } from './simulate';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const at = (kind: PlaceKind, radiusM: number, building = false, seed = 7) => {
  const b = new LifeBuilder();
  b.place({ x: 2048, y: 2048 }, kind, radiusM * pm, building);
  return new TileLife(tile, b.finish(), seed);
};
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) / pm;
const turned = (a: Gatherer, hx: number, hy: number) =>
  Math.acos(Math.max(-1, Math.min(1, a.hx * hx + a.hy * hy)));
const run = (life: TileLife, seconds: number, each?: () => void, dt = 0.05) => {
  for (let i = 0; i < seconds / dt; i++) {
    life.step(dt);
    each?.();
  }
};

describe('people at places', () => {
  it.each(['school', 'pitch', 'farm'] as const)(
    'ease their pace and turn gradually at a %s',
    (kind) => {
      const life = at(kind, 40);
      const { turn, ease } = GATHERER_MOTION[life.gatherers[0]!.behavior];
      const most = Math.max(turn, MINGLE.turn) * 0.05 + 1e-6;
      let last = life.gatherers.map((g) => ({ ...g, pace: g.pace ?? 0 }));
      let curved = 0;
      run(life, 60, () => {
        life.gatherers.forEach((g, i) => {
          const was = last[i]!;
          // Talks and catches (life/moments.ts) face people themselves.
          if (life.momentHost.moments.busy(g)) return;
          const by = turned(g, was.hx, was.hy);
          expect(by).toBeLessThanOrEqual(most);
          expect((g.pace ?? 0) - was.pace).toBeLessThanOrEqual(ease * pm * 0.05 + 1e-9);
          expect(apart(g, was)).toBeLessThanOrEqual(Math.max(0.081, (g.speed / pm) * 0.0501));
          if (by > 0.01 && apart(g, was) > 0.005) curved++;
        });
        last = life.gatherers.map((g) => ({ ...g, pace: g.pace ?? 0 }));
      });
      expect(curved).toBeGreaterThan(0);
    },
  );

  it('stand in loose circles of two to four, facing each other, while others stroll', () => {
    const life = at('school', 40);
    let together = 0,
      alone = 0,
      walking = 0,
      facing = 0;
    run(
      life,
      240,
      () => {
        const circles = new Map<object, Gatherer[]>();
        for (const g of life.gatherers) {
          if (g.pause <= 0) walking++;
          else if (g.circle) circles.set(g.circle, [...(circles.get(g.circle) ?? []), g]);
          else alone++;
        }
        for (const members of circles.values()) {
          expect(members.length).toBeLessThanOrEqual(4);
          if (members.length < 2) continue;
          together += members.length;
          for (const g of members) {
            const c = g.circle!;
            const d = Math.hypot(c.x - g.x, c.y - g.y);
            if (turned(g, (c.x - g.x) / d, (c.y - g.y) / d) < MINGLE.aside + 0.3) facing++;
            for (const o of members) {
              if (o === g) continue;
              expect(apart(g, o)).toBeGreaterThan(1);
              expect(apart(g, o)).toBeLessThan(3);
            }
          }
        }
      },
      0.1,
    );
    const all = together + alone + walking;
    expect(together / all).toBeGreaterThan(0.25);
    expect(together / all).toBeLessThan(0.85);
    expect(walking / all).toBeGreaterThan(0.05);
    expect(facing / together).toBeGreaterThan(0.9);
  });

  it('keep someone out whenever the person they joined is shown', () => {
    const life = at('worship', 40);
    run(life, 60);
    for (const g of life.gatherers)
      if (g.circle && g.slot)
        expect(
          life.gatherers.some((o) => o !== g && o.circle === g.circle && o.rank < g.rank),
        ).toBe(true);
  });

  it('shift their gaze now and then while standing', () => {
    const life = at('worship', 30);
    const g = life.gatherers.find((o) => !o.circle)!;
    life.gatherers.splice(0, life.gatherers.length, g);
    g.pause = 1000;
    const { x, y } = g;
    let shifts = 0,
      moving = false;
    let last = { hx: g.hx, hy: g.hy };
    run(life, 120, () => {
      const now = turned(g, last.hx, last.hy) > 1e-6;
      if (now && !moving) shifts++;
      moving = now;
      last = { hx: g.hx, hy: g.hy };
    });
    expect(shifts).toBeGreaterThan(2);
    expect(shifts).toBeLessThan(40);
    expect([g.x, g.y]).toEqual([x, y]);
  });

  it('go round what they stand about instead of through it', () => {
    const life = at('monument', 3);
    const g = life.gatherers[0]!;
    life.gatherers.splice(0, life.gatherers.length, g);
    const r = g.inner + 0.5 * pm;
    Object.assign(g, { x: 2048 - r, y: 2048, tx: 2048 + r, ty: 2048.5, pause: 0 });
    let steps = 0;
    while (g.pause <= 0 && ++steps < 2000) {
      life.step(0.05);
      expect(Math.hypot(g.x - g.cx, g.y - g.cy)).toBeGreaterThanOrEqual(g.inner - 1e-6);
    }
    expect(g.x).toBeGreaterThan(2048);
  });

  it('play round a shared moving point, near and far, in bursts and jogs', () => {
    const life = at('pitch', 40);
    const time = () => (life as unknown as { time: number }).time;
    const from = new Map(life.gatherers.map((g) => [g, [] as number[]]));
    const paces: number[] = [];
    let facing = 0,
      standing = 0;
    const seen = new Set<string>();
    run(
      life,
      180,
      () => {
        const play = playPoint(life.gatherers[0]!, time(), pm, { x: 0, y: 0 });
        seen.add(`${Math.round((play.x - 2048) / pm / 8)},${Math.round((play.y - 2048) / pm / 8)}`);
        for (const g of life.gatherers) {
          expect(Math.hypot(g.x - g.cx, g.y - g.cy)).toBeLessThan(g.outer + 2 * pm);
          from.get(g)!.push(apart(g, play));
          if (g.pause <= 0) paces.push((g.pace ?? 0) / g.speed);
          else {
            standing++;
            const d = Math.hypot(play.x - g.x, play.y - g.y) || 1;
            if (turned(g, (play.x - g.x) / d, (play.y - g.y) / d) < 0.6) facing++;
          }
        }
      },
      0.1,
    );
    const typical = [...from.values()]
      .map((d) => d.reduce((a, b) => a + b, 0) / d.length)
      .sort((a, b) => a - b);
    expect(typical[0]!).toBeLessThan(8);
    expect(typical.at(-1)!).toBeGreaterThan(typical[0]! * 1.6);
    expect(seen.size).toBeGreaterThan(5);
    expect(paces.some((p) => p > 0.95)).toBe(true);
    expect(paces.filter((p) => p > 0.2 && p < 0.65).length).toBeGreaterThan(paces.length / 10);
    expect(facing / standing).toBeGreaterThan(0.6);
  });

  it('replay the same from the same seed', () => {
    const a = at('school', 40),
      b = at('school', 40);
    run(a, 60);
    run(b, 60);
    expect(a.gatherers).toEqual(b.gatherers);
  });
});
