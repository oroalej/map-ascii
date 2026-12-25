import { expect, it } from 'vitest';
import type { CellTargets } from '../gpu';
import type { Programs } from '../gpu-context';
import { DUST } from '../life/dust';
import type { Weather } from '../passes';
import { dustUniforms, stripUniforms } from './dust';
import type { DrawingFrame } from './frame';

const frame = (weather: Partial<Weather>, zoom = 20) =>
  ({
    weather: { rain: 0, wind: null, ...weather },
    placement: { toCell: (lng: number, lat: number) => [lng, lat] },
    view: { cellDev: { w: 8, h: 14 }, dpr: 2, camera: { lat: 13.6, lng: 123.2, zoom } },
    grid: { shiftX: 3, shiftY: 5 },
    metersPerPx: 0.05,
  }) as unknown as DrawingFrame;
const year = (dry: number) => ({ dry, river: 0, kinds: [] });
const washed = [{ id: 1, at: [10, 20] as const, radiusM: 8, clean: 0.7, wet: 0.4 }];

it('says nothing of dust in the wet months, in a past year, or where nothing tells', () => {
  for (const weather of [
    { dust: 0, wet: 1, year: year(0), washed },
    { dust: undefined, wet: 1, year: year(0.5), washed },
    { dust: 1 },
    {},
  ])
    expect(dustUniforms(frame(weather))).toMatchObject({ u_dust: [0, 0, 0], u_washedCount: 0 });
});

it('tells how much of the season’s dust is left, and how wet it is', () => {
  const { u_dust } = dustUniforms(frame({ dust: 0.25, wet: 0.8, year: year(0.15) }));
  expect(u_dust).toEqual([0.25, 0.5, 0.8]);
});

it('tells where the little clouds have rained, in canvas px, for all the places there may be', () => {
  const uniforms = dustUniforms(frame({ dust: 1, year: year(1), washed }));
  expect(uniforms.u_washedCount).toBe(1);
  expect(uniforms.u_washed.slice(0, 4)).toEqual([77, 275, 160, 0.7]);
  expect(uniforms.u_washed).toHaveLength(4 * DUST.washed);
  expect(uniforms.u_washedWet).toEqual([0.4, 0, 0, 0, 0, 0]);
});

it('reads the strips only where the streets are drawn from them', () => {
  const targets = { glyphTex: 'glyphs' } as unknown as CellTargets;
  const roads = { texture: 'strips' } as unknown as NonNullable<Programs['roads']>;
  expect(stripUniforms({ roads }, targets, frame({}))).toMatchObject({ u_road: 'strips', u_hasRoad: true }); // prettier-ignore
  expect(stripUniforms({ roads }, targets, frame({}, 15)).u_hasRoad).toBe(false);
  expect(stripUniforms({}, targets, frame({}))).toMatchObject({ u_road: 'glyphs', u_hasRoad: false }); // prettier-ignore
});
