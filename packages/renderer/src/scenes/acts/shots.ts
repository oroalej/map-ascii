import type { HistoryPosition, ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { person } from '../people';
import { dimmed, leanOf, mix, On, type Stage } from '../stage';

/** A tracer's speed, m/s: slow enough to be seen. */
const FLIES = 110;
/** Shots to a volley at the most, and seconds from one to the next. */
const VOLLEY = 4,
  NEXT = 0.17;
/** Seconds until the last trace of a shot is gone. */
const FADES = 1.6;

/** Smoke or dust that a shot leaves, `at` 0-1 through its time. */
const PUFFS = ['%', 'o', ':', '.'];
function puff(stage: Stage, x: number, y: number, at: number, color: number, own: number) {
  const glyph = PUFFS[Math.floor(at * PUFFS.length)]!;
  const ink = dimmed(color, 0.25 + 0.6 * at);
  const [px, py] = [x + at * stage.wide * 2, y - at * stage.tall * 1.4];
  stage.mark(px, py, glyph, ink);
  if (at > 0.15) stage.mark(px + stage.wide * (own < 0.5 ? 1 : -1), py - stage.tall * 0.3, at < 0.6 ? 'o' : '.', dimmed(ink, 0.3)); // prettier-ignore
}

function side(
  stage: Stage,
  guns: readonly HistoryPosition[],
  marks: readonly HistoryPosition[],
  who: ScenePerson | undefined,
  rate: number,
  time: number,
  seed: number,
) {
  const aims = marks.map((at) => stage.spot(at));
  // How long a gun takes from one volley to the next.
  const pause = Math.max(1.2, ((VOLLEY / 2 + 1) * guns.length) / rate);
  guns.forEach((at, g) => {
    const [x, y] = stage.spot(at);
    const own = seed * 97 + g;
    const phase = stage.dice(own, 1);
    const turn = Math.floor(time / pause + phase);
    // Whoever holds it looks at the one it is aimed at.
    const [ax, ay] = aims[Math.floor(stage.dice(own + turn * 13, 2) * aims.length)]!;
    const facing = Math.atan2(ay - y, ax - x);
    if (who) {
      person(stage, who, own, x, y, facing, { stands: 0 });
      const [dx, dy] = [Math.cos(facing), Math.sin(facing)];
      for (const out of [2, 3])
        stage.mark(x + dx * stage.wide * out, y + dy * stage.wide * out, leanOf(dx, dy), 0xd8c49a);
    }
    for (const volley of [turn - 1, turn]) {
      const tag = own + volley * 13;
      const target = aims[Math.floor(stage.dice(tag, 2) * aims.length)]!;
      const begins = (volley - phase + 0.6 * stage.dice(tag, 3)) * pause;
      const shots = 1 + Math.floor(stage.dice(tag, 4) * VOLLEY);
      for (let shot = 0; shot < shots; shot++) {
        const age = time - begins - shot * NEXT * (0.8 + 0.5 * stage.dice(tag + shot, 5));
        if (age < 0 || begins < 0) continue;
        const [tx, ty] = [
          target[0] + (stage.dice(tag, 6 + shot) - 0.5) * 9,
          target[1] + (stage.dice(tag, 12 + shot) - 0.5) * 9,
        ];
        const long = Math.hypot(tx - x, ty - y) || 1;
        if (age > long / FLIES + FADES) continue;
        const [dx, dy] = [(tx - x) / long, (ty - y) / long];
        const muzzle = stage.wide * 4;
        const [mx, my] = [x + dx * muzzle, y + dy * muzzle];
        if (age < 0.09) {
          stage.mark(mx, my, '*', 0xfff4c4, On.lit);
          for (const out of [1, 2])
            stage.mark(mx + dx * stage.wide * out, my + dy * stage.wide * out, out < 2 ? '#' : leanOf(dx, dy), 0xffbe4a, On.lit); // prettier-ignore
          for (const up of [-1, 1])
            stage.mark(mx - dy * stage.tall * up, my + dx * stage.tall * up, "'", 0xffbe4a, On.lit);
          stage.glow(mx, my, 7, 0xffb050, 0.35);
        } else if (age < FADES) puff(stage, mx, my, (age - 0.09) / FADES, 0xb9b4ac, stage.dice(tag, 20)); // prettier-ignore
        // The tracer: bright at its head.
        const head = age * FLIES;
        const tail = Math.min(9, long * 0.3);
        if (head - tail < long)
          for (let on = Math.min(head, long); on > Math.max(muzzle, head - tail); on -= stage.wide * 0.7) // prettier-ignore
            stage.mark(x + dx * on, y + dy * on, leanOf(dx, dy), mix(0xfff0b4, 0x9a4a14, (head - on) / tail), On.lit); // prettier-ignore
        const landed = (age - long / FLIES) / (FADES * 0.6);
        if (landed >= 0 && landed < 1) {
          if (landed < 0.08) stage.mark(tx, ty, '*', 0xffd890, On.lit);
          else puff(stage, tx, ty, landed, 0xc9a878, stage.dice(tag, 21));
        }
      }
    }
  });
}

export const shots: Act<'shots'> = (stage, act, time, seed) => {
  const { shooters, targets, back, who, foes } = act;
  const guns = shooters.length + (back ? targets.length : 0);
  const rate = act.rate ?? guns * 0.7;
  if (back) side(stage, targets, shooters, foes, (rate * targets.length) / guns, time, seed + 50);
  side(stage, shooters, targets, who, (rate * shooters.length) / guns, time, seed);
};
