import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asciiBox, asciiGrid, asciiPass, type AsciiFrame } from './ascii';
import { ASCII, bandShows, RAMPS, Stuff } from './characters';
import { project, unproject } from './camera';
import { classId, markerClasses, priority } from './classes';
import type { PickGrid } from './drawings/frame';
import type * as GpuModule from './gpu';
import { KITS } from './drawings/roofs';
import { setChangedUniforms, type CellTargets, type GL } from './gpu';
import { deletePrograms, type Programs } from './gpu-context';
import { placeGrid, type View } from './grid';
import { waterLit } from './river/draw';
import type { SceneTarget } from './scene';
import {
  asciiFragment,
  dropsFragment,
  LETTERS,
  overRainGlsl,
  PRINTED,
  SHAPES,
} from './shaders/ascii';
import { roofFragment } from './shaders/drawings/roofs';
import { markFragment } from './shaders/drawings/streets';
import { inkTreeFragment } from './shaders/drawings/trees';

vi.mock('./gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));

const view = (over: Partial<View> = {}): View => ({
  camera: { lat: 13.62, lng: 123.19, zoom: 17.4 },
  dpr: 2,
  cellDev: { w: 7, h: 11 },
  labelDev: { w: 18, h: 36 },
  detailZoom: 18,
  width: 641,
  height: 399,
  ...over,
});
const gridFor = (v: View) => placeGrid(v, v.cellDev, 200, 80).grid;
/** The view after a pan of so many device px. */
const panned = (v: View, x: number, y: number): View => {
  const { lng, lat, zoom } = v.camera;
  const [left, top] = project(lng, lat, zoom);
  const [east, south] = unproject(left + x / v.dpr, top + y / v.dpr, zoom);
  return { ...v, camera: { lng: east, lat: south, zoom } };
};

it('gives a character a box of whole px, that grows with zoom between its bounds', () => {
  const zooms = Array.from({ length: 45 }, (_, i) => i / 2);
  const { width, zoom: from, most } = ASCII.char;
  for (const dpr of [1, 1.5, 2, 3]) {
    const boxes = zooms.map((zoom) => asciiBox(zoom, dpr));
    for (const box of boxes) for (const side of box) expect(Number.isInteger(side)).toBe(true);
    for (const side of [0, 1] as const) {
      const sizes = boxes.map((box) => box[side]);
      expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    }
    expect(boxes[0]).toEqual(asciiBox(from, dpr));
    expect(boxes[0]![0]).toBe(Math.round(width * dpr));
    expect(boxes.at(-1)![0]).toBe(Math.round(most * dpr));
    for (const [w, h] of boxes) expect(h).toBeGreaterThan(w);
  }
  expect(asciiBox(22, 2)[0]).toBeGreaterThan(asciiBox(0, 2)[0]);
});

it('keeps a character as large on a dense screen, to the nearest px', () => {
  for (const zoom of [12, 16.5, 18, 20])
    for (const dpr of [2, 3])
      asciiBox(zoom, dpr).forEach((side, i) =>
        // Half a px of its own rounding, and half a CSS px of the other's. The height goes by the width,
        // which has been rounded too.
        expect(Math.abs(side - asciiBox(zoom, 1)[i]! * dpr)).toBeLessThanOrEqual(
          (0.5 + dpr / 2) * (i ? 1 + ASCII.tall : 1),
        ),
      );
});

it('has a character grow wider and taller at the same zooms, so it changes less often', () => {
  for (const dpr of [1, 2, 2.625, 3])
    for (let zoom = 15; zoom < 21; zoom += 0.01) {
      const [[wide, tall], [wider, taller]] = [asciiBox(zoom, dpr), asciiBox(zoom + 0.01, dpr)];
      expect(taller > tall, `${zoom} ${dpr}`).toBe(wider > wide);
    }
});

it('covers the screen with characters', () => {
  for (const [width, height] of [
    [641, 399],
    [640, 400],
    [3, 2],
  ] as const) {
    const v = view({ width, height });
    const { box, slots, offset } = asciiGrid(v, gridFor(v));
    [width, height].forEach((size, i) => {
      expect(offset[i]).toBeGreaterThanOrEqual(0);
      expect(offset[i]).toBeLessThan(box[i]!);
      expect(slots[i]! * box[i]!).toBeGreaterThanOrEqual(size + offset[i]!);
    });
  }
});

it('keeps each character on its own piece of ground through a pan', () => {
  const v = view();
  const { box, base, offset } = asciiGrid(v, gridFor(v));
  for (const [x, y] of [
    [1, 0],
    [0, -1],
    [5, 3],
    [box[0], 0],
    [-200, 1301],
  ] as const) {
    const moved = panned(v, x, y);
    const after = asciiGrid(moved, gridFor(moved));
    expect(after.box).toEqual(box);
    [x, y].forEach((by, i) => {
      const [was, now] = [
        base[i]! * box[i]! + offset[i]!,
        after.base[i]! * box[i]! + after.offset[i]!,
      ];
      expect(now - was).toBe(by);
    });
  }
  // The cells' own window may start elsewhere: the ground under the screen is the same.
  expect(asciiGrid(v, placeGrid(v, v.cellDev, 300, 120, { cols: 9, rows: 4 }).grid)).toEqual(
    asciiGrid(v, gridFor(v)),
  );
});

it('holds each character once, few enough for a byte, with the blank first', () => {
  expect(new Set(LETTERS).size).toBe(LETTERS.length);
  expect(LETTERS.length).toBeLessThanOrEqual(256);
  // What nothing was picked for prints nothing.
  expect(LETTERS[0]).toBe(' ');
  for (const letter of [...RAMPS.flat(), ...SHAPES]) {
    expect(letter).toHaveLength(1);
    expect(LETTERS).toContain(letter);
  }
  expect(new Set(SHAPES).size).toBe(SHAPES.length);
});

it('gives every material characters, a tone and a tint', () => {
  const materials = Object.values(Stuff);
  expect([...materials].sort((a, b) => a - b)).toEqual(RAMPS.map((_, i) => i));
  for (const ramp of RAMPS) expect(new Set(ramp).size).toBeGreaterThan(2);
  for (const list of [ASCII.tone, ASCII.tint]) expect(list).toHaveLength(RAMPS.length);
});

const inked = 3;
let gl: GL;
let calls: Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => {
  vi.clearAllMocks();
  calls = {};
  // Every GL constant is its own name, and everything it makes is an object of its own.
  gl = new Proxy(
    {},
    {
      get: (_, key: string) =>
        /^[A-Z]/.test(key)
          ? key
          : (calls[key] ??= vi.fn(() => (key === 'isContextLost' ? false : { made: key }))),
    },
  ) as unknown as GL;
  const context = {
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    fillText() {},
    // One texel in `inked` has ink.
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) =>
        i % (inked * 4) === 3 ? 255 : 0,
      ),
    }),
  };
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => context;
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const setup = () => {
  const program = (name: string) => ({ program: name, uniformSetters: {} });
  const programs = {
    pick: program('pick'),
    print: program('print'),
    emptyVao: 'vao',
    streetText: {},
    glyphVariants: new Map(),
    optional: new Map([['drops', { info: program('drops') }]]),
  } as unknown as Programs;
  for (const name of ['labels', 'cell', 'select', 'glyph'] as const) programs[name] = programs.pick;
  const scene = { width: 321, height: 200, texture: 'scene' } as unknown as SceneTarget;
  const targets = {
    sub: { classTex: 'classes' },
    subBase: { classTex: 'classes without crowns' },
    lifeTex: 'life',
    overlayTex: 'names',
  } as unknown as CellTargets;
  const pass = (v: View, font = 'Mono', more: Partial<AsciiFrame> = {}) =>
    asciiPass(gl, programs, scene, targets, {
      view: v,
      grid: gridFor(v),
      labelGrid: placeGrid(v, v.labelDev, 80, 30).grid,
      label: { atlasTex: 'label atlas', atlas: { columns: 16 } },
      labelColor: [1, 1, 1],
      weather: { rain: 0, wind: null },
      moonlight: 0,
      fresh: true,
      font,
      ...more,
    } as unknown as AsciiFrame);
  return { programs, pass };
};
/** What the last pass gave each program. */
const uniforms = () => {
  const given = vi.mocked(setChangedUniforms).mock.calls;
  const of = (name: string) =>
    given.filter(([info]) => (info.program as unknown) === name).at(-1)?.[1] ?? {};
  return { pick: of('pick'), drops: of('drops'), print: of('print') };
};

