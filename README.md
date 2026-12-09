# Bangkok Plot Tool

Bangkok Plot Tool is a browser app for early-stage development feasibility. Select a site on the Bangkok map to estimate how much you can build, see the 3D building envelope, and compare concept designs against the rules the app models.

## Run locally

Use Node.js 22.12 or later and a browser with WebGL 2. The repository includes the basemap, search indexes, and plot data. The app runs without a backend or API key.

```sh
cd app
npm ci
npx vite
```

Open `http://localhost:5173` or the URL that Vite prints. The default Protomaps basemap reads tiles from the bundled archive and fetches fonts and sprites over the network.

## Explore a site

1. Search for a place in Thai or English, or click **Zoom to study area**. Click inside the dashed outline to select a plot. You can also use **Draw a plot** to mark your own boundary or **Combine plots** to join adjacent plots.
2. In **Site & road**, review the plot area, road frontage, and estimated road width. Enter the known width if you have it.
3. In **Building**, choose a use and compare generated designs or adjust the building manually. Use **View in 3D** to see the massing in context. The building envelope shows where height and setback limits apply.
4. In **Rules & checks**, review floor area ratio, open space, land use, and the other modeled constraints. Use the plan switch to compare the 2013 plan with the draft.

Plot coverage follows the dashed outline on the map. Some outlines and road widths are estimates. Use the results for early feasibility and confirm the legal boundary, road right-of-way, and applicable rules before relying on them.

## Build and preview

From `app/`, build the static site and preview it locally.

```sh
npm run build
npx vite preview
```

The build writes to `app/dist/`. For hosting, serve that directory over HTTP or HTTPS and support byte-range requests for the `.pmtiles` archive. A successful range request returns `206 Partial Content` with a `Content-Range` header.

## Repository guide

- `app/src/` contains the React, TypeScript, and MapLibre app, including the rules engine and building design generator.
- `app/public/` contains the map, search, and plot data that ship with the app. The map and **Data licences** panel show attributions. [Data licence files](app/public/licences/)
- `app/scripts/` contains data preparation and validation scripts. `app/bench/` contains the browser benchmark. [Benchmark guide](app/README.md#performance)
- `pocs/` contains the prototypes. `reports/` and `research_notes/` contain the work on [Bangkok map data](reports/Bangkok%203D%20map%20data%20and%20tools.md) and [zoning overlays](reports/Bangkok%20zoning%20data%20and%20overlay.md).
