import type { HistoryPosition, ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { isMark, person } from '../people';
import { dimmed, leanOf, mix, On, type Stage } from '../stage';

/** A tracer's speed, m/s: slow enough to be seen. */
const FLIES = 110;
/** Shots to a volley at the most, and seconds from one to the next. */
const VOLLEY = 4,
  NEXT = 0.17;
/** Seconds until the last trace of a shot is gone, and how far its smoke drifts until then, m. */
const FADES = 1.6,
  DRIFTS = 2.4;
/** How far ahead of whoever fires the muzzle is, m, and how far its flash lights the ground. */
const MUZZLE = 1.4,
  FLASH = 6;
/** How far off what they aim at a round comes down, m. */
const SCATTER = 9;
/** What share of them fires on one knee. */
const KNEELS = 0.45;
/** How fast they run off, m/s, how far, m, and how much later than the first the last one does, s. */
const RUNS = 4,
  AWAY = 160,
  LATER = 2.5;

/** Smoke or dust that a shot leaves, `at` 0-1 through its time. */
const PUFFS = ['%', 'o', ':', '.'];
function puff(stage: Stage, x: number, y: number, at: number, color: number, own: number) {
  const glyph = PUFFS[Math.floor(at * PUFFS.length)]!;
  const ink = dimmed(color, 0.25 + 0.6 * at);
  const [px, py] = [x + at * DRIFTS, y - at * DRIFTS];
  stage.mark(px, py, glyph, ink);
  if (at > 0.15) stage.mark(px + stage.wide * (own < 0.5 ? 1 : -1), py, at < 0.6 ? 'o' : '.', dimmed(ink, 0.3)); // prettier-ignore
}

/** Where a round hits water it throws it up, and leaves a ring that widens. */
function splash(stage: Stage, x: number, y: number, at: number) {
  const ink = mix(0xf4fbff, 0x5fa0d8, at);
  if (at < 0.3) return stage.mark(x, y, '*', ink, On.water);
  const out = at * 1.6;
  for (const side of [-1, 1]) {
    stage.mark(x + side * out, y, side < 0 ? '(' : ')', ink, On.water);
    if (at < 0.7) stage.mark(x, y + side * out, '-', ink, On.water);
  }
}

type Side = {
  guns: readonly HistoryPosition[];
  marks: readonly HistoryPosition[];
  who: ScenePerson | undefined;
  rate: number;
  seed: number;
  /** When they cease fire, s, and whether they give up their place then. */
  ends: number;
  flees: boolean;
};
function side(stage: Stage, { guns, marks, who, rate, seed, ends, flees }: Side, time: number) {
  const aims = marks.map((at) => stage.spot(at));
  // How long a gun takes from one volley to the next.
  const pause = Math.max(1.2, ((VOLLEY / 2 + 1) * guns.length) / rate);
  guns.forEach((at, g) => {
    const [x, y] = stage.spot(at);
    const own = seed * 97 + g;
    const phase = stage.dice(own, 1);
    const turn = Math.floor(Math.min(time, ends) / pause + phase);
    // Whoever holds it looks at the one it is aimed at.
    const [ax, ay] = aims[Math.floor(stage.dice(own + turn * 13, 2) * aims.length)]!;
    const facing = Math.atan2(ay - y, ax - x);
    const since = time - ends - LATER * stage.dice(own, 7);
    if (who && since > 0 && flees) {
      const away = facing + Math.PI + (stage.dice(own, 8) - 0.5) * 0.5;
      const gone = since * RUNS * (0.9 + 0.25 * stage.dice(own, 9));
      if (gone < AWAY)
        person(stage, who, own, x + Math.cos(away) * gone, y + Math.sin(away) * gone, away, {
          walks: stage.beat(7, stage.dice(own, 10)) & 3,
          on: On.land,
        });
    } else if (who) {
      const kneels = since < 0 && stage.dice(own, 11) < KNEELS;
      person(stage, who, own, x, y, facing, kneels ? { does: 'kneels' } : { stands: since > 0 ? stage.beat(0.4, stage.dice(own, 12)) % 3 : 0 }); // prettier-ignore
      // The barrel, unless they are no more than a mark.
      const [dx, dy] = [Math.cos(facing), Math.sin(facing)];
      if (since < 0 && !isMark(stage)) stage.line([x + dx * MUZZLE * 0.6, y + dy * MUZZLE * 0.6], [x + dx * MUZZLE, y + dy * MUZZLE], 0xd8c49a); // prettier-ignore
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
          target[0] + (stage.dice(tag, 6 + shot) - 0.5) * SCATTER,
          target[1] + (stage.dice(tag, 12 + shot) - 0.5) * SCATTER,
        ];
        const long = Math.hypot(tx - x, ty - y) || 1;
        if (age > long / FLIES + FADES) continue;
        const [dx, dy] = [(tx - x) / long, (ty - y) / long];
        const muzzle = Math.max(MUZZLE, stage.wide);
        const [mx, my] = [x + dx * muzzle, y + dy * muzzle];
        if (age < 0.09) {
          stage.mark(mx, my, '*', 0xfff4c4, On.lit);
          stage.line([mx + dx * 0.5, my + dy * 0.5], [mx + dx, my + dy], 0xffbe4a, { on: On.lit });
          stage.glow(mx, my, FLASH, 0xffb050, 0.35);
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
          // Some fall short.
          const short = 0.35 + 0.5 * stage.dice(tag, 18 + shot);
          if (shot & 1) splash(stage, x + dx * long * short, y + dy * long * short, landed);
        }
      }
    }
  });
}

export const shots: Act<'shots'> = (stage, act, time, seed) => {
  const { shooters, targets, back, who, foes, ends = Infinity } = act;
  const guns = shooters.length + (back ? targets.length : 0);
  const rate = act.rate ?? guns * 0.7;
  const share = rate / guns;
  if (back) side(stage, { guns: targets, marks: shooters, who: foes, rate: share * targets.length, seed: seed + 50, ends, flees: true }, time); // prettier-ignore
  side(stage, { guns: shooters, marks: targets, who, rate: share * shooters.length, seed, ends, flees: false }, time); // prettier-ignore
};
