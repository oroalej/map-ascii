# Roadmap — ASCII Atlas

ASCII Atlas is a generic engine for ASCII city maps. **This roadmap focuses on Naga City.** Phases 1–5 build the map, tours, timeline and historical depth against Naga. Naga-specific tasks and acceptance criteria are marked **(Naga)**. Details are in [`docs/cities/naga.md`](cities/naga.md).

Work phase by phase. Each phase ends with its acceptance criteria met, tests green, and a short note appended to the "Log" at the bottom of this file.

**Status reviewed 2026-10-09.** Phases 0–2 are implemented, Phase 3 has eleven verified tours with no drafts, and Phases 4–5 remain open. Living city extensions have shipped alongside the core phases.

## Next steps

1. **(Naga)** Fill the gap between 1887 and 2016. The best lead is the 1:5,000 US Army town plan of 1944, compiled from a 1939 survey; then aerial and satellite pictures from the 1940s on.
2. Old photographs and an exact prewar plan for the timeline (`docs/cities/naga.md`, Phase 5).
3. Keep additional Life features queued while completing the timeline.

## Phase 0 — Scaffold

**Tasks**
- [x] pnpm workspace with `apps/web` and `packages/{renderer,data,content,shared}`; shared `tsconfig.base.json` (strict).
- [x] Next.js App Router app with `output: 'export'`, a full-screen canvas page, and a dark theme.
- [x] ESLint and Prettier; Vitest and Playwright configured; root scripts `dev`, `data:build`, `test`, `test:e2e`, `lint`, `typecheck`.
- [x] zod schemas in `packages/shared` for Landmark, NameHistory, Event, Tour, and CameraState.
- [x] CI (GitHub Actions) running lint, typecheck, and unit tests.

**Accept when**
- `pnpm dev` shows a blank dark canvas.
- All scripts run without error.
- CI is green.

## Phase 1 — Generic foundation + Naga Centro prototype (prove the look)

**Tasks**
- [x] `City` zod schema in `packages/shared`. Switch `LocalizedText` to "`en` + the city's declared languages" (`DATA.md` §4).
- [x] City pack layout: move content under `packages/content/cities/<slug>/`, and add `cities/naga/city.json` **(Naga)**. The validator walks every city pack.
- [x] Pipeline takes `--city` (default: all registered cities), and writes `raw/<city>/`, `build/<city>/`, `<city>.pmtiles`, and `<city>.meta.json`.
- [x] Web app reads the city's meta for bounds and default camera. Remove the hardcoded Naga camera from the store, the hardcoded tiles URL, and the hardcoded canvas `aria-label`.
- [x] Data pipeline steps 01–05 for the Naga detail bbox only (no Region layers yet). Output `naga.pmtiles` **(Naga)**.
- [x] Renderer:
  - [x] tile loading in a worker
  - [x] cell pass (class and id buffers)
  - [x] glyph atlas
  - [x] glyph pass
  - [x] road connectivity LUT
  - [x] water animation
- [x] Map camera: pan, zoom anchored at the cursor, min/max zoom, bounds.
- [x] Theme file with the classes from `SPEC.md` §4.
- [x] Attribution line.

**Accept when**
- **(Naga)** The Centro renders as recognizable ASCII at z14–z18: the river, major roads with correct box-drawing junctions, and buildings.
- No city names, coordinates, or tile filenames are hardcoded in `packages/renderer` or `apps/web` (grep check). City specifics come only from the city pack and the generated meta.
- 60 fps pan and zoom on desktop.
- Unit tests cover the glyph LUT and camera math.

## Phase 2 — Whole city and core UX

