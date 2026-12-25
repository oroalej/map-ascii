/** How many uniform vectors a shader takes, of the 224 that every device has. */
export function uniformVectors(shader: string): number {
  const uniforms = [...new Set(shader.match(/^uniform (?!sampler|highp sampler).*?;/gm))].map(
    (line) => /uniform (?:highp )?(\w+) \w+(?:\[(\d+)\])?;/.exec(line)!,
  );
  const long = (type: RegExp) =>
    uniforms.filter(([, of]) => type.test(of!)).map(([, , many]) => Number(many ?? 1));
  // Two numbers or one of an array lie beside another array's, in the same vectors.
  const whole = long(/4$|3$/).reduce((sum, of) => sum + of, 0);
  return whole + Math.max(...long(/^vec2$/)) + long(/^(?!.*[34]$)/).filter((of) => of === 1).length;
}
