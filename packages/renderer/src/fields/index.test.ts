import { decodeLay, encodeLay, lngLatToTile, TILE_EXTENT } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { packFootprints, type LifeField, type LifeGeometry } from '../life/geometry';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { EVERGREEN } from '../life/year';
import { skyAnchor } from '../life/sky';
import type { TileId } from '../tiles';
import { HERE } from '../wildlife/frog-testing';
import type * as DrawingModule from './drawing';
import type { Patch } from './drawing';
import { Ducks } from './crews/ducks';
import { Fires } from './crews/fires';
import { Planters } from './crews/planters';
import { Till } from './crews/till';
import { Reapers } from './crews/reapers';
import { atWork, Farms, isToil, type Farm, type Job } from './farms';
import { Fields, readable, type FieldView } from './index';
import { HUT, hutIn, LAND, ofFarm } from './land';
import { PATCH } from './plots';
import type { Crew, FieldScene, Harvest } from './scene';
import { BENDS, CROPS, farmsOn, farmWith, fieldOn, ground } from './testing';

/** What the ground was drawn from last. */
let patches: readonly Patch[] = [];
vi.mock('./drawing', async (load) => ({
  ...(await load<typeof DrawingModule>()),
  drawPaddies: (
    _: unknown,
    __: unknown,
    ___: unknown,
    ____: unknown,
    of: (wide: number) => typeof patches,
  ) => (patches = of(0.3)),
}));
beforeEach(() => (patches = []));

const anchor = skyAnchor([HERE[0] - 0.1, HERE[1] - 0.1, HERE[0] + 0.1, HERE[1] + 0.1]);
const FARM = farmWith('plant');
const scene = fieldOn(FARM);
/** Tiles with nothing but farmland, or none of it, all over the view. */
const tilesOf = (field = true, z = 16, bounds = scene.bounds): LifeTile[] => {
  const whole = [
    [0, 0],
    [TILE_EXTENT, 0],
    [TILE_EXTENT, TILE_EXTENT],
    [0, TILE_EXTENT],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  const [west, south, east, north] = bounds;
  const [from, to] = [
    [west, north],
    [east, south],
  ].map((at) => {
    const { x, y } = lngLatToTile({ z, x: 0, y: 0 }, at[0]!, at[1]!);
    return [Math.floor(x / TILE_EXTENT), Math.floor(y / TILE_EXTENT)] as const;
  }) as [readonly [number, number], readonly [number, number]];
  const out: LifeTile[] = [];
  // And one more all round, for the farms that reach out of the view.
  for (let x = from[0] - 1; x <= to[0] + 1; x++)
    for (let y = from[1] - 1; y <= to[1] + 1; y++) {
      const tile: TileId = { z, x, y };
      const fields = field ? [{ kind: 'farmland', rings: [whole] } as unknown as LifeField] : [];
      const life = { fields: packFootprints(fields) } as unknown as LifeGeometry;
      out.push({ key: `${z}/${x}/${y}`, tile, life });
    }
  return out;
};
const FIELDS = tilesOf();
const viewOf = (more: Partial<FieldView> = {}): FieldView => ({
  bounds: scene.bounds,
  tiles: FIELDS,
  calendar: { crops: CROPS, year: 2026, dayOfYear: 150 },
  time: 1000,
  minutes: 12 * 60,
  midnight: undefined,
  nature: EVERGREEN,
  ...more,
});
/** A crew that adds what it is told to, and keeps the scenes it saw. */
const crewOf = (harvest: Harvest = {}) => {
  const seen: FieldScene[] = [];
  return {
    seen,
    update: vi.fn((scene: FieldScene) => {
      seen.push({ ...scene, agents: [...scene.agents] });
      return harvest;
    }),
    poke: vi.fn(),
    clear: vi.fn(),
  } satisfies Crew & { seen: FieldScene[] };
};
const someone = (n: number): VisibleAgent => ({ kind: 'person', lng: HERE[0], lat: HERE[1], flap: n }); // prettier-ignore
const draw = (fields: Fields) => {
  fields.draw({} as GL, {} as Programs, {} as CellTargets, {} as DrawingFrame);
  return patches;
};

describe('a frame with little time', () => {
  it('gets on with the farms in every frame, also after a slow start, and ends with the same ground', () => {
    const slow = new Fields(anchor, CROPS, []),
      all = new Fields(anchor, CROPS, []);
    all.look(viewOf());
    const whole = draw(all).map(({ slot, texels }) => [slot, [...texels]]);
    expect(all.late).toBe(false);
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 0.5));
    try {
      let frames = 0;
      do {
        slow.look(viewOf({ budget: 3 }));
        // Everything else that a slow machine does before it comes to the fields.
        now += 40;
        draw(slow);
      } while (slow.late && ++frames < 500);
      expect(frames).toBeGreaterThan(0);
      expect(slow.late).toBe(false);
      expect(patches.map(({ slot, texels }) => [slot, [...texels]])).toEqual(whole);
    } finally {
      clock.mockRestore();
    }
  });
});

