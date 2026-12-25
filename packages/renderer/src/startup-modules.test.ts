import { expect, it } from 'vitest';

const sources = import.meta.glob('./**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
/** What comes along with a module: all it imports, but for types and what it asks for later. */
const reach = (entry: string) => {
  const found = new Set([entry]);
  for (const from of found)
    for (const [, path] of sources[from]!.matchAll(
      /^(?:import|export) (?!type )(?:[^;']* from )?'(\.[^']+)';/gm,
    ))
      found.add(`.${new URL(path!, `file:///${from}`).pathname}.ts`);
  return found;
};

it('starts the canvas without what only the simulation or a later import needs', () => {
  const canvas = reach('./index.ts');
  for (const name of ['life/lights', 'passes']) expect(canvas).toContain(`./${name}.ts`);
  // A single constant from one of them brings all of it along.
  for (const name of ['simulate', 'moments', 'dialogue', 'births', 'folklore', 'glide'])
    expect(canvas, name).not.toContain(`./life/${name}.ts`);
  for (const name of ['drawings', 'power', 'raster/geometry', 'roads', 'surfaces', 'touch'])
    expect(canvas, name).not.toContain(`./${name}.ts`);
  for (const name of ['exhaust', 'procession-scene', 'procession-street'])
    expect(canvas, name).not.toContain(`./life/${name}.ts`);
});

it('leaves the full shaders, and what draws only with them, to a file of their own', () => {
  const canvas = reach('./index.ts');
  const late = reach('./late.ts');
  expect(canvas).toContain('./shaders/boot.ts');
  for (const name of [
    'bloom',
    'fixture-pass',
    ...['fireworks', 'folklore', 'glyph', 'select'].map((n) => `shaders/${n}`),
    ...['fixtures', 'seasonal', 'seasonal-candles', 'signals'].map((n) => `life/${n}`),
  ]) {
    expect(late).toContain(`./${name}.ts`);
    expect(canvas, name).not.toContain(`./${name}.ts`);
  }
});

it('leaves whoever moves to a file that neither the first picture nor the full shaders wait for', () => {
  const [canvas, late, life] = ['index', 'late', 'late-life'].map((name) => reach(`./${name}.ts`));
  for (const name of ['atlas/draw-life', 'life/draw', 'life/host', 'life/throng']) {
    expect(life).toContain(`./${name}.ts`);
    expect(canvas, name).not.toContain(`./${name}.ts`);
    expect(late, name).not.toContain(`./${name}.ts`);
  }
});

it('keeps the tile worker from what starts it, which a build would follow without end', () => {
  expect(reach('./tiles.worker.ts')).not.toContain('./tiles.ts');
});
