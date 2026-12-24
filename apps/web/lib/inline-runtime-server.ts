import { gzipSync } from 'node:zlib';
import type { InlineRuntime, PackedRuntime } from './inline-runtime';

/** Build-time compression is lossless: retain all fields of the existing runtime objects. */
export function encodeInlineRuntime({ dialogue, ...rest }: InlineRuntime): string {
  const packed: PackedRuntime = rest;
  if (dialogue) {
    const { choices, ...catalog } = dialogue;
    const keys = new Set(choices.flatMap((choice) => Object.keys(choice))) as Set<
      keyof (typeof choices)[number]
    >;
    const columns = Object.fromEntries(
      [...keys].map((key) => [key, choices.map((choice) => choice[key] ?? null)]),
    );
    packed.dialogue = { ...catalog, columns };
  }
  return gzipSync(JSON.stringify(packed), { level: 9 }).toString('base64');
}