it('reads the ground without the crowns once trees draw themselves', () => {
  const { pass } = setup();
  pass(view(), 'Mono', { crowned: true });
  expect(uniforms().pick.u_subClass).toBe('classes');
  pass(view(), 'Mono', { crowned: false });
  expect(uniforms().pick.u_subClass).toBe('classes without crowns');
});

it('picks one texel a character off screen, then prints them on the canvas', () => {
  const { programs, pass } = setup();
  const v = view();
  pass(v);
  const { slots, box, offset } = asciiGrid(v, gridFor(v));
  expect(calls.useProgram!.mock.calls).toEqual([['pick'], ['print']]);
  expect(calls.viewport!.mock.calls).toEqual([
    [0, 0, ...slots],
    [0, 0, ...slots],
    [0, 0, v.width, v.height],
  ]);
  expect(calls.bindFramebuffer!.mock.calls.slice(-2)).toEqual([
    ['FRAMEBUFFER', programs.ascii!.framebuffer],
    ['FRAMEBUFFER', null],
  ]);
  expect(calls.drawArrays).toHaveBeenCalledTimes(2);
  const { pick, print } = uniforms();
  expect(pick).toMatchObject({ u_scene: 'scene', u_box: box, u_offset: offset });
  expect(print).toMatchObject({
    u_picks: programs.ascii!.picks,
    u_overlay: 'names',
    u_box: box,
    u_offset: offset,
  });
  // Both know the characters in the same order.
  expect(pick.u_shapes).toBe(programs.ascii!.letters!.shapes);
  expect(print.u_letters).toBe(programs.ascii!.letters!.ink);
});

