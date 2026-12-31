import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Polyline, Marker, CircleMarker, useMap } from 'react-leaflet';
import L from 'leaflet';

/**
 * Compute cumulative arc-lengths along a lat/lng path for constant-speed animation.
 */
function buildArcLengthTable(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return { points: [], cumulative: [], total: 0 };
  const cumulative = [0];
  let total = 0;

  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const dLat = curr[0] - prev[0];
    const dLng = curr[1] - prev[1];
    const segLen = Math.hypot(dLat, dLng);
    total += segLen;
    cumulative.push(total);
  }

  return { points: coords, cumulative, total };
}

function interpolateAlongPath(table, fraction) {
  const { points, cumulative, total } = table;
  if (!points.length) return null;
  if (points.length === 1 || total === 0) return { pos: points[0], angleDeg: 0 };

  const target = Math.max(0, Math.min(1, fraction)) * total;
  let idx = 1;
  while (idx < cumulative.length - 1 && cumulative[idx] < target) {
    idx += 1;
  }

  const prevDist = cumulative[idx - 1];
  const segLen = cumulative[idx] - prevDist || 1e-9;
  const localT = (target - prevDist) / segLen;

  const p0 = points[idx - 1];
  const p1 = points[idx];
  const lat = p0[0] + (p1[0] - p0[0]) * localT;
  const lng = p0[1] + (p1[1] - p0[1]) * localT;

  // Bearing angle in screen space (north = 0deg, east = 90deg)
  const angleRad = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
  const angleDeg = (angleRad * 180) / Math.PI;

  return { pos: [lat, lng], angleDeg };
}

/**
 * Generates a gentle preview arc while live OSRM road geometry is loading.
 */
function buildPreviewArc(start, end, segments = 24) {
  if (!start || !end) return [];
  const dLat = end[0] - start[0];
  const dLng = end[1] - start[1];
  const midLat = (start[0] + end[0]) / 2 - dLng * 0.14;
  const midLng = (start[1] + end[1]) / 2 + dLat * 0.14;

  const pts = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const inv = 1 - t;
    pts.push([
      inv * inv * start[0] + 2 * inv * t * midLat + t * t * end[0],
      inv * inv * start[1] + 2 * inv * t * midLng + t * t * end[1]
    ]);
  }
  return pts;
}

const createCourierPulseIcon = (color, angleDeg = 0) =>
  L.divIcon({
    className: 'animated-route-courier-icon',
    html: `
      <div class="route-courier-wrap" style="--courier-color: ${color};">
        <span class="route-courier-halo"></span>
        <span class="route-courier-core" style="transform: rotate(${angleDeg}deg);">
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
            <path d="M6 1L10.2 10L6 7.8L1.8 10L6 1Z" fill="#ffffff"/>
          </svg>
        </span>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

const createOriginPulseIcon = (color) =>
  L.divIcon({
    className: 'route-origin-pulse-icon',
    html: `
      <div class="route-origin-pulse" style="--pulse-color: ${color};">
        <span class="ring ring-1"></span>
        <span class="ring ring-2"></span>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22]
  });

