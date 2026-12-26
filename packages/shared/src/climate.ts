/**
 * A city's climate, as far as the map shows it: which way the wind blows by season (the city
 * pack's `climate`, SPEC.md §4). Zod-free, like `constants.ts`, so the renderer and the web app
 * can use it; the `Climate` schema in `schemas.ts` validates it.
 */

import type { MountainConfig } from './mountain';
import { epochDay, occurrence, validMonthDay } from './seasons';

export const CROP_STAGES = [
  'fallow',
  'flooded',
  'transplanted',
  'growing',
  'ripe',
  'harvested',
] as const;
export type CropStage = (typeof CROP_STAGES)[number];
/** The same for what grows on dry land: bare earth, first leaves, up to full height, ripe, cleared. */
export const FIELD_STAGES = ['bare', 'sprouting', 'growing', 'ripe', 'cut'] as const;
export type FieldStage = (typeof FIELD_STAGES)[number];
/** The crops beside rice that can be drawn (packages/renderer/src/fields/). */
export const FIELD_PLANTS = ['corn', 'sugarcane'] as const;
export type FieldPlant = (typeof FIELD_PLANTS)[number];

/** How a tree can look from above. Each has its own outline, colors and leaves. */
export const TREE_LOOKS = ['dome', 'spreading', 'layered', 'flowering', 'palm', 'needle'] as const;
export type TreeLook = (typeof TREE_LOOKS)[number];
/** How common each look is among trees whose kind the map doesn't know: weights, any scale. */
export type TreeMix = Partial<Record<TreeLook, number>>;
/** A city-calendar stage beginning on canonical MM-DD, until the next entry. */
export type CropCalendarEntry = { from: string; stage: CropStage };
export type CropCalendar = {
  calendar: CropCalendarEntry[];
  source: string;
  notes?: string;
  /** Palay drying, straw fires, ducks and hand tractors; absent means none of them. */
  harvest?: HarvestConfig;
  /** How far farms keep to dates of their own; absent means they all plant and reap as one. */
  stagger?: StaggerConfig;
};
export type CropNow = { stage: CropStage; progress: number };
/** A crop that some of the city's farms grow instead of rice. */
export type FieldCropConfig = {
  plant: FieldPlant;
  /**
   * How many of the farms grow it, 0–1, within which bounds, `[west, south, east, north]`; absent
   * means anywhere. The first that a farm is in counts.
   */
  areas: { share: number; bounds?: [number, number, number, number] }[];
  calendar: { from: string; stage: FieldStage }[];
  stagger?: StaggerConfig;
  source: string;
  notes?: string;
};
/** What small upland farms grow side by side; planted and dug at any time, so without a calendar. */
export const UPLAND_PLANTS = ['cassava', 'camote', 'abaca', 'coconut'] as const;
export type UplandPlant = (typeof UPLAND_PLANTS)[number];
/** Farms with a bit of everything, each plot another crop. */
export type UplandConfig = {
  /** As in `FieldCropConfig`. */
  areas: FieldCropConfig['areas'];
  /** How common each is among their plots: weights, any scale. */
  plants: Partial<Record<UplandPlant, number>>;
  source: string;
  notes?: string;
};
/** Beds of vegetables on the farms right beside a river or a creek (it takes `lay`). */
export type GardenConfig = { share: number; source: string; notes?: string };
/** Farms that lie in grass, which cattle graze. */
export type PastureConfig = Pick<UplandConfig, 'areas' | 'source' | 'notes'>;
/** Rows of small trees along the edges of the fields, of one of the kinds in `climate.trees`. */
export type HedgeConfig = { share: number; tree: string; source: string; notes?: string };
/** What long strips can be sown with: the crops of a calendar, roots, and grass where one is resting. */
export const STRIP_PLANTS = [...FIELD_PLANTS, 'cassava', 'camote', 'grass'] as const;
export type StripPlant = (typeof STRIP_PLANTS)[number];
/**
 * Where the farms are long, narrow strips side by side, all running the same way across the roads and
 * creeks (it takes `lay`). Each strip has a crop of its own.
 */
