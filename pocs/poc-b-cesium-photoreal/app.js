(() => {
  const byId = id => document.getElementById(id);
  const status = byId('status');
  const C = window.Cesium;
  if (!C || !window.turf) {
    status.textContent = 'A required CDN library did not load. Check your internet connection.';
    return;
  }

  const bookmarks = [
    ['silom', 'MahaNakhon / Silom', 100.5283, 13.7234],
    ['siam-paragon', 'Siam Paragon', 100.5348, 13.7462],
    ['wat-arun', 'Wat Arun', 100.4889, 13.7437],
    ['grand-palace', 'Grand Palace', 100.4913, 13.7500],
    ['chatuchak', 'Chatuchak Market', 100.5503, 13.7999],
    ['bang-na', 'Bang Na', 100.6050, 13.6680],
    ['lat-krabang', 'Lat Krabang', 100.7520, 13.7270],
    ['min-buri', 'Min Buri', 100.7480, 13.8130],
    ['don-mueang', 'Don Mueang', 100.6040, 13.9130],
    ['nonthaburi', 'Nonthaburi center', 100.5140, 13.8620],
    ['samut-prakan', 'Samut Prakan center', 100.5970, 13.5990],
  ].map(([id, name, longitude, latitude]) => ({ id, name, longitude, latitude }));
  const plotCenter = { longitude: 100.52854, latitude: 13.72404 };
  const originalPlot = [
    [100.52826, 13.72369], [100.52870, 13.72367], [100.52881, 13.72385],
    [100.52879, 13.72430], [100.52858, 13.72441], [100.52826, 13.72434],
  ];
  const movedVertex = [100.52894, 13.72385];
  const plotBase = -18;
  const layerNames = { google: 'Google Photorealistic 3D Tiles', osm: 'Cesium OSM Buildings' };
  const evaluationToken = C.Ion.defaultAccessToken;

  const viewer = new C.Viewer('viewer', {
    baseLayer: false,
    baseLayerPicker: false,
    animation: false,
    timeline: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    selectionIndicator: false,
    infoBox: false,
    fullscreenButton: false,
    skyBox: false,
  });
  const scene = viewer.scene;
  scene.backgroundColor = C.Color.fromCssColorString('#b8ccdc');
  scene.globe.baseColor = C.Color.fromCssColorString('#788c92');
  scene.globe.show = false;
  scene.skyAtmosphere.show = false;
  viewer.clock.currentTime = C.JulianDate.fromIso8601('2026-12-07T05:00:00Z');
  viewer.resolutionScale = 1;

  let layer = 'google';
  let currentBookmark = bookmarks[0];
  let layerRequests = new Map();
  let selection = 0;
  let activeRecord;
  let activeError;
  let plotShown = false;
  let vertexMoved = false;
  let lastEdit;
  let frameTiles = new Set();
  let visibleTiles = 0;
  let massingPositions = [];
  let massingPrimitives = [];
  const plotGraphics = scene.primitives.add(new C.PrimitiveCollection());
  const vertexPoints = scene.primitives.add(new C.PointPrimitiveCollection());
  scene.preRender.addEventListener(() => { frameTiles = new Set(); });
  scene.postRender.addEventListener(() => { visibleTiles = frameTiles.size; });

  function safeMessage(error) {
    return String(error).replace(/([?&](?:key|access_token|session|token)=)[^\s&#"']+/gi, '$1[redacted]')
      .replace(/eyJ[A-Za-z0-9_.-]{30,}/g, '[ion token]').replace(/AIza[A-Za-z0-9_-]{30,}/g, '[Google key]');
  }

  function setCredentials(value, type = 'auto') {
    const isIon = type === 'ion' || type === 'auto' && /^eyJ[^.]+\.[^.]+\./.test(value);
    C.Ion.defaultAccessToken = value && isIon ? value : evaluationToken;
    C.GoogleMaps.defaultApiKey = value && !isIon ? value : undefined;
  }

  function cameraView(spot, altitude, heading = 0, targetHeight = 0) {
    const pitch = C.Math.toRadians(-35);
    const target = C.Cartesian3.fromDegrees(spot.longitude, spot.latitude, targetHeight);
    const range = (altitude - targetHeight) / Math.sin(-pitch);
    const offset = new C.HeadingPitchRange(heading, pitch, range);
    return { target, offset };
  }

  function setView(spot, altitude, heading = 0, targetHeight = 0) {
    const { target, offset } = cameraView(spot, altitude, heading, targetHeight);
    viewer.camera.lookAt(target, offset);
    viewer.camera.lookAtTransform(C.Matrix4.IDENTITY);
  }

  function flyView(spot, altitude, heading, targetHeight = 0) {
    const { target, offset } = cameraView(spot, altitude, heading, targetHeight);
    return new Promise(resolve => viewer.camera.flyToBoundingSphere(new C.BoundingSphere(target, 0), {
      offset,
      duration: 0.8,
      complete: resolve,
      cancel: resolve,
    }));
  }

  async function go(id, fly = true, headingDegrees = 0) {
    const spot = bookmarks.find(bookmark => bookmark.id === id);
    if (!spot) throw new Error(`Unknown bookmark ${id}`);
    currentBookmark = spot;
    byId('bookmark').value = id;
    plotShown = false;
    syncPlot();
    byId('position').textContent = `${spot.latitude.toFixed(4)}° N, ${spot.longitude.toFixed(4)}° E · 400 m`;
    const heading = C.Math.toRadians(headingDegrees);
    if (fly) await flyView(spot, 400, heading);
    else setView(spot, 400, heading);
  }

  async function loadLayer(name, requests) {
    const options = { showCreditsOnScreen: true, maximumScreenSpaceError: 12 };
    let tileset;
    if (name === 'osm') {
      tileset = await C.createOsmBuildingsAsync(options);
    } else if (!C.GoogleMaps.defaultApiKey && C.Ion.defaultAccessToken !== evaluationToken) {
      // The helper caches the ion endpoint by asset ID, even when the token changes.
      const resource = await C.IonResource.fromAssetId(2275207, { accessToken: C.Ion.defaultAccessToken });
      tileset = await C.Cesium3DTileset.fromUrl(resource, { ...options, enableCollision: true });
    } else {
      tileset = await C.createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true }, options);
    }
    if (requests !== layerRequests) {
      tileset.destroy();
      return undefined;
    }
    const record = { tileset, errors: [], pending: 0, processing: 0 };
    tileset.show = false;
    scene.primitives.add(tileset);
    tileset.tileVisible.addEventListener(tile => {
      if (activeRecord === record) frameTiles.add(tile);
    });
    tileset.loadProgress.addEventListener((pending, processing) => Object.assign(record, { pending, processing }));
    tileset.tileFailed.addEventListener(error => {
      const message = safeMessage(error.message);
      record.errors.push(message);
      console.error(`${layerNames[name]} tile failed ${message}`);
    });
    return record;
  }

  async function switchLayer(name) {
    const chosen = ++selection;
    layer = name;
    byId('layer').value = name;
    scene.globe.show = name === 'osm';
    if (activeRecord) activeRecord.tileset.show = false;
    activeRecord = undefined;
    activeError = undefined;
    visibleTiles = 0;
    status.textContent = `Connecting to ${layerNames[name]}`;
    const requests = layerRequests;
    if (!requests.has(name)) requests.set(name, loadLayer(name, requests));
    try {
      const record = await requests.get(name);
      if (chosen !== selection) return;
      activeRecord = record;
      record.tileset.show = true;
      syncPlot();
    } catch (error) {
      if (chosen !== selection) return;
      const message = safeMessage(error);
      const code = error.statusCode;
      const body = typeof error.response === 'string' ? safeMessage(error.response) : '';
      activeError = { message, ...(code ? { code } : {}), ...(body ? { body } : {}) };
      status.textContent = `${layerNames[name]} unavailable · ${[code, message].filter(Boolean).join(' · ')}`;
      console.error(`${layerNames[name]}: ${JSON.stringify(activeError)}`);
    }
  }

  function footprint() {
    return originalPlot.map((vertex, index) => index === 2 && vertexMoved ? movedVertex : vertex);
  }

  function positions(ring, height) {
    return ring.map(([longitude, latitude]) => C.Cartesian3.fromDegrees(longitude, latitude, height));
  }

  function addMassing(hierarchy, color) {
    const extrusion = { polygonHierarchy: hierarchy, height: plotBase, extrudedHeight: plotBase + 60 };
    for (const [geometry, tint] of [
      [new C.PolygonGeometry({ ...extrusion, vertexFormat: C.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT }), color],
      [new C.PolygonOutlineGeometry(extrusion), C.Color.WHITE],
    ]) {
      const primitive = plotGraphics.add(new C.Primitive({
        asynchronous: false,
        geometryInstances: new C.GeometryInstance({
          geometry, attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(tint) },
        }),
        appearance: new C.PerInstanceColorAppearance({ flat: true, translucent: tint.alpha < 1 }),
      }));
      massingPrimitives.push(primitive);
    }
  }

  function syncPlot() {
    plotGraphics.removeAll();
    vertexPoints.removeAll();
    massingPositions = [];
    massingPrimitives = [];
    const tileset = layer === 'google' ? activeRecord?.tileset : undefined;
    byId('plot').setAttribute('aria-pressed', String(plotShown));
    byId('plot').textContent = plotShown ? 'Hide plot' : 'Show plot';
    byId('move').disabled = !plotShown;
    if (!plotShown) {
      if (tileset?.clippingPolygons) tileset.clippingPolygons.enabled = false;
      byId('edit-status').textContent = '';
      return;
    }

    const ring = footprint();
    const closedRing = [...ring, ring[0]];
    const inset = turf.buffer(turf.polygon([closedRing]), -6, { units: 'meters', steps: 8 });
    const insetPolygons = inset?.geometry.type === 'Polygon' ? [inset.geometry.coordinates] : inset?.geometry.coordinates ?? [];
    const cyan = C.Color.fromCssColorString('#55e9ed');
    if (tileset && C.ClippingPolygonCollection.isSupported(scene)) {
      if (!tileset.clippingPolygons) tileset.clippingPolygons = new C.ClippingPolygonCollection();
      tileset.clippingPolygons.removeAll();
      tileset.clippingPolygons.add(new C.ClippingPolygon({ positions: positions(ring, 0) }));
      tileset.clippingPolygons.enabled = true;
    }
    const boundary = plotGraphics.add(new C.PolylineCollection());
    boundary.add({ positions: positions(closedRing, plotBase + 1), width: 3,
      material: C.Material.fromType('Color', { color: C.Color.YELLOW }) });
    for (const [outer, ...holes] of insetPolygons) {
      const hierarchy = new C.PolygonHierarchy(positions(outer.slice(0, -1), plotBase),
        holes.map(hole => new C.PolygonHierarchy(positions(hole.slice(0, -1), plotBase))));
      massingPositions.push(...hierarchy.positions);
      addMassing(hierarchy, cyan.withAlpha(0.43));
    }
    const vertex = ring[2];
    vertexPoints.add({
      position: C.Cartesian3.fromDegrees(...vertex, plotBase + 1),
      pixelSize: 9, color: C.Color.YELLOW, outlineColor: C.Color.BLACK, outlineWidth: 1,
    });
    const clipping = tileset?.clippingPolygons;
    byId('edit-status').textContent = clipping?.enabled
      ? 'Google clip active. Move vertex to reshape the proposal.'
      : 'Massing visible. Google clipping needs loaded tiles and WebGL 2.';
  }

  async function showPlot(show = true, fly = true) {
    plotShown = show;
    syncPlot();
    if (!show) return;
    currentBookmark = bookmarks[0];
    byId('bookmark').value = currentBookmark.id;
    const heading = C.Math.toRadians(24);
    byId('position').textContent = `${plotCenter.latitude.toFixed(4)}° N, ${plotCenter.longitude.toFixed(4)}° E · 170 m`;
    if (fly) await flyView(plotCenter, 170, heading, 21);
    else setView(plotCenter, 170, heading, 21);
  }

  function moveVertex() {
    if (!plotShown) throw new Error('Show the plot before editing it.');
    const started = performance.now();
    vertexMoved = !vertexMoved;
    syncPlot();
    const cpuMs = performance.now() - started;
    return new Promise(resolve => {
      const remove = scene.postRender.addEventListener(() => {
        remove();
        lastEdit = { cpuMs, frameMs: performance.now() - started, moved: vertexMoved };
        byId('edit-status').textContent = `Vertex ${vertexMoved ? 'moved' : 'reset'} · ${lastEdit.frameMs.toFixed(1)} ms to render callback`;
        resolve(lastEdit);
      });
    });
  }

  function snapshot() {
    const tileset = activeRecord?.tileset;
    const clip = tileset?.clippingPolygons;
    return {
      layer, bookmark: currentBookmark.id, error: activeError ?? null,
      ready: Boolean(tileset), loaded: tileset?.tilesLoaded ?? false,
      visibleTiles, memoryBytes: tileset?.totalMemoryUsageInBytes ?? null,
      pending: activeRecord?.pending ?? 0, processing: activeRecord?.processing ?? 0,
      tileErrors: activeRecord?.errors.length ?? 0,
      altitude: viewer.camera.positionCartographic.height,
      pitch: C.Math.toDegrees(viewer.camera.pitch),
      clipEnabled: clip?.enabled ?? false,
      clipPositions: clip?.enabled ? clip.get(0).positions.map(position => [position.x, position.y, position.z]) : [],
      massingPositions: massingPositions.map(position => [position.x, position.y, position.z]),
      massingReady: massingPrimitives.length > 0 && massingPrimitives.every(primitive => primitive.ready),
      plot: plotShown ? footprint() : [], lastEdit: lastEdit ?? null,
    };
  }

  async function waitForTiles(timeoutMs = 20000) {
    const start = performance.now();
    let stableSince;
    let state;
    do {
      await new Promise(resolve => setTimeout(resolve, 200));
      state = snapshot();
      if (state.error) return { ...state, settled: false, waitedMs: performance.now() - start };
      if (state.ready && state.loaded && state.visibleTiles > 0 && state.pending === 0 && state.processing === 0) {
        stableSince ??= performance.now();
        if (performance.now() - stableSince >= 700) return { ...state, settled: true, waitedMs: performance.now() - start };
      } else {
        stableSince = undefined;
      }
    } while (performance.now() - start < timeoutMs);
    return { ...state, settled: false, waitedMs: performance.now() - start };
  }

  function orbit(durationMs = 10000) {
    return new Promise(resolve => {
      const started = performance.now();
      let frames = 0;
      let peakMemoryBytes = 0;
      const before = scene.preUpdate.addEventListener(() => {
        const progress = Math.min((performance.now() - started) / durationMs, 1);
        setView(currentBookmark, 400, progress * C.Math.TWO_PI);
      });
      const after = scene.postRender.addEventListener(() => {
        frames++;
        peakMemoryBytes = Math.max(peakMemoryBytes, activeRecord?.tileset.totalMemoryUsageInBytes ?? 0);
        const elapsedMs = performance.now() - started;
        if (elapsedMs >= durationMs) {
          before();
          after();
          resolve({ frames, elapsedMs, fps: frames * 1000 / elapsedMs, peakMemoryBytes });
        }
      });
    });
  }

  function sampleOsmFeatures() {
    const seen = new Set();
    const samples = [];
    for (const x of [0.22, 0.33, 0.44, 0.55, 0.66, 0.77]) {
      for (const y of [0.3, 0.42, 0.54, 0.66, 0.78]) {
        const picked = scene.pick(new C.Cartesian2(scene.canvas.clientWidth * x, scene.canvas.clientHeight * y));
        if (!(picked instanceof C.Cesium3DTileFeature)) continue;
        if (seen.has(picked)) continue;
        seen.add(picked);
        const keys = picked.getPropertyIds().filter(key => /height|levels|name|building|^elementId$/.test(key));
        samples.push(Object.fromEntries(keys.map(key => [key, picked.getProperty(key)])));
      }
    }
    return samples;
  }

  for (const { id, name } of bookmarks) byId('bookmark').add(new Option(name, id));
  byId('bookmark').addEventListener('change', event => { void go(event.target.value); });
  byId('layer').addEventListener('change', event => { void switchLayer(event.target.value); });
  byId('plot').addEventListener('click', () => { void (plotShown ? go(currentBookmark.id) : showPlot()); });
  byId('move').addEventListener('click', () => { void moveVertex(); });
  byId('credentials').addEventListener('submit', event => {
    event.preventDefault();
    const old = layerRequests;
    layerRequests = new Map();
    for (const request of old.values()) {
      void request.then(record => { if (record) scene.primitives.remove(record.tileset); }, () => {});
    }
    setCredentials(byId('key').value.trim(), byId('credential-type').value);
    byId('key').value = '';
    byId('key').placeholder = 'Paste a replacement or leave blank for evaluation';
    void switchLayer(layer);
  });

  scene.postRender.addEventListener(() => {
    if (!activeRecord) return;
    const { tileset, errors } = activeRecord;
    const state = tileset.tilesLoaded && visibleTiles ? `${visibleTiles} visible tiles` : 'Loading view…';
    const message = `${layerNames[layer]} · ${state}${errors.length ? ` · ${errors.length} failed tiles` : ''}`;
    if (message !== status.textContent) status.textContent = message;
  });
  const params = new URLSearchParams(location.search);
  const key = params.get('key')?.trim() ?? '';
  setCredentials(key, params.get('keyType') ?? 'auto');
  if (key) byId('key').placeholder = 'Using credential from URL';
  byId('version').textContent = `CesiumJS ${C.VERSION}`;
  const ready = go('silom', false).then(() => switchLayer('google'));
  window.bangkok = { bookmarks, ready, go, switchLayer, snapshot, waitForTiles, showPlot, moveVertex, orbit, sampleOsmFeatures };
})();
