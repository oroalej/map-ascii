import { z } from 'zod';
import { dialogueDelivery, SCENE_PROFILES } from './dialogue-options';
import { EMOJI_MOODS } from './emoji';
import { MOUNTAIN_RAIN, type CloudsHere } from './mountain';
import { LanguageCode, localizedText, Source } from './schemas';
import { TRAITS } from './traits';

/** `cheer`: a one-line call from people at a running event or season (`conditions.occasions`, `festive`)
 * or at a moment of the street works (`conditions.works`). */
export const DialogueKind = z.enum(['greet', 'talk', 'ball', 'look', 'cheer']);
export const DialogueOccasion = z.enum(['procession', 'parade', 'fluvial', 'mass']);
export type DialogueOccasion = z.infer<typeof DialogueOccasion>;
/**
 * What people call out about in a season, where the events have their `occasions`; `salute` is what an
 * officer of a parade calls to their own.
 */
export const FestiveTopic = z.enum([
  'carols',
  'pastoras',
  'dawn-mass',
  'noche-buena',
  'christmas',
  'new-year',
  'midnight',
  'undas',
  'fiesta',
  'carnival',
  'salute',
  // Whoever sets a candle on the river, and those who paddle in its procession.
  'river-candle',
  'paddlers',
  // A school's flag ceremony: lining up, while the flag goes up, the pledge, and off to the rooms.
  'flag-lineup',
  'flag-raising',
  'flag-pledge',
  'flag-dismissed',
  // A meet at a sports complex: those who watch, the start and the finish of a race.
  'meet',
  'meet-start',
  'meet-finish',
  // At an oval on other days: whoever jogs, a class, a game of football and a goal in it.
  'track-jog',
  'track-class',
  'track-game',
  'track-goal',
  // Climbers on a mountain: at their camp, woken in their tent, on the trail in the dark and by day, at the top.
  'climb-camp',
  'climb-asleep',
  'climb-dark',
  'climb-trail',
  'climb-top',
  // Whatever the event, in the rain and in a storm.
  'rain',
  'gale',
]);
export type FestiveTopic = z.infer<typeof FestiveTopic>;
/** The moments of the street works that somebody says something at. `truck-here`: whoever hurries out
 * with a bag; `bag-taken`: the collector who takes one; `flag-stop` and `flag-go`: the flagger as the
 * sign turns; `nearly-done`: a road crew at its last work; `pouring`: whoever pours concrete;
 * `wet-cement`: a crew while it is still wet; `checkpoint`: an officer who has a look at a driver;
 * `train-coming` and `train-passing`: the people who came out to wave at a train. Where two cars have
 * bumped (`life.accidents`), `bumped` and `sorry`: their drivers; `unhurt`: whoever of them tells the
 * police; `call-police` and `police-here`: those who look on; `queued` and `detour`: whoever waits in line behind
 * it; `towing`: the driver of the tow truck; `road-open`: the police once it is all cleared. */
const WORKS = [
  'truck-here',
  'bag-taken',
  'flag-stop',
  'flag-go',
  'nearly-done',
  'pouring',
  'wet-cement',
  'checkpoint',
  'train-coming',
  'train-passing',
] as const;
const ACCIDENT = [
  'bumped',
  'sorry',
  'unhurt',
  'call-police',
  'police-here',
  'queued',
  'detour',
  'towing',
  'road-open',
] as const;
/** What somebody of a crowd (`life.crowds`) says: `got-off` the train, `after-mass`, `under-cover` until
 * the rain is over, for the `next-ride` in line, and at a market when somebody `haggles` or has
 * `bought` something. On a street that comes alive at night (`life.nightlife`), somebody `at-table` outside
 * and whoever cooks `at-grill`; and whoever has stopped on a promenade to look out over the water, `at-river`, or `at-river-lit` once
 * the lamps lie in it. */