export type StripsConfig = {
  areas: {
    /** The middle of a rectangle on the ground, lng, lat. */
    middle: [number, number];
    /** Which way its strips run: degrees from north round through east, 0 to 180. */
    bearing: number;
    /** How far it reaches along its strips and across them, m. */
    size: [number, number];
  }[];
  /** How many of the strips grow each: weights, any scale. A field crop keeps the calendar that `others` has for it. */
  plants: Partial<Record<StripPlant, number>>;
  /** How far the strips keep to dates of their own, instead of the crop's own spread. */
  stagger?: StaggerConfig;
  source: string;
  notes?: string;
};
export type CropsConfig = {
  rice?: CropCalendar;
  others?: FieldCropConfig[];
  upland?: UplandConfig;
  gardens?: GardenConfig;
  pastures?: PastureConfig;
  hedges?: HedgeConfig;
  strips?: StripsConfig;
  /** On hot, still afternoons of the dry months whirls of dust cross the bare fields. */
  whirls?: { source: string; notes?: string };
  /** Their plots lie along the roads and creeks (`<city>.lay.json`), and not all the same way. */
  lay?: true;
};

/** How evenly a city's farms are spread over the crop calendar. */
export type StaggerConfig = {
  /** Most farms are up to so many days ahead of the calendar, or behind it. */
  days: number;
  /** The share of farms that plant at any time of the year instead, 0–1. */
  offSeason: number;
  source: string;
};

/** A span of the day in hours, `[start, end)`, on the shown clock. */
export type HourSpan = [start: number, end: number];

/** The city's harvest scene (the pack's `climate.crops.rice.harvest`, SPEC.md §4). */
export type HarvestConfig = {
  /** When palay lies spread out to dry; outside these hours it is heaped and covered. */
  dryingHours: HourSpan;
  /** When field piles of straw burn; absent means the city shows no smoke. */
  burningHours?: HourSpan;
  /** When lines of fire creep over the stubble after dark, on the farms that burn theirs; absent means never. */
  nightBurning?: HourSpan;
  tractors: boolean;
  ducks: boolean;
  source: string;
};

/** The harvest scene at one moment of one crop stage. */
export type HarvestNow = {
  /** Share of drying slots in use, 0–1. */
  drying: number;
  /** Whether palay is out at this hour, rather than heaped and covered. */
  spread: boolean;
  /** Share of working farmers on a hand tractor rather than behind a carabao, 0–1. */
  tractors: number;
};

const inHours = ([start, end]: HourSpan, minutes: number) =>
  minutes >= start * 60 && minutes < end * 60;

/** Where in `[from, to]` the value `at` falls, clamped to 0–1. */
const ramp = (at: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));

/** Progress of `harvested` by which drying and hauling are over. */
const DRYING_FADE_END = 0.6;
/**
 * The least of the harvest's drying there is on any day of the year, for each share of the farms that
 * plant at a time of their own: some of those have always just reaped.
 */
const DRYING_OFF_SEASON = 0.5;
/** Share of farmers who plow or haul with a hand tractor while the stage calls for one. */
const HAND_TRACTOR_SHARE = 0.5;

/**
 * The harvest scene for a crop stage at `minutes` past midnight. Drying swells through the last
 * half of `ripe` and fades over the first 60 % of `harvested`, so the window follows the calendar
 * rather than dates of its own. Where farms keep other dates than the calendar's (`stagger`), some
 * palay dries all through the year.
 */
export function harvestAt(
  crop: CropNow | undefined,
  harvest: HarvestConfig | undefined,
  minutes: number,
  stagger?: Pick<StaggerConfig, 'offSeason'>,
): HarvestNow | undefined {
  if (!harvest || !crop) return undefined;
  const { stage, progress } = crop;
  const reaped = stage === 'harvested';
  const season =
    stage === 'ripe' ? ramp(progress, 0.5, 1) : reaped ? 1 - ramp(progress, 0, DRYING_FADE_END) : 0;
  const drying = Math.max(season, (stagger?.offSeason ?? 0) * DRYING_OFF_SEASON);
  const early = reaped && progress < DRYING_FADE_END;
  return {
    drying,
    spread: inHours(harvest.dryingHours, minutes),
    tractors: harvest.tractors && (stage === 'flooded' || early) ? HAND_TRACTOR_SHARE : 0,
  };
}

