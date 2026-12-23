import * as z from 'zod';
import {
  SCENE_ANIMALS,
  SCENE_BOATS,
  SCENE_COACHES,
  SCENE_MARCHERS,
  SCENE_PEOPLE,
  SCENE_RIDES,
  SCENE_THINGS,
  SCENE_VEHICLES,
  SCENE_WARES,
  type HistoryLife,
  type HistoryScene,
  type SceneActKind,
} from './history-scene';

const Position = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const Path = z.array(Position).min(2);
const share = z.number().min(0).max(1);
const seconds = z.number().min(0).max(600);
/** From north, the way a clock goes. */
const degrees = z.number().min(0).max(360);
const meters = z.number().positive().max(20_000);
const speed = z.number().positive().max(200);
const many = (most: number) => z.int().min(1).max(most);
const around = { at: Position, radius: meters };

const act = <K extends SceneActKind, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.strictObject({
    kind: z.literal(kind),
    from: seconds.optional(),
    to: seconds.optional(),
    again: seconds.optional(),
    ...shape,
  });

/** From one second on to the next. */
const Winds = z
  .array(z.strictObject({ from: seconds, toward: degrees, strength: share }))
  .min(1)
  .max(8);

/** What each act is: `SceneActs`. The caps keep a scene within what a phone can draw. */
const Act = z.discriminatedUnion('kind', [
  act('fire', {
    ...around,
    ring: z.array(Position).min(4).optional(),
    spread: seconds.optional(),
    roofs: z.boolean().optional(),
    smoke: share.optional(),
    embers: z.boolean().optional(),
    passers: many(12).optional(),
    who: z.enum(SCENE_PEOPLE).optional(),
  }),
  act('hose', { path: Path }),
  act('storm', { winds: Winds }),
  act('unroofing', {
    rings: z.array(z.array(Position).min(4)).min(1).max(40),
    whole: z.number().int().min(0).max(40),
    seconds,
    winds: Winds,
  }),
  act('flood', {
    along: Path,
    reach: meters,
    seconds,
    risen: share.optional(),
    refuges: z.array(Position).max(12).optional(),
    rescues: z
      .array(z.strictObject({ roof: Position, boat: Position, from: seconds }))
      .max(4)
      .optional(),
    rain: share.optional(),
    houses: z.array(z.array(Position).min(4)).max(60).optional(),
  }),
  act('trees', {
    spots: z.array(Position).min(1).max(60),
    of: z.enum(['palms', 'broad', 'flowering']),
    winds: Winds.optional(),
    falls: z.strictObject({ count: many(60), from: seconds, every: seconds }).optional(),
  }),
  act('bunting', { strings: z.array(Path).min(1).max(24) }),
  act('building', {
    ring: z.array(Position).min(4),
    look: z.enum(['bamboo', 'stone', 'brick', 'modern']),
    does: z.enum(['rises', 'falls', 'stands', 'ruined']),
    seconds: seconds.optional(),
    who: z.enum(SCENE_PEOPLE).optional(),
    yard: Position.optional(),
    stair: Position.optional(),
    cross: z.boolean().optional(),
    clears: z.array(Position).min(4).optional(),
  }),
  act('quake', {
    at: Position,
    strength: share,
    seconds,
    every: seconds.optional(),
    ring: z.array(Position).min(4).optional(),
  }),
  act('bridge', {
    line: Path,
    width: meters,
    people: many(200),
    holds: seconds,
    flows: z.number().min(0).max(360).optional(),
  }),
  act('footbridge', {
    line: Path,
    width: meters,
    gaps: many(6).optional(),
    mends: seconds.optional(),
  }),
  act('planes', {
    path: Path,
    count: many(9),
    look: z.enum(['bomber', 'fighter']).optional(),
    speed: speed.optional(),
    bombs: z.array(Position).max(24).optional(),
    radius: meters.optional(),
  }),
  act('wagons', {
    path: Path,
    count: many(20),
    ahead: meters,
    holds: seconds,
    every: z.number().positive().max(60),
  }),
  act('shots', {
    shooters: z.array(Position).min(1).max(40),
    targets: z.array(Position).min(1).max(40),
    back: z.boolean().optional(),
    rate: z.number().positive().max(20).optional(),
    who: z.enum(SCENE_PEOPLE).optional(),
    foes: z.enum(SCENE_PEOPLE).optional(),
    ends: z.number().positive().max(120).optional(),
  }),
  act('walk', {
    path: Path,
    who: z.enum(SCENE_PEOPLE),
    count: many(400),
    abreast: many(12).optional(),
    speed: speed.optional(),
    start: meters.optional(),
    stops: z.boolean().optional(),
    faces: Position.optional(),
    carries: z
      .enum([
        'image',
        'icon',
        'litter',
        'cross',
        'flag',
        'flags',
        'load',
        'bucket',
        'torch',
        'coffin',
        'basket',
        'books',
        'flowers',
        'umbrella',
        'candle',
        'desk',
      ]) // prettier-ignore
      .optional(),
  }),
  act('guards', {
    path: Path,
    who: z.enum(SCENE_PEOPLE),
    pikes: many(40),
    archers: many(20).optional(),
    escorts: z.array(z.enum(SCENE_PEOPLE)).min(1).max(4).optional(),
    watches: z.boolean().optional(),
    speed: speed.optional(),
    start: meters.optional(),
    stops: z.boolean().optional(),
  }),
  act('band', {
    path: Path,
    count: many(30),
    speed: speed.optional(),
    start: meters.optional(),
    stops: z.boolean().optional(),
  }),
  act('parade', {
    path: Path,
    groups: z.array(z.enum(SCENE_MARCHERS)).min(1).max(12),
    speed: speed.optional(),
    start: meters.optional(),
  }),
  act('crowd', {
    ...around,
    who: z.enum(SCENE_PEOPLE),
    count: many(3000),
    ring: z.array(Position).min(3).max(60).optional(),
    holds: seconds.optional(),
    lane: z.strictObject({ path: Path, width: meters }).optional(),
    does: z
      .enum([
        'stands',
        'cheers',
        'kneels',
        'rows',
        'flees',
        'waves',
        'claps',
        'points',
        'plays',
        'works',
      ]) // prettier-ignore
      .optional(),
    faces: Position.optional(),
    gathers: seconds.optional(),
    returns: seconds.optional(),
    torches: many(60).optional(),
  }),
  act('animals', {
    at: Position.optional(),
    radius: meters.optional(),
    of: z.enum(SCENE_ANIMALS),
    count: many(60),
    path: Path.optional(),
    speed: speed.optional(),
    start: meters.optional(),
    stops: z.boolean().optional(),
    herder: z.enum(SCENE_PEOPLE).optional(),
    rider: z.enum(SCENE_PEOPLE).optional(),
    does: z.enum(['rests', 'wallows', 'flees', 'swims']).optional(),
    holds: seconds.optional(),
  }).refine(({ at, radius, path }) => (path ? !at && !radius : at && radius), {
    message: 'animals need either a path, or a place and a radius',
  }),
  act('props', {
    of: z.enum(SCENE_THINGS),
    spots: z.array(Position).min(1).max(60),
    lies: degrees.optional(),
    wide: meters.optional(),
  }),
  act('smoke', {
    spots: z.array(Position).min(1).max(24),
    tall: meters.optional(),
    toward: degrees.optional(),
  }),
  act('strollers', {
    path: Path,
    who: z.array(z.enum(SCENE_PEOPLE)).min(1).max(12),
    count: many(40),
    speed: speed.optional(),
  }),
  act('everyday', {
    at: Position,
    who: z.enum(SCENE_PEOPLE),
    does: z.enum(['fishes', 'pounds', 'washes', 'sweeps', 'flies']),
    faces: Position.optional(),
  }),
  act('stalls', {
    spots: z.array(Position).min(1).max(40),
    who: z.enum(SCENE_PEOPLE).optional(),
    lanterns: z.boolean().optional(),
    sells: z.array(z.enum(SCENE_WARES)).min(1).optional(),
  }),
  act('shops', {
    spots: z.array(Position).min(1).max(40),
    look: z.enum(['bamboo', 'stone']),
    seconds: seconds.optional(),
    sells: z.array(z.enum(SCENE_WARES)).min(1),
  }),
  act('doves', { ...around, count: many(60), every: seconds.optional() }),
  act('boats', {
    path: Path,
    craft: z.enum(SCENE_BOATS),
    count: many(40),
    gap: meters.optional(),
    speed: speed.optional(),
    ahead: meters.optional(),
    stops: z.boolean().optional(),
  }),
  act('tow', {
    path: Path,
    boats: many(60),
    speed: speed.optional(),
    start: meters.optional(),
  }),
  act('candlelight', {
    river: Path,
    width: meters,
    floats: many(120),
    seconds,
  }),
  act('games', { line: Path, width: meters, band: meters, teams: many(17), seconds }),
  act('gunboat', { path: Path, speed: speed.optional() }),
  act('rockets', { ...around, every: z.number().positive().max(60) }),
  act('train', {
    path: Path,
    look: z.enum(['steam', 'diesel']),
    cars: many(12),
    speed: speed.optional(),
    ahead: meters.optional(),
    waits: seconds.optional(),
    stops: z.boolean().optional(),
  }),
  act('drive', {
    path: Path,
    craft: z.enum([...SCENE_VEHICLES, ...SCENE_RIDES, ...SCENE_COACHES]),
    count: many(40),
    gap: meters.optional(),
    speed: speed.optional(),
    ahead: meters.optional(),
    stops: z.boolean().optional(),
  }),
  act('dig', { line: Path, width: meters, seconds, fills: Path.optional() }),
  act('shower', {
    ...around,
    of: z.enum(['confetti', 'petals', 'papers', 'ash']),
    toward: z.number().min(0).max(360).optional(),
  }),
  act('lights', {
    ...around,
    of: z.enum(['windows', 'candles', 'lanterns', 'lamps']),
    count: many(300),
    seconds,
    ring: z.boolean().optional(),
    out: z.boolean().optional(),
    cut: z.strictObject({ at: seconds, seconds, toward: degrees }).optional(),
  }),
]);

