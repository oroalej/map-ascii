/**
 * The smoke of burning straw, drawn as one body that drifts and thins out, never as puffs one by one. On a
 * map that leans (SPEC.md §3 "Tilt") it is a pale column that climbs, leans over where the wind is stronger,
 * and spreads out above the roofs; its puffs go their way in smoke.ts either way.
 */
import type { LiveTouch } from '../../touch/touches';
import { type Lean, leanAt } from '../../rise/lean';
import { type Head, type Look, Plume, viewFrom } from '../../rise/plume';
import { drawSeedOf } from '../../life/exhaust';
import type { FieldScene } from '../scene';
import { climbOf, type Fume } from './smoke';

const STRAW: Look = { tones: [0x6e6455, 0xe6dcc6], glyphs: "8&%*+=:'.", lit: true },
  STEAM: Look = { tones: [0x7f888f, 0xe2e9ed], glyphs: "0Cc()~'." };
/** How wide a puff is at first, m, and how much it grows, m for each s^⅔; and how thick it is. */
const PUFF = { size: 0.9, grows: 0.7, dense: 0.95, steam: 0.4 } as const;
/** From straight above one looks down through it: thinner, narrower and darker, so the field shows through. */
const ABOVE = {
  ...{ look: { ...STRAW, tones: [0x575044, 0xc8bda6] } as Look, grows: 0.6, dense: 0.62 },
  lean: { from: [0, 0], larger: () => 1, out: 1 } as Lean,
} as const;

/** Kept by its fire, and gone with it. */
const plumes = new WeakMap<Fume, Plume>();

/** The smoke over some fires, one touch for each. */
export function columnsOf(fires: readonly Fume[], scene: FieldScene): LiveTouch[] {
  const { ground, bounds, clock, sunAltitude: sun, minutes, tilt } = scene;
  const [west, south, east, north] = bounds;
  const [first, last] = [ground.meters([west, north]), ground.meters([east, south])];
  const middle = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2] as const;
  return fires.flatMap((fire): LiveTouch[] => {
    const { x, y, seed, heat, puffs } = fire;
    if (!puffs.length) return [];
    let plume = plumes.get(fire);
    if (!plume) plumes.set(fire, (plume = new Plume()));
    const own = plume;
    const lean = tilt ? leanAt(tilt, [x - middle[0], y - middle[1]]) : ABOVE.lean;
    const { grows, dense: thick, look } = tilt ? { ...PUFF, look: STRAW } : ABOVE;
    const air = { clock, sun, minutes, lean, heat, view: viewFrom(first, last, [x, y]) };
    const heads = () =>
      puffs.map((puff): Head => {
        const { age, steam, since, ordinal } = puff;
        return {
          ...{ x: puff.x - x, y: puff.y - y, n: ordinal, age, since },
          size: PUFF.size + grows * since ** (2 / 3),
          dense:
            (steam ? PUFF.steam * (thick / PUFF.dense) : thick) *
            Math.min(1, 0.4 + 12 * age) *
            (1 - age) ** 0.8,
          climb: climbOf(scene.wind),
          look: steam ? STEAM : look,
        };
      });
    return [
      {
        ...{ id: drawSeedOf(seed, 90), at: ground.lngLat([x, y]), age: 0, seconds: Infinity },
        ...{ layer: 'over', calm: true },
        draw: (pen) => own.draw(pen, heads, air),
      },
    ];
  });
}
