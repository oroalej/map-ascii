import type { BuiltUpGround, CityHistory } from '@atlas/shared';
import type { CityPack } from './validate';

type History = NonNullable<CityPack['history']>;
type Timeline = History['timeline'];

const span = ({ start_year, end_year }: { start_year: number; end_year?: number | undefined }) => ({
  start_year,
  ...(end_year !== undefined && { end_year }),
});

/**
 * A city's year timeline as the browser reads it (`CityHistory`): English text, sources without
 * their notes, and one mark for anything whose place or date is an estimate.
 */
export function runtimeHistory(pack: CityPack): CityHistory | undefined {
  if (!pack.history) return undefined;
  const { timeline, builtUp, firstSeen } = pack.history;
  return {
    stops: timeline.stops.map(({ year, label, title, note, approximate, sources }) => ({
      year,
      ...(label && { label: label.en }),
      title: title.en,
      note: note.en,
      ...(approximate && { approximate }),
      sources: sources.map(({ title, url }) => ({ title, ...(url && { url }) })),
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
  geometry: feature.geometry,
});
