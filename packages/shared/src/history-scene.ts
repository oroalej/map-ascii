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
  'hearse',
] as const;
export type SceneVehicle = (typeof SCENE_VEHICLES)[number];

/** When an act is on: from the start of the scene if it doesn't say, and for as long as it lasts. */
type Timed = { from?: number; to?: number };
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
  };
  /** A building that isn't on the map, by its outline: it goes up, or comes down. */
  building: {
    ring: readonly HistoryPosition[];
    look: 'bamboo' | 'stone' | 'modern';
    does: 'rises' | 'falls' | 'stands';
    seconds?: number;
    /** Who builds it. */
    who?: ScenePerson;
    /** A church, with a cross on its roof. */
    cross?: boolean;
    /** The outline of what the map shows in its place, but wasn't there yet: bare ground instead. */
    clears?: readonly HistoryPosition[];
  };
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
  /** Aircraft along a path, and where the bombs fall, one after another. */
  planes: {
    path: ScenePath;
    count: number;
    speed?: number;
    bombs?: readonly HistoryPosition[];
    /** How far the fire of a bomb reaches, m. */
    radius?: number;
  };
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
    carries?: 'image' | 'cross' | 'flag' | 'load' | 'bucket' | 'torch' | 'coffin';
  };
  /** People in one place. `rows`: in lines; `flees`: they run from the middle. */
  crowd: Around & {
    who: ScenePerson;
    count: number;
    /** They keep inside this outline: a field, a street. */
    ring?: readonly HistoryPosition[];
    /** They stand for so many s before they do that. */
    holds?: number;
    /** A way through them, `width` m wide, for whoever comes along it. */
    lane?: { path: ScenePath; width: number };
    does?: 'stands' | 'cheers' | 'kneels' | 'rows' | 'flees' | 'waves';
    faces?: HistoryPosition;
  };
  /** Sellers behind their stalls, and what they sell. */
  stalls: {
    spots: readonly HistoryPosition[];
    /** Who sells and buys there: townsfolk if it doesn't say. */
    who?: ScenePerson;
    lanterns?: boolean;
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
    craft: SceneVehicle;
    count: number;
    gap?: number;
    speed?: number;
    /** How far along the path the first one is as the act begins, m. */
    ahead?: number;
    /** They park at the path's end, one behind the other. */
    stops?: boolean;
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
  /** Places keep their names, for a story that tells of several; else only streets do. */
  names?: boolean;
  /** The second that shows it best: a still picture for visitors who want no motion. */
  still: number;
  /** In the order they lie over each other. */
  acts: readonly SceneAct[];
};
