/**
 * Lightning that a visitor calls down (SPEC.md §4 "Set off"), at any hour and under any sky: on a roof,
 * a tree or a pole that they click. Its flash, its thunder and all who start at it are those of a
 * storm's (weather.ts `lightning`); what it does to the thing it hit is here.
 *
 * Flashing light harms some people, so nothing gets brighter more than twice in any second: each waits
 * for the light of the last one, of a storm's, of the lamps that have just come on again, of the arcs at a
 * broken line, and of a generator that starts.
 */
import { localMetricProjection } from '@atlas/shared';
import { characterMeters } from '../characters';
import { isFocused } from '../focus';
import { heardFrom, LIGHTNING } from '../life/lightning';
import { LampState } from '../life/lights';
import { clamp } from '../math';
import { metersPerCssPx } from '../passes';
import { tiltOf } from '../tilt';
import { fanning } from './fire';
import { readTapped } from './clicks';
import { reportOutage, streetsAround } from './mains';
import { openTreeAt, orItsTree, seenAt } from './parting';
import type * as TouchModule from '../touch';
import type { AtlasState } from './state';
import { STRIKE, type Target } from './strike-state';
import { cssSize, groundAt, view } from './view';
import { stormStrike } from './weather';
import { species } from './year';

type LngLat = readonly [number, number];
type Struck = NonNullable<ReturnType<typeof TouchModule.treeOf>>;
export const STRIKES = {
  ...STRIKE,
  /** One waits so long at most, s, until nothing else flashes, once it is its turn; and so many do at most. */
  patience: 6,
  most: 4,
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
  /** So many of those so near are frightened, m. */
  startles: [30, 3],
} as const;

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
  // The leaves are aside under the mouse, and it is the tree all the same.
  const open = openTreeAt(atlas, point);
  const seen = seenAt(atlas, point, open);
  const at = groundAt(atlas, seen?.foot ?? point);
  const reach =
    STRIKES.beside[pointerType === 'mouse' ? 'mouse' : 'touch'] * characterMeters(camera);
  const pole = poleAt(atlas, groundAt(atlas, point), Math.max(STRIKES.least, reach));
  const waits = (target: Pick<Target, 'at' | 'does'>) => {
    const { waits } = atlas.strikes;
    if (waits.length >= STRIKES.most) return say('full');
    waits.push({ ...target, point, high: seen?.high ?? 0 });
    say();
  };
  const { from } = localMetricProjection(at);
  /** What is there, or else right beside it: the edge of a roof is easily missed. */
  const look = ([aside, ...others]: readonly (readonly [number, number])[]) => {
    if (!aside) return say('none');
    const here = from([aside[0] * reach, aside[1] * reach]);
    readTapped(atlas, here, targets, (found, there) => {
      if (atlas.tools.on !== 'lightning') return;
      const { over, clicked: ground } = orItsTree(atlas, open, here, found, there);
      // A crown hides what is under it, unless its leaves are aside.
      if (pole && (over || ground?.kind !== 'crown'))
        waits({ at: pole, does: (now) => hitPole(atlas, pole, now) });
      else if (ground?.kind === 'crown') {
        const stands = modules.surfaces?.treeAt(
          cells.crownTiles,
          here,
          species(atlas),
          year.nature,
        );
        const tree = stands && modules.touch!.treeOf(ground, stands);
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

/** Has the first one that waits come down as soon as it may, and what it does follow. It says at once that one waits. */
export function stepStrikes(
  atlas: AtlasState,
  now: number,
  say: (said?: 'full' | 'dims' | 'soon') => void,
) {
  const { strikes, mains, storm, weather } = atlas;
  if (strikes.later.length) {
    const due = strikes.later.filter(({ from }) => from <= now);
    strikes.later = strikes.later.filter(({ from }) => from > now);
    for (const { does } of due) does(now);
    if (due.length) atlas.drawDirty = true;
  }
  // Nothing but this has the map drawn again while it dies away.
  if ((strikes.now(now)?.since ?? Infinity) < LIGHTNING.over) atlas.drawDirty = true;
  const [first] = strikes.waits;
  if (!first) return;
  // It would light up what is dark on purpose, and that lasts for as long as somebody likes.
  if (isFocused(atlas.focus)) {
    strikes.waits = [];
    return say('dims');
  }
  const calm = Math.max(storm.cuts?.calm ?? 0, storm.cuts?.arcs ?? 0, mains.power?.calm ?? 0);
  const busy =
    !strikes.rested(now) ||
    now < calm ||
    mains.power?.starts(now) ||
    !!weather.front ||
    !!mains.wave?.striking ||
    (stormStrike(atlas, 1000 * STRIKES.apart)?.since ?? Infinity) < 2 * STRIKES.apart;
  if (busy) {
    first.since ??= now;
    if (now - first.since < 1000 * STRIKES.patience) {
      const told = strikes.waits.every((one) => one.told);
      for (const one of strikes.waits) one.told = true;
      return told ? undefined : say('soon');
    }
    strikes.waits.shift();
    return say('full');
  }
  strikes.waits.shift();
  // It is there, and nothing is left to wait for.
  if (first.told && !strikes.waits.length) say();
  const { at, point, high, does } = first;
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