describe('the agents', () => {
  it('are the very same list while nobody is out, and before there is a view', () => {
    const agents = [someone(1), someone(2)];
    const crews = [crewOf(), crewOf({ added: [], changed: new Map() })];
    const fields = new Fields(anchor, CROPS, crews);
    expect(fields.update({ ...scene, agents })).toBe(agents);
    expect(crews[0]!.update).not.toHaveBeenCalled();
    fields.look(viewOf());
    expect(fields.update({ ...scene, agents })).toBe(agents);
    expect(crews[0]!.update).toHaveBeenCalledTimes(1);
    expect(new Fields(anchor, CROPS, []).update({ ...scene, agents })).toBe(agents);
  });

  it('come after everybody else, each crew after the last, and nobody changes places', () => {
    const [a, b, c, d, e] = [1, 2, 3, 4, 5].map(someone) as [VisibleAgent, VisibleAgent, VisibleAgent, VisibleAgent, VisibleAgent]; // prettier-ignore
    const agents = [a, b];
    const crews = [crewOf({ added: [c] }), crewOf({ changed: new Map([[1, d]]) }), crewOf({ added: [e] })]; // prettier-ignore
    const fields = new Fields(anchor, CROPS, crews);
    fields.look(viewOf());
    expect(fields.update({ ...scene, agents })).toEqual([a, d, c, e]);
    // What came in is as it was, and each knows of those before it.
    expect(agents).toEqual([a, b]);
    expect(crews.map(({ seen }) => seen[0]!.agents)).toEqual([
      [a, b],
      [a, b, c],
      [a, d, c],
    ]);
  });

  it('have what they do put together in every frame, and forgotten in the next', () => {
    const touch = { id: 1 } as never,
      cue = { kind: 'gate', id: 1, lng: 0, lat: 0 } as const;
    const harvests: Harvest[] = [
      { touches: [touch], fastest: 4 },
      { touches: [touch], fastest: 9, cues: [cue] },
      { fastest: 2 },
    ];
    const crews = harvests.map(crewOf);
    const fields = new Fields(anchor, CROPS, crews);
    fields.look(viewOf());
    fields.update(scene);
    expect(fields).toMatchObject({ touches: [touch, touch], cues: [cue], fastest: 9 }); // prettier-ignore
    for (const crew of crews) crew.update.mockReturnValue({});
    fields.update(scene);
    expect(fields).toMatchObject({ touches: [], cues: [], fastest: 0 });
  });
});

