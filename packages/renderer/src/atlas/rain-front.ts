/** The edge of a hard rain that sweeps over the view as it begins (life/rain-front.ts). */
import { EMOJI_ZOOM, localMetricProjection } from '@atlas/shared';
import { metersPerCssPx } from '../grid';
import {
  beginFront,
  behindFront,
  FRONT,
  poursAt,
  type RainFront,
  type Seen,
  stepFront,
} from '../life/rain-front';
import type { Wetness } from '../life/rain';
import type { WindNow } from '../life/wind';
import type { Surroundings } from '../surroundings';
import { feelAt } from './answers';
import type { AtlasState } from './state';
import { cssSize } from './view';

const seenNow = (atlas: AtlasState): Seen => {
  const { width, height } = cssSize(atlas);
  const { lng, lat } = atlas.camera;
  const half = metersPerCssPx(atlas.camera) / 2;
  return { at: [lng, lat], half: [width * half, height * half] };
};

/** Every so many seconds it catches so many people no farther than this share of the view's height from a place on its edge. */
const CATCHES = { every: 1.2, people: 2, reach: 0.3 } as const;
/** Someone whom it has just come over says so, a few of them one after another along its way. */
const catchPeople = (atlas: AtlasState, was: number, front: RainFront, { at, half }: Seen) => {
  const turn = Math.floor(front.age / CATCHES.every);
  if (!atlas.bubbles.emojiEnabled || atlas.camera.zoom < EMOJI_ZOOM) return;
  if (turn === Math.floor(was / CATCHES.every)) return;
  const [east, south] = front.way;
  const behind = behindFront(front, at);
  // Now on the one side of its way, now on the other.
  const aside = (turn % 2 ? 0.4 : -0.4) * Math.min(...half);
  const place = [behind * east - aside * south, behind * south + aside * east] as const;
  if (Math.abs(place[0]) > half[0] || Math.abs(place[1]) > half[1]) return;
  const { from } = localMetricProjection(at);
  feelAt(atlas, from([place[0], -place[1]]), ['rained'], CATCHES.reach * half[1] * 2, CATCHES.people); // prettier-ignore
};

/**
 * On to `target`, how hard it is to rain on the city, from a rain of `was` until just now. One that has
 * just begun gets an edge; not the one that a map opens in or that began while nobody looked, nor one
 * on a mountain's slopes close up.
 */
export const stepRainFront = (
  atlas: AtlasState,
  was: number | undefined,
  target: number,
  dt: number,
  wind: WindNow,
) => {
  const { weather, slopes } = atlas;
  if (weather.front) {
    const { age } = weather.front;
    const seen = seenNow(atlas);
    // Switched off on its way, it goes on with what still comes down, or it would rain at once where it was still dry.
    const rain = target || (weather.wetness?.rain ?? 0);
    weather.front = rain > 0 ? stepFront(weather.front, dt, seen, rain) : undefined;
    if (weather.front) catchPeople(atlas, age, weather.front, seen);
  } else if (was === 0 && dt < 1 && target >= FRONT.from && atlas.watch.watched())
    if (!slopes.mountain?.closeUp(atlas.camera))
      weather.front = beginFront(
        seenNow(atlas),
        [wind.dir[0], wind.dir[1]],
        target,
        weather.wetness?.wet,
      );
};

/** How hard it rains in the middle of the view, 0-1, and how wet it is there, while its edge still comes over. */
export const rainedOn = ({ weather, camera }: AtlasState): Wetness | undefined => {
  const { front, wetness } = weather;
  if (!front || !wetness) return undefined;
  const behind = behindFront(front, [camera.lng, camera.lat]);
  return behind > 0
    ? { ...wetness, rain: Math.min(wetness.rain, poursAt(front, behind)) }
    : { ...wetness, rain: 0, wet: Math.min(front.damp, wetness.wet) };
};

/** What the visitor hears of it: how hard it rains in the middle of the view, and its edge until that is there. */
export const frontHeard = (
  atlas: AtlasState,
): Pick<Surroundings, 'rain' | 'rainEdge'> | undefined => {
  const { front } = atlas.weather;
  if (!front) return undefined;
  const behind = behindFront(front, [atlas.camera.lng, atlas.camera.lat]);
  if (behind > 0) return { rain: poursAt(front, behind) };
  return {
    rain: 0,
    rainEdge: { hard: front.rain, comes: -behind / front.speed, side: -front.way[0] },
  };
};
