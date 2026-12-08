(() => {
  const utm47 = '+proj=utm +zone=47 +units=m +no_defs';
  const indianUtm = `${utm47} +ellps=evrst30`;
  const definitions = {
    'EPSG:4326': 'EPSG:4326',
    'EPSG:32647': `${utm47} +datum=WGS84`,
    // EPSG:1304. Use the explicit translation to avoid the default 1812 operation.
    'EPSG:24047': `${indianUtm} +towgs84=210,814,289`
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
    const projected = [666040.789, 1517230.521];
    const old = proj4(`${indianUtm} +towgs84=293,836,318,0.5,1.6,-2.8,2.1`, 'EPSG:4326', projected);
    const corrected = reprojectGeoJSON(turf.point(projected), 'EPSG:24047').geometry.coordinates;
    const thaiCommunity = proj4(`${indianUtm} +towgs84=204.4798,837.8940,294.7765`, 'EPSG:4326', projected);
    const from = proj4('EPSG:4326', definitions['EPSG:32647'], old);
    const to = proj4('EPSG:4326', definitions['EPSG:32647'], corrected);
    return {projected, old, corrected, thaiCommunity, east: to[0] - from[0], north: to[1] - from[1],
      metres: turf.distance(old, corrected, {units: 'meters'}),
      differenceFromThaiCommunity: turf.distance(thaiCommunity, corrected, {units: 'meters'})};
  }

  async function mount(map, before, font, Popup, plotEditor) {
    const {load} = window.bangkokData;
    const lookup = window.bangkokLookup;
    const plans = window.BANGKOK_PLANS;
    const select = document.querySelector('#zone-plan');
    const toggle = document.querySelector('#zones');
    const opacity = document.querySelector('#zone-opacity');
    const notice = document.querySelector('#zone-notice');
    const resultPanel = document.querySelector('#zone-lookup');
    const initial = new URLSearchParams(location.search).get('plan');
    const metrics = {};
    let plan;
    let layers;
    let popup;
    let pointRequest = 0;
    let planRequest = 0;
    let plotRequest = 0;
    let result;

    const transit = await load('transit');
    const footprints = lookup.stationFootprints(transit.stations);

    function updateOpacity() {
      document.querySelector('#zone-opacity-value').value = `${opacity.value}%`;
      for (const id of ['zone-fill', 'zone-hatch']) map.setPaintProperty(id, 'fill-opacity', Number(opacity.value) / 100);
    }

    async function showPlan(next) {
      const request = ++planRequest;
      const start = performance.now();
      popup?.remove();
      ++pointRequest;
      select.value = next;
      notice.textContent = 'Loading plan…';
      try {
        const [display, baseOverlays, roadside] = await Promise.all([
          load(`zones-${next}`), load(`overlays-${next}`), next === '2568-draft' ? load('roadside-2568-draft') : undefined
        ]);
        if (request !== planRequest) return;
        const overlays = roadside ? {...baseOverlays, roadside} : baseOverlays;
        if (layers) layers.setData(display, overlays);
        else {
          layers = window.bangkokPlanningLayers.add(map, before, font, display, overlays, transit);
          updateOpacity();
        }
        plan = next;
        const stats = plans[next];
        notice.textContent = `${stats.featureCount.toLocaleString('en')} mapped polygons · BMA`;
        await map.once('idle');
        if (request === planRequest) metrics[next] = {readyMs: performance.now(), overlayMs: performance.now() - start};
      } catch (error) {
        if (request !== planRequest) return;
        notice.textContent = error.message;
        if (plan) select.value = plan;
        else throw error;
      }
    }

    async function setPlot(plot) {
      const request = ++plotRequest;
      result = undefined;
      if (!plot) {
        lookup.renderPlot(resultPanel);
        return;
      }
      popup?.remove();
      ++pointRequest;
      resultPanel.hidden = false;
      resultPanel.textContent = 'Looking up both plans…';
      try {
        const comparison = await lookup.compare(plot, footprints);
        if (request !== plotRequest) return;
        lookup.renderPlot(resultPanel, comparison);
        result = comparison;
        return result;
      } catch (error) {
        if (request === plotRequest) resultPanel.textContent = `Plot lookup failed. ${error.message}`;
      }
    }

    select.addEventListener('change', () => showPlan(select.value));
    opacity.addEventListener('input', updateOpacity);
    toggle.addEventListener('change', () => {
      for (const id of ['zone-fill', 'zone-hatch', 'zone-outline']) {
        map.setLayoutProperty(id, 'visibility', toggle.checked ? 'visible' : 'none');
      }
      opacity.disabled = !toggle.checked;
      popup?.remove();
      ++pointRequest;
    });
    document.querySelector('#rail-buffer-toggle').addEventListener('change', event => {
      map.setLayoutProperty('rail-catchment', 'visibility', event.target.checked ? 'visible' : 'none');
    });
    document.querySelector('#planning-toggle').addEventListener('change', event => {
      for (const id of ['open-space-area', 'planting-strip', 'planned-road-area', 'planned-road-line',
        'planned-road-width', 'draft-road-width']) {
        map.setLayoutProperty(id, 'visibility', event.target.checked ? 'visible' : 'none');
      }
    });
    map.on('click', async event => {
      if (plotEditor.drawing() || !toggle.checked || !plan) return;
      const request = ++pointRequest;
      const active = plan;
      try {
        const zones = await lookup.point(active, [event.lngLat.lng, event.lngLat.lat]);
        if (request !== pointRequest || active !== plan || plotEditor.drawing()) return;
        popup?.remove();
        popup = new Popup({maxWidth: '300px'}).setLngLat(event.lngLat).setDOMContent(lookup.renderPoint(active, zones)).addTo(map);
      } catch (error) {
        if (request === pointRequest) notice.textContent = error.message;
      }
    });
    await showPlan(Object.hasOwn(plans, initial) ? initial : '2556');
    for (const element of [select, toggle, opacity, document.querySelector('#rail-buffer-toggle'),
      document.querySelector('#planning-toggle')]) element.disabled = false;
    return {setPlot, metrics, snapshot: () => result, activePlan: () => plan, transit: transit.stations,
      lookupPoint: lookup.point, comparePlot: plot => lookup.compare(plot, footprints)};
  }

  window.bangkokZoning = {mount, reprojectGeoJSON, silomDatumShift};
})();
