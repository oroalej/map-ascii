import { brightness } from './air';
import { Balance, HELD, leads } from './balance';
import type { Level } from './mix';
import { load, PAD, recordingsOf } from './recordings';
import {
  SOUND_RATE,
  synthesize,
  type LoopName,
  type ShotName,
  type SoundName,
  type Worded,
} from './synth';
import { blur, createSpace } from './space';
import { GRUMBLERS, KEPT, PARTS, SUNG, takesOf } from './takes';
import { NOWHERE, placed, type Setting } from './travel';
import { clamp } from './view';
import { Wander } from './wander';

const MASTER_GAIN = 1.6;
/** Seconds a loop takes to follow its level. */
const FOLLOW = 0.4;
/** Seconds to fade everything out, so that stopping doesn't click. */
const FADE = 0.02;
/** What is kept of the sounds that were made, in samples (40 MB). The ones not used for longest go. */
const KEEP = 10_000_000;
/** Before a recording that didn't load is tried again. */
const RETRY_MS = 30_000;
/** What is sung once through fades from this long before its end, s, this fast. */
const LAST_BREATH = { from: 0.6, ease: 0.15 } as const;
/** A silent loop is let go after this long. */
const LET_GO_MS = 4000;
/** A sound that was still being made when it was due plays if it is no later than this. */
const LATE_MS = 1500;
/** Shots sounding at once: more are dropped, but for what leads (balance.ts). Four churches that ring are up to fifteen of them. */
const MAX_SHOTS = 24;
/** Whose last answers can still be ended. The ones before those are over, or as good as. */
const MAX_ANSWERS = 12;
/** How fast everything else dips under a sound that leads (balance.ts), and comes back, s. */
const DIP = { down: 0.05, up: 0.4 } as const;
/** So far ahead that is set, s: well past the next time `setLoops` is called. */
const DIPS_AHEAD = 0.6;
/** Seconds after which another take of a loop comes in, over so many: the next car, other drops. */
const CHANGE_AFTER = [14, 32] as const;
const CHANGE_EASE = 2.4;
/** Two takes that meet are together as loud as each of them is by itself. */
const COMES = Float32Array.from({ length: 33 }, (_, i) => Math.sin((i / 32) * (Math.PI / 2)));
const GOES = COMES.slice().reverse();
/** The same for the next part of a tune: laps, and seconds to hide the seam. */
const PART_LAPS = 2;
const PART_EASE = 0.02;
/** Loops with a tune or a beat, whose pitch must not drift. */
export const STEADY: ReadonlySet<LoopName> = new Set([
  'carnival',
  'musicBox',
  'drums',
  'crossingBell',
  'hymn',
  'videoke',
  'television',
  'march',
  'marching',
  'devotees',
  'beeper',
  'paradeCadence',
  'bandHymn',
  'peal',
  'caroling',
  'pastoras',
  'nightGuitar',
  'corps',
  'tambol',
  'eveningShow',
  ...SUNG,
]);
/** Loops of one tempo, a whole number of beats long each: started on the beat, they keep step. */
const IN_STEP: ReadonlySet<LoopName> = new Set(['march', 'marching', 'drums', 'paradeCadence']);

/**
 * Loops that stand around the visitor: one take to the left and another to the right, this far, and the
 * closer together the farther off they are.
 */
const AROUND: ReadonlySet<LoopName> = new Set([
  'leaves',
  'grass',
  'rice',
  'hedge',
  'flock',
  'rain',
  'drizzle',
  'downpour',
  'tinRoof',
  'tinDrops',
  'rainLeaves',
  'rainStreet',
  'wind',
  'gale',
  'crickets',
  'cicadas',
  'frogs',
  'crowd',
  'throng',
  'market',
]);
const APART = 0.75;

/**
 * How far a loop strays from its pitch and its loudness, and over how many s: nothing alive does the
 * same thing twice, and the ear must not find where it begins again.
 */
