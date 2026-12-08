import { layers, LIGHT } from '@protomaps/basemaps';
import { addProtocol } from 'maplibre-gl';
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';

export type LabelLanguage = 'th' | 'en';

export const labelText: Record<LabelLanguage, ExpressionSpecification> = {
  th: ['coalesce', ['get', 'name:th'], ['get', 'name'], ['get', 'name:en'], ['get', 'name_en']],
  en: ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name'], ['get', 'name:th']],
};

const libertyUrl = 'https://tiles.openfreemap.org/styles/liberty';
const thaiFont = `${import.meta.env.BASE_URL}fonts/noto-sans-thai-thai-400-normal.woff2`;
const protomapsAssets = 'https://protomaps.github.io/basemaps-assets';
let pmtilesProtocol: Protocol | undefined;

// Local tiles are the default: OpenFreeMap is free and its tile speed varies a lot.
// OpenFreeMap stays available with ?basemap=openfreemap and falls back to local tiles.
export async function loadBasemap(
  useOpenFreeMap: boolean,
  signal: AbortSignal,
): Promise<StyleSpecification> {
  if (useOpenFreeMap) {
    try {
      const response = await fetch(libertyUrl, { signal });
      if (!response.ok) throw new Error(`Style request returned ${response.status}`);
      const style: StyleSpecification = await response.json();
      if (style.version === 8 && Array.isArray(style.layers)) return prepareLiberty(style);
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  return loadProtomaps();
}

function prepareLiberty(style: StyleSpecification) {
  style.layers = style.layers.filter(layer => layer.id !== 'building-3d' && layer.type !== 'fill-extrusion');
  for (const layer of style.layers) {
    // Liberty hides the flat layer at the zoom where the extrusion used to start.
    if (layer.id === 'building' && layer.type === 'fill') delete layer.maxzoom;
    if (!('filter' in layer) || !Array.isArray(layer.filter)) continue;
    const comparison = layer.filter[1];
    if (Array.isArray(comparison) && comparison[0] === '<=' && comparison[1]?.[1] === 'ref_length') {
      comparison[1] = ['number', ['get', 'ref_length'], 99];
    }
  }
  return style;
}

async function loadProtomaps(): Promise<StyleSpecification> {
  const relativeUrl = import.meta.env.VITE_PMTILES_URL || `${import.meta.env.BASE_URL}tiles/bma.pmtiles`;
  const url = new URL(relativeUrl, document.baseURI).href;
  if (!pmtilesProtocol) {
    pmtilesProtocol = new Protocol();
    addProtocol('pmtiles', pmtilesProtocol.tile);
  }

  const archive = pmtilesProtocol.get(url) ?? new PMTiles(url);
  pmtilesProtocol.add(archive);
  await archive.getHeader();

  return {
    version: 8,
    glyphs: `${protomapsAssets}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${protomapsAssets}/sprites/v4/light`,
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${url}`,
        attribution: '<a href="https://protomaps.com/">Protomaps</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
      },
    },
    layers: layers('protomaps', LIGHT, { lang: 'th' }),
  };
}

export function prepareLabels(style: StyleSpecification, language: LabelLanguage): string[] {
  const labelIds: string[] = [];
  const fontFaces = style['font-faces'] ??= {};
  for (const layer of style.layers) {
    if (layer.type !== 'symbol' || !layer.layout?.['text-field']) continue;
    const text = JSON.stringify(layer.layout['text-field']);
    if (text.includes('"name"') || text.includes('"name:th"')) {
      layer.layout['text-field'] = labelText[language];
      labelIds.push(layer.id);
    }
    const textFont = layer.layout['text-font'];
    if (!Array.isArray(textFont)) continue;
    // Protomaps also selects font stacks with literal arrays inside expressions.
    const stacks = textFont.every(font => typeof font === 'string')
      ? textFont
      : textFont.flatMap(part => Array.isArray(part) && part[0] === 'literal' ? part[1] : []);
    for (const font of stacks) {
      if (typeof font === 'string') fontFaces[font] ??= [{ url: thaiFont, 'unicode-range': ['U+0E00-0E7F'] }];
    }
  }
  return labelIds;
}