describe('whoever works there', () => {
  /** The people and ducks of a crew over some seconds: how many, and how often one came or went in plain view. */
  const watch = (job: Job, crew: Crew, frames: (Partial<FieldScene> & { minutes: number })[]) => {
    const fields = new Fields(anchor, CROPS, [crew]);
    const { bounds } = fieldOn(farmWith(job));
    const tiles = tilesOf(true, 16, bounds);
    const [west, south, east, north] = bounds;
    const inside = ({ lng, lat }: VisibleAgent) => lng > west && lng < east && lat > south && lat < north; // prettier-ignore
    let last = new Map<string, VisibleAgent>();
    let [pops, jumps] = [0, 0];
    const seen = frames.map(({ minutes, ...more }, i) => {
      const time = 86_400 + 60 * minutes;
      fields.look(viewOf({ bounds, tiles, time, minutes, midnight: 86_400 }));
      const now = new Map<string, VisibleAgent>();
      for (const agent of fields.update({
        ...scene,
        bounds,
        clock: i * 0.5,
        time,
        minutes,
        ...more,
      }))
        if (!agent.known) now.set(`${agent.kind}/${agent.drawSeed}`, agent);
      if (i)
        for (const [id, agent] of new Map([...last, ...now])) {
          const [was, is] = [last.get(id), now.get(id)];
          if (!was || !is) pops += +inside(agent);
          else {
            const [a, b] = [was, is].map(({ lng, lat }) => ground.meters([lng, lat]));
            jumps += +(Math.hypot(a![0] - b![0], a![1] - b![1]) > 3);
          }
        }
      last = now;
      // A plow stays where it is.
      return [...now.values()].filter((one) => inside(one) && !/^Plow/.test(one.fieldLabel ?? '')).length; // prettier-ignore
    });
    return { from: seen[0]!, to: seen.at(-1)!, wrong: pops + jumps };
  };
  /** Four o'clock: the fires burn too. */
  const NOW = 16 * 60;
  /** A hundred seconds, of which the first two are as they were `before`. */
  const frames = (before: object, after: object, minutes = NOW) =>
    Array.from({ length: 200 }, (_, i) => ({
      minutes: minutes + i / 120,
      ...(i < 4 ? before : after),
    }));

  const crews = {
    plow: Till,
    fill: Till,
    plant: Planters,
    reap: Reapers,
    herd: Ducks,
    burn: Fires,
  };
  it.each(Object.entries(crews))(
    'goes home and comes back, and never in plain view: %s',
    (job, Their) => {
      const storm = { storm: true };
      const goes = watch(job as Job, new Their(), frames({}, storm));
      expect(goes).toMatchObject({ to: 0, wrong: 0 });
      expect(goes.from).toBeGreaterThan(0);
      const comes = watch(job as Job, new Their(), frames(storm, {}));
      expect(comes).toMatchObject({ from: 0, wrong: 0 });
      expect(comes.to).toBeGreaterThan(0);
    },
  );

  it('does so when the day is over, and is at work when the next begins', () => {
    // Every three seconds of it.
    const day = Array.from({ length: 24 * 60 * 20 }, (_, i) => i / 20).filter((at) => atWork(FARM.seed, at)); // prettier-ignore
    for (const at of [day.at(-1)!, day[0]! - 0.8]) {
      const { from, to, wrong } = watch('plant', new Planters(), frames({}, {}, at));
      expect(wrong).toBe(0);
      expect(at > NOW ? from - to : to - from).toBeGreaterThan(4);
    }
  });

  it('is there or not at once when the visitor picks another hour', () => {
    const night = frames({}, {}).map((frame, i) => (i < 4 ? frame : { minutes: 60 }));
    expect(watch('plant', new Planters(), night.slice(0, 5)).to).toBe(0);
  });
});