it('gives the ground as much moonlight as there is, for the views from afar', () => {
  const { pass } = setup();
  for (const moonlight of [0, 0.5, 1]) {
    pass(view(), 'Mono', { moonlight });
    expect(uniforms().pick.u_moonlight).toBe(moonlight);
  }
});

it('draws a river as one band from where its banks are too small, brighter by day', () => {
  const { pass } = setup();
  const at = (zoom: number) => view({ camera: { lat: 13.62, lng: 123.19, zoom } });
  for (const [zoom, band] of [
    [14, 1],
    [16.5, 1],
    // Its banks and waves come little by little.
    [17, expect.closeTo(0.55, 1) as number],
    [18, 0],
  ] as const) {
    pass(at(zoom), 'Mono', { daylight: 0.25 });
    expect(uniforms().pick, `${zoom}`).toMatchObject({ u_band: band, u_day: 0.25 });
    expect(bandShows(at(zoom).camera)).toBe(band === 1);
    // Before that, whatever is drawn on the water up close is gone.
    if (band === 1) expect(waterLit({ view: at(zoom), weather: { waterFeatures: true }, focused: false })).toBe(0); // prettier-ignore
  }
});

it('darkens the roofs of whoever sleeps, and none before it is known who does', () => {
  const { pass } = setup();
  pass(view());
  expect(new Set(uniforms().pick.u_awake as Float32Array)).toEqual(new Set([1]));
  const awake = new Float32Array(3);
  pass(view(), 'Mono', { awake });
  expect(uniforms().pick.u_awake).toBe(awake);
});

const POURS = { weather: { rain: 1, wind: null }, rainColor: [1, 1, 1] } as const;

