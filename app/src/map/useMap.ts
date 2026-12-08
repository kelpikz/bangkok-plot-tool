import { useEffect, useRef, useState } from 'react';
import { MapController } from './MapController';
import type { LabelLanguage } from './basemaps';

export function useMap(language: LabelLanguage) {
  const container = useRef<HTMLDivElement>(null);
  const controller = useRef<MapController>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!container.current) return;
    try {
      const map = new MapController(container.current, setError);
      controller.current = map;
      return () => {
        controller.current = null;
        map.destroy();
      };
    } catch {
      setError('The map needs a browser with WebGL 2.');
    }
  }, []);

  useEffect(() => {
    controller.current?.setLanguage(language);
  }, [language]);

  return { container, controller, error };
}
