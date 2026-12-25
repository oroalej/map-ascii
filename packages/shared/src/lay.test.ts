import { describe, expect, it } from 'vitest';
import { ARC_SLACK, arcsOf, alongArc, decodeLay, encodeLay, isLayShape, LAY, onArc, SHARPEST, type Lay } from './lay'; // prettier-ignore

const LAID: Lay = {
  lines: [
    { from: [123.2, 13.62], heading: 0.4, bends: [0, 0.002, -0.0061] },
    { from: [123.19, 13.65], heading: -2.9, bends: [SHARPEST, -SHARPEST] },
  ],
  corner: [123.18, 13.66],
  cols: 5,
  rows: 3,
  farmed: Uint8Array.from([0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1]),
};
const again = (lay: Lay) => decodeLay(JSON.parse(JSON.stringify(encodeLay(lay))));

describe('the file', () => {
  it('comes back as it was, to about a meter', () => {
    const back = again(LAID);
    expect([back.cols, back.rows]).toEqual([5, 3]);
    expect([...back.farmed]).toEqual([...LAID.farmed]);
    back.lines.forEach(({ from, heading, bends }, i) => {
      const line = LAID.lines[i]!;
      from.forEach((v, axis) => expect(v).toBeCloseTo(line.from[axis]!, 5));
      expect(heading).toBeCloseTo(line.heading, 3);
      expect(bends).toHaveLength(line.bends.length);
      bends.forEach((bend, at) => expect(bend).toBeCloseTo(line.bends[at]!, 5));
    });
    // The first square may have farmland, or none of them.
    for (const farmed of [[1, 0, 0], [1, 1, 1], [0, 0, 0]])
      expect([...again({ ...LAID, cols: 3, rows: 1, farmed: Uint8Array.from(farmed) }).farmed]).toEqual(farmed); // prettier-ignore
  });

  it('knows which lines are water, and is still read without that', () => {
    const [first, second] = LAID.lines;
    const wet = { ...LAID, lines: [first!, { ...second!, water: true as const }] };
    expect(again(wet).lines.map(({ water }) => water)).toEqual([undefined, true]);
    const { water: _, ...older } = encodeLay(wet);
    expect(decodeLay(older).lines.map(({ water }) => water)).toEqual([undefined, undefined]);
    expect(() => decodeLay({ ...encodeLay(LAID), water: encodeLay({ ...wet, lines: [first!, first!, { ...first!, water: true }] }).water })).toThrow('lay'); // prettier-ignore
    expect(isLayShape({ ...older, water: 3 })).toBe(false);
  });

  it('is thrown out when anything is wrong with it', () => {
    const file = encodeLay(LAID);
    expect(isLayShape(file)).toBe(true);
    for (const wrong of [null, {}, 'lay', { ...file, lines: 3 }, { ...file, corner: [1] }]) {
      expect(isLayShape(wrong)).toBe(false);
      expect(() => decodeLay(wrong)).toThrow('lay');
    }
    for (const wrong of [
      { ...file, cols: 0 },
      { ...file, cols: 6 },
      { ...file, rows: 2 },
      { ...file, cols: 1e6, rows: 1e6 },
      encodeLay({ ...LAID, lines: [{ from: [123.2, 13.62], heading: 0, bends: [0.05] }] }),
      encodeLay({ ...LAID, lines: [{ from: [123.2, 13.62], heading: 0, bends: [] }] }),
    ])
      expect(() => decodeLay(wrong)).toThrow('lay');
  });

  it('has no more than the shader has room for', () => {
    const line = { from: [123.2, 13.62] as [number, number], heading: 0, bends: [0, 0, 0] };
    const lines = (count: number) =>
      encodeLay({ ...LAID, lines: Array.from({ length: count }, () => line) });
    expect(decodeLay(lines(400)).lines).toHaveLength(400);
    expect(() => decodeLay(lines(500))).toThrow('room');
    expect(() => decodeLay({ ...encodeLay(LAID), cols: 1025 })).toThrow('squares');
  });
});

describe('arcs', () => {
  it('go on into each other, with a straight one before and after', () => {
    const arcs = arcsOf({ heading: 0.4, bends: [0.003, -0.008, 0] }, [10, -20], 7);
    expect(arcs.map(({ cap }) => cap)).toEqual([-1, 0, 0, 0, 1]);
    expect(arcs.map(({ since }) => since)).toEqual([0, 0, 48, 96, 144]);
    expect(arcs.every(({ line }) => line === 7)).toBe(true);
    for (let i = 1; i < 4; i++) {
      const [arc, next] = [arcs[i]!, arcs[i + 1]!];
      const [along, over, turned] = alongArc(arc.bend, LAY.arc);
      const [cos, sin] = [Math.cos(arc.heading), Math.sin(arc.heading)];
      expect(arc.x + along * cos - over * sin).toBeCloseTo(next.x, 9);
      expect(arc.y + along * sin + over * cos).toBeCloseTo(next.y, 9);
      expect(arc.heading + turned).toBeCloseTo(next.heading, 9);
    }
  });

  it('know how far along and to which side of them a place is', () => {
    for (const bend of [0, 1e-9, 0.004, -0.01])
      for (const s of [0, 3, 24, 48])
        for (const across of [-60, -1, 0, 5, 80]) {
          const arc = { line: 0, since: 100, x: 5, y: 9, heading: 1.1, bend, cap: 0 } as const;
          const [along, over, turned] = alongArc(bend, s);
          const [cos, sin] = [Math.cos(1.1), Math.sin(1.1)];
          const way = 1.1 + turned;
          const at = [
            5 + along * cos - over * sin - across * Math.sin(way),
            9 + along * sin + over * cos + across * Math.cos(way),
          ] as const;
          const on = onArc(arc, ...at)!;
          expect(on.along).toBeCloseTo(100 + s, 5);
          expect(on.across).toBeCloseTo(across, 5);
          expect(on.off).toBeCloseTo(Math.abs(across), 5);
        }
  });

  it('leave a place before or past them to the others, and one on the edge to both', () => {
    const [before, arc, after] = arcsOf({ heading: 0, bends: [0.002] }, [0, 0]);
    expect(onArc(arc!, -1, 5)).toBeUndefined();
    expect(onArc(before!, -1, 5)).toMatchObject({ along: -1, across: 5, off: Math.hypot(1, 5) });
    expect(onArc(after!, -1, 5)).toBeUndefined();
    expect(onArc(before!, 0, 5)).toBeDefined();
    expect(onArc(arc!, 0, 5)).toBeDefined();
    expect(onArc(arc!, -ARC_SLACK / 2, 0)).toBeDefined();
    // Past the middle of its circle, 500 m to the right, its other side would be nearer.
    expect(onArc(arc!, 10, 501)).toBeUndefined();
  });
});
