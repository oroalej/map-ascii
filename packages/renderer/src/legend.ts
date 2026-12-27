/**
 * The legend (SPEC.md §5 HUD): what the characters on screen mean. Its samples and colors come from
 * the characters the map is printed with (characters.ts), and its entries from the zoom bands and
 * what the renderer reports on screen: the classes (the `classeschange` event) and whoever moves and
 * the small things they don't tell apart (`inviewchange`, in-view.ts). So it lists what is there to
 * see, and nothing else. Only the names (`CLASS_LABELS`) and the few shapes no ramp holds are written by hand.
 */
import {
  bandVisibility,
  CLASS_ZOOM,
  EMOJI_ZOOM,
  MOOD_GLYPHS,
  PEDDLER_SERVINGS,
  type AtlasClass,
} from '@atlas/shared';
import { FESTIVE } from './festive/rows';
import type { FestiveSeen } from './festive/types';
import type { LegendFocus, LifeFocus } from './focus';
import type { AtCrash, InView, Seen } from './in-view';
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
import {
  ASCII,
  BAND,
  characterMeters,
  ENFORCER,
  FAR,
  inked,
  isFar,
  LINES,
  MUDDY,
  RAMPS,
  FITS,
  SERVED,
  Stuff,
  STUFFS,
  WORKS,
} from './characters';
import { LIFE_ZOOM, lifeClassFor, PALAY_PAINT, type AgentKind } from './life/config';
import type { FixtureVisibility } from './life/fixtures';
import type { SeasonState } from './index';
import type { Known } from './life/simulate';
import { fireworkShellCount } from './fireworks-layout';
import { Paint } from './life/vehicles';
import { UMBRELLAS } from './life/market-street';
import { TARP_SIDES } from './life/tarps';
import { driesHow } from './life/year';
import { CLASS_LABELS, themes, type ClassStyle, type Theme, type ThemeName } from './theme';

export type LegendEntryId =
  | 'info:emoji'
  | 'info:folklore'
  | 'info:drifts'
  | 'info:treads'
  | 'info:dirt-roads'
  | 'info:concrete-streets'
  | 'info:bridges'
  | 'info:driveways'
  | 'info:lots'
  | `info:${Known | AtCrash | FestiveSeen}`
  | `info:season-${'lanterns' | 'bunting' | 'stalls' | 'installations' | 'fireworks' | 'candles' | 'visitors' | 'congregations'}`
  | `class:${RenderClass}`
  | `life:${LifeFocus}`
  | `info:${'shops' | 'tarps' | 'covers' | 'blooms' | 'pods' | 'sprouts' | 'weeds' | 'plants' | 'fish' | 'frogs' | 'termites' | 'fluff' | 'rafts' | 'river-weeds' | 'roost' | 'swallows' | 'screens' | 'billboards' | 'landfill' | 'building-ground' | 'machine-yard' | 'power-yard' | 'loading-yard' | 'works' | 'large-fields' | 'open-country' | 'power-station' | 'closed-road' | 'road-lights' | 'maze' | 'playground' | 'young-forest' | 'courts' | 'pumps' | 'golf' | 'golfcart' | 'night-tables' | 'grills' | 'hot-springs' | 'soakers' | 'puddles' | 'runoff' | 'banks' | 'rapids' | 'creek-mouths' | 'flood' | 'mud' | 'mist' | 'clouds' | 'mountain-clouds' | 'mountain-shade' | 'fireflies' | 'servings' | 'streetlights' | 'crosswalks' | 'sidewalks' | 'stop-lines' | 'humps' | 'asphalt' | 'one-way' | 'traffic-signals' | 'pedestrian-signals' | 'utilities' | 'palay' | 'corn' | 'sugarcane' | 'upland' | 'huts' | 'thresher' | 'burnt' | 'vegetables' | 'pasture' | 'hedges' | 'whirls'}`;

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
  /** Each character's own, where they are told apart by it. */
  colors?: readonly string[];
};

