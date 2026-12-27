import { PEDDLER_SERVINGS, type PeddlerServing } from '@atlas/shared';
import { expect, it } from 'vitest';
import { VEHICLES, type CraftType } from '../life/vehicles';
import { LETTERS } from '../shaders/ascii';
import {
  ARTS,
  artsOf,
  artStamp,
  craftStamp,
  eyed,
  facingsOf,
  figuresOf,
  lamped,
  FACINGS,
  FLOCKING,
  layered,
  Role,
  sizesOf,
  type Art,
  type FigureName,
  type Stamp,
  trailed,
} from './stamps';

const lines = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) =>
      String.fromCharCode(cells[(row * cols + col) * 2]! || 32),
    ).join(''),
  );
const roleAt = ({ cols, cells }: Stamp, col: number, row: number) =>
  cells[(row * cols + col) * 2 + 1]!;
/** Sizes of a character on the ground, m, from the closest zoom to a far one. */
const sizes = [
  [0.29, 0.47],
  [0.51, 0.87],
  [1.02, 1.6],
  [3.5, 5.8],
] as const;
const letters = new Set(LETTERS);
const crafts = Object.keys(VEHICLES) as CraftType[];

/** Only the map's characters, with a margin of nothing but cleared ground around them. */
const expectSound = (stamp: Stamp) => {
  const { cols, rows, cells } = stamp;
  expect(cells.length).toBe(cols * rows * 2);
  let drawn = 0;
  const wrong: string[] = [];
  for (let i = 0; i < cols * rows; i++) {
    const [glyph, role] = [String.fromCharCode(cells[i * 2]!), cells[i * 2 + 1]!];
    const edge = i < cols || i >= cols * (rows - 1) || i % cols === 0 || i % cols === cols - 1;
    if (edge ? role > Role.clear : role > Role.food && role !== Role.reverse && role !== Role.flash)
      wrong.push(`${role} at ${i}`);
    if (role && !letters.has(glyph)) wrong.push(glyph);
    if (role > Role.clear) drawn++;
  }
  expect(wrong).toEqual([]);
  expect(drawn).toBeGreaterThan(0);
};

it('draws every craft, turned any way, from its plan in the characters of the map', () => {
  for (const craft of crafts)
    for (const size of sizes)
      for (const angle of [0, 0.4, 2.2, -1.57])
        expectSound(craftStamp(craft, 0, angle, size, true));
});

it('knows the left headlight of a vehicle from the right one, for as long as both show', () => {
  const wrong: string[] = [];
  for (const craft of ['jeepney', 'car', 'truck', 'dumptruck', 'container'] as const)
    for (const [wide, tall] of [[0.1, 0.17], ...sizes.slice(0, 2), [0.88, 1.45]] as const)
      for (let turn = 0; turn < 16; turn++) {
        const angle = (turn / 16) * 2 * Math.PI;
        const stamp = craftStamp(craft, 0, angle, [wide, tall]);
        for (let row = 0; row < stamp.rows; row++)
          for (let col = 0; col < stamp.cols; col++) {
            const role = roleAt(stamp, col, row);
            if (role !== Role.head && role !== Role.head + 1) continue;
            const [x, y] = [(col + 0.5 - stamp.cols / 2) * wide, (row + 0.5 - stamp.rows / 2) * tall]; // prettier-ignore
            const right = y * Math.cos(angle) - x * Math.sin(angle);
            if (Math.abs(right) > 0.5 && right > 0 !== role > Role.head)
              wrong.push(`${craft} ${wide} ${turn}`);
          }
      }
  expect(wrong).toEqual([]);
});

it('tells a fire truck from the other long ones by its ladder, its light bar and its white cab', () => {
  const marks = (craft: CraftType, size: readonly [number, number], angle = 0) => {
    const { cols, rows, cells } = craftStamp(craft, 0, angle, size);
    return Array.from({ length: cols * rows }, (_, i) => {
      const [glyph, role] = [String.fromCharCode(cells[i * 2]!), cells[i * 2 + 1]!];
      return { glyph, role, col: i % cols, row: Math.floor(i / cols) };
    }).filter(({ role }) => role > Role.clear);
  };
  /** Which halves of the light bar are to be seen. */
  const halves = (size: readonly [number, number], angle?: number) =>
    new Set(
      marks('firetruck', size, angle).flatMap(({ role }) =>
        role === Role.beacon || role === Role.beacon + 1 ? [role] : [],
      ),
    ).size;
  for (const size of [...sizes.slice(0, 3), [0.72, 1.23], [1.74, 2.9]] as const) {
    const [truck, ...others] = (['firetruck', 'truck', 'garbagetruck', 'bus'] as const).map(
      (craft) => marks(craft, size),
    );
    // Rungs evenly apart along its back, at any size.
    const rungs = [...new Set(truck!.filter(({ glyph, role }) => glyph === '|' && role === Role.pale).map(({ col }) => col))]; // prettier-ignore
    const steps = new Set(rungs.slice(1).map((col, i) => col - rungs[i]!));
    expect(rungs.length, String(size)).toBeGreaterThan(size[0] < 1.1 ? 1 : 0);
    expect(steps.size, String(size)).toBeLessThan(2);
    // Both of its lamps are in view, whichever way it goes, as long as there is room for two.
    const up = size[0] < 1.5 ? 2 : 1;
    expect([0, 1, 2, 3].map((turn) => halves(size, (turn * Math.PI) / 2))).toEqual([2, up, 2, up]);
    for (const other of others)
      expect(other.some(({ role }) => role >= Role.beacon && role < Role.crown)).toBe(false);
    expect(truck!.filter(({ role }) => role === Role.pale).length).toBeGreaterThan(0);
  }
  // Two reels of hose at its tail, up close.
  const reels = marks('firetruck', sizes[0]).filter(({ role }) => role === Role.crown);
  expect(new Set(reels.map(({ glyph }) => glyph))).toEqual(new Set(['O']));
  expect(Math.max(...reels.map(({ col }) => col))).toBeLessThan(6);
  // From afar it is a red mark with a lamp.
  expect(marks('firetruck', [4.92, 8.21]).map(({ glyph }) => glyph)).toEqual(['[', '*']);
});

