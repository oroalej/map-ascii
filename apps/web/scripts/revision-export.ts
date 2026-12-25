import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { git } from '../../../scripts/git';

/** Built exports of earlier commits, kept between runs: a commit's export never changes. */
const cache = join(tmpdir(), 'atlas-exports');

function run(command: string, args: string[], cwd: string, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] });
  if (result.status !== 0) throw new Error(`${args.join(' ')} failed in ${cwd}`);
}

/** pnpm's own entry script, run with this Node: its Windows .cmd shim would need a shell. */
function pnpm(args: string[], cwd: string, env = process.env) {
  const entry = process.env.npm_execpath;
  if (!entry) throw new Error('Run this through pnpm');
  run(process.execPath, [entry, ...args], cwd, env);
}

/** Published tiles are public: a token that GitHub refuses must not stop their download. */
function fetchTiles(cwd: string) {
  try {
    pnpm(['data:fetch'], cwd);
  } catch {
    const env = { ...process.env };
    delete env.GITHUB_TOKEN;
    delete env.GH_TOKEN;
    pnpm(['data:fetch'], cwd, env);
  }
}

/** Build this checkout's export, uncommitted edits included, and return its folder. */
export function currentExport(root: string): string {
  fetchTiles(root);
  pnpm(['build'], root);
  return resolve(root, 'apps/web/out');
}

/**
 * The static export of another commit, with that commit's own dependencies and pinned tiles. It is
 * built in a temporary worktree, so this checkout is left alone.
 */
export async function revisionExport(root: string, revision: string): Promise<string> {
  const commit = git(root, 'rev-parse', '--verify', `${revision}^{commit}`);
  const kept = join(cache, commit);
  if (existsSync(kept)) return kept;
  await mkdir(cache, { recursive: true });
  const temporary = await mkdtemp(join(cache, 'build-'));
  const checkout = join(temporary, 'checkout');
  try {
    // A run that was stopped halfway leaves its worktree registered.
    run('git', ['worktree', 'prune'], root);
    run('git', ['worktree', 'add', '--detach', checkout, commit], root);
    pnpm(['install', '--frozen-lockfile', '--prefer-offline'], checkout);
    const built = currentExport(checkout);
    // Copied under another name first: a stopped run must not leave half an export behind.
    const partial = join(temporary, 'out');
    await cp(built, partial, { recursive: true });
    try {
      await rename(partial, kept);
    } catch (error) {
      // Another session built the same commit meanwhile.
      if (!existsSync(kept)) throw error;
    }
    return kept;
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', checkout], { cwd: root, stdio: 'ignore' });
    // Windows can hold on to a file for a moment; a leftover folder is no reason to fail.
    await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
      (error: unknown) => console.warn(`Could not remove ${temporary}: ${String(error)}`),
    );
  }
}