/** Separate geographic features from animated agents and illustrative events by stable identity. */
export function legendGroup(entry: LegendEntry): 'Map' | 'Simulated' {
  return entry.id.startsWith('life:') ||
    entry.id === 'info:emoji' ||
    entry.id === 'info:folklore' ||
    entry.id === 'info:fish' ||
    entry.id === 'info:frogs' ||
    WILD.some(([what]) => entry.id === `info:${what}`) ||
    FESTIVE.some(([what]) => entry.id === `info:${what}`) ||
    entry.id === 'info:puddles' ||
    entry.id === 'info:flood' ||
    entry.id === 'info:mud' ||
    entry.id === 'info:runoff' ||
    entry.id === 'info:creek-mouths' ||
    entry.id === 'info:fireflies' ||
    entry.id === 'info:servings' ||
    entry.id === 'info:mist' ||
    entry.id === 'info:clouds' ||
    entry.id === 'info:mountain-clouds' ||
    entry.id === 'info:mountain-shade' ||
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
/** A roof's courses and its ridge, and the wall at its edge (shaders/drawings/roofs.ts). */
const roof = '=-|#';
/** What stands on the middle of a roof that says what it is for, and its color (drawings/roofs.ts `MARKS`). */
const ROOF_MARKS: Partial<Record<RenderClass, readonly [string, number]>> = {
  building_religious: ['-+-', 0xe8d9b4],
  building_school: ['#>', 0xff5a4a],
  building_hospital: ['[+]', 0xff5a4a],
  building_market: ['[$]', 0xe8d9b4],
  building_station: ['[=]', 0xa9b1c2],
};
const SAMPLES: Partial<Record<RenderClass, string>> = {
  terrain: '. , .',
  grass: lawn,
  park: lawn,
  planting: '*"*o,',
  pitch: '. . .',
  farmland: `"."."`,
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
  river_bed: ':.:.:',
  barrier: '--+--',
  monument: '[@]',
  entrance: '.--.',
  furniture: '[==]',
};

/** What a class of the ground looks like, near or `far`, where a character covers `meters`. */
function groundGlyphs(cls: RenderClass, far: boolean, meters: number): string {
  const drawn = cls === 'farmland' && meters < FITS.crops ? '.\\|/.' : SAMPLES[cls];
  if (!far && drawn) return drawn;
  const stuff = STUFFS[cls] ?? Stuff.earth;
  if (meters >= ASCII.far[1] && (cls === 'water_river' || cls === 'water_area'))
    return `${BAND.still.repeat(2)}${BAND.moves}${BAND.still}`;
  if (stuff === Stuff.road || stuff === Stuff.lane)
    return `${LINES.under.repeat(2)}${LINES.rising}${LINES.under.repeat(2)}`;
  return stuff === Stuff.roof ? (far ? FAR.roof.repeat(4) : roof) : ground(stuff);
}

/** One small thing: a head, a lamp, a pole. */
const DOT = FAR.agent;
/** What a character is too large to show the shape of. */
const DOTS = `${DOT} ${DOT}`;
/** A car and a motorcycle as single characters (drawings/stamps.ts `SINGLE`). */
const TRAFFIC = '0 >';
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
  chickens: '>#= o',
  vendors: '{*}@',
};
const movingGlyphs = (group: LifeFocus, far: boolean) =>
  far ? (group === 'traffic' ? TRAFFIC : DOTS) : (lifeGlyphs[group] ?? DOTS);

/** A color as the map's characters wear it. */
const css = (stuff: number, hex: number) => `#${inked(stuff, hex).toString(16).padStart(6, '0')}`;

/** What of the ground is grass (life/year.ts). */
const GRASS: readonly RenderClass[] = ['grass', 'park', 'pitch'];
/** From how much of all grass its line says so. */
const PARTLY = 0.2;
/** Its color once `dry` of all grass is straw: green, straw, or what the two make from afar. */
function grassy(cls: RenderClass, hex: number, dry: number): string {
  const share = Math.min(1, 1.4 * dry * driesHow(cls));
  const [green, straw] = [inked(STUFFS[cls]!, hex), inked(Stuff.straw, hex)];
  const mixed = [16, 8, 0].reduce((out, shift) => {
    const [a, b] = [(green >> shift) & 255, (straw >> shift) & 255];
    return out * 256 + Math.round(a + (b - a) * share);
  }, 0);
  return `#${mixed.toString(16).padStart(6, '0')}`;
}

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

/** The yellow on a speed hump (shaders/drawings/streets.ts). */
const HUMP_PAINT = 0xffc729;
/** A streetlight's light (shaders/glyph.ts `LAMP`): a pool on the street, brightest in its middle. */
const LAMP = 0xffc773;
const POOL = ':(*):';
/** A frog's green (wildlife/frog-look.ts). */
const FROG = 0x8fdc4c;
/**
 * The rest of what lives by the water (wildlife/) or is out in the fields (fields/), and what comes with
 * an accident (life/crash.ts) or stands at a checkpoint (life/checkpoint.ts): its name, what it is drawn with, and its color.
 */
