import { expect, it } from 'vitest';
import { createProgramInfo, setUniforms } from './program-info';

const types = {
  FLOAT: 1,
  FLOAT_VEC2: 2,
  FLOAT_VEC3: 3,
  FLOAT_VEC4: 4,
  FLOAT_MAT4: 5,
  INT: 6,
  INT_VEC2: 7,
  INT_VEC3: 8,
  INT_VEC4: 9,
  UNSIGNED_INT: 10,
  UNSIGNED_INT_VEC2: 11,
  UNSIGNED_INT_VEC3: 12,
  UNSIGNED_INT_VEC4: 13,
  BOOL: 14,
  SAMPLER_2D: 15,
  INT_SAMPLER_2D: 16,
  UNSIGNED_INT_SAMPLER_2D: 17,
};

function build(uniforms: { name: string; type: number }[]) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args]);
  const gl = {
    ...types,
    ACTIVE_UNIFORMS: 100,
    TEXTURE_2D: 200,
    TEXTURE0: 1000,
    getProgramParameter: () => uniforms.length,
    getActiveUniform: (_: unknown, i: number) => uniforms[i],
    getUniformLocation: (_: unknown, name: string) => (name.startsWith('gl_') ? null : name),
    activeTexture: record('activeTexture'),
    bindTexture: record('bindTexture'),
    ...Object.fromEntries(
      ['1f', '1fv', '2fv', '3fv', '4fv', '1i', '1iv', '2iv', '3iv', '4iv', '1ui', '1uiv', '2uiv']
        .concat(['3uiv', '4uiv', 'Matrix4fv'])
        .map((kind) => [`uniform${kind}`, record(kind)]),
    ),
  } as unknown as WebGL2RenderingContext;
  return { info: createProgramInfo(gl, {}), calls };
}

it('uploads each value by its declared type, and skips names the program lacks', () => {
  const { info, calls } = build([
    { name: 'gl_VertexID', type: types.INT },
    { name: 'u_time', type: types.FLOAT },
    { name: 'u_on', type: types.BOOL },
    { name: 'u_keep[0]', type: types.FLOAT },
    { name: 'u_matter[0]', type: types.INT },
    { name: 'u_size', type: types.FLOAT_VEC2 },
    { name: 'u_matrix', type: types.FLOAT_MAT4 },
  ]);
  setUniforms(info, {
    u_time: 2,
    u_on: true,
    u_keep: [1, 2],
    u_matter: [3],
    u_size: [4, 5],
    u_matrix: [6],
    u_missing: 7,
  });
  expect(calls).toEqual([
    ['1f', 'u_time', 2],
    ['1i', 'u_on', 1],
    ['1fv', 'u_keep[0]', [1, 2]],
    ['1iv', 'u_matter[0]', [3]],
    ['2fv', 'u_size', [4, 5]],
    ['Matrix4fv', 'u_matrix', false, [6]],
  ]);
});

it('gives each sampler its own texture unit, and unbinds one with no texture', () => {
  const { info, calls } = build([
    { name: 'u_a', type: types.SAMPLER_2D },
    { name: 'u_b', type: types.UNSIGNED_INT_SAMPLER_2D },
  ]);
  const texture = {};
  setUniforms(info, { u_b: texture, u_a: undefined });
  expect(calls).toEqual([
    ['1i', 'u_b', 1],
    ['activeTexture', 1001],
    ['bindTexture', 200, texture],
    ['1i', 'u_a', 0],
    ['activeTexture', 1000],
    ['bindTexture', 200, null],
  ]);
});

it('refuses a uniform type it cannot upload, rather than dropping it', () => {
  expect(() => build([{ name: 'u_odd', type: 999 }])).toThrow('u_odd');
});
