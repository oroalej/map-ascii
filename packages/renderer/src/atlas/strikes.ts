/**
 * Lightning that a visitor calls down (SPEC.md §4 "Set off"), at any hour and under any sky: on a roof,
 * a tree or a pole that they click. Its flash, its thunder and all who start at it are those of a
 * storm's (weather.ts `lightning`); what it does to the thing it hit is here.
 *
 * Flashing light harms some people, so nothing gets brighter more than twice in any second: each waits
 * for the light of the last one, of a storm's, and of the lamps that have just come on again.
 */
import { localMetricProjection } from '@atlas/shared';
import { characterMeters } from '../characters';
import { isFocused } from '../focus';
import { heardFrom, LIGHTNING, type Strike } from '../life/lightning';
import { LampState } from '../life/lights';
import { sample } from '../life/random';
import { clamp } from '../math';
import { metersPerCssPx } from '../passes';
import { tiltOf } from '../tilt';
import { fanning } from './fire';
import { readTapped } from './clicks';
import { reportOutage, streetsAround } from './mains';
import type * as TouchModule from '../touch';
import type { AtlasState } from './state';
import { cssSize, groundAt, view } from './view';
import { stormStrike } from './weather';
import { species } from './year';

type LngLat = readonly [number, number];
type Struck = NonNullable<ReturnType<typeof TouchModule.treeOf>>;
/** What it comes down on. */
type Target = {
  at: LngLat;
  /** Where that is seen, CSS px, and what it counts as high on a map that leans. */
  point: readonly [number, number];
  high: number;
  does: (now: number) => void;
};

export const STRIKES = {
  /** After one of them the next waits so long, s, and so long at most until nothing else flashes. */
  apart: 1.2,
  patience: 6,
  /** A pole or a lamp is still hit so many characters beside it, and with a finger, but so many m at least. */
  beside: { mouse: 0.9, touch: 2 },
  least: 1.8,
  /** Where it looks for a roof or a tree, in the same measure. */
  around: [
    [0, 0],
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ],
  /** Of the roofs so many catch fire, where they can, and so many black out the block; of the trees so many do that. */
  roofs: { burns: 0.4, dark: 0.35 },
  trees: { dark: 0.3 },
  /** The light goes so soon after, and the fire shows once the flash is gone, ms. */
  darkMs: 250,
  fireMs: 1100,
  /** It is still told of so long after, s: until its thunder has gone and its embers with it. */
  lasts: 4,
  /** So many of those so near are frightened, m. */
  startles: [30, 3],
} as const;

/** A storm's are numbered by their slot of time, which comes nowhere near that. */
const OWN = 2 ** 31;

export class StrikesState {
  private count = 0;
  /** The one that has been clicked, and since when it waits. */
  waits: (Target & { since: number }) | undefined;
  /** The last that came down, and when. */
  private last: (Omit<Strike, 'since'> & { struck: number }) | undefined;
  /** What it does by and by. */
  later: { from: number; does: (now: number) => void }[] = [];

  /** That one, while there is still something of it to see or hear, `ahead` ms from now. */
  now(now: number, ahead = 0): Strike | undefined {
    const { last } = this;
    if (!last) return undefined;
    const { struck, ...strike } = last;
    const since = (now + ahead - struck) / 1000;
    return since >= 0 && since < STRIKES.lasts ? { ...strike, since } : undefined;
  }
  /** Whether the light of the last one is long enough ago. */
  rested(now: number) {
    return !this.last || now - this.last.struck > 1000 * STRIKES.apart;
  }
  strike(there: Pick<Strike, 'at' | 'side' | 'far' | 'thunder'>, now: number) {
    return (this.last = { ...there, id: OWN + ++this.count, twice: false, struck: now });
  }
  dice(tag: number) {
    return sample(this.count, tag, 0x5712);
  }
  clear() {
    this.waits = this.last = undefined;
    this.later = [];
  }
}

/** The pole or the streetlight there, if any. */
function poleAt(atlas: AtlasState, at: LngLat, reach: number): LngLat | undefined {
  const { street, options } = atlas;
  const { to } = localMetricProjection(at);
  const poles = options.utilities?.derive
    ? street.fixtureInputs.flatMap(({ utilities = [] }) =>
        utilities.flatMap((one) => (one.kind === 'pole' ? [one.pole.at] : [])),
      )
    : [];
  const lamps = street.fixtures.flatMap((one) =>
    one.kind === 'streetlight' && one.state !== LampState.dead ? [one.base] : [],
  );
  let best: { at: LngLat; away: number } | undefined;
  for (const pole of [...poles, ...lamps]) {
    // There are thousands of them.
    if (Math.abs(pole[1] - at[1]) > 1e-3) continue;
    const away = Math.hypot(...to(pole));
    if (away <= reach && away < (best?.away ?? Infinity)) best = { at: pole, away };
  }
  return best?.at;
}

