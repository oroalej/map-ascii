import { expect, it } from 'vitest';
import { metersTo, placeAt } from './frog-testing';
import { ROUND } from './plaza-ground';
import { landOf, plazaScene, plazaTile, SQUARE, type Layout } from './pigeon-testing';
import { Plazas, suits } from './plazas';
import type { LngLat, WildScene } from './scene';

/** The rounds somebody finds, m east and south, for a layout as the tiles have it. */
function roundsOf(layout: Layout, tiles = [plazaTile(layout)]) {
  const plazas = new Plazas();
  plazas.update(tiles);
  return plazas.all.map((plaza) => {
    let steps = 0;
    while (plazas.survey(plaza)) steps++;
    return { plazas, plaza, steps, rounds: plaza.rounds!.map((at) => metersTo(at)) };
  });
}
const first = (plazas: Plazas, read?: WildScene['read']): LngLat | undefined =>
  plazas.roundOf(plazas.all[0]!, read, () => true);

const BUSY: Layout = {
  ...SQUARE,
  benches: [[0, 14], [-14, 3]], // prettier-ignore
  trees: [[-18, -18, 9], [17, -15, 8]], // prettier-ignore
  walls: [[-2, -2, 2, 2], [8, 8, 20, 20]], // prettier-ignore
};

it('finds open paving near the monument, clear of crowns, walls, benches and streets', () => {
  const [{ rounds, plaza, plazas }] = roundsOf(BUSY) as [ReturnType<typeof roundsOf>[0]];
  expect(rounds.length).toBeGreaterThan(0);
  const land = landOf(BUSY);
  for (const [x, y] of rounds) {
    expect(Math.hypot(x, y)).toBeLessThan(ROUND.off[1] + 0.1);
    for (const [bx, by] of BUSY.benches!) expect(Math.hypot(bx - x, by - y)).toBeGreaterThan(4);
    for (let way = 0; way < 6.3; way += 0.2)
      expect(land(x + Math.cos(way) * ROUND.radius, y + Math.sin(way) * ROUND.radius)).toBe('paving'); // prettier-ignore
  }
  // They are spread out, so there is one to choose for every view of the plaza.
  for (const [i, a] of rounds.entries())
    for (const b of rounds.slice(0, i))
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(ROUND.apart - 0.01);
  // What is on screen agrees.
  expect(first(plazas, plazaScene(BUSY).read)).toBe(plaza.rounds![0]);
});

it('finds the same one for every visitor, and in many small steps', () => {
  const [one] = roundsOf(BUSY),
    [other] = roundsOf(BUSY, [plazaTile(BUSY)]);
  expect(other!.rounds).toEqual(one!.rounds);
  expect(one!.steps).toBeGreaterThan(6);
});

it('looks again where its tiles went before it was done, and holds on to none of them', () => {
  const tiles = [plazaTile(BUSY)];
  const plazas = new Plazas();
  plazas.update(tiles);
  const [plaza] = plazas.all;
  plazas.survey(plaza!);
  plazas.update([]);
  expect(plaza!.search).toBeUndefined();
  plazas.update(tiles);
  while (plazas.survey(plazas.all[0]!));
  expect(plazas.all[0]!.rounds).toEqual(roundsOf(BUSY)[0]!.plaza.rounds);
});

it('has none on a traffic island, nor where the ground is bare', () => {
  const island: Layout = {
    monuments: [[0, 0]],
    paved: [[-5, -5, 5, 5]],
    streets: [[-30, -15, 30, -5], [-30, 5, 30, 15], [-15, -30, -5, 30], [5, -30, 15, 30]], // prettier-ignore
  };
  expect(roundsOf(island)[0]!.rounds).toEqual([]);
  expect(roundsOf({ monuments: [[0, 0]] })[0]!.rounds).toEqual([]);
  expect(roundsOf({ paved: SQUARE.paved! })).toEqual([]);
});

it('takes monuments that stand together for one plaza', () => {
  const layout = { ...SQUARE, monuments: [[-10, 0], [12, 4]] } as const; // prettier-ignore
  const found = roundsOf(layout);
  expect(found).toHaveLength(1);
  for (const [x, y] of found[0]!.rounds)
    for (const [mx, my] of layout.monuments)
      expect(Math.hypot(mx - x, my - y)).toBeGreaterThan(ROUND.off[0] - 0.1);
});

it('goes on to the next where a house stands on screen, as in another year', () => {
  const [{ plazas, plaza }] = roundsOf(SQUARE) as [ReturnType<typeof roundsOf>[0]];
  const [x, y] = metersTo(first(plazas)!);
  const { read } = plazaScene({ ...SQUARE, walls: [[x - 6, y - 6, x + 6, y + 6]] });
  const next = first(plazas, read)!;
  expect(Math.hypot(metersTo(next)[0] - x, metersTo(next)[1] - y)).toBeGreaterThan(6);
  expect(suits(next, read)).toBe(true);
  // What it was like is remembered as long as it is out of view, and no longer.
  expect(first(plazas)).toBe(next);
  expect(first(plazas, plazaScene().read)).toBe(plaza.rounds![0]);
  // Off the screen, nobody knows better.
  expect(suits(placeAt(500, 500), read)).toBe(true);
});