const CROWD = [
  ...[
    'got-off',
    'after-mass',
    'under-cover',
    'next-ride',
    'haggles',
    'bought',
    'at-table',
    'at-grill',
    'at-river',
    'at-river-lit',
  ],
] as const;
/** At the landfill: whoever waves a truck back to its place (`backing-up`), and its driver once it is empty. */
const LANDFILL = ['backing-up', 'emptied'] as const;
/** In the yard of road machines: who has filled a truck, and a driver who brings a crew gravel. */
const DEPOT = ['loaded', 'gravel-here'] as const;
/** On ground where somebody builds: what the driver of a dump truck thinks of the way in dry weather and in rain. */
const HAULING = ['dusty', 'muddy'] as const;
export const DialogueWork = z.enum([
  ...WORKS,
  ...ACCIDENT,
  ...CROWD,
  ...LANDFILL,
  ...DEPOT,
  ...HAULING,
]);
export type DialogueWork = z.infer<typeof DialogueWork>;
/** Those of them that have to do with an accident, and all others. */
export type AccidentMoment = (typeof ACCIDENT)[number];
export type WorksMoment = (typeof WORKS)[number];
export type CrowdMoment = (typeof CROWD)[number];
export const DialogueDelivery = z.enum(['exchange', 'utterance']);
export type DialogueDelivery = z.infer<typeof DialogueDelivery>;
export const DialogueProfile = z.enum([
  'greeting',
  'reunion',
  'farewell',
  'directions',
  'courtesy',
  'weather',
  'fire',
  'food',
  'school',
  'daily-plans',
  'vendor-order',
  'vendor-thanks',
  'transit',
  'transit-call',
  'procession-cheer',
  'companion',
  'play',
  'place-reaction',
  'peddler-call',
  'heave',
  'rescue',
  'power',
  'junction',
  'flood',
  'drain',
  'drained',
  'waves',
  'torrent',
  'parking-full',
  'parking-guide',
  'parking-in',
  'parking-out',
  'parking-bags',
  'noticed',
  'chat',
  'times',
  'character',
]);
export type DialogueProfile = z.infer<typeof DialogueProfile>;
/** What somebody is at who says a line of a scene that has several (`conditions.act`). */
export const DialogueAct = z.enum(['push', 'pull', 'call', 'water', 'thanks', 'stop', 'go']);
export type DialogueAct = z.infer<typeof DialogueAct>;
/** The scenes whose lines are said by one alone, only when the scene asks for them, and at what. */
const SOLO_SCENES: Partial<Record<DialogueProfile, readonly DialogueAct[]>> = {
  heave: ['push', 'pull'],
  rescue: ['call', 'thanks'],
  fire: ['call', 'water'],
  power: [],
  junction: ['stop', 'go'],
  flood: [],
  drain: [],
  drained: [],
  waves: [],
  torrent: [],
};
export const DialogueAnchor = z.enum([
  'monument',
  'fountain',
  'plaza',
  'stall',
  'stop',
  'seat',
  'market',
  'worship',
  'school',
  'river',
]);
export type DialogueAnchor = z.infer<typeof DialogueAnchor>;
export const DialogueClouds = z.enum([
  'gathering',
  'covered',
  'thinning',
  'few',
  'inside',
  'flowing',
  'shaded',
  'pouring',
]) satisfies z.ZodType<CloudsHere>;
const minute = z.int().min(0).max(1439);
export const DialogueConditions = z
  .object({
    anchor: DialogueAnchor.optional(),
    weather: z
      .enum([
        'daylight',
        'calm',
        'breeze',
        'gust',
        // Too little to shelter from, and rain while the sun is out: said on the way.
        'drizzle',
        'sun-and-rain',
        'rain',
        'heavy-rain',
        // Driven sideways, in under the roof.
        'wind-and-rain',
        'easing',
        'evening-calm',
        'heat',
        'clearing',
        // It is over, and the streets are still wet.
        'after-rain',
        'sunrise',
        'sunset',
      ])
      .optional(),
    audience: z.enum(['adults', 'adult-child']).optional(),
    event: z.enum(['arrival', 'catch', 'pass', 'hover', 'leaving']).optional(),
    goods: z
      .array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length, 'duplicate goods')
      .optional(),
    /** The events a cheer belongs to (event kinds: river, street, parade or Mass). */
    occasions: z.array(DialogueOccasion).min(1).optional(),
    /** Or what of a season it is about (festive.ts of the renderer). */
    festive: z.array(FestiveTopic).min(1).optional(),
    act: DialogueAct.optional(),
    /** From this minute of the day until that one, past midnight if need be. */
    hours: z.tuple([minute, minute]).optional(),
    /** 1 to 12; it also fits in one of the `seasons`, if both are given. */
    months: z.array(z.int().min(1).max(12)).min(1).optional(),
    /** By the pack's season ids: in their days, or while the visitor looks at one. */
    seasons: z.array(z.string().min(1)).min(1).optional(),
    /** 0 is Sunday. */
    weekdays: z.array(z.int().min(0).max(6)).min(1).optional(),
    /** Only where participant 0 is like that. */
    trait: z.enum(TRAITS).optional(),
    /** Only while no street is under water. */
    dry: z.literal(true).optional(),
    /** On the slopes of the pack's mountain, while its clouds are like that for whoever is there. */
    clouds: z.array(DialogueClouds).min(1).optional(),
    /** Anywhere in the city, while rain on that mountain has come to one of these. */
    mountainRain: z.array(z.enum(MOUNTAIN_RAIN)).min(1).optional(),
    /** The moment of the street works or of a crowd a cheer belongs to. */
    works: DialogueWork.optional(),
  })
  .strict();
