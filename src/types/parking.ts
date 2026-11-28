export type BayStatus = 'available' | 'held' | 'occupied' | 'leaving_soon' | 'maintenance';

export type BookingState = 'held' | 'occupied' | 'overstay' | 'completed' | 'expired';

export type LotCategory = 'commercial' | 'p2p_driveway' | 'ev_hub' | 'campus';

export type AccessType = 'qr_gate' | 'otp_keypad' | 'anpr_auto';

export type VehicleFootprint = 'Compact' | '2W' | 'SUV' | 'Leftover-Nook';

export type EvPlugType = 'Type 2 AC' | 'CCS2 DC Fast' | '15A Domestic';

export type UserRole = 'guest' | 'driver' | 'host';

export interface AuthSession {
  token: string;
  user: {
    id: string;
    name: string;
    email?: string;
    role: UserRole;
    vehiclePlate: string;
    businessName?: string;
    sessionAlias: string; // Anonymized session ID for Privacy-First Blocked Car relay
  };
}

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface EvChargerSpec {
  plugType: EvPlugType;
  powerKw: number;
  bundledRateInr: number;
  totalCount: number;
  availableCount: number;
  isMicroHost?: boolean;
}

export interface ParkingBay {
  id: string;
  code: string;
  lotId: string;
  status: BayStatus;
  footprint: VehicleFootprint;
  spaceNote?: string;
  isEv: boolean;
  chargerKw: number;
  chargerPlug: EvPlugType | null;
  vehiclePlate?: string;
  leavingInMins?: number;
  holdExpiresAt?: number;
  lockedUntil?: number;
}

export interface ArrivalForecast {
  score: number; // 0-100%
  label: 'High Confidence' | 'Moderate' | 'Tight';
  arrivalTimeIso: string;
  driveEtaMins: number;
  signals: {
    currentOpen: number;
    expiringBeforeArrival: number;
    leavingSoonPings: number;
    historicalFreePct: number;
  };
}

export interface ParkingLot {
  id: string;
  placeId: string;
  name: string;
  address: string;
  location: LatLngLiteral;
  // Feature 2: Dual-Coordinate Doorstep ETA (Vehicle Entry Gate + Pedestrian Exit Gate)
  entryGateLocation: LatLngLiteral;
  pedestrianExitLocation: LatLngLiteral;
  entryGateLabel: string;
  pedestrianExitLabel: string;
  category: LotCategory;
  hostName: string;
  accessType: AccessType;
  baseHourlyRate: number;
  dynamicHourlyRate: number;
  pricingLabel: string;
  pricingDeltaPct: number;
  isFlashDeadHour?: boolean;
  isOnline?: boolean; // Feature 4: Micro-Shopfront "Go Online Like Uber" state
  rating?: number;
  cameraFeedId: string;
  evChargers: EvChargerSpec[];
  bays: ParkingBay[];
  predictedOccupancy: [number, number, number, number]; // Now, +15m, +30m, +45m (%)
  arrivalForecast?: ArrivalForecast;
  isCustomP2P?: boolean;
}

export interface RouteMetrics {
  driveDistanceMeters: number | null;
  driveDurationMillis: number | null;
  walkDistanceMeters: number | null;
  walkDurationMillis: number | null;
  totalDoorstepMins: number | null;
  loading: boolean;
  error: string | null;
}

export interface Booking {
  id: string;
  lotId: string;
  lotName: string;
  lotAddress: string;
  bayId: string;
  bayCode: string;
  vehicleFootprint: VehicleFootprint;
  state: BookingState;
  qrCodeToken: string;
  otpCode: string;
  vehiclePlate: string;
  sessionAlias: string;
  hourlyRate: number;
  bookedHours: number;
  createdAt: number;
  holdExpiresAt: number;
  trafficBufferMins: number;
  checkedInAt?: number;
  expectedExitAt?: number;
  graceMinutes: number;
  overstayMinutes: number;
  overstayFee: number;
  baseTotal: number;
  totalDue: number;
  leavingSoonSignaled: boolean;
  karmaEarned: number;
  onTimeBonusEarned: number;
  exitMethod?: 'qr_scan' | 'gps_geofence';
  isEvSession: boolean;
  chargerKw: number;
  chargerPlug?: EvPlugType | null;
  reroutedFromLotName?: string;
}

