/**
 * Google Maps Default Color Palette Style Builder
 *
 * Uses OpenFreeMap's free, keyless OpenMapTiles vector style ("bright")
 * and transforms its layers into Google Maps' classic clean default palette:
 * - Soft cool-gray land (#f1f3f4)
 * - Fresh mint-green parks & greenery (#c5e8c5 / #b7e1b9)
 * - Classic sky-blue water (#aadaff)
 * - Crisp white local & secondary roads with subtle gray casings
 * - Warm yellow-amber primary/trunk/highway roads (#fde293 / #fbbc04)
 * - Clean single-language English labels with crisp white halos
 * - Cluttered POI icons (like red hospital crosses) hidden for clarity
 */

const OPENFREEMAP_BRIGHT_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

// Fallback clean raster tiles if WebGL or vector style fails to load
export const FALLBACK_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';
export const FALLBACK_TILE_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Source: Esri, TomTom, Garmin, OpenStreetMap contributors';

export const GOOGLE_STYLE_ATTRIBUTION =
  '&copy; <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';

const ENGLISH_LABEL_EXPRESSION = [
  'coalesce',
  ['get', 'name:en'],
  ['get', 'name:latin'],
  ['get', 'name']
];

// Google Maps classic default color tokens
const GMAP = {
  background: '#f1f3f4',
  residential: '#edeff0',
  suburb: '#f1f3f4',
  commercial: '#f4efe6',
  industrial: '#e8eaed',
  cemetery: '#dbead8',
  hospitalFill: '#f9eaea',
  schoolFill: '#edf2e6',
  railwayFill: '#e8eaed',
  park: '#c5e8c5',
  wood: '#b5dfb7',
  grass: '#cceacd',
  sand: '#f3ebd3',
  water: '#aadaff',
  waterway: '#9ad3fd',
  waterLabel: '#1967d2',
  building: '#e4e7ea',
  buildingTop: '#e9ecef',
  buildingOutline: '#d6dade',
  aeroway: '#e4e7eb',
  roadMinor: '#ffffff',
  roadMinorCasing: '#d9dde1',
  roadSecondary: '#ffffff',
  roadSecondaryCasing: '#cfd5dc',
  roadPrimary: '#fde293',
  roadPrimaryCasing: '#e5bc5b',
  roadTrunk: '#fcd978',
  roadTrunkCasing: '#dfa93a',
  roadMotorway: '#fbbc04',
  roadMotorwayCasing: '#d99304',
  roadLink: '#fef0c0',
  roadLinkCasing: '#e2c574',
  path: '#f5f6f7',
  railwayLine: '#c4c9cf',
  boundary: '#b0b7bf',
  textCity: '#202124',
  textTown: '#3c4043',
  textSuburb: '#5f6368',
  textRoadMajor: '#3c4043',
  textRoadMinor: '#5f6368',
  textHalo: '#ffffff'
};

let cachedStylePromise = null;

function setPaint(layer, key, value) {
  if (!layer.paint) layer.paint = {};
  layer.paint[key] = value;
}

function setLayout(layer, key, value) {
  if (!layer.layout) layer.layout = {};
  layer.layout[key] = value;
}

