/**
 * What plays on the map while the story of a moment is open (SPEC.md §7): an illustration of what
 * happened, made of acts, each a kind of thing the renderer can draw (packages/renderer
 * `scenes/`). Where and when each one plays is the city pack's, in `history/scenes.json`. Places
 * are [lng, lat], sizes and speeds are in meters and meters a second, times in seconds.
 */
import type { HistoryPosition } from './history';

/** A line people, boats or vehicles follow, from where they come to where they go. */
export type ScenePath = readonly HistoryPosition[];

/** Who people are, which decides what they wear. */
export const SCENE_PEOPLE = [
  'villager',
  'settler',
  'conquistador',
  'friar',
  'priest',
  'bishop',
  'nun',
  'student',
  'guard',
  'guerrilla',
  'soldier-japanese',
  'worker',
  'porter',
  'pilgrim',
  'voyador',
  'townsfolk',
  'graduate',
  'child',
  /** Whoever comes to say goodbye, most of them in yellow and white. */
  'mourner',
  /** Somebody in the dark, whom nobody knows. */
  'stranger',
  'teacher',
  /** In a town band: white, with a peaked cap. */
  'musician',
  /** The blue shirt, khaki and wide hat of 1900. */
  'soldier-american',
] as const;
export type ScenePerson = (typeof SCENE_PEOPLE)[number];

export const SCENE_BOATS = ['galley', 'sampan', 'rowboat', 'banca', 'pagoda', 'raft'] as const;
export type SceneBoat = (typeof SCENE_BOATS)[number];

export const SCENE_VEHICLES = [
  'car',
  'bus',
  'jeepney',
  'army-truck',
  'firetruck',
  'carabao-cart',
  /** The two-wheeled carriage of the 1800s to the 1930s: carromata, calesa. */
  'horse-cart',
  'flower-truck',
] as const;
export type SceneVehicle = (typeof SCENE_VEHICLES)[number];

/** What is ridden through a street of today, which the map has drawings of its own for. */
export const SCENE_RIDES = ['tricycle', 'motorcycle', 'bicycle'] as const;
export type SceneRide = (typeof SCENE_RIDES)[number];

/** What people went by before there were buses as we know them: a truck with open benches. */
export const SCENE_COACHES = ['open-bus'] as const;
export type SceneCoach = (typeof SCENE_COACHES)[number];

/** Who marches in a parade of schools. */
export const SCENE_MARCHERS = ['cadets', 'drums', 'lyres', 'majorettes'] as const;
export type SceneMarchers = (typeof SCENE_MARCHERS)[number];

/** What a stall can have on its table. */
export const SCENE_WARES = ['fruit', 'greens', 'fish', 'cloth', 'flowers'] as const;
export type SceneWare = (typeof SCENE_WARES)[number];

/** What is kept or lives around people, and flies over them. */
export const SCENE_ANIMALS = ['carabao', 'horse', 'goat', 'pig', 'dog', 'chicken', 'egret', 'bird', 'snake'] as const; // prettier-ignore
export type SceneAnimal = (typeof SCENE_ANIMALS)[number];

/**
 * When an act is on: from the start of the scene if it doesn't say, and for as long as it lasts;
 * with `again`, once more every so many s.
 */
type Timed = { from?: number; to?: number; again?: number };
/** A place, and how far round it. */
type Around = { at: HistoryPosition; radius: number };

