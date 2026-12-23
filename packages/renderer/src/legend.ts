/**
 * The legend (SPEC.md §5 HUD): what the characters on screen mean. Its samples and colors come from
 * the characters the map is printed with (characters.ts), and its entries from the zoom bands and
 * the classes the renderer reports on screen (the `classeschange` event), so it always matches the
 * map. Only the names (`CLASS_LABELS`) and the few shapes no ramp holds are written by hand.
 */
import {
  bandVisibility,
  CLASS_ZOOM,
  EMOJI_ZOOM,
  MOOD_GLYPHS,
  type AtlasClass,
} from '@atlas/shared';
import { ROAD_AREA_ZOOM } from './glyphs/select';
import type { LegendFocus, LifeFocus } from './focus';
import {
  classDepths,
  classId,
  lifeClasses,
  markerClasses,
  markerFor,
  partOf,
  type LifeClass,
  type PartClass,
  type RenderClass,
} from './classes';
import { FAR, inked, isFar, LINES, RAMPS, Stuff, STUFFS } from './characters';
import { LIFE_ZOOM, lifeClassFor, PALAY_PAINT, type AgentKind } from './life/config';
import type { FixtureVisibility } from './life/fixtures';
import type { SeasonState } from './index';
import { fireworkShellCount } from './fireworks-layout';
import { Paint } from './life/vehicles';
import { CLASS_LABELS, themes, type ClassStyle, type Theme, type ThemeName } from './theme';

export type LegendEntryId =
  | 'info:emoji'
  | 'info:folklore'
  | `info:season-${'lanterns' | 'bunting' | 'stalls' | 'installations' | 'fireworks' | 'candles' | 'visitors' | 'congregations'}`
  | `class:${RenderClass}`
  | `life:${LifeFocus}`
  | `info:${'shops' | 'fish' | 'streetlights' | 'crosswalks' | 'sidewalks' | 'stop-lines' | 'one-way' | 'traffic-signals' | 'pedestrian-signals' | 'utilities' | 'palay'}`;

export type LegendEntry = {
  /** Stable identity, independent of display wording and currently visible class membership. */
  id: LegendEntryId;
  /** A clickable entry's map classes and simulated-agent groups, after label merging. */
  focus?: LegendFocus;
  /** The classes the entry covers (a marker and its building class share one). */
  classes: RenderClass[];
  label: string;
  /** A few of the characters the map draws it with. */
  glyphs: string;
  /** Their CSS color. */
  color: string;
};

/** Separate geographic features from animated agents and illustrative events by stable identity. */
export function legendGroup(entry: LegendEntry): 'Map' | 'Simulated' {
  return entry.id.startsWith('life:') ||
    entry.id === 'info:fish' ||
    entry.id === 'info:emoji' ||
    entry.id === 'info:folklore' ||
    entry.id === 'info:season-visitors' ||
    entry.id === 'info:season-congregations' ||
    entry.id === 'info:season-stalls' ||
    entry.id === 'info:season-fireworks'
    ? 'Simulated'
    : 'Map';
}

/** Each of a stuff's characters once, dark to light, without the darkest, which barely show. */
function characters(stuff: number): string[] {
  const all = [...new Set(RAMPS[stuff])];
  return all.slice(Math.floor(all.length / 4));
}
/** What even ground of a stuff looks like. */
const ground = (stuff: number) => characters(stuff).slice(0, 4).join('');

/** A stretch of ground as it's drawn up close (shaders/drawings/streets.ts), where it is. */
const lawn = `,'."`;
const waves = '~~-~';
const paved = '_|__|';
const SAMPLES: Partial<Record<RenderClass, string>> = {
  terrain: '. , .',
  grass: lawn,
  park: lawn,
  planting: lawn,
  pitch: '. . .',
  farmland: 'i.i."',
  // A wider street has more lanes between its kerbs.
  road_major: '|.|.|',
  road_mid: '|..|',
  road_minor: '|.|',
  rail: '|-|',
  path: '::::',
  paving: paved,
  parking: '/. /.',
  seating: '===',
  water_river: waves,
  water_stream: waves,
  water_area: waves,
  water_sea: waves,
  barrier: '--+--',
  monument: '/|\\',
  furniture: '[==]',
};

