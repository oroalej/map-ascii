import { describe, expect, it } from 'vitest';
import { viewportFor } from '../camera';
import { metersPerCssPx } from '../grid';
import {
  dayOver,
  Flashlight,
  FLASHLIGHT,
  mightOf,
  reachOf,
  type Aim,
  type FlashlightView,
} from './flashlight';

const view: FlashlightView = {
  camera: { lat: 13.62, lng: 123.19, zoom: 19 },
  size: { width: 800, height: 600 },
  dpr: 2,
  daylight: 0,
  moon: 0,
  lively: true,
  reducedMotion: false,
};
const mouse = (x: number, y: number): Aim => ({ px: [x, y] });
/** Holds it so for a while, at 60 frames a second; when that is over. */
const hold = (light: Flashlight, aim: Aim | null, ms: number, from = 0, over = view) => {
  let now = from;
  while (now < from + ms) light.update((now += 16), aim, over);
  return now;
};

it('comes on with the dark and from close up, and not by day or from afar', () => {
  expect([mightOf(19, 1), mightOf(19, 0.71), mightOf(16.5, 0)]).toEqual([0, 0, 0]);
  expect([mightOf(17, 0), mightOf(21, 0)]).toEqual([1, 1]);
  const [dusk, half] = [mightOf(19, 0.35), mightOf(16.75, 0)];
  for (const some of [dusk, half]) {
    expect(some).toBeGreaterThan(0.2);
    expect(some).toBeLessThan(0.8);
  }
  const light = new Flashlight();
  expect(light.update(16, mouse(1, 1), { ...view, daylight: 1 })).toBe(false);
  expect(light.beam).toBeUndefined();
});

it('reaches as far on the ground at every zoom, but neither a dot nor the whole screen', () => {
  expect(reachOf(0.12)).toBeCloseTo(FLASHLIGHT.reachM / 0.12);
  expect([reachOf(1), reachOf(0.02)]).toEqual([FLASHLIGHT.least, FLASHLIGHT.most]);
});

it('gives back what the night takes from a color, a touch warmer', () => {
  const warm = dayOver(1, 0);
  expect(warm).toEqual([...FLASHLIGHT.warmth]);
  // The night takes the most from red and the least from blue, and less under a full moon.
  const [night, moonlit] = [dayOver(0, 0), dayOver(0, 1)];
  for (const [r, g, b] of [night, moonlit]) {
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(1);
  }
  expect(night[0]).toBeGreaterThan(moonlit[0]);
});

describe('in the hand', () => {
  it('shines under the mouse, in canvas px, and follows it a moment behind', () => {
    const light = new Flashlight();
    let now = hold(light, mouse(100, 200), 300);
    expect(light.beam).toMatchObject({ at: [200, 400], strength: 1 });
    expect(light.beam!.reach).toBeCloseTo(reachOf(metersPerCssPx(view.camera)) * 2);
    light.update((now += 16), mouse(160, 200), view);
    const [x] = light.beam!.at;
    expect(x).toBeGreaterThan(200);
    expect(x).toBeLessThan(320);
    now = hold(light, mouse(160, 200), 400, now);
    expect(light.beam!.at).toEqual([320, 400]);
    // At rest there is nothing to draw again for it.
    expect(light.update(now + 16, mouse(160, 200), view)).toBe(false);
  });

  it('is right under the mouse without Life, and there or not with reduced motion', () => {
    for (const over of [
      { ...view, lively: false },
      { ...view, lively: false, reducedMotion: true },
    ]) {
      const light = new Flashlight();
      const now = hold(light, mouse(100, 200), 300, 0, over);
      expect(light.update(now + 16, mouse(160, 220), over)).toBe(true);
      expect(light.beam!.at).toEqual([320, 440]);
      expect(light.update(now + 32, null, over)).toBe(true);
      if (over.reducedMotion) expect(light.beam).toBeUndefined();
      else expect(light.beam!.strength).toBeLessThan(1);
    }
    const light = new Flashlight();
    light.update(16, mouse(9, 9), { ...view, reducedMotion: true });
    expect(light.beam!.strength).toBe(1);
  });

  it('goes out where it was within a fraction of a second, and is new after that', () => {
    const light = new Flashlight();
    let now = hold(light, mouse(100, 200), 300);
    light.update((now += 16), null, view);
    expect(light.beam).toMatchObject({ at: [200, 400] });
    expect(light.beam!.strength).toBeLessThan(1);
    now = hold(light, null, FLASHLIGHT.fade, now);
    expect(light.beam).toBeUndefined();
    expect(light.update((now += 16), null, view)).toBe(false);
    // It doesn't fly in from the last place.
    light.update(now + 16, mouse(500, 500), view);
    expect(light.beam!.at).toEqual([1000, 1000]);
  });

  it('shines on a place on the ground just as well, wherever the camera goes', () => {
    const light = new Flashlight();
    const at = [123.1902, 13.6201] as const;
    const now = hold(light, { at }, 300);
    const moved = { ...view, camera: { ...view.camera, lng: 123.1905 } };
    light.update(now + 16, { at }, moved);
    const [x, y] = viewportFor(moved.camera, view.size).project([...at]);
    expect(light.beam!.at[0]).toBeCloseTo(x! * 2);
    expect(light.beam!.at[1]).toBeCloseTo(y! * 2);
    expect(light.shines()!.at[0]).toBeCloseTo(at[0], 7);
    expect(light.shines()).not.toHaveProperty('quick');
  });
});