const STRAYS = { pitch: [0.012, 6], level: [0.13, 8] } as const;

/**
 * What tall buildings throw back: after so many s, how loud, and from which side. The last of it goes
 * round again, softer each time, and always without its bright end.
 */
const ECHO = {
  walls: [
    { after: 0.13, gain: 0.42, pan: -0.7 },
    { after: 0.24, gain: 0.3, pan: 0.7 },
    { after: 0.41, gain: 0.2, pan: -0.3 },
  ],
  again: 0.35,
  below: 2200,
} as const;

/** The weather itself, which nothing muffles. */
const OPEN: ReadonlySet<SoundName> = new Set([
  'rain',
  'drizzle',
  'downpour',
  'tinRoof',
  'tinDrops',
  'rainLeaves',
  'rainWater',
  'rainStreet',
  'wind',
  'heights',
  'gale',
  'leaves',
  'grass',
  'rice',
  'hedge',
  'thunder',
  'thunderclap',
  'farThunder',
  'thunderTail',
]);

type Samples = Float32Array<ArrayBuffer>;
/** One take, ready to play. A lap of it, if it is a loop, begins at `from` and lasts `lap` seconds. */
type Take = {
  buffer: AudioBuffer;
  from: number;
  lap: number;
  /** Made in the place of a recording that didn't load: when to try that again, ms. */
  retry?: number | undefined;
};
type Ready = (made: Take) => void;
/** How many takes there are to choose from: recordings, or else the ones that are made. */
const countOf = (name: SoundName) => recordingsOf(name)?.length ?? takesOf(name);
type Channel = {
  gain: GainNode;
  pan: StereoPannerNode;
  /** Takes the bright end off what is far. */
  far: BiquadFilterNode;
  /** How much of it the air blurs (space.ts), if any. */
  blurred?: GainNode;
};
/** One take of a loop, sounding. */
type Turn = {
  take: number;
  source: AudioBufferSourceNode;
  ease: GainNode;
  /** When the next take is due, s. */
  until: number;
  /** When its first lap began, s, and how long a lap is. */
  from: number;
  lap: number;
  /** The take before, which is heard until then. */
  before: number | undefined;
  /** When it is over, s, if it isn't to go on (`Level.ending`). */
  over?: number;
};

/**
 * Gets each take of a sound once, when it is first wanted: a recording is loaded, and what has none,
 * or can't be loaded, is made, in a worker where there is one.
 */
class SoundBank {
  private readonly buffers = new Map<string, Take>();
  private kept = 0;
  private readonly waiting = new Map<string, { name: SoundName; take: number; ready: Ready[] }>();
  /** Which of them are being made, not loaded. */
  private readonly making = new Set<string>();
  private worker: Worker | undefined;
  private closed = false;