/** Parse an annual crop date without accepting rolled-over or noncanonical dates. */
export function cropDate(from: string): { month: number; day: number } | undefined {
  if (!/^\d{2}-\d{2}$/.test(from)) return undefined;
  const date = { month: Number(from.slice(0, 2)), day: Number(from.slice(3)) };
  return validMonthDay(date) ? date : undefined;
}

/** The day of a common year, from 1 on, that a valid MM-DD is. */
export function cropDay(from: string): number {
  const { month, day } = cropDate(from)!;
  return epochDay(2001, month, day) - epochDay(2001, 1, 0);
}

/** Resolve a validated calendar on a zero-based city day, preserving leap-day semantics. */
export function cropStageAt(
  crops: ClimateConfig['crops'],
  year: number,
  dayOfYear: number,
): CropNow | undefined {
  return crops?.rice && stageAt(crops.rice.calendar, year, dayOfYear);
}

/** The stage of any calendar on a zero-based city day, and how far through it that is, 0–1. */
export function stageAt<Stage extends string>(
  calendar: readonly { from: string; stage: Stage }[],
  year: number,
  dayOfYear: number,
): { stage: Stage; progress: number } {
  const day = epochDay(year, 1, 1) + dayOfYear;
  // A farm that keeps dates of its own may be well into the year before or after.
  const its = new Date(day * 86_400_000).getUTCFullYear();
  const starts = [its - 1, its, its + 1]
    .flatMap((y) =>
      calendar.flatMap((entry) => {
        const date = cropDate(entry.from);
        if (!date) throw new Error(`Invalid crop date: ${entry.from}`);
        const start = occurrence(y, date);
        return start === undefined ? [] : [{ day: start, stage: entry.stage }];
      }),
    )
    .sort((a, b) => a.day - b.day);
  const nextIndex = starts.findIndex((start) => start.day > day);
  const start = starts[nextIndex - 1];
  const next = starts[nextIndex];
  if (!start || !next) throw new Error('Crop calendar must contain an annual stage start');
  return { stage: start.stage, progress: (day - start.day) / (next.day - start.day) };
}

/** Twelve values, each for the middle of its month, January first. */
export type Monthly = number[];

/** What a city's grass does through the year. */
export type GrassConfig = {
  /** The share of it that has dried to straw, 0–1. */
  dry: Monthly;
  source: string;
};

/** How rank grows what nobody tends: weeds on empty lots, moss in the shade, vines on old walls. */
export type OvergrowthConfig = {
  /** 0 in the month when least of it is left, 1 when it stands highest. */
  months: Monthly;
  source: string;
};

/**
 * How many kinds of tree a city may tell apart, those along its banks and its old ones among them: the
 * trees' shader has room for these.
 */
export const MOST_TREE_SPECIES = 12;

/**
 * One of the trees a look stands for, and its year. The map rarely knows a tree's species, so which
 * tree is which is illustrative; what each kind does and when carries a source. Palms and conifers
 * have no year: their fronds and needles are drawn the same in every month.
 */
export type TreeSpecies = {
  name: string;
  look: TreeLook;
  /** Its share of the trees that take this look, 0–1; what the kinds leave over stays green. */
  share: number;
  /** The share of its trees in flower by month, their color (`#rrggbb`), and how thickly the petals
   * lie on the ground under them, 0–1. */
  flowers?: {
    color: string;
    months: Monthly;
    carpet: number;
    /** They are no flowers but the fluff of its open pods, which drifts off on the wind. */
    fluff?: true;
  };
  /**
   * The share of its leaves on the trees, 0–1; absent means evergreen. Leaves that come back are new:
   * bright, and darker by the week.
   */
  leaves?: Monthly;
  /** The color its new leaves come out in; absent means a bright green. */
  young?: string;
  /** The share of its leaves that have turned, before they fall, and to what color. */
  turning?: { color: string; months: Monthly };
  source: string;
};

/** What a tree does through the year. */
export type TreeYear = Pick<TreeSpecies, 'name' | 'flowers' | 'leaves' | 'young' | 'turning'>;

/**
 * How an old giant looks from above: a wide, flat crown with its limbs showing; a dark one of dense
 * lobes; or a tall one whose limbs stand out like spokes.
 */