/** A click: once it is known what is there, that is struck, or `say` has the visitor try elsewhere. */
export function callStrike(
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
  say: (said?: 'none' | 'full') => void,
) {
  const { modules, picture, cells, year, camera } = atlas;
  const { targets } = picture;
  if (!modules.touch || !targets || !cells.placement) return;
  const seen = modules.tiltRead?.at([point[0], point[1]]);
  const at = groundAt(atlas, seen?.foot ?? point);
  const reach =
    STRIKES.beside[pointerType === 'mouse' ? 'mouse' : 'touch'] * characterMeters(camera);
  const pole = poleAt(atlas, groundAt(atlas, point), Math.max(STRIKES.least, reach));
  const waits = (target: Pick<Target, 'at' | 'does'>) => {
    const since = performance.now();
    atlas.strikes.waits = { ...target, point, high: seen?.high ?? 0, since };
    say();
  };
  const { from } = localMetricProjection(at);
  /** What is there, or else right beside it: the edge of a roof is easily missed. */
  const look = ([aside, ...others]: readonly (readonly [number, number])[]) => {
    if (!aside) return say('none');
    const here = from([aside[0] * reach, aside[1] * reach]);
    readTapped(atlas, here, targets, (ground) => {
      if (atlas.tools.on !== 'lightning') return;
      // A crown hides what is under it.
      if (pole && ground?.kind !== 'crown')
        waits({ at: pole, does: (now) => hitPole(atlas, pole, now) });
      else if (ground?.kind === 'crown') {
        const there = modules.surfaces?.treeAt(cells.crownTiles, here, species(atlas), year.nature);
        const tree = there && modules.touch!.treeOf(ground, there);
        waits({
          at: tree?.at ?? here,
          does(now) {
            if (tree) breakOff(atlas, tree);
            if (atlas.strikes.dice(1) < STRIKES.trees.dark) blackOut(atlas, here, now);
          },
        });
      } else if (ground?.kind === 'building')
        waits({ at: here, does: (now) => hitRoof(atlas, here, now) });
      else look(others);
    });
  };
  look(STRIKES.around);
}

/** A branch comes off, as off a tree that is clicked too often (touch/strain.ts). */
function breakOff(atlas: AtlasState, { mapped: _mapped, ...tree }: Struck) {
  const { generation, tapFrame: frame } = atlas.people.drawnLife ?? {};
  if (generation === undefined || frame === undefined) return;
  const { at } = tree;
  atlas.clicks.taps.add({
    ...{ generation, frame, at, pointer: 'feel', cellMeters: 1 },
    feel: { moods: ['scared'], reach: STRIKES.startles[0], cap: STRIKES.startles[1] },
    bough: { ...tree, does: 'breaks' },
  });
}

function hitRoof(atlas: AtlasState, at: LngLat, now: number) {
  const { strikes, fire } = atlas;
  const { burns, dark } = STRIKES.roofs;
  const luck = strikes.dice(1);
  if (luck < burns)
    strikes.later.push({
      from: now + STRIKES.fireMs,
      does: (then) => {
        const did = fire.fires?.light(at, 0.5, {
          time: atlas.people.lifePause.time,
          wind: fanning(atlas, then),
        });
        if (did === 'caught')
          atlas.emit('interact', { kind: 'fire', did: 'catches', lng: at[0], lat: at[1] }); // prettier-ignore
        // What can't burn is only dark.
        else if (did === 'none') blackOut(atlas, at, then);
      },
    });
  else if (luck < burns + dark) blackOut(atlas, at, now);
}
/** Its wire snaps, and a crew comes for it. */
function hitPole(atlas: AtlasState, at: LngLat, now: number) {
  if (!atlas.storm.cuts?.strike(at, { time: atlas.people.lifePause.time, now }))
    blackOut(atlas, at, now);
}
function blackOut(atlas: AtlasState, at: LngLat, now: number) {
  atlas.strikes.later.push({
    from: now + STRIKES.darkMs,
    does: (then) => {
      const outage = atlas.mains.power?.strike(at, streetsAround(atlas), then);
      if (outage) reportOutage(atlas, true, outage);
    },
  });
}

/** Has the one that waits come down as soon as it may, and what it does follow. */
export function stepStrikes(atlas: AtlasState, now: number, say: (said: 'full') => void) {
  const { strikes, mains, storm, weather } = atlas;
  if (strikes.later.length) {
    const due = strikes.later.filter(({ from }) => from <= now);
    strikes.later = strikes.later.filter(({ from }) => from > now);
    for (const { does } of due) does(now);
    if (due.length) atlas.drawDirty = true;
  }
  // Nothing but this has the map drawn again while it dies away.
  if ((strikes.now(now)?.since ?? Infinity) < LIGHTNING.over) atlas.drawDirty = true;
  const { waits } = strikes;
  if (!waits) return;
  const calm = Math.max(storm.cuts?.calm ?? 0, mains.power?.calm ?? 0);
  const busy =
    !strikes.rested(now) ||
    now < calm ||
    !!weather.front ||
    isFocused(atlas.focus) ||
    !!mains.wave?.striking ||
    (stormStrike(atlas, 1000 * STRIKES.apart)?.since ?? Infinity) < 2 * STRIKES.apart;
  if (busy) {
    if (now - waits.since < 1000 * STRIKES.patience) return;
    strikes.waits = undefined;
    return say('full');
  }
  strikes.waits = undefined;
  const { at, point, high, does } = waits;
  const size = cssSize(atlas);
  const perPx = metersPerCssPx(atlas.camera);
  const [east, south] = [point[0] - size.width / 2, point[1] - size.height / 2];
  const side = clamp((2 * east) / size.width, -1, 1);
  const heard = heardFrom(Math.hypot(east, south) * perPx);
  const strike = strikes.strike({ at, side, ...heard }, now);
  const leans = atlas.modules.tiltRead?.leans && tiltOf(atlas.tilt, view(atlas));
  const seen = leans ? ([point, [size.width, size.height], perPx] as const) : undefined;
  storm.bolts?.land({ id: strike.id, heard: { at, side, ...heard }, high }, seen, now);
  does(now);
  atlas.drawDirty = true;
}
