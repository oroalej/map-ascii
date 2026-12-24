import type { TransitMode } from './life-sites';
import type { Source } from './schemas';

/** Where a jeepney, a tricycle or a bus goes back and forth, so that its driver can call it out. */
export type RouteEnd = { id: string; at: [number, number] };
export type CityRoute = { modes: TransitMode[]; ends: [string, string] };
export type RuntimeRoutes = { ends: RouteEnd[]; lines: CityRoute[] };
/** As a city pack has them, with where each is from. */
export type RoutesConfig = {
  ends: (RouteEnd & { source: Source })[];
  lines: (CityRoute & { id: string; source: Source })[];
};
/** What the map needs of them; the sources stay in the pack. */
export const runtimeRoutes = ({ ends, lines }: RoutesConfig): RuntimeRoutes => ({
  ends: ends.map(({ id, at }) => ({ id, at })),
  lines: lines.map(({ modes, ends: both }) => ({ modes, ends: both })),
});
