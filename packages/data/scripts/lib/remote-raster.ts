/** Reading parts of large GeoTIFFs over the network with range requests, and saving what was read. */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  BaseClient,
  BaseResponse,
  fromCustomClient,
  type BlockedSourceOptions,
  type GeoTIFF,
  type RemoteSourceOptions,
} from 'geotiff';

const maxAttempts = 5;
const requestTimeoutMs = 60_000;

/** GET with retries for a busy server or a lost connection; the body is part of the attempt. */
async function get(
  url: string,
  headers: RequestInit['headers'] = {},
): Promise<{ status: number; headers: Headers; data: ArrayBuffer }> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let cause: unknown;
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(requestTimeoutMs) });
      const data = await response.arrayBuffer();
      if (response.ok) return { status: response.status, headers: response.headers, data };
      problem = `HTTP ${response.status}`;
      if (response.status < 500 && response.status !== 429) attempt = maxAttempts;
    } catch (error) {
      problem = `connection failed (${error instanceof Error ? error.message : String(error)})`;
      cause = error;
    }
    if (attempt >= maxAttempts) throw new Error(`${url}: ${problem}`, { cause });
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
  }
}

export const getJson = async <T>(url: string) =>
  JSON.parse(new TextDecoder().decode((await get(url)).data)) as T;

class FinishedResponse extends BaseResponse {
  constructor(private readonly result: Awaited<ReturnType<typeof get>>) {
    super();
  }
  override get ok() {
    return true;
  }
  override get status() {
    return this.result.status;
  }
  override getHeader(name: string) {
    return this.result.headers.get(name) ?? undefined;
  }
  override getData() {
    return Promise.resolve(this.result.data);
  }
}

/** geotiff's own client gives up at the first dropped connection. */
class RetryingClient extends BaseClient {
  override async request({ headers }: RequestInit = {}) {
    return new FinishedResponse(await get(this.url, headers));
  }
}

/** Open a GeoTIFF on a server: only the blocks that are read are downloaded. */
export function openRemoteTiff(url: string): Promise<GeoTIFF> {
  // Room for every window being read at once: a block evicted halfway fails the read.
  const options: RemoteSourceOptions & BlockedSourceOptions = { cacheSize: 1024 };
  return fromCustomClient(new RetryingClient(url), options);
}

/** Save a download under its name only once it is whole, so an interrupted write isn't used. */
export async function saveDownload(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.partial`, data);
  await rename(`${file}.partial`, file);
}

/** A saved download, or undefined. */
export async function readDownload(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
