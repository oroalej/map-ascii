/**
 * The poles, wires and lamps of the streets on a map that leans (upright.ts): they stand up, and the
 * lamps hang out over the road. On a flat map they are marks like the rest (streets.ts `standing`).
 */
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { LONE_LAMP } from '../life/config';
import type { TileId } from '../tiles';
import { STAMPS } from './furniture';
import { pictures, Uprights } from './upright';

/** How high up things are, m: the top of a pole, its cross arm and its wires; and a lamp's post and head. */
export const POLE = {
  top: 9,
  arm: 8.5,
  /** Half as long as that arm. */
  reach: 0.9,
  /** How far a wire hangs through in its middle, as a share of its length. */
  sag: 0.03,
  post: 7.4,
  lamp: 8,
  lantern: 3.6,
} as const;
const INK = { pole: 0xffefd2, wire: 0xe2a468, steel: 0xd3dcec } as const;

const { lamp, lantern, bulb } = STAMPS;
/** A lantern is all head here, without the post under it. */
const PICTURES = pictures({
  lamp,
  lantern: [...lantern.slice(0, 2), '.^.\n(@)', '(*)', '*'] as unknown as typeof lantern,
  bulb,
});
export const createPoles = () => new Uprights(PICTURES);
type Poles = ReturnType<typeof createPoles>;

/** Whether one of the streets' things is drawn here once the map leans. */
export const leansOver = ({ kind }: StreetFixture) =>
  kind === 'utility-pole' || kind === 'utility-span' || kind === 'streetlight';

export function raisePoles(poles: Poles, fixtures: readonly StreetFixture[], tile: TileId) {
  poles.begin(tile);
  for (const fixture of fixtures)
    if (fixture.kind === 'utility-pole') {
      const { at, normal } = fixture.pole;
      const [x, y] = poles.at(at);
      const [dx, dy] = normal.map((by) => by * POLE.reach * poles.meter) as [number, number];
      poles.line([x, y, 0], [x, y, POLE.top], { ink: INK.pole, thick: true });
      poles.line([x - dx, y + dy, POLE.arm], [x + dx, y - dy, POLE.arm], { ink: INK.pole });
    } else if (fixture.kind === 'utility-span' && !('out' in fixture)) {
      const { from, to } = fixture.span;
      const ends = [poles.at(from.at, POLE.arm), poles.at(to.at, POLE.arm)] as const;
      const long = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) / poles.meter;
      poles.line(...ends, { ink: INK.wire, sag: POLE.sag * long });
    } else if (fixture.kind === 'streetlight') {
      const { out, glow = 0, tint, style, state, base, tip, seed } = fixture;
      const on = out ? -1 : glow;
      if (style === 'lantern') {
        poles.line(poles.at(base), poles.at(base, POLE.lantern), { ink: INK.steel, thick: true });
        poles.stamp(poles.at(base, POLE.lantern), 'lantern', { on, ...(tint && { tint }) });
      } else if (state !== LampState.dead) {
        const lone = style === 'bulb';
        const [post, high] = lone ? [LONE_LAMP.high, LONE_LAMP.high] : [POLE.post, POLE.lamp];
        poles.line(poles.at(base), poles.at(base, post), { ink: INK.steel, thick: true });
        poles.line(poles.at(base, post), poles.at(tip, high), { ink: INK.steel });
        const color = tint ?? (lone ? seed >> 3 : 0);
        poles.stamp(poles.at(tip, high), lone ? 'bulb' : 'lamp', { on, tint: color });
      }
    }
}
