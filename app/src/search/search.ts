type Bounds = [west: number, south: number, east: number, north: number];
type IndexRow = [
  name: string,
  alternates: string,
  kind: number,
  lon: number,
  lat: number,
  prominence: number,
  bbox?: Bounds | null,
  network?: number,
  tenant?: number,
];

export type IndexName = 'core' | 'pois';

export type IndexPayload = {
  kinds: string[];
  networks: string[];
  rows: IndexRow[];
  keys: string[];
  offsets: string;
  postings: string;
};

type RankedResult = {
  id: string;
  name: string;
  alias: string | undefined;
  kind: string;
  lon: number;
  lat: number;
  bbox: Bounds | null | undefined;
  network: string | undefined;
  rank: number;
};

type PostingList = Uint32Array | Set<number> | number[];

const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
const roadWords = /(?:\b(?:road|street|soi|alley|thanon|rd)\b|ถนน|ซอย)/gu;
const thai = /\p{Script=Thai}/u;

const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim()
  .replace(/[๐-๙]/g, char => String(char.charCodeAt(0) - 0x0e50))
  .replace(/\bsi[\s-]+lom\b/g, 'silom');
const compact = (value: string) => normalize(value).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const terms = (value: string) => Array.from(segmenter.segment(normalize(value)))
  .filter(part => part.isWordLike).map(part => part.segment);
const roadKey = (value: string) => normalize(value).replace(roadWords, '').replace(/[^\p{L}\p{M}\p{N}/]/gu, '');
const exactKey = (value: string) => `=${compact(value)}`;
const streetKey = (value: string) => `/${roadKey(value)}`;

function lowerBound<T extends string | number>(values: ArrayLike<T>, target: T, start = 0) {
  let end = values.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (values[middle] < target) start = middle + 1;
    else end = middle;
  }
  return start;
}

export function readIndex({ kinds, networks, rows, keys, offsets, postings }: IndexPayload, source: IndexName) {
  const ids = new Uint32Array(Uint8Array.fromBase64(postings).buffer);
  const starts = new Uint32Array(Uint8Array.fromBase64(offsets).buffer);

  function lookup(key: string, prefix = false): PostingList {
    const first = lowerBound(keys, key);
    if (!prefix && keys[first] !== key) return [];
    const end = prefix ? lowerBound(keys, key + '\uffff', first) : first + 1;
    if (end === first) return [];
    if (end === first + 1) return ids.subarray(starts[first], starts[end]);

    const matches = new Set<number>();
    for (let i = starts[first]; i < starts[end]; i++) matches.add(ids[i]);
    return matches;
  }

  function search(value: string, limit = 8) {
    const query = compact(value);
    if (query.length < 2 || limit < 1) return [];

    const matches = new Map<number, number>();
    const add = (hits: PostingList, tier: number) => {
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
      const size = (list: PostingList) => list instanceof Set ? list.size : list.length;
      lists.sort((a, b) => size(a) - size(b));
      const [smallest, ...rest] = lists;
      const contains = (list: PostingList, id: number) =>
        list instanceof Set ? list.has(id) : list[lowerBound(list, id)] === id;
      for (const id of smallest) {
        if (!matches.has(id) && rest.every(list => contains(list, id))) matches.set(id, 2);
      }
    }

    const best: RankedResult[] = [];
    for (const [id, tier] of matches) {
      const [name, alternates, kind, lon, lat, prominence, bbox, network, tenant] = rows[id];
      const rank = tier * 1024 + prominence - (tier < 4 && tenant ? 55 : 0);
      const last = best.at(-1);
      if (best.length === limit && last && rank <= last.rank) continue;
      const labels = alternates ? alternates.split('\n') : [];
      const result: RankedResult = {
        id: `${source}:${id}`,
        name,
        alias: labels.find(label => thai.test(label) !== thai.test(name)) || labels[0],
        kind: kinds[kind],
        lon: lon / 1e6,
        lat: lat / 1e6,
        bbox,
        network: network === undefined ? undefined : networks[network],
        rank,
      };
      const index = best.findIndex(other => other.rank < rank);
      best.splice(index === -1 ? best.length : index, 0, result);
      if (best.length > limit) best.pop();
    }
    return best;
  }

  return { search, records: rows.length, terms: keys.length };
}

export type SearchIndex = ReturnType<typeof readIndex>;

export function merge(core: SearchIndex, pois: SearchIndex | undefined, value: string, limit: number) {
  return [...core.search(value, limit), ...(pois?.search(value, limit) || [])]
    .sort((a, b) => b.rank - a.rank).slice(0, limit);
}
