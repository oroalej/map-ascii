import { expect, it } from 'vitest';
import { TOW_BED } from '../life/crash-look';
import type { WorksThing } from '../life/street-works';
import { VEHICLES, type CraftType } from '../life/vehicles';
import { LETTERS } from '../shaders/ascii';
import { craftStamp, lamped, Role, type Stamp } from './stamps';
import { worksStamp } from './works';
import {
  BED,
  bedAt,
  burstMarks,
  cableMarks,
  crushed,
  flashing,
  HELD,
  highAt,
  leftStamp,
  steamMarks,
  TOW_FRAME,
  winchAt,
} from './wreck';

/** Sizes of a character on the ground, m, from the closest zoom to a far one. */
const SIZES = [
  [0.29, 0.47],
  [0.51, 0.87],
  [1.02, 1.6],
  [1.74, 2.8],
] as const;
type Size = readonly [number, number];
const NEAR: Size = SIZES[0];
const TURNS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);
type Cell = { col: number; row: number; role: number; glyph: string };
/** All that is drawn, but for the empty margin. */
const cellsOf = ({ cols, rows, cells }: Stamp): Cell[] =>
  Array.from({ length: cols * rows }, (_, i) => ({
    ...{ col: i % cols, row: Math.floor(i / cols) },
    role: cells[i * 2 + 1]!,
    glyph: String.fromCharCode(cells[i * 2]!),
  })).filter(({ role }) => role > Role.clear);
const text = (stamp: Stamp) =>
  Array.from({ length: stamp.rows }, (_, row) =>
    Array.from({ length: stamp.cols }, (_, col) => {
      const at = (row * stamp.cols + col) * 2;
      return stamp.cells[at + 1]! > Role.clear ? String.fromCharCode(stamp.cells[at]!) : ' ';
    }).join(''),
  );
const letters = new Set(LETTERS);
/** Only characters that the map has. */
const expectSound = (stamp: Stamp) => {
  expect(cellsOf(stamp).filter(({ glyph }) => !letters.has(glyph))).toEqual([]);
  expect(cellsOf(stamp).length).toBeGreaterThan(0);
};

const whole = (craft: CraftType, angle: number, size: Size) => craftStamp(craft, 0, angle, size);
const bumped = (
  craft: CraftType,
  end: 'nose' | 'tail',
  { angle = 0, size = NEAR, seed = 3 }: { angle?: number; size?: Size; seed?: number } = {},
) => crushed(whole(craft, angle, size), angle, size, VEHICLES[craft], end, seed);
/** Which characters a bump changed, by how far from the end that got it they are, m. */
const changed = (craft: CraftType, end: 'nose' | 'tail', angle: number, size: Size, seed = 3) => {
  const [before, after] = [whole(craft, angle, size), bumped(craft, end, { angle, size, seed })];
  const way = end === 'nose' ? 1 : -1;
  return Array.from({ length: before.cols * before.rows }, (_, i) => i)
    .filter((i) => [0, 1].some((k) => before.cells[i * 2 + k] !== after.cells[i * 2 + k]))
    .map((i) => {
      const x = ((i % before.cols) + 0.5 - before.cols / 2) * size[0],
        y = (Math.floor(i / before.cols) + 0.5 - before.rows / 2) * size[1];
      return VEHICLES[craft].length / 2 - way * (x * Math.cos(angle) + y * Math.sin(angle));
    });
}; // prettier-ignore

it('crushes the end that got the bump, and nothing of the rest, however large it is and turned', () => {
  for (const craft of ['car', 'jeepney', 'bus', 'truck'] as const)
    for (const end of ['nose', 'tail'] as const)
      for (const size of SIZES.slice(0, 3))
        for (const angle of TURNS) {
          const after = bumped(craft, end, { angle, size });
          expectSound(after);
          const deep = changed(craft, end, angle, size);
          expect(deep.length, `${craft} ${end} ${size[0]} ${angle}`).toBeGreaterThan(0);
          expect(Math.max(...deep)).toBeLessThan(1 + 2.2 * size[1]);
          // It stays as long and as wide as it was, to lie where it did.
          const { cols, rows } = whole(craft, angle, size);
          expect([after.cols, after.rows]).toEqual([cols, rows]);
        }
});

it('is crushed more on one side than on the other, where its lamp is gone too', () => {
  const sides = new Set<number>();
  for (let seed = 0; seed < 12; seed++) {
    const after = bumped('car', 'nose', { seed });
    const front = (half: number) =>
      Math.max(...cellsOf(after).flatMap(({ col, row }) => (+(row >= after.rows / 2) === half ? [col] : []))); // prettier-ignore
    const lost = [0, 1].map(
      (side) => !cellsOf(after).some(({ role }) => role === Role.head + side),
    );
    expect(lost.filter(Boolean), String(seed)).toHaveLength(1);
    const side = lost.indexOf(true);
    expect(front(side)).toBeLessThanOrEqual(front(1 - side));
    sides.add(side);
  }
  expect(sides.size).toBe(2);
});

