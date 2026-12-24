/**
 * A number as a shader writes it. By itself, for what is as much the simulation's as a shader's
 * (fields/fronts.ts): the worker has no use for the shaders.
 */
export const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