const WILD: readonly (readonly [
  (
    | Known
    | AtCrash
    | 'termites'
    | 'rafts'
    | 'river-weeds'
    | 'fluff'
    | 'roost'
    | 'swallows'
    | 'screens'
    | 'billboards'
    | 'landfill'
    | 'building-ground'
    | 'machine-yard'
    | 'power-yard'
    | 'loading-yard'
    | 'works'
    | 'large-fields'
    | 'open-country'
    | 'power-station'
    | 'closed-road'
    | 'road-lights'
    | 'maze'
    | 'playground'
    | 'young-forest'
    | 'courts'
    | 'pumps'
    | 'golf'
    | 'golfcart'
    | 'hot-springs'
    | 'soakers'
    | 'night-tables'
    | 'grills'
  ),
  string,
  string,
  number,
])[] = [
  ['bathers', 'Bathing carabaos (simulated)', '(##)~', 0x9a8f86],
  ['herd-crossing', 'Carabaos crossing the river (simulated)', '(##)@', 0x9a8f86],
  ['river-ducks', 'Ducks on the river (simulated)', '(#)o=', 0xc99a66],
  ['net-fishing', 'Net fishing (simulated)', '.:*:.', 0xdfe8ee],
  ['lamp-fishing', 'Lamp fishing (simulated)', '=(*)=', 0xffd58a],
  ['hyacinths', 'Water hyacinths (simulated)', '&%*&', 0x6fbf4a],
  ['clearers', 'Crew clearing hyacinths (simulated)', '<@&@>', 0x8fd06a],
  ['rafts', 'Petals and leaves on the river (simulated)', "*%*'", 0xff9ac0],
  ['river-weeds', 'River weeds (illustrative)', '(/)|', 0x4f9a5a],
  ['scarecrows', 'Scarecrows (simulated)', '-/#\\-', 0xd8a860],
  ['straw-fires', 'Straw fires (simulated)', '~+*^~', 0xff8c3a],
  ['termites', 'Winged termites (simulated)', "v'^`x", 0xffdc9a],
  ['fluff', 'Kapok fluff in the air (simulated)', "*'+.", 0xf6f3e6],
  ['roost', 'Birds at their sleeping tree (simulated)', '>v<^', 0xc8eede],
  ['swallows', 'Swallows that sleep in town (simulated)', '^v^v', 0xb9c4f4],
  ['screens', 'LED screens (illustrative)', '@#%*@', 0x5aa8ff],
  ['billboards', 'Billboards (illustrative)', '|SALE|', 0xe04838],
  ['landfill', 'Landfill at work (simulated)', '%*&:~', 0xb08a5c],
  ['building-ground', 'Ground cleared to build on (work simulated)', ':.=o:', 0xe0c08c],
  ['open-country', 'Open fields through the year (illustrative)', 'wW~:', 0x58c83c],
  ['machine-yard', 'Yard of road machines (simulated)', '#=%.:', 0xf2b632],
  ['power-yard', 'Yard of the power company (simulated)', '[#]=8', 0xffa52e],
  ['loading-yard', 'Loading yard (simulated)', '#=O.:', 0xc99a62],
  ['works', 'Fans, silos and stacks (simulated)', '+xO#', 0xc6d0d8],
  ['large-fields', 'Large fields worked by tractors (illustrative)', '=:=|', 0xc4643c],
  ['power-station', 'Power station and its lines (illustrative)', 'XxX#~', 0xd3dcec],
  ['closed-road', 'Unfinished road, closed to traffic (illustrative)', '=:+=', 0xe0674a],
  ['road-lights', 'Solar lights in the road (which part has them is a guess)', '-*-', 0xdcf2ff],
  ['maze', 'Hedge maze (its place and plan are illustrative)', '#=|%', 0x6cc95c],
  ['playground', 'Playground (illustrative)', '=/o-', 0xffc23c],
  ['young-forest', 'Young forest on an old dump (its rows are illustrative)', '",%&', 0x9fc45a],
  ['courts', 'Covered courts and their games (simulated)', '[#]o:', 0xff9a50],
  ['pumps', 'Gas pumps (illustrative)', '|88|=', 0xf2c23c],
  ['golf', 'Golfers, their balls and the flags (simulated)', '@/.>=', 0xff4a3d],
  ['golfcart', 'Golf carts (simulated)', '[##]', 0xf4f1e4],
  ['hot-springs', 'Steam off the hot springs (simulated)', "0Cc()~'", 0xe2f0ee],
  ['soakers', 'Bathers at the hot springs (simulated)', '~(@)~', 0x8fe0cc],
  ['night-tables', 'Tables outside in the evening (simulated)', 'o=o', 0xffc878],
  ['grills', 'Charcoal grills (simulated)', '[*]~', 0xff8c3a],
  ['accident', 'Road accident (simulated)', '[:#%*', 0xff8a5c],
  ['officer', 'Police officers (simulated)', '#@)', 0x3f68d0],
  ['checkpoint', 'Police checkpoint (simulated)', '*==[#]', 0xff9a3c],
  ['towtruck', 'Tow truck (simulated)', '[==]*=)', 0xf2f4f7],
];
/** What else grows on the farmland (fields/shader.ts), the same way. */
const CROPS = [
  ['corn', 'Corn (illustrative)', 'x*x*', 0x58d862],
  ['sugarcane', 'Sugarcane (illustrative)', '/|\\|', 0x8fd070],
  ['upland', 'Root crops, abaca and coconut (illustrative)', '%~*o', 0x6fc06a],
  ['huts', 'Farm huts (illustrative)', '/=\\', 0xd0a066],
  ['thresher', 'Rice thresher (simulated)', '%#H', 0xe8703a],
  ['burnt', 'Burnt field, turning green (illustrative)', `.:"'`, 0x8a8486],
  ['vegetables', 'Vegetable beds (illustrative)', '@~X#', 0x8fe052],
  ['pasture', 'Pasture, grazed in turns (illustrative)', `";.,`, 0x9cc85a],
  ['hedges', 'Hedges of small trees (illustrative)', '*%&"', 0x7cc860],
  ['whirls', 'Dust whirls (simulated)', '.*~,', 0xd8b27a],
] as const;
/** Water that stands on a street, in the color it is drawn in there (shaders/drawings/streets.ts). */
const PUDDLE = '#7394b3';
/** A wheel's track in a dirt road (shaders/drawings/dirt.ts). */
const DIRT_ROAD = '#e0a05c';
/** The slabs of a concrete street (shaders/drawings/concrete.ts). */
const CONCRETE_STREET = '#ddd6c4';
/** What muddy tires leave on the pavement, half dry (shaders/drawings/mud.ts). */
const TREADS = '#c28f59';
/** Dry leaves on the ground (shaders/drawings/drifts.ts). */
const DRY_LEAVES = 0xd98c3c;
/** Rainwater that runs down it: silt, and the pale front of a wave (runoff/shader.ts `LOOK`). */
const SILT = '#d1a165';
const FRONT = '#ebe6d5';
/** What the rivers' banks and the white water below the mountain are drawn in, about. */
const BANKS = { grass: '#7da54a', earth: '#a9743f', stone: '#a5a29a', lip: '#d9ae72', foam: '#e6f4f7' }; // prettier-ignore
/** The muddy water of a flood there, where it is not deep. */
const FLOOD = '#cca878';
/** The mud that it leaves, before that has dried. */
const MUD = '#9c6a44';
/** The leaves of a branch that a storm broke off (drawings/branch.ts). */
const LEAVES = '#7fc24b';
/** A fire truck's ladder and its lamps, and a firefighter's helmet (drawings/works.ts `FIRE_CREW`). */
const FIRE = { ladder: 0xe6ede6, lamp: 0xff9a8a, helmet: 0xffe04a } as const;
/** Fireflies, as they are drawn (touch/fireflies.ts). */
const FIREFLIES = '#e2f56a';
/** The dawn's mist and fog, half way from night to day (life/mist.ts `mistInk`). */
const MIST = '#99a6b5';
/** A roof and a street in a cloud's shadow (shaders/drawings/clouds.ts `SHADED`). */
const CLOUDED = '#69748f';
/** The clouds on a mountain, between their light and their shade by day (mountain/light.ts). */
const BILLOWS = '#ccd4e6';
/** The map's colors in the mountain's shadow (mountain/shadow-shader.ts). */
const SHADE = '#5a6fae';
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
  marker_market: 'building_market',
  marker_station: 'building_station',
  // A river is mapped down its middle, and from bank to bank as an area of water like any other.
  water_area: 'water_river',
};
const lifeGroups: Partial<Record<RenderClass, LifeFocus>> = {
  life_vehicle: 'traffic',
  life_person: 'people',
  life_boat: 'boats',
  life_train: 'trains',
  life_bird: 'birds',
};