it('works out the rain once a character, for the print to read', () => {
  const { programs, pass } = setup();
  const v = view();
  const { slots, box, offset } = asciiGrid(v, gridFor(v));
  pass(v);
  expect(uniforms().print).toMatchObject({ u_rains: false });
  calls.useProgram!.mockClear();
  calls.viewport!.mockClear();
  pass(v, 'Mono', { ...POURS, fresh: false });
  expect(calls.useProgram!.mock.calls).toEqual([['drops'], ['print']]);
  expect(calls.viewport!.mock.calls.slice(-2)).toEqual([
    [0, 0, ...slots],
    [0, 0, v.width, v.height],
  ]);
  const { drops } = programs.ascii!;
  expect(uniforms().drops).toMatchObject({ u_box: box, u_offset: offset });
  expect(uniforms().print).toMatchObject({ u_rains: true, u_drops: drops!.picks });
  // It goes with the characters it is for.
  pass(view({ width: v.width + 100 }), 'Mono', POURS);
  expect(calls.deleteTexture).toHaveBeenCalledWith(drops!.picks);
  expect(programs.ascii!.drops).not.toBe(drops);
});

it('prints the map without rain while the program for that links', () => {
  const { programs, pass } = setup();
  programs.optional!.set('drops', { failed: true });
  pass(view(), 'Mono', POURS);
  expect(calls.useProgram!.mock.calls).toEqual([['pick'], ['print']]);
  expect(uniforms().print).toMatchObject({ u_rains: false });
});

it('lets rain fall as characters that lie along the wind, and in sheets only when it pours', () => {
  const { pass } = setup();
  const rainy = (dir: [number, number], more: Partial<AsciiFrame['weather']> = {}) => {
    pass(view(), 'Mono', {
      weather: { rain: 1, wind: { dir, strength: 1, from: 0 }, ...more },
      rainColor: [1, 1, 1],
      time: 12,
    });
    const { drops } = uniforms();
    expect(drops.u_time).toBe(12);
    return drops as Record<string, number[]>;
  };
  const strokes = (
    [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
    ] as [number, number][]
  ).map((dir) => LETTERS[rainy(dir).u_dropGlyphs![0]!]);
  expect(strokes).toEqual(['-', '\\', '|', '/']);
  expect(rainy([1, 1]).u_dense![1]).toBeGreaterThan(0.1);
  expect(rainy([1, 1], { kind: 'drizzle' }).u_dense![1]).toBe(0);
});

it('shows the rain by night in the light of lamps and headlights', () => {
  const { pass } = setup();
  pass(view(), 'Mono', POURS);
  // By day, and before the drawings have loaded, the lights count for nothing.
  expect(uniforms().drops).toMatchObject({ u_shines: [0, 0], u_beamed: 0 });
  const drawMoving = vi.fn();
  const beams = vi.fn(() => {
    // What this frame's headlights light is known once whoever moves is drawn.
    expect(drawMoving).toHaveBeenCalledOnce();
    return { u_beams: 'beams', u_beamed: 1 };
  });
  pass(view(), 'Mono', { ...POURS, dark: [1, 0.5], beams, drawMoving });
  const { drops } = uniforms();
  expect(drops).toMatchObject({ u_shines: [1, 0.5], u_beams: 'beams', u_beamed: 1 });
  // All that the rain asks for of the lights and their grid is there.
  for (const name of ['u_lights', 'u_shift', 'u_cell']) {
    expect(dropsFragment).toMatch(new RegExp(`uniform \\w+ ${name};`));
    expect(drops).toHaveProperty(name);
  }
});

it('lights the printed characters with the flashlight, and picks none anew for it', () => {
  const { pass } = setup();
  pass(view());
  // The print does nothing for a light with no strength.
  expect((uniforms().print.u_light as number[]).at(-1)).toBe(0);
  calls.useProgram!.mockClear();
  const light = { at: [300, 200], reach: 180, strength: 0.5, day: [2, 1.8, 1.2] } as const;
  pass(view(), 'Mono', { light, fresh: false });
  expect(calls.useProgram!.mock.calls).toEqual([['print']]);
  expect(uniforms().print).toMatchObject({
    u_light: [300, 200, 180, 0.5],
    u_lightDay: [2, 1.8, 1.2],
  });
});

