import type {
  BillboardLook,
  Dish,
  FacadeLook,
  RuntimeCityLife,
  RuntimeDialogueCatalog,
  ScreenLook,
} from '@atlas/shared';
import { gunzipSync, strFromU8 } from 'fflate';

/** Validated pack data transported inline, with the same values consumed by the renderer/HUD. */
export type InlineRuntime = {
  dishes?: readonly Dish[] | undefined;
  cityLife?: RuntimeCityLife | undefined;
  dialogue?: RuntimeDialogueCatalog | undefined;
  /** What some buildings' walls look like (the city pack's `facades`). */
  facades?: readonly FacadeLook[] | undefined;
  /** Its big LED screens (the city pack's `screens`). */
  screens?: readonly ScreenLook[] | undefined;
  /** The billboards along its highways (the city pack's `billboards`). */
  billboards?: readonly BillboardLook[] | undefined;
};

/** Decode synchronously before rendering consumers; no network or delayed initialization. */
export function decodeInlineRuntime(gzipBase64: string): InlineRuntime {
  const bytes = Uint8Array.from(atob(gzipBase64), (char) => char.charCodeAt(0));
  return JSON.parse(strFromU8(gunzipSync(bytes))) as InlineRuntime;
}
