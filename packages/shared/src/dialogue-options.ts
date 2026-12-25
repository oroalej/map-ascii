/** Browser-safe dialogue metadata: validation schemas stay out of runtime bundles. */
import type {
  DialogueAnchor,
  DialogueCatalog,
  DialogueChoice,
  DialogueProfile,
  RuntimeDialogueCatalog,
  GreetingPeriods,
} from './dialogue';

export const SCENE_PROFILES: readonly DialogueProfile[] = [
  'vendor-order',
  'vendor-thanks',
  'transit',
  'transit-call',
  'fire',
  'procession-cheer',
  'companion',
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
];
export const LOOK_ANCHORS: readonly DialogueAnchor[] = [
  'monument',
  'fountain',
  'plaza',
  'market',
  'worship',
  'school',
  'river',
];
export const DIALOGUE_WEATHER = {
  rain: 0.5,
  heavyRain: 0.8,
  easing: 0.2,
  /** With less than this it has stopped. */
  over: 0.1,
  /** How wet the streets are for anyone to talk about it, 0-1. */
  wet: 0.4,
  breeze: 0.4,
  gust: 0.9,
  daylightStart: 360,
  daylightEnd: 1080,
} as const;

export const DEFAULT_GREETING_PERIODS: Readonly<GreetingPeriods> = {
  morningStart: 300,
  afternoonStart: 720,
  eveningStart: 1080,
};

/** A turn stays for as long as it takes to say it and to read it, within these bounds, s. */
export const SPEAKING = { starts: 1.5, letter: 0.05, least: 2.2, most: 4.2 } as const;
const speakingTime = ({ lines, also = [] }: DialogueCatalog['exchanges'][number], code: string) => {
  const letters = Math.max(...[...lines, ...also.flat()].map((line) => line[code]?.length ?? 0));
  const seconds = SPEAKING.starts + SPEAKING.letter * letters;
  return Math.round(Math.min(SPEAKING.most, Math.max(SPEAKING.least, seconds)) * 10) / 10;
};

export function runtimeDialogueCatalog(
  catalog: DialogueCatalog | undefined,
): RuntimeDialogueCatalog | undefined {
  if (!catalog) return undefined;
  const { native, periods, translations } = catalog;
  return { native, ...(periods && { periods }), translations };
}

/** What the simulation needs of each scene to choose it: no words, and no sources. */
export const dialogueChoices = (catalog: DialogueCatalog): DialogueChoice[] =>
  catalog.exchanges.map((exchange) => {
    const { id, kind, period, lines, profile, conditions, speakers, delivery, ends } = exchange;
    return {
      id,
      kind,
      ...(period && { period }),
      turns: lines.length,
      seconds: speakingTime(exchange, catalog.native.code),
      ...(profile && { profile }),
      ...(conditions && { conditions }),
      ...(speakers && { speakers }),
      ...(delivery && { delivery }),
      ...(ends && { ends }),
    };
  });

export const dialogueDelivery = (entry: Pick<DialogueChoice, 'kind' | 'delivery'>) =>
  entry.delivery ?? (entry.kind === 'look' || entry.kind === 'cheer' ? 'utterance' : 'exchange');

export function greetingPeriod(
  minutes: number,
  periods: Readonly<GreetingPeriods> = DEFAULT_GREETING_PERIODS,
): NonNullable<DialogueChoice['period']> {
  return minutes >= periods.morningStart && minutes < periods.afternoonStart
    ? 'morning'
    : minutes >= periods.afternoonStart && minutes < periods.eveningStart
      ? 'afternoon'
      : 'evening';
}