/** What a class of the ground looks like, near or `far`. */
function groundGlyphs(cls: RenderClass, far: boolean): string {
  const drawn = SAMPLES[cls];
  if (!far && drawn) return drawn;
  const stuff = STUFFS[cls] ?? Stuff.earth;
  if (stuff === Stuff.road || stuff === Stuff.lane)
    return `${LINES.under.repeat(2)}${LINES.rising}${LINES.under.repeat(2)}`;
  return stuff === Stuff.roof && far ? FAR.roof.repeat(4) : ground(stuff);
}

/** One small thing: a head, a lamp, a pole. */
const DOT = FAR.agent;
/** What a character is too large to show the shape of. */
const DOTS = `${DOT} ${DOT}`;
/**
 * What moves is drawn from above (drawings/stamps.ts): a vehicle with its glass and roof, a head
 * between two shoulders, a bird's wings, a dog from tail to nose. From afar each is one mark.
 */
const lifeGlyphs: Readonly<Partial<Record<LifeFocus, string>>> = {
  traffic: '[:#:]',
  people: '(@)',
  pets: '~=o',
  boats: '<==>',
  trains: '[===]',
  birds: 'v ^',
  vendors: '{*}@',
};
const movingGlyphs = (group: LifeFocus, far: boolean) => (far ? DOTS : (lifeGlyphs[group] ?? DOTS));

/** A color as the map's characters wear it. */
const css = (stuff: number, hex: number) => `#${inked(stuff, hex).toString(16).padStart(6, '0')}`;

/**
 * Street vendors (life/simulate.ts `Stall`) aren't a map class of their own (their carts are
 * painted as vehicles), so they have an entry of their own beside the people's: a cart and the
 * vendor who stands by it.
 */
const vendorsEntry = (theme: Theme, far: boolean): LegendEntry => ({
  id: 'life:vendors',
  classes: [],
  label: 'Street vendors (simulated)',
  glyphs: movingGlyphs('vendors', far),
  color: css(Stuff.thing, theme.vehiclePaints[Paint.orange]!),
});

/** A streetlight's light (shaders/glyph.ts `LAMP`): a pool on the street, brightest in its middle. */
const LAMP = 0xffc773;
const POOL = ':(*):';
/** The roads streetlights line. */
const litRoads: readonly RenderClass[] = ['road_major', 'road_mid'];

/** Markers show whenever the classes that carry them show; the landmark marker always. */
const markerParents = new Map<RenderClass, AtlasClass[]>();
for (const [cls, marker] of Object.entries(markerFor)) {
  markerParents.set(marker, [...(markerParents.get(marker) ?? []), cls as AtlasClass]);
}

const lifeKinds = new Map(
  Object.entries(lifeClassFor).map(([kind, cls]) => [cls, kind as AgentKind]),
);

/** Whether a class shows at all at `zoom` (fading in counts). */
function visibleAt(cls: RenderClass, zoom: number): boolean {
  const lifeKind = lifeKinds.get(cls as LifeClass);
  if (lifeKind) return bandVisibility(LIFE_ZOOM[lifeKind], zoom) >= 1;
  const part = partOf[cls as PartClass];
  if (part) return visibleAt(part, zoom);
  if ((markerClasses as readonly string[]).includes(cls)) {
    const parents = markerParents.get(cls);
    return !parents || parents.some((p) => visibleAt(p, zoom));
  }
  return bandVisibility(CLASS_ZOOM[cls as AtlasClass], zoom) > 0;
}

