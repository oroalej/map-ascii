'use client';

import type { BBox, Promenades, TrafficMix } from '@atlas/shared';
import { SIGN_ZOOM } from '@atlas/shared';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useUiStore } from '@/state/ui';
import { hasFacts } from '@/lib/landmark';
import { decodeInlineRuntime } from '@/lib/inline-runtime';
import dynamic from 'next/dynamic';
import type { MetaState } from '@/lib/city-meta';
import { useLandmarks } from '@/state/useLandmarks';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { useAtlasEvents } from '@/state/useAtlasEvents';
import { isPastId } from '@/lib/timeline';
import { usePastShown } from '@/state/timeline';
import { useTimeline } from '@/state/useTimeline';
import { useTourPlayer } from '@/state/useTourPlayer';
import { useUrlSync } from '@/state/useUrlSync';
import styles from './AtlasCanvas.module.css';
import { Attribution } from './Attribution';

import { Hud } from './Hud';
import { PlacesInView } from './PlacesInView';
import { MapMenu } from './MapMenu';

import { useTourStore } from '@/state/tour';
import { isDebugRequested } from '@/lib/debug';
import type { CityOverlay } from '@/lib/overlays';
import { afterFirstTileFrame } from '@/lib/startup';
import { useLifeShown } from './useProcessionPlayback';
import type { TourGroup } from './TourList';

// WebGL starts on the client; load its engine separately from the HUD and page content.
const loadCanvas = () => import('./AtlasCanvas');
// Start the renderer download in parallel with hydration when this module runs in the browser.
if (typeof window !== 'undefined') void loadCanvas();
const AtlasCanvas = dynamic(() => loadCanvas().then((m) => m.AtlasCanvas), {
  ssr: false,
});

const TourPlayer = dynamic(() => import('./InteractionDetails').then((m) => m.TourPlayer), {
  ssr: false,
});
const LandmarkFacts = dynamic(() => import('./InteractionDetails').then((m) => m.LandmarkFacts), {
  ssr: false,
});
const DishFacts = dynamic(() => import('./InteractionDetails').then((m) => m.DishFacts), {
  ssr: false,
});
const Timeline = dynamic(() => import('./InteractionDetails').then((m) => m.Timeline), {
  ssr: false,
});
const DebugStats = dynamic(() => import('./InteractionDetails').then((m) => m.DebugStats), {
  ssr: false,
});
const CueBubbles = dynamic(() => import('./InteractionCues').then((m) => m.CueBubbles), {
  ssr: false,
});
const HoverTooltip = dynamic(() => import('./InteractionCues').then((m) => m.HoverTooltip), {
  ssr: false,
});
const FollowChip = dynamic(() => import('./InteractionCues').then((m) => m.FollowChip), {
  ssr: false,
});
const subscribeNoop = () => () => {};

/** Whether clouds on the pack's mountain or its fog are in view: one that is clicked has a bubble from afar too. */
function useMountainClouds(): boolean {
  const atlas = useAtlasInstance((s) => s.atlas);
  const [of, setOf] = useState<typeof atlas>(null);
  useEffect(
    () =>
      atlas?.on('inviewchange', ({ seen }) =>
        setOf(seen.includes('mountain-clouds') || seen.includes('valley-fog') ? atlas : null),
      ),
    [atlas],
  );
  return of !== null && of === atlas;
}

export type CityAtlasProps = {
  /** Without its credits, which `runtimeGzip` has. */
  metaState: MetaState;
  hasTours: boolean;
  /** Whether the pack has a history, so the year timeline has something to show. */
  hasHistory?: boolean;
  tourGroups?: readonly TourGroup[] | undefined;
  slug: string;
  tilesVersion?: string | undefined;
  name: string;
  /** The city's local word for a subdivision, e.g. "barangay". */
  subdivisionLabel: string;
  /** The simulated traffic's vehicle mix (the city pack's `traffic`). */
  traffic?: TrafficMix | undefined;
  /** The city's IANA time zone (the city pack's `timezone`). */
  timezone?: string | undefined;
  /** What of the pack and its credits is too long to stand in the page as it is (lib/inline-runtime.ts), as gzip in base64. */
  runtimeGzip: string;
  /** Whether the city's street layer supplements mapped sidewalks. */
  sidewalksDerived?: boolean;
  utilitiesDerived?: boolean;
  /** Which of its roads are dirt, and which are of concrete (`runtimeWays`). */
  unpaved?: string | undefined;
  concrete?: string | undefined;
  /** Its promenades, with their rows of lanterns (`runtimePromenades`). */
  promenades?: Promenades | undefined;
  /** Whether its neighborhoods differ (`<slug>.quarters.json`). */
  quarters?: boolean;
  /** Whether it has what grows where no map says (`<slug>.greens.pmtiles`). */
  greens?: boolean;
  /** The archives that add to its map, such as what lies past the city's line. */
  overlays?: readonly CityOverlay[] | undefined;
  /** Whether its roofs' colors have been measured (`<slug>.roofs.json`). */
  roofs?: boolean;
  /** Where it has a golf course or ponds that no map has (`<slug>.grounds.json`). */
  grounds?: readonly BBox[] | undefined;
  /** Whether it says where its schools gather (`<slug>.gatherings.json`). */
  gatherings?: boolean;
  humpsDerived?: boolean;
};

