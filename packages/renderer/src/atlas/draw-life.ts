/** A frame of life: ask the simulation for a step, take its answer, and put everyone in the cells. */

import { EMOJI_ZOOM, SPEECH_ZOOM, windSeason } from '@atlas/shared';
import { stepCell } from '../density';
import { isFocused } from '../focus';
import { folkloreLayout } from '../folklore-pass';
import { coreCells } from '../grid';
import { CandleFlare } from '../life/candle-flare';
import { CarnivalBoosts, carnivalKey } from '../life/carnival-boost';
import { EMPTY_FOLKLORE } from '../life/folklore-config';
import { goldenFog } from '../life/fog-light';
import { feltSun } from '../life/gray-days';
import { kiteDay } from '../life/kite-day';
import { doused } from '../life/lamps';
import { isHere, rollingIn } from '../life/lightning';
import { RUNOFF } from '../life/runoff';
import type { VisibleAgent } from '../life/simulate';
import { createThrongPool } from '../life/throng-pool';
import { prevailingWind, stillWind, type WindNow } from '../life/wind';
import { stepDue } from '../pacing';
import { lifePass, metersPerCssPx } from '../passes';
import { sprouting } from '../species';
import { feelAt, rollingGust, showBubble } from './answers';
import { clearTaps } from './clicks';
import { fogLies, sharedTime } from './day';
import { clearFolklore, reportFolklore, reportProcession } from './events';
import { dropHold } from './holds';
import { currentOutage, inOutage, postsLean } from './mains';
import { easeLife, lifeView, posed } from './people';
import { cellDev } from './picture';
import { cursorRipplesEnabled, lifePointer } from './pointer';
import { riverTold, shadeHere } from './slopes';
import { type AtlasState, lifeActive } from './state';
import { flooding, stormsHere, waterInReach } from './storm';
import { inPast } from './timeline';
import { cssSize, lifeCell, view, viewBounds } from './view';
import { rainIn, rainOnLife, strikesNow, thundering, worldWind } from './weather';
import { withNightlife } from './nightlife';
import { withRaised } from './raised';
import { watered, withWildlife } from './wild';
import { daysOn } from './year';

/** What people see of the sky, if it is anything to talk about: a gray day, a bright moon, or golden fog. */
const skyTold = (atlas: AtlasState) => {
  const { day } = atlas;
  return day.gray > 0.5 && day.sun
    ? 'gray'
    : (day.moonCast?.shade ?? 0) > 0.4
      ? 'moonlit'
      : day.fog > 0.25 && goldenFog(day.sunAt, { cloudCover: day.cover, shaded: shadeHere(atlas) })
        ? 'goldfog'
        : undefined;
};