describe('what a crew is told', () => {
  const told = (more: Partial<FieldScene> = {}, view: Partial<FieldView> = {}) => {
    const crew = crewOf();
    const fields = new Fields(anchor, CROPS, [crew]);
    fields.look(viewOf(view));
    fields.update({ ...scene, ...more });
    return crew.seen[0]!;
  };

  it('is all the farms in the view with anything to do, the nearest first', () => {
    const { farms, harvest } = told();
    const middle = ground.meters([(scene.bounds[0] + scene.bounds[2]) / 2, (scene.bounds[1] + scene.bounds[3]) / 2]); // prettier-ignore
    const away = farms.map((farm) => {
      const [u, v] = farm.middle;
      return Math.hypot(u - middle[0], v - middle[1]);
    });
    expect([...away].sort((a, b) => a - b)).toEqual(away);
    expect(new Set(farms.map(({ key }) => key)).size).toBe(farms.length);
    expect(farms.map(({ key }) => key)).toContain(FARM.key);
    expect(farms.every(({ job }) => job)).toBe(true);
    // Whatever the view has a place of is one of them, if there is work on it.
    const [known, all] = [new Set(farms.map(({ key }) => key)), farmsOn()];
    let idle = 0;
    for (let i = 0; i <= 20; i++)
      for (let j = 0; j <= 20; j++) {
        const [west, south, east, north] = scene.bounds;
        const at = ground.meters([west + ((east - west) * i) / 20, south + ((north - south) * j) / 20]); // prettier-ignore
        const block = ground.lay.blockOf(ground.lay.find(...at)!);
        const on = ([0, 1] as const)
          .map((half) => all.at(block, half))
          .find((farm) => {
            const [along, across] = ofFarm(farm, at);
            return along >= 0 && along <= LAND.block && across >= 0 && across <= LAND.deep;
          })!;
        expect(known.has(on.key)).toBe(!!on.job);
        if (!on.job) idle++;
      }
    expect(idle).toBeGreaterThan(0);
    expect(harvest).toBe(CROPS.rice.harvest);
  });

  it('is whether a farm is out, and by which clock it works', () => {
    const noon = told();
    expect(noon.farms.every((farm) => noon.out(farm))).toBe(true);
    expect(noon.worked(noon.farms[0]!)).toBe(1000);
    const stormy = told({ storm: true });
    expect(stormy.farms.some((farm) => stormy.out(farm))).toBe(false);
    const night = told({ minutes: 60 }, { minutes: 60 });
    expect(night.farms.some((farm) => night.out(farm))).toBe(false);
    const still = told({}, { time: undefined });
    expect(still.worked(still.farms[0]!)).toBe(0);
  });

  it('is where the cursor is on the land, if anywhere', () => {
    expect(told().pointer).toBeUndefined();
    expect(told({ cursor: HERE }).pointer).toEqual(ground.meters(HERE));
  });

  it('is of no farm at all once nobody could be seen, however large the view', () => {
    const [lng, lat] = HERE;
    // A whole region, of some 40 000 farms: they are not to be worked out for nobody.
    const bounds = [lng - 0.1, lat - 0.05, lng + 0.1, lat + 0.05] as FieldScene['bounds'];
    const at = vi.spyOn(Farms.prototype, 'at');
    expect(told({ wide: 60, bounds }, { bounds }).farms).toEqual([]);
    expect(at).not.toHaveBeenCalled();
    at.mockRestore();
    expect(told({ wide: 5 }).farms.length).toBeGreaterThan(0);
  });
});

