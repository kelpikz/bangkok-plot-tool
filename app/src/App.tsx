import { useState } from 'react';
import { Credits } from './Credits';
import { SearchBox } from './SearchBox';
import { useMap } from './map/useMap';
import type { LabelLanguage } from './map/basemaps';
import type { SearchClient } from './search/client';
import { PlotInspector } from './plot/PlotInspector';
import { usePlot } from './plot/usePlot';

export function App({ search }: { search: SearchClient }) {
  const [language, setLanguage] = useState<LabelLanguage>('th');
  const { container, controller, error } = useMap(language);
  const plot = usePlot(controller);
  const [view3d, setView3d] = useState(false);
  const setView = (on: boolean, center?: [number, number]) => {
    setView3d(on);
    controller.current?.setView3d(on, center);
  };

  return (
    <main>
      <div ref={container} className="map" role="region" aria-label="Map of Bangkok" />
      {error && <p className="map-error" role="status">{error}</p>}
      <section className="search-panel" aria-labelledby="map-title">
        <header className="panel-header">
          <h1 id="map-title">Bangkok</h1>
          <div className="language-switch" role="group" aria-label="Map label language">
            <button type="button" aria-label="Thai labels" aria-pressed={language === 'th'} onClick={() => setLanguage('th')}>TH</button>
            <button type="button" aria-label="English labels" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>EN</button>
          </div>
          <div className="language-switch" role="group" aria-label="Map view">
            <button type="button" aria-label="Flat 2D map" aria-pressed={!view3d} onClick={() => setView(false)}>2D</button>
            <button type="button" aria-label="3D buildings" aria-pressed={view3d} onClick={() => setView(true)}>3D</button>
          </div>
        </header>
        <SearchBox client={search} onSelect={result => controller.current?.showResult(result)} />
      </section>
      <PlotInspector plot={plot} onView3d={center => setView(true, center)} />
      <Credits />
    </main>
  );
}