export const OLD_TREE_LOOKS = ['grand', 'dense', 'lofty'] as const;
export type OldTreeLook = (typeof OLD_TREE_LOOKS)[number];
/** The few trees of a city that have grown old and huge, out of those that the map has. */
export type OldTrees = {
  /** How many of the places with room for one have one, 0–1. Which trees they are is illustrative. */
  share: number;
  /** One kind for each look, with the share of the old trees that it is, 0–1. */
  kinds: (Omit<TreeSpecies, 'look'> & { look: OldTreeLook })[];
  /** Whether birds come home to them at dusk by the hundred. */
  roosts?: { source: string };
};
/** When the season's first strong winds take the old leaves off all trees at once, in clouds. */
export type LeafShowers = {
  /** How much of it there is in each month, 0–1. */
  months: Monthly;
  source: string;
};

/** How high the rivers stand through the year. */
export type RiversConfig = {
  /** 0 is their mapped banks; −1 as low as they get, with their beds bare along the banks; 1 full. */
  level: Monthly;
  /** The tide that comes up them from the sea; absent means that none does. */
  tide?: TideConfig;
  /** What grows in them and on them; absent means that nothing does but a few drifting hyacinths. */
  plants?: RiverPlants;
  source: string;
};

/** The plants of a city's rivers through the year, each month 0–1 of the most there ever is. */
export type RiverPlants = {
  /** Water hyacinths in flower. */
  bloom: Monthly;
  /** How high they pile up against the posts of the bridges, until a crew clears them away. */
  jams: Monthly;
  /** Long weeds under the water, which grow while it is low and clear and are torn out by floods. */
  weeds: Monthly;
  source: string;
  /** What of it is illustrative, for whoever reads the pack. */
  notes?: string;
};

/** The tide in a city's rivers, high twice in a lunar day, as the moon has it. */
export type TideConfig = {
  /** Hours from the moment the moon is highest, or furthest below the horizon, to high water. */
  lag: number;
  /**
   * How far it gets: in full within `full` m of a place on the river that it comes up by, from there
   * on less, and not at all past `none` m.
   */
  reach: { at: [lng: number, lat: number]; full: number; none: number };
  /** The river that it turns in the city, and where that is watched. */
  river: { name: Record<string, string>; view: { lat: number; lng: number; zoom: number } };
  source: string;
  /** What of it is illustrative, for whoever reads the pack. */
  notes?: string;
};
/**
 * What the tide does in the city's rivers. It is `turned` while it comes in so strongly that the
 * river runs back up; otherwise it only holds the water up as it rises. It is `washed` out while rain
 * from the mountain comes down too hard for any tide to turn that.
 */
export type TideNow = 'rising' | 'turned' | 'high' | 'falling' | 'low' | 'washed';

/**
 * A monthly value on a zero-based city day: a month's own in its middle, and on the way from one to
 * the next between them, December into January.
 */
export function monthlyAt(values: Monthly, year: number, dayOfYear: number): number {
  const first = epochDay(year, 1, 1);
  // The middle of the month `m` months after this January.
  const middle = (m: number) => (epochDay(year, m + 1, 1) + epochDay(year, m + 2, 1)) / 2 - first;
  let month = -1;
  while (middle(month + 1) <= dayOfYear) month++;
  const [from, to] = [middle(month), middle(month + 1)];
  const [a, b] = [values[(month + 12) % 12]!, values[(month + 13) % 12]!];
  return a + ((b - a) * (dayOfYear - from)) / (to - from);
}

/** What changes through the city's year, in plain words; nothing in a pack that has no year. */
export const yearlyThings = (climate: ClimateConfig | undefined): string[] =>
  Object.entries({
    trees: treeKinds(climate?.trees).length || climate?.trees?.shower,
    grass: climate?.grass,
    rivers: climate?.rivers,
    fields: climate?.crops?.rice,
    'winged termites': climate?.termites,
    swallows: climate?.swallows,
    wind: climate?.wind.length,
    showers: climate?.showers,
    clouds: climate?.clouds,
  }).flatMap(([thing, told]) => (told ? [thing] : []));