**Tasks**
- [x] Region layers (coastline, major roads, water, DEM terrain ramp) and zoom-level crossfades.
- [x] Label placement with collision; subdivision and street names.
- [x] Picking (hover highlight, click select), plus the info panel populated from OSM tags and content.
- [x] Search (pipeline step 06 → `<city>.search-index.json`, MiniSearch, `/` shortcut, fly-to).
- [x] `app/[city]/` route with static params from the city registry. `/` redirects client-side to the only city.
- [x] Fly-to animation; URL state sync; share button; HUD (scale, subdivision with the city's local label, coordinates).
- [x] Mobile gestures and bottom-sheet panel; reduced-motion support.
- [x] Zoom-out limit: the minimum zoom is the one that fits the city's `regionBounds` in the viewport (recomputed on resize), and the view stays over the region.
- [x] Top-right corner: a legend of what each glyph means, listing the classes visible at the current zoom (derived from the theme, never hardcoded).
- [x] Top-right corner: the current zoom value and its level name (e.g. `z 15.3 · District`).
- [x] **(Naga)** Seed content: 10 landmarks with sources (see `docs/cities/naga.md` §4).
- [x] **(Naga)** Boundary-inclusive city coverage: all 27 subdivisions and their search entries, published as pinned static assets.
- [x] **(Naga)** Landmark facts dialogs, expanded grounds/cemetery/hospital content, neighborhood identity, and 28 heritage sites with documented omissions. The current pack has 117 curated landmarks; estimated outdoor geometry remains draft where indicated by its sources.
- [x] Stable labels, accessible Places in view, and zoom-floor/legend updates.

**Accept when**
- Zooming from the Region level to a single building is smooth.
- **(Naga)** Searching "Cathedral" flies to the Naga Metropolitan Cathedral and opens the panel.
- A shared URL (`/<city>?…`) reproduces the view.
- The Playwright smoke tests pass.
- Zooming out stops at the view that fits the whole region.
- The legend lists what is on screen, and the zoom readout tracks the camera.

## Phase 3 — Tours

Phase 3 also built orbit mode (tilt up to 60°, rotation, extruded 3D buildings). It was removed on 2026-09-30, when the map became strictly flat and north-up (see Open decisions).

**Tasks**
- [x] ~~Orbit mode: pitch/bearing input, extruded building meshes, face shading → glyph ramp, compass reset. Tilted views thin out their labels so the skyline shows.~~ Removed 2026-09-30: the map is flat and north-up.
- [x] Tour schema and player (caption card, controls, progress, pause on camera grab, "Resume tour" chip).
- [x] Tours live in the city pack (`cities/<slug>/tours/`).
- [x] **(Naga)** Tours: "From Isarog to the river" and "Heritage Centro walk" (narration marked `TODO(verify)` until sourced). "From Isarog to the river" was removed when the map was limited to downtown and remains historical. A replacement tour needs a separate task; the boundary-inclusive Naga extension does not restore it.
- [x] Landmark appearance pass, done together with the skyline check: review the draft `plans/` and `art/`, and tune how plan-view parts read when tilted. Checked tilted at z17.5–19: the parts sit and rise where their plans put them, so no numbers changed. Plans and art stay `draft` until someone who knows the places reviews them.
- [x] **(Naga)** Verify the existing Heritage Centro walk: replace its `TODO(verify)` narration with sourced claims.
- [x] **(Naga)** Add verified present-day Campus belt, Monuments and martyrs, and Heritage houses tours. Cut unsupported stops; keep historical year-setting for Phase 5.

**Accept when**
- ~~**(Naga)** Tilting to 60° shows the Centro skyline in ASCII.~~ Removed 2026-09-30 with orbit mode.
- Every shipped tour plays end to end on desktop and mobile, including the food and route extensions below.
- **(Naga)** The Centro walk and three additional heritage tours are verified, with a non-OSM source for every step. The removed Isarog tour is not an acceptance requirement.

**Completed food-tour and content extension (2026-10-08)**

- [x] **(Naga)** Five verified present-day food tours: Kinalas crawl, Centro old-timers, Market breakfast, Magsaysay nights, and Pili & pasalubong. Added 23 sourced food landmarks, including New China Restaurant, Crown Park Restaurant, Quality Bakery (Ruivivar's Quality Cafe) and RPM Pili Nut Candies, enriched the People's Mall, and published nine dish records with Known for, signature items, pasalubong and source citations. Independent food Points preserve shared-building identities; food search flies to places, while dish search opens facts without moving the map. Schema/content/pipeline/web checks and the related desktop food smoke passed; the remaining timeline and historical-depth phases stay separate.

**Completed tour-group and route extension (2026-10-09)**

- [x] City-pack menu groups and two verified present-day Naga tours: **Bridges and terminals** and **Traslación route**. Food, Heritage and Infrastructure sections preserve tour order and sourced narration. The Centro walk was still draft at this extension's completion. The route tour distinguishes the September street departure from the later fluvial return and identifies reconstructed geography. This Phase 3 content extension adds no timeline behavior and does not advance Phase 4 or Phase 5 acceptance.

**Completed heritage-tour extension (2026-10-09)**

- [x] Verified **Heritage Centro walk**, **Campus belt**, **Monuments and martyrs** and **Heritage houses** bring Heritage to five tours and the pack to eleven, all verified. Every step cites a non-OSM source; raw-content tests reject unresolved wording anywhere in a tour file. Unsupported City Hall memorial claims and overview steps are omitted, facade dates stay approximate, and institutional milestones do not date current footprints. Historical/year-setting tours remain in Phase 5.

## Phase 4 — Timeline v1

**Tasks**
- [x] Shared date schemas, OSM date parsing, curated start/end-year merging, and generated meta `yearRange`.
- [x] Year state in the store and share URLs, URL restoration, and tour-step year state. 
- [x] A slider that steps through a city's sourced years, with playback, notes and sources.
- [x] The map drawn as each year was: the present-day map less what satellites first saw later, and before it the pack's own sourced features, illustrated houses and countryside.
- [x] A note about undated features: the timeline says what each year rests on, and undated features no longer show before the present-day map begins.
- [x] Measured years: today's buildings and streets stand in on ground that satellites show was built-up by then.
- [x] **(Naga)** Stops for 1573, 1575, 1595, 1750, 1792, the 1840s, 1887, 1939, 1945, 1976, 1990, 2000, and 2016 to 2023.

The current published metadata spans 1901–2026, but the curated landmark pack has only two feature start dates, no end dates and no name histories. Audit tile-level dates separately; neither the meta range nor dated facts proves that a historical city view is complete. The timeline therefore uses the pack's `history/` and not those dates.

**Accept when**
- The timeline explains how undated and estimated features are represented.

## Phase 5 — Historical depth

**Tasks**
- [ ] Georeferenced historic map underlays (`cities/<slug>/historic-maps`) with year ranges.
- [x] Standalone curated landmark geometry supported by the pipeline and used for surviving heritage structures that lack an OSM identity. This supplies groundwork for historical geometry.
- [x] Standalone geometry for what is gone (`history/timeline.json`), placed by description until an old map is traced.
- [x] Events and buildings the timeline visits, each with its story and sources (`history/moments.json`).
- [x] An animated scene on the map for each of them that could be seen from above (`history/scenes.json`).
- [ ] "Then/now" photo pairs in the facts dialog.
- [ ] UI string translations keyed by language code, loaded per city's declared languages.
- [ ] **(Naga)** Street renaming data for the Centro.
- [ ] **(Naga)** Historical/year-setting tours, including the Traslación route. The verified present-day route is a completed Phase 3 extension; the present-day Campus belt tour is tracked in Phase 3 above.
- [ ] **(Naga)** `fil` and `bcl` translations for UI strings and the main landmarks.

**Accept when**
- **(Naga)** At least one pre-2000 era has a coherent historical underlay plus dated features.
- Every historical claim shows its sources.

## Side quest — Living city

Built alongside Phase 3 to make the map feel inhabited (SPEC.md §4 "Life layer").

**Tasks**
- [x] Life geometry from the tiles (road, path, plaza, and river lines; bird roosts).
- [x] Simulation: vehicles, people, boats, and bird flocks, with junctions, zoom bands, time-of-day activity, and a draw cap.
- [x] Life pass and glyph-pass drawing, with agents kept to the cells that allow them.
- [x] Day/night from the real sun (or a fixed day, dusk, or night): tint, lit windows, streetlights, headlights.
- [x] HUD "Life" toggle and time chip, remembered in the browser; off with reduced motion.
- [x] Vehicle kinds (car, motorcycle, tricycle, jeepney, bus, truck, bicycle) with paints, drawn at real size from top-down plans when zoomed in; each city's mix in its pack's `traffic`.
- [x] Boats (rowboat, motorboat, banca) drawn the same way; vehicles and boats queue instead of overlapping; parked vehicles in parking lots and along wide roads' curbs.
- [x] River processions from city packs (pipeline step 07): pagoda, voyadores, escorts, crowds, and candles; played from the HUD or live on schedule. Naga's Peñafrancia fluvial procession is a draft: its route start, direction, and schedule need sources.

**Accept when**
- **(Naga)** At z17+ over the Centro, cars follow the streets through junctions, people stroll the plazas, boats drift on the Naga River, and birds circle the parks.
- Turning Life off removes every agent, and reduced motion never shows any.
- 60 fps pan with Life on, on desktop hardware. Recent hardware measurements record 59.9 fps pan and 59.8 fps zoom; these establish the tested desktop scenes, not physical Android acceptance (ARCHITECTURE.md §8).

## Side quest — Living city II

More of the city's life (SPEC.md §4 "Life layer"), in milestones that each ship on their own. City specifics (Mass times, school hours, festive calendar, stop behavior) live in the pack with sources; the renderer only gets curves and dates.

**Tasks**
- [x] M1 — Daily rhythm clock: the city's clock (`timezone`), fixed times as clock hours, per-kind activity curves (`life.rhythm`, `DEFAULT_RHYTHM`).
- [x] M2 — Places come alive: churchgoers, students, players, people on benches and at monuments, farm workers and carabao, boats on canals; peaks at the pack's Mass and school times.
- [x] Small human moments — greetings, conversations, ball passing and monument viewing, with guarded stationary poses, independent decisions and spare-capacity props.
- [x] M3 — Rain splashes on water.
- [ ] M3 — Trains on the same track queue.
- [x] M4 — Mapped transit stops/terminals and city-pack service sites, vehicle dwell and passenger boarding interactions. Existing boarding hides a passenger briefly and returns them to their origin; it is not a ride to another stop.
- [ ] M4 — Curated jeepney/tricycle routes and waiting lines (lines of tricycles stand where the map has room since 2026-12-25; four real places downtown since 2026-12-27; other terminals are still to be found), passengers riding to later stops and walking away after alighting, and route-bound terminal queues (`jeepney-routes` handoff).
- [x] M5a — Festive decorations: sourced illustrative pack calendars, preview chip, star lanterns, bunting, temporary stalls, residential fireworks, Christmas installations and seasonal carnivals (`life.seasons`); automatic real city date and reduced-motion behavior. Generated dense corridors, installations and carnivals are included in published pinned tiles; placements and recurring-calendar verification remain draft where noted.
- [x] M5b — September fiesta crowd implementation merged with PR #46: static crowd fields, crowd workers and bounded raster drawing, separately from decorative fixtures and vendor carts.

- [x] M6 — Street events: `procession` and `parade` kinds routed over eligible ways, plus connected outdoor `mass` gatherings. Naga's draft Traslación, military parade and Cathedral/Basilica arrival Masses share the fiesta menu with the fluvial; playback drives event time and bounded physical crowd/traffic reservations.
- [ ] M7 — Penitensya: Holy Week penitents as a pack-gated `procession`-kind record (hooded walkers and cross-bearers, nothing graphic); Naga's only once a source confirms the practice there.

**Other merged Life extensions**
- [x] Original dialogue, emoji, human moments, Life hover/focus, pointer interactions and Life taps. Native-speaker review of the dialogue remains pending.
- [x] Vehicle brake/hazard lamps, exhaust, night brake-light glow, intersection turns/priority, pedestrian signals, rain driving, umbrella transitions and heat shelter.
- [x] Undas candles/visitors, pack-gated folklore, emergency vehicles and street peddlers. These remain illustrative where stated.

**Accept when**
- **(Naga)** At 08:00 the Centro is visibly busier than at 14:00, and dusk falls at Naga's dusk from any visitor time zone.
- Each milestone's agents fit inside the existing draw caps (1,200 drawn, 600 per tile), at 60 fps with Life on.

## Completed performance work

- [x] Zod-free browser/tile decoding, startup critical-path reductions, inline metadata and deferred runtime dependencies (PRs #59 and #61).
- [x] Versioned static tile delivery, owned range caching and renderer readiness instrumentation (PR #60).
- [x] Frame pacing, retained Life tile geometry, fixture culling and per-pass profiling (PR #68). Tested desktop idle/night draw at 30 fps, with improved pan/zoom callback times.
- [x] Current-frame lighting composition (PR #67).
- [x] First frame from small boot shaders while the full ones link, a halved select compile, a cold-load harness (`perf:browser --cold`) and a device-baseline protocol, with a dissolve at cell-size steps and night bloom.

Performance budgets and hardware measurements are documented in `ARCHITECTURE.md` §8; task-specific review and measurement history stays in the task plans.

## Open decisions

- Pure ASCII vs hybrid. Default: hybrid (photos and panels render normally). **Settled for the map (2026-09-29):** the map stays ASCII, and its legibility limits are fixed inside the engine (two colors per cell, sub-cell edges; SPEC.md §4) rather than by moving to a 3D library such as Three.js, which would replace none of the ASCII pipeline.
- ~~Which other views to offer (orbit, street walk).~~ **Settled (2026-09-30):** the map is strictly top-down and north-up. Tilt, rotation, 3D buildings, street walk, and 3D landmark models are out of scope. **One exception, on the owner's word:** Tilt (SPEC.md §3), which leans what stands on the ground away from the middle of the screen while the ground stays flat and north-up. It was on trial from 2026-12-24 with 15% and 30%. On 2026-12-27 the owner kept 15%, as a plain On or Off. It is off by default, and the rest stays out of scope.
- Hosting for large tile and imagery files: Vercel or R2. **Settled for tiles for now:** each city's generated files are GitHub release assets pinned by its `tiles.lock.json`, fetched before every build and served by Vercel as static files (`DATA.md` §9). Revisit (R2) when historical map underlays arrive in Phase 5.
- Final product name ("ASCII Atlas" is the working name) and domain name.
- ~~How to assign subdivisions when a city's subdivision boundaries are incomplete in OSM.~~ **Settled in Phase 2:** mapped boundaries win; elsewhere, features get the nearest subdivision `place` node inside the city (Voronoi areas clipped to the city boundary), flagged `approximate`. The UI marks these with "≈", and approximate borders are never drawn. Mapping the real boundaries in OSM remains the long-term fix.

## Log

<!-- Append one short entry per completed phase: date, what shipped, known issues. -->
What was done before December 2026: [`HISTORY.md`](HISTORY.md).

- **2026-12-22 — A map made of characters.** The owner turned down painted art with letters laid over it. Every pass now draws into a half-size scene nobody sees, and two small programs turn that into one character a cell of an even grid pinned to the ground, on near-black: a density ramp per material, lines along the borders of streets, roofs and water, and shape matching where light changes inside a cell. Names are printed over them. The letters the older layers drew on roofs, streets, water, grass and shadows are gone. No GPU figure has been taken yet, and the light theme has no paper of its own.
- **2026-12-23 — The year timeline.** Naga can be seen from 1573 to today. Every stop before the present is a set of tiles of its own, made in the tile worker from the pack's `history/` (`packages/renderer/src/history/`), so labels, lights and Life follow the year and the present day costs nothing more. No tile rebuild: the archive is unchanged. Before 2016 there is no map to draw from: until 1945 the houses are illustration, and for 1976, 1990 and 2000 today's buildings stand in on ground that satellites show was built-up. Trees and grass are illustration, estimated places are dimmed, and the notes say so. The accuracy of the old places rests on written descriptions, not on a surveyed plan.
- **2026-12-23 — The timeline tells what happened.** Playing it now shows each town whole, then flies to its events and buildings, opens the story of each and holds it long enough to read; 75 for Naga, from Salcedo in 1573 to the vote of 2026. They are numbered in the bar and on the map. Old buildings can be clicked and say what the sources tell about them. A switch keeps the short version that only turns the years. The tiles are unchanged.
- **2026-12-23 — Scenes for what happened.** Of the 75 events, 71 play on the map while their story is open, in characters like everything else: fires with smoke and fire engines, floods, typhoons, earthquakes, the fall of the Colgante Bridge, processions, first trains, buildings going up. They show only what one could have seen from above, at the size it has there, and trees cover what is under them. There are 38 kinds of act that any city can use (`packages/renderer/src/scenes/acts/`); which play where is in the pack (`history/scenes.json`). They are illustrations and are called so. Before this, every story was checked against its sources once more: 46 of 75 were corrected. While no story is open, the old years have an everyday life of their own (`life` in the same file): carts, sampans, market stalls, washing, fishing, trains.
- **2026-12-23 — The map menu.** The map's controls moved from the bottom left into one menu beside the search (`M`), because the old rows hid most choices behind buttons that cycled, and hid speech and emoji until they could show. Every choice is now on show and one click away, and a control that can't be used says why. The menu starts open on wide screens and stays open while the map is used; on phones it gives way to the map. With it closed, a line under the buttons names what isn't live, with a way back. Only readouts are left at the bottom left.
- **2026-12-23 — Movement comes back.** Much of what moved before the map was made of characters still ran, but the new drawings never read it. They do now, from one set of gusts carried over the map (`life/gusts.ts`): grass, crowns, hedges, rice, water, flags, washing, smoke and startled birds all answer to the same patch of air, so one can be followed across a park, and it blows leaves over the road. Night windows keep each building's hours again, one lamp at a time; Christmas bulbs, star lanterns and trees change; fish, rain rings and the mouse's rings show on water. New are splashes, puddles that hold the lamps' light and dry slowly, showers that come by themselves on the live wind (`climate.showers`: PAGASA's days of rain at Daet, played far more often than real), brake lamps that no longer look like tail lamps, blinkers from z18.3, smoke trails behind two-strokes and diesels, and spray. All of it is illustrative. No tile change, and no GPU figure has been taken.
- **2026-12-24 — What a storm does to the streets.** After long rain the low streets fill with brown water: people wade, vehicles push waves, and tricycles go another way. A line can come down and take its block's power along until a repair truck has been. A strong gust breaks branches off the trees by the streets, and neighbors drag them out of the way. A rescue boat goes up and down the deeper streets, cars die in the water and are pushed out, the water turns over the storm drains and leaves mud. The snapped wire lies in the street, generators start in the dark block, and gusts carry leaves along and now and then a sheet of a roof. The low ground follows Naga's contingency plan (`climate.floods`); the rest is made up. Without a storm or a long shower nothing changes in the simulation, byte for byte.
- **2026-12-23 — The city's year.** Trees, grass and rivers follow the months, from sourced values in the pack's `climate` (`trees.kinds`, `grass`, `rivers`; `life/year.ts`). Fire trees, narra, banaba, kakawate and golden shower flower in their own months and drop petals on the road under them, crowns thin out until the street shows, grass dries to straw in patches, and the rivers draw back from their banks, then fill up again and run in streaks of silt. The map shows today's month. The menu has a Month choice so that the others can be seen, which a link can carry (`month=5`), with a line from the pack on what each is like. What happens when is sourced; how much, and which tree is which, is illustrative, and the Ateneo de Naga census found fire trees to be rare in Naga (`cities/naga.md`). The climate's sources no longer travel in the page, which had passed its 48 KiB. No tile change, and no GPU figure has been taken.
- **2026-12-24 — The rice fields come to life.** The farmland is drawn as plots with dikes, and every farm is at a stage of its own, so there is work to see on any day: water let in through small gates, a carabao plowing, a row of people planting backward, a harvest cut strip by strip, a herded flock of ducks, small straw fires whose smoke follows the wind, and a scarecrow with maya birds that the mouse scares off in one wave. Palay on the roadsides is swept up as a shower comes. Wind goes through all of it in long waves. In Naga's eastern uplands corn and a little sugarcane grow, change and are cleared at their own times. Plots, dates and places are illustrative; what grows where follows the city's land use plan. They live on the main thread (`packages/renderer/src/fields/`), so the simulation has less to do than before. No tile rebuild.
- **2026-12-24 — House fires.** Now and then, or from the menu, a house in view catches fire: flames and a long trail of smoke from straight above, neighbors with buckets, two fire trucks that race in with their sirens while the traffic pulls aside, hoses over the street, and steam as the water puts it out. Wind drives the smoke, fans the fire and may carry it to the next house; rain holds it down and helps to put it out. A burnt roof stays for some minutes. It has its own bubbles, lines and sounds, lights up the street at night and never flashes. Which house burns is chance, and nobody gets hurt. The fire is kept on the main thread (`packages/renderer/src/fire/`), and whoever comes to it in the simulation (`life/fire-crew.ts`); without one nothing changes there, byte for byte. The menu's new list, "Make something happen", has room for more. No tile change.
- **2026-12-24 — Parking lots that fill and empty.** Cars now drive in from the street, turn into a bay between the painted lines, and back out again, and the lots are as full as the hour says. Malls keep hours of their own (`life.parking.mall`, and `mall_days` for the weekend): nearly empty before they open, packed from late afternoon to dinner. Then, at a mall's lot whose streets lead round, cars go round looking for a bay, and wait with their hazard lights on for one that leaves; at the others they only come and go. People walk between car and door, and an attendant waves the cars in (`attendant`). The bays follow the mapped service streets, so there are no longer cars standing on them, and a large lot that is mapped without one gets a lane that is made up (LCC's, in Naga). Naga's hours are illustrative except when the malls open and close. It runs in the simulation (`packages/renderer/src/life/lots/`), only for a city with `life.parking`. No tile rebuild.
- **2026-12-24 — Bubbles that don't repeat.** What people, drivers and animals say and feel is picked anew each time (SPEC §4 "Variety in bubbles"). Scenes have other wordings for each turn, a mood has several emojis and often a few words of its own, clicks have lines of their own, and everybody has the small moods of an ordinary day. Bubbles last, wait and move differently. The phrases moved out of the page into `/voices/<slug>.json`, so there is room for more.
- **2026-12-24 — Tarps over the market.** When it rains, vendors pull blue and orange tarps over their stalls, one after another down the street, and fold them away when it stops (SPEC §4 "Market tarps"), with sounds, bubbles and a legend row of their own. A pack can line streets with stalls (`life.stalls`); in Naga these are the streets around the People's Mall.
- **2026-12-24 — Rain runs down the streets.** In hard rain, water gathers along the kerbs, runs down the streets the way the land falls, grows where streets join, and pours into the rivers and creeks, or spreads over low land that has neither. The small streams come first and the large ones after them, and they run off in the same order (`climate.runoff`; `packages/renderer/src/runoff/`). Which way each street drains is worked out from heights 30 m apart (Copernicus GLO-30) by a pipeline step of its own. That can be trusted where the land clearly falls, and is only likely where it is nearly flat, as downtown. How much water runs, and how fast, is illustrative, and what drains under the streets isn't mapped. The file is fetched only once it rains hard. No tile rebuild.
- **2026-12-24 — Clouds on the mountain.** Clouds gather on Mount Isarog's slopes from the middle of the morning, close over them in the afternoon and thin out through the night (SPEC §4 "Clouds on the mountain"). They are heaps of round puffs in characters, lit by the real sun, with shadows on the forest; the cursor parts them and a click blows one open. People up there talk of them and shiver in them, the wind sounds colder and wetter, and the menu says what they are doing and goes there. How high the ground lies comes from the elevation model in a small file of its own (`<city>.relief.json`), so the tiles are unchanged. The hours are sourced where anybody wrote them down and illustrative between.
- **2026-12-24 — Rain on the mountain.** The clouds on Mount Isarog darken, rain falls on the slopes from the top down, and a minute later the Naga River rises over its banks in the city, brown and fast, with branches and foam on it, before it goes down again (SPEC §4 "Rain on the mountain"). It comes from a button in the menu, after three clicks on a cloud, by itself now and then, most often in the afternoon, and with a storm. The river can now stand higher than the year's own flood, so its strips over the land are three and a half times as wide as before. People speak of the rain up there and watch the water; the menu leads from the mountain to the river.
- **2026-12-24 — Muddy rivers and waterfalls.** After rain on Mount Isarog brown water comes down the creeks that rise there, runs beside the clear water of the Bicol River with a curling line of foam between them, and slowly settles (SPEC §4 "Muddy rivers"). Which rivers take part comes from OSM through a new pipeline step, `11-silt`. Malabsay Falls, the one waterfall that is mapped, trickle in the dry months and roar white with mist after rain up there (SPEC §4 "Waterfalls"). Both have words, emoji and sounds, and the menu leads to them.
- **2026-12-24 — Evenings at home and gamu-gamo.** Homes no longer share one curve: each lights up when its people arrive, has dinner, a television that flickers blue in about a third of them, and a bedtime (`life.evening`), and from z17.9 somebody can be seen walking home before the light comes on. Light falls out of the windows onto the ground, so it shows from straight above. On evenings after the first rains winged termites swarm around the streetlights (`climate.termites`), and the homes close by switch off until they are gone. Both have sounds and bubbles. What evenings and swarms are like is sourced for the Philippines; no source is from Naga, so the shares are illustrative. Tiles are not rebuilt, and no GPU figure has been taken.
- **2026-12-24 — City lights from afar.** Zoomed out at night, the city used to keep its full colors. Now every character there is as bright as the lights around it (SPEC §4): downtown is warm and full, quiet streets have a lit roof here and there, farmland is dark, and shop by shop and home by home it all fades as the hours pass. Nobody marks where a city is busy; its shops, malls, homes and streets say so. Illustrative.
- **2026-12-25 — Storm drains.** In hard rain water runs along the kerbs to storm drains and swirls down them. About one in four is clogged with leaves: there a puddle spreads over the lane until the rain is long over, or until somebody clicks the leaves loose (SPEC §4 "Storm drains"; `storm/drains.ts`). Both have sounds, and people speak of them. Where the drains are is made up.
- **2026-12-25 — Overcast days, moon shadows and clouds by season.** Some days are gray and dry: soft light, pale colors, no shadows, and nobody minds the heat (SPEC §4 "Gray days"); the menu's Rain has Overcast. Near full moon buildings and trees cast faint shadows, and roofs turn their bright side to the moon ("Moon shadows"). The clouds' shadows are small in the dry months, large and slow in the wet ones, and in rows along the wind in the amihan ("Clouds"). All go by the city pack's `climate.clouds` and the date; how many days are gray is illustrative.
- **2026-12-25 — Isarog's shadow and valley fog.** The sun comes up behind Mount Isarog, so its shadow lies over the land until the sun is over it, worked out from the terrain for every day and minute (SPEC §4 "The mountain's morning shadow"). On foggy nights fog slides down the valleys and gathers in the low fields until morning (SPEC §4 "Fog down the valleys"). `naga.relief.json` got the land around the map and the valleys. People on the slopes speak of both. The fog is illustrative.
- **2026-12-25 — Neighborhoods.** Every part of the city used to look alike: each house drew one of twelve paints, every plain roof was a hip, and the ground was one earth. Now the pipeline tells subdivisions, downtown, the riverside and older barangays apart by how their buildings stand (`12-quarters`), and roofs, their shapes and the ground go by it (SPEC §4 "Neighborhoods"). Gas stations, long halls and school wings can be told by their roofs. Bare earth, fields and dirt roads take the colors of the plain's and the uplands' soils (`quarters.soils`).
- **2026-12-25 — Currents and tides.** Rivers run now: streaks slide along with the water, faster after rain on the mountain, and curl behind the posts of bridges. Twice a day the tide, worked out from the moon, slows the Naga River and turns it back up; water hyacinths drift upstream, and boats tied by the banks swing round with it (SPEC §4 "Water", "Wildlife"). The menu can turn the tide. What comes to the river later can ask for the same current (`WildScene.current`).
- **2026-12-25 — LED screens and lone lamps.** Five big LED screens stand at main junctions, and after dark their changing colors lie over the road, the roofs and the passing cars; in the rain they lie in the wet street too. A click sends one on to its next ad. Away from the main roads a dim lamp now burns here and there on barangay streets, farm tracks and the walls of houses in the fields (SPEC §4 "LED screens", "Lone lamps"; `packages/renderer/src/screens/`, `raster/lone-lamps.ts`). Places, ads and lamps are illustrative.
- **2026-12-25 — Fields that follow the land.** Plots used to lie in one straight lattice. Now they run along the nearest road or creek and bend with it, with a dike where two meet, from lines that the pipeline's new step `13-lay` takes out of OSM (SPEC §4 "Rice plots"). About one farm in eight has a small hut with a garden, whose people look out when it is clicked. In the uplands some farms grow cassava, camote, abaca and coconuts side by side ("Upland farms"). A click also works now in views where nobody has walked yet. Which plot has what is illustrative.
- **2026-12-25 — Fields through the year.** Five more things to see on the farmland (SPEC §4 "Rice plots" to "Dust whirls"). Fields that burn their straw stay black and green up again row by row. Strips of vegetables line the creeks, with somebody who waters them. Cattle graze their way across pastures, and the grass grows back behind them. Kakawate hedges draw pink lines between the plots in February and March. On hot, still afternoons whirls of dust cross the bare fields. All are options of the city pack, and where each is on the map is illustrative.
- **2026-12-26 — Malls and warehouses with their true roofs.** Robinsons Place was one gray shape, Landers was cut in two, and half of Mabolo's warehouses were missing. Their roofs are traced from a satellite's picture now, with their gables, colors and machines (SPEC §4 "Traced roofs"), and trucks come in off the street behind the mall and before a warehouse, back up to the wall and are emptied by forklifts (SPEC §4 "Loading yards"). Traffic waits for a truck that turns.
- **2026-12-26 — A plant that works and long barns.** The Coca-Cola plant has its true roofs now, with fans that turn, steam, stacks of crates, and a row of red trucks that forklifts load. Seven very long roofs in Carolina and Panicuason got fans, silos, lamps at night and somebody who looks after them (SPEC §4 "Fans, silos and steam"). What those seven are for isn't known, and the map doesn't say. The same goes for a pale yard in San Isidro that was only fields before: it has heaps of gravel, belts that feed them, silos, steam, and a dump truck that an excavator fills.
- **2026-12-26 — Naga in its real green.** Most of the land outside the center used to be bare brown, because OpenStreetMap has hardly any land use there. Now it has the woods, groves, grass and fields that satellites see, told apart by how green each spot stays through the year (DATA "Woods, grass and fields from satellites"). They come in a small archive of their own, `<city>.greens.pmtiles`, so no tiles had to be published. Farm plots, crews and birds take to the new fields and groves by themselves.
- **2026-12-26 — A golf course and ponds that the tiles lack.** The golf course in Carolina was bare earth with made-up rice plots. Now it has its nine holes with mown fairways, greens with flags, sand and rows of trees, and carts whose players go round, hit and putt (SPEC §4 "Golf"). Nine ponds by the Bicol River are calm water between banks of earth, with egrets and a small boat (SPEC §4 "Ponds"). Both come in a small file of their own, `<city>.grounds.json`, from outlines in the city pack, so no tiles had to be published.
- **2026-12-26 — The unfinished bypass and the power station.** The Almeda-Mabolo Bypass Road lies on the map as the building site it is: new concrete, its bridge over the Bicol River, bare earth where it goes on, barriers, a crew, and people who walk and cycle on it, as far as satellites saw it in each year (SPEC §4 "Roads being built"). The Naga Converter Station has its steel frames, wires, transformers and filters, and seven lines run out of it from pylon to pylon. It hums, and crackles in the rain ("A power station"). Both come in `<city>.grounds.json`, so no tiles had to be published.
- **2026-12-26 — Lights in the road to Panicuason.** After dark that road had only headlights. Now 5 km of it have the solar lights that the highway department set into it: rows of blue dots along the edges and amber ones in the middle that come on at dusk, stay on in a power cut and stand out in rain and fog, when drivers are glad of them (SPEC §4 "Lights in the road"). Which 5 km have them is a guess. They come in `<city>.grounds.json`, so no tiles had to be published.
- **2026-12-26 — A new road through the fields, and an avenue dug up and rebuilt.** The road between Pacol and Cararayan that satellites have seen since 2025 takes the place of a thin street: pale gravel, and concrete that a crew with a mixer truck and a roller pours a little farther every day (SPEC §4 "Roads being built"). M.T. Villanueva Avenue is rebuilt block by block since 30 September, with excavators, open trenches full of orange ducts and its outer lanes closed, and behind them wider sidewalks, young trees and solar lamps ("A street that is rebuilt"). A picked month shows both farther along. Both come in `<city>.grounds.json`, so no tiles had to be published.
- **2026-12-26 — Poles, rooftops and billboards stand up.** With Tilt on, more than buildings and trees leans now (SPEC §3 "Tilt"). Poles, wires, lamps, traffic lights and flags stand along the streets; tanks, laundry, aerials and dishes stand on the roofs; and fourteen illustrative billboards along the highways have made-up ads, are lit at night, and in a storm wave, tear and fly off. They share one way to lean (`drawings/upright.ts`) that later things can use. A flat map draws and loads what it did. No tile change.
- **2026-12-26 — Nature on the city.** What nobody looks after grows over with the rains and thins out in the dry months, by one new option of the pack (`climate.overgrowth`; SPEC §4 "The year"). Empty lots have tall grass, rubble or old trucks, and now and then a man cuts one. Shaded road edges turn green, and shaded stretches of a street stay wet the longest after rain. Vines creep over fences and over a few empty houses. Leaves pile up on roofs under big trees until a gust sweeps them down. Where all of it is on the map is illustrative.
- **2026-12-26 — Stalls, canopies, yards and building sites stand up.** With Tilt on (SPEC §3 "Tilt"), covered courts and gas stations stand on columns, and one looks through between their beams at a basketball game or at the cars filling up. Walls, fences, hedges and gates stand round the yards, buildings that go up show each floor with its workers, and market stalls have their awning on posts over their goods. New code is in `packages/renderer/src/raised/`. A flat map draws and loads what it did. No tile change.
- **2026-12-26 — The power company's yard.** CASURECO II's grounds were empty. Now repair trucks stand there in a row among poles, reels of wire and transformers, a crane truck loads them, and the truck that mends a line after a storm drives out of this yard and comes home to it (SPEC §4 "The power company's yard"). Where a yard's gate is comes from its file in `grounds/` alone, so `life.works.depot` is gone. No tile change.
- **2026-12-26 — The roads department's yard.** It was empty ground. Now yellow dump trucks, graders and excavators stand there in rows, one truck after another is loaded with gravel, and they drive out to the road repairs, the new concrete and the branches of a storm, stop there, and come back (SPEC §4 "The roads department's yard"). Those crews used to work with no truck at all. Which yard serves a city is in its pack. No tile change.
- **2026-12-26 — A landfill at work and large red fields.** Garbage trucks had nowhere to go. Now they drive to the landfill in San Isidro, back up to its open face, empty their load and go back into the traffic, while bulldozers push it up the heap among white birds. Next to it the large red fields that satellites see are fields of their own instead of made-up plots: tractors plow, harrow and plant one of them strip by strip, with dust and egrets behind them (SPEC §4 "Landfill", "Large fields"; DATA "Landfills and large fields"). Both are places in the pack, and another city can have its own.
- **2026-12-26 — Hot springs that steam.** Panicuason had only forest and a few roofs. Now there are warm pools and a cold one on a paved deck in the clearing, with steam that is thick on cool mornings and goes with the wind, and people who come in from the parking, bathe and go home (SPEC §4 "Hot springs"; DATA "Hot springs"). They come in the pack's grounds, so no tiles had to be published.
- **2026-12-26 — Two real building grounds.** The government housing site off Panganiban Drive was dark, empty ground, and the wide ground between Almeda Avenue and Almeda Highway was still grass and trees. Both are now as satellite pictures of December 2026 show them (SPEC §4 "Building grounds"; DATA "Building grounds"). By the highway it is pale bare earth with excavators, dump trucks, a bulldozer, dust and mud, and two buildings that rise day by day; nobody has found out what they are. On the housing site grass has come back but for a few bare patches and a wet hollow, and nobody works: no picture shows a tower there, so none is made up. Both are places in the pack.
- **2026-12-26 — Past the city line.** Roads and villages used to stop at Naga's border, though the camera goes a few kilometers farther on every side. Now they carry on as far as one can look, with houses, creeks, poles, people and traffic (SPEC §3 "Past the city line"). The new pipeline step `19-beyond` bakes them into a small archive of their own, which the tile worker lays beside the city's (ARCHITECTURE "Overlays"), so the city's published tiles are the same as before. A view away from the line loads nothing more.
- **2026-12-25 — Reactions to noise.** A close strike of lightning sets off the alarms of parked cars, thunder, fireworks and horns send birds up out of one tree after another, dogs bark from block to block at night and howl at sirens, and crickets fall silent round whoever passes (SPEC §4 "Noise"). The swallows of the fields now sleep in town: they stream in at dusk, swirl above the center, sit on the wires in rows and leave together before sunrise.
- **2026-12-25 — Bridges, road edges and sidewalks.** A street over water used to look like any street, and every paved street had a kerb and the same band of `:` beside it. Now bridges have railings, walks, joints and a shadow on the water, found from the map's own water (`raster/bridges.ts`). Sidewalks are tiled downtown and plain concrete elsewhere, small streets and country roads end in gravel and grass, and houses have driveways (`raster/driveways.ts`), all by the kind of quarter (SPEC §4 "Road edges"). Wheels are heard on a bridge's joints. Illustrative but for where the bridges are.
- **2026-12-25 — Woods, creeks and street trees.** Trees in a wood used to stand on an even grid right up to its edge. Now woods have dense and thin patches, clearings, and edges that end in bushes, with brown leaves on the floor in the dry months and green plants in the wet ones. Creeks have bands of trees that show from the widest view. Big acacias line the highways, palms the subdivisions, and old yards have mangoes (SPEC §4 "Trees"). All are options of the city pack (`climate.trees`), planted in the browser, so no new map data was needed, and all are illustrative.
- **2026-12-25 — Crowds through the day.** The city used to be about as busy in every direction at any hour, and a terminal held at most three tricycles. Now the morning runs out of the side streets into the main roads and the afternoon runs back; tricycles stand in long lines that move up one by one and vanish in the rain; a train lets out a crowd that thins into the streets; families fill the streets after Mass; downtown crossings are crossed in packs; and everyone without an umbrella runs for the next shed, tree or shop front (SPEC §4 "Crowds"). No list of Naga's tricycle terminals was found, so where the lines stand is worked out from the map.
- **2026-12-26 — Sports meets and flag ceremonies.** The sports complex in Pacol was an empty outline; it now has its red oval in eight lanes, a field and a grandstand, and a few times a year a meet with a packed stand, teams in their colors and races. On Mondays of the school year pupils line up by class in the yards of 76 schools while the flag goes up, and then stream into their rooms (SPEC §4 "Events and festive days"). Both can be picked under Season on any day, and a link can now show a season (`season=flag-ceremony`). A new file, `<city>.gatherings.json`, has the yards, the complex and the school calendar.
- **2026-12-26 — Climbers on Mount Isarog.** Its forest was dark all night. Now hikers come up the mapped trail with their guides, tents glow at the camp at some 1,580 m in the evening, and before dawn a line of headlamps climbs to the summit (SPEC §4 "Events and festive days"). The numbers follow the city's own rules for the trail; `<city>.gatherings.json` has the trail and the camp.
- **2026-12-26 — School tracks.** The dirt oval between Naga Central School I and II and the paved one of Naga Hope Christian School were a line and a patch; they are tracks now, with joggers at dawn, classes in the morning and football in the afternoon (SPEC §4 "Events and festive days"). Ateneo's campus in Pacol gets its name, the Bonoan Campus, with the next tiles that are published.
- **2026-12-26 — The Ecology Park's maze and the forest on the old dump.** The Ecology Park was plain grass; it now has its woods, a hedge maze with families looking for the middle, garden paths, flower beds and a playground. The old Balatas dump was a thick, grown forest; now it is a mound with rows of young trees that grow from year to year on the timeline, from garbage in 2016 over bare soil to today's saplings (SPEC §4 "A garden with a maze", "A young forest"). No source says where the maze lies, so its place and plan are a guess, stated as such.
- **2026-12-26 — The newest neighborhoods.** Naga's lists of houses end in 2023. Seven places that newer satellite pictures show are on the map now, each from the year it was first seen: two estates full of rows, a block beside them, an estate that is filling in, new streets, rows of white roofs and a large hall with its yard and trucks. A subdivision that never got its houses is grass and cattle (SPEC §4 "Estates newer than any map", "Streets without houses"; DATA §4). They ship with the houses that no list has.
- **2026-12-26 — Row houses.** Blocks of row houses in Calauag, Pacol, San Felipe and Concepcion Grande were one striped roof each, up to 200 m long. They are some 2,900 small houses now, each in the color that satellites see there (SPEC §4 "Row houses"; DATA §4 "Row houses that the map has as one building").
- **2026-12-27 — A menu that stays small.** Every new feature had added its row and its line of help, until the menu was over a thousand pixels high. It has four parts behind tabs now, each with all its choices on show (SPEC §5 "Menu"). A written standard with a test keeps it that way (SPEC §5 "Menu standard").
- **2026-12-27 — Billboards where they really are.** All fourteen billboards and five LED screens stood at made-up places. They are gone, and ten billboards and three LED screens that Street View pictures show stand at theirs: on roofs, beside bridges, two over each other, and three as the empty frames that they are. LED screens stand up on a tilted map now (SPEC §3 "Billboards", §4 "LED screens"; `docs/cities/naga.md`).
- **2026-12-27 — Billboards where the owner marked them.** The owner drew on the map where each billboard stands, which also placed two that no one could place before, and sent four more. Nine of the ten moved, by up to 24 m, and sixteen stand now, five of them empty frames (`docs/cities/naga.md`).
- **2026-12-28 — Billboards that can be seen.** On a flat map there were none, in the middle of a tilted one a board was a line, and an empty frame was lost in what stood behind it. All sixteen billboards and three LED screens now show from right above as the top of their steel box, with the ad's word on its rim, by day, at night and in rain, and frames are of pale steel (SPEC §3 "Tilt").
- **2026-12-28 — No light without a source.** A plaza stayed bright with all of its lamps switched off, since every landmark had an invisible floodlight and a glow of its own. Both are gone. Every place on the map was looked at with all lamps in the city off, and what else shone by itself is dark now too: concrete streets, weeds and fields, the floors of sheds and of covered courts after the last game, windows of roofs that have no walls, posters (SPEC §4 "One rule for light and shadow at night").
- **2026-12-28 — Billboards lit by their own lamps.** Every billboard had the same three lamps at its foot and one glow. Now each has those that its photo shows, at their places along it; what falls on the tarp, what it throws on the street, where the board cuts the light off and which shadows it makes follow from their height and strength. Two that show no lamps are dark at night. The board at Panganiban Bridge looks like an LED screen in the photo and is one now (SPEC §3 "Billboards", §4 "One rule for light and shadow at night"; `docs/cities/naga.md`).
- **2026-12-27 — Where public transport waits downtown.** Lines of tricycles stood wherever the map had room. Four places that the project owner marked are real now: General Luna Street, Kinastillohan Street beside Plaza Rizal, Evangelista Street and Peñafrancia Avenue by San Francisco Church, with tricycles that fill up and people who walk there and get in line (SPEC §4 "Crowds"; `docs/cities/naga.md`).
- **2026-12-28 — Five jeepney terminals.** The owner named five terminals. Three are yards now, with rows of jeepneys and vans that fill up at a bay, leave one after another and are replaced: Northbound (its line for Calabanga is long from 6 to 7 PM), the eastbound van terminal and LCC. Two are lines along a street: Carolina and Panicuason on Caceres Street, and the Central Jeep Terminal beside Ninoy and Cory Avenue. Vans are a new vehicle (SPEC §4 "Crowds"; `docs/cities/naga.md`).
- **2026-12-28 — Speed won back.** The owner asked to win back the 13 to 21 % by which moving the traffic and people had got slower since 28 November. A step is 13 to 30 % quicker than before, by place, and at the plaza quicker than on that day, with everybody where they were, and the map no longer stands still for over half a second when an ambulance is sent out. By night, shadows that never move are kept instead of drawn for every picture (`docs/MEASUREMENTS.md`, `docs/ARCHITECTURE.md` §3 "One shape" and "Shadows by night").
