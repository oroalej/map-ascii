/* eslint-disable @typescript-eslint/unbound-method -- each is called with the context it was called on */

/**
 * The mean time between drawn frames over `ms`, in the page. The debug panel's frames a second are
 * whole numbers, which say nothing on a machine that draws one or two.
 */
export async function timeFrames(ms: number): Promise<number> {
  const gl = WebGL2RenderingContext.prototype;
  const request = window.requestAnimationFrame;
  const at: number[] = [];
  // A frame is a turn of the page's loop that draws on the screen itself.
  let onScreen = true;
  let drew = false;
  const bind = gl.bindFramebuffer;
  gl.bindFramebuffer = function (target, buffer) {
    if (target !== gl.READ_FRAMEBUFFER) onScreen = buffer === null;
    bind.call(this, target, buffer);
  };
  // Their arguments differ, and all are only passed on.
  type Draw = (...args: number[]) => void;
  const draws: Record<string, Draw> = gl as never;
  for (const name of [
    'drawArrays',
    'drawArraysInstanced',
    'drawElements',
    'drawElementsInstanced',
  ]) {
    const draw = draws[name]!;
    draws[name] = function (this: WebGL2RenderingContext, ...args) {
      drew ||= onScreen;
      draw.apply(this, args);
    };
  }
  window.requestAnimationFrame = (turn) =>
    request((now) => {
      drew = false;
      turn(now);
      if (drew) at.push(performance.now());
    });
  await new Promise((done) => setTimeout(done, ms));
  if (at.length < 3) throw new Error('the map hardly drew anything');
  return (at.at(-1)! - at[0]!) / (at.length - 1);
}
