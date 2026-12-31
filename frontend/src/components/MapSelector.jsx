import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { MapContainer, Marker, useMapEvents, Circle, Tooltip } from 'react-leaflet';
import { 
  Search, X, Check, Loader2, AlertCircle, RotateCcw, Store, MapPin, ChevronLeft, ChevronRight, Plus, Minus, ArrowLeft, LocateFixed, Route
} from 'lucide-react';
import toast from 'react-hot-toast';
import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';
import GoogleStyleMapLayer from './map/GoogleStyleMapLayer';
import AnimatedDeliveryRoute from './map/AnimatedDeliveryRoute';
import { 
  POPULAR_COIMBATORE_AREAS, 
  searchCoimbatoreLocal,
  findNearestCoimbatoreArea,
  lookupPincode, 
  isNearShop, 
  calculateDistanceKm, 
  fetchDrivingRoute,
  calculateDeliveryFee,
  SHOP_LAT, 
  SHOP_LNG, 
  DELIVERY_RADIUS_KM 
} from '../utils/geoUtils';

// Default Leaflet Icon
const DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow,
  iconSize: [26, 38],
  iconAnchor: [13, 38]
});
L.Marker.prototype.options.icon = DefaultIcon;

// Custom Shop Marker (Bakery POI Badge with Bakery Colors)
const shopDivIcon = L.divIcon({
  className: 'custom-bakery-poi-icon',
  html: `
    <div style="position: relative; width: max-content; display: flex; flex-direction: column; align-items: center; pointer-events: auto; transform: translate(-50%, -100%);">
      <div style="background: #24120b; color: #fde047; padding: 3px 8px; border-radius: 9999px; font-size: 10.5px; font-weight: 600; white-space: nowrap; box-shadow: 0 3px 10px rgba(0,0,0,0.45); border: 1.5px solid #eab308; margin-bottom: 3px; display: flex; align-items: center; gap: 4px; font-family: system-ui, sans-serif;">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fde047" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0; max-width: none;"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>
        <span>Chocolate Mine</span>
      </div>
      <svg width="26" height="34" viewBox="0 0 26 34" fill="none" style="flex-shrink: 0; max-width: none; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));">
        <path d="M13 0C5.82 0 0 5.82 0 13C0 22.75 13 34 13 34S26 22.75 26 13C26 5.82 20.18 0 13 0Z" fill="#D97706"/>
        <circle cx="13" cy="13" r="8.5" fill="#FFFFFF"/>
        <path d="M8.5 10.5h9v1.5h-9zm1 2.5h7v4h-7z" fill="#D97706"/>
      </svg>
    </div>
  `,
  iconSize: [0, 0],
  iconAnchor: [0, 0]
});

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Route-preview destination marker icon (used only while previewing full route)
const createRoutePinIcon = ({ label, isOutOfRadius, isAtShop }) => {
  const pillBg = isOutOfRadius
    ? 'background: #dc2626; border-color: #ef4444;'
    : isAtShop
      ? 'background: #d97706; border-color: #f59e0b;'
      : 'background: #020617; border-color: rgba(51,65,85,0.9);';
  const dotColor = isOutOfRadius ? '#fecaca' : isAtShop ? '#fef3c7' : '#34d399';
  const pinFill = isOutOfRadius ? '#DC2626' : isAtShop ? '#D97706' : '#EA4335';
  const pinCore = isOutOfRadius ? '#DC2626' : isAtShop ? '#D97706' : '#C5221F';
  const text = isOutOfRadius
    ? `Outside ${DELIVERY_RADIUS_KM}km Limit`
    : isAtShop
      ? 'Bakery Shop Location'
      : escapeHtml(label || 'Selected Location');

  return L.divIcon({
    className: 'custom-route-dest-pin-icon',
    html: `
      <div style="position: relative; width: max-content; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); pointer-events: none;">
        <div style="${pillBg} color: #ffffff; padding: 4px 11px; border-radius: 9999px; font-size: 11.5px; font-weight: 600; white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 6px 16px rgba(0,0,0,0.42); border: 1.5px solid; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; font-family: system-ui, sans-serif;">
          <span style="width: 7px; height: 7px; border-radius: 9999px; background: ${dotColor}; flex-shrink: 0;"></span>
          <span style="overflow: hidden; text-overflow: ellipsis;">${text}</span>
        </div>
        <svg width="32" height="42" viewBox="0 0 26 36" fill="none" style="flex-shrink: 0; max-width: none; filter: drop-shadow(0 6px 12px rgba(0,0,0,0.45));">
          <path d="M13 0C5.82 0 0 5.82 0 13C0 22.75 13 36 13 36S26 22.75 26 13C26 5.82 20.18 0 13 0Z" fill="${pinFill}" />
          <circle cx="13" cy="13" r="5" fill="#FFFFFF" />
          <circle cx="13" cy="13" r="2.5" fill="${pinCore}" />
        </svg>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
};

const extractPincode = (data) => {
  if (!data) return '';
  if (data.address && data.address.postcode) {
    const code = String(data.address.postcode).replace(/[^0-9]/g, '');
    if (code.length === 6) return code;
  }
  const match = String(data.display_name || '').match(/\b641[0-9]{3}\b/) || String(data.display_name || '').match(/\b6[0-9]{5}\b/);
  return match ? match[0] : '';
};

const formatAddressDetails = (data, lat, lng) => {
  if (lat != null && lng != null && isNearShop(lat, lng)) {
    return {
      primary: 'The Chocolate Mine Bakery',
      secondary: 'Race Course Road, Gopalapuram, Coimbatore - 641001',
      pincode: '641001',
      fullAddress: 'The Chocolate Mine Bakery (Shop Location), Race Course, Coimbatore - 641001',
      isShop: true
    };
  }

  const nearest = findNearestCoimbatoreArea(lat, lng);
  const addr = data?.address || {};
  
  let street = addr.amenity || addr.shop || addr.building || addr.road || addr.suburb || addr.neighbourhood || addr.residential || '';
  
  if (!street || /^Ward\s+\d+/i.test(street)) {
    if (addr.suburb && !/^Ward\s+\d+/i.test(addr.suburb)) {
      street = addr.suburb;
    } else if (addr.road) {
      street = addr.road;
    } else if (nearest) {
      street = nearest.name;
    } else {
      street = 'Coimbatore Location';
    }
  }

  let locality = addr.suburb || addr.neighbourhood || addr.residential || (nearest ? nearest.name : 'Coimbatore');
  if (/^Ward\s+\d+/i.test(locality) && nearest) {
    locality = nearest.name;
  }

  const city = 'Coimbatore';
  const pin = extractPincode(data) || (nearest ? nearest.pincode : '641012');

  let primaryLine = street;
  if (locality && locality !== street && !street.toLowerCase().includes(locality.toLowerCase())) {
    primaryLine = `${street}, ${locality}`;
  }

  const secondaryLine = `${city} - ${pin}`;
  const fullClean = `${primaryLine}, ${city} - ${pin}`;

  return {
    primary: primaryLine,
    secondary: secondaryLine,
    pincode: pin,
    fullAddress: fullClean,
    isShop: false
  };
};

// React Leaflet Map Controller:
// Scrolling/dragging the map moves the location under the fixed center pin,
// while zooming (+ / -, scroll wheel, pinch) and programmatic fitBounds NEVER alter the pinned spot.
const MapController = ({
  onMapDragStart,
  onMapDragEnd,
  onMapClick,
  setMapInstance,
  suppressMoveRef,
  isRoutePreview
}) => {
  const wasDraggedRef = useRef(false);
  const isZoomingRef = useRef(false);

  const map = useMapEvents({
    dragstart() {
      if (isRoutePreview) return;
      suppressMoveRef.current = false;
      wasDraggedRef.current = true;
      onMapDragStart();
    },
    zoomstart() {
      isZoomingRef.current = true;
    },
    zoomend() {
      isZoomingRef.current = false;
    },
    moveend() {
      if (suppressMoveRef.current) {
        suppressMoveRef.current = false;
        wasDraggedRef.current = false;
        return;
      }
      if (!wasDraggedRef.current || isZoomingRef.current || isRoutePreview) {
        wasDraggedRef.current = false;
        return;
      }
      wasDraggedRef.current = false;
      const center = map.getCenter();
      onMapDragEnd({ lat: center.lat, lng: center.lng });
    },
    click(e) {
      if (onMapClick) {
        onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    }
  });

  useEffect(() => {
    if (setMapInstance) {
      setMapInstance(map);
    }
    const invalidate = () => map.invalidateSize();
    const t = setTimeout(invalidate, 180);
    window.addEventListener('resize', invalidate);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', invalidate);
    };
  }, [map, setMapInstance]);

  return null;
};

const MapSelector = ({ initialPosition, initialPincode, onSelect, onClose }) => {
  const defaultCoimbatoreCenter = useMemo(() => ({ lat: 11.0183, lng: 76.9680 }), []); // Gandhipuram / RS Puram central hub

  // Determine starting position
  const startingPos = useMemo(() => {
    if (initialPosition && initialPosition.lat && initialPosition.lng) {
      return { lat: Number(initialPosition.lat), lng: Number(initialPosition.lng) };
    }
    if (initialPincode) {
      const pinMatch = lookupPincode(initialPincode);
      if (pinMatch) return { lat: pinMatch.lat, lng: pinMatch.lng };
    }
    return defaultCoimbatoreCenter;
  }, [initialPosition, initialPincode, defaultCoimbatoreCenter]);

  const [position, setPosition] = useState(startingPos);
  const [mapInstance, setMapInstance] = useState(null);
  const [isMapMoving, setIsMapMoving] = useState(false);
  const [isRoutePreview, setIsRoutePreview] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isLocatingUser, setIsLocatingUser] = useState(false);
  const [distance, setDistance] = useState(null);
  const [routeDurationMin, setRouteDurationMin] = useState(null);
  const [routeCoords, setRouteCoords] = useState([]);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [routeError, setRouteError] = useState('');

  // Address Information
  const [addressDetails, setAddressDetails] = useState(() => formatAddressDetails(null, startingPos.lat, startingPos.lng));
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isLoadingOnlineSearch, setIsLoadingOnlineSearch] = useState(false);

  const reverseGeocodeTimerRef = useRef(null);
  const suppressMoveRef = useRef(false);
  const chipsContainerRef = useRef(null);

  // Distance & Delivery Calculation
  const isAtShop = isNearShop(position?.lat, position?.lng);
  const deliveryFee = calculateDeliveryFee(distance);
  const isOutOfRadius = distance != null && distance > DELIVERY_RADIUS_KM;

  useEffect(() => {
    let cancelled = false;
    if (isAtShop) {
      setDistance(0);
      setRouteDurationMin(0);
      setRouteCoords([]);
      setIsCalculatingRoute(false);
      setRouteError('');
      return undefined;
    }

    setDistance(null);
    setRouteDurationMin(null);
    setIsCalculatingRoute(true);
    setRouteError('');
    const timer = setTimeout(async () => {
      try {
        const route = await fetchDrivingRoute(position?.lat, position?.lng);
        if (!cancelled) {
          setDistance(route.distanceKm);
          setRouteDurationMin(route.durationMin);
          setRouteCoords(Array.isArray(route.coordinates) ? route.coordinates : []);
        }
      } catch {
        if (!cancelled) {
          setRouteCoords([]);
          setRouteError('Unable to calculate the driving route. Please try again.');
        }
      } finally {
        if (!cancelled) setIsCalculatingRoute(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [position, isAtShop]);

  // Reverse Geocoding Function
  const fetchAddressForCoords = useCallback(async (lat, lng) => {
    setIsGeocoding(true);
    try {
      if (isNearShop(lat, lng)) {
        setAddressDetails(formatAddressDetails(null, lat, lng));
        return;
      }

      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`);
      const data = await res.json();
      if (data && data.address) {
        setAddressDetails(formatAddressDetails(data, lat, lng));
      } else {
        setAddressDetails(formatAddressDetails(null, lat, lng));
      }
    } catch (err) {
      console.error('Reverse geocode error:', err);
      setAddressDetails(formatAddressDetails(null, lat, lng));
    } finally {
      setIsGeocoding(false);
    }
  }, []);

  // Update position from user drag or map click
  const applyNewPosition = useCallback((newPos) => {
    const nextPos = { lat: Number(newPos.lat), lng: Number(newPos.lng) };
    setPosition(nextPos);

    const nearest = findNearestCoimbatoreArea(nextPos.lat, nextPos.lng);
    if (nearest && !isNearShop(nextPos.lat, nextPos.lng)) {
      setAddressDetails(prev => ({
        ...prev,
        primary: nearest.name,
        secondary: `${nearest.locality}, Coimbatore - ${nearest.pincode}`,
        pincode: nearest.pincode,
        fullAddress: `${nearest.locality}, Coimbatore - ${nearest.pincode}`,
        isShop: false
      }));
    }

    if (reverseGeocodeTimerRef.current) {
      clearTimeout(reverseGeocodeTimerRef.current);
    }

    reverseGeocodeTimerRef.current = setTimeout(() => {
      fetchAddressForCoords(nextPos.lat, nextPos.lng);
    }, 280);
  }, [fetchAddressForCoords]);

  // Map Drag Handlers (for scrolling map under fixed center pin)
  const handleMapDragStart = useCallback(() => {
    setIsMapMoving(true);
    if (reverseGeocodeTimerRef.current) {
      clearTimeout(reverseGeocodeTimerRef.current);
    }
  }, []);

  const handleMapDragEnd = useCallback((newPos) => {
    setIsMapMoving(false);
    applyNewPosition(newPos);
  }, [applyNewPosition]);

  // Map Click Handler: smoothly center tapped point under pin & update location
  const handleMapClick = useCallback((clickedPos) => {
    setIsRoutePreview(false);
    setIsMapMoving(false);
    applyNewPosition(clickedPos);
    if (mapInstance) {
      suppressMoveRef.current = true;
      mapInstance.panTo([clickedPos.lat, clickedPos.lng], { animate: true, duration: 0.35 });
    }
  }, [applyNewPosition, mapInstance]);

  // Initial geocode on mount
  useEffect(() => {
    setPosition(startingPos);
    fetchAddressForCoords(startingPos.lat, startingPos.lng);
    return () => {
      if (reverseGeocodeTimerRef.current) clearTimeout(reverseGeocodeTimerRef.current);
    };
  }, [startingPos, fetchAddressForCoords]);

  // Fly Map to coordinate smoothly without triggering drag overwrite
  const flyToCoords = useCallback((lat, lng, zoom = 16) => {
    setIsRoutePreview(false);
    setPosition({ lat, lng });
    if (mapInstance && Number.isFinite(lat) && Number.isFinite(lng)) {
      suppressMoveRef.current = true;
      mapInstance.flyTo([lat, lng], zoom, {
        duration: 0.6,
        easeLinearity: 0.25
      });
    }
  }, [mapInstance]);

  // Return from Route Preview back to center-pin adjust mode on the current pin
  const handleReturnToPin = useCallback(() => {
    setIsRoutePreview(false);
    if (mapInstance) {
      suppressMoveRef.current = true;
      mapInstance.flyTo([position.lat, position.lng], Math.max(mapInstance.getZoom() || 15, 16), {
        duration: 0.5
      });
    }
  }, [mapInstance, position.lat, position.lng]);

  // Fit full Shop -> Destination animated route without altering pinned coordinates
  const fitFullRoute = useCallback((coordsOverride) => {
    if (!mapInstance) return;
    const pts = Array.isArray(coordsOverride) && coordsOverride.length >= 2
      ? coordsOverride
      : [
          [SHOP_LAT, SHOP_LNG],
          [position.lat, position.lng]
        ];
    if (pts.length < 2) return;
    try {
      setIsRoutePreview(true);
      suppressMoveRef.current = true;
      const bounds = L.latLngBounds(pts);
      mapInstance.fitBounds(bounds, {
        paddingTopLeft: [82, 92],
        paddingBottomRight: [82, 108],
        maxZoom: 15,
        animate: true,
        duration: 0.7
      });
    } catch {
      // Ignore if map not ready
    }
  }, [mapInstance, position.lat, position.lng]);

  const routePinIcon = useMemo(
    () =>
      createRoutePinIcon({
        label: addressDetails.primary,
        isOutOfRadius,
        isAtShop
      }),
    [addressDetails.primary, isOutOfRadius, isAtShop]
  );

  // Quick Area Chip Click
  const handleSelectAreaChip = (area) => {
    setSearchQuery('');
    setShowSuggestions(false);
    if (reverseGeocodeTimerRef.current) clearTimeout(reverseGeocodeTimerRef.current);
    
    flyToCoords(area.lat, area.lng, 16);
    setAddressDetails({
      primary: area.name,
      secondary: `${area.locality}, Coimbatore - ${area.pincode}`,
      pincode: area.pincode,
      fullAddress: `${area.locality}, Coimbatore - ${area.pincode}`,
      isShop: false
    });
  };

  const scrollChips = (dir) => {
    if (chipsContainerRef.current) {
      const amount = dir === 'left' ? -280 : 280;
      chipsContainerRef.current.scrollBy({ left: amount, behavior: 'smooth' });
    }
  };

  // Autocomplete Search
  useEffect(() => {
    if (!searchQuery || searchQuery.trim().length === 0) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const localMatches = searchCoimbatoreLocal(searchQuery);
    setSuggestions(localMatches);
    setShowSuggestions(localMatches.length > 0);

    if (searchQuery.trim().length >= 3) {
      const timer = setTimeout(async () => {
        setIsLoadingOnlineSearch(true);
        try {
          const q = searchQuery.trim();
          const searchUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q + ', Coimbatore, Tamil Nadu')}&limit=8&addressdetails=1&countrycodes=in&accept-language=en&viewbox=76.75,10.80,77.25,11.25&bounded=0`;
          const res = await fetch(searchUrl);
          const data = await res.json();

          if (Array.isArray(data) && data.length > 0) {
            const onlineResults = data.map((item, idx) => {
              const lat = parseFloat(item.lat);
              const lng = parseFloat(item.lon);
              const dist = calculateDistanceKm(SHOP_LAT, SHOP_LNG, lat, lng);
              const cleanDetails = formatAddressDetails(item, lat, lng);
              return {
                id: `online_${idx}_${lat}_${lng}`,
                title: cleanDetails.primary,
                subtitle: cleanDetails.secondary,
                pincode: cleanDetails.pincode,
                lat,
                lng,
                distanceKm: dist,
                deliveryFee: calculateDeliveryFee(dist),
                isLocal: false
              };
            });

            setSuggestions(() => {
              const existingTitles = new Set(localMatches.map(m => m.title.toLowerCase()));
              const filteredOnline = onlineResults.filter(o => !existingTitles.has(o.title.toLowerCase()));
              return [...localMatches, ...filteredOnline].slice(0, 10);
            });
            setShowSuggestions(true);
          }
        } catch (err) {
          console.error('Autocomplete search error:', err);
        } finally {
          setIsLoadingOnlineSearch(false);
        }
      }, 300);

      return () => clearTimeout(timer);
    }
  }, [searchQuery]);

  const handleSelectSuggestion = (item) => {
    flyToCoords(item.lat, item.lng, 16);
    setAddressDetails({
      primary: item.title,
      secondary: item.subtitle,
      pincode: item.pincode,
      fullAddress: `${item.title}, ${item.subtitle}`,
      isShop: false
    });
    setSearchQuery('');
    setShowSuggestions(false);
  };

  // Google Maps My Location GPS Button Handler
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser');
      return;
    }
    setIsLocatingUser(true);

    let isHandled = false;

    const onSuccess = (pos) => {
      if (isHandled) return;
      isHandled = true;
      const { latitude, longitude } = pos.coords;
      flyToCoords(latitude, longitude, 17);
      fetchAddressForCoords(latitude, longitude);
      setIsLocatingUser(false);
    };

    const onError = (err) => {
      if (isHandled) return;
      isHandled = true;
      console.error('GPS error:', err);
      toast.error('Could not access current location. Please allow GPS or select an area.');
      setIsLocatingUser(false);
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!isHandled && pos.coords.accuracy < 250) {
          navigator.geolocation.clearWatch(watchId);
          onSuccess(pos);
        }
      },
      () => {
        navigator.geolocation.clearWatch(watchId);
        navigator.geolocation.getCurrentPosition(onSuccess, onError, {
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 0
        });
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );

    setTimeout(() => {
      if (!isHandled) {
        navigator.geolocation.clearWatch(watchId);
        navigator.geolocation.getCurrentPosition(onSuccess, onError, {
          enableHighAccuracy: false,
          timeout: 6000,
          maximumAge: 0
        });
      }
    }, 8000);
  };

  // Recenter to Coimbatore City Hub
  const handleResetToCoimbatore = () => {
    flyToCoords(defaultCoimbatoreCenter.lat, defaultCoimbatoreCenter.lng, 14);
    fetchAddressForCoords(defaultCoimbatoreCenter.lat, defaultCoimbatoreCenter.lng);
  };

  // Confirm Location
  const handleConfirm = () => {
    if (distance == null || isCalculatingRoute || routeError) return;
    if (isAtShop) {
      toast.error('Bakery shop location cannot be used for home delivery. Please choose your area or move the map to your address.');
      return;
    }
    if (isOutOfRadius) {
      toast.error(`Selected location (${distance.toFixed(1)} km) is outside our ${DELIVERY_RADIUS_KM} km Coimbatore delivery limit.`);
      return;
    }
    onSelect({
      position,
      address: addressDetails.fullAddress,
      pincode: addressDetails.pincode,
      distanceKm: distance,
      deliveryFee
    });
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestions.length > 0) {
        handleSelectSuggestion(suggestions[0]);
      }
    }
  };

  const modalContent = (
    <div className="fixed inset-0 w-full h-[100dvh] max-h-[100dvh] bg-[var(--background)] text-[var(--foreground)] z-[10000] flex flex-col overflow-hidden select-none font-sans">

      {/* ── 1. TOP HEADER BAR (ALWAYS VISIBLE: BACK + SEARCH + QUICK AREA CHIPS) ── */}
      <div className="shrink-0 z-30 bg-[var(--card)]/95 dark:bg-[#24120B]/95 backdrop-blur-md border-b border-[var(--border)] dark:border-[#522918] px-2.5 sm:px-5 pt-2.5 sm:pt-3 pb-2 shadow-md relative">
        <div className="max-w-5xl mx-auto flex flex-col gap-2">

          {/* Row 1: Back/Close + Search Bar + Close */}
          <div className="flex items-center gap-2 w-full">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="touch-compact h-10 px-2.5 sm:px-3.5 rounded-full bg-[var(--card-soft)] dark:bg-[#331A10] text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] border border-[var(--border)] dark:border-[#522918] shadow-xs flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shrink-0 font-bold text-xs sm:text-sm"
                title="Back to Checkout"
                aria-label="Back"
              >
                <ArrowLeft size={16} />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            <div className="relative flex-1 min-w-0">
              <div className="bg-[var(--background)] dark:bg-[#1A0C08] rounded-full border border-[var(--border)] dark:border-[#522918] px-3 sm:px-4 h-10 sm:h-11 flex items-center gap-2 focus-within:ring-2 focus-within:ring-[#E6B25A] transition-all">
                <Search size={16} className="text-[var(--muted)] dark:text-[#D6BE9F] shrink-0 sm:size-[18px]" />
                <input
                  type="text"
                  placeholder="Search RS Puram, Peelamedu, pincode..."
                  className="bg-transparent w-full !min-h-0 h-8 sm:h-9 text-[var(--foreground)] dark:text-[#F2EADF] text-xs sm:text-sm font-medium outline-none border-none p-0 focus:ring-0 placeholder:text-xs sm:placeholder:text-sm placeholder:text-[var(--muted)] dark:placeholder:text-[#9E8272]"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  onFocus={() => {
                    if (suggestions.length > 0) setShowSuggestions(true);
                  }}
                />
                {isLoadingOnlineSearch ? (
                  <Loader2 size={16} className="animate-spin text-[#E6B25A] shrink-0" />
                ) : searchQuery ? (
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(''); setSuggestions([]); setShowSuggestions(false); }}
                    className="touch-compact w-7 h-7 rounded-full text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-surface dark:text-[#D6BE9F] dark:hover:text-white dark:hover:bg-[#3D1E12] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    title="Clear search"
                  >
                    <X size={15} />
                  </button>
                ) : null}
              </div>

              {/* Autocomplete Search Dropdown */}
              {showSuggestions && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-[var(--card)] dark:bg-[#24120B] rounded-2xl shadow-2xl border border-[var(--border)] dark:border-[#522918] max-h-[240px] sm:max-h-[300px] overflow-y-auto divide-y divide-[var(--border)]/40 dark:divide-[#3D1E12]">
                  {suggestions.length > 0 ? (
                    suggestions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectSuggestion(item)}
                        className="w-full text-left px-3.5 sm:px-5 py-2.5 sm:py-3 hover:bg-surface dark:hover:bg-[#3D1E12] transition-colors flex items-center justify-between gap-3 group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-7 h-7 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] dark:text-[#E6B25A] flex items-center justify-center shrink-0">
                            <MapPin size={15} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold text-[var(--heading)] dark:text-[#F2EADF] truncate">
                              {item.title}
                            </p>
                            <p className="text-[11px] sm:text-xs text-[var(--muted)] dark:text-[#D6BE9F] truncate">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] sm:text-xs font-bold text-[var(--primary)] dark:text-[#E6B25A] shrink-0">
                          Select
                        </span>
                      </button>
                    ))
                  ) : !isLoadingOnlineSearch && searchQuery.trim().length >= 3 ? (
                    <div className="px-4 py-3 text-xs text-[var(--muted)] dark:text-[#D6BE9F] text-center">
                      No exact match found — pick an area below or move the map under the pin.
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="touch-compact w-10 h-10 rounded-full bg-[var(--card-soft)] dark:bg-[#331A10] text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-red-500 hover:text-white border border-[var(--border)] dark:border-[#522918] shadow-xs flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 group"
                title="Close Map"
                aria-label="Close Map"
              >
                <X size={18} className="group-hover:rotate-90 transition-transform duration-200" />
              </button>
            )}
          </div>

          {/* Row 2: Popular Areas Quick-Pick Chips */}
          <div className="flex items-center gap-1.5 w-full">
            <button
              type="button"
              onClick={() => scrollChips('left')}
              className="touch-compact w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[var(--background)] dark:bg-[#1A0C08] text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] border border-[var(--border)] dark:border-[#522918] flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer"
              title="Previous Areas"
            >
              <ChevronLeft size={15} />
            </button>

            <div
              ref={chipsContainerRef}
              className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5 scroll-smooth flex-1 min-w-0"
            >
              {POPULAR_COIMBATORE_AREAS.map((area) => {
                const isSelected = addressDetails.primary.toLowerCase().includes(area.name.toLowerCase());
                return (
                  <button
                    key={area.name}
                    type="button"
                    onClick={() => handleSelectAreaChip(area)}
                    className={`touch-compact px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-semibold shrink-0 transition-all active:scale-95 flex items-center gap-1 shadow-2xs cursor-pointer border ${
                      isSelected
                        ? 'bg-[#E6B25A] text-[#1A0C08] border-[#E6B25A] font-bold shadow-sm'
                        : 'bg-[var(--background)] dark:bg-[#1A0C08] text-[var(--foreground)] dark:text-[#F2EADF] border-[var(--border)] dark:border-[#522918] hover:border-[#E6B25A]/60'
                    }`}
                  >
                    {isSelected && <Check size={12} className="stroke-[3]" />}
                    <span>{area.name}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => scrollChips('right')}
              className="touch-compact w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[var(--background)] dark:bg-[#1A0C08] text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] border border-[var(--border)] dark:border-[#522918] flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer"
              title="Next Areas"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* ── 2. FLEXIBLE INTERACTIVE MAP VIEWPORT (FIXED CENTER PIN + CENTER-LOCKED ZOOM) ── */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden">
        {/* Helpful mode hint */}
        <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-[450] px-3 py-1 rounded-full bg-slate-950/85 text-white/95 text-[11px] sm:text-xs font-medium shadow-md border border-white/10 backdrop-blur-sm whitespace-nowrap">
          {isRoutePreview
            ? 'Viewing route — tap map or "Adjust Pin" to edit'
            : 'Move map or tap anywhere to place pin • Zoom stays on pin'}
        </div>

        <div className="absolute inset-0 w-full h-full z-0">
          <MapContainer
            center={startingPos}
            zoom={15}
            zoomControl={false}
            scrollWheelZoom="center"
            touchZoom="center"
            doubleClickZoom="center"
            style={{ height: '100%', width: '100%' }}
          >
            <GoogleStyleMapLayer />

            {/* Delivery 25 KM Zone Circle Boundary */}
            <Circle
              center={[SHOP_LAT, SHOP_LNG]}
              radius={DELIVERY_RADIUS_KM * 1000}
              pathOptions={{
                color: '#d97706',
                fillColor: '#fef3c7',
                fillOpacity: 0.03,
                weight: 1.5,
                opacity: 0.5,
                dashArray: '6, 8'
              }}
            />

            {/* Animated Google-Maps-Style Road Route (Shop -> Destination) */}
            {!isAtShop && (
              <AnimatedDeliveryRoute
                origin={[SHOP_LAT, SHOP_LNG]}
                destination={[position.lat, position.lng]}
                coordinates={routeCoords}
                distanceKm={distance}
                durationMin={routeDurationMin}
                isCalculating={isCalculatingRoute}
                isOutOfRadius={isOutOfRadius}
                paused={isMapMoving}
                showInfoBadge
                showCourier
              />
            )}

            {/* Bakery Shop Marker */}
            <Marker position={[SHOP_LAT, SHOP_LNG]} icon={shopDivIcon}>
              <Tooltip permanent={false} direction="top" offset={[0, -36]}>
                <div className="text-xs sm:text-sm text-amber-950 font-medium">
                  The Chocolate Mine Bakery
                </div>
              </Tooltip>
            </Marker>

            {/* Show destination marker at pinned coordinates while previewing the full route */}
            {isRoutePreview && (
              <Marker
                position={[position.lat, position.lng]}
                icon={routePinIcon}
                interactive={false}
                zIndexOffset={1000}
              />
            )}

            <MapController
              onMapDragStart={handleMapDragStart}
              onMapDragEnd={handleMapDragEnd}
              onMapClick={handleMapClick}
              setMapInstance={setMapInstance}
              suppressMoveRef={suppressMoveRef}
              isRoutePreview={isRoutePreview}
            />
          </MapContainer>
        </div>

        {/* Center Red Pin Over Map Canvas (active in normal scroll-to-pin mode) */}
        {!isRoutePreview && (
          <>
            <div
              className={`absolute top-1/2 left-1/2 -translate-x-1/2 pointer-events-none z-[400] transition-all duration-200 ease-out flex flex-col items-center ${
                isMapMoving ? '-translate-y-[calc(100%+12px)] scale-105' : '-translate-y-full scale-100'
              }`}
            >
              <div className={`mb-1.5 px-3 sm:px-4 py-1 sm:py-1.5 rounded-full text-[11px] sm:text-xs md:text-sm font-semibold shadow-xl transition-all duration-200 flex items-center gap-1.5 whitespace-nowrap border ${
                isMapMoving
                  ? 'bg-slate-950 text-white border-slate-700 shadow-slate-900/50'
                  : isOutOfRadius
                  ? 'bg-red-600 text-white border-red-500 shadow-red-600/40'
                  : isAtShop
                  ? 'bg-amber-600 text-white border-amber-500 shadow-amber-600/40'
                  : 'bg-slate-950 text-white border-slate-700/90 shadow-md'
              }`}>
                {isMapMoving ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
                    <span>Setting location...</span>
                  </>
                ) : isOutOfRadius ? (
                  <span>Outside {DELIVERY_RADIUS_KM}km Delivery Limit</span>
                ) : isAtShop ? (
                  <span>Bakery Shop Location</span>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                    <span className="truncate max-w-[180px] sm:max-w-[280px] md:max-w-[360px]">
                      {addressDetails.primary || 'Selected Location'}
                    </span>
                  </>
                )}
              </div>

              <div className="relative flex items-center justify-center">
                <svg
                  className="w-[30px] h-[40px] sm:w-[36px] sm:h-[46px] drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)]"
                  viewBox="0 0 26 36"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M13 0C5.82 0 0 5.82 0 13C0 22.75 13 36 13 36S26 22.75 26 13C26 5.82 20.18 0 13 0Z"
                    fill={isOutOfRadius ? '#DC2626' : isAtShop ? '#D97706' : '#EA4335'}
                  />
                  <circle cx="13" cy="13" r="5" fill="#FFFFFF" />
                  <circle cx="13" cy="13" r="2.5" fill={isOutOfRadius ? '#DC2626' : isAtShop ? '#D97706' : '#C5221F'} />
                </svg>
              </div>
            </div>

            {/* Ground Shadow Dot + Settle Ripple */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-[399] flex items-center justify-center">
              {!isMapMoving && !isAtShop && (
                <div
                  className={`dest-pin-ripple absolute top-1/2 left-1/2 w-6 h-6 rounded-full border-2 ${
                    isOutOfRadius ? 'border-red-500/70' : 'border-[#4285f4]/70'
                  }`}
                />
              )}
              <div className={`rounded-full bg-black/40 blur-[1px] transition-all duration-200 ${isMapMoving ? 'w-3 h-1.5 opacity-20 scale-75' : 'w-4 h-2 sm:w-5 sm:h-2.5 opacity-55 scale-100'}`} />
            </div>
          </>
        )}

        {/* Bottom-Left GPS Pill & Route Controls */}
        <div className="absolute left-2.5 sm:left-4 bottom-3 sm:bottom-4 z-[450] flex items-center gap-2 pointer-events-auto flex-wrap">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={isLocatingUser}
            className="touch-compact px-3 sm:px-4 h-10 sm:h-11 rounded-full bg-[var(--card)]/95 dark:bg-[#24120B]/95 text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] border border-[var(--border)] dark:border-[#522918] shadow-xl flex items-center gap-2 text-xs sm:text-sm font-bold transition-all active:scale-95 cursor-pointer"
            title="Use My Current GPS Location"
          >
            {isLocatingUser ? (
              <Loader2 size={16} className="animate-spin text-[#E6B25A]" />
            ) : (
              <LocateFixed size={16} className="text-[#E6B25A] shrink-0" />
            )}
            <span>Use My Location</span>
          </button>

          {isRoutePreview ? (
            <button
              type="button"
              onClick={handleReturnToPin}
              className="touch-compact h-10 sm:h-11 px-3 rounded-full bg-[#E6B25A] text-[#1A0C08] border border-[#E6B25A] shadow-xl flex items-center gap-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer"
              title="Zoom back to your pin to fine-tune location"
            >
              <MapPin size={15} />
              <span>Adjust Pin</span>
            </button>
          ) : (
            !isAtShop && (
              <button
                type="button"
                onClick={() => fitFullRoute(routeCoords)}
                className="group touch-compact h-10 sm:h-11 px-3 rounded-full bg-[var(--card)]/95 dark:bg-[#24120B]/95 text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#4285f4] hover:text-white border border-[var(--border)] dark:border-[#522918] shadow-xl flex items-center gap-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer"
                title="Show full delivery route from shop"
              >
                <Route size={15} className="text-[#4285f4] group-hover:text-white transition-colors" />
                <span className="hidden md:inline">View Route</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={handleResetToCoimbatore}
            className="touch-compact h-10 sm:h-11 px-3 rounded-full bg-[var(--card)]/95 dark:bg-[#24120B]/95 text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] border border-[var(--border)] dark:border-[#522918] shadow-xl flex items-center gap-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer"
            title="Center to Coimbatore Hub"
          >
            <RotateCcw size={15} />
            <span className="hidden md:inline">Coimbatore</span>
          </button>
        </div>

        {/* Bottom-Right Zoom Controls (Zoom strictly around the center pin) */}
        <div className="absolute right-2.5 sm:right-4 bottom-3 sm:bottom-4 z-[450] flex flex-col rounded-2xl bg-[var(--card)]/95 dark:bg-[#24120B]/95 border border-[var(--border)] dark:border-[#522918] shadow-xl overflow-hidden divide-y divide-[var(--border)] dark:divide-[#522918] pointer-events-auto">
          <button
            type="button"
            onClick={() => mapInstance?.zoomIn()}
            className="touch-compact w-10 h-10 sm:w-11 sm:h-11 text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            title="Zoom In"
            aria-label="Zoom In"
          >
            <Plus size={18} />
          </button>
          <button
            type="button"
            onClick={() => mapInstance?.zoomOut()}
            className="touch-compact w-10 h-10 sm:w-11 sm:h-11 text-[var(--foreground)] dark:text-[#F2EADF] hover:bg-[#E6B25A] hover:text-[#1A0C08] flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            title="Zoom Out"
            aria-label="Zoom Out"
          >
            <Minus size={18} />
          </button>
        </div>
      </div>

      {/* ── 3. BOTTOM DELIVERY SUMMARY & CONFIRM SHEET (NEVER CLIPPED) ── */}
      <div className="shrink-0 z-30 bg-[var(--card)] dark:bg-[#24120B] border-t border-[var(--border)] dark:border-[#522918] px-3 sm:px-6 py-2.5 sm:py-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-[0_-8px_24px_rgba(0,0,0,0.18)]">
        <div className="max-w-3xl mx-auto space-y-2 sm:space-y-3">

          {/* Status & Distance Row */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              {isOutOfRadius ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 text-[11px] sm:text-xs font-semibold border border-red-300 dark:border-red-800">
                  <AlertCircle size={13} />
                  <span>Outside {DELIVERY_RADIUS_KM} KM Zone</span>
                </span>
              ) : isAtShop ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 text-[11px] sm:text-xs font-semibold border border-amber-300 dark:border-amber-800">
                  <Store size={13} />
                  <span>Bakery Shop Location</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] sm:text-xs font-semibold border border-emerald-300 dark:border-emerald-800">
                  <Check size={13} className="stroke-[3]" />
                  <span>Delivery Available</span>
                </span>
              )}

              {addressDetails.pincode && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-surface dark:bg-[#3D1E12] text-[11px] sm:text-xs font-bold text-[var(--muted)] dark:text-[#E6B25A] border border-[var(--border)] dark:border-[#5A2C1A]">
                  <MapPin size={11} />
                  <span>PIN: {addressDetails.pincode}</span>
                </span>
              )}
            </div>

            <div className="text-right">
              <span className={`text-xs sm:text-sm font-bold ${isOutOfRadius ? 'text-red-500' : isAtShop ? 'text-amber-600' : 'text-[var(--heading)] dark:text-[#E6B25A]'}`}>
                {isAtShop
                  ? 'Shop (0.0 km)'
                  : isCalculatingRoute
                  ? 'Calculating route…'
                  : routeError ||
                    `${distance?.toFixed(1)} km${routeDurationMin ? ` • ~${routeDurationMin} min` : ''} • ₹${deliveryFee} Delivery`}
              </span>
            </div>
          </div>

          {/* Address Summary + Confirm Button Row (side-by-side on desktop, stacked on mobile) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2.5 bg-surface/80 dark:bg-[#1A0C08] border border-[var(--border)]/80 dark:border-[#4D2819] rounded-xl px-3 py-2 flex-1 min-w-0">
              <div className={`p-1.5 rounded-lg shrink-0 ${
                isOutOfRadius
                  ? 'bg-red-100 dark:bg-red-950/60 text-red-600'
                  : isAtShop
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-600'
                  : 'bg-[#E6B25A]/15 text-[#E6B25A]'
              }`}>
                {isGeocoding ? (
                  <Loader2 size={16} className="animate-spin text-[#E6B25A]" />
                ) : (
                  <MapPin size={16} />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs sm:text-sm font-bold text-[var(--heading)] dark:text-[#FFFFFF] truncate leading-tight">
                  {addressDetails.primary || 'Selected Delivery Location'}
                </p>
                <p className="text-[11px] text-[var(--muted)] dark:text-[#D6BE9F] truncate leading-snug">
                  {addressDetails.secondary || addressDetails.fullAddress}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={isAtShop ? handleUseCurrentLocation : handleConfirm}
              disabled={isGeocoding || isCalculatingRoute || distance == null || Boolean(routeError) || isOutOfRadius}
              className={`w-full sm:w-auto sm:min-w-[240px] py-3 sm:py-3.5 px-5 rounded-xl font-bold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md active:scale-98 shrink-0 ${
                isOutOfRadius
                  ? 'bg-red-600 text-white cursor-not-allowed opacity-80'
                  : isAtShop
                  ? 'bg-amber-500 hover:bg-amber-400 text-[#1A0C08] font-bold cursor-pointer'
                  : 'bg-gradient-to-r from-[#E6B25A] to-[#D49F47] hover:from-[#f0bc62] hover:to-[#e0ab52] text-[#1A0C08] shadow-[#E6B25A]/25 cursor-pointer disabled:opacity-60'
              }`}
            >
              {isAtShop ? (
                <span>Use My Current Location</span>
              ) : isOutOfRadius ? (
                <span>Outside {DELIVERY_RADIUS_KM} KM Limit</span>
              ) : (
                <span>Confirm Location (₹{deliveryFee})</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default MapSelector;