/** Each kind of act and what it needs to know. */
export type SceneActs = {
  /** Flames, embers and smoke. They start at `at` and take `spread` s to reach the edge. */
  fire: Around & {
    /** What burns by its outline, and no more than that. */
    ring?: readonly HistoryPosition[];
    spread?: number;
    /** Only buildings burn, not the ground between them. */
    roofs?: boolean;
    /** How much smoke goes up, 0–1 (1 if it doesn't say). */
    smoke?: number;
    /** No flames any more: it smolders. */
    embers?: boolean;
    /** So many people run past in front of it, some with a bucket, and who they are. */
    passers?: number;
    who?: ScenePerson;
  };
  /** A jet of water, from a hose at `path[0]` to the last point. */
  hose: { path: ScenePath };
  /** Rain and what the wind carries off, 0–1 strong, blowing toward `toward` degrees from north. */
  storm: { strength: number; toward: number; eye?: { path: ScenePath; radius: number } };
  /** Water that rises out of `along` for `seconds`, over `reach` m, and stays. */
  flood: {
    along: ScenePath;
    reach: number;
    seconds: number;
    /** Roofs that people wait on to be fetched. */
    refuges?: readonly HistoryPosition[];
    /** Roofs they are fetched from, one after another along a rope to a `boat`, once it is there. */
    rescues?: readonly { roof: HistoryPosition; boat: HistoryPosition; from: number }[];
    /** How hard it rains into it, 0–1: each drop leaves a ring. */
    rain?: number;
  };
  /** Trees that bend in the wind. */
  trees: {
    spots: readonly HistoryPosition[];
    of: 'palms' | 'broad';
    /** How hard it blows, 0–1, and where to, from one second on to the next; else a light air. */
    winds?: readonly { from: number; toward: number; strength: number }[];
    /** The first so many are blown down, one every so many s. */
    falls?: { count: number; from: number; every: number };
  };
  /**
   * A broad ribbon between two posts, and side by side behind it `who` cuts it with large shears after
   * `holds` s. Its halves fall, and light runs out over the ground from there.
   */
  ribbon: { line: ScenePath; who: readonly ScenePerson[]; holds: number };
  /** A sheet with painted letters that hangs over a place (`\n` starts another line). */
  banner: { at: HistoryPosition; text: string };
  /** Small flags on strings across a street, that flutter. */
  bunting: { strings: readonly ScenePath[] };
  /**
   * A building that isn't on the map, by its outline: it goes up, or comes down; or it has long been
   * a ruin.
   */
  building: {
    ring: readonly HistoryPosition[];
    look: 'bamboo' | 'stone' | 'brick' | 'modern';
    does: 'rises' | 'falls' | 'stands' | 'ruined';
    seconds?: number;
    /** Who builds it. */
    who?: ScenePerson;
    /** Where what it is built of lies: to the lower left of it if it doesn't say. */
    yard?: HistoryPosition;
    /** Where a winding stair stands in it that is left when the rest is a ruin. */
    stair?: HistoryPosition;
    /** A church, with a cross on its roof. */
    cross?: boolean;
    /** The outline of what the map shows in its place, but wasn't there yet: bare ground instead. */
    clears?: readonly HistoryPosition[];
  };
  /**
   * A long house for the sick with most of its roof off: so many beds in two rows, and somebody in
   * each row who goes from bed to bed and has been to all of them after so many s.
   */
  ward: { at: HistoryPosition; who: ScenePerson; beds: number; seconds: number };
  /** Somebody carves a statue in a long gown out of a log, in so many s. */
  carving: { at: HistoryPosition; seconds: number };
  /** The ground shakes for `seconds`, 0–1 hard; again every `every` s. */
  quake: {
    at: HistoryPosition;
    strength: number;
    seconds: number;
    every?: number;
    /** The outline of a building that it damages: it sheds dust and tiles, and cracks. */
    ring?: readonly HistoryPosition[];
  };
  /** A bridge with a crowd on it that gives way after `holds` s. */
  bridge: {
    line: ScenePath;
    width: number;
    people: number;
    holds: number;
    /** Where the stream takes what falls into it, degrees from north. */
    flows?: number;
  };
  /** A narrow bridge of wood and bamboo, with so many gaps in its planks that somebody mends. */
  footbridge: {
    line: ScenePath;
    width: number;
    gaps?: number;
    /** The last of them is closed after so many s. */
    mends?: number;
  };
  /** Aircraft along a path, and where the bombs fall, one after another. */
  planes: {
    path: ScenePath;
    count: number;
    /** `fighter`: they come low in a line, and fire at whatever lies ahead on their path. */
    look?: 'bomber' | 'fighter';
    speed?: number;
    bombs?: readonly HistoryPosition[];
    /** How far the fire of a bomb reaches, m. */
    radius?: number;
  };
  /**
   * Freight cars that stand on a track, the first one `ahead` m along it. After `holds` s they catch
   * fire and blow up one after another, one every so many s, and leave nothing of the track there.
   */
  wagons: { path: ScenePath; count: number; ahead: number; holds: number; every: number };
  /** Rifle fire, `rate` shots a second; with `back`, whoever is shot at shoots back. */
  shots: {
    shooters: readonly HistoryPosition[];
    targets: readonly HistoryPosition[];
    back?: boolean;
    rate?: number;
    /** Who the shooters and the ones they shoot at are, to draw them too. */
    who?: ScenePerson;
    foes?: ScenePerson;
  };
  /**
   * People on their way, `abreast` in a row. They walk on and on, round and round where the path
   * ends where it began, or stop at its end.
   */
  walk: {
    path: ScenePath;
    who: ScenePerson;
    count: number;
    abreast?: number;
    speed?: number;
    /** How far along the path the first of them have come already when it begins, m. */
    start?: number;
    stops?: boolean;
    /** The statue stands on an altar, and a bishop crowns it after so many s. */
    crowned?: number;
    /**
     * `portrait`: a framed picture of a face, on poles like the statue; `board`: a blackboard
     * between every two of them; the rest each has in their hands, or on or over their head.
     */
    carries?:
      | 'image'
      | 'cross'
      | 'flag'
      | 'load'
      | 'bucket'
      | 'torch'
      | 'coffin'
      | 'basket'
      | 'books'
      | 'flowers'
      | 'umbrella'
      | 'candle'
      | 'desk'
      | 'portrait'
      | 'board';
  };
  /**
   * So many with pikes, and archers: on their way round whoever they bring along a road, who walk in
   * their middle, the first with a bunch of plants; or spread along it on watch, looking out to its
   * right, some with a torch instead.
   */
  guards: {
    path: ScenePath;
    who: ScenePerson;
    pikes: number;
    archers?: number;
    escorts?: readonly ScenePerson[];
    watches?: boolean;
    speed?: number;
    /** How far along the path the first of them have come already when it begins, m. */
    start?: number;
    stops?: boolean;
  };
  /**
   * A brass band behind its leader, `count` with him, in ranks of three with the big drum in the
   * last one. It marches along the path in step, round and round or away, or halts at its end and
   * plays on.
   */
  band: {
    path: ScenePath;
    count: number;
    speed?: number;
    /** How far along the path its leader has come when it begins, m. */
    start?: number;
    stops?: boolean;
  };
  /**
   * Groups of marchers in ranks, one after another without an end, each in colors of its own behind
   * its flag: cadets, drummers, lyre players, and majorettes who throw their batons.
   */
  parade: {
    path: ScenePath;
    groups: readonly SceneMarchers[];
    speed?: number;
    /** How far along the path the first of them have come already when it begins, m. */
    start?: number;
  };
  /**
   * People in one place. `rows`: in lines; `flees`: they run from the middle; `plays`: they chase
   * each other; `works`: with a hammer; `teaches`: at a blackboard.
   */
  crowd: Around & {
    who: ScenePerson;
    count: number;
    /** They keep inside this outline: a field, a street. */
    ring?: readonly HistoryPosition[];
    /** They stand for so many s before they do that. */
    holds?: number;
    /** A way through them, `width` m wide, for whoever comes along it. */
    lane?: { path: ScenePath; width: number };
    does?:
      | 'stands'
      | 'cheers'
      | 'kneels'
      | 'rows'
      | 'flees'
      | 'waves'
      | 'claps'
      | 'points'
      | 'plays'
      | 'works'
      | 'teaches';
    faces?: HistoryPosition;
    /** They come from all sides, and the last of them is there after so many s. */
    gathers?: number;
    /** Those who flee turn round after so many s, come back part of the way and look. */
    returns?: number;
    /** So many of them hold up a torch, lit one after another. */
    torches?: number;
  };
  /**
   * Whole classes in ranks, `count` in a block of so many `abreast`: after `holds` s they go in at a
   * door one rank after another, and `seconds` later all of them are inside.
   */
  muster: {
    who: ScenePerson;
    blocks: readonly { at: HistoryPosition; count: number; abreast: number; small?: boolean }[];
    into: HistoryPosition;
    holds: number;
    seconds: number;
  };
  /**
   * As many people as there were, each a character: they come in by the streets `comes`, in `seconds`
   * stand as that number in digits `tall` m high, for `holds` s, and leave by the streets `goes`,
   * each by the nearest. Then they come again.
   */
  headcount: {
    at: HistoryPosition;
    count: number;
    tall: number;
    comes: readonly ScenePath[];
    goes: readonly ScenePath[];
    seconds: number;
    holds: number;
  };
  /** The front of a building with so many pillars, which go up one after another in `seconds`. */
  pillars: { at: HistoryPosition; count: number; tall: number; seconds: number; who: ScenePerson };
  /**
   * A cinema one looks into from above its last rows, `wide` m from wall to wall: people come in
   * from the street, its lamps go out after `holds` s, and a silent film begins, over and over. The
   * `sign` is over its doors.
   */
  cinema: { at: HistoryPosition; wide: number; holds: number; sign?: string };
  /**
   * A white column on a round stepped base with a figure on top, seen from the front, `tall` m
   * high; round the base there are so many portraits.
   */
  monument: { at: HistoryPosition; tall: number; portraits?: number };
  /**
   * Animals about a place, where they graze, peck or trot around; or on their way along a path, one
   * behind the other, and round again. Birds fly along it together.
   */
  animals: Partial<Around> & {
    of: SceneAnimal;
    count: number;
    path?: ScenePath;
    speed?: number;
    /** How far along the path the first has come already when it begins, m. */
    start?: number;
    /** They stay at the path's end. */
    stops?: boolean;
    /** Who goes behind them with a stick, and who sits on the first one's back. */
    herder?: ScenePerson;
    rider?: ScenePerson;
    /** `rests`: they stand or lie; `wallows`: up to their backs in water; `flees`: from the middle. */
    does?: 'rests' | 'wallows' | 'flees';
    /** They are at ease for so many s before they flee. */
    holds?: number;
  };
  /**
   * A dog as large as in a picture book: it comes up in the water where the path begins, swims along
   * it, climbs out, shakes itself and sits down at its end.
   */
  dog: { path: ScenePath };
  /** The smoke of kitchens: a thin column out of each of these roofs, that bends in the air. */
  smoke: {
    spots: readonly HistoryPosition[];
    /** How high it is seen to go, m. */
    tall?: number;
    /** Where the air takes it, degrees from north; about east if it doesn't say. */
    toward?: number;
  };
  /** People in a street, each on their own way up and down it; `who` may be among them. */
  strollers: { path: ScenePath; who: readonly ScenePerson[]; count: number; speed?: number };
  /**
   * Somebody at an everyday thing: `fishes` with a rod; `pounds` rice in a mortar, with another one;
   * `washes` clothes at the water's edge; `sweeps`; `flies` a kite.
   */
  everyday: {
    at: HistoryPosition;
    who: ScenePerson;
    does: 'fishes' | 'pounds' | 'washes' | 'sweeps' | 'flies';
    /** Where the water is, or whatever they look at: down the screen if it doesn't say. */
    faces?: HistoryPosition;
  };
  /**
   * Old wooden houses along a street, full of people at the windows and on the porches and
   * balconies. They wave at what is `start` m along it when the act begins and goes on at `speed`.
   */
  onlookers: { spots: readonly HistoryPosition[]; street: ScenePath; start: number; speed: number };
  /** Homes one looks into: in each a family that prays before a screen, its lamp lit in turn. */
  homes: { spots: readonly HistoryPosition[] };
  /** Sellers behind their stalls, and what they sell. */
  stalls: {
    spots: readonly HistoryPosition[];
    /** Who sells and buys there: townsfolk if it doesn't say. */
    who?: ScenePerson;
    lanterns?: boolean;
    /** What they have, one stall after another; else each has something of its own. */
    sells?: readonly SceneWare[];
  };
  /** Small shops, each with its keeper; with `seconds`, they are built one after another. */
  shops: {
    spots: readonly HistoryPosition[];
    /** `bamboo` under a roof of palm leaves, or `stone` under tiles. */
    look: 'bamboo' | 'stone';
    seconds?: number;
    /** What they sell, each something of these. */
    sells: readonly SceneWare[];
  };
  /** Birds let go: they circle up and away. */
  doves: Around & { count: number; every?: number };
  boats: {
    path: ScenePath;
    craft: SceneBoat;
    count: number;
    /** m between them. */
    gap?: number;
    speed?: number;
    /** How far along the path the first one is as the act begins, m (0 if it doesn't say). */
    ahead?: number;
    /** They come to rest at the path's end. */
    stops?: boolean;
  };
  /**
   * A great decorated boat with the statue on it, which so many long boats full of people pull on
   * ropes. `start`: how far along the path it is as the act begins, m.
   */
  tow: { path: ScenePath; boats: number; speed?: number; start?: number };
  /**
   * A river by night, `width` m wide: people with candles stand close together along both banks, lit
   * one after another from where its line begins within `seconds`, and `floats` candles drift on it.
   * For `tide` s the water comes in over the mud of its banks.
   */
  candlelight: {
    river: ScenePath;
    width: number;
    floats: number;
    seconds: number;
    tide?: number;
  };
  /**
   * The statue on a tall boat hung with flowers and lamps, by night and from the side, with all of
   * it upside down in the water. It lies still for `holds` s; then so many rowing boats pull it.
   */
  pagoda: { path: ScenePath; boats: number; speed?: number; start?: number; holds?: number };
  /**
   * A house of so many floors seen without its front wall: families climb its stairs with what they
   * carry, `places` to a floor, and settle by the lamps upstairs. All are up after `seconds`, and
   * then the water comes in at the bottom.
   */
  shelter: { at: HistoryPosition; floors: number; places: number; seconds: number };
  /**
   * Teams of athletes march round a running track, each behind a flag of its own made-up colors, and
   * come in one by one until all of them stand in the middle after `seconds`. Then there is a race.
   * `line`: between the middles of the track's two curves; it is `width` m broad, its lanes `band`.
   */
  games: { line: ScenePath; width: number; band: number; teams: number; seconds: number };
  /**
   * The hall of a hospital seen without its front wall, as broad as fits: its staff in masks wait in
   * a line with room between them, get their shot, and rest on a chair. A board counts up to how
   * many had theirs on each of the `days`, the last of them after `seconds`.
   */
  clinic: {
    at: HistoryPosition;
    days: readonly { day: number; count: number }[];
    seconds: number;
  };
  /**
   * A vote: people put their ballots into a glass box. It `opens` after so many s, and the ballots
   * fly into a bar for each result, whose number counts along until all are in after `seconds`.
   */
  tally: {
    at: HistoryPosition;
    results: readonly { name: string; count: number }[];
    opens: number;
    seconds: number;
  };
  /** A small warship under steam, with a gun at its bow, that comes to rest at the path's end. */
  gunboat: { path: ScenePath; speed?: number };
  /** Rockets that go up from places near by, one every so many s, and burst in sparks. */
  rockets: Around & { every: number };
  train: {
    path: ScenePath;
    look: 'steam' | 'diesel';
    cars: number;
    speed?: number;
    /** How far along the path its engine is as the act begins, m. */
    ahead?: number;
    /** It stands at `ahead` for so many s, pulls away, and later comes in from the path's start. */
    waits?: number;
    /** It halts with its engine at the path's end, for good. */
    stops?: boolean;
  };
  drive: {
    path: ScenePath;
    craft: SceneVehicle | SceneRide | SceneCoach;
    count: number;
    gap?: number;
    speed?: number;
    /** How far along the path the first one is as the act begins, m. */
    ahead?: number;
    /** They park at the path's end, one behind the other. */
    stops?: boolean;
    /** Which side of a street with others coming the path is on: drawn large, they keep further out. */
    keeps?: 'left' | 'right';
  };
  /**
   * An open bus that stands `ahead` m along its path, and people who don't trust it: they start back
   * from a bang of its engine. After `holds` s the first of them dares to get in, and in `seconds`
   * so many have. Then it drives off, and comes round again for the next ones.
   */
  coach: {
    path: ScenePath;
    who: ScenePerson;
    ahead: number;
    boards: number;
    holds: number;
    seconds: number;
    speed?: number;
  };
  /** A channel is dug along `line`, then the river comes in; the old bed is filled up. */
  dig: { line: ScenePath; width: number; seconds: number; fills?: ScenePath };
  /** Bells ring at a tower: rings of light go out from it. */
  bells: { at: HistoryPosition; every?: number };
  /** Light that shines out of a place; `gate`: out of an arched one, with a statue on top. */
  rays: Around & { gate?: boolean };
  /** Small things that drift down over a place. */
  shower: Around & {
    of: 'confetti' | 'petals' | 'caps' | 'papers' | 'ash' | 'leaves';
    /** Where the wind carries them, degrees from north; about east if it doesn't say. */
    toward?: number;
  };
  /**
   * A name in large letters, `tall` m high with all its lines (`\n` starts another), that turns
   * into another one after `holds` s. Petals come from `trees`, which stand there in bloom.
   */
  letters: {
    at: HistoryPosition;
    text: string;
    into?: string;
    holds?: number;
    tall: number;
    of: 'petals' | 'light' | 'ink';
    trees?: readonly HistoryPosition[];
  };
  /** A sheet of paper that somebody writes on, line by line, and seals. */
  scroll: { at: HistoryPosition; lines: number; seal?: boolean };
  /** Lights that come on one after another within `seconds`, or go out. */
  lights: Around & {
    of: 'windows' | 'candles' | 'lanterns';
    count: number;
    seconds: number;
    /** On a circle, not scattered. */
    ring?: boolean;
    out?: boolean;
    /** A power cut that goes through them block by block from `at` s on, for `seconds`. */
    cut?: { at: number; seconds: number; toward: number };
  };
};
export type SceneActKind = keyof SceneActs;
export type SceneActOf<K extends SceneActKind> = { kind: K } & Timed & SceneActs[K];
export type SceneAct = { [K in SceneActKind]: SceneActOf<K> }[SceneActKind];

export type HistoryScene = {
  /** How dark it is, 0–1, for what happened at night or under a black sky. */
  night?: number;
  /** Whoever lives on the map stays away while it plays. */
  quiet?: boolean;
  /**
   * Only streets keep their names while it plays. True: places too, for a story that tells of several.
   * False: not even streets, where one would stand on what matters.
   */
  names?: boolean;
  /** The second that shows it best: a still picture for visitors who want no motion. */
  still: number;
  /** In the order they lie over each other. */
  acts: readonly SceneAct[];
};

/**
 * What goes on in a year of the past while no story is open: people at their everyday things, made
 * up within what is known of the time. The renderer shows of it what can be told apart at a zoom.
 */
export type HistoryLife = Pick<HistoryScene, 'still' | 'acts'>;
