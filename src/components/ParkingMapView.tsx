import React, { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Clock, Lock } from 'lucide-react';
import type {
  LatLngLiteral,
  ParkingLot,
  RouteMetrics,
  SpotRelayListing,
} from '../types/parking';
import {
  computeFallbackArrivalForecast,
  formatInr,
  getOccupancyStats,
} from '../utils/parkingEnrichment';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c] as string,
  );

export interface DiscoveredGooglePlace {
  id: string;
  displayName: string;
  formattedAddress: string;
  location: LatLngLiteral;
  rating?: number;
}

interface ParkingSearchControllerProps {
  center: LatLngLiteral;
  radiusMeters: number;
  searchTrigger: number;
  onDiscovered: (places: DiscoveredGooglePlace[]) => void;
  onLoadingChange: (loading: boolean) => void;
  onError: (msg: string | null) => void;
}

const ParkingSearchController: React.FC<ParkingSearchControllerProps> = ({
  center,
  radiusMeters,
  searchTrigger,
  onDiscovered,
  onLoadingChange,
  onError,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  useEffect(() => {
    if (map) map.panTo(center);
  }, [map, center.lat, center.lng]);

  useEffect(() => {
    if (!placesLib) return;
    let cancelled = false;

    const runSearch = async () => {
      onLoadingChange(true);
      onError(null);

      try {
        const { Place } = placesLib;
        const fields = ['id', 'displayName', 'formattedAddress', 'location', 'rating'];
        const uniqueById: Record<string, DiscoveredGooglePlace> = {};

        try {
          const nearbyResponse = await Place.searchNearby({
            fields,
            locationRestriction: { center, radius: radiusMeters },
            includedPrimaryTypes: ['parking'],
            maxResultCount: 10,
          });

          for (const p of nearbyResponse.places ?? []) {
            if (!p.location || !p.id) continue;
            uniqueById[p.id] = {
              id: p.id,
              displayName: p.displayName || 'Public Parking Facility',
              formattedAddress: p.formattedAddress || 'Address available on map',
              location: { lat: p.location.lat(), lng: p.location.lng() },
              rating: typeof p.rating === 'number' ? p.rating : undefined,
            };
          }
        } catch (nearbyErr: unknown) {
          const msg = nearbyErr instanceof Error ? nearbyErr.message : String(nearbyErr);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            throw nearbyErr;
          }
          if (
            msg.includes('403') ||
            msg.includes('PERMISSION_DENIED') ||
            msg.includes('REQUEST_DENIED') ||
            msg.includes('API_KEY') ||
            msg.includes('Referer') ||
            msg.includes('ApiProjectMapError')
          ) {
            window.dispatchEvent(new CustomEvent('gmp-auth-error'));
            throw nearbyErr;
          }
        }

        if (Object.keys(uniqueById).length < 4) {
          const textResponse = await Place.searchByText({
            textQuery: 'parking garage lot mall complex',
            fields,
            locationBias: { center, radius: radiusMeters },
            maxResultCount: 8,
          });

          for (const p of textResponse.places ?? []) {
            if (!p.location || !p.id || uniqueById[p.id]) continue;
            uniqueById[p.id] = {
              id: p.id,
              displayName: p.displayName || 'Parking Lot',
              formattedAddress: p.formattedAddress || 'Address available on map',
              location: { lat: p.location.lat(), lng: p.location.lng() },
              rating: typeof p.rating === 'number' ? p.rating : undefined,
            };
          }
        }

        if (!cancelled) {
          onDiscovered(Object.values(uniqueById));
          onLoadingChange(false);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        const isAuth =
          msg.includes('403') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('REQUEST_DENIED') ||
          msg.includes('API_KEY') ||
          msg.includes('ApiProjectMapError');
        if (isAuth) {
          window.dispatchEvent(new CustomEvent('gmp-auth-error'));
          onError(null);
        } else {
          onError(
            'Unable to load nearby parking locations from Google Places. Showing live ParkPluse micro-shopfront lots.'
          );
        }
        onLoadingChange(false);
      }
    };

    void runSearch();
    return () => {
      cancelled = true;
    };
  }, [placesLib, center.lat, center.lng, radiusMeters, searchTrigger]);

  return null;
};

interface DualRouteControllerProps {
  driverOrigin: LatLngLiteral;
  selectedLot: ParkingLot | null;
  destination: LatLngLiteral;
  onRouteMetrics: (metrics: RouteMetrics) => void;
}

/**
 * Feature 2: Dual-Coordinate Doorstep ETA Routing
 * Leg 1 (Orange solid): Drive from Driver Origin -> Vehicle Entry Gate (`entryGateLocation`)
 * Leg 2 (Black dashed): Walk from Pedestrian Exit Gate (`pedestrianExitLocation`) -> Exact Destination Gate
 */
const DualRouteController: React.FC<DualRouteControllerProps> = ({
  driverOrigin,
  selectedLot,
  destination,
  onRouteMetrics,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!routesLib || !map || !selectedLot) {
      onRouteMetrics({
        driveDistanceMeters: null,
        driveDurationMillis: null,
        walkDistanceMeters: null,
        walkDurationMillis: null,
        totalDoorstepMins: null,
        loading: false,
        error: null,
      });
      return;
    }

    let cancelled = false;
    onRouteMetrics({
      driveDistanceMeters: null,
      driveDurationMillis: null,
      walkDistanceMeters: null,
      walkDurationMillis: null,
      totalDoorstepMins: null,
      loading: true,
      error: null,
    });

    const computeBothLegs = async () => {
      try {
        const RouteClass = routesLib.Route as unknown as {
          computeRoutes: (req: Record<string, unknown>) => Promise<{ routes: Array<any> }>;
        };

        const [driveRes, walkRes] = await Promise.all([
          RouteClass.computeRoutes({
            origin: driverOrigin,
            destination: selectedLot.entryGateLocation,
            travelMode: 'DRIVING',
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
          }),
          RouteClass.computeRoutes({
            origin: selectedLot.pedestrianExitLocation,
            destination,
            travelMode: 'WALKING',
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
          }),
        ]);

        if (cancelled) return;

        const createdPolylines: google.maps.Polyline[] = [];
        const driveRoute = driveRes.routes?.[0];
        const walkRoute = walkRes.routes?.[0];

        if (driveRoute?.createPolylines) {
          const driveLines: google.maps.Polyline[] = driveRoute.createPolylines();
          driveLines.forEach((line) => {
            line.setOptions({
              strokeColor: '#F97316',
              strokeOpacity: 0.95,
              strokeWeight: 5,
            });
            line.setMap(map);
            createdPolylines.push(line);
          });
        }

        if (walkRoute?.createPolylines) {
          const walkLines: google.maps.Polyline[] = walkRoute.createPolylines();
          walkLines.forEach((line) => {
            line.setOptions({
              strokeColor: '#0D0D0D',
              strokeOpacity: 0,
              strokeWeight: 4,
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 0.95,
                    strokeColor: '#0D0D0D',
                    scale: 3,
                  },
                  offset: '0',
                  repeat: '12px',
                },
              ],
            });
            line.setMap(map);
            createdPolylines.push(line);
          });
        }

        polylinesRef.current = createdPolylines;

        if (driveRoute?.viewport) {
          const bounds = driveRoute.viewport;
          if (walkRoute?.viewport && typeof bounds.union === 'function') {
            bounds.union(walkRoute.viewport);
          }
          map.fitBounds(bounds, 56);
        }

        const driveMs: number | null = driveRoute?.durationMillis ?? null;
        const walkMs: number | null = walkRoute?.durationMillis ?? null;
        const totalDoorstepMins =
          driveMs !== null || walkMs !== null
            ? Math.max(1, Math.round(((driveMs ?? 0) + (walkMs ?? 0)) / 60000))
            : null;

        onRouteMetrics({
          driveDistanceMeters: driveRoute?.distanceMeters ?? null,
          driveDurationMillis: driveMs,
          walkDistanceMeters: walkRoute?.distanceMeters ?? null,
          walkDurationMillis: walkMs,
          totalDoorstepMins,
          loading: false,
          error: null,
        });
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onRouteMetrics({
          driveDistanceMeters: null,
          driveDurationMillis: null,
          walkDistanceMeters: null,
          walkDurationMillis: null,
          totalDoorstepMins: null,
          loading: false,
          error: 'Route preview unavailable for this pair. Straight-line estimate shown.',
        });
      }
    };

    void computeBothLegs();

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [
    routesLib,
    map,
    driverOrigin.lat,
    driverOrigin.lng,
    selectedLot?.id,
    selectedLot?.entryGateLocation.lat,
    selectedLot?.entryGateLocation.lng,
    selectedLot?.pedestrianExitLocation.lat,
    selectedLot?.pedestrianExitLocation.lng,
    destination.lat,
    destination.lng,
  ]);

  return null;
};

