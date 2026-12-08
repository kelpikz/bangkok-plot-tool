(() => {
  const input = document.querySelector('#query');
  const list = document.querySelector('#results');
  const status = document.querySelector('#status');
  const {compact, merge} = BangkokSearch;
  let core, pois, map, marker, timer, selected;
  let serial = 0;
  let mapProblem = '';

  import('https://cdn.jsdelivr.net/npm/maplibre-gl@6.21.0/dist/maplibre-gl.mjs').then(gl => {
    map = new gl.Map({container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [100.535, 13.74], zoom: 11.5, maxZoom: 20});
    map.addControl(new gl.NavigationControl(), 'top-right');
    marker = new gl.Marker({color: '#087568'});
    if (selected) flyTo(selected);
  }).catch(() => {
    mapProblem = ' · Map needs WebGL and an internet connection';
    status.textContent += mapProblem;
  });

  function render(results) {
    list.replaceChildren();
    list.hidden = results.length === 0;
    for (const result of results) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const details = document.createElement('small');
      button.type = 'button';
      button.textContent = result.name;
      details.textContent = [result.alias, result.network || result.kind.replaceAll('_', ' ')].filter(Boolean).join(' · ');
      button.append(details);
      button.addEventListener('click', () => choose(result));
      item.append(button);
      list.append(item);
    }
  }

  function choose(result) {
    serial++;
    clearTimeout(timer);
    input.value = result.name;
    selected = result;
    if (map) flyTo(result);
    render([]);
    input.focus();
    status.textContent = `${result.lat.toFixed(5)}, ${result.lon.toFixed(5)}${mapProblem}`;
  }

  function flyTo(result) {
    const center = [result.lon, result.lat];
    const zoom = result.kind === 'airport' ? 13 : result.kind === 'district' ? 13.5 : 16;
    marker.setLngLat(center).addTo(map);
    map.flyTo({center, zoom, duration: 950});
  }

  async function update() {
    const request = ++serial;
    const query = input.value;
    if (!core || compact(query).length < 2) {
      render([]);
      status.textContent = 'Search landmarks, streets, stations, and places' + mapProblem;
      return;
    }
    render(merge(core, pois, query, 8));
    if (pois) {
      status.textContent = (list.hidden ? 'No local matches' : 'Local matches') + mapProblem;
      return;
    }
    status.textContent = 'Loading more places' + mapProblem;
    try {
      ({index: pois} = await loadBangkokIndex('pois'));
      if (request !== serial) return;
      // Keep keyboard focus stable when the larger index arrives.
      if (!list.contains(document.activeElement)) render(merge(core, pois, query, 8));
      status.textContent = (list.hidden ? 'No local matches' : 'Local matches') + mapProblem;
    } catch {
      if (request === serial) status.textContent = 'More places could not load' + mapProblem;
    }
  }

  input.addEventListener('input', () => {
    serial++;
    render([]);
    clearTimeout(timer);
    timer = setTimeout(update, 120);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      serial++;
      clearTimeout(timer);
      render([]);
    }
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      clearTimeout(timer);
      if (list.hidden) void update();
      const first = list.querySelector('button');
      if (event.key === 'Enter') first?.click();
      else first?.focus();
      event.preventDefault();
    }
  });
  list.addEventListener('keydown', event => {
    const buttons = [...list.querySelectorAll('button')];
    const current = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') buttons[current + 1]?.focus();
    if (event.key === 'ArrowUp') (buttons[current - 1] || input).focus();
    if (event.key === 'Escape') {
      serial++;
      render([]);
      input.focus();
    }
    if (['ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)) event.preventDefault();
  });

  loadBangkokIndex('core').then(({index}) => {
    core = index;
    input.disabled = false;
    status.textContent = 'Search landmarks, streets, stations, and places' + mapProblem;
  }).catch(() => { status.textContent = 'The local search index could not load' + mapProblem; });
})();
