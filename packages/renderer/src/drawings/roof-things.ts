/**
 * What stands on the roofs of a map that leans: water tanks on their legs, aerials on their masts,
 * solar panels, coolers, stairs and washing lines. Each is a small model (upright.ts), and the shader
 * finds which stands where, by the same rule as on a flat map (shaders/drawings/roofs.ts), so nobody
 * keeps a list of them and a pan sends nothing.
 */
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { SKY } from '../life/sky';
import {
  roofSitesFragment,
  roofThingsFragment,
  roofThingsVertex,
} from '../shaders/drawings/roof-things';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lattice } from '../trees';
import { drawingUniforms, type Drawing } from './frame';
import type { Stamp } from './furniture';
import { KITS, looksOf, ROOFTOP, slabPaints, thingsAt, WASHING, washingOut } from './roofs';
import { pictures, raise, Uprights, UPRIGHT_STRIDE } from './upright';

const { clothes, tank, tanks, cooler, panels, stairs, pots, vent, glass } = ROOFTOP;
/** Each from above, and the sides of those that have some. */
const PICTURES = pictures(
  {
    clothes,
    tank,
    tanks,
    cooler,
    panels,
    stairs,
    // As it is up on its mast; the flat map's has its foot drawn with it.
    aerial: ['m', '', '·|·|·|·\n-+-+-+=\n·|·|·|·', '·|·|·\n-+-+=', '+'],
    pots,
    vent,
    glass,
    dish: ['m', '@r', ".-.\n(·@\n'-'", '(@', '('],
    drum: ['c', '|m', '(###)\n|===|\n(###)', '(#)\n|=|', '#'],
    slats: ['m', '%c', '|%%%%|\n|%%%%|', '|%%|', '%'],
    house: ['s', '=wnw', '+====+\n| nn |\n| nn |', '+==+\n| n|', '#'],
  } satisfies Record<string, Stamp>,
  { clothes: WASHING },
);
type Name = (typeof PICTURES)['names'][number];
type Model = Uprights<Name>;

const LEGS = 0xcfd8e0;
const MAST = 0xe4e8ea;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const; // prettier-ignore
const legs = (model: Model, to: number, by = 0.8) => {
  for (const [x, y] of CORNERS)
    model.line([x * by, y * by, 0], [x * by, y * by, to], { ink: LEGS });
};
/** Four walls round it, whose outsides are seen. */
const box = (model: Model, front: Name, [from, to]: readonly [number, number]) =>
  CORNERS.forEach(([x, y], i) => {
    const [nx, ny] = CORNERS[(i + 1) % 4]!;
    model.sheet([x, y, from], [nx, ny, from], [x, y, to], { front: null, back: front });
  });
/** Up and down in m, along and across as shares of half of what is seen from above. */
const MODELS: Readonly<Record<keyof typeof ROOFTOP | 'dish', (model: Model) => void>> = {
  clothes(model) {
    for (const x of [-1, 1]) model.line([x, 0, 0], [x, 0, 2], { ink: LEGS });
    model.stamp([0, 0, 1.9], 'clothes');
  },
  tank(model) {
    legs(model, 2);
    box(model, 'drum', [2, 4.2]);
    model.stamp([0, 0, 4.2], 'tank');
  },
  tanks(model) {
    legs(model, 1.2, 0.9);
    box(model, 'drum', [1.2, 3.2]);
    model.stamp([0, 0, 3.2], 'tanks');
  },
  cooler(model) {
    box(model, 'slats', [0, 1.8]);
    model.stamp([0, 0, 1.8], 'cooler');
  },
  panels(model) {
    legs(model, 0.9);
    model.stamp([0, 0, 1], 'panels');
  },
  stairs(model) {
    box(model, 'house', [0, 2.7]);
    model.stamp([0, 0, 2.7], 'stairs');
  },
  aerial(model) {
    model.line([0, 0, 0], [0, 0, 5], { ink: MAST, thick: true });
    model.stamp([0, 0, 5], 'aerial');
  },
  dish(model) {
    model.line([0, 0, 0], [0, 0, 2], { ink: MAST, thick: true });
    model.stamp([0, 0, 2], 'dish');
  },
  pots(model) {
    model.stamp([0, 0, 0.6], 'pots');
  },
  vent(model) {
    model.line([0, 0, 0], [0, 0, 0.9], { ink: LEGS });
    model.stamp([0, 0, 1], 'vent');
  },
  glass(model) {
    model.stamp([0, 0, 0.2], 'glass');
  },
};
const NAMES = Object.keys({ ...ROOFTOP, dish: 0 }) as (keyof typeof MODELS)[];
/** Numbers a part: its record, and whether there is one. */
const TEXELS = 4;
const packed = NAMES.map((name) => {
  const model = new Uprights(PICTURES);
  MODELS[name](model);
  return Array.from({ length: model.length / UPRIGHT_STRIDE }, (_, i) => {
    const [x, y, z, ax, ay, az, ux, uy, uz, ...look] = model.list.subarray(i * UPRIGHT_STRIDE);
    return [x, y, z, look[0], ax, ay, az, look[1], ux, uy, uz, look[2], look[3], 0, 0, 1] as number[]; // prettier-ignore
  });
});
export const PARTS = Math.max(...packed.map((parts) => parts.length));
/** A row of texels a thing, filled up with nothing. */
export const roofModels = Float32Array.from(
  packed.flatMap((parts) =>
    Array.from({ length: PARTS }, (_, i) => parts[i] ?? Array<number>(TEXELS * 4).fill(0)).flat(),
  ),
);

