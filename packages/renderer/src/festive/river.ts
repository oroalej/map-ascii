/** The river's procession: what floats and shines on the water beside the boats. */
import { offsetUtility } from '@atlas/shared';
import { flame } from '../scenes/people';
import { ease, On } from '../scenes/stage';
import type { Festivity, FestiveFrame, LngLat } from './types';

export type RiverSound = never;
/** A candle was set on the water. */
export type RiverTap = 'river-candle';
export type RiverSeen = 'river-candles';

/** From where on one can tell a candle, and how many a visitor may set out. */
const FROM_ZOOM = 17,
  MOST = 40;
/** How long one burns, s, and takes to burn up and to go out; how fast the river takes it, m/s. */
const BURNS = 90,
  FADES = 1.2,
  DRIFTS = 0.35;
/** How far its light reaches, m. */
const SHINES = 3.5;

type Candle = { at: LngLat; from: number; own: number };

export function river(): Festivity {
  let candles: Candle[] = [];
  let set = 0;
  const flowing = ({ event }: FestiveFrame) => event?.route.kind === 'fluvial';
  return {
    on: (frame) => flowing(frame) && frame.zoom >= FROM_ZOOM,
    draw(stage, { time }) {
      candles = candles.filter(({ from }) => time - from < BURNS);
      for (const { at, from, own } of candles) {
        const age = time - from;
        const lit = ease(0, FADES, age) * (1 - ease(BURNS - FADES, BURNS, age));
        const [x, y] = stage.spot([at[0], at[1]]);
        const px = x + DRIFTS * age + 0.6 * Math.sin(age * 0.5 + own);
        if (!stage.sees(px, y, SHINES)) continue;
        stage.glow(px, y, SHINES, 0xff9438, 0.5 * lit);
        flame(stage, own, Math.floor(px / stage.wide), Math.floor(y / stage.tall), On.water);
      }
    },
    tap({ at, ground }, frame) {
      if (!flowing(frame) || ground !== 'water') return undefined;
      candles.push({ at, from: frame.time, own: ++set });
      if (candles.length > MOST) candles.shift();
      return 'river-candle';
    },
    seen: ({ bounds: [west, south, east, north], time }) =>
      candles.some(({ at, from }) => {
        const [lng, lat] = offsetUtility([at[0], at[1]], DRIFTS * (time - from), 0);
        return lng >= west && lng <= east && lat >= south && lat <= north;
      })
        ? ['river-candles']
        : [],
    clear() {
      candles = [];
    },
  };
}
