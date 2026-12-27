import type { Metadata } from 'next';
import { runtimeHistory } from '@atlas/content';
import {
  runtimeDialogueCatalog,
  runtimeCityLife,
  runtimeClimate,
  runtimeWays,
  runtimePromenades,
  facadeHeights,
  runtimeBillboards,
  runtimeScreens,
} from '@atlas/shared';
import { notFound } from 'next/navigation';
import { CityAtlas } from '@/components/CityAtlas';
import { loadCity, loadRegistry } from '@/lib/cities';
import { groundBoxes } from '@/lib/ground-boxes';
import { tilesVersion } from '@/lib/tiles-version';
import { apartFromCredits, readCityMeta, withCredits } from '@/lib/city-meta';
import { cityOverlays } from '@/lib/overlays';
import { encodeInlineRuntime } from '@/lib/inline-runtime-server';
import { assertPublishedTourGroups } from '@/lib/published-tour-groups';

/** Only registered cities have pages (static export: one page per city pack). */
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await loadRegistry()).map(({ city }) => ({ city: city.slug }));
}

type Props = { params: Promise<{ city: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const pack = await loadCity((await params).city);
  return { title: pack ? `${pack.city.name.en} · ASCII Atlas` : 'ASCII Atlas' };
}

export default async function CityPage({ params }: Props) {
  const pack = await loadCity((await params).city);
  if (!pack) notFound();
  const { city, content } = pack;
  if (content.tours.length) await assertPublishedTourGroups(city);
  const { metaState, credits } = apartFromCredits(
    withCredits(
      await readCityMeta(city.slug),
      city.roof_colors?.credit,
      city.seen_houses?.credit,
      ...(city.greens ? [city.canopy?.credit, city.greens.credit] : []),
      ...content.grounds.map(({ credit }) => credit),
    ),
  );
  return (
    <main>
      <CityAtlas
        metaState={metaState}
        slug={city.slug}
        tilesVersion={await tilesVersion(pack)}
        name={city.name.en}
        subdivisionLabel={city.subdivision.label.en}
        traffic={city.traffic}
        timezone={city.timezone}
        runtimeGzip={encodeInlineRuntime({
          cityLife: city.life ? runtimeCityLife(city.life) : undefined,
          dialogue: runtimeDialogueCatalog(pack.dialogue),
          dishes: content.dishes,
          names: city.names,
          buildingHeights: city.facades && facadeHeights(city.facades),
          screens: city.screens && runtimeScreens(city.screens),
          billboards: city.billboards && runtimeBillboards(city.billboards),
          climate: city.climate && runtimeClimate(city.climate),
          credits,
        })}
        utilitiesDerived={city.streets?.utilities?.derive === true}
        unpaved={city.streets?.unpaved && runtimeWays(city.streets.unpaved)}
        concrete={city.streets?.concrete && runtimeWays(city.streets.concrete)}
        promenades={city.streets?.promenades && runtimePromenades(city.streets.promenades)}
        quarters={!!city.quarters}
        greens={!!city.greens}
        overlays={(await cityOverlays(city.slug))?.filter(
          // Its credit goes by the pack, and so must the houses.
          ({ name }) => name !== 'houses' || city.seen_houses,
        )}
        roofs={!!city.roof_colors}
        grounds={groundBoxes(content.grounds)}
        gatherings={!!city.gatherings}
        humpsDerived={city.streets?.humps?.derive === true}
        sidewalksDerived={city.streets?.sidewalks?.derive !== false}
        hasTours={content.tours.length > 0}
        hasHistory={runtimeHistory(pack) !== undefined}
        tourGroups={city.tour_groups?.map((group) => ({ id: group.id, label: group.label.en }))}
      />
    </main>
  );
}
