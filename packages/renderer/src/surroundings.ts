import { renderClasses, type RenderClass } from './classes';
import type { HistoryPosition, HistoryScene, ProcessionRoute, SceneActKind } from '@atlas/shared';
import type { StreetFixture } from './life/fixtures';
import type { FolkloreSprite } from './life/folklore';
import type { LngLatBounds } from './life/procession';
import type { VisibleAgent } from './life/simulate';
import type { TapAction } from './life/tap';
import type { Playing } from './playbill';
import { isShown, since } from './scenes/when';

/** What is in and around the view now, for sound (`Atlas.getSurroundings`). */
export type Surroundings = {
  zoom: number;
  /** [west, south, east, north] of the view. */
  bounds: LngLatBounds;
  /** Someone can see the map; it stands still otherwise. */
  watched: boolean;
  /** The local time the map shows, in minutes past midnight, and its weekday (0 = Sunday). */
  minutes: number;
  weekday: number;
  /** The city's month now, 1-12. */
  month: number;
  /** Degrees above the horizon. */
  sunAltitude: number;
  /** How hard it rains, 0-1, and the wind's strength, both 0 with reduced motion. */
  rain: number;
  wind: number;
  /** How far into a gust the middle of the view is, 0 in a lull to 1 at its crest (life/gusts.ts). */
  gust: number;
  /** The rain is a storm's, which thunders, and not a passing shower's. */
  storm: boolean;
  /** The agents last drawn; none with Life off. */
  agents: readonly SoundingAgent[];
  /** What an event under way is, wherever it is. */
  event?: ProcessionRoute['kind'] | undefined;
  /** Fireworks in the air: where, in half-views from the center, and seconds since they broke. */
  bursts: readonly { id: number; x: number; age: number }[];
  /** What a scene of the timeline, or an old year's everyday life, is showing now. */
  scene: readonly SoundingAct[];
  /** Loaded places that make a sound of their own, in view or not. */
  places: readonly SoundingPlace[];
  /** The share (0-1) of the view's cells each class covers. */
  cover: Readonly<Partial<Record<RenderClass, number>>>;
  /** Mapped shops per square kilometer of the view; 0 from too far up to know them (below z15). */
  shops: number;
  /** Where each class lies across the view on average, -1 (left) to 1 (right). */
  side: Readonly<Partial<Record<RenderClass, number>>>;
};
export type SoundingAgent = Pick<
  VisibleAgent,
  | 'kind'
  | 'lng'
  | 'lat'
  | 'vehicle'
  | 'parked'
  | 'wake'
  | 'bird'
  | 'people'
  | 'prop'
  | 'event'
  | 'line'
  | 'beacon'
  | 'peddler'
  | 'fieldLabel'
  | 'emoji'
  | 'inspectionId'
  | 'resting'
>;
/** Something on the map answered a click or tap (`AtlasEventMap.interact`). */
export type Interaction = { lng: number; lat: number } & (
  | { kind: 'agent'; agent: SoundingAgent }
  | { kind: 'folklore'; figure: FolkloreSprite['kind'] }
  | { kind: Exclude<TapAction, 'agent' | 'folklore'> }
);
export type SoundingPlace = {
  kind: 'carnival' | 'christmas-tree' | 'ghost';
  lng: number;
  lat: number;
};

/** Something that happens in a scene: where, and how many seconds ago it began. */
export type SoundingAct = { kind: SceneActKind; lng: number; lat: number; time: number };

/**
 * The acts that are on in what plays, seen at so many m a character: of a year's everyday life only
 * what is drawn from there. A storm is wherever `middle` is.
 */
