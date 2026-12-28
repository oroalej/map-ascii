import { characterMeters } from '../characters';
import { clearRequestedFireworks, fireworkTapEligible } from '../fireworks-layout';
import { FOLLOW, followable, POKE } from '../follow';
import type { CellTargets } from '../gpu';
import { fallsAt } from '../life/cloudburst';
import { dripping } from '../life/drips';
import { dustLeft, dustSeason } from '../life/dust';
import type { VisibleAgent } from '../life/simulate';
import { skyMeters } from '../life/sky';
import { TapQueue } from '../life/tap';
import type { TapCaptureFrame } from '../life/tap-capture';
import { tapCandleFixture, tapCarnivalFixture } from '../life/tap-fixtures';
import { lateLife } from '../late-loader';
import { emptyRaster, lifeRaster, metersPerCssPx } from '../passes';
import type { LampFixture } from '../power';
import type { RaisedThing } from '../raised';
import { heightOf } from '../tilt';
import type { TiltRead } from '../tilt-read';
import type * as TouchModule from '../touch';
import { reportTouchMoods } from './bubbles';
import { labelOver } from './cells';
import {
  type Claim,
  dropClaim,
  factual,
  isPlaceItself,
  isTheirs,
  isThing,
  openClaim,
  settleClaim,
  type Taken,
} from './claims';
import { sharedTime } from './day';
import type { FestiveClick } from '../festive/types';
import { festiveUnder, tapFestive } from './events';
import { dropHold } from './holds';
import {
  isDark,
  lampAnswers,
  lampAt,
  leftToPlace,
  type PointedLamp,
  postsLean,
  reportOutage,
  signalAt,
  switchLamp,
} from './mains';
import { cellDev } from './picture';
import { pressBillboard } from './billboards';
import { pressRaised, raisedAt } from './raised';
import { pressScreen } from './screens';
import { blowCloud, clearFog, splashFalls } from './slopes';
import { type AtlasState, lifeActive } from './state';
import { answerDrain, waterInReach } from './storm';
import { inPast } from './timeline';
import { useTool } from './tools';
import { startRide } from './travel';
import { drawingReach, groundAt, groundFrame, lifeCell, onScreen } from './view';
import { currentRain, storming, worldWind } from './weather';
import { openTreeAt, seenAt, type OpenTree } from './parting';
import { species } from './year';

type Seen = ReturnType<TiltRead['at']>;

/**
 * A light that is clicked again and again. The first click is only known to be the light's once what is
 * drawn there has been read back; those that follow it are the light's as well, however quickly
 * they come and however slowly the pictures do. Those made in between wait for the first.
 */
type Switching = {
  /** Which one: a streetlight by its place, a parol by its number. */
  light: string;
  /** When it was clicked last, by the clicks' own clock, ms. */
  clicked: number;
  answer?: Answer;
  waits: number[];
};
type Answer = (clicked: number) => void;
/** The next click comes no longer after the one before, ms. */
const AGAIN = 1500;

/** Whether a single tree is there, close enough for quick clicks to be meant for it. */
export const treeThere = (atlas: AtlasState, point: readonly [number, number]) => {
  const { modules, cells, year, camera } = atlas;
  const { surfaces, touch } = modules;
  if (!surfaces || !touch || !lifeActive(atlas) || camera.zoom < touch.STRAIN.zoom) return false;
  const seen = seenAt(atlas, point);
  const [lng, lat] = groundAt(atlas, seen?.foot ?? point);
  const tree = surfaces.treeAt(cells.crownTiles, [lng, lat], species(atlas), year.nature);
  return !!tree.stands && !tree.bamboo && tree.stands.radius >= touch.STRAIN.least;
};

/** Clicks and taps, and who or what they are on. */
export class ClicksState {
  readonly taps = new TapQueue();

  /** Whom the last click was on, which a miss close to it soon after still means (`POKE`). */
  poked: { id: number; point: readonly [number, number]; at: number } | undefined;
  tapPointer = { revision: 0, left: false };
  acceptedPointerRevision = 0;
  tapEpoch = 0;

  /** The last click, for the place under it (claims.ts). */
  claim: Claim | undefined;

  /** The light that the last clicks were for, if any. */
  switching: Switching | undefined;

  /** Whether the last tap opened something's facts. */
  tapFactual = false;
}

