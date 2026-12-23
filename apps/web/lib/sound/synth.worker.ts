import { synthesize, type SoundName } from './synth';

/** Makes sounds off the main thread, so the map keeps moving while they are made. */
self.onmessage = ({ data: name }: MessageEvent<SoundName>) => {
  const samples = synthesize(name);
  self.postMessage({ name, samples }, { transfer: [samples.buffer] });
};
