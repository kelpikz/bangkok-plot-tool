# Bangkok plot tool: decisions and work plan

Date: 2026-12-08. Owner: Ajitha.

This is the main document for the build. An agent reads it from top to bottom, then does the tasks in part 7, one at a time, in order. You do not need to read the chat history. If this file and an older file say different things, this file is correct.

## 1. How to use this file

1. Read parts 2 to 6 one time. They give the context for all tasks.
2. Go to part 7. Find the first task with the status **To do** or **Partly done**. Do only that task.
3. Each task has these parts: goal, background, what to build, what we rejected, inputs, "done when" checks and status.
4. When the "done when" checks pass:
   - Change the status of the task to **Done**.
   - Under "Result", write 2 to 5 lines: the files you changed, the check results and the numbers that the task asks for.
   - Go to the next task.
5. Do not start a task with the status **Open**. Ajitha must decide it first. Skip it and go to the next task.
6. If you are blocked, or you find a question that this file does not answer:
   - Add the question to part 9.
   - Use the simplest safe choice and write it under "Result", or skip the item and continue.

Status words:

| Status | Meaning |
| --- | --- |
| Done | Built and checked. Do not build it again. |
| Partly done | Some parts exist. The task lists what is missing. |
| To do | Decided. Build it as written. |
| Open | Not decided. Do not build it. |
| Later | Not in the current work. Do not build it. |

## 2. The product

The assignment is in `notes/brief.md`. In short:

- A property developer in Bangkok owns a plot of land. Before they pay an architect, they want to know what they can build: how big, how tall, and what it can look like.
- The rules are in many documents, often only in Thai. They change by zone.
- **The tool.** The user gives a plot and a building type, for example a condo. The tool shows:
  - the rules that apply, for example floor area ratio, open space, setbacks and height;
  - the 3D space that the building is allowed to fill (in this file: "the allowed space");
  - two or more designs that fit, each with a pass/fail checklist.
- **The brief also requires these:**
  - The plot can have any shape. The user draws it on a map.
  - Accurate: the allowed space follows the real plot outline, each rule visibly changes it, and the floor areas add up.
  - Real site: the plot is in 3D among the real buildings and roads.
  - Live: when the user changes the plot, the road or the building type, everything updates at once, with no page reload.
  - Finished: it runs smoothly on a normal laptop and looks good enough to show a client.
  - Everything runs in a browser.
  - One zone in Bangkok, done properly.
- **Deadline:** 2026-12-09 03:15 UTC. After that time the assignment server accepts no submission.
- **The submission document is Ajitha's work.** Do not write it, and do not write text for it.

**Study area.** The app works in the Silom / Sala Daeng area of Bangkok. The box is `SILOM_BOUNDS = [100.524, 13.715, 100.545, 13.732]` (west, south, east, north) in `app/src/plot/extent.ts`. The map and the search cover all of Bangkok. The plot tool works only inside this box.

## 3. Words used in this file

| Word | Meaning |
| --- | --- |
| BMA | Bangkok Metropolitan Administration: the city government. Also the area of the city. |
| DOL | Department of Lands. Its map has the land of each public road ("public ways"). |
| Plot | The piece of land that the user owns. |
| Frontage | A plot side that touches a road, and the length of that side. |
| Road width | The legal width: the distance between the land boundaries on the two sides of the road. It includes footpaths and ditches, not only the paved part. |
| Zone, city plan | The Bangkok land-use plan gives each area a zone code, for example ย.10 (residential) or พ.5 (commercial). The 2013 plan (B.E. 2556) is in force. The 2025 plan (B.E. 2568) is only a draft. |
| FAR | Floor area ratio. Maximum total floor area = FAR × plot area. |
| OSR | Open space ratio. Minimum open space = OSR % × total floor area. |
| Setback, gap | The minimum distance from the building to a line, for example a plot side or the centre of a road. |
| High-rise building | A building 23 m or taller. |
| Extra-large building | A building with a total floor area of 10,000 m² or more. |
| Road height rule (2:1) | At each point, the building height must be at most 2 × the horizontal distance to the far side of the road. This gives the allowed space a sloped face. |
| Allowed space | The 3D shape that the building must fit inside. All the rules together make it. |
| Design | A simple building shape inside the allowed space, for example a tower on a base. It has floor areas and a pass/fail checklist. |
| Floor slices | The allowed space or a design, drawn as one flat block for each floor. A slope becomes steps. |
| fill-extrusion | A MapLibre layer type. It draws a flat shape as a 3D block, from a base height to a top height. |
| PMTiles | One file that holds all the tiles of a map layer. The browser reads only the parts it needs, with HTTP range requests. |
| OSM | OpenStreetMap. Volunteers type building heights and floor counts into it. |
| Overture | Open map data. Its buildings come from OSM, Google, Microsoft and others. Release used: `2026-11-18.0`. |
| Google 2.5D | Google Open Buildings 2.5D Temporal: a grid of building heights that Google estimated from satellite photos. Date used: `2023_06_30`. |
| pos_med | For one building: the median of the Google 2.5D grid cells inside its outline that are higher than 0. |
| Rai, ngan, square wah | Thai area units. 1 rai = 4 ngan = 400 square wah = 1,600 m². 1 ngan = 400 m². 1 square wah = 4 m². |