const depths = classDepths();
/** Whether the cell pass draws a class into cells (so a read of the class buffer can see it). */
const isCellClass = (cls: RenderClass) => depths[classId(cls)]! <= 1;

const classAliases: Partial<Record<RenderClass, RenderClass>> = {
  tree_crown: 'tree',
  building_daytime: 'building',
  marker_religious: 'building_religious',
  marker_school: 'building_school',
  marker_hospital: 'building_hospital',
  marker_station: 'building_station',
};
const lifeGroups: Partial<Record<RenderClass, LifeFocus>> = {
  life_vehicle: 'traffic',
  life_person: 'people',
  life_boat: 'boats',
  life_train: 'trains',
  life_bird: 'birds',
};

const ROADS = ['road_major', 'road_mid', 'road_minor'] as const satisfies readonly RenderClass[];

/**
 * The legend entries for the classes the theme draws at `zoom`, in the theme's order. Classes
 * in the same explicit category (a school marker and school buildings) share an entry. With `present`
 * (the classes on screen), a class drawn in cells is listed only if it is there. The life
 * layer's agents are listed only with `life`. Static hardware follows `fixtureschange`,
 * independently of Life/daylight; `lights` remains an illumination flag and a legacy fallback.
 */
export function legendEntries(
  themeName: ThemeName,
  zoom: number,
  present?: readonly RenderClass[],
  {
    life = false,
    emoji = false,
    folklore = false,
    lights = false,
    sidewalksDerived = true,
    riceCalendar = false,
    fixtures,
    season,
    lat = 0,
  }: {
    life?: boolean;
    emoji?: boolean;
    folklore?: boolean;
    lights?: boolean;
    sidewalksDerived?: boolean;
    riceCalendar?: boolean;
    fixtures?: Pick<
      FixtureVisibility,
      'streetlights' | 'trafficSignals' | 'pedestrianSignals' | 'seasonal' | 'palay'
    > & {
      utilities?: boolean;
    };
    season?: SeasonState | null;
    /** The camera's: how much ground a character covers depends on it. */
    lat?: number;
  } = {},
): LegendEntry[] {
  const theme = themes[themeName];
  const far = isFar({ lng: 0, lat, zoom });
  const thing = (hex: number) => css(Stuff.thing, hex);
  const onScreen = present && new Set(present);
  const byId = new Map<LegendEntryId, LegendEntry>();
  for (const [cls, style] of Object.entries(theme.styles) as [RenderClass, ClassStyle][]) {
    if (!life && (lifeClasses as readonly string[]).includes(cls)) continue;
    if (!visibleAt(cls, zoom)) continue;
    // A heritage marker belongs to two categories while occupying only one map cell.
    const members: RenderClass[] =
      cls === 'marker_landmark' ? ['marker_landmark', 'marker_heritage'] : [cls];
    const presentMembers = members.filter((member) => !onScreen || onScreen.has(member));
    if (onScreen && isCellClass(cls) && !presentMembers.length) continue;
    // Trains only run where there is track on screen.
    if (cls === 'life_train' && onScreen && !onScreen.has('rail')) continue;
    // Nor is there traffic without a road, as in the years before there were any.
    if (cls === 'life_vehicle' && onScreen && !ROADS.some((road) => onScreen.has(road))) continue;
    const canonical = classAliases[cls] ?? cls;
    const group = lifeGroups[cls];
    const id: LegendEntryId = group ? `life:${group}` : `class:${canonical}`;
    const label =
      canonical === 'farmland' && riceCalendar
        ? 'Farmland (illustrative rice stages)'
        : CLASS_LABELS[canonical];
    const existing = byId.get(id);
    if (existing) existing.classes.push(...presentMembers);
    else
      byId.set(id, {
        id,
        classes: isCellClass(cls) ? presentMembers : [cls],
        label,
        glyphs: group ? movingGlyphs(group, far) : groundGlyphs(cls, far),
        color: css(group ? Stuff.thing : (STUFFS[cls] ?? Stuff.earth), style.color),
      });
  }
  const entries = [...byId.values()];
  if ((!onScreen || onScreen.has('furniture')) && visibleAt('furniture', zoom))
    entries.push({
      id: 'info:shops',
      classes: [],
      label: 'Shops',
      glyphs: ground(Stuff.thing),
      color: thing(theme.awningPaints[0]!),
    });
  // Vendors show wherever people do, from the same zoom.
  const people = entries.findIndex((e) => e.id === 'life:people');
  if (people >= 0) entries.splice(people + 1, 0, vendorsEntry(theme, far));
  if (life && zoom >= 17.5)
    entries.push({
      id: 'life:pets',
      classes: [],
      label: 'Cats and dogs (simulated)',
      glyphs: movingGlyphs('pets', far),
      color: thing(theme.vehiclePaints[Paint.orange]!),
    });
  if (
    life &&
    zoom >= 18 &&
    (!onScreen || onScreen.has('water_river') || onScreen.has('water_area'))
  )
    entries.push({
      id: 'info:fish',
      classes: [],
      label: 'Fish (simulated)',
      glyphs: `(${DOT})`,
      color: css(Stuff.water, theme.styles.water_river?.color ?? theme.label),
    });
  if (life && emoji && zoom >= EMOJI_ZOOM) {
    const pets = entries.findIndex((e) => e.id === 'life:pets');
    entries.splice(pets + 1, 0, {
      id: 'info:emoji',
      classes: [],
      label: 'Moods (simulated)',
      glyphs: `${MOOD_GLYPHS.happy} ${MOOD_GLYPHS.sleeping}`,
      color: thing(theme.label),
    });
  }
  if (life && folklore) {
    let simulated = -1;
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (entry.id.startsWith('life:') || entry.id === 'info:emoji' || entry.id === 'info:fish') {
        simulated = i;
        break;
      }
    }
    entries.splice(simulated < 0 ? entries.length : simulated + 1, 0, {
      id: 'info:folklore',
      classes: [],
      label: 'Folklore (simulated)',
      glyphs: ground(Stuff.thing),
      color: thing(theme.folkloreLegend),
    });
  }
  if (
    fixtures
      ? fixtures.streetlights
      : lights && (!onScreen || litRoads.some((cls) => onScreen.has(cls)))
  ) {
    entries.push({
      id: 'info:streetlights',
      classes: [],
      label: 'Streetlights',
      glyphs: lights ? POOL : '(*)',
      color: lights ? css(Stuff.road, LAMP) : thing(theme.fixturePaints[0]!),
    });
  }
  const roads =
    !onScreen ||
    ['road_major', 'road_mid', 'road_minor'].some((c) => onScreen.has(c as RenderClass));
  if (roads && zoom >= ROAD_AREA_ZOOM)
    entries.push({
      id: 'info:crosswalks',
      classes: [],
      label: 'Crosswalks (mapped or simulated)',
      glyphs: '====',
      color: css(Stuff.road, theme.styles.road_mid!.color),
    });
  if (roads && zoom >= ROAD_AREA_ZOOM)
    entries.push(
      {
        id: 'info:sidewalks',
        classes: [],
        label: sidewalksDerived ? 'Sidewalks (partly derived)' : 'Sidewalks (mapped)',
        glyphs: SAMPLES.path!,
        color: css(Stuff.paving, theme.styles.path!.color),
      },
      {
        id: 'info:stop-lines',
        classes: [],
        label: 'Stop lines',
        glyphs: '===',
        color: css(Stuff.road, theme.styles.road_mid!.color),
      },
      {
        id: 'info:one-way',
        classes: [],
        label: 'One-way',
        glyphs: `${LINES.over.repeat(2)}>`,
        color: css(Stuff.road, theme.styles.road_mid!.color),
      },
    );
  if (fixtures ? fixtures.trafficSignals : roads && life && zoom >= 17)
    entries.push({
      id: 'info:traffic-signals',
      classes: [],
      label: 'Traffic signals (simulated phases)',
      glyphs: zoom >= 19 ? '[@]' : '@',
      color: thing(theme.fixturePaints[5]!),
    });
  if (fixtures?.pedestrianSignals)
    entries.push({
      id: 'info:pedestrian-signals',
      classes: [],
      label: 'Pedestrian signals (synced with traffic signals)',
      glyphs: '[i]',
      color: thing(theme.fixturePaints[5]!),
    });
  if (fixtures?.utilities)
    entries.push({
      id: 'info:utilities',
      classes: [],
      label: 'Utility poles and wires (illustrative)',
      glyphs: '-+-',
      color: thing(theme.fixturePaints[7]!),
    });
  if (fixtures?.palay)
    entries.push({
      id: 'info:palay',
      classes: [],
      label: 'Drying palay (illustrative)',
      glyphs: ':::',
      color: css(
        Stuff.earth,
        PALAY_PAINT.reduce<number>((hex, channel) => hex * 256 + Math.round(channel * 255), 0),
      ),
    });
  if (season?.labels.candles && fixtures?.seasonal?.candles)
    entries.push({
      id: 'info:season-candles',
      classes: [],
      label: season.labels.candles,
      glyphs: "' ' '",
      color: thing(0xffb347),
    });
  for (const kind of ['visitors', 'congregations'] as const)
    if (season?.labels[kind] && life && bandVisibility(LIFE_ZOOM.person, zoom) > 0)
      entries.push({
        id: `info:season-${kind}`,
        classes: [],
        label: `${season.labels[kind]} (simulated)`,
        glyphs: movingGlyphs('people', far),
        color: thing(theme.styles.life_person!.color),
      });
  if (season?.labels.lanterns && fixtures?.seasonal?.lanterns)
    entries.push({
      id: 'info:season-lanterns',
      classes: [],
      label: season.labels.lanterns,
      glyphs: zoom >= 19.4 ? '<*>' : '+*+',
      color: thing(theme.fixturePaints[9]!),
    });
  if (season?.labels.fireworks && fireworkShellCount(zoom))
    entries.push({
      id: 'info:season-fireworks',
      classes: [],
      label: `${season.labels.fireworks} (illustrative)`,
      glyphs: '* + .',
      color: thing(0xffca46),
    });
  if (season?.labels.installations && fixtures?.seasonal?.installations)
    entries.push({
      id: 'info:season-installations',
      classes: [],
      label: `${season.labels.installations} (illustrative)`,
      glyphs: '*_*_*',
      color: thing(theme.fixturePaints[9]!),
    });
  if (season?.labels.bunting && fixtures?.seasonal?.bunting)
    entries.push({
      id: 'info:season-bunting',
      classes: [],
      label: season.labels.bunting,
      glyphs: zoom >= 19.4 ? 'v_v_v' : '*_*_*',
      color: thing(theme.fixturePaints[8]!),
    });
  if (
    season?.labels.stalls &&
    life &&
    zoom >= 17.5 &&
    (!onScreen || onScreen.has('path') || onScreen.has('park'))
  )
    entries.push({
      ...vendorsEntry(theme, far),
      id: 'info:season-stalls',
      label: `${season.labels.stalls} (simulated)`,
    });
  for (const entry of entries) {
    if (entry.id.startsWith('info:season-')) continue;
    const classes = entry.classes.filter((cls) => isCellClass(cls));
    const life = entry.classes.flatMap((cls) => (lifeGroups[cls] ? [lifeGroups[cls]] : []));
    if (entry.id === 'life:vendors') life.push('vendors');
    if (entry.id === 'life:pets') life.push('pets');
    if (classes.length || life.length) entry.focus = { classes, life };
    if (entry.id === 'info:folklore') entry.focus = { classes: [], life: [], folklore: true };
  }
  return entries;
}
