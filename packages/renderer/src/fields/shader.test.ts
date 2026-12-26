import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { classId } from '../classes';
import { sample } from '../life/exhaust';
import { LETTERS } from '../shaders/ascii';
import { isToil, Look, plotLook, shiftOf, WORK, type Farm, type PlotLook } from './farms';
import { Front, laneAt, lanesOf } from './fronts';
import { inFarm, LAND, type Ground, type Spot } from './land';
import { OPEN, type FieldLay } from './lay';
import { packBlock, PATCH, placeOf, sheetOf, STRIP_BITS } from './plots';
import { DIKES, paddyFragment } from './shader';
import { AREA, bent, CROPS, farmsOn, farmWith, ground, striped, STRIPS } from './testing';

const main = paddyFragment.slice(paddyFragment.indexOf('void main()'));

/** The plots' texture. */
class Sheet {
  private size: { cols: number; rows: number };
  readonly texels: Uint8Array;
  constructor(readonly lay: FieldLay) {
    this.size = sheetOf(lay.slots);
    this.texels = new Uint8Array(this.size.cols * this.size.rows * 4);
  }
  put(block: Farm['block'], texels: Uint8Array) {
    const [x, y] = placeOf(this.lay.slotOf(block));
    for (let row = 0; row < PATCH.rows; row++) {
      const from = row * PATCH.cols * 4;
      this.texels.set(texels.subarray(from, from + PATCH.cols * 4), ((y + row) * this.size.cols + x) * 4); // prettier-ignore
    }
  }
  /** `texelFetch` finds nothing outside of it. */
  at(x: number, y: number) {
    const { cols, rows } = this.size;
    if (x < 0 || y < 0 || x >= cols || y >= rows) throw new Error(`No texel ${x} ${y}`);
    const from = (y * cols + x) * 4;
    return [...this.texels.subarray(from, from + 4)] as [number, number, number, number];
  }
}
const f = Math.fround;
/**
 * What the shader makes of a place on the ground, m: which plot it is on, and where in its farm. A line
 * for each of its own, after `layAt` has said where it lies (lay-glsl.test.ts).
 */
function lookUp(sheet: Sheet, [x, y]: Spot) {
  const { lay } = sheet;
  const lies = lay.find(x, y)!;
  const block = lay.blockOf(lies);
  let p = [
    f(lies.u - lay.startOf(block[0], block[1])),
    f(lies.v - f(block[2] * f(LAND.block))),
  ] as [number, number];
  const [px, py] = placeOf(lay.slotOf(block));
  let cut = sheet.at(px + 3 * PATCH.plot, py);
  const turned = cut[3] > 127;
  if (turned) p = [p[1], p[0]];
  const half = p[1] < f(LAND.deep) ? 0 : 1;
  p[1] = f(p[1] - half * f(LAND.deep));
  cut = sheet.at(px + 3 * PATCH.plot, py + half * 2);
  const border = cut[2] * 0.5;
  const row = p[1] < border ? 0 : 1;
  if (row === 1) cut = sheet.at(px + 3 * PATCH.plot, py + half * 2 + 1);
  const scale = cut[3] === STRIP_BITS.two || cut[3] === STRIP_BITS.one ? 1 : 0.5;
  const cuts = [cut[0] * scale, cut[1] * scale] as const;
  const col = p[0] < cuts[0] ? 0 : p[0] < cuts[1] ? 1 : 2;
  const from = [col === 0 ? 0 : cuts[col - 1]!, row === 0 ? 0 : border] as const;
  const to = [
    col === 2 ? lay.longOf(block[0]) : cuts[col],
    row === 0 ? border : LAND.deep,
  ] as const;
  const [work, own] = [0, 1].map((i) => sheet.at(px + col * PATCH.plot + i, py + half * 2 + row));
  return { turned, half, row, col, p, from, to, work: work!, own: own! };
}