/** By what they are known again: some, such as a chicken or a child with a kite, by their looks. */
const pokedAs = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;

/** Close to that click, or to where they are by now: they or the camera may have moved on. */
export const poking = (atlas: AtlasState, point: readonly [number, number], at: number) => {
  const { clicks } = atlas;
  if (!clicks.poked || at - clicks.poked.at >= POKE.againMs) return false;
  const { id, point: last } = clicks.poked;
  const near = ([x, y]: readonly [number, number]) =>
    Math.hypot(point[0] - x, point[1] - y) < POKE.slop;
  const now = atlas.people.lifeAgents.find((agent) => pokedAs(agent) === id);
  return (
    near(last) || (!!now && !!atlas.view.drawnCamera && near(onScreen(atlas, [now.lng, now.lat])))
  );
};

export const clearTaps = (atlas: AtlasState) => {
  const { clicks, events, answers, wild, picture } = atlas;
  clicks.tapEpoch++;
  clicks.taps.clear();
  events.requestedFireworks = undefined;
  if (!lifeActive(atlas) || atlas.lost) {
    dropHold(atlas);
    atlas.holds.hand?.clear();
    answers.touches?.clear();
    answers.gusts?.clear();
    answers.lights?.clear();
    answers.chickens?.clear();
    atlas.lights.homecoming?.clear();
    wild.wildlife?.clear();
    wild.grounds.clear();
    wild.water?.clear();
    wild.fields?.clear();
    atlas.nightlife.all?.clear();
    events.festive?.update(undefined);
    answers.touching = [];
    answers.clouds?.clear();
    answers.fireflies?.clear();
    answers.showers = [];
    reportTouchMoods(atlas);
    events.carnivalBoosts = undefined;
    events.candleFlare = undefined;
    if (picture.programs?.fireworks) clearRequestedFireworks(picture.programs.fireworks.display);
    clicks.acceptedPointerRevision = 0;
  }
};

/** The light under a point that a click there may switch, if any. */
const lightUnder = (
  atlas: AtlasState,
  point: readonly [number, number],
  pointerType: string,
  pointed: PointedLamp | undefined,
) => {
  if (pointed) return `lamp ${pointed.lamp.base.join()}`;
  const under = festiveUnder(atlas, point, pointerType);
  return typeof under === 'number' ? `parol ${under}` : undefined;
};

/** Who is where in the picture on screen, for a click or a hold. */
export const shownFrame = (atlas: AtlasState): TapCaptureFrame | undefined => {
  const { people, cells } = atlas;
  const target = atlas.picture.targets,
    raster = target && (lifeRaster(target) ?? emptyRaster(target));
  if (
    !raster ||
    atlas.timeline.playbill.story?.quiet ||
    people.drawnLife?.generation === undefined ||
    people.drawnLife.tapFrame === undefined
  )
    return;
  return {
    targets: target,
    grid: {
      shiftX: cells.grid.shiftX,
      shiftY: cells.grid.shiftY,
      cellWidth: cellDev(atlas).w,
      cellHeight: cellDev(atlas).h,
    },
    dpr: atlas.dpr,
    reach: drawingReach(atlas),
    geometry: `${cells.speechGeometry}`,
    owners: raster.owners,
    crowdMask: raster.crowdMask,
    life: raster.life,
    agents: people.lifeAgents,
    conceals: atlas.events.festive?.conceals,
    generation: people.drawnLife.generation,
    frame: people.drawnLife.tapFrame,
    folklore: atlas.events.folkloreQuads,
    hidden: atlas.modules.tiltRead?.hidden,
    river: atlas.modules.tiltRead?.river,
    labelsCover: (point) => labelOver(atlas, point),
  };
};

/** What a tap was on, by the picture it was in: a copy, so the camera may move on meanwhile. */
const readTapped = (
  atlas: AtlasState,
  at: readonly [number, number],
  target: CellTargets,
  done: Parameters<typeof TouchModule.readGround>[3],
  seen?: Seen,
) => {
  // Where no leaves are seen, the crown that the cells have there leans elsewhere, or behind a house.
  const bare = seen && (seen.built || !seen.leaves);
  atlas.modules.touch!.readGround(
    atlas.readback,
    at,
    groundFrame(atlas, at, bare ? { sub: target.subBase } : target),
    done,
  );
};