/** What a shader turns each letter into (`swapped`). */
const swapsOf = (glsl: string) => {
  const swaps = new Map([...glsl.matchAll(/glyph == (\d+) \? (\d+)/g)].map(([, from, to]) => [Number(from), Number(to)])); // prettier-ignore
  return (glyph: number) => PRINTED[swaps.get(glyph) ?? glyph]!;
};

it('prints what is thin with heavier characters in the light, and keeps every other', () => {
  const heavier = swapsOf(/int heavier\([^]*?\n}/.exec(asciiFragment)![0]);
  const lit = (letters: string) => [...letters].map((c) => heavier(LETTERS.indexOf(c))).join('');
  // The letters that no drop hides turn into the same ones.
  PRINTED.forEach((letter, i) => expect(heavier(i)).toBe(lit(letter)));
  expect(lit(' .,:"')).toBe(':+v*w');
  // The lines of streets and roofs, crowns, vehicles and people.
  expect(lit('/\\|_-=#%&@o[]()~')).toBe('/\\|_-=#%&@o[]()~');
});

it('shows no grain in the light in a gap that a drawing leaves on purpose', () => {
  expect(asciiFragment).toContain('if (lit <= 0.5 || peakOf(color) <= 0.0) return code;');
  // They have those in black: beside bars, ties and alleys, between sheets, and in a crown's shade.
  const black = `glyph == ${LETTERS.indexOf(' ')} ? vec3(0.0) : `;
  expect(markFragment).toContain(`inked = ${black}ink;`);
  const roofs = roofFragment(KITS, 1);
  const [, after] = roofs.split(`== 1) glyph = ${LETTERS.indexOf(' ')};`);
  expect(/ink = .*;/.exec(after!)![0]).toBe(`ink = ${black}paint.rgb * light;`);
  const crown = inkTreeFragment.replace(/\/\/.*/g, '').trimEnd();
  expect(crown).toMatch(/if \(glyph == 0\) color = vec3\(0\.0\);\s*put\(glyph, color .*\);\s*\}$/);
});

it("prints the map and whoever moves over it in a storm's lightning alike", () => {
  const { pass } = setup();
  const printMoving = vi.fn();
  pass(view(), 'Mono', { flash: 0.6, printMoving });
  expect(uniforms().print).toMatchObject({ u_flash: 0.6 });
  expect(printMoving).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    expect.objectContaining({ u_flash: 0.6 }),
  );
});

it('dries the grass by the day of the year, where on the ground it lies', () => {
  const { pass } = setup();
  pass(view());
  // While nothing is dry the weeds are left out too: there are only dry ones.
  expect(uniforms().pick).toMatchObject({ u_straw: 0, u_weeds: 0, u_meterOrigin: [0, 0] });
  const weather = {
    rain: 0,
    wind: null,
    year: { dry: 0.4, river: 0, kinds: [] },
    meterOrigin: [12, 34],
    meterStep: [0.5, 0.9],
  } as const;
  pass(view(), 'Mono', { weather });
  expect(uniforms().pick).toMatchObject({
    u_straw: 0.4,
    u_weeds: 0.7,
    u_meterOrigin: [12, 34],
    u_meterStep: [0.5, 0.9],
  });
  pass(view({ camera: { lat: 13.62, lng: 123.19, zoom: 12.6 } }), 'Mono', { weather });
  expect(uniforms().pick).toMatchObject({ u_straw: 0.4, u_weeds: 0 });
});

