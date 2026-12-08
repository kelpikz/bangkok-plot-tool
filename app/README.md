# Bangkok map

## Build the app

Use Node.js 22.12 or a later version. Run these commands from `app/`.

```powershell
npm ci
node scripts/convert-index.mjs
npm run build
```

The build writes the site to `dist/`. Serve this directory over HTTP or HTTPS.

Run `npm run typecheck` to check the TypeScript files. Run `node scripts/parity.mjs` to compare the search results with POC A2.

## Add the Protomaps fallback

The Bangkok Metropolitan Administration archive has 43.1 MB of tiles. To include the archive in the build, run these commands from `app/`.

```powershell
New-Item -ItemType Directory -Force public/tiles
Copy-Item ../pocs/data-probe/data/tiles/bma/bma.pmtiles public/tiles/bma.pmtiles
npm run build
```

To use an archive at a different URL, set `VITE_PMTILES_URL` before you build. For a different origin, configure CORS on the archive host.

The host must support HTTP byte range requests. For a valid `Range` request, return status `206 Partial Content` with the correct `Content-Range` header.

To test Protomaps, add `?basemap=protomaps` to the app URL.

## Browser requirements

Use a browser with WebGL 2. Use these browser versions or later versions.

| Browser | `Uint8Array.fromBase64` | `Promise.withResolvers` | Minimum for both |
| --- | ---: | ---: | ---: |
| Chrome | 140 | 119 | 140 |
| Edge | 140 | 119 | 140 |
| Firefox | 133 | 121 | 133 |
| Safari | 18.2 | 17.4 | 18.2 |