export type DialogueConditions = z.infer<typeof DialogueConditions>;
/** The most turns a conversation takes. */
export const MAX_TURNS = 6;
const metadata = {
  /** Speaking turns are independent of how many people participate physically. */
  delivery: DialogueDelivery.optional(),
  profile: DialogueProfile.optional(),
  conditions: DialogueConditions.optional(),
  /** Ordered participant slots: caller/customer is 0; respondent/vendor is 1. */
  speakers: z.array(z.number().int().min(0).max(2)).min(1).max(MAX_TURNS).optional(),
  /** How they feel about it when it is over, for all to see. */
  ends: z.enum(EMOJI_MOODS).optional(),
};
export const GreetingPeriod = z.enum(['morning', 'afternoon', 'evening']);
export const GreetingPeriods = z
  .object({
    morningStart: z.number().int().min(0).max(1439),
    afternoonStart: z.number().int().min(0).max(1439),
    eveningStart: z.number().int().min(0).max(1439),
  })
  .strict()
  .refine((p) => p.morningStart < p.afternoonStart && p.afternoonStart < p.eveningStart, {
    message: 'greeting period starts must be ordered',
  });
export type GreetingPeriods = z.infer<typeof GreetingPeriods>;
const language = z.object({ code: LanguageCode, label: z.string().min(1).max(32) }).strict();

function peddlerMetadata(
  entry: {
    profile?: DialogueProfile;
    kind: string;
    delivery?: DialogueDelivery;
    conditions?: DialogueConditions;
    speakers?: number[];
  },
  count: number,
) {
  const peddler = entry.profile === 'peddler-call';
  if (!peddler)
    return (
      !entry.conditions?.goods && !['hover', 'leaving'].includes(entry.conditions?.event ?? '')
    );
  return (
    entry.kind === 'talk' &&
    entry.delivery === 'utterance' &&
    count === 1 &&
    entry.speakers?.length === 1 &&
    entry.speakers[0] === 0 &&
    !entry.conditions?.clouds &&
    !entry.conditions?.mountainRain &&
    (!entry.conditions?.event || ['hover', 'leaving'].includes(entry.conditions.event)) &&
    (!entry.conditions?.weather || ['heat', 'rain', 'clearing'].includes(entry.conditions.weather))
  );
}

