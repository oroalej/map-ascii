import { expect, it } from 'vitest';
import { runtimeCityLife } from './rhythm';
import { CityLife } from './schemas';
import { SignalLayout } from './signal-layout';
it('validates linked junction positions and resolved approach payloads', () => {
  const add = {
    id: 'linked',
    position: [123, 13],
    source: 'Owner',
    linked_junctions: [[123.001, 13]],
  };
  expect(CityLife.safeParse({ source: 'Owner', signals: { add: [add] } }).success).toBe(true);
  for (const linked_junctions of [
    [[181, 13]],
    [
      [123, 13],
      [123, 13],
    ],
    [],
  ])
    expect(
      CityLife.safeParse({ source: 'Owner', signals: { add: [{ ...add, linked_junctions }] } })
        .success,
    ).toBe(false);
  expect(SignalLayout.safeParse({ members: [[123, 13]], arms: [] }).success).toBe(true);
  expect(SignalLayout.safeParse({ members: [], arms: [] }).success).toBe(false);
});
it('validates sourced signal additions and unambiguous removal targets', () => {
  expect(
    CityLife.safeParse({
      source: 'Default',
      signals: {
        derive: false,
        add: [{ id: 'main', position: [123, 13], source: 'Survey' }],
        remove: [{ id: 'wrong', osm_id: 45, source: 'Survey' }],
      },
    }).success,
  ).toBe(true);
  for (const remove of [
    { id: 'x', source: 'x' },
    { id: 'x', osm_id: 1, position: [0, 0], source: 'x' },
  ])
    expect(CityLife.safeParse({ source: 'x', signals: { remove: [remove] } }).success).toBe(false);
  expect(
    CityLife.safeParse({
      source: 'x',
      signals: { add: [{ id: 'x', position: [181, 0], source: '' }] },
    }).success,
  ).toBe(false);
});
it('takes sourced hours of one night in which the lights rest', () => {
  const rest = { hours: { from: 0, to: 5 }, source: 'Survey' };
  const parse = (rest: unknown) => CityLife.safeParse({ source: 'x', signals: { rest } });
  expect(parse(rest).success).toBe(true);
  for (const wrong of [
    { hours: rest.hours },
    { ...rest, source: '' },
    { source: rest.source },
    { ...rest, hours: { from: 5, to: 0 } },
    { ...rest, hours: { from: 23, to: 5 } },
    { ...rest, hours: { from: 5, to: 5 } },
    { ...rest, hours: { from: 0, to: 25 } },
    { ...rest, blink: 'red' },
  ])
    expect(parse(wrong).success, JSON.stringify(wrong)).toBe(false);
});
it('gives the page where the lights of the pack are and when they rest, without the sources', () => {
  const position = [123, 13];
  const add = [{ id: 'main', position, source: 'Survey' }];
  const rest = { hours: { from: 0, to: 5 }, source: 'Survey' };
  const runtime = (signals?: unknown) =>
    runtimeCityLife(CityLife.parse({ source: 'x', signals })).signals;
  expect(runtime({ derive: false, add, rest })).toEqual({
    add: [{ position }],
    rest: { hours: rest.hours },
  });
  expect(runtime({ rest })).toEqual({ rest: { hours: rest.hours } });
  expect(runtime()).toBeUndefined();
});
