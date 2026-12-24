# Deploying ASCII Atlas to Vercel

The app exports static HTML, JavaScript, workers and map assets. The web build fetches the files pinned by each city's `tiles.lock.json` from GitHub Releases, verifies their hashes, then runs Next's static export. Vercel serves the resulting files.

## Project settings

Import `oroalej/map-ascii` through Vercel's GitHub integration. Use these settings for this project:

| Setting | Value |
| --- | --- |
| Framework Preset | Next.js |
| Root Directory | `apps/web` |
| Include source files outside Root Directory in the Build Step | Enabled |
| Install Command | `pnpm install --frozen-lockfile` (committed in `apps/web/vercel.json`) |
| Build Command | `pnpm build && pnpm check:budgets` (committed in `apps/web/vercel.json`) |
| Output Directory | Framework default; leave the override disabled |
| Node.js Version | 24.x; `engines.node` in `apps/web/package.json` allows 22.13+ or 24 and overrides this setting, and Vercel picks the newest match |
| Production Branch | `production` (Settings > Environments > Production > Branch Tracking); see "When the site deploys" |
| Skip unaffected projects | Disable initially: the build reads root scripts and the data package as well as runtime workspace dependencies |

Enable `ENABLE_EXPERIMENTAL_COREPACK=1` in Preview and Production so Vercel uses the root `packageManager` pin, currently `pnpm@9.15.1`. Install the full workspace including development dependencies: the build needs `tsx` and the data package. Keep the Next.js framework's output detection; the app already sets `output: 'export'` and writes `apps/web/out`.

The repository and its release assets are public, so no GitHub token is required. If the repository becomes private, configure a secret `GITHUB_TOKEN` with read access to its release assets in Preview and Production. Never give that variable a `NEXT_PUBLIC_` prefix.

`NEXT_PUBLIC_LIFE_HOVER_PAUSE` is optional. Unset/empty or `item` uses normal item inspection; `all` restores the global hover pause. Changing it requires rebuilding the deployment.

The repository-root `vercel.json` retains equivalent tile and sound headers for other tooling. The supported project setup above uses `apps/web/vercel.json`. Keep the two files' header rules synchronized.

