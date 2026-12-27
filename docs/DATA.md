# Data — ASCII Atlas

The pipeline and schemas are city-agnostic. Each city gives its inputs through a city pack (`packages/content/cities/<slug>/`). City-specific research and data notes live in the city briefs (`docs/cities/`). Examples use Naga, the first city.

## 1. Sources

| Source | Used for | License / terms | Notes |
|---|---|---|---|
| OpenStreetMap (Overpass API or the Geofabrik extract for the city's country) | Roads, buildings, water, landuse, POIs, admin boundaries | ODbL — attribution "© OpenStreetMap contributors" required; derived databases must stay ODbL | Primary modern layer |
| [Overture Maps](https://docs.overturemaps.org/attribution/) buildings: Google Open Buildings, Microsoft ML Buildings | Buildings OSM lacks (`open_buildings` in the city config) | ODbL (Google's set is CC BY 4.0) — credited under Sources | Machine-mapped outlines from imagery: no names, heights or dates. Not Google Maps, whose terms don't allow tracing or extracting its content |
| OpenHistoricalMap | Dated historical features | CC0 | Check coverage for each city; contribute back |
| Copernicus DEM GLO-90 and GLO-30 | Terrain bands at Region level, and how high the ground lies under a mountain's clouds (`<city>.relief.json`; both GLO-90); the valleys that fog comes down (GLO-30, with `climate.mist`); which way rainwater runs down the streets (GLO-30, with `climate.runoff`) | Copernicus: free with attribution, the same for both (§6) | Global coverage. Heights from space, with roofs and trees on: no survey of the ground, and no flood model |
| Esri World Imagery Wayback | Satellite snapshots by year (~2014+) | Esri terms — verify that deriving ASCII underlays is allowed before shipping; otherwise use Sentinel-2 | Timeline underlay; tracing curated trees and land cover that OSM lacks (`landcover/`, credited in the attribution; same terms check) |
| [Sentinel-2](https://registry.opendata.aws/sentinel-2-l2a-cogs/) (Copernicus) | What color the roofs are (`roof_colors` in the city config); woods, grass and fields that OSM and the pack lack (`greens`); satellite underlay 2015+ | Free with attribution: "contains modified Copernicus Sentinel data [year]", credited under Sources | 10 m a pixel: enough for a roof of 300 m² or a block of houses, never for a single house |
| [ESA WorldCover 2021](https://esa-worldcover.org/) | A second opinion for `greens`: where there are crops, built ground and water | CC BY 4.0, credited under Sources | 10 m, of 2021. Over Naga it calls gardens, tall grass and cane "tree cover" as well (54%, against 28% with canopy over 3 m), so it never decides alone |
| Landsat (USGS) | The outline of a town in years no built-up data covers (Naga: 1976) | Public domain; credit "image courtesy of the U.S. Geological Survey" | 60 m before 1982, then 30 m: an outline, never single buildings |
| [GHSL built-up surface](https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA) (GHS-BUILT-S R2023A, European Commission JRC) | Ground built-up by 1990 and by 2000 (`history/built-up.json`) | CC BY 4.0, credited in the timeline's sources | About 90 m; its other early years are interpolated or leave out old centers |
| [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal) | Buildings first seen after 2016 (`history/first-seen.json`); the heights of buildings nobody measured (`building_heights` in the city config); houses that no list of footprints has (`seen_houses`) | CC BY 4.0, credited in the timeline's sources and, for heights and houses, under Sources | Yearly, 2016–2023, over Africa, South and South-East Asia, Latin America and the Caribbean only. Heights are a model's estimate above the ground, 1.5 m off on average where its authors could test it (North America, Europe and Japan) |
| [High Resolution Canopy Height Maps v2](https://registry.opendata.aws/dataforgood-fb-forestsv2/) (Meta and WRI) | Trees and woods that OSM and the pack lack (`canopy` in the city config) | CC BY 4.0, credited under Sources | About 1.2 m cells, whole meters. A model's estimate from satellite pictures (over Naga, of December 2015 to September 2019): no kinds, no planting dates, and trees cut or planted since are not known |
| Mapillary / KartaView | Street-level photos in the facts dialog | CC BY-SA | Link out or embed per their terms |
| Archival maps, photos, records (local libraries, universities, parish archives, private collections) | Historical layers, stories, then/now photos | Per item — record permission in content | Must have written permission for anything not public domain |
| Sound recordings: single clips of [ESC-50](https://github.com/karolpiczak/ESC-50) by their own licenses, [Blanket](https://github.com/rafaelmardojai/blanket), [FLEURS](https://huggingface.co/datasets/google/fleurs) (Filipino), [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE) and [VCSL](https://github.com/sgossner/VCSL), FluidR3, and single clips that public GitHub projects pass on with their author, source and license | What the map sounds like (SPEC.md §4 "Sound") | CC0, CC BY 3.0/4.0, public domain, MIT | The ESC-50 collection as a whole is CC BY-NC; only clips whose authors released them as CC0 or CC BY are used, each credited to its author (§6). Speech is blurred until no word can be made out |

## 2. Pipeline (`pnpm data:build`)

All scripts live in `packages/data/scripts`. `pnpm data:build -- --city <slug>` builds one city. With no `--city`, it builds every city in the registry (every folder in `packages/content/cities/` with a valid `city.json`). Each step reads from the previous step's output in `packages/data/build/<city>/`, and each is idempotent.

1. **`01-fetch`**
   - Read `city.json`, then download OSM data for two bounding boxes:
     - **Detail bbox:** the city boundary plus the configured buffer (`detail_buffer_km`). The boundary relation is found via Overpass using the config's `boundary` lookup (name, admin_level, and parent area). Fail loudly if the lookup matches zero relations or more than one. The detail bbox is then clipped to the region bounds, because the camera can't leave the region. The search index likewise drops entries outside the region.
     - **Region bbox:** the configured `region`, fetched with low-detail filters only (coastline, major roads, railways, water, place nodes). A whole region is too much for one Overpass request, so each heavy layer is fetched per quarter of the region (cached separately) and the results are merged into `region.osm.json`. A bbox region can set `include_boundary: true` to union its rectangle with the whole city boundary. Detail queries then use four stable quarter caches, merged into `detail.osm.json`. For this opt-in, offline reuse requires saved response files and matching query filters with enough bbox coverage for every detail and regional query; retry without `--refresh` to reuse successful parts.
     - **Railways** (track and stations in the detail bbox) are a small query of their own, saved as `detail-rail.osm.json`, and the region's railway queries come after its other parts. Adding them left the big saved downloads valid, and the servers answer the small query when the big one times out. `overpass()` retries 429 and 5xx answers and dropped connections, rotating through the public instances (`OVERPASS_URL` pins one). A server that answers HTTP 500, can't be connected to, or serves data more than two days behind OSM is skipped for the rest of the run.
   - With `open_buildings` in the city config, download the footprints OSM lacks in the detail bbox from Overture's newest public release into `open-buildings.json` (`lib/open-buildings-fetch.ts`): range requests against its Parquet files, about 20 s. It keeps the release it came from until `--refresh`; Overture itself only serves the last two.
   - With `building_heights` in the city config, save that year's building heights and presence over the detail bbox from Open Buildings 2.5D Temporal in `open-buildings-temporal/` (`lib/building-heights.ts`): 1 m cells, about a minute and 28 MB for Naga. The first-seen command reads and reuses the same files. Only the pictures of one UTM zone are read, the one of the bbox's middle: a city on both sides of a zone's edge (every 6° of longitude) needs more code first.
   - With `canopy` in the city config, save the canopy heights over the detail bbox in `canopy/` (`lib/canopy-fetch.ts`): range requests against the files' own blocks, about 11 s and 15 MB for Naga. They are saved whole or not at all, and reused while they cover the bbox (`--refresh` reads them again).
   - With `roof_colors` in the city config, save a satellite picture of the detail bbox in `roof-picture/` (`lib/roof-picture.ts`): the red, green, blue and near-infrared bands of the scenes that the pack names, 10 m a pixel, and of each pixel the middle value of the scenes that have one, so that a cloud or its shadow over some of them leaves no trace. Range requests against the files' own blocks, about a minute and 13 MB for Naga. Reused while the scenes and the bbox are the same; other scenes, or `--refresh`, read them again.
   - Download the GLO-90 DEM tiles for the Region bbox into `dem/`. With `climate.runoff` in the city config, also download the GLO-30 tiles for the detail bbox and 500 m around it into `dem-30/`, about 28 MB a tile. Naga needs one. Once a pack has `climate.runoff`, `--offline` from this step and every later `--from` need that tile saved.
   - Save raw downloads in `raw/<city>/` (gitignored) and keep them until `--refresh`: they never expire. A saved download is reused for the same query, or for the same query over a bbox inside the saved one (step 03 drops features wholly outside the region). `--offline` never downloads.
   - Transit stops, terminals, shelters, and covered entrances are fetched separately into `detail-life.osm.json`. Step 02 merges that optional download with the detail data; older cached downloads remain usable. Step 03 writes `life_site`, `life_modes` (bus 1, jeepney 2, tricycle 4), `life_covered`, and a stable `life_lng`/`life_lat` anchor. Rail and ferry platforms are excluded. Site metadata is retained from tile zoom 13 even while furniture glyphs stay hidden at smaller display zooms.
   - Waterfalls (`waterway=waterfall`, nodes/ways/relations and member geometry) use the separate bounded `detail-waterfalls.osm.json` cache. Step 02 admits it when present; older extracts without it remain convertible. A full offline fetch requires the saved supplemental response and matching query coverage, like the other supplements. Adding this filter leaves older detail downloads valid.
2. **`02-convert`**
   - Write `territory.geojson`: internal JSON metadata with the camera rectangle, retained territory (configured bbox union city polygon), and void (rectangle minus territory). Despite its prescribed filename, this is not a GeoJSON feature or collection. Without `include_boundary`, both geometries are null and existing rectangular behavior remains.
   - OSM → GeoJSON (`osmtogeojson`, or `ogr2ogr` / `osmium export` for PBF). The railway download is merged into the detail download first (if there is one).
   - DEM → hillshade/luminance raster (`gdaldem hillshade`) → grayscale PNG tiles.
3. **`03-normalize`**
   - Map OSM tags to atlas classes (see section 3).
   - Drop untagged or irrelevant features.
   - Compute building `height` (`height` tag, else `building:levels × 3`, else a class default, which step 04 may replace with a measured one) for features with `building=*` only. Grounds that share a building class (e.g. `amenity=school` on a campus polygon) get no height.
   - Assign stable ids: `osm:<type>/<id>`.
   - Compute `subdivision` using mapped boundaries at the city's `subdivision.admin_level`, then approximate Voronoi cells for city place nodes without mapped boundaries. With `include_boundary`, accept mapped relations only when their original uncut centroid is inside the city, intersect their HUD areas with the city, and retain original source rings for display outlines. Rejected relations contribute neither areas nor outlines. Complete roads and footprints remain intact for all derivation.
4. **`04-merge-content`**
   - Load and validate the city's pack (`packages/content/cities/<slug>/`) with zod, including checking that localized fields use only the city's declared languages.
   - Apply sourced `city.streets.exclusions` to exact OSM road ways before merging content or deriving traffic, utilities and site details. Each entry supplies `osm_id` and `source`; duplicate, missing detail-data and non-road/non-LineString targets fail the build. Remove matching region copies too. Saved OSM downloads and normalized inputs remain intact. Exclusions are display corrections, not historical demolition dates or edits to OSM.
   - Join curated records to features by `osm_id`, or add standalone features for demolished or historical things that OSM doesn't have. A curated outline (`geometry`) may `replace` an OSM building polygon, for example one way mapped over two separate ruins, or a list of them, for one building mapped as several street-front units: the targets are dropped and each outline becomes a building feature with its first target's normalized properties and tile layer, its id the landmark id. Missing or non-building targets and targets that also host a landmark by `osm_id` fail the build. An outline that stands alone (a surviving arch or gate) instead carries `height_m` and becomes its own small building of that height, in the `buildings` layer with the subdivision at its centroid; it must lie inside the territory. A Polygon outline needs exactly one of `replaces` and `height_m`.
   - Add the pack's curated `landcover/` (trees, tree rows, and grass, parking, woods, shrub, planting-bed or farmland areas that OSM doesn't map yet) as features of their class (`tree`; areas as `grass`, `parking`, `trees`, `shrubs`, `planting`, `farmland`) with ids `cover:<slug>/<tree|row|area>-<n>`, trees sized and kinded by the same rules as OSM trees. A curated tree with an OSM tree within 3 m is dropped with a warning to remove it from the pack; OSM areas of a curated area's class inside it are flagged.
   - Merge sourced `cemeteries/` burial rows onto existing `landuse=cemetery` or `amenity=grave_yard` areas. Retain grass, boundary geometry, drives, facilities and monuments; cemetery identity takes precedence over incidental park/garden tags. Explicit flush plaques, raised slabs and vaults use flat stone `building_part` polygons with stable `cemetery:<slug>/<row-id>-<n>` ids and the cemetery's name/selection. Add a matching curated landmark record with facts to enable pointer selection; its identity travels with each burial part for cold tile loads. Whole markers outside the boundary, in holes, on standing roofs/water, in full road/path widths or at tree/monument trunks are omitted. Reject missing/wrong/duplicate parents, overlapping rows and layouts with no surviving markers. Credits join map attribution. Positions and row counts may be draft estimates; never infer burial identities, dates or a surveyed grave inventory from a representative layout.
   - Add the `open_buildings` footprints once everything mapped or curated is on the map (`lib/open-buildings.ts`), as ordinary undated `building` features with ids `open:<12 hex digits>`, from tile zoom 13 (at 12 they crowd roads and labels out of the tile). What is mapped or curated wins: drop a footprint below `min_confidence`, under 12 m², outside the territory, more than 10% on a standing building or on mapped open ground (water, courts, parks, parking, paving, planting, cemeteries, curated land cover other than farmland), around a mapped trunk, or touching a season's `grounds`. One that grazes a road, path, railway or river is cut straight along its edge; one that loses over 35% that way is dropped. `offsets_m` shifts a source that sits off OSM. The step logs the counts by reason.
   - Put the pack's `roofs/` in place of the footprints that they cover, before `open_buildings` are added. See "Traced roofs". The step logs the counts.
   - With `seen_houses`, add the houses that the same year's picture shows and no footprint covers, as `building` features with ids `seen:<12 hex digits>` and by the rules of `open_buildings`; and add the footprints in mapped cemeteries, which those rules drop, as tombs. See "Houses seen by satellite". The step logs the counts by reason.
   - With `seen_houses`, add last what the pack's `grounds/` has of estates that are newer than that picture, with ids `laid:…`. See "Estates newer than any map".
   - With `building_heights`, give each building that still has its class's default height the one its year's picture shows (`lib/building-heights.ts`): the median of the cells the picture is surest of, read where that picture has the building, since it is some meters off the map (the shift is measured per 1 km block, as for first-seen years). At least 2.5 m, in steps of 0.5 m. A height over 3.5 times the footprint's width (the square root of its area) isn't believed: that is a small lot under part of a tall block. A mapped `height`, a `building_overrides` entry and a landmark's `height_m` win. So does `building:levels`, unless the picture shows over one and a half times its 3 m a storey, as it does over halls and malls. A building with plan parts, roof wings or other authored structures on it, no lower than itself, keeps the height they were drawn against. One the picture doesn't clearly show gets the median of the measured ones of its class and size (under 150, 150–400, 400–2,000 and over 2,000 m²), or of its class where fewer than 20 of that size are measured. `building_heights.mistyped` names mapped heights that are plainly a typing error, which the picture's replace, and `building_heights.misread` buildings that the picture gets wrong, which keep their mapped storeys or get that median too. The step warns about an id in either that has no such height, and logs the counts by reason.
   - With `canopy` in the city config, add the trees and woods of the canopy height map after every building is on the map (`lib/canopy.ts`), as `tree` points and `trees` areas with ids `canopy:<place>` and `canopy:wood/<place>`. See "Trees from the canopy height map". The step logs the counts by reason.
   - Write `start_year`, `end_year`, `certainty`, `name_history`, `landmark: true`, and `story_id` into properties. Curated landmarks with `type: "heritage"`, and listed sites of another type marked `heritage: true` in the pack (a registered church, which keeps its type and facts header), additionally receive `heritage: true` on the same parent feature for separate Heritage legend membership; their landmark identity remains intact. Landmarks with `facts` (except food places, which keep their facts dialog) and heritage landmarks receive `notable: true`, which draws the landmark marker and Landmark legend membership; other landmark records stay selectable with their labels, walls and floodlights.
   - Merge sourced outdoor `details/` (`SiteDetail`) onto an existing OSM area. Without curated grounds, `surface: "paving"` changes the area's ground class while retaining its id, labels, and landmark metadata. `surface: "keep"` retains its fill and tile range. A simple `grounds` ring must contain the complete standing building or point anchor and may not overlap another detail site; paving then adds separate unoutlined grounds without replacing the parent. Authored `walks` are simulation routes, not painted lines; `seating` becomes rounded, real-width `seating` footprints (closed lines make continuous planter edges) and sparse bench pause anchors on their accessible side. Optional `bench_spans` select named sections by inclusive start/end vertex indices and widen them to the specified `width_m`. Spans must have unique ids, non-overlapping ranges within the line (shared endpoints are allowed), and widths at least the base rim width. Omission seats the entire line as before; `[]` creates a rim without pause anchors. Rim and bench sections are unioned in a common meter frame into one footprint, preserving the planted hole and avoiding internal seams; anchors use only the bench sections and their widths; `lamps` becomes static multi-head hardware, with `style` defaulting to `streetlight`; `lantern` selects compact lantern clusters. Shrub polygons are blocked ground cover without tree trunks or bird roosts. Stable item ids survive record reordering. Reject missing/duplicate parents, building parents without grounds, out-of-bounds geometry, and routes across raised beds, monument parts or standing buildings (overhead roofs remain walkable); mapped benches and lamps within 3 m suppress curated duplicates. Optional `flagpoles` relocate existing OSM flagpole points by id, preserving their identity and refreshing label anchors and subdivision membership. Reject missing or non-flagpole targets, duplicate targets across detail packs, and positions outside the parent or inside raised obstacles. Omitted overrides default to an empty array. Optional `flag: "PH"` explicitly selects a Philippine flag marker at the mapped pole; omitted designs retain the generic pole glyph. The code is carried through tiles and worker fixture geometry, independent of Life. Credits join the generated meta attribution.
   - Give named landmarks and monuments a label anchor (`label_lng`, `label_lat`: a point's position or an area's centroid), computed before tiling so labels land in the same place in every tile.
   - Write minified `<city>.landmarks.json` and `<city>.tours.json` from the validated pack, and the existing placed `<city>.art.json` object (`{ pieces: [...] }`). The browser loads facts and tours on demand and art with the facts UI; they are no longer inline page props.
   - After a successful merge, save `detail-layouts.json` beside `merged.geojsonl`, binding the detail fingerprints to the city-pack inputs and merged bytes.
5. **`05-tiles`**
   - With `include_boundary`, subtract the void only from completed display features, before roof tile records. What is subtracted is step 19's. Preserve IDs, complete source roof plans and geometry beyond the camera rectangle; repair invalidated label/shop/Life anchors on surviving geometry. `merged.geojsonl` stays complete for search and generated layers. Admit utility supports after offsets and reject spans crossing the void; admit whole seasonal records including embedded geometry. Tours and explicit Life positions must lie in retained territory; step 07 validates emitted event geography against the void.
   - Validate and consume step 04's layout snapshot before compiling tiles. Starting with `--from 05` requires unchanged city-pack inputs and merged bytes; if either differs or the snapshot is missing, rerun from step 04.
   - Run tippecanoe (or Planetiler), with one layer per class group: `water, roads, buildings, landuse, poi, admin, labels, events`.
   - Exclude pipeline-only `highway`, `foot`, `access`, `vehicle`, `motor_vehicle`, `motorcar`, `motorcycle`, `hgv`, `bridge` and `event_path_width` properties from ordinary tiles. Normalization first bakes `vendor_restricted: true` for private ownership or restricted access/foot tags; this compact property stays in tiles so vendor exclusions survive compilation. Permission to walk through private property does not override its vendor restriction. Explicit path widths inform event routing without changing legacy walking-line widths; ordinary road widths remain in the archive. For cities opting into utilities, read retained lamp supports from that base archive, bake the network from the complete merged features, tile a separate max-zoom `utilities` layer, and merge/audit it before copying the final archive.
   - Zoom ranges: Region layers z6–z11; detail layers z12–z16 (overzoom to z19 in the client).
   - Output `<city>.pmtiles` (via `pmtiles convert` if needed) and copy it to `apps/web/public/tiles/`.
   - Write `<city>.meta.json` (see `ARCHITECTURE.md` §2): bounds derived from the boundary, the default camera (the `focus` feature, else the boundary centroid), the region bounds, the subdivision label, languages, the year range from dated features, and attribution.
   - Write the separately validated `<city>.detail-layouts.json`, mapping detail ids to SHA-256 fingerprints of parsed geometry and selection fields. Only smoke tests load this asset; unchanged credits alone cannot establish tile freshness. Older pinned archives remain readable and unmatched local smoke cases skip. CI sets `ATLAS_REQUIRE_DETAILS=1`, requiring published fingerprints that match the current pack.
6. **`06-search-index`**
   - Build `<city>.search-index.json` from normalized features plus content, including alt names and name history.
7. **`07-processions`**
   - For `fluvial`, follow the rivers (`water_river`, in the direction OSM draws them, which is the way they flow) from the start down to the landing: the shortest river path from `route.from`, or `route.upstream_m` meters upstream of `route.to`, keeping to the river of the same name at confluences. Both ends must lie within 300 m of a river; the route ends at the river point nearest each (an end may be a landmark a short walk from the river). Optional `route.beyond_m` keeps that much river past `to` (onward away from the route, same-named river first, then the straightest way) for the boats ahead of the pagoda; `to` is then the landing, emitted as `landing_m`, and the riverside crowd stops there. Likewise `route.before_m` keeps river behind `from` (away from the route) for the boats following the pagoda; `from` is then the departure, emitted as `departure_m`, and the riverside crowd and its bridges include that stretch.
   - Resample the route to points at most 10 m apart and measure, at each, how far the water reaches to its left and right (`banks`, from the `water_area` polygons; left out where the river is mapped only as a line).
   - For `procession` and `parade`, route along connected eligible roads and paths, optionally restricted to `via` way IDs. Ordered `through` stops (feature ids snapped like endpoints) split the route into legs, each the shortest path to the next stop, so a loop keeps its authored order; edges are emitted in traversal order. Snap endpoints within 200 m, exclude steps and prohibited access, and require enough explicit/conservative width for the selected formation and vehicles. Vehicle-bearing parades check generic and vehicle access independently of pedestrian exemptions. Paths have no additional sidewalk allowance. Emit samples at most 10 m apart with aligned source identities, widths and route-relative `sidewalks_m: { left, right }`; reverse the source sides when routing backwards. Unmapped or absent sides have zero width. Legacy symmetric `sidewalk_m` remains readable; new output sets it to the smaller side. Mass approach paths also need measured widths. Seasonal bunting shares this graph without changing its ordering.
   - Validate complete formation clearance before routing. Unsafe portions reroute or fail; a connected endpoint snap may be at most 50 m farther from its anchor than the nearest safe road position, with an overall 200 m ceiling. Clip roof/barrier exclusions and water to the event corridor, keeping only the part inside it. A standing-building sliver smaller than 0.1 m² inside the clearance band (a misregistered footprint corner grazing the carriageway) does not cut a street. Tagged bridge decks and at most 25 m of directly connected approaches authorize only their carriageway footprint over water; nearby roofs and off-bridge water remain excluded. Runtime permissions and exclusions use spatial indexes, and agents transport only their route ID. New ground-event coordinates are rounded to six decimals; legacy fluvial data and physical dimensions retain their precision. The generated processions gzip budget is 60 KB.
   - For `mass`, resolve the church and authored grounds from complete merged geography. Bake connected outdoor gathering cells and approaches within the overflow radius, excluding roofs, water and barriers by full-cell polygon intersection. Optional pack `gathering_anchor` selects an exterior forecourt; fail if it cannot snap within one 2 m cell to safe connected ground. Without it, select a safe outdoor anchor. Clip obstacle and ground-hole exclusions to the site square, retaining water rejection inside it. The generated Mass has a `site`, without a route or length.
   - New street output includes proven `clear_m` and derived `verge_m` (up to 6 m per side), while sidewalks remain tag-only. Safe 2 m lattices retain every component of authored crowd areas and Mass boundaries, subtracting complete hard geometry. A street event's optional `crowd_exclude` areas (OSM area ids, such as private grounds beside the route) are clipped to its verge and crowd-area corridor and added to `blocked`; an exclusion that reaches the route carriageway fails the build. Mass output distinguishes audience, selected outdoor seating, altar placement/permission and the full traffic closure zone (an optional `traffic_closure` ring, else the crowd boundary; it removes moving and parked cars for the whole Mass); connected approaches remain a separate walker policy. Fluvial crowd ground is the river sides, a band from the water's edge to 8 m inland on each bank, plus the decks of walkable bridges whose line crosses the boat route (also their permission over water). Optional `crowd_focus` entries (`near` an OSM feature, `radius_m`, `reach_m` up to 40 m) widen the band inland around that feature. Optional owner-marked `crowd_rings` add crowd ground beyond the banks (a landing, the roads to a church) and ship as the crowd ground's `closure_zone`, which closes them to moving and parked cars while the event plays. A bank sample that found no water edge within 60 m (where the route turns into the shore at a landing) takes its nearest measured neighbour's banks for the crowd. Other water stays blocked. Quantize every new geographic field to six decimals without changing legacy river samples, banks or physical measurements.
   - The shared step-05 `writeMetadata` path updates geography/year ranges and every credit without invoking tippecanoe or rewriting tiles.
   - Resolve `follows` dependencies by ID, independent of file order, carrying predecessor duration across midnight into the annual offset. Generated schedules are explicit and retain predecessor IDs for crowd handover. Missing references and cycles fail validation.
   - Leave out the points of a ground's outline that lie within 6 cm of the line without them: rounding moves every point that far already, and the file has to stay under its cap.
   - Write `<city>.processions.json` (the `CityProcessions` schema), published with the tiles. Cities without processions get no file.

8. **`08-emergency`**
   - Skip packs without `life.emergency`. Build the main strongly connected directed component of major/mid/minor roads, respecting one-way transitions, then contract compatible degree-two source chains.
   - For packs opting into the whole boundary, subtract the territory's void before selecting the road component and station targets, using the same late display geometry as tiles. Full source geography remains available to earlier derivation steps; flagless packs keep their existing network.
   - Snap hospital and station centroids within 120 m against complete source polylines. Keep source road identity, cumulative interior progress, canonical tangent and signed side; thin building targets to one per 100 m cell within 30 m of a road.
   - Fail for missing configured targets. Write validated `<city>.emergency.json` with delta/varint geometry and a 32 KiB gzip cap; buildings are thinned out until it is within 28 KiB. The length and bearings of an edge are packed as what they differ from those of its packed shape (version 2 of `shared/emergency-network.ts`, a fifth smaller; files of version 1 are still read). Re-running `--from 08` uses current merged intermediates and changes only this file and, with `climate.runoff`, `<city>.runoff.json`, since step 10 runs after it.
   - When an opted-in expanded territory exceeds that cap, keep every service target and select building destinations across the city. Retain shortest directed paths in both directions between those destinations and each service location, plus shortest hospital routes from retained road endpoints. Use the decoded codec's rounded costs, preserve one-way permissions and complete admitted edge shapes, and omit roads that none of these routes use. Packs without the boundary flag retain their existing graph policy.

9. **`09-relief`**
   - Skip packs without `climate.mountain`. Average the DEM onto cells of about 1/480° (230 m) that divide the `regionBounds` of `<city>.meta.json` exactly, and write validated `<city>.relief.json`: `bounds`, `cols`, `rows`, `unit` (10 m, more only for ground above 2,550 m) and `heights` (0–255 of them, row by row from the north-west; sea and missing data are 0). `reliefAt` (`packages/shared/src/relief.ts`) reads it. It needs no intermediates.
   - The same step writes validated `<city>.hills.json`, for the light and shade on the slopes: heights from GLO-30 on cells of about 30 m, smoothed by a cell only, over the part of those bounds that is higher than 50 m under `mountain.foot`, and flat below that. `steps` packs them as a wavelet of four halvings, exact to some 15 m, less than that where a slope is even (`packages/shared/src/hills.ts`).
   - `streams` in that file are the beds of the streams in the mountain's ravines (`lib/streams.ts`): the DEM is drained as for the valleys, and wherever at least 0.3 km² drain into a cell there is one, down to the foot or to within 90 m of a stream or river in step 02's OSM data, which has the rest of it. So this step needs step 02's output in `build/`. They are the model's, not a survey's: a bed may lie some 30 m off the real one.
   - `around` in the relief file is the land 14 km past those bounds on every side, in cells of 1/200° and steps of 20 m, for the mountain's shadow: some of what hides the sun lies off the map.
   - With `climate.mist`, `valleys` are the ways that cold air runs down (`lib/valleys.ts`), from GLO-30 smoothed as for step 10: hollows are filled (Priority-Flood), every place drains to the steepest of its eight neighbors, and a valley is where 0.4 km² or more comes together, below 1,000 m, above the plain (14 m) and with a head at 70 m or higher. Each stretch between two confluences has a `line` (whole steps of 0.0001°, each from the one before), its `half` width at every point (tens of m, as far as the ground stays within 9 m of the bed, 35 to 170 m), and `from`, how far down it starts. Without the GLO-30 tiles the step can't run.

10. **`10-runoff`**
   - Skip packs without `climate.runoff`. Work out how hard rain runs down the streets, and write it to `<city>.runoff.json` (`packages/shared/src/runoff.ts`). It reads the merged features, the tags of step 02 and the GLO-30 tiles of step 01, needs no tippecanoe and touches no other output, so `--from 10` changes only this file. It takes a few seconds, and the same input gives the same bytes.
   - **Heights** (`lib/runoff-heights.ts`): GLO-30 measures roofs and trees too. Take the median of the 13 heights within two cells, then blur by 1.5 cells. A tile's corner coordinates are the *middle* of its first cell (PixelIsPoint). Reading them as its edge moves everything by half a cell.
   - **Streets** (`lib/runoff-graph.ts`): major, mid and minor roads, joined where they share a point and cut into pieces of at most 25 m. Bridges, tunnels and anything on another `layer` are left out, so no water runs along them.
   - **Where water can leave** (`lib/runoff-water.ts`): a river, stream or canal, or a water area of at least 1,000 m², within 40 m of a street and with no building between. Culverts count, because the map draws them as open water. Bridge ends, dead ends and streets right at the bank come first, 30 m apart; along the rest of a bank it is the lowest corners, 250 m apart.
   - **Which way each street drains** (`lib/runoff-flood.ts`): fill the land up from those places until everything has a way down (priority-flood), then let each corner drain by its steepest way down on that surface. So no stream runs in a circle, and water leaves a corner by one street. On the way the land is tilted by 1 m per km toward the nearest way out (`PULL`), which only decides where it is nearly flat. A hollow of up to 2 m is filled, so the water runs on through it against the measured heights. Where one would have to fill by more than that, the lowest corner in it becomes a place of its own, where the water spreads over the land, or pours into open water within reach.
   - **How much drains there** (`lib/runoff-ground.ts`): count the ground in 10 m cells, each to the nearest street within 60 m, unless water is nearer. Only ground within 30 m of a building or 10 m of the road counts, because fields soak rain up.
   - **Streams and mouths** (`lib/runoff-network.ts`, `lib/runoff-mouths.ts`): keep what drains at least 0.3 ha (`LEAST_HA`), from one confluence to the next, cut where the slope changes more than twofold and where the street's width changes. Areas only grow downstream. A stream ends exactly where its `next` begins, or at a mouth, which says where on the bank it pours and which way. Over land that is the steepest way down that is open for 20 m, before one that ends at a house. The network is worked out for the whole detail bbox and then cut to what the map shows, so a few streams run off its edge and have neither.
   - Fail when the file passes 60 KiB gzip: raise `LEAST_HA`.

11. **`11-silt`**
   - Skip packs without `climate.mountain.rain`. From step 02's waterways and water areas, follow the waterways in the direction that OSM draws them, down from ground at least half as high as `mountain.foot` in `<city>.relief.json`: each river or creek that starts there, and all that it runs into. Centre each line between the mapped banks, with its half width, or 4 m for a river and 2 m for a creek without any. Write validated `<city>.silt.json`: for each stretch the points (steps of 1/100,000°), half widths in decimeters, how far its water has come from the mountain, or how much joins it from which bank, and 200 m of any clear river above a mouth, for the mud to keep off. `packages/shared/src/silt.ts` reads it. It needs `build/` from step 02 and step 09's file. No waterway is added or joined that OSM does not have.

12. **`12-quarters`**
   - Skip packs without `quarters`. From the merged features, work out what kind of place each 40 m of the city is (`lib/quarters.ts`), by the houses within 50 m of each house: large ones wall to wall with shops are the `center`, houses of a size whose walls line up an `estate`, small ones close together within 130 m of a river the `waterside`, the rest `town`, and where hardly anything stands `country`. Around a place that the pack lists in `quarters.estates`, loose rows are enough for an estate. A cell is what most houses within 70 m of it are, and a patch with too few houses becomes `town`. Estates that touch no other get one of six numbers, by where they are, for the renderer to paint them by.
   - Write validated `<city>.quarters.json`: the bounds and a letter for each cell, row by row from the north (`packages/shared/src/quarters.ts`). `grid.ts` packs the letters without rounding: how many cells in a row are like all around them, and what the others are. It changes no other output, so `--offline --from 12` runs over tiles that are published. It has to match them only roughly.
   - With `quarters.soils`, add the two colors and, on the grid of `<city>.relief.json`, how much of the ground has the uplands' soil, 0 to 9 between the two heights. This needs step 11's file for the same ground.
   - An estate in the pack that is not among the map's place labels fails the step.

13. **`13-greens`**
   - Skip packs without `greens`. From step 04's features, `<city>.meta.json` and satellite pictures, find the woods, grass and fields where OSM and the pack have nothing ("Woods, grass and fields from satellites" below) and write them to `<city>.greens.pmtiles`: one layer of polygons with an `id` and a `class` (`trees`, `grass` or `farmland`), z12 to z14. What the pack has traced there also says `traced`, and a wall of trees `variant: 'wall'`. It changes no other output, so `--from 13` runs beside published tiles. The first run reads its parts of the pictures over the network and saves what it needs in `raw/<city>/greens/`; later ones work `--offline`.

14. **`14-lay`**
   - Skip packs without `climate.crops.lay`. From step 04's features, take the roads, railways, rivers and creeks, follow each through all the pieces that OSM has it in, end it at sharp corners, and smooth it into arcs of 48 m that turn no tighter than a circle of 100 m. Keep the stretches of at least 110 m with enough farmland within 420 m. Write validated `<city>.lay.json`: those lines, which of them are rivers or creeks, and where there is farmland in squares of 64 m, that of step 13 included. Areas of long strips (`climate.crops.strips`) count as farmland, but keep no line, as their fields lie along none. If the lines don't fit in the file, only those with more farmland to each arc stay. `packages/shared/src/lay.ts` reads it; its numbers are packed by an adaptive range coder (`coder.ts`), which rounds nothing. It changes no other output, so `--from 14` is enough after a change to the step. The lines are only how plots are laid out: nothing in the file is drawn as a road or a creek.

15. **`15-roofs`**
   - Skip packs without `roof_colors`. From the picture of step 01 and step 04's buildings, work out what color the roofs are (`lib/roof-colors.ts`). A pixel holds bits of several roofs and of the ground between them, so all roofs are solved for at once: the colors that, spread over the pixels as the outlines lie and blurred as the satellite blurs, make the picture (least squares, held a little to what the roofs round about look like). `shift_m` first moves the outlines to where the picture has the roofs.
   - A roof of 300 m² or more gets its own color, one of nine names (`packages/shared/src/roof-colors.ts`), unless leaves hide it. Smaller ones are too uncertain and only count toward the mix of their 120 m block (those in rows, one by one, also go to `build/<city>/row-roofs.json` for step 18: "Row houses that the map has as one building"); the blocks' mixes are sorted into at most 14.
   - Write validated `<city>.roofs.json`: the hashed ids of the large roofs with their colors, the mixes, and a letter for each block, packed like the quarters (`packRoofColors`). It changes no other output, so `--offline --from 15` runs over tiles that are published, and a building that those lack does no harm.
16. **`16-grounds`**
   - Skip packs without `grounds/`. Put together what they traced: the golf course with its holes, range and roofs, a tree at each place along its rows, sand by its greens, the ponds, and the hot springs (`lib/grounds.ts`). Trees keep off the fairways, the carts' paths and trees that the map has. Write validated `<city>.grounds.json` (`packages/shared/src/grounds.ts`); `pack` (`packed.ts`) writes each place down as its distance from the one before, in bits and without rounding, and `groundsFrom` reads that back. It changes no other output, so `--offline --from 16` is enough after a change to them, but for `13-greens`, which leaves out what they cover, and `14-lay`, which reads its fields: then run `--from 13`. Step 04 keeps the trees of `canopy` off open fields too, so run `--from 04` where the satellites see trees in a new one.

17. **`17-gatherings`**
   - Skip packs without `gatherings`. That block of the city config has the school `calendar` (terms and holidays, the same every year), the weekday and hour of the flag `ceremony`, and the `venues`: an oval with its lanes, what it is of (`surface`) and a field, and either a stand with the days on which it has a meet, or the hours of whoever trains there (`practice`: `joggers`, `classes`, `games`), or both.
   - For each school in the city, find the largest rectangle of open ground beside its buildings (`lib/yards.ts`), clear of buildings, streets, water and, as far as there is room, trees. It also says which way pupils look, where the flagpole stands in the open, and which doors are nearest. A place with neither a yard nor buildings gets none. `ceremony.also` names schools that OSM has as something else, such as a university with a high school, and about where they line up; if there is no room, the step fails. `ceremony.uniforms` has what a school's pupils wear where a source says so.
   - `climb` names the mapped way of a mountain's `trail`, the `camp` on it, how many hikers go, and the `hours` of their way up, to the top, back and down. The step takes the way's line out of the OSM features (`climbFrom`), a few points lighter; if it is not there, the step fails.
   - Write validated `<city>.gatherings.json`. It changes no other output, so `--offline --from 17` runs over tiles that are published.

18. **`18-houses`**
   - Skip packs with neither `seen_houses` nor `roofs/`. Write step 04's `seen:` houses, the tombs, the traced roofs and what `grounds/` has of newer estates (`laid:`, and the layer `sites`, which also has the rows of `row_houses`) to `<city>.houses.pmtiles`, with the layers of the city's archive from z15 on (the map shows nothing from further out), and to `<city>.houses.json` the z15 tiles that it has something in and the zoom it begins at, so that the page asks for no tile in vain. With nothing to write it removes both files. Step 05 leaves both out of `<city>.pmtiles`. It changes no other output. The houses do count for the steps that go by buildings, so after a change to them run 10, 12 to 15 and 17 again too, one by one where step 05 must not touch published tiles. Step 08 reads them as well; `<city>.emergency.json` takes them in with the next publication.

19. **`19-beyond`**
   - Skip packs without a void in `territory.geojson`. Take what step 05 leaves out of the city's archive, because it lies past the city's line but still where the camera goes: roads, railways, water, houses, trees and names, from step 04's `merged.geojsonl` and `past-houses.geojsonl`. Write `<city>.beyond.pmtiles`, with the layers of the city's archive for z15 and z16, the only ones that the camera's range asks for, its poles by the same rules, and its roof plans. Everything is from the same OpenStreetMap and Overture downloads, so there is nothing more to credit.
   - What the line cuts is in here in one piece and marked `whole`. The renderer puts it in the place of the piece that the city's archive has (ARCHITECTURE "Overlays"), so there is no seam and nothing is drawn twice. Only wires have one: poles are placed for each side on their own, and no wire hangs between the last pole of one and the first of the other.
   - `past-houses.geojsonl` holds the houses of `open_buildings` and `seen_houses` whose middle lies past the line. They are kept out of `merged.geojsonl` because quarters, roofs and the emergency network are only for the city. Steps 13 and 19 read both.
   - Write validated `<city>.beyond.json` too: which z15 tiles the archive has anything in (`packages/shared/src/overlay-cover.ts`). The web build puts it in the page, so that a view away from the line asks for nothing.
   - `data:first-seen` reads only the city's archive, so in years before 2023 all of today's houses past the line are there.
   - It changes no other output, so `--offline --from 19` runs beside published tiles.

Required CLI tools: `tippecanoe`, `gdal`, and optionally `osmium-tool` and the `pmtiles` CLI. Document the install steps in `packages/data/README.md`. Consider a Dockerfile so the pipeline is reproducible.

## 3. Class mapping (starter)

| Atlas class | OSM tags |
|---|---|
| `water_river` | `waterway=river` (from the City level) |
| `water_stream` | `waterway=stream|canal` (from the District level) |
| `water_stream` / `water_area` | `waterway=waterfall`: points and crest lines use ordinary stream water, area footprints use area water; retain the OSM identity and `kind` for sourced landmark facts/detail |
| `water_area` | `natural=water`, `water=*`, `waterway=riverbank`; `natural=coastline` (processed into sea polygons, with the Region layers in Phase 2) |
| `road_major` | `highway=motorway|trunk|primary` (+ `_link`) |
| `road_mid` | `highway=secondary|tertiary` (+ `_link`) |
| `road_minor` | `highway=residential|unclassified|service|living_street` |
| `path` | `highway=footway|path|pedestrian|steps|track` |
| `rail` | `railway=rail|narrow_gauge|light_rail`, sidings and yards included (disused and abandoned track isn't fetched); `service=siding|spur|yard` goes in `variant` (trains stand by there) |
| `building` | `building=*` |
| `building_religious` | `building=church|cathedral|chapel` or `amenity=place_of_worship`; `landuse=religious` grounds (no height) |
| `building_school` | `amenity=school|university|college` (area or building) |
| `building_hospital` | `building=hospital`, `amenity=hospital`, or `healthcare=hospital` (area or point; grounds have no height) |
| `building_market` | `amenity=marketplace`, `shop=mall|supermarket` |
| `building_station` | `building=train_station`, `railway=station|halt`, or `public_transport=station` with `train=yes` or a `railway` tag (area or point) |
| `park` | `leisure=park|garden|playground`, `place=square` |
| `paving` | a sourced `details/` ground-surface override or curated grounds around an existing OSM anchor |
| `seating` | sourced real-width stone seating and planter edges from `details/` |
| `shrubs` | curated shrub polygons from `landcover/` |
| `planting` | curated soil and sparse ground cover in planting beds; `raised` beds block ground agents |
| `trees` | `natural=wood`, `landuse=forest|orchard` (kind in `variant`, including mapped palm orchards) |
| `grass` | `landuse=grass|meadow|village_green|plant_nursery|cemetery`, `amenity=grave_yard`, `natural=grassland|scrub|heath`, `leisure=recreation_ground` or `landuse=recreation_ground` (a park wins on recreation grounds; cemetery identity wins on burial lawns) |
| `farmland` | `landuse=farmland|paddy` / `crop=rice` |
| `monument` | `historic=monument|memorial`, `memorial=statue|bust`, `tourism=artwork` |
| `building_part` | not from OSM tags: plan-view landmark parts from `plans/`, and flat stone burial geometry from `cemeteries/` (pipeline step 04) |
| `tree` | `natural=tree` (points), `natural=tree_row` (lines) (kind in `variant`; `height` and `crown`); also the city pack's curated `landcover/` trees and rows (pipeline step 04); its areas are `grass`, `parking`, `trees`, `shrubs`, or `planting` |
| `barrier` | `barrier=fence|wall|hedge|gate` (kind in `variant`) |
| `entrance` | `entrance=*` |
| `furniture` | `amenity=bench|fountain|shelter|bus_station`, `highway=bus_stop|street_lamp`, road transport platforms, sourced tricycle ranks, `man_made=flagpole`; standalone food/retail/service shops (kind in `variant`; shelters with buildings keep their building class) |
| `parking` | `amenity=parking` |
| `pitch` | `leisure=pitch` |

Roads also carry `width` (meters: the `width` tag, else `lanes` × 3.2, else 14 / 10 / 6 m for major / mid / minor), and buildings with `roof:shape` carry it as `variant`. Trees and woods carry their kind as `variant`: `palm` when `genus`, `species`, `species:en`, or `taxon` names a palm (OSM's `leaf_type` has no palm value), else `leaf_type` (`needleleaved` or `broadleaved`). Trees also carry `height` and `crown` (crown diameter) in meters: the `height` and `diameter_crown` tags, else a typical size for the kind (10 / 8 m, palms 12 / 6 m, needleleaved 12 / 5 m).
| `admin_city` | the city's boundary relation (from `city.json`; admin_level 6 for Naga) |
| `admin_subdivision` | boundaries at the city's `subdivision.admin_level` (10 for Naga's barangays) |
| `place_label` | named `place=city|town|village|suburb|quarter|neighbourhood` nodes |

### Street enrichment

`streets.unpaved?: { ways: string[]; source: string }` names the roads and farm tracks that are dirt, as `osm:way/<id>`: they are drawn as bare earth, with dust in the dry months and mud after rain, and no road crew or pothole is ever on one. The tiles don't carry OSM's `surface`, so the list is made from a saved download once and needs no tile rebuild. The page hands it to the tile worker in a packed form (`runtimeWays`, some 340 bytes for Naga's 97 ways); a way that is not in the tiles never shows. A road that isn't named is not claimed to be paved. Without the list no road is dirt.

`streets.concrete?: { ways: string[]; source: string }` names the streets of concrete in the same way: they are drawn as pale slabs with joints, and `life.works.concreting` rebuilds only them. For Naga it is the ways that OpenStreetMap tags `surface=concrete`. Where the slabs' joints really are, and how old they are, nobody knows: both are illustrative. A way may not be in both lists.

`streets.promenades?: { id, roads, lanterns_m, source }[]` names streets by the water with a row of lanterns along both curbs (SPEC §4 "Promenades"): `roads` are `osm:way/…` ids, each in one promenade only, `lanterns_m` (8–60) is about how far it is from one pair to the next (measured along the street's main axis, north to south or west to east, and in meters at the equator, so that every zoom has the same places: a street that runs diagonally has them up to 1.4 times as far apart), and `source` is one or a list. They take the place of the streetlights or lone lamps that the way would have. Name only ways that are known to be lit, and say in a source's `note` that the places of the lamps are illustrative. No tile rebuild is needed. The people and vendors there are a row of `life.stalls` with `stroll`.

`streets.utilities?: { derive: boolean; source: string }` opts a city into illustrative overhead utilities; omission disables them and `source` must be nonempty. Step 03 retains the original `highway` tag separately from display `kind`. Step 05 uses complete local motorway/trunk/primary/secondary ways and their links, excluding regional, tertiary and smaller streets. It canonicalizes direction and multipart order, places seeded 30 m slots with ±6 m jitter, rejects blocked footprints, water and other carriageways/medians, and bakes corridor, explicit crossing and topologically connected junction spans. A 67% sharing *attempt* can reuse only a retained same-road/same-side lamp within the slot window; it is not a promised shared-pole percentage. Site lanterns and junction lamps are excluded. Placement covers the union of city and configured map-region bounds, so local streets visible outside the city bounding box retain utilities. Safe supplemental supports repair short way fragments, junction approaches and long rejected-slot gaps; they may use the opposite verge while keeping the same obstacle checks. Junctions connect all supported branches with a deterministic minimum spanning tree, including interior source vertices. A source connector up to 35 m long with no safe support can carry topology between its endpoint junctions. Nearby roads without shared source topology are never joined. Supports used at junctions must be within 65 m along their source component; every span is at most 65 m. Remaining unsafe gaps and unresolved joins are reported under `continuity` in `utilities-report.json`.

Utilities are generated separately at archive max zoom, with precise endpoint payloads in a versioned `utility` JSON property, then merged using [`tile-join`](https://github.com/felt/tippecanoe#tile-join) without feature or tile-size dropping. The pipeline restores the base PMTiles v3 header extent/center after the merge and audits unchanged ordinary geometry/order, unique identities, complete survival and matching span endpoints. `utilities-report.json` and `utilities-manifest.json` in the city's build directory record the result. The original `highway` stays in normalized/merged intermediates for generation; ordinary tiling excludes it for every city, while display `kind` remains available for labels. No new geographic source or surveyed/historical utility claim is introduced. To regenerate after changing this policy or placement, use `pnpm data:build -- --city <slug> --offline --from 03`, then publish and pin the generated assets as described in §9.

Road normalization reads `sidewalk`, `sidewalk:both`, `sidewalk:left`, and `sidewalk:right`. Side-specific tags override `sidewalk:both`, which overrides the general tag; `no`, `none`, and `separate` suppress the band on that side. Widths use `sidewalk:width`, then `sidewalk:both:width`, with side-specific widths overriding each side independently; the fallback is 2 m. Tiles retain `sidewalk`, `sidewalk_width`, `sidewalk_left_width`, `sidewalk_right_width`, and `sidewalk_src: "mapped"`. Left/right follow the original OSM way direction; in downward-positive tile coordinates the left normal is `(dy, -dx)`.

`quarters?: { estates: { id: OsmId; reach_m: number }[]; source: string }` (beside `streets`, not in it) has the city's neighborhoods look different (SPEC §4 "Neighborhoods"). `estates` names subdivisions by their OSM place node, with how far their houses go; it may be empty, as most are found by their rows. `source` says what this rests on. `soils?: { plain: [r, g, b]; upland: [r, g, b]; from_m: [low, high]; source }` gives bare earth its colors, 0 to 1 each, on the plain and in the uplands, and between which heights one gives way to the other. Leave it out until a source names the colors. Without `quarters` every part of the city looks like one of its towns.

`roof_colors?: { scenes: string[]; shift_m: [east, north]; credit: string; source: string }` paints roofs as they are seen from space (SPEC §4 "Roof paint"). `scenes` are Sentinel-2 L2A scenes by name, all of one tile; take several clear ones from the dry season of one year. `shift_m` is how far the map has to move to lie on the picture: try a few and keep the one whose roofs and ground differ most. `credit` is added to the page's Sources. Without it all roof colors are made up.

`streets.humps?: { derive: boolean; source: string }` opts a city into illustrative speed humps; omission means none. No step of the pipeline knows of them: the tile worker places them from a tile's streets, schools and buildings (`packages/renderer/src/life/hump-sites.ts`).

Step 04 may add both sidewalks to untagged, non-region `road_major` and `road_mid` features at 2 m per side, with `sidewalk_src: "derived"`. `city.streets.sidewalks.derive` defaults to true; an explicit sidewalk policy requires a nonempty `source`. A false policy keeps mapped bands only. The legend receives this policy from the city pack. Logs report sidewalk-side kilometers separately from the road kilometers they cover. Naga explicitly disables derivation pending a sourced survey.

`oneway=yes|true|1` becomes 1, `oneway=-1|reverse` becomes -1, and `no|reversible|alternating` becomes 0. Without an explicit `oneway`, `junction=roundabout|circular` implies 1; other roads default to 0. Step 04 applies sourced `city.streets.directions` overrides before resolving traffic approaches and markings. Each entry identifies an `osm:way/<id>` and supplies `oneway: -1 | 0 | 1`, relative to its unchanged OSM coordinate order; zero removes the restriction. Duplicate targets, missing detail ways, and non-road/non-LineString targets fail the build. Region copies stay unchanged. Corrected roads retain `oneway_source`, also used in their arrow provenance.

Nonzero direction is retained in tiles and carried on life polylines. Simulated road vehicles, including bicycles, spawn along that flow, use the full usable road width for same-direction lanes and exclude exits entered against it; boats, walkers and trains ignore it. One-way vehicles with no legal exit brake and hold before the endpoint with front-bumper clearance, including at clipped endpoints. Placement retries and collision retries also cannot reverse their flow. Two-way roads retain their dead-end turnaround. Arrow anchors are baked from complete original segments before tippecanoe clips them. Their world-meter phase gives 30 m spacing, with an 8 m exclusion at real segment vertices; tile seams do not restart the phase or add exclusions. The worker draws each anchor as an exact 3 m by at most 3 m quad.

The small traffic query also fetches `highway=stop` nodes. Resolved signals generate stop lines on inbound approaches only, at the greater of `signal_radius + 1.5 m` and the selected crosswalk band's far edge plus 1.5 m, accumulated along the whole owned approach polyline. Outgoing-only arms have no stop. A short first segment can continue through bends; only a whole path ending before the required band/stop fit is omitted and reported. Two-way lines cover half the road, centered one quarter-width to the right of travel; one-way lines cover the full road. Driving side currently defaults to right: the city schema has no driving-side setting. Mapped stop nodes must match a road vertex. A `direction=forward|backward` sign resolves one approach; at an ambiguous shared vertex the lowest road rank, then narrower width and stable id resolve the tie. An undirected junction sign covers approaches of the lowest-ranked road; undirected mid-block nodes are skipped and counted. Coincident lines are deduplicated, preferring mapped provenance. Stop anchors carry `stop_bearing`, `stop_width`, `stop_road`, and `stop_src`; they produce an exact 0.5 m long quad and never a point glyph. Positions, line dimensions and arrow spacing are illustrative rather than surveyed road paint.

## 4. Content schemas (defined in `packages/shared`)

Optional `life.peddlers` contains at most eight unique sourced goods IDs, each with a generic carried prop or pushcart, label, one or two non-overlapping local-hour windows (hours, not minutes), `street`/`path`/`plaza` routes (`street` derives vendor corridors outside public carriageways; Naga uses only this mode), and `perTile` 1 or 2. Optional base and weather shares are 0–1; simultaneous weather overrides use their minimum and absent overrides retain the base. Storm share is zero. `near` restricts the complete footprint to a mapped stop/terminal within at most 200 m. `lamp`, `call: "bell"` and `emoji.heat: "cool"` customize presentation. So do `steam` (the goods steam) and `parasol` (only a `box-cart` has one, which opens in the rain; with this it is up in strong sun too). `shout` holds one to four syllables of the call a vendor sings out (a vowel with at most one consonant on either side; the last syllable is long). With a vowel written two or three times (`luuut`) the whole call is drawn out: slow, low and long. `serves` (`cup`, `cone`, `stick` or `egg`) is what the people who come to the call walk off with: without it a click makes the vendor call and nobody comes. `buyers`, only beside `serves`, says who they are, each part optional: `who` (`adults` or `children`; otherwise anybody, children first), `most` (1–5, otherwise 5; at least half as many come, and fewer after 23:00 whatever it says), `pace` (`walk` or `run`; otherwise they hurry) and `when` (`hot-afternoon`: at any other time one comes, or nobody). All of these are illustrative and say so in the source’s note. No configuration means no peddlers. `peddler-call` dialogue requires one explicit utterance from speaker 0; optional goods IDs and `hover`/`leaving` events apply only to that profile, and its weather is limited to heat, rain or one-shot clearing. These calls share the 200-entry catalog limit. Hours, shares and original compositions must identify their sources and illustrative assumptions.

Optional `life.emergency` supplies per-kind `max` (0–3) and `[min,max]` simulated-second intervals. Ambulance/fire include `dwell_s`; police include `call_every_s` and `call_s`. At least one kind and a `source` are required. `exclude` lists station OSM identities to omit. These are illustrative settings, without dispatch or construction-history claims. Step 08 validates the generated `CityEmergency` payload and its graph/target references; the browser uses the corresponding plain codec guard.

Optional `life.works` is what the city does on its streets, with at least one of five parts. `collection` is the garbage round: `hours` as `{ from, to }`, local hours within one day (`from` before `to`). `repairs` is the road repairs: `hours`, in which a crew goes through all its stages, and `share`, how much of the city has one on a day, above 0 and up to 1. It is the share of the squares of about 600 m (tiles of zoom 16) that would have one if there were room everywhere; those without a fitting street go without. `construction` is the construction sites: `hours`, `share`, how many of those squares have one at a time, and optional `days`, how long a building takes from the first stake until the next one begins elsewhere, 14 to 365 and 180 if left out. The buildings are made up and claim no real project, so its `source` is optional; without one, say so in the city's brief. `concreting` is new concrete for the streets of `streets.concrete`: `hours`, and `share`, how many of the squares that have such streets rebuild one at a time. `checkpoints` are the police's at night: `hours`, which here go past midnight (`from` after `until`), and `share`, how many of the squares have one a night. `checkpoints` needs `repairs`, whose places it shares. All parts but the buildings need a `source` list. Sources stay in the pack. Say in the notes what a source really shows: which street is dug up when, the route of the truck, the crews, how many people come out, and where a building goes up are illustrative. No configuration means none of it.

Optional `life.accidents` has two vehicles bump on a street now and then, with the police and a tow truck to clear them away (SPEC §4 "Road accidents"): `every` as `[min, max]`, the minutes from the end of one until the next, 1–240 each and the second not shorter, and a required `source` list. Nobody is ever hurt, and there is no setting for it. Sources stay in the pack. They can show who is called to a minor accident and what may be towed; say in the notes that the scene itself, its places, vehicles, order and times are illustrative, and don't point at a real accident. What people say there comes from `conditions.works` lines in `dialogue.json` ("Optional ambient dialogue", below). No configuration means no accidents.

`repairs.potholes` adds the holes that a crew is to come for: `months`, twelve shares (0–1) of how many open in each month, against the worst one, which also keep the deeper ones full in months from 0.6 on, and a required `source` list. Where they are and how large is illustrative: none is a report of a real pothole.

Optional `life.parking` holds daily curves `lot`, `centre` and `home` in the rhythm curve's format, and a required `source`. For the curbs (`centre`, `home`) a curve is the share of the parked cars already placed, for lots the share of bays taken: at 1 a lot has none left, and at a mall's whose streets lead round inside it cars go round looking for one. Without `life.parking` every parked car stays, none comes or goes, and no lot gets a made-up lane. Three parts are optional. `mall` gives the lots of malls and big stores hours of their own; without it they keep `lot`. `mall_days` lists `{ weekdays, factor }` (0 is Sunday; each weekday once; 0.5–1.5), by which `mall` is multiplied on those days, up to 1 at most; it needs a `mall`. `attendant` puts someone at those lots who waves cars in and out, with `hours` (`from` and `to` in local hours; `to` before `from` wraps midnight) and a `source` of their own. Counts by the hour are rarely published, so write an impression as illustrative. Which lots are a mall's follows from the map, not from the pack.

Optional `life.flyways` lists at most eight roosts: `species` (`egret` or `bat`), `roost` as `[lng, lat]`, one to eight `bearings` in degrees, `distance_m` (500–30,000), `dusk` and `dawn` windows as `[from, to]` local times, and a required `source`. Write an unsourced site or hour as illustrative in `source`.

Optional `life.stalls` names streets where vendors stand in rows: 1–12 rows, each with a unique `id`, `roads` (unique `osm:way/…` ids of the streets, which the tiles must hold), one window of `hours` (`from`/`to`, 0–24, may wrap midnight), an optional `spacing_m` (3–60 m between neighbors), optional `shoppers` and a required `source`, one or a list. `shoppers` makes the street a market (SPEC §4 "The market street"): `per_100m` (1–150) is how many people there are along 100 m of it at its fullest, and `hours` a curve of `[hour, 0–1]` points through the day. A row needs `spacing_m`, `shoppers` or both; without `spacing_m` it has shoppers and no stalls of its own. `side` (`north`, `east`, `south` or `west`, only with `spacing_m`) has stalls on that side of the street alone. `shoppers.stroll` makes them people out for a walk (SPEC §4 "Promenades"): `pace_mps` (1.5–6) is how fast vehicles go through at its fullest, and `view`, a side of the world too, is where there is something to look at. Stalls stand just off both curbs, and one with a building, private ground or a crossing in its way is left out, so a row can be far shorter than its street. Say in a source's `note` what is known (a street, hours) and what is illustrative (the number and the places). No tile rebuild is needed.

Optional `life.nightlife` names streets where people sit outside in the evening (SPEC §4 "Streets at night"): each with a unique `id`, `roads` (unique `osm:way/…` ids), and `tables`, the share of the tables that is taken as `[hour, share]` pairs in rising order. Hours run from 12 to 36, so 25 is 1 AM of the same evening, and outside the first and the last there is nothing. `busy` has another curve for its `weekdays` (0 is Sunday). `heart` (`at`, `radius_m`, `elsewhere`) is where most places are, with the share of them that open farther away. `strollers` has people out for a walk (`per_100m` at the fullest) and how fast vehicles then drive (`pace_mps`). A `source` is required: say in its `note` what is known and what is illustrative. Where tables fit is worked out from the tiles, and no tile rebuild is needed.

Optional `life.waving` has people who live beside the track come out and wave at trains: `hours` as `{ from, to }`, local hours within one day, and a required `source`. Which trains run, when, and who waves are illustrative.

Optional `life.dismissal` holds a required `source`, and its presence turns on students leaving on `life.schedules.school` days. It has no other settings. All three cost nothing when absent and need no tile rebuild. Level crossings need no key: they follow mapped rail in every city.

Optional `life.crowds` has people and tricycles move in crowds through the day (SPEC §4 "Crowds"): `tide` with its `weekdays` (0 is Sunday) and the hours of the `morning` and the `evening` (`{ from, to }`, local hours), `lines` with the hours in which tricycles stand in line, and a required `source`. When Mass is over and when classes begin come from `life.schedules`. Where the streams run and the lines stand is worked out from the map: from shops, markets, schools, churches, plazas and stations. It costs nothing when absent and needs no tile rebuild.

Its optional `stands` are the places where public transport is known to wait: an `id`, the `mode` (`tricycle` or `jeepney`), `from` behind the last one `to` before the first one (`[lng, lat]`, along the street, the way that they drive off), the `side` of the street for whoever drives that way (`right` when left out), optionally the end of `life.routes` that they are `bound` for, and a `source`. The points only have to be within 14 m of the middle of the street; how far from it they stand is worked out from the map: beside the street, or at its curb where it has more than one lane that way. Without a street there, or without room, there is no line.

Its optional `terminals` are yards where jeepneys and vans wait in rows. Each has an `id`, the `hours` in which they leave, its `rows` (`craft`: `jeepney` or `van`, `from` the middle of the first one `to` that of the last, and which way they are `facing`, degrees from north), its `lines` and a `source`. A line takes them out of one `row` (its index), over the points `by` if it is not straight, to its `bay`, `facing` that way. `leaves` is the way from there: its last point lies in the street, on the side that they turn to, and the one before is the gate. A jeepney waits there with its front 3.5 m past the gate, so keep that out of the lanes. `enters` begins in the street and ends in front of the row; they turn in from the direction that its second point lies in. `queue` runs from the first in line to the last, and `walks` from the street to its end. Optional are the ends of `life.routes` that they are `bound` for, `every` so many minutes that one leaves at most, and `busy` hours with how many are `waiting` then. `drive` is a dead-end street that belongs to the terminal, as two points from its mouth on: whoever only drives by stays out of it. Places in a wall or in a street are left out. Look at the ways on the map: nothing checks that they keep off walls. Where the map has only grass under a yard, trace its ground too ("Paved yards").

Optional `life.rides` colors tricycles by area and has pedicabs (SPEC §4 "Rides by area"). `colors` gives each color a name and its `#rrggbb`; everything else goes by these names, so a color is changed in one place. `tricycles` lists the zones: the `areas` as the pipeline names the subdivisions, their `colors` with how often each is seen there next to the others, and a `source`. A subdivision is in one zone at most, and one without a zone keeps the ordinary paints. The pipeline stops at a name that is no subdivision. `pedicabs` has the city's own `label` for them, the `share` of the tricycles in the side streets there that are pedicabs instead (0 to 1), and `areas`, one for each association: a `name`, the middle of its streets `at` (`[lng, lat]`), how far they reach (`reach_m`), one or two `colors` (the roof and its trim; left out where none is known) and a `source`. Where they wait is worked out from the map, and only with `life.crowds`. It needs no tile rebuild.

Optional `life.signals.rest` has every traffic light of the city only blink yellow late at night, all together: `hours` as `{ from, to }`, local hours within one day (`from` before `to`, so a night starts at midnight), and a required `source`. Without it they change color all night. It is read by the simulation alone and needs no tile rebuild; the other keys of `life.signals` are for the pipeline (§9 "Traffic enrichment"), and the page gets only these hours and the positions under `add`, without sources. When a city's lights really rest is seldom written down, so quote in `source` what is known, and call hours that nobody gives illustrative.

Optional `life.sounds` places and times the ambient sounds that need local knowledge. `bells` has `places` (unique `osm:way/…` or `osm:relation/…` ids of churches that ring, each a `church` landmark in the pack), optional `angelus` local times (`HH:MM`, unique) and a required `source`; bells also ring at `life.schedules.worship` times, so don't repeat those. Those churches are also heard going through a Roman Catholic Mass at those times (SPEC.md §4 "Sound"), so list only churches where that fits. `roosters` has `hours` (`from`/`to`, 0–24, may wrap midnight) for when they crow most, and a required `source`; a city that has them also gets chickens drawn beside its houses (SPEC.md §4 "Chickens"). `geckos` (tokay geckos calling at night, out of town only, by the pack's `quarters` and the buildings around) and `cicadas` (the daytime chorus in trees) take the same `hours` and `source`; `cicadas` may add `months` (unique, 1–12) for its season, and without it they sing all year. `market` has `places` (unique OSM area ids, each a `market` landmark in the pack), the `hours` its vendors are heard and a `source`; `videoke` has `hours` and `source` for when neighbors sing. Any of the six may be left out. Write unsurveyed churches, hours or months as illustrative in `source`; the browser's copy drops every source. No tile rebuild.

Optional `life.folklore` enables illustrative nighttime ghosts and a seasonal manananggal. `hours.from` and `hours.to` are city-local integer minutes (0–1439), must differ, and may wrap midnight. `ghosts.sites` is a nonempty, unique selection of `cemetery`, `worship`, and `hospital`; `per_cemetery` and `undas_per_cemetery` are ascending integer `[min,max]` counts (1–16). `site_share` and `manananggal.night_chance` are probabilities (0–1). `range_m` is an ascending positive `[min,max]` range in metres, at most 200. `undas_season` must name a season in the same pack's `life.seasons`; `manananggal.window` uses the annual season-window schema. Nonempty `sources` are required and describe folklore and illustrative settings, without claims about individual sites. Field/roof sidecars come from existing mapped geometry at runtime; this block requires no new tile archive or geographic edits.

```ts
City {                           // cities/<slug>/city.json
  slug: string;                  // "naga", also the route and file prefix
  name: LocalizedText;
  country: string;               // ISO 3166-1 alpha-2, e.g. "PH"
  boundary: { name: string; admin_level: number; within?: string };  // Overpass lookup
  detail_buffer_km: number;
  // What to fill in from satellite pictures (§2 steps 01 and 04). Each `credit` is shown under Sources.
  open_buildings?: { min_confidence: number; offsets_m?: Record<string, [number, number]>; credit: string; source: string };
  building_heights?: { year: number; mistyped?: string[]; misread?: string[]; credit: string; source: string }; // 2016–2023
  seen_houses?: { credit: string; source: string }; // needs building_heights, whose picture it reads
  canopy?: { min_height_m: number; credit: string; source: string }; // 2–20 m
  // The landmarks named in the first view (the others wait for z18) and the plazas and rotondas that names keep off
  // (SPEC.md §4 "Labels"). `area` is [west, south, east, north] around the outline OpenStreetMap maps; `landmark` is whose ground it is.
  names?: { first: string[]; clear?: { landmark?: string; area: [number, number, number, number] }[] };
  // The Sentinel-2 L2A pictures (6–24 of one square of its grid, north of the equator) that woods, grass and fields are told from
  greens?: { scenes: string[]; credit: string; source: string;
    traced?: { // what somebody has traced by eye, where the pictures alone mislead ("Woods, grass and fields from satellites")
      areas: { is: 'trees' | 'grass' | 'farmland'; ring: [number, number][] }[]; // beside each other, never overlapping
      walls: { line: [number, number][]; wide_m: number }[]; // lines of trees between fields, 4–40 m wide
      source: string } };
  // What some buildings' walls look like on the tilted map (SPEC.md §3 "Tilt"), at most 1024. Colors are #rrggbb;
  // `base` is the wall of the ground floor and `glass` the panes; `faces` which ways its fronts face, degrees from north (its other walls are bare);
  // `shops` are along each front from the left as one stands before it, their boards with `color` and letters in `ink`;
  // a `sign` is up to 15 capitals, digits, spaces and & - ' . ; leave it out where nobody saw it; `source` says who describes it or shows it. What is left out goes by class and height.
  // `height` is how high the whole building is, m, where the tiles have it too low for its `storeys`: it is put in as a tile is read (raster/heights.ts), so it needs no new tiles.
  // `building` is what the map draws there: a mapped building, or a landmark of the pack (`landmark/<slug>`) that stands in its place. `old` marks one
  // that looked so before today's map: in those years it keeps its walls, without its shops, and all others have made-up ones.
  facades?: { building: string; name: string; color?: string; trim?: string; base?: string; glass?: string; material?: 'plaster' | 'stone' | 'brick' | 'wood';
    style?: 'house' | 'block' | 'balcony' | 'ribbon' | 'curtain' | 'blank' | 'school' | 'hospital' | 'church' | 'arcade' | 'hall';
    storeys?: number; height?: number; old?: true; ground?: 'shops' | 'arcade' | 'glass' | 'gates' | 'windows' | 'wall'; faces?: number[]; sign?: string;
    shops?: { sign?: string; color?: string; ink?: string; front?: 'open' | 'glass' | 'shut' }[]; source: Source }[];
  // Big LED screens (SPEC.md §4), at most 12. `at` is the middle of the foot, off the street and clear of houses; `facing` is where
  // it shines, degrees clockwise from north; `high` its middle, m (default 9, as `width`); `tall` how tall it is, m (default 5);
  // `foot` how high up it stands, m, if on a roof; `hours` from when to when it is on.
  // `source` says who saw it there, or starts with "Illustrative:".
  screens?: { id: string; at: [number, number]; facing: number; width?: number; tall?: number; high?: number; foot?: number; hours?: [string, string]; source: string }[];
  // Billboards beside streets and on roofs (SPEC.md §3 "Tilt"), at most 32. `at` as for a screen; `facing` is where its
  // front looks; `width` in m (default 15); `low` and `top` its lower and upper edge, m up (default 6 and 17); `foot` where its
  // posts begin, m up, if on a roof; `single`: no ad on its back; `empty`: a bare frame. Two at one place stand over each other. `lamps`: where its lamps
  // are, by how far along it (0 its left end, for whoever stands before it, to 1), at most four on the upper (`top`) and four on the lower
  // edge (`foot`), and how far before it they hang (`reach`, m, default 2); `{}` for none, left out for three at its foot. Those that face within 15 degrees of north or south read best.
  billboards?: { id: string; at: [number, number]; facing: number; width?: number; low?: number; top?: number; foot?: number;
    single?: boolean; empty?: boolean; lamps?: { top?: number[]; foot?: number[]; reach?: number }; source: string }[];
  region: { name: string; osm_relation?: string } | { bbox: [number, number, number, number]; include_boundary?: true };
  subdivision: { admin_level: number; label: LocalizedText };        // e.g. 10, "barangay"
  languages: string[];           // extra content languages besides "en", e.g. ["fil", "bcl"]
  tour_groups?: { id: string; label: LocalizedText }[]; // nonempty, unique slug ids, menu order
  smoke_landmark: string;        // name the e2e test searches for
  demo?: { landmark: string; season: string; tour: string };  // what the README clip shows: a landmark (its osm_id), a season and a tour (their ids)
  focus?: { osm_id: string; zoom: number };  // where the city opens, e.g. its main plaza
  // The life layer's vehicle mix: per road class, relative weights of car, motorcycle,
  // tricycle, jeepney, bus, and truck. A road class left out uses the default mix.
  // `river`: boats (rowboat, motorboat, banca); `parked`: vehicles in lots and along curbs.
  traffic?: { road_major?: Weights; road_mid?: Weights; road_minor?: Weights; river?: BoatWeights; canal?: BoatWeights; parked?: Weights };
  // The wind by season (SPEC.md §4 "Wind"): each season's months (1–12, each in at most one
  // season), where the wind blows from (compass degrees) and how hard; `default` for the other
  // months; `source` for where the seasons come from. Without it: a breeze from the east.
  climate?: {
    // `manner`: 'steady' (one side, long swells) or 'squally' (lulls and bursts, all about its side); without
    // it the wind only veers and breathes a little. `cool`: people out in it early, late or in rain are cold.
    // The menu says `name` without what stands in brackets.
    wind: { name?: string; months: number[]; from: number; strength: WindStrength; manner?: 'steady' | 'squally'; cool?: boolean }[];
    default: { from: number; strength: WindStrength };
    source: string;
    crops?: { rice?: {
      source: string; notes?: string;
      calendar: { from: string; stage: 'fallow' | 'flooded' | 'transplanted' | 'growing' | 'ripe' | 'harvested' }[];
      // The harvest scene (SPEC.md §4 "Palay drying", "Rice plots"). Hours are [start, end) on the shown clock, 0–24.
      // Without `burningHours` the city shows no smoke, so burning can be switched off here.
      harvest?: {
        dryingHours: [number, number];
        burningHours?: [number, number];
        // When lines of fire creep over the straw after dark (SPEC.md §4 "Straw fires at night"); it may not run past 24.
        nightBurning?: [number, number];
        tractors: boolean;
        ducks: boolean;
        source: string;
      };
      // How far farms keep to dates of their own (SPEC.md §4 "Rice plots"): up to `days` round the
      // calendar, and the share `offSeason` of them at any time of the year. Without it all are alike.
      stagger?: { days: number; offSeason: number; source: string };
    };
    lay?: true; // the plots lie along roads and creeks (step 14-lay); without it, along the map
    // Farms on the slopes with small mixed plots (SPEC.md §4 "Upland farms"): the share of the farms in
    // each area, and how often each plant is on a plot, as weights.
    upland?: {
      areas: { share: number; bounds?: [west, south, east, north] }[];
      plants: Partial<Record<'cassava' | 'camote' | 'abaca' | 'coconut', number>>;
      source: string; notes?: string;
    };
    // The five below are optional, and each needs `rice` too (SPEC.md §4 "Vegetable beds" and on).
    gardens?: { share: number; source: string; notes?: string }; // of the farms right beside water; needs `lay`
    pastures?: { areas: { share: number; bounds?: [west, south, east, north] }[]; source: string; notes?: string };
    hedges?: { share: number; tree: string; source: string; notes?: string }; // of the edges between blocks along the line they lie by; `tree` is a name in `trees.kinds`
    strips?: { // where the farms are long, narrow strips (SPEC.md §4 "Long strips"); needs `lay`
      areas: { // rectangles on the ground, 1 to 4; they end up as whole farms of 205 by 51 m
        middle: [lng, lat];
        bearing: number; // which way the strips run, degrees from north through east, 0 to 180
        size: [number, number]; // along the strips and across them, m
      }[];
      plants: Partial<Record<'corn' | 'sugarcane' | 'cassava' | 'camote' | 'grass', number>>; // weights by strip; corn and cane need their calendar in `others`
      stagger?: { days: number; offSeason: number; source: string }; // instead of the crops' own
      source: string; notes?: string;
    };
    whirls?: { source: string; notes?: string }; // dust whirls on dry, still afternoons
    others?: { // what some farms grow instead of rice: the share of them in the first area they are in
      plant: 'corn' | 'sugarcane';
      areas: { share: number; bounds?: [west, south, east, north] }[]; // no bounds: anywhere
      calendar: { from: string; stage: 'bare' | 'sprouting' | 'growing' | 'ripe' | 'cut' }[];
      stagger?: { days: number; offSeason: number; source: string };
      source: string; notes?: string;
    }[] }; // canonical real MM-DD, unique starts, at least two; February 29 skipped outside leap years
    // Dawn mist and the fields' fog (SPEC.md §4 "Dawn mist"): twelve densities in 0–1, January first.
    mist?: { months: number[]; source: string };
    // Showers on a live wind (SPEC.md §4 "Showers"): days with rain in each month as the source
    // counts them, January first. Without it, it rains only in a storm.
    // `kinds` splits a month's showers by kind of rain, as weights, January first; without it one split all year.
    showers?: {
      rainyDays: number[];
      source: string;
      kinds?: { shares: Record<'drizzle' | 'steady' | 'downpour' | 'sunshower', number[]>; source: string };
    };
    // Hard rain runs down the streets (SPEC.md §4 "Rainwater"; step 10-runoff). Without it, no file.
    runoff?: { source: string };
    // Low ground whose streets fill first after long rain (SPEC.md §4 "Storms"): up to 24 circles,
    // [lng, lat] and m. Without it, water stands wherever chance has put a hollow.
    floods?: { lowlands: { name: string; at: [number, number]; radius: number }[]; source: string; notes?: string };
    // The mountain that clouds gather on (packages/shared/src/mountain.ts); step 09 makes the relief it needs.
    mountain?: {
      name: LocalizedText; altNames?: string[]; // what search finds it by
      view: { lat: number; lng: number; zoom: number }; // where the map goes to show it
      foot: number; // from this height on, m, people live on its slopes and talk of its clouds
      clouds: {
        hours: [hour: number, share: number, base: number][]; // share of the slopes in cloud, 0–1, and how low they come, m
        months: number[]; // twelve factors on the share, 0–1
        cap: number[]; // twelve shares that stay on the top all day, 0–1
      };
      // The wind drives them over its ridge, and they run down the other side (SPEC.md §4 "Clouds that pour over the ridge").
      pours?: {
        over: number; // from which height on a ridge has any, m
        hours: [hour: number, share: number][]; // how much of it through the day, 0–1
        months: number[]; // twelve factors on that, 0–1
        source: string; notes?: string;
      };
      // It rains there, and a river in the city rises from it (SPEC.md §4 "Rain on the mountain"). It
      // needs `rivers` below, which has the tiles' banks laid.
      rain?: {
        river: { name: LocalizedText; view: { lat: number; lng: number; zoom: number } }; // where to watch it
        meets?: { name: LocalizedText; view: { lat: number; lng: number; zoom: number } }; // the clearer river it runs into, and where
        source: string; notes?: string;
      };
      // Its waterfalls (SPEC.md §4 "Waterfalls"), each beside a drawing of its own rocks and pool.
      falls?: {
        name: LocalizedText;
        lip: LngLat; pool: LngLat; out: LngLat; // where the water leaves the rock, the pool's middle, its outlet
        half: [number, number]; // half the pool's size, east to west and north to south, m
        view: { lat: number; lng: number; zoom: number };
        source: string; notes?: string;
      }[];
      source: string; notes?: string;
    };
    // Which looks (SPEC.md §4 "Finer surfaces") trees of unknown kind take: weights, any scale, at least
    // one above 0. Illustrative unless a survey backs it, and `source` says which.
    trees?: {
      mix: Partial<Record<Look, number>>; // Look: 'dome' | 'spreading' | 'layered' | 'flowering' | 'palm' | 'needle'
      kinds?: TreeSpecies[]; // the trees behind the looks and their year (below); at most 12 with those of the next two
      banks?: BankTrees;     // what grows along the rivers
      old?: OldTrees;        // a few that have grown huge
      shower?: LeafShowers;  // when old leaves come down in clouds
      source: string;
    };
    // The year (below): the share of the grass that is straw, 0–1, and how high the rivers stand, −1 to 1.
    grass?: { dry: Monthly; source: string };
    overgrowth?: { months: Monthly; source: string };  // how far empty lots, moss and vines have grown, 0–1
    // Its `tide`, for a city that the sea reaches by river: hours from the moon's highest or lowest
    // to high water; how many meters from `at` it gets in full, and where it ends; and the river that
    // the menu names and flies to.
    rivers?: {
      level: Monthly;
      tide?: {
        lag: number;
        reach: { at: LngLat; full: number; none: number };
        river: { name: LocalizedText; view: MapView };
        source: string;
        notes?: string;
      };
      // What grows in them, 0–1 for each month: hyacinths in flower, how high they pile up at the
      // bridges, and weeds under the water. Without it a few hyacinths drift by, and that is all.
      plants?: { bloom: Monthly; jams: Monthly; weeds: Monthly; source: string; notes?: string };
      source: string;
    };
  };
  // The city's IANA time zone, e.g. "Asia/Manila": the life layer's clock, fixed times of day,
  // and seasons follow it. Without it: the sun's time at the city's longitude.
  timezone?: string;
  // Street enrichment. An explicit sidewalk policy requires its decision/survey source.
  streets?: {
    utilities?: { derive: boolean; source: string }; // omission disables utilities
    sidewalks?: { derive?: boolean; source: string }; // derive defaults to true
    directions?: { osm_id: string; oneway: -1 | 0 | 1; source: string }[];
    unpaved?: { ways: string[]; source: string }; // osm:way ids of dirt roads and farm tracks
    concrete?: { ways: string[]; source: string }; // osm:way ids of streets of concrete
    promenades?: { id: string; roads: string[]; lanterns_m: number; source: Source | Source[] }[]; // rows of lanterns
    exclusions?: { osm_id: string; source: string }[]; // sourced display corrections
  };
  // The daily rhythm (SPEC.md §4 "Time of day"): per kind (vehicle, person, boat, train), how
  // much is out over the local day, as [hour 0–24, share 0–1] points, hours ascending, read
  // straight between points and across midnight. A kind left out uses DEFAULT_RHYTHM.
  // `centre` and `home` are factors (0–1) on the people out in a commercial centre and on
  // residential streets; left out, a factor is 1. `rhythm_days` replaces curves on some weekdays
  // (0 = Sunday): no weekday twice, and each curve must meet the everyday one at midnight.
  life?: {
    emergency?: EmergencyConfig; // optional illustrative vehicles and OSM station exclusions
    folklore?: FolkloreConfig; // optional sourced ghosts and seasonal manananggal
    // Annual illustrative decorations; source calendars and placement estimates.
    seasons?: Season[];
    // Source each mode override or missing site. Give exactly one of osm_id or position.
    sites?: {
      id: string; kind: 'stop' | 'terminal' | 'shelter';
      osm_id?: string; position?: [lng, lat];
      modes?: ('bus' | 'jeepney' | 'tricycle')[]; // required for stops and terminals
      covered?: boolean; source: string;
    }[];
    rhythm?: { vehicle?: [number, number][]; person?: ...; boat?: ...; train?: ...; centre?: ...; home?: ... };
    rhythm_days?: { weekdays: number[]; rhythm: /* same shape as rhythm */ }[];
    // When places fill up (SPEC.md §4 "Places"). Weekdays 0 = Sunday; times local HH:MM.
    // Without `worship`, churches only have a few visitors; without `school`, weekdays 07:00–16:00.
    schedules?: {
      worship?: { weekdays: number[]; times: string[] }[];
      school?: { weekdays: number[]; in: string; out: string };
      shops?: { open: string; close: string };
      // A bakery's typical hours, spread per bakery like a shop's. Without it, a bakery is a shop.
      bakery?: { open: string; close: string };
    };
    // Share of a building's cells lit as windows through the night, per kind of building. Without
    // it, every building keeps 0.12. Curves are [hour, share]; `building` with a daytime `kind`, and
    // schools, are `daytime`. The walls drawn from close up show four times the share. A room keeps
    // its place in the order they go dark in, so a falling curve puts them out one by one.
    // Renderer-only, no tile rebuild.
    windows?: {
      home: [number, number][]; daytime: [number, number][]; market: [number, number][];
      worship: [number, number][]; hospital: [number, number][]; station: [number, number][];
      source: string;
    };
    // An evening at home, which lights the houses one by one (SPEC.md §4 "Evening at home"). Without
    // it they go by `windows.home`. Shares of all homes by the hour from 12 to 36 (25 is 01:00): by
    // when so many are home, in bed, and up again; none of these may fall. `dinner` is when the first
    // and the last sit down to it, `tv` the share of the lit homes whose television is on.
    // Renderer-only, no tile rebuild.
    evening?: {
      home: [number, number][]; bed: [number, number][]; rise: [number, number][];
      dinner: [number, number]; tv: [number, number][];
      source: string;
    };
    parking?: {
      lot: [number, number][]; centre: [number, number][]; home: [number, number][];
      mall?: [number, number][];                             // malls and big stores; else as lot
      mall_days?: { weekdays: number[]; factor: number }[];  // times mall, 0 = Sunday
      attendant?: { hours: { from: number; to: number }; source: string };
      source: string;
    };
    flyways?: { species: "egret" | "bat"; roost: [number, number]; bearings: number[]; distance_m: number; dusk: [string, string]; dawn: [string, string]; source: string }[];
    accidents?: { every: [number, number]; source: Source[] }; // minutes from one to the next
    waving?: { hours: { from: number; to: number }; source: string };
    dismissal?: { source: string };
    crowds?: { tide: { weekdays: number[]; morning: Hours; evening: Hours }; lines: Hours; source: string }; // Hours: { from, to }
    rides?: { colors: Record<string, string>;                         // name → "#rrggbb"
      tricycles?: { areas: string[]; colors: Record<string, number>; source: string }[]; // weights > 0
      pedicabs?: { label: string; share: number; source: string;
        areas: { name: string; at: [number, number]; reach_m: number; colors?: string[]; source: string }[] } };
    sounds?: {
      bells?: { places: string[]; angelus?: string[]; source: string };
      roosters?: { hours: { from: number; to: number }; source: string };
      geckos?: { hours: { from: number; to: number }; source: string };
      cicadas?: { hours: { from: number; to: number }; months?: number[]; source: string };
      market?: { places: string[]; hours: { from: number; to: number }; source: string };
      videoke?: { hours: { from: number; to: number }; source: string };
    };
    source: string;
  };
}

WindStrength = "calm" | "breeze" | "gusty" | "storm";

Monthly = number[];              // twelve values, January first, each for the middle of its month
TreeSpecies {                    // climate.trees.kinds
  name: string;                  // the common name, e.g. "Narra"; the menu's hints use it
  look: Look;                    // which of the six looks its trees have
  share: number;                 // its share of the trees that take that look, in (0, 1]
  flowers?: { color: "#rrggbb"; months: Monthly; carpet: number; fluff?: true };  // carpet 0–1; fluff: open pods
  leaves?: Monthly;              // absent: evergreen
  young?: "#rrggbb";             // the color of its new leaves, only with `leaves`; absent: bright green
  turning?: { color: "#rrggbb"; months: Monthly };
  source: string;
}
BankTrees = {                    // climate.trees.banks: what the map plants along its rivers by itself
  name: string; look: "bamboo";
  share: number;                 // how much of the banks has them, in (0, 1]
  leaves?; young?; turning?;     // as for the kinds
  source: string;                // for the plant and its place by a river; where each stands is illustrative
};
OldTrees = {                     // climate.trees.old: a few of the mapped trees, grown huge
  share: number;                 // how many of the places with room for one have one, in (0, 1]
  kinds: { name: string; look: "grand" | "dense" | "lofty"; share: number;   // each look once; shares add up to at most 1
           flowers?; leaves?; young?; turning?; source: string }[];
  roosts?: { source: string };   // birds come home to them at dusk
};
LeafShowers = { months: Monthly; source: string };  // climate.trees.shower: how often old leaves come down in clouds
WoodsFloor = { leaves: Monthly; source: string };   // climate.trees.floor: how much of it is under dry leaves, 0–1
CreekTrees = { share: number; source: string };     // climate.trees.creeks: how much of the creeks' banks has trees, in (0, 1]
PlaceMix = {                     // climate.trees.places: { highway?, estate?, yard? }, what grows in a part of the city
  of: { [name: string]: number };  // the name of a kind, or a look of the mix: its share of the trees there; at most 1 in all
  planted?: number;              // how many of the sites with room get a tree that no map has, 0–1
  source: string;
};

LocalizedText = { en: string } & { [lang: string]: string };  // keys limited to "en" + city.languages
Weights = { car?: number; motorcycle?: number; tricycle?: number; jeepney?: number; bus?: number; truck?: number; bicycle?: number };  // ≥ 0, at least one > 0
BoatWeights = { rowboat?: number; motorboat?: number; banca?: number };  // ≥ 0, at least one > 0

Landmark {
  id: string;                    // "landmark/<slug-of-name>", unique within the city
  osm_id?: string;               // "osm:way/123456" — join key
  geometry?: GeoJSON;            // only if not in OSM (e.g. demolished)
  name: LocalizedText;
  type: 'church' | 'school' | 'plaza' | 'market' | 'government' | 'bridge' | 'station' | 'monument' | 'other';
  start_year?: number;
  end_year?: number;
  certainty: 'exact' | 'circa' | 'unknown';
  facts?: LandmarkFact[];        // 3–5 sourced facts; presence enables pointer hover/click
  story?: LocalizedText;         // markdown
  photos?: { src: string; year?: number; caption?: string; credit: string; license: string }[];
  sources: { title: string; url?: string; note?: string }[];   // required, min 1
}

LandmarkFact {
  text: LocalizedText;            // English ≤240 characters; declared city languages only
  year?: number;                 // integer Year when dated
  certainty?: 'exact' | 'circa'; // only with year; unknown is invalid for facts
  source: number;                // nonnegative integer index into Landmark.sources
}

```

**Clouds and gray days** (`climate.clouds`; SPEC.md §4 "Clouds" and "Gray days"). Optional, with a `source`. `looks` has the clouds of each month, January first: `puffs` (small, apart), `heaps` (large and slow) or `rows` (in long bands along the month's wind). `gray` is the share of each month's days, 0–1, on which the sky stays closed and dry.

**The year** (`climate.trees`, `climate.grass`, `climate.overgrowth`, `climate.rivers`, `climate.termites`, `climate.swallows`; SPEC.md §4 "The year"). Each is optional and stands alone, and each needs a `source`. A `Monthly` value belongs to the middle of its month; a day between two middles lies between their values, December into January (`monthlyAt` in `packages/shared/src/climate.ts`).

| Field | Unit | What it means |
|---|---|---|
| `grass.dry` | 0–1 | The share of the city's grass that has dried to straw. 0.4 is some of the patches brown and the others green, not all of them half brown |
| `overgrowth.months` | 0–1 | How far what nobody looks after has grown over: the weeds on empty lots, moss on shaded road edges, and vines on fences and empty houses. Without it a city has none of these |
| `rivers.level` | −1 to 1 | How high the rivers stand. 0 is the banks as mapped, −1 their lowest, with the beds bare along the banks, 1 full. It is no gauge reading and has no meters |
| `termites.months` | 0–1 | The share of the month's evenings on which winged termites fly to the streetlights. It is the month's own value, with nothing in between |
| `trees.floor.leaves` | 0–1 | The share of the floor of the woods that lies under dry leaves; green plants grow on the rest |
| `trees.places` | shares | `highway` is the verge of a trunk, primary or secondary road, `estate` a subdivision and `yard` the rest of the town, by the quarters file; without one, and in the center and the country, trees keep the city's mix. What the shares leave over does too |
| `swallows.months` | 0–1 | How many swallows sleep on the wires in the middle of town in that month. It needs the city's quarters; without it, or at 0, they come down in the fields |
| `kinds[].look` | one of the six looks | Which trees of the map it may be. A kind that looks `palm` or `needle` takes no `flowers`, `leaves` or `turning`, because those are drawn the same all year |
| `kinds[].share` | 0–1 | How many of the trees with that `look` are of this kind. The shares of one look add up to at most 1, and what they leave over stays green all year |
| `kinds[].flowers.months` | 0–1 | The share of its trees that are in flower |
| `kinds[].flowers.carpet` | 0–1 | How thickly its petals lie on the ground under a tree in full flower |
| `kinds[].leaves` | 0–1 | The share of its leaves that are on its trees. Leave it out for an evergreen. Where it rises, the leaves that come are new ones and drawn bright: nothing else says when |
| `kinds[].turning.months` | 0–1 | The share of its leaves that have changed color before they fall |
| `kinds[].flowers.fluff` | true | They are open pods, not flowers: white tufts on bare boughs that the wind carries off |
| `shower.months` | 0–1 | How often the season's wind takes the old leaves off in clouds; 1 is about every 45 seconds in a view with trees |

- **A pack names at most twelve kinds** (`MOST_TREE_SPECIES`: the trees' shader has room for these), counting the banks' and the old ones. They divide the looks of `trees.mix`, which stays the mix of shapes. The validator refuses shares above 1 for one look, a list that is not twelve long, values out of range, and a year for palms and conifers. Colors are `#rrggbb`.
- **What needs a source:** when a kind flowers, sheds and turns, that the city or its country has it, and when the rains and the rivers are low and high. Prefer local sources, and say in `source` when one is from elsewhere.
- **What may be illustrative**, if the `source` says so: which tree on the map is of which kind (OpenStreetMap seldom records species), the shares, and the twelve numbers themselves where a source has only words ("from April to June"). Where a survey contradicts the shares, the `source` says that too.
- **Names** are common nouns with a capital, such as "Fire tree". The menu's hints make "Fire trees and narra" of them: anything in brackets at the end is left out, "tree" becomes "trees", and all but the first start with a small letter.
- **Words for the numbers** (`monthHint`, beside `monthlyAt`): a kind is "in flower" from 0.3 (the three fullest are named), "changing color" from 0.4 and "mostly bare" with 0.4 of its leaves or fewer; it has "new leaves" when at least 0.25 more of them are on than two months before, unless it is in flower; grass is "dry in patches" from 0.25 and "dry" from 0.7; rivers are "low" from −0.3 down and "full" from 0.5 up. The season's wind comes last, if it has a name. Check a new pack's twelve hints for sense.
- The sources stay in the pack: the page carries the climate without them (`runtimeClimate`), since they are most of its size.

**Rainwater** (`climate.runoff`; SPEC.md §4 "Rainwater"). A `source` is all it takes: step 10 works the streams out from the heights and the map. The `source` goes into `<city>.runoff.json` with the DEM's credit after it, and has to say:

- **What is measured:** the lie of the land, and how far it can be trusted in this city. Where the land falls less than a few meters in a kilometer, the heights show which way a neighborhood leans, not a block. Compare them with a second satellite's before claiming more.
- **What is counted:** the ground that drains to each street.
- **What is left out:** the city's drains, pumps and flood walls, unless a map of them was used. The streams show where water runs, not how deep it gets, so nothing may call them a flood map.
- **What is illustrative:** how deep, wide and fast the water is drawn.

Every fact source index must be less than the landmark’s sources length. Invalid references identify the fact index and `facts[index].source`. Facts may be undated without certainty, or dated with certainty omitted, exact or circa. These constraints are separate from landmark-level certainty, which still permits unknown. Fact dates do not establish a construction date for the current mapped footprint.

```ts
NameHistory {
  osm_id: string;
  names: { name: string; from?: number; to?: number; certainty: 'exact' | 'circa' }[];
  sources: Source[];
}

Event {
  id: string;
  year: number;
  date?: string;                 // ISO if known
  lat: number; lng: number;
  title: LocalizedText;
  story: LocalizedText;
  sources: Source[];
}

Procession {                     // cities/<slug>/processions/*.json
  id: string;                    // "procession/<slug>"
  title: LocalizedText;
  story: LocalizedText;          // may hold "TODO(verify)" while draft
  status: 'draft' | 'verified';  // verified: no "TODO(verify)", and sources
  season?: string;               // city life season ID; requires label.en
  label?: LocalizedText;         // short menu title
  kind: 'fluvial' | 'procession' | 'parade' | 'mass';
  // fluvial only: exactly one of from / upstream_m
  route?: { to: string; from?: string; upstream_m?: number; before_m?: number; beyond_m?: number }
        | { from: string; to: string; via?: string[]; through?: string[] }; // street kinds: OSM way pins, ordered stops
  site?: string; grounds?: string[]; radius_m?: number; // mass only, no route
  gathering_anchor?: [number, number]; // mass: authored exterior point; snap to connected safe ground within 2 m
  schedule: {                    // offset_days after the nth weekday (0 = Sunday) of month
    month: number; weekday: number; nth: number; offset_days: number;
    start: string;               // "HH:MM", local
    duration_min: number;
    timezone: string;            // IANA, e.g. "Asia/Manila"
  } | { follows: string; duration_min: number };
  formation?: { columns?: number; ranks?: number; escorts?: number } // fluvial
            | { bearers?: number; ranks?: number; marshals?: number } // procession
            | { contingents?: number; ranks?: number; band?: number;
                color_guard?: number; vehicles?: ('car' | 'truck' | 'motorcycle')[] }; // parade
  sources?: Source[];
}

Tour {                           // cities/<slug>/tours/*.json
  id: string;                    // "tour/<slug>"
  title: LocalizedText;
  description?: LocalizedText;
  group?: string;                // required declared group when city.tour_groups exists; omitted otherwise
  status: 'draft' | 'verified';  // verified: no "TODO(verify)", and sources on every step
  steps: {
    camera: { lat: number; lng: number; zoom: number };  // flat and north-up; no other keys
    duration_ms: number;         // how long the step holds after the camera arrives
    fly_ms?: number;             // flight duration (≤ 15 s); default: the 0.8–3 s fly-to rule
    narration: LocalizedText;
    year?: number;
    select?: string;             // feature id, "osm:<type>/<id>"
    highlight?: string[];        // feature ids, at most 64
    audio?: string;
    sources?: Source[];
  }[];
}
```

LandmarkPlan {                   // cities/<slug>/plans/*.json — drawn on the map, from above
  id: string;                    // "plan/<slug>"
  osm_id: string;                // the landmark or monument
  title: string;
  front?: 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';   // area features
  parts: {
    kind: 'dome' | 'cupola' | 'belfry' | 'tower' | 'tier' | 'pedestal';
    shape: 'circle' | 'hexagon' | 'square';
    size_m: number; height_m: number;
    at?: { along: number; across: number };  // areas: -1 back … +1 front; -1 left … +1 right seen from the front
    offset_m?: [number, number];              // points: meters east, north
  }[];
  status: 'draft' | 'verified';
  sources: Source[];
}

Landcover {                      // cities/<slug>/landcover/*.json — trees and ground cover OSM doesn't map yet
  id: string;                    // "landcover/<slug>"
  title: string;
  trees?: { at: [lng, lat]; kind?: TreeKind; crown_m?: number; height_m?: number }[];
  tree_overrides?: { osm_id: string; kind?: TreeKind; crown_m?: number; height_m?: number }[]; // appearance only; mapped tree point required
  rows?: { line: [lng, lat][]; kind?: TreeKind; crown_m?: number; height_m?: number }[];
  areas?: { ring: [lng, lat][]; cover: 'grass' | 'parking' | 'woods' | 'shrubs' | 'planting' | 'farmland'; kind?: TreeKind; raised?: boolean }[];  // closed ring; kind: woods only
  status: 'draft' | 'verified';  // draft until checked on the ground or against newer imagery
  credit: string;                // shown with the map attribution, e.g. the traced imagery
  sources: Source[];
}
TreeKind = 'broadleaved' | 'palm' | 'needleleaved';   // unset: the generic tree

Cemetery {                      // cities/<slug>/cemeteries/*.json — sourced burial layouts
  id: string;                    // "cemetery/<slug>"
  osm_id: string; title: string; // existing mapped cemetery area; explicit cemetery label
  rows: {
    id: string;                  // stable unique key
    line: [[lng, lat], [lng, lat]]; // distinct first/last marker centres; singleton uses midpoint
    count: number;               // 1–200 representative markers, not an inventory
    kind: 'flush' | 'slab' | 'vault';
    width_m: number; length_m: number; height_m: number;
  }[];                           // 1–500 rows, at most 15,000 markers per pack
  status: 'draft' | 'verified';
  credit: string; sources: Source[];
}
// Width runs along the row; length is perpendicular. Flush height must be zero;
// slabs/vaults must be raised. Small heights retain the renderer's existing metre quantization.

SiteDetail {                     // cities/<slug>/details/*.json — sourced outdoor detail
  id: string;                    // "detail/<slug>"
  osm_id: string; title: string; surface: 'paving' | 'keep';
  grounds?: [lng, lat][];         // simple closed ring containing the complete area, point or line parent
  extent?: [lng, lat][];          // alternatively, confine detail wholly inside an area parent
  selection_osm_id?: string;      // optional canonical curated landmark for these grounds
  structures?: {
    id: string; ring: [lng, lat][]; height_m: number;
    holes?: [lng, lat][][];       // simple non-overlapping open interiors inside the outer ring
    material: 'wood' | 'stone' | 'roof' | 'paving' | 'pitch' | 'water'; overhead: boolean;
    roof_shape?: 'flat' | 'gabled' | 'hipped' | 'pyramidal';
    roof_osm_id?: string;         // both roof fields required for an explicit overhead roof wing
    ground_override?: boolean; // paving only; omitted/false retains ordinary terrace priority
  }[]; // default []; simple closed footprints wholly inside the parent area
  roof_overrides?: { osm_id: string; shape: 'flat' | 'gabled' | 'hipped' | 'pyramidal' }[]; // standing mapped buildings inside the site
  building_overrides?: { osm_id: string; height_m: number }[]; // sourced height, same standing footprint/id
  parked_vehicles?: { id: string; at: [lng, lat]; bearing: number; kind: 'car' | 'bus' }[]; // at most 200 fixed illustrative vehicles
  flagpoles?: { osm_id: string; at: [lng, lat]; flag?: 'PH' }[]; // existing mapped flagpoles; defaults to []
  walks: { id: string; line: [lng, lat][]; width_m: number }[];
  seating: {
    id: string; line: [lng, lat][]; width_m: number; height_m: number;
    facing: 'left' | 'right';
    bench_spans?: { id: string; start: number; end: number; width_m: number }[];
  }[];
  lamps: { id: string; at: [lng, lat]; bearing: number; reach_m: number; heads: number; style?: 'streetlight' | 'lantern' }[]; // default: streetlight
  status: 'draft' | 'verified'; credit: string; sources: Source[];
}
// CuratedArea also accepts raised?: boolean for planting beds ground agents cannot enter.

`extent` and `grounds` are mutually exclusive. An extent preserves the complete source parent and canonical selection while limiting additions to a contained part of it. Explicit extents and grounds must not overlap other detail sites. Fixed `parked_vehicles` emit neutral plan-view body, glazing, roof and wheel silhouettes through existing geometry classes, visible with Life off. They create blocked footprints, not simulated traffic or new building/activity identities. Whole parts must clear site edges, mapped roofs/water/carriageways/paths and authored roofs; inventories cannot overlap. Dimensions are illustrative (4.4 × 1.8 m cars; 10 × 2.5 m buses), and the pack's draft status and credit apply. Vehicle/extent changes invalidate the detail layout fingerprint; omitted/empty parking retains legacy fingerprints.

`selection_osm_id` resolves kept grounds and paving terraces to an existing curated landmark. It must overlap the site or have a facade within 5 m of its boundary (OSM grounds can stop at an approximate building frontage); remote targets and alias chains are rejected. Structures on kept or explicitly outlined grounds also select that site's canonical landmark, including a canopy above an OSM lawn. A bounded `detail_selection` descriptor carries canonical id, class, name and landmark metadata through tiles, so selection works before the target's own tile loads. It creates no geometry or additional picking ink. Malformed or mismatched descriptors are ignored by the worker.

Structure parts receive stable `detail:<slug>/structure-<id>` identities. Timber uses
`building_woodwork` (from z18); stone and roof contours use `building_part`. Parts are flat
plan-view polygons with height shading and outlines, beneath taller crowns. Elevated beams
and roof contours carry `detail_overhead: true`: their visible coverage hides ground figures,
but they create no ground obstacles. Supports and platforms are blocked footprints. Walking
routes and bench anchors must clear these ground parts; an overhead part may span a route.
The merge rejects structures crossing the plaza edge, a concavity, or a hole, even if all
their vertices lie inside. Existing detail records need no changes.

Structures may have open interiors: the merge rejects holes outside the outer footprint,
overlapping holes and empty surfaces. Tile triangulation retains the holes, so a running
track leaves its lawn infield open without seams between radial pieces. `material: 'water'`
adds a sourced water footprint using the existing water renderer and canonical
site selection. Water anchored to a mapped water feature retains its natural `kind` (or `natural=water` when absent); other sites retain the existing `leisure=swimming_pool` default. Water parts block pedestrian routes and reject standing-roof and mapped-water
overlap. Author surrounding decks with an open water interior. No new renderer
class or timeline date is introduced. `material: 'pitch'`
emits a walkable sports pitch with canonical site selection and rejects overhead placement
or intersections with standing buildings. Thin paving strips can represent painted court
markings without introducing blocked stonework.

An explicit roof wing requires `material: 'roof'`, `overhead: true`, `roof_shape` and
`roof_osm_id`. Its entire shape must fit above the standing mapped building at a greater
height; it uses ordinary building roof shading and the source site's canonical selection.
Roof pieces create no additional school/market activity anchors.
Optional `roof_overrides` replace a building's generic inferred shape, commonly flattening
the base under separately traced roof wings, while preserving its footprint and height.
Optional `building_overrides` correct sourced heights (positive and at most 255 metres)
without changing mapped footprints or identities. Targets must be standing buildings fully
inside the site; duplicate, missing and exterior targets fail the build. Omitted/empty
overrides preserve older layout fingerprints; height changes invalidate them. Storey-based
estimates must document floor height and uncertain wing assignment in the pack's sources.
Missing, non-building, exterior and duplicate targets fail. These visual estimates do not
establish construction history or cadastral ownership.

An existing OSM `LineString`, such as a bridge centreline, can anchor a detail pack only
with explicit `grounds`. The outline must contain every complete segment, including
intermediate vertices and segments crossing concave boundaries; endpoint containment
alone is insufficient. The original road geometry, width, class and identity remain.
Use `surface: 'keep'` for riverbank structures so the coverage envelope adds no ground
fill across water or bridge traffic.

Landcover `tree_overrides` refine a mapped tree's crown, height or kind before curated-tree
deduplication. They never move the trunk or create another feature. At least one attribute
is required; missing, non-tree and duplicate targets fail. A crown can overhang a nearby
road or roof; that does not relocate the mapped trunk or establish an exact species.

`material: 'paving'` supplies a walkable raised surface or stair tread, requires
`overhead: false`, and creates no ground obstacle. It emits the `paving` class with
`variant: 'terrace'`, retaining fractional `height` values and a `detail_parent` selection
identity. Its connected outlines show from z18. Adjacent treads use non-overlapping
  footprints so their boundaries remain distinct even at equal quantized heights.

  Optional `ground_override: true` emits `variant: 'terrace_override'`. Use it for sourced
  paving replacing a coarse grass, park, parking or other ground fill. It draws above those
  fills and campus grounds, below planting, shrubs, benches, water, standing buildings,
  paths and roads. The CPU and GPU partial-cell rules preserve that order at edges. The
  merge rejects an override intersecting a standing footprint, even when the obstacle is
  wholly enclosed by the court. Content guards also check full-width carriageway clearance.
  Ordinary terraces and existing plaza packs retain their previous draw behavior.

LandmarkArt {                    // cities/<slug>/art/*.json — front views in the facts dialog’s Drawing disclosure
  id: string;                    // "art/<slug>"
  osm_id: string;                // the landmark or monument it draws
  title: string;
  variants: { rows: string[]; colors: string[] }[];  // smallest first; colors: palette keys per character
  palette: Record<string, 'stone' | 'wall' | 'roof' | 'wood' | 'gold' | 'glass' | 'foliage' | 'accent'>;
  footprint_m?: number;          // width in meters, for point features
  priority?: number;             // wins when drawings would overlap
  status: 'draft' | 'verified';  // draft until someone who knows the place has checked it
  sources: Source[];             // the reference photos and pages it was drawn from
}

Validation rules:
- `sources` is non-empty for any record with a year or story, and for every art piece.
- Art rows in a variant have equal widths, use only `ART_CHARACTERS`, and have a color row of the same shape whose keys are in the palette. Pipeline step 04 checks that each art piece's `osm_id` is in the data and writes `<city>.art.json`.
- Localized fields contain `en` and only the languages listed in the city's `languages`.
- Coordinates in a city config are limited to a `region` bbox without a usable OSM relation and independently sourced `life.sites` missing from OSM. Prefer an `osm_id` for a mapped site; a missing reference fails the merge. The boundary and camera always come from OSM: the default camera is centered on the `focus` feature, or on the boundary centroid when there is no `focus`.
- `end_year > start_year`.
- Photo `credit` and `license` are required.
- A land cover file has at least one tree, row, or area, a `credit`, and `sources` naming what it was traced from. Positions come from a credited imagery reference (owner-supplied screenshots included), and each file retires as OSM maps what it holds (pipeline step 04 warns). Prefer separate trees to a woods area where crowns are distinguishable: at close zoom a woods area draws as one continuous canopy.

`Season` records have a unique lowercase kebab-case `id` (`auto` is reserved), localized `title`, `window`, optional `includes`, at least one decoration or emoji group and nonempty `sources`. Extra title languages must be declared by the city. The strict schema rejects unknown fields and impossible month/day pairs. `includes` is a nonempty list of unique season ids from the same pack; self-references and included seasons with their own includes are rejected. The composed installation list, including the season’s own list and every included list, must have unique ids and at most 32 entries. Unrelated seasons may reuse installation ids. At runtime, own lantern, bunting, stall and firework groups take precedence; missing groups use the first included value. Installations append after the season’s own list, in include order. Expansion happens once in shared code, while generated records keep their original season id. Including existing decorations alone requires no tile rebuild. Source notes continue to describe uncertain calendars and illustrative placement.

Optional memorial groups are `candles: {label, share, bells?}` (`bells`: when the cemeteries' chapels toll, in minutes past midnight), `visitors: {label, share, per_grave_family, max_per_tile, hours}` and `congregations: {label, landmarks, extra, hours}`. Shares are in (0,1]; families contain 1–8 people with ordered bounds, visitors are capped at 1–150 per tile, and each selected church adds 1–100 candidates within the combined gatherer cap. Hours are increasing daily RhythmCurve breakpoints below hour 24. Congregations list 1–16 unique curated `landmark/<slug>` identities, cross-checked against the pack. These groups participate in runtime serialization and first-included-group composition with own values taking precedence. Seasonal `near` accepts cemetery anchors without changing ordinary place kinds; cemetery radius extends proximity reach. Candles and visitors use owned burial centres from maximum-zoom tiles and bounded, safe illustrative sites in markerless mapped cemetery fragments. Parent stand-ins cannot establish missing markers. No archive rebuild is required. Source notes identify the scope of evidence and unsurveyed placement, counts, hours and church selection.

Windows are inclusive: `{ from: {month, day}, to: {month, day} }` wraps when the end precedes the start; or `{ anchor: {month, weekday, nth, offset_days}, days_before, days_after }`, with weekdays 0–6, nth 1–5, offset ±31 and margins 0–60 days. A missing leap-day endpoint or fifth weekday skips that occurrence. Matching checks adjacent years, including January anchors whose lead-in begins in December. This does not change historical date tagging or procession scheduling.

Seasonal moods live in `life.seasons[].emoji`. Each strict entry has `mood`, a nonempty duplicate-free `subjects` list and `weight` (positive, at most five; default one), plus optional `[from,to)` integer-minute `hours`, one to four duplicate-free real month/day `days`, and `figure: "adult" | "child"` only for person-only entries. Hours may wrap midnight; 1440 denotes the day's end, and equal endpoints are invalid. Drinking (`cheers`, `beer`) requires person-only adults and an entirely evening window beginning at or after 16:00, with a wrapped end no later than 06:00. Authored days must belong to the season's own annual window; inherited entries retain their originating restrictions. A season may contain emoji alone. Own entries precede one-level included entries, with a composed maximum of 20. Emoji needs no tile rebuild.

Before 06:00, special-night matching uses the previous city epoch day through UTC calendar arithmetic. A valid explicit season preview different from the real-date active season ignores entry days at half weight, retaining subject, figure and hour restrictions. Unknown IDs falling back to Today do not count as previews. Source notes must describe these moods as illustrative simulated expression, never observations of residents.

Decoration groups: `lanterns: {label, shape: 'star', near?, radius_m?}` (optional near/radius supplied together, radius 50–3000 m); `bunting: {label, near, radius_m, spacing_m, corridors?}` (radius 50–1000 m, ordinary spacing 15–80 m); `stalls: {label, near, radius_m, per_tile}` (radius 50–600 m, cap 1–24). `near` is a nonempty unique list of seasonal anchor kinds: the existing place kinds plus `cemetery`. Stall eligibility also includes mapped markets unless `near` lists only `cemetery`. Ordinary positions are generated at runtime from loaded geometry; adding a calendar without corridors requires no tile rebuild or schema-version change. Calendar sources do not establish surveyed decoration positions.

`fireworks: {label, variants}` is also a decoration group and can be the only group in a season. `variants` is a nonempty unique subset of `peony`, `chrysanthemum`, `ring` and `willow`. Launch sites are derived in the browser from existing residential map geometry, including conservative neighborhood inference. Adding fireworks requires no geographic tile rebuild; these illustrative sites do not establish verified household occupancy or an actual fireworks event.

Each optional corridor is `{id, ways, from?, to?, spacing_m, style: 'red-yellow-rectangles'}`. A season accepts 1–32 unique kebab-case corridor ids, each with 1–100 unique `osm:way/<id>` references and 3–80 m row spacing. Endpoint references accept OSM nodes, ways or relations. Step 05 requires every road and endpoint in complete non-region source geometry; missing roads, disconnected graphs, excessive rows or endpoints farther than 200 m from the selected road fail the build. Endpoint centroids project onto the road and trim the selected route. One endpoint requires a linear road graph; two endpoints select their shortest connected path. With neither endpoint, all selected segments, including terminal branches, receive rows. Distances carry across road fragments rather than restarting at tile or way boundaries. Naga's requested Fiesta profile uses 3 m, following the owner's request to halve the original 6 m gap. These are generated candidate rows; runtime junction admission can reject an entire conflicting row. Tiles carry one `bunting-run` record per corridor edge (oriented segment, first-row offset, spacing, row count, reach and seed); decoding expands it into version-1 `bunting` rows with per-row identities and seeds, so a dense corridor costs one record per edge rather than one per row. Where branches leave one node, only the first edge hangs the node's row. Repacking projects only the admitted rows that can reach the view.

Corridors require a tile rebuild (`pnpm data:build -- --city <slug> --offline --from 05` when earlier outputs exist). They add an optional `seasons` MVT layer at the archive's maximum zoom, with strict version-1 records in the `seasonal` JSON property. Exact span endpoints and the trimmed source segment survive buffered tile clipping; identities deduplicate repeated records. The pipeline audits every existing tile/layer and header bounds against the base archive, and requires all generated rows to survive. Counts and archive sizes are written to `build/<city>/seasons-report.json`. The browser ignores malformed/future optional records, and older archives retain ordinary seasonal decorations. Publish rebuilt tiles and update their lock only when authorized; local web builds preserve rebuilt files that differ from the pinned release.

`Season.installations` optionally adds up to 32 unique sourced definitions. Each has `id`, `anchor` (an OSM feature id), `label`, `sources` and one kind: `christmas-tree` with a 1–12 m `radius_m` and optional `hours` in which its music box plays; `light-string` with `layout: 'paths' | 'perimeter' | 'building-perimeter' | 'canopy'` and 3–12 m `spacing_m` (0.75–12 m for canopy rows); or `decorated-canopy` with optional `trees: 'inside' | 'overlapping'`. The default `inside` selects tree centers inside the display polygon; `overlapping` also selects outside centers whose crown circle intersects the polygon. The existing bounded crown radius (half its diameter, clamped to 0.5–20 m) determines both overlap and the generated light-ring radius. Each tree produces one stable record, without adding a physical tree. This option stays pipeline-only. The default anchor is complete non-region park/paving geometry. A season may also define up to 16 unique sourced `grounds` areas (`id`, OSM way/relation `anchor`, simple closed `ring` of at most 64 positions, `sources`). An installation's optional `grounds` reference must share its anchor; the pipeline accepts a complete building/park/paving/road anchor and limits every boundary vertex to within 200 m of its center. Grounds are seasonal design envelopes, not permanent landcover or surveyed property boundaries. Restrict these envelopes to allowed display patches so owner-marked access/parking areas remain outside them. Canopy layouts require `mount: 'canopy'` and clip parallel rows to the polygon, including holes and concave access notches. Optional `bulb_spacing_m` (0.3–3 m) and `palette` (`warm` or `christmas`) bake into light-string records; omitted values retain the original sparse ornament pattern. Optional pipeline-only `light-string.exclude_tree_crowns: true` subtracts the union of nearby mapped/curated tree crown circles from each otherwise-admitted string. Both surviving ends remain when a string crosses a crown; unobstructed spans keep their exact geometry and identities. The radius is crown diameter/2 clamped to 0.5–20 m, matching decorated-canopy. The default retains complete strings. This clips only strings, without changing crown wraps or physical terrain. Row generation and renderer sampling are bounded.

Tree locations are deterministic clear spots, with at least 1 m between the footprint and paths, buildings (including a property anchor building), roads, monuments, existing trees, furniture and other seasonal trees. Missing anchors, invalid references, distant grounds, impossible footprints or absent mapped crowns fail the build. Path strings cross mapped walking routes; perimeter strings are inset 1 m and segmented at up to twice the configured spacing. Property strings reject entire spans intersecting buildings or road/driveway widths plus a 1 m buffer. Building-perimeter strings require a complete standing building with positive height and cannot use seasonal grounds. They follow every mapped facade with a 0.6 m parallel inward offset and trimmed corners; entire spans must stay inside the roof, including concave wings and holes. Their optional version-1 record `mount: "building"` is admitted only for the matching layout and renders above standing building cells using distinct fixture parts. Non-building strings may opt into `mount: "canopy"` for overhead ornaments that remain visible above foliage; their wires and ordinary hardware keep existing masking. This adds no ground obstacle and requires matching configuration admission. Omitted mounting retains ordinary string occlusion. All tree sizes and unsurveyed grounds/layouts must be described as illustrative in the pack.

A sourced `access-path` installation requires matching `grounds`, a `style` of `walkway`, `driveway` or `parking`, 2–32 nonrepeated consecutive geographic `points`, and `width_m` from 1–12 m (parking needs at least 5.5 m for parallel bays and access). The pipeline emits complete version-1 segments with `from`, `to`, style and metric width. Full-width envelopes distribute each segment across tiles and must remain wholly inside the grounds without overlapping mapped buildings or carriageways; parking uses flat rectangular ends. Tree placement conservatively reserves all configured access widths plus 1 m, independently of installation order; property strings retain 0.35 m clearance. These walkable, render-only surfaces do not add permanent landcover or simulated traffic routes. Rendered walks use narrow curbs and staggered paving joints rather than flat shade blocks; parking uses white bay markings and a separate access lane.

A sourced `carnival` installation requires a `grounds` reference and 1–48 uniquely identified `components`. Its optional `hours`, `[from, to]` in minutes past midnight and also over it, say when it is open; without them it always is. Each component has `id`, `style` (`midway`, `carousel`, `ferris-wheel`, `bumper-cars` or `booth`), geographic `at`, metric `[width, length]` in `size_m`, and `angle_deg` (counterclockwise from east, −180–180). Sizes are 3–30 m for rides/booths, up to 120 m for the single optional midway; carousel dimensions must match. Complete footprints must stay within the grounds and clear mapped roads/paths, buildings, trees, monuments and other solid components by at least 1 m. The pipeline fails on occupied or out-of-bounds layouts. Exact version-1 `carnival` records reuse these fields plus stable installation/anchor/seed identities; full polygon envelopes distribute them across tiles. The layout is illustrative and cannot imply a surveyed parcel or an actual annual ride inventory.

Installations extend the same optional `seasons` layer with strict version-1 `christmas-tree`, `decorated-canopy`, `light-string`, `access-path` and `carnival` records. Display records retain exact geographic centers and radii; string records retain both endpoints, and all carry installation/anchor identities and a stable seed. Polygon envelopes cover neighboring tiles without replacing payload coordinates. Existing version-1 bunting records are unchanged. Physical trees and solid carnival ride/booth footprints enter the Life worker's seasonal ground geometry; overhead decorations and the walkable midway stay render-only. A new installation definition requires a tile rebuild as well as a web rebuild. Published previews/deployments need the newly generated archive published and pinned separately; code alone cannot add the geographic records to older archives.

What goes on in a season beside its decorations (SPEC.md §4 "Events and festive days") has optional groups of its own; everything in them is illustrative but for the days and hours, which the sources name. Hours are minutes past the city's midnight:

- `moment` (optional): `{day, at}`, when a season is shown to whoever picks it. `day` counts from the day the window goes by, as `shows[].days` do (the last day of a fixed window, the feast of a moving one), and must be in the window; `at` is minutes past midnight, 0 to 1439. Choose when most of the season's scenes are on, and say in a source note that it is a choice. A season that includes another needs its own.
- `shows` (up to 16): `{id, kind, label, path, hours, days?, count?, grounds?, sources}`. `kind` is `band`, `dance`, `concert` or `vigil` (people who walk with candles). `path` is the way they go, or the one place dancers are at; a concert's is the front of its stage and where its public ends, and its `grounds` are where the public stands. `days` count from the day the window goes by, such as the feast; none means all of them. A show closes no street.
- `christmas`: `carolers: {hours}`, `pastoras: {hours}`, `dawn: {from, to, mass, bells?, landmarks}` (the days, the hours of the Mass, when the bells ring for it, no more than 45 minutes before it, and the pack's landmark churches that hold it) and `feast: {eve, hours}`, each optional.
- `revels`: `{label, eve, hours, gathers?}`, the night of an eve with fireworks and noise in front of the homes. `hours` is a curve from 0 to 1, whose hours from noon on are the eve's. `gathers` (up to 12) are places `{at, radius_m}` where people come together.
- `vigils` (up to 8): `{eve, until_min, share}`, nights on which that share of windows stays lit until so many minutes past midnight.

## 5. Dating historical features — rules

- **Edit dates aren't build dates.** Never infer `start_year` from OSM edit history. OSM `start_date` tags may be used when present, with `certainty` derived from their format: `1954` → exact, `~1950` or `1950s` → circa.
- **Undated means present-day.** Modern features without dates have no `start_year`. They show from the first year of the timeline that is drawn from the present-day map (`map_from` in `history/timeline.json`), and in no year before it, where nothing says they stood.
- **The past is its own record.** What stood before `map_from` is written in the pack's `history/timeline.json`, not in the tiles: `stops` (the years the slider offers), `features` and `settlements`, each with its `sources`. A date is `exact` or `circa`, and a place is `mapped` (its outline is known) or `approximate`. A street that follows one of today's has that one's `width`, m; without it, it gets its class's default, which may be wider. A settlement is a sourced place with an estimated outline; the houses the map fills it with are illustration, so give the number the source supports and say so in the stop's `note`.
- **Moments are events with a source.** `history/moments.json` lists what the timeline visits, in order: `year` and `date` for when it happened, `certainty`, two to four plain sentences, `at` and `zoom` for the camera, and the `feature` it is about, an id from `timeline.json` or, from `map_from` on, an OSM id. `stop` is the first stop after it, the first map that can show it. The validator refuses a feature that isn't shown there. When sources disagree on a number or a date, the text says so.
- **Scenes are illustrations of a moment.** `history/scenes.json` says, by the id of the moment, what plays on the map while its story is open: `acts` from the kinds in `packages/shared/src/history-scene.ts` (a fire, a flood, a crowd, boats, a building that goes up), each with its places, sizes in meters and times in seconds. `still` is the second that shows it best, for visitors who want no motion; playing the timeline stays until just after it, so what matters happens before. Show only what the moment's text and sources tell: what happened, where, by day or by night. Show only what one could have seen from above: no words, numbers, signs or portraits, and nobody from the front. Sizes are those of the real thing. A moment with nothing to see from above gets no scene, and the everyday life of its year goes on. What has to be made up for a picture (clothes, how many people, their order) stays within what is known of the time, and the dialog calls the whole scene an illustration. List what has no source in the city brief.
- **Everyday life of an old year.** `life` in the same file has, by the year of a stop before `map_from`, the acts that go on while no story is open. They claim nothing, so they need no source, but show only what is known for the time and place: no horses in 1573, no trains in 1945, and streets and bridges only where `timeline.json` has them that year. An act with `again` comes round every so many seconds.
- **Measured years.** Where satellites show how far a town had reached, the present-day buildings and streets on that ground stand in for the old ones, dimmed and unnamed. The ground comes from `history/built-up.json` (`pnpm data:built-up`) from its first year on, or from a settlement with `"houses": "today"`, whose outline is then the sourced part. Say "on ground built-up by then", never "built by then".
- **A record speaks for what it `replaces`.** In every year before `map_from`, the present-day building or street a record names is drawn only through that record, so a mall that opened in 2009 is not in 1990. A record that starts after `map_from` keeps today's building away until then. Water it names is replaced only while the record is shown.
- **A school's date is not its building's.** OSM's `start_date` on school grounds is when the school was founded, perhaps elsewhere. Before `map_from` only dated buildings show by themselves; grounds need a record of their own.
- A feature of kind `building=ruins` is drawn as pieces of its walls, without a roof. Give it the class `building`: a bombed school is not a school in use.
- `iron` on a settlement is the share of its houses with iron roofs. `subdivisions_from` is the year from which today's subdivision names are shown.
- **First seen is not built.** `history/first-seen.json` holds the buildings that yearly satellite data first shows after `map_from` (`pnpm data:first-seen`, `packages/data/README.md`). Say "first seen", never "built". It lists building ids, so generate it again after publishing tiles from new building data.
- **Demolished features** go in content as standalone geometry. They are traced from old maps or imagery, with the tracing source recorded.
- **Old maps** are georeferenced in QGIS (Georeferencer) or Allmaps, exported as COG/XYZ, and listed in `content/cities/<slug>/historic-maps/*.json`, which records the year range covered, the source, and the permission.

## 6. Attribution

"© OpenStreetMap contributors" is always shown. Additional map credits stay one click away under "Sources" in a bounded, keyboard-accessible scrolling popover above the footer. Credits for base-map geometry, including curated vegetation and landmark details, remain available there at every zoom and with Life off or on. DEM attribution is retained when the generated base map uses it. It names GLO-90 and GLO-30 together (`DEM_ATTRIBUTION`). A city's meta file keeps the credit it was built with, so a pack that adds `climate.runoff` shows GLO-30 under Sources only from its next build and publication; until then only `<city>.runoff.json` carries it, in `source`. The credit of `greens` doesn't wait: the page adds it to those of the meta file (`apps/web/lib/city-meta.ts`).

The recordings heard with Sound on (`apps/web/public/sounds/`) are credited in `credits.json` beside them, which Sources lists after the map credits: for each source who recorded it, its title, link and license, what was changed, and the files it is heard in. Only CC0, CC BY, MIT and public domain sources are used, and a test refuses any other. Add a recording with its credit, its hash and, for a loop, its lap in `apps/web/lib/sound/recordings.json`.

Credits for optional underlays and displayed media accompany that content:
- Satellite underlays: "Esri Wayback" or "Copernicus Sentinel-2" while the underlay is active
- Each photo and historic map: its own credit in the facts dialog while displayed

## 7. Research backlog

Each city keeps its own research backlog in its brief (Naga: `docs/cities/naga.md` §4). Record each item in that city's pack with its sources.

## 8. Adding a city

Adding a city needs no renderer or web app changes. If it seems to, the engine has a city-specific assumption, and that should be fixed in the engine.

1. Write a brief at `docs/cities/<slug>.md`, using `naga.md` as the template: config table, zoom-level notes, tour launch set, research backlog, and data notes.
2. Create `packages/content/cities/<slug>/city.json` and the empty content folders.
3. Check the boundary lookup: it must match exactly one relation, and the subdivision `admin_level` must match how that country tags its subdivisions.
4. Run `pnpm data:build -- --city <slug>`, then check the output: tile size is within budget, and meta bounds and default camera look right.
   Where OSM lacks houses, heights or trees, `open_buildings`, `building_heights` and `canopy` in `city.json` fill them in from satellite pictures (§1 says where each has any). Look through the tallest buildings that step 04 measured before you trust them, and list the wrong ones as `misread`.
5. Add at least the smoke landmark and one establishing tour, with sources.
6. Run `pnpm --filter @atlas/content validate` and `pnpm test:e2e`. The e2e suite picks up every registered city.
7. Add any extra attribution the city's sources need (§6).
8. Publish the tiles with `pnpm data:publish -- --city <slug>` and commit the `tiles.lock.json` it writes (§9), so CI and deploys have them.
   Then list a handful of views in `spots.json` (`MapSpots`: the center from far up, a plaza, water, houses, a market, a crossing, fields, a close look) for `pnpm spots`, and mark one or two `timed` for the weekly check (ARCHITECTURE.md §9).

For emergency vehicles, configure `life.emergency`, verify eligible hospital/police/fire tags and station exclusions, then build step 08. Every configured kind must have a snapped target. The client disables emergencies when the optional file is unavailable or malformed.

For rainwater in the streets, add `climate.runoff` with its `source`, then build from step 01, which downloads the finer heights. Check a few places you know: a steep street, a bridge, the lowest corner of a market. Add them to a test like `packages/data/scripts/runoff-serialization.test.ts`, and commit `<slug>.runoff.json`.

### Optional ambient dialogue

Catalogs may override greeting periods with `periods: { morningStart, afternoonStart, eveningStart }`, using city-local integer minutes from 0 through 1439 in strictly increasing order. Defaults are 300, 720 and 1080 (05:00, 12:00, 18:00). Each period starts inclusively; evening continues across midnight until morning. Omitted periods preserve the defaults.


Add `packages/content/cities/<slug>/dialogue.json` to opt into human speech. `native` names the primary language (`code`, `label`); `translations` lists available secondary languages. `exchanges` contains unique scene IDs, a kind (`greet`, `talk`, `ball`, `look`, `cheer`), localized `lines`, and at least one `sources` record. A `cheer` is a one-line utterance called out by people at a running event or in a season: it takes only `conditions.occasions` (one or more of `procession`, `parade`, `fluvial`, `mass`, the event kinds) and `conditions.festive` (what of a season it is about, such as `carols`, `midnight` or `undas`; `rain` and `gale` are for the weather at any event), speaker slot 0 and no profile, and street moments never choose it. Or it belongs to a moment of the street works, and then takes only `conditions.works`: `truck-here` (a neighbor hurries out with a bag), `bag-taken` (a collector gets it), `flag-stop` and `flag-go` (a flagger's sign turns), `nearly-done` (the roller runs), `pouring` (concrete), `train-coming` (said by whoever waits, before it is there) or `train-passing` (said by grown-ups). With `life.accidents` there are nine more: `bumped` and `sorry` (the two drivers), `unhurt` (one of them, to the police), `call-police` and `police-here` (those who look on), `queued` (whoever waits in line), `detour` (whoever turns into a side street or back), `towing` (the driver of the tow truck) and `road-open` (the police, at the end); the officer who directs the traffic says the lines of `flag-stop` and `flag-go`. Or to a crowd (`life.crowds`): `got-off` (whoever just got off a train), `after-mass` (a family on its way from church), `under-cover` (somebody who waits for the rain to stop), `next-ride` (somebody in line for a tricycle), and on a market street `haggles` (over the price) and `bought` (with a full bag), on a promenade `at-river` (somebody who looks out over the water) and `at-river-lit` (the same after dark, when the lamps lie in it). A moment without a line shows emoji only. Greetings require `period: morning | afternoon | evening`. Delivery determines line counts: an `utterance` has one line; an `exchange` has two greeting or ball lines, or two to three conversation lines, up to six with the profile `chat`. Look reactions are utterances. Legacy entries infer exchange delivery except for look reactions. Every line must contain the native language and every offered translation, use declared city languages (English is implicit), and stay within 96 characters without line breaks. All language labels and text belong to the pack.

The content validator loads the optional catalog and fails on malformed or incomplete entries. Static page generation gives client components a `RuntimeDialogueCatalog` of languages and periods, and writes the scenes with their conditions to `/scenes/<slug>.json` and the phrases to `/voices/<slug>.json`, neither with sources. Full sources remain required in city packs. Dialogue changes need no tile regeneration or publishing. Cite linguistic references, and explain composed phrases in source notes. Ambient scripts describe illustrative encounters; they do not establish historical events or quote real residents.

A scene may be said in other words. `also` holds one list per turn, each with up to six other wordings (an empty list for a turn without any), in every language of the catalog. One wording of each turn is taken on its own, so each has to fit every wording of the turns around it. Several one-line scenes with the same profile and conditions that are only ever picked among each other, such as the plain calls of one peddler, should be one scene with other wordings: a catalog takes 800 scenes, and as many wordings of each as `also` holds.

`mood-words.json`, optional and beside `dialogue.json`, holds the short words that go with a mood: `sources`, and `words`, a list of sets. A set names the `moods` and `subjects` (`person`, `driver`, `dog`, `cat`, `bird`, or by itself `cloud`, only `cloudy` or `raining`, or `water`, only `trickling`, `splashing` or `roaring` for falls and `muddy` for a river) it is for, optionally only one `figure` (`adult` or `child`) or only the drivers of some `rides`, only somebody with one of some `traits`, only an answer `to` somebody else in one of some moods, or only a driver `bound` for one end of `life.routes`, and 1–40 `lines` of at most 32 characters in English and every language of the city. A mood without words shows as an emoji. A city needs a `dialogue.json` for it.

`life.routes` in `city.json`, optional, says where jeepneys, tricycles and buses go back and forth, so that waiting drivers can call it out: `ends` (`id`, `at` as `[lng, lat]`, `source`) and `lines` (`id`, `modes`, two `ends`, `source`). It steers nobody. The words are the `bound` sets of `mood-words.json`, and validation rejects a `bound` or a `seasons` id the city doesn't have.

Scenes may add a `profile` (scene category), `delivery`, `speakers` (one zero-based participant slot per turn), and `conditions`. Conditions match nearby anchor kinds (also `market`, `worship`, `school` and `river`), simulated weather, participant age mix and service/ball events. `hours` (`[from, to]` in minutes, past midnight if need be), `weekdays` (0 is Sunday) and `months` or `seasons` (the pack's season ids; either will do) say when a line fits, and `trait` that participant 0 is like that. `clouds` lists what the clouds on the pack's mountain do for somebody on its slopes, any of `gathering`, `covered`, `thinning`, `few`, `inside` (one of them), `flowing` (in the fog down its valleys), `shaded` (in its morning shadow) and `pouring` (they spill over its ridge); it needs `climate.mountain`. `mountainRain` lists what rain on that mountain has come to, for anybody in the city, any of `darkening`, `raining`, `rising`, `high` and `sinking`; it needs `climate.mountain.rain`. Peddler calls and cheers can't have either. A `times` scene needs one of the first four, a `character` scene a `trait`, a `weather` scene at least one of `weather`, `clouds` and `mountainRain`. `ends` names the mood both show once an exchange is over. Metadata is optional for existing packs. Profiled scripts require explicit speaker roles and a compatible mechanism; vendor orders have two short exchange turns, while thanks may be a one-line utterance by the vendor. An utterance may use slot 1 without inventing a reply. Worker choices carry metadata, never localized strings. `dry` keeps a line back while streets are under water. The profiles `heave`, `rescue`, `power`, `flood`, `waves`, `drain` (beside the puddle over a clogged storm drain) and `drained` (as it is cleared) are one-line utterances that only a scene of a storm or of hard rain asks for, and `fire` those that only a house fire asks for. `heave`, `rescue` and `fire` say in `conditions.act` what they are for: `heave` `push` or `pull`, `rescue` `call` or `thanks` (which the neighbors say as well, once a fire is out), and `fire` `call` (whoever sees it first) or `water` (whoever carries buckets, and a firefighter at the hose). `junction` is the same for whoever directs traffic where the lights are out: `stop` as they stop a street, and `go` as they wave one on. They say one of these at every turn, so give each several other wordings (`also`); when the lights are back they say a line of `power`. Drivers never say a line of the catalog: their words are the `driver` sets of `mood-words.json`. An act without a line shows an emoji only. An utterance may use slot 1 without inventing a reply. Worker choices carry metadata, never localized strings. Naga has 586 scenes (275 utterances and 311 exchanges) beside its peddler calls, the cheers of events and seasons, and lines for the street works and the trains, nine for a road accident, seven for a storm, two for the storm drains, two for a house fire and two for a traffic enforcer, in complete Bikol/English/Tagalog and with no duplicate complete native scripts. The profiles `parking-full` and `parking-guide` are one-line utterances of a parking attendant (`life.parking.attendant`), said while a lot has no room and as a car backs up. `parking-in`, `parking-out` and `parking-bags` are those of the people of a parked car, on the way from it, back to it, and back with what they bought. Nobody else says them. Catalogs accept 1–800 entries, including optional peddler calls. Taps reuse the first authored cheer for the running event's occasion (`cheer-viva-la-virgen` for procession taps) through a request-only adapter without adding a duplicate catalog line. Content and reachability tests declare bare city-pack globs, so `pnpm test:related` selects them after JSON edits. Naga's `dialogue-review.md` documents composed wording, provenance and the outstanding native-speaker review.

## 9. Publishing tiles

Changes to lazy facts, drawings or tours require regeneration and publication, including updated `tiles.lock.json` entries for all three UI sidecars. Run `pnpm data:build -- --city <slug> --offline` (or `--from 04` when preceding intermediates exist), then `pnpm data:publish -- --city <slug>`, and commit the lock. Verify the locked downloads, not unlisted local outputs. Dialogue and city-Life configuration remain inline and still require a web build.


`data:publish` includes `<slug>.emergency.json`, `<slug>.relief.json`, `<slug>.hills.json`, `<slug>.silt.json`, `<slug>.quarters.json`, `<slug>.roofs.json`, `<slug>.grounds.json` and `<slug>.gatherings.json` with other `<slug>.*` outputs. A committed one can ship before the next owner-approved publication; `data:fetch --force` restores only lock-listed files and leaves unlisted optional outputs alone. Never edit generated graph geography by hand. All of this goes for `<slug>.runoff.json`, `<slug>.lay.json`, `<slug>.greens.pmtiles`, `<slug>.beyond.pmtiles` with its `<slug>.beyond.json`, `<slug>.houses.pmtiles` and `<slug>.houses.json` too.

Generated files are gitignored (never commit tiles), so builds get them from GitHub releases instead:

- `pnpm data:publish [-- --city <slug>]` uploads a city's `apps/web/public/tiles/<slug>.*` (the output of `pnpm data:build`) as a new release `tiles-<slug>-<YYYYMMDD-HHMM>` (not marked latest), then writes `packages/content/cities/<slug>/tiles.lock.json`: the repository, the tag, and each file's sha256. Commit the lock. It needs the GitHub CLI logged in with write access, and does nothing if the files match the current lock.
- `pnpm data:fetch [-- --city <slug>] [--force]` downloads each locked city's missing files and checks each against its sha256 before writing it. A 5xx answer or dropped connection is retried three times over about 30 s, so a brief GitHub outage doesn't fail a build; a 4xx or a hash mismatch fails at once. Files that exist but differ from the lock (a local rebuild) are kept with a warning, unless `--force`. A city without a lock only warns. The web app's `build` fetches before rebuilding; unchanged exports skip both fetching and building. CI and Vercel fetch missing tiles on their own.
- Downloads use `GITHUB_TOKEN` (or `GH_TOKEN`, or the GitHub CLI's login) when available. This repository is public: without a token, downloads use public release URLs; with one, they use the GitHub API, which is required for private repositories. CI passes the workflow's token; Vercel needs a read-only token in its environment only for private repositories.
- The lock is validated with the city pack (`TilesLock` in `packages/shared`).
### Traffic enrichment

Traffic properties remain MVT scalars and are validated by shared schemas. Partial or inconsistent controller tags fail decode rather than silently becoming uncontrolled crossings.

| Property | Encoding and purpose |
| --- | --- |
| `crossing_signal` | Complete controller ID; ownership and phase association. |
| `crossing_signal_at` | Scalar JSON `[lng, lat]` retaining the pipeline controller coordinate exactly. |
| `crossing_signal_seed` | Exact uint32 canonical controller seed. |
| `crossing_mid` | `true` only for mid-block control; otherwise omitted. |
| `crossing_walk` | Pedestrian phase group opposite the crossed inbound group; mid-block always `a`. |
| `crossing_signal_control` | Validated scalar JSON copy of controller ID/coordinate/seed, axes/radius/provenance, and layout or exact stops, so buffered approaches remain controlled without the point feature. |
| `signal_seed` | Same uint32 seed on the controller feature, computed before tiling by the existing place hash on the z16 global integer grid in world Mercator metres. |
| `signal_stops` | Scalar JSON array of exact inbound arm records including position, width and local stop bearing for layout-free or mid-block controllers. |

Canonical seeds preserve the currently pinned Naga z16 phases and unify previously drifting z15 copies. Untagged archives keep their unsignalized crossing behavior; old controllers without a stored seed retain the original decoded-position fallback. Existing lamp seeds remain unchanged. Mapped stop nodes retain their sourced provenance and direction resolution, while controlled stop paint uses the safe exact approach setback above.

`01-fetch` saves a separate `detail-traffic.osm.json` node query for `highway=traffic_signals|crossing|stop`, `crossing`, and `crossing:markings`, preserving existing download caches. Tagged nodes win over skeletal way members when responses merge. Marked crossing nodes and signals use furniture variants; `footway=crossing` ways keep their path class and receive point stripe anchors in `lib/traffic.ts`. That resolver uses exact shared road vertices, snaps mapped signals within 30 m, derives signals only at four-arm mid/major intersections, suppresses nearby duplicates, and assigns a marked crossing only on the same owned road/path in the positive exterior direction, within radius plus 15 m and before another junction. Competing arms resolve by path distance, signal ID and arm key. Without a mapped candidate, a derived band is centered at radius plus 2 m; nearby crossings on other arms do not suppress it. Mid-block matching uses the nearest crossing on the same road within radius plus 3 m. Tiles carry crossing bearing/width/road and signal axes/radius/provenance from z15. `life.signals` supports `derive`, sourced `add` positions, and sourced `remove` targets by node ID or position; its `rest` is for the simulation (§4). Phases and derived crossings are simulated, not surveyed traffic timings.

After direction overrides, `lib/signal-layout.ts` resolves each controller into validated `signal_layout` JSON metadata: member coordinates and exterior road arms with stable way IDs, travel direction, inbound/outbound eligibility, phase group, bearing, width, and optional exact stop position/width/local `stop_bearing`. The local containing segment supplies paint orientation, while the original arm bearing/toward still identifies the approach and vehicle-head anchor. Compatible degree-two way joins continue an arm with the same road class and traffic flow until a shared junction or genuine end, with cycle protection. A stop on a different way carries the complete optional `stop_road_id`, `stop_direction`, and `stop_road_width` tuple; runtime gates use that containing way while retaining the original controller phase and head identity. Old layouts without `stop_bearing` fall back to the arm bearing. Stop paint and vehicle gates share the exact stop; two-way runtime station projection first removes its quarter-road-width lateral paint offset, then accumulates the full polyline in either direction. Mid-block and layout-free controllers carry validated `signal_stops` JSON records; every legal mid-block inbound direction uses group a. Curated `life.signals.add` entries may list `linked_junctions`; every member must be a shared road vertex, connected to the primary member without an intervening unlisted junction, and owned by only one controller. Duplicate, missing, disconnected, or multiply owned members fail the build. Internal connecting arms produce no signal heads, stops, or derived crossings. Archives lacking the optional metadata retain legacy behavior.

### Neighborhood enrichment

The separate `detail-grounds.osm.json` query fetches `nwr["landuse"="recreation_ground"]` plus members in the city's detail bbox. Conversion merges it without changing the cached detail or neighborhood queries. These areas classify as grass unless a park tag takes precedence.

The separate `detail-pools.osm.json` query fetches `nwr["leisure"="swimming_pool"]`
and member geometry in the buffered detail bbox. Pools often lack `natural=water`, so
the ordinary water query does not find them. Conversion accepts an absent pool cache
for older cities; new fetches populate it. Pool areas use the existing `water_area`
class, while a tagged standing building keeps its building class. Existing detail
downloads remain reusable. A targeted primary OSM API download can seed an offline
cache when Overpass is unavailable; record its actual bounded query and provenance,
so it cannot masquerade as a complete citywide query on a later online fetch.

The separate `detail-neighborhood.osm.json` query fetches shops, selected food/service amenities, craft, scrub/heath, orchards, plant nurseries and cemeteries. `03-normalize` runs `lib/frontage.ts` while raw tags and building polygons still exist: a bbox grid and polygon containment associate shop nodes with footprints, including holes. Food wins over service, retail and generic commercial tags. Assigned nodes are suppressed as standalone markers; embedded malls/supermarkets retain the market class and contribute their names to unnamed footprints. Other shop points use furniture variants `shop_food`, `shop_retail`, `shop_service`; building roof variants stay intact. Tiles carry `frontage` as a separate property. Point shops share a 5 m radius with the renderer through `SHOP_POINT_RADIUS_M`; changing it requires regenerating their derived anchors. The worker packs frontage/kind bits without adding classes, caps shop lights and buffered commerce centers at 150 per tile, and transfers commerce separately for deterministic additive spawning.

Assignment chooses the smallest containing footprint, with stable OSM-id ties; outer boundaries are included and hole boundaries excluded. Commerce polygons otherwise lacking a render class become one interior point marker, retaining their OSM id and name. They annotate a building only if their whole area is contained in it. The shared `Frontage` schema validates the generated value; similarly named raw OSM annotations are ignored. `ShopAnchor` validates `shop_lng`, `shop_lat`, and `shop_radius_m` together. These are computed before clipping, from the largest polygon component's interior anchor (or a point's mapped position) and the full footprint's radius. Every tile copy uses that anchor, but only its containing tile owns the shop light. Commerce entries are deduplicated and capped by stable source id; older archives without anchors use the prior geometry fallback. Existing tile buffers bound the available proximity evidence; this does not promise complete shop coverage within 60 m beyond every tile edge.

### Derived multi-wing roofs

Step 04 adds optional scalar JSON `roof_plan` to standing buildings only. `RoofPlanSchema` and the worker's bounded validator share version 1: one `[lng, lat]` origin, at most seven forward-linked binary nodes, and at most four roof leaves. A split has `at` (local east/south meters), `angleDeg` (line direction in [0,180)), and `negative`/`positive` child indices. A leaf has `center`, `angleDeg`, `halfLengthM` and `halfWidthM`. Local coordinates and dimensions are bounded to 1,000 km, tree ownership is unique, and serialized input is capped at 4,096 characters. Unknown versions and malformed plans are ignored safely.

The pipeline analyzes collinearity at 0.3 m without changing the footprint. Candidates have at most 16 simplified vertices, at least 90% of perimeter aligned within 15 degrees of dominant orthogonal edges, and rectangularity below 0.85. Only convex off-axis bevels are admitted. Partition search uses that simplified analysis ring, so sub-tolerance survey noise does not become additional split candidates. Reflex-vertex cuts produce at most four leaves, each at least 3 m wide and 90% rectangular; selection favors fewer leaves, then better minimum rectangularity. Holes, multipolygons, flat roofs, grounds and unsupported shapes fall back. Coordinates are rounded to 0.1 m and angles to 0.01 degree. For cities with at least 200 standing buildings, enrichment fails if more than 10% get plans; smaller packs have no ratio gate. Stale generated plans are cleared before eligibility is evaluated. Tile records include the JSON only from z15, using nonoverlapping zoom ranges without duplicating a footprint at any zoom. Original geometry, identity, dates, labels and Life obstacles are unchanged.

Renderer defaults: absent roof shape becomes hipped; `flat`, `gabled`, `hipped` and `pyramidal` have explicit behavior; any other explicit shape falls back to gabled. These are illustrative inferences, not historical or surveyed facts. Landmark plan `at` anchors require a standing building; point monuments retain `offset_m`. Optional plan `credit` strings are deduplicated into city metadata attribution. Reference URLs and estimate qualifications remain in `sources`.

Rice-stage calendars are optional and carry their own sources. They follow the real city date, with stage progress across actual adjacent calendar years. Configured rice calendars are disclosed as illustrative in the farmland legend, without verification status metadata. What the pack gives other crops is a share of the farms in a box, never of a mapped field: `areas` follows a source's ratios for the places inside it, and says so in `notes`. Curated farmland uses the existing landuse layer/zoom band and receives ordinary farm places. Derivations must retain source permission, identifiers, acquisition dates, exclusions and territory checks; attribution alone does not license imagery extraction. Remove or subtract curated overlaps when OSM gains farmland: current merge warnings do not automatically replace those areas.

### Trees from the canopy height map

`canopy` in the city config (`min_height_m`, `credit`, `source`) fills in the trees that nobody mapped, from Meta and WRI's canopy height map. What is mapped or curated always wins, and the result is ordinary `tree` and `trees` features, without a `variant` (the kind is unknown) or a `start_year` (so is the planting date).

- **Single trees** stand at the tops of the canopy, after evening the heights out over 5 × 5 cells. A top counts from `min_height_m` on; below 7 m it must also rise 2 m above what is 7 m off, so that low crops and shrubs give none. The crown is where the canopy drops to half the top's height or rises again, kept between 4 and 16 m across. A second top inside nine tenths of that radius belongs to the same tree. Where canopy is left over that has no top of its own (a hedge, a flat crown), further trees fill it, except on the slopes of a crown. `height` and `crown` are whole meters.
- **Woods** are closed canopy: more than 62% cover over about 23 m, without its narrow necks, from 2,000 m² on. Only clearings from 1,500 m² are cut out. Their outlines are simplified to 3 m, or less where they would cross themselves. They lie a few meters inside the canopy's edge, where single trees stand.
- **Trunks keep off** buildings (0.5 m), streets and paths (0.5 m from the carriageway's edge), rails, water (a river or stream that is only a line counts as 4 m wide), courts, paving, parking, planting beds, mapped woods, the crowns of mapped and curated trees, and everything outside the territory. If the top is over one of these, the trunk moves up to 3.5 m to free ground under the same crown, so the crown may still reach over a street or a roof. In farmland only trees that clearly stand out count (6 m and up).
- **Grounds that the pack laid out** get none: a mapped school, church, market, plaza or cemetery that holds anything curated, a park, lawn or car park that holds three such things, and otherwise the hull of a site's curated features. A season's `grounds` keep a crown's width clear, because its installations refuse to stand under a tree.
- **Clouds** in the source are large blocks of exactly one height. They and their rims are left out.
- **Ids** are the place in the height map's cells, so a rebuild gives the same tree the same id.
- **Cost for Naga:** about 59,000 trees and 280 woods (284 ha), some 1.1 MB of the archive, about 12 s in step 04.

### Traced roofs

A pack file `roofs/<slug>.json` (`TracedRoofs`) traces large roofs by eye that OpenStreetMap and the footprints made by machine draw wrong or not at all. Step 04 puts them on the map (`lib/traced-roofs.ts`), and step 18 ships them with the houses, so nothing needs publishing.

- Each of its `buildings` has an `id`, either the mapped building that it is (`osm:way/…`), whose name and use it keeps, or `roof/<slug>`; a `color`, one of step 15's nine, which that step then leaves alone; and `halls`, each a `ring`, with `spans` where so many equal gables stand side by side, their ridges along the ring's first side. `class` says what it is where the map doesn't: `building_market` has a flat roof with machines.
- Every mapped building that lies under them for the most part goes, and so does every machine-made footprint with a tenth of it or more under them. The tile worker takes them out of the published tiles too (`replaces`).
- A satellite's picture lies some meters off the map: move the outlines onto it before writing them down, and say so in `sources`.
- After a change rerun 04, then 10, 12 to 15, 17 and 18, and `pnpm data:first-seen --offline`, as for the houses.

### Houses seen by satellite

`seen_houses` in the city config (`credit`, `source`) adds the houses that neither OSM nor `open_buildings` has a footprint of. The yearly picture that `building_heights` reads says for each square meter how surely it is under a roof (`presence`), also where Google gives no outline. `lib/seen-houses.ts` makes outlines of it:

- **One roof or several.** Cells with a presence of 0.45 or more are roof. Walls between houses show as a dip, so a patch is parted where presence sinks by 0.05 or more between two peaks (a watershed), and a piece needs 0.6 somewhere, or it is a shed, a truck or a shadow.
- **What is mapped wins.** The picture is off by some meters, so it is first moved by the shift that puts most of it under the mapped buildings (per 1 km block, as for first-seen years; a block without any goes by the nearest that has some). A piece with over 30% on a mapped building is that building; from the others the mapped part is taken away. The houses found never help to measure a shift, here or for heights and first-seen years.
- **Plain rectangles.** A piece is laid along the direction that most pieces within 30 m fill their rectangle best in, so a row stands in line. One that fills less than 82% of its rectangle, over 70 m², is cut in two where that helps most. A rectangle has the piece's area. Under 16 m² nothing is drawn.
- **Then they are `open_buildings` like any other**: trimmed to streets, and dropped on water, courts, parks or a trunk. A house's id is its place, so a rebuild gives the same house the same id.
- **Tombs.** In a mapped cemetery a footprint or a seen roof of up to 150 m² is a tomb: a `building_part` of the cemetery with `kind: building=mausoleum`, 3 m high (an estimate). It is no home, so nobody lives there and no window is lit, and a click selects the cemetery.
- **What it can't know.** Houses built after the picture's year are missing, and two houses under one roof are one. Nobody has checked them on the ground: map a wrong one in OSM, which then wins.

### Row houses that the map has as one building

`row_houses?: { house_m: number; areas?: BBox[]; ways?: string[]; source: string }` parts long roofs into the houses under them. It needs `seen_houses`, as the tiles learn of the rows from its archive.

- **What is a row** (`lib/row-houses.ts`): whatever OSM has as `building=terrace`; in `areas`, a building without a name that is at least three times as long as it is deep; and `ways`, by name. Each has to be at least three houses long.
- **How it is parted** (`packages/shared/src/row-houses.ts`): across its longest wall every `house_m`, evened out so that the last house is as long as the first, and along it as many times as houses of some 9.5 m fit back to back. What a slanted end leaves over, below 14 m², is left out. Where one house ends and the next begins is an estimate.
- **What color each has.** Step 15 sees the houses of a row one by one instead of the whole. A house is smaller than a pixel, so its color is partly that of its neighbors, but whole stretches of red, white or gray come out where they are. A pale roof with a warm tint is cream, which the map has no paint for: it takes white, or tan if it is dull.
- **Nothing of the published tiles changes.** The archive's layer `sites` has the row's outline and a digit for each house's color, and the tile worker puts the houses in the place of the long building. After a change run 15 and 18.

### Woods, grass and fields from satellites

`greens` in the city config (`scenes`, `credit`, `source`) fills in the open country that nobody mapped. It is worked out in cells of 10 m (`lib/greens-fetch.ts`, `lib/greens.ts`).

- **How green a cell stays** through the year tells them apart. From the clear pictures of each cell, three numbers are kept: how green (NDVI) it is on one day in seven or less, on half of them, and on six in seven. Leaves stay green, a field is bare once it is plowed, and grass is in between. A cell with canopy over 3 m on at least 35% of it (`canopy`) is trees as well.
- **Clouds** and what is within 30 m of them are left out. The pictures' own cloud mask takes bright roofs for clouds, so what is a cloud in most pictures is none.
- **What it keeps off:** houses and 10 m around them, water, car parks, courts and paving, and for fields everything else that is mapped as ground. Patches of fewer than 10 cells (trees), 15 (grass) and 25 (fields) take what is round them. Edges are evened out over 11 m and lie within 2.5 m of that.
- **Among long strips** (`climate.crops.strips`) what looks like grass is a field that rested on the clear days, and is one here too, or the strips would have holes.
- **What somebody has traced** (`greens.traced`) replaces all this where it lies, as cells of 10 m blur walls of trees into one wood with the narrow fields between them. The canopy heights show such walls to the meter, the pictures what lies between them. Traced areas count as mapped: they go over the grounds of a mall or a school, and the canopy's own woods (step 04) keep off them.
- **All that is mapped goes over it.** The pieces are not cut to fit: the renderer draws them right above the bare ground (ARCHITECTURE "Greens").
- **It is no survey.** A coconut grove, an orchard and a forest are all `trees`, and a field's crop isn't known. Pick pictures from all seasons, the dry one above all, or fallow fields pass for grass.
- **For Naga:** 12 pictures of 2024 to 2026, about 1,340 woods and groves, 1,960 patches of grass and 960 fields, 683 KiB.

### Grounds that no map has

A file in the pack's `grounds/` (`LaidGrounds`) traces a golf course (`golf`) or `ponds` that OpenStreetMap lacks. It needs a `credit`, which the map's Sources list shows, and its `sources`.

- **`golf`**: the `outline`, `fairway_m`, one entry a hole with its `par`, the `line` from the tee to the green and the green's size and bearing; the driving `range` with the line of its mats; `buildings`; and `rows` of trees. `bunkers` are optional: without them the pipeline makes some up by the greens.
- **`ponds`**: a `ring` each, and `from`, the year from which satellites show water there.
- Trace from openly licensed pictures only. Sentinel-2 has 10 m to a pixel, so an edge is good to some 5 m.
- When OpenStreetMap gets the place, take it out here once the published tiles have it.

### Landfills, large fields and open country

A pack file `grounds/<slug>.json` with a `landfill`, with `tilled` fields or with `open` country (schemas in `packages/shared`). Step 16 puts them into `<city>.grounds.json`. All places are `[lng, lat]`.

- `landfill`: `osm_id`, `yard` (all of it, bare ground), `heap`, optional `pit`, `way` (the track in from the road, first point at the road), `face` (from one end to the other of where trucks tip; the heap lies behind it), `deep_m` (how far garbage lies open behind the face), optional `push` (where the second bulldozer works) and `hours`.
- `depot`: the yard of the roads department, or with `serves: "power"` that of the power company, whose `linetruck`s mend its lines. `osm_id`, `yard`, `bare` (what of it is driven bare), `store` (more bare ground, where only things lie), `in` and `out` (where a truck turns off the street and where it gets back on it: place and bearing, on its own side of the street), `row` (`from`, `to`, the bearing the machines face, and `crafts`, evenly along it, `null` where one place stays free), `lane_m` (how far before the row they drive), `loads` and `digger` (where a truck is filled, and who fills it), `stands` and `things` (what else stands and lies there; the first is what is loaded: `gravel`, or `reels` in a yard that serves the power lines) and `hours`. Keep `in` and `out` well clear of corners, 14 m or more: nobody gets into the traffic in one. Keep the row, the lane and both ways to the gate clear of the buildings of the tiles.
- `docks`: a yard where trucks are unloaded. `in` and `out` (as a depot's), `row` (`from` and `to`, the middles of its first and last bay's trucks, `bays`, and the bearing that the trucks' cabs face), `lane_m` (how far before the row they drive), `wall_m` (how far behind it the wall is that the forklifts come out of), `craft` (`container`, 9 m long, or `truck`), `forklifts`, `hours`, optional `loads` (its trucks come empty and are loaded) and `paint` (all of them `white`, `red`, `blue`, `green`, `yellow` or `orange`), and one ring at most of what the trucks drive on: `bare` earth or `paved` concrete, without trees or sheds. If a street runs between the wall and the row, forklifts wait for its traffic. Nothing in it says whose yard it is: say in `sources` what the picture shows and what is illustrative.
- `works`: what stands at a factory, a farm or a gravel yard. `things`, each with `kind` (`fan`, `vent`, `silo`, `crates`, `lamp`, `heap`, `bin` or `belt`), `at`, `bearing_deg`, `size_m` (along the bearing, across), `high_m`, optional `roof_m` (the height of the roof that it stands on), `paint` (`#rrggbb`), and `to` with `many` for a row of the same from `at` to `to` (not for a lamp); `parked` trucks; optional `bare` (a ring of trodden ground without trees), `gravel` (that ground is pale gravel), `haul` (a dump truck: `digger`, where its excavator stands and faces, `heap`, where that digs, some 6 m from it, `there`, the way from where it is loaded to where it stops, and `home`, which begins straight behind that, where it backs to and tips, and ends where `there` begins), `round` (the way somebody goes on foot, clear of roofs and things) and `hours` (when they do). A `belt` goes from `at`, `roof_m` up, to `to`, `high_m` up, and has no `many`. No field says what a place is for: put that in `sources`, with what is a guess.
- `tilled`: a list of fields, each with `ring`, `bearing_deg` (the way its strips run), `lies` (`plowed`, `harrowed` or `planted`: what it is like where nobody works) and `worked` for the ones that have tractors.
- `open`: open country. `fields`, each with `ring`, `bearing_deg`, `year` (a list of `{ "from": "MM-DD", "is": … }` in the order of the year: `plowed`, `harrowed`, `sprouts`, `crop`, `straw`, `lush`, `ripe`, `meadow`, `dry`, `golden`, `pale`, `corn` or `tassels`; the last goes on into the next year), and optional `cattle` and `egrets` (how many) and `palms` (where coconut palms stand, at most 60). Corn grows to its full height over the days that it is `corn`, so `tassels` always follows it; use both only where a source says that it is corn. A `golden` crop that gives way to `straw` is cut by harvesters on that very day; `dry` is a `meadow` in the months without rain. Each look lasts at least 11 days and gives way to another. Optional `gullies` and `tracks`, each with a `line` and `wide_m`, a gully's from uphill down, with at most 8 corners and with its trees. Fields of one file may not overlap. They need nothing in `greens.traced`: step 13 writes them as traced farmland, those that are only ever `meadow` or `dry` as grass, and none for those that are always `pale`, and a wall of trees on each side of a gully's bed. Step 14 leaves them out, as nothing in them lies along a road.
- Farm plots, their crews and the mapped surface keep out of all of them (`Grounds.taken`, `raster/grounds.ts`).

### Roads that aren't open yet, and power stations

Both go into the pack's `grounds/<slug>.json` and through step 16 into `<city>.grounds.json`.

- **`roads`**: a list, each with its `name`, `osm_ids`, `width_m` and `pieces` in order. A piece has a `line`, what it is `made` of so far (`concrete` or `earth`), `from`, the first year a satellite saw it, and `shut`, which of its ends (`start`, `end`) have a barrier. Leave a gap where nothing is built yet. Once the road opens and OpenStreetMap and the published tiles have it as a street, take it out here.
- **`station`**: `name`, `osm_id`, the fenced `yard`, the `gravel` in it, the middles of its `gates`, `frames` (OSM's `power=portal`: a post at each point), `buses` (the wires between them), `banks` (four corners round rows of capacitor racks), `transformers` (`at`, `bearing_deg`) and `height_m`.
- **`power_lines`**: `name`, `osm_id`, `kv`, `towers` one by one, `height_m` and how many `wires`. An end that is a frame of the station gets no pylon.
- Say in the sources' notes which heights and places are estimates.
- A road of `roads` may say which mapped streets it takes the place of (`replaces`, OSM way ids), and since when and how fast it is paved (`paving: { since, m_per_day }`), from its last point back.
- `rebuilt` is a mapped street that is rebuilt while traffic goes on: its `osm_id`, `width_m` from curb to curb, its two ends (`line`, first where they begin) and the days they begin and end (`since`, `until`). Step 16 takes its course from the map and adds what comes in from either side and, for every 24 m, how much room the houses leave beside it.
- `studs` are solar lights in mapped roads: the pieces that have them in the order one drives along them (`osm_ids`), how far they go (`length_m`), how far apart they are (`every_m`) and how wide the road is between the rows at its edges (`width_m`). `line` says roughly where they begin and end: step 16 goes along the pieces from its first point on and cuts them after `length_m`, and the map fetches the file for a view inside its box, so it has to reach round every bend. To move the lights to another part of the road, change `osm_ids` and `line`. Step 16 fails when a piece is missing, doesn't join the one before or has no light.

### Estates newer than any map

A pack file `grounds/<slug>.json` with an `estate`, for what was built since the picture that `seen_houses` reads, or with `overgrown` ground. They need `seen_houses`, because they ship in the same archive: step 04 makes features with ids `laid:…` of them (`lib/laid-estates.ts`), and step 18 writes these and the layer `sites` to `<city>.houses.pmtiles`. After a change to them run 04, 10, 12 to 15, 17 and 18.

- **`estate`**: `from`, the year of the first picture that has it; `sites`, the rings in which no older field or tree is left; `streets`, each a `line`, `width_m` and what it is `made` of; `rows` of houses; `halls`, each a `ring`, `height_m` and `roof`; and `yards`, each a `ring` with its `trucks` (`at`, `bearing_deg`).
- **A row** has the `line` along its middle, `deep_m` across all of it, `backs` (1, or 2 for two rows back to back), `house_m` (how long a roof is along it), `roof` (one of `ROOF_COLORS`), `height_m`, and `share` where the lots are still filling up: then so many of the houses are built, by dice.
- **A street's end** within 8 m of another street joins it, so traffic can drive in. What is mapped wins: a house on a mapped building is left out, and one that reaches into a street is trimmed, as with `open_buildings`.
- **`overgrown`**: the `ring` round streets that OpenStreetMap has but nobody built along, and `clear`, the ids of those that the grass hasn't taken. Give the place a `share` of 1 in `climate.crops.pastures` to have cattle there.
- Trace on several dates and shift each picture onto the map first: Sentinel-2 lay 8 m east and 4 m north of OpenStreetMap in Naga. At 10 m to a pixel a row is one strip, so say in the sources' notes that the single houses are made up, and state no name or purpose that the pictures can't show.
- When OpenStreetMap gets the place, take it out here once the published tiles have it.

### Building grounds

A pack file `grounds/<slug>.json` with a `site`: ground that was cleared to build on (SPEC §4 "Building grounds").

- `ring` (its outline), optional `osm_id`, and `from`, the first year it is bare.
- `regrown`, where grass came back: `from` what year, the `bare` patches that are left, and `hollows` of dark, wet ground, each a closed ring.
- `work`, only where somebody works. Leave it out if pictures show none. It has all that follows.
- `haul`: the middle of the trucks' track, from where they are loaded to where they tip. The last 30 m at either end have to be straight, with some 16 m free on one side to swing round. `push`: where to the bulldozer spreads it, at least 14 m off. `trucks`: 1 to 4. `digs`: more excavators, each `[where it stands, where it digs]`.
- `buildings`: each with `at` (its middle), `front_deg` (which way its yard is), `size_m`, `storeys`, `began` (a date) and `days`.
- `hours` of work. Say in the `sources`' notes what was seen and what is made up.

### Hot springs

A pack file `grounds/<slug>.json` with `springs` (`SpringsGround`). Step 16 puts them into `<city>.grounds.json`.

- `lawn` (the grass of the clearing), `decks` (paved ground), and `pools`, each with its `ring`, `heat_c`, `depth_m` and where its `steps` go in. Over 26 °C a pool steams, and the more the warmer it is.
- `paths` are the ways people go. The first begins at the gate, they meet at corners that they share, and one leads to the steps of each pool, which validation checks. Where a path crosses mapped water it needs a bridge. `bridges` are pairs of places from bank to bank.
- `lamps`, `trees` (place, height and crown), `hours` and, if a source has it, `from`.
- Keep real and made-up parts apart in the notes of `sources`.

### Paved yards

A pack file `grounds/<slug>.json` with `yards`: a `ring` each round ground where vehicles stand and drive and OpenStreetMap has nothing, such as a terminal's. Step 16 puts them into `<city>.grounds.json`, and the tile worker lays paving there and takes away the trees that the map has on it, today only. Leave out the trees that stand in it. One file for each place: the map fetches the grounds by the box round all that a file has.

### A garden with a maze, and a young forest

Both go into the pack's files the same way.

- **`garden`**: the `maze` (its middle `at`, `bearing_deg`, the way its columns run, with the way in at that end of the middle row, `cells` as columns and rows, `cell_m`), `paths` (the first one leads from the gate to the maze) and `path_m`, `beds` of flowers, an optional `playground` and the `hours` it is open. Which way the maze goes is made up from the file's id.
- **`forest`**: `name`, the `osm_id` of the wood on the map that it is instead of, its `ring`, `bearing_deg` of the rows, `rows_m` and `trees_m` between them, `dump_until` (the year the dump was closed), `planted` (by which year which share, row by row from the side to the right of the bearing), `seen` (the year of the newest picture) and the `gate`.

### Food places and dishes

City packs may add `dishes/<slug>.json`: `dish/<slug>` ID, localized name and description, origin (`local`, `regional`, `contested`, `elsewhere`, `unknown`), 3–5 sourced facts and sources. Local and regional origins are relative to the city pack; geographic names belong in curated text. Landmark `known_for` IDs must resolve within that city. Optional `signatures` and `pasalubong` items have a name, optional note and source index into the landmark's sources. Dish facts index their own sources.

A food landmark uses a surviving business OSM identity or an independently sourced present-day Point with `landmark/<slug>` identity. Shared-container footprints retain their identities. Step 04 admits Points against the territory, assigns subdivision metadata and generates shop POIs; duplicate OSM joins fail. Coordinate sources state placement uncertainty. Restaurant opening and brand-history dates belong in sourced facts; they do not date a current building. Dishes create search entries, never geographic tile features. Regenerate and publish the archive/search index together, then commit `tiles.lock.json`.