const [aerial, dish] = [NAMES.indexOf('aerial'), NAMES.indexOf('dish')];
const kinds = NAMES.length - 1;
const sitesFragment = roofSitesFragment(KITS, { kinds, aerial, dish });
const vertex = roofThingsVertex({ kinds, aerial, dish, parts: PARTS, washing: NAMES.indexOf('clothes') }); // prettier-ignore
const linkRoofSites = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-roof-sites', fullscreenVertex, sitesFragment);
const linkThings = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-roof-things', vertex, roofThingsFragment);

/**
 * How far apart the places are that ask, m, for each size of a block (`chosenGlsl` pitch): so near that
 * the one a thing is on is in its block too, and as many to the sky's wrap, where meters start again.
 */
const APART = [2.4, 3, 4.8].map((apart) => SKY.wrap / Math.round(SKY.wrap / apart));

type Held = Record<'stamps' | 'places' | 'models', WebGLTexture> & {
  /** What stands at each place of the lattice, and how many places there is room for. */
  sites?: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; size: readonly [number, number] };
};
/** Goes with the programs, and so with the context. */
const held = new WeakMap<Programs, Held>();
function ready(gl: GL, programs: Programs): Held {
  let own = held.get(programs);
  if (!own) {
    const { texels, places, names } = PICTURES;
    own = {
      stamps: createTexture(gl, gl.RGBA8, gl.RGBA, 32, texels.length / 4 / 32, texels),
      places: createTexture(gl, gl.RGBA8, gl.RGBA, names.length, 3, places),
      models: createTexture(gl, gl.RGBA32F, gl.RGBA, PARTS * TEXELS, NAMES.length, roofModels, gl.FLOAT), // prettier-ignore
    };
    held.set(programs, own);
  }
  return own;
}

/** Where to write what stands at so many places. It only ever grows, since a zoom changes how many there are. */
function roomFor(gl: GL, own: Held, [across, down]: readonly [number, number]) {
  const { sites } = own;
  if (sites && sites.size[0] >= across && sites.size[1] >= down) return sites;
  if (sites) {
    gl.deleteTexture(sites.texture);
    gl.deleteFramebuffer(sites.framebuffer);
  }
  const size = [
    Math.max(across, sites?.size[0] ?? 0),
    Math.max(down, sites?.size[1] ?? 0),
  ] as const;
  const texture = createTexture(gl, gl.RGBA32UI, gl.RGBA_INTEGER, ...size, null, gl.UNSIGNED_INT);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return (own.sites = { texture, framebuffer, size });
}

export const drawRoofThings: Drawing = (gl, programs, targets, frame) => {
  if (!frame.shown) return;
  const [asks, info] = [linkRoofSites(gl, programs), linkThings(gl, programs)];
  if (!asks || !info) return;
  const { lighting, metersPerPx, box, theme } = frame;
  const { size, u_things } = thingsAt(metersPerPx * box[0]);
  const own = ready(gl, programs);
  const apart = APART[size]!;
  const { first, size: places } = lattice(lighting.u_meterOrigin, lighting.u_meterStep, [targets.cols, targets.rows], apart); // prettier-ignore
  const { subBase } = targets;
  // Each place is asked once, not once for every corner of every part.
  const sites = roomFor(gl, own, places);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sites.framebuffer);
  gl.viewport(0, 0, ...places);
  gl.useProgram(asks.program);
  setChangedUniforms(
    asks,
    {
      ...drawingUniforms(targets, frame),
      u_subClass: subBase.classTex,
      u_subAttr: subBase.attrTex,
      u_subId: subBase.idTex,
      u_look: looksOf(theme.map.tables.colors),
      u_slabs: slabPaints(theme.uniforms.roofs),
      u_things,
      u_lattice: [...first, apart],
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  gl.viewport(0, 0, ...frame.slots);
  raise(
    info,
    { vao: programs.emptyVao, count: places[0] * places[1] * PARTS, tells: true, bare: true },
    gl,
    programs,
    targets,
    frame,
    {
      u_stamps: own.stamps,
      u_places: own.places,
      u_models: own.models,
      u_sites: sites.texture,
      u_row: places[0],
      u_things,
      u_washing: washingOut(frame),
      // As large as the sides under it, which go by the flat roofs' limits.
      u_large: size,
    },
  );
};
