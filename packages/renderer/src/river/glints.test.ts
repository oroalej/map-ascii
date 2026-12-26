import type { SeasonalDisplayRecord } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { SHEET, stampIndex, stampSheet, type StampKind } from '../drawings/furniture';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { signalIdentity, signalLight, signalState } from '../life/signals';
import type { LampFixture } from '../power/lamps';
import { riverOn } from '../wildlife/fishing-testing';
import { metersTo, placeAt } from '../wildlife/frog-testing';
import { Shore } from '../wildlife/shore';
import { GLINTS, Glints, type GlintScene } from './glints';

type Spot = readonly [east: number, south: number];
/** Something that stands there and leans over the road, whose middle is 4 m off in that direction. */
const standing = ([east, south]: Spot, [x, y]: Spot) => {
  const toward = (far: number) => placeAt(east + x * far, south + y * far);
  return {
    base: toward(0),
    forward: toward(1),
    tip: toward(3),
    right: placeAt(east - y, south + x),
    roadCenter: toward(4),
    seed: 9,
  };
};
const lamp = (at: Spot, road: Spot, more: Partial<LampFixture> = {}): LampFixture => ({
  ...standing(at, road),
  kind: 'streetlight',
  state: LampState.working,
  ...more,
});
const [NORTH, SOUTH, EAST] = [
  [0, -1],
  [0, 1],
  [1, 0],
] as const satisfies readonly Spot[];

/** The lights of a night on a river, 40 m wide unless it is another, that flows east through `HERE`. */
function night(
  fixtures: readonly StreetFixture[],
  { river = riverOn({ wide: 40 }), ...more }: { river?: ReturnType<typeof riverOn> } & Partial<GlintScene> = {}, // prettier-ignore
) {
  const shore = new Shore();
  shore.update([river.tile]);
  const [west, north] = placeAt(-110, -60),
    [east, south] = placeAt(60, 60);
  const scene: GlintScene = {
    ...{ fixtures, agents: [], lampDay: 0, time: 0, clock: { at: 0 } },
    bounds: [west, south, east, north],
    ...more,
  };
  const glints = new Glints(shore);
  const of = (now: Partial<GlintScene> = {}, most = 99) => glints.of({ ...scene, ...now }, most);
  return { shore, glints, of, tile: river.tile };
}
const { texels, places } = stampSheet();
/** The color of a character of what is drawn in the streets, large, in one of its looks. */
function inkAt(kind: StampKind, [col, row]: Spot, look = 0) {
  const [, rows, from] = places[0].slice(3 * stampIndex(kind));
  const at = 4 * (SHEET * (from! + look * rows! + row) + col);
  return Array.from(texels.slice(at, at + 3), (part) => part / 255);
}
const begins = ({ lng, lat }: { lng: number; lat: number }) => metersTo([lng, lat]);

it('lays the lamps of both banks out over the water, toward each other', () => {
  const { of } = night([lamp([0, -25], NORTH), lamp([10, 26], NORTH)]);
  const all = [...of()].sort((a, b) => a.lat - b.lat);
  expect(all).toHaveLength(2);
  const [south, north] = all;
  expect(begins(north!)[0]).toBeCloseTo(0, 1);
  expect(begins(north!)[1]).toBeCloseTo(-20, 1);
  expect(begins(south!)[0]).toBeCloseTo(10, 1);
  expect(begins(south!)[1]).toBeCloseTo(20, 1);
  expect([north!.east, north!.south]).toEqual([expect.closeTo(0, 5), expect.closeTo(1, 5)]);
  expect([south!.east, south!.south]).toEqual([expect.closeTo(0, 5), expect.closeTo(-1, 5)]);
  // The one that leans out to 3 m from the water is as strong as it gets, the other 8 m from it.
  expect(south!.power).toBe(1);
  expect(south!.long).toBeCloseTo(Math.min(GLINTS.long[1], 39 * GLINTS.over), 0);
  expect(north!.power).toBeLessThan(0.95);
  expect(north!.long).toBeLessThanOrEqual(south!.long);
  expect(north!.seed).not.toBe(south!.seed);
  expect(of().map(({ seed }) => seed)).toEqual([south!.seed, north!.seed]);
});

it('runs them beside each other along a slanting bank, however far from it the lamps are', () => {
  const river = riverOn({ degrees: 33, wide: 40 });
  const { of } = night(
    [-40, -25, -10, 5, 20].map((down, i) => lamp(river.at(down, 21 + 3 * i), EAST)),
    { river },
  );
  const all = of();
  expect(all).toHaveLength(5);
  const [x, y] = river.at(0, -1);
  for (const { east, south } of all) {
    expect(east).toBeCloseTo(x, 2);
    expect(south).toBeCloseTo(y, 2);
  }
});

