/**
 * The poles, wires, lamps, traffic lights and flags of the streets on a map that leans (upright.ts):
 * they stand up, and the lamps hang out over the road. On a flat map they are marks like the rest
 * (streets.ts `standing`, `signaling`).
 */
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { LONE_LAMP } from '../life/config';
import { Moves } from '../shaders/drawings/streets';
import type { TileId } from '../tiles';
import { LOOKS, STAMPS, type Stamp } from './furniture';
import type { Shown } from './signals';
import { pictures, Uprights } from './upright';

/** How high up things are, m: the top of a pole, its cross arm and its wires; and a lamp's post and head. */
export const POLE = {
  top: 9,
  arm: 8.5,
  /** Half as long as that arm. */
  reach: 0.9,
  /** How far a wire hangs through in its middle, as a share of its length. */
  sag: 0.03,
  /** The can of a transformer hangs beside the pole, under the arm. */
  can: 6.9,
  /** Telephone and cable lines are lower, and hang through more; some of their slack is in a coil. */
  lines: [5.9, 5.4],
  slack: 0.05,
  coil: 5.6,
  post: 7.4,
  lamp: 8,
  lantern: 3.6,
  parol: 5.6,
  signal: 4.6,
  walker: 2.6,
  flag: 9,
} as const;
const INK = {
  pole: 0xffefd2,
  wire: 0xe2a468,
  line: 0x7f8797,
  steel: 0xd3dcec,
  rod: 0xa9b1c2,
} as const;

const { lamp, lantern, bulb, parol, flag, red, amber, green, dark, walk, wait } = STAMPS;
/** Its head only: here the post under it is a line. */
const head = ([ink, others, ...sizes]: Stamp, rows: readonly number[]) =>
  [
    ink,
    others,
    ...sizes.map((size, i) => size!.split('\n').slice(0, rows[i]).join('\n')),
  ] as unknown as Stamp;
/** Under a signal's head, the tens of its seconds and then the ones: the same middle as the head's. */
const digits = (looks: readonly Stamp[], at: 0 | 1) =>
  looks.map(([ink, others, digit]): Stamp => {
    const under = (rows: number) => `${'   \n'.repeat(rows)}${' '.repeat(at)}${digit}`.padEnd(4 * rows + 3); // prettier-ignore
    return [ink, others, under(6), under(2), ' '];
  });
const counting = {
  stops: digits(LOOKS.stops, 0),
  slows: digits(LOOKS.slows, 0),
  goes: digits(LOOKS.goes, 0),
  stops1: digits(LOOKS.stops, 1),
  slows1: digits(LOOKS.slows, 1),
  goes1: digits(LOOKS.goes, 1),
};
const signal = (stamp: Stamp) => head(stamp, [5, 1, 1, 1]);
const PICTURES = pictures(
  {
    lamp,
    lantern: head(lantern, [2, 1, 1, 1]),
    bulb,
    parol,
    flag,
    can: ['m', '=k', ".-.\n|=|\n|=|\n'-'", '[=]', '#'],
    coil: ['k', '', '(@)', '@', ' '],
    red: signal(red),
    amber: signal(amber),
    green: signal(green),
    dark: signal(dark),
    walk: head(walk, [1, 1, 1]),
    wait: head(wait, [1, 1, 1]),
    ...(Object.fromEntries(Object.entries(counting).map(([name, [first]]) => [name, first])) as Record<keyof typeof counting, Stamp>), // prettier-ignore
  },
  { parol: LOOKS.parol, flag: LOOKS.flag, ...counting },
);
export const createPoles = () => new Uprights(PICTURES);
type Poles = ReturnType<typeof createPoles>;

const STANDING: ReadonlySet<StreetFixture['kind']> = new Set([
  'utility-pole',
  'utility-span',
  'streetlight',
  'season-lantern',
  'flagpole',
  'signal',
  'pedestrian-signal',
]);
/** Whether one of the streets' things is drawn here once the map leans. */
export const leansOver = ({ kind }: StreetFixture) => STANDING.has(kind);

