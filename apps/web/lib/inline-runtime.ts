import type {
  BillboardLook,
  CityNames,
  ClimateConfig,
  Dish,
  RuntimeCityLife,
  RuntimeDialogueCatalog,
  ScreenLook,
} from '@atlas/shared';
import { gunzip } from './inflate';

/** Validated pack data transported inline, with the same values consumed by the renderer/HUD. */
export type InlineRuntime = {
  dishes?: readonly Dish[] | undefined;
  cityLife?: RuntimeCityLife | undefined;
  dialogue?: RuntimeDialogueCatalog | undefined;
  /** Which names show first and where they keep off (the city pack's `names`). */
  names?: CityNames | undefined;
  /** How high some buildings are that the tiles have too low (the city pack's `facades`); given if it has any. */
  buildingHeights?: Readonly<Record<string, number>> | undefined;
  /** Its big LED screens (the city pack's `screens`). */
  screens?: readonly ScreenLook[] | undefined;
  /** The billboards along its highways (the city pack's `billboards`). */
  billboards?: readonly BillboardLook[] | undefined;
  /** Its weather, winds and crops by season (the city pack's `climate`). */
  climate?: ClimateConfig | undefined;
  /** Whom the map thanks, which the page's meta leaves out: they are long, and more with every ground. */
  credits?: readonly string[] | undefined;
};

/** Decode synchronously before rendering consumers; no network or delayed initialization. */
export function decodeInlineRuntime(gzipBase64: string): InlineRuntime {
  const bytes = Uint8Array.from(atob(gzipBase64), (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(gunzip(bytes))) as InlineRuntime;
}