it("draws over the ground's characters before they are printed", () => {
  const { programs, pass } = setup();
  const v = view();
  const { slots, box } = asciiGrid(v, gridFor(v));
  const drawGround = vi.fn(() => {
    // The ground is picked, and its picks are still what is drawn into.
    expect(calls.useProgram!.mock.calls).toEqual([['pick']]);
    expect(calls.bindFramebuffer!.mock.lastCall).toEqual(['FRAMEBUFFER', programs.ascii!.ground]);
  });
  // Then whoever moves, on a copy of it, so the next frame needs only the copy again.
  const drawMoving = vi.fn(() => {
    expect(calls.blitFramebuffer).toHaveBeenCalled();
    expect(calls.bindFramebuffer!.mock.lastCall).toEqual([
      'FRAMEBUFFER',
      programs.ascii!.framebuffer,
    ]);
  });
  // Between them come the lights in the wet ground, for whoever moves to be over.
  const drawWet = vi.fn(() => {
    expect(calls.blitFramebuffer).toHaveBeenCalled();
    expect(drawMoving).toHaveBeenCalledTimes(drawWet.mock.calls.length - 1);
  });
  pass(v, 'Mono', { drawGround, drawWet, drawMoving });
  const at: unknown = expect.objectContaining({ slots, box });
  expect(drawGround).toHaveBeenCalledExactlyOnceWith(at);
  expect(drawMoving).toHaveBeenCalledExactlyOnceWith(at);
  expect(calls.useProgram!.mock.calls).toEqual([['pick'], ['print']]);
  pass(v, 'Mono', { drawGround, drawWet, drawMoving, fresh: false });
  expect(drawGround).toHaveBeenCalledOnce();
  expect(drawWet).toHaveBeenCalledTimes(2);
  expect(drawMoving).toHaveBeenCalledTimes(2);
  expect(calls.useProgram!.mock.calls.slice(2)).toEqual([['print']]);
  expect(calls.generateMipmap).toHaveBeenCalledOnce();
});

it("puts the clouds' shadows into the copy, and copies the ground as it is without them", () => {
  const { programs, pass } = setup();
  const drawMoving = vi.fn();
  const shadeGround = vi.fn((_: PickGrid, ground: WebGLTexture) => {
    expect(ground).toBe(programs.ascii!.groundPicks);
    expect(calls.bindFramebuffer!.mock.lastCall).toEqual([
      'FRAMEBUFFER',
      programs.ascii!.framebuffer,
    ]);
    expect(drawMoving).toHaveBeenCalledTimes(shadeGround.mock.calls.length - 1);
    return true;
  });
  pass(view(), 'Mono', { shadeGround, drawMoving });
  // They drift on while the ground stays as it was drawn.
  pass(view(), 'Mono', { shadeGround, drawMoving, fresh: false, shake: [1, -2] });
  expect(shadeGround.mock.calls.map((call: unknown[]) => call[2])).toEqual([
    [0, 0],
    [1, -2],
  ]);
  expect(calls).not.toHaveProperty('blitFramebuffer');
  pass(view(), 'Mono', { shadeGround: () => false, drawMoving });
  expect(calls.blitFramebuffer).toHaveBeenCalledOnce();
  expect(calls.bindFramebuffer!.mock.calls).toContainEqual([
    'READ_FRAMEBUFFER',
    programs.ascii!.ground,
  ]);
  expect(drawMoving).toHaveBeenCalledTimes(3);
});

it('prints whoever glides last, over the map, with what the map was printed with', () => {
  const { programs, pass } = setup();
  const printMoving = vi.fn(() => {
    expect(calls.drawArrays).toHaveBeenCalledTimes(2);
    expect(calls.bindFramebuffer!.mock.lastCall).toEqual(['FRAMEBUFFER', null]);
  });
  pass(view(), 'Mono', { printMoving });
  const { picks, framebuffer, letters } = programs.ascii!;
  expect(printMoving).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ picks, framebuffer, groundPicks: programs.ascii!.groundPicks }),
    expect.objectContaining({ u_picks: picks, u_letters: letters!.ink, u_overlay: 'names' }),
  );
});

it('knows what every class of the ground is made of', () => {
  setup().pass(view());
  const { u_stuff } = uniforms().pick as { u_stuff: Int32Array };
  expect(u_stuff[0]).toBe(Stuff.earth);
  // Bare ground, and what is drawn over the ground rather than being it.
  const plain = new Set<string>([
    ...['terrain', 'admin_city', 'admin_subdivision', 'coastline'],
    ...markerClasses,
  ]);
  for (const name of priority.flat())
    if (!plain.has(name))
      expect(u_stuff[classId(name)], `${name} has no material`).not.toBe(Stuff.earth);
  // Every material is somewhere on the map; dry grass where the shader finds it (life/patches.ts).
  expect(new Set(u_stuff).add(Stuff.straw)).toEqual(new Set(Object.values(Stuff)));
});