interface LeafletFallbackMapProps {
  destination: { name: string; location: LatLngLiteral };
  driverOrigin: LatLngLiteral;
  lots: ParkingLot[];
  spotRelays: SpotRelayListing[];
  selectedLotId: string | null;
  liveLockedLotIds: Set<string>;
  onSelectLot: (lotId: string) => void;
  onClaimSpotRelay: (relayId: string) => void;
}

/**
 * Keyless real-map fallback rendered with Leaflet + OpenStreetMap tiles.
 * Used whenever Google Maps is unavailable (no API key / auth error) so the
 * map stays fully interactive with live lot, relay and route data.
 */
const LeafletFallbackMap: React.FC<LeafletFallbackMapProps> = ({
  destination,
  driverOrigin,
  lots,
  spotRelays,
  selectedLotId,
  liveLockedLotIds,
  onSelectLot,
  onClaimSpotRelay,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [destination.location.lat, destination.location.lng],
      zoom: 15,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds = L.latLngBounds([]);

    const addPin = (
      point: LatLngLiteral,
      html: string,
      opts: { onClick?: () => void; title?: string } = {},
    ) => {
      const marker = L.marker([point.lat, point.lng], {
        icon: L.divIcon({ html, className: 'pp-pin-host', iconSize: [0, 0] }),
        title: opts.title,
        keyboard: false,
      });
      if (opts.onClick) marker.on('click', opts.onClick);
      marker.addTo(layer);
      bounds.extend([point.lat, point.lng]);
    };

    const addLeg = (from: LatLngLiteral, to: LatLngLiteral, color: string) => {
      L.polyline(
        [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
        { color, weight: 4, dashArray: '8 10', opacity: 0.9 },
      ).addTo(layer);
    };

    addLeg(driverOrigin, destination.location, '#F97316');
    bounds.extend([driverOrigin.lat, driverOrigin.lng]);
    bounds.extend([destination.location.lat, destination.location.lng]);

    const selectedLot = lots.find((l) => l.id === selectedLotId) ?? null;
    if (selectedLot) {
      addLeg(destination.location, selectedLot.entryGateLocation, '#0D0D0D');
      bounds.extend([selectedLot.entryGateLocation.lat, selectedLot.entryGateLocation.lng]);
    }

    addPin(
      driverOrigin,
      '<div class="pp-pin px-2.5 py-1 rounded-md bg-[#0D0D0D] text-white text-[11px] font-semibold border border-white/40 shadow-md">You</div>',
      { title: 'Driver approach origin' },
    );

    addPin(
      destination.location,
      `<div class="pp-pin px-2.5 py-1 rounded-md bg-[#0D0D0D] text-white text-[11px] font-bold border-2 border-[#F97316] shadow-lg">${escapeHtml(destination.name)}</div>`,
      { title: `Destination: ${destination.name}` },
    );

    spotRelays
      .filter((relay) => relay.status !== 'completed')
      .forEach((relay) => {
        const minsLeft = Math.max(1, Math.ceil((relay.leavingAt - Date.now()) / 60000));
        addPin(
          relay.location,
          `<div class="pp-pin px-2.5 py-1.5 rounded-lg bg-[#0D0D0D] text-white border-2 border-[#F97316] text-[11px] font-bold shadow-lg">Relay ${minsLeft}m · ${relay.status === 'claimed' ? 'Claimed' : 'Claim'}</div>`,
          { onClick: () => onClaimSpotRelay(relay.id), title: `Spot Relay: ${relay.lotName}` },
        );
      });

    lots.forEach((lot) => {
      const stats = getOccupancyStats(lot);
      const forecast = lot.arrivalForecast ?? computeFallbackArrivalForecast(lot);
      const isSelected = lot.id === selectedLotId;
      const isLiveAmberLocked = liveLockedLotIds.has(lot.id);
      const isFull = stats.available + stats.leavingSoon === 0;
      const tone = isLiveAmberLocked
        ? 'bg-[#F59E0B] text-[#0D0D0D] border-white'
        : isSelected
          ? 'bg-[#F97316] text-white border-white'
          : isFull
            ? 'bg-neutral-700 text-neutral-300 border-neutral-500'
            : 'bg-white text-[#0D0D0D] border-neutral-300';

      addPin(
        lot.location,
        `<div class="pp-pin px-2.5 py-1.5 rounded-lg border text-xs font-bold shadow-md ${tone}">${escapeHtml(lot.name)} · ${formatInr(lot.dynamicHourlyRate)}</div>`,
        { onClick: () => onSelectLot(lot.id), title: `Open ${lot.name} · ${forecast.score}% Arrival Confidence` },
      );
    });

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 });
    }
  }, [
    destination.location.lat,
    destination.location.lng,
    destination.name,
    driverOrigin.lat,
    driverOrigin.lng,
    selectedLotId,
    lots,
    spotRelays,
    liveLockedLotIds,
    onSelectLot,
    onClaimSpotRelay,
  ]);

  return <div ref={containerRef} className="w-full h-full min-h-[480px]" />;
};

