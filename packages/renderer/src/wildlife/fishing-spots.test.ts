import { expect, it } from 'vitest';
import { project } from '../camera';
import { bankWay, fits, SPOTS, spotIn, type Spot } from './fishing-spots';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt } from './frog-testing';
import { Rivers } from './river';
import { Shore } from './shore';

function on(river: ReturnType<typeof riverOn>, level = 0) {
  const [rivers, shore] = [new Rivers(), new Shore()];
  rivers.update([river.tile]);
  shore.update([river.tile], level);
  return { rivers, shore };
}
/** Whatever there is in the cells round `HERE`. */
function spotsOn(river: ReturnType<typeof riverOn>, level = 0): (Spot | null | undefined)[] {
  const { rivers, shore } = on(river, level);
  const [x, y] = project(...placeAt(0, 0), SPOTS.zoom).map(Math.floor) as [number, number];
  return [-2, -1, 0, 1, 2].flatMap((row) =>
    [-2, -1, 0, 1, 2].map((col) => spotIn(x + col, y + row, rivers, shore)),
  );
}
const found = (all: (Spot | null | undefined)[]) => all.filter((spot): spot is Spot => !!spot);

it('has places off the banks, clear of the middle, always the same ones', () => {
  let count = 0;
  for (const degrees of [0, 37, 90, 200]) {
    const river = riverOn({ degrees });
    const spots = found(spotsOn(river));
    count += spots.length;
    expect(spots.length).toBeLessThan(8);
    expect(found(spotsOn(river))).toEqual(spots);
    const turn = (degrees * Math.PI) / 180;
    for (const { at, way, side } of spots) {
      const [east, south] = metersTo(at);
      const right = east * Math.sin(turn) + south * Math.cos(turn);
      const bank = 22 - Math.abs(right);
      expect(bank).toBeGreaterThan(SPOTS.off[0] - 0.1);
      expect(bank).toBeLessThan(SPOTS.off[1] + 0.1);
      expect(side).toBe(Math.sign(right));
      expect(Math.cos(way - turn)).toBeCloseTo(1, 3);
    }
  }
  expect(count).toBeGreaterThan(6);
});

it('keeps as far off the edge of a low river as off its banks, and goes along that', () => {
  let count = 0;
  let further = 0;
  for (const degrees of [0, 37, 90, 200]) {
    const river = riverOn({ degrees });
    const { rivers, shore } = on(river, -1);
    const drawn = river.landAt(-1);
    for (const { at, way, side } of found(spotsOn(river, -1))) {
      count++;
      for (const place of [at, ...bankWay(at, side, 1, 30, rivers, shore)]) {
        const [east, south] = metersTo(place);
        // Straight at its bank.
        const out = (off: number) =>
          drawn(east + Math.sin(way) * side * off, south + Math.cos(way) * side * off);
        let bank = 0;
        while (out(bank) === 'water_river') bank += 0.25;
        expect(out(bank)).toBe('river_bed');
        expect(bank).toBeGreaterThan(SPOTS.close - 1.1);
        expect(bank).toBeLessThan(SPOTS.off[1] + 0.5);
        const turn = (degrees * Math.PI) / 180;
        if (22 - Math.abs(east * Math.sin(turn) + south * Math.cos(turn)) > SPOTS.off[1] + 0.5)
          further++;
      }
    }
  }
  expect(count).toBeGreaterThan(5);
  expect(further).toBeGreaterThan(5);
});

it('leaves out narrow water and the ways under bridges', () => {
  expect(found(spotsOn(riverOn({ wide: 11 })))).toHaveLength(0);
  const bridges = Array.from({ length: 21 }, (_, i) => (i - 10) * 25);
  expect(found(spotsOn(riverOn({ bridges })))).toHaveLength(0);
  const few = [-130, 0, 130];
  for (const { at } of found(spotsOn(riverOn({ bridges: few }))))
    for (const down of few)
      expect(Math.abs(metersTo(at)[0] - down)).toBeGreaterThan(SPOTS.bridge - 0.1);
});

it('can not tell where a river is cut off by the end of what is known', () => {
  // As wide as the tile and more: its banks are in the tiles beyond.
  const all = spotsOn(riverOn({ wide: 4000 }));
  expect(found(all).length + all.filter((spot) => spot === null).length).toBeLessThan(all.length);
});

it('finds the way along the bank, with the river and against it, up to a bridge', () => {
  const { rivers, shore } = on(riverOn({ bridges: [40] }));
  const start = placeAt(0, 15);
  const down = bankWay(start, 1, 1, 30, rivers, shore).map(metersTo);
  const up = bankWay(start, 1, -1, 30, rivers, shore).map(metersTo);
  expect(up).toHaveLength(11);
  expect(up.at(-1)![0]).toBeCloseTo(-30, 0);
  // It ends well before the road.
  expect(down.at(-1)![0]).toBeGreaterThan(20);
  expect(down.at(-1)![0]).toBeLessThan(40 - SPOTS.bridge + 4);
  for (const [, south] of [...down, ...up]) expect(south).toBeCloseTo(15, 0);
});

it('says whether a net would come down on the water all round', () => {
  const { shore } = on(riverOn({ bridges: [40] }));
  expect(fits(placeAt(0, 18), 2.75, shore)).toBe(true);
  expect(fits(placeAt(0, 20), 2.75, shore)).toBe(false);
  expect(fits(placeAt(37, 0), 2.75, shore)).toBe(false);
});
