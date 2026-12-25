import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { classId } from '../classes';
import { sample } from '../life/exhaust';
import { SKY } from '../life/sky';
import { LETTERS } from '../shaders/ascii';
import { isToil, Look, plotLook, shiftOf, WORK, type Farm, type PlotLook } from './farms';
import { Front, laneAt, lanesOf } from './fronts';
import { fromLand, inFarm, LAND, ofFarm, toLand, type Spot } from './land';
import { packBlock, PATCH, placeOf, SHEET } from './plots';
import { DIKES, paddyFragment } from './shader';
import { farmsOn, farmWith } from './testing';

const main = paddyFragment.slice(paddyFragment.indexOf('void main()'));

/** The plots' texture. */
class Sheet {
  readonly texels = new Uint8Array(SHEET.cols * SHEET.rows * 4);
  put(block: readonly [number, number], texels: Uint8Array) {
    const [x, y] = placeOf(block);
    for (let row = 0; row < PATCH.rows; row++) {
      const from = row * PATCH.cols * 4;
      this.texels.set(texels.subarray(from, from + PATCH.cols * 4), ((y + row) * SHEET.cols + x) * 4); // prettier-ignore
    }
  }
  /** `texelFetch` finds nothing outside of it. */
  at(x: number, y: number) {
    if (x < 0 || y < 0 || x >= SHEET.cols || y >= SHEET.rows) throw new Error(`No texel ${x} ${y}`);
    const from = (y * SHEET.cols + x) * 4;
    return [...this.texels.subarray(from, from + 4)] as [number, number, number, number];
  }
}
const f = Math.fround;
/**
 * What the shader makes of a place, m from the sky's anchor as `u_meterOrigin` has it: which plot it is
 * on, and where in its farm. A line for each of its own, in as many bits.
 */
function lookUp(sheet: Sheet, [x, y]: Spot) {
  const turn = f((2 * Math.PI) / LAND.swell);
  const land = [
    f(f(x) + LAND.sway * f(Math.sin(f(f(f(y) * turn) + f(LAND.phase[0]))))),
    f(f(y) + LAND.sway * f(Math.sin(f(f(f(x) * turn) + f(LAND.phase[1]))))),
  ] as const;
  const block = land.map((at) => Math.floor(f(at / f(LAND.block)))) as [number, number];
  let p = land.map((at, i) => f(at - f(block[i]! * f(LAND.block)))) as [number, number];
  // A remainder is only defined there for what is not below 0.
  for (const at of block) expect(at + LAND.around).toBeGreaterThanOrEqual(0);
  const [px, py] = [
    ((block[0] + LAND.around) % LAND.around) * PATCH.cols,
    ((block[1] + LAND.around) % LAND.around) * PATCH.rows,
  ];
  let cut = sheet.at(px + 3 * PATCH.plot, py);
  const turned = cut[3] > 127;
  if (turned) p = [p[1], p[0]];
  const half = p[1] < f(LAND.deep) ? 0 : 1;
  p[1] = f(p[1] - half * f(LAND.deep));
  cut = sheet.at(px + 3 * PATCH.plot, py + half * 2);
  const border = cut[2] * 0.5;
  const row = p[1] < border ? 0 : 1;
  if (row === 1) cut = sheet.at(px + 3 * PATCH.plot, py + half * 2 + 1);
  const cuts = [cut[0] * 0.5, cut[1] * 0.5] as const;
  const col = p[0] < cuts[0] ? 0 : p[0] < cuts[1] ? 1 : 2;
  const from = [col === 0 ? 0 : cuts[col - 1]!, row === 0 ? 0 : border] as const;
  const to = [col === 2 ? LAND.block : cuts[col], row === 0 ? border : LAND.deep] as const;
  const [work, own] = [0, 1].map((i) => sheet.at(px + col * PATCH.plot + i, py + half * 2 + row));
  return { turned, half, row, col, p, from, to, work: work!, own: own! };
}

