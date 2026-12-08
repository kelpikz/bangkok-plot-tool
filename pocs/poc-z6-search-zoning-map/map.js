window.openBangkokMap = async ({Map, Marker, Popup, NavigationControl, ScaleControl, getVersion, setWorkerCount}) => {
  const status = document.querySelector('#map-status');
  const bmaBounds = [[100.31, 13.48], [100.95, 13.97]];
  const silom = {center: [100.5308, 13.7227], zoom: 16.6, pitch: 60, bearing: -26};
  const bangNa = {center: [100.606, 13.6708], zoom: 15.4, pitch: 60, bearing: -16};
  const styleUrl = 'https://tiles.openfreemap.org/styles/liberty';
  const thaiFont = 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-thai@5.3.1/files/noto-sans-thai-thai-400-normal.woff2';
  const errors = [];
  let map;
  let pointSelection;
  let showPoint;

  const search = window.mountBangkokSearch(record => {
    pointSelection = record;
    showPoint?.(record);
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
    const noPadding = {left: 0, right: 0, top: 0, bottom: 0};
    const pointPanel = document.querySelector('#point-zones');
    const comparison = document.querySelector('#point-comparison');
    const element = document.createElement('div');
    element.className = 'result-pin';
    const marker = new Marker({element});
    let pointRequest = 0;
    function clearPoint() {
      ++pointRequest;
      pointSelection = undefined;
      pointPanel.hidden = true;
      marker.remove();
      search.reset();
    }
    document.querySelector('#close-point').addEventListener('click', () => {
      clearPoint();
      document.querySelector('#query').focus();
    });
    document.querySelector('#overview').addEventListener('click', () => {
      clearPoint();
      map.jumpTo({padding: noPadding});
      map.fitBounds(bmaBounds, {
        bearing: 0, pitch: 0, padding: {left: Math.min(420, window.innerWidth * 0.27), right: 36, top: 34, bottom: 40},
        linear: true, duration: 900
      });
    });
    for (const [id, camera] of [['silom', silom], ['bang-na', bangNa]]) {
      document.querySelector(`#${id}`).addEventListener('click', () => {
        clearPoint();
        map.flyTo({...camera, padding: noPadding, duration: 900});
      });
    }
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
      map.addSource('overture-buildings', {type: 'geojson', data: empty, attribution: 'Overture Maps'});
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
      let overture;
      overlay.addEventListener('change', async () => {
        if (overlay.checked) {
          overture ??= new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'data/silom-buildings.js';
            script.onload = () => {
              plot.setOverture(window.SILOM_BUILDINGS);
              resolve();
            };
            script.onerror = reject;
            document.head.append(script);
          });
          try {
            await overture;
          } catch {
            overture = undefined;
            overlay.checked = false;
            status.textContent = 'Overture buildings could not load.';
          }
        }
        map.setLayoutProperty('overture-3d', 'visibility', overlay.checked ? 'visible' : 'none');
        document.querySelector('#legend').hidden = !overlay.checked;
        if (overlay.checked && map.getZoom() < 14) map.flyTo({...silom, duration: 900});
      });
      overlay.disabled = false;
      let zoning;
      const plot = window.mountPlotEditor(map, Marker, baseFilters, value => zoning?.setPlot(value));
      try {
        const first3d = map.getStyle().layers.find(layer => layer.type === 'fill-extrusion');
        zoning = await window.bangkokZoning.mount(map, first3d.id, 'Noto Sans Regular', Popup, plot);
        zoning.setPlot(plot.snapshot().plot);
        document.querySelector('#draw').disabled = false;
      } catch (error) {
        document.querySelector('#zone-notice').textContent = `Zoning could not load. ${error.message}`;
        console.error(error);
      }
      status.textContent = 'Right-drag to rotate and tilt.';
      showPoint = async record => {
        const request = ++pointRequest;
        const center = [record.lon, record.lat];
        const name = [record.name, record.alias].filter(Boolean).join(' · ');
        document.querySelector('#point-heading').textContent = name;
        pointPanel.hidden = false;
        comparison.dataset.state = 'loading';
        comparison.textContent = 'Looking up both plans…';
        element.title = name;
        element.setAttribute('aria-label', name);
        marker.setLngLat(center).addTo(map);
        const zoom = {airport: 15.5, district: 15.5, subdistrict: 16}[record.kind] ?? 17;
        const panel = document.querySelector('.panel').getBoundingClientRect();
        const padding = innerWidth >= 700 ? {...noPadding, left: panel.right} : noPadding;
        map.flyTo({center, zoom, pitch: 60, padding, duration: 1000});
        try {
          const lookup = window.bangkokLookup;
          const plans = ['2556', '2568-draft'];
          const zones = await Promise.all(plans.map(plan => lookup.point(plan, center)));
          if (request !== pointRequest) return;
          comparison.replaceChildren(...plans.map((plan, index) => lookup.renderPoint(plan, zones[index], ['h3', 'h4'])));
          comparison.dataset.state = 'ready';
        } catch (error) {
          if (request !== pointRequest) return;
          comparison.textContent = `Zone lookup failed. ${error.message}`;
          comparison.dataset.state = 'error';
        }
      };
      window.bangkok = {map, plot, zoning, search, errors, version: getVersion()};
      if (pointSelection) showPoint(pointSelection);
    });
  } catch (error) {
    status.textContent = 'The map could not start. Check WebGL and the OpenFreeMap connection.';
    console.error(error);
  }
};