const ROADS = ['road_major', 'road_mid', 'road_minor'] as const satisfies readonly RenderClass[];

/** What stands there small, and is drawn once there is room for it. */
const STANDING: readonly RenderClass[] = ['monument', 'entrance'];

/**
 * The legend entries for the classes the theme draws at `zoom`, in the theme's order. Classes
 * in the same explicit category (a school marker and school buildings) share an entry. With `present`
 * (the classes on screen), a class drawn in cells is listed only if it is there; with `inView`,
 * so is whoever moves (listed only with `life`) and whatever small things it tells of. Without the
 * two, everything the zoom allows is. Static hardware follows `fixtureschange`, independently of
 * Life/daylight, but for streetlights that have drawings, which `inView` tells of; `lights` remains
 * an illumination flag and a legacy fallback.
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
    roofColors = false,
    fixtures,
    season,
    lat = 0,
    inView,
    focused,
  }: {
    life?: boolean;
    emoji?: boolean;
    folklore?: boolean;
    lights?: boolean;
    sidewalksDerived?: boolean;
    riceCalendar?: boolean;
    /** Whether roofs have colors of their own, whatever they are for: then only their marks tell them apart. */
    roofColors?: boolean;
    fixtures?: Pick<
      FixtureVisibility,
      'streetlights' | 'trafficSignals' | 'pedestrianSignals' | 'seasonal' | 'palay'
    > & {
      utilities?: boolean;
    };
    season?: SeasonState | null;
    /** The camera's: how much ground a character covers depends on it. */
    lat?: number;
    inView?: InView | undefined;
    /** The entry in focus: whoever it lights up may walk off and back without losing it. */
    focused?: LegendEntryId | null;
  } = {},
): LegendEntry[] {
  const theme = themes[themeName];
  const camera = { lng: 0, lat, zoom };
  const far = isFar(camera);
  /** How much ground a character covers, m, but for its rounding to a screen's pixels (in-view.ts). */
  const meters = characterMeters(camera);
  const thing = (hex: number) => css(Stuff.thing, hex);
  const dry = inView?.dry ?? 0;
  const onScreen = present && new Set(present);
  const has = (what: Seen) => !inView || inView.seen.includes(what) || focused === `life:${what}`;
  const room = (what: 'standing' | 'kerbs' | 'arrows' | 'awnings', seen: Seen) =>
    inView ? has(seen) : meters <= FITS[what];
  /** Whether what stands in the streets shows, and the kerbs with what hangs over them. */
  const standing = room('standing', 'standing');
  const kerbs = room('kerbs', 'kerbs');
  /** Whether a class is drawn from this near or far, apart from its zoom band. */
  const drawn = (cls: RenderClass) =>
    cls === 'rail'
      ? !far // From afar the streets' lines leave the tracks out (shaders/drawings/streets.ts).
      : cls === 'admin_city'
        ? far // Up close it is lost among the ground's own characters.
        : cls === 'furniture'
          ? room('standing', 'furniture')
          : standing || !STANDING.includes(cls);
  const byId = new Map<LegendEntryId, LegendEntry>();
  for (const [cls, style] of Object.entries(theme.styles) as [RenderClass, ClassStyle][]) {
    if (!life && (lifeClasses as readonly string[]).includes(cls)) continue;
    if (!visibleAt(cls, zoom) || !drawn(cls)) continue;
    // A heritage marker belongs to two categories while occupying only one map cell.
    const members: RenderClass[] =
      cls === 'marker_landmark' ? ['marker_landmark', 'marker_heritage'] : [cls];
    const presentMembers = members.filter((member) => !onScreen || onScreen.has(member));
    if (onScreen && isCellClass(cls) && !presentMembers.length) continue;
    const canonical = classAliases[cls] ?? cls;
    const group = lifeGroups[cls];
    if (group && !has(group)) continue;
    const id: LegendEntryId = group ? `life:${group}` : `class:${canonical}`;
    const label =
      canonical === 'farmland' && riceCalendar
        ? 'Farmland (illustrative rice stages)'
        : canonical === 'grass' && dry >= PARTLY
          ? 'Grass, partly dry'
          : CLASS_LABELS[cls === 'water_area' ? cls : canonical];
    const [mark, ink] = (roofColors && ROOF_MARKS[canonical]) || [];
    const existing = byId.get(id);
    if (existing) {
      existing.classes.push(...presentMembers);
      if (cls === 'water_area') existing.label = label;
    } else
      byId.set(id, {
        id,
        classes: isCellClass(cls) ? presentMembers : [cls],
        label,
        glyphs: group ? movingGlyphs(group, far) : (!far && mark) || groundGlyphs(cls, far, meters),
        color: GRASS.includes(cls)
          ? grassy(cls, style.color, dry)
          : ink && !far
            ? thing(ink)
            : css(group ? Stuff.thing : (STUFFS[cls] ?? Stuff.earth), ink ? theme.styles.building!.color : style.color), // prettier-ignore
      });
  }
  const entries = [...byId.values()];
  // They are streets of any class, or farm tracks, and come after the streets.
  const surface = (entry: LegendEntry) => {
    const streets = entries.map(({ id }) => id.startsWith('class:road_'));
    entries.splice(streets.lastIndexOf(true) + 1, 0, entry);
  };
  if (inView && has('dirt-roads'))
    surface({
      id: 'info:dirt-roads',
      classes: [],
      label: 'Dirt roads',
      glyphs: '":|.|:"',
      color: DIRT_ROAD,
    });
  if (inView && has('concrete-streets'))
    surface({
      id: 'info:concrete-streets',
      classes: [],
      label: 'Concrete streets',
      glyphs: ':::|:::',
      color: CONCRETE_STREET,
    });
  if (inView && has('treads'))
    entries.push({
      id: 'info:treads',
      classes: [],
      label: 'Muddy tracks (simulated)',
      glyphs: '=#:=',
      color: TREADS,
    });
  // Vendors show from the zoom people do, and come after them.
  if (life && visibleAt('life_person', zoom) && has('vendors')) {
    const people = entries.findIndex((e) => e.id === 'life:people');
    entries.splice(people < 0 ? entries.length : people + 1, 0, vendorsEntry(theme, far));
  }
  if (life && visibleAt('life_person', zoom) && has('tarps'))
    entries.push({
      id: 'info:tarps',
      classes: [],
      label: 'Tarps over market stalls (simulated)',
      glyphs: far ? '###' : '|%#%|',
      color: thing(TARP_SIDES.blue),
    });
  if (life && visibleAt('life_person', zoom) && has('covers'))
    entries.push({
      id: 'info:covers',
      classes: [],
      label: 'Umbrellas and sheets over market stalls (simulated)',
      glyphs: far ? '%##' : '(=O=)',
      color: thing(UMBRELLAS[1][0]),
    });
  for (const fluff of [false, true]) {
    const blooms = inView?.blooms?.filter((kind) => !!kind.fluff === fluff);
    if (!blooms?.length) continue;
    entries.push({
      id: fluff ? 'info:pods' : 'info:blooms',
      classes: [],
      label: `${fluff ? 'Open pods' : 'In flower'}: ${blooms.map(({ name }) => name).join(', ')} (illustrative)`,
      glyphs: '*%&@',
      color: thing(blooms[0]!.color),
    });
  }
  if (inView?.sprouts?.length)
    entries.push({
      id: 'info:sprouts',
      classes: [],
      label: `New leaves: ${inView.sprouts.map(({ name }) => name).join(', ')} (illustrative)`,
      glyphs: '":%',
      color: thing(inView.sprouts[0]!.color),
    });
  if (inView && has('weeds'))
    entries.push({
      id: 'info:weeds',
      classes: [],
      label: 'Dry weeds on open ground (illustrative)',
      glyphs: ground(Stuff.straw),
      color: css(Stuff.straw, theme.styles.grass!.color),
    });
  if (inView && has('drifts'))
    entries.push({
      id: 'info:drifts',
      classes: [],
      label: 'Fallen leaves (illustrative)',
      glyphs: '%&*;',
      color: css(Stuff.straw, DRY_LEAVES),
    });
  if (inView && has('plants'))
    entries.push({
      id: 'info:plants',
      classes: [],
      label: 'Flowers and shrubs (illustrative)',
      glyphs: '*o%"',
      color: css(Stuff.grass, theme.styles.planting!.color),
    });
  if (room('awnings', 'shops'))
    entries.push({
      id: 'info:shops',
      classes: [],
      label: 'Shops',
      glyphs: 'V^V^',
      color: thing(theme.awningPaints[0]!),
    });
  if (life && bandVisibility(LIFE_ZOOM.dog, zoom) >= 1 && has('pets'))
    entries.push({
      id: 'life:pets',
      classes: [],
      label: 'Cats and dogs (simulated)',
      glyphs: movingGlyphs('pets', far),
      color: thing(theme.vehiclePaints[Paint.orange]!),
    });
  if (life && inView && has('chickens'))
    entries.push({
      id: 'life:chickens',
      classes: [],
      label: 'Chickens (illustrative)',
      glyphs: movingGlyphs('chickens', far),
      color: thing(theme.vehiclePaints[Paint.red]!),
    });
  if (inView)
    for (const [what, label, glyphs, hex] of CROPS)
      if (has(what))
        entries.push({
          id: `info:${what}`,
          classes: [],
          label,
          glyphs,
          color: css(Stuff.grass, hex),
        });
  /** Adds an entry after everyone who moves. */
  const simulated = (entry: LegendEntry) => {
    const last = entries.map(legendGroup).lastIndexOf('Simulated');
    entries.splice(last < 0 ? entries.length : last + 1, 0, entry);
  };
  if (life && inView && has('works'))
    simulated({
      id: 'life:works',
      classes: [],
      label: 'Road works (simulated)',
      // A cone, the edge of the pit and the soil out of it.
      glyphs: 'o#%',
      color: thing(WORKS.cone),
      colors: [WORKS.cone, WORKS.pit, WORKS.soil].map(thing),
    });
  if (life && inView && has('potholes'))
    simulated({
      id: 'life:potholes',
      classes: [],
      label: 'Potholes (simulated)',
      // Its broken rim, and the water in it.
      glyphs: '{~}',
      color: thing(WORKS.pothole),
      colors: [WORKS.pothole, MUDDY, WORKS.pothole].map(thing),
    });
  if (life && inView && has('construction'))
    simulated({
      id: 'life:construction',
      classes: [],
      label: 'Construction site (simulated)',
      // Its crane, the building and the fence.
      glyphs: 'X#+',
      color: thing(WORKS.crane),
      colors: [WORKS.crane, WORKS.building, WORKS.hut].map(thing),
    });
  if (life && inView && has('enforcers'))
    simulated({
      id: 'life:enforcers',
      classes: [],
      label: 'Traffic enforcer (simulated)',
      // A glove, the vest and the cap.
      glyphs: 'O#@',
      color: thing(ENFORCER.vest),
      colors: [ENFORCER.gloves, ENFORCER.vest, ENFORCER.cap].map(thing),
    });
  if (life && inView && has('firefighters')) {
    const red = theme.vehiclePaints[Paint.red]!;
    simulated({
      id: 'life:firefighters',
      classes: [],
      label: 'Fire truck and firefighters (simulated)',
      // The truck, its ladder, its lamps and a helmet.
      glyphs: '#|*@',
      color: thing(red),
      colors: [red, FIRE.ladder, FIRE.lamp, FIRE.helmet].map(thing),
    });
  }
  if (life && inView && has('kites'))
    simulated({
      id: 'life:kites',
      classes: [],
      label: 'Kites (simulated)',
      glyphs: '<+>~',
      color: thing(theme.vehiclePaints[Paint.red]!),
    });
  if (life && inView && has('branches'))
    simulated({
      id: 'life:branches',
      classes: [],
      label: 'Fallen branches (simulated)',
      glyphs: '==-<%&',
      color: LEAVES,
    });
  if (life && inView && has('fish'))
    simulated({
      id: 'info:fish',
      classes: [],
      label: 'Fish (simulated)',
      glyphs: '~0>',
      color: css(Stuff.water, theme.styles.water_river?.color ?? theme.label),
    });
  if (life && inView && has('fireflies'))
    simulated({
      id: 'info:fireflies',
      classes: [],
      label: 'Fireflies (simulated)',
      glyphs: '. * :',
      color: FIREFLIES,
    });
  const served = PEDDLER_SERVINGS.filter((serving) => inView?.seen.includes(serving)).flatMap(
    (serving) => {
      const [glyphs, ...colors] = SERVED[serving];
      return colors.map((color) => [glyphs[2]!, `#${color.toString(16)}`] as const);
    },
  );
  if (life && served.length)
    simulated({
      id: 'info:servings',
      classes: [],
      label: 'Street food in the hand (simulated)',
      glyphs: served.map(([glyph]) => glyph).join(''),
      color: served[0]![1],
      colors: served.map(([, color]) => color),
    });
  if (life && inView && has('frogs'))
    simulated({
      id: 'info:frogs',
      classes: [],
      label: 'Frogs (simulated)',
      glyphs: '{&:',
      color: thing(FROG),
    });
  if (life && inView)
    for (const [what, label, glyphs, hex] of [...WILD, ...FESTIVE])
      if (has(what))
        simulated({ id: `info:${what}`, classes: [], label, glyphs, color: thing(hex) });
  if (life && emoji && zoom >= EMOJI_ZOOM && has('moods'))
    simulated({
      id: 'info:emoji',
      classes: [],
      label: 'Moods (simulated)',
      glyphs: `${MOOD_GLYPHS.happy} ${MOOD_GLYPHS.sleeping}`,
      color: thing(theme.label),
    });
  if (life && folklore)
    simulated({
      id: 'info:folklore',
      classes: [],
      label: 'Folklore (simulated)',
      glyphs: ground(Stuff.thing),
      color: thing(theme.folkloreLegend),
    });
  if (inView && has('puddles'))
    simulated({
      id: 'info:puddles',
      classes: [],
      label: 'Puddles (simulated)',
      glyphs: '-~~-',
      color: PUDDLE,
    });
  if (inView && has('flood'))
    simulated({
      id: 'info:flood',
      classes: [],
      label: 'Flooded streets (simulated)',
      glyphs: '~~-~',
      color: FLOOD,
    });
  if (inView && has('mud'))
    simulated({
      id: 'info:mud',
      classes: [],
      label: 'Mud after the flood (simulated)',
      glyphs: '%:;%',
      color: MUD,
    });
  if (inView && has('runoff'))
    simulated({
      id: 'info:runoff',
      classes: [],
      label: 'Rainwater in the streets (simulated)',
      glyphs: '.-~/~',
      color: SILT,
      colors: [SILT, SILT, SILT, FRONT, SILT],
    });
  if (inView && has('banks'))
    simulated({
      id: 'info:banks',
      classes: [],
      label: 'River banks (illustrative)',
      glyphs: '"/:;oO@#=',
      color: BANKS.earth,
      colors: [BANKS.grass, BANKS.grass, BANKS.earth, BANKS.earth, BANKS.stone, BANKS.stone, BANKS.stone, BANKS.lip, BANKS.lip], // prettier-ignore
    });
  if (inView && has('rapids'))
    simulated({
      id: 'info:rapids',
      classes: [],
      label: 'Rapids (illustrative)',
      glyphs: '*o~%O=',
      color: BANKS.foam,
      colors: [BANKS.foam, BANKS.stone, BANKS.foam, BANKS.foam, BANKS.stone, BANKS.foam],
    });
  if (inView && has('creek-mouths'))
    simulated({
      id: 'info:creek-mouths',
      classes: [],
      label: 'Mud from a creek (simulated)',
      glyphs: '~=~-~',
      color: SILT,
    });
  if (inView && (has('mist') || has('valley-fog')))
    simulated({
      id: 'info:mist',
      classes: [],
      label: 'Mist (simulated)',
      glyphs: '(-~=)',
      color: MIST,
    });
  if (inView && has('clouds'))
    simulated({
      id: 'info:clouds',
      classes: [],
      label: 'Cloud shadows (simulated)',
      glyphs: '=#:.',
      color: CLOUDED,
    });
  if (inView && has('mountain-clouds'))
    simulated({
      id: 'info:mountain-clouds',
      classes: [],
      label: 'Mountain clouds (simulated)',
      glyphs: '(oO@~',
      color: BILLOWS,
    });
  if (inView && has('mountain-shade'))
    simulated({
      id: 'info:mountain-shade',
      classes: [],
      label: "Mountain's morning shadow (simulated)",
      glyphs: '_/#:.',
      color: SHADE,
    });
  // What is painted and stands on the streets has no drawing from afar; only the light of a lamp
  // reaches there. A low tier has no more of it than the map's cells make.
  const near = !far;
  const detailed = near && has('details');
  const roads = !onScreen || ROADS.some((road) => onScreen.has(road));
  // What is seen may lie beside a street that is off the screen.
  const painted = near && (!!inView || roads);
  if (
    inView && detailed
      ? has('lamps')
      : fixtures
        ? fixtures.streetlights && (lights || near)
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
  if (painted && has('crosswalks'))
    entries.push({
      id: 'info:crosswalks',
      classes: [],
      label: 'Crosswalks (mapped or simulated)',
      glyphs: '====',
      color: css(Stuff.road, theme.styles.road_mid!.color),
    });
  // Close in, a street has a sidewalk drawn wherever nothing is mapped beside it.
  const verges = inView ? has('verges') : kerbs;
  const walks = inView ? has('sidewalks') : !onScreen || onScreen.has('path');
  if (painted && (verges || walks))
    entries.push({
      id: 'info:sidewalks',
      classes: [],
      label: verges
        ? 'Sidewalks and shoulders (partly derived)'
        : sidewalksDerived
          ? 'Sidewalks (partly derived)'
          : 'Sidewalks (mapped)',
      glyphs: SAMPLES.path!,
      color: css(Stuff.paving, theme.styles.path!.color),
    });
  if (painted && inView && has('driveways'))
    entries.push({
      id: 'info:driveways',
      classes: [],
      label: 'Driveways (illustrative)',
      glyphs: ':::',
      color: css(Stuff.paving, theme.styles.path!.color),
    });
  if (painted && inView && has('lots'))
    entries.push({
      id: 'info:lots',
      classes: [],
      label: 'Empty lots: tall grass, rubble, old trucks (illustrative)',
      glyphs: 'wYv/',
      color: css(Stuff.grass, theme.styles.grass!.color),
    });
  if (painted && inView && has('bridges'))
    entries.push({
      id: 'info:bridges',
      classes: [],
      label: 'Bridges (illustrative railings)',
      glyphs: '#=#=',
      color: css(Stuff.road, theme.styles.road_mid!.color),
    });
  if (painted && has('stop-lines'))
    entries.push({
      id: 'info:stop-lines',
      classes: [],
      label: 'Stop lines',
      glyphs: '===',
      color: css(Stuff.road, theme.styles.road_mid!.color),
    });
  if (near && inView && roads && has('asphalt'))
    entries.push({
      id: 'info:asphalt',
      classes: [],
      label: 'Asphalt, black when new, cracked when old (illustrative)',
      glyphs: '.:/%',
      color: css(Stuff.road, theme.styles.road_mid!.color),
    });
  if (painted && inView && has('humps'))
    entries.push({
      id: 'info:humps',
      classes: [],
      label: 'Speed humps (illustrative)',
      glyphs: '>#<',
      color: css(Stuff.road, HUMP_PAINT),
    });
  if (painted && room('arrows', 'one-way'))
    entries.push({
      id: 'info:one-way',
      classes: [],
      label: 'One-way',
      glyphs: `${LINES.over.repeat(2)}>`,
      color: css(Stuff.road, theme.styles.road_mid!.color),
    });
  if (near && (fixtures ? fixtures.trafficSignals : roads && life))
    entries.push({
      id: 'info:traffic-signals',
      classes: [],
      label: 'Traffic signals (simulated phases)',
      glyphs: zoom >= 19.4 ? '[@]' : '@',
      color: thing(theme.fixturePaints[5]!),
    });
  if (detailed && standing && fixtures?.pedestrianSignals)
    entries.push({
      id: 'info:pedestrian-signals',
      classes: [],
      label: 'Pedestrian signals (synced with traffic signals)',
      glyphs: '[i]',
      color: thing(theme.fixturePaints[5]!),
    });
  if (detailed && standing && fixtures?.utilities)
    entries.push({
      id: 'info:utilities',
      classes: [],
      label: 'Utility poles and wires (illustrative)',
      glyphs: '-+-',
      color: thing(theme.fixturePaints[7]!),
    });
  if (near && fixtures?.palay)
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
  if (near && season?.labels.candles && fixtures?.seasonal?.candles)
    entries.push({
      id: 'info:season-candles',
      classes: [],
      label: season.labels.candles,
      glyphs: "' ' '",
      color: thing(0xffb347),
    });
  for (const kind of ['visitors', 'congregations'] as const)
    if (season?.labels[kind] && life && visibleAt('life_person', zoom) && has(kind))
      entries.push({
        id: `info:season-${kind}`,
        classes: [],
        label: `${season.labels[kind]} (simulated)`,
        glyphs: movingGlyphs('people', far),
        color: thing(theme.styles.life_person!.color),
      });
  if (detailed && season?.labels.lanterns && fixtures?.seasonal?.lanterns)
    entries.push({
      id: 'info:season-lanterns',
      classes: [],
      label: season.labels.lanterns,
      glyphs: zoom >= 19.4 ? '<*>' : '+ +',
      color: thing(theme.fixturePaints[9]!),
    });
  if (season?.labels.fireworks && (inView ? has('fireworks') : fireworkShellCount(zoom)))
    entries.push({
      id: 'info:season-fireworks',
      classes: [],
      label: `${season.labels.fireworks} (illustrative)`,
      glyphs: '* + .',
      color: thing(0xffca46),
    });
  // Its trees, lights and rides each have a name; only those on screen are given.
  const installations = inView ? inView.installations.join(', ') : season?.labels.installations;
  if (season && installations && fixtures?.seasonal?.installations)
    entries.push({
      id: 'info:season-installations',
      classes: [],
      label: `${installations} (illustrative)`,
      glyphs: '*_*_*',
      color: thing(theme.fixturePaints[9]!),
    });
  if (detailed && kerbs && season?.labels.bunting && fixtures?.seasonal?.bunting)
    entries.push({
      id: 'info:season-bunting',
      classes: [],
      label: season.labels.bunting,
      glyphs: 'v_v_v',
      color: thing(theme.fixturePaints[8]!),
    });
  if (season?.labels.stalls && life && visibleAt('life_person', zoom) && has('stalls'))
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
    if (entry.id === 'life:kites') life.push('kites');
    if (entry.id === 'life:chickens') life.push('chickens');
    if (entry.id === 'life:works') life.push('works');
    if (entry.id === 'life:potholes') life.push('potholes');
    if (entry.id === 'life:branches') life.push('branches');
    if (entry.id === 'life:construction') life.push('construction');
    if (entry.id === 'life:enforcers') life.push('enforcers');
    if (entry.id === 'life:firefighters') life.push('firefighters');
    if (classes.length || life.length) entry.focus = { classes, life };
    if (entry.id === 'info:folklore') entry.focus = { classes: [], life: [], folklore: true };
  }
  return entries;
}
