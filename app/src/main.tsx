import { perfMark } from './perf';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SearchClient } from './search/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';

const search = new SearchClient();
createRoot(document.getElementById('root')!).render(<App search={search} />);
perfMark('app:render');