it('lies as it was made as long as it lies there', () => {
  expect(bumped('car', 'nose')).toEqual(bumped('car', 'nose'));
  expect(bumped('car', 'nose', { seed: 4 })).not.toEqual(bumped('car', 'nose', { seed: 5 }));
});

it('looks damaged at every size, however it is turned, by more than what is gone', () => {
  for (const craft of ['car', 'jeepney', 'truck'] as const)
    for (const end of ['nose', 'tail'] as const)
      for (const size of SIZES)
        for (const angle of TURNS)
          for (const seed of [0, 1, 2]) {
            const [before, after] = [whole(craft, angle, size), bumped(craft, end, { angle, size, seed })]; // prettier-ignore
            const at = ({ cells }: Stamp, i: number) => cells[i * 2];
            const bent = Array.from({ length: after.cols * after.rows }, (_, i) => i).filter(
              (i) => at(after, i) !== at(before, i) && at(after, i) !== 32,
            );
            expect(bent.length, `${craft} ${end} ${size[0]} ${angle} ${seed}`).toBeGreaterThan(0);
          }
});

/** How bright a color is to the eye, 0-1. */
const luminance = (color: number) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
    const part = ((color >> (16 - 8 * i)) & 255) / 255;
    return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  }, 0);
/** The most times that a place lights up within a second, as WCAG counts it, on the street and on a hood. */
const flashes = (marksAt: (now: number) => ReturnType<typeof steamMarks>, seconds: number) => {
  let most = 0;
  for (const ground of [0.02, 0.3]) {
    const places = new Map<string, { up: boolean; edge: number; ups: number[] }>();
    for (let now = 0; now < seconds; now += 1 / 30) {
      const lit = new Map(
        marksAt(now).map(({ col, row, color }) => [`${Math.round(col)}/${Math.round(row)}`, luminance(color)]), // prettier-ignore
      );
      for (const at of lit.keys())
        if (!places.has(at)) places.set(at, { up: false, edge: ground, ups: [] });
      for (const [at, place] of places) {
        const bright = lit.get(at) ?? ground;
        place.edge = Math[place.up ? 'max' : 'min'](place.edge, bright);
        if (Math.abs(bright - place.edge) <= 0.1) continue;
        if ((place.up = !place.up)) place.ups.push(now);
        place.edge = bright;
      }
    }
    for (const { ups } of places.values())
      for (const from of ups)
        most = Math.max(most, ups.filter((at) => at >= from && at <= from + 1).length);
  }
  return most;
};
const steaming = (now: number, steam = 1, size: Size = NEAR, strength = 0) =>
  steamMarks(now, 7, steam, size, [1, 0], { dir: [0.6, -0.8], strength });

it('lights up no place more than twice a second, with its sparks and its steam', () => {
  for (const size of SIZES.slice(0, 3)) {
    for (const seed of [1, 2, 3, 4])
      expect(flashes((now) => burstMarks(now - 0.3, seed, size), 2)).toBeLessThanOrEqual(2);
    for (const strength of [0, 0.4, 0.8])
      for (const steam of [0.3, 1])
        expect(flashes((now) => steaming(now, steam, size, strength), 15)).toBeLessThanOrEqual(2);
  }
});

it('steams little by little, less and less, and the way the wind blows', () => {
  const all = (marks: ReturnType<typeof steamMarks>) =>
    new Map(marks.map(({ col, row, color }) => [`${col}/${row}`, luminance(color)]));
  // Nothing of it jumps from one frame to the next, not even as it lets up.
  const thin = Math.min(...Array.from({ length: 60 }, (_, i) => [...all(steaming(i / 6)).values()]).flat()); // prettier-ignore
  for (let i = 0; i < 300; i++) {
    const [one, next] = [0, 1].map((more) => all(steaming((i + more) / 30, 1 - (i + more) / 400)));
    for (const at of new Set([...one!.keys(), ...next!.keys()]))
      expect(Math.abs((one!.get(at) ?? thin) - (next!.get(at) ?? thin))).toBeLessThan(0.08);
  }
  const counts = [1, 0.5, 0.2, 0].map((steam) => steaming(40, steam).length);
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  expect(counts[0]).toBeGreaterThan(15);
  expect(counts[3]).toBe(0);
  const middle = (strength: number) => {
    const marks = steaming(40, 1, NEAR, strength);
    return marks.reduce((sum, { row }) => sum + row, 0) / marks.length;
  };
  expect(middle(1)).toBeLessThan(middle(0) - 1);
  // An `o` is somebody on foot from further off.
  for (const [i, size] of SIZES.entries()) {
    const glyphs = new Set(steaming(40, 1, size).map(({ glyph }) => glyph));
    expect([...glyphs].every((glyph) => letters.has(glyph))).toBe(true);
    expect(glyphs.has('o')).toBe(!i || size[0] < 0.55);
  }
});

