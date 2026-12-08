(() => {
  const segmenter = new Intl.Segmenter('th', {granularity: 'word'});
  const normalize = value => value.normalize('NFKC').toLowerCase().trim()
    .replace(/[๐-๙]/g, char => String(char.charCodeAt(0) - 0x0e50))
    .replace(/\bsi[\s-]+lom\b/g, 'silom');
  const compact = value => normalize(value).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const terms = value => Array.from(segmenter.segment(normalize(value)))
    .filter(part => part.isWordLike).map(part => part.segment);
  const roadWords = /(?:\b(?:road|street|soi|alley|thanon|rd)\b|ถนน|ซอย)/gu;
  const roadKey = value => normalize(value).replace(roadWords, '').replace(/[^\p{L}\p{M}\p{N}/]/gu, '');
  const exactKey = value => `=${compact(value)}`;
  const streetKey = value => `/${roadKey(value)}`;

  function requestedKind(value) {
    const query = normalize(value);
    if (/^แขวง|^khwaeng\b|\bsubdistrict$/.test(query)) return 'subdistrict';
    if (/^เขต|^khet\b|\bdistrict$/.test(query)) return 'district';
    if (/^(?:ถนน|ซอย)|\b(?:road|street|soi|thanon)\b/.test(query)) return 'street';
  }

  function lowerBound(values, target, start = 0) {
    let end = values.length;
    while (start < end) {
      const middle = (start + end) >>> 1;
      if (values[middle] < target) start = middle + 1;
      else end = middle;
    }
    return start;
  }

  function readIndex({kinds, networks, rows, keys, offsets, postings}) {
    const ids = new Uint32Array(Uint8Array.fromBase64(postings).buffer);
    const starts = new Uint32Array(Uint8Array.fromBase64(offsets).buffer);

    function lookup(key, prefix = false) {
      const first = lowerBound(keys, key);
      if (!prefix && keys[first] !== key) return [];
      const end = prefix ? lowerBound(keys, key + '\uffff', first) : first + 1;
      if (end === first) return [];
      if (end === first + 1) return ids.subarray(starts[first], starts[end]);
      const matches = new Set();
      for (let i = starts[first]; i < starts[end]; i++) matches.add(ids[i]);
      return matches;
    }

    function search(value, limit = 8) {
      const query = compact(value);
      if (query.length < 2) return [];
      const matches = new Map();
      const add = (hits, tier) => {
        for (const id of hits) if (!matches.has(id)) matches.set(id, tier);
      };
      add(lookup(exactKey(value)), 4);
      const road = roadKey(value);
      if (road) add(lookup(streetKey(value)), 4);
      // A compact prefix finds spellings such as Central World and CentralWorld.
      if (query.length >= 3) add(lookup(exactKey(value), true), 3);
      const words = [...new Set(terms(value))];
      const lists = words.map((word, i) => lookup(word, i === words.length - 1 && word.length >= 3));
      if (lists.length) {
        const size = list => list.size ?? list.length;
        lists.sort((a, b) => size(a) - size(b));
        const [smallest, ...rest] = lists;
        const contains = (list, id) => list instanceof Set ? list.has(id) : list[lowerBound(list, id)] === id;
        for (const id of smallest) if (!matches.has(id) && rest.every(list => contains(list, id))) matches.set(id, 2);
      }

      const best = [];
      const matchingKind = requestedKind(value);
      for (const [id, tier] of matches) {
        const [name, alternates, kind, lon, lat, prominence, bbox, network, tenant, division] = rows[id];
        const rank = tier * 1024 + prominence + (kinds[kind] === matchingKind ? 256 : 0) -
          (tier < 4 && tenant ? 55 : 0);
        if (best.length === limit && rank <= best.at(-1).rank) continue;
        const labels = alternates ? alternates.split('\n') : [];
        const result = {name, alias: labels.find(label => /\p{Script=Thai}/u.test(label) !== /\p{Script=Thai}/u.test(name)) || labels[0],
          kind: kinds[kind], lon: lon / 1e6, lat: lat / 1e6, bbox, network: networks[network], rank,
          divisionCode: division?.[0], district: division?.[1]};
        const index = best.findIndex(other => other.rank < rank);
        best.splice(index === -1 ? best.length : index, 0, result);
        if (best.length > limit) best.pop();
      }
      return best;
    }

    return {search, records: rows.length, terms: keys.length};
  }

  globalThis.BangkokSearch = {normalize, compact, terms, roadKey, exactKey, streetKey, readIndex,
    merge(core, pois, value, limit) {
      return [...core.search(value, limit), ...(pois?.search(value, limit) || [])]
        .sort((a, b) => b.rank - a.rank).slice(0, limit);
    }};
})();
