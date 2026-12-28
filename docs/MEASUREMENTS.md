# Measurements — ASCII Atlas

What was measured for speed, when, against what, and how the measuring scripts work. It is a record: numbers are true for the day and the machine they name. The budgets themselves are in [`ARCHITECTURE.md`](ARCHITECTURE.md) §8. New results go here, under a heading with a date, not into `ARCHITECTURE.md`.

## Traffic and people, and the night's shadows (2026-12-28)

In the cloud, without a graphics card, so only before against after counts: no number here is the real speed. Before is `4fabcb0f6`; 28 November is `49b564f30`. Clock 2027-02-09.

One step of the simulation in Node, on real tiles through the same packing as in the browser, ms. Median, and the longest of the run:

| | 28 November | Before | After |
| --- | --- | --- | --- |
| Plaza, z18, 5:30 PM | 16.6 | 19.1 and 18.5, 620 to 740 | 13.3, 84 to 102 |
| Downtown, z17, 7 PM | not measured | 34.4, 722 | 26.2, 105 |
| Market in rain, z19, 10 AM | not measured | 12.6, 783 | 11.0, 121 |
| Rotonda, z19, 7 PM | not measured | 11.4, 448 | 8.2, 48 |
| South in rain, z18, 8 AM | not measured | 11.4, 574 | 8.4, 74 |
| North, z16, 9:30 PM | not measured | 20.9, 849 | 16.4, 112 |

Everybody's place, speed and look after each second had the same hash in both at all six places. The longest steps were an ambulance or police car being sent out: the bodies of a place on every street of the network were worked out to see whether it is out of view. What the rest had in common was not a rule but the shape of the objects ([`ARCHITECTURE.md`](ARCHITECTURE.md) §3 "One shape"): 1,792 movers were of 112 kinds, 32 of them dictionaries, and all 16 tiles were dictionaries, because `restoreAreas` deleted a key.

At night 70 to 100 % of the shadows in the lights are of what never moves, and all were drawn again for every picture. Kept, the shadows take, ms a picture, waiting for each draw:

| | Before | After |
| --- | --- | --- |
| Rotonda, z19.6, shadows | 11.4 | 8.4 |
| Rotonda, the light there is | 3.5 | 1.0 |
| Plaza, z19, shadows | 7.6 | 3.2 |

Whole pictures at night, 1280×720, `high`, pictures a second, seven runs of each in turns (`9f6f982c` against the branch; four of them before its last fixes, which cost nothing that shows):

| | Before | After |
| --- | --- | --- |
| Rotonda, z19.6 | 12.3 (10.1 to 13.1) | 13.9 (10.4 to 15.1) |
| Plaza, z19 | 17.2 (15.9 to 17.5) | 18.6 (16.9 to 20.5) |

Downtown at z17, where there are no such shadows, nothing changed that could be told from two runs. The ground is drawn anew about twice a second, as before, and what is kept with it.

Then on a real PC the same day (GTX 1650 SUPER, Ryzen 5 2600X, headless Chrome 159 on Direct3D 11, 2880×2403, `high`), `9f6f982c` against `84bd6ef5`, in the order before, after, after, before, 12 s a scene. The PC was in use: other programs took 1.4 to 2.1 cores on average and shared the card, so differences of a tenth may be chance.

| | Pictures a second, before | After | Simulation step, median ms, before | After |
| --- | --- | --- | --- | --- |
| Plaza, z18, 5:30 PM | 29.8, 29.7 | 29.7, 29.6 | 57.2, 66.3 | 54.8, 58.6 |
| Downtown, z17, night | 29.7, 29.7 | 29.7, 29.7 | 60.5, 52.5 | 50.6, 52.0 |
| Plaza, z19, night | 29.6, 29.7 | 29.4, 29.7 | 16.1, 14.6 | 19.1, 13.1 |
| Rotonda, z19.6, night | 29.6, 29.7 | 29.7, 29.7 | 13.7, 12.7 | 11.7, 11.6 |
| Rotonda, dragged | 57.1, 58.6 | 58.6, 58.6 | 12.5, 10.6 | 9.8, 9.1 |

A map at rest is held to 30 pictures a second and a dragged one to the screen's 60, and both versions reach that, so nothing is left to see there. The step got shorter in four of the five scenes, by 8 to 18 %, less than in the cloud; at the plaza by night the runs differ more from each other than before from after. The time on the card can't be compared: its median went from 2.4 to 14.5 ms between runs of the same version, with a clock between 555 and 1530 MHz. So the gain from the kept shadows is shown in the cloud only.

Not measured: a phone.

## The first zoom in from afar, on a real PC (2026-12-27)

The same PC, script and far view. In the first zoom in the map stood still for a quarter to half a second, about 2 s after it began. A Chrome trace named it: `ascii-ground-weather`, the ground with its weather, was submitted in the middle of the zoom, one `ShaderTranslateTaskD3D::run` took 528 ms, and the GPU process waited for it (`CompileEvent::wait`, 500 ms) with everything else. That was with the program in the browser's cache; without it the driver goes on for more than 20 s in the background.

Before is `753067aa`, after `eba762fe`, which asks for it and for six smaller programs while the map rests. By day, in the order B A A B B A A B, the quiet runs:

| | Before | After |
| --- | --- | --- |
| Longest gap, ms | 250, 233 | 133, 134, 167, 134 |
| Worst second, frames | 10, 11 | 15, 15, 14, 13 |
| Frames a second on average | 41.6, 45.2 | 35.0, 38.0, 35.2, 34.3 |

The lower average compares unlike things: "after" had a browser profile in which that program had never finished, so the driver compiled it all through the zoom, while "before" had it from the cache. (The 45.2 also started 5 s earlier than the others, with fewer people on the map.) A visitor's first zoom would have paid the same, so since `03ca65e2` a fair day doesn't ask for it until nobody has touched the map for 20 s.

A last round, `bff16a5e` (main) against `03ca65e2`, was cut short. By day, the quiet runs:

| | Main, program in the cache | Main, program still compiling | After |
| --- | --- | --- | --- |
| Frames a second on average | 34.2 | 35.8, 32.0 | 42.6, 37.8, 42.3, 37.0 |
| Longest gap, ms | 333 | 167, 183 | 133, 200, 100, 150 |
| Worst second, frames | 10 | 15, 12 | 17, 14, 21, 15 |

An uncounted run of main with the program in the cache had 39.0 on average. So the zoom is no slower than before, and whether it is faster can't be told from so few. There is no comparison at night.

## A steadier zoom, and the night, on a real PC (2026-12-27)

