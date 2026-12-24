import { describe, expect, it } from 'vitest';
import { apart, give, handAt, HANDS, idles, stepHand, type Hand, type Task } from './crew-hands';

const DT = 1 / 30;
const digs: Task = { at: [0, 0], faces: [1, 0], work: 'dig' };
const rakes: Task = { at: [4, 0], faces: [0, 1], work: 'rake' };
/** Where they are, which way they face and whether they are at work, step by step. */
const watch = (hand: Hand, seconds: number) =>
  Array.from({ length: Math.round(seconds / DT) }, () => {
    const { at, way } = hand;
    stepHand(hand, DT);
    const turn = Math.abs(hand.way - way);
    return { ...hand, pace: apart(at, hand.at) / DT, turn: Math.min(turn, 2 * Math.PI - turn) };
  });

describe('the hands of a road crew', () => {
  it('finish what they are at, walk over softly, turn round and only then begin', () => {
    const hand = handAt(7, digs);
    watch(hand, 0.5);
    expect(idles(hand)).toBe(false);
    give(hand, rakes);
    expect(hand.task).toBe(digs);
    while (!idles(hand)) stepHand(hand, DT);
    expect(hand.worked).toBe(Math.floor(hand.worked));
    give(hand, rakes);
    const way = watch(hand, 10);
    const began = way.findIndex(({ busy }) => busy),
      there = way.findIndex(({ walks }) => !walks);
    expect(there).toBeGreaterThan(0);
    expect(began).toBeGreaterThan(there);
    expect(way[began]!.at).toEqual(rakes.at);
    expect(Math.abs(way[began]!.way - Math.PI / 2)).toBeLessThan(0.2);
    // Nobody rushes, starts at a run or whirls round.
    for (const [i, { pace, turn }] of way.entries()) {
      expect(pace).toBeLessThan(HANDS.walk * 1.05);
      expect(turn).toBeLessThanOrEqual(HANDS.turns * DT + 1e-9);
      if (i) expect(pace - way[i - 1]!.pace).toBeLessThan(HANDS.speeds * DT * 1.3);
    }
  });

  it('keep the tool where it is for a step to the side, but rest meanwhile', () => {
    const hand = handAt(7, { at: [0, 0], faces: [1, 0], work: 'drill' });
    watch(hand, 0.5);
    while (!idles(hand)) stepHand(hand, DT);
    const { worked } = hand;
    give(hand, { at: [0.5, 0], faces: [1, 0], work: 'drill' });
    const steps = watch(hand, 0.8);
    expect(steps.every(({ walks, busy }) => walks && busy)).toBe(true);
    expect(hand.worked).toBe(worked);
    watch(hand, 2);
    expect(hand.worked).toBeGreaterThan(worked);
  });

  it('go round whoever is in their way', () => {
    const near = (around: Task['at'][]) => {
      const hand = handAt(7, { at: [0, 0], faces: [1, 0] });
      give(hand, { at: [6, 0], faces: [1, 0] }, around);
      const [other] = around;
      return Math.min(...watch(hand, 9).map(({ at }) => apart(at, other!)));
    };
    for (const across of [-0.4, 0, 0.4]) expect(near([[3, across]])).toBeGreaterThan(0.5);
  });

  it('take a little longer for some strokes than for others, and get their breath back', () => {
    const hand = handAt(7, digs);
    const ends: number[] = [];
    let [time, last] = [0, Math.floor(hand.worked)];
    for (; ends.length < 20; time += DT) {
      stepHand(hand, DT);
      if (Math.floor(hand.worked) > last) ends.push(time);
      last = Math.floor(hand.worked);
    }
    const long = ends.slice(1).map((end, i) => end - ends[i]!);
    expect(Math.min(...long)).toBeGreaterThan(HANDS.strokes.dig! * 0.95);
    expect(Math.max(...long)).toBeGreaterThan(HANDS.strokes.dig! + 1);
    expect(new Set(long.map((s) => s.toFixed(1))).size).toBeGreaterThan(5);
  });

  it('turn a sign round wherever they stand or go', () => {
    const hand = handAt(7, { at: [0, 0], faces: [1, 0], work: 'stop' });
    expect(hand.worked).toBe(1);
    give(hand, { at: [0.5, 0], faces: [1, 0], work: 'stop' });
    stepHand(hand, DT);
    expect([hand.walks, hand.busy, hand.worked]).toEqual([true, true, 1]);
    give(hand, { at: [0.5, 0], faces: [1, 0], work: 'go' });
    expect([hand.task.work, hand.worked]).toEqual(['go', 0]);
    watch(hand, HANDS.sign / 2);
    expect(hand.worked).toBeCloseTo(0.5, 1);
    watch(hand, HANDS.sign);
    expect(hand.worked).toBe(1);
  });
});
