import { isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { unpackPayload } from '../src/search/load.ts';
import { merge, readIndex } from '../src/search/search.ts';

const poc = new URL('../../pocs/poc-a2-search/', import.meta.url);
const bins = new URL('../public/search/', import.meta.url);
const report = await readFile(new URL('REPORT.md', poc), 'utf8');
const section = report.split('## Search comparison')[1];
const table = section?.split(/\r?\n\r?\n/).find(block => block.startsWith('| Query |'));
if (!table) throw new Error('Cannot find the search comparison table');
const queries = table.split(/\r?\n/).slice(2).map(line => line.split('|')[1].trim());
if (queries.length !== 20) throw new Error(`Expected 20 queries, found ${queries.length}`);

const baseline = {};
const context = {
  Uint32Array,
  Uint8Array,
  BangkokIndexPayload(name, encoded) {
    const payload = JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')).toString('utf8'));
    baseline[name] = context.BangkokSearch.readIndex(payload);
  },
};
runInNewContext(await readFile(new URL('search.js', poc), 'utf8'), context, { filename: 'POC/search.js' });

const port = {};
for (const name of ['core', 'pois']) {
  const script = await readFile(new URL(`data/index/${name}.js`, poc), 'utf8');
  runInNewContext(script, context, { filename: `POC/data/index/${name}.js` });
  const payload = await unpackPayload(new Response(await readFile(new URL(`${name}.bin`, bins))));
  port[name] = readIndex(payload, name);
}

function record({ name, alias, kind, lon, lat, bbox, network, rank }) {
  return { name, alias, kind, lon, lat, bbox, network, rank };
}

function display(results) {
  return results.map(({ name, lon, lat }) => `${name} (${lon}, ${lat})`).join(' | ');
}

let firstMatches = 0;
let topThreeMatches = 0;
for (const query of queries) {
  const original = Array.from(context.BangkokSearch.merge(baseline.core, baseline.pois, query, 3), record);
  const converted = merge(port.core, port.pois, query, 3).map(record);
  const sameFirst = original.length > 0 && isDeepStrictEqual(original[0], converted[0]);
  if (sameFirst) firstMatches++;
  if (isDeepStrictEqual(original, converted)) topThreeMatches++;
  console.log(`${query}  |  First result ${sameFirst ? 'matches' : 'differs'}`);
  console.log(`  POC  ${display(original)}`);
  console.log(`  TS   ${display(converted)}`);
}

console.log(`\nFirst result: ${firstMatches}/${queries.length} match. Top three: ${topThreeMatches}/${queries.length} match.`);
if (firstMatches !== queries.length || topThreeMatches !== queries.length) process.exitCode = 1;