References: [Vercel build settings](https://vercel.com/docs/builds/configure-a-build), [monorepos](https://vercel.com/docs/monorepos), [Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).

## When the site deploys

Merging to `main` doesn't deploy, and neither does pushing to a PR. Vercel's free plan allows [100 deployments a day](https://vercel.com/docs/limits) across the whole account, and one for every push uses them up fast. `git.deploymentEnabled` in `apps/web/vercel.json` limits Vercel to two branches, and `.github/workflows/deploy.yml` is what moves them:

| Branch | Moves when | Result |
| --- | --- | --- |
| `production` | About 6 PM Manila time each day, or on **Run workflow** in the [Deploy workflow](https://github.com/oroalej/map-ascii/actions/workflows/deploy.yml) | The live site shows the latest `main`. Without new merges nothing is deployed |
| `pr-preview` | The `preview` label is added to a PR | Vercel builds a preview of the PR's current head, linked from the PR's checks. The workflow takes the label off again, so adding it later previews newer commits |

- Don't commit to these branches or delete them; each one only points at a commit from `main` or a PR. Vercel ignores a new branch that brings no new commits, so after recreating one, the first deployment comes with the next different commit.
- All PRs share the `pr-preview` branch, but each preview keeps its own link.
- The daily run is started by a scheduled task named "Daily deploy of map-ascii" in the owner's Claude project, which dispatches the workflow. Change the hour or pause it there. GitHub's own `schedule` trigger started one run seven hours late, so the workflow doesn't use it.
- Don't replace the branch rule with an Ignored Build Step: builds it cancels [still count](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step) toward the 100 a day.
- `main` must not require the `Vercel` status check, because a PR without a preview never gets one.
- A branch cut before this rule was added still deploys on every push until `main` is merged into it.

## Preview and launch

1. Push the deployment branch, open a PR and add the `preview` label. Verify the Vercel preview's commit matches the PR head. For the initial setup, validate this preview before publishing the production site.
2. Check that the build uses Node 24 and pnpm 9.15.1, downloads the pinned assets and passes `check:budgets`. A missing or invalid release asset fails the build; fix publication or the lock through the normal data workflow.
3. Open `/`, `/naga`, and a shared view copied from the app. Verify the root redirect preserves parameters, refreshing a city URL works, and an unknown city returns 404.
4. Verify the map draws with OSM attribution, and try search, landmark facts, a verified tour, and a shared URL. Check browser Network and Console for missing workers, scripts, sidecars or errors. Repeat on a phone for launch acceptance; use the existing smoke tests for automated checks.
5. Check PMTiles range delivery and cache headers as described below. Reload the same view to confirm the worker reuses its CacheStorage ranges when browser storage is available.
6. Wait for all PR CI checks to pass, and the preview if you asked for one. Merge through `$merge-pr`. The Deploy workflow publishes `main` without waiting for main's CI, so enforce PR checks before merging.
7. After the next Deploy run, verify the production deployment uses the merged commit, then repeat route and tile-response checks on its production URL. Start with the assigned `vercel.app` address; add a custom domain through project Domains when one is chosen.

Use the existing targeted desktop smoke tests locally. Full unit and browser suites remain in PR CI. No screenshots or additional capture harnesses are needed.

## Check tile delivery

Read the PMTiles URL from the browser's Network panel. A locked archive carries `?v=<first eight hex characters of its SHA-256>`. Use the deployed URL and current pin, not a stale example.

From PowerShell, use `curl.exe` to send a real GET range request:

```powershell
curl.exe --silent --show-error --dump-header - --output NUL --header 'Range: bytes=0-16383' 'https://<deployment>/tiles/naga.pmtiles?v=<pin>'
```

Expect status `206`, `Content-Range: bytes 0-16383/<archive size>`, and `Cache-Control: public, max-age=31536000, immutable`. Check the returned range length too. Repeat without `?v=...`; its cache policy must revalidate (`max-age=0, must-revalidate`). Verify JSON sidecars return JSON successfully and have browser revalidation with the configured CDN cache policy. Vercel may consume CDN directives rather than expose them unchanged to the browser.

Preserve range delivery when editing header or routing configuration. A 200 response containing the whole archive, an HTML rewrite, or authentication HTML at a tile URL is a failed deployment check. Preview protection must allow the browser and any HTTP check to access the same preview; do not publish a protection bypass secret in documentation or logs.

The worker keeps exact ranges in CacheStorage separately from the browser's HTTP cache. Inspect its range entries and repeat the same view with storage available; cache hits should avoid new network downloads for those ranges. Storage failure is supported through network fallback.

## Releases and recovery

Normal updates use a reviewed merge to `main`, with a preview when one is asked for, and go live with the next Deploy run. Publish changed geographic data and lazy facts/tours through `pnpm data:publish`, commit the resulting lock, and deploy the code and lock together. Publishing a GitHub release alone does not update the website.

Record the production URL, deployment ID and Git commit in the task's progress notes. Keep the previous successful deployment available. For a production regression, use Vercel's rollback to a known-good deployment, then merge the fix and run the Deploy workflow. After a rollback Vercel [stops assigning new production deployments to the domain](https://vercel.com/docs/instant-rollback) until you undo the rollback or promote one. The previous deployment contains its own exported map assets. On the initial launch there is no previous production deployment to roll back to.

For the hover inspection fallback, rebuild with `NEXT_PUBLIC_LIFE_HOVER_PAUSE=all`; changing an environment variable alone does not modify an existing export.

References: [deployment environments](https://vercel.com/docs/deployments/environments), [instant rollback](https://vercel.com/docs/instant-rollback).