it('keeps the load a truck has while it turns', () => {
  const roles = (size: (typeof sizes)[number], look: number, angle: number) => {
    const { cells } = craftStamp('truck', look, angle, size);
    return new Set(cells.filter((_, i) => i % 2));
  };
  for (const size of sizes)
    for (const look of [0, 1, 3]) {
      const loaded = [0, 0.4, 0.8, 1.2, Math.PI / 2].map((angle) => roles(size, look, angle).has(Role.crown)); // prettier-ignore
      expect(new Set(loaded).size, `${size.join(' by ')}, load ${look}`).toBe(1);
    }
});

it('lights a blinker front and rear, beside the vehicle on the side it turns to', () => {
  const tall = sizes[0][1] / sizes[0][0];
  for (const [angle, side] of [
    [0, 'right'],
    [0, 'left'],
    [-Math.PI / 2, 'right'],
    [-Math.PI / 4, 'left'],
    [Math.PI, 'left'],
  ] as const) {
    const lit = lamped(craftStamp('car', 0, angle, sizes[0]), angle, tall, { [side]: true });
    expectSound(lit);
    const found: [number, number][] = [];
    let least = Infinity,
      most = -Infinity;
    for (let i = 0; i < lit.cols * lit.rows; i++) {
      const role = lit.cells[i * 2 + 1]!;
      const x = (i % lit.cols) - (lit.cols - 1) / 2,
        y = (Math.floor(i / lit.cols) - (lit.rows - 1) / 2) * tall;
      const along = x * Math.cos(angle) + y * Math.sin(angle),
        right = y * Math.cos(angle) - x * Math.sin(angle);
      if (role === Role.signal) found.push([along, side === 'right' ? right : -right]);
      else if (role > Role.clear) [least, most] = [Math.min(least, along), Math.max(most, along)];
    }
    expect(found).toHaveLength(2);
    const [rear, front] = found.sort((a, b) => a[0] - b[0]);
    expect(front![0] - rear![0]).toBeGreaterThan((most - least) * 0.5);
    for (const [, out] of found) expect(out).toBeGreaterThan(0);
  }
});

/** Which cells of a stamp have a role that passes, as `[col, row, character]`. */
const having = ({ cols, rows, cells }: Stamp, which: (role: number) => boolean) =>
  Array.from({ length: cols * rows }, (_, i) => i)
    .filter((i) => which(cells[i * 2 + 1]!))
    .map((i) => [i % cols, Math.floor(i / cols), String.fromCharCode(cells[i * 2]!)] as const);

it('lights the whole rear edge as it brakes, and the road right behind it', () => {
  for (const size of sizes.slice(0, 3)) {
    const plain = craftStamp('car', 0, 0, size);
    const lit = lamped(plain, 0, size[1] / size[0], { brake: true });
    expectSound(lit);
    const lamps = having(lit, (role) => role === Role.brake);
    const rear = Math.min(...having(lit, (role) => role > Role.clear).map(([col]) => col));
    expect(lamps.length).toBeGreaterThan(0);
    expect(lamps.map(([col]) => col)).toEqual(lamps.map(() => rear));
    expect(lamps[0]![2] + lamps.at(-1)![2]).toBe('##');
    expect(lamps.slice(1, -1).every(([, , glyph]) => glyph === '=')).toBe(true);
    const road = having(lit, (role) => role === Role.clear).filter(([, , glyph]) => glyph !== ' ');
    expect(road).toEqual(lamps.map(([col, row]) => [col - 1, row, ':']));
    expect(having(lit, (role) => role === Role.tail || role === Role.tail + 1)).toEqual([]);
  }
});

it('lights its two front corners as its headlights blink, and the road right before them', () => {
  for (const craft of ['car', 'jeepney', 'truck'] as const)
    for (const size of sizes.slice(0, 3)) {
      const plain = craftStamp(craft, 0, 0, size);
      const lit = lamped(plain, 0, size[1] / size[0], { flash: true });
      expectSound(lit);
      const lamps = having(lit, (role) => role === Role.flash);
      expect(lamps.length).toBeGreaterThan(0);
      expect(lamps.length).toBeLessThanOrEqual(2);
      expect(new Set(lamps.map(([, , glyph]) => glyph))).toEqual(new Set('*'));
      const road = having(lit, (role) => role === Role.clear).filter(
        ([, , glyph]) => glyph !== ' ',
      );
      expect(road).toEqual(lamps.map(([col, row]) => [col + 1, row, '+']));
      // The rest of it is as it was.
      const body = (stamp: Stamp) => having(stamp, (role) => role > Role.clear).length;
      expect(body(lit)).toBe(body(plain));
    }
});