/** "a, b and c". */
export const listed = (names: readonly string[]): string =>
  names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** From where on a month's value is worth a word in its hint. */
const HINT = {
  flowers: 0.3,
  turning: 0.4,
  bare: 0.4,
  young: 0.25,
  patchy: 0.25,
  dry: 0.7,
  low: -0.3,
  full: 0.5,
  flying: 0.25,
  shower: 0.5,
  bloom: 0.6,
};
/** The most kinds of tree one hint names, the fullest first. */
const MOST_NAMED = 3;

/** A name in a pack without what it adds in brackets: "Acacia (rain tree)" is "Acacia". */
const plainly = (name: string) => name.replace(/ \(.*\)$/, '');

const lowered = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/** Kinds of tree in a sentence: "Fire trees, narra and golden shower". */
const kindNames = (kinds: readonly TreeYear[]) =>
  listed(
    kinds.slice(0, MOST_NAMED).map(({ name }, i) => {
      const plain = plainly(name).replace(/tree$/, 'trees');
      return i ? lowered(plain) : plain;
    }),
  );

/**
 * What a month (1–12) is like in the city, in a few plain words from its pack: "Banaba in flower.
 * Rivers low." Undefined where the pack has nothing to say of it.
 */
export function monthHint(climate: ClimateConfig | undefined, month: number): string | undefined {
  const at = (months: Monthly | undefined, otherwise = 0) => months?.[month - 1] ?? otherwise;
  const kinds = treeKinds(climate?.trees);
  const most = (value: (kind: TreeYear) => number, from: number) =>
    kinds.filter((kind) => value(kind) >= from).sort((a, b) => value(b) - value(a));
  const blooming = most((kind) => at(kind.flowers?.months), HINT.flowers);
  const fluff = blooming.filter((kind) => kind.flowers?.fluff);
  const flowers = blooming.filter((kind) => !kind.flowers?.fluff);
  const turning = most((kind) => at(kind.turning?.months), HINT.turning);
  // A tree in flower is told by its flowers.
  const bare = most((kind) => 1 - at(kind.leaves, 1), 1 - HINT.bare).filter(
    (kind) => !blooming.includes(kind),
  );
  const old: readonly TreeYear[] = climate?.trees?.old?.kinds ?? [];
  // What came back since the month before last. The old ones say nothing that the young ones don't.
  const young = most(
    ({ leaves }) => at(leaves, 1) - (leaves?.[(month + 9) % 12] ?? 1),
    HINT.young,
  ).filter((kind) => !blooming.includes(kind) && !old.includes(kind));
  const dry = at(climate?.grass?.dry);
  const river = at(climate?.rivers?.level);
  const told = [
    flowers.length && `${kindNames(flowers)} in flower`,
    fluff.length && `${kindNames(fluff)} fluff in the air`,
    young.length && `New leaves on ${lowered(kindNames(young))}`,
    turning.length && `${kindNames(turning)} changing color`,
    bare.length && `${kindNames(bare)} mostly bare`,
    dry >= HINT.patchy && (dry < HINT.dry ? 'Grass dry in patches' : 'Grass dry'),
    river <= HINT.low ? 'Rivers low' : river >= HINT.full && 'Rivers full',
    at(climate?.rivers?.plants?.bloom) >= HINT.bloom && 'Water hyacinths in flower',
  ].filter(Boolean);
  if (!told.length && kinds.length && climate?.grass) told.push('Trees and grass green');
  if (at(climate?.termites?.months) >= HINT.flying) told.push('Winged termites at the lamps');
  if (at(climate?.trees?.shower?.months) >= HINT.shower) told.push('Showers of old leaves');
  const wind = windTold(climate, month);
  if (wind) told.push(wind);
  return told.length ? `${told.join('. ')}.` : undefined;
}

/** How hard the wind blows, calmest first. */
export const WIND_STRENGTHS = ['calm', 'breeze', 'gusty', 'storm'] as const;
export type WindStrength = (typeof WIND_STRENGTHS)[number];

/**
 * How a season's wind blows: steady, from one side and in long swells; or squally, all about its side,
 * with lulls between hard bursts. Without a manner it only veers and breathes a little.
 */
