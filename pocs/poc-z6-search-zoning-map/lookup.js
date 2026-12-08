(() => {
  const {load, reads} = window.bangkokData;
  const plans = window.BANGKOK_PLANS;
  const indexes = new Map();
  const gazette = 'https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf';
  const names = {'2556': '2556 in force', '2568-draft': '2568 draft'};

  function extent([minX, minY, maxX, maxY]) {
    return {minX, minY, maxX, maxY};
  }

  function indexFor(plan) {
    if (!indexes.has(plan)) {
      const promise = load(`lookup-${plan}`).then(rows =>
        new RBush().load(rows.map(row => ({...extent(row), key: row[4]})))
      ).catch(error => {
        indexes.delete(plan);
        throw error;
      });
      indexes.set(plan, promise);
    }
    return indexes.get(plan);
  }

  async function candidates(plan, shape) {
    const box = extent(turf.bbox(shape));
    const index = await indexFor(plan);
    const matching = index.search(box);
    const files = [...new Set(matching.map(row => row.key))];
    const chunks = await Promise.all(files.map(load));
    return chunks.flatMap(chunk => chunk.features.filter(feature => {
      const [w, s, e, n] = turf.bbox(feature);
      return w <= box.maxX && s <= box.maxY && e >= box.minX && n >= box.minY;
    }));
  }

  function describe(plan, feature) {
    const p = feature.properties;
    const legal = plan === '2556';
    const mismatch = legal && ((p.far_law != null && p.far_law !== p.far_layer) ||
      (p.osr_law != null && p.osr_law !== p.osr_layer));
    return {id: feature.id, plan, code: p.zone, subzone: p.subzone, far: legal ? p.far_law : p.far_layer,
      osr: legal ? p.osr_law : p.osr_layer, mismatch, layerFar: p.far_layer, layerOsr: p.osr_layer,
      color: p.fillColor, colourName: p.LUP_COLOUR, source: plans[plan].source};
  }

  async function point(plan, coordinates) {
    const query = turf.point(coordinates);
    return (await candidates(plan, query)).filter(feature => turf.booleanPointInPolygon(query, feature))
      .map(feature => describe(plan, feature));
  }

  function union(features) {
    return features.length > 1 ? turf.union(turf.featureCollection(features)) : features[0];
  }

  async function split(plan, plot, area) {
    const intersections = [];
    const rows = [];
    for (const feature of await candidates(plan, plot)) {
      const intersection = turf.intersect(turf.featureCollection([plot, feature]));
      if (!intersection) continue;
      const squareMetres = turf.area(intersection);
      if (!squareMetres) continue;
      intersections.push(intersection);
      rows.push({...describe(plan, feature), squareMetres, percent: 100 * squareMetres / area});
    }
    rows.sort((a, b) => b.squareMetres - a.squareMetres);
    const coverage = union(intersections);
    const coveredArea = coverage ? turf.area(coverage) : 0;
    const total = rows.reduce((sum, row) => sum + row.squareMetres, 0);
    return {plan, rows, uncovered: Math.max(0, area - coveredArea), overlap: Math.max(0, total - coveredArea)};
  }

  function stationFootprints(transit) {
    const platforms = transit.features.filter(feature => feature.properties.kind === 'platform');
    const mapped = new Set(platforms.map(({properties: p}) => `${p.stationId}/${p.lines[0]}`));
    const fallbacks = transit.features.filter(feature => feature.properties.kind !== 'platform')
      .flatMap(feature => feature.properties.lines.filter(line => !mapped.has(`${feature.properties.stationId}/${line}`))
        .map(line => ({...feature, properties: {...feature.properties, lines: [line]}})));
    return [...platforms, ...fallbacks].map(({geometry, properties: p}) => {
      const footprint = turf.feature(p.footprint ?? geometry);
      return {footprint, bounds: turf.bbox(footprint), station: p};
    });
  }

  function edges(geometry) {
    const result = [];
    turf.flattenEach(geometry, feature => {
      if (feature.geometry.type === 'LineString') result.push(feature);
      if (feature.geometry.type === 'Polygon') {
        result.push(...feature.geometry.coordinates.map(ring => turf.lineString(ring)));
      }
    });
    return result;
  }

  function nearest(plot, stations) {
    const [w, s, e, n] = turf.bbox(plot);
    const plotEdges = edges(plot);
    const distance = (point, line) => turf.pointToLineDistance(point, line, {units: 'meters', method: 'geodesic'});
    const candidates = stations.map(row => {
      const [sw, ss, se, sn] = row.bounds;
      const dx = Math.max(0, w - se, sw - e);
      const dy = Math.max(0, s - sn, ss - n);
      return {...row, lowerBound: Math.hypot(dx, dy) * 100000};
    }).sort((a, b) => a.lowerBound - b.lowerBound);
    let best;
    for (const {footprint, station, lowerBound} of candidates) {
      if (best && lowerBound > best.metres) break;
      let metres = 0;
      if (!turf.booleanIntersects(plot, footprint)) {
        metres = Infinity;
        turf.coordEach(footprint, point => {
          for (const edge of plotEdges) metres = Math.min(metres, distance(point, edge));
        });
        const platformEdges = edges(footprint);
        turf.coordEach(plot, point => {
          for (const edge of platformEdges) metres = Math.min(metres, distance(point, edge));
        });
      }
      if (!best || metres < best.metres) best = {name: station.name, line: station.lines[0], metres,
        within500m: metres <= 500, kind: station.kind, osm: station.osm};
    }
    return best;
  }

  async function compare(plot, stations) {
    const start = performance.now();
    const before = reads.length;
    const area = turf.area(plot);
    if (!area) throw new Error('Plot has no area.');
    const [current, draft, currentOverlays, draftRoadside] = await Promise.all([
      split('2556', plot, area), split('2568-draft', plot, area),
      load('overlays-2556'), load('roadside-2568-draft')
    ]);
    current.planting = currentOverlays.planting.features.filter(feature =>
      feature.properties.kind === 'ล.2' && turf.booleanIntersects(plot, feature)).map(feature => feature.properties);
    draft.planting = draftRoadside.features.filter(feature =>
      turf.booleanIntersects(plot, feature)).map(feature => feature.properties);
    const station = nearest(plot, stations);
    return {area, plans: [current, draft], station, lookupMs: performance.now() - start,
      dataReads: reads.slice(before)};
  }

  function append(parent, tag, content) {
    const element = document.createElement(tag);
    if (content !== undefined) element.textContent = content;
    parent.append(element);
    return element;
  }

  const format = new Intl.NumberFormat('en', {maximumFractionDigits: 2});
  const number = value => value == null ? '—' : format.format(value);
  const far = value => value == null ? '—' : `${number(value)}:1`;
  const osr = value => value == null ? '—' : `${number(value)}%`;

  function source(parent, url, caption) {
    const link = append(parent, 'a', caption);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    return link;
  }

  function renderPoint(plan, zones, levels = ['h2', 'h3']) {
    const panel = document.createElement('div');
    panel.dataset.plan = plan;
    append(panel, levels[0], names[plan]);
    if (!zones.length) append(panel, 'p', 'No mapped zone at this point.');
    for (const zone of zones) {
      const heading = append(panel, levels[1], zone.subzone && zone.subzone !== zone.code ? `${zone.code} · ${zone.subzone}` : zone.code);
      heading.dataset.zone = zone.code;
      if (zone.subzone) heading.dataset.subzone = zone.subzone;
      if (zone.colourName) append(panel, 'p', zone.colourName);
      const basis = plan === '2556' ? 'Law' : 'Draft GIS layer';
      append(panel, 'p', `${basis} · FAR ${far(zone.far)} · OSR ${osr(zone.osr)}`);
      if (zone.mismatch) append(panel, 'p', `GIS mismatch · FAR ${far(zone.layerFar)} · OSR ${osr(zone.layerOsr)}`);
      source(append(panel, 'p'), zone.source, 'BMA source');
      if (plan === '2556') source(append(panel, 'p'), gazette, '2013 Gazette');
    }
    return panel;
  }

  function renderPlot(container, result) {
    container.replaceChildren();
    container.hidden = !result;
    if (!result) return;
    append(container, 'h2', `Plot · ${number(result.area)} m²`);
    const comparison = append(container, 'div');
    comparison.className = 'plan-comparison';
    for (const part of result.plans) {
      const panel = append(comparison, 'section');
      append(panel, 'h3', names[part.plan]);
      const table = append(panel, 'table');
      table.setAttribute('aria-label', names[part.plan]);
      const head = append(append(table, 'thead'), 'tr');
      for (const label of ['Zone', 'm² (%)', 'FAR', 'OSR']) append(head, 'th', label).scope = 'col';
      const body = append(table, 'tbody');
      for (const zone of part.rows) {
        const row = append(body, 'tr');
        const cell = append(row, 'th');
        cell.scope = 'row';
        const swatch = append(cell, 'span');
        swatch.style.setProperty('--zone-color', zone.color);
        source(cell, zone.source, zone.subzone || zone.code);
        if (zone.mismatch) append(cell, 'small', 'GIS mismatch');
        append(row, 'td', `${number(zone.squareMetres)} (${number(zone.percent)}%)`);
        append(row, 'td', far(zone.far));
        append(row, 'td', osr(zone.osr));
      }
      if (part.uncovered >= 0.01) append(panel, 'p', `${number(part.uncovered)} m² outside mapped zones.`);
      if (part.overlap >= 0.01) append(panel, 'p', `${number(part.overlap)} m² of overlap.`);
      const plantingLabel = part.plan === '2556' ? 'ล.2 road line' : 'ลถ. draft roadside';
      const roadNames = [...new Set(part.planting.map(feature => feature.name || feature.code))];
      append(panel, 'p', roadNames.length ? `Touches ${plantingLabel} · ${roadNames.join(', ')}` : `${plantingLabel} · no intersection`);
    }
    const station = result.station;
    if (station) append(container, 'p', `Nearest rail · ${station.name} (${station.line}) · ${number(station.metres)} m to ${station.kind} · ${station.within500m ? 'within' : 'beyond'} 500 m`);
  }

  window.bangkokLookup = {point, compare, stationFootprints, renderPoint, renderPlot};
})();