export function soundingActs(
  { of, time, everyday }: Playing,
  middle: HistoryPosition,
  wide: number,
): SoundingAct[] {
  return of.acts.flatMap((act) => {
    const at = since(act, time);
    if (at === undefined || (everyday && !isShown(act, wide))) return [];
    const [lng, lat] = placeOf(act) ?? middle;
    return [{ kind: act.kind, lng, lat, time: at }];
  });
}
/** Where an act is: its middle, or halfway along its path. */
function placeOf(act: HistoryScene['acts'][number]): HistoryPosition | undefined {
  if ('at' in act) return act.at;
  const line =
    'path' in act
      ? act.path
      : 'line' in act
        ? act.line
        : 'along' in act
          ? act.along
          : 'ring' in act
            ? act.ring
            : 'spots' in act
              ? act.spots
              : 'shooters' in act
                ? act.shooters
                : undefined;
  return line?.[line.length >> 1];
}

let placedFor: readonly StreetFixture[] | undefined;
let placed: SoundingPlace[] = [];
/**
 * The Christmas trees among the fixtures and one place per carnival, at its carousel where it has
 * one; found again only when the fixtures change.
 */
export function fixturePlaces(fixtures: readonly StreetFixture[]): SoundingPlace[] {
  if (fixtures === placedFor) return placed;
  placedFor = fixtures;
  const found = new Map<string, SoundingPlace>();
  for (const fixture of fixtures) {
    if (fixture.kind !== 'season-installation') continue;
    const { record } = fixture;
    if (record.kind !== 'carnival' && record.kind !== 'christmas-tree') continue;
    const carousel = record.kind === 'carnival' && record.style === 'carousel';
    if (found.has(record.installation) && !carousel) continue;
    const [lng, lat] = record.at;
    found.set(record.installation, { kind: record.kind, lng, lat });
  }
  placed = [...found.values()];
  return placed;
}

/** The shells on screen that have broken (fireworks-layout.ts `fireworkShells`). */
export function fireworkBursts(
  shells: Float32Array,
  flights: Float32Array,
  width: number,
): Surroundings['bursts'][number][] {
  const out = [];
  for (let i = 0; i * 2 + 1 < flights.length; i++) {
    const rise = flights[i * 2 + 1]!;
    const age = flights[i * 2]! - rise;
    if (rise > 0 && age >= 0)
      out.push({ id: shells[i * 4 + 2]!, x: (2 * shells[i * 4]!) / width - 1, age });
  }
  return out;
}

/** How many of these lie in the view, per square kilometer of it. */
export function density(
  [west, south, east, north]: LngLatBounds,
  places: readonly { lng: number; lat: number }[],
) {
  const inside = places.filter(
    ({ lng, lat }) => lng >= west && lng <= east && lat >= south && lat <= north,
  ).length;
  const kmPerDegree = 111.2;
  const across = (east - west) * kmPerDegree * Math.cos((((south + north) / 2) * Math.PI) / 180);
  return inside && inside / (across * (north - south) * kmPerDegree);
}

/** Each class's share of a tally (classes.ts `classTally`), empty cells counting in the total. */
export function classCover(tally: Uint32Array): Surroundings['cover'] {
  let total = 0;
  for (const count of tally) total += count;
  const cover: Partial<Record<RenderClass, number>> = {};
  for (const [i, cls] of renderClasses.entries()) {
    const count = tally[i + 1]!;
    if (count) cover[cls] = count / total;
  }
  return cover;
}

/** The mean column of each class in a class-buffer read `width` cells wide, -1 to 1. */
export function classSides(texels: Uint8Array, width: number): Surroundings['side'] {
  const sums = new Float64Array(256);
  const counts = new Uint32Array(256);
  for (let i = 0; i < texels.length; i += 4) {
    const id = texels[i]!;
    sums[id]! += (i >> 2) % width;
    counts[id]!++;
  }
  const side: Partial<Record<RenderClass, number>> = {};
  for (const [i, cls] of renderClasses.entries()) {
    const count = counts[i + 1]!;
    if (count) side[cls] = (2 * (sums[i + 1]! / count + 0.5)) / width - 1;
  }
  return side;
}
