import type {
  Atlas,
  FestiveTapKind,
  Interaction,
  SoundingAgent,
  Surroundings,
  WildCue,
} from '@atlas/renderer';
import { minutesOf, type RuntimeCityLife } from '@atlas/shared';
import { useEmojiStore } from '@/state/emoji';
import { isSearchIndexFile } from '../guards';
import { Accidents } from './accidents';
import { Alarms } from './alarms';
import { Bells } from './bells';
import { Blaze } from './fire';
import type { Site } from './grounds';
import { airOf, clearness } from './air';
import { calls, crowds, loopLevels, SHOT_GAIN, type Level, type LocalSounds } from './mix';
import { Player } from './player';
import {
  answer,
  buildingOf,
  byItself,
  fogHorn,
  landmarkSound,
  moodSound,
  type Answer,
} from './taps';
import { Branches } from './branches';
import { carryOf } from './carry';
import { Crews } from './crews';
import { Crickets } from './crickets';
import { Dogs, toldOf } from './dogs';
import { Whistles } from './whistles';
import { FestiveShots } from './festive';
import { Flasher } from './flasher';
import { Flights } from './flights';
import { Lots } from './lots';
import { Standstill } from './standstill';
import { Singers } from './singers';
import { Stranded } from './stranded';
import type { ShotName } from './synth';
import { Mass } from './mass';
import { Passing } from './passing';
import { CLOSE, Thunder } from './thunder';
import { clamp, closeness, fade, hearFrom, nearness } from './view';
import { Tarps } from './tarps';
import { TrainHorns } from './trains';
import { settingOf } from './travel';
import { Vendors } from './vendors';
import { Walkers } from './walkers';
import { awaited, Bats, Cues, Frogs, Hush, Swarms, type Cry } from './wild';

/** How often the sound follows the map, in ms. */
const TICK_MS = 250;
/** And how often for what must be heard as it is seen: frogs that croak, and a bump. */
const SOON_MS = 60;
/** How often it looks what stands around the visitor, for the echoes, in ms. */
const SETTING_MS = 1000;
/** No two calls start within this long of each other. */
const CALL_GAP_MS = 400;
/** A burst is heard if it broke this recently, s, and only this long after another, in ms. */
const BURST_AGE = 0.8;
const BURST_GAP_MS = { near: 700, far: 2500 };
/** What a click wakes stands out from the street around it. */
const TAP_GAIN = 1.6;
/** What drivers sound of their own accord: together no more often than `Standstill` lets them. */
const HORNS: ReadonlySet<ShotName> = new Set<ShotName>(['jeepHorn', 'tricycleHorn']);
/** Bubbles that show at once: more are seen, not heard. */
const MOODS_A_TICK = 2;
/** From this much fog on they only tap it (taps.ts `fogHorn`). */
const FOGGY = 0.15;
/** Whoever was clicked has answered: their bubble is silent for this long. */
const ANSWERED_MS = 3000;
/** What a click woke and the facts it opened are reported within this long of each other. */
const SAME_CLICK_MS = 1000;
/** As long as the longest verse of the carolers. */
const VERSE_MS = 6000;
/** Lit at a click, each for itself: many may be heard at once. */
const LIT: ReadonlySet<FestiveTapKind> = new Set([
  'river-candle',
  'street-candles',
  'undas-candle',
  'undas-flame',
]);
/** A school bell may ring this long after its time, min. */
const SCHOOL_BELL_MINUTES = 2;

/** Every city's searchable places, read once. */
const placesOf = new Map<string, Promise<Site[]>>();
function loadPlaces(city: string): Promise<Site[]> {
  let places = placesOf.get(city);
  if (!places) {
    places = readPlaces(city);
    places.catch(() => placesOf.delete(city));
    placesOf.set(city, places);
  }
  return places;
}

async function readPlaces(city: string): Promise<Site[]> {
  const response = await fetch(`/tiles/${city}.search-index.json`);
  const file: unknown = response.ok ? await response.json() : null;
  if (!isSearchIndexFile(file)) throw new Error(`no search index for ${city}`);
  return file.entries.flatMap((entry) =>
    'lng' in entry ? [{ id: entry.id, lng: entry.lng, lat: entry.lat }] : [],
  );
}