// Feature 1: Driver-to-Driver "Spot Relay" Marketplace (P2P Departure Bidding)
export interface SpotRelayListing {
  id: string;
  lotId: string;
  lotName: string;
  bayCode: string;
  location: LatLngLiteral;
  departingAlias: string;
  vehicleFootprint: VehicleFootprint;
  rewardCreditsInr: number;
  leavingAt: number; // epoch ms countdown
  status: 'open' | 'claimed' | 'completed';
  claimedByAlias?: string;
  gpsVerifiedMeters?: number;
}

// Feature 3: Privacy-First "Blocked Car" Instant Plate Relay
export interface BlockedCarAlert {
  id: string;
  maskedPlate: string;
  ownerSessionAlias: string;
  reporterAlias: string;
  locationNote: string;
  bridgeChannel: 'Socket.io Siren + Masked WhatsApp/Call Bridge';
  status: 'alerting' | 'acknowledged';
  etaMoveMins?: number;
  createdAt: number;
}

// Feature 6: Event & Peak-Hour "Pre-Booked Convoy" Passes (B2B2C Widget)
export interface ConvoyEvent {
  id: string;
  venueName: string;
  venueType: 'Hospital' | 'Marriage Hall' | 'Coaching Hub' | 'Concert / Event';
  city: string;
  eventDateLabel: string;
  rateInr: number;
  waves: Array<{
    waveId: string;
    label: string;
    window: string;
    capacity: number;
    booked: number;
  }>;
}

export interface ConvoyPass {
  id: string;
  eventId: string;
  venueName: string;
  attendeeName: string;
  vehiclePlate: string;
  waveLabel: string;
  arrivalWindow: string;
  assignedLotName: string;
  qrToken: string;
  otpCode: string;
  amountInr: number;
  createdAt: number;
}

export interface DriverWallet {
  driverId: string;
  walletCredits: number;
  karmaPoints: number;
  onTimeStreak: number;
  totalCashbackEarned: number;
  penaltyPoolBalance: number;
}

export interface DeadHourWorkerStatus {
  enabled: boolean;
  thresholdPct: number;
  flashDiscountPct: number;
  intervalMinutes: number;
  lastRunAt: number;
  nextRunAt: number;
  activeFlashCount: number;
}

export interface PricingPolicy {
  dynamicEnabled: boolean;
  idleDiscountPct: number;
  deadHourThresholdPct: number;
  deadHourDiscountPct: number;
  surgeThresholdPct: number;
  surgeMarkupPct: number;
  evBundlePerHour: number;
}

export interface VisionDetectionBay {
  bayCode: string;
  status: 'free' | 'occupied';
  vehicleType: string;
  plateHint: string;
  confidence: number;
  bbox: [number, number, number, number];
}

export interface VisionAnalysisResult {
  feedId: string;
  feedLabel: string;
  totalBays: number;
  freeCount: number;
  occupiedCount: number;
  inferenceMs: number;
  summary: string;
  bays: VisionDetectionBay[];
  analyzedAt: number;
}

export interface RevenueEntry {
  id: string;
  timestamp: number;
  lotName: string;
  bayCode: string;
  plate: string;
  durationLabel: string;
  baseAmount: number;
  overstayAmount: number;
  cashbackBonus: number;
  totalAmount: number;
  status: 'settled' | 'active' | 'held';
}

export interface RealtimeToastEvent {
  id: string;
  kind: 'cashback' | 'slot_locked' | 'flash_discount' | 'leaving_soon' | 'relay' | 'blocked_car' | 'reroute';
  title: string;
  message: string;
  amountInr?: number;
  timestamp: number;
}

export interface GeminiToolExecution {
  toolName: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  status: 'ok' | 'error';
}

export interface GeminiUiAction {
  type:
    | 'select_lot'
    | 'booking_created'
    | 'relay_created'
    | 'blocked_alert_created'
    | 'convoy_booked'
    | 'switch_city'
    | 'apply_filter'
    | 'pricing_updated'
    | 'dead_hour_swept'
    | 'microhost_toggled'
    | 'navigate_tab';
  payload: Record<string, unknown>;
}

export interface GeminiChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  toolExecutions?: GeminiToolExecution[];
  timestamp: number;
}

export interface GeminiParkingPrediction {
  destinationName: string;
  generatedAt: number;
  surgeRisk: 'Low' | 'Moderate' | 'High' | 'Peak';
  bestArrivalWindow: string;
  recommendedLotId: string;
  recommendedLotName: string;
  recommendedAction: string;
  summary: string;
  estimatedSavingsInr: number;
  timeline: Array<{
    offsetLabel: string;
    predictedOccupancyPct: number;
    predictedRateInr: number;
    confidencePct: number;
  }>;
  keySignals: string[];
}

