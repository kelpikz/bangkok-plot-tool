(() => {
  const segmenter = new Intl.Segmenter('th', {granularity: 'word'});
  const normalize = text => text.normalize('NFKC').toLowerCase().trim()
    .replace(/[๐-๙]/g, char => String(char.charCodeAt(0) - 0x0e50))
    .replace(/\bsi[\s-]+lom\b/g, 'silom');
  const compact = text => normalize(text).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const words = text => Array.from(segmenter.segment(normalize(text)))
    .filter(part => part.isWordLike).map(part => part.segment);
  const streetWords = new Set(['road', 'street', 'soi', 'alley', 'thanon', 'ถนน', 'ซอย', 'rd']);
  const streetKey = text => compact(words(text).filter(word => !streetWords.has(word)).join(' '));

  window.startBangkokSearch = async (select) => {
    const input = document.querySelector('#query');
    const list = document.querySelector('#results');
    const status = document.querySelector('#search-status');
    const photon = document.querySelector('#photon');
    const records = window.BANGKOK_SEARCH_ROWS.map(([name, alias, kind, lon, lat], id) => ({
      id, name, alias, kind, lon, lat
    }));
    const index = new MiniSearch({fields: ['name', 'alias'], tokenize: words});
    const started = performance.now();
    await index.addAllAsync(records, {chunkSize: 4000});
    const buildMs = performance.now() - started;
    const ready = `${records.length.toLocaleString('en')} local entries`;
    status.textContent = ready;
    input.disabled = false;

    function search(value, limit = 8) {
      const query = compact(value);
      if (query.length < 2) return [];
      const streetQuery = streetKey(value);
      const options = {combineWith: 'AND', prefix: (term, i, terms) => i === terms.length - 1,
        fuzzy: term => /^\p{Script=Latin}{6,}$/u.test(term) ? 0.15 : false};
      const hits = index.search(value, options);
      if (/\bsoi\b|\broad\b|\bstreet\b|ซอย|ถนน/i.test(value) && streetQuery) {
        const shortQuery = words(value).filter(word => !streetWords.has(word)).join(' ');
        const seen = new Set(hits.map(hit => hit.id));
        hits.push(...index.search(shortQuery, options).filter(hit => !seen.has(hit.id) && records[hit.id].kind === 'street'));
      }
      const ranked = hits.map(hit => {
        const record = records[hit.id];
        const names = [record.name, record.alias].filter(Boolean);
        const exact = names.some(name => compact(name) === query);
        const starts = names.some(name => compact(name).startsWith(query));
        const exactStreet = record.kind === 'street' && streetQuery && names.some(name => streetKey(name) === streetQuery);
        return {record, rank: Math.min(hit.score, 80) + (exact ? 120 : 0) + (exactStreet ? 160 : 0) + (starts ? 20 : 0)};
      }).sort((a, b) => b.rank - a.rank || a.record.name.length - b.record.name.length || a.record.id - b.record.id);
      const results = [];
      for (const {record} of ranked) {
        const duplicate = results.some(previous => compact(previous.name) === compact(record.name) &&
          Math.hypot(previous.lon - record.lon, previous.lat - record.lat) < 0.012);
        if (!duplicate) results.push(record);
        if (results.length === limit) break;
      }
      return results;
    }

    function render(results) {
      list.replaceChildren();
      for (const record of results) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        const title = document.createElement('span');
        const detail = document.createElement('small');
        title.textContent = record.name;
        detail.textContent = [record.alias, record.kind.replaceAll('_', ' ')].filter(Boolean).join(' · ');
        button.append(title, detail);
        item.append(button);
        list.append(item);
        button.addEventListener('click', () => {
          input.value = record.name;
          render([]);
          status.textContent = ready;
          photon.hidden = true;
          select(record);
        });
      }
      list.hidden = !results.length;
    }

    let timer;
    let request;
    function updateResults() {
      const value = input.value.trim();
      const results = search(value);
      render(results);
      photon.hidden = Boolean(results.length) || compact(value).length < 3;
      status.textContent = results.length || compact(value).length < 2 ? ready : 'No local matches';
    }
    input.addEventListener('input', () => {
      clearTimeout(timer);
      request?.abort();
      render([]);
      photon.hidden = true;
      timer = setTimeout(updateResults, 120);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        clearTimeout(timer);
        render([]);
      }
      if (event.key === 'ArrowDown' || event.key === 'Enter') {
        clearTimeout(timer);
        if (list.hidden) updateResults();
        const first = list.querySelector('button');
        if (event.key === 'Enter') first?.click();
        else first?.focus();
        event.preventDefault();
      }
    });
    list.addEventListener('keydown', event => {
      const buttons = Array.from(list.querySelectorAll('button'));
      const position = buttons.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') buttons[position + 1]?.focus();
      if (event.key === 'ArrowUp') (buttons[position - 1] || input).focus();
      if (event.key === 'Escape') { render([]); input.focus(); }
      if (['ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)) event.preventDefault();
    });

    const photonCache = new Map();
    photon.addEventListener('click', async () => {
      const value = input.value.trim();
      if (compact(value).length < 3 || search(value, 1).length) return;
      if (photonCache.has(value)) {
        const results = photonCache.get(value);
        render(results);
        status.textContent = results.length ? 'Photon results · OpenStreetMap' : 'No Photon matches';
        return;
      }
      const params = new URLSearchParams({q: value, bbox: '100.3279,13.4939,100.9385,13.9551', limit: '5'});
      request?.abort();
      const pending = new AbortController();
      request = pending;
      photon.disabled = true;
      status.textContent = 'Searching Photon';
      try {
        const response = await fetch(`https://photon.komoot.io/api/?${params}`, {
          signal: AbortSignal.any([pending.signal, AbortSignal.timeout(8000)])
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const results = data.features.filter(f => f.geometry?.type === 'Point' && f.properties.name).map(f => ({
          name: f.properties.name, alias: f.properties.district || '', kind: 'Photon · OpenStreetMap',
          lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1]
        }));
        photonCache.set(value, results);
        if (value === input.value.trim()) {
          render(results);
          status.textContent = results.length ? 'Photon results · OpenStreetMap' : 'No Photon matches';
        }
      } catch {
        if (!pending.signal.aborted) status.textContent = 'Photon is unavailable';
      } finally {
        if (request === pending) photon.disabled = false;
      }
    });
    return {search, buildMs, documents: index.documentCount, terms: index.termCount,
      serialize: () => JSON.stringify(index)};
  };
})();