## 4. What exists now

The project folder is `E:\Projects\generalistMachines`. It is **not** a git repository. Ask Ajitha before you run `git init`.

| Folder | What is in it | Can you change it? |
| --- | --- | --- |
| `app/` | The app. Another agent built it from `handoff.md` and later work. | Yes. Do all the work here. |
| `pocs/` | Small tests from the research, with their data and reports. | No. Copy what you need into `app/`. |
| `reports/`, `research_notes/` | The research reports. | No. |
| `notes/` | The brief, the rules research and the discussion pages. | No, unless Ajitha asks. |
| `handoff.md` | The plan for step 1 (flat map and search). It is done. | No. |

### What the app does now

The app uses MapLibre GL JS 6.21.0, React 19, Vite and TypeScript.

**Map and search (done, from `handoff.md`):**

- Background map: OpenFreeMap "liberty" style with a Thai font. The backup is the Protomaps file for the BMA area. To test the backup, add `?basemap=protomaps` to the URL.
- Search in Thai and English, in a Web Worker (`app/src/search/`).
- A 3D button (`app/src/App.tsx`). It tilts the map and turns on the layer `buildings-3d` (`app/src/map/MapController.ts`). This layer uses the heights in the background map (`render_height`, else 8 m). It does not use our own heights yet. Task 1 changes this.

**Plot tool (`app/src/plot/` and `app/src/map/PlotOverlay.ts`):**

- **Plot from a click.** The user clicks the map. The app suggests a plot:
  - a city block from `blocks.geojson`; or
  - for a block over 4,000 m², a smaller "lot" around the nearest building (`estimatePlot` in `inspect.ts`).

  These are estimates, not legal plots. The app says so.