function applyGoogleMapsThemeToLayer(rawLayer) {
  const layer = { ...rawLayer };
  if (rawLayer.paint) layer.paint = { ...rawLayer.paint };
  else delete layer.paint;
  if (rawLayer.layout) layer.layout = { ...rawLayer.layout };
  else delete layer.layout;
  const id = layer.id || '';

  // Hide noisy small POI clusters (red hospital crosses, shops, etc.) so delivery route stands out cleanly
  if (id === 'poi_r20' || id === 'poi_r7' || id === 'poi_r1' || id === 'road_oneway' || id === 'road_oneway_opposite') {
    setLayout(layer, 'visibility', 'none');
    return layer;
  }

  // Keep transit stations & airport subtle & clean
  if (id === 'poi_transit') {
    setPaint(layer, 'text-color', '#1a73e8');
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.25);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
    layer.minzoom = 13;
    return layer;
  }

  if (id === 'airport') {
    setPaint(layer, 'text-color', '#5f6368');
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.25);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
    return layer;
  }

  // Background & landuse
  if (id === 'background') {
    setPaint(layer, 'background-color', GMAP.background);
  } else if (id === 'landuse-residential') {
    setPaint(layer, 'fill-color', GMAP.residential);
    setPaint(layer, 'fill-opacity', 0.65);
  } else if (id === 'landuse-suburb') {
    setPaint(layer, 'fill-color', GMAP.suburb);
    setPaint(layer, 'fill-opacity', 0.45);
  } else if (id === 'landuse-commercial') {
    setPaint(layer, 'fill-color', GMAP.commercial);
    setPaint(layer, 'fill-opacity', 0.55);
  } else if (id === 'landuse-industrial') {
    setPaint(layer, 'fill-color', GMAP.industrial);
    setPaint(layer, 'fill-opacity', 0.7);
  } else if (id === 'landuse-cemetery') {
    setPaint(layer, 'fill-color', GMAP.cemetery);
    setPaint(layer, 'fill-opacity', 0.85);
  } else if (id === 'landuse-hospital') {
    setPaint(layer, 'fill-color', GMAP.hospitalFill);
    setPaint(layer, 'fill-opacity', 0.8);
  } else if (id === 'landuse-school') {
    setPaint(layer, 'fill-color', GMAP.schoolFill);
    setPaint(layer, 'fill-opacity', 0.75);
  } else if (id === 'landuse-railway') {
    setPaint(layer, 'fill-color', GMAP.railwayFill);
    setPaint(layer, 'fill-opacity', 0.85);
  } else if (id === 'park') {
    setPaint(layer, 'fill-color', GMAP.park);
    setPaint(layer, 'fill-opacity', 0.85);
  } else if (id === 'landcover-wood') {
    setPaint(layer, 'fill-color', GMAP.wood);
    setPaint(layer, 'fill-opacity', 0.6);
  } else if (id === 'landcover-grass' || id === 'landcover-grass-park') {
    setPaint(layer, 'fill-color', GMAP.grass);
    setPaint(layer, 'fill-opacity', 0.85);
  } else if (id === 'landcover-sand') {
    setPaint(layer, 'fill-color', GMAP.sand);
  } else if (id === 'aeroway-area') {
    setPaint(layer, 'fill-color', GMAP.aeroway);
  } else if (id === 'aeroway-runway' || id === 'aeroway-taxiway') {
    setPaint(layer, 'line-color', '#d5d9de');
  }

  // Water
  else if (id === 'water' || id === 'water-intermittent') {
    setPaint(layer, 'fill-color', GMAP.water);
    setPaint(layer, 'fill-opacity', 1);
  } else if (id.startsWith('waterway')) {
    if (layer.type === 'line') {
      setPaint(layer, 'line-color', GMAP.waterway);
    } else if (layer.type === 'symbol') {
      setPaint(layer, 'text-color', GMAP.waterLabel);
      setPaint(layer, 'text-halo-color', GMAP.textHalo);
      setPaint(layer, 'text-halo-width', 1.2);
      setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
    }
  } else if (id === 'water_name_point_label' || id === 'water_name_line_label') {
    setPaint(layer, 'text-color', GMAP.waterLabel);
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.2);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
  }

  // Buildings (clean subtle Google Maps style 2D footprints)
  else if (id === 'building') {
    setPaint(layer, 'fill-color', GMAP.building);
    setPaint(layer, 'fill-outline-color', GMAP.buildingOutline);
  } else if (id === 'building-top') {
    setPaint(layer, 'fill-color', GMAP.buildingTop);
    setPaint(layer, 'fill-outline-color', GMAP.buildingOutline);
    setPaint(layer, 'fill-translate', [0, 0]);
  }

  // Roads (highway, bridge, tunnel) — line & fill layers only
  else if (layer.type === 'line' && id.includes('motorway-link')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadLinkCasing : GMAP.roadLink);
  } else if (layer.type === 'line' && id.includes('motorway')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadMotorwayCasing : GMAP.roadMotorway);
  } else if (layer.type === 'line' && id.includes('trunk-primary')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadPrimaryCasing : GMAP.roadPrimary);
  } else if (layer.type === 'line' && id.includes('trunk')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadTrunkCasing : GMAP.roadTrunk);
  } else if (layer.type === 'line' && id.includes('primary')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadPrimaryCasing : GMAP.roadPrimary);
  } else if (layer.type === 'line' && id.includes('secondary-tertiary')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadSecondaryCasing : GMAP.roadSecondary);
  } else if (layer.type === 'line' && id.includes('link')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadSecondaryCasing : GMAP.roadSecondary);
  } else if (layer.type === 'line' && (id.includes('minor') || id.includes('service-track'))) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? GMAP.roadMinorCasing : GMAP.roadMinor);
  } else if (layer.type === 'line' && id.includes('path')) {
    setPaint(layer, 'line-color', id.endsWith('-casing') ? '#e0e3e7' : GMAP.path);
  } else if (id === 'highway-area' || id === 'road_area_pier') {
    setPaint(layer, 'fill-color', GMAP.roadMinor);
  }

  // Railways
  else if (id.includes('railway')) {
    if (layer.type === 'line') {
      setPaint(layer, 'line-color', id.includes('hatching') ? '#e8eaed' : GMAP.railwayLine);
    }
  }

  // Boundaries
  else if (id.startsWith('boundary_')) {
    setPaint(layer, 'line-color', GMAP.boundary);
  }

  // Road labels
  else if (id === 'highway-name-major') {
    setPaint(layer, 'text-color', GMAP.textRoadMajor);
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.5);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
  } else if (id === 'highway-name-minor' || id === 'highway-name-path') {
    setPaint(layer, 'text-color', GMAP.textRoadMinor);
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.35);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
  }

  // Place labels (English only, clean Google Maps hierarchy)
  else if (id === 'label_city' || id === 'label_city_capital') {
    setPaint(layer, 'text-color', GMAP.textCity);
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.5);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
  } else if (id === 'label_town' || id === 'label_village') {
    setPaint(layer, 'text-color', GMAP.textTown);
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.4);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
  } else if (id === 'label_other' || id === 'label_state' || id.startsWith('label_country')) {
    setPaint(layer, 'text-color', GMAP.textSuburb);
    setPaint(layer, 'text-halo-color', GMAP.textHalo);
    setPaint(layer, 'text-halo-width', 1.3);
    setLayout(layer, 'text-field', ENGLISH_LABEL_EXPRESSION);
  }

  return layer;
}

export async function getGoogleStyleMapJSON() {
  if (!cachedStylePromise) {
    cachedStylePromise = fetch(OPENFREEMAP_BRIGHT_STYLE_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch OpenFreeMap style: ${res.status}`);
        return res.json();
      })
      .then((style) => ({
        ...style,
        name: 'Google Default Inspired Light',
        layers: Array.isArray(style.layers)
          ? style.layers.map(applyGoogleMapsThemeToLayer)
          : []
      }))
      .catch((err) => {
        cachedStylePromise = null;
        throw err;
      });
  }
  return cachedStylePromise;
}

export function isWebGLSupported() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}
