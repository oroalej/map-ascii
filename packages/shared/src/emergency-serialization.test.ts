import { describe, expect, it } from 'vitest';
import {
  decodeEmergency,
  encodeEmergency,
  isEmergencyData,
  isEmergencyShape,
  type EmergencyNetwork,
} from './emergency-network';
import { CityEmergency } from './schemas';

const network: EmergencyNetwork = {
  nodes: [
    [0, 0],
    [0.002, 0],
  ],
  edges: [
    {
      from: 0,
      to: 1,
      length: 250,
      bearing: [0, 0],
      oneway: 1,
      shape: [
        [0, 0],
        [0.001, 0.0005],
        [0.002, 0],
      ],
    },
  ],
  targets: [
    {
      id: 'hospital',
      kind: 'hospital',
      at: [0.0015, 0.00025],
      edge: 0,
      t: 0.75,
      side: -1,
      road: 'osm:way/1',
      tangent: [1, 0],
    },
  ],
  source: 'synthetic',
};
describe('emergency wire format', () => {
  it('round trips curves, directed edges and interior roadside targets without Zod at runtime', () => {
    const packed = encodeEmergency(network);
    expect(CityEmergency.parse(packed)).toEqual(packed);
    expect(decodeEmergency(packed)).toEqual(network);
  });
  it('reads the files of version 1, which spell out every length and bearing', () => {
    const { targets, source, origin } = encodeEmergency(network);
    const first = {
      version: 1 as const,
      origin,
      nodes: 'AJADAAA=',
      edges: 'AAL0AwAAAg==',
      geometry: 'AsgBZA==',
      targets,
      source,
    };
    expect(CityEmergency.parse(first)).toEqual(first);
    expect(decodeEmergency(first)).toEqual(network);
  });
  it('keeps the two axes of edges with different numbers of points apart, whichever way they run', () => {
    const [a, b, c]: EmergencyNetwork['nodes'] = [
      [123.19, 13.62],
      [123.192, 13.6215],
      [123.1885, 13.6195],
    ];
    const edge = (
      from: number,
      to: number,
      length: number,
      shape: EmergencyNetwork['nodes'],
    ): EmergencyNetwork['edges'][number] => ({
      from,
      to,
      length,
      bearing: [(length * Math.PI) / 36, -Math.PI],
      oneway: 0,
      shape,
    });
    const mesh = decodeEmergency(
      encodeEmergency({
        nodes: [a!, b!, c!],
        edges: [
          edge(0, 1, 9, [a!, [123.191, 13.6199], [123.1915, 13.621], b!]),
          edge(1, 2, 12, [b!, c!]),
          edge(2, 0, 1, [c!, [123.189, 13.6202], a!]),
        ],
        targets: [],
        source: 'synthetic',
      }),
    );
    expect(mesh.edges.map((e) => e.shape.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]))).toEqual([
      [a, [123.191, 13.6199], [123.1915, 13.621], b],
      [b, c],
      [c, [123.189, 13.6202], a],
    ]);
    expect(mesh.edges.map((e) => e.length)).toEqual([9, 12, 1]);
    expect(mesh.edges.map((e) => Math.round((e.bearing[0] * 36) / Math.PI))).toEqual([9, 12, 1]);
    expect(mesh.edges.every((e) => e.bearing[1] === -Math.PI)).toBe(true);
    expect(decodeEmergency(encodeEmergency(mesh))).toEqual(mesh);
  });
  it('rejects versions, truncated integers, bad coordinates and every target reference', () => {
    const packed = encodeEmergency(network);
    for (const bad of [
      { ...packed, version: 3 },
      { ...packed, nodes: 'gA==' },
      { ...packed, edges: '!' },
      { ...packed, origin: [Infinity, 0] },
      { ...packed, geometry: '' },
      { ...packed, geometry: 'AsgB' },
      { ...packed, east: undefined },
      ...[1, 4, 5, 6, 8].map((field) => {
        const targets = structuredClone(packed.targets);
        targets[0]![field] = 100001;
        return { ...packed, targets };
      }),
      { ...packed, targets: [packed.targets[0], packed.targets[0]] },
      { ...packed, targets: [[3, ...packed.targets[0]!.slice(1)]] },
    ])
      expect(isEmergencyData(bad)).toBe(false);
    expect(isEmergencyData(null)).toBe(false);
    expect(isEmergencyData({})).toBe(false);
  });
  it('checks the outer shape alone without decoding it', () => {
    const packed = encodeEmergency(network);
    expect(isEmergencyShape(packed)).toBe(true);
    expect(isEmergencyShape({ ...packed, nodes: 'invalid!' })).toBe(true);
    for (const bad of [
      null,
      {},
      { ...packed, version: 3 },
      { ...packed, origin: [0] },
      { ...packed, nodes: 1 },
      { ...packed, targets: [1] },
    ])
      expect(isEmergencyShape(bad)).toBe(false);
  });
});