const createRouteInfoIcon = (durationMin, distanceKm, isOutOfRadius, accentColor) => {
  const labelDist = Number.isFinite(distanceKm) ? `${distanceKm.toFixed(1)} km` : '';
  const labelDur = Number.isFinite(durationMin) && durationMin > 0 ? `${Math.max(1, Math.round(durationMin))} min` : '';
  const primaryText = isOutOfRadius ? 'Out of zone' : labelDur || labelDist;
  const secondaryText = isOutOfRadius ? labelDist : labelDur ? labelDist : '';

  return L.divIcon({
    className: 'route-info-pill-icon',
    html: `
      <div class="route-info-pill ${isOutOfRadius ? 'is-danger' : ''}">
        <span class="route-info-dot" style="background: ${accentColor};"></span>
        <span class="route-info-primary">${primaryText}</span>
        ${secondaryText ? `<span class="route-info-sep">&bull;</span><span class="route-info-secondary">${secondaryText}</span>` : ''}
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
};

/**
 * Reusable Google-Maps-style animated road route overlay for Leaflet.
 * Features:
 * - Crisp multi-layer road polyline (soft glow + deep casing + vibrant Google blue core)
 * - Smooth SVG stroke-dashoffset draw-in animation whenever destination changes
 * - Continuous flowing white dashed direction stream from Shop -> Destination
 * - Smooth constant-speed animated courier arrow gliding along actual road curves
 * - Subtle pulsing origin ripple around the shop marker
 * - Optional floating ETA/distance pill at route midpoint
 */
const AnimatedDeliveryRoute = ({
  origin,
  destination,
  coordinates,
  distanceKm,
  durationMin,
  isCalculating = false,
  isOutOfRadius = false,
  isCancelled = false,
  paused = false,
  showInfoBadge = true,
  showCourier = true
}) => {
  const map = useMap();
  const courierMarkerRef = useRef(null);
  const glowRef = useRef(null);
  const casingRef = useRef(null);
  const coreRef = useRef(null);
  const animFrameRef = useRef(null);
  const [panesReady, setPanesReady] = useState(
    () => Boolean(map?.getPane('deliveryRoutePane') && map?.getPane('deliveryRouteBadgePane'))
  );

  const hasValidEndpoints =
    Array.isArray(origin) &&
    origin.length === 2 &&
    Number.isFinite(origin[0]) &&
    Number.isFinite(origin[1]) &&
    Array.isArray(destination) &&
    destination.length === 2 &&
    Number.isFinite(destination[0]) &&
    Number.isFinite(destination[1]);

  const effectiveCoords = useMemo(() => {
    if (Array.isArray(coordinates) && coordinates.length >= 2) {
      return coordinates;
    }
    if (hasValidEndpoints) {
      return buildPreviewArc(origin, destination);
    }
    return [];
  }, [coordinates, hasValidEndpoints, origin, destination]);

  const isRealRoad = Array.isArray(coordinates) && coordinates.length >= 2;
  const routeSignature = useMemo(() => {
    if (!effectiveCoords.length) return '';
    const first = effectiveCoords[0];
    const last = effectiveCoords[effectiveCoords.length - 1];
    return `${effectiveCoords.length}:${first[0].toFixed(4)},${first[1].toFixed(4)}->${last[0].toFixed(4)},${last[1].toFixed(4)}:${isRealRoad ? 1 : 0}`;
  }, [effectiveCoords, isRealRoad]);

  // Smooth SVG stroke-dashoffset draw-in using each path's real pixel length
  useEffect(() => {
    if (!panesReady || !isRealRoad || paused || !routeSignature) return undefined;
    const timeouts = [];
    const raf = requestAnimationFrame(() => {
      const layers = [glowRef.current, casingRef.current, coreRef.current];
      layers.forEach((layer) => {
        const pathEl = layer?.getElement?.();
        if (!pathEl || typeof pathEl.getTotalLength !== 'function') return;
        try {
          const totalLen = pathEl.getTotalLength();
          if (!Number.isFinite(totalLen) || totalLen <= 0) return;
          pathEl.style.transition = 'none';
          pathEl.style.strokeDasharray = `${totalLen} ${totalLen}`;
          pathEl.style.strokeDashoffset = `${totalLen}`;
          // Force reflow so transition always starts cleanly from origin
          pathEl.getBoundingClientRect();
          pathEl.style.transition = 'stroke-dashoffset 680ms cubic-bezier(0.22, 1, 0.36, 1)';
          pathEl.style.strokeDashoffset = '0';
          const tid = setTimeout(() => {
            if (pathEl.isConnected) {
              pathEl.style.transition = '';
              pathEl.style.strokeDasharray = '';
              pathEl.style.strokeDashoffset = '';
            }
          }, 720);
          timeouts.push(tid);
        } catch {
          // Ignore if SVG path detached during rapid panning
        }
      });
    });
    return () => {
      cancelAnimationFrame(raf);
      timeouts.forEach(clearTimeout);
    };
  }, [panesReady, routeSignature, isRealRoad, paused]);

  // Theme colors matching Google Maps default navigation palette
  const colors = useMemo(() => {
    if (isCancelled || isOutOfRadius) {
      return {
        glow: 'rgba(234, 67, 53, 0.22)',
        casing: '#b3261e',
        core: '#ea4335',
        pulse: '#ea4335',
        flow: 'rgba(255, 255, 255, 0.78)'
      };
    }
    if (isCalculating && !isRealRoad) {
      return {
        glow: 'rgba(26, 115, 232, 0.14)',
        casing: '#4a83d8',
        core: '#6ea8fe',
        pulse: '#1a73e8',
        flow: 'rgba(255, 255, 255, 0.7)'
      };
    }
    return {
      glow: 'rgba(26, 115, 232, 0.24)',
      casing: '#1557b0',
      core: '#4285f4',
      pulse: '#1a73e8',
      flow: 'rgba(255, 255, 255, 0.92)'
    };
  }, [isCancelled, isOutOfRadius, isCalculating, isRealRoad]);

  const arcTable = useMemo(() => buildArcLengthTable(effectiveCoords), [effectiveCoords]);

  const midPoint = useMemo(() => {
    if (!arcTable.total) return null;
    return interpolateAlongPath(arcTable, 0.5)?.pos || null;
  }, [arcTable]);

  // Ensure custom panes exist BEFORE mounting child Polyline/Marker/CircleMarker layers
  useEffect(() => {
    if (!map) return undefined;
    let routePane = map.getPane('deliveryRoutePane');
    if (!routePane) {
      routePane = map.createPane('deliveryRoutePane');
      routePane.style.zIndex = '340';
      routePane.style.pointerEvents = 'none';
    }
    let badgePane = map.getPane('deliveryRouteBadgePane');
    if (!badgePane) {
      badgePane = map.createPane('deliveryRouteBadgePane');
      badgePane.style.zIndex = '360';
      badgePane.style.pointerEvents = 'none';
    }
    if (!panesReady) {
      const raf = requestAnimationFrame(() => setPanesReady(true));
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [map, panesReady]);

  // Smooth constant-speed moving courier arrow along real road geometry
  useEffect(() => {
    if (!panesReady || !showCourier || paused || isCancelled || !isRealRoad || arcTable.total <= 0) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return undefined;
    }

    const cycleMs = Math.max(3600, Math.min(7200, 3200 + (Number(distanceKm) || 3) * 350));
    let startTime = performance.now();

    const tick = (now) => {
      const elapsed = (now - startTime) % cycleMs;
      // Smooth ease-in-out with gentle pause at destination (last 10% of cycle)
      const rawT = Math.min(1, elapsed / (cycleMs * 0.9));
      const easedT = rawT < 0.5
        ? 2 * rawT * rawT
        : 1 - Math.pow(-2 * rawT + 2, 2) / 2;

      const sample = interpolateAlongPath(arcTable, easedT);
      if (sample && courierMarkerRef.current) {
        courierMarkerRef.current.setLatLng(sample.pos);
        const el = courierMarkerRef.current.getElement();
        if (el) {
          const core = el.querySelector('.route-courier-core');
          if (core) {
            core.style.transform = `rotate(${sample.angleDeg}deg)`;
          }
          el.style.opacity = rawT >= 0.98 ? '0.25' : '1';
        }
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [panesReady, arcTable, distanceKm, isCancelled, isRealRoad, paused, showCourier]);

  const initialCourierPos = effectiveCoords[0] || origin;
  const courierIcon = useMemo(() => createCourierPulseIcon(colors.core, 0), [colors.core]);
  const originPulseIcon = useMemo(() => createOriginPulseIcon(isOutOfRadius ? '#ea4335' : '#d97706'), [isOutOfRadius]);
  const routeInfoIcon = useMemo(
    () => createRouteInfoIcon(durationMin, distanceKm, isOutOfRadius, colors.pulse),
    [durationMin, distanceKm, isOutOfRadius, colors.pulse]
  );

  if (!panesReady || !hasValidEndpoints || effectiveCoords.length < 2) return null;

  return (
    <>
      {/* Origin ripple ring under Shop marker */}
      <Marker
        position={origin}
        icon={originPulseIcon}
        interactive={false}
        pane="deliveryRoutePane"
      />

      {/* Preview subtle dashed arc while OSRM road path is fetching */}
      {!isRealRoad ? (
        <Polyline
          positions={effectiveCoords}
          pane="deliveryRoutePane"
          pathOptions={{
            color: colors.core,
            weight: 3.5,
            opacity: 0.65,
            dashArray: '6, 8',
            lineCap: 'round',
            lineJoin: 'round',
            className: 'route-line-flow-preview'
          }}
        />
      ) : (
        <React.Fragment key={routeSignature}>
          {/* Layer 1: Soft ambient glow */}
          <Polyline
            ref={glowRef}
            positions={effectiveCoords}
            pane="deliveryRoutePane"
            pathOptions={{
              color: colors.glow,
              weight: 14,
              opacity: 1,
              lineCap: 'round',
              lineJoin: 'round'
            }}
          />

          {/* Layer 2: Deep Google-Maps-style route border casing */}
          <Polyline
            ref={casingRef}
            positions={effectiveCoords}
            pane="deliveryRoutePane"
            pathOptions={{
              color: colors.casing,
              weight: 8,
              opacity: 0.92,
              lineCap: 'round',
              lineJoin: 'round'
            }}
          />

          {/* Layer 3: Vibrant Google-Maps navigation blue core */}
          <Polyline
            ref={coreRef}
            positions={effectiveCoords}
            pane="deliveryRoutePane"
            pathOptions={{
              color: colors.core,
              weight: 5,
              opacity: 1,
              lineCap: 'round',
              lineJoin: 'round'
            }}
          />

          {/* Layer 4: Continuous animated flow dashes along the road (Shop -> Destination) */}
          {!isCancelled && (
            <Polyline
              positions={effectiveCoords}
              pane="deliveryRoutePane"
              pathOptions={{
                color: colors.flow,
                weight: 2.5,
                opacity: 0.95,
                dashArray: '8, 18',
                lineCap: 'round',
                lineJoin: 'round',
                className: paused ? 'route-line-flow-paused' : 'route-line-flow'
              }}
            />
          )}
        </React.Fragment>
      )}

      {/* Shop anchor dot right where the route starts */}
      <CircleMarker
        center={origin}
        radius={5}
        pane="deliveryRouteBadgePane"
        pathOptions={{
          color: '#ffffff',
          weight: 2,
          fillColor: isOutOfRadius ? '#ea4335' : '#d97706',
          fillOpacity: 1
        }}
      />

      {/* Destination anchor dot right where the route ends */}
      {isRealRoad && (
        <CircleMarker
          center={destination}
          radius={5}
          pane="deliveryRouteBadgePane"
          pathOptions={{
            color: '#ffffff',
            weight: 2,
            fillColor: colors.core,
            fillOpacity: 1
          }}
        />
      )}

      {/* Smooth moving courier beacon gliding along the road */}
      {showCourier && !isCancelled && isRealRoad && !paused && (
        <Marker
          ref={courierMarkerRef}
          position={initialCourierPos}
          icon={courierIcon}
          interactive={false}
          pane="deliveryRouteBadgePane"
        />
      )}

      {/* Clean floating ETA / Distance badge at midpoint of road */}
      {showInfoBadge && isRealRoad && midPoint && !paused && Number.isFinite(distanceKm) && distanceKm > 0.25 && (
        <Marker
          position={midPoint}
          icon={routeInfoIcon}
          interactive={false}
          pane="deliveryRouteBadgePane"
        />
      )}
    </>
  );
};

export default AnimatedDeliveryRoute;