The same PC as below. Before is `49e026c2`, after `eda5bf82` (which has the menu of #236 and #237 too), with the same map tiles. The wheel goes by the clock, one step each 100 ms between z15 and z18, so that both see the same views; it did not in the readings below, so the two can't be compared. In turns, frames a second on average and in the worst second. In brackets are the runs while somebody else used the PC:

| | Before | After |
| --- | --- | --- |
| Downtown, night | 21.4, 24.4 (15.9) | 46.8, 43.2 (41.7) |
| its worst second | 4, 6 (4) | 33, 31 (29) |
| Far view, night | 26.8, 27.3 (25.4) | 38.4 (34.5, 31.4) |
| its worst second | 6, 6 (6) | 11 (5, 10) |
| Downtown, day | 47.9 (42.0, 45.6) | 47.5, 49.1 |
| Far view, day | 34.5 (26.0, 38.8) | 42.4 (31.1, 29.0) |
| its worst second | 5 (3, 7) | 11 (3, 5) |

One more run downtown by day had next to nobody on the map and is left out.

At night the city's glow (`drawings/glow.ts`) was worked out anew for nearly every picture of a zoom, over all of any far tile that stood in for others. Still open: the far view stands still for some of the time between 1.3 and 2.5 s of the first zoom in, by day and at night, in both versions. Its longest `lifePass` was 124 to 165 ms after and 88 to 135 before; three runs can't tell whether that is a step back.

First visits with a fresh profile (`618adf8e`, before the change to the glow): `detail` after 3984 to 4366 ms, was 4316 to 5803, and no freeze over 100 ms after `ready` in four visits. The ground with its weather links after about 21 s in rain, as before.

## Zooming and the first visit on a real PC (2026-12-27)

GTX 1650 SUPER, Ryzen 5 2600X, Windows 10, Chrome at 60 Hz, quality High, clock 2027-02-09. Before is `4d83553d`; zoom and drag after is `4dd8f42a`. Two runs each:

| | Before | After |
| --- | --- | --- |
| Fast zoom, market, frames a second | 42.2, 40.7 | 53.0, 48.3 |
| Fast zoom, downtown | 36.0, 43.5 | 50.5, 48.7 |
| Pictures over 50 ms in 12 s | 26 to 40 | 6 to 16 |
| Dragging | 53 to 60 | 57 to 60 |

First visit with a fresh profile, ms from opening the page. Before is `4d83553d`, the middle `76511a51` (the cells' light on its own), after `4bec6981` (programs compiled side by side, the ground without its weather first):

| | Before | Middle | After |
| --- | --- | --- | --- |
| Map (`ready`) | 1558, 1527 | 1502, 1509 | 1520, 1447, 1436 |
| Shadows and light (`detail`) | 37242, 38934 | 33951, 35920 | 4420, 3925, 4043 |
| Ground linked | 23800 | 22000 | 14500 to 17000 |
| Freezes over 100 ms after `ready`, together | 3999, 4102 | 787, 1021 | 1807, 0, 101 |
| Longest | 2045, 2118 | 319, 325 | 498, 0, 101 |

One more run of the middle version froze for 1732 ms at once and the first run of the last one for 1807 ms in six pieces, each as a program first drew on that PC. The trace names no compile there, and no later run had them. The graphics driver probably builds each new program once and keeps it, but that isn't proven.

## City movement gates (2026-11-05)

**Gates: all pass.** `perf:life --interleaved` against `616c5b0`, each row with a `--control` run on unchanged source. Change in cost:

| Row | Median (ms) | Median | p95 | Control median | Threshold |
| --- | --- | --- | --- | --- | --- |
| `pack/desktop` | 2.363 → 2.393 | +1.3 % | +0.9 % | −1.5 % | +5 % |
| `traffic/600` | 1.883 → 1.905 | +1.2 % | +0.5 % | −0.6 % | +5 % |
| `movement/crossing` | 7.605 → 7.675 | +0.9 % | +2.4 % | −1.1 % | +5 % |
| `movement/dismissal` | 0.980 → 1.071 | +9.3 % | +10.5 % | +1.2 % | +50 % |

`movement/crossing` warms up past the first train's arrival, about 100 s into the scene. `movement/dismissal` draws 211 students and 9 tricycles. `verify:life` against `616c5b0` is exact in all 24 scenarios, in comparison and replay, so these movements leave existing agents' spawning and movement unchanged. An exact result also means those scenarios exercise no crossing hold; crossing holds are covered by unit tests.

## Night lights and water gates (2026-11-05)

`verify:life` against `616c5b0` is exact in every scenario, in comparison and replay. Those scenarios are crossroads and transit, so they say nothing about the new `wake` field; `simulate.test.ts` and `wakes.test.ts` cover it, and `boatWake` reads only the mover's speed and pause.

**GPU gate: pass (+0.5 ms or control noise).** `apps/web/scripts/perf-water.ts` times the select and glyph passes together on a GTX 1650 SUPER at 1920×1080, DPR 1, high quality, over the river at 13.6201, 123.1834, with `u_waterDepth` on and `u_sunGlint` at 1 against the detail off. The change is +0.022 ms at z16 (control spread 0.056 ms) and +0.034 ms at z18 (control spread 5.3 ms, too noisy to bound anything but the +0.5 ms limit itself). Life is off there, so this times the wake branch but no wake cells.

**CPU gate `pack/desktop`: pass (+5 %).** 2.325 → 2.369 ms median (+1.9 %), p95 +1.3 %, with frames byte-identical to `616c5b0`. Control -0.9 % median, -0.2 % p95.

**CPU gate `water/boats`: unmet (+5 %).** A step, `visible()` and a pack with wakes, 34 boats in view, on a fixture of 80 river lines, far denser than a real river. The owner accepted the first wake design at +9.9 % (0.405 → 0.445 ms). The filled wake that replaced it costs more, and that acceptance doesn't cover it. Its first measurement was +144.6 % (0.469 → 1.147 ms, control -1.3 %) and its one re-measure +107.8 % (0.498 → 1.035 ms, p95 +75.8 %, control -2.2 %, p95 +5.2 %), so this is not noise. A later change, replacing `Math.cos` with a triangle wave, was not measured with `perf:life`, per the one re-measure rule. A scratch copy of the fixture timed `drawWakes` alone at 1.06 ms before it and 0.37 ms after, about 0.05 ms per cell looked at, and `WAKE.maxVisits` bounds a frame at about 0.4 ms. A real Naga scene was not measured.

## Harvest and dawn mist gates (2026-11-05)

`verify:life` against `e0f2c22` is exact in all 24 scenarios, in comparison and replay, so harvest leaves existing agents' spawning and movement unchanged.

**CPU gate: unmet (+5 %), accepted by the owner on 2026-11-05.** `perf:life --interleaved --case=harvest/balatas` measures `visible()` at 0.116 → 0.163 ms median (+40.6 %) and 0.195 → 0.264 ms p95 (+35.8 %). A control run on unchanged source shows +1.1 % median and -3.4 % p95, so this is not noise. The scene is the worst case: four tiles entirely of farmland with no view bounds and every actor out at once. Timing `fieldLife` alone in a similar scene gives about 0.106 ms with all actors (124 agents and 48 smoke particles), 0.055 ms for 60 ducks, 0.028 ms for 61 rakers, 0.011 ms for smoke and 0.0001 ms with none out, so the cost follows the number of actors and is nil out of season. A real Naga scene was not measured. Meeting +5 % would need a stateful frame cache in code designed to be stateless, so none was added. On 2026-12-24 all of these actors moved to the main thread (`fields/`, §3), so the case is gone from `perf:life` with what it measured.

**GPU gate: pass (+0.5 ms or control noise).** `apps/web/scripts/perf-mist.ts` times the select and glyph passes together on a GTX 1650 SUPER at 1920×1080, DPR 1, high quality, with `u_mist` at 0.8 against 0, the peak case. The change is +0.395 ms at z16 (control spread 0.547 ms) and +0.187 ms at z18 (control spread 1.647 ms). The four neighbour taps stay.

## Light-ink GPU acceptance (2026-10-09)

`apps/web/scripts/perf-light.ts` (adapted from the cloud campaign) times the select and glyph draws together with one `TIME_ELAPSED_EXT` query per frame, shadows off (`u_shadows` false, which also neutralises grass density) against on, at the default camera, z16 and z18, 1920x1080, DPR 1, high quality, Life off, fixed noon and a frozen 0.6 cloud cover. It keeps the cloud campaign's two warmups, six balanced off/on pairs and six off/off control pairs of 30 samples each. The gate is the median paired change at most max(0.5 ms, 2 x control p95-p5 spread) per zoom. Before probing, the harness waits until no archive range request has been in flight for 3 s and two consecutive off frames match, and it holds the fixture texture once the map is ready: calm wind is strength 0.25, so `life/fixtures.ts` re-packs a waving flag's cloth from renderer time every frame, which no uniform override freezes. That flag was the off-mode drift that left the first campaign (61b1054) pending at both zooms. On GTX 1650 SUPER / ANGLE D3D11 at a3ee9e3: z18 passes, +0.737 ms median against a 1.949 ms control spread and a 3.898 ms allowance, with stable output; z16 measures +0.208 ms against a 0.293 ms spread and a 0.587 ms allowance, every paired change between +0.137 and +0.316 ms, but stays pending because its off frames alternate between two pixel states of equal mean brightness (nothing frozen at z16, and not tile loading). The one diagnosis and re-measure are spent; the z16 pending gate is carried in the PR. These numbers do not establish whole-frame performance.

## Render optimization (2026-11-04)

The glyph pass skips the light texture's reads while no lamps are on, takes the filtered pool read only on cells with a lit pool, and skips `fixtureSurface`'s height read on cells with neither a fixture nor a signal glow. The select and glyph passes upload only changed numeric uniforms (`setChangedUniforms`, `gpu.ts`, recorded per `ProgramInfo`); textures always go through. The `gpu` profile stage holds raw timer-query results, and `perf:browser` scenes report `gpuMedianMs` and `gpuSamples`.

Matched `pnpm perf:browser --scene` captures (two repeats each, baseline `fb9dd8a` against `671945d`; Chromium 153, GTX 1650 SUPER through ANGLE D3D11, 1920×1080, DPR 1, High, breeze). Noise is twice the difference between the baseline's two repeats.

| Scene | GPU median (ms), baseline repeats → final repeats | Change / noise | Callback p95 (ms), baseline repeats → final repeats | Change / noise |
| --- | --- | --- | --- | --- |
| idle | 3.19, 3.82 → 4.31, 4.13 | +0.72 / 1.27 | 2.9, 2.1 → 2.6, 2.8 | +0.2 / 1.6 |
| pan | 3.13, 3.00 → 2.90, 2.00 | −0.62 / 0.25 | 4.4, 4.6 → 4.3, 4.9 | +0.1 / 0.4 |
| night | 5.74, 2.63 → 5.22, 4.53 | +0.69 / 6.22 | 2.5, 2.7 → 1.8, 2.8 | −0.3 / 0.4 |

Every row meets the no-regression gate, but these captures show no reliable desktop gain: only pan's GPU median moved beyond the noise, its second final repeat accounts for that, and both idle repeats landed above both baseline repeats (within the noise). No phone was measured. D3D11 may also flatten the new branches, so the shader changes may do less under ANGLE than on other drivers.

**Cold shader compile.** A fresh browser profile on that machine took about 59 to 60 s to the first tile frame, with the main thread blocked for nearly all of it. The boot shaders (§3) now draw first: see "Render polish" below. Each GLSL call inlines the whole function on ANGLE D3D11 and each early return is flattened, so shader code follows these rules: one call site per helper (a loop over its inputs, or branches that only pick them), one exit that composes and writes, neighborhoods as bit masks instead of arrays (`wallMask`), a texel read once, and four noise corners hashed as one vector (`cornerHash`). Large programs never compile together, and variants compile only on demand (§3).

Link times through Microsoft's shader compiler (`d3dcompiler_47`), 22 December 2026, on a cloud container under Wine, so compare the columns rather than expect these seconds on a PC:

| Program | Before | After |
| --- | ---: | ---: |
| select | 15.6 s | 4.3 s |
| select, lite | 6.2 s | 1.9 s |
| glyph, base | 8.6 s | 1.7 s |
| glyph, focus | 8.7 s | 2.3 s |
| ink | 1.5 s | 0.5 s |
| fireworks | 1.7 s | 0.1 s |

A first visit linked about 40 s of programs before, counting the focus variant that was always warmed, plus 7 s or more for each further one; it now links about 9 s, or about 5 s on a weak machine, which skips the full select. A season's variant adds about 3 s.

## Render polish (2026-11-04)

GTX 1650 SUPER through ANGLE D3D11, 1920×1080. Cold runs use a fresh profile per run (`perf:browser --cold --runs=3`), against two runs before the boot shaders. Scene runs are two interleaved pairs against an export of the branch point, with each scene's repeat difference as its noise floor.

| Cold load | Before | After |
| --- | --- | --- |
| First frame | 58.9 s | 1.29 s |
| Longest main-thread task | 57.7 s | 183 ms |
| Full detail | 58.9 s | 19.2 s |
| Boot programs ready | none | 200 ms |
| Blocked in `finish()`: select, glyph | 27.4 s, 28.4 s | 0.9 ms, 0.7 ms |

| Scene | Metric | Baseline | With this work | Change | Baseline repeat difference |
| --- | --- | --- | --- | --- | --- |
| Idle | GPU median | 1.97, 7.27 ms | 4.85, 4.41 ms | +0.2 % | 5.3 ms |
| Pan | GPU median | 3.40, 3.74 ms | 3.70, 3.94 ms | +7.1 % | 0.35 ms |
| Zoom | Callback p95 | 7.0, 8.1 ms | 7.1, 7.6 ms | −2.6 % | 1.1 ms |
| Night | GPU median | 5.21, 5.20 ms | 5.63, 5.78 ms | +9.5 % | 0.01 ms |

Idle's noise is too large for the result to say much. Pan rose in both pairs, so it may be a small real cost, though it is within its noise floor. Night's rise is the bloom. The dissolve drew 13 and 17 frames across its two measured crossings. At the boot-to-full swap it drew only 2, because the first full draw uses up most of its 280 ms.

## Frame pacing and pan margin (2026-10-09)

Matched `pnpm perf:browser --scene` captures (two repeats each, baseline `76d03d2` against the final `smooth-frames` head; Chromium, GTX 1650 SUPER, 1920×1080, DPR 1, 59.9 Hz, High, breeze, pinned tiles of each head):

| Scene | Drawn fps | Frame interval p95 (ms) | Callback p95 (ms) |
| --- | --- | --- | --- |
| idle | 23.3 → 30.0 | 50.0 → 33.4 | 2.10 → 2.05 (spread 0.20) |
| night | 23.0 → 30.0 | 50.0 → 33.4 | 1.65 → 1.90 (spread 0.30) |
| pan | 59.9 → 59.9 | 16.8 → 16.8 | 4.50 → 3.80 (spread 0.20) |
| zoom | 59.1 → 59.8 | 16.8 → 16.8 | 8.55 → 5.95 (spread 0.70) |
| fiesta | 58.1 → 58.1 | 16.8 → 16.8 | 3.75 → 3.70 (spread 0.10) |

Idle and night draw 30 fps instead of alternating 33/50 ms frames. Pan and zoom intervals were already at the display floor; their callback p95 improves by more than twice the baseline spread, and zoom long tasks fell from 7 to 0.5 per capture. The per-pass profile stages (`cellPass`, `labels`, `sideWork`, `lifePass`, `fixtures`, …) located the remaining cost: a tile returning to Life's view re-posted its geometry (about 9 ms at zoom p95), which the retained-geometry rule now avoids, and fixture repacking projected every fixture of the window tiles (about 5 ms), which culling to the window cut to about 1.8 ms on real tiles. Decoding accepted agents (`agentDecode`) costs 0.1 ms at p95. Startup (`readyMs` 22–30 s on this machine) is unchanged.

`pnpm perf:life --interleaved` against `76d03d2`, with a same-session `--control`: step (`traffic/*`) and the new `pack/desktop` row (byte-identical packed output) stay within twice the control change. The `visible/*` rows swing by up to +43% in the control on unchanged source (an arm-order bias on this machine); two of the fifteen land just past twice their control change (`desktop/16` +18.5% vs 17.5%; `mobile/64` +7.0% vs 5.5%) with unchanged visible code and equal outputs. In a baseline comparison the peddler row runs an unconfigured baseline arm, so it does not compare like for like.

## Cloud shadow GPU acceptance (2026-10-08)

The glyph-only hardware campaign in `apps/web/scripts/perf-clouds.ts` (which finds the glyph program by its label atlas, since select reads the clouds too) uses 1920×1080, DPR 1, high quality, Life off, fixed wall-clock time, seed, cover and displacement. Each zoom discards two warmups per mode, retains six balanced cloud-off/on pairs and six balanced off/off controls with 30 valid timer queries per block (180 retained samples per mode), and requires stable source/archive hashes and control output. Acceptance is median added cost within 0.5 ms or twice the control spread. On GTX 1650 SUPER / ANGLE D3D11, z16: pass, +0.330000 ms median, control spread 0.187812 ms, allowance 0.500000 ms, stable true; z18: pending, +0.300352 ms median, control spread 0.973724 ms, allowance 1.947448 ms, stable false. Both zooms exercise attenuation with complete hardware samples and no GL errors or disjoint events. Zoom 18 remains pending because off-mode output hashes change slightly, even after the one diagnosis and remeasurement disabled shimmer, pulse and wind motion. These numbers do not establish its acceptance or whole-frame performance; the pending gate is carried in the PR.

## Roof review acceptance (2026-10-01)

The original roof handoff did not clear performance acceptance: decode median was 8.895 to 12.406 ms (+39.5%), its control p95 was unstable, and hardware select-pass timing was unavailable. The neighborhood-identity GPU figures in the roadmap were measured at `c229e02`, before party walls, and are historical.

Review fixes use `packages/renderer/scripts/perf-roofs.ts --output=<task-folder>/decode.json`: isolated `c229e02` sources with the same dependency lock and archive bytes, two warmups, alternating baseline/candidate/control order, and at least ten measured rounds. Source/archive hashes must remain stable. On the thirty central z16 tiles, candidate decode median growth must be <=10% and p95 growth <=5%; identical-baseline control median and p95 must both remain within +/-5%. All archive zooms and median tile-budget overruns are reported separately. This regression gate does not clear the existing <16 ms absolute budget or establish browser frame rates.

The final 30-round comparison passes on Ryzen 5 2600X / Windows / Node 24.12.0. On the thirty central z16 tiles (900 samples per variant), baseline/candidate/control median is 6.8627/5.9397/6.8434 ms; p95 is 19.7836/17.3512/19.4239 ms. Candidate median improves 13.45% and p95 improves 12.30%; control drift is -0.28% median / -1.82% p95. All 356 archive tiles from z6-16 are included in diagnostics. Two earlier ten-round attempts were pending because control p95 drift exceeded 5%; the final expansion to thirty rounds was declared before running it, and all attempts remain in the handoff evidence. Source SHA-256: `2d81ed04b76f61804351eb3b694e0395e6b1e7c0527c220883327c01f8971241`; final archive SHA-256: `91c5e16ee223a9e5c7e5066637e9b0409490277bc8e1930870bff600a28d5a1b`. The current checkout includes concurrent plaza changes, so these gains are not attributed solely to roofs. The renderer regression gate is cleared locally. For the same thirty-tile fixture, transferred typed buffers total 3,605,513 bytes on baseline and 4,579,695 bytes on candidate (+27.02%); the new physical surface still costs bytes even after packing halves its per-vertex storage. Absolute per-tile budget overruns remain separate:

| Tile zoom | Baseline tiles with decode median >16 ms | Candidate tiles with decode median >16 ms |
|---|---:|---:|
| 6-9 | 0 | 0 |
| 10 | 1 | 1 |
| 11 | 1 | 1 |
| 12 | 1 | 1 |
| 13 | 3 | 3 |
| 14 | 5 | 3 |
| 15 | 6 | 6 |
| 16 | 2 | 2 |

The z16 outliers are `16/55193/30263` and `16/55193/30264` on both revisions. In total, 19/356 baseline and 17/356 candidate tiles exceed 16 ms median; the roof regression gate does not waive this absolute budget follow-up.

## Simulation experiments

### Complete workload and browser captures

`pnpm perf:world` compares complete seeded worlds against `00f1f6f` by default; `--baseline=<revision>` selects another revision. Both revisions load frozen renderer/shared source graphs, including their simulation, draw and snapshot helpers. Third-party dependencies must use the same lockfile. Regular fixtures use six fresh paired runs (three A-first, three B-first), with 90 warmup steps and 160 retained frames per arm. A discarded paired calibration warms both graphs; retained frames are interleaved, and median/p95 pool all 960 samples while preserving raw runs. `--control` loads two separate copies of the current graph for an A/A control; median and p95 drift must stay within ±5% before accepting task regression results. `--case=<comma-separated prefixes>`, `--samples=<count>`, `--runs=<even count>`, `--scratch=<task-folder>`, and `--output=<path>` narrow or configure a run. Reports record the benchmark process's scheduling priority; use identical priority for control and comparison.

Use `--gate-median=<fraction>` and `--gate-p95=<fraction>` to report explicit step/combined regression limits instead of the default dense-optimization gate. `--zoom=<zoom>` exercises the same matrix at another render scale. `--dialogue` retains speech admission metrics and its existing absolute/relative limits when no explicit gates are provided. Actual render scale is separate from the synthetic 0.9 m clearance minimum. `--allow-decorative-diff` removes only tile snapshot `decorations`, retaining exact mover, clock, scene, routing, ownership and pending-state comparisons; it is mutually exclusive with broad `--allow-diff`.

`pnpm verify:life --baseline=<revision> [--scratch=<path>] [--output=<path>]` requires an explicit baseline and reproduces 24 movement-equivalence and full-state replay rows at 30/60/120 Hz and 1/4/16 tiles. Scratch and output default to `test-results/` and `test-results/life-invariants.json`, relative to the checkout root. For task-specific outputs from a worktree, supply absolute paths to the task's folder in the main checkout's `.plans/`. Cross-rate effect equality assumes identical accepted motion and wind inputs, because movement integration is variable-step. Renderer type checking includes benchmark and verifier scripts. Keep task acceptance limits, pinned revisions, dated measurements and failed attempts in ROADMAP and the handoff evidence.

`pnpm diag:life` is the manual pinned-tile Naga acceptance diagnostic. It takes both machine-wide heavy slots and does not run in CI. Its default forty-case matrix uses 30 simulated seconds of warm-up followed by 300 measured seconds at 30 Hz and 1920×1080. From a worktree, use an absolute `--output` path in the task's main-checkout `.plans/` folder. A selected-case report establishes only that selection; full-matrix coverage requires every case. The 30/60-second `--probe-seconds` mode requires a case prefix and cannot establish acceptance.

Diagnostics are optional: `FrameProfiler.lifeDiagnostics` enables simulation hooks that observe eligibility, intentional holds, rejections, recovery and continuity without drawing extra RNG values or extending worker replies. Baseline and current captures use the same frozen `observe-life` observer and `MEASUREMENT_VERSION` (currently 3); change the version when measurement semantics change. Reports retain source graph, observer and input hashes, revision, viewport, warm-up, horizon and cadence. Compare only matched inputs and observer semantics, and keep each capture attributed to its recorded graph after later source fixes. Same-commit state/replay controls establish determinism; they do not establish equivalence to earlier behavior.

The matrix covers sparse traffic, crowded intersections, transit/vendor scenes, and alternating rain/shelter activity, with 1/4/16 loaded tiles and desktop/phone viewport bounds at z18. Transit and rain fixtures use a jeepney fleet so eligible stop service is exercised. Timed synthetic fixtures explicitly use a 0.9 m minimum ground footprint and 10×18 pixel packing cells; these are declared test inputs. The browser capture uses the real viewport, density and DPR. Full `LifeWorld.step`, visibility, packing, and combined CPU costs have individual-run and aggregate median/p95 results. Exact visible outputs are compared for 300 frames with 0/0.9/3 m footprint changes, with mover/scene state and packed texels compared every 30 frames. Actual populations, scene activity, source graph hashes, dependency hash, runtime, CPU, and heap deltas accompany the timings. Heap deltas are diagnostics; structural tests check retained ownership. Source changes during a run invalidate its comparison.

`--overhead` adds balanced pairs of plain and instrumented runs (`--runs` controls their count), including profiling setup/sample storage in instrumented combined CPU time. Instrumented reports also contain raw samples and clearance stage summaries. Normal timing runs disable the profiler. `--pan` runs the four dense kinds through a 4x4 window shifted one column right every 30 frames, eight times (270 frames total). The initial population is outside timing. It reports sync-plus-step (`syncFrame`) separately from other steps, still running visibility on every frame, and implies `--allow-diff` because eviction can change the metric reference between revisions. The gate requires at least 10% median step improvement in every dense target and at most 5% p95 regression in step or combined cost elsewhere; repeat any apparent regression before accepting or rejecting the change. Reports remain in ignored `test-results/`.

`AtlasOptions.profiling` defaults to false. When enabled, `getProfile()` returns a detached snapshot of at most 4,096 callback samples, the retained window's `spanMs`, overwritten sample count `dropped`, available `gpuRenderer` (otherwise null), and stage median/p95 values; `resetProfile()` releases samples and clears the dropped count, and context loss also resets them. GPU identity is read from the renderer's own context at creation and after restoration, only with profiling enabled. The stage counters cover callback CPU time, drawing, simulation, clearance preparation/checks, visibility, packing, upload, tile spawning/settling, terrain preparation/road indexing/revalidation/encoding, main-thread terrain acceptance and tile uploads, worker frame round-trip latency, and a reply-clone proxy. Clearance is included in simulation or tile sync time. Packing/upload are included in drawing and callback time; simulation is included there only on the inline path. Missing stages have zero samples and null quantiles. GPU time retains its separate asynchronous counter. Quantiles are calculated on request, outside the frame path.

The `?debug=1` panel enables profiling and offers Reset, Capture 30 seconds, and Download. Its UI is loaded only on request. Tests can shorten captures with the debug-only `captureMs` parameter, cached before URL mirroring removes it; share URLs omit it. Captures include raw bounded samples, settings and camera at both ends, viewport/DPR, browser and available GPU backend information. Backend classification distinguishes hardware-reported, software and unidentified renderers. If samples were overwritten, the panel reports the retained window and dropped count. Panel text lets map dragging pass through; its controls receive clicks.

`pnpm perf:browser --scene idle|pan|zoom|night|fiesta --output <absolute path>` captures one matched scene (1920×1080, High quality, breeze, Life on): idle (noon, no input, pointer off the canvas), pan (30 arrows each way every 250 ms), zoom (wheel 9 notches in and out every 100 ms at the view center, z16–z19), night (the idle scene at 22:00 with beams) and fiesta (the first season with a street event and a Mass, its street event played, then 15 arrows right and left every 500 ms, twice). Each report adds a `summary` (`apps/web/scripts/perf-browser-report.ts`): drawn-frame interval p50/p95 from consecutive drawn samples, callback p95, stage p95s with stages that never ran marked missing rather than zero, smoothed `lifeMs`/`cellPassMs`, long tasks and dropped samples; and `scene` metadata with the display cadence, device and effective DPR, camera, season, event and tile pin. Without `--scene`, `pnpm perf:browser` prepares the current static export, serves it locally on port 3198 (`E2E_PORT` overrides it), and captures a visible desktop Chromium with calm and storm wind at noon. It warms up for five seconds after tiles finish loading, then alternates opposite arrow inputs every 250 ms for a 30-second active-camera capture. `--pan` instead runs one calm pass with 30 arrows each right/down/left/up at 250 ms, saved as `test-results/browser-pan.json`. A browser PerformanceObserver records long tasks whose start falls inside the capture window, excluding warmup; reports contain their count, p95, maximum and raw start/duration samples. Reports without that flag are `test-results/browser-calm.json` and `browser-storm.json`; software backends establish functional behavior only. For a physical phone later, open the same static site with `?debug=1`, allow the initial tiles to load, and use the same capture/download controls. Phone viewport CPU fixtures and software browser timings do not establish physical-phone performance.

Combined unit scenarios run 180 simulated seconds with one fixed seed using bounded test populations; benchmark fixtures retain full populations. Controlled scene fixtures retain two seeds and ensure purchasing, boarding, hidden passengers and returning complete through the world's collision guard. Lifecycle checks also retain two seeds and repeat 100 pan-away/return and tile eviction/reload cycles, verify seeded respawn and frozen out-of-view poses, and check unique ownership, queue capacities, seats, service limits, finite coordinates and bounded cooldown storage. Focused replays cover 30/60/120 Hz and oversized-step clamping. Collision scratch buffers are per index/world, clear owner references after queries, and stored bodies use per-owner double buffers so rejected trials cannot overwrite accepted reservations. Transform caches release evicted tiles immediately.

The September 30, 2026 comparison against `00f1f6f` retained these allocation changes. Both complete 24-case matrices passed the 10% dense-step / 5% p95 gate; the repeat used the refined transit fleet and changing-footprint correctness checks. On the Ryzen 5 2600X, Windows 10, Node 24.12.0, the repeat reduced dense median step time by 16.3–40.5% and combined step/visibility/packing time by 7.1–36.0%. Every exact state/output/packed-texture comparison passed. No measured step or combined p95 regressed; the smallest combined p95 improvement was 0.2%, within timing noise. Runtime source SHA-256: `956705c0ee6df956321131a56d6d66f1303e29a67109d6b26bec22fb34684a4d`.

| Desktop fixture, 16 loaded tiles | Baseline step median, ms | Current step median, ms | Median reduction | Step p95 change |
| --- | ---: | ---: | ---: | ---: |
| Crowded intersection | 6.837 | 5.314 | 22.3% | −29.5% |
| Transit/vendor scenes | 7.581 | 5.628 | 25.8% | −21.0% |
| Rain/shelter activity | 7.016 | 5.169 | 26.3% | −16.8% |

Five alternating plain/profiled pairs for `transit/1/desktop` measured 4.816/4.975 ms median combined CPU time, a 3.3% instrumentation overhead. This is a representative synthetic workload, not an overhead bound for every browser or density. The profiler remains off by default.

The visible-browser captures used Chromium 153, a GTX 1650 SUPER reported through ANGLE Direct3D11, 1920×1080 at DPR 1, Naga at z18/noon, 17 loaded tiles, and alternating camera inputs. Both ends were focused and visible. The 30-second calm/storm captures averaged 59.5/59.6 drawn frames per second; callback CPU median/p95 was 13.4/17.6 ms calm and 12.7/17.1 ms storm. Median per-frame clearance share of simulation time was 71.6/72.8%. These captures validate the current desktop workload, with occasional callbacks above the 16.7 ms frame budget. They establish no physical-phone result or before/after browser FPS gain.

The October 1, 2026 clearance comparison against `1886fdbe` preserved exact state, visible output and packed texels across all 30 fixtures. Dense 16-tile desktop median step times changed from 5.565 to 5.432 ms (junction), 6.255 to 5.866 ms (crossroads), 5.860 to 5.540 ms (transit), and 5.966 to 5.584 ms (rain); step p95 improved by 8.7%, 20.3%, 9.0% and 10.1%, respectively. Three initial step/combined p95 regressions did not repeat above 5%. The 10% dense median improvement gate **did not pass**; the change was kept for its p95 gains and the result is recorded here. After terrain caching, all six crossroads fixtures remained exact with no p95 regression; 16-tile desktop median was 6.427 to 6.077 ms, p95 8.086 to 7.344 ms. This also missed the 10% median target. The obsolete `crowded` scenario name is now `crossroads`; full reports remain in ignored `test-results/world-clearance*.json` and `world-terrain.json`. These CPU comparisons precede the worker dependency and do not measure browser frame-rate gains.

A paired production-export capture on October 1 used Chromium 153, the GTX 1650 SUPER through ANGLE Direct3D11, 1920×1080/DPR 1, z18/noon/calm, High quality, and 30 seconds of panning into newly loaded tiles (30 arrows each right/down/left/up at 250 ms). The inline comparison selected `lifeWorker: false` by replacing only the host condition in the served renderer response; the export on disk stayed unchanged. Both paths therefore included the clearance and terrain-cache changes. The normal production worker returned 1,970 frames and 21 terrain snapshots during warmup/capture, drew up to 332 agents, and reported no page or worker errors. These are one pair of local desktop captures, not a physical-phone or general FPS guarantee.

| Stage | Inline median / p95, ms | Worker median / p95, ms |
| --- | ---: | ---: |
| Main animation callback | 6.3 / 11.3 | 1.2 / 3.1 |
| Life step | 4.7 / 8.5 | 5.0 / 8.0 |
| Tile sync | 0.0 / 46.0 | 0.0 / 53.4 |
| Terrain rebuild | 26.8 / 38.0 | 24.5 / 84.0 |

Step, sync and terrain figures in the worker column measure worker CPU; callback figures do not include asynchronous main-thread snapshot reconstruction. Terrain rebuilds were infrequent (18 inline and 17 worker during the capture), so their p95 is sensitive to individual arrivals. The worker moves these costly sync operations off the animation callback but can delay fresh agent results. Raw captures are `test-results/life-inline-pan-profile.json` and `life-worker-pan-profile.json`. The emitted simulation chunk is 142,748 bytes (48,631 gzip); its complete worker dependency graph, including shared chunks and runtime, is 356,520 bytes (120,486 gzip). None of those worker chunks contains `twgl` or `getContext`. Production budgets pass: 165 KB initial JS, 58 KB renderer chunk, and 2.1 MB tiles.

The WebGL canvas loads as a separate client chunk, and its download starts when the city module evaluates in the browser, overlapping hydration while the HUD and page content initialize. Initial gzipped JavaScript has a 250 KB budget; the renderer chunk has a separate 120 KB budget. The budget check requires one identifiable asynchronous renderer chunk and fails if it is missing or ambiguous.

### Terrain snapshots and tile-arrival measurements (October 1, 2026)

Terrain replies contain prebuilt polygon indexes: flat Float64 coordinates/bounds/bin keys and Uint32 polygon/ring/bin offsets and polygon ids, transferring 21 buffers. The main thread accepts three read-only indexes in constant time. Queries binary-search the worker-built bins and lazily materialize only polygons needed for narrow-phase hits. Worker encoding now includes flattening/sorting the bins; that cost is reported separately.

**An incremental terrain candidate was tested and rejected by its acceptance gate; production rebuilds terrain on every tile-set change and sends prebuilt indexes.** The preserved candidate keeps the first loaded tile's metric anchor until an empty sync or traffic reset. It swap-removes evicted polygons, adds only new tile contributions to persistent ground indexes, and replaces changed road fragments by identity. CrossingIndex construction and crossing subtraction retain their original order. Removal-only updates skip idle/parking/stall revalidation because those checks use only roads and trees. A numeric version invalidates transferred snapshots. Evicted crossing tokens release owner references while retaining identity until surviving road dependencies update.

These are one local desktop capture per revision, not a phone result or a general FPS guarantee: Ryzen 5 2600X, Windows 10, Chromium 153/ANGLE GTX 1650 SUPER, 1920x1080/DPR 1, z18/noon/calm, High quality, with 30 seconds of tile-crossing arrows. Profiling includes the extra reply clone. Terrain-arrival counts differ and rare-stage p95 values are sensitive to individual arrivals. `terrainSnapshot` excludes later lazy polygon queries, which are included in packing. Each table cell is **median / p95 ms (count)**.

| Stage | Expanded snapshot | Prebuilt indexes | Incremental candidate |
| --- | ---: | ---: | ---: |
| `callback` | 1.60 / 3.70 (1801) | 1.60 / 3.80 (1800) | 1.50 / 3.50 (1800) |
| `terrainSnapshot` | 10.20 / 19.50 (18) | 0.00 / 0.10 (18) | 0.00 / 0.10 (16) |
| `lifeLatency` | 7.50 / 14.40 (1667) | 8.20 / 19.60 (1605) | 7.60 / 13.60 (1697) |
| `sync` | 0.00 / 65.30 (120) | 0.00 / 80.80 (118) | 0.00 / 41.80 (117) |
| `spawn` | 9.60 / 49.00 (11) | 12.20 / 45.00 (11) | 11.60 / 24.70 (9) |
| `settle` | 7.70 / 76.30 (11) | 17.20 / 82.20 (11) | 13.00 / 40.70 (9) |
| `terrainRebuild` | 29.90 / 166.30 (18) | 29.50 / 140.20 (18) | 9.20 / 26.30 (16) |
| `terrainRoads` | 15.10 / 94.60 (18) | 13.30 / 70.00 (18) | 7.60 / 16.30 (16) |
| `terrainRevalidate` | 1.10 / 8.30 (18) | 1.20 / 13.10 (18) | 1.80 / 3.40 (9) |
| `terrainEncode` | 0.80 / 8.60 (18) | 17.60 / 119.40 (18) | 17.20 / 33.80 (16) |
| `tileUpload` | 0.20 / 0.40 (11) | 0.10 / 0.40 (11) | 0.20 / 0.60 (9) |
| `replyClone` | 0.40 / 0.90 (1667) | 0.40 / 1.00 (1605) | 0.40 / 0.90 (1697) |
| `clearanceBuild` | 1.10 / 1.90 (1667) | 1.10 / 2.00 (1605) | 1.10 / 1.90 (1697) |
| `clearanceChecks` | 2.00 / 4.70 (1667) | 2.20 / 4.80 (1605) | 2.10 / 4.00 (1697) |
| `step` | 5.70 / 9.90 (1667) | 6.20 / 11.30 (1605) | 5.80 / 9.20 (1697) |

The expanded-snapshot measurements justified trying both alternatives: snapshot p95 is above 1 ms, rebuild p95 is above 16 ms, and spawning plus settling is 36.9% of the slowest 5% of sync samples (39.8% with prebuilt indexes), below the 50% stop threshold. Prebuilt indexes meet the <0.2 ms snapshot-acceptance target, while worker encoding increases from 0.8/8.6 to 17.6/119.4 ms median/p95; the worker is busy for that time, so agents can pause briefly when tiles arrive. The incremental candidate lowers browser latency p95 from 19.6 to 13.6 ms; its synthetic pan gate is recorded below.

Browser decode averages (expanded / prebuilt / incremental) are 22.00 / 20.30 / 20.14 ms (the prebuilt value is taken from its raw report). All three captures contain zero main-thread long tasks. Upload p95 stays below 2 ms and no recorded upload reaches 8 ms. Reply-clone p95 is 0.9 / 1.0 / 0.9 ms: prebuilt indexes reach the >=1 ms threshold for revisiting agent replies, with no unexplained long tasks. Clearance-build p95 is 1.9 / 2.0 / 1.9 ms and step p95 is 9.9 / 11.3 / 9.2 ms, so clearance storage is not flagged. These are follow-up measurements only; no clearance-storage, agent-reply, tile-decode or upload optimization is included.

`pnpm perf:tiles [--city=<slug>] [--rounds=<n>]` reads a local PMTiles archive through FileHandle ranges, scans all nonempty tiles at z15 through maxZoom, and reports per-tile medians over five rounds. Parse reads all properties/geometries; build repeats the tile worker's full geometry conversion with a fresh id registry. File IO and archive decompression are outside both timers. `--output=<path>` preserves separate runs. Source/lock/archive hashes and environment accompany the report. The CPU-profile pass uses `node --cpu-prof --cpu-prof-dir=test-results/tiles-cpuprof --import tsx packages/renderer/scripts/perf-tiles.ts --rounds=1 --output=test-results/tiles-decode-cpuprof.json`.

| Zoom | Tiles | Build median / p95 / max, ms | Parse median / p95, ms | Tiles >16 ms |
| --- | ---: | ---: | ---: | ---: |
| 15 | 82 | 0.173 / 28.714 / 65.151 | 0.019 / 1.577 | 8 |
| 16 | 216 | 0.124 / 12.273 / 36.823 | 0.015 / 0.889 | 8 |

**Decode follow-up is flagged by the browser average >=16 ms.** The archive-wide median differs from browser decode by much more than 2x, so the harness cannot support conclusions about browser decode performance. Its corpus includes many sparse tiles, unlike the dense Centro view. Across that corpus only, summed parse medians are 6.7% of summed build medians; the rest of geometry building accounts for most of the measured time. 16/298 tiles (5.4%) exceed 16 ms, below the independent >10% flag.

The ten slowest tiles **at each zoom** (build / parse ms; feature count):

| Tile | Build, ms | Parse, ms | Features |
| --- | ---: | ---: | ---: |
| 15/27597/15131 | 65.151 | 4.652 | 2721 |
| 15/27596/15132 | 63.515 | 3.669 | 3990 |
| 15/27596/15131 | 63.244 | 3.880 | 2832 |
| 15/27597/15132 | 40.708 | 1.997 | 1833 |
| 15/27598/15132 | 28.714 | 1.569 | 1438 |
| 15/27595/15132 | 24.729 | 1.577 | 1734 |
| 15/27598/15131 | 21.110 | 1.005 | 1018 |
| 15/27597/15130 | 17.204 | 0.965 | 853 |
| 15/27595/15130 | 13.686 | 1.068 | 519 |
| 15/27596/15130 | 13.494 | 0.766 | 620 |
| 16/55193/30263 | 36.823 | 1.628 | 1117 |
| 16/55193/30264 | 28.264 | 1.674 | 1529 |
| 16/55193/30262 | 22.029 | 1.250 | 791 |
| 16/55192/30265 | 19.967 | 1.789 | 1197 |
| 16/55192/30264 | 18.861 | 0.998 | 1052 |
| 16/55191/30264 | 17.116 | 0.889 | 959 |
| 16/55192/30263 | 16.882 | 1.259 | 880 |
| 16/55195/30263 | 16.241 | 0.842 | 740 |
| 16/55194/30262 | 15.288 | 1.131 | 818 |
| 16/55194/30263 | 12.422 | 0.906 | 851 |

CPU profile, top 15 functions by self time across the whole one-round process, including startup, IO and GC. TypeScript locations from tsx are generated line 1; unambiguous original declaration lines are noted, not presented as sampled instruction locations.

| Function | File:line | Self, ms |
| --- | --- | ---: |
| `buildTileGeometry` | `packages/renderer/src/raster/geometry.ts:1 (declaration 670)` | 210.175 |
| `finish` | `packages/renderer/src/raster/geometry.ts:1 (declaration 316)` | 156.834 |
| `spawnSync` | `node:internal/child_process:1105` | 120.690 |
| `(idle)` | `(native):0` | 113.766 |
| `(garbage collector)` | `(native):0` | 98.006 |
| `(anonymous)` | `packages/renderer/scripts/perf-tiles.ts:1` | 89.632 |
| `VectorTileFeature` | `node_modules/.pnpm/@mapbox+vector-tile@3.0.0/node_modules/@mapbox/vector-tile/index.js:15` | 63.183 |
| `__name` | `packages/renderer/src/raster/geometry.ts:1` | 60.382 |
| `set TextDecoder` | `(native):0` | 58.358 |
| `(anonymous)` | `packages/renderer/src/raster/geometry.ts:1` | 51.078 |
| `compileSourceTextModule` | `node:internal/modules/esm/utils:316` | 49.721 |
| `principalAxis` | `packages/renderer/src/raster/geometry.ts:1 (declaration 485)` | 39.822 |
| `(program)` | `(native):0` | 35.491 |
| `lineLengths` | `node:internal/source_map/source_map_cache:257` | 31.650 |
| `vertex` | `packages/renderer/src/raster/geometry.ts:1` | 28.932 |

Both prebuilt indexes and the incremental candidate pass production budgets: initial JS 165 KB / 250 KB, renderer 58 KB / 120 KB, tiles 2.1 MB / 40 MB. With prebuilt indexes the simulation chunk is 143,126 bytes / 48,706 gzip, with the full six-chunk worker graph 358,447 / 121,045 bytes. The incremental candidate is 143,964 / 48,897 for simulation and 360,406 / 121,563 for the graph. Neither graph contains `twgl` or `getContext`.

**The incremental candidate's stop gate fired.** The five-run pan comparison against `b827946` did not reach a 30% syncFrame p95 reduction in any dense kind, despite improved browser latency. None of its production code is committed. The tested candidate, including its regression tests, is preserved locally as `.plans/paused/terrain-followup/terrain-incremental-candidate.patch` (also retained in `test-results/`). Its SHA-256 is `21e6f1568488d05c6aa7e93199c4bb5161a8b67be5a45b29a73678c3ddd2057c`; `git apply --check` succeeds against `7e8786f`. Later diagnostic edits in `occupancy.ts` require adapting that hunk before reapplying it. The accepted runtime contains the clearance/terrain caching plus prebuilt indexes. Candidate checks and captures above describe the rejected experiment.

| Dense pan fixture | SyncFrame baseline to candidate median / p95, ms | SyncFrame p95 change | Step baseline to candidate median / p95, ms | Step p95 change |
| --- | ---: | ---: | ---: | ---: |
| junction/16/pan | 42.910 / 62.961 to 41.794 / 55.083 | -12.5% | 6.314 / 9.894 to 6.631 / 10.158 | +2.7% |
| crossroads/16/pan | 40.533 / 55.378 to 43.564 / 49.234 | -11.1% | 6.630 / 9.403 to 6.641 / 9.781 | +4.0% |
| transit/16/pan | 45.769 / 54.859 to 46.233 / 53.464 | -2.5% | 6.509 / 10.284 to 6.657 / 9.526 | -7.4% |
| rain/16/pan | 44.351 / 53.208 to 46.227 / 55.802 | +4.9% | 6.410 / 9.508 to 6.511 / 9.595 | +0.9% |

No pan step or syncFrame p95 regression exceeds 5%, so none requires a repeat. The candidate's non-pan full timing/equality matrix was not run: the pan stop gate was evaluated first to avoid a lengthy benchmark for a candidate that cannot ship. The candidate passes the existing worker/direct and cell-guard equality tests and new incremental/fresh terrain tests, but no claim of all-fixture equality is made. The noisy preliminary p95 regressions in the expanded-snapshot run were not acceptance evidence or repeated; the prebuilt-index one-sample timing values likewise have no inferential use.

Verification: the expanded-snapshot and prebuilt-index revisions passed exact state/visible/packed comparisons in all 30 original fixtures. The prebuilt-index equality-only run uses `--runs=1 --samples=1`; its timing rows are not performance estimates. The initial expanded-snapshot timing matrix overlapped the pan harness and has contention, so it is not used for acceptance. Changed tests, renderer typecheck, web typecheck and script typecheck pass. Early concurrent test runs had timeout-only failures; focused reruns passed, and the candidate's 400 affected tests passed with `--maxWorkers=2`. `pnpm lint` reports only five pre-existing ignored `.plans` scratch-script parsing errors; lint excluding `.plans/**` passes. Full CI and desktop/mobile e2e are left to CI. Pan setup was corrected to exclude initial population and measure exactly eight window changes. The candidate road-cache identity tests retain polygon references before updates because the access object is now persistent; guard equality tests retain their assertions.

#### Real-tile follow-up: control gate stopped optimization (October 1, 2026)

The real-tile follow-up keeps its housekeeping and control harness: `.plans/**` is ignored by normal lint, the candidate patch is preserved outside transient test output, and the performance scripts share a FileHandle archive reader. `PolygonIndex.stats()` is read-only and is called outside timed simulation work. A testing accessor also reports blocked/water indexes and reads bins from older revisions without adding a LifeWorld public method.

`pnpm perf:world --baseline=<revision> --real[=<city>] --pan --output=<path>` decodes the real tiles once before timing and gives the same tile objects to each revision. The initial registered fixture is Naga: z16, x55189–55198, y30262–30265. Other city slugs fail explicitly until they have a registered fixture. All 40 tiles existed; none were skipped. Fewer than 24 tiles is a stop condition. A 4×4 window shifts right one column every 30 frames for six shifts over 210 frames. The z18 camera follows the window centre at 1920×1080, dt=1/30, noon/calm, activity 1, city-pack traffic/life configuration, and 0.9 m clearance minimum.

Each run uses a FrameProfiler and its revision's own snapshot encoder. Initial sync and initial encoding are excluded. One complete paired warmup precedes five alternating baseline/current pairs. `syncFrame` measures sync plus step on the six shift frames; `step` measures the other 204 frames. Encoding happens outside those timers only when the terrain version changes. Other stages retain only actual samples, never synthetic zeroes. Table values are the median of five per-run medians / median of five per-run p95s, with sample counts summed. With only six arrivals per run, each arrival-stage p95 is that run's maximum. The JSON retains every frame sample and each run's summaries, statistics, parameters, source/dependency/archive/config hashes, and machine information.

The control invocation was `pnpm perf:world --baseline=HEAD --real --pan --output=test-results/world-real-pan-base.json`, with HEAD at `7c3e0dd`. To reproduce the same comparison, pin `--baseline=7c3e0dd` while using that revision's runtime sources. Both source hashes were exactly `ba258162fa13b20b8bb94659f8124ad38de1643d3f5caed8cb6656f7c1958a1d`. Using `7c3e0dd` rather than `7e8786f` for this control ensures byte-identical source graphs, including diagnostics. The process was Node 24.12.0 on Windows 10.0.19045, Ryzen 5 2600X. No tests or builds ran alongside the capture.

| Stage | Identical baseline median / p95 ms (count) | Identical current median / p95 ms (count) | p95 change |
| --- | ---: | ---: | ---: |
| `syncFrame` | 134.57 / 173.80 (30) | 128.38 / 169.20 (30) | -2.65% |
| `step` | 5.78 / 11.48 (1020) | 5.85 / 12.80 (1020) | +11.49% |
| `sync` | 123.60 / 166.37 (30) | 123.44 / 162.40 (30) | -2.39% |
| `spawn` | 18.61 / 32.72 (30) | 19.47 / 36.38 (30) | +11.21% |
| `settle` | 43.66 / 56.55 (30) | 43.81 / 61.72 (30) | +9.14% |
| `terrainRebuild` | 52.15 / 66.11 (30) | 49.24 / 63.78 (30) | -3.52% |
| `terrainRoads` | 28.75 / 38.09 (30) | 27.74 / 32.73 (30) | -14.09% |
| `terrainRevalidate` | 1.67 / 2.85 (30) | 1.73 / 2.37 (30) | -16.68% |
| `terrainEncode` | 26.83 / 37.49 (30) | 28.59 / 40.82 (30) | +8.89% |

Both revisions and all five runs returned the same final-window bin statistics:

| Index | Polygons | Bins | Items | Max bins per polygon | Mean bins per polygon |
| --- | ---: | ---: | ---: | ---: | ---: |
| roads | 2462 | 16021 | 27211 | 360 | 11.05 |
| forbidden | 2596 | 15998 | 28430 | 360 | 10.95 |
| trees | 28 | 446 | 544 | 360 | 19.43 |
| blocked | 3836 | 12104 | 19439 | 140 | 5.07 |
| water | 10 | 4107 | 4335 | 1363 | 433.50 |

**The control's ±5% noise gate failed** for step and encoding p95; syncFrame and rebuild passed. No rerun was selected to obtain a passing control. An unrelated Next process, outside this workspace, consumed 6.66 CPU seconds during a subsequent two-second diagnostic interval (about 3.3 cores). It was not stopped or changed. This is a plausible contention source, not proof of why particular samples were slow. Encode per-run p95 ranged from 35.89–63.54 ms on the baseline and 36.61–98.04 ms on current. These timings establish measurement instability, not a regression between identical revisions.

The road/forbidden max-bin count does exceed the >200 threshold for a bin-coverage trial, despite their means staying below 20. It confirms bbox inflation, but does not establish how much encoding time it causes. **The planned optimizations were skipped because the control was too noisy**: no coverage change, snapshot cheapening, incremental-terrain re-evaluation, or decode optimization was attempted or committed. The incremental candidate keeps its rejected status; it has not been judged by the real-tile harness. Tile-decode work does not depend on terrain, but it also waits for a valid control measurement. Accordingly `perf:tiles --strip`, `--tiles`, and `--baseline` are still planned flags, not implemented interfaces.

For a later coverage trial, geometric coverage with pad 0 is insufficient: a tiny gap near a grid corner can still hit under `segmentCrossing`'s tolerance while the body and polygon occupy distinct geometric bins. Preserve a conservative tolerance halo, clipped to the original bbox bin set. `hits` must stay exact; `near` may remove only false positives that cannot affect bodies contained in the queried swept clearance envelope. A later decode comparison must use each revision's registry factory and check every archive zoom, rather than just the existing z15+ scan. Browser `decodeMs` remains a mean over up to 50 recent decodes, distinct from the archive's per-tile medians.

Local verification: normal lint, renderer typecheck, renderer-script typecheck, and all 394 affected tests in 38 files passed. The unchanged z15+ tile scan also exercised the extracted reader with one round; its timings are not acceptance evidence. Runtime rendering behavior is unchanged, so production/budget rebuilds, browser captures, the full suite, and desktop/mobile e2e were not repeated; full CI remains responsible for its normal checks. The accepted follow-up consists of housekeeping, diagnostics/harnesses, and this report. Optimization commits and their acceptance checks were skipped because the control failed its noise gate.

Raw reports remain in ignored `test-results/`: `browser-pan-baseline.json`, `browser-pan-b.json`, `browser-pan-c.json`, `tiles-decode.json` (including hotspot summary), `tiles-decode-cpuprof.json`, `tiles-cpuprof/*.cpuprofile`, `world-terrain-profile.json`, `world-terrain-snapshot.json`, `world-pan.json`, and `bundle-terrain-{b,c}.json`.

### Earlier isolated prototypes

`pnpm perf:life` compares seeded simulation fixtures against a Git revision (`--baseline=<revision>`). Both revision arms freeze their complete renderer/shared source graphs and require the same lockfile. The harness checks exact visible outputs and mover states before timing. It calibrates a shared batch size, discards 250 paired calibration batches, and uses at least 90 warmup batches for each fresh pair. The default six runs balance three A-first and three B-first isolated arm blocks; `--interleaved` alternates sample batches within each pair. `--runs=<even count>` and `--samples=<count>` configure repetitions. Median and p95 pool retained samples, with individual runs preserved. Reports include source/dependency hashes, runtime, process scheduling priority, protocol, warmup and batch sizes. An unchanged `--control` must stay within ±5% median and p95 before interpreting regression results. Use the same protocol and priority for control and comparison, and retain failed controls and comparisons.

Two prototypes were tried this way and rejected; their code is in the history before December 26, 2026. The candidate prototype pooled metadata, delayed headings and appearances until selection, and used a stable bounded heap above the 1,200 ordinary-agent cap. The following prototype reused line/direction groups and scanned lateral/width buckets in reverse progress order.

Fixtures cover 1/4/16/64 tiles with desktop and phone viewport bounds, an artificial repeated-coordinate crowd, and 16/120/600 mixed vehicles. The artificial crowd uses tile simulations directly so collision settling does not remove repeated-coordinate agents; its stepping deliberately excludes cross-tile collision handling. These measurements isolate placement and following costs. They do not establish browser FPS, GPU cost, or performance on a physical phone.

Retain a complex simulation optimization only when its dense target cases improve median CPU time by at least 10% and repeated runs show no p95 regression greater than 5% in other cases. Preserve agent density, visual output, activity rules, traversal/tie order, and seeded random streams. Otherwise retain the existing production algorithm.

The September 30, 2026 run (Node 24.12.0, Windows x64, snapshot SHA-256 `99e0309dff1e577d96ee0fc245194ab4d0a7192ade5a6a2da738f8146b266f5d`) rejected both prototypes for production:

| Prototype / fixture | Baseline median, ms | Prototype median, ms | p95 change |
| --- | ---: | ---: | ---: |
| Candidates, desktop / 1 tile | 0.266 | 0.731 | +174.5% |
| Candidates, phone bounds / 1 tile | 0.122 | 0.263 | +203.8% |
| Candidates, artificial crowd / 16 tiles | 13.080 | 9.650 | −36.2% |
| Candidates, artificial crowd / 64 tiles | 28.151 | 13.049 | −59.2% |
| Following buckets, 600 vehicles | 0.265 | 0.463 | +60.5% |

Candidate pooling improved the large artificial crowd but regressed small views. Following buckets regressed all three traffic sizes; a second complete traffic run confirmed the direction (600 vehicles: median 78.5% slower, p95 52.7% slower). Exact output and mover-state comparisons passed. The JSON reports are written to ignored `test-results/` files. These are local experimental results, not a claim that the frame-rate budgets have been reached.