it('keeps the load of a truck and the racks of a jeepney out of the way of their brake lamps', () => {
  for (const [craft, look] of [
    ['truck', 0],
    ['truck', 3],
    ['jeepney', 0],
  ] as const)
    for (const size of sizes.slice(0, 3)) {
      const lit = lamped(craftStamp(craft, look, 0, size), 0, size[1] / size[0], { brake: true });
      const rear = Math.min(...having(lit, (role) => role > Role.clear).map(([col]) => col));
      const [end, lamps] =
        [(role: number) => role > Role.clear, (role: number) => role === Role.brake] // prettier-ignore
          .map((which) => having(lit, which).filter(([col]) => col === rear).length);
      expect(lamps, `${craft} ${look} ${size[0]} m`).toBe(end);
    }
});

it('has two of the crew ride at the back of a garbage truck, or bags in it while it is open', () => {
  for (const size of sizes.slice(0, 3))
    for (let turn = 0; turn < 8; turn++) {
      const angle = (turn * Math.PI) / 4;
      const [shut, open] = [0, 1].map((look) => craftStamp('garbagetruck', look, angle, size));
      const label = `${size[0]} m, ${turn}`;
      const heads = (stamp: Stamp) =>
        having(stamp, (role) => role === Role.crown).map(([, , glyph]) => glyph);
      // One line of characters has room for one.
      const riders = ['', '@', '@@'][Math.min(2, shut!.rows - 2)]!;
      const drawn = size[0] < 0.9 ? riders : riders.replaceAll('@', 'o');
      expect(heads(shut!).join(''), label).toBe(drawn);
      const bags = having(open!, () => true).filter(([, , glyph]) => glyph === '&');
      expect(bags.length, label).toBeGreaterThanOrEqual(riders.length);
      // Up close they stay there as it brakes; smaller, its whole rear is those two characters.
      if (size[0] > 0.9) continue;
      const lit = lamped(shut!, angle, size[1] / size[0], { brake: true, left: true, right: true });
      expect(heads(lit).join(''), label).toBe(drawn);
      expect(having(lit, (role) => role === Role.brake).length, label).toBeGreaterThan(0);
    }
});

it('gives whoever sits or stands on a craft a shoulder on both sides of the head, from close by', () => {
  const crafts = [
    ['rowboat', 0, 1],
    ['motorboat', 0, 1],
    ['banca', 0, 1],
    ['jeepney', 2, 2],
    ['garbagetruck', 0, 2],
  ] as const;
  for (const [craft, look, least] of crafts) {
    const near = lines(craftStamp(craft, look, Math.PI / 2, sizes[0])).join('\n');
    expect(near.match(/8@8/g)?.length, craft).toBeGreaterThanOrEqual(least);
    expect(near.replaceAll('8@8', ''), craft).not.toContain('@');
    expect(lines(craftStamp(craft, look, Math.PI / 2, sizes[1])).join(''), craft).not.toContain(
      '8',
    );
  }
  // On its way to the right there is room for one behind them too.
  expect(
    lines(craftStamp('garbagetruck', 0, 0, sizes[0]))
      .join('\n')
      .match(/8@8/g),
  ).toHaveLength(2);
  // Its bags have none.
  expect(lines(craftStamp('garbagetruck', 1, 0, sizes[0])).join('')).not.toContain('8');
});

it('never turns a vehicle red all over as it brakes, however few characters it has', () => {
  const red: string[] = [];
  for (const craft of ['car', 'motorcycle', 'tricycle', 'jeepney', 'bus', 'truck'] as const)
    for (const wide of [1, 1.4, 1.8, 2.2, 3.5])
      for (let turn = 0; turn < 16; turn++) {
        const angle = (turn * Math.PI) / 8;
        const plain = craftStamp(craft, 0, angle, [wide, wide * 1.65]);
        const lit = lamped(plain, angle, 1.65, { brake: true });
        const body = having(lit, (role) => role > Role.clear);
        const lamps = having(lit, (role) => role === Role.brake).length;
        if (lamps === body.length || (body.length > 1 && !lamps)) red.push(`${craft} ${wide} ${turn}`); // prettier-ignore
      }
  expect(red).toEqual([]);
});

it('has a white lamp at each rear corner as it backs up, on what is large enough to have a rear', () => {
  for (const [row, size] of sizes.entries())
    for (let turn = 0; turn < 16; turn++) {
      const angle = (turn * Math.PI) / 8;
      const plain = craftStamp('car', 0, angle, size);
      const lit = lamped(plain, angle, size[1] / size[0], { reverse: true });
      expectSound(lit);
      const body = having(lit, (role) => role > Role.clear);
      const lamps = having(lit, (role) => role === Role.reverse);
      // It keeps its shape, and the rest of its colors.
      expect(body).toHaveLength(having(plain, (role) => role > Role.clear).length);
      expect(lamps.length).toBe(body.length < 2 ? 0 : row < 2 ? 2 : Math.max(1, lamps.length));
      expect(lamps.length).toBeLessThan(Math.max(2, body.length));
      for (const [col, row, glyph] of lamps) {
        expect(glyph).toBe('*');
        const [x, y] = [col - (lit.cols - 1) / 2, ((row - (lit.rows - 1) / 2) * size[1]) / size[0]];
        expect(x * Math.cos(angle) + y * Math.sin(angle)).toBeLessThanOrEqual(0);
      }
    }
  // Its light falls on the road, in a character of its own.
  const road = having(
    lamped(craftStamp('car', 0, 0, sizes[0]), 0, sizes[0][1] / sizes[0][0], { reverse: true }),
    (role) => role === Role.clear,
  ).filter(([, , glyph]) => glyph !== ' ');
  expect(road.map(([, , glyph]) => glyph)).toEqual(['.', '.']);
});

