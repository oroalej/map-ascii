type Scalar = number | boolean;

/**
 * The functions of a shader that work with single numbers only, as JS, so a test can hold them
 * against their twins. A float's own precision is not kept.
 */
export function scalarGlsl(source: string): Record<string, (...given: Scalar[]) => number> {
  const names = [...source.matchAll(/^float (\w+)\(/gm)].map(([, name]) => name!);
  const js = source
    .replace(/\/\/.*$/gm, '')
    .replace(
      /^float (\w+)\(([^)]*)\)/gm,
      (_, name: string, given: string) =>
        `function ${name}(${given.replace(/\b(float|bool) /g, '')})`,
    )
    .replace(/\bfloat /g, 'let ');
  const math = 'const { abs, min, max, floor } = Math;';
  const rest = `const fract = (v) => v - floor(v);
    const clamp = (v, a, b) => min(b, max(a, v));
    const mix = (a, b, t) => a + (b - a) * t;`;
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- our own shaders, in a test
  const read = new Function(`${math}${rest}${js}\nreturn { ${names.join()} };`);
  return (read as () => ReturnType<typeof scalarGlsl>)();
}