/** All but the signals, which change by the second. */
export function raisePoles(poles: Poles, fixtures: readonly StreetFixture[], tile: TileId) {
  poles.begin(tile);
  const post = (at: readonly [number, number], high: number, ink: number = INK.steel) =>
    poles.line(poles.at(at), poles.at(at, high), { ink, thick: true });
  for (const fixture of fixtures)
    if (fixture.kind === 'utility-pole') {
      const { at, normal, transformer } = fixture.pole;
      const [x, y] = poles.at(at);
      const aside = (by: number, high: number) =>
        [x + normal[0] * by * poles.meter, y - normal[1] * by * poles.meter, high] as const;
      post(at, POLE.top, INK.pole);
      poles.line(aside(-POLE.reach, POLE.arm), aside(POLE.reach, POLE.arm), { ink: INK.pole });
      if (transformer) poles.stamp(aside(0.5, POLE.can), 'can');
    } else if (fixture.kind === 'utility-span' && !('out' in fixture)) {
      const { from, to, seed } = fixture.span;
      const hang = (high: number, ink: number, share: number) => {
        const ends = [poles.at(from.at, high), poles.at(to.at, high)] as const;
        const long = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) / poles.meter;
        poles.line(...ends, { ink, sag: share * long });
      };
      for (const high of POLE.lines) hang(high, INK.line, POLE.slack);
      hang(POLE.arm, INK.wire, POLE.sag);
      if (seed % 3 === 0) poles.stamp(poles.at(from.at, POLE.coil), 'coil');
    } else if (fixture.kind === 'streetlight') {
      const { out, glow = 0, tint, style, state, base, tip, seed } = fixture;
      const on = out ? -1 : glow;
      if (style === 'lantern') {
        post(base, POLE.lantern);
        poles.stamp(poles.at(base, POLE.lantern), 'lantern', { on, ...(tint && { tint }) });
      } else if (state !== LampState.dead) {
        const lone = style === 'bulb';
        const [top, high] = lone ? [LONE_LAMP.high, LONE_LAMP.high] : [POLE.post, POLE.lamp];
        post(base, top);
        poles.line(poles.at(base, top), poles.at(tip, high), { ink: INK.steel });
        const color = tint ?? (lone ? seed >> 3 : 0);
        poles.stamp(poles.at(tip, high), lone ? 'bulb' : 'lamp', { on, tint: color });
      }
    } else if (fixture.kind === 'season-lantern') {
      const { forward, seed } = fixture.lamp;
      const moves = fixture.out
        ? { on: -1 }
        : { moves: Moves.glows, seed, looks: LOOKS.parol.length };
      poles.stamp(poles.at(forward, POLE.parol), 'parol', moves);
    } else if (fixture.kind === 'flagpole') {
      const { base, seed } = fixture;
      post(base, POLE.flag, INK.rod);
      poles.stamp(poles.at(base, POLE.flag), 'flag', { moves: Moves.flies, seed });
    }
}

/** The traffic lights as they are shown now, on their posts. */
export function raiseSignals(signals: Poles, shown: readonly Shown[], tile: TileId) {
  signals.begin(tile);
  for (const { fixture, shows, counts, left = 0 } of shown) {
    const high = fixture.kind === 'signal' ? POLE.signal : POLE.walker;
    const at = signals.at(fixture.base, high);
    signals.line(signals.at(fixture.base), at, { ink: INK.rod, thick: true });
    if (shows) signals.stamp(at, shows as 'red', { on: 1 });
    if (!counts) continue;
    const tens = Math.floor(left / 10);
    if (tens) signals.stamp(at, counts as 'stops', { on: 1, look: tens });
    signals.stamp(at, `${counts as 'stops'}${tens ? 1 : ''}`, { on: 1, look: left % 10 });
  }
}
