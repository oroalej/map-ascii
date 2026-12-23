/**
 * Small things that come down over a place, seen from above: each drifts across with the wind and
 * gets smaller and dimmer as it sinks, until it lies there, or it is gone.
 */
import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { isGone } from '../people';
import { clamp, dimmed, mix, On, type Ink, type Stage } from '../stage';

type Kind = SceneActOf<'shower'>['of'];
type Way = {
  /** One of them for how many square meters, and for how many characters at least. */
  each: number;
  room: number;
  /** Seconds in the air, and seconds it lies there. */
  falls: number;
  lies: number;
  /** How far it goes with the wind on its way, and how far it sways, m. */
  drifts: number;
  sways: number;
  /** What it looks like as it turns over: near, further down, and on the ground. */
  turns: readonly [string, string, string];
  inks: readonly Ink[];
};

const WAYS: Readonly<Record<Kind, Way>> = {
  confetti: {
    each: 12,
    room: 9,
    falls: 4.4,
    lies: 1.2,
    drifts: 6,
    sways: 1.6,
    turns: ['#%@/#\\', '*%+x', '.'],
    inks: [0xff5470, 0xffd23f, 0x3ddc97, 0x4cc9f0, 0xb388ff, 0xff9f43, 0xffffff],
  },
  petals: {
    each: 24,
    room: 18,
    falls: 7,
    lies: 5,
    drifts: 12,
    sways: 2,
    turns: ['@o*%', '*o"', '*'],
    inks: [0xffd834, 0xffc21f, 0xffe873, 0xf7ac22],
  },
  papers: {
    each: 60,
    room: 30,
    falls: 6,
    lies: 0,
    drifts: 32,
    sways: 4,
    turns: ['#=/\\', '#=/', '-'],
    inks: [0xf4eedd, 0xe4d9bd, 0xffffff],
  },
  ash: {
    each: 30,
    room: 24,
    falls: 9,
    lies: 3,
    drifts: 9,
    sways: 1.6,
    turns: ['%*#', "*+'", '.'],
    inks: [0x9a9a9e, 0x77777c, 0xb9b5ae],
  },
};
/** How many there are at most. */
const MOST = 480;
/** The way the wind blows when nothing is said, degrees from north. */
const TOWARD = 105;
const EMBER: Ink = 0xff7a2a;
/** How far the wind takes any of them, m. */
const FARTHEST = 45;

/** How bright a fire burns behind a character: the light on it is much redder than it is blue. */
function burns(stage: Stage, col: number, row: number) {
  if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) return 0;
  const i = (row * stage.cols + col) * 4;
  return clamp((stage.light[i]! - stage.light[i + 2]! * 2 - 40) / 120);
}

export const shower: Act<'shower'> = (stage, { at, radius, of, toward = TOWARD }, time, seed) => {
  const [x, y] = stage.spot(at);
  const { wide, tall } = stage;
  // From as far up as people can't be seen from, neither can these.
  if (isGone(stage) || !stage.sees(x, y, radius + FARTHEST)) return;
  const { each, room, falls, lies, drifts, sways, turns, inks } = WAYS[of];
  const count = Math.min(MOST, Math.ceil((Math.PI * radius ** 2) / Math.max(each, room * wide * tall))); // prettier-ignore
  const wind = ((toward - 90) * Math.PI) / 180;
  for (let n = 0; n < count; n++) {
    const own = seed * 1024 + n;
    const whole = falls * (0.8 + 0.4 * stage.dice(own, 1)) + lies;
    // Most of them are in the air soon after the beginning, and then there are always some.
    const clock = time - whole * 0.8 * stage.dice(own, 2) ** 1.6;
    if (clock < 0) continue;
    const turn = Math.floor(clock / whole);
    const since = clock - turn * whole;
    const pick = own + turn * 131;
    const share = clamp(since / (whole - lies));
    const angle = stage.dice(pick, 3) * 2 * Math.PI;
    const out = Math.sqrt(stage.dice(pick, 4)) * radius;
    const gone = (share - 0.6) * drifts;
    const sway = Math.sin(share * 11 + own) * sways * (1 - share);
    const col = Math.round((x + Math.cos(angle) * out + Math.cos(wind) * gone - Math.sin(wind) * sway) / wide); // prettier-ignore
    const row = Math.round((y + Math.sin(angle) * out + Math.sin(wind) * gone + Math.cos(wind) * sway) / tall); // prettier-ignore
    if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
    const ink = inks[Math.floor(stage.dice(pick, 5) * inks.length)]!;
    const heat = of === 'papers' || of === 'ash' ? burns(stage, col, row) : 0;
    const lying = since > whole - lies;
    const step = share < 0.45 ? turns[0] : lying ? turns[2] : turns[1];
    const glyph = step[(stage.beat(6, stage.dice(own, 6)) + n) % step.length]!;
    // Bright up here, dim down there; what lies there fades.
    const fades = lying ? 0.45 + 0.5 * clamp((since - whole + lies) / lies) : 0.36 * share;
    const color = mix(dimmed(ink, fades), EMBER, heat * 0.7);
    const on = of === 'confetti' ? On.lit : 0;
    stage.set(col, row, glyph, color, on);
  }
};