interface ParkingMapViewProps {
  destination: { name: string; address: string; location: LatLngLiteral };
  driverOrigin: LatLngLiteral;
  lots: ParkingLot[];
  spotRelays: SpotRelayListing[];
  selectedLotId: string | null;
  liveLockedLotIds: Set<string>;
  searchRadiusMeters: number;
  searchTrigger: number;
  mapsEnabled: boolean;
  mapsLoading: boolean;
  mapsAuthError: boolean;
  onSelectLot: (lotId: string) => void;
  onClaimSpotRelay: (relayId: string) => void;
  onDiscoveredPlaces: (places: DiscoveredGooglePlace[]) => void;
  onSearchingChange: (loading: boolean) => void;
  onSearchError: (msg: string | null) => void;
  onRouteMetrics: (metrics: RouteMetrics) => void;
}

export const ParkingMapView: React.FC<ParkingMapViewProps> = ({
  destination,
  driverOrigin,
  lots,
  spotRelays,
  selectedLotId,
  liveLockedLotIds,
  searchRadiusMeters,
  searchTrigger,
  mapsEnabled,
  mapsLoading,
  mapsAuthError,
  onSelectLot,
  onClaimSpotRelay,
  onDiscoveredPlaces,
  onSearchingChange,
  onSearchError,
  onRouteMetrics,
}) => {
  const selectedLot = lots.find((l) => l.id === selectedLotId) ?? null;

  if (mapsLoading) {
    return (
      <div className="relative w-full h-full min-h-[560px] rounded-2xl overflow-hidden border border-black/10 bg-white shadow-md shadow-black/10 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-8 h-8 rounded-full border-2 border-[#F97316] border-t-transparent animate-spin mb-3" />
        <p className="text-sm font-bold text-[#0D0D0D]">Connecting to Google Maps India...</p>
        <p className="text-xs text-neutral-500 mt-1">Loading live spatial discovery & dual-coordinate routing</p>
      </div>
    );
  }

  if (!mapsEnabled || mapsAuthError) {
    return (
      <div className="relative w-full h-full min-h-[560px] rounded-2xl overflow-hidden border border-black/10 bg-white shadow-md shadow-black/10 flex flex-col">
        <div className="px-4 py-3 bg-[#0D0D0D] border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-bold text-[#F97316]">ParkPluse Live Map</span>
            <span className="text-neutral-400 ml-2">
              {destination.name} · {lots.length} live bays & {spotRelays.filter((r) => r.status !== 'completed').length} relays
            </span>
          </div>
          <span className="text-[11px] text-emerald-300">
            Live OpenStreetMap · interactive · no API key required
          </span>
        </div>

        <div className="relative flex-1 overflow-hidden">
          <LeafletFallbackMap
            destination={destination}
            driverOrigin={driverOrigin}
            lots={lots}
            spotRelays={spotRelays}
            selectedLotId={selectedLotId}
            liveLockedLotIds={liveLockedLotIds}
            onSelectLot={onSelectLot}
            onClaimSpotRelay={onClaimSpotRelay}
          />
        </div>

        <div className="px-4 py-2.5 bg-[#0D0D0D] border-t border-neutral-800 text-xs text-neutral-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            {selectedLot
              ? `Selected: ${selectedLot.name} · Entry: ${selectedLot.entryGateLabel} · Ped Exit: ${selectedLot.pedestrianExitLabel}`
              : 'Tap any pin to inspect Arrival Confidence, EV plugs, and Lock Spot'}
          </span>
          <span className="font-mono text-[#F97316]">Dual-Coordinate ETA Active</span>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full min-h-[560px] rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-100">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={destination.location}
        defaultZoom={15}
        gestureHandling="greedy"
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="w-full h-full"
      >
        <ParkingSearchController
          center={destination.location}
          radiusMeters={searchRadiusMeters}
          searchTrigger={searchTrigger}
          onDiscovered={onDiscoveredPlaces}
          onLoadingChange={onSearchingChange}
          onError={onSearchError}
        />

        <DualRouteController
          driverOrigin={driverOrigin}
          selectedLot={selectedLot}
          destination={destination.location}
          onRouteMetrics={onRouteMetrics}
        />

        {/* Driver approach origin marker */}
        <AdvancedMarker position={driverOrigin} title="Driver approach origin" zIndex={10}>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0D0D0D] text-white text-[11px] font-semibold shadow-md border border-white/30 whitespace-nowrap">
            <span>You</span>
          </div>
        </AdvancedMarker>

        {/* Destination exact gate marker */}
        <AdvancedMarker position={destination.location} title={`Destination: ${destination.name}`} zIndex={20}>
          <div className="flex flex-col items-center">
            <div className="px-2.5 py-1 rounded-md bg-[#0D0D0D] text-white text-[11px] font-bold shadow-md border-2 border-[#F97316] whitespace-nowrap max-w-[180px] truncate">
              {destination.name}
            </div>
            <div className="w-2.5 h-2.5 bg-[#F97316] rotate-45 -mt-1.5" />
          </div>
        </AdvancedMarker>

        {/* Dual-Coordinate Entry & Pedestrian Exit markers for the selected lot */}
        {selectedLot && (
          <>
            <AdvancedMarker position={selectedLot.entryGateLocation} title="Vehicle Entry Gate" zIndex={45}>
              <div className="px-2 py-0.5 rounded bg-[#F97316] text-white text-[10px] font-bold shadow border border-white whitespace-nowrap">
                Vehicle Entry
              </div>
            </AdvancedMarker>
            <AdvancedMarker position={selectedLot.pedestrianExitLocation} title="Pedestrian Exit Gate" zIndex={45}>
              <div className="px-2 py-0.5 rounded bg-[#0D0D0D] text-white text-[10px] font-bold shadow border border-white whitespace-nowrap">
                Ped Exit
              </div>
            </AdvancedMarker>
          </>
        )}

        {/* Feature 1: Live Driver-to-Driver Spot Relay countdown pins */}
        {spotRelays
          .filter((r) => r.status !== 'completed')
          .map((relay) => {
            const minsLeft = Math.max(1, Math.ceil((relay.leavingAt - Date.now()) / 60000));
            return (
              <AdvancedMarker
                key={relay.id}
                position={relay.location}
                title={`Spot Relay: ${relay.lotName} (${relay.bayCode})`}
                zIndex={48}
                onClick={() => onClaimSpotRelay(relay.id)}
              >
                <button
                  type="button"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D0D0D] text-white border-2 border-[#F97316] text-[11px] font-bold shadow-lg cursor-pointer whitespace-nowrap"
                >
                  <Clock className="w-3 h-3 text-[#F97316]" />
                  <span>
                    Relay {minsLeft}m · {relay.status === 'claimed' ? 'Claimed' : 'Claim'}
                  </span>
                </button>
              </AdvancedMarker>
            );
          })}

        {/* Discovered & micro-shopfront parking lot pins */}
        {lots.map((lot) => {
          const stats = getOccupancyStats(lot);
          const forecast = lot.arrivalForecast ?? computeFallbackArrivalForecast(lot);
          const isSelected = lot.id === selectedLotId;
          const isLiveAmberLocked = liveLockedLotIds.has(lot.id);
          const openTotal = stats.available + stats.leavingSoon;
          const isFull = openTotal === 0;

          return (
            <AdvancedMarker
              key={lot.id}
              position={lot.location}
              title={`${lot.name} — ${formatInr(lot.dynamicHourlyRate)}/hr · ${forecast.score}% Arrival Confidence`}
              zIndex={isSelected ? 50 : isLiveAmberLocked ? 42 : 30}
              onClick={() => onSelectLot(lot.id)}
            >
              <button
                type="button"
                className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold shadow-sm transition-transform cursor-pointer whitespace-nowrap tabular-nums ${
                  isLiveAmberLocked
                    ? 'bg-[#F59E0B] text-[#0D0D0D] border-[#0D0D0D] shadow-md scale-105'
                    : isSelected
                      ? 'bg-[#F97316] text-white border-[#0D0D0D] scale-105 shadow-md'
                      : isFull
                        ? 'bg-neutral-200 text-neutral-600 border-neutral-300'
                        : 'bg-white text-[#0D0D0D] border-neutral-300 hover:border-[#F97316]'
                }`}
              >
                {isLiveAmberLocked && <Lock className="w-3 h-3 text-[#0D0D0D] shrink-0" />}
                <span className="font-mono">{formatInr(lot.dynamicHourlyRate)}</span>
                <span
                  className={`text-[11px] font-semibold ${
                    isLiveAmberLocked
                      ? 'text-[#0D0D0D]'
                      : isSelected
                        ? 'text-orange-50'
                        : isFull
                          ? 'text-neutral-500'
                          : forecast.score >= 75
                            ? 'text-emerald-700'
                            : 'text-[#EA580C]'
                  }`}
                >
                  {isLiveAmberLocked ? 'Locked' : isFull ? 'Full' : `${forecast.score}%`}
                </span>
              </button>
            </AdvancedMarker>
          );
        })}
      </GoogleMap>

      {/* Crisp Orange, White & Black Legend Overlay */}
      <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur-xs border border-neutral-200 rounded-xl px-3.5 py-2 text-xs text-[#0D0D0D] flex flex-wrap items-center gap-x-4 gap-y-1 shadow-sm">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-1 rounded-full bg-[#F97316] inline-block" />
          Drive to Entry Gate
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-0 border-t-2 border-dashed border-[#0D0D0D] inline-block" />
          Walk from Ped Exit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B] border border-[#0D0D0D] inline-block" />
          Live Lock
        </span>
      </div>
    </div>
  );
};