describe('the ground', () => {
  const slotOf = ({ block }: Farm) => ground.lay.slotOf(block);
  const lookOf = (all: readonly Patch[], farm: Farm) => {
    const { half, turned } = farm;
    const { texels } = all.find(({ slot }) => slot === slotOf(farm))!;
    const at = half * 2 * PATCH.cols * 4;
    expect(texels[at + 3 * PATCH.plot * 4 + 3]! > 127).toBe(turned);
    return [...texels.subarray(at, at + 2 * PATCH.cols * 4)];
  };

  it('is drawn from the farms their people go by', () => {
    const crew = crewOf();
    const fields = new Fields(anchor, CROPS, [crew]);
    expect(draw(fields)).toEqual([]);
    fields.look(viewOf());
    fields.update(scene);
    const all = draw(fields);
    const slots = all.map(({ slot }) => slot);
    expect(slots).toEqual(expect.arrayContaining(crew.seen[0]!.farms.map(slotOf)));
    expect(new Set(slots).size).toBe(slots.length);
    const now = lookOf(all, FARM);
    fields.look(viewOf({ time: 1400 }));
    expect(lookOf(draw(fields), FARM)).not.toEqual(now);
    fields.look(viewOf());
    expect(lookOf(draw(fields), FARM)).toEqual(now);
  });

  it('is packed once for the blocks that nobody works, until the day or the map changes', () => {
    const fields = new Fields(anchor, CROPS, []);
    const [on, farms] = [farmsOn(), new Map<number, Farm[]>()];
    for (const block of ground.lay.blocks(ground.boxOf(scene.bounds)))
      farms.set(ground.lay.slotOf(block), [on.at(block, 0), on.at(block, 1)]);
    fields.look(viewOf());
    const before = draw(fields);
    // Nor is anything asked again until whoever works has got a bit of a character further.
    fields.look(viewOf({ time: viewOf().time! + 0.01 }));
    expect(draw(fields)).toBe(before);
    fields.look(viewOf({ time: 2000 }));
    const after = draw(fields);
    let still = 0;
    before.forEach(({ slot, texels }, i) => {
      const works = farms.get(slot)!.some(({ job }) => isToil(job));
      expect(after[i]!.texels === texels).toBe(!works);
      if (!works) still++;
    });
    expect(still).toBeGreaterThan(0);
    expect(still).toBeLessThan(before.length);
    fields.look(viewOf({ calendar: { crops: CROPS, year: 2026, dayOfYear: 151 } }));
    const next = draw(fields);
    before.forEach(({ texels }, i) => expect(next[i]!.texels).not.toBe(texels));
  });

  it('follows the tiles: what turns out to be no farmland has nobody on it', () => {
    const crew = crewOf();
    const fields = new Fields(anchor, CROPS, [crew]);
    const farmsIn = (tiles: readonly LifeTile[]) => {
      fields.look(viewOf({ tiles }));
      fields.update(scene);
      return crew.seen.at(-1)!.farms;
    };
    expect(farmsIn([])).toEqual([]);
    const [on, off] = [tilesOf(true), tilesOf(false)];
    const known = farmsIn(on);
    expect(known.find(({ key }) => key === FARM.key)!.order).toEqual(FARM.order);
    // The same tiles in a list of its own are no news: every farm is still the one it was.
    expect(farmsIn([...on])).toEqual(known);
    farmsIn([...on]).forEach((farm, i) => expect(farm).toBe(known[i]));
    expect(farmsIn(off)).toEqual([]);
    // One tile is news to the farms on it, and so is one less; the others stay as they are.
    const again = farmsIn(on);
    expect(again[0]).not.toBe(known[0]);
    const { x, y } = lngLatToTile(on[0]!.tile, ...ground.lngLat(again[0]!.middle));
    const under = on.findIndex(({ tile }) => tile.x === on[0]!.tile.x + Math.floor(x / TILE_EXTENT) && tile.y === on[0]!.tile.y + Math.floor(y / TILE_EXTENT)); // prettier-ignore
    expect(farmsIn(on.filter((_, i) => i !== under))[0]).not.toBe(again[0]);
    const kept = farmsIn(on);
    const edge = on.findIndex(({ tile }) => Math.abs(tile.x - on[under]!.tile.x) > 1 || Math.abs(tile.y - on[under]!.tile.y) > 1); // prettier-ignore
    if (edge >= 0) expect(farmsIn(on.filter((_, i) => i !== edge))[0]).toBe(kept[0]);
    // A coarser one says what it knows until the closer ones are in.
    expect(farmsIn(tilesOf(false, 15))).toEqual([]);
    expect(farmsIn([...tilesOf(false, 15), ...on]).length).toBe(known.length);
  });

  it('is not forgotten when the crews are', () => {
    const crew = crewOf({ touches: [{ id: 1 } as never], cues: [{ kind: 'gate', id: 1, lng: 0, lat: 0 }], fastest: 3 }); // prettier-ignore
    const fields = new Fields(anchor, CROPS, [crew]);
    fields.look(viewOf({ tiles: tilesOf() }));
    fields.update(scene);
    const [all, farms] = [draw(fields), crew.seen[0]!.farms];
    fields.clear();
    expect(crew.clear).toHaveBeenCalledTimes(1);
    expect(fields).toMatchObject({ touches: [], cues: [], fastest: 0 });
    expect(draw(fields)).toEqual(all);
    fields.update(scene);
    crew.seen[1]!.farms.forEach((farm, i) => expect(farm).toBe(farms[i]));
  });
});

