import { describe, expect, it } from 'vitest';
import {
  decodeRunoff,
  encodeRunoff,
  isRunoffData,
  isRunoffShape,
  type RunoffNetwork,
  type RunoffStream,
} from './runoff';
import { packVarints, unpackVarints } from './varints';

/** Half a step of a coordinate, degrees, and a little for the arithmetic. */
const NEAR = 2.5e-6 + 1e-9;

/** Two streets that join and pour into a river, and one that ends over low land. */
const network: RunoffNetwork = {
  streams: [
    {
      line: [
        [123.2, 13.62],
        [123.2004004, 13.6201007],
        [123.201, 13.6203],
      ],
      next: 3,
      area: [0.31, 1.2],
      slope: 12,
      half: 2.5,
    },
    {
      line: [
        [123.25, 13.7],
        [123.2491, 13.7003],
      ],
      area: [0.3, 0.42],
      slope: 0,
      half: 1.75,
    },
    {
      line: [
        [123.2013, 13.6212],
        [123.201, 13.6203],
      ],
      next: 3,
      area: [2.5, 8.8],
      slope: 41,
      half: 3.4,
    },
    {
      line: [
        [123.201, 13.6203],
        [123.2008, 13.6199],
        [123.2002, 13.6191],
        [123.1995, 13.6188],
      ],
      area: [10.1, 260],
      slope: 3,
      half: 6,
    },
  ],
  mouths: [
    { into: 'land', from: 1, at: [123.2489, 13.7004], way: 295, area: 0.42 },
    { into: 'water', from: 3, at: [123.1994, 13.6187], way: 230, area: 260 },
  ],
  source: 'Synthetic',
};
const packed = encodeRunoff(network);
const read = decodeRunoff(packed);
/** Which of the network's streams each decoded one is, by where it starts. */
const was = read.streams.map(({ line: [first] }) =>
  network.streams.findIndex(({ line: [at] }) =>
    at!.every((n, i) => Math.abs(n - first![i]!) <= NEAR),
  ),
);

/** `text` with one number of it changed. */
const changed = (text: string, at: number, to: number) =>
  packVarints(unpackVarints(text).map((n, i) => (i === at ? to : n)));
/** The columns of `streams`, a number to each of four streams, and of `mouths`, to each of two. */
const inStream = (column: number, stream: number, to: number) => ({
  ...packed,
  streams: changed(packed.streams, 4 * column + stream, to),
});
const inMouth = (column: number, mouth: number, to: number) => ({
  ...packed,
  mouths: changed(packed.mouths, 2 * column + mouth, to),
});

