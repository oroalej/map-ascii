import { runtimeLife, runtimeScene } from '@atlas/shared/schemas';
import type { BuiltUpGround, CityHistory, HistoryMoment, HistorySource } from '@atlas/shared';
import type { CityPack } from './validate';

type History = NonNullable<CityPack['history']>;
type Timeline = History['timeline'];

const span = ({ start_year, end_year }: { start_year: number; end_year?: number | undefined }) => ({
  start_year,
  ...(end_year !== undefined && { end_year }),
});

/**
 * A city's year timeline as the browser reads it (`CityHistory`): English text, one mark for
 * anything whose place or date is an estimate, and sources, with their notes where a dialog
 * tells what each one says.
 */
export function runtimeHistory(pack: CityPack): CityHistory | undefined {
  if (!pack.history) return undefined;
  const { timeline, moments, scenes, builtUp, firstSeen } = pack.history;
  return {
    stops: timeline.stops.map(({ year, label, title, note, approximate, view, sources }) => ({
      year,
      ...(label && { label: label.en }),
      title: title.en,
      note: note.en,
      ...(approximate && { approximate }),
      ...(view && { view }),
      ...(scenes?.life?.[year] && { life: runtimeLife(scenes.life[year]) }),
      sources: sources.map(({ title, url }) => ({ title, ...(url && { url }) })),
    })),
    moments: (moments?.moments ?? []).map((moment) => ({
      ...momentOf(moment),
      ...(scenes?.scenes[moment.id] && { scene: runtimeScene(scenes.scenes[moment.id]!) }),
    })),
    mapFrom: timeline.map_from,
    keep: timeline.keep,
    ...(timeline.countryside && { countryside: true }),
    ...(timeline.subdivisions_from && { subdivisionsFrom: timeline.subdivisions_from }),
    features: timeline.features.map(featureOf),
    settlements: timeline.settlements.map((settlement) => ({
      id: settlement.id,
      ...(settlement.name && { name: settlement.name.en }),
      ...span(settlement),
      houses: settlement.houses,
      ...(settlement.iron !== undefined && { iron: settlement.iron }),
      ring: settlement.geometry.coordinates[0]!,
    })),
    ...(builtUp && { builtUp: groundOf(builtUp) }),
    firstSeen: firstSeen?.first_seen ?? {},
  };
}

const groundOf = ({
  years,
  west,
  north,
  cell,
  rows,
}: NonNullable<History['builtUp']>): BuiltUpGround => ({ years, west, north, cell, rows });

type Moment = NonNullable<History['moments']>['moments'][number];

const sourcesOf = (sources: Moment['sources']): HistorySource[] =>
  sources.map(({ title, url, note }) => ({ title, ...(url && { url }), ...(note && { note }) }));

const momentOf = (moment: Moment): HistoryMoment => ({
  id: moment.id,
  stop: moment.stop,
  when: moment.date?.en ?? String(moment.year),
  ...(moment.certainty === 'circa' && { circa: true }),
  title: moment.title.en,
  text: moment.text.en,
  ...(moment.feature && { feature: moment.feature }),
  at: moment.at,
  zoom: moment.zoom,
  sources: sourcesOf(moment.sources),
});

const featureOf = (feature: Timeline['features'][number]): CityHistory['features'][number] => ({
  id: feature.id,
  class: feature.class,
  ...(feature.kind && { kind: feature.kind }),
  ...(feature.name && { name: feature.name.en }),
  ...span(feature),
  ...(feature.height && { height: feature.height }),
  ...(feature.width && { width: feature.width }),
  ...((feature.placement === 'approximate' || feature.certainty !== 'exact') && {
    approximate: true,
  }),
  ...(feature.replaces && { replaces: feature.replaces }),
  ...(feature.name && {
    about: {
      ...(feature.certainty === 'circa' && { circa: true }),
      ...(feature.placement === 'approximate' && { placed: 'approximate' as const }),
      sources: sourcesOf(feature.sources),
    },
  }),
  geometry: feature.geometry,
});
