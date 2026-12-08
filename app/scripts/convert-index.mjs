import { mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('../../pocs/poc-a2-search/data/index/', import.meta.url);
const output = new URL('../public/search/', import.meta.url);

await mkdir(output, { recursive: true });
for (const name of ['core', 'pois']) {
  const wrapper = await readFile(new URL(`${name}.js`, source), 'ascii');
  const payload = wrapper.match(/BangkokIndexPayload\('([^']+)','([A-Za-z0-9+/=]+)'\);\s*$/);
  if (!payload || payload[1] !== name) throw new Error(`Cannot find the ${name} index payload`);

  const gzip = Buffer.from(payload[2], 'base64');
  if (gzip[0] !== 0x1f || gzip[1] !== 0x8b) throw new Error(`${name} does not contain gzip data`);

  await writeFile(new URL(`${name}.bin`, output), gzip);
  console.log(`${name}.bin  ${gzip.length.toLocaleString('en-US')} bytes`);
}