/**
 * Play what the view would sound like (SPEC.md §4 "Sound") until the returned function is called,
 * which also closes `context`.
 */
export function startSoundscape(
  atlas: Pick<Atlas, 'getSurroundings' | 'on'>,
  city: string,
  life:
    | Pick<
        RuntimeCityLife,
        'sounds' | 'schedules' | 'peddlers' | 'rhythm' | 'rhythm_days' | 'stalls'
      >
    | undefined,
  context: AudioContext,
): () => void {
  const player = new Player(context);
  const standstill = new Standstill();
  const { bells: ringing, market, ...timed } = life?.sounds ?? {};
  const local: LocalSounds = {
    ...timed,
    ...(life?.rhythm && { rhythm: life.rhythm }),
    ...(life?.rhythm_days && { rhythm_days: life.rhythm_days }),
    schedules: life?.schedules,
    mass: new Mass(),
    standstill,
    bellRingers: new Set(life?.peddlers?.filter((p) => p.call === 'bell').map((p) => p.id)),
    shouts: new Map(
      life?.peddlers?.flatMap(({ id, shout }) => (shout ? [[id, shout.join('-')]] : [])),
    ),
  };
  let bells: Bells | undefined;
  let stopped = false;
  if (ringing || market)
    loadPlaces(city)
      .then((places) => {
        if (stopped) return;
        const at = (ids: readonly string[]) => places.filter(({ id }) => ids.includes(id));
        // Where people are out for a walk, the stalls are no market that fills up.
        const crowds = life?.stalls?.filter((row) => row.spacing_m && row.shoppers && !('stroll' in row.shoppers)); // prettier-ignore
        if (market) local.markets = { sites: at(market.places), hours: market.hours, crowds };
        const towers = at(ringing?.places ?? []);
        if (!towers.length) return;
        local.churches = towers;
        bells = new Bells(towers);
      })
      .catch(() => {});

  let lastCall = -Infinity;
  /** The fireworks already heard, while they are still in the air. */
  let burst: ReadonlySet<number> = new Set();
  let lastBurst = -Infinity;
  const playBursts = (s: Surroundings, now: number) => {
    const fresh = s.bursts.find(({ id, age }) => age < BURST_AGE && !burst.has(id));
    if (fresh && now - lastBurst > (s.zoom < 16 ? BURST_GAP_MS.far : BURST_GAP_MS.near)) {
      lastBurst = now;
      player.play(
        'burst',
        {
          gain: SHOT_GAIN.burst * (0.3 + 0.7 * nearness(s.zoom)) * (0.5 + 0.5 * Math.random()),
          pan: 0.7 * Math.min(1, Math.max(-1, fresh.x)),
        },
        0.2 * Math.random(),
        0.8 + 0.4 * Math.random(),
      );
    }
    burst = new Set(s.bursts.map(({ id }) => id));
  };
  const worded = (name: Answer['name'], words?: string) =>
    words ? (`shout:${words}` as const) : name;
  /** Every vehicle keeps its own horn, and its pitch. Whoever has a throat is never quite the same. */
  const hornOf = (agent: SoundingAgent) =>
    agent.kind === 'vehicle' ? agent.inspectionId : undefined;
  const vary = (rate: number, who?: number) =>
    rate * (0.95 + 0.1 * (who === undefined ? Math.random() : (who * 0.618) % 1));
  const reply = (
    { name, words, rate = 1, gain = 1, after, seconds, from }: Answer,
    at: { lng: number; lat: number },
    s: Surroundings,
    who?: number,
    ended?: AbortSignal,
  ) => {
    // One that answers from off the screen is heard all the same.
    const near = from ? clamp(1 - hearFrom(s, from).meters / carryOf(name)) : 1;
    if (!near) return;
    void player.answer(
      worded(name, words),
      { gain: SHOT_GAIN[name] * TAP_GAIN * gain * near, pan: panOf(s, from ?? at), near },
      after,
      // A bell is cast to its note, and a verse is in the key of its song.
      name === 'bell' || name === 'carolVerse' ? rate : vary(rate, who),
      who,
      seconds,
      ended,
    );
  };
  const say = (
    { name, words, rate = 1, gain = 1, after, seconds }: Answer,
    level: Level,
    who?: number,
  ) => {
    const loud = SHOT_GAIN[name] * gain * level.gain;
    player.play(
      worded(name, words),
      { ...level, gain: loud },
      after,
      vary(rate, who),
      who,
      seconds,
    );
  };
  const panOf = (s: Surroundings, { lng, lat }: { lng: number; lat: number }) =>
    0.7 * hearFrom(s, { lng, lat }).pan;
  /** A click on a church rings its bell and opens its facts too, whichever is reported first. */
  let struck: { by: 'interact' | 'click'; at: number } | undefined;
  const alreadyStruck = (by: 'interact' | 'click') => {
    const now = performance.now();
    const already = !!struck && struck.by !== by && now - struck.at < SAME_CLICK_MS;
    struck = already ? undefined : { by, at: now };
    return already;
  };
  /** Until when the carolers sing for whoever clicked them. */
  let verseUntil = -Infinity;
  /** The song they are at, or were last. */
  let song: number | undefined;
  const answered = new Map<number, number>();
  /** Whether a kite flies loops that are heard (Interaction `reply.loops`). */
  let looping = false;
  const offInteract = atlas.on('interact', (tap: Interaction) => {
    const s = atlas.getSurroundings();
    const sounds = answer(tap, local, s);
    if (!sounds.length) return;
    const unasked = byItself(tap);
    if (unasked) {
      // Nobody clicked: it is heard from where it stands.
      const near = closeness(hearFrom(s, tap), carryOf(unasked));
      const gain = nearness(s.zoom) * fade(near);
      if (gain > 0) for (const sound of sounds) say(sound, { gain, near, pan: panOf(s, tap) });
      return;
    }
    // Its first stroke may have been heard, and rings on.
    const struckAlready = tap.kind === 'bell' && alreadyStruck('interact');
    if (struckAlready) sounds.shift();
    // Pressed again before it could change, it still changes.
    const goesOn = struckAlready || (tap.kind === 'signal' && tap.went === 'busy');
    let who: number | undefined;
    let whom: string | number | undefined;
    if (tap.kind === 'agent') {
      const { kind, kite, line, inspectionId: id, drawSeed } = tap.agent;
      if (kind === 'bird' && !kite && !line && !flights.answers(performance.now() / 1000)) return;
      if (id !== undefined) answered.set(id, performance.now());
      // Birds, kites and their children go by the seed they are drawn by, which is below zero.
      const drawn = drawSeed === undefined ? undefined : Math.abs(drawSeed);
      whom = id ?? (drawn && `drawn/${drawn}`);
      // Whoever may be poked again has one voice, too.
      who = tap.reply ? (id ?? drawn) : hornOf(tap.agent);
    } else if ('feature' in tap) whom = buildingOf(tap.feature);
    // A lamp that is off doesn't hum on, nor one on a block that has just gone dark.
    else if (tap.kind === 'lamp' || tap.kind === 'outage') whom = 'power';
    else if (tap.kind === 'signal') whom = 'signal';
    // Nor does a choir or a band start over itself; of what is lit, each has its own flame.
    else if (tap.kind === 'festive' && !LIT.has(tap.of)) whom = `festive/${tap.of}`;
    // Another cloud opens while the air of the last still moves.
    else if (tap.kind === 'cloud' || tap.kind === 'falls') whom = tap.kind;
    // While they rest a hen only clucks, and leaves alone the rooster she has just woken.
    else if (tap.kind === 'crow')
      whom = `${tap.after === undefined && tap.who !== 'rooster' ? 'cluck' : 'crow'}/${tap.seed}`;
    // Nobody speaks over themselves.
    const ended = whom === undefined ? undefined : player.answerOf(whom, goesOn);
    for (const sound of sounds) {
      let its = sound.who ?? who;
      if (sound.name === 'carolVerse') {
        its = player.takeOf('caroling') ?? song;
        verseUntil = performance.now() + VERSE_MS;
      }
      const { from, by = from && `crow/${its}` } = sound;
      // An answer counts as the last of its kind, so no other follows right after it.
      cues.spaced(sound.name, performance.now() / 1000);
      const loops = sound.name === 'kiteLoop';
      looping ||= loops;
      // A kite still flies the loop before, which one more click doesn't end.
      const until = by ? player.answerOf(by) : loops ? player.answerOf('kiteLoop', true) : ended;
      reply(sound, tap, s, its, until);
    }
  });
  const offClick = atlas.on('click', ({ feature, lngLat: [lng, lat] }) => {
    const sound = feature && landmarkSound(feature, life?.sounds);
    if (!sound) return;
    const s = atlas.getSurroundings();
    if (sound.name === 'bell' && (s.past || alreadyStruck('click'))) return;
    reply(sound, { lng, lat }, s, undefined, player.answerOf(buildingOf(feature)));
  });
  /** The bubbles already heard, while they show. */
  let moods: ReadonlySet<string> = new Set();
  const walkers = new Walkers();
  const branches = new Branches();
  const stranded = new Stranded();
  const flights = new Flights();
  const flasher = new Flasher();
  const vendors = new Vendors();
  const crews = new Crews();
  const whistles = new Whistles();
  const accidents = new Accidents();
  const festivities = new FestiveShots();
  const lots = new Lots();
  const tarps = new Tarps();
  const blaze = new Blaze();
  const thunder = new Thunder();
  const trains = new TrainHorns();
  /** When the place around the visitor was last looked at, ms. */
  let placedAt = -Infinity;
  const offRain = atlas.on('mountainrainchange', (now) => thunder.rainOnMountain(now));
  const passing = new Passing();
  const bats = new Bats();
  const swarms = new Swarms();
  const frogs = new Frogs();
  const hush = new Hush();
  const crickets = new Crickets();
  const dogs = new Dogs();
  const alarms = new Alarms();
  const singers = new Singers();
  const cry = ({ name, level, rate, who, delay }: Cry) =>
    player.play(name, level, delay, rate, who);
  let frogsAbout = false;
  const playFrogs = () => {
    if (!frogsAbout || !player.running) return;
    frogs.step(atlas.getSurroundings(), performance.now() / 1000).forEach(cry);
  };
  const playAccidents = (s: Surroundings, now: number) => {
    const { skids } = accidents;
    for (const { name, level, rate, who } of accidents.step(s, now)) {
      const until = name === 'skid' ? player.answerOf('skid') : undefined;
      player.play(name, level, 0, rate, who, undefined, until);
    }
    // The bump follows so soon that it would be late if it was only made then.
    if (accidents.skids) player.prepare('bump');
    // Tires that stand are silent, however late their screech came in.
    else if (skids) player.answerOf('skid');
  };
  /** It only looks this often from the first screech until all is silent. */
  const playBump = () => {
    if (accidents.skids && player.running)
      playAccidents(atlas.getSurroundings(), performance.now() / 1000);
  };
  const cues = new Cues();
  const offCue = atlas.on('cue', (cue: WildCue) => {
    if (!player.running && !cue.asked) return;
    const heard = cues.hear(atlas.getSurroundings(), cue, performance.now() / 1000);
    if (!heard) return;
    if (!cue.asked) return cry(heard);
    // As any answer to a click, which may be the very one that lets the page make sound.
    const { name, level, rate } = heard;
    void player.answer(name, { ...level, gain: level.gain * TAP_GAIN }, 0, rate);
  });
  const playMoods = (s: Surroundings, now: number) => {
    for (const [id, at] of answered) if (now - at > ANSWERED_MS) answered.delete(id);
    const showing = new Set<string>();
    let played = 0;
    if (!useEmojiStore.getState().enabled) return;
    for (const agent of s.agents) {
      const sound = moodSound(agent);
      // A train's horn is heard where it is blown (trains.ts), and so are dogs at night (dogs.ts).
      if (!sound || !agent.emoji || agent.kind === 'train') continue;
      showing.add(agent.emoji.id);
      if (toldOf(s, agent)) continue;
      if (moods.has(agent.emoji.id) || played >= MOODS_A_TICK) continue;
      if (agent.inspectionId !== undefined && answered.has(agent.inspectionId)) continue;
      const near = closeness(hearFrom(s, agent), carryOf(sound.name));
      const gain = nearness(s.zoom) * fade(near);
      if (gain < 0.05) continue;
      if (agent.kind === 'vehicle' && !standstill.honks(now / 1000)) continue;
      played++;
      const horn = agent.kind === 'vehicle' && agent.emoji.mood === 'honk';
      for (const part of horn && s.fog > FOGGY ? fogHorn(sound) : [sound])
        say(part, { gain, near, pan: panOf(s, agent) }, hornOf(agent));
    }
    moods = showing;
  };
  /** The school bell time already rung, until its minutes pass. */
  let schoolRung: string | undefined;
  const playSchoolBell = (s: Surroundings) => {
    const school = life?.schedules?.school;
    const time =
      !s.past &&
      !s.replay &&
      school?.weekdays.includes(s.weekday) &&
      [school.in, school.out].find((at) => {
        const since = s.minutes - minutesOf(at);
        return since >= 0 && since < SCHOOL_BELL_MINUTES;
      });
    if (!time) schoolRung = undefined;
    else if (time !== schoolRung && s.zoom >= 16 && (s.nearby.building_school?.share ?? 0) > 0.01) {
      schoolRung = time;
      player.play('schoolBell', { gain: SHOT_GAIN.schoolBell * nearness(s.zoom), pan: 0 });
    }
  };
  const tick = () => {
    const s = atlas.getSurroundings();
    // The last one may have jumped out of sight just now.
    frogsAbout = s.watched && (s.frogs.count > 0 || s.frogs.hops.length > 0);
    if (!s.watched) {
      player.suspend();
      return;
    }
    if (!player.running) {
      // Browsers let a page make sound only after a click or a key. When the choice was saved on
      // an earlier visit, that is the first one on the map (`unlock`).
      if (navigator.userActivation?.hasBeenActive) void player.resume();
      return;
    }
    // Whatever loops a kite had yet to fly end as it comes down.
    if (looping && !s.agents.some(({ kite }) => kite && !kite.held && !kite.loose)) {
      player.answerOf('kiteLoop');
      looping = false;
    }
    const now = performance.now();
    standstill.step(s, now / 1000);
    const heard = crowds(s, local);
    const hushed = hush.step(s.frogs.hush, now / 1000);
    const pitches = passing.step(s, now / 1000, heard.values());
    const singing = crickets.step(s, now / 1000);
    const levels = loopLevels(s, local, heard, now / 1000, hushed, singing, pitches);
    // While the carolers sing their verse for whoever asked, they don't go on beside it.
    const carol = levels.get('caroling');
    if (carol && now < verseUntil) levels.set('caroling', { ...carol, gain: 0.15 * carol.gain });
    player.setLoops(levels, now);
    song = player.takeOf('caroling') ?? song;
    if (song !== undefined) player.prepareFor('carolVerse', song);
    // There is only one midnight to roar at.
    if (s.festive.some(({ of }) => of === 'new-year-count')) player.prepare('newYearRoar');
    if (now - placedAt > SETTING_MS) {
      placedAt = now;
      player.setSetting(settingOf(s));
    }
    player.setAir(clearness(nearness(s.zoom), airOf(s, local)));
    for (const { name, level, delay, rate, take } of walkers.step(
      s,
      now / 1000,
      TICK_MS / 1000,
      local,
    ))
      player.play(name, level, delay, rate, take);
    for (const { name, level, delay, rate } of flights.step(s, now / 1000))
      player.play(name, level, delay, rate);
    branches.step(s).forEach(cry);
    stranded.step(s, now / 1000).forEach(cry);
    for (const { take, delay, level } of flasher.step(s, now / 1000, TICK_MS / 1000))
      player.play('flasher', level, delay, 1, take);
    for (const { sound, level, who } of vendors.step(s, now / 1000, local, answered))
      say(sound, level, who);
    crews.step(s, now / 1000).forEach(cry);
    whistles.step(s, now / 1000).forEach(cry);
    // The first blast comes as they raise a hand, and would come late otherwise.
    for (const [name, who] of whistles.ready) player.prepareFor(name, who);
    playAccidents(s, now / 1000);
    festivities.step(s, now / 1000).forEach(cry);
    lots.step(s, now / 1000).forEach(cry);
    // A bolt right here cracks at once, so what it plays must be there.
    if (s.strike) for (const name of CLOSE) player.prepare(name, true);
    for (const { name, level, rate } of tarps.step(s, now / 1000, TICK_MS / 1000))
      player.play(name, { ...level, gain: level.gain * SHOT_GAIN[name] }, 0, rate);
    blaze.step(s, now / 1000).forEach(cry);
    // Whoever looks away before it comes doesn't hear it later.
    for (const { name, level, delay, rate, take } of thunder.step(s))
      player.play(
        name,
        level,
        delay,
        rate,
        take,
        undefined,
        player.answerOf(s.strike ? `strike ${s.strike.id}` : 'mountain', true),
      );
    bats.step(s, now / 1000).forEach(cry);
    // Made ahead of time, or a half of the first split would be heard late.
    if (s.swarms.length) player.prepare('flockRush', true);
    for (const name of awaited(s)) player.prepare(name);
    swarms.step(s, now / 1000).forEach(cry);
    playBursts(s, now);
    playMoods(s, now);
    playSchoolBell(s);
    for (const { delay, rate, who, ...level } of (!s.past &&
      !s.replay &&
      bells?.step(s, now, TICK_MS)) ||
      [])
      player.play('bell', level, delay, rate, who);
    // Their first strokes would come late otherwise.
    if (bells?.near) player.prepare('bell');
    trains.step(s, now, TICK_MS).forEach(cry);
    dogs.step(s, now, TICK_MS).forEach(cry);
    const { bars, ended } = alarms.step(s, now / 1000, TICK_MS / 1000, answered);
    // It ends in the middle of a bar; the visitor's click has ended it by then, with a chirp.
    for (const id of ended) if (!answered.has(id)) player.answerOf(id);
    for (const { name, level, delay, rate, who, whose } of bars)
      player.play(name, level, delay, rate, who, undefined, player.answerOf(whose, true));
    const all = calls(s, local, heard);
    singers.step(s, now / 1000, all).forEach(cry);
    for (const call of all) {
      const { name } = call;
      if (now - lastCall < CALL_GAP_MS) break;
      if (Math.random() >= (singers.begins(call) * TICK_MS) / 60_000) continue;
      if (HORNS.has(name) && !standstill.honks(now / 1000)) continue;
      if (!cues.spaced(name, now / 1000)) continue;
      lastCall = now;
      cry(singers.begin(s, call, now / 1000, (one) => player.pick(one)));
    }
  };
  const unlock = () => void player.resume();
  const gestures = ['pointerup', 'click', 'keydown'] as const;
  for (const gesture of gestures) window.addEventListener(gesture, unlock);
  // The first tick waits its turn: an error in it here would leave nobody able to stop the rest.
  const timers = [
    window.setInterval(tick, TICK_MS),
    window.setInterval(playFrogs, SOON_MS),
    window.setInterval(playBump, SOON_MS),
  ];
  return () => {
    stopped = true;
    offInteract();
    offClick();
    offCue();
    offRain();
    for (const timer of timers) window.clearInterval(timer);
    for (const gesture of gestures) window.removeEventListener(gesture, unlock);
    player.close();
  };
}