it('keeps those of a narrow river to their own half, and leaves a ditch dark', () => {
  const both = (wide: number) =>
    night([lamp([0, -wide / 2 - 1], NORTH), lamp([0, wide / 2 + 1], SOUTH)], {
      river: riverOn({ wide }),
    }).of();
  const [one, other] = both(12);
  expect(one!.long + other!.long).toBeLessThanOrEqual(12.01);
  expect(one!.long).toBeGreaterThan(5);
  expect(both(4)).toHaveLength(0);
});

it('throws them out on its own side of a bridge', () => {
  // The road goes over the river from north to south, 4 m to the west of the one, and to the east.
  const { of } = night([lamp([4, 3], [-1, 0]), lamp([-4, 3], EAST)]);
  const [east, west] = [...of()].sort((a, b) => b.lng - a.lng);
  expect(begins(east!)[0]).toBeCloseTo(4, 1);
  expect(begins(east!)[1]).toBeCloseTo(3, 1);
  expect(east!.east).toBeCloseTo(1, 5);
  expect(west!.east).toBeCloseTo(-1, 5);
  expect(east!.south).toBeCloseTo(0, 5);
});

it('has the lanterns of a promenade in the water from behind its bank, and no others', () => {
  const at = [0, -45] as const,
    lantern = { style: 'lantern' } as const;
  const [row] = night([lamp(at, NORTH, lantern)]).of();
  expect(row!.power).toBeGreaterThan(0.2);
  expect(row!.long).toBeGreaterThan(GLINTS.long[0]);
  expect(night([lamp(at, NORTH, { ...lantern, site: true })]).of()).toHaveLength(0);
  expect(night([lamp(at, NORTH)]).of()).toHaveLength(0);
});

it('has none for a lamp too far away, by day, or for one that is dead or out', () => {
  expect(night([lamp([0, -52], NORTH)]).of()).toHaveLength(0);
  const near = lamp([0, -22], NORTH);
  const { of } = night([
    near,
    lamp([20, -22], NORTH, { state: LampState.dead }),
    lamp([40, -22], NORTH, { out: true }),
  ]);
  expect(of()).toHaveLength(1);
  expect(of({ lampDay: 1 })).toHaveLength(0);
  // It comes on at dusk, is stronger the darker it gets, and begins dim and in another color.
  expect(of({ lampDay: 0.76 })).toHaveLength(0);
  const [dusk] = of({ lampDay: 0.5 });
  expect(dusk!.power).toBeGreaterThan(0);
  expect(dusk!.power).toBeLessThan(0.6);
  const whole = of()[0]!.power;
  const [begins] = of({ fixtures: [{ ...near, glow: 0.4, tint: 3 }] });
  expect(begins!.power).toBeCloseTo(0.4 * whole);
  expect(begins!.color[2]).toBe(1);
  // Without power it goes dark where it is.
  expect(of({ fixtures: [{ ...near, out: true }] })).toHaveLength(0);
});

it('flickers with a faulty lamp, and holds still with reduced motion', () => {
  const { of } = night([lamp([0, -21], SOUTH, { state: LampState.flicker })]);
  const powers = Array.from({ length: 400 }, (_, i) => of({ time: 1 + i / 20 })[0]!.power);
  expect(Math.min(...powers)).toBeLessThan(0.1);
  expect(Math.max(...powers)).toBeGreaterThan(0.95);
  expect(of({ time: 7.3 })[0]!.power).toBe(of({ time: 7.3 })[0]!.power);
  expect(of({ time: 0 })[0]!.power).toBe(1);
});

it('has the color that a signal shows, and none between two blinks of a broken one', () => {
  const signal = { ...standing([0, -23], NORTH), group: 'a', midBlock: false } as const;
  const car: StreetFixture = { ...signal, kind: 'signal', seed: 0 };
  const walker: StreetFixture = { ...signal, kind: 'pedestrian-signal', crossing: 'x', side: 0, seed: 0 }; // prettier-ignore
  const { of } = night([car]);
  const shows = new Set<string>();
  for (let at = 0; at < 120; at++) {
    const light = signalLight(signalState(0, at), 'a') as 'red' | 'amber' | 'green';
    // Its lens is the first of three, the second or the third.
    const lens = { red: 1, amber: 2, green: 3 }[light];
    expect(of({ clock: { at } })[0]!.color).toEqual(inkAt(light, [1, lens]));
    shows.add(light);
  }
  expect(shows.size).toBe(3);

  const broken = { [signalIdentity(0, false)]: { ahead: 0, broken: 100 } };
  const lit = (at: number) => of({ clock: { at, offsets: broken } }).length;
  expect([10.1, 10.6, 11.1, 11.6].map(lit).sort()).toEqual([0, 0, 1, 1]);
  // The one for those on foot is out as long as that, and blinks as the crossing clears.
  const foot = night([walker]);
  expect(foot.of({ clock: { at: 10.1, offsets: broken } })).toHaveLength(0);
  const shown = Array.from({ length: 240 }, (_, i) => foot.of({ clock: { at: i / 2 } }).length);
  expect(shown).toContain(0);
  expect(shown).toContain(1);
});