it('has small tail lamps on a tricycle, heavy ones as it brakes', () => {
  const [wide, tall] = sizes[0];
  const body = artStamp([
    ['####', 'pppp'],
    ['####', 'pppp'],
  ]);
  const behind = lamped(body, 0, tall / wide, { tails: 2 });
  expect(having(behind, (role) => role >= Role.tail && role <= Role.tail + 1)).toEqual([
    [2, 2, ':'],
    [2, 3, ':'],
  ]);
  const brakes = having(lamped(body, 0, tall / wide, { brake: true, tails: 2 }), (role) => role === Role.brake); // prettier-ignore
  expect(brakes.map(([, , glyph]) => glyph)).toEqual(['#', '#']);
});

it('blinks once in front from further away, where its own corner turns amber too', () => {
  const size = sizes[2];
  for (const side of ['left', 'right'] as const) {
    const lit = lamped(craftStamp('car', 0, 0, size), 0, size[1] / size[0], { [side]: true, ends: 1 }); // prettier-ignore
    const amber = having(lit, (role) => role === Role.signal);
    expect(amber).toHaveLength(2);
    const [lamp, corner] = [...amber].sort((a, b) => +(b[2] === '*') - +(a[2] === '*'));
    expect(lamp![2]).toBe('*');
    expect(side === 'left' ? lamp![1] < corner![1] : lamp![1] > corner![1]).toBe(true);
    const front = Math.max(...having(lit, (role) => role > Role.clear).map(([col]) => col));
    expect(front - corner![0]).toBeLessThan(2);
  }
});

it('draws a craft at its real size', () => {
  for (const craft of ['car', 'jeepney', 'bus', 'truck'] as const) {
    const [wide, tall] = sizes[0];
    const { length, width } = VEHICLES[craft];
    const across = craftStamp(craft, 0, 0, sizes[0]);
    expect(across.cols - 2).toBe(Math.round(length / wide));
    expect(across.rows - 2).toBe(Math.round(width / tall));
    const up = craftStamp(craft, 0, -Math.PI / 2, sizes[0]);
    expect(up.cols - 2).toBe(Math.round(width / wide));
    expect(up.rows - 2).toBe(Math.round(length / tall));
  }
});

it('has the lamps of a craft at its corners: white ahead, red behind', () => {
  const right = craftStamp('bus', 0, 0, sizes[0]);
  const [last, bottom] = [right.cols - 2, right.rows - 2];
  expect([roleAt(right, last, 1), roleAt(right, last, bottom)]).toEqual([Role.head, Role.head + 1]);
  expect([roleAt(right, 1, 1), roleAt(right, 1, bottom)]).toEqual([Role.tail, Role.tail + 1]);
  // Turned round, its left is at the bottom.
  const left = craftStamp('bus', 0, Math.PI, sizes[0]);
  expect([roleAt(left, 1, bottom), roleAt(left, 1, 1)]).toEqual([Role.head, Role.head + 1]);
});

it('leaves foam behind a boat, and only behind it', () => {
  const [still, moving] = [false, true].map((wake) => craftStamp('rowboat', 0, 0, sizes[0], wake));
  expect(lines(still!).join('')).not.toContain('~');
  const wake = lines(moving!).join('\n');
  expect(wake).toContain('~');
  for (const line of wake.split('\n'))
    if (line.includes('~') && line.includes('>'))
      expect(line.lastIndexOf('~')).toBeLessThan(line.indexOf('>'));
});

it('gives a boat under way two crests that part, and oars that row', () => {
  const [ahead, behind] = [0, 1].map((stroke) =>
    lines(craftStamp('rowboat', 0, 0, sizes[0], true, stroke)),
  );
  const crest = (col: number) => ahead!.findIndex((line) => line[col] === '~');
  expect(crest(2)).toBeGreaterThan(0);
  expect(crest(2)).toBeLessThan(crest(6));
  const blade = (rows: string[]) => rows.find((line) => line.includes('0'))!.indexOf('0');
  expect(blade(ahead!)).toBeGreaterThan(blade(behind!));
});

it('draws both sides of a craft the same, each part of it told apart', () => {
  for (const craft of ['car', 'jeepney', 'bus', 'truck', 'ambulance', 'coach'] as const) {
    const rows = lines(craftStamp(craft, 0, 0, sizes[0])).slice(1, -1);
    const other = [...rows].reverse().map(
      (line) =>
      line.replace(/[\\/]/g, (g) => (g === '/' ? '\\' : '/')).replace(/[-_]/g, '-').replace(/v/g, '^').replaceAll('"', "'"), // prettier-ignore
    );
    expect(other[1], craft).toBe(rows[1]);
    expect(new Set(rows.join('')).size, craft).toBeGreaterThan(5);
  }
});

it('lights what faces the upper left of a craft, whichever way it heads', () => {
  for (const angle of [0, 1.57, 2.2, -2.5]) {
    const { cols, rows, cells } = craftStamp('car', 0, angle, sizes[0]);
    const middle = (role: Role) => {
      let [sum, n] = [0, 0];
      for (let i = 0; i < cols * rows; i++)
        if (cells[i * 2 + 1] === role) [sum, n] = [sum + (i % cols) * 0.3 + Math.floor(i / cols) * 0.5, n + 1]; // prettier-ignore
      return sum / n;
    };
    expect(middle(Role.lit)).toBeLessThan(middle(Role.shade));
  }
});