/** The conditions that say when. */
const TIMES = ['hours', 'months', 'seasons', 'weekdays'] as const;

/** The most conversations a pack can have. The page gets them without their words (`Voices`). */
export const MAX_EXCHANGES = 800;

/** Curated simulated speech. Missing catalogs are supported; incomplete translations are not. */
export function dialogueCatalog(languages?: readonly string[]) {
  const spoken = localizedText(languages).refine(
    (text) => Object.values(text).every((line) => line.length <= 96 && !/[\r\n]/.test(line)),
    'speech lines must be at most 96 characters on one line',
  );
  return z
    .object({
      native: language,
      periods: GreetingPeriods.optional(),
      translations: z.array(language).max(6),
      exchanges: z
        .array(
          z
            .object({
              id: z.string().regex(/^[a-z0-9-]+$/),
              kind: DialogueKind,
              ...metadata,
              period: GreetingPeriod.optional(),
              lines: z.array(spoken).min(1).max(MAX_TURNS),
              /** Other wordings of each turn. Any of them must fit any of the other turns'. */
              also: z.array(z.array(spoken).max(6)).optional(),
              sources: z.array(Source).min(1),
            })
            .strict(),
        )
        .min(1)
        .max(MAX_EXCHANGES),
    })
    .strict()
    .superRefine((catalog, ctx) => {
      const codes = [catalog.native.code, ...catalog.translations.map((entry) => entry.code)];
      if (new Set(codes).size !== codes.length)
        ctx.addIssue({ code: 'custom', path: ['translations'], message: 'duplicate language' });
      for (const code of codes)
        if (languages && code !== 'en' && !languages.includes(code))
          ctx.addIssue({
            code: 'custom',
            path: ['native'],
            message: `undeclared language "${code}"`,
          });
      const ids = new Set<string>();
      catalog.exchanges.forEach((exchange, i) => {
        if (ids.has(exchange.id))
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'id'],
            message: 'duplicate exchange id',
          });
        ids.add(exchange.id);
        const count = exchange.lines.length;
        if (!peddlerMetadata(exchange, count))
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i],
            message: 'invalid peddler metadata',
          });
        const delivery = dialogueDelivery(exchange);
        const slots =
          exchange.kind === 'look' || exchange.kind === 'cheer'
            ? 1
            : exchange.kind === 'talk' &&
                !(exchange.profile && SCENE_PROFILES.includes(exchange.profile))
              ? 3
              : 2;
        if (exchange.profile && (!exchange.speakers || exchange.speakers.length !== count))
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'speakers'],
            message: 'profiled exchanges require one speaker per turn',
          });
        if (
          exchange.speakers &&
          (exchange.speakers.length !== count ||
            exchange.speakers.some((speaker) => speaker >= slots) ||
            (count > 1 && new Set(exchange.speakers).size < 2))
        )
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'speakers'],
            message: 'invalid participant roles',
          });
        const profile = exchange.profile;
        const acts = profile && SOLO_SCENES[profile],
          act = exchange.conditions?.act;
        if (
          (acts && delivery !== 'utterance') ||
          (acts?.length ? !act || !acts.includes(act) : act)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'conditions'],
            message: 'unsupported act',
          });
        if (
          profile &&
          ((profile === 'greeting' && exchange.kind !== 'greet') ||
            (profile === 'play' && exchange.kind !== 'ball') ||
            (profile === 'place-reaction' && !['look', 'talk'].includes(exchange.kind)) ||
            (!['greeting', 'play', 'place-reaction'].includes(profile) && exchange.kind !== 'talk'))
        )
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'kind'],
            message: 'profile and mechanism disagree',
          });
        if (
          (profile === 'directions' && !exchange.conditions?.anchor) ||
          (profile === 'weather' &&
            !exchange.conditions?.weather &&
            !exchange.conditions?.clouds &&
            !exchange.conditions?.mountainRain) ||
          (profile === 'character' && !exchange.conditions?.trait) ||
          (profile === 'times' && !TIMES.some((when) => exchange.conditions?.[when])) ||
          (exchange.conditions?.event === 'arrival' && profile !== 'transit') ||
          ((exchange.conditions?.event === 'catch' || exchange.conditions?.event === 'pass') &&
            profile !== 'play') ||
          (exchange.conditions?.audience === 'adult-child' && profile !== 'companion') ||
          (profile === 'vendor-order' && delivery !== 'exchange') ||
          (profile === 'directions' && delivery !== 'exchange') ||
          (profile?.startsWith('vendor-') && delivery === 'exchange' && count !== 2)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'conditions'],
            message: 'unsupported scene conditions',
          });
        if (
          (delivery === 'utterance' && count !== 1) ||
          (delivery === 'exchange' && count < 2) ||
          (count > 3 && profile !== 'chat') ||
          (exchange.ends && count < 2) ||
          ((exchange.kind === 'greet' || exchange.kind === 'ball') &&
            delivery === 'exchange' &&
            count !== 2) ||
          ((exchange.kind === 'look' || exchange.kind === 'cheer') && delivery !== 'utterance')
        )
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'lines'],
            message: 'invalid speaking turn count',
          });
        const { occasions, festive, works, ...others } = exchange.conditions ?? {};
        const moments = Number(!!(occasions || festive)) + Number(works !== undefined);
        if (
          moments !== Number(exchange.kind === 'cheer') ||
          (exchange.kind === 'cheer' &&
            (exchange.profile !== undefined || Object.keys(others).length > 0))
        )
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'conditions'],
            message:
              'cheers take either occasions and festive topics or works and nothing else, and only cheers do',
          });
        if ((exchange.kind === 'greet') !== (exchange.period !== undefined))
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'period'],
            message: 'only greetings require a period',
          });
        if (exchange.also && exchange.also.length !== count)
          ctx.addIssue({
            code: 'custom',
            path: ['exchanges', i, 'also'],
            message: 'other wordings need one list per turn',
          });
        const wordings = [
          ...exchange.lines.map((line, j) => ({ line, path: ['lines', j] })),
          ...(exchange.also ?? []).flatMap((turn, j) =>
            turn.map((line, k) => ({ line, path: ['also', j, k] })),
          ),
        ];
        for (const { line, path } of wordings)
          for (const code of codes)
            if (!line[code])
              ctx.addIssue({
                code: 'custom',
                path: ['exchanges', i, ...path, code],
                message: 'missing speech translation',
              });
      });
    });
}
export const DialogueCatalog = dialogueCatalog();
export type DialogueCatalog = z.infer<typeof DialogueCatalog>;

/** Text-free worker configuration; language switches never reach the simulation. */
export const DialogueChoice = z
  .object({
    id: z.string(),
    kind: DialogueKind,
    ...metadata,
    period: GreetingPeriod.optional(),
    turns: z.number().int().min(1).max(MAX_TURNS),
    /** How long a turn takes to say and to read, s (`speakingTime`). */
    seconds: z.number().positive().optional(),
  })
  .refine((entry) => peddlerMetadata(entry, entry.turns), 'invalid peddler metadata');
export type DialogueChoice = z.infer<typeof DialogueChoice>;

/**
 * What the page itself knows of the catalog. What can be said when comes in a file of its own, as
 * `DialogueScenes`, and the words later, in `Voices`; sources stay behind.
 */
export const RuntimeDialogueCatalog = z
  .object({
    native: language,
    periods: GreetingPeriods.optional(),
    translations: z.array(language).max(6),
  })
  .strict();
export type RuntimeDialogueCatalog = z.infer<typeof RuntimeDialogueCatalog>;
export const DialogueScenes = z.array(DialogueChoice).min(1).max(MAX_EXCHANGES);
