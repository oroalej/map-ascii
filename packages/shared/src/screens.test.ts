import { expect, it } from 'vitest';
import { City, Screen } from './schemas';
import { MOST_SCREENS, runtimeScreens } from './screens';

const screen = {
  id: 'main-corner',
  at: [123.19, 13.62] as [number, number],
  facing: 90,
  hours: ['05:30', '00:00'] as [string, string],
  source: 'Illustrative: an example.',
};
const accepts = (over: object) => Screen.safeParse({ ...screen, ...over }).success;

it('takes a screen with a place, a way it shines and a source', () => {
  expect(accepts({})).toBe(true);
  expect(accepts({ width: 12, high: 10, hours: undefined })).toBe(true);
  expect(accepts({ source: undefined })).toBe(false);
  expect(accepts({ source: '' })).toBe(false);
  expect(accepts({ facing: 360 })).toBe(false);
  expect(accepts({ hours: ['5:30', '00:00'] })).toBe(false);
  expect(accepts({ hours: ['06:00', '06:00'] })).toBe(false);
  expect(accepts({ id: 'Main Corner' })).toBe(false);
});

it('takes each once, and no more than are lit in every frame', () => {
  const { screens } = City.shape;
  const many = (of: number) => Array.from({ length: of }, (_, i) => ({ ...screen, id: `s-${i}` }));
  expect(screens.safeParse(many(MOST_SCREENS)).success).toBe(true);
  expect(screens.safeParse(many(MOST_SCREENS + 1)).success).toBe(false);
  expect(screens.safeParse([screen, screen]).success).toBe(false);
});

it('ships only what the map draws', () => {
  const onRoof = { ...screen, tall: 8, high: 12, foot: 6 };
  const { source: _source, ...drawn } = onRoof;
  expect(runtimeScreens([onRoof])).toEqual([drawn]);
});

it('takes one on a roof, but not one that reaches below that', () => {
  expect(accepts({ foot: 6, high: 12, tall: 8 })).toBe(true);
  expect(accepts({ foot: 6, high: 9, tall: 8 })).toBe(false);
  expect(accepts({ foot: 7 })).toBe(false);
});