  constructor(private readonly context: BaseAudioContext) {
    try {
      this.worker = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({
        data,
      }: MessageEvent<{ name: SoundName; take: number; samples: Samples }>) =>
        this.unpack(data.name, data.take, data.samples);
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = undefined;
        for (const [key, { name, take }] of this.waiting)
          if (this.making.has(key)) this.make(name, take);
      };
    } catch {
      // No module workers here: sounds are made on this thread, between frames.
    }
  }

  /** The take, if it is here; `ready` hears of it otherwise. */
  get(name: SoundName, take: number, ready?: Ready): Take | undefined {
    const key = `${name}/${take}`;
    const made = this.buffers.get(key);
    if (made) {
      this.buffers.delete(key);
      if (made.retry === undefined || performance.now() < made.retry) {
        // To the end of the line.
        this.buffers.set(key, made);
        return made;
      }
      this.kept -= made.buffer.length;
    }
    const waiting = this.waiting.get(key);
    if (waiting) {
      if (ready) waiting.ready.push(ready);
    } else {
      this.waiting.set(key, { name, take, ready: ready ? [ready] : [] });
      const recording = recordingsOf(name)?.[take];
      if (!recording) this.make(name, take);
      else
        load(name, take).then(
          (buffer) => {
            const lap = recording[1];
            this.made(name, take, buffer, lap ? PAD : 0, lap);
          },
          () => this.make(name, take),
        );
    }
  }

  private make(name: SoundName, take: number) {
    if (this.closed) return;
    this.making.add(`${name}/${take}`);
    if (this.worker) this.worker.postMessage({ name, take });
    else setTimeout(() => this.unpack(name, take, synthesize(name, take) as Samples));
  }

  private unpack(name: SoundName, take: number, samples: Samples) {
    this.making.delete(`${name}/${take}`);
    const buffer = this.context.createBuffer(1, samples.length, SOUND_RATE);
    buffer.copyToChannel(samples, 0);
    const missed = recordingsOf(name)?.[take] !== undefined;
    this.made(name, take, buffer, 0, undefined, missed ? performance.now() + RETRY_MS : undefined);
  }

  private made(
    name: SoundName,
    take: number,
    buffer: AudioBuffer,
    from = 0,
    lap?: number,
    retry?: number,
  ) {
    const key = `${name}/${take}`;
    const waiting = this.waiting.get(key);
    if (!waiting) return;
    this.waiting.delete(key);
    const made = { buffer, from, lap: lap ?? buffer.duration, retry };
    this.buffers.set(key, made);
    this.kept += buffer.length;
    for (const [oldest, { buffer: old }] of this.buffers) {
      if (this.kept <= KEEP) break;
      this.buffers.delete(oldest);
      this.kept -= old.length;
    }
    for (const ready of waiting.ready) ready(made);
  }

  close() {
    this.closed = true;
    this.worker?.terminate();
    this.waiting.clear();
    this.buffers.clear();
  }
}

/** Every loop with its level, and the ones all around twice: once for each side. */
function* sides(
  levels: ReadonlyMap<LoopName, Level>,
): Generator<[name: LoopName, level: Level, side: string]> {
  for (const [name, level] of levels) {
    if (!AROUND.has(name)) {
      yield [name, level, ''];
      continue;
    }
    // Two of them are as loud as one was.
    const gain = level.gain * Math.SQRT1_2;
    const apart = APART * (level.near ?? 1);
    for (const [side, away] of [
      ['<', -apart],
      ['>', apart],
    ] as const)
      yield [
        name,
        {
          ...level,
          ...{ gain, pan: clamp(level.pan + away, -1, 1) },
          ...(side === '>' && level.right !== undefined && { take: level.right }),
        },
        side,
      ];
  }
}

/** Plays loops at set levels and single sounds over them. */
export class Player {
  private readonly bank: SoundBank;
  private readonly out: GainNode;
  /** What everything but the weather is heard through. */
  private readonly air: BiquadFilterNode;
  /** The ways into those two for all that doesn't lead, and for the tail of all that is far. */
  private readonly beds: { out: GainNode; air: GainNode };
  private readonly balance = new Balance();
  /** What they dip to, and when: the first is where they are, or were last. */
  private dips = [{ at: 0, level: 1 }];
  private readonly loops = new Map<
    string,
    Channel & { turn: Turn; pitch: Wander; level: Wander; quietSince: number | null }
  >();
  /** The take of each sound that plays next, and the ones that were last, the newest at the end. */
  private readonly takes = new Map<SoundName, number>();
  private readonly lately = new Map<SoundName, readonly number[]>();
  private readonly shots = new Set<AudioNode>();
  private setting: Setting = NOWHERE;
  /** Into the echo between the buildings, once there has been any. */
  private echo: AudioNode | undefined;
  /** Into the air that blurs what is far, once anything was. */
  private space: AudioNode | undefined;
  /** What ends the last answer of each one who gave any. */
  private readonly answers = new Map<string | number, AbortController>();