[Base64 browser support](https://caniuse.com/mdn-javascript_builtins_uint8array_frombase64) · [Promise browser support](https://caniuse.com/mdn-javascript_builtins_promise_withresolvers)

## Share the search data

If you share the search index files, keep the OpenStreetMap attribution and the ODbL licence with the index. Keep the files in `public/licences/` with the data. [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)

## Performance

This section tells you how to measure the speed of the page. Use it to find out if a change makes the page faster or slower.

The method is "hill climbing". Change one thing. Run the benchmark. Compare with the baseline. Keep the change only if the numbers get better.

There are two parts:

1. **In-app instruments** in `src/perf/`. They are off unless the URL has `?perf=1`.
2. **A headless runner** in `bench/`. It drives Microsoft Edge with `playwright-core` and writes a JSON result.

The runner does not start a dev server or a preview server. It serves `dist/` from disk with `page.route()`.

### Quick start

Run these commands from `app/`. Install the packages first with `npm ci`.

```powershell
npm run bench:record                      # one time: save the OpenFreeMap responses
npm run bench -- --label baseline         # build, then measure
# ... change the code ...
npm run bench -- --label my-change
npm run bench:compare                     # compare the last two results
```

| Command | What it does |
| --- | --- |
| `npm run bench` | Builds the app, then runs the benchmark. |
| `npm run bench:run` | Runs the benchmark on the existing `dist/`. |
| `npm run bench:record` | Deletes the network cache and records it again. Takes about 12 minutes. |
| `npm run bench:compare -- [base.json new.json] [--all]` | Compares two results. With no file names, it uses the last two. |
| `npm run bench:show -- [file.json] [--full]` | Prints a saved result again. |

The default run takes about 15 minutes. Use `--quick` for a fast check (about 5 minutes).

Close other heavy programs before you run. The machine may run many other agents. The runner records the machine load, and it shows the spread between repetitions. See "Noise" below.

### Use the instruments in your own browser

Add `?perf=1` to the URL. For example `http://localhost:5173/?perf=1`.

- A small panel shows FPS, frame time p95, the longest frame, long tasks in the last 10 seconds, and the JS heap. Use it to see jank live when you drag the map.
- Add `&hud=0` to hide the panel. The runner does this.
- `window.__perf` holds all the data. Try `__perf.marks` in the console.
- The marks also appear in the DevTools Performance panel, in the Timings track. The names start with `style`, `map`, `core`, `lazy` and `search`.

When `?perf=1` is missing, the instruments do nothing. They add no timers and no observers. The code only adds a few hundred bytes of checks.

The marks are:

| Mark | When it happens |
| --- | --- |
| `app:start` | The perf module starts. |
| `app:render` | React starts to render. |
| `style:fetched` | The basemap style arrives. |
| `map:style-load` | MapLibre finishes the style. |
| `map:first-tile` | The first vector tile data arrives. |
| `map:first-tile-frame` | The first frame that MapLibre draws after that. |
| `map:load` | The MapLibre `load` event. |
| `map:idle-first` | The first MapLibre `idle` event. |
| `core:ready` | The core search index is ready. |
| `lazy:start`, `lazy:ready` | The lazy index starts and finishes loading. |
| `search:request`, `search:response`, `search:render` | One search. The worker query time is saved with it. |

### What the runner measures

**Load** (fresh page, no cache):

- First contentful paint (FCP) and largest contentful paint (LCP). LCP does not count the map canvas. The LCP is a text block. Use "Map first frame with tiles" for the map.
- Map first frame with tiles, map `load`, and first `idle`.
- Core index ready.
- **Time to interactive (TTI).** The page is interactive when all three things are true:
  1. The map had its first `idle`.
  2. The core search index is ready.
  3. The main thread has no long task (more than 50 ms) for 1000 ms.

  TTI is the time when the last long task ended before that quiet window. If no long task comes after the first two conditions, TTI is the later of those two times.
- Total blocking time (TBT): the sum of the long-task time above 50 ms, from FCP to TTI.
- At TTI: CPU time of the main thread, script, layout, the renderer process, the GPU process and the browser process. Also the number of requests and the bytes sent.
- At TTI: JS heap of the page, of the search worker, and of the MapLibre workers. These numbers are taken after a forced garbage collection. Also the memory of the processes (private working set) and the GPU memory.

**Movement** (at zoom 12 and at zoom 16 in dense buildings near Asok):

- `drag`: a mouse drag. The pointer moves 60 times each second at 1000 px/s. The path goes left, up, left, down. It then holds still for 200 ms, so there is no inertia.
- `wheel`: 10 wheel notches in (25 each second), a pause, and 10 notches out. The zoom changes by about 1.5 levels.
- `fly`: `map.flyTo` over 3000 ms.

For each one, the runner records:

- **Frame time** is the time between two `requestAnimationFrame` callbacks. It shows p50, p95, p99 and the longest frame.
- **Dropped frames** is the share of missed 60 Hz frames. A 50 ms frame misses 2 frames.
- **Long tasks** (more than 50 ms), and **slow animation frames** from the Long Animation Frames API.
- **Input to frame** is the time from a pointer or wheel event until the main thread finishes the next frame. It does not include the GPU time.
- **Map renders per second** is how many frames MapLibre draws.
- **Idle after move end** is the time from the end of the movement until the map is idle (all tiles loaded and drawn).
- Main thread busy %, CPU cores used by the renderer process and by the GPU process.
- Memory after all the movement (shows growth).

**Search** (the 20 queries from `pocs/poc-a2-search/REPORT.md`):

- `search-core`: only the core index. The runner holds back `pois.bin`, so the lazy index never arrives.
- `search-lazy`: the lazy index load time, split into fetch plus unpack, and build. It also records the time of a query typed right after focus, while the lazy index loads. After the index is ready, it runs all 20 queries.
- **Key to render** is the time from the last key press until the result list is painted. It includes the 100 ms debounce in `SearchBox`. The result also lists the worker round trip, the worker query time and the render time.

### Test setup

- **Replay mode (default).** OpenFreeMap answers come from `bench/cache/`, not from the network. The runs are repeatable. Run `npm run bench:record` once. If a request is not in the cache, the runner fetches it, saves it, and counts a "cache miss". The result shows a warning. Record again to fix this.
- **`--live`.** Use the real network. The numbers are noisier.
- **Browser.** Edge in headless mode. The window is 1440 by 900, device scale factor 1, and the GPU is the real GPU. The runner saves the GPU name in the result. Use `--gpu swiftshader` for software rendering. Use `--headed` to see the window. Use `--dpr 2` for a sharp screen.
- **Profiles.** `net`: `none`, or `fast4g` (60 ms round trip, 9 Mbit/s, one shared pipe). `cpu`: 1x, or 4x slower main thread.
- **Default matrix.**

  | Group | Profiles |
  | --- | --- |
  | `load` | none/1x, fast4g/1x, none/4x |
  | `movement` | none/1x, none/4x |
  | `search` | none/1x |

- **Repetitions.** Each cell runs 5 times (the 4x cells run 3 times). One warm-up run comes first, and it is not counted. Each repetition uses a new page with an empty cache.
- **Build id.** A hash of every file in `dist/`. The same source gives the same id.

### Noise

The runner shows the noise, so you can decide if a change is real.

- Each cell shows the **median**, **min**, **max** and **IQR** (the middle half of the runs). Use the median, not the mean.
- Each repetition saves the machine CPU use, from a sample each second. The result also has the load before the run, and the busiest processes. The table shows the load range. A run with a load above 25% before the start gets a warning. Use `--wait-quiet 60` to wait up to 60 seconds for a quiet machine.
- Before each memory reading, the runner forces a garbage collection.
- `bench:compare` says a change is real only if it is bigger than the noise AND the min-max ranges of the two runs do not overlap. The noise is the larger of the two IQR values, 3% of the baseline, and a small fixed floor for the unit. A real change shows `better !` or `worse !`. A change that is beyond the noise but has overlapping ranges shows `maybe ?`. Run again before you trust a `maybe`.
- A cell with 3 repetitions (the 4x profile) has a weak IQR. Use `--n 5` for the 4x cells when you need more certainty.
- Compare two runs with the same build to see your own noise floor. They should show no change.

### Results

Each run writes `bench/results/<time>[-label].json`. It has the environment (machine, load, Edge version, GPU, build id and file sizes), the numbers of every repetition, and a summary. The terminal shows a short table. Add `--full` for all metrics.

### Chrome trace

Add `--trace`. After the normal runs, the runner does one more movement run with Chrome tracing. It saves `bench/results/<time>.movement.trace.json`. Open it in the Chrome DevTools Performance panel with "Load profile". The extra run is not part of the numbers.

### Options

| Option | Meaning |
| --- | --- |
| `--label name` | A name for the run. It is part of the file name. |
| `--n 5` | Repetitions for every cell. Default: 5, and 3 for the slow 4x cells. |
| `--quick` | 3 repetitions and only the none/1x profile. About 5 minutes. |
| `--only load,movement,search` | Run only these groups. |
| `--net none,fast4g`, `--cpu 1,4` | Keep only these profiles. |
| `--live` | Use the real network. |
| `--strict` | A cache miss fails the request. |
| `--no-warmup` | Skip the warm-up run. |
| `--trace` | Save a Chrome trace. |
| `--gpu swiftshader`, `--headed`, `--dpr 2` | Browser settings. |
| `--wait-quiet 60` | Wait for a quiet machine. |
| `--full` | Show all metrics in the table. |

Set `BENCH_EDGE` to use another browser path.

### What the runner cannot measure

- **CPU throttling slows the page main thread only.** The search worker and the MapLibre workers run at full speed. This is how Chrome works.
- **Network throttling is our own model** (delay plus a shared pipe). The runner applies it to every request that it serves. With `--live` the throttle uses Chrome's own network emulation for remote files.
- **GPU time.** CDP has no GPU timers. The runner shows the CPU use of the GPU process and the dedicated GPU memory (from the Windows GPU counters). Frame time shows GPU stalls only when they delay the main thread.
- **Frame time is not the screen refresh.** Headless Edge draws at 60 Hz. A 120 Hz screen can look different.
- **Input latency stops at the end of main-thread work.** It does not include the compositor and the display.
- **Worker CPU time.** CDP gives heap size for workers, but not CPU time. The process CPU of the renderer includes the workers.
- **Memory is the private working set** from Windows performance counters. It is not the same as the Task Manager "Commit" number.
- **The machine is shared.** Other programs change the CPU and the GPU load. The runner records this load but cannot remove it.
- The HUD and `?perf=1` add a small cost. All benchmark runs use `?perf=1`, so the baseline and the new run both have it.
