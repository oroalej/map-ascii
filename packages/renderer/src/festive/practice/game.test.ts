import { describe, expect, it } from 'vitest';
import { ballAt, goalAt, kickAt, PASS, pitchOf, playersAt } from './game';

const pitch = pitchOf({ width_m: 46, length_m: 75 });

describe('a game of football', () => {
  it('has as many players as there is room for', () => {
    expect(pitch.each).toBe(8);
    expect(pitchOf({ width_m: 22, length_m: 42 }).each).toBe(5);
  });

  it('keeps the ball on the field, and moves it and everybody without a jump', () => {
    let ball = ballAt(pitch, 0);
    let players = playersAt(pitch, 0);
    expect(players).toHaveLength(16);
    for (let time = 0.05; time < 120; time += 0.05) {
      const next = ballAt(pitch, time);
      expect(Math.abs(next.x)).toBeLessThan(23);
      expect(Math.abs(next.y)).toBeLessThan(39);
      // The hardest shot is some 45 m/s here.
      expect(Math.hypot(next.x - ball.x, next.y - ball.y)).toBeLessThan(2.6);
      const all = playersAt(pitch, time);
      for (const [i, { x, y }] of all.entries()) {
        const far = Math.hypot(x - players[i]!.x, y - players[i]!.y) / 0.05;
        expect(far).toBeLessThan(13);
        expect(Math.abs(y)).toBeLessThan(39);
      }
      [ball, players] = [next, all];
    }
  });

  it('has somebody at the ball whenever it is played', () => {
    for (let n = 0; n < 60; n++) {
      const { x, y } = ballAt(pitch, n * PASS);
      const near = playersAt(pitch, n * PASS).map((one) => Math.hypot(one.x - x, one.y - y));
      const isShot = n % 8 >= 6;
      expect(Math.min(...near)).toBeLessThan(isShot ? 4 : 1);
    }
  });

  it('kicks once for each pass and tells of each goal once, by either team', () => {
    const [kicks, goals, teams] = [new Set<number>(), new Set<number>(), new Set<number>()];
    for (let time = 0; time < 400; time += 0.2) {
      const kick = kickAt(time);
      expect(kick.age).toBeLessThanOrEqual(PASS + 1e-6);
      if (kick.isPlayed) kicks.add(kick.n);
      const goal = goalAt(time);
      if (goal) {
        goals.add(goal.move);
        teams.add(goal.team);
      }
    }
    expect(kicks.size).toBeGreaterThan(140);
    expect(goals.size).toBeGreaterThan(5);
    expect(goals.size).toBeLessThan(400 / (8 * PASS));
    expect(teams.size).toBe(2);
  });
});