it('bursts as two touch, outward and hotter at first, and is over within the second', () => {
  const far = (since: number) =>
    Math.max(...burstMarks(since, 7, NEAR).map(({ col, row }) => Math.hypot(col * NEAR[0], row * NEAR[1]))); // prettier-ignore
  expect(far(0.1)).toBeLessThan(far(0.3));
  expect(far(0.59)).toBeGreaterThan(1);
  expect(far(0.59)).toBeLessThan(1.6);
  const light = (since: number) => burstMarks(since, 7, NEAR)[0]!.color & 255;
  expect(light(0.05)).toBeGreaterThan(light(0.5));
  for (const since of [-0.1, 0.6, 3, 60]) expect(burstMarks(since, 7, NEAR)).toEqual([]);
  for (const size of SIZES)
    for (const { glyph } of burstMarks(0.2, 7, size)) expect(letters.has(glyph)).toBe(true);
  // Fewer where they would be all there is.
  expect(burstMarks(0.3, 7, SIZES[3]).length).toBeLessThan(burstMarks(0.3, 7, NEAR).length);
});

it('slides the bed back until its end is on the street, with its winch and what is on it', () => {
  const { slides, front, end } = TOW_BED;
  expect([bedAt(0), bedAt(1)]).toEqual([(front + end) / 2, (front + end) / 2 + slides]);
  expect(winchAt(1) - winchAt(0)).toBeCloseTo(slides);
  expect(BED.length).toBe(end - front);
  // Home it lies level.
  expect(highAt(0, 0)).toBe(highAt(3, 0));
  expect(highAt(bedAt(1), 1)).toBeLessThan(highAt(bedAt(0), 0));
  expect(highAt(front + slides, 1)).toBeCloseTo(highAt(0, 0));
  expect(highAt(end + slides, 1)).toBeCloseTo(0);
  // A car is on the street until it is on the bed.
  expect(highAt(end + slides + 1, 1)).toBe(0);
});

it('has a frame under the bed and a cab before it that are where those of the whole truck are', () => {
  const parts = (made?: typeof TOW_FRAME) => craftStamp('towtruck', 0, 0, NEAR, false, 0, made);
  const [truck, frame, bed] = [parts(), parts(TOW_FRAME), parts(BED)];
  expect([frame.cols, frame.rows]).toEqual([truck.cols, truck.rows]);
  const cab = (stamp: Stamp) => text(stamp).map((row) => row.slice(-8));
  expect(cab(frame)).toEqual(cab(truck));
  expect(cellsOf(frame).length).toBeLessThan(cellsOf(truck).length);
  expect(bed.cols).toBeLessThan(truck.cols);
  // It ends flat, both ways.
  for (const row of text(bed).slice(2, -2)) expect(row.trim()).toMatch(/^\|.*\|$/);
  for (const size of SIZES)
    for (const angle of TURNS)
      for (const made of [TOW_FRAME, BED])
        expectSound(craftStamp('towtruck', 0, angle, size, false, 0, made));
});

it('flashes one half of the lamps on its cab after the other in amber, however small it is', () => {
  for (const size of SIZES)
    for (const angle of TURNS) {
      const plain = whole('towtruck', angle, size);
      const [left, right] = ([0, 1] as const).map((half) => {
        const lit = flashing(plain, half, angle, size);
        return cellsOf(lit).flatMap(({ col, row, role }) => (role === Role.signal ? [`${col}/${row}`] : [])); // prettier-ignore
      }) as [string[], string[]];
      expect(left.concat(right).length, `${size[0]} ${angle}`).toBeGreaterThan(0);
      expect(left.filter((place) => right.includes(place))).toEqual([]);
    }
  expect(cellsOf(whole('towtruck', 0, NEAR)).some(({ role }) => role === Role.signal)).toBe(false);
});

it('draws the cable from the winch to its hook without a gap, in characters that go its way', () => {
  for (const [across, down] of [[-20, 0], [-14, 3], [4, -9], [0, 12], [-1, 0]] as const) {
    const marks = cableMarks(across, down);
    expect([marks[0]!.col, marks[0]!.row].map(Math.abs)).toEqual([0, 0]);
    expect(marks.at(-1)).toMatchObject({ col: across, row: down, glyph: 'J' });
    marks.slice(1).forEach(({ col, row }, i) => {
      const before = marks[i]!;
      expect(Math.max(Math.abs(col - before.col), Math.abs(row - before.row))).toBe(1);
    });
  } // prettier-ignore
  const line = (...to: [number, number]) => cableMarks(...to).slice(0, -1).map(({ glyph }) => glyph); // prettier-ignore
  expect(new Set(line(-20, 0))).toEqual(new Set(['-']));
  expect(new Set(line(0, 12))).toEqual(new Set(['|']));
});

