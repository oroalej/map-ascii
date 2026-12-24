/** One physical layout for simulated members, unsimulated blocks, and head/entry timing. */
import {
  PROCESSION_DEFAULTS,
  PROCESSION_GEOMETRY,
  processionFormationWidth,
  type StreetRoute,
} from '@atlas/shared';
import { ProcessionGlyph } from './procession-glyphs';
import { PROCESSION, motionProfile, profileAt } from './procession';
import { hashString } from './random';
import { laneOf } from './formation-lane';
import { reviewingStand } from './reviewing-stand';
type Member = {
  back: number;
  off: number;
  paint: number;
  glyph?: string;
  vehicle?: 'car' | 'truck' | 'motorcycle';
};
/** Something in a parade that is drawn as a whole (festive/parade.ts), by its front. */
export type FormationPart = { back: number; length: number; index: number };
/** A platoon of cadets; `contingent`: whose it is, by its index. */
export type FormationBlock = FormationPart & {
  count: number;
  columns: number;
  contingent: number;
  women: boolean;
};
/** A contingent's majorettes and band, by its index; `simulated`: its players are agents too. */
export type FormationBand = FormationPart & { simulated: boolean };
const cached = new WeakMap<StreetRoute, ReturnType<typeof build>>();
function build(route: StreetRoute) {
  const g = PROCESSION_GEOMETRY;
  const minimum = processionFormationWidth(
    route.kind,
    route.kind === 'parade' ? route.formation?.vehicles : [],
  );
  // As many go abreast as the street has room for but for its short narrow places, where they close
  // up shoulder to shoulder: nobody changes places on the way.
  const maxColumns = route.formation?.columns ?? PROCESSION_DEFAULTS[route.kind].columns;
  const { columns, across } = laneOf(route, minimum, maxColumns);
  const actors: Member[] = [],
    blocks: FormationBlock[] = [],
    contingents: FormationPart[] = [],
    bands: FormationBand[] = [],
    flags: FormationPart[] = [];
  const row = (
    count: number,
    back: number,
    paint: number,
    glyph?: string | ((index: number) => string),
    /** m from one rank to the next, and how many go abreast. */
    apart: number = g.rowPitch,
    abreast = columns,
  ) => {
    const pitch = (g.columnPitch * (columns - 1)) / Math.max(1, abreast - 1);
    for (let i = 0; i < count; i++) {
      const rank = Math.floor(i / abreast);
      actors.push({
        back: back + rank * apart,
        off: ((i % abreast) - (Math.min(abreast, count - rank * abreast) - 1) / 2) * pitch,
        paint,
        glyph: typeof glyph === 'function' ? glyph(i) : glyph,
      });
    }
    return Math.ceil(count / abreast) * apart;
  };
  let tail = 0,
    leading = 0;
  if (route.kind === 'procession') {
    const f = { ...PROCESSION_DEFAULTS.procession, ...route.formation };
    const front = Math.ceil(f.bearers / 2),
      rear = f.bearers - front;
    const frontBack = -PROCESSION.street.andasGap - (Math.ceil(front / columns) - 1) * g.rowPitch;
    const rearBack = PROCESSION.street.andasGap;
    const groupFront = Math.min(-g.andas.length / 2, frontBack - g.person.length / 2);
    const groupBack = Math.max(
      g.andas.length / 2,
      rearBack + (Math.ceil(rear / columns) - 1) * g.rowPitch + g.person.length / 2,
    );
    let centre = 0,
      lastBack = 0;
    for (let image = 0; image < f.images; image++) {
      actors.push({ back: centre, off: 0, paint: 4, glyph: ProcessionGlyph.andas });
      row(front, centre + frontBack, 3);
      row(rear, centre + rearBack, 3);
      lastBack = centre + groupBack;
      centre += groupBack - groupFront + PROCESSION.street.imageGap;
    }
    row(
      f.marshals,
      groupFront -
        PROCESSION.street.marshalGap -
        g.person.length / 2 -
        (Math.ceil(f.marshals / columns) - 1) * g.rowPitch,
      6,
      ProcessionGlyph.flag,
    );
    row(f.ranks * f.columns, lastBack + PROCESSION.street.devoteeGap + g.person.length / 2, 3);
    leading = Math.max(
      PROCESSION.street.leading,
      ...actors.map(
        (a) =>
          -a.back +
          (a.glyph === ProcessionGlyph.andas ? g.andas.length : g.person.length) / 2 +
          g.probePadding,
      ),
    );
    tail = Math.max(
      route.crowd_grounds !== undefined || route.segments.some((s) => s.verge_m)
        ? PROCESSION.street.crowdTail
        : 0,
      ...actors.map((a) => a.back + PROCESSION.street.tailPadding),
    );
  } else {
    const f = { ...PROCESSION_DEFAULTS.parade, vehicles: [], ...route.formation };
    const { bandLead, bandRank, guardRank, flag, officers, platoonGap, contingentGap } =
      PROCESSION.street;
    // Those who carry the colors go fewer abreast, or their flags would hang over each other.
    const guards = Math.max(1, Math.min(columns, Math.ceil(columns / 2) + 1));
    let back = row(f.color_guard, 0, 5, ProcessionGlyph.flag, guardRank, guards);
    flags.push({ back, length: flag, index: 0 });
    back += flag + PROCESSION.street.guardGap;
    const ranks = Math.ceil((f.ranks * f.columns) / columns);
    const men = Math.ceil(ranks / 2);
    for (let index = 0; index < f.contingents; index++) {
      // Each goes in the same order: officers, majorettes, a band, a platoon of men, one of women.
      const front = back;
      back += officers;
      if (f.bands) {
        // Only so many bands are simulated, as they are heard far off; the others are drawn as well.
        const simulated = index % Math.max(1, Math.ceil(f.contingents / f.bands)) === 0;
        const play = (i: number) => (i % 2 ? ProcessionGlyph.bugle : ProcessionGlyph.drum);
        if (simulated) row(f.band, back + bandLead, 4, play, bandRank);
        const length = bandLead + Math.ceil(f.band / columns) * bandRank;
        bands.push({ back, length, index, simulated });
        back += length;
      }
      for (const women of [false, true]) {
        const deep = women ? ranks - men : men;
        if (!deep) continue;
        const before = women ? men * columns : 0;
        const count = Math.min(deep * columns, f.ranks * f.columns - before);
        const length = deep * g.rowPitch;
        back += platoonGap;
        blocks.push({ back, length, count, columns, index: blocks.length, contingent: index, women }); // prettier-ignore
        back += length;
      }
      contingents.push({ back: front, length: back - front, index });
      back += contingentGap;
    }
    for (const vehicle of f.vehicles) {
      const length = g.vehicles[vehicle].length;
      actors.push({ back: back + length / 2, off: 0, paint: 5, vehicle });
      back += length + PROCESSION.street.vehicleGap;
    }
    tail = back + PROCESSION.street.tailPadding;
    leading = PROCESSION.street.leading;
  }
  const profile = motionProfile(hashString(route.id), route.length_m);
  return {
    actors,
    blocks,
    bands,
    flags,
    contingents,
    columns,
    /** How far left of the route's line somebody of this `off` goes, `s` m along it. */
    across,
    /** Where it is saluted. */
    stand: route.kind === 'parade' ? reviewingStand(route) : undefined,
    tail,
    leading,
    head: (progress: number) =>
      (route.kind === 'parade' ? progress : profileAt(profile, progress)) *
        (route.length_m + tail + leading) -
      leading,
  };
}
export function formationLayout(route: StreetRoute) {
  let layout = cached.get(route);
  if (!layout) cached.set(route, (layout = build(route)));
  return layout;
}
