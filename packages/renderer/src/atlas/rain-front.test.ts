import { expect, it } from 'vitest';
import { FRONT } from '../life/rain-front';
import type { WindNow } from '../life/wind';
import { rainedOn, stepRainFront } from './rain-front';
import type { AtlasState } from './state';

const wind = { dir: [1, 0] } as unknown as WindNow;
/** A dry city with the wind from the left, whose rain the test sets itself. */
const city = () => {
  const weather = { front: undefined, wetness: { rain: 0, wet: 0 } } as Pick<
    AtlasState['weather'],
    'front' | 'wetness'
  >;
  const atlas = {
    weather,
    slopes: {},
    bubbles: {},
    camera: { lng: 123.2, lat: 13.6, zoom: 18 },
    canvas: { clientWidth: 800, clientHeight: 600 },
    watch: { watched: () => true },
  } as unknown as AtlasState;
  return { atlas, weather };
};

it('keeps the middle of the view dry until the edge is there', () => {
  const { atlas, weather } = city();
  stepRainFront(atlas, 0, 1, 0.1, wind);
  weather.wetness = { ...weather.wetness!, rain: 1, wet: 1 };
  expect(rainedOn(atlas)).toMatchObject({ rain: 0, wet: 0 });
  for (let s = 0; s < FRONT.crosses; s += 0.1) stepRainFront(atlas, 1, 1, 0.1, wind);
  expect(rainedOn(atlas)).toMatchObject({ rain: 1, wet: 1 });
});

it('goes on with what still falls when the rain is switched off on its way', () => {
  const { atlas, weather } = city();
  stepRainFront(atlas, 0, 1, 0.1, wind);
  weather.wetness = { ...weather.wetness!, rain: 0.5, wet: 0.6 };
  stepRainFront(atlas, 0.5, 0, 0.1, wind);
  expect(weather.front?.rain).toBe(0.5);
  expect(rainedOn(atlas)).toMatchObject({ rain: 0 });
  weather.wetness = { ...weather.wetness, rain: 0 };
  stepRainFront(atlas, 0.5, 0, 0.1, wind);
  expect(weather.front).toBeUndefined();
});

it('has no edge for a rain that began while nobody looked', () => {
  const { atlas, weather } = city();
  stepRainFront(atlas, 0, 1, 300, wind);
  expect(weather.front).toBeUndefined();
});