describe('the streams that rain makes, packed', () => {
  it('come back as they were, to within half a step', () => {
    expect([...was].sort()).toEqual([0, 1, 2, 3]);
    read.streams.forEach((stream, i) => {
      const from = network.streams[was[i]!]!;
      expect(stream.line).toHaveLength(from.line.length);
      for (const [k, at] of stream.line.entries())
        for (const axis of [0, 1])
          expect(Math.abs(at[axis]! - from.line[k]![axis]!)).toBeLessThanOrEqual(NEAR);
      expect(stream.next === undefined ? undefined : was[stream.next]).toBe(from.next);
      expect(stream.slope).toBe(from.slope);
      expect(Math.abs(stream.half - from.half)).toBeLessThanOrEqual(0.0501);
      for (const end of [0, 1]) {
        const share = stream.area[end]! / from.area[end]!;
        expect(Math.abs(share - 1)).toBeLessThan(0.06);
      }
    });
    expect(read.source).toBe('Synthetic');
  });

  it('come each one after the one it runs into, and start where that one does', () => {
    read.streams.forEach(({ line, next }, i) => {
      if (next === undefined) return;
      expect(next).toBeLessThan(i);
      expect(line.at(-1)).toEqual(read.streams[next]!.line[0]);
    });
    expect(read.streams.filter(({ next }) => next !== undefined)).toHaveLength(2);
  });

  it('keep where they pour, into water and over land', () => {
    expect(read.mouths).toHaveLength(2);
    for (const mouth of network.mouths) {
      const found = read.mouths.find(({ into }) => into === mouth.into)!;
      expect(was[found.from]).toBe(mouth.from);
      expect(found.way).toBe(mouth.way);
      expect(Math.abs(found.area / mouth.area - 1)).toBeLessThan(0.06);
      for (const axis of [0, 1])
        expect(Math.abs(found.at[axis]! - mouth.at[axis]!)).toBeLessThanOrEqual(NEAR);
    }
    // To the nearest five degrees, and into a creek as well.
    const turned = network.mouths.map((mouth) => ({ ...mouth, into: 'creek' as const, way: 358 }));
    const { mouths } = decodeRunoff(encodeRunoff({ ...network, mouths: turned }));
    for (const { into, way } of mouths) expect([into, way % 360]).toEqual(['creek', 0]);
  });

  it('keep the least ground there is, and all of it that a city drains', () => {
    const drains = (area: [number, number]) =>
      decodeRunoff(encodeRunoff({ ...network, streams: [{ ...network.streams[1]!, area }], mouths: [] }))
        .streams[0]!.area; // prettier-ignore
    expect(drains([0, 0.004])).toEqual([0.01, 0.01]);
    for (const [i, area] of drains([0.05, 90_000]).entries())
      expect(Math.abs(area / [0.05, 90_000][i]! - 1)).toBeLessThan(0.06);
  });

  it('may be none', () => {
    const none = encodeRunoff({ streams: [], mouths: [], source: 'Synthetic' });
    expect(decodeRunoff(none)).toEqual({ streams: [], mouths: [], source: 'Synthetic' });
    expect(isRunoffData(none)).toBe(true);
  });

  it('can be thousands in a row', () => {
    const at = (i: number): [number, number] => [123 + i * 1e-4, 13.6];
    const streams = Array.from({ length: 6000 }, (_, i): RunoffStream => ({
      line: [at(i), at(i + 1)],
      next: i < 5999 ? i + 1 : undefined,
      area: [1, 1],
      slope: 5,
      half: 3,
    }));
    const { streams: back } = decodeRunoff(encodeRunoff({ streams, mouths: [], source: 'S' }));
    expect(back).toHaveLength(6000);
    // Rounding does not add up along the way.
    expect(Math.abs(back.at(-1)!.line[0]![0] - 123)).toBeLessThanOrEqual(NEAR);
  });

  it('are refused where they run in a circle, or miss the next one', () => {
    const [a, , b, c] = network.streams as [RunoffStream, RunoffStream, RunoffStream, RunoffStream];
    const encode = (...streams: RunoffStream[]) =>
      encodeRunoff({ streams, mouths: [], source: 'S' });
    const back = { ...c, line: [...c.line, a.line[0]!], next: 0 };
    expect(() => encode({ ...a, next: 1 }, back)).toThrow('circle');
    expect(() => encode({ ...a, line: [a.line[0]!, a.line[0]!], next: 0 })).toThrow('circle');
    expect(() => encode({ ...b, next: 1 }, { ...c, line: c.line.slice(1) })).toThrow('misses');
    expect(() => encode({ ...a, next: 7 })).toThrow();
    expect(() =>
      encodeRunoff({ ...network, mouths: [{ ...network.mouths[0]!, from: 4 }] }),
    ).toThrow();
  });

  it.each([
    ['another version', { ...packed, version: 2 }],
    ['an origin off the globe', { ...packed, origin: [Infinity, 0] }],
    ['no source', { ...packed, source: ' ' }],
    ['text that is no base64', { ...packed, streams: '!' }],
    ['a truncated number', { ...packed, streams: 'gA==' }],
    ['a stream without all its columns', { ...packed, streams: packVarints([2, 0, 0, 0, 1]) }],
    ['a line cut short', { ...packed, lines: packed.lines.slice(0, 12) }],
    ['a point too few', { ...packed, lines: packVarints(unpackVarints(packed.lines).slice(2)) }],
    ['a point too many', { ...packed, lines: packVarints([...unpackVarints(packed.lines), 1, 1]) }],
    ['points far away', { ...packed, lines: changed(packed.lines, 0, 1e7) }],
    ['a stream of one point', inStream(0, 0, 1)],
    ['a stream of more points than there are', inStream(0, 3, 1e6)],
    ['a next one before the first', inStream(1, 0, 1)],
    ['a next one further on', inStream(1, 1, -1)],
    ['less ground than none', inStream(2, 0, -1)],
    ['more ground than any land has', inStream(3, 0, 1000)],
    ['a street that rises', inStream(4, 0, -1)],
    ['a street steeper than a wall', inStream(4, 0, 1001)],
    ['a street without a width', inStream(5, 0, 0)],
    ['a street as wide as a town', inStream(5, 0, 1001)],
    ['a mouth without all its columns', { ...packed, mouths: packVarints([0, 0, 0]) }],
    ['a mouth of no stream', inMouth(0, 1, 9)],
    ['a mouth before the first stream', inMouth(0, 0, -1)],
    ['a mouth far away', inMouth(1, 0, 1e6)],
    ['a mouth that pours no way there is', inMouth(3, 0, 73)],
    ['a mouth of less than nothing', inMouth(4, 0, -1)],
    ['a mouth into something else', inMouth(5, 0, 3)],
  ])('are refused with %s', (_, bad) => {
    expect(() => decodeRunoff(bad as never)).toThrow();
    expect(isRunoffData(bad)).toBe(false);
  });

  it('are known by their outer shape alone, without decoding them', () => {
    expect(isRunoffData(packed)).toBe(true);
    expect(isRunoffShape(packed)).toBe(true);
    expect(isRunoffShape({ ...packed, streams: 'invalid!' })).toBe(true);
    for (const bad of [
      null,
      undefined,
      'runoff',
      [],
      {},
      { ...packed, version: '1' },
      { ...packed, origin: [0] },
      { ...packed, origin: [0, '1'] },
      { ...packed, origin: undefined },
      { ...packed, streams: [1] },
      { ...packed, lines: undefined },
      { ...packed, mouths: null },
      { ...packed, source: 1 },
    ]) {
      expect(isRunoffShape(bad)).toBe(false);
      expect(isRunoffData(bad)).toBe(false);
    }
  });
});
