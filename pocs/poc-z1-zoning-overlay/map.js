window.openBangkokMap = async ({Map, Marker, NavigationControl, ScaleControl, getVersion, setWorkerCount}) => {
  const status = document.querySelector('#map-status');
  const overview = {center: [100.516, 13.746], zoom: 11.55, pitch: 60, bearing: -14};
  const silom = {center: [100.5308, 13.7227], zoom: 16.6, pitch: 60, bearing: -26};
  const bangNa = {center: [100.606, 13.6708], zoom: 15.4, pitch: 60, bearing: -16};
  const styleUrl = 'https://tiles.openfreemap.org/styles/liberty';
  const thaiFont = 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-thai@5.3.1/files/noto-sans-thai-thai-400-normal.woff2';
  const errors = [];
  let resultMarker;
  let map;

  const searchReady = window.startBangkokSearch(record => {
    if (!map) return;
    const center = [record.lon, record.lat];
    resultMarker?.remove();
    const element = document.createElement('div');
    element.className = 'result-pin';
    element.title = record.name;
    element.setAttribute('aria-label', record.name);
    resultMarker = new Marker({element}).setLngLat(center).addTo(map);
    map.flyTo({center, zoom: 17, pitch: 60, duration: 1000});
  });
  try {
    const response = await fetch(styleUrl);
    if (!response.ok) throw new Error(`Style request returned ${response.status}`);
    const style = await response.json();
    const labels = style.layers.filter(layer => layer.type === 'symbol' &&
      JSON.stringify(layer.layout?.['text-field'] || '').includes('"name"'));
    const thai = ['coalesce', ['get', 'name:th'], ['get', 'name'], ['get', 'name:en'], ['get', 'name_en']];
    const english = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name'], ['get', 'name:th']];
    style['font-faces'] = {};
    for (const label of labels) {
      label.layout['text-field'] = thai;
      for (const font of label.layout['text-font']) {
        style['font-faces'][font] = [{url: thaiFont, 'unicode-range': ['U+0E00-0E7F']}];
      }
    }
    for (const layer of style.layers) {
      const comparison = layer.filter?.[1];
      if (comparison?.[0] === '<=' && comparison[1]?.[1] === 'ref_length') {
        comparison[1] = ['number', ['get', 'ref_length'], 99];
      }
    }
    const baseFilters = style.layers.filter(layer => layer['source-layer'] === 'building')
      .map(layer => [layer.id, layer.filter || null]);
    const anchor = style.layers.find(layer => layer.id === 'building-3d');
    anchor.paint['fill-extrusion-opacity'] = 1;
    anchor.paint['fill-extrusion-color'] = '#c9c4b8';
    const settings = {container: 'map', style, ...silom, maxPitch: 75, attributionControl: {compact: false}};
    setWorkerCount(2);
    map = new Map(settings);
    map.addControl(new NavigationControl({visualizePitch: true}), 'top-right');
    map.addControl(new ScaleControl({unit: 'metric'}), 'bottom-left');
    map.on('error', event => {
      errors.push(event.error.message);
      if (!map.loaded()) status.textContent = 'Some OpenFreeMap resources could not load.';
    });
    document.querySelector('#overview').addEventListener('click', () => map.flyTo({...overview, duration: 900}));
    document.querySelector('#silom').addEventListener('click', () => map.flyTo({...silom, duration: 900}));
    document.querySelector('#bang-na').addEventListener('click', () => map.flyTo({...bangNa, duration: 900}));
    const thButton = document.querySelector('#labels-th');
    const enButton = document.querySelector('#labels-en');
    function labelLanguage(isThai) {
      for (const label of labels) map.setLayoutProperty(label.id, 'text-field', isThai ? thai : english);
      thButton.setAttribute('aria-pressed', String(isThai));
      enButton.setAttribute('aria-pressed', String(!isThai));
    }
    thButton.addEventListener('click', () => labelLanguage(true));
    enButton.addEventListener('click', () => labelLanguage(false));

    map.once('load', async () => {
      const empty = {type: 'FeatureCollection', features: []};
      const before = style.layers[style.layers.indexOf(anchor) + 1]?.id;
      const addOverlay = layer => map.addLayer(layer, before);
      map.addSource('overture-buildings', {type: 'geojson', data: window.SILOM_BUILDINGS, attribution: 'Overture Maps'});
      const known = ['>', ['number', ['get', 'height'], 0], 0];
      addOverlay({id: 'overture-3d', type: 'fill-extrusion', source: 'overture-buildings', minzoom: 14,
        layout: {visibility: 'none'}, paint: {
          'fill-extrusion-color': ['case', known, '#13826f', '#a3abb5'],
          'fill-extrusion-height': ['case', known, ['get', 'height'], ['*', 3.2, ['max', 1.6, ['number', ['get', 'floors'], 0]]]],
          'fill-extrusion-opacity': 0.9
        }});
      map.addSource('plot-outline', {type: 'geojson', data: empty});
      map.addSource('plot-proposal', {type: 'geojson', data: empty});
      addOverlay({id: 'plot-area', type: 'fill', source: 'plot-outline', paint: {'fill-color': '#dd5c2a', 'fill-opacity': 0.20}});
      addOverlay({id: 'plot-border', type: 'line', source: 'plot-outline', paint: {'line-color': '#a6381e', 'line-width': 2.5}});
      addOverlay({id: 'proposal-3d', type: 'fill-extrusion', source: 'plot-proposal', paint: {
        'fill-extrusion-color': '#ed632f', 'fill-extrusion-height': 60, 'fill-extrusion-opacity': 0.70
      }});
      const overlay = document.querySelector('#overture');
      overlay.addEventListener('change', () => {
        map.setLayoutProperty('overture-3d', 'visibility', overlay.checked ? 'visible' : 'none');
        document.querySelector('#legend').hidden = !overlay.checked;
        if (overlay.checked && map.getZoom() < 14) map.flyTo({...silom, duration: 900});
      });
      overlay.disabled = false;
      let zoning;
      const plot = window.mountPlotEditor(map, Marker, baseFilters, value => zoning?.setPlot(value));
      try {
        const firstBuildings = baseFilters[0][0];
        zoning = await window.bangkokZoning.mount(map, firstBuildings, 'Noto Sans Regular');
        zoning.setPlot(plot.snapshot().plot);
      } catch (error) {
        document.querySelector('#zone-notice').textContent = `Zoning could not load. ${error.message}`;
        console.error(error);
      }
      status.textContent = 'Right-drag to rotate and tilt.';
      window.bangkok = {map, plot, zoning, errors, version: getVersion(), search: await searchReady};
    });
  } catch (error) {
    status.textContent = 'The map could not start. Check WebGL and the OpenFreeMap connection.';
    console.error(error);
  }
};