export const WIND_MANNERS = ['steady', 'squally'] as const;
export type WindManner = (typeof WIND_MANNERS)[number];

/** A prevailing wind: where it blows from (compass degrees, 0 north, 90 east) and how hard. */
export type PrevailingWind = { from: number; strength: WindStrength; manner?: WindManner };

/** A season's wind, in the months (1–12) it blows. */
export type WindSeason = PrevailingWind & {
  name?: string;
  months: number[];
  /** The air it brings is cool: people out in it early, late or in the rain feel the cold. */
  cool?: boolean;
};

export type ClimateConfig = {
  /** The seasons' winds; a month in none of them gets `default`. */
  wind: WindSeason[];
  default: PrevailingWind;
  /** Where the seasons come from (content rule: claims carry a source). */
  source: string;
  crops?: CropsConfig;
  /** Dawn mist over water and fog over the fields; absent means none. */
  mist?: MistConfig;
  /** Showers that pass by themselves; absent means it rains only in a storm. */
  showers?: ShowersConfig;
  /** Its clouds and gray days by season; absent means the same clouds all year, and no such day. */
  clouds?: CloudsConfig;
  /** Low ground where rain stands longest; absent, the engine's own hollows are all there is. */
  floods?: FloodsConfig;
  /** The mountain that clouds gather on; it needs the city's relief. Absent means none. */
  mountain?: MountainConfig;
  /** Which trees the city grows; absent means the engine's own mix. */
  trees?: TreesConfig;
  /** When its grass browns; absent means it is green all year. */
  grass?: GrassConfig;
  /** When its empty lots, shaded corners and old walls grow over; absent means they never do. */
  overgrowth?: OvergrowthConfig;
  /** When its rivers are low and full; absent means they keep to their mapped banks. */
  rivers?: RiversConfig;
  /** Rainwater runs down its streets (step 10 of the pipeline); absent means it only makes puddles. */
  runoff?: { source: string };
  /** The share of its evenings by month on which winged termites fly to the lamps; absent means none do. */
  termites?: { months: Monthly; source: string };
  /**
   * How many swallows spend the night on the wires in the middle of town by month, 0-1; absent means
   * they come down in the fields. It needs the city's quarters.
   */
  swallows?: { months: Monthly; source: string };
};

export type TreesConfig = {
  mix: TreeMix;
  kinds?: TreeSpecies[];
  banks?: BankTrees;
  old?: OldTrees;
  shower?: LeafShowers;
  floor?: WoodsFloor;
  /** The share of its creeks' banks that a band of trees runs along, 0–1, where no map has any. */
  creeks?: { share: number; source: string };
  /** What grows in some parts of the city more than in the others. */
  places?: Partial<Record<TreePlace, PlaceMix>>;
  source: string;
};

/** Along its highways outside the center, in its subdivisions, and in the yards of its other quarters. */
export const TREE_PLACES = ['highway', 'estate', 'yard'] as const;
export type TreePlace = (typeof TREE_PLACES)[number];
export type PlaceMix = {
  /** The share of its trees that each of these is, 0–1, by the name of one of the city's `kinds` or by a look; the others are any. */
  of: Record<string, number>;
  /** How much of the room there has a tree, 0–1, besides the mapped ones; absent means none. */
  planted?: number;
  source: string;
};

/** What lies on the floor of its woods: dry leaves, and green plants where there are none. */
export type WoodsFloor = {
  /** The share of it under dry leaves in each month, 0–1. */
  leaves: Monthly;
  source: string;
};

/** What stands in clumps along a city's rivers, where the map has no trees of its own. */
export type BankTrees = Omit<TreeYear, 'flowers'> & {
  look: 'bamboo';
  /** The share of the banks that has them, 0–1, where nothing else is in their way. */
  share: number;
  source: string;
};

/**
 * All the kinds of tree a city tells apart, in the order that everything counts them in: those of its
 * looks, then what grows along its banks, then its old giants.
 */
export const treeKinds = (
  trees: ClimateConfig['trees'],
): (TreeYear & { look: TreeLook | BankTrees['look'] | OldTreeLook; share: number })[] => [
  ...(trees?.kinds ?? []),
  ...(trees?.banks ? [trees.banks] : []),
  ...(trees?.old?.kinds ?? []),
];

