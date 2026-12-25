import { beforeEach, expect, it, vi } from 'vitest';
import type { GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { DrawingFrame } from './frame';
import { drawSheen } from './sheen';

const { asked, set } = vi.hoisted(() => ({
  asked: vi.fn(),
  set: vi.fn<(info: unknown, given: Record<string, unknown>) => void>(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: asked }));
vi.mock('../gpu', async (original) => ({
  ...(await original<object>()),
  setChangedUniforms: set,
}));
vi.mock('./frame', async (original) => ({
  ...(await original<object>()),
  drawingUniforms: () => ({}),
}));
vi.mock('./tilt', () => ({ tiltUniforms: () => ({}) }));
vi.mock('./roofs', () => ({ looksOf: () => 'looks' }));
vi.mock('../life/cloudburst', async (original) => ({
  ...(await original<object>()),
  showerUniforms: () => ({}),
}));

const drawArrays = vi.fn();
const own: Record<string, unknown> = { drawArrays };
const gl: unknown = new Proxy(own, { get: (_, name: string) => (own[name] ??= vi.fn()) });
const draw = (weather: Partial<DrawingFrame['weather']>, focused = false) =>
  drawSheen(
    gl as GL,
    {} as Programs,
    {} as Parameters<typeof drawSheen>[2],
    {
      ...{ weather, focused, lighting: {} },
      theme: { map: { tables: { colors: [] } } },
    } as unknown as DrawingFrame,
  );
beforeEach(() => {
  vi.clearAllMocks();
  asked.mockReturnValue({ program: 'sheen' });
});

it('asks for its program as a storm begins, and draws nothing until lightning strikes', () => {
  draw({ flash: undefined });
  expect(asked).not.toHaveBeenCalled();
  draw({ flash: 0 });
  expect(asked).toHaveBeenCalledTimes(1);
  expect(drawArrays).not.toHaveBeenCalled();
});

it('shines on what is wet as strongly as the lightning, and keeps out of the legend’s focus', () => {
  draw({ flash: 0.8, wet: 0.6 });
  expect(set.mock.calls[0]![1]).toMatchObject({ u_flash: 0.8, u_wet: 0.6 });
  // The waves with characters of their own, and the light on all the rest.
  expect(set.mock.calls.slice(1).map(([, given]) => given)).toEqual([
    { u_waves: true },
    { u_waves: false },
  ]);
  expect(drawArrays).toHaveBeenCalledTimes(2);
  draw({ flash: 0.05 });
  expect(drawArrays).toHaveBeenCalledTimes(3);
  draw({ flash: 0.8 }, true);
  expect(drawArrays).toHaveBeenCalledTimes(3);
});