/** One city's atlas: the map and everything around it, with the view mirrored in the URL. */
export function CityAtlas({
  metaState: bareMeta,
  hasTours,
  hasHistory = false,
  tourGroups,
  slug,
  tilesVersion,
  name,
  subdivisionLabel,
  traffic,
  timezone,
  runtimeGzip,
  sidewalksDerived = true,
  utilitiesDerived = false,
  unpaved,
  concrete,
  promenades,
  quarters = false,
  greens = false,
  overlays,
  roofs = false,
  grounds,
  gatherings = false,
  humpsDerived = false,
}: CityAtlasProps) {
  const {
    cityLife,
    dialogue,
    dishes = [],
    names,
    buildingHeights,
    screens,
    billboards,
    climate,
    credits,
  } = useMemo(() => decodeInlineRuntime(runtimeGzip), [runtimeGzip]);
  const metaState = useMemo<MetaState>(
    () =>
      bareMeta.status === 'ready' && credits
        ? { status: 'ready', meta: { ...bareMeta.meta, attribution: [...credits] } }
        : bareMeta,
    [bareMeta, credits],
  );
  const { landmarks, request, loaded } = useLandmarks(slug);
  const startup = useUiStore((s) => s.startup);
  const status =
    startup?.city === slug
      ? startup.status
      : metaState.status === 'ready'
        ? 'drawing'
        : metaState.status;
  const selection = useUiStore((s) => s.selection);
  const hover = useUiStore((s) => s.hover !== null || s.lifeHover !== null);
  const following = useUiStore((s) => s.following !== null);
  const touring = useTourStore((s) => s.active !== null);
  const near = useAtlasStore((s) => (s.camera?.zoom ?? 0) >= SIGN_ZOOM);
  const clouds = useMountainClouds();
  const lifeShown = useLifeShown();
  const timeline = useAtlasStore((s) => s.timelineOpen);
  const past = usePastShown();
  const debug = useSyncExternalStore(subscribeNoop, isDebugRequested, () => false);
  const clickable = useMemo(
    () => new Set(landmarks.filter(hasFacts).map((l) => l.id)),
    [landmarks],
  );
  useEffect(() => {
    useUiStore.setState({ clickable });
    return () => {
      if (useUiStore.getState().clickable === clickable)
        useUiStore.setState({ clickable: new Set() });
    };
  }, [clickable]);
  useEffect(() => {
    useAtlasStore.getState().setCity(slug);
  }, [slug]);
  // Warm the lazy facts and tour-list chunk once the map draws, so a search, a click or the
  // Tours menu does not wait for it behind busy rendering frames.
  useEffect(() => afterFirstTileFrame(slug, () => void import('./InteractionDetails')), [slug]);
  useTourPlayer(slug, hasTours);
  // Before the URL is read, which may ask for a year.
  useTimeline(slug, hasHistory);
  useUrlSync();
  useAtlasEvents();

  return (
    <>
      {status !== 'ready' && (
        <p
          role={
            status === 'unsupported' || status === 'invalid' || status === 'error'
              ? 'alert'
              : 'status'
          }
          className={styles.notice}
        >
          {status === 'drawing' && `Drawing ${name}…`}
          {status === 'restoring' && 'The graphics context was lost. Restoring the map…'}
          {status === 'unsupported' &&
            'ASCII Atlas needs WebGL2, which this browser does not support.'}
          {status === 'error' && 'Unable to draw the map. Reload to try again.'}
          {status === 'missing' && (
            <>
              No map data for {name} yet. Run <code>pnpm data:build -- --city {slug}</code>.
            </>
          )}
          {status === 'invalid' && (
            <>
              The map data for {name} is invalid. Rebuild it with{' '}
              <code>pnpm data:build -- --city {slug}</code>.
            </>
          )}
        </p>
      )}
      <PlacesInView />
      <AtlasCanvas
        metaState={metaState}
        requestLandmarks={loaded ? undefined : request}
        slug={slug}
        tilesVersion={tilesVersion}
        name={name}
        subdivisionLabel={subdivisionLabel}
        traffic={traffic}
        climate={climate}
        names={names}
        buildingHeights={buildingHeights}
        screens={screens}
        billboards={billboards}
        timezone={timezone}
        cityLife={cityLife}
        dialogue={dialogue}
        utilitiesDerived={utilitiesDerived}
        unpaved={unpaved}
        concrete={concrete}
        promenades={promenades}
        quarters={quarters}
        greens={greens}
        overlays={overlays}
        roofs={roofs}
        grounds={grounds}
        gatherings={gatherings}
        humpsDerived={humpsDerived}
      />
      <MapMenu
        city={slug}
        subdivisionLabel={subdivisionLabel}
        hasTours={hasTours}
        tourGroups={tourGroups}
        dialogue={dialogue}
        seasons={cityLife?.seasons}
        climate={climate}
        streetWorks={cityLife?.works}
        timezone={timezone}
      />
      <Hud
        city={slug}
        subdivisionLabel={subdivisionLabel}
        climate={climate}
        sidewalksDerived={sidewalksDerived}
        roofColors={roofs}
        cityLife={cityLife}
      />
      {hover && <HoverTooltip />}
      {lifeShown && !past && (near || clouds) && <CueBubbles city={slug} catalog={dialogue} />}
      {selection &&
        (selection.id.startsWith('dish/') ? (
          <DishFacts dishes={dishes} />
        ) : isPastId(selection.id) ? null : (
          // The timeline has the dialogs of its own moments and places.
          <LandmarkFacts
            city={slug}
            subdivisionLabel={subdivisionLabel}
            landmarks={landmarks}
            dishes={dishes}
          />
        ))}
      {timeline && <Timeline />}
      {touring && <TourPlayer />}
      {following && <FollowChip />}
      <Attribution />
      {debug && <DebugStats />}
    </>
  );
}
