# @atlas/data

The data pipeline behind `pnpm data:build`. See [`docs/DATA.md`](../../docs/DATA.md) for the full design.

The pipeline is city-agnostic. It reads each city pack from `packages/content/cities/<slug>/` and validates every pack before running.

```
pnpm data:build                              # every registered city
pnpm data:build -- --city naga               # one city
pnpm data:build -- --city naga --offline     # cached downloads only
pnpm data:build -- --city naga --refresh     # download OSM and Overture data again (saved copies are otherwise kept)
pnpm data:build -- --city naga --from 03     # rerun from a step (earlier outputs must exist)
```

| Step | Does |
|---|---|
| `01-fetch` | Look up the boundary relation (must match exactly one), then download OSM for the buffered boundary bbox, the region's low-detail layers (per region part), the Copernicus DEM GLO-90 tiles for the region, (with `climate.runoff`) the GLO-30 tiles for the detail bbox, and (with `open_buildings`) Overture's buildings that OSM lacks into `raw/<city>/`, clipped to the region. Downloads are kept until `--refresh`; a saved larger area answers a smaller one. |
| `02-convert` | OSM → GeoJSON (`osmtogeojson`); derive the sea (from the coastline), province label points, and terrain bands (from the DEM); derive the boundary bbox, region bounds, default view (the `focus` feature, else the boundary centroid), and attribution |
| `03-normalize` | Map OSM tags to atlas classes, tile layers, and zoom bands, and compute heights, widths, ids, OSM dates, and subdivisions (mapped boundaries, else approximate areas from `place` nodes) |
| `04-merge-content` | Join landmarks by `osm_id`, add plan-view parts from `plans/`, merge landcover and site details, place cemetery rows around reserved obstacles, then fill in the `open_buildings` OSM lacks; write `<city>.art.json` from `art/` and stage the detail-layout fingerprints |
| `05-tiles` | Build `<city>.pmtiles` (z6–z16) with tippecanoe, and publish it with `<city>.meta.json`, `<city>.subdivisions.json` and the smoke-only `<city>.detail-layouts.json` in `apps/web/public/tiles/` |
| `06-search-index` | Build `<city>.search-index.json`: entries plus a serialized MiniSearch index |
| `07-processions` | Bake optional event routes, widths and ground permissions into `<city>.processions.json` |
| `08-emergency` | Bake optional `<city>.emergency.json`: the main directed road SCC, contracted source chains, hospital/station curb terminals and thinned building targets; validate and enforce 32 KiB gzip |
| `09-relief` | For a pack with `climate.mountain`, bake `<city>.relief.json`: the DEM averaged onto cells of about 230 m. Needs only `<city>.meta.json` and the saved DEM tiles, so `--offline --from 09` runs it alone |
| `10-runoff` | Bake optional `<city>.runoff.json`: which way hard rain runs down each street by the GLO-30 heights, how much ground drains through it, and where it leaves for a river, a creek or low land; validate and enforce 60 KiB gzip |
| `11-silt` | For a pack with `climate.mountain.rain`, bake `<city>.silt.json`: the rivers and creeks that come from the mountain, down to where they leave the map. Needs step 02's OSM data in `build/` and `<city>.relief.json` |

`raw/` and `build/` are gitignored. Never hand-edit generated tiles.

## Publishing and fetching tiles

The generated files are gitignored too. `pnpm data:publish -- --city <slug>` uploads them as a GitHub release and writes the city pack's `tiles.lock.json` (commit it); `pnpm data:fetch` downloads the locked files that are missing, checking their hashes, and runs before every web build. See [`docs/DATA.md`](../../docs/DATA.md) §9.

Overpass: the public instances are tried in turn, with backoff when they are busy (HTTP 429/5xx). One that answers HTTP 500 or can't be reached is skipped for the rest of the run. Set `OVERPASS_URL` to pin one.

## First-seen years

`pnpm data:first-seen [-- --city <slug>] [--offline]` writes the city pack's `history/first-seen.json`: the buildings that Google's [Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal) pictures (one a year, 2016–2023, CC BY 4.0) first show after 2016. The year timeline hides each until then. Commit the file, and run the command again after publishing new tiles, since it names buildings by the ids in `<city>.pmtiles`.

- **Download:** only the presence band over the city's buildings, at 1 m (about four minutes for Naga). Each year is saved in `raw/<city>/open-buildings-temporal/` and reused; `--offline` uses only those.
- **Shift:** each year's picture is off by 1 to 10 m against the map, by a different amount in each year and part of the city. The command measures that per 1 km block from the footprints and reads each building where that year's picture has it.
- **Rule:** a building is listed only when one step splits its years into clearly absent and clearly present (thresholds in `scripts/lib/first-seen.ts`). Flickering, faint and blurred-together ones are counted as `unseen`, not listed, and so show from 2016. Buildings the map already dates, building parts and school or church grounds are skipped.
- **Meaning:** "first seen" is not "built in". A picture covers a whole year, so a house can appear a year late, and a new building on the site of an old one looks old.

## Built-up ground

`pnpm data:built-up [-- --city <slug>] [--offline]` writes the city pack's `history/built-up.json`: a grid of the ground that satellites measured as built-up by 1990 and by 2000. The year timeline draws the town on it in the years before `map_from`. Commit the file. It names no buildings, so new tiles need a new run only when the city's region changes.

- **Source:** GHS-BUILT-S R2023A by the European Commission's Joint Research Centre, CC BY 4.0. Credit: "Pesaresi, M.; Politis, P. (2023), GHS-BUILT-S R2023A, European Commission, Joint Research Centre, doi:[10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA](https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA)". It gives the square meters of roof in each 3 arc-second cell (about 90 m).
- **Download:** only the blocks over the region in `<city>.meta.json`, from JRC's public bucket (a few seconds). Each year is saved in `raw/<city>/ghs-built-s/` and reused while the region stays the same; `--offline` uses only those.
- **Rule:** a cell counts from the first year in which at least 10% of its ground is roofed. Empty rows and columns around the town are cut off. Only 1990 and 2000 are read: 1975 leaves out much of the old center, 1980, 1985, 1995, 2005 and 2010 are interpolated, and first-seen years take over from 2016.
- **Meaning:** "this ground was built-up by about 1990", never "built in 1990". New houses on ground that was already built-up look old, scattered rural houses are missed, and an empty cell does not mean that nobody lived there.

## Tests

`scripts/pipeline.test.ts` runs steps 02–04 on a small fixture extract (`scripts/__fixtures__/raw/`) with a fixture city, so it needs no network. `scripts/lib/lib.test.ts` covers the class mapping, date parsing, and bbox math.

## tippecanoe

Step 05 uses a native `tippecanoe` if it is on `PATH`. Otherwise it builds and runs the Docker image in [`docker/`](docker/Dockerfile) (tippecanoe 2.79.0), so on Windows you only need Docker Desktop running. The first run builds the image, which takes a few minutes. If Docker Desktop is installed but not running, the pipeline starts it with `docker desktop start`. If step 05 still fails, start Docker Desktop yourself and resume with `pnpm data:build -- --city <slug> --from 05`.

No GDAL is needed: the DEM GeoTIFFs are read with `geotiff` and contoured with `d3-contour` in Node.
