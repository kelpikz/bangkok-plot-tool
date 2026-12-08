import type { IndexName, IndexPayload } from './search';

export async function unpackPayload(response: Response): Promise<IndexPayload> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Fetch can already decode gzip when the host sets Content-Encoding.
  const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const text = gzip
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(bytes);
  return JSON.parse(text);
}

export async function loadPayload(baseURL: string, name: IndexName) {
  const response = await fetch(`${baseURL}search/${name}.bin`);
  if (!response.ok) throw new Error(`Cannot load ${name}.bin (HTTP ${response.status})`);
  return unpackPayload(response);
}