- **Draw a plot.** The user clicks the corners (the app's own code, not a library).
- **Edit corners.** The user drags a corner, or selects it and uses the arrow keys.
- **Area.** The app shows the area in m² only.
- **Roads (`roads.ts`, `attachedRoads`).** The app finds by itself which roads touch the plot:
  1. It tests points every 1.5 m along each plot side, at most 3 m from a DOL road shape.
  2. It matches each point to a BMA road line.
  3. For each road it gives: the frontage length, the BMA width (`ROAD_WIDTH`), the DOL width (measured across the DOL road shape) and a warning when the two widths give different rule results.

  The road with the longest frontage is the "primary" road. The user can type the width to use, but only for the primary road.
- **Zoning.** The app finds the zone under the plot in the 2013 plan and in the 2025 draft. It shows FAR, OSR, the maximum floor area, the allowed uses for each building type, the FAR bonuses, the distance to the nearest station and the height-control areas.
- **Building rule checks.** `rules-silom.json` has 32 building-control rules, for example road setbacks, the road height rule, open space and high-rise access. The "Checks" tab tests them against values that the user types: floor area, height, setback and distance to the far road boundary.
- **Building types:** detached house, row house, condo / apartment, office, hotel, retail, warehouse, factory.
- **Notice:** "Reference only. Verify the legal plot boundary, road right-of-way, and applicable texts with BMA before relying on a result."

**Not built yet:**

- our own building heights;
- colours by height source;
- snapping;
- typed side lengths;
- Thai area units;
- red buildings on the plot;
- road data for each plot side;
- the allowed space;
- designs;
- export;
- the deploy notes.

### Data in the app

`app/public/plot/` holds data clipped to the study area. `app/scripts/build-plot-data.mjs` makes it from the POC data in `pocs/poc-z2-bma-zoning-data`, `pocs/poc-z4-real-zoning-map` and `pocs/poc-z5-road-width`.

| File | What it holds |
| --- | --- |
| `blocks.geojson` | City blocks, used for plot estimates. |
| `building-sites.geojson` | One point for each building, from the Protomaps file (`app/scripts/build-building-sites.mjs`). |
| `roads.geojson` | BMA road lines with `ROAD_WIDTH`. |
| `fallback-roads.geojson` | Other road lines, used where BMA has no road. |
| `public-ways.geojson` | DOL road shapes (public road land). Their edges are the road boundaries. |
| `zones-2556.geojson`, `zones-2568-draft.geojson` | Zone areas of the 2013 plan and the 2025 draft. |
| `height-control.geojson` | Areas with a special height limit. |
| `stations.geojson` | Rail stations. |
| `rules-silom.json` | The rule table: zones, uses, bonuses and building-control rules, with clause references. |

### How to check your work

Run these commands from `app/`:

1. `npm run typecheck`
2. `node scripts/plot-test.mjs`: unit tests for the plot code.
3. `npm run build`
4. `node scripts/plot-e2e.mjs`: browser test. It uses Microsoft Edge and serves `dist/` from disk.
5. `node scripts/plot-sweep.mjs`: clicks a grid of points in the study area and reports crashes and bad plots.
6. `npm run bench`: speed test. Use it before and after a change that affects drawing or the map. See `app/README.md`.

Do not start a dev server. If you need one, ask Ajitha to start it.

## 5. Data rule

- **You can use data that is already in the project**, in `pocs/` and `app/public/`. Copy it into `app/`. Do not change `pocs/`.
- **Do not download new data from outside sources**, for example the BMA map server, DOL, Google, Overture or OpenStreetMap. Ajitha gets all new data.
- If a task needs data that is not in the project:
  1. Build the feature with the data that exists, or with values that the user types.
  2. Add the data you need to part 8: the area, the fields and the format.

Building data that is already in `pocs/`:

| File | What it holds | Area it covers |
| --- | --- | --- |
| `pocs/data-probe/out/bma_buildings.parquet` (239 MB) | 3,019,555 Overture buildings: id, outline, height, floors. GeoParquet. | All of BMA |
| `pocs/data-probe/out/silom_buildings.geojson` | 3,146 Overture buildings: id, height, num_floors, names, class, source_datasets. | 100.525–100.541 E, 13.718–13.729 N |
| `pocs/building-heights/data/overture/silom_building_parts.geojson` | 448 Overture building parts: id, building_id, height, num_floors, names. No `min_height`. | 100.525–100.540 E, 13.719–13.729 N |
| `pocs/building-heights/data/google_25d/silom_2023.tif` | Google 2.5D heights, 2023-06-30. | 100.515–100.541 E, 13.717–13.729 N |
| `pocs/data-probe/data/tiles/bma/bma.pmtiles` (43.1 MB) | Protomaps background map for BMA. | All of BMA |

Both small Silom files do **not** cover the full study area. The east part (100.541–100.545 E) and the north and south edges are missing. Use `bma_buildings.parquet` for the outlines.

Python tools: `pocs/building-heights/.venv` has DuckDB, PyArrow, rasterio and Shapely. `pocs/data-probe/.venv` has DuckDB and PyArrow. You can run them. Do not change them.

## 6. Decisions for all tasks

**G1. Only static files in the browser.**
- No backend, no database, no API keys.
- Why: the brief requires that the tool runs in a browser. Static files are the simplest to host.

**G2. Map engine: MapLibre GL JS 6.21.0.**
- Rejected now: Cesium.
  - The Cesium engine is free. Only the Cesium ion service has limits, and this is non-commercial use, so the licence is not the problem.
  - We do not use it because it adds a second, larger engine. Its main gain is sun shadows, which are not needed now.
  - Look at Cesium again only if it gives a clear advantage.
- Later, maybe: a 3D drawing tool on top of MapLibre, for example a three.js custom layer, for the see-through allowed space. Task 7 decides when.

**G3. Background map.**
- OpenFreeMap "liberty" style with the Thai changes. The backup is the Protomaps BMA file.
- This is done. Do not change it.

**G4. App: React, Vite and TypeScript.**
- Keep the map code in the map classes (`app/src/map/`), not in React components.
- Pin exact package versions.

**G5. Search.**
- Keep the search from step 1. No change.

**G6. Hosting: Ajitha's own server (VPS).**
- The app is static files over HTTPS.
- The web server must support HTTP range requests (status 206) for PMTiles files. nginx and Caddy do this by default.
- The links must open without a sign-in.
- Ajitha uploads the files. You do not deploy.

**G7. Credits.**
- Show the credits for all data sources on screen: OpenStreetMap, Overture, Google Open Buildings, OpenFreeMap, Protomaps, BMA and DOL.
- BMA data has no licence. Credit BMA, and keep the "reference only" notice.

**G8. Live and smooth.**
- Every change of plot, road width or building type updates the results at once.
- If a calculation makes the map stop for more than about 50 ms, move it to a Web Worker.

**G9. Simple English.**
- Use short, simple sentences in all text that people read.

## 7. Tasks, in order

### Task 1. Our own building heights in the study area

Status: **To do**. Plan steps 4, 5 and 6.

**Goal**
- Give each building in and near the study area a height and a "height source".
- Show these buildings in 3D instead of the background map's buildings.

**Background**
- The brief wants the plot in 3D among the real buildings.
- The background map's heights come from OSM only. Most Bangkok buildings have no OSM height, so they show as 8 m blocks.
- We tested the sources in `pocs/building-heights/REPORT.md`:
  - **OSM / Overture typed height.** Very accurate: in the test, MahaNakhon was within 1 m. Only about 1 % of buildings have one. With building parts, the error on 11 towers was 0.24 m on average.
  - **Floors × 3.2 m.** About 28 % of Silom buildings have a floor count.
  - **Google 2.5D (pos_med).** It covers about 98 % of buildings. For low buildings (1 to 4 floors) it is about 3.6 m wrong on average. It cannot see more than about 95 to 100 m, so towers look too short. It misses buildings made after mid-2023.
- **Known problem, not a bug:** Park Silom (204 m, finished in 2023) has no typed height, so it shows at about 35 m. The tall-tower list in "Later" fixes this.

**What to build**
1. Use this order for each building. Take the first source that gives a height:
   1. **`osm_height`:** the typed height from Overture. If the building has building parts, its height is the height of its highest part. Do not use the typed height if the building also has a floor count and height ÷ floors is less than 1.8 m or more than 8.0 m.
   2. **`osm_floors`:** number of floors × 3.2 m.
   3. **`google`:** pos_med from the Google 2.5D grid.
   4. **`area_default`:** a value from the outline area:

      | Outline area | Height |
      | --- | --- |
      | Less than 80 m² | 4.5 m |
      | 80 to 250 m² | 7.5 m |
      | 250 to 800 m² | 12 m |
      | 800 m² or more | 20 m |

2. Do not use GHS-OBAT. It made small houses about 18 m too tall.
3. **Area:** the study area plus a margin of about 300 m, so that the plot's neighbours at the edge show too.
   - Outlines: `bma_buildings.parquet`.
   - Parts: `silom_building_parts.geojson`.
   - Google heights: `silom_2023.tif`.

   Where the Google file has no data, use `area_default`, and add the missing area to part 8.
4. Write a build script in `app/scripts/`. It writes one building file into `app/public/`. You can reuse code from `pocs/building-heights/scripts/eval_google_and_ms.py` (`sample_google_25d`) and from `pocs/data-probe/scripts/`.
5. Each feature has these properties:
   - a stable numeric `id`;
   - `height`;
   - `min_height` (from the part if the data has one, else 0);
   - `height_src` (`osm_height`, `osm_floors`, `google` or `area_default`);
   - `num_floors` and `name` when they are known;
   - for parts, the `building_id` of the parent.
6. **File format.** For this study area, one GeoJSON file is acceptable. It has only a few thousand buildings. Use `promoteId`, so that the app can colour or hide one building by `id` with feature state. The full-BMA file (later) is PMTiles.
7. **In 3D.**
   - Draw our buildings with fill-extrusion. If a building has parts, draw the parts, not the parent outline.
   - Outside our area, keep the background map's buildings.
   - Hide the background map's buildings inside our area, so that no building shows two times. For example, use a `within` filter with the area polygon.
8. Add the credits: Overture (ODbL) and Google Open Buildings (CC BY 4.0).

**What we rejected**
- Overture's ready-made building tiles: they do not have our heights.
- One large file with all BMA buildings: too large for a browser.

**Inputs**
- The files in part 5.

**Done when**
- [ ] The building file exists and each feature has the properties in item 5.
- [ ] The script prints the number of buildings for each `height_src`. Write the numbers under "Result".
- [ ] These towers are within 5 m of the correct height:
  - King Power MahaNakhon: 314 m;
  - Empire Tower: 226.8 m;
  - Bangkok Bank head office, Silom: 134 m.
- [ ] In 3D, the study area shows our buildings. Outside it, the background map's buildings show. No building shows two times at the edge.
- [ ] The file size is written under "Result".
- [ ] The checks in part 4 pass. The bench result is not worse than before.

**Result:** (write here)

---

### Task 2. Colours by height source, and a building popup

Status: **To do**. Plan step 5. This task needs Task 1.

**Goal**
- The user can see where each height comes from, and how much to trust it.

**What to build**
1. A switch "Colour by height source". It is off by default.
2. When the switch is on:
   - each building has a colour for its `height_src`, in 2D and in 3D;
   - a legend shows the four colours with plain names:
     - "Height typed by a person" (`osm_height`);
     - "Floors × 3.2 m" (`osm_floors`);
     - "Estimated from satellite photos, 2023" (`google`);
     - "Guess from outline size" (`area_default`).

   Use colours that people with colour blindness can tell apart.
3. A click on a building shows a small popup:
   - its height in m;
   - the source, in the plain words above;
   - the number of floors and the name, if known.

   The click must not start or change a plot while the user draws or edits.

**Done when**
- [ ] The switch, the legend and the popup work in 2D and in 3D.
- [ ] The checks in part 4 pass.

**Result:** (write here)

---

### Task 3. Better plot input: snapping, typed side lengths, Thai area units

Status: **To do**. Plan step 8. Snapping to buildings needs Task 1.

**Goal**
- The plot on the map is as close as possible to the real plot on the land papers.

**Background**
- There is no open data with official land plots. The DOL plot website (LandsMaps) has no free download or connection. So the user draws the plot by hand.
- Thai land papers (title deeds and survey papers) give the side lengths and the area in rai, ngan and square wah.

**What to build**
1. **Snapping.** While the user adds a corner or drags a corner:
   - the corner snaps to a nearby building corner (from the Task 1 file);
   - or it snaps to a nearby road edge (a corner or an edge of a shape in `public-ways.geojson`).
   - Snap distance: about 10 screen pixels.
   - Order: building corner, then road-shape corner, then road-shape edge.
   - Show a small marker when a corner snaps.
   - The user holds Alt to stop snapping. Corner moves with the arrow keys do not snap.
2. **Typed side lengths.**
   - Show a table of the plot sides: side number, drawn length and an input for the typed length. Side 1 goes from corner 1 to corner 2.
   - When the user applies the typed lengths:
     1. Keep the direction of each side from the drawing.
     2. Keep corner 1 where it is.
     3. Place the corners one after the other, with the typed lengths.
     4. The last side closes the shape back to corner 1.
   - Show the calculated length of the last side, its typed length and the difference.
   - One click undoes the typed lengths.
   - Lengths alone do not fix a shape. That is why the app keeps the directions from the drawing.
3. **Area in Thai units.**
   - Show the plot area in m² and in rai, ngan and square wah, for example "1 rai 3 ngan 50 sq wah". The user can then compare it with the title deed.
4. Keep the app's own drawing code. The older plan named the library terra-draw. Do not add it.

**What we rejected**
- **Official land plots.** No open source exists. Later, only if open data appears.
- **Upload of a land surveyor's drawing file, and a link to LandsMaps.** These are later.

**Done when**
- [ ] Unit tests for the area conversion:
  - 1,600 m² = 1 rai 0 ngan 0 sq wah;
  - 3,000 m² = 1 rai 3 ngan 50 sq wah;
  - 401 m² = 0 rai 1 ngan 0.25 sq wah.
- [ ] Unit tests for typed lengths:
  - a drawn 40 × 25 m rectangle with the typed lengths 40, 25 and 40 closes with a difference of 0;
  - a skewed plot shows the correct difference.
- [ ] Snapping works in the browser test, and Alt turns it off.
- [ ] The checks in part 4 pass.

**Result:** (write here)

---

### Task 4. Buildings on the plot turn red

Status: **To do**. Plan step 9. This task needs Task 1.

**Goal**
- The user sees which existing buildings the new building replaces.

**Background**
- The first plan was to hide the buildings on the plot. Ajitha changed it: the buildings turn red and stay visible.
- A test hid every building that touched the plot. It removed whole neighbouring buildings. So we use the "more than half" rule.

**What to build**
1. A building is "on the plot" if more than half of its outline area is inside the plot. For a building with parts, use the parent outline, and make all its parts red.
2. Buildings on the plot are red in 2D and in 3D. Use feature state by `id`.
3. They stay visible while the user draws and edits the plot.
4. The red set updates while the user drags a corner, with no visible delay. Limit how often it runs, if necessary.
5. Use `polyclip-ts` for the overlap. It is already in the app.

**Open detail (do not build yet).** When the app shows a design (Task 7), do the red buildings hide? Proposal: yes, with a switch to show them again. Ajitha must confirm.

**What we rejected**
- **Cut buildings exactly at the plot line.** Later.
- **"Keep" or "demolish" for each building.** Later.

**Done when**
- [ ] A test plot over a known building makes it red.
- [ ] A building with less than half of its area inside the plot stays normal.
- [ ] Corner drags stay smooth.
- [ ] The checks in part 4 pass.

**Result:** (write here)

---

### Task 5. The roads on each plot side, and the road widths

Status: **Partly done**. Plan step 10.

**Goal**
- The rules know which plot sides face which road, and the width of each road.
- This includes corner plots with two roads.

**Background**
- In Bangkok, road width controls a lot: the road setback, the road height rule, and whether a high-rise is allowed at all. A wrong width gives wrong rules.
- `pocs/poc-z5-road-width/REPORT.md` tested the road data:
  - The BMA road data has a width field (`ROAD_WIDTH`).
  - The DOL road shapes (`BMA_Property2566` layer 7, `PBW_TYPE = 1`) give a second value, measured across the shape.
  - The two values differed by 0.80 m (median).
  - For 30 % of the roads, the two values gave a different rule result.
  - OSM lane counts are not usable: two-lane roads were 7 to 15 m wide.
- **What exists now:**
  - `attachedRoads` in `app/src/plot/roads.ts` finds the roads that touch the plot. It gives the BMA width and the DOL width for each road, and it marks class conflicts and nearby duplicate records.
  - The "Road" tab shows them.
  - The user can type a width only for the primary road.
  - The rule checks use only the primary road.

**What to build (the missing parts)**
1. **Data for each side.**
   - For each side of the plot outline, give the road that it faces (or none) and the length that touches the road.
   - Task 6 and Task 7 need this, because each side gets its own gap.
   - On the map, show the road sides as a thick line in a road colour, with the road name.
2. **Corner plots.**
   - When two or more roads touch the plot, show a width input for each road, not only the primary road.
   - Mark the widest road. The road height rule uses it at a corner (see Task 7).
3. **Suggested width.**
   - The suggestion is the BMA width. If there is no BMA width, use the DOL width.
   - Show the source next to the value.
   - The user accepts the suggestion with one click, or types another value.
   - Until the user does one of these, show "Width not checked" next to the results that use this width.
4. **Warnings for each road.** Show a warning when:
   - there is no width;
   - a width is 0 or less, or more than 100 m;
   - the BMA and DOL widths differ by more than 2 m;
   - the two widths give a different rule result (this warning exists now);
   - nearby BMA records for the same road have different widths.
5. Do not use lane counts.

**Inputs**
- `roads.geojson`, `public-ways.geojson` and `fallback-roads.geojson` in `app/public/plot/`.

**Done when**
- [ ] `plot-test` has a corner plot at a junction of two roads with different widths (for example, Silom Road and Convent Road). It returns two roads, and the sides are matched to the correct roads.
- [ ] Each warning has a test.
- [ ] `plot-sweep` reports no new crashes.
- [ ] The checks in part 4 pass.

**Result:** (write here)

---

### Task 6. Shape maths for the gaps

Status: **Open**. Plan step 12. Ajitha must choose the method. Do not build it until then.

**Goal**
- Calculate the part of each floor where the building is allowed: the plot minus the required gaps from each side and road.

**Background**
- Each plot side can need a different gap. For example: a road side with 6 m from the road centre, and the other sides with 3 m. Real plots have odd shapes: L-shapes, short sides, curved sides.
- There are two demos. Open them in a browser:
  - `notes/plot-gaps-demo.html`: 2D, with 9 plot shapes and 3 methods. It uses Clipper (`clipper-lib` 6.4.2).
  - `notes/plot-gaps-3d.html`: the same shapes as floors in 3D, with the road slope. It uses three.js and Clipper.
- The three methods:
  1. **One gap everywhere.** Shrink the plot by the largest gap on all sides. Simple, but it loses a lot of area.
  2. **Sharp corners.** Move each side inward by its own gap and keep sharp corners. Broke no rule in the demo. It lost a little area at inner corners, and more where a side bends only a little.
  3. **Exact distance.** The plot minus a round-ended band of the right width along each side. It never broke a rule and never lost area. Inner corners come out round.

**Proposal (not decided)**
- Use exact distance.
- Open question for an architect: does the city accept round inner corners? If not, use sharp corners.

**Inputs when decided**
- The plot (Task 3), the road for each side and the widths (Task 5), and the gap rules (Task 7).

**Done when (after the decision)**
- [ ] One function returns the allowed outline for a plot, the gap of each side and a height class.
- [ ] It passes the 9 demo shapes with no rule broken.
- [ ] It runs in a Web Worker if it is slow.

**Result:** (write here)

---

### Task 7. The allowed space and the designs

Status: **Open**.
- Decided: build all the items in the list below.
- Not decided: the order, and which items to finish before the deadline. Ajitha must confirm. Do not start until then.

**Goal**
- This is the main output of the brief: the allowed space, two or more designs, and a pass/fail checklist for each design, in 3D, live.

**Items to build (all decided):**

1. The allowed space for the selected plot, road and building type, made from all the rules below.
2. Two or more design types inside the allowed space, for example a tower on a base, a slab or an L-shape. Each one has:
   - the floor area of each floor and the total floor area;
   - a rough count of flats (for a condo);
   - a pass/fail checklist.

   No detailed floor plans. That is the architect's job.
3. A label for each face of the allowed space that names the rule that makes it, for example "slope from the road height rule".
4. A smooth, see-through allowed space with clear edges. This needs a 3D drawing tool on top of MapLibre, for example a three.js custom layer (see G2).
5. A sun and shadow study for the new building.
6. Export files that architects' programs can open. The file format is not decided. Ask Ajitha.

**Proposed order (not decided):**

1. Items 1 and 2 as floor slices with MapLibre fill-extrusion. The brief requires these, and the floor areas add up exactly.
2. Item 3.
3. Item 4.
4. Item 6.
5. Item 5, after the deadline.

**The rules that make the allowed space.** Details and clause references are in `notes/research/02-building-control.md` and `rules-silom.json`.

| Rule | Value | Source |
| --- | --- | --- |
| Road setback, road under 6 m | 3 m from the road centre line | MR 55 cl. 41, Bangkok cl. 50 |
| Road setback, road under 10 m (for the building classes in the clause, which include large buildings) | 6 m from the road centre line | MR 55 cl. 41 ¶2(1), Bangkok cl. 50 ¶2(1) |
| Road setback, road 10 to 20 m | 10 % of the road width, from the road boundary | MR 55 cl. 41 ¶2(2) |
| Road setback, road over 20 m | 2 m from the road boundary | MR 55 cl. 41 ¶2(3) |
| Side and rear gap, walls with windows or balconies, building 9 m or lower | 2 m | MR 55 cl. 50(1) |
| Side and rear gap, building over 9 m and under 23 m | 3 m | MR 55 cl. 50(2) |
| High-rise (23 m or taller) or extra-large building | 6 m from all plot boundaries and roads | MR 33 cl. 4 |
| Bangkok clearance around the building | 1 m if 15 m or lower, 2 m if over 15 m | Bangkok cl. 55 |
| Road height rule | Height at each point ≤ 2 × the horizontal distance to the far boundary of the nearest road | MR 55 cl. 44, Bangkok cl. 49 |
| Corner of two roads of different widths | Use the far boundary of the wider road. The building length along the narrower road must be 60 m or less. | MR 55 cl. 46 |
| Plot between two roads, 60 m apart or less | Use the wider road | MR 55 cl. 45 |
| Road corner | Cut the corner by 4 m or more. No wall or building part in the cut. | MR 55 cl. 5, Bangkok cl. 51 |
| Floor area | Total floor area ≤ FAR × plot area | Zone, `rules-silom.json` |
| Open space | Open space ≥ OSR % × total floor area | Zone, `rules-silom.json` |
| High-rise access | 12 m or more of frontage. Road 10 m or wider for 30,000 m² or less; 18 m or wider above 30,000 m². | MR 33 cl. 2 (MR 50 cl. 5) |

**Important points**
- **The gaps depend on the height of the whole building, not of each floor.** A 30 m building needs 6 m on all sides, also at ground level. So:
  - make one allowed space for each height class: up to 9 m, over 9 m and under 23 m, and 23 m or more;
  - each design uses the allowed space of its own height class.
- **Assume that all walls have windows.** A blank wall can be closer to the boundary, but that is a detail for the architect.
- **The road setback for roads under 10 m is measured from the road centre line.** If the plot side is on the road boundary, the gap from the plot side is 6 m minus half the road width.
- **The road height rule measures to the far boundary of the road.** If the plot side is on the near boundary, the limit at a distance d from the plot side is 2 × (road width + d).
- **Floor height:** use 3.2 m as a setting that the user can change. This is the same value as in Task 1.
- **The checklist for each design lists each rule with pass or fail and the numbers,** for example "Total floor area 12,400 m² ≤ 12,800 m² (FAR 8 × 1,600 m²): pass".

**Inputs**
- Task 5 (roads for each side), Task 6 (shape maths), the zone and the rules (exist now) and Task 4 (red buildings).

**Done when (after the decision)**
- Ajitha confirms the order, and then this part gets its checks.

**Result:** (write here)

---

### Task 8. Prepare the files for Ajitha's server

Status: **To do**. Plan step 14. Do this task last, or when Ajitha asks.

**Goal**
- Ajitha can upload `app/dist/` to the VPS, and the app works there.

**What to build**
1. Make sure that `npm run build` puts all the files that the app needs into `dist/`: fonts, search index, plot data and the building file.
2. Add a section "Deploy to a server" to `app/README.md`:
   - The server sends static files over HTTPS.
   - It supports range requests (status 206) for `.pmtiles` files.
   - It uses the correct file types for `.pmtiles`, `.bin` and `.geojson`.
   - The links open without a sign-in.
   - Give a short example for nginx and for Caddy.
3. Do not deploy, and do not ask for server access.

**Done when**
- [ ] The README section exists.
- [ ] The build passes.
- [ ] The size of `dist/` is written under "Result".

**Result:** (write here)

---

### Later (do not build now)

These came up in the discussion. They are not in the current work.

- **Height errors.** When we build the full site, measure how wrong the heights are, and how much that changes the result.
- **Heights for all of Bangkok** as our own PMTiles file, with Google 2.5D for all of BMA. This waits for the data in part 8.
- **A hand-checked list of the tall towers,** with heights from public lists. Check the licence of each list first.
- **A rebuild of the building file every month,** and more facts for each building (use, name, source of each fact).
- **Cut buildings exactly at the plot line,** and let the user choose "keep" or "demolish" for each building.
- **Official land plots,** if open data appears. **Upload of a surveyor's drawing file. A link to LandsMaps.**
- **A road measure tool on satellite photos.** Most photo layers cost money.
- **Cesium,** only if it gives a clear advantage (see G2).
- **Tests on 100 or more plot shapes. A Thai architect checks 10 to 20 results** (costs money).

## 8. Data requests for Ajitha

Add new requests here. Do not download the data yourself.

1. **Google 2.5D for the full study area.**
   - The file in the project covers only 100.515–100.541 E, 13.717–13.729 N. The study area is 100.524–100.545 E, 13.715–13.732 N.
   - The source tile address is in `pocs/building-heights/scripts/clip_google_25d.py`.
2. **Overture building parts for the full study area.** The file in the project covers only 100.525–100.540 E, 13.719–13.729 N.
3. **Later:** Google 2.5D and Overture building parts for all of BMA, for the full-city building file.

## 9. Questions for Ajitha

Add new questions here.

1. **Task 7:** what is the order of the items, and which ones must be done before the deadline?
2. **Task 6:** which method: exact distance (proposal) or sharp corners?
3. **Task 4:** when a design shows, do the red buildings hide, with a switch to show them again?
4. **Task 7:** which export file format?

## 10. Reference files

| File | What it holds |
| --- | --- |
| `notes/brief.md` | The assignment. |
| `handoff.md` | Step 1: the flat map with search. Done. |
| `notes/map-plan-discussion.html` | The full discussion of the 14 plan steps, with Ajitha's notes. |
| `notes/plot-gaps-demo.html`, `notes/plot-gaps-3d.html` | The gap calculation demos (Task 6). |
| `notes/research/02-building-control.md` | The building rules, with clause references. |
| `notes/research/01-bangkok-city-plan.md` | The city plan and the zones. |
| `reports/Bangkok 3D map data and tools.md` | The research on maps and data. |
| `reports/Bangkok zoning data and overlay.md` | The research on zoning data and road data. |
| `pocs/building-heights/REPORT.md` | The test of the height sources. |
| `pocs/poc-z5-road-width/REPORT.md` | The test of the road widths. |
| `pocs/data-probe/RESULTS.md` | The data downloads and the tools used. |
| `app/README.md` | How to build, test and measure the app. |

## Plan steps and tasks

The discussion page uses 14 plan steps. This table shows where each one is in this file.

| Step | Topic | Here |
| --- | --- | --- |
| 1 | Server or only files | G1 |
| 2 | Map engine | G2 |
| 3 | Background map | G3 |
| 4, 5, 6 | Building outlines, heights, building file | Tasks 1 and 2 |
| 7 | Search | G5 |
| 8 | Plot input | Task 3 |
| 9 | Buildings on the plot | Task 4 |
| 10 | Road and width | Task 5 |
| 11 | Allowed space and designs | Task 7 |
| 12 | Shape maths | Task 6 |
| 13 | Side panel tool | G4 (React) |
| 14 | Hosting | G6 and Task 8 |