/**
 * The climate as a page carries it: what its sources say stays in the pack, out of every visit, and so
 * do the names of low ground, which the map never tells.
 */
export const runtimeClimate = (climate: ClimateConfig): ClimateConfig =>
  JSON.parse(
    JSON.stringify(climate, (key, value: unknown) =>
      key === 'source'
        ? ''
        : key === 'notes'
          ? undefined
          : key === 'lowlands'
            ? (value as FloodsConfig['lowlands']).map((land) => ({ ...land, name: '' }))
            : value,
    ),
  ) as ClimateConfig;

/** How much dawn mist and fog a city gets through the year. */
export type MistConfig = {
  /** Density by month, January first: twelve values in 0–1. */
  months: number[];
  source: string;
};

/** How often it rains through the year. */
export type ShowersConfig = {
  /** Days with rain in an average month, January first: twelve counts, as the source gives them. */
  rainyDays: number[];
  /**
   * What falls in them: how large a share of a month's showers is of each kind, twelve weights each.
   * Absent means the engine's own mix, the same all year.
   */
  kinds?: { shares: Record<RainKind, number[]>; source: string };
  source: string;
};

/**
 * The kinds of rain: fine drops out of a low gray sky, rain that goes on evenly, a cloudburst, and
 * drops that the wind carries out from under a cloud into the sun.
 */
export const RAIN_KINDS = ['drizzle', 'steady', 'downpour', 'sunshower'] as const;
export type RainKind = (typeof RAIN_KINDS)[number];
/**
 * What the clouds over a city look like, by the shadows they lay on it: small puffs apart from each
 * other, big slow heaps, or puffs in long rows along the wind.
 */
export const CLOUD_LOOKS = ['puffs', 'heaps', 'rows'] as const;
export type CloudLook = (typeof CLOUD_LOOKS)[number];
/** The sky through the year. */
export type CloudsConfig = {
  /** The clouds of each month, January first. */
  looks: CloudLook[];
  /** The share of a month's days on which the sky stays closed and dry from morning to night, 0–1. */
  gray: Monthly;
  source: string;
};
/** Where a city floods first (the renderer's life/flood.ts). */
export type FloodsConfig = {
  /** Known low areas, each a circle: its middle, [lng, lat], and its radius, m. */
  lowlands: { name: string; at: [lng: number, lat: number]; radius: number }[];
  source: string;
  notes?: string;
};
/** As many as the map's shaders can take, of which it sends those near the view. */
export const MAX_LOWLANDS = 24;

/** The wind when a city has no climate: a breeze from the east. */
export const DEFAULT_WIND: PrevailingWind = { from: 90, strength: 'breeze' };

/** The season whose wind blows in `month` (1–12), if the pack has one. */
export const windSeason = (climate: ClimateConfig | undefined, month: number) =>
  climate?.wind.find((s) => s.months.includes(month));

/** The prevailing wind in `month` (1–12). */
export function seasonalWind(climate: ClimateConfig | undefined, month: number): PrevailingWind {
  if (!climate) return DEFAULT_WIND;
  const season = windSeason(climate, month);
  if (!season) return climate.default;
  const { from, strength, manner } = season;
  return { from, strength, ...(manner && { manner }) };
}

/** What the season's wind is called in the city, if it has a name: "Amihan". */
export function windName(climate: ClimateConfig | undefined, month: number): string | undefined {
  const name = windSeason(climate, month)?.name;
  return name && plainly(name);
}

/** The eight sides that a wind comes from, clockwise from the north. */
const SIDES = 'north northeast east southeast south southwest west northwest'.split(' ');
const eighth = (from: number) => Math.round((((from % 360) + 360) % 360) / 45) % 8;
/** The season's wind in a few words: "Amihan wind from the northeast"; nothing where none has a name. */
export function windTold(climate: ClimateConfig | undefined, month: number): string | undefined {
  const name = windName(climate, month);
  return name && `${name} wind from the ${SIDES[eighth(seasonalWind(climate, month).from)]}`;
}

/** An arrow pointing the way a wind from `from` degrees blows (for the HUD). */
export function windArrow(from: number): string {
  const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
  return arrows[eighth(from)]!;
}
