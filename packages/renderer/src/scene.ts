/**
 * The scene: what the passes draw, before it becomes characters (ascii.ts). Nobody sees it, and a
 * character covers over a hundred pixels, so it is drawn at a half of the canvas's size each way.
 * Most passes just get a smaller view. The ones that look up a glyph's own pixels keep the full
 * one, and their shaders skip every other pixel (`coarse`).
 */
import { createTexture, type GL } from './gpu';
import type { Programs } from './gpu-context';
import type { Grid, View } from './grid';

/** Canvas pixels to one of the scene's, each way. */
export const SCENE = 2;

/** A fragment shader that works in the canvas's pixels, drawing into the scene. */
export const coarse = (fragment: string): string =>
  fragment.replaceAll('gl_FragCoord', `(gl_FragCoord * vec4(${SCENE}.0, ${SCENE}.0, 1.0, 1.0))`);

export type SceneTarget = {
  width: number;
  height: number;
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer | null;
  /** An overlay without labels: they are drawn over the characters, not turned into them. */
  blank: WebGLTexture;
};

export function sceneTarget(gl: GL, programs: Programs, view: View): SceneTarget {
  const width = Math.ceil(view.width / SCENE),
    height = Math.ceil(view.height / SCENE);
  const held = programs.scene;
  if (held?.width === width && held.height === height) return held;
  if (held) releaseScene(gl, held);
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const blank = createTexture(gl, gl.RGBA8, gl.RGBA, 1, 1, new Uint8Array(4));
  return (programs.scene = { width, height, texture, framebuffer, blank });
}

export function releaseScene(gl: GL, scene: SceneTarget): void {
  gl.deleteTexture(scene.texture);
  gl.deleteTexture(scene.blank);
  gl.deleteFramebuffer(scene.framebuffer);
}

/** The view for a pass whose shader is `coarse`: the canvas's own pixels, in the scene. */
export const coarseView = (view: View, { width, height, framebuffer }: SceneTarget): View => ({
  ...view,
  width: width * SCENE,
  height: height * SCENE,
  frame: { framebuffer, width, height },
});

/** The view for every other pass: the scene's pixels. */
export function sceneView(view: View, { width, height, framebuffer }: SceneTarget): View {
  const smaller = ({ w, h }: { w: number; h: number }) => ({ w: w / SCENE, h: h / SCENE });
  return {
    ...view,
    dpr: view.dpr / SCENE,
    cellDev: smaller(view.cellDev),
    labelDev: smaller(view.labelDev),
    width,
    height,
    frame: { framebuffer, width, height },
  };
}

export const sceneGrid = (grid: Grid): Grid => ({
  ...grid,
  shiftX: grid.shiftX / SCENE,
  shiftY: grid.shiftY / SCENE,
});

/** Draw into the view's frame: the scene, or the canvas itself. */
export function bindFrame(gl: GL, view: View): void {
  const { width, height } = view.frame ?? view;
  gl.bindFramebuffer(gl.FRAMEBUFFER, view.frame?.framebuffer ?? null);
  gl.viewport(0, 0, width, height);
}