describe('for those it falls on', () => {
  it('is known by its place and its reach on the ground, while it is bright', () => {
    const light = new Flashlight();
    light.update(16, mouse(100, 200), view);
    expect(light.shines()).toBeUndefined();
    const now = hold(light, mouse(100, 200), 300, 16);
    const [lng, lat] = viewportFor(view.camera, view.size).unproject([100, 200]);
    const { at, radiusM } = light.shines()!;
    expect([at[0], at[1]]).toEqual([lng, lat]);
    expect(radiusM).toBeCloseTo(FLASHLIGHT.reachM);
    hold(light, null, 300, now);
    expect(light.shines()).toBeUndefined();
  });

  it('is quick while the mouse is, or the map under it', () => {
    const swept = (pxPerMs: number) => {
      const light = new Flashlight();
      let now = hold(light, mouse(0, 200), 300);
      for (let i = 1; i < 20; i++) light.update((now += 16), mouse(i * 16 * pxPerMs, 200), view);
      const quick = light.shines()!.quick;
      hold(light, mouse(19 * 16 * pxPerMs, 200), 500, now);
      expect(light.shines()!.quick).toBeUndefined();
      return quick;
    };
    expect([swept(0.1), swept(1)]).toEqual([undefined, true]);
    const light = new Flashlight();
    let now = hold(light, mouse(100, 200), 300);
    for (let i = 1; i < 20; i++)
      light.update((now += 16), mouse(100, 200), {
        ...view,
        camera: { ...view.camera, lng: 123.19 + i * 4e-5 },
      });
    expect(light.shines()!.quick).toBe(true);
  });
});

it('draws a few moths once it has been still for a while, each a single character in the light', () => {
  const light = new Flashlight();
  let now = hold(light, mouse(100, 200), FLASHLIGHT.still - 100);
  const box = [18, 30] as const;
  expect(light.moths(now, box)).toBeUndefined();
  now = hold(light, mouse(100, 200), 1500, now);
  const seen = (at: number) => {
    const touch = light.moths(at, box)!;
    const marks: { glyph: string; across: number; down: number }[] = [];
    const mark = (glyph: string, across: number, down: number) =>
      void marks.push({ glyph, across, down });
    touch.draw!({ age: touch.age, wide: 1, tall: 1.6, night: 1, mark, bird: () => {} });
    return marks;
  };
  const [some, later] = [seen(now), seen(now + 300)];
  expect(some).toHaveLength(FLASHLIGHT.moths);
  expect(later).not.toEqual(some);
  for (const { glyph, across, down } of [...some, ...later]) {
    expect(glyph).toMatch(/^[',`]$/);
    expect(Math.hypot(across * box[0], down * box[1])).toBeLessThan(light.beam!.reach);
  }
  light.update((now += 16), mouse(140, 200), view);
  expect(light.moths(now, box)).toBeUndefined();
});
