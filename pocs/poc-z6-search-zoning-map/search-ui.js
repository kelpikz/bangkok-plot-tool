window.mountBangkokSearch = select => {
  const input = document.querySelector('#query');
  const list = document.querySelector('#results');
  const status = document.querySelector('#search-status');
  const {compact, merge} = BangkokSearch;
  const prompt = 'Landmarks, streets, stations, districts, and subdistricts';
  let core;
  let poiIndex;
  let timer;
  let request = 0;
  let typedAt = 0;
  let last;
  const find = (query, limit) => merge(core, poiIndex, query, limit);

  function render(results) {
    list.replaceChildren();
    list.hidden = results.length === 0;
    for (const result of results) {
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('span');
      name.textContent = result.name;
      const details = document.createElement('small');
      details.textContent = [result.alias, result.district || result.network || result.kind.replaceAll('_', ' ')]
        .filter(Boolean).join(' · ');
      button.append(name, details);
      button.addEventListener('click', () => {
        ++request;
        clearTimeout(timer);
        input.value = result.name;
        render([]);
        status.textContent = `${result.lat.toFixed(5)}, ${result.lon.toFixed(5)}`;
        select(result);
        input.focus();
      });
      const item = document.createElement('li');
      item.append(button);
      list.append(item);
    }
  }

  function publish(query, complete) {
    const start = performance.now();
    const results = find(query, 8);
    const engineMs = performance.now() - start;
    if (!list.contains(document.activeElement)) render(results);
    const visibleMs = performance.now() - typedAt;
    const initialMs = last?.query === query ? last.initialMs : visibleMs;
    last = {query, complete, results, engineMs, visibleMs, initialMs};
    status.textContent = complete ? (list.hidden ? 'No local matches' : 'Local matches') : 'Loading more places…';
  }

  async function update() {
    const serial = ++request;
    const query = input.value;
    if (!core || compact(query).length < 2) {
      render([]);
      status.textContent = core ? prompt : 'Loading local search…';
      return;
    }
    publish(query, Boolean(poiIndex));
    if (poiIndex) return;
    try {
      ({index: poiIndex} = await loadBangkokIndex('pois'));
      if (serial === request) publish(query, true);
    } catch {
      if (serial === request) status.textContent = 'More places could not load. Local matches are still available.';
    }
  }

  input.addEventListener('input', event => {
    ++request;
    clearTimeout(timer);
    render([]);
    last = undefined;
    typedAt = performance.now();
    if (!event.isComposing) timer = setTimeout(update, 120);
  });
  input.addEventListener('compositionend', () => {
    clearTimeout(timer);
    typedAt = performance.now();
    timer = setTimeout(update, 120);
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      ++request;
      clearTimeout(timer);
      render([]);
      status.textContent = prompt;
    }
    if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
    clearTimeout(timer);
    if (list.hidden) void update();
    const first = list.querySelector('button');
    if (event.key === 'Enter') first?.click();
    else first?.focus();
    event.preventDefault();
  });
  list.addEventListener('keydown', event => {
    const buttons = [...list.querySelectorAll('button')];
    const current = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') buttons[current + 1]?.focus();
    if (event.key === 'ArrowUp') (buttons[current - 1] || input).focus();
    if (event.key === 'Escape') {
      ++request;
      render([]);
      status.textContent = prompt;
      input.focus();
    }
    if (['ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)) event.preventDefault();
  });

  const ready = loadBangkokIndex('core').then(({index, loadMs}) => {
    core = index;
    input.disabled = false;
    status.textContent = prompt;
    return {loadMs, readyAt: performance.now()};
  }).catch(() => {
    status.textContent = 'The local search index could not load.';
  });

  function reset() {
    ++request;
    clearTimeout(timer);
    input.value = '';
    last = undefined;
    render([]);
    if (core) status.textContent = prompt;
  }

  return {ready, reset, find, snapshot: () => last};
};
