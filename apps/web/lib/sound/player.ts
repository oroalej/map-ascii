import { brightness } from './air';
import type { Level } from './mix';
import { SOUND_RATE, synthesize, type LoopName, type ShotName, type SoundName } from './synth';

const MASTER_GAIN = 1.6;
/** Seconds a loop takes to follow its level. */
const FOLLOW = 0.4;
/** Seconds to fade everything out, so that stopping doesn't click. */
const FADE = 0.02;
/** A silent loop is let go after this long. */
const LET_GO_MS = 4000;
/** A sound that was still being made plays if it is no later than this. */
const LATE_MS = 1500;
/** Shots sounding at once: more are dropped. */
const MAX_SHOTS = 12;
/** Loops with a tune or a beat, whose pitch must not drift. */
const STEADY: ReadonlySet<LoopName> = new Set([
  'carnival',
  'musicBox',
  'drums',
  'crossingBell',
  'hymn',
  'videoke',
  'march',
  'marching',
  'devotees',
]);
/** Loops of one tempo, a whole number of beats long each: started on the beat, they keep step. */
const IN_STEP: ReadonlySet<LoopName> = new Set(['march', 'marching', 'drums']);

/** The weather itself, which nothing muffles. */
const OPEN: ReadonlySet<SoundName> = new Set([
  'rain',
  'tinRoof',
  'wind',
  'gale',
  'leaves',
  'grass',
  'thunder',
]);

type Samples = Float32Array<ArrayBuffer>;
type Channel = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  /** Takes the bright end off what is far. */
  far: BiquadFilterNode;
};

/** Makes each sound once, when it is first wanted, in a worker where there is one. */
class SoundBank {
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private readonly waiting = new Map<SoundName, ((buffer: AudioBuffer) => void)[]>();
  private worker: Worker | undefined;

  constructor(private readonly context: BaseAudioContext) {
    try {
      this.worker = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<{ name: SoundName; samples: Samples }>) =>
        this.made(data.name, data.samples);
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = undefined;
        for (const name of this.waiting.keys()) this.make(name);
      };
    } catch {
      // No module workers here: sounds are made on this thread, between frames.
    }
  }

  /** The sound, if it is made; `ready` hears of it otherwise. */
  get(name: SoundName, ready?: (buffer: AudioBuffer) => void): AudioBuffer | undefined {
    const buffer = this.buffers.get(name);
    if (buffer) return buffer;
    const waiting = this.waiting.get(name);
    if (waiting) {
      if (ready) waiting.push(ready);
    } else {
      this.waiting.set(name, ready ? [ready] : []);
      this.make(name);
    }
  }

  private make(name: SoundName) {
    if (this.worker) this.worker.postMessage(name);
    else setTimeout(() => this.made(name, synthesize(name) as Samples));
  }

  private made(name: SoundName, samples: Samples) {
    const waiting = this.waiting.get(name);
    if (!waiting) return;
    this.waiting.delete(name);
    const buffer = this.context.createBuffer(1, samples.length, SOUND_RATE);
    buffer.copyToChannel(samples, 0);
    this.buffers.set(name, buffer);
    for (const ready of waiting) ready(buffer);
  }

  close() {
    this.worker?.terminate();
    this.waiting.clear();
    this.buffers.clear();
  }
}

/** Plays loops at set levels and single sounds over them. */
export class Player {
  private readonly bank: SoundBank;
  private readonly out: GainNode;
  /** What everything but the weather is heard through. */
  private readonly air: BiquadFilterNode;
  private readonly loops = new Map<LoopName, Channel & { quietSince: number | null }>();
  private shots = 0;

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

  prepare(name: SoundName) {
    this.bank.get(name);
  }

  private channel(name: SoundName, buffer: AudioBuffer, { gain, pan, near }: Level): Channel {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const gainNode = this.context.createGain();
    gainNode.gain.value = gain;
    const panNode = this.context.createStereoPanner();
    panNode.pan.value = pan;
    const far = this.context.createBiquadFilter();
    far.type = 'lowpass';
    far.frequency.value = brightness(near);
    source
      .connect(far)
      .connect(gainNode)
      .connect(panNode)
      .connect(OPEN.has(name) ? this.out : this.air);
    return { source, gain: gainNode, pan: panNode, far };
  }

  /** Let through what is below `cutoff` Hz (air.ts `clearness`). */
  setAir(cutoff: number) {
    this.air.frequency.setTargetAtTime(cutoff, this.context.currentTime, FOLLOW);
  }

  /** Bring every loop to its level; the ones left out fade away. */
  setLoops(levels: ReadonlyMap<LoopName, Level>, now: number) {
    const time = this.context.currentTime;
    for (const [name, level] of levels) {
      const { gain, pan, near } = level;
      let loop = this.loops.get(name);
      if (!loop) {
        const buffer = this.bank.get(name);
        if (!buffer) continue;
        loop = { ...this.channel(name, buffer, { ...level, gain: 0 }), quietSince: null };
        loop.source.loop = true;
        loop.source.start(
          time,
          IN_STEP.has(name) ? time % buffer.duration : Math.random() * buffer.duration,
        );
        this.loops.set(name, loop);
      }
      loop.quietSince = null;
      loop.gain.gain.setTargetAtTime(gain, time, FOLLOW);
      loop.pan.pan.setTargetAtTime(pan, time, FOLLOW);
      loop.far.frequency.setTargetAtTime(brightness(near), time, FOLLOW);
      // A slow drift in pitch keeps the ear from finding the loop.
      if (!STEADY.has(name))
        loop.source.playbackRate.setTargetAtTime(0.96 + 0.08 * Math.random(), time, 3);
    }
    for (const [name, loop] of this.loops) {
      if (levels.has(name)) continue;
      if (loop.quietSince === null) {
        loop.quietSince = now;
        loop.gain.gain.setTargetAtTime(0, time, FOLLOW);
      } else if (now - loop.quietSince > LET_GO_MS) {
        loop.source.stop();
        loop.pan.disconnect();
        this.loops.delete(name);
      }
    }
  }

  /** Play a sound once, `delay` seconds from now. */
  play(name: ShotName, level: Level, delay = 0, rate = 1) {
    // The context's own clock stands still until the browser lets it run.
    const asked = performance.now();
    const due = () => Math.max(0, delay - (performance.now() - asked) / 1000);
    const start = (buffer: AudioBuffer) => {
      if (!this.running || performance.now() - asked > LATE_MS || this.shots >= MAX_SHOTS) return;
      const { source, pan: end } = this.channel(name, buffer, level);
      source.playbackRate.value = rate;
      this.shots++;
      source.onended = () => {
        this.shots--;
        end.disconnect();
      };
      source.start(this.context.currentTime + due());
    };
    const buffer = this.bank.get(name, start);
    if (buffer) start(buffer);
  }

  /** Play what answers a click, which may be the very one that lets the page make sound. */
  async answer(name: ShotName, level: Level, rate: number) {
    const asked = performance.now();
    await this.resume();
    if (performance.now() - asked < LATE_MS) this.play(name, level, 0, rate);
  }

  close() {
    this.bank.close();
    this.loops.clear();
    this.rest(() => this.context.close());
  }
}
