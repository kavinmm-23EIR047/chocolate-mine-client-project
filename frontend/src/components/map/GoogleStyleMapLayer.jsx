import { useEffect, useState } from 'react';
import { TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  getGoogleStyleMapJSON,
  isWebGLSupported,
  FALLBACK_TILE_URL,
  FALLBACK_TILE_ATTRIBUTION,
  GOOGLE_STYLE_ATTRIBUTION
} from '../../utils/googleMapStyle';

const PANE_NAME = 'googleVectorBasemapPane';

/**
 * Clean Google Maps default-colored basemap layer for react-leaflet.
 * Renders crisp keyless vector tiles via MapLibre GL (OpenFreeMap) styled
 * with Google Maps' default palette, and gracefully falls back to a clean
 * color-tuned raster tile layer if WebGL or the vector style is unavailable.
 */
const GoogleStyleMapLayer = () => {
  const map = useMap();
  const [useFallback, setUseFallback] = useState(() => !isWebGLSupported());

  useEffect(() => {
    if (useFallback || !map) return undefined;

    let cancelled = false;
    let glLayer = null;
    let attributionAdded = false;

    const mountVectorLayer = async () => {
      try {
        // Dynamically load maplibre-gl and its Leaflet bridge so the map still
        // works seamlessly even if WebGL initialization fails.
        const maplibregl = await import('maplibre-gl');
        const workerMod = await import('maplibre-gl/dist/maplibre-gl-worker.mjs?url');
        const workerUrl = workerMod.default || workerMod;
        const setWorkerUrl = maplibregl.setWorkerUrl || maplibregl.default?.setWorkerUrl;
        if (typeof setWorkerUrl === 'function' && typeof workerUrl === 'string') {
          setWorkerUrl(workerUrl);
        }

        const plugin = await import('@maplibre/maplibre-gl-leaflet');
        const createMaplibreLayer = plugin.maplibreGL || plugin.default || L.maplibreGL;
        const style = await getGoogleStyleMapJSON();

        if (cancelled || !map.getContainer()) return;
        if (typeof createMaplibreLayer !== 'function') {
          throw new Error('MapLibre Leaflet plugin factory not available');
        }

        // Keep vector basemap underneath all Leaflet overlays, circles, routes, and pins
        let pane = map.getPane(PANE_NAME);
        if (!pane) {
          pane = map.createPane(PANE_NAME);
          pane.style.zIndex = '150';
          pane.style.pointerEvents = 'none';
        }

        glLayer = createMaplibreLayer({
          style,
          pane: PANE_NAME,
          interactive: false,
          attributionControl: false
        });

        glLayer.addTo(map);

        const glMap = typeof glLayer.getMaplibreMap === 'function' ? glLayer.getMaplibreMap() : null;
        if (glMap && typeof glMap.on === 'function') {
          let fallbackTriggered = false;
          glMap.on('error', (event) => {
            const msg = String(event?.error?.message || event?.message || '');
            // Trigger clean raster fallback only for fatal style/tile source failures
            if (!fallbackTriggered && /webgl|worker|style|failed to fetch|networkerror/i.test(msg)) {
              console.warn('MapLibre runtime error, switching to fallback tiles:', msg);
              fallbackTriggered = true;
              if (!cancelled) setUseFallback(true);
            }
          });
        }

        if (map.attributionControl) {
          map.attributionControl.addAttribution(GOOGLE_STYLE_ATTRIBUTION);
          attributionAdded = true;
        }
      } catch (err) {
        console.warn('Vector basemap unavailable, switching to clean fallback tiles:', err);
        if (!cancelled) setUseFallback(true);
      }
    };

    mountVectorLayer();

    return () => {
      cancelled = true;
      if (glLayer && map) {
        try {
          map.removeLayer(glLayer);
        } catch {
          // Map may already be tearing down
        }
      }
      if (attributionAdded && map?.attributionControl) {
        try {
          map.attributionControl.removeAttribution(GOOGLE_STYLE_ATTRIBUTION);
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, [map, useFallback]);

  if (!useFallback) return null;

  return (
    <TileLayer
      url={FALLBACK_TILE_URL}
      attribution={FALLBACK_TILE_ATTRIBUTION}
      className="google-map-fallback-tiles"
    />
  );
};

export default GoogleStyleMapLayer;
