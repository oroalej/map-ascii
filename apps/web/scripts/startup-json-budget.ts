import { gzipSync } from 'node:zlib';
import { AUTOMATIC_JSON, type AutomaticJsonPolicy } from '../lib/automatic-json';

export const STARTUP_JSON_BUDGET = 16 * 1024;
/** `read` gives nothing for a file that this city doesn't have. */
export function startupJsonSize(
  read: (suffix: string) => Uint8Array | undefined,
  policy: AutomaticJsonPolicy = AUTOMATIC_JSON,
): number {
  return Object.entries(policy).reduce((sum, [suffix, schedule]) => {
    const file = schedule === 'startup' ? read(suffix) : undefined;
    return sum + (file ? gzipSync(file).length : 0);
  }, 0);
}
