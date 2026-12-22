/**
 * A linked program and a setter for each uniform it declares. This is all the renderer needs of a
 * WebGL helper library, so nothing of one is downloaded with the map.
 */
type GL = WebGL2RenderingContext;
type Setter = (value: unknown) => void;
export type ProgramInfo = { program: WebGLProgram; uniformSetters: Record<string, Setter> };

type Numbers = Float32List & Int32List & Uint32List;

/** The upload for each uniform type; arrays take a flat list. Null for a sampler. */
function setterFor(
  gl: GL,
  { name, type }: WebGLActiveInfo,
  at: WebGLUniformLocation,
  array: boolean,
): Setter | null {
  const list = (upload: (value: Numbers) => void) => upload as Setter;
  switch (type) {
    case gl.FLOAT:
      return array
        ? list((v) => gl.uniform1fv(at, v))
        : (value) => gl.uniform1f(at, value as number);
    case gl.FLOAT_VEC2:
      return list((v) => gl.uniform2fv(at, v));
    case gl.FLOAT_VEC3:
      return list((v) => gl.uniform3fv(at, v));
    case gl.FLOAT_VEC4:
      return list((v) => gl.uniform4fv(at, v));
    case gl.INT:
    case gl.BOOL:
      return array ? list((v) => gl.uniform1iv(at, v)) : (value) => gl.uniform1i(at, Number(value));
    case gl.INT_VEC2:
      return list((v) => gl.uniform2iv(at, v));
    case gl.INT_VEC3:
      return list((v) => gl.uniform3iv(at, v));
    case gl.INT_VEC4:
      return list((v) => gl.uniform4iv(at, v));
    case gl.UNSIGNED_INT:
      return array
        ? list((v) => gl.uniform1uiv(at, v))
        : (value) => gl.uniform1ui(at, value as number);
    case gl.UNSIGNED_INT_VEC2:
      return list((v) => gl.uniform2uiv(at, v));
    case gl.UNSIGNED_INT_VEC3:
      return list((v) => gl.uniform3uiv(at, v));
    case gl.UNSIGNED_INT_VEC4:
      return list((v) => gl.uniform4uiv(at, v));
    case gl.FLOAT_MAT4:
      return (value) => gl.uniformMatrix4fv(at, false, value as Float32List);
    case gl.SAMPLER_2D:
    case gl.SAMPLER_2D_ARRAY:
    case gl.INT_SAMPLER_2D:
    case gl.UNSIGNED_INT_SAMPLER_2D:
      return null;
    default:
      throw new Error(`ASCII Atlas: no setter for ${name}, of type 0x${type.toString(16)}`);
  }
}

/** Reads a linked program's uniforms. Each sampler gets a texture unit of its own. */
export function createProgramInfo(gl: GL, program: WebGLProgram): ProgramInfo {
  const uniformSetters: Record<string, Setter> = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  let units = 0;
  for (let i = 0; i < count; i++) {
    const uniform = gl.getActiveUniform(program, i);
    const at = uniform && gl.getUniformLocation(program, uniform.name);
    // Built-ins such as gl_VertexID have no location.
    if (!uniform || !at) continue;
    const array = uniform.name.endsWith('[0]');
    const name = array ? uniform.name.slice(0, -3) : uniform.name;
    const setter = setterFor(gl, uniform, at, array);
    if (setter) {
      uniformSetters[name] = setter;
      continue;
    }
    const unit = units++;
    const target = uniform.type === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    uniformSetters[name] = (texture) => {
      gl.uniform1i(at, unit);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, (texture as WebGLTexture | undefined) ?? null);
    };
  }
  return { program, uniformSetters };
}

/** Uploads values to the current program by uniform name; names it doesn't declare are ignored. */
export function setUniforms(info: ProgramInfo, values: Record<string, unknown>): void {
  for (const name in values) info.uniformSetters[name]?.(values[name]);
}