/** What a craft is once it is one character, heading right, down, left and up. */
const single = (craft: CraftType, size: readonly [number, number]) =>
  [0, 1, 2, 3]
    .map((quarter) => lines(craftStamp(craft, 0, (quarter * Math.PI) / 2, size)))
    .map((rows) => rows.join('').replaceAll(' ', ''))
    .join(' ');

it('marks a craft far away with one character, and never as somebody on foot', () => {
  expect(single('car', [6, 10])).toBe('0 0 0 0');
  expect(single('motorcycle', sizes[3])).toBe('> v < ^');
  // The motorcycle is the stem, and its cab the bowl on the right of it.
  expect(single('tricycle', sizes[3])).toBe('d q p b');
  expect(single('tricycle', [6, 10])).toBe('0 0 0 0');
  for (const craft of crafts)
    for (const size of [sizes[3], [6, 10], [9, 15]] as const)
      expect(single(craft, size)).not.toMatch(/(^| )o( |$)/);
});

it('rounds the front of a small vehicle, so one sees which way it drives', () => {
  expect(single('car', [2.4, 4])).toBe('[) 0 (] 0');
  expect(single('jeepney', [2.4, 4])).toBe('[#) nv (#] ^u');
  // A coach is coupled at both ends: it goes on ahead of it.
  for (const size of [
    [2.4, 4],
    [6, 10],
  ] as const)
    // prettier-ignore
    expect(single('coach', size)).not.toMatch(/[()^v]/);
});

it('trails the color of a vehicle far away along the street behind it', () => {
  const rows = (angle: number) =>
    lines(trailed(craftStamp('car', 0, angle, [6, 10]), angle, 10 / 6));
  const shape = (angle: number) => rows(angle).filter((row) => row.trim());
  expect(shape(0).map((row) => row.trim())).toEqual(['--0']);
  expect(shape(Math.PI).map((row) => row.trim())).toEqual(['0--']);
  expect(shape(-Math.PI / 2).map((row) => row.trim())).toEqual(['0', '|', '|']);
  // Its middle is where it was.
  const { cols, rows: tall } = trailed(craftStamp('car', 0, 0, [6, 10]), 0, 10 / 6);
  expect(rows(0)[(tall - 1) / 2]![(cols - 1) / 2]).toBe('0');
});

it('has every drawing by hand in full, and says what each character of it is', () => {
  for (const [name, sizes] of Object.entries(ARTS as Record<FigureName, Art[][]>)) {
    const facings = facingsOf(name as FigureName);
    // A stall's are what it sells: it looks the same whichever way it faces.
    for (const arts of name === 'cart' ? [] : sizes)
      if (arts.length >= facings) expect(arts.length % facings, name).toBe(0);
  }
  for (const art of Object.values(ARTS as Record<string, Art[][]>).flat(2)) {
    const wide = art[0]![0].length;
    for (const line of art) {
      expect(line).toHaveLength(2);
      const [glyphs, roles] = line;
      expect([glyphs.length, roles.length], glyphs).toEqual([wide, wide]);
      expect([...roles].map((role) => role === ' ')).toEqual([...glyphs].map((g) => g === ' '));
    }
    for (const turn of [0, 1, 2, 3]) expectSound(artStamp(art, turn));
  }
});

it('draws what people have from a vendor from above: round, or a stick along the way they face', () => {
  const held = (name: PeddlerServing) =>
    ARTS[name].map((arts) =>
      arts.map((art) =>
        art
          .map(([glyphs]) => glyphs)
          .join('')
          .trim(),
      ),
    );
  const all = PEDDLER_SERVINGS.map((name) => [name, held(name)] as const);
  expect(Object.fromEntries(all.map(([name, sizes]) => [name, sizes[0]]))).toEqual({
    cup: ['O', 'O', 'O'],
    cone: ['%', '%', '%'],
    stick: ['-', '|', '/'],
    egg: ['0', '0', '0'],
  });
  // The same at every size that has a hand, in the place of a candle, which is before the chest.
  for (const [name, sizes] of all) {
    expect(sizes).toEqual(Array(4).fill(sizes[0]));
    expect(ARTS[name][0]!.map((art) => art.map(([, role]) => role.replace('e', 'L')))).toEqual(
      ARTS.candle[0]!.map((art) => art.map(([, role]) => role)),
    );
  }
});

it('shows the wheels of a cart on both of its sides, as they are from above', () => {
  for (const name of ['box-cart', 'fry-cart', 'flatbed-cart'] as const) {
    const [right, up, between] = ARTS[name][0]!.map((art) => art.map(([, roles]) => roles));
    const wheels = (roles: string) => [...roles].filter((role) => role === 'w').length;
    expect([right![0]!, right!.at(-1)!].map(wheels), name).toEqual([2, 2]);
    for (const roles of [...up!, ...between!.slice(0, -1).map((line) => line.trim())])
      expect(roles[0] === 'w', name).toBe(roles.at(-1) === 'w');
    expect(up!.filter((roles) => roles[0] === 'w')).toHaveLength(2);
  }
});