  /** Fading out, to suspend or close the context after. */
  private resting: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly context: AudioContext) {
    this.bank = new SoundBank(context);
    const master = this.context.createGain();
    master.gain.value = MASTER_GAIN;
    // Keeps a busy street in a storm from clipping.
    const limiter = this.context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 10;
    limiter.ratio.value = 8;
    master.connect(limiter).connect(this.context.destination);
    this.out = master;
    this.air = this.context.createBiquadFilter();
    this.air.type = 'lowpass';
    this.air.frequency.value = 18_000;
    this.air.connect(master);
    this.beds = { out: this.context.createGain(), air: this.context.createGain() };
    this.beds.out.connect(master);
    this.beds.air.connect(this.air);
  }

  /** False until the browser lets the page make sound: after the visitor's first click or key. */
  get running() {
    return this.context.state === 'running' && this.resting === undefined;
  }

  async resume() {
    if (this.running || this.context.state === 'closed') return;
    clearTimeout(this.resting);
    this.resting = undefined;
    this.out.gain.setTargetAtTime(MASTER_GAIN, this.context.currentTime, FADE);
    await this.context.resume().catch(() => {});
  }

  suspend() {
    // Or the rest of an answer would sound when the map is back.
    for (const answer of this.answers.values()) answer.abort();
    this.answers.clear();
    if (this.running) this.rest(() => this.context.suspend());
  }

  private rest(then: () => Promise<void>) {
    clearTimeout(this.resting);
    this.out.gain.setTargetAtTime(0, this.context.currentTime, FADE);
    this.resting = setTimeout(() => {
      this.resting = undefined;
      then().catch(() => {});
    }, FADE * 5000);
  }

  /** Have it made ahead of time: the take that is up, or `all`, if several are to sound at once. */
  prepare(name: SoundName, all = false) {
    const count = countOf(name);
    const first = this.next(name);
    for (let i = 0; i < (all ? count : 1); i++) this.bank.get(name, (first + i) % count);
  }

  /** The take that is up, for somebody who will call with it more than once, and the next made. */
  pick(name: ShotName): number {
    const take = this.next(name);
    this.played(name, take);
    this.prepare(name);
    return take;
  }

  /** Have the one that is always `who`'s made ahead of time. */
  prepareFor(name: SoundName, who: number) {
    this.bank.get(name, who % countOf(name));
  }

  /** Which take of a loop is heard, while it is. */
  takeOf(name: LoopName): number | undefined {
    const turn = this.loops.get(name)?.turn;
    // The next part of a tune is up well before it starts.
    return turn && turn.from > this.context.currentTime ? turn.before : turn?.take;
  }

  /** The take that is up: any at first, and then one that hasn't been heard for longest, or nearly. */
  private next(name: SoundName): number {
    let take = this.takes.get(name);
    if (take === undefined) {
      take = Math.floor(Math.random() * countOf(name));
      this.takes.set(name, take);
    }
    return take;
  }

  /** Of many takes, none comes again before half of the others had their turn. */
  private played(name: SoundName, take: number) {
    const count = countOf(name);
    if (count < 2) return;
    const lately = [...(this.lately.get(name) ?? []), take].slice(-Math.ceil((count - 1) / 2));
    this.lately.set(name, lately);
    const rested = Array.from({ length: count }, (_, i) => i).filter((i) => !lately.includes(i));
    this.takes.set(name, rested[Math.floor(Math.random() * rested.length)]!);
  }

  /** What plays a take, round and round if it `loops`. */
  private source({ buffer, from, lap }: Take, loops: boolean): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = loops;
    source.loopStart = from;
    source.loopEnd = from + lap;
    return source;
  }

  /** `goesOn`: it may come nearer, or go away, while it is heard. */
  private channel(
    name: SoundName,
    { gain, pan, near }: Level,
    inFull = false,
    goesOn = false,
  ): Channel {
    const gainNode = this.context.createGain();
    gainNode.gain.value = gain;
    const panNode = this.context.createStereoPanner();
    panNode.pan.value = pan;
    const far = this.context.createBiquadFilter();
    far.type = 'lowpass';
    far.frequency.value = brightness(near);
    const { out, air } = inFull ? { out: this.out, air: this.air } : this.beds;
    far
      .connect(gainNode)
      .connect(panNode)
      .connect(OPEN.has(name) ? out : air);
    const blurs = blur(near, this.setting.open);
    if (OPEN.has(name) || !(blurs || goesOn)) return { gain: gainNode, pan: panNode, far };
    const blurred = this.context.createGain();
    blurred.gain.value = blurs;
    panNode.connect(blurred).connect(this.around());
    return { gain: gainNode, pan: panNode, far, blurred };
  }

  /** Start this take of a loop, in the place of `last`. */
  private turn(name: LoopName, take: number, made: Take, into: AudioNode, last?: Turn): Turn {
    this.played(name, take);
    const time = this.context.currentTime;
    const { lap } = made;
    const part = PARTS.has(name);
    const seconds = part ? PART_EASE : CHANGE_EASE;
    let at = time;
    let offset = Math.random() * lap;
    if (last && part) {
      // On the beat, where the last take's lap ends.
      at = last.from + Math.ceil((time + 0.1 - last.from) / last.lap) * last.lap;
      offset = 0;
    } else if (IN_STEP.has(name)) offset = time % lap;
    else if (part || KEPT.has(name) || SUNG.has(name)) offset = 0;
    if (last) {
      if (part) last.ease.gain.setTargetAtTime(0, at, seconds);
      else last.ease.gain.setValueCurveAtTime(GOES, at, seconds);
      last.source.stop(at + (part ? 8 : 1) * seconds);
    }
    const source = this.source(made, true);
    const ease = this.context.createGain();
    ease.gain.value = last ? 0 : 1;
    if (last && part) ease.gain.setTargetAtTime(1, at, seconds);
    else if (last) ease.gain.setValueCurveAtTime(COMES, at, seconds);
    source.connect(ease).connect(into);
    source.onended = () => ease.disconnect();
    source.start(at, made.from + offset);
    const from = at - offset;
    let until = Infinity;
    if (countOf(name) > 1 && part) until = from + (PART_LAPS - 0.5) * lap;
    else if (countOf(name) > 1 && !KEPT.has(name) && !SUNG.has(name))
      until = at + CHANGE_AFTER[0] + Math.random() * (CHANGE_AFTER[1] - CHANGE_AFTER[0]);
    return { take, source, ease, until, from, lap, before: last?.take };
  }

  /** Let through what is below `cutoff` Hz (air.ts `clearness`). */
  setAir(cutoff: number) {
    this.air.frequency.setTargetAtTime(cutoff, this.context.currentTime, FOLLOW);
  }

  /** What the place the visitor is at does to single sounds. */
  setSetting(setting: Setting) {
    this.setting = setting;
  }

  private echoes(): AudioNode {
    if (this.echo) return this.echo;
    const into = this.context.createBiquadFilter();
    into.type = 'lowpass';
    into.frequency.value = ECHO.below;
    for (const [i, { after, gain, pan }] of ECHO.walls.entries()) {
      const delay = this.context.createDelay(1);
      delay.delayTime.value = after;
      const back = this.context.createGain();
      back.gain.value = gain;
      const side = this.context.createStereoPanner();
      side.pan.value = pan;
      into.connect(delay).connect(back).connect(side).connect(this.air);
      if (i < ECHO.walls.length - 1) continue;
      const again = this.context.createGain();
      again.gain.value = ECHO.again;
      delay.connect(again).connect(into);
    }
    return (this.echo = into);
  }

  private around(): AudioNode {
    if (this.space) return this.space;
    const space = createSpace(this.context);
    space.connect(this.beds.air);
    return (this.space = space);
  }

  /** Have all else dip under what leads now or soon, on the beat, and come back after it. */
  private dip() {
    const time = this.context.currentTime;
    let { level } = this.dips.filter(({ at }) => at <= time).at(-1) ?? this.dips[0]!;
    const coming = this.balance.dips(time, time + DIPS_AHEAD);
    // Nothing leads, or has just now.
    if (level === 1 && this.dips.length === 1 && coming.every((dip) => dip.level === 1)) return;
    this.dips = [{ at: time, level }];
    const gains = [this.beds.out.gain, this.beds.air.gain];
    for (const gain of gains) gain.cancelScheduledValues(time);
    for (const dip of coming) {
      if (dip.level === level) continue;
      const ease = dip.level < level ? DIP.down : DIP.up;
      for (const gain of gains) gain.setTargetAtTime(dip.level, dip.at, ease);
      level = dip.level;
      this.dips.push(dip);
    }
  }

  /** Bring every loop to its level among the others; the ones left out fade away. */
  setLoops(levels: ReadonlyMap<LoopName, Level>, now: number) {
    const time = this.context.currentTime;
    const heard = new Set<string>();
    this.dip();
    for (const [name, level, side] of sides(this.balance.loops(levels))) {
      const { gain, pan, near, rate = 1, ending, pitch } = level;
      const key = `${name}${side}`;
      let loop = this.loops.get(key);
      if (loop?.turn.over !== undefined && time > loop.turn.over) {
        loop.pan.disconnect();
        this.loops.delete(key);
        loop = undefined;
      }
      heard.add(key);
      const take = level.take ?? this.next(name);
      if (!loop) {
        const made = this.bank.get(name, take);
        if (!made || ending) continue;
        // What is all around begins on both sides at once, with two takes if there are.
        const right = side === '<' ? (level.right ?? (take + 1) % countOf(name)) : undefined;
        if (right !== undefined && !this.bank.get(name, right)) continue;
        if (side === '>' && !this.loops.has(`${name}<`)) continue;
        const channel = this.channel(name, { ...level, gain: 0 }, HELD.has(name), true);
        loop = {
          ...channel,
          turn: this.turn(name, take, made, channel.far),
          pitch: new Wander(...STRAYS.pitch),
          level: new Wander(...STRAYS.level),
          quietSince: null,
        };
        this.loops.set(key, loop);
        if (right !== undefined) this.takes.set(name, right);
      } else if (time > loop.turn.until && level.take !== loop.turn.take) {
        const made = this.bank.get(name, take);
        if (made) loop.turn = this.turn(name, take, made, loop.far, loop.turn);
      }
      if (ending && loop.turn.over === undefined) {
        const { from, lap, source, ease } = loop.turn;
        loop.turn.over = from + Math.ceil((time - from) / lap) * lap;
        const last = Math.max(time, loop.turn.over - LAST_BREATH.from);
        ease.gain.setTargetAtTime(0, last, LAST_BREATH.ease);
        source.stop(loop.turn.over);
      }
      loop.quietSince = null;
      const steady = STEADY.has(name);
      const swell = steady || HELD.has(name) ? 1 : 1 + loop.level.step(time);
      loop.gain.gain.setTargetAtTime(gain * swell, time, FOLLOW);
      loop.blurred?.gain.setTargetAtTime(blur(near, this.setting.open), time, FOLLOW);
      loop.pan.pan.setTargetAtTime(pan, time, FOLLOW);
      loop.far.frequency.setTargetAtTime(brightness(near), time, FOLLOW);
      if (steady) continue;
      loop.turn.source.playbackRate.setTargetAtTime(
        (pitch ?? rate) * (1 + loop.pitch.step(time)),
        time,
        pitch === undefined && level.rate !== undefined ? 1 : FOLLOW,
      );
    }
    for (const [key, loop] of this.loops) {
      if (heard.has(key)) continue;
      if (loop.quietSince === null) {
        loop.quietSince = now;
        loop.gain.gain.setTargetAtTime(0, time, FOLLOW);
      } else if (now - loop.quietSince > LET_GO_MS) {
        loop.turn.source.stop();
        loop.pan.disconnect();
        this.loops.delete(key);
      }
    }
  }

  /**
   * Play a sound once, `delay` seconds from now: the next take of it, or the one that is always
   * `who`'s. Given `seconds`, it goes on that long, over and over if need be, and is cut short, as
   * it is once `ended`, and then it doesn't start any more either. How loud it is among the others,
   * and whether it is heard at all, is up to `Balance`, unless the visitor `wanted` it.
   */
  play(
    name: ShotName | Worded,
    level: Level,
    delay = 0,
    rate = 1,
    who?: number,
    seconds?: number,
    ended?: AbortSignal,
    wanted = false,
  ) {
    if (who !== undefined && name === 'grumble') who = GRUMBLERS[who % GRUMBLERS.length]!;
    const take = who === undefined ? this.next(name) : who % countOf(name);
    // The context's own clock stands still until the browser lets it run.
    const asked = performance.now();
    const due = () => Math.max(0, delay - (performance.now() - asked) / 1000);
    const start = (made: Take) => {
      if (ended?.aborted || !this.running || performance.now() - asked > 1000 * delay + LATE_MS)
        return;
      const inFull = leads(name, wanted);
      if (this.shots.size >= MAX_SHOTS && !inFull) return;
      const { echo, ...here } = placed(name, level, this.setting);
      const at = this.context.currentTime + due();
      const lasts = seconds ?? made.buffer.duration / rate;
      const voice = this.balance.admit(name, here.gain, at, lasts, wanted);
      if (!voice) return;
      const { far, gain, pan: end } = this.channel(name, { ...here, gain: voice.gain }, inFull);
      const send = echo > 0 ? this.context.createGain() : undefined;
      if (send) {
        send.gain.value = echo;
        gain.connect(send).connect(this.echoes());
      }
      const source = this.source(made, seconds !== undefined);
      source.connect(far);
      source.playbackRate.value = rate;
      this.shots.add(source);
      source.onended = () => {
        this.shots.delete(source);
        end.disconnect();
        send?.disconnect();
      };
      source.start(at);
      if (inFull) this.dip();
      const cut = (time: number) => {
        gain.gain.setTargetAtTime(0, time, FADE);
        source.stop(time + 8 * FADE);
      };
      ended?.addEventListener('abort', () => {
        cut(this.context.currentTime);
        voice.to = Math.min(voice.to, this.context.currentTime);
        if (inFull) this.dip();
        // What comes instead has its place at once.
        this.shots.delete(source);
      });
      if (seconds === undefined) return;
      cut(at + seconds);
    };
    const made = this.bank.get(name, take, start);
    if (made) start(made);
    if (who !== undefined) return;
    // Have the one after it ready in time.
    this.played(name, take);
    this.prepare(name);
  }

  /**
   * End what is left of the last answer of `whom`, also what has yet to sound, unless this `goesOn`
   * from there. Returns what ends the parts of this one (`play`).
   */
  answerOf(whom: string | number, goesOn = false): AbortSignal {
    let answer = this.answers.get(whom);
    if (!answer || !goesOn) {
      answer?.abort();
      answer = new AbortController();
    }
    // To the end of the line.
    this.answers.delete(whom);
    this.answers.set(whom, answer);
    for (const oldest of this.answers.keys()) {
      if (this.answers.size <= MAX_ANSWERS) break;
      this.answers.delete(oldest);
    }
    return answer.signal;
  }

  /** Play what answers a click, which may be the very one that lets the page make sound. */
  async answer(...[name, level, delay, rate, who, seconds, ended]: Parameters<Player['play']>) {
    const asked = performance.now();
    await this.resume();
    if (performance.now() - asked < LATE_MS)
      this.play(name, level, delay, rate, who, seconds, ended, true);
  }

  close() {
    this.bank.close();
    this.loops.clear();
    this.rest(() => this.context.close());
  }
}