it('has a star beside the lamp it hangs from, and a tree, in the colors they are drawn in', () => {
  const by = lamp([0, -22], SOUTH);
  const record: SeasonalDisplayRecord = {
    ...{ version: 1, id: 'fir', season: 'winter', installation: 'fir', anchor: 'osm:way/1' },
    ...{ kind: 'christmas-tree', at: placeAt(30, -25), radius_m: 2, seed: 5 },
  };
  const star: StreetFixture = { kind: 'season-lantern', lamp: by };
  const { of } = night([by, star, { kind: 'season-installation', record }]);
  const all = of({ time: 3 });
  expect(all).toHaveLength(3);
  const [first, second] = all.filter(({ lng }) => lng < placeAt(20, 0)[0]);
  expect(Math.abs(begins(first!)[0] - begins(second!)[0])).toBeCloseTo(GLINTS.aside, 1);

  for (let time = 0.5; time < 16; time += 0.7) {
    const now = of({ time });
    const fir = now.find(({ lng }) => lng > placeAt(20, 0)[0])!;
    const parol = now.find((glint) => glint !== fir && glint.power < 0.9)!;
    expect(parol.color).toEqual(inkAt('parol', [1, 0], Math.floor(time * 0.7 + 0.3 * 9) % 3));
    expect(fir.color).toEqual(inkAt('fir', [6, 3], Math.floor(time * 1.6 + 0.3 * 5) % 12));
  }
  expect(of({ fixtures: [{ ...star, out: true }] })).toHaveLength(0);
});

it('keeps the strongest of those in view', () => {
  const lamps = [2, 5, 9, 14].map((away, i) => lamp([-60 + 30 * i, -20 - away], EAST));
  const { of } = night(lamps);
  const [first, second, ...more] = of({}, 2);
  expect(more).toHaveLength(0);
  expect(begins(first!)[0]).toBeCloseTo(-57, 1);
  expect(begins(second!)[0]).toBeCloseTo(-27, 1);
  expect(first!.power).toBeGreaterThan(second!.power);
  // The strongest is out of this view, though not by far.
  const [west, south] = placeAt(-45, 60),
    [east, north] = placeAt(60, -60);
  const seen = of({ bounds: [west, south, east, north] }, 2).map((glint) => begins(glint)[0]);
  expect(seen).toEqual([expect.closeTo(-27, 1), expect.closeTo(3, 1)]);
});

it('asks for the water once, some lights a frame, and again where it is another', () => {
  const lamps = Array.from({ length: 12 }, (_, i) => lamp([-100 + 12 * i, -22], SOUTH));
  const { shore, glints, of, tile } = night([...lamps, lamp([0, -58], NORTH)]);
  const asked = (['wet', 'reach', 'knows'] as const).map((name) => vi.spyOn(shore, name));
  const calls = () => asked.reduce((sum, { mock }) => sum + mock.calls.length, 0);
  expect(of()).toHaveLength(GLINTS.searches);
  for (let i = 0; i < 3; i++) of();
  expect(of()).toHaveLength(12);
  const before = calls();
  expect(of()).toHaveLength(12);
  expect(of({ fixtures: lamps.map((one) => ({ ...one })) })).toHaveLength(12);
  expect(calls()).toBe(before);

  // The river falls: they stay where they were until they are looked up again.
  const edge = Math.max(...of().map((glint) => begins(glint)[1]));
  expect(shore.update([tile], -1)).toBe(true);
  glints.clear();
  expect(of()).toHaveLength(12);
  expect(calls()).toBeGreaterThan(before);
  of();
  const fallen = of().map((glint) => begins(glint)[1]);
  expect(fallen).toHaveLength(12);
  expect(Math.min(...fallen)).toBeGreaterThan(edge + 1);
});

it('does not take a place that no tile has for dry', () => {
  const { shore, of, tile } = night([lamp([0, -22], SOUTH)]);
  shore.update([]);
  expect(of()).toHaveLength(0);
  shore.update([tile]);
  expect(of()).toHaveLength(1);
});
