(() => {
  const plan2556 = '2556';
  const draftPlan = '2568-draft';
  const fallbackColor = '#748588';
  const gazette = 'https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf';
  const utm47 = '+proj=utm +zone=47 +units=m +no_defs';
  const indianUtm = `${utm47} +ellps=evrst30`;
  const definitions = {
    'EPSG:4326': 'EPSG:4326',
    'EPSG:32647': `${utm47} +datum=WGS84`,
    // EPSG:1812 is the position-vector operation for onshore Thailand.
    'EPSG:24047': `${indianUtm} +towgs84=293,836,318,0.5,1.6,-2.8,2.1`
  };

  function reprojectGeoJSON(geojson, epsg) {
    const code = String(epsg).toUpperCase().replace(/^(\d+)$/, 'EPSG:$1');
    if (!Object.hasOwn(definitions, code)) throw new Error(`Unsupported CRS: ${epsg}`);
    const convert = proj4(definitions[code], 'EPSG:4326');
    const coordinateDepth = {Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3};

    function coordinates(value, depth) {
      if (depth) return value.map(child => coordinates(child, depth - 1));
      const [x, y, ...rest] = value;
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('GeoJSON coordinates must be finite numbers.');
      return [...convert.forward([x, y]), ...rest];
    }

    function project(object) {
      if (object === null) return null;
      const {bbox, crs, ...result} = object;
      switch (result.type) {
        case 'FeatureCollection': return {...result, features: result.features.map(project)};
        case 'Feature': return {...result, geometry: project(result.geometry)};
        case 'GeometryCollection': return {...result, geometries: result.geometries.map(project)};
        default: {
          if (!Object.hasOwn(coordinateDepth, result.type)) throw new Error(`Unsupported GeoJSON type: ${result.type}`);
          return {...result, coordinates: coordinates(result.coordinates, coordinateDepth[result.type])};
        }
      }
    }

    return project(geojson);
  }

  function silomDatumShift() {
    const reference = [100.5308, 13.7227];
    const projected = proj4('EPSG:4326', definitions['EPSG:24047'], reference);
    const corrected = reprojectGeoJSON(turf.point(projected), 'EPSG:24047').geometry.coordinates;
    const uncorrected = proj4(indianUtm, 'EPSG:4326', projected);
    return {projected, corrected, uncorrected, metres: turf.distance(corrected, uncorrected, {units: 'meters'})};
  }

  async function loadData() {
    if (location.protocol === 'file:') return window.ZONING_DATA;
    const files = {zones: 'zones.geojson', rules: 'zone-rules.json', stations: 'stations.geojson'};
    const entries = await Promise.all(Object.entries(files).map(async ([key, file]) => {
      const response = await fetch(`data/${file}`);
      if (!response.ok) throw new Error(`${file} returned HTTP ${response.status}`);
      return [key, await response.json()];
    }));
    return Object.fromEntries(entries);
  }

  function extent([minX, minY, maxX, maxY]) {
    return {minX, minY, maxX, maxY};
  }

  function buildPlans(zones, rules) {
    if (zones?.type !== 'FeatureCollection') throw new Error('Zones must be a GeoJSON FeatureCollection.');
    const groups = new Map();
    for (const feature of zones.features) {
      const {zone, plan = plan2556} = feature.properties || {};
      if (typeof zone !== 'string' || !zone.trim() || !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) {
        throw new Error('Each zone needs a zone code and a Polygon or MultiPolygon.');
      }
      if (![plan2556, draftPlan].includes(plan)) throw new Error(`Unsupported plan: ${plan}`);
      turf.coordEach(feature, ([lon, lat]) => {
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
          throw new Error(`Zone ${zone} needs EPSG:4326 coordinates in longitude, latitude order.`);
        }
      });
      const code = zone.trim();
      const rule = Object.hasOwn(rules, code) ? rules[code] : undefined;
      const styled = {...feature, properties: {...feature.properties, zone: code,
        fillColor: rule?.color ?? fallbackColor, hatched: Boolean(rule?.hatched)}};
      if (!groups.has(plan)) groups.set(plan, []);
      groups.get(plan).push(styled);
    }
    if (!groups.size) groups.set(plan2556, []);
    return new Map([...groups].map(([plan, features]) => {
      const index = new RBush();
      index.load(features.map(feature => ({...extent(turf.bbox(feature, {recompute: true})), feature})));
      return [plan, {collection: turf.featureCollection(features), index}];
    }));
  }

  function combined(features) {
    if (features.length <= 1) return features[0];
    return turf.union(turf.featureCollection(features));
  }

  function nearestStation(plot, stations) {
    const edges = [];
    turf.flattenEach(plot, polygon => {
      for (const ring of polygon.geometry.coordinates) edges.push(turf.lineString(ring));
    });
    let nearest;
    for (const station of stations.features) {
      if (station.geometry?.type !== 'Point') continue;
      const metres = turf.booleanPointInPolygon(station, plot) ? 0 : Math.min(...edges.map(edge =>
        turf.pointToLineDistance(station, edge, {units: 'meters', method: 'geodesic'})));
      if (!nearest || metres < nearest.metres) {
        nearest = {name: station.properties?.name ?? 'Unnamed station', metres, within500m: metres <= 500};
      }
    }
    return nearest;
  }

  function lookupPlot(plot, plan, index, rules, stations) {
    const started = performance.now();
    const area = turf.area(plot);
    if (!area) throw new Error('Plot has no area.');
    const groups = new Map();
    for (const {feature} of index.search(extent(turf.bbox(plot, {recompute: true})))) {
      const intersection = turf.intersect(turf.featureCollection([plot, feature]));
      if (!intersection && !turf.booleanIntersects(plot, feature)) continue;
      const code = feature.properties.zone;
      if (!groups.has(code)) groups.set(code, []);
      if (intersection) groups.get(code).push(intersection);
    }
    const covered = [];
    const zones = [...groups].map(([code, pieces]) => {
      const geometry = combined(pieces);
      if (geometry) covered.push(geometry);
      const squareMetres = geometry ? turf.area(geometry) : 0;
      const rule = Object.hasOwn(rules, code) ? rules[code] : undefined;
      return {code, squareMetres, percent: 100 * squareMetres / area, color: rule?.color ?? fallbackColor,
        rule: plan === plan2556 ? rule : undefined};
    }).sort((a, b) => b.squareMetres - a.squareMetres || a.code.localeCompare(b.code, 'th'));
    const coverage = combined(covered);
    const coveredArea = coverage ? turf.area(coverage) : 0;
    const station = nearestStation(plot, stations);
    return {plan, area, zones, station, uncoveredArea: Math.max(0, area - coveredArea),
      overlapArea: Math.max(0, zones.reduce((sum, zone) => sum + zone.squareMetres, 0) - coveredArea),
      lookupMs: performance.now() - started};
  }

  function renderLookup(container, result) {
    container.replaceChildren();
    container.hidden = !result;
    if (!result) return;
    const number = new Intl.NumberFormat('en', {maximumFractionDigits: 1});
    function append(parent, tag, content) {
      const element = document.createElement(tag);
      if (content !== undefined) element.textContent = content;
      parent.append(element);
      return element;
    }
    append(container, 'h2', `Plot zoning · ${number.format(result.area)} m²`);
    if (result.zones.length) {
      const table = append(container, 'table');
      table.setAttribute('aria-label', 'Zone area and density limits');
      const headings = append(append(table, 'thead'), 'tr');
      for (const name of ['Zone', 'm²', '%', 'FAR max', 'OSR min']) append(headings, 'th', name).scope = 'col';
      const body = append(table, 'tbody');
      for (const zone of result.zones) {
        const row = append(body, 'tr');
        const code = append(row, 'th');
        code.scope = 'row';
        if (zone.rule) code.title = zone.rule.category;
        append(code, 'span').style.setProperty('--zone-color', zone.color);
        if (zone.rule) {
          const link = append(code, 'a', zone.code);
          link.href = `${gazette}#page=${zone.rule.page}`;
          link.title = `B.E. 2556 clauses ${zone.rule.clause}`;
          link.target = '_blank';
          link.rel = 'noopener';
        } else {
          code.append(zone.code);
        }
        append(row, 'td', number.format(zone.squareMetres));
        append(row, 'td', number.format(zone.percent));
        append(row, 'td', zone.rule?.far != null ? `${zone.rule.far}:1` : '—');
        append(row, 'td', zone.rule?.osr != null ? `${zone.rule.osr}%` : '—');
      }
      append(container, 'p', result.plan === draftPlan ? 'Draft density limits are unavailable.' : 'Each part uses its own zone limits.');
    } else {
      append(container, 'p', 'No mapped zone touches this plot.');
    }
    if (result.zones.length && result.uncoveredArea >= 0.1) {
      append(container, 'p', `${number.format(result.uncoveredArea)} m² outside mapped zones.`);
    }
    if (result.overlapArea >= 0.1) {
      append(container, 'p', `Zone shares overlap by ${number.format(result.overlapArea)} m².`);
    }
    const {station} = result;
    if (station) {
      const status = station.within500m ? 'within 500 m' : 'beyond 500 m';
      append(container, 'p', `Nearest sample station point · ${station.name}, ${number.format(station.metres)} m (${status}).`);
      append(container, 'p', 'Clause 37 uses the station platform boundary.');
    } else {
      append(container, 'p', 'No station points available.');
    }
  }

  function addZoneLayers(map, collection, before, font) {
    const source = 'zoning';
    const labelSource = 'zoning-labels';
    const color = ['get', 'fillColor'];
    const hatched = ['==', ['get', 'hatched'], true];
    const fillLayers = ['zone-fill', 'zone-hatch'];
    const size = 8;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const rgba = (x + y) % size < 2 ? [55, 118, 75, 255] : [244, 248, 238, 255];
        data.set(rgba, (y * size + x) * 4);
      }
    }
    map.addImage('zone-green-hatch', {width: size, height: size, data});
    map.addSource(source, {type: 'geojson', data: collection});
    const layers = [
      {id: fillLayers[0], type: 'fill', filter: ['!', hatched], paint: {'fill-color': color, 'fill-antialias': false}},
      {id: fillLayers[1], type: 'fill', filter: hatched, paint: {'fill-pattern': 'zone-green-hatch', 'fill-antialias': false}},
      {id: 'zone-outline', type: 'line', paint: {
        'line-color': ['case', hatched, '#37764b', '#62433c'], 'line-width': 1.6, 'line-opacity': 0.82}}
    ];
    for (const layer of layers) map.addLayer({...layer, source}, before);
    function labelPoints(zones) {
      return turf.featureCollection(zones.features.map(feature => {
        const point = turf.pointOnFeature(feature);
        point.properties = {zone: feature.properties.zone};
        return point;
      }));
    }
    map.addSource(labelSource, {type: 'geojson', data: labelPoints(collection)});
    map.addLayer({id: 'zone-label', type: 'symbol', source: labelSource, minzoom: 12, layout: {
      'text-field': ['get', 'zone'], 'text-font': [font], 'text-size': 19, 'text-padding': 3,
      'text-allow-overlap': true, 'text-ignore-placement': true
    }, paint: {'text-color': '#2f221f', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.7}});
    return {source, labelSource, fillLayers, layerIds: [...layers.map(layer => layer.id), 'zone-label'],
      setData(zones) {
        map.getSource(source).setData(zones);
        map.getSource(labelSource).setData(labelPoints(zones));
      }};
  }

  async function mount(map, before, font) {
    const started = performance.now();
    const {zones, rules, stations} = await loadData();
    const toggle = document.querySelector('#zones');
    const opacity = document.querySelector('#zone-opacity');
    const output = document.querySelector('#zone-opacity-value');
    const planControl = document.querySelector('#zone-plan');
    const notice = document.querySelector('#zone-notice');
    const results = document.querySelector('#zone-lookup');
    const metrics = {loadMs: null};
    let plans = buildPlans(zones, rules);
    let plan = plans.has(plan2556) ? plan2556 : draftPlan;
    let plot;
    let result;
    const {source, labelSource, fillLayers, layerIds, setData} = addZoneLayers(map, plans.get(plan).collection, before, font);
    const pending = new Set([source, labelSource]);
    function measureLoad(event) {
      if (!event.isSourceLoaded || !pending.delete(event.sourceId) || pending.size) return;
      metrics.loadMs = performance.now() - started;
      map.off('sourcedata', measureLoad);
    }
    map.on('sourcedata', measureLoad);

    function setPlot(nextPlot) {
      plot = nextPlot;
      try {
        result = plot ? lookupPlot(plot, plan, plans.get(plan).index, rules, stations) : undefined;
        renderLookup(results, result);
      } catch (error) {
        result = undefined;
        results.hidden = false;
        results.textContent = `Plot lookup failed. ${error.message}`;
      }
      return result;
    }

    function updateNotice() {
      const {features} = plans.get(plan).collection;
      const sample = features.some(feature => feature.properties.source === 'SAMPLE - not real');
      notice.textContent = sample ? 'Sample zones · invented boundaries' : `${plan} · ${features.length} zone polygons`;
    }

    function selectPlan(nextPlan) {
      plan = nextPlan;
      setData(plans.get(plan).collection);
      updateNotice();
      setPlot(plot);
    }

    function updatePlanControl() {
      const names = {[plan2556]: '2556 · 2013 plan', [draftPlan]: '2568 · draft'};
      planControl.replaceChildren(...[...plans.keys()].sort().map(key => new Option(names[key], key)));
      planControl.value = plan;
      planControl.parentElement.hidden = plans.size < 2;
    }

    function updateOpacity() {
      output.value = `${opacity.value}%`;
      for (const id of fillLayers) map.setPaintProperty(id, 'fill-opacity', Number(opacity.value) / 100);
    }

    planControl.addEventListener('change', () => selectPlan(planControl.value));
    opacity.addEventListener('input', updateOpacity);
    toggle.addEventListener('change', () => {
      for (const id of layerIds) map.setLayoutProperty(id, 'visibility', toggle.checked ? 'visible' : 'none');
      opacity.disabled = !toggle.checked;
    });
    updatePlanControl();
    updateNotice();
    updateOpacity();
    toggle.disabled = false;
    opacity.disabled = false;

    return {setPlot, metrics, snapshot: () => result, importZones(geojson, epsg) {
      const collection = reprojectGeoJSON(geojson, epsg);
      plans = buildPlans(collection, rules);
      selectPlan(plans.has(plan) ? plan : plans.keys().next().value);
      updatePlanControl();
      return collection;
    }};
  }

  window.bangkokZoning = {mount, reprojectGeoJSON, silomDatumShift};
})();