it('draws people from above: a head between two shoulders, across the way they walk', () => {
  // The right of whoever walks right is below them, and of whoever walks up is to their right.
  const shoulders = [
    [0, 1],
    [1, 0],
    [1, 1],
  ] as const;
  for (const name of [
    'adult',
    'idle',
    'child',
    'child-idle',
    'haul',
    'seated',
    'drum',
    'bugle',
  ] as const)
    // prettier-ignore
    for (const arts of ARTS[name].filter((all) => all.length >= FACINGS))
      arts.forEach((art, i) => {
        // From afar a child is no more than one row, whichever way.
        if (art.length === 1) return;
        const roles = art.map(([, line]) => line);
        // A hand is an o as well, and so is a shoe.
        const heads = art.flatMap(([glyphs], y) => [...glyphs].flatMap((g, x) => (/[@o]/.test(g) && (!'sw'.includes(roles[y]![x]!) || !roles.join('').includes('c')) ? [[x, y] as const] : []))); // prettier-ignore
        expect(heads).toHaveLength(1);
        const [x, y] = heads[0]!;
        const [dx, dy] = shoulders[Math.floor((i * FACINGS) / arts.length)]!;
        // One on the diagonal leans: its shoulders are to its sides, or a row off.
        const sides = dx && dy ? [[1, 0]] : [[dx, dy]];
        for (const [sx, sy] of sides as [number, number][])
          for (const side of [-1, 1])
            expect('pld', `${name} ${i}`).toContain(roles[y + side * sy]?.[x + side * sx]);
      });
});

it('has a head in the middle of whoever walks or waits, so it stays put from step to step', () => {
  for (const name of ['adult', 'idle', 'child', 'child-idle', 'haul', 'seated'] as const)
    for (const art of ARTS[name].slice(0, 2).flat()) {
      const [cols, rows] = [art[0]![0].length, art.length];
      expect([cols % 2, rows % 2]).toEqual([1, 1]);
      expect(art[rows >> 1]![0][cols >> 1], name).toMatch(/[@o]/);
      expect(art[rows >> 1]![1][cols >> 1], name).toBe('c');
    }
});

it('walks in four steps, whichever way, with nothing but the body between two of them', () => {
  for (const name of ['adult', 'child'] as const)
    for (const arts of ARTS[name].slice(0, 2)) {
      expect(arts).toHaveLength(4 * FACINGS);
      for (const facing of [0, 4, 8]) {
        const [one, other, passes, again] = arts.slice(facing, facing + 4).map(String);
        expect(new Set([one, other, passes]).size).toBe(3);
        expect(again).toBe(passes);
        for (const [, roles] of arts[facing + 2]!) expect(roles).not.toContain('w');
      }
    }
});

it('lays what someone wears over them, round the same middle', () => {
  const [walks, tray]: Art[] = [
    [['-(@)-', 'spcps']],
    [
      ['[%]', 'tbt'],
      ['   ', '   '],
      [' x ', ' x '],
    ],
  ];
  expect(layered([walks!, tray!])).toEqual([
    [' [%] ', ' tbt '],
    ['-(@)-', 'spcps'],
    ['  x  ', '  x  '],
  ]);
  // What takes something away leaves the ground.
  expect(lines(artStamp(layered([walks!, [['x', 'x']]])))[1]).toBe(' -( )- ');
});

/** What each facing faces: right, up the screen and between, then finer, and from there round to the left. */
const faces = [0, 90, 45, 22.5, 67.5, 112.5, 135, 157.5];

it('points what rides the roads the way it faces, with a sidecar on its right', () => {
  for (const name of ['motorcycle', 'bicycle', 'tricycle', 'pedicab'] as const) {
    const facings = facingsOf(name);
    for (const [size, arts] of ARTS[name].entries()) {
      // All of them turn, but for the last mark.
      expect(arts.length >= facings || arts.length === 1, `${name} ${size}`).toBe(true);
      if (size > 1) continue;
      arts.forEach((art, i) => {
        const facing = Math.floor((i * facings) / arts.length);
        const { cols, cells } = artStamp(art);
        /** The middle of whatever is one of `roles`, in widths of a character, up the screen. */
        const middle = (...roles: Role[]) => {
          const all = Array.from({ length: cells.length / 2 }, (_, at) => at).filter((at) =>
            roles.includes(cells[at * 2 + 1]!),
          );
          const sum = (of: (at: number) => number) => all.reduce((n, at) => n + of(at), 0);
          return [
            sum((at) => at % cols) / all.length,
            (sum((at) => Math.floor(at / cols)) / all.length) * -1.65,
          ] as const;
        };
        const [cos, sin] = [Math.cos, Math.sin].map((of) => of((faces[facing]! * Math.PI) / 180));
        const [x, y] = middle(Role.crown);
        if (name === 'tricycle' || name === 'pedicab') {
          const [rx, ry] = middle(Role.roof);
          expect((rx - x) * sin! - (ry - y) * cos!, `${size} ${i}`).toBeGreaterThan(1.5);
        }
        // From the rider to the lamp ahead of them.
        const [ax, ay] = middle(Role.head);
        if (Number.isNaN(ax)) return;
        const off = Math.atan2(ay - y, ax - x) - (faces[facing]! * Math.PI) / 180;
        expect(Math.abs(off), `${name} ${size} ${i}`).toBeLessThan(0.25);
      });
    }
  }
});