const left = (over: Partial<WorksThing>, angle = 0, size: Size = NEAR) =>
  leftStamp({ kind: 'skid', length: 6, width: 1.6, ...over }, angle, size);
it('leaves two thin marks where tires locked, one of them longer, and one mark from afar', () => {
  const rows = text(left({})).filter((row) => row.trim());
  expect(rows).toHaveLength(2);
  const [a, b] = rows.map((row) => row.trim().length) as [number, number];
  expect(Math.max(a, b)).toBeGreaterThanOrEqual(20);
  expect(a).not.toBe(b);
  expect(text(left({}, 0, SIZES[3])).filter((row) => row.trim())).toHaveLength(1);
  // Down the screen they are side by side.
  const down = text(left({}, Math.PI / 2)).slice(4, -4);
  for (const row of down) expect(row.trim()).toMatch(/^\| +\|$/);
});

it('wears those marks off, until only some of them are left', () => {
  const [fresh, worn, last] = [1, 0.5, 0.2].map((amount) => left({ amount }));
  expect(cellsOf(fresh!).every(({ role }) => role === Role.paint)).toBe(true);
  expect(cellsOf(worn!).every(({ role }) => role === Role.shade)).toBe(true);
  expect(cellsOf(worn!)).toHaveLength(cellsOf(fresh!).length);
  expect(cellsOf(last!).length).toBeLessThan(cellsOf(worn!).length * 0.6);
});

it('strews a few bits about, fewer once swept up, of which one glints at a time', () => {
  const shards = (over: Partial<WorksThing> = {}, size: Size = NEAR) =>
    left({ kind: 'shards', length: 2.4, width: 3, ...over }, 0, size);
  const [all, some] = [1, 0.2].map((amount) => cellsOf(shards({ amount })).length) as [number, number]; // prettier-ignore
  expect(all).toBeGreaterThan(8);
  expect(some).toBeLessThan(all / 2);
  const places = (stamp: Stamp) => cellsOf(stamp).map(({ col, row }) => `${col}/${row}`);
  const looks = [0, 1, 2, 3].map((look) => shards({ look }));
  for (const look of looks) expect(places(look)).toEqual(places(looks[0]!));
  const glints = looks.map((look) => cellsOf(look).filter(({ role }) => role === Role.lit).length);
  expect(Math.max(...glints)).toBeGreaterThan(0);
  expect(Math.max(...glints)).toBeLessThan(all / 2);
  for (const size of SIZES) expectSound(shards({}, size));
  // All that lies on the street is drawn by its kind (drawings/works.ts).
  for (const kind of ['skid', 'shards'] as const) {
    const thing = { kind, length: 3, width: 1.6 };
    expect(worksStamp(thing, 0, 1, NEAR)).toEqual(leftStamp(thing, 1, NEAR));
  }
});

it('has what the police wear and what they hold in an odd number of characters round the middle', () => {
  for (const [name, { sizes }] of Object.entries(HELD))
    for (const arts of sizes)
      for (const art of arts) {
        expect(art.length & 1, name).toBe(1);
        for (const [glyphs, roles] of art) {
          expect(glyphs.length & 1, name).toBe(1);
          expect(roles, name).toHaveLength(glyphs.length);
          for (const glyph of glyphs) expect(glyph === ' ' || letters.has(glyph), glyph).toBe(true);
        }
      }
});

it('lights a white lamp at either corner behind while it backs, which no blinker turns amber', () => {
  for (const craft of ['towtruck', 'car', 'truck'] as const)
    for (const size of SIZES.slice(0, 2)) {
      const plain = whole(craft, 0, size);
      const lit = lamped(plain, 0, size[1] / size[0], { backs: true });
      const white = cellsOf(lit).filter(({ role }) => role === Role.glow);
      expect(white.every(({ col }) => col < lit.cols / 3)).toBe(true);
      expect(
        white.map(({ glyph }) => glyph),
        craft,
      ).toEqual(['*', '*']);
      expect(white[0]!.row).toBeLessThan(white[1]!.row);
    }
  // A brake lamp between them still burns where there is room for it.
  const both = lamped(whole('truck', 0, NEAR), 0, NEAR[1] / NEAR[0], { backs: true, brake: true });
  const roles = new Set(cellsOf(both).map(({ role }) => role));
  expect([Role.glow, Role.brake].map((role) => roles.has(role))).toEqual([true, true]);
});