it('says what stands in the view beside the rice, on farmland only, and with nobody there', () => {
  /** With one other crop on `share` of the farms, all at the same stage. */
  const crops = (
    plant: 'corn' | 'sugarcane',
    dayOfYear: number,
    { share = 1, tiles = tilesOf(), bounds = scene.bounds, wide = 1 } = {},
  ) => {
    // prettier-ignore
    const [corn] = CROPS.others;
    const others = [{ ...corn!, plant, areas: [{ share }], stagger: undefined }];
    const fields = new Fields(anchor, CROPS, []);
    const calendar = { crops: { ...CROPS, others }, year: 2026, dayOfYear };
    fields.look(viewOf({ tiles, bounds, time: undefined, calendar }));
    // Their huts are there whatever grows.
    return fields.crops(wide).filter((seen) => seen === 'corn' || seen === 'sugarcane');
  };
  const [bare, ripe] = [20, 230];
  expect(crops('corn', ripe)).toEqual(['corn']);
  expect(crops('sugarcane', ripe)).toEqual(['sugarcane']);
  expect(crops('corn', bare)).toEqual([]);
  expect(crops('corn', ripe, { share: 0 })).toEqual([]);
  expect(crops('corn', ripe, { tiles: tilesOf(false) })).toEqual([]);
  // Not before a tile says that there are fields, though they are drawn as if there were.
  expect(crops('corn', ripe, { tiles: [] })).toEqual([]);
  // From as far as the plots are drawn.
  expect(crops('corn', ripe, { wide: 11 })).toEqual(['corn']);
  expect(crops('corn', ripe, { wide: 13 })).toEqual([]);
  // Up close a plot is larger than the view: its edge is enough, wherever its middle is.
  const plot = FARM.order[0]!;
  const [lng, lat] = ground.mapIn(FARM, [plot.at[0] + 3, plot.at[1] + 3]);
  const close = [lng - 5e-6, lat - 5e-6, lng + 5e-6, lat + 5e-6] as const;
  expect(crops('corn', ripe, { bounds: [...close] })).toEqual(['corn']);
  expect(new Fields(anchor, CROPS, []).crops(1)).toEqual([]);
});

it('says so of pastures, hedges and what a crew has there', () => {
  const crops = {
    ...CROPS,
    pastures: { areas: [{ share: 1 }], source: 'test' },
    hedges: { share: 1, tree: 'Kakawate', source: 'test' },
  };
  const seen = (grows: typeof CROPS, wide = 1, tiles = tilesOf()) => {
    const fields = new Fields(anchor, grows, [crewOf({ seen: ['whirls'] })]);
    fields.look(viewOf({ tiles }));
    fields.update(scene);
    return fields.crops(wide);
  };
  expect(seen(crops)).toEqual(expect.arrayContaining(['pasture', 'hedges', 'whirls']));
  expect(seen(CROPS)).not.toContain('hedges');
  expect(seen(crops, 7)).not.toContain('hedges');
  expect(seen(crops, 1, tilesOf(false))).toEqual(['whirls']);
});

it('passes a click on to every crew', () => {
  const crews = [crewOf(), crewOf()];
  const { poke: _, ...deaf } = crewOf();
  new Fields(anchor, CROPS, [...crews, deaf]).poke(HERE);
  for (const { poke } of crews) expect(poke).toHaveBeenCalledWith(HERE);
});