/** So many acts at most, each of which ends after it begins, and is over before it comes again. */
const acts = (most: number) =>
  z
    .array(Act)
    .min(1)
    .max(most)
    .superRefine((all, ctx) =>
      all.forEach(({ from = 0, to = Infinity, again = Infinity }, i) => {
        const refuse = (path: string, message: string) =>
          ctx.addIssue({ code: 'custom', path: [i, path], message });
        if (to <= from) refuse('to', 'to must be after from');
        if (again < Infinity && (to === Infinity || again <= to - from))
          refuse('again', 'again must be longer than the act lasts, which has to say to');
      }),
    );

const Scene = z.strictObject({
  night: share.optional(),
  quiet: z.boolean().optional(),
  names: z.boolean().optional(),
  still: seconds,
  acts: acts(24),
});

/** A whole town's, most of which is off the screen or too small to draw at any one time. */
const Life = z.strictObject({ still: seconds, acts: acts(80) });

/** A city pack's `history/scenes.json`: by the id of the moment each one is for. */
export const HistoryScenes = z.strictObject({
  scenes: z.record(z.string().regex(/^moment\/[a-z0-9-]+$/, 'expected moment/<slug>'), Scene),
  /** By the year of the stop. */
  life: z.record(z.string().regex(/^\d{4}$/, 'expected a year'), Life).optional(),
});
export type HistoryScenes = z.infer<typeof HistoryScenes>;

/** Zod lets an optional key be there and undefined; JSON has no such thing. */
type Loose<T> = T extends object ? { [K in keyof T]: Loose<T[K]> | undefined } : T;
/** A checked scene as the browser reads it: this no longer compiles once the two types differ. */
export const runtimeScene = (scene: z.infer<typeof Scene>) =>
  scene satisfies Loose<HistoryScene> as HistoryScene;
/** The same of a year's everyday life. */
export const runtimeLife = (life: z.infer<typeof Life>) =>
  life satisfies Loose<HistoryLife> as HistoryLife;
