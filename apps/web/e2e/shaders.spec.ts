import { readdirSync, readFileSync } from 'node:fs';
import { expect, test as base } from '@playwright/test';
import { KITS } from '../../../packages/renderer/src/drawings/roofs';
import { fullscreenVertex } from '../../../packages/renderer/src/shaders/fullscreen';
import { glyphFragmentFor } from '../../../packages/renderer/src/shaders/glyph';

/**
 * A page in a browser of its own. The graphics process works on for up to 10 s after it has said
 * that the programs link, and in the shared browser the next test's map had to wait for it.
 */
const test = base.extend({
  page: async ({ playwright }, provide) => {
    const browser = await playwright.chromium.launch();
    try {
      await provide(await browser.newPage());
    } finally {
      await browser.close();
    }
  },
});

const MAIN = 'void main()';
/** What the shaders that are written for a number of drawings are written for here. */
const WRITTEN_FOR: Record<string, unknown[]> = {
  markVertex: [40],
  roofSitesFragment: [KITS, { kinds: 11, aerial: 6, dish: 11 }],
  roofThingsVertex: [{ kinds: 11, aerial: 6, dish: 11, parts: 9, washing: 0 }],
  roofFragment: [KITS, 40],
  wallVertex: [40],
};
/** The same for a map that leans (tilt.ts), whose roofs and walls have programs of their own. */
const TILTED: Record<string, unknown[]> = {
  roofFragment: [KITS, 40, true],
  wallVertex: [40, true],
  wallFragment: [true],
};

/** Every shader the renderer exports, by its name: `…Vertex` or `…Fragment`. */
async function rendererShaders() {
  const folder = new URL('../../../packages/renderer/src/', import.meta.url);
  const shaders = new Map<string, string>();
  type Written = string | ((...args: unknown[]) => string);
  for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const url = new URL(file.replaceAll('\\', '/'), folder);
    const mains = readFileSync(url, 'utf8').split(MAIN).length - 1;
    if (!mains) continue;
    const exported = Object.entries((await import(url.href)) as Record<string, Written>).filter(
      ([name]) => /(Vertex|Fragment)$/.test(name),
    );
    // One that isn't exported, or not by such a name, would go unseen.
    expect(exported.length, `shaders exported from ${file}`).toBeGreaterThanOrEqual(mains);
    for (const [name, shader] of exported) {
      shaders.set(name, typeof shader === 'string' ? shader : shader(...(WRITTEN_FOR[name] ?? [])));
      const tilted = TILTED[name];
      if (tilted && typeof shader !== 'string')
        shaders.set(name.replace(/(Vertex|Fragment)$/, 'Tilted$1'), shader(...tilted));
    }
  }
  return shaders;
}

/** The glyph shader with some of its features, and with none (gpu-context.ts `glyphProgram`). */
const glyphVariants = () =>
  Array.from({ length: 15 }, (_, bits) => {
    const [focus, effectClocks, seasonal, field] = [1, 2, 4, 8].map((bit) => (bits & bit) !== 0);
    const features = { focus, effectClocks, seasonal, field };
    return {
      name: `glyphFragmentFor(${JSON.stringify(features)})`,
      vertex: fullscreenVertex,
      fragment: glyphFragmentFor(features),
    };
  });

// The map goes on without a program that doesn't compile (optional-programs.ts), so nothing else
// notices when one is missing.
test('every shader compiles, and links with its other half', async ({ page }) => {
  const shaders = await rendererShaders();
  const vertexOf = (name: string) =>
    shaders.get(name.replace(/Fragment$/, 'Vertex')) ?? fullscreenVertex;
  const programs = [...shaders]
    .filter(([name]) => name.endsWith('Fragment'))
    .map(([name, fragment]) => ({ name, vertex: vertexOf(name), fragment }));
  const paired = new Set(programs.map(({ vertex }) => vertex));
  const alone = [...shaders].filter(([name, s]) => name.endsWith('Vertex') && !paired.has(s));
  expect(alone.map(([name]) => name)).toEqual([]);

  const errors = await page.evaluate(
    (programs) => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) throw new Error('WebGL2 unavailable');
      return programs.flatMap(({ name, vertex, fragment }) => {
        const program = gl.createProgram();
        const compiled = (type: number, source: string) => {
          const shader = gl.createShader(type)!;
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          gl.attachShader(program, shader);
          return shader;
        };
        const halves = [compiled(gl.VERTEX_SHADER, vertex), compiled(gl.FRAGMENT_SHADER, fragment)];
        gl.linkProgram(program);
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) return [];
        const logs = [...halves.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(program)];
        return [`${name}: ${logs.filter(Boolean).join('\n')}`];
      });
    },
    [...programs, ...glyphVariants()],
  );
  expect(errors).toEqual([]);
});
