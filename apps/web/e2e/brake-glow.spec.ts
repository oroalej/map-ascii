import { expect, test } from '@playwright/test';
import { classId, MAX_CLASSES } from '../../../packages/renderer/src/classes';
import { cellBits } from '../../../packages/renderer/src/life/config';
import { BRAKE_GLOW } from '../../../packages/renderer/src/life/lamps';
import { LampState, lightByte } from '../../../packages/renderer/src/life/lights';
import { fullscreenVertex } from '../../../packages/renderer/src/shaders/fullscreen';
import { glyphFragmentFor } from '../../../packages/renderer/src/shaders/glyph';
import { mapGlyphs, themes } from '../../../packages/renderer/src/theme';
import { cellHash } from '../../../packages/renderer/src/glyphs/select';

test('brake lamps redden the road by night, under canopies too, and nothing else', async ({
  page,
}) => {
  for (const name of ['dark', 'light'] as const) {
    const theme = themes[name];
    const glyphs = [' ', ...mapGlyphs(theme).filter((g) => g !== ' ')];
    const block = glyphs.indexOf('█');
    const cw = 6,
      ch = 9;
    // Guarantee a moon glint in the water receiver: red spill must preserve it.
    let glintOrigin = 0;
    while ((cellHash(glintOrigin + 2, 0) & 1023) >= 40) glintOrigin++;
    const result = await page.evaluate(
      (input) => {
        const canvas = document.createElement('canvas');
        document.body.replaceChildren(canvas);
        document.body.style.margin = '0';
        const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })!;
        if (!gl) throw new Error('WebGL2 unavailable');
        const buildProgram = (fragment: string) => {
          const program = gl.createProgram();
          for (const [type, source] of [
            [gl.VERTEX_SHADER, input.vertex],
            [gl.FRAGMENT_SHADER, fragment],
          ] as const) {
            const shader = gl.createShader(type)!;
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
              throw new Error(gl.getShaderInfoLog(shader)!);
            gl.attachShader(program, shader);
          }
          gl.linkProgram(program);
          if (!gl.getProgramParameter(program, gl.LINK_STATUS))
            throw new Error(gl.getProgramInfoLog(program)!);
          return program;
        };
        const program = buildProgram(input.fragment);
        gl.useProgram(program);
        gl.bindVertexArray(gl.createVertexArray());
        const texture = (w: number, h: number, data: Uint8Array, channels = 4) => {
          const tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            channels === 1 ? gl.R8 : gl.RGBA8,
            w,
            h,
            0,
            channels === 1 ? gl.RED : gl.RGBA,
            gl.UNSIGNED_BYTE,
            data,
          );
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          return tex;
        };
        const blank = texture(1, 1, new Uint8Array(4));
        // Every cell fully lit (the select pass's light, gpu.ts shadeTex): no shadows here.
        const lit = texture(256, 8, new Uint8Array(256 * 8 * 4).fill(255));
        type Value = number | readonly number[] | WebGLTexture;
        const uniforms = (values: Record<string, Value>) => {
          let unit = 0;
          for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
            const info = gl.getActiveUniform(program, i)!;
            const loc = gl.getUniformLocation(program, info.name);
            const value = values[info.name.replace(/\[0\]$/, '')];
            if (info.type === gl.SAMPLER_2D) {
              gl.activeTexture(gl.TEXTURE0 + unit);
              gl.bindTexture(gl.TEXTURE_2D, value instanceof WebGLTexture ? value : blank);
              gl.uniform1i(loc, unit++);
            } else if (value !== undefined) {
              const a = typeof value === 'number' ? [value] : (value as number[]);
              if (info.type === gl.FLOAT) gl.uniform1fv(loc, a);
              else if (info.type === gl.FLOAT_VEC2) gl.uniform2fv(loc, a);
              else if (info.type === gl.FLOAT_VEC3) gl.uniform3fv(loc, a);
              else if (info.type === gl.INT_VEC2) gl.uniform2iv(loc, a);
              else if (info.type === gl.INT_VEC3) gl.uniform3iv(loc, a);
              else if (info.type === gl.UNSIGNED_INT_VEC2) gl.uniform2uiv(loc, a);
              else gl.uniform1iv(loc, a);
            }
          }
        };
        // Deterministic ordinary glyph ink isolates shader behavior from font antialiasing.
        const ink = new Uint8Array(input.glyphs.length * input.cw * input.ch);
        input.glyphs.forEach((glyph, slot) => {
          for (let y = 0; y < input.ch; y++)
            for (let x = 0; x < input.cw; x++)
              ink[y * input.glyphs.length * input.cw + slot * input.cw + x] =
                glyph === ' ' ? 0 : glyph === '▓' ? 210 : glyph === '▒' ? 160 : 255;
        });
        const atlas = texture(input.glyphs.length * input.cw, input.ch, ink, 1);
        const colors = new Array<number>(input.maxClasses * 3).fill(0);
        colors[input.crown * 3 + 1] = 0.8;
        colors[input.roof * 3 + 2] = 0.8;
        const common = {
          u_shade: lit,
          u_atlas: atlas,
          u_cell: [input.cw, input.ch],
          u_columns: input.glyphs.length,
          u_background: input.background,
          u_accent: [0.2, 0.8, 1],
          u_colors: colors,
          u_fillColors: colors,
          u_cellBits: input.bits,
          u_crownClass: input.crown,
          u_crownSun: [0, 0, 1],
          u_vehicleOccluders: input.occluders,
          u_lampShow: 1,
          u_origin: [input.glintOrigin, 0],
          u_moon: 1,
          u_shimmer: 0,
        };
        /** Road, roof, water, crown, road, half crown, half roof: a brake cone lies over them all. */
        const n = 7;
        let activeLight: WebGLTexture | null = null;
        canvas.width = n * input.cw;
        canvas.height = input.ch;
        const surfaces = [
          input.road,
          input.roof,
          input.water,
          input.crown,
          input.road,
          input.crown,
          input.road,
        ];
        const selected = new Uint8Array(n * 4);
        const sub = new Uint8Array(n * 2 * 3 * 4);
        surfaces.forEach((cls, x) => {
          // Real filled roads reconstruct their background after foreground lighting.
          selected.set([0, cls, 0, cls], x * 4);
          for (let y = 0; y < 3; y++)
            for (let sx = 0; sx < 2; sx++)
              sub[(y * n * 2 + x * 2 + sx) * 4] =
                x === 6 ? input.roof : x === 5 && sx === 0 ? input.road : cls;
        });
        const selectedTex = texture(n, 1, selected);
        const subTex = texture(n * 2, 3, sub);
        const render = (daylight: number) => {
          gl.viewport(0, 0, canvas.width, canvas.height);
          uniforms({
            ...common,
            u_height: canvas.height,
            u_glyphs: selectedTex,
            u_subClass: subTex,
            u_daylight: daylight,
            // What the lamps go by (life/lamp-day.ts): no storm here.
            u_lampDay: daylight,
            u_light: activeLight ?? blank,
          });
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          const pixels = new Uint8Array(canvas.width * canvas.height * 4);
          gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          const pixel = (x: number, offset = 1) =>
            Array.from(pixels.slice((x * input.cw + offset) * 4, (x * input.cw + offset) * 4 + 3));
          return {
            cells: Array.from({ length: n }, (_, x) => pixel(x)),
            brakeEdge: [pixel(5), pixel(5, input.cw - 1)],
            neighborEdge: pixel(0, input.cw - 1),
          };
        };
        const day = render(1),
          night = render(0);
        const light = new Uint8Array(n * 4);
        for (let x = 0; x < n; x++) light.set([77, input.brakeGlow, 0, 255], x * 4);
        activeLight = texture(n, 1, light);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        const brakeNight = render(0),
          brakeDay = render(1);
        const withNeighbor = (kind: number, ownStrength = 77) => {
          light.set([ownStrength, input.brakeGlow, 0, 255], 0);
          light.set([255, kind, 0, 255], 4);
          gl.bindTexture(gl.TEXTURE_2D, activeLight);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, light);
          return render(0).neighborEdge;
        };
        const neighborHeadlight = withNeighbor(input.headlightBeam),
          neighborStreetlight = withNeighbor(input.streetlightPool),
          belowThreshold = withNeighbor(input.headlightBeam, 2);
        // A bank lamp reflects into a water cell covered by a brake cone. Beam metadata
        // must not change the reflected lamp's colour, even with solid water glyph ink.
        canvas.width = input.cw;
        canvas.height = input.ch * 2;
        const waterSelected = texture(
          1,
          2,
          new Uint8Array([
            0,
            input.road,
            0,
            input.road,
            input.block & 255,
            input.water | ((input.block >> 8) << 6),
            0,
            input.water,
          ]),
        );
        const waterSub = new Uint8Array(2 * 6 * 4);
        for (let y = 0; y < 6; y++)
          for (let x = 0; x < 2; x++) waterSub[(y * 2 + x) * 4] = y < 3 ? input.road : input.water;
        const waterSubTex = texture(2, 6, waterSub);
        const reflectedLight = new Uint8Array([
          200,
          input.streetlightPool,
          0,
          255,
          77,
          input.brakeGlow,
          0,
          255,
        ]);
        const reflectionTex = texture(1, 2, reflectedLight);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        const waterReflection = (beam: number, bankStrength = 200) => {
          reflectedLight[0] = bankStrength;
          reflectedLight[5] = beam;
          // Ordinary beams weakly illuminate water themselves. The reference retains the
          // same filtered strengths but leaves this cell unclaimed, isolating bank reflection.
          reflectedLight[7] = beam === input.brakeGlow ? 255 : 0;
          gl.bindTexture(gl.TEXTURE_2D, reflectionTex);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 2, gl.RGBA, gl.UNSIGNED_BYTE, reflectedLight);
          gl.viewport(0, 0, canvas.width, canvas.height);
          uniforms({
            ...common,
            u_height: canvas.height,
            u_glyphs: waterSelected,
            u_subClass: waterSubTex,
            u_light: reflectionTex,
            u_daylight: 0,
            u_lampDay: 0,
            u_moon: 0,
          });
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          const pixel = new Uint8Array(4);
          gl.readPixels(1, input.ch - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          return Array.from(pixel.slice(0, 3));
        };
        const reflectedBrake = waterReflection(input.brakeGlow),
          reflectedHeadlight = waterReflection(input.headlightBeam),
          unlitWater = waterReflection(input.headlightBeam, 0);
        if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error');
        return {
          day,
          night,
          brakeNight,
          brakeDay,
          neighborHeadlight,
          neighborStreetlight,
          belowThreshold,
          reflectedBrake,
          reflectedHeadlight,
          unlitWater,
        };
      },
      {
        vertex: fullscreenVertex,
        fragment: glyphFragmentFor({ focus: false, effectClocks: false }),
        maxClasses: MAX_CLASSES,
        glyphs,
        block,
        cw,
        ch,
        glintOrigin,
        background: theme.background.slice(0, 3),
        bits: Array.from(cellBits()),
        road: classId('road_major'),
        roof: classId('building'),
        water: classId('water_river'),
        crown: classId('tree_crown'),
        occluders: [classId('tree'), classId('tree_crown'), classId('trees')],
        brakeGlow: lightByte(LampState.beam, BRAKE_GLOW.seed),
        headlightBeam: lightByte(LampState.beam, 0),
        streetlightPool: lightByte(LampState.working, 0),
      },
    );
    const redness = (pixel: number[]) => pixel[0]! - (pixel[1]! + pixel[2]!) / 2;
    expect(result.neighborHeadlight).toEqual(result.brakeNight.neighborEdge);
    expect(result.neighborStreetlight).toEqual(result.brakeNight.neighborEdge);
    expect(result.belowThreshold).toEqual(result.night.neighborEdge);
    expect(result.reflectedBrake).toEqual(result.reflectedHeadlight);
    expect(result.reflectedHeadlight).not.toEqual(result.unlitWater);
    expect(redness(result.brakeNight.cells[0]!)).toBeGreaterThan(
      redness(result.night.cells[0]!) + 10,
    );
    for (const x of [1, 2, 3, 6]) expect(result.brakeNight.cells[x]).toEqual(result.night.cells[x]);
    if (name === 'dark') expect(result.night.cells[2]).not.toEqual(result.day.cells[2]);
    expect(result.brakeDay.cells).toEqual(result.day.cells);
    expect(redness(result.brakeNight.brakeEdge[0]!)).toBeGreaterThan(
      redness(result.night.brakeEdge[0]!) + 10,
    );
    expect(result.brakeNight.brakeEdge[1]).toEqual(result.night.brakeEdge[1]);
  }
});