describe('which plot a character is on', () => {
  it('is what the twin of these lines says', () => {
    for (const line of [
      'vec2 meters = u_meterOrigin + (at + u_shift) / u_cell * u_meterStep;',
      `vec2 land = meters + ${LAND.sway}.0 * sin(meters.yx * ${(2 * Math.PI) / LAND.swell} + vec2(${LAND.phase.join(', ')}));`,
      `vec2 block = floor(land / ${LAND.block});`,
      `vec2 p = land - block * ${LAND.block};`,
      `ivec2 patch_ = ((ivec2(block) + ${LAND.around}) % ${LAND.around}) * ivec2(${PATCH.cols}, ${PATCH.rows});`,
      `ivec4 cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, 0));`,
      'bool turned = cut.a > 127;',
      'if (turned) { p = p.yx; wide = wide.yx; }',
      `int half_ = p.y < ${LAND.deep} ? 0 : 1;`,
      `p.y -= float(half_) * ${LAND.deep};`,
      `cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2));`,
      'float border = float(cut.b) * 0.5;',
      'int row = p.y < border ? 0 : 1;',
      `if (row == 1) cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2 + 1));`,
      'vec2 cuts = vec2(cut.rg) * 0.5;',
      'int col = p.x < cuts.x ? 0 : p.x < cuts.y ? 1 : 2;',
      `ivec2 texel = patch_ + ivec2(col * ${PATCH.plot}, half_ * 2 + row);`,
      'ivec4 work = bytes(texel), own = bytes(texel + ivec2(1, 0));',
      'worked(p - from, to - from, work.g & 3, bvec2(work.g & 4, work.g & 8), float(work.g >> 4),',
      'float(work.b * 256 + work.a) / 65535.0, grain, rough);',
      'int look = done ? work.r >> 4 : work.r & 15;',
    ])
      expect(main).toContain(line);
  });

  it('is the plot that whoever works there is on, turned or not, on every side of the anchor', () => {
    const farms = farmsOn(150);
    const sheet = new Sheet();
    const sides = new Set<string>();
    const wrong: string[] = [];
    let checked = 0;
    for (let i = 0; i < 6000; i++) {
      const farm = farms.at(
        Math.floor((sample(1, i, 1) - 0.5) * 400),
        Math.floor((sample(1, i, 2) - 0.5) * 400),
        i & 1 ? 1 : 0,
      );
      const inside: Spot = [sample(1, i, 3) * LAND.block, sample(1, i, 4) * LAND.deep];
      const plot = farm.plots.find(({ at, size }) =>
        inside.every((v, axis) => v >= at[axis]! && v < at[axis]! + size[axis]!),
      )!;
      // Right on a dike either side will do.
      const edge = Math.min(
        ...inside.map((v, axis) => Math.min(v - plot.at[axis]!, plot.at[axis]! + plot.size[axis]! - v)), // prettier-ignore
      );
      if (edge < 0.02) continue;
      const both = ([0, 1] as const).map((half) => farms.at(...farm.block, half)) as [Farm, Farm];
      const name = (of: Farm, { row, col }: typeof plot) => of.half * 6 + row * 3 + col + 1;
      sheet.put(
        farm.block,
        packBlock(both, (of, at) => ({ before: 0, after: 0, front: 0, corner: [false, false], lane: 1, done: name(of, at) / 65535 })), // prettier-ignore
      );
      // As the corner of the screen is wrapped round the sky, and the rest goes on from there.
      const [x, y] = fromLand(inFarm(farm, inside));
      const corner = [x - sample(1, i, 5) * 2000, y - sample(1, i, 6) * 1200] as const;
      const round = (v: number) => ((v % SKY.wrap) + SKY.wrap) % SKY.wrap;
      const found = lookUp(sheet, [round(corner[0]) + x - corner[0], round(corner[1]) + y - corner[1]]); // prettier-ignore
      const id = found.work[2] * 256 + found.work[3];
      const off = Math.hypot(found.p[0] - inside[0], found.p[1] - inside[1]);
      if (id !== name(farm, plot) || found.own[3] !== 255 || off > 0.01)
        wrong.push([...farm.block, ...inside, id, off].join(' '));
      // And how large it is, for the work's sake.
      if (found.from.some((v, axis) => v !== plot.at[axis]) || found.to.some((v, axis) => Math.abs(v - plot.at[axis]! - plot.size[axis]!) > 1e-9)) wrong.push([...farm.block, ...found.from, ...found.to].join(' ')); // prettier-ignore
      sides.add(`${farm.turned} ${farm.block[0] < 0} ${farm.block[1] < 0} ${farm.half}`);
      checked++;
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(5500);
    expect(sides.size).toBe(16);
  });

  it('goes on over the edge of the texture and of the ground, block by block', () => {
    // From just left of the anchor to well past where the sky wraps round.
    for (let i = -1; i < LAND.around + 40; i++)
      for (const j of [-1, 0, 3, LAND.around - 1, LAND.around]) {
        const at = [i, j].map((v) => (v + LAND.around) % LAND.around);
        for (const round of [-1, 0, 2])
          expect(placeOf([i + round * LAND.around, j - round * LAND.around])).toEqual([at[0]! * PATCH.cols, at[1]! * PATCH.rows]); // prettier-ignore
      }
  });

  it('has the ground change right where they work, on farms that run either way', () => {
    for (const turned of [false, true])
      for (const job of ['plow', 'plant', 'reap'] as const) {
        const farms = farmsOn(150);
        let nth = 0;
        let farm = farmWith(job, nth, farms);
        while (farm.turned !== turned) farm = farmWith(job, ++nth, farms);
        const both = ([0, 1] as const).map((half) => farms.at(...farm.block, half)) as [Farm, Farm];
        let seen = 0;
        for (let time = 0; time < 6000; time += 133) {
          const { turn, done, rests } = shiftOf(farm, job, time);
          if (rests !== undefined || done === 0) continue;
          const plot = farm.order[turn]!;
          const looks = (of: Farm, at: typeof plot): PlotLook =>
            plotLook(of, at, isToil(of.job) ? of.order.indexOf(at) : -1, time);
          const sheet = new Sheet();
          sheet.put(farm.block, packBlock(both, looks));
          const { at, way, along } = laneAt(plot.size, WORK[job].lane, looks(farm, plot).corner, done); // prettier-ignore
          if (along < 0.3 || along > plot.size[0] - 0.3) continue;
          const lookAt = (far: number) => {
            const there: Spot = [plot.at[0] + at[0] + way * far, plot.at[1] + at[1]];
            const ground = fromLand(inFarm(farm, there)).map((v) => ((v % SKY.wrap) + SKY.wrap) % SKY.wrap); // prettier-ignore
            const { p, from, to, work } = lookUp(sheet, ground as [number, number]);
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
            return is ? work[0] >> 4 : work[0] & 15;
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
    // Everything that is laid out by meters repeats with it: noise by whole cells, the sway by whole swells.
    expect(SKY.wrap / LAND.swell).toBe(16);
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
    expect(main).toContain(`float ends = min(p.x, ${LAND.block} - p.x), sides = min(p.y, ${LAND.deep} - p.y);`); // prettier-ignore
    expect(main).toContain('vec2 reach_ = 0.5 * wide;');
    // The land sways across the way a row of characters runs, never along it, so along a row they stay as
    // far apart as they are, and half of one to either side of an edge is always just one.
    for (let i = 0; i < 200; i++) {
      const [x, y] = [sample(2, i, 1) * 9000, sample(2, i, 2) * 9000];
      const [here, right, below] = [toLand([x, y]), toLand([x + 0.31, y]), toLand([x, y + 0.5])];
      expect(right[0] - here[0]).toBeCloseTo(0.31, 9);
      expect(below[1] - here[1]).toBeCloseTo(0.5, 9);
      // And from one row to the next an edge moves by less than a character.
      expect(Math.abs(below[0] - here[0]) / 0.31).toBeLessThan(0.5);
      expect(Math.abs(right[1] - here[1]) / 0.5).toBeLessThan(0.5);
    }
  });
});

describe('its text', () => {
  /** The branches that choose a character by what covers the plot, in turn. */
  const branches = [...main.matchAll(/\n {2}(?:\} else )?if \((look == [^{]*?|wet|tall)\) \{/g)].map(([, on]) => on!); // prettier-ignore
  const branchOf = (look: number) => {
    const named = [...main.matchAll(/bool (rice|wet|tall) = (look [^;]+);/g)];
    expect(named).toHaveLength(3);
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
    for (const upright of 'iIlLjJtTYfFhnrP!?1&%#@') expect(used, upright).not.toContain(upright);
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

it('finds a farm by its own coordinates as the twin does', () => {
  // `ofFarm` and the shader's swizzle are the same turn.
  const farms = farmsOn(150);
  for (let i = 0; i < 40; i++) {
    const farm = farms.at(i, 3, 1);
    const [u, v] = inFarm(farm, [10, 5]);
    const [x, y] = [u - farm.block[0] * LAND.block, v - farm.block[1] * LAND.block];
    const p = farm.turned ? [y, x] : [x, y];
    const [along, across] = ofFarm(farm, [u, v]);
    expect(p[0]).toBeCloseTo(along, 9);
    expect(p[1]! - LAND.deep).toBeCloseTo(across, 9);
  }
});
