window.mountPlotEditor = (map, Marker, baseFilters, onPlotChange) => {
  const draw = document.querySelector('#draw');
  const finish = document.querySelector('#finish');
  const clear = document.querySelector('#clear');
  const status = document.querySelector('#plot-status');
  const canvas = map.getCanvas();
  const empty = turf.featureCollection([]);
  const vertices = [];
  const markers = [];
  let overtureFootprints = [];
  let drawing = false;
  let frame = 0;
  let plot;
  let proposed;
  let hidden = [];
  let hiddenOverture = [];

  function intersectsExtent([w, s, e, n], [pw, ps, pe, pn]) {
    return w <= pe && s <= pn && e >= pw && n >= ps;
  }

  function updateFilters() {
    const ids = new Set();
    if (plot) {
      const extent = turf.bbox(plot);
      for (const feature of map.querySourceFeatures('openmaptiles', {sourceLayer: 'building'})) {
        if (feature.id == null || ids.has(feature.id) || !feature.geometry) continue;
        if (intersectsExtent(turf.bbox(feature), extent) && turf.booleanIntersects(plot, feature)) ids.add(feature.id);
      }
    }
    const next = Array.from(ids).sort();
    if (next.join(',') !== hidden.join(',')) {
      hidden = next;
      const exclude = ['!', ['in', ['id'], ['literal', hidden]]];
      for (const [layer, filter] of baseFilters) {
        map.setFilter(layer, hidden.length ? (filter ? ['all', filter, exclude] : exclude) : filter);
      }
    }
  }

  function queueFilters() {
    if (!plot || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      updateFilters();
    });
  }

  function refresh(updateLookup = true) {
    finish.disabled = vertices.length < 3;
    clear.hidden = !vertices.length && !drawing;
    let outline = empty;
    plot = undefined;
    proposed = undefined;
    let message = 'Click at least three corners, then select Finish.';
    if (vertices.length === 2) outline = turf.lineString(vertices);
    if (vertices.length >= 3) {
      const ring = [...vertices, vertices[0]];
      const candidate = turf.polygon([ring]);
      outline = turf.lineString(ring);
      if (turf.kinks(candidate).features.length || !turf.booleanValid(candidate) || turf.area(candidate) < 1) {
        message = 'Move the corners to make a valid plot.';
      } else {
        plot = candidate;
        outline = plot;
        proposed = turf.buffer(plot, -6, {units: 'meters'});
        message = proposed ? '60 m proposal · 6 m setback. Drag a corner to edit.' : 'The 6 m setback leaves no space for the proposal.';
      }
    }
    status.hidden = !drawing && !vertices.length;
    status.textContent = message;
    map.getSource('plot-outline').setData(outline);
    map.getSource('plot-proposal').setData(proposed || empty);
    const extent = plot && turf.bbox(plot);
    const nextOverture = plot ? overtureFootprints
      .filter(({feature, bbox}) => intersectsExtent(bbox, extent) && turf.booleanIntersects(plot, feature))
      .map(({feature}) => feature.id) : [];
    if (nextOverture.join(',') !== hiddenOverture.join(',')) {
      hiddenOverture = nextOverture;
      map.setFilter('overture-3d', hiddenOverture.length ? ['!', ['in', ['id'], ['literal', hiddenOverture]]] : null);
    }
    updateFilters();
    if (updateLookup) onPlotChange(drawing ? undefined : plot);
  }

  function stopDrawing() {
    drawing = false;
    canvas.style.cursor = '';
    finish.hidden = true;
    draw.hidden = false;
    map.doubleClickZoom.enable();
  }

  draw.addEventListener('click', () => {
    if (vertices.length) {
      markers.splice(0).forEach(marker => marker.remove());
      vertices.length = 0;
    }
    drawing = true;
    draw.hidden = true;
    finish.hidden = false;
    canvas.style.cursor = 'crosshair';
    map.doubleClickZoom.disable();
    refresh();
  });
  finish.addEventListener('click', () => { stopDrawing(); refresh(); });
  clear.addEventListener('click', () => {
    stopDrawing();
    markers.splice(0).forEach(marker => marker.remove());
    vertices.length = 0;
    refresh();
  });
  map.on('click', event => {
    if (!drawing) return;
    const coordinate = [event.lngLat.lng, event.lngLat.lat];
    if (vertices.some(vertex => turf.distance(vertex, coordinate, {units: 'meters'}) < 0.1)) return;
    const index = vertices.push(coordinate) - 1;
    const element = document.createElement('button');
    element.className = 'plot-vertex';
    element.type = 'button';
    element.setAttribute('aria-label', `Plot corner ${index + 1}`);
    element.addEventListener('click', event => event.stopPropagation());
    const marker = new Marker({element, draggable: true, clickTolerance: 3}).setLngLat(coordinate).addTo(map);
    markers.push(marker);
    marker.on('drag', () => {
      const point = marker.getLngLat();
      vertices[index] = [point.lng, point.lat];
      refresh(false);
    });
    marker.on('dragend', () => refresh());
    refresh();
  });
  map.on('sourcedata', event => {
    if (event.sourceId === 'openmaptiles') queueFilters();
  });
  map.on('moveend', queueFilters);
  return {drawing: () => drawing,
    setOverture(collection) {
      overtureFootprints = collection.features.map(feature => ({feature, bbox: turf.bbox(feature)}));
      map.getSource('overture-buildings').setData(collection);
      refresh(false);
    },
    snapshot: () => ({vertices: vertices.map(vertex => [...vertex]), plot, proposed, hidden, hiddenOverture})};
};
