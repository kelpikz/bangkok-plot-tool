(() => {
  const polygon = ['==', ['geometry-type'], 'Polygon'];
  const line = ['==', ['geometry-type'], 'LineString'];
  const type = value => ['==', ['get', 'overlay'], value];
  const all = (...filters) => ['all', ...filters];
  const empty = {type: 'FeatureCollection', features: []};

  function overlayData(overlays) {
    const features = Object.entries(overlays).flatMap(([overlay, collection]) => collection.features
      .filter(feature => feature.geometry)
      .map(feature => ({...feature, properties: {...feature.properties, overlay}})));
    const draftLabels = features.filter(feature => feature.properties.overlay === 'roads' &&
      feature.properties.plan === '2568-draft').map(feature => {
      const point = turf.pointOnFeature(feature);
      point.properties = {...feature.properties, overlay: 'roadLabels'};
      return point;
    });
    return {type: 'FeatureCollection', features: [...features, ...draftLabels]};
  }

  function add(map, before, font, collection, overlays, transit) {
    const hatched = ['==', ['get', 'hatched'], true];
    const size = 8;
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        pixels.set((x + y) % size < 2 ? [0, 128, 0, 255] : [255, 255, 255, 255], (y * size + x) * 4);
      }
    }
    map.addImage('zone-green-hatch', {width: size, height: size, data: pixels});
    map.addSource('zoning', {type: 'geojson', data: collection, attribution: 'Bangkok Metropolitan Administration'});
    map.addSource('planning', {type: 'geojson', data: overlayData(overlays)});
    map.addSource('rail-buffer', {type: 'geojson', data: transit.buffers});
    const points = transit.stations.features.map(({properties, geometry}) => {
      const {kind, color, name} = properties;
      return {type: 'Feature', geometry, properties: {kind, color, name}};
    });
    map.addSource('rail-points', {type: 'geojson', data: {...empty, features: points},
      attribution: '<a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'});

    const labels = {'text-font': [font], 'text-size': 12, 'text-padding': 5};
    const labelPaint = {'text-color': '#503123', 'text-halo-color': '#fff9ed', 'text-halo-width': 1.5};
    const width = ['concat', ['to-string', ['get', 'row_width_m']], ' m'];
    const buildingUnderlays = [
      {id: 'zone-fill', source: 'zoning', type: 'fill', filter: ['!', hatched],
        paint: {'fill-color': ['get', 'fillColor'], 'fill-antialias': false}},
      {id: 'zone-hatch', source: 'zoning', type: 'fill', filter: hatched,
        paint: {'fill-pattern': 'zone-green-hatch', 'fill-antialias': false}},
      {id: 'zone-outline', source: 'zoning', type: 'line',
        paint: {'line-color': '#4d403c', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.35, 16, 1.25],
          'line-opacity': 0.72}},
      {id: 'rail-catchment', source: 'rail-buffer', type: 'fill', minzoom: 10, layout: {visibility: 'none'},
        paint: {'fill-color': '#1c6dda', 'fill-opacity': 0.18, 'fill-outline-color': '#1c6dda'}},
      {id: 'open-space-area', source: 'planning', type: 'fill', minzoom: 11,
        filter: all(polygon, ['in', ['get', 'overlay'], ['literal', ['openAreas', 'roadside', 'waterfront']]]),
        paint: {'fill-color': '#00865d', 'fill-opacity': 0.35}},
      {id: 'planned-road-area', source: 'planning', type: 'fill', minzoom: 11, filter: all(polygon, type('roads')),
        paint: {'fill-color': '#c35a00', 'fill-opacity': 0.45, 'fill-outline-color': '#8d4215'}},
      {id: 'planting-strip', source: 'planning', type: 'line', minzoom: 11,
        filter: all(line, type('planting'), ['==', ['get', 'kind'], 'ล.2']),
        paint: {'line-color': '#00694d', 'line-width': 3, 'line-dasharray': [2, 1]}},
      {id: 'planned-road-line', source: 'planning', type: 'line', minzoom: 12, filter: all(line, type('roadLines')),
        paint: {'line-color': '#a34c13', 'line-width': 1.5, 'line-dasharray': [3, 2]}}
    ];
    const symbols = [
      {id: 'planned-road-width', source: 'planning', type: 'symbol', minzoom: 12,
        filter: all(line, type('roadLines'), ['has', 'row_width_m']),
        layout: {...labels, 'symbol-placement': 'line', 'symbol-spacing': 150, 'text-field': width}, paint: labelPaint},
      {id: 'draft-road-width', source: 'planning', type: 'symbol', minzoom: 12,
        filter: all(type('roadLabels'), ['has', 'row_width_m']),
        layout: {...labels, 'text-field': width}, paint: labelPaint},
      {id: 'rail-stations', source: 'rail-points', type: 'circle', minzoom: 10,
        filter: ['!=', ['get', 'kind'], 'platform'],
        paint: {'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 16, 5],
          'circle-stroke-width': 1.4, 'circle-stroke-color': '#fff'}},
      {id: 'rail-platforms', source: 'rail-points', type: 'circle', minzoom: 15,
        filter: ['==', ['get', 'kind'], 'platform'],
        paint: {'circle-color': ['get', 'color'], 'circle-radius': 2.5, 'circle-stroke-width': 0.8, 'circle-stroke-color': '#fff'}},
      {id: 'rail-names', source: 'rail-points', type: 'symbol', minzoom: 13,
        filter: ['!=', ['get', 'kind'], 'platform'],
        layout: {...labels, 'text-field': ['get', 'name'], 'text-offset': [0, 1.3]},
        paint: {'text-color': '#263442', 'text-halo-color': '#fff', 'text-halo-width': 1.5}}
    ];
    for (const layer of buildingUnderlays) map.addLayer(layer, before);
    for (const layer of symbols) map.addLayer(layer);

    return {
      setData(nextCollection, nextOverlays) {
        map.getSource('zoning').setData(nextCollection);
        map.getSource('planning').setData(overlayData(nextOverlays));
      }
    };
  }

  window.bangkokPlanningLayers = {add};
})();
