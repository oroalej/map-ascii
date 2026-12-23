import * as z from 'zod';
import {
  SCENE_BOATS,
  SCENE_PEOPLE,
  SCENE_VEHICLES,
  type HistoryScene,
  type SceneActKind,
} from './history-scene';

const Position = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const Path = z.array(Position).min(2);
const share = z.number().min(0).max(1);
const seconds = z.number().min(0).max(600);
const meters = z.number().positive().max(20_000);
const speed = z.number().positive().max(200);
const many = (most: number) => z.int().min(1).max(most);
const around = { at: Position, radius: meters };

const act = <K extends SceneActKind, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.strictObject({
    kind: z.literal(kind),
    from: seconds.optional(),
    to: seconds.optional(),
    ...shape,
  });

/** What each act is: `SceneActs`. The caps keep a scene within what a phone can draw. */
const Act = z.discriminatedUnion('kind', [
  act('fire', {
    ...around,
    ring: z.array(Position).min(4).optional(),
    spread: seconds.optional(),
    roofs: z.boolean().optional(),
    smoke: share.optional(),
    embers: z.boolean().optional(),
  }),
  act('hose', { path: Path }),
  act('storm', {
    strength: share,
    toward: z.number().min(0).max(360),
    eye: z.strictObject({ path: Path, radius: meters }).optional(),
  }),
  act('flood', {
    along: Path,
    reach: meters,
    seconds,
    refuges: z.array(Position).max(12).optional(),
  }),
  act('building', {
    ring: z.array(Position).min(4),
    look: z.enum(['bamboo', 'stone', 'modern']),
    does: z.enum(['rises', 'falls', 'stands']),
    seconds: seconds.optional(),
    who: z.enum(SCENE_PEOPLE).optional(),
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
  act('planes', {
    path: Path,
    count: many(9),
    speed: speed.optional(),
    bombs: z.array(Position).max(24).optional(),
    radius: meters.optional(),
  }),
  act('shots', {
    shooters: z.array(Position).min(1).max(40),
    targets: z.array(Position).min(1).max(40),
    back: z.boolean().optional(),
    rate: z.number().positive().max(20).optional(),
    who: z.enum(SCENE_PEOPLE).optional(),
    foes: z.enum(SCENE_PEOPLE).optional(),
  }),
  act('walk', {
    path: Path,
    who: z.enum(SCENE_PEOPLE),
    count: many(400),
    abreast: many(12).optional(),
    speed: speed.optional(),
    start: meters.optional(),
    stops: z.boolean().optional(),
    crowned: seconds.optional(),
    carries: z.enum(['image', 'cross', 'flag', 'load', 'bucket', 'torch', 'coffin']).optional(),
  }),
  act('crowd', {
    ...around,
    who: z.enum(SCENE_PEOPLE),
    count: many(3000),
    ring: z.array(Position).min(3).max(60).optional(),
    holds: seconds.optional(),
    lane: z.strictObject({ path: Path, width: meters }).optional(),
    does: z.enum(['stands', 'cheers', 'kneels', 'rows', 'flees', 'waves']).optional(),
    faces: Position.optional(),
  }),
  act('stalls', {
    spots: z.array(Position).min(1).max(40),
    who: z.enum(SCENE_PEOPLE).optional(),
    lanterns: z.boolean().optional(),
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
    craft: z.enum(SCENE_VEHICLES),
    count: many(40),
    gap: meters.optional(),
    speed: speed.optional(),
    ahead: meters.optional(),
    stops: z.boolean().optional(),
  }),
  act('dig', { line: Path, width: meters, seconds, fills: Path.optional() }),
  act('bells', { at: Position, every: seconds.optional() }),
  act('rays', { ...around, gate: z.boolean().optional() }),
  act('shower', {
    ...around,
    of: z.enum(['confetti', 'petals', 'caps', 'papers', 'ash', 'leaves']),
    toward: z.number().min(0).max(360).optional(),
  }),
  act('letters', {
    at: Position,
    text: z.string().regex(/^[A-Z0-9 .\n-]{1,24}$/),
    into: z
      .string()
      .regex(/^[A-Z0-9 .\n-]{1,24}$/)
      .optional(),
    holds: seconds.optional(),
    tall: meters,
    of: z.enum(['petals', 'light', 'ink']),
    trees: z.array(Position).max(12).optional(),
  }),
  act('scroll', { at: Position, lines: many(12), seal: z.boolean().optional() }),
  act('lights', {
    ...around,
    of: z.enum(['windows', 'candles', 'lanterns']),
    count: many(300),
    seconds,
    ring: z.boolean().optional(),
    out: z.boolean().optional(),
  }),
]);

const Scene = z
  .strictObject({
    night: share.optional(),
    quiet: z.boolean().optional(),
    names: z.boolean().optional(),
    still: seconds,
    acts: z.array(Act).min(1).max(24),
  })
  .superRefine(({ acts }, ctx) =>
    acts.forEach(({ from = 0, to }, i) => {
      if (to !== undefined && to <= from)
        ctx.addIssue({ code: 'custom', path: ['acts', i, 'to'], message: 'to must be after from' });
    }),
  );

/** A city pack's `history/scenes.json`: by the id of the moment each one is for. */
export const HistoryScenes = z.strictObject({
  scenes: z.record(z.string().regex(/^moment\/[a-z0-9-]+$/, 'expected moment/<slug>'), Scene),
});
export type HistoryScenes = z.infer<typeof HistoryScenes>;

/** Zod lets an optional key be there and undefined; JSON has no such thing. */
type Loose<T> = T extends object ? { [K in keyof T]: Loose<T[K]> | undefined } : T;
/** A checked scene as the browser reads it: this no longer compiles once the two types differ. */
export const runtimeScene = (scene: z.infer<typeof Scene>) =>
  scene satisfies Loose<HistoryScene> as HistoryScene;
