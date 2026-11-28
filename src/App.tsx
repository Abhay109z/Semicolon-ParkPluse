import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  ArrowRightLeft,
  BellRing,
  Bot,
  Car,
  CheckCircle2,
  Clock,
  Flame,
  Footprints,
  Gift,
  Lock,
  Menu,
  Navigation,
  Radio,
  RefreshCw,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import type {
  ArrivalForecast,
  AuthSession,
  BayStatus,
  BlockedCarAlert,
  Booking,
  ConvoyEvent,
  ConvoyPass,
  DeadHourWorkerStatus,
  DriverWallet,
  EvPlugType,
  GeminiChatMessage,
  GeminiParkingPrediction,
  GeminiToolExecution,
  GeminiUiAction,
  LatLngLiteral,
  ParkingBay,
  ParkingLot,
  PricingPolicy,
  RealtimeToastEvent,
  RevenueEntry,
  RouteMetrics,
  SpotRelayListing,
  VehicleFootprint,
  VisionAnalysisResult,
} from './types/parking';
import {
  applyPricingPolicyToLot,
  computeFallbackArrivalForecast,
  DEFAULT_PRICING_POLICY,
  enrichGooglePlaceToParkingLot,
  estimateDoorstepMins,
  formatAccessLabel,
  formatArrivalClock,
  formatCategoryLabel,
  formatInr,
  getOccupancyStats,
  haversineDistanceMeters,
} from './utils/parkingEnrichment';
import { useParkingSocket } from './hooks/useParkingSocket';
import { DestinationSearchBar, type SelectedDestination } from './components/DestinationSearchBar';
import { ParkingMapView, type DiscoveredGooglePlace } from './components/ParkingMapView';
import { BookingModal } from './components/BookingModal';
import { GatePassView } from './components/GatePassView';
import { CivicAndB2BView } from './components/CivicAndB2BView';
import { OwnerConsoleView } from './components/OwnerConsoleView';
import { ListBayModal } from './components/ListBayModal';
import { AuthPortalModal } from './components/AuthPortalModal';
import { GeminiAiHubView, type GeminiSubTab } from './components/GeminiAiHubView';

type ActiveTab = 'find' | 'pass' | 'ai' | 'civic' | 'owner';
type FilterMode = 'all' | 'ev' | 'nooks' | 'dead_hour' | 'leaving_soon';

declare global {
  interface Window {
    __PARKPLUSE_CONFIG__?: {
      mapsApiKey?: string;
    };
  }
}

function sanitizeMapsApiKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 20 || /^(MY_|YOUR_|REPLACE_|PLACEHOLDER)/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function readInitialMapsApiKey(): string {
  const fromWindow =
    typeof window !== 'undefined'
      ? sanitizeMapsApiKey(window.__PARKPLUSE_CONFIG__?.mapsApiKey)
      : '';
  if (fromWindow) return fromWindow;
  return sanitizeMapsApiKey(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
}

// Indian metro & Tier-2/3 city presets (all parking names/addresses come strictly from Google Places API)
const INDIA_CITY_CENTERS: Array<{ id: string; label: string; location: LatLngLiteral }> = [
  { id: 'bhilai', label: 'Bhilai / Durg', location: { lat: 21.1938, lng: 81.3509 } },
  { id: 'bengaluru', label: 'Bengaluru', location: { lat: 12.9756, lng: 77.6066 } },
  { id: 'delhi', label: 'New Delhi', location: { lat: 28.6315, lng: 77.2167 } },
  { id: 'mumbai', label: 'Mumbai', location: { lat: 19.0653, lng: 72.8687 } },
  { id: 'hyderabad', label: 'Hyderabad', location: { lat: 17.4401, lng: 78.3489 } },
  { id: 'pune', label: 'Pune', location: { lat: 18.5204, lng: 73.8567 } },
];

const DEFAULT_DESTINATION: SelectedDestination = {
  name: 'Bhilai / Durg',
  address: 'Search any Indian mall, hospital, station, market, or campus',
  location: INDIA_CITY_CENTERS[0].location,
};

const DEFAULT_WALLET: DriverWallet = {
  driverId: 'default-driver',
  walletCredits: 65,
  karmaPoints: 40,
  onTimeStreak: 3,
  totalCashbackEarned: 65,
  penaltyPoolBalance: 480,
};

const DEFAULT_WORKER_STATUS: DeadHourWorkerStatus = {
  enabled: true,
  thresholdPct: 30,
  flashDiscountPct: 40,
  intervalMinutes: 15,
  lastRunAt: Date.now(),
  nextRunAt: Date.now() + 15 * 60 * 1000,
  activeFlashCount: 0,
};

function formatDistance(meters: number | null): string {
  if (meters === null) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(millis: number | null): string {
  if (millis === null) return '—';
  const mins = Math.max(1, Math.round(millis / 60000));
  return `${mins} min`;
}

function formatRelayCountdown(leavingAt: number, now: number): string {
  const secs = Math.max(0, Math.floor((leavingAt - now) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('find');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Guest Login & Client Registration Portal session (strictly in React memory, never localStorage)
  const [mapsApiKey, setMapsApiKey] = useState<string>(() => readInitialMapsApiKey());
  const [mapsConfigLoading, setMapsConfigLoading] = useState<boolean>(() => !readInitialMapsApiKey());
  const [mapsAuthError, setMapsAuthError] = useState(false);

  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [startingGuest, setStartingGuest] = useState(false);

  // Live clock for Spot Relay countdowns
  const [clockNow, setClockNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Geospatial & discovery state (India)
  const [destination, setDestination] = useState<SelectedDestination>(DEFAULT_DESTINATION);
  const [driverOrigin, setDriverOrigin] = useState<LatLngLiteral>({
    lat: DEFAULT_DESTINATION.location.lat - 0.007,
    lng: DEFAULT_DESTINATION.location.lng - 0.008,
  });
  const [searchRadiusMeters, setSearchRadiusMeters] = useState<number>(2000);
  const [searchTrigger, setSearchTrigger] = useState<number>(0);
  const [locatingUser, setLocatingUser] = useState(false);
  const [searchingLots, setSearchingLots] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Inventory, Arrival Confidence forecasts, EV plug & footprint filters
  const [pricingPolicy, setPricingPolicy] = useState<PricingPolicy>(DEFAULT_PRICING_POLICY);
  const [discoveredLots, setDiscoveredLots] = useState<ParkingLot[]>([]);
  const [customP2PLots, setCustomP2PLots] = useState<ParkingLot[]>([]);
  const [arrivalForecasts, setArrivalForecasts] = useState<Record<string, ArrivalForecast>>({});
  const [liveLockedLotIds, setLiveLockedLotIds] = useState<Set<string>>(() => new Set());
  const [selectedLotId, setSelectedLotId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [plugFilter, setPlugFilter] = useState<'all' | EvPlugType>('all');
  const [footprintFilter, setFootprintFilter] = useState<'all' | VehicleFootprint>('all');

  // 6 Zero-Hardware Startup Feature States
  const [spotRelays, setSpotRelays] = useState<SpotRelayListing[]>([]);
  const [blockedAlerts, setBlockedAlerts] = useState<BlockedCarAlert[]>([]);
  const [convoyEvents, setConvoyEvents] = useState<ConvoyEvent[]>([]);
  const [convoyPasses, setConvoyPasses] = useState<ConvoyPass[]>([]);
  const [relayBusyId, setRelayBusyId] = useState<string | null>(null);

  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics>({
    driveDistanceMeters: null,
    driveDurationMillis: null,
    walkDistanceMeters: null,
    walkDurationMillis: null,
    totalDoorstepMins: null,
    loading: false,
    error: null,
  });

  // Booking, Wallet, Dead-Hour Worker & Real-Time Socket.io Toasts
  const [bookingModalLot, setBookingModalLot] = useState<{
    lot: ParkingLot;
    bayId?: string | null;
  } | null>(null);
  const [listBayModalOpen, setListBayModalOpen] = useState(false);
  const [activeBooking, setActiveBooking] = useState<Booking | null>(null);
  const [bookingHistory, setBookingHistory] = useState<Booking[]>([]);
  const [wallet, setWallet] = useState<DriverWallet>(DEFAULT_WALLET);
  const [deadHourWorker, setDeadHourWorker] = useState<DeadHourWorkerStatus>(DEFAULT_WORKER_STATUS);
  const [revenueEntries, setRevenueEntries] = useState<RevenueEntry[]>([]);
  const [toasts, setToasts] = useState<RealtimeToastEvent[]>([]);

  // Gemini AI Suite State (Copilot Agent, AI Parking Prediction, Owner Yield Assistant)
  const [geminiSubTab, setGeminiSubTab] = useState<GeminiSubTab>('copilot');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [ownerAiLoading, setOwnerAiLoading] = useState(false);
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState<string | null>(null);
  const [aiPrediction, setAiPrediction] = useState<GeminiParkingPrediction | null>(() => ({
    destinationName: 'Bhilai / Durg',
    generatedAt: Date.now(),
    surgeRisk: 'Moderate',
    bestArrivalWindow: 'Next 15–20 mins (before peak market surge)',
    recommendedLotId: 'micro-market-apron',
    recommendedLotName: 'Nehru Nagar Shopfront Apron (Flash Deal)',
    recommendedAction: 'Lock Flash Dead-Hour bay at ₹15/hr now or reserve CCS2 EV-01 at Sector-6 Plaza.',
    summary:
      'Sample Forecast Preview — Occupancy is rising toward evening retail peak (+30m to +45m). Nehru Nagar Apron currently has 75% open capacity with Flash Dead-Hour -40% active. Click "Run AI Parking Prediction" for a live Gemini forecast.',
    estimatedSavingsInr: 45,
    timeline: [
      { offsetLabel: 'Now', predictedOccupancyPct: 44, predictedRateInr: 30, confidencePct: 92 },
      { offsetLabel: '+15m', predictedOccupancyPct: 56, predictedRateInr: 35, confidencePct: 89 },
      { offsetLabel: '+30m', predictedOccupancyPct: 72, predictedRateInr: 45, confidencePct: 86 },
      { offsetLabel: '+45m', predictedOccupancyPct: 84, predictedRateInr: 55, confidencePct: 82 },
      { offsetLabel: '+60m', predictedOccupancyPct: 78, predictedRateInr: 50, confidencePct: 79 },
    ],
    keySignals: [
      '3 live P2P Spot Relays broadcasting within 500m (+₹30 handover credits active)',
      'Nehru Nagar Shopfront Apron below 30% occupancy — Flash Dead-Hour -40% triggered',
      'Sector-6 EV Plaza has 1 CCS2 DC Fast (60kW) + 1 Type 2 AC (11kW) open right now',
    ],
    model: 'sample-preview',
  }));
  const [demoVisionAnalysis, setDemoVisionAnalysis] = useState<VisionAnalysisResult | null>(() => ({
    feedId: 'cam_garage',
    feedLabel: 'Level 2 Covered Deck — Camera North-01 (Sample Preview)',
    totalBays: 6,
    freeCount: 3,
    occupiedCount: 3,
    inferenceMs: 640,
    summary:
      'Sample Vision Preview — Detected 3 open bays (A2, B1, B3) and 3 occupied vehicles from overhead CCTV feed. Click "Run Vision Detection" to execute live Gemini Vision analysis.',
    analyzedAt: Date.now(),
    bays: [
      { bayCode: 'A1', status: 'occupied', vehicleType: 'Compact SUV', plateHint: 'CG-07-EV-4102', confidence: 0.96, bbox: [130, 80, 470, 330] },
      { bayCode: 'A2', status: 'free', vehicleType: 'None', plateHint: 'Empty Bay', confidence: 0.98, bbox: [130, 370, 470, 620] },
      { bayCode: 'A3', status: 'occupied', vehicleType: 'Hatchback', plateHint: 'MH-12-AB-8839', confidence: 0.94, bbox: [130, 660, 470, 910] },
      { bayCode: 'B1', status: 'free', vehicleType: 'None', plateHint: 'Empty Bay', confidence: 0.97, bbox: [540, 80, 880, 330] },
      { bayCode: 'B2', status: 'occupied', vehicleType: 'Electric Sedan', plateHint: 'KA-01-MJ-2045', confidence: 0.95, bbox: [540, 370, 880, 620] },
      { bayCode: 'B3', status: 'free', vehicleType: 'None', plateHint: 'Empty Bay', confidence: 0.96, bbox: [540, 660, 880, 910] },
    ],
  }));
  const [driverAiMessages, setDriverAiMessages] = useState<GeminiChatMessage[]>([
    {
      id: 'welcome-driver-ai',
      role: 'model',
      text: 'Hi! I am ParkPluse Gemini Parking Copilot. Tell me what you need—I can rank nearby lots by Dual-Coordinate Doorstep Time, atomically lock an EV or Leftover-Nook bay, broadcast a 5-min Spot Relay, trigger a privacy-first Blocked Car siren, or reserve a Convoy pass.',
      timestamp: Date.now() - 120000,
    },
    {
      id: 'sample-driver-u1',
      role: 'user',
      text: 'Find the fastest EV charging spot near Bhilai and lock bay EV-03 for 2 hours.',
      timestamp: Date.now() - 95000,
    },
    {
      id: 'sample-driver-m1',
      role: 'model',
      text: 'Sample Execution Preview — Ranked nearby EV hubs by Dual-Coordinate Doorstep Time and locked Bay EV-03 (60kW CCS2 DC Fast) at Sector-6 Fast-Charge EV Plaza. Live Gate Pass PKP-LIVE-8841 (OTP 482916) is active in your Gate Pass tab. Send any prompt below to run a live Gemini tool call!',
      toolExecutions: [
        {
          toolName: 'search_and_rank_parking',
          args: { needEv: true, plugType: 'CCS2 DC Fast' },
          result: { topMatch: 'Sector-6 Fast-Charge EV Plaza', doorstepMins: 7, rateInr: 90, openEvBays: 2 },
          status: 'ok',
        },
        {
          toolName: 'lock_parking_bay',
          args: { lotId: 'micro-ev-plaza', bayCode: 'EV-03', bookedHours: 2, vehiclePlate: 'CG-07-EV-4102' },
          result: { bookingId: 'PKP-LIVE-8841', otpCode: '482916', status: 'occupied', totalDueInr: 180 },
          status: 'ok',
        },
      ],
      timestamp: Date.now() - 90000,
    },
  ]);
  const [ownerAiMessages, setOwnerAiMessages] = useState<GeminiChatMessage[]>([
    {
      id: 'welcome-owner-ai',
      role: 'model',
      text: 'Welcome to Gemini Owner Assistant. Ask me to audit your ₹ revenue, tune Dead-Hour Flash Discounts or EV add-on rates, trigger a Socket.io yield sweep, pause/resume your micro-shopfront, or verify an incoming driver OTP.',
      timestamp: Date.now() - 120000,
    },
    {
      id: 'sample-owner-u1',
      role: 'user',
      text: 'Audit my portfolio revenue and run a Dead-Hour Flash Yield Sweep now.',
      timestamp: Date.now() - 80000,
    },
    {
      id: 'sample-owner-m1',
      role: 'model',
      text: 'Sample Execution Preview — Audited 3 active micro-shopfronts (₹535 tracked session revenue across 4 bookings, ₹480 Punctuality Cashback pool) and triggered a Dead-Hour Flash Discount (-40%) for Nehru Nagar Shopfront Apron (25% occupancy). Send any command below to run live host tool calls!',
      toolExecutions: [
        {
          toolName: 'get_owner_portfolio_summary',
          args: {},
          result: { activeLots: 3, totalSessions: 4, totalRevenueInr: 535, penaltyPoolInr: 480 },
          status: 'ok',
        },
        {
          toolName: 'run_dead_hour_yield_sweep',
          args: { thresholdPct: 30, flashDiscountPct: 40 },
          result: { flashTriggeredLots: ['Nehru Nagar Shopfront Apron (Flash Deal)'], discountPct: 40 },
          status: 'ok',
        },
      ],
      timestamp: Date.now() - 75000,
    },
  ]);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authSession?.token) {
      headers.Authorization = `Bearer ${authSession.token}`;
    }
    return headers;
  }, [authSession?.token]);

  const pushToast = useCallback((toast: Omit<RealtimeToastEvent, 'id' | 'timestamp'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const entry: RealtimeToastEvent = { ...toast, id, timestamp: Date.now() };
    setToasts((prev) => [entry, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  }, []);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    const handleAuthErr = () => setMapsAuthError(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    window.addEventListener('gmp-auth-error', handleAuthErr);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuota);
      window.removeEventListener('gmp-auth-error', handleAuthErr);
    };
  }, []);

  // Load runtime public Google Maps API key from Express if not baked into static build
  useEffect(() => {
    if (mapsApiKey) {
      setMapsConfigLoading(false);
      return;
    }
    let cancelled = false;
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { mapsApiKey?: string } | null) => {
        if (cancelled) return;
        const resolved = sanitizeMapsApiKey(data?.mapsApiKey);
        if (resolved) {
          setMapsApiKey(resolved);
        }
      })
      .catch(() => {
        // Fallback spatial view stays interactive if /api/config is unreachable
      })
      .finally(() => {
        if (!cancelled) setMapsConfigLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mapsApiKey]);

  const updateLotBayStatus = useCallback(
    (
      lotId: string,
      bayId: string,
      nextStatus: BayStatus,
      plate?: string,
      leavingInMins?: number
    ) => {
      const updater = (list: ParkingLot[]) =>
        list.map((lot) => {
          if (lot.id !== lotId) return lot;
          return {
            ...lot,
            bays: lot.bays.map((b) => {
              if (b.id !== bayId) return b;
              return {
                ...b,
                status: nextStatus,
                vehiclePlate:
                  nextStatus === 'available' || nextStatus === 'maintenance'
                    ? undefined
                    : plate ?? b.vehiclePlate ?? 'CG-07-EV-4102',
                leavingInMins: nextStatus === 'leaving_soon' ? leavingInMins ?? 5 : undefined,
              };
            }),
          };
        });

      setDiscoveredLots(updater);
      setCustomP2PLots(updater);
    },
    []
  );

  // Real-Time Socket.io Client Subscription
  useParkingSocket({
    onSyncInit: ({
      activeLocks,
      wallet: nextWallet,
      activeRelays,
      blockedAlerts: nextAlerts,
      deadHourWorker: nextWorker,
    }) => {
      if (nextWallet) setWallet(nextWallet);
      if (nextWorker) setDeadHourWorker(nextWorker);
      if (Array.isArray(activeLocks)) {
        setLiveLockedLotIds(new Set(activeLocks.map((l) => l.lotId)));
      }
      if (Array.isArray(activeRelays)) setSpotRelays(activeRelays);
      if (Array.isArray(nextAlerts)) setBlockedAlerts(nextAlerts);
    },
    onSlotLocked: (payload) => {
      updateLotBayStatus(payload.lotId, payload.bayId, 'held', payload.vehiclePlate);
      setLiveLockedLotIds((prev) => {
        const next = new Set(prev);
        next.add(payload.lotId);
        return next;
      });
      pushToast({
        kind: 'slot_locked',
        title: `Atomic Lock · Bay ${payload.bayCode}`,
        message: `${payload.lotName} pin locked for 10m + ${payload.trafficBufferMins}m traffic buffer.`,
      });
    },
    onSlotReleased: (payload) => {
      updateLotBayStatus(payload.lotId, payload.bayId, 'available');
      setLiveLockedLotIds((prev) => {
        const next = new Set(prev);
        next.delete(payload.lotId);
        return next;
      });
    },
    onSlotLeavingSoon: (payload) => {
      updateLotBayStatus(payload.lotId, payload.bayId, 'leaving_soon', undefined, payload.leavingInMins);
      pushToast({
        kind: 'leaving_soon',
        title: `Leaving in ${payload.leavingInMins} mins`,
        message: `${payload.lotName} (${payload.bayCode}) pinged departure — Arrival Confidence boosted.`,
      });
    },
    onWalletCashback: (payload) => {
      setWallet((prev) => ({
        ...prev,
        walletCredits: payload.walletCredits,
        onTimeStreak: payload.onTimeStreak,
        penaltyPoolBalance: payload.penaltyPoolBalance,
        totalCashbackEarned: prev.totalCashbackEarned + payload.bonusAmount,
      }));
      pushToast({
        kind: 'cashback',
        title: `Punctuality Cashback +${formatInr(payload.bonusAmount)}`,
        message: payload.message,
        amountInr: payload.bonusAmount,
      });
    },
    onYieldFlashDiscount: ({ worker, flashLots }) => {
      setDeadHourWorker(worker);
      if (flashLots.length > 0) {
        pushToast({
          kind: 'flash_discount',
          title: `Flash Dead-Hour (-${worker.flashDiscountPct}% Off)`,
          message: `${flashLots.length} low-occupancy lots below ${worker.thresholdPct}% discounted automatically.`,
        });
      }
    },
    onLotPublished: (lot) => {
      setCustomP2PLots((prev) => (prev.some((l) => l.id === lot.id) ? prev : [lot, ...prev]));
    },
    onRelayUpdated: (relay, eventKind) => {
      setSpotRelays((prev) => {
        if (eventKind === 'completed') {
          return prev.filter((r) => r.id !== relay.id);
        }
        const exists = prev.some((r) => r.id === relay.id);
        return exists ? prev.map((r) => (r.id === relay.id ? relay : r)) : [relay, ...prev];
      });
      if (eventKind === 'new') {
        pushToast({
          kind: 'relay',
          title: `Live P2P Spot Relay · ${relay.bayCode}`,
          message: `${relay.departingAlias} leaving ${relay.lotName} in 5m — claim relay pin now!`,
        });
      } else if (eventKind === 'completed') {
        pushToast({
          kind: 'cashback',
          title: `Spot Relay Handover Verified (+${formatInr(relay.rewardCreditsInr)})`,
          message: `GPS proximity confirmed (${relay.gpsVerifiedMeters ?? 12}m). Wallet credits awarded!`,
        });
      }
    },
    onBlockedCarSiren: (alert) => {
      setBlockedAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)]);
      pushToast({
        kind: 'blocked_car',
        title: `BLOCKED CAR SIREN · ${alert.maskedPlate}`,
        message: `Owner ID ${alert.ownerSessionAlias} alerted at ${alert.locationNote} (Zero phone exposure).`,
      });
    },
    onBlockedCarAck: (alert) => {
      setBlockedAlerts((prev) => prev.map((a) => (a.id === alert.id ? alert : a)));
      pushToast({
        kind: 'blocked_car',
        title: `Owner Moving Car · ${alert.maskedPlate}`,
        message: `${alert.ownerSessionAlias} acknowledged — moving vehicle in ${alert.etaMoveMins ?? 2} mins.`,
      });
    },
    onMicroHostToggle: ({ lotId, isOnline, name }) => {
      setCustomP2PLots((prev) =>
        prev.map((lot) => (lot.id === lotId ? { ...lot, isOnline } : lot))
      );
      pushToast({
        kind: 'relay',
        title: isOnline ? 'Micro-Shopfront Online' : 'Micro-Shopfront Paused',
        message: `${name} is now ${isOnline ? 'live for incoming drivers' : 'offline on driver maps'}.`,
      });
    },
    onBookingRerouted: (payload) => {
      if (payload.newLotId) {
        setSelectedLotId(payload.newLotId);
      }
      pushToast({
        kind: 'reroute',
        title: 'Zero-Friction Overstay Auto-Reroute',
        message: payload.message,
      });
    },
  });

  // Hydrate persisted state from MongoDB / Express backend on startup
  useEffect(() => {
    let cancelled = false;
    fetch('/api/bootstrap')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.pricingPolicy) {
          setPricingPolicy({ ...DEFAULT_PRICING_POLICY, ...data.pricingPolicy });
        }
        if (data.wallet) setWallet(data.wallet as DriverWallet);
        if (data.deadHourWorker) setDeadHourWorker(data.deadHourWorker as DeadHourWorkerStatus);
        if (Array.isArray(data.activeLocks)) {
          setLiveLockedLotIds(new Set(data.activeLocks.map((l: { lotId: string }) => l.lotId)));
        }
        if (Array.isArray(data.customLots) && data.customLots.length > 0) {
          setCustomP2PLots(data.customLots as ParkingLot[]);
        }
        if (Array.isArray(data.spotRelays)) setSpotRelays(data.spotRelays as SpotRelayListing[]);
        if (Array.isArray(data.blockedAlerts)) setBlockedAlerts(data.blockedAlerts as BlockedCarAlert[]);
        if (Array.isArray(data.convoyEvents)) setConvoyEvents(data.convoyEvents as ConvoyEvent[]);
        if (Array.isArray(data.convoyPasses)) setConvoyPasses(data.convoyPasses as ConvoyPass[]);

        if (Array.isArray(data.bookings) && data.bookings.length > 0) {
          const allBookings = data.bookings as Booking[];
          const current = allBookings.find(
            (b) => b.state === 'held' || b.state === 'occupied' || b.state === 'overstay'
          );
          if (current) setActiveBooking(current);
          const past = allBookings.filter(
            (b) => b.state === 'completed' || b.state === 'expired'
          );
          setBookingHistory(past);
          setRevenueEntries(
            allBookings
              .filter((b) => b.state !== 'expired')
              .map((b) => ({
                id: b.id,
                timestamp: b.createdAt,
                lotName: b.lotName,
                bayCode: b.bayCode,
                plate: b.vehiclePlate,
                durationLabel: `${b.bookedHours}h`,
                baseAmount: b.baseTotal,
                overstayAmount: b.overstayFee,
                cashbackBonus: b.onTimeBonusEarned ?? 0,
                totalAmount: b.totalDue,
                status:
                  b.state === 'completed'
                    ? 'settled'
                    : b.state === 'held'
                      ? 'held'
                      : 'active',
              }))
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Merge discovered Google Places lots + custom micro-shopfront lots
  const allLots = useMemo(() => {
    return [...customP2PLots, ...discoveredLots].map((lot) => {
      const priced = applyPricingPolicyToLot(lot, pricingPolicy);
      const serverForecast = arrivalForecasts[priced.id];
      return {
        ...priced,
        arrivalForecast: serverForecast ?? computeFallbackArrivalForecast(priced),
      };
    });
  }, [customP2PLots, discoveredLots, pricingPolicy, arrivalForecasts]);

  // Live Arrival Confidence Score sync
  const driveEtaMinsForSelected = useMemo(() => {
    if (routeMetrics.driveDurationMillis) {
      return Math.max(2, Math.round(routeMetrics.driveDurationMillis / 60000));
    }
    return 8;
  }, [routeMetrics.driveDurationMillis]);

  const trafficBufferMins = useMemo(() => {
    return Math.max(3, Math.min(8, Math.round(driveEtaMinsForSelected * 0.45)));
  }, [driveEtaMinsForSelected]);

  useEffect(() => {
    const rawLots = [...customP2PLots, ...discoveredLots];
    if (rawLots.length === 0) return;
    let cancelled = false;

    const payload = rawLots.map((lot) => {
      const stats = getOccupancyStats(lot);
      const straightDist = haversineDistanceMeters(driverOrigin, lot.entryGateLocation || lot.location);
      const etaMins =
        lot.id === selectedLotId && routeMetrics.driveDurationMillis
          ? Math.max(2, Math.round(routeMetrics.driveDurationMillis / 60000))
          : Math.max(3, Math.round(straightDist / 380));
      return {
        lotId: lot.id,
        category: lot.category,
        totalBays: stats.total,
        currentOpen: stats.available,
        leavingSoonCount: stats.leavingSoon,
        driveEtaMins: etaMins,
      };
    });

    fetch('/api/forecast/arrival', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lots: payload }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.forecasts) {
          setArrivalForecasts(data.forecasts as Record<string, ArrivalForecast>);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    customP2PLots,
    discoveredLots,
    driverOrigin,
    selectedLotId,
    routeMetrics.driveDurationMillis,
    activeBooking?.state,
    activeBooking?.leavingSoonSignaled,
  ]);

  // Feature 2: Filter out offline micro-hosts & sort strictly by Dual-Coordinate Total Doorstep Time
  const filteredLots = useMemo(() => {
    const onlineOnly = allLots.filter((lot) => lot.isOnline !== false);
    const sorted = [...onlineOnly].sort(
      (a, b) =>
        estimateDoorstepMins(driverOrigin, a, destination.location).totalMins -
        estimateDoorstepMins(driverOrigin, b, destination.location).totalMins
    );

    return sorted.filter((lot) => {
      const stats = getOccupancyStats(lot);

      if (filterMode === 'ev' && stats.evAvailable === 0) return false;
      if (filterMode === 'nooks' && stats.nookAvailable === 0) return false;
      if (filterMode === 'dead_hour' && !lot.isFlashDeadHour) return false;
      if (filterMode === 'leaving_soon' && stats.leavingSoon === 0) return false;

      if (plugFilter !== 'all') {
        const hasMatchingPlug = lot.bays.some(
          (b) =>
            b.isEv &&
            b.chargerPlug === plugFilter &&
            (b.status === 'available' || b.status === 'leaving_soon')
        );
        if (!hasMatchingPlug) return false;
      }

      if (footprintFilter !== 'all') {
        const hasMatchingFootprint = lot.bays.some(
          (b) =>
            b.footprint === footprintFilter &&
            (b.status === 'available' || b.status === 'leaving_soon')
        );
        if (!hasMatchingFootprint) return false;
      }

      return true;
    });
  }, [allLots, driverOrigin, destination.location, filterMode, plugFilter, footprintFilter]);

  const selectedLot = useMemo(
    () => filteredLots.find((l) => l.id === selectedLotId) || filteredLots[0] || null,
    [filteredLots, selectedLotId]
  );

  useEffect(() => {
    if (
      filteredLots.length > 0 &&
      (!selectedLotId || !filteredLots.some((l) => l.id === selectedLotId))
    ) {
      setSelectedLotId(filteredLots[0].id);
    }
  }, [filteredLots, selectedLotId]);

  const handleQuickGuestLogin = useCallback(async () => {
    setStartingGuest(true);
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Guest Driver', vehiclePlate: 'CG-07-EV-4102' }),
      });
      if (res.ok) {
        const session = (await res.json()) as AuthSession;
        setAuthSession(session);
        pushToast({
          kind: 'relay',
          title: `Signed in as ${session.user.name}`,
          message: `Privacy Alias ${session.user.sessionAlias} active for Plate ${session.user.vehiclePlate}.`,
        });
      }
    } finally {
      setStartingGuest(false);
    }
  }, [pushToast]);

  const handleLogout = useCallback(async () => {
    if (authSession?.token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authSession.token}` },
      }).catch(() => {});
    }
    setAuthSession(null);
  }, [authSession?.token]);

  const handleDiscoveredPlaces = useCallback(
    (places: DiscoveredGooglePlace[]) => {
      setDiscoveredLots((prev) => {
        const prevById: Record<string, ParkingLot> = {};
        for (const p of prev) prevById[p.id] = p;

        return places.map((place, index) => {
          if (prevById[place.id]) {
            return {
              ...prevById[place.id],
              name: place.displayName,
              address: place.formattedAddress,
              location: place.location,
              rating: place.rating,
            };
          }
          return enrichGooglePlaceToParkingLot(place, index, pricingPolicy);
        });
      });
    },
    [pricingPolicy]
  );

  const handleSelectDestination = useCallback((next: SelectedDestination) => {
    setDestination(next);
    setDriverOrigin({
      lat: next.location.lat - 0.007,
      lng: next.location.lng - 0.008,
    });
    setSelectedLotId(null);
  }, []);

  const handleRequestUserLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setSearchError('Geolocation is not supported in this browser.');
      return;
    }
    setLocatingUser(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: LatLngLiteral = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setDriverOrigin(coords);
        setDestination({
          name: 'Current Location',
          address: `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`,
          location: coords,
        });
        setSelectedLotId(null);
        setLocatingUser(false);
      },
      () => {
        setSearchError(
          'Location permission denied. Search any Indian destination using the search bar or city switcher.'
        );
        setLocatingUser(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const handleUpdatePricingPolicy = useCallback((next: PricingPolicy) => {
    setPricingPolicy(next);
    void fetch('/api/pricing-policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.deadHourWorker) setDeadHourWorker(data.deadHourWorker);
      })
      .catch(() => {});
  }, []);

  const handleRunDeadHourSweep = useCallback(async () => {
    try {
      const lotSnapshots = allLots.map((l) => ({
        id: l.id,
        name: l.name,
        occupancyPct: getOccupancyStats(l).occupancyPct,
      }));
      const res = await fetch('/api/yield/run-dead-hour-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lots: lotSnapshots }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.worker) setDeadHourWorker(data.worker);
      }
    } catch {
      // Non-blocking
    }
  }, [allLots]);

  const upsertRevenueEntry = useCallback((booking: Booking) => {
    const status: RevenueEntry['status'] =
      booking.state === 'completed'
        ? 'settled'
        : booking.state === 'held'
          ? 'held'
          : 'active';

    const entry: RevenueEntry = {
      id: booking.id,
      timestamp: booking.createdAt,
      lotName: booking.lotName,
      bayCode: booking.bayCode,
      plate: booking.vehiclePlate,
      durationLabel: `${booking.bookedHours}h`,
      baseAmount: booking.baseTotal,
      overstayAmount: booking.overstayFee,
      cashbackBonus: booking.onTimeBonusEarned ?? 0,
      totalAmount: booking.totalDue,
      status,
    };

    setRevenueEntries((prev) => {
      const idx = prev.findIndex((item) => item.id === entry.id);
      if (idx === -1) return [entry, ...prev];
      const next = [...prev];
      next[idx] = entry;
      return next;
    });
  }, []);

  // --- Booking & Atomic Lock Handlers ---
  const handleConfirmHold = useCallback(
    async (payload: {
      lot: ParkingLot;
      bay: ParkingBay;
      vehiclePlate: string;
      bookedHours: number;
      hourlyRate: number;
      trafficBufferMins: number;
    }): Promise<string | null> => {
      try {
        const res = await fetch('/api/bookings/hold', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            lotId: payload.lot.id,
            lotName: payload.lot.name,
            lotAddress: payload.lot.address,
            bayId: payload.bay.id,
            bayCode: payload.bay.code,
            vehicleFootprint: payload.bay.footprint,
            vehiclePlate: payload.vehiclePlate,
            hourlyRate: payload.hourlyRate,
            bookedHours: payload.bookedHours,
            trafficBufferMins: payload.trafficBufferMins,
            isEvSession: payload.bay.isEv,
            chargerKw: payload.bay.chargerKw,
            chargerPlug: payload.bay.chargerPlug,
          }),
        });
        const data = await res.json();
        if (!res.ok) return data.error || 'Could not lock this bay.';

        const booking = data.booking as Booking;
        setActiveBooking(booking);
        updateLotBayStatus(payload.lot.id, payload.bay.id, 'held', booking.vehiclePlate);
        setLiveLockedLotIds((prev) => {
          const next = new Set(prev);
          next.add(payload.lot.id);
          return next;
        });
        upsertRevenueEntry(booking);
        setBookingModalLot(null);
        setActiveTab('pass');
        return null;
      } catch {
        return 'Network error while locking bay. Please retry.';
      }
    },
    [authHeaders, updateLotBayStatus, upsertRevenueEntry]
  );

  const handleTestRaceCondition = useCallback(async (booking: Booking): Promise<string> => {
    try {
      const res = await fetch('/api/bookings/hold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lotId: booking.lotId,
          lotName: booking.lotName,
          lotAddress: booking.lotAddress,
          bayId: booking.bayId,
          bayCode: booking.bayCode,
          vehiclePlate: 'MH-12-SNIPER-99',
          hourlyRate: booking.hourlyRate,
          bookedHours: 1,
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        return `Verified HTTP 409 Conflict — ${data.error}`;
      }
      return data.error || 'Competing request handled.';
    } catch {
      return 'Unable to reach lock server.';
    }
  }, []);

  const handleCheckIn = useCallback(
    async (bookingId: string, otpCode?: string): Promise<string | null> => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/checkin`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(otpCode ? { otpCode } : {}),
        });
        const data = await res.json();
        if (!res.ok) return data.error || 'Check-in failed.';
        const booking = data.booking as Booking;
        setActiveBooking(booking);
        updateLotBayStatus(booking.lotId, booking.bayId, 'occupied', booking.vehiclePlate);
        upsertRevenueEntry(booking);
        return null;
      } catch {
        return 'Network error during gate check-in.';
      }
    },
    [authHeaders, updateLotBayStatus, upsertRevenueEntry]
  );

  const handleSignalLeavingSoon = useCallback(
    async (bookingId: string): Promise<string | null> => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/leaving-soon`, {
          method: 'POST',
          headers: authHeaders(),
        });
        const data = await res.json();
        if (!res.ok) return data.error || 'Unable to broadcast departure.';
        const booking = data.booking as Booking;
        setActiveBooking(booking);
        if (data.wallet) setWallet(data.wallet as DriverWallet);
        updateLotBayStatus(booking.lotId, booking.bayId, 'leaving_soon', booking.vehiclePlate, 5);
        return null;
      } catch {
        return 'Network error while broadcasting departure.';
      }
    },
    [authHeaders, updateLotBayStatus]
  );

  // Feature 1: Driver-to-Driver P2P Spot Relay Marketplace
  const handleBroadcastSpotRelay = useCallback(
    async (source?: {
      lotId: string;
      lotName: string;
      bayCode: string;
      location: LatLngLiteral;
      vehicleFootprint?: VehicleFootprint;
    }): Promise<string | null> => {
      try {
        setRelayBusyId('broadcast');
        const fallbackLot = selectedLot || allLots[0];
        const loc = source?.location || fallbackLot?.location || destination.location;
        const res = await fetch('/api/relay/broadcast', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            lotId: source?.lotId || fallbackLot?.id || `curb-${Date.now()}`,
            lotName: source?.lotName || fallbackLot?.name || `${destination.name} Curbside`,
            bayCode: source?.bayCode || 'CURB-01',
            location: {
              lat: loc.lat + (Math.random() - 0.5) * 0.0012,
              lng: loc.lng + (Math.random() - 0.5) * 0.0012,
            },
            vehicleFootprint: source?.vehicleFootprint || 'Compact',
            leavingInMins: 5,
          }),
        });
        const data = await res.json();
        if (!res.ok) return data.error || 'Unable to broadcast Spot Relay.';
        if (data.relay) {
          setSpotRelays((prev) => [
            data.relay as SpotRelayListing,
            ...prev.filter((r) => r.id !== data.relay.id),
          ]);
        }
        return null;
      } catch {
        return 'Network error broadcasting Spot Relay.';
      } finally {
        setRelayBusyId(null);
      }
    },
    [selectedLot, allLots, destination.location, destination.name, authHeaders]
  );

  const handleClaimSpotRelay = useCallback(
    async (relayId: string) => {
      setRelayBusyId(relayId);
      try {
        const res = await fetch(`/api/relay/${encodeURIComponent(relayId)}/claim`, {
          method: 'POST',
          headers: authHeaders(),
        });
        const data = await res.json();
        if (res.ok && data.relay) {
          setSpotRelays((prev) => prev.map((r) => (r.id === relayId ? data.relay : r)));
          pushToast({
            kind: 'relay',
            title: `Spot Relay Claimed · ${data.relay.bayCode}`,
            message: `Head to ${data.relay.lotName}. Tap "Verify GPS Handover" on arrival to credit departing driver +₹30.`,
          });
        }
      } finally {
        setRelayBusyId(null);
      }
    },
    [authHeaders, pushToast]
  );

  const handleCompleteRelayHandover = useCallback(
    async (relay: SpotRelayListing) => {
      setRelayBusyId(relay.id);
      try {
        const res = await fetch(`/api/relay/${encodeURIComponent(relay.id)}/handover`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ incomingLocation: relay.location }),
        });
        const data = await res.json();
        if (res.ok) {
          setSpotRelays((prev) => prev.filter((r) => r.id !== relay.id));
          if (data.wallet) setWallet(data.wallet as DriverWallet);
        }
      } finally {
        setRelayBusyId(null);
      }
    },
    [authHeaders]
  );

  // Feature 5: Zero-Friction Overstay Shield Auto-Rerouting (Car A -> Car B)
  const handleAutoReroute = useCallback(
    async (booking: Booking): Promise<string | null> => {
      try {
        const fallbackLot =
          filteredLots.find(
            (l) => l.id !== booking.lotId && l.bays.some((b) => b.status === 'available')
          ) || filteredLots[0];
        const fallbackBay = fallbackLot?.bays.find((b) => b.status === 'available');

        const res = await fetch(
          `/api/bookings/${encodeURIComponent(booking.id)}/auto-reroute`,
          {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({
              fallbackLotId: fallbackLot?.id || booking.lotId,
              fallbackLotName: fallbackLot?.name || 'Partner Micro-Lot · Gate B',
              fallbackLotAddress: fallbackLot?.address || booking.lotAddress,
              fallbackBayId: fallbackBay?.id || `${booking.lotId}-rr-01`,
              fallbackBayCode: fallbackBay?.code || 'RR-02',
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) return data.error || 'Auto-reroute failed.';
        const updated = data.booking as Booking;
        setActiveBooking(updated);
        if (data.wallet) setWallet(data.wallet as DriverWallet);
        upsertRevenueEntry(updated);
        return null;
      } catch {
        return 'Network error executing auto-reroute.';
      }
    },
    [filteredLots, authHeaders, upsertRevenueEntry]
  );

  const handleSimulateOverstay = useCallback(
    async (bookingId: string): Promise<string | null> => {
      try {
        const res = await fetch(
          `/api/bookings/${encodeURIComponent(bookingId)}/simulate-overstay`,
          {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ extraMinutes: 28 }),
          }
        );
        const data = await res.json();
        if (!res.ok) return data.error || 'Unable to calculate overstay.';
        const booking = data.booking as Booking;
        setActiveBooking(booking);
        if (data.wallet) setWallet(data.wallet as DriverWallet);
        upsertRevenueEntry(booking);
        return null;
      } catch {
        return 'Network error during overstay simulation.';
      }
    },
    [authHeaders, upsertRevenueEntry]
  );

  const handleCompleteExit = useCallback(
    async (
      bookingId: string,
      exitMethod: 'qr_scan' | 'gps_geofence'
    ): Promise<{ error: string | null; cashbackBonus?: number }> => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/complete`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ exitMethod }),
        });
        const data = await res.json();
        if (!res.ok) return { error: data.error || 'Unable to settle exit.' };
        const booking = data.booking as Booking;
        setActiveBooking(booking);
        if (data.wallet) setWallet(data.wallet as DriverWallet);
        setBookingHistory((prev) => [booking, ...prev.filter((b) => b.id !== booking.id)]);
        updateLotBayStatus(booking.lotId, booking.bayId, 'available');
        setLiveLockedLotIds((prev) => {
          const next = new Set(prev);
          next.delete(booking.lotId);
          return next;
        });
        upsertRevenueEntry(booking);
        return { error: null, cashbackBonus: Number(data.cashbackBonus) || 0 };
      } catch {
        return { error: 'Network error completing session.' };
      }
    },
    [authHeaders, updateLotBayStatus, upsertRevenueEntry]
  );

  const handleReleaseHold = useCallback(
    async (bookingId: string): Promise<string | null> => {
      try {
        const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/release`, {
          method: 'POST',
          headers: authHeaders(),
        });
        const data = await res.json();
        if (!res.ok) return data.error || 'Unable to release hold.';
        const booking = data.booking as Booking;
        updateLotBayStatus(booking.lotId, booking.bayId, 'available');
        setLiveLockedLotIds((prev) => {
          const next = new Set(prev);
          next.delete(booking.lotId);
          return next;
        });
        setBookingHistory((prev) => [booking, ...prev.filter((b) => b.id !== booking.id)]);
        setActiveBooking(null);
        return null;
      } catch {
        return 'Network error releasing bay hold.';
      }
    },
    [authHeaders, updateLotBayStatus]
  );

  // Feature 3: Privacy-First Blocked Car Plate Relay
  const handleSendBlockedCarAlert = useCallback(
    async (blockingPlate: string, locationNote: string): Promise<string | null> => {
      try {
        const res = await fetch('/api/blocked-car/alert', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ blockingPlate, locationNote }),
        });
        const data = await res.json();
        if (!res.ok) return data.error || 'Unable to trigger siren alert.';
        if (data.alert) {
          setBlockedAlerts((prev) => [
            data.alert as BlockedCarAlert,
            ...prev.filter((a) => a.id !== data.alert.id),
          ]);
        }
        return null;
      } catch {
        return 'Network error dispatching siren alert.';
      }
    },
    [authHeaders]
  );

  const handleAckBlockedCarAlert = useCallback(async (id: string) => {
    const res = await fetch(`/api/blocked-car/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ etaMoveMins: 2 }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.alert) {
        setBlockedAlerts((prev) => prev.map((a) => (a.id === id ? data.alert : a)));
      }
    }
  }, []);

  // Feature 6: Convoy B2B2C Reservation
  const handleReserveConvoyPass = useCallback(
    async (payload: {
      eventId: string;
      waveId: string;
      attendeeName: string;
      vehiclePlate: string;
      assignedLotName: string;
    }): Promise<{ error: string | null; pass?: ConvoyPass }> => {
      try {
        const res = await fetch('/api/convoy/reserve', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) return { error: data.error || 'Could not issue convoy pass.' };
        if (Array.isArray(data.events)) setConvoyEvents(data.events as ConvoyEvent[]);
        if (data.pass) {
          const pass = data.pass as ConvoyPass;
          setConvoyPasses((prev) => [pass, ...prev]);
          return { error: null, pass };
        }
        return { error: 'Pass creation incomplete.' };
      } catch {
        return { error: 'Network error reserving convoy pass.' };
      }
    },
    [authHeaders]
  );

  // Feature 4: Micro-Shopfront Toggle & Browser QR Verifier
  const handleToggleMicroHostOnline = useCallback(async (lotId: string, isOnline: boolean) => {
    const res = await fetch(`/api/micro-host/${encodeURIComponent(lotId)}/toggle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isOnline }),
    });
    if (res.ok) {
      setCustomP2PLots((prev) =>
        prev.map((l) => (l.id === lotId ? { ...l, isOnline } : l))
      );
    }
  }, []);

  const handleVerifyDriverQr = useCallback(
    async (code: string): Promise<{ ok: boolean; message: string }> => {
      try {
        const res = await fetch('/api/micro-host/verify-qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, message: data.error || 'Verification failed.' };
        if (data.booking) {
          const b = data.booking as Booking;
          if (activeBooking?.id === b.id) setActiveBooking(b);
          updateLotBayStatus(b.lotId, b.bayId, 'occupied', b.vehiclePlate);
          upsertRevenueEntry(b);
        }
        return { ok: true, message: data.message || 'Driver verified & checked in!' };
      } catch {
        return { ok: false, message: 'Network error during QR verification.' };
      }
    },
    [activeBooking?.id, updateLotBayStatus, upsertRevenueEntry]
  );

  const handleSyncVisionToLot = useCallback((lotId: string, analysis: VisionAnalysisResult) => {
    const syncList = (list: ParkingLot[]) =>
      list.map((lot) => {
        if (lot.id !== lotId) return lot;
        const syncedBays: ParkingBay[] = analysis.bays.map((detected, idx) => {
          const existing = lot.bays[idx];
          return {
            id: existing?.id || `${lot.id}-cv-${idx + 1}`,
            code: detected.bayCode || existing?.code || `B-0${idx + 1}`,
            lotId: lot.id,
            status: detected.status === 'free' ? 'available' : 'occupied',
            footprint: existing?.footprint ?? 'Compact',
            spaceNote: existing?.spaceNote,
            isEv: existing?.isEv ?? analysis.feedId === 'cam_ev_hub',
            chargerKw: existing?.chargerKw ?? (analysis.feedId === 'cam_ev_hub' ? 120 : 0),
            chargerPlug:
              existing?.chargerPlug ?? (analysis.feedId === 'cam_ev_hub' ? 'CCS2 DC Fast' : null),
            vehiclePlate:
              detected.status === 'occupied'
                ? detected.plateHint !== 'Not visible' && detected.plateHint !== '—'
                  ? detected.plateHint
                  : detected.vehicleType
                : undefined,
          };
        });
        return { ...lot, bays: syncedBays };
      });

    setDiscoveredLots(syncList);
    setCustomP2PLots(syncList);
  }, []);

  const handlePublishCustomLot = useCallback(async (newLot: ParkingLot) => {
    try {
      await fetch('/api/lots/p2p', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newLot),
      });
    } catch {
      // Keep optimistic client state if backend is offline
    }
    setCustomP2PLots((prev) => (prev.some((l) => l.id === newLot.id) ? prev : [newLot, ...prev]));
    setSelectedLotId(newLot.id);
    setActiveTab('find');
  }, []);

  const buildLotContextSummaries = useCallback(() => {
    return allLots.slice(0, 15).map((lot) => {
      const stats = getOccupancyStats(lot);
      const doorstep = estimateDoorstepMins(driverOrigin, lot, destination.location);
      const firstAvail =
        lot.bays.find((b) => b.status === 'available' || b.status === 'leaving_soon') || null;
      return {
        id: lot.id,
        name: lot.name,
        address: lot.address,
        category: lot.category,
        dynamicHourlyRate: lot.dynamicHourlyRate,
        baseHourlyRate: lot.baseHourlyRate,
        isFlashDeadHour: lot.isFlashDeadHour,
        isOnline: lot.isOnline !== false,
        availableBays: stats.available,
        totalBays: stats.total,
        nookAvailable: stats.nookAvailable,
        evPlugs: lot.evChargers.map((c) => `${c.plugType} (${c.powerKw}kW)`),
        totalDoorstepMins: doorstep.totalMins,
        arrivalConfidence: (lot.arrivalForecast ?? computeFallbackArrivalForecast(lot)).score,
        location: lot.location,
        firstAvailableBay: firstAvail
          ? {
              id: firstAvail.id,
              code: firstAvail.code,
              footprint: firstAvail.footprint,
              isEv: firstAvail.isEv,
              chargerKw: firstAvail.chargerKw,
              chargerPlug: firstAvail.chargerPlug,
            }
          : null,
      };
    });
  }, [allLots, driverOrigin, destination.location]);

  const applyGeminiUiActions = useCallback(
    (actions: GeminiUiAction[]) => {
      for (const action of actions) {
        if (action.type === 'select_lot' && typeof action.payload.lotId === 'string') {
          setSelectedLotId(action.payload.lotId);
        } else if (action.type === 'apply_filter') {
          if (typeof action.payload.filterMode === 'string') {
            setFilterMode(action.payload.filterMode as FilterMode);
          }
          if (typeof action.payload.plugFilter === 'string') {
            setPlugFilter(action.payload.plugFilter as 'all' | EvPlugType);
          }
        } else if (action.type === 'booking_created' && action.payload.booking) {
          const booking = action.payload.booking as Booking;
          setActiveBooking(booking);
          updateLotBayStatus(booking.lotId, booking.bayId, 'held', booking.vehiclePlate);
          upsertRevenueEntry(booking);
        } else if (action.type === 'relay_created' && action.payload.relay) {
          const relay = action.payload.relay as SpotRelayListing;
          setSpotRelays((prev) => [relay, ...prev.filter((r) => r.id !== relay.id)]);
        } else if (action.type === 'blocked_alert_created' && action.payload.alert) {
          const alert = action.payload.alert as BlockedCarAlert;
          setBlockedAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)]);
        } else if (action.type === 'convoy_booked') {
          if (action.payload.pass) {
            const pass = action.payload.pass as ConvoyPass;
            setConvoyPasses((prev) => [pass, ...prev]);
          }
          if (Array.isArray(action.payload.events)) {
            setConvoyEvents(action.payload.events as ConvoyEvent[]);
          }
        } else if (action.type === 'switch_city' && action.payload.location) {
          handleSelectDestination({
            name: String(action.payload.name || 'India'),
            address: String(action.payload.address || 'India'),
            location: action.payload.location as LatLngLiteral,
          });
        } else if (action.type === 'pricing_updated' && action.payload.pricingPolicy) {
          setPricingPolicy(action.payload.pricingPolicy as PricingPolicy);
        } else if (action.type === 'dead_hour_swept' && action.payload.worker) {
          setDeadHourWorker(action.payload.worker as DeadHourWorkerStatus);
        } else if (
          action.type === 'microhost_toggled' &&
          typeof action.payload.lotId === 'string'
        ) {
          setCustomP2PLots((prev) =>
            prev.map((l) =>
              l.id === action.payload.lotId
                ? { ...l, isOnline: Boolean(action.payload.isOnline) }
                : l
            )
          );
        }
      }
    },
    [handleSelectDestination, updateLotBayStatus, upsertRevenueEntry]
  );

  const handleSendDriverAiPrompt = useCallback(
    async (prompt: string): Promise<{ ok: boolean; error?: string }> => {
      const userMsg: GeminiChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: prompt,
        timestamp: Date.now(),
      };
      setDriverAiMessages((prev) => [...prev, userMsg]);
      setCopilotLoading(true);
      try {
        const res = await fetch('/api/gemini/agent', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            message: prompt,
            history: driverAiMessages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
            destinationName: destination.name,
            destinationLocation: destination.location,
            lots: buildLotContextSummaries(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gemini Parking Copilot request failed.');
        if (Array.isArray(data.uiActions)) {
          applyGeminiUiActions(data.uiActions as GeminiUiAction[]);
        }
        setDriverAiMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            text: String(data.reply || 'Completed.'),
            toolExecutions: (data.toolExecutions || []) as GeminiToolExecution[],
            timestamp: Date.now(),
          },
        ]);
        return { ok: true };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unable to reach Gemini agent.';
        setDriverAiMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'model',
            text: `Error: ${message}`,
            timestamp: Date.now(),
          },
        ]);
        return { ok: false, error: message };
      } finally {
        setCopilotLoading(false);
      }
    },
    [
      authHeaders,
      driverAiMessages,
      destination.name,
      destination.location,
      buildLotContextSummaries,
      applyGeminiUiActions,
    ]
  );

  const handleSendOwnerAiPrompt = useCallback(
    async (prompt: string): Promise<{ ok: boolean; error?: string }> => {
      const userMsg: GeminiChatMessage = {
        id: `ou-${Date.now()}`,
        role: 'user',
        text: prompt,
        timestamp: Date.now(),
      };
      setOwnerAiMessages((prev) => [...prev, userMsg]);
      setOwnerAiLoading(true);
      try {
        const res = await fetch('/api/gemini/owner-assistant', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            message: prompt,
            history: ownerAiMessages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
            lots: buildLotContextSummaries(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gemini Owner Assistant failed.');
        if (Array.isArray(data.uiActions)) {
          applyGeminiUiActions(data.uiActions as GeminiUiAction[]);
        }
        setOwnerAiMessages((prev) => [
          ...prev,
          {
            id: `om-${Date.now()}`,
            role: 'model',
            text: String(data.reply || 'Host action completed.'),
            toolExecutions: (data.toolExecutions || []) as GeminiToolExecution[],
            timestamp: Date.now(),
          },
        ]);
        return { ok: true };
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach Gemini Owner Assistant.';
        setOwnerAiMessages((prev) => [
          ...prev,
          {
            id: `oe-${Date.now()}`,
            role: 'model',
            text: `Error: ${message}`,
            timestamp: Date.now(),
          },
        ]);
        return { ok: false, error: message };
      } finally {
        setOwnerAiLoading(false);
      }
    },
    [authHeaders, ownerAiMessages, buildLotContextSummaries, applyGeminiUiActions]
  );

  const handleRunAiPrediction = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    setPredictionLoading(true);
    setPredictionError(null);
    try {
      const res = await fetch('/api/gemini/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destinationName: destination.name,
          lots: buildLotContextSummaries(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI prediction failed.');
      setAiPrediction(data.prediction as GeminiParkingPrediction);
      return { ok: true };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to generate AI prediction.';
      setPredictionError(message);
      return { ok: false, error: message };
    } finally {
      setPredictionLoading(false);
    }
  }, [destination.name, buildLotContextSummaries]);

  // Interactive 6-Step Live Demo Workflow Runner (executes real APIs & Gemini tools!)
  const handleRunDemoStep = useCallback(
    async (stepId: number): Promise<string> => {
      if (stepId === 1) {
        if (!authSession) {
          await handleQuickGuestLogin();
          return 'Step 1 Verified: Started live Guest session with Privacy Alias & Vehicle Plate CG-07-EV-4102.';
        }
        return `Step 1 Verified: Active session for ${authSession.user.name} (${authSession.user.sessionAlias}).`;
      }
      if (stepId === 2) {
        const res = await fetch('/api/vision/detect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ presetFeedId: 'cam_ev_hub' }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gemini Vision scan failed.');
        const result = data.result as VisionAnalysisResult;
        setDemoVisionAnalysis(result);
        if (allLots[0]) {
          handleSyncVisionToLot(allLots[0].id, result);
        }
        return `Step 2 Verified: Gemini Vision detected ${result.freeCount} free / ${result.occupiedCount} occupied bays in ${result.inferenceMs}ms and synced live inventory!`;
      }
      if (stepId === 3) {
        const out = await handleRunAiPrediction();
        if (!out.ok) throw new Error(out.error || 'AI parking prediction failed.');
        return `Step 3 Verified: Gemini AI generated a 60-minute occupancy & ₹ surge trajectory for ${destination.name}.`;
      }
      if (stepId === 4) {
        const out = await handleSendDriverAiPrompt(
          'Find the best available parking lot with shortest doorstep time and lock a bay for 2 hours right now.'
        );
        if (!out.ok) throw new Error(out.error || 'Gemini Parking Copilot lock failed.');
        return 'Step 4 Verified: Gemini Agent executed search_and_rank_parking() + lock_parking_bay() — check Gate Pass for your live QR & OTP!';
      }
      if (stepId === 5) {
        const out = await handleSendDriverAiPrompt(
          'Broadcast a 5-minute P2P Spot Relay and send a privacy-first Blocked Car siren for CG-07-EV-4102 at Gate 2.'
        );
        if (!out.ok) throw new Error(out.error || 'Gemini Spot Relay & Siren step failed.');
        return 'Step 5 Verified: Gemini Agent invoked broadcast_spot_relay() + send_blocked_car_siren() over real-time Socket.io!';
      }
      if (stepId === 6) {
        const out = await handleSendOwnerAiPrompt(
          'Audit portfolio revenue, set Flash Dead-Hour discount to 45%, and run a live Dead-Hour Flash Yield Sweep now.'
        );
        if (!out.ok) throw new Error(out.error || 'Gemini Owner Assistant yield sweep failed.');
        return 'Step 6 Verified: Gemini Owner Assistant executed get_owner_portfolio_summary(), update_pricing_policy(), and run_dead_hour_yield_sweep()!';
      }
      return 'Step completed.';
    },
    [
      authSession,
      handleQuickGuestLogin,
      allLots,
      handleSyncVisionToLot,
      handleRunAiPrediction,
      destination.name,
      handleSendDriverAiPrompt,
      handleSendOwnerAiPrompt,
    ]
  );

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'find', label: 'Find Parking' },
    { id: 'pass', label: 'Gate Pass' },
    { id: 'ai', label: 'Gemini AI' },
    { id: 'civic', label: 'Civic & B2B' },
    { id: 'owner', label: 'Host Portal' },
  ];

  const selectedLotStats = selectedLot ? getOccupancyStats(selectedLot) : null;
  const selectedLotForecast = selectedLot?.arrivalForecast ?? null;
  const selectedDoorstepEstimate = selectedLot
    ? estimateDoorstepMins(driverOrigin, selectedLot, destination.location)
    : null;

  const mapsEnabled = Boolean(mapsApiKey) && !mapsAuthError;

  const appShell = (
      <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#FB923C] via-[#F97316] to-[#EA580C] text-[#0D0D0D]">
        {/* Mandatory Google Maps Platform Demo Key Quota Banner */}
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Strict 3-Zone Top Bar — Jet Black + Orange + White */}
        <header className="sticky top-0 z-40 bg-[#0D0D0D] border-b border-neutral-800 text-white">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() => setActiveTab('find')}
              className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2"
            >
              <span className="w-2.5 h-2.5 rounded-xs bg-[#F97316] inline-block" />
              <span>
                Park<span className="text-[#F97316]">Pluse</span>
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                      isActive
                        ? 'text-white border-[#F97316]'
                        : 'text-neutral-400 border-transparent hover:text-white hover:border-neutral-600'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
              >
                {authSession ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      {authSession.user.name.split(' ')[0]} · {authSession.user.role.toUpperCase()}
                    </span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Login / Guest</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle navigation menu"
                className="md:hidden p-2 text-neutral-300 hover:text-white rounded-lg border border-neutral-700"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <nav className="md:hidden border-t border-neutral-800 bg-[#171717] px-4 py-2 flex items-center gap-2 overflow-x-auto">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                    activeTab === item.id
                      ? 'bg-[#F97316] text-white'
                      : 'text-neutral-300 hover:bg-neutral-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* Quick Guest / Client Registration Strip when not yet signed in */}
          {!authSession && (
            <div className="mb-5 px-4 py-3 rounded-2xl bg-[#0D0D0D] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-neutral-800">
              <div className="text-xs">
                <span className="font-bold text-[#F97316]">Welcome to ParkPluse:</span>{' '}
                Start instantly as a Guest Driver or register a Client / Parking Host account to onboard micro-shopfronts & protect your plate privacy.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={startingGuest}
                  onClick={() => void handleQuickGuestLogin()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#0D0D0D] bg-white rounded-lg hover:bg-neutral-200 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {startingGuest ? 'Starting...' : 'Continue as Guest'}
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors whitespace-nowrap cursor-pointer"
                >
                  Client / Host Register
                </button>
              </div>
            </div>
          )}

          {activeTab === 'find' && (
            <div className="space-y-4">
              {/* Destination Search + Radius + Geolocation (India) */}
              <DestinationSearchBar
                destination={destination}
                searchRadiusMeters={searchRadiusMeters}
                mapsEnabled={mapsEnabled}
                onSelectDestination={handleSelectDestination}
                onChangeRadius={setSearchRadiusMeters}
                onRequestUserLocation={handleRequestUserLocation}
                locatingUser={locatingUser}
              />

              {/* Feature 1: Driver-to-Driver "Spot Relay" Marketplace Bar */}
              <div className="bg-white border border-black/10 rounded-2xl p-4 shadow-md shadow-black/10 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#0D0D0D] text-[#F97316] flex items-center justify-center shrink-0">
                      <Radio className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#0D0D0D]">
                        Driver-to-Driver "Spot Relay" Marketplace (P2P Departure Bidding)
                      </div>
                      <div className="text-[11px] text-neutral-600">
                        Departing drivers broadcast a 5-min pin within 500m · Incoming drivers claim & verify GPS handover (+₹30 credit, ₹0 hardware CapEx)
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={relayBusyId === 'broadcast'}
                    onClick={() =>
                      void handleBroadcastSpotRelay(
                        selectedLot
                          ? {
                              lotId: selectedLot.id,
                              lotName: selectedLot.name,
                              bayCode: 'CURB-01',
                              location: selectedLot.location,
                            }
                          : undefined
                      )
                    }
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer disabled:opacity-50"
                  >
                    {relayBusyId === 'broadcast'
                      ? 'Broadcasting...'
                      : 'Broadcast "Leaving in 5m" (+₹30)'}
                  </button>
                </div>

                {spotRelays.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-neutral-200">
                    {spotRelays.slice(0, 3).map((relay) => (
                      <div
                        key={relay.id}
                        className="p-3 rounded-xl bg-[#FFF8F3] border border-[#FED7AA] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0D0D0D]">
                            <span className="truncate">{relay.lotName}</span>
                            <span className="font-mono text-[#EA580C] shrink-0">
                              {formatRelayCountdown(relay.leavingAt, clockNow)}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-600 font-mono truncate">
                            {relay.bayCode} · {relay.departingAlias} · +{formatInr(relay.rewardCreditsInr)}
                          </div>
                        </div>
                        {relay.status === 'open' ? (
                          <button
                            type="button"
                            disabled={relayBusyId === relay.id}
                            onClick={() => void handleClaimSpotRelay(relay.id)}
                            className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Claim Relay
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={relayBusyId === relay.id}
                            onClick={() => void handleCompleteRelayHandover(relay)}
                            className="px-3 py-1.5 text-[11px] font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Verify GPS (+₹30)</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Discovery Filters + EV Plug + Footprint + Quick Cities */}
              <div className="bg-white border border-black/10 rounded-2xl p-3.5 shadow-md shadow-black/10 flex flex-col gap-3">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div
                      className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl border border-neutral-200 overflow-x-auto"
                      role="tablist"
                      aria-label="Filter nearby parking facilities"
                    >
                      {(
                        [
                          { id: 'all', label: 'All Lots' },
                          { id: 'ev', label: 'EV Chargers' },
                          { id: 'nooks', label: 'Leftover Nooks & 2W' },
                          { id: 'dead_hour', label: 'Flash Dead-Hour' },
                          { id: 'leaving_soon', label: 'Leaving Soon' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={filterMode === tab.id}
                          onClick={() => setFilterMode(tab.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            filterMode === tab.id
                              ? 'bg-[#0D0D0D] text-white'
                              : 'text-neutral-600 hover:text-[#0D0D0D]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <select
                      aria-label="Filter by EV plug type"
                      value={plugFilter}
                      onChange={(e) => setPlugFilter(e.target.value as 'all' | EvPlugType)}
                      className="h-9 px-3 text-xs font-medium bg-[#FFF8F3] border border-neutral-300 rounded-xl text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                    >
                      <option value="all">EV Plug: Any</option>
                      <option value="CCS2 DC Fast">CCS2 DC Fast (60–120kW)</option>
                      <option value="Type 2 AC">Type 2 AC (7–22kW)</option>
                      <option value="15A Domestic">15A Domestic (Micro-Host)</option>
                    </select>

                    <select
                      aria-label="Filter by vehicle footprint"
                      value={footprintFilter}
                      onChange={(e) =>
                        setFootprintFilter(e.target.value as 'all' | VehicleFootprint)
                      }
                      className="h-9 px-3 text-xs font-medium bg-[#FFF8F3] border border-neutral-300 rounded-xl text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                    >
                      <option value="all">Footprint: All</option>
                      <option value="Leftover-Nook">Leftover-Nook (Corner/Apron)</option>
                      <option value="2W">2-Wheeler (2W Gap)</option>
                      <option value="Compact">Compact Car</option>
                      <option value="SUV">SUV / Full Bay</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between xl:justify-end gap-4 text-xs text-neutral-600 tabular-nums shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('pass')}
                      className="inline-flex items-center gap-1.5 font-semibold text-[#0D0D0D] hover:text-[#EA580C] cursor-pointer whitespace-nowrap"
                    >
                      <Gift className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>Wallet {formatInr(wallet.walletCredits)}</span>
                    </button>
                    <span aria-hidden="true" className="text-neutral-300">·</span>
                    <span>
                      {searchingLots
                        ? 'Scanning area...'
                        : `${filteredLots.length} lots within ${(searchRadiusMeters / 1000).toFixed(1)} km`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSearchTrigger((n) => n + 1)}
                      className="inline-flex items-center gap-1 text-[#0D0D0D] hover:text-[#EA580C] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${searchingLots ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                {/* Indian City Quick Switcher */}
                <div
                  className="flex items-center gap-1 text-xs text-neutral-600 pt-2 border-t border-neutral-100 overflow-x-auto"
                  aria-label="Switch Indian city"
                >
                  <span className="text-neutral-500 font-medium mr-1 whitespace-nowrap">Quick Cities:</span>
                  {INDIA_CITY_CENTERS.map((city, idx) => {
                    const isCurrent = destination.name === city.label;
                    return (
                      <React.Fragment key={city.id}>
                        {idx > 0 && <span aria-hidden="true" className="text-neutral-300">/</span>}
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectDestination({
                              name: city.label,
                              address: `${city.label}, India`,
                              location: city.location,
                            })
                          }
                          className={`px-2 py-0.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isCurrent
                              ? 'font-bold bg-[#0D0D0D] text-white'
                              : 'text-neutral-700 hover:text-[#EA580C]'
                          }`}
                        >
                          {city.label}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {searchError && (
                <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
                  {searchError}
                </div>
              )}

              {/* Split Discovery Layout: Left Facility Detail + Doorstep List / Right Dual-Coordinate Map */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* Left Column */}
                <div className="lg:col-span-5 flex flex-col gap-4">
                  {selectedLot && selectedLotStats && selectedLotForecast && selectedDoorstepEstimate && (
                    <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-md shadow-black/10 space-y-4">
                      {/* Header: Name + Live ₹ Rate + Flash Dead-Hour */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="text-lg font-bold text-[#0D0D0D] leading-snug truncate">
                            {selectedLot.name}
                          </h2>
                          <p className="text-xs text-neutral-600 mt-0.5 truncate">
                            {selectedLot.address}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-600 mt-1.5">
                            <span>{formatCategoryLabel(selectedLot.category)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatAccessLabel(selectedLot.accessType)}</span>
                            {selectedLot.rating && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums font-semibold text-[#0D0D0D]">
                                  {selectedLot.rating.toFixed(1)}★
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="flex items-baseline justify-end gap-1.5">
                            {selectedLot.isFlashDeadHour && (
                              <span className="font-mono text-xs text-neutral-400 line-through tabular-nums">
                                {formatInr(selectedLot.baseHourlyRate)}
                              </span>
                            )}
                            <span className="font-mono text-xl font-bold text-[#0D0D0D] tabular-nums">
                              {formatInr(selectedLot.dynamicHourlyRate)}
                              <span className="text-xs font-normal text-neutral-500">/hr</span>
                            </span>
                          </div>
                          <div
                            className={`text-[11px] font-semibold mt-0.5 whitespace-nowrap inline-flex items-center gap-1 ${
                              selectedLot.isFlashDeadHour
                                ? 'text-[#F97316]'
                                : selectedLot.pricingDeltaPct < 0
                                  ? 'text-emerald-700'
                                  : selectedLot.pricingDeltaPct > 0
                                    ? 'text-[#0D0D0D]'
                                    : 'text-neutral-500'
                            }`}
                          >
                            {selectedLot.isFlashDeadHour && <Flame className="w-3 h-3" />}
                            <span>{selectedLot.pricingLabel}</span>
                          </div>
                        </div>
                      </div>

                      {/* Feature 2: Dual-Coordinate Doorstep ETA Breakdown */}
                      <div className="p-3.5 rounded-xl bg-[#0D0D0D] text-white space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F97316] inline-flex items-center gap-1.5">
                            <Navigation className="w-3.5 h-3.5" />
                            Dual-Coordinate Doorstep ETA
                          </span>
                          <span className="font-mono text-sm font-bold text-white tabular-nums">
                            {routeMetrics.totalDoorstepMins ?? selectedDoorstepEstimate.totalMins} min total
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-neutral-800 text-xs">
                          <div className="flex items-start gap-2">
                            <Car className="w-3.5 h-3.5 text-[#F97316] mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[10px] text-neutral-400 truncate">
                                Drive → {selectedLot.entryGateLabel}
                              </div>
                              <div className="font-mono font-semibold text-white tabular-nums">
                                {routeMetrics.loading
                                  ? 'Routing...'
                                  : routeMetrics.driveDurationMillis
                                    ? `${formatDuration(routeMetrics.driveDurationMillis)} · ${formatDistance(routeMetrics.driveDistanceMeters)}`
                                    : `~${selectedDoorstepEstimate.driveMins} min`}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-start gap-2">
                            <Footprints className="w-3.5 h-3.5 text-white mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[10px] text-neutral-400 truncate">
                                Walk ← {selectedLot.pedestrianExitLabel}
                              </div>
                              <div className="font-mono font-semibold text-white tabular-nums">
                                {routeMetrics.loading
                                  ? 'Routing...'
                                  : routeMetrics.walkDurationMillis
                                    ? `${formatDuration(routeMetrics.walkDurationMillis)} · ${formatDistance(routeMetrics.walkDistanceMeters)}`
                                    : `~${selectedDoorstepEstimate.walkMins} min`}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Arrival Confidence Score */}
                      <div className="p-3.5 rounded-xl bg-[#FFF8F3] border border-[#FED7AA] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D0D0D]">
                            <TrendingUp className="w-3.5 h-3.5 text-[#F97316]" />
                            <span>
                              Arrival Confidence at {formatArrivalClock(selectedLotForecast.arrivalTimeIso)}
                            </span>
                          </div>
                          <span
                            className={`font-mono text-sm font-bold tabular-nums ${
                              selectedLotForecast.score >= 75
                                ? 'text-emerald-700'
                                : selectedLotForecast.score >= 45
                                  ? 'text-[#EA580C]'
                                  : 'text-red-700'
                            }`}
                          >
                            {selectedLotForecast.score}% · {selectedLotForecast.label}
                          </span>
                        </div>

                        <div className="w-full h-1.5 rounded-full bg-neutral-200 overflow-hidden">
                          <div
                            style={{ width: `${selectedLotForecast.score}%` }}
                            className={`h-full rounded-full transition-all duration-300 ${
                              selectedLotForecast.score >= 75
                                ? 'bg-emerald-600'
                                : selectedLotForecast.score >= 45
                                  ? 'bg-[#F97316]'
                                  : 'bg-[#0D0D0D]'
                            }`}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-neutral-600 tabular-nums">
                          <span>{selectedLotForecast.signals.currentOpen} free now</span>
                          <span aria-hidden="true">·</span>
                          <span>{selectedLotForecast.signals.leavingSoonPings} leaving-5m pings</span>
                          <span aria-hidden="true">·</span>
                          <span>{selectedLotForecast.signals.expiringBeforeArrival} expiring pre-ETA</span>
                        </div>
                      </div>

                      {/* EV Plug Specs + Spatial Leftover Nooks */}
                      <div className="space-y-1.5 text-xs">
                        {selectedLot.evChargers.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-neutral-700">
                            <Zap className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                            {selectedLot.evChargers.map((ch, idx) => (
                              <React.Fragment key={ch.plugType}>
                                {idx > 0 && <span aria-hidden="true" className="text-neutral-300">·</span>}
                                <span className="tabular-nums">
                                  <strong className="font-semibold text-[#0D0D0D]">
                                    {ch.plugType}
                                  </strong>{' '}
                                  ({ch.powerKw}kW · {ch.availableCount}/{ch.totalCount} free ·{' '}
                                  {formatInr(ch.bundledRateInr)}/hr)
                                </span>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-neutral-600 tabular-nums">
                          <span>
                            Open now:{' '}
                            <strong className="font-mono text-emerald-700">
                              {selectedLotStats.available}/{selectedLotStats.total}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Leftover Nooks & 2W:{' '}
                            <strong className="font-mono text-[#0D0D0D]">
                              {selectedLotStats.nookAvailable} ready
                            </strong>
                          </span>
                          {selectedLotStats.held > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#EA580C]">
                                {selectedLotStats.held} atomically locked
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Instant Spot Lock + AI Predict CTA */}
                      <div className="flex items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={selectedLotStats.available + selectedLotStats.leavingSoon === 0}
                          onClick={() => setBookingModalLot({ lot: selectedLot, bayId: null })}
                          className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <Lock className="w-4 h-4" />
                          <span>Instant Lock Spot ({10 + trafficBufferMins}m Shield)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGeminiSubTab('prediction');
                            setActiveTab('ai');
                            void handleRunAiPrediction();
                          }}
                          className="py-2.5 px-3.5 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>AI Predict</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Scrollable Nearby Lots List Ranked by Dual-Coordinate Doorstep Time */}
                  <div className="bg-white border border-black/10 rounded-2xl shadow-md shadow-black/10 overflow-hidden flex-1 flex flex-col">
                    <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0D0D0D]">Nearby Smart Facilities</span>
                      <span className="text-neutral-500">Ranked by Total Doorstep Time</span>
                    </div>

                    {searchingLots && filteredLots.length === 0 ? (
                      <div className="p-4 space-y-3">
                        {[1, 2, 3, 4].map((row) => (
                          <div key={row} className="h-16 rounded-xl bg-neutral-100 animate-pulse" />
                        ))}
                      </div>
                    ) : filteredLots.length === 0 ? (
                      <div className="p-8 text-center text-sm text-neutral-600 space-y-3">
                        <p>No facilities match these EV plug or footprint filters in this radius.</p>
                        <button
                          type="button"
                          onClick={() => {
                            setFilterMode('all');
                            setPlugFilter('all');
                            setFootprintFilter('all');
                            setSearchRadiusMeters(3000);
                          }}
                          className="text-xs font-semibold text-[#F97316] hover:underline cursor-pointer"
                        >
                          Reset filters & expand to 3 km
                        </button>
                      </div>
                    ) : (
                      <div className="divide-y divide-neutral-100 max-h-[380px] overflow-y-auto">
                        {filteredLots.map((lot) => {
                          const stats = getOccupancyStats(lot);
                          const forecast =
                            lot.arrivalForecast ?? computeFallbackArrivalForecast(lot);
                          const isSelected = selectedLot?.id === lot.id;
                          const isLocked = liveLockedLotIds.has(lot.id);
                          const doorstep = estimateDoorstepMins(
                            driverOrigin,
                            lot,
                            destination.location
                          );
                          const has15A = lot.evChargers.some((c) => c.plugType === '15A Domestic');

                          return (
                            <button
                              key={lot.id}
                              type="button"
                              onClick={() => setSelectedLotId(lot.id)}
                              className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                                isSelected ? 'bg-[#FFF7ED]' : 'hover:bg-neutral-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-sm font-bold text-[#0D0D0D] truncate">
                                      {lot.name}
                                    </span>
                                    {isLocked && (
                                      <Lock className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-600 mt-1 tabular-nums">
                                    <span className="font-bold text-[#0D0D0D]">
                                      {doorstep.totalMins}m doorstep
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className={
                                        forecast.score >= 75
                                          ? 'font-semibold text-emerald-700'
                                          : forecast.score >= 45
                                            ? 'font-semibold text-[#EA580C]'
                                            : 'font-semibold text-red-700'
                                      }
                                    >
                                      {forecast.score}% odds
                                    </span>
                                    {stats.nookAvailable > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{stats.nookAvailable} nook</span>
                                      </>
                                    )}
                                    {lot.evChargers.length > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="inline-flex items-center gap-0.5 text-[#EA580C] font-semibold">
                                          <Zap className="w-3 h-3" />
                                          {has15A
                                            ? '15A EV'
                                            : lot.evChargers[0].plugType.split(' ')[0]}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>

                                <div className="text-right shrink-0">
                                  <div className="font-mono text-sm font-bold text-[#0D0D0D] tabular-nums">
                                    {formatInr(lot.dynamicHourlyRate)}
                                    <span className="text-[11px] font-normal text-neutral-500">/hr</span>
                                  </div>
                                  <div
                                    className={`text-[11px] mt-0.5 whitespace-nowrap ${
                                      lot.isFlashDeadHour
                                        ? 'text-[#F97316] font-semibold'
                                        : 'text-neutral-500'
                                    }`}
                                  >
                                    {lot.isFlashDeadHour
                                      ? `Flash -${pricingPolicy.deadHourDiscountPct}%`
                                      : `${stats.available}/${stats.total} open`}
                                  </div>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Live Dual-Coordinate Google Map (India) */}
                <div className="lg:col-span-7 flex">
                  <ParkingMapView
                    destination={destination}
                    driverOrigin={driverOrigin}
                    lots={filteredLots}
                    spotRelays={spotRelays}
                    selectedLotId={selectedLot?.id ?? null}
                    liveLockedLotIds={liveLockedLotIds}
                    searchRadiusMeters={searchRadiusMeters}
                    searchTrigger={searchTrigger}
                    mapsEnabled={mapsEnabled}
                    mapsLoading={mapsConfigLoading}
                    mapsAuthError={mapsAuthError}
                    onSelectLot={setSelectedLotId}
                    onClaimSpotRelay={(relayId) => void handleClaimSpotRelay(relayId)}
                    onDiscoveredPlaces={handleDiscoveredPlaces}
                    onSearchingChange={setSearchingLots}
                    onSearchError={setSearchError}
                    onRouteMetrics={setRouteMetrics}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'pass' && (
            <GatePassView
              activeBooking={activeBooking}
              bookingHistory={bookingHistory}
              wallet={wallet}
              onGoToFindParking={() => setActiveTab('find')}
              onCheckIn={handleCheckIn}
              onSignalLeavingSoon={handleSignalLeavingSoon}
              onBroadcastSpotRelay={(booking) => {
                const lot = allLots.find((l) => l.id === booking.lotId);
                return handleBroadcastSpotRelay({
                  lotId: booking.lotId,
                  lotName: booking.lotName,
                  bayCode: booking.bayCode,
                  location: lot?.location || destination.location,
                  vehicleFootprint: booking.vehicleFootprint,
                });
              }}
              onSimulateOverstay={handleSimulateOverstay}
              onAutoReroute={handleAutoReroute}
              onCompleteExit={handleCompleteExit}
              onReleaseHold={handleReleaseHold}
              onTestRaceCondition={handleTestRaceCondition}
            />
          )}

          {activeTab === 'ai' && (
            <GeminiAiHubView
              subTab={geminiSubTab}
              onChangeSubTab={setGeminiSubTab}
              destinationName={destination.name}
              lots={allLots}
              authSession={authSession}
              activeBooking={activeBooking}
              driverMessages={driverAiMessages}
              ownerMessages={ownerAiMessages}
              prediction={aiPrediction}
              demoVisionAnalysis={demoVisionAnalysis}
              predictionLoading={predictionLoading}
              predictionError={predictionError}
              copilotLoading={copilotLoading}
              ownerLoading={ownerAiLoading}
              onSendDriverPrompt={async (p) => {
                await handleSendDriverAiPrompt(p);
              }}
              onSendOwnerPrompt={async (p) => {
                await handleSendOwnerAiPrompt(p);
              }}
              onRunPrediction={async () => {
                await handleRunAiPrediction();
              }}
              onSyncVisionToLot={handleSyncVisionToLot}
              onQuickLockRecommendedLot={(lotId) => {
                const match = allLots.find((l) => l.id === lotId) || allLots[0];
                if (match) {
                  setSelectedLotId(match.id);
                  setBookingModalLot({ lot: match, bayId: null });
                }
              }}
              onRunDemoStep={handleRunDemoStep}
            />
          )}

          {activeTab === 'civic' && (
            <CivicAndB2BView
              lots={allLots}
              blockedAlerts={blockedAlerts}
              convoyEvents={convoyEvents}
              convoyPasses={convoyPasses}
              defaultPlate={authSession?.user.vehiclePlate || 'CG-07-EV-4102'}
              defaultUserName={authSession?.user.name || 'Guest Attendee'}
              onSendBlockedCarAlert={handleSendBlockedCarAlert}
              onAckBlockedCarAlert={handleAckBlockedCarAlert}
              onReserveConvoyPass={handleReserveConvoyPass}
              onSyncVisionToLot={handleSyncVisionToLot}
              demoVisionAnalysis={demoVisionAnalysis}
            />
          )}

          {activeTab === 'owner' && (
            <OwnerConsoleView
              lots={allLots}
              customMicroHostLots={customP2PLots}
              activeBooking={activeBooking}
              pricingPolicy={pricingPolicy}
              revenueEntries={revenueEntries}
              wallet={wallet}
              deadHourWorker={deadHourWorker}
              onUpdatePricingPolicy={handleUpdatePricingPolicy}
              onCycleBayStatus={(lotId, bayId, nextStatus) =>
                updateLotBayStatus(lotId, bayId, nextStatus)
              }
              onToggleMicroHostOnline={handleToggleMicroHostOnline}
              onVerifyDriverQr={handleVerifyDriverQr}
              onRunDeadHourSweep={handleRunDeadHourSweep}
              onOpenListBayModal={() => setListBayModalOpen(true)}
              onOpenOwnerAssistant={() => {
                setGeminiSubTab('owner');
                setActiveTab('ai');
              }}
            />
          )}
        </main>

        {/* Floating Quick-Launch Gemini Copilot Button (when outside Gemini AI tab) */}
        {activeTab !== 'ai' && (
          <button
            type="button"
            onClick={() => {
              setGeminiSubTab('copilot');
              setActiveTab('ai');
            }}
            className="fixed bottom-4 left-4 z-40 px-4 py-2.5 rounded-xl bg-[#0D0D0D] text-white border border-white/25 shadow-xl shadow-black/30 hover:bg-neutral-900 transition-colors inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
          >
            <Bot className="w-4 h-4 text-[#F97316]" />
            <span>Gemini Copilot & Demo</span>
          </button>
        )}

        {/* Live Socket.io Toast Notifications */}
        {toasts.length > 0 && (
          <div
            aria-live="polite"
            className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`rounded-2xl border shadow-xl px-4 py-3 text-xs flex items-start justify-between gap-3 ${
                  t.kind === 'blocked_car' || t.kind === 'cashback' || t.kind === 'reroute'
                    ? 'bg-[#0D0D0D] border-[#F97316] text-white'
                    : t.kind === 'slot_locked'
                      ? 'bg-[#FFF7ED] border-[#F97316] text-[#0D0D0D]'
                      : 'bg-white border-neutral-300 text-[#0D0D0D]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold flex items-center gap-1.5">
                    {t.kind === 'cashback' && <Gift className="w-3.5 h-3.5 text-[#F97316]" />}
                    {t.kind === 'slot_locked' && <Lock className="w-3.5 h-3.5 text-[#F97316]" />}
                    {t.kind === 'flash_discount' && <Flame className="w-3.5 h-3.5 text-[#F97316]" />}
                    {t.kind === 'leaving_soon' && <Clock className="w-3.5 h-3.5 text-[#F97316]" />}
                    {t.kind === 'relay' && <Radio className="w-3.5 h-3.5 text-[#F97316]" />}
                    {t.kind === 'blocked_car' && <BellRing className="w-3.5 h-3.5 text-[#F97316]" />}
                    {t.kind === 'reroute' && <ArrowRightLeft className="w-3.5 h-3.5 text-[#F97316]" />}
                    <span>{t.title}</span>
                  </div>
                  <p
                    className={`mt-1 leading-relaxed ${
                      t.kind === 'blocked_car' || t.kind === 'cashback' || t.kind === 'reroute'
                        ? 'text-neutral-300'
                        : 'text-neutral-600'
                    }`}
                  >
                    {t.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                  aria-label="Dismiss notification"
                  className="opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Clean Footer */}
        <footer className="border-t border-black/25 bg-[#0D0D0D] text-neutral-400 mt-10">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
            <span>
              <strong className="text-white">ParkPluse</strong> · Spot Relay P2P · Dual-Coordinate Doorstep ETA · Blocked Car Privacy Relay · Micro-Shopfront · Convoy B2B2C
            </span>
            <span className="text-[#F97316] font-mono">
              Zero-Hardware MERN + Socket.io + Google Maps India
            </span>
          </div>
        </footer>

        {/* Guest Login & Client Registration Portal Modal */}
        {authModalOpen && (
          <AuthPortalModal
            session={authSession}
            onClose={() => setAuthModalOpen(false)}
            onAuthSuccess={(session) => {
              setAuthSession(session);
              pushToast({
                kind: 'relay',
                title: `Welcome, ${session.user.name}`,
                message: `${session.user.role.toUpperCase()} portal active · Plate ${session.user.vehiclePlate} protected by ${session.user.sessionAlias}.`,
              });
              if (session.user.role === 'host') {
                setActiveTab('owner');
              }
            }}
            onLogout={handleLogout}
          />
        )}

        {/* Atomic Instant Spot Lock Modal */}
        {bookingModalLot && (
          <BookingModal
            lot={bookingModalLot.lot}
            pricingPolicy={pricingPolicy}
            initialBayId={bookingModalLot.bayId}
            defaultPlate={authSession?.user.vehiclePlate}
            trafficBufferMins={trafficBufferMins}
            doorstepSummary={estimateDoorstepMins(
              driverOrigin,
              bookingModalLot.lot,
              destination.location
            )}
            onClose={() => setBookingModalLot(null)}
            onConfirmHold={handleConfirmHold}
          />
        )}

        {/* 30-Second Micro-Shopfront Onboarding Modal */}
        {listBayModalOpen && (
          <ListBayModal
            anchorLocation={destination.location}
            anchorAreaName={destination.name}
            pricingPolicy={pricingPolicy}
            defaultHostName={authSession?.user.name}
            defaultBusinessName={authSession?.user.businessName}
            onClose={() => setListBayModalOpen(false)}
            onPublishLot={handlePublishCustomLot}
          />
        )}
      </div>
  );

  if (!mapsEnabled) {
    return appShell;
  }

  return (
    <APIProvider
      apiKey={mapsApiKey}
      region="IN"
      language="en"
      libraries={['places', 'routes', 'marker']}
    >
      {appShell}
    </APIProvider>
  );
}