it('keeps what rides the roads in its place as it turns', () => {
  for (const name of ['motorcycle', 'bicycle', 'tricycle', 'pedicab'] as const)
    for (const [size, arts] of ARTS[name].slice(0, 3).entries()) {
      const facings = facingsOf(name);
      /** How far the middle of a drawing is from that of its box, in widths of a character. */
      const middle = (facing: number, turn = 0) => {
        const { cols, rows, cells } = artStamp(arts[(facing * arts.length) / facings]!, turn);
        const all = Array.from({ length: cells.length / 2 }, (_, at) => at).filter(
          (at) => cells[at * 2 + 1]! > Role.clear,
        );
        const sum = (of: (at: number) => number) => all.reduce((n, at) => n + of(at), 0);
        return [
          sum((at) => (at % cols) - (cols - 1) / 2) / all.length,
          (sum((at) => Math.floor(at / cols) - (rows - 1) / 2) / all.length) * 1.65,
        ] as const;
      };
      const round = faces
        .slice(0, facings)
        .map((_, i) => i)
        .sort((a, b) => faces[a]! - faces[b]!);
      const middles = round.map((facing) => middle(facing));
      // On to the left, and there it is the first again.
      if (name === 'tricycle' || name === 'pedicab') middles.push(middle(0, 2));
      middles.slice(1).forEach(([x, y], i) => {
        const [wasX, wasY] = middles[i]!;
        expect(Math.hypot(x - wasX, y - wasY), `${name} ${size} ${i}`).toBeLessThan(1);
      });
    }
});

it('leaves whoever rides something both shoulders, whichever way it goes, and takes them off with the rider', () => {
  // From further off all of it is a mark or two.
  for (const name of ['motorcycle', 'bicycle', 'tricycle', 'pedicab'] as const)
    for (const [size, arts] of ARTS[name].slice(0, 3).entries())
      arts.forEach((art, i) => {
        const shoulders = (turn: number) =>
          lines(artStamp(art, turn)).join('').split('8').length - 1;
        for (const turn of [0, 1, 2, 3])
          expect(shoulders(turn), `${name} ${size} ${i}`).toBeGreaterThanOrEqual(2);
        expect(shoulders(12), `${name} ${size} ${i}`).toBe(0);
      });
});

it('takes the rider off a parked motorcycle', () => {
  const heads = (turn: number) =>
    ARTS.motorcycle.flatMap((facings) =>
      facings.map((art) => {
        const { cells } = artStamp(art, turn);
        return cells.filter((role, i) => i % 2 === 1 && role === Role.skin).length;
      }),
    );
  expect(heads(0).some(Boolean)).toBe(true);
  expect(heads(4).some(Boolean)).toBe(false);
});

it('turns a drawing by hand, and what its characters lean to', () => {
  const art: Art = [
    ['/(>', 'ppp'],
    [' _,', ' pp'],
  ];
  const turned = (turn: number) => lines(artStamp(art, turn)).slice(1, -1);
  expect(turned(0)).toEqual([' /(> ', '  _, ']);
  expect(turned(1)).toEqual([' <)\\ ', ' ,_  ']);
  expect(turned(2)).toEqual([` '"  `, ' <)/ ']);
  expect(turned(3)).toEqual([`  "' `, ' \\(> ']);
});

it('draws every kind of bird and of cart, and a dog and a cat, as nothing but itself', () => {
  const seen = (
    [
      'maya',
      'swallow',
      'pigeon',
      'egret',
      'bat',
      'dog',
      'cat',
      'box-cart',
      'fry-cart',
      'flatbed-cart',
    ] as const
  ).map((name) =>
    // prettier-ignore
    ARTS[name].slice(0, 2).map((arts) => lines(artStamp(arts[0]!)).join('\n')),
  );
  for (const size of [0, 1])
    expect(new Set(seen.map((sizes) => sizes[size])).size).toBe(seen.length);
  // A bird is small, but never less than three characters up close.
  for (const name of ['maya', 'swallow', 'pigeon', 'egret', 'bat'] as const)
    for (const art of ARTS[name][0]!) {
      const { cols, rows } = artStamp(art);
      expect(Math.max(cols, rows) - 2, name).toBeLessThanOrEqual(6);
      expect(
        art
          .map(([glyphs]) => glyphs)
          .join('')
          .replaceAll(' ', '').length,
      ).toBeGreaterThan(1);
    }
});

it('draws egrets and bats from straight above: they are the same on both sides of their way', () => {
  for (const name of ['egret', 'egret-sits', 'bat'] as const)
    for (const arts of ARTS[name].slice(0, 3)) {
      const steps = arts.length / FACINGS;
      for (let i = 0; i < 2 * steps; i++) {
        // But for one that preens, with its head turned to its back.
        if (name === 'egret-sits' && i % steps === 3) continue;
        const inked = arts[i]!.flatMap(([glyphs], y) =>
          [...glyphs].flatMap((glyph, x) => (glyph === ' ' ? [] : [[x, y] as const])),
        );
        // Facing right, then up: from its left to its right side.
        const across = i < steps ? 1 : 0;
        const sides = inked.map((at) => at[across]);
        const ends = Math.min(...sides) + Math.max(...sides);
        const other = inked.map(([x, y]) => (across ? [x, ends - y] : [ends - x, y]).join());
        expect(new Set(other), `${name} ${i}`).toEqual(new Set(inked.map((at) => at.join())));
      }
    }
});