describe('which plot a character is on', () => {
  it('is what the twin of these lines says', () => {
    for (const line of [
      'vec2 meters = u_meterOrigin + (at + u_shift) / u_cell * u_meterStep;',
      'if (!layAt(u_ground + (at + u_shift) / u_cell * u_meterStep, lies)) discard;',
      'vec2 p = lies.p, along = lies.along, away = lies.away, stretch = vec2(lies.stretch, 1.0);',
      'ivec2 patch_ = lies.patch_;',
      `ivec4 cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, 0));`,
      'if (turned_) { p = p.yx; stretch = stretch.yx; vec2 swap = along; along = away; away = swap; }',
      `int half_ = p.y < ${LAND.deep} ? 0 : 1;`,
      `p.y -= float(half_) * ${LAND.deep};`,
      `cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2));`,
      'float border = float(cut.b) * 0.5;',
      'int row = p.y < border ? 0 : 1;',
      `if (row == 1) cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2 + 1));`,
      `bool strips = cut.a == ${STRIP_BITS.two} || cut.a == ${STRIP_BITS.one}, joined = cut.a == ${STRIP_BITS.one};`,
      'vec2 cuts = vec2(cut.rg) * (strips ? 1.0 : 0.5);',
      `vec2 to = vec2(col == 0 ? cuts.x : col == 1 ? cuts.y : lies.long_, row == 0 ? border : ${LAND.deep});`,
      'int col = p.x < cuts.x ? 0 : p.x < cuts.y ? 1 : 2;',
      `ivec2 texel = patch_ + ivec2(col * ${PATCH.plot}, half_ * 2 + row);`,
      'ivec4 work = bytes(texel), own = bytes(texel + ivec2(1, 0));',
      'worked(p - from, to - from, work.g & 3, bvec2(work.g & 4, work.g & 8), float(work.g >> 4),',
      'float(work.b * 256 + work.a) / 65535.0, grain, rough);',
      'int look = done ? own.b : work.r;',
    ])
      expect(main).toContain(line);
  });

  it.each([
    ['straight', ground],
    ['bent', bent],
    ['striped', striped],
  ] as const)('is the plot that whoever works there is on, on %s land', (_, land: Ground) => {
    const { lay } = land;
    const farms = farmsOn(150, undefined, lay, { ...CROPS, strips: STRIPS });
    const sheet = new Sheet(lay);
    const sides = new Set<string>();
    const wrong: string[] = [];
    let checked = 0;
    const blocks = lay.blocks(
      land === ground ? [-2000, -2000, 2000, 2000] : [9000, 9000, 11_500, 11_000],
    );
    for (let i = 0; i < 4000; i++) {
      const block = blocks[Math.floor(sample(1, i, 1) * blocks.length)]!;
      const farm = farms.at(block, i & 1 ? 1 : 0);
      const inside: Spot = [sample(1, i, 3) * farm.long, sample(1, i, 4) * LAND.deep];
      const plot = farm.plots.find(({ at, size }) =>
        inside.every((v, axis) => v >= at[axis]! && v < at[axis]! + size[axis]!),
      )!;
      // Right on a dike either side will do.
      const edge = Math.min(
        ...inside.map((v, axis) => Math.min(v - plot.at[axis]!, plot.at[axis]! + plot.size[axis]! - v)), // prettier-ignore
      );
      if (edge < 0.02) continue;
      const there = inFarm(farm, inside);
      // Where another line is nearer the ground is that one's.
      const lies = lay.find(...there);
      if (!lies || String(lay.blockOf(lies)) !== String(block)) continue;
      // Nor right by the middle of a bend's circle, where whoever walks is not looked for again.
      if (lay.place(lies.strip, lies.u, lies.v).stretch < 0.25) continue;
      const both = ([0, 1] as const).map((half) => farms.at(block, half)) as [Farm, Farm];
      const name = (of: Farm, { row, col }: typeof plot) => of.half * 6 + row * 3 + col + 1;
      sheet.put(
        block,
        packBlock(both, (of, at) => ({ before: 0, after: 0, front: 0, corner: [false, false], lane: 1, done: name(of, at) / 65535 })), // prettier-ignore
      );
      const found = lookUp(sheet, there);
      const id = found.work[2] * 256 + found.work[3];
      const off = Math.hypot(found.p[0] - inside[0], found.p[1] - inside[1]);
      if (id !== name(farm, plot) || found.own[3] !== 255 || off > 0.01)
        wrong.push([...block, ...inside, id, off].join(' '));
      // And how large it is, for the work's sake.
      if (found.from.some((v, axis) => v !== plot.at[axis]) || found.to.some((v, axis) => Math.abs(v - plot.at[axis]! - plot.size[axis]!) > 1e-9)) wrong.push([...block, ...found.from, ...found.to].join(' ')); // prettier-ignore
      sides.add(`${farm.turned} ${farm.half} ${block[0] === OPEN ? '' : block[0] & 1}`);
      checked++;
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(2000);
    expect(sides.size).toBeGreaterThanOrEqual(land === ground ? 4 : 8);
    if (land === striped)
      expect([...sides].some((side) => side === `false 1 ${AREA & 1}`)).toBe(true);
  });

  it('has the ground change right where they work, on farms that run either way', () => {
    for (const turned of [false, true])
      for (const job of ['plow', 'plant', 'reap'] as const) {
        const farms = farmsOn(150);
        let nth = 0;
        let farm = farmWith(job, nth, farms);
        while (farm.turned !== turned) farm = farmWith(job, ++nth, farms);
        const both = ([0, 1] as const).map((half) => farms.at(farm.block, half)) as [Farm, Farm];
        let seen = 0;
        for (let time = 0; time < 6000; time += 133) {
          const { turn, done, rests } = shiftOf(farm, job, time);
          if (rests !== undefined || done === 0) continue;
          const plot = farm.order[turn]!;
          const looks = (of: Farm, at: typeof plot): PlotLook =>
            plotLook(of, at, isToil(of.job) ? of.order.indexOf(at) : -1, time);
          const sheet = new Sheet(ground.lay);
          sheet.put(farm.block, packBlock(both, looks));
          const { at, way, along } = laneAt(plot.size, WORK[job].lane, looks(farm, plot).corner, done); // prettier-ignore
          if (along < 0.3 || along > plot.size[0] - 0.3) continue;
          const lookAt = (far: number) => {
            const there: Spot = [plot.at[0] + at[0] + way * far, plot.at[1] + at[1]];
            const { p, from, to, work, own } = lookUp(sheet, inFarm(farm, there));
            expect(work[1] & 3).toBe(Front.lanes);
            // `worked` (fronts.ts), for lanes.
            const size: Spot = [to[0] - from[0], to[1] - from[1]];
            let [x, y] = [p[0] - from[0], p[1] - from[1]];
            if (work[1] & 4) x = size[0] - x;
            if (work[1] & 8) y = size[1] - y;
            const { count } = lanesOf(size, work[1] >> 4);
            const gone = ((work[2] * 256 + work[3]) / 65535) * count;
            const mine = Math.min(count - 1, Math.floor((y / size[1]) * count));
            const past = mine & 1 ? size[0] - x : x;
            const is = mine < Math.floor(gone) || (mine === Math.floor(gone) && past < (gone % 1) * size[0]); // prettier-ignore
            return is ? own[2] : work[0];
          };
          expect([lookAt(-0.1), lookAt(0.1)], `${job} ${turned} ${time}`).toEqual([WORK[job].after, WORK[job].before]); // prettier-ignore
          seen++;
        }
        expect(seen).toBeGreaterThan(15);
      }
  });
});

describe('the seams', () => {
  it('has nothing jump where the sky wraps round', () => {
    // Everything that is laid out by the sky's meters repeats with it: noise by whole cells.
    const calls = [...paddyFragment.matchAll(/skyNoise\(meters([^,]*?(?:vec2\(([\d.]+), ([\d.]+)\))?[^,]*), ([\w.]+), /g)]; // prettier-ignore
    expect(calls.length).toBeGreaterThanOrEqual(4);
    for (const [, , across = '1.0', down = '1.0', cells] of calls) {
      expect([+across % 1, +down % 1]).toEqual([0, 0]);
      expect(cells).toMatch(/^\d+$/);
    }
  });

  it('has a dike of one character at least between any two plots, from either side', () => {
    // From the edge of a farm half of it lies on either side, whichever way that one runs.
    expect(DIKES.farm).toBeGreaterThan(DIKES.plot);
    expect(main).toContain(`float ends = min(p.x, lies.long_ - p.x), sides = min(p.y, ${LAND.deep} - p.y);`); // prettier-ignore
    expect(main).toContain('vec2 reach_ = 0.5 * wide;');
    // At a slant a line takes as much ground across itself as makes it one character to every row, or
    // to every column if it lies rather flat.
    const cell: Spot = [0.31, 0.5];
    for (let i = 0; i < 200; i++) {
      const turn = sample(2, i, 1) * Math.PI;
      const across: Spot = [-Math.sin(turn), Math.cos(turn)];
      const thick = Math.max(Math.abs(across[0]) * cell[0], Math.abs(across[1]) * cell[1]);
      const from = sample(2, i, 2);
      const steep = Math.abs(across[0]) * cell[0] > Math.abs(across[1]) * cell[1];
      for (let one = 0; one < 20; one++) {
        let on = 0;
        for (let other = -90; other <= 90; other++) {
          const at = steep ? [other * cell[0], one * cell[1]] : [one * cell[0], other * cell[1]];
          on += +(Math.abs(at[0]! * across[0] + at[1]! * across[1] - from) < thick / 2);
        }
        expect(on).toBe(1);
      }
    }
    expect(paddyFragment).toContain('return max(abs(across.x) * wide.x, abs(across.y) * wide.y);');
  });
});

describe('its text', () => {
  /** The branches that choose a character by what covers the plot, in turn. */
  const branches = [...main.matchAll(/\n {2}(?:\} else )?if \((look == [^{]*?|wet|tall)\) \{/g)].map(([, on]) => on!); // prettier-ignore
  const branchOf = (look: number) => {
    const named = [...main.matchAll(/bool (rice|wet|tall|grass) = (look [^;]+);/g)];
    expect(named).toHaveLength(4);
    const known = { look };
    for (const [, name, says] of named) Object.assign(known, { [name!]: runInNewContext(says!, known) as boolean }); // prettier-ignore
    return branches.findIndex((on) => runInNewContext(on, known) as boolean);
  };

  it('has a branch for every look, and one of its own for standing rice', () => {
    expect(branches.length).toBeGreaterThan(6);
    const taken = Object.entries(Look).map(([name, look]) => [name, branchOf(look)] as const);
    expect(taken.filter(([, at]) => at < 0).map(([name]) => name)).toEqual(['green', 'gold']);
    const used = new Set(taken.map(([, at]) => at));
    branches.forEach((_, i) => expect(used.has(i)).toBe(true));
    // Those that share one are told apart in it.
    const told = main.slice(main.indexOf('int glyph'));
    for (const look of [
      Look.seedlings,
      Look.stalks,
      Look.cane,
      Look.plumes,
      Look.tassels,
      Look.gold,
      Look.grazed,
    ])
      expect(told, `${look}`).toContain(`look == ${look}`);
  });

  it('draws in characters of the map, and none that stands upright: all of it is seen from above', () => {
    const drawn = [...main.matchAll(/(?:glyph|over) = ([^;]+);/g)].map(([, text]) => text!);
    expect(drawn.length).toBeGreaterThan(20);
    const codes = drawn.flatMap((text) => [...text.matchAll(/(?:^|[?:(] ?)(\d+)(?=$|[ :)])/g)].map(([, code]) => +code!)); // prettier-ignore
    const used = new Set(codes.map((code) => LETTERS[code]));
    expect(used.has(undefined)).toBe(false);
    for (const character of `.,:;'"-=~|/\\ `) expect(used, character).toContain(character);
    // A stalk, a tree, a person or a flower from the side.
    for (const upright of 'iIlLjJtTYfFhnrP!?1') expect(used, upright).not.toContain(upright);
  });

  it('is sound', () => {
    expect(paddyFragment.startsWith('#version 300 es\n')).toBe(true);
    expect(paddyFragment).not.toMatch(/undefined|NaN|\[object|\$\{/);
    for (const [open, close] of ['()', '{}', '[]'])
      expect(paddyFragment.split(open!).length).toBe(paddyFragment.split(close!).length);
    // Every character in quotes has become a number, but for those in what it says to its readers.
    const code = paddyFragment.replaceAll(/\/\/[^\n]*/g, '');
    expect(code).not.toMatch(/['"`]/);
    // Coordinates in meters and hashes need all the bits there are, on a phone too.
    for (const kind of ['float', 'int', 'sampler2D'])
      expect(code).toContain(`precision highp ${kind};`);
    expect(code).not.toMatch(/\b(mediump|lowp)\b/);
    // A whole number with a fraction's, which GLSL never turns into one another.
    expect(code).not.toMatch(/\bfloat \w+ = -?\d+;/);
    // Nothing is looked up by how fast it changes over the screen: there are characters left out beside it.
    expect(code).not.toMatch(/\btexture\(|\b(dFdx|dFdy|fwidth)\(/);
    expect(code).toContain(`if (classAt(at) != ${classId('farmland')}) discard;`);
    expect(code).toContain('if (own.a == 0) discard;');
  });

  it('asks for no wave in a calm, from afar or on water, and for a ragged edge only of that', () => {
    expect(main).toContain('if (u_wind > 0.0 && near > 0.0 && !wet) wave = max(waveAt(meters)');
    expect(main).toContain(`float rough = (work.g & 3) == ${Front.flow} ? 2.0 * skyNoise(`);
    // What stands on none of it does without the wind altogether.
    expect(main.indexOf('pressAt(')).toBeGreaterThan(main.indexOf('if (rice || wet || tall) {'));
  });
});