describe('what a click is on', () => {
  const plot = FARM.order[0]!;
  const spot = ground.mapIn(FARM, [plot.at[0] + plot.size[0] / 2, plot.at[1] + plot.size[1] / 2]);
  const fieldsWith = (...added: VisibleAgent[]) => {
    const fields = new Fields(anchor, CROPS, [crewOf({ added })]);
    fields.look(viewOf());
    return fields;
  };
  const at = (east: number, kind: VisibleAgent['kind'] = 'person'): VisibleAgent => {
    const [x, y] = ground.meters(spot);
    const [lng, lat] = ground.lngLat([x + east, y]);
    return { kind, lng, lat, flap: 0 };
  };

  it('is whoever is right there, or what the plot is covered with', () => {
    const fields = fieldsWith(at(0.5));
    // Before anybody was drawn there is nothing to be on.
    expect(fields.under(spot)).toBeUndefined();
    fields.update(scene);
    expect(fields.under(spot)).toBe('somebody');
    for (const others of [[at(30)], [at(0, 'bird')], []]) {
      const alone = fieldsWith(...others);
      alone.update(scene);
      expect(alone.under(spot)).toBe('water');
    }
  });

  it('is no more somebody who is under the crowns of a hedge', () => {
    const hedges = { share: 1, tree: 'Kakawate', source: 'test' };
    const fields = (crops: typeof CROPS & { hedges?: typeof hedges }, agent: VisibleAgent) => {
      const one = new Fields(anchor, crops, [crewOf({ added: [agent] })]);
      one.look(viewOf());
      return one.update(scene).filter((shown) => shown === agent).length;
    };
    // Right on the edge of a block, and in the middle of a plot.
    const [lng, lat] = ground.mapIn(FARM, [plot.at[0] + 20, FARM.half ? 51 : 0.3]);
    const edge = { ...at(0), lng, lat };
    expect(fields(CROPS, edge)).toBe(1);
    expect(fields({ ...CROPS, hedges }, edge)).toBe(0);
    expect(fields({ ...CROPS, hedges }, { ...edge, kind: 'bird' })).toBe(1);
    expect(fields({ ...CROPS, hedges }, at(0))).toBe(1);
  });

  it('is what a crew minds, wherever that lies', () => {
    const crew = { ...crewOf(), minds: ([lng]: readonly [number, number]) => lng > spot[0] };
    const fields = new Fields(anchor, CROPS, [crew]);
    fields.look(viewOf());
    fields.update(scene);
    expect(fields.under([spot[0] + 1e-5, spot[1]])).toBe('somebody');
    expect(fields.under(spot)).toBe('water');
  });

  it('goes by no lay that is broken', () => {
    const file = encodeLay(BENDS);
    expect(readable(file)).toEqual(decodeLay(file));
    expect(readable({ ...file, packed: '' })).toBeUndefined();
    expect(readable(undefined)).toBeUndefined();
  });

  it('is the hut of whoever lives there, and only right on it', () => {
    const fields = fieldsWith();
    fields.update(scene);
    const farm = farmsOn();
    const homes = ground.lay
      .blocks(ground.boxOf(scene.bounds))
      .flatMap((block) => [farm.at(block, 0), farm.at(block, 1)])
      .filter(({ home }) => home);
    expect(homes.length).toBeGreaterThan(0);
    for (const of of homes) {
      const [x, y] = hutIn(of.home!);
      const hut = fields.hutAt(ground.mapIn(of, [x + 1, y - 1]))!;
      expect(hut.id).toBe(`hut/${of.key}`);
      expect(hut.at[0]).toBeCloseTo(ground.mapIn(of, [x, y])[0], 9);
      expect(fields.hutAt(ground.mapIn(of, [x + 5, y]))).toBeUndefined();
      // All of it is in its garden.
      const { at, size } = of.home!;
      expect(x - at[0]).toBeGreaterThan(HUT.long / 2);
      expect(at[0] + size[0] - x).toBeGreaterThan(HUT.long / 2);
      expect(y - at[1]).toBeGreaterThan(HUT.deep / 2);
      expect(at[1] + size[1] - y).toBeGreaterThan(HUT.deep / 2);
    }
    expect(fields.hutAt(spot)).toBeUndefined();
    // In the past the farmland has its plain rows, and none of them.
    const [one] = homes;
    const door = ground.mapIn(one!, hutIn(one!.home!));
    fields.clear();
    expect([fields.hutAt(door), fields.under(door)]).toEqual([undefined, undefined]);
    fields.update(scene);
    expect(fields.hutAt(door)).toBeDefined();
  });

  it('is nothing off the farmland, or from where there are only patches', () => {
    const fields = fieldsWith(at(0));
    fields.update({ ...scene, wide: 9 });
    expect(fields.under(spot)).toBeUndefined();
    fields.look(viewOf({ tiles: tilesOf(false) }));
    fields.update({ ...scene });
    fields.clear();
    expect(fields.under(spot)).toBeUndefined();
  });
});