it('draws a flock from straight above too: each bird is the same on both sides of its way', () => {
  for (const [glyph, looks] of Object.entries(FLOCKING))
    for (const rows of looks) {
      const inked = rows.flatMap((row, y) =>
        [...row].flatMap((mark, x) => (mark === ' ' ? [] : [[x, y] as const])),
      );
      const [right, down] = [rows[0]!.length - 1, rows.length - 1];
      // One that banks is a line across its way: `-` heads up or down, and `/` up and to the left.
      const other = inked.map(([x, y]) => {
        if ('^v-'.includes(glyph)) return [right - x, y];
        if ('><|'.includes(glyph)) return [x, down - y];
        return glyph === '/' ? [y, x] : [down - y, right - x];
      });
      expect(new Set(other.map(String)), glyph).toEqual(new Set(inked.map(String)));
      for (const row of rows)
        for (const mark of row) expect(mark === ' ' || letters.has(mark), mark).toBe(true);
    }
});

it('keeps an animal in its place while its tail, wings or legs move', () => {
  for (const name of ['dog', 'cat', 'rooster', 'hen', 'chick', 'carabao', 'flag'] as const) {
    const arts = ARTS[name][0]!;
    const steps = arts.length / FACINGS;
    arts.forEach((art, i) => {
      const first = artStamp(arts[Math.floor(i / steps) * steps]!);
      const { cols, rows } = artStamp(art);
      expect([cols, rows], `${name} ${i}`).toEqual([first.cols, first.rows]);
    });
  }
});

it('keeps a chicken no larger than a cat, and shrinks it to one character', () => {
  const inkOf = (shape: string) => shape.replace(/\s/g, '').length;
  const shapeOf = (art: Art) => art.map(([glyphs]) => glyphs.trim()).join('\n');
  const shapes = (['rooster', 'hen', 'chick'] as const).map((who) =>
    ARTS[who].map((arts, size) => {
      const steps = Math.max(1, arts.length / FACINGS);
      const cat = Math.max(...ARTS.cat[size]!.map((art) => inkOf(shapeOf(art))));
      // As it stands, whichever way it faces.
      for (const art of arts.filter((_, i) => i % steps === 0))
        expect(inkOf(shapeOf(art)), `${who} ${size}`).toBeLessThanOrEqual(cat);
      return shapeOf(arts[0]!);
    }),
  );
  for (const sizes of shapes) {
    const inked = sizes.map(inkOf);
    expect(inked).toEqual([...inked].sort((a, b) => b - a));
    expect(inked.at(-1)).toBe(1);
  }
  // At each of them the three are told apart by their shape alone.
  for (const size of [0, 1, 2, 3])
    expect(new Set(shapes.map((sizes) => sizes[size] ?? sizes.at(-1))).size).toBe(3);
});

it('has the eyes of every dog and cat shine in place of the head, and changes nothing else', () => {
  const pets = (Object.keys(ARTS) as (keyof typeof ARTS)[]).filter((name) =>
    /^(dog|cat)(-(sit|lie))?$/.test(name),
  );
  expect(pets).toHaveLength(6);
  for (const name of pets)
    for (const art of ARTS[name].flat()) {
      const plain = artStamp(art);
      const shining = eyed(plain, ':');
      const changed = [...plain.cells.keys()].filter((i) => plain.cells[i] !== shining.cells[i]);
      // One character, and what it is.
      expect(new Set(changed.map((i) => i >> 1)).size).toBe(1);
      const [at] = changed;
      expect(shining.cells[(at! & ~1) + 1]).toBe(Role.eyes);
      expect('o@,').toContain(String.fromCharCode(plain.cells[at! & ~1]!));
    }
});

it('reads figures off a sheet of text: their names, sizes and steps, blanks and all', () => {
  const text = `
$ one
 /\\ :  pa
<  > : p  p
-
o : c
=
. : p

$ two-more
: : ::
`;
  const { one, 'two-more': other, ...none } = artsOf(text);
  expect(none).toEqual({});
  expect(one).toEqual([
    [
      [
        [' /\\', ' pa'],
        ['<  >', 'p  p'],
      ],
      [['o', 'c']],
    ],
    [[['.', 'p']]],
  ]);
  // A colon is a character like any other, and what parts the two halves only between blanks.
  expect(other).toEqual([[[[':', '::']]]]);
  expect(artsOf('\nabout the sheet, and nothing in it\n')).toEqual({});
});

it('has figures of a scene go by where they are from, and turn as those of the map do', () => {
  const from = (of: string) => figuresOf<'hat'>(of, '\n$ hat\n# : p\n=\n. : p\n').hat;
  const [mine, yours] = [from('fields'), from('elsewhere')];
  // Never the same as the map's own of that name, nor as another scene's.
  expect([mine.key, yours.key]).toEqual(['fields:hat', 'elsewhere:hat']);
  expect(sizesOf(mine)).toBe(mine.sizes);
  expect(sizesOf(mine)).not.toBe(sizesOf('hat'));
  expect(sizesOf(mine)).toHaveLength(2);
  expect(facingsOf(mine)).toBe(FACINGS);
  expect(facingsOf({ ...mine, key: 'tricycle' })).toBe(FACINGS);
});

it('keeps the light at the top left of whoever heads down or to the left', () => {
  const person: Art = [
    [' 8 ', ' l '],
    ['8@8', 'lcd'],
    [' 8 ', ' d '],
  ];
  for (let turn = 0; turn < 4; turn++) {
    const stamp = artStamp(person, turn);
    // With a margin of one all round.
    expect([roleAt(stamp, 2, 1), roleAt(stamp, 1, 2)], `${turn}`).toEqual([Role.lit, Role.lit]);
    expect([roleAt(stamp, 3, 2), roleAt(stamp, 2, 3)], `${turn}`).toEqual([Role.shade, Role.shade]);
  }
});