/** A streetlight that has answered a click answers those that follow without another look. */
const lampAgain =
  (atlas: AtlasState, lamp: LampFixture): Answer =>
  (clicked) => {
    if (!atlas.lost && !atlas.destroyed && !inPast(atlas)) switchLamp(atlas, lamp, clicked);
  };

/**
 * A tap on nobody: whatever is there may answer (touch.ts), once it has been read back, or the
 * light it is for, at what was `seen` there. False where nothing can be read, and the
 * tap is only the simulation's.
 */
const tapGround = (
  atlas: AtlasState,
  tap: Parameters<TapQueue['add']>[0],
  target: CellTargets,
  claim: Claim,
  standing: () => boolean,
  lamp: PointedLamp | undefined,
  light: ReturnType<typeof signalAt>,
  seen: Seen | undefined,
  /** The same for what stands up at an event (festive/types.ts). */
  inView: FestiveClick['seen'] | undefined,
  stands: RaisedThing | undefined,
  /** When it was clicked, by the clicks' own clock; and how a light there answers the next clicks, if it is one's. */
  clickedAt: number | undefined,
  settleLight: (answer?: Answer) => void,
  /** The tree whose leaves are aside there, over what the cells say. */
  open: OpenTree | undefined,
): boolean => {
  const { modules, cells, answers, clicks, weather, day, year } = atlas;
  if (!modules.touch || !cells.placement || atlas.camera.zoom < modules.touch.TOUCH_ZOOM)
    return false;
  // It is gone since the map was resized, and can't be read anymore.
  if (atlas.picture.targets !== target) return false;
  /** Whether somebody or something took the click, or it is the place's round it. */
  const settle = (taken: Taken) => {
    settleClaim(claim, taken);
    // The next clicks are looked at like any other, unless a light took this one.
    settleLight();
  };
  const festive = (click: FestiveClick) => {
    const of = tapFestive(atlas, { ...click, clicked: clickedAt });
    // What is there is known by now.
    if (of) settleLight((clicked) => lifeActive(atlas) && void tapFestive(atlas, { ...click, clicked })); // prettier-ignore
    return of;
  };
  readTapped(atlas, tap.at, target, (found, there) => {
    const [clicked, feature] = open
      ? [modules.touch!.crownGround(tap.at, open.tree), null]
      : [found, there];
    // A lamp's own switch is at its head; what the season has hung beside that answers for itself.
    const beside = lamp && !lamp.clear && standing() && !isPlaceItself(atlas, feature);
    if (beside && festive({ at: tap.at, lamp: true })) return settle(true);
    if (lampAnswers(atlas, lamp, feature, clickedAt)) {
      settleLight(lampAgain(atlas, lamp!.lamp));
      return settle(true);
    }
    if (!standing()) return settle(false);
    const at = performance.now();
    // A crown hides whatever is under it, and is what was clicked, unless its leaves are aside.
    if (light && (open || clicked?.kind !== 'crown')) {
      if (leftToPlace(atlas, light, feature)) return settle(false);
      settle(true);
      const { seed, midBlock, base } = light.signal;
      // It shows the click before its junction answers.
      const shows = modules.touch!.pressed(light.signal, postsLean(atlas));
      answers.touches!.add([shows], at);
      atlas.drawDirty = true;
      // One without power has nothing to change, but that.
      if (atlas.mains.power?.pressLight(light.signal, at, false))
        reportOutage(atlas, false, atlas.mains.power.revived!);
      else clicks.taps.add({ ...tap, signal: { seed, midBlock } }, { at: base, up: shows.up });
      return;
    }
    if (stands) {
      settle(!isPlaceItself(atlas, feature) && 'beside');
      return pressRaised(atlas, stands);
    }
    const [lng, lat] = tap.at;
    // On a farm the water ripples and whoever is out waves, all by themselves (fields/).
    const { fields } = atlas.wild;
    const field = clicked?.kind === 'grass' ? fields?.under(tap.at) : undefined;
    const of = field
      ? undefined
      : festive({ at: tap.at, ground: clicked?.kind, feature, seen: inView });
    if (of) return settle(isTheirs(of, isPlaceItself(atlas, feature)));
    // Whoever lives in a hut there looks out as from any house.
    const hut = field && field !== 'somebody' ? fields?.hutAt(tap.at) : undefined;
    const ground = hut ? modules.touch!.hutGround(hut) : clicked;
    if (!hut && field && field !== 'crop') {
      settle(true);
      const wet = field === 'water';
      if (wet) atlas.emit('interact', { kind: 'water', lng, lat });
      clicks.taps.add(wet ? { ...tap, ground: field } : tap);
      return;
    }
    const drain =
      ground && ground.kind !== 'flood'
        ? undefined
        : atlas.storm.drains?.tap(tap.at, characterMeters(atlas.camera));
    settle(!!drain || (ground ? isThing(atlas, ground) : false));
    if (drain) return answerDrain(atlas, drain, tap);
    // Rainwater ripples as well, and carries that off. Nothing falls or starts there.
    const stream = ground
      ? undefined
      : waterInReach(atlas)?.at(lng, lat, characterMeters(atlas.camera));
    if (stream) {
      answers.touches!.add([modules.touch!.ripple(tap.at, stream)], at);
      atlas.drawDirty = true;
      atlas.emit('interact', { kind: 'water', lng, lat });
      clicks.taps.add({ ...tap, ground: 'water' });
      return;
    }
    const falls = fallsAt(
      tap.at,
      answers.showers,
      weather.wetness ?? { rain: currentRain(atlas), wet: 0 },
    );
    const tree = modules.surfaces?.treeAt(cells.crownTiles, tap.at, species(atlas), year.nature);
    const shaken = ground?.kind === 'crown' && tree && modules.touch!.treeOf(ground, tree);
    const bough = shaken ? answers.strain!.click(shaken, at) : undefined;
    const reaction =
      ground &&
      modules.touch!.react(ground, {
        zoom: atlas.camera.zoom,
        night: 1 - day.daylight,
        minutes: day.cityMinutes,
        wind: worldWind(atlas, (at - atlas.start) / 1000),
        past: inPast(atlas),
        straw: { share: year.nature.dry, at: skyMeters(atlas.sky, tap.at) },
        fallen: year.nature.fallen,
        dark: isDark(atlas, tap.at),
        mud: atlas.slopes.mud?.at([lng, lat], sharedTime(atlas)) ?? 0,
        tree,
        creaks: !!bough,
        drips: dripping(falls.wet, falls.rain),
        dust: inPast(atlas)
          ? 0
          : (weather.dust ?? 0) * dustSeason(year.nature) * dustLeft(weather.washed, tap.at),
        factual: (feature) => factual(atlas, feature),
        empty: ({ id }) => !!atlas.lights.homes?.empty(atlas.source.indexOf(id)),
        rings: ({ id, parentId }) =>
          !!atlas.options.cityLife?.sounds?.bells?.places.some(
            (at) => at === id || at === parentId,
          ),
        again: answers.touches!.press(modules.touch!.nameOf(ground), at),
      });
    if (!reaction) {
      clicks.taps.add(tap);
      return;
    }
    // What a crop does that stands up, it does at its top, however low the click was on its side.
    const crop = seen?.thing && ground.kind === 'grass' ? (field ? fields!.tallAt(tap.at) : atlas.wild.grounds.now(atlas)?.tallAt(tap.at)) : 0; // prettier-ignore
    const up = seen && (crop || (seen.thing && field)) ? Math.max(heightOf(seen.high), crop ?? 0) : undefined; // prettier-ignore
    answers.touches!.add(
      reaction.touches.map((one) => (one.layer === 'over' ? { ...one, high: seen?.high } : { ...one, up })), // prettier-ignore
      at,
    );
    if (ground.kind === 'crown') answers.fireflies?.scatter({ at: tap.at, radius: 2 }, at);
    atlas.drawDirty = true;
    const answer = () => atlas.emit('interact', { ...reaction.reply, lng, lat });
    // A lawn is also where rice falls and fireworks start, which are heard instead.
    const lawn = ground.kind === 'grass';
    if (!lawn) answer();
    clicks.taps.add(
      { ...tap, ground: ground.kind, ...(bough && { bough }) },
      lawn ? { otherwise: answer } : undefined,
    );
  });
  return true;
};

