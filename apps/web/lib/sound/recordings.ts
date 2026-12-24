/** Real recordings, played in the place of the sounds that are made (synth.ts). */
import catalog from './recordings.json';
import type { SoundName } from './synth';

/**
 * One take of a sound: the hash of its file, so that a browser may keep it for good, and for a loop
 * the seconds of one lap.
 */
export type Recording = readonly [hash: string, lap?: number];

/** The takes in `public/sounds/<name>-<take + 1>.mp3`. Who recorded them: `credits.json` there. */
const RECORDINGS = catalog as unknown as Partial<Record<SoundName, readonly Recording[]>>;

/** They are packed and played at this rate, Hz. */
export const RECORDING_RATE = 32_000;
/**
 * A loop's file goes on this long before its lap and after it, s. Decoders put a little silence in
 * front of what they unpack, some more than others, and a lap that begins inside is whole anyway.
 */
export const PAD = 0.15;

/** What hasn't come by then is made instead: a load that stalls would keep the sound out for good. */
const PATIENCE_MS = 20_000;

export const recordingsOf = (name: SoundName) => RECORDINGS[name];
export const RECORDING_NAMES = Object.keys(RECORDINGS) as SoundName[];

export async function load(name: SoundName, take: number): Promise<AudioBuffer> {
  const [hash] = RECORDINGS[name]![take]!;
  const response = await fetch(`/sounds/${name}-${take + 1}.mp3?v=${hash}`, {
    signal: AbortSignal.timeout(PATIENCE_MS),
  });
  if (!response.ok) throw new Error(`no recording ${take + 1} of ${name}`);
  // Unpacked by a context of the file's own rate: the player's may need half as much memory again.
  const unpacker = new OfflineAudioContext(1, 1, RECORDING_RATE);
  return unpacker.decodeAudioData(await response.arrayBuffer());
}
