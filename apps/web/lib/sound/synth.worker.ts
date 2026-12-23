import { synthesize, type SoundName } from './synth';

/** Makes sounds off the main thread, so the map keeps moving while they are made. */
self.onmessage = ({ data }: MessageEvent<{ name: SoundName; take: number }>) => {
  const samples = synthesize(data.name, data.take);
  self.postMessage({ ...data, samples }, { transfer: [samples.buffer] });
};