export const drawLife = (atlas: AtlasState, at: number, wind: WindNow) => {
  const {
    picture,
    cells,
    travel,
    clicks,
    people,
    holds,
    answers,
    mains,
    street,
    options,
    day,
    weather,
    modules,
    events,
    lights,
    bubbles,
  } = atlas;
  if (!picture.targets || !picture.themeRes || !cells.placement) return;
  const falls = rainIn(atlas);
  let agents: VisibleAgent[] = [],
    eased = agents;
  if (lifeActive(atlas)) {
    // The gusts the drawings show (life/gusts.ts), for the birds and the smoke; `wind` is the
    // frame's, taken at this same `at`.
    const time = (at - atlas.start) / 1000;
    // Wind reactions and clearance use a schedule of their own, never the cells drawn.
    const cssCell = lifeCell(atlas);
    const drawnCell = stepCell(atlas.schedule, picture.step ?? 0);
    const size = cssSize(atlas);
    const pointer = lifePointer(atlas, size);
    if (travel.flight) clearTaps(atlas);
    const tapBatch = clicks.taps.batch(people.drawnLife?.generation);
    const held = holds.hand?.message();
    const light = travel.flight ? undefined : answers.flashlight?.shines();
    const ahead = daysOn(atlas, at);
    const stepDelta = people.lifePause.delta;
    const flood = flooding(atlas);
    const repair = atlas.storm.cuts?.call;
    const fires = atlas.fire.fires?.calls;
    const orders = atlas.orders.waiting;
    const unlit = mains.power?.unlit(street.fixtures);
    const prevailing = prevailingWind(atlas.life.wind, options.climate, day.weatherMonth);
    const { year, dayOfYear } = day.cropCalendar;
    const pointed = atlas.pointer.lifeHover.pointerPoint ?? atlas.pointer.leash;
    if (pointer && pointed)
      atlas.pointer.cursorEffects.move(
        pointed,
        pointer,
        at,
        { w: drawnCell.width, h: drawnCell.height },
        cursorRipplesEnabled(atlas),
      );
    const breeze =
      rollingGust(atlas, at) ??
      (pointer &&
        atlas.pointer.cursorEffects.gust(at, metersPerCssPx(atlas.camera) * cssCell.width));
    const accepted =
      !people.lifePause.inspecting &&
      (options.stepPace === false ||
        stepDue(
          at,
          people.stepAskedAt,
          atlas.camera.zoom,
          people.host.tookMs?.() ?? 0,
          at - atlas.pace.lastDraw,
        )) &&
      people.host.request({
        at: people.lifePause.time,
        ...(people.itemInspection
          ? {
              inspection: {
                id: holds.hold?.still ?? people.inspected?.id ?? null,
                ...(holds.hold?.still !== undefined && { pressed: true as const }),
                revision: people.inspectionRevision,
                time: people.lifePause.time,
                ...(travel.ride && { followed: travel.ride.id }),
              },
            }
          : {}),
        gust: {
          camera: atlas.camera,
          size,
          cssCell: { w: cssCell.width, h: cssCell.height },
          time,
          wind,
          carried: { anchor: atlas.sky, offset: weather.gustOffset },
        },
        step: {
          dt: stepDelta,
          zoom: atlas.camera.zoom,
          bounds: viewBounds(atlas),
          wind: worldWind(atlas, time),
          weather: {
            rain: rainOnLife(atlas),
            fog: fogLies(atlas),
            falls: weather.raining,
            rainfall: falls.rain,
            wetStreets: falls.wet,
            river: atlas.year.nature.river,
            minutes: day.cityMinutes,
            season: day.season?.id ?? null,
            date: day.emojiDate,
            folkloreDate: day.folkloreDate,
            ...(atlas.timeline.era === undefined && {
              today: atlas.year.worksDay,
              ...(ahead && { ahead }),
            }),
            sunAltitude: day.emojiSunAltitude && feltSun(day.emojiSunAltitude, day.gray),
            cover: day.cover,
            sky: skyTold(atlas),
            windPreset: prevailing.strength,
            chill: !!windSeason(options.climate, day.weatherMonth)?.cool,
            sprouts: sprouting(atlas.year.nature),
            ...(stormsHere(atlas) && { storms: true as const }),
            ...(flood && { flood }),
            thunder: rollingIn(thundering(atlas)),
            bolt: thundering(atlas)?.at ?? isHere(thundering(atlas)),
            slopes: atlas.slopes.mountain?.talk([atlas.camera.lng, atlas.camera.lat]),
            mountainRain: riverTold(atlas),
          },
          cellMeters: metersPerCssPx(atlas.camera) * cssCell.width,
          effectCellMeters:
            (metersPerCssPx(atlas.camera) * Math.min(cellDev(atlas).w, cellDev(atlas).h)) /
            atlas.dpr,
          ...(pointer
            ? {
                pointer,
                pointerRest: atlas.pointer.cursorEffects.rest(at),
              }
            : {}),
          ...(breeze && { gust: breeze }),
          ...(tapBatch && { taps: tapBatch }),
          ...(clicks.tapPointer.revision !== clicks.acceptedPointerRevision
            ? { tapPointer: clicks.tapPointer }
            : {}),
          ...((held ||
            answers.showers.length > 0 ||
            light ||
            repair ||
            fires?.length ||
            orders.length > 0 ||
            unlit?.length ||
            people.heard.length > 0 ||
            people.noises.length > 0) && {
            acts: {
              ...(held && { hold: held }),
              ...(answers.showers.length > 0 && { showers: answers.showers }),
              ...(light && { light }),
              ...(repair && { repair }),
              ...(fires?.length && { fires }),
              ...(orders.length > 0 && {
                orders: orders.map(({ asked: _asked, marked: _marked, ...order }) => order),
              }),
              ...(unlit?.length && { unlit }),
              ...(people.heard.length > 0 && {
                heard: people.heard.map(({ kind, lng, lat }) => ({ kind, lng, lat })),
              }),
              ...(people.noises.length > 0 && { noises: people.noises }),
            },
          }),
        },
        visible: [
          atlas.camera.zoom,
          day.activity,
          [atlas.camera.lng, atlas.camera.lat],
          {
            rain: rainOnLife(atlas),
            wet: falls.wet,
            sunAltitude: feltSun(day.sun?.altitude ?? 0, day.gray),
            // Real seconds, so a fixed hour still shows them on their way.
            field: {
              time: sharedTime(atlas),
              wind: stillWind(prevailing).dir,
              minutes: day.cityMinutes,
              ...(day.dismissal !== null && { dismissal: day.dismissal }),
              // In the past the farmland is not divided into farms (`fields`).
              kites: kiteDay(
                prevailing.strength,
                day.crop && (inPast(atlas) ? day.crop.stage : { year, dayOfYear }),
              ),
            },
          },
          viewBounds(atlas),
          atlas.knobs.crowd,
          atlas.knobs.maxAgents,
        ],
      });
    if (accepted) {
      people.stepAskedAt = at;
      // Zero-time requests do not visit flock pointer logic; retain activity for the next step.
      if (stepDelta > 0) clicks.acceptedPointerRevision = clicks.tapPointer.revision;
      people.lifePause.accept();
      clicks.taps.accepted(tapBatch);
      people.heard = [];
      // Nor does anybody hear anything in one.
      if (stepDelta > 0 && people.noises.length) people.noises = [];
    }
    easeLife(atlas);
    people.drawnLife = posed(atlas).view;
    // Only in a wind that breaks them.
    const broken =
      wind.strength > 1 && people.drawnLife
        ? answers.breaking?.touches(people.drawnLife.agents, { zoom: atlas.camera.zoom, wind })
        : undefined;
    if (broken?.length) answers.touches!.add(broken, at);
    // What is no agent doesn't wait for them.
    const latest = lifeView(atlas);
    for (const { tap, action, reply, went, note } of clicks.taps.consume(
      latest?.tapReceipts,
      latest?.generation,
    )) {
      const [lng, lat] = tap.at;
      if (action === 'folklore') {
        const figure = latest?.folklore?.sprites.find((f) => f.id === tap.folklore)?.kind;
        if (figure) atlas.emit('interact', { kind: action, figure, lng, lat });
      } else if (note?.agent) {
        const { agent } = note;
        atlas.emit('interact', {
          kind: 'agent',
          agent,
          ...(reply && { reply }),
          lng: agent.lng,
          lat: agent.lat,
        });
      } else if (!action) note?.otherwise?.();
      else if (action === 'signal') {
        const [lng, lat] = note?.at ?? tap.at;
        atlas.emit('interact', { kind: action, went: went ?? 'changed', lng, lat });
        if (went === 'broke')
          answers.touches!.add(
            [modules.touch!.sparks([lng, lat], modules.touch!.chances(), undefined, note?.up)],
            at,
          );
      } else if (action !== 'agent') atlas.emit('interact', { kind: action, lng, lat });
      if (action === 'firework') {
        const requests = (events.requestedFireworks ??= []);
        if (requests.length < 4)
          requests.push({
            id: tap.id,
            at: tap.at,
            zoom: atlas.camera.zoom,
            time,
          });
      }
      if (action === 'candle' && tap.candle)
        events.candleFlare = new CandleFlare(
          { at: tap.candle.at, seed: tap.candle.seed ?? 0 },
          time,
        );
      if (action === 'carnival') {
        if (tap.carnival?.record) {
          (events.carnivalBoosts ??= new CarnivalBoosts()).request(tap.carnival.record, time);
          continue;
        }
        for (const fixture of street.fixtures) {
          if (
            fixture.kind === 'season-installation' &&
            fixture.record.kind === 'carnival' &&
            carnivalKey(fixture.record) === tap.carnival?.key
          ) {
            (events.carnivalBoosts ??= new CarnivalBoosts()).request(fixture.record, time);
            break;
          }
        }
      }
    }
    const { signalOffsets, signalClock = 0 } = people.drawnLife ?? {};
    if (answers.lights && signalOffsets) {
      const now = [street.fixtures, signalOffsets, signalClock, viewBounds(atlas)] as const;
      for (const [lng, lat] of answers.lights.mended(...now))
        atlas.emit('interact', { kind: 'signal', went: 'mended', lng, lat });
      // From further off the lights aren't drawn.
      if (atlas.camera.zoom >= modules.touch!.TOUCH_ZOOM)
        answers.touches!.add(answers.lights.crackles(...now, postsLean(atlas)), at);
    }
    if (people.inspected && people.drawnLife?.generation !== people.inspected.generation)
      atlas.pointer.lifeHover.clear();
    if (holds.hold && people.drawnLife?.generation !== holds.holdGeneration) dropHold(atlas);
    // The hand hears of it at once too: the picture may have them a little later (Hand.look).
    holds.hand?.answer(latest?.hold);
    agents = people.drawnLife?.agents ?? [];
    eased = posed(atlas).agents;
    if (strikesNow(atlas)) eased = doused(eased);
    // Whoever is in the hand is drawn by itself, and leaves no light or shadow behind.
    const inHand = holds.carried?.id;
    const hidden = eased.findIndex(({ inspectionId }) => inspectionId === inHand);
    people.leftOut = inHand === undefined || hidden < 0 ? Infinity : hidden;
    if (people.leftOut < Infinity) {
      const others = ({ inspectionId }: VisibleAgent) => inspectionId !== inHand;
      agents = agents.filter(others);
      eased = eased.filter(others);
    }
    // So are those who turn off to their houses in the evening, and they are drawn on their way there.
    let homeward: VisibleAgent[] = [];
    if (lights.homes && !inPast(atlas)) {
      const click = ([lng, lat]: readonly [number, number], id: number) =>
        atlas.emit('cue', { kind: 'lampswitch', id, lng, lat });
      lights.lightsOut ??= new modules.touch!.LightsOut(
        (bubble) => showBubble(atlas, bubble),
        click,
        answers.feelAt,
      );
      lights.lightsOut.update({
        now: at / 1000,
        bounds: viewBounds(atlas),
        switched: lights.homes.switched,
        swarms: atlas.wild.wildlife?.lampSwarms ?? [],
        televisions: lights.homes.televisions,
        dark: mains.isDark,
      });
      lights.homecoming ??= new modules.touch!.Homecoming(
        (bubble) => showBubble(atlas, bubble),
        click,
      );
      homeward = lights.homecoming.update(eased, {
        now: at,
        zoom: atlas.camera.zoom,
        bounds: viewBounds(atlas),
        tiles: people.lifeInputs,
        homes: lights.homes,
        drawn: cells.roadLayers?.tiles ?? [],
        busy: [people.inspected?.id, holds.hold?.still, inHand, travel.ride?.id],
        dark: mains.isDark,
      });
      agents = lights.homecoming.others(agents, true);
      eased = lights.homecoming.others(eased);
    }
    // Whoever comes to their door and the wild animals are in no answer: the cells take them on with
    // the next one, or once one of them comes or goes.
    const answered = agents;
    let joined = eased;
    if (mains.crowds.length || currentOutage(atlas)) joined = inOutage(atlas, joined, at);
    if (homeward.length) joined = [...joined, ...homeward];
    if (people.drawnLife)
      joined = withNightlife(atlas, withRaised(atlas, withWildlife(atlas, joined, pointer, wind)));
    if (joined !== eased) {
      eased = joined;
      agents =
        people.packedFor === answered && modules.touch!.sameOrder(eased, people.joinedCells)
          ? people.joinedCells
          : modules.touch!.asAnswered(eased, answered);
    }
    people.packedFor = answered;
    people.joinedCells = agents;
    // Now and then someone with wet feet says so, for as long as it rains on them as well.
    if (bubbles.emojiEnabled && atlas.camera.zoom >= EMOJI_ZOOM && falls.rain > RUNOFF.rain[0]) {
      const wet = waterInReach(atlas)?.remark(eased, viewBounds(atlas), at);
      if (wet) feelAt(atlas, [wet.lng, wet.lat], ['rained'], 2, 1);
    }
    // They are nobody's to the simulation: only what is drawn has them, and the cells for clicks.
    if (answers.chickens && atlas.camera.zoom >= modules.touch!.CHICKEN_ZOOM) {
      eased = answers.chickens.join(eased, {
        now: at,
        time: atlas.now().getTime() / 1000,
        bounds: viewBounds(atlas),
        tiles: people.lifeInputs,
        daylight: day.daylight,
        rain: rainOnLife(atlas),
        wet: falls.wet,
        crowd: atlas.knobs.crowd,
      });
      agents = answers.chickens.pack(agents);
    }
    events.folklorePacket = latest?.folklore ?? EMPTY_FOLKLORE;
    events.folkloreQuads = folkloreLayout(events.folklorePacket, view(atlas));
    reportFolklore(atlas, events.folkloreQuads.length > 0);
    reportProcession(atlas);
  } else {
    clearTaps(atlas);
    clearFolklore(atlas);
    people.glide?.clear();
    if (!people.lifeShown) return;
  }
  // Nothing out, and the texture already empty: nothing to upload.
  const acceptedCrowd = lifeActive(atlas) ? people.drawnLife?.throngRun : undefined;
  const crowdEvent = acceptedCrowd && events.processions.find((p) => p.id === acceptedCrowd.id);
  if (eased.length === 0 && !crowdEvent && !people.lifeShown) {
    people.agentsDrawn = 0;
    people.lifeAgents = people.packedAgents = [];
    return;
  }
  const trackSpeech =
    (options.dialogue &&
      bubbles.speechEnabled &&
      !inPast(atlas) &&
      atlas.camera.zoom >= SPEECH_ZOOM) ||
    (bubbles.emojiEnabled && !inPast(atlas) && atlas.camera.zoom >= EMOJI_ZOOM);
  if (
    trackSpeech &&
    bubbles.speechSpeakers.members.length !== picture.targets.cols * picture.targets.rows
  )
    bubbles.speechSpeakers.members = new Uint8Array(picture.targets.cols * picture.targets.rows);
  const guardLife = people.drawnLife;
  if (
    crowdEvent &&
    !people.crowdPool &&
    options.crowdWorkers !== false &&
    typeof Worker !== 'undefined'
  )
    people.crowdPool = createThrongPool(() => {
      atlas.drawDirty = true;
    });
  people.agentsDrawn = lifePass(
    atlas.gl,
    picture.targets,
    picture.themeRes,
    atlas.theme,
    view(atlas),
    cells.placement,
    agents,
    atlas.knobs.shadows ? day.sun : null,
    atlas.profiler,
    people.drawnLife?.cellGuard(cells.placement.toCell),
    people.drawnLife,
    trackSpeech ? bubbles.speechSpeakers : undefined,
    crowdEvent && acceptedCrowd
      ? {
          event: crowdEvent,
          progress: acceptedCrowd.progress,
          quality: atlas.knobs.throng,
          guardFor: guardLife && ((toCell) => guardLife.cellGuard(toCell, true)),
          pool: people.crowdPool,
          bounds: coreCells(cells.grid, cellDev(atlas), view(atlas)),
        }
      : undefined,
    // Where the water's own part draws them they are not in the cells (river/).
    atlas.knobs.waterDetail &&
      !watered(atlas)?.lit({
        view: view(atlas),
        weather: { waterFeatures: !picture.programs?.lite },
        focused: isFocused(atlas.focus),
      }),
  );
  people.lifeShown = agents.length > 0 || !!crowdEvent;
  people.lifeAgents = eased;
  people.packedAgents = agents;
};