it('measures each character’s ink in the six parts of its box', () => {
  setup().pass(view());
  const upload = calls.texImage2D!.mock.calls.find(([, , , width]) => width === LETTERS.length)!;
  const shapes = upload[8] as Uint8Array;
  expect(upload[4]).toBe(2);
  expect(shapes).toHaveLength(LETTERS.length * 2 * 4);
  // Four parts in the first row and two in the second; ink everywhere, so none is empty.
  const parts = Array.from(shapes).filter((_, i) => i < LETTERS.length * 4 || i % 4 < 2);
  expect(Math.min(...parts)).toBeGreaterThan(0);
  expect(Math.max(...parts)).toBe(255);
});

it('makes its textures again only for another size, zoom or font', () => {
  const { programs, pass } = setup();
  const made = () => calls.createTexture!.mock.calls.length;
  const freed = () => calls.deleteTexture!.mock.calls.map(([texture]) => texture as unknown);
  pass(view());
  // The picks of the ground and of everything, the characters and their shapes.
  expect(made()).toBe(4);
  const { picks, ground, framebuffer, letters } = programs.ascii!;
  pass(view());
  pass(panned(view(), 40, 7));
  expect(made()).toBe(4);

  // A larger canvas takes more characters, and the same ones.
  calls.deleteTexture!.mockClear();
  pass(view({ width: 900 }));
  expect(made()).toBe(6);
  expect(programs.ascii!.letters).toBe(letters);
  expect(freed()).toEqual([expect.anything(), picks]);
  expect(calls.deleteFramebuffer!.mock.calls).toEqual([[ground], [framebuffer]]);

  // Another font draws them again.
  calls.deleteTexture!.mockClear();
  pass(view({ width: 900 }), 'Other');
  expect(made()).toBe(8);
  expect(freed()).toEqual([letters!.ink, letters!.shapes]);

  // So does another size.
  const other = programs.ascii!.letters!;
  calls.deleteTexture!.mockClear();
  pass(view({ width: 900, dpr: 1 }));
  expect(freed()).toEqual(expect.arrayContaining([other.ink, other.shapes]));
  expect(programs.ascii!.letters).not.toBe(other);
});

it('goes with the programs', () => {
  const { programs, pass } = setup();
  pass(view());
  const { picks, framebuffer, letters } = programs.ascii!;
  const texture = { made: 'scene' };
  programs.scene = { texture, framebuffer: {} } as unknown as SceneTarget;
  calls.deleteTexture!.mockClear();
  deletePrograms(gl, programs);
  const freed = calls.deleteTexture!.mock.calls.map(([gone]) => gone as unknown);
  for (const gone of [picks, letters!.ink, letters!.shapes, texture])
    expect(freed.filter((one) => one === gone)).toHaveLength(1);
  expect(calls.deleteFramebuffer).toHaveBeenCalledWith(framebuffer);
  expect(programs.ascii).toBeUndefined();
  expect(programs.scene).toBeUndefined();
});

it('has letters that no drop of the rain hides, which look and weigh the same', () => {
  const copies = PRINTED.slice(LETTERS.length);
  expect(copies.length).toBeGreaterThan(0);
  expect(PRINTED.length).toBeLessThanOrEqual(256);
  expect(copies.every((letter) => LETTERS.includes(letter))).toBe(true);
  expect(new Set(copies).size).toBe(copies.length);
  const over = swapsOf(overRainGlsl);
  LETTERS.forEach((letter, i) => expect(over(i)).toBe(letter));
  expect([...overRainGlsl.matchAll(/ \? (\d+)/g)].map(([, to]) => PRINTED[Number(to)])).toEqual(
    copies,
  );
  expect(Math.min(...[...overRainGlsl.matchAll(/ \? (\d+)/g)].map(([, to]) => Number(to)))).toBe(
    LETTERS.length,
  );
});