/** A click or a tap: on whoever is there, or else on what is. */
export const tapAt = (
  atlas: AtlasState,
  point: [number, number],
  pointerType: string,
  clicked = performance.now(),
): void => {
  const { travel, picture, people, clicks, cells, street, wild, day } = atlas;
  if (atlas.tools.on) return useTool(atlas, point, pointerType);
  // Without a mouse to keep on it, a tree opens for a while.
  if (pointerType !== 'mouse') atlas.parting.trees?.tap(groundAt(atlas, point), performance.now());
  const eligible =
    lifeActive(atlas) &&
    !travel.flight &&
    !atlas.lost &&
    picture.targets &&
    people.drawnLife?.generation !== undefined &&
    people.drawnLife.tapFrame !== undefined;
  const target = picture.targets;
  const source = people.drawnLife;
  // Where the tap lands on the map as drawn, even while a newer camera waits to draw: on the ground
  // seen there, or where the building seen there stands.
  const ground = groundAt(atlas, point),
    parted = openTreeAt(atlas, point),
    seen = seenAt(atlas, point, parted),
    at = groundAt(atlas, seen?.foot ?? point),
    inView = seen && { at: ground, high: seen.high, leaves: seen.leaves };
  const epoch = clicks.tapEpoch;
  const capturedCamera = atlas.camera;
  const shown = shownFrame(atlas);
  // In a storm its rides stand still, and none of them is told to go faster.
  const carnival =
    cells.placement &&
    !storming(atlas) &&
    tapCarnivalFixture(street.fixtures, [at[0], at[1]], cells.placement.toCell);
  const candle =
    cells.placement && tapCandleFixture(street.fixtures, [at[0], at[1]], cells.placement.toCell);
  const light = eligible ? signalAt(atlas, point, pointerType) : undefined;
  const lamp = light ? undefined : lampAt(atlas, point, pointerType);
  const pointed = light ?? lamp;
  const stands = parted ? undefined : raisedAt(atlas, point);
  const signal = light && { seed: light.signal.seed, midBlock: light.signal.midBlock };
  clicks.tapFactual = false;
  dropClaim(atlas);
  if (
    blowCloud(atlas, point) ||
    pressScreen(atlas, point, pointerType) ||
    pressBillboard(atlas, point)
  )
    return;
  const own = light ? undefined : lightUnder(atlas, point, pointerType, lamp);
  const last = clicks.switching;
  if (own && last?.light === own && clicked - last.clicked < AGAIN) {
    last.clicked = clicked;
    if (last.answer) last.answer(clicked);
    else last.waits.push(clicked);
    return;
  }
  const asked: Switching | undefined = own ? { light: own, clicked, waits: [] } : undefined;
  clicks.switching = asked;
  /** Whether this click was that light's, and how it answers the next ones. */
  const settleLight = (answer?: Answer) => {
    if (!asked || asked.answer) return;
    if (answer) asked.answer = answer;
    else if (clicks.switching === asked) clicks.switching = undefined;
    for (const waited of asked.waits.splice(0))
      if (answer) answer(waited);
      else tapAt(atlas, [point[0], point[1]], pointerType, waited);
  };
  const falls = splashFalls(atlas, [at[0], at[1]]);
  wild.wildlife?.poke(at);
  wild.grounds.now(atlas)?.poke(at);
  wild.fields?.poke(at);
  if (!atlas.reducedMotion) {
    wild.mistTrail?.clearing(ground, performance.now(), atlas.camera.zoom);
    clearFog(atlas, ground);
  }
  const claim = openClaim(atlas, point);
  atlas.pointer.picker.click(point);
  // No fish leap where it comes down.
  if (falls) {
    settleClaim(claim, false);
    return settleLight();
  }
  if (!eligible || !target || !source || !shown) {
    // The light is no part of Life: it answers without it, and so does a wall.
    const thing = lamp ?? (claim.named === undefined ? stands : undefined);
    if (thing && target && atlas.modules.touch && cells.placement)
      readTapped(atlas, [at[0], at[1]], target, (_ground, feature) => {
        const lit = lampAnswers(atlas, lamp, feature, clicked);
        settleClaim(claim, lit || (!!stands && !isPlaceItself(atlas, feature) && 'beside'));
        settleLight(lit ? lampAgain(atlas, lamp!.lamp) : undefined);
        if (!lit && stands) pressRaised(atlas, stands);
      });
    else {
      settleClaim(claim, false);
      settleLight();
      if (stands) pressRaised(atlas, stands);
    }
    return;
  }
  const agents = people.lifeAgents;
  const missing = people.leftOut;
  const standing = () =>
    epoch === clicks.tapEpoch &&
    lifeActive(atlas) &&
    !travel.flight &&
    !atlas.lost &&
    people.drawnLife?.generation === source.generation;
  travel.rideHeldUntil = performance.now() + FOLLOW.tapHoldMs;
  const reading = lateLife()!.captureTap(
    point,
    {
      generation: source.generation!,
      frame: source.tapFrame!,
      at: [at[0], at[1]],
      pointer: pointerType,
      pointerRevision: clicks.tapPointer.revision,
      cellMeters: metersPerCssPx(atlas.camera) * lifeCell(atlas).width,
      // Beside it, whoever is near comes first.
      ...(light?.on && { signal }),
      ...(carnival && { carnival }),
      ...(candle && { candle }),
      ...(fireworkTapEligible(day.season?.fireworks, day.emojiSunAltitude ?? 90) && {
        firework: true,
      }),
    },
    // Right on a light nobody beside it is meant, nor who is under one that is up on its post.
    pointed?.on
      ? { ...shown, reach: undefined, ...(pointed.clear && { hidden: () => true }) }
      : shown,
    atlas.readback,
    atlas.gl.COLOR_ATTACHMENT0,
    // What is asked for with the click is of the picture that was clicked, whatever is drawn since:
    // a name that lights up under the pointer is one more picture.
    standing,
    (tap) => {
      travel.rideHeldUntil = 0;
      atlas.drawDirty = true;
      if (!tap) {
        settleClaim(claim, false);
        return settleLight();
      }
      const at = performance.now();
      const placed = tap.crowd || tap.folklore || light?.on || tap.carnival || tap.candle;
      // Whoever is poked again has moved a little since, or the camera has with them.
      const again =
        tap.agent === undefined && !placed && !pointed?.on && poking(atlas, point, at)
          ? agents.findIndex((agent) => pokedAs(agent) === clicks.poked!.id)
          : -1;
      const who = tap.agent ?? (again < 0 ? undefined : again);
      const agent = who === undefined ? undefined : agents[who];
      const id = agent && pokedAs(agent);
      clicks.poked = id === undefined ? undefined : { id, point, at };
      const of =
        agent || placed
          ? tapFestive(atlas, {
              at: tap.at,
              agent,
              crowd: !!tap.crowd,
              seen: inView,
              placed: tap.candle ? 'candle' : tap.carnival ? 'carnival' : undefined,
            })
          : undefined;
      if (agent || placed) settleLight();
      if (agent) settleClaim(claim, true);
      if (!agent) {
        const lit = tap.crowd || tap.folklore ? undefined : light;
        if (placed && !lit) settleClaim(claim, true);
        // A ride that stands still in the rain only rocks: it is not told to go faster.
        if (!lit && (of === 'ride-rocks' || of === 'canvas')) return;
        // What is drawn there says whether it is the light's.
        const open = { ...tap, signal: undefined };
        if (
          (placed && !lit) ||
          !tapGround(
            atlas,
            open,
            target,
            claim,
            standing,
            lamp,
            lit,
            seen,
            inView,
            stands,
            clicked,
            settleLight,
            parted,
          )
        ) {
          settleClaim(claim, false);
          settleLight();
          clicks.taps.add(tap);
        }
        return;
      }
      if (agent.fowl) {
        const scene = {
          minutes: day.cityMinutes,
          dark: isDark(atlas, tap.at),
          zoom: atlas.camera.zoom,
        };
        const crow = atlas.answers.chickens?.press(agent, at, scene);
        if (crow) atlas.emit('interact', crow);
        return;
      }
      const night = atlas.nightlife.all?.press(agent);
      if (night) return atlas.emit('interact', { kind: 'nightlife', of: night, lng: agent.lng, lat: agent.lat }); // prettier-ignore
      if (followable(agent)) startRide(atlas, agent);
      // The simulation goes by its own list.
      clicks.taps.add({ ...tap, at: ground, agent: who! < missing ? who : who! + 1 }, { agent });
    },
    () => picture.targets === target && atlas.camera === capturedCamera,
  );
  if (reading) return;
  travel.rideHeldUntil = 0;
  settleClaim(claim, false);
  settleLight();
};
