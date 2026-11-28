import crypto from 'node:crypto';
import { MongoClient, type Collection, type Db } from 'mongodb';

export type VehicleFootprint = 'Compact' | '2W' | 'SUV' | 'Leftover-Nook';
export type EvPlugType = 'Type 2 AC' | 'CCS2 DC Fast' | '15A Domestic';
export type UserRole = 'guest' | 'driver' | 'host';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
  role: 'driver' | 'host';
  vehiclePlate: string;
  businessName?: string;
  sessionAlias: string;
  createdAt: number;
}

export interface StoredSession {
  token: string;
  userId: string;
  name: string;
  email?: string;
  role: UserRole;
  vehiclePlate: string;
  businessName?: string;
  sessionAlias: string;
  createdAt: number;
  expiresAt: Date;
}

export interface StoredEvCharger {
  plugType: EvPlugType;
  powerKw: number;
  bundledRateInr: number;
  totalCount: number;
  availableCount: number;
  isMicroHost?: boolean;
}

export interface StoredBooking {
  id: string;
  bookingId: string;
  lotId: string;
  lotName: string;
  lotAddress: string;
  bayId: string;
  bayCode: string;
  vehicleFootprint: VehicleFootprint;
  vehiclePlate: string;
  sessionAlias: string;
  hourlyRate: number;
  bookedHours: number;
  isEvSession: boolean;
  chargerKw: number;
  chargerPlug: EvPlugType | null;
  state: 'held' | 'occupied' | 'overstay' | 'completed' | 'expired';
  qrCodeToken: string;
  otpCode: string;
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
  reroutedFromLotName?: string;
}

export interface StoredBayLock {
  lockKey: string;
  lotId: string;
  bayId: string;
  bayCode: string;
  status: 'AVAILABLE' | 'LOCKED' | 'OCCUPIED';
  bookingId: string | null;
  lockedUntil: number;
  expiresAt: Date;
}

export interface StoredP2PLot {
  id: string;
  placeId: string;
  name: string;
  address: string;
  location: { lat: number; lng: number };
  entryGateLocation: { lat: number; lng: number };
  pedestrianExitLocation: { lat: number; lng: number };
  entryGateLabel: string;
  pedestrianExitLabel: string;
  geo: { type: 'Point'; coordinates: [number, number] };
  entryGateGeo: { type: 'Point'; coordinates: [number, number] };
  pedestrianExitGeo: { type: 'Point'; coordinates: [number, number] };
  category: 'commercial' | 'p2p_driveway' | 'ev_hub' | 'campus';
  hostName: string;
  accessType: 'qr_gate' | 'otp_keypad' | 'anpr_auto';
  baseHourlyRate: number;
  cameraFeedId: string;
  isOnline: boolean;
  evChargers: StoredEvCharger[];
  bays: Array<{
    id: string;
    code: string;
    lotId: string;
    status: 'available' | 'held' | 'occupied' | 'leaving_soon' | 'maintenance';
    footprint: VehicleFootprint;
    spaceNote?: string;
    isEv: boolean;
    chargerKw: number;
    chargerPlug: EvPlugType | null;
    vehiclePlate?: string;
    leavingInMins?: number;
  }>;
  predictedOccupancy: [number, number, number, number];
  isCustomP2P: boolean;
  createdAt: number;
}

export interface StoredSpotRelay {
  id: string;
  lotId: string;
  lotName: string;
  bayCode: string;
  location: { lat: number; lng: number };
  geo: { type: 'Point'; coordinates: [number, number] };
  departingAlias: string;
  vehicleFootprint: VehicleFootprint;
  rewardCreditsInr: number;
  leavingAt: number;
  status: 'open' | 'claimed' | 'completed';
  claimedByAlias?: string;
  gpsVerifiedMeters?: number;
  createdAt: number;
}

export interface StoredBlockedAlert {
  id: string;
  plateHash: string; // Stored hashed/normalized for privacy-safe lookup
  maskedPlate: string;
  ownerSessionAlias: string;
  reporterAlias: string;
  locationNote: string;
  bridgeChannel: 'Socket.io Siren + Masked WhatsApp/Call Bridge';
  status: 'alerting' | 'acknowledged';
  etaMoveMins?: number;
  createdAt: number;
}

export interface StoredConvoyEvent {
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

export interface StoredConvoyPass {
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

export interface StoredPricingPolicy {
  key: 'global';
  dynamicEnabled: boolean;
  idleDiscountPct: number;
  deadHourThresholdPct: number;
  deadHourDiscountPct: number;
  surgeThresholdPct: number;
  surgeMarkupPct: number;
  evBundlePerHour: number;
}

export interface StoredDriverWallet {
  driverId: string;
  walletCredits: number;
  karmaPoints: number;
  onTimeStreak: number;
  totalCashbackEarned: number;
}

export interface DriverWalletWithPool extends StoredDriverWallet {
  penaltyPoolBalance: number;
}

export interface StoredPenaltyPool {
  key: 'global_pool';
  balance: number;
  totalCollected: number;
  totalDistributed: number;
}

export interface HistoricalCurveDoc {
  key: string;
  category: 'commercial' | 'p2p_driveway' | 'ev_hub' | 'campus';
  dayOfWeek: number;
  hourlyOccupancyPct: number[];
}

export const DEFAULT_POLICY_INR: StoredPricingPolicy = {
  key: 'global',
  dynamicEnabled: true,
  idleDiscountPct: 20,
  deadHourThresholdPct: 30,
  deadHourDiscountPct: 40,
  surgeThresholdPct: 80,
  surgeMarkupPct: 25,
  evBundlePerHour: 35,
};

function buildSeedHistoricalCurves(): HistoricalCurveDoc[] {
  const baseByCategory: Record<HistoricalCurveDoc['category'], number[]> = {
    commercial: [14, 10, 8, 8, 12, 18, 28, 44, 66, 82, 88, 84, 79, 76, 68, 62, 74, 86, 91, 85, 70, 52, 34, 22],
    ev_hub: [18, 14, 12, 12, 15, 22, 32, 48, 64, 76, 80, 78, 72, 68, 60, 58, 72, 84, 88, 80, 66, 48, 32, 24],
    p2p_driveway: [22, 18, 16, 15, 16, 20, 26, 36, 48, 56, 54, 46, 40, 38, 34, 38, 52, 64, 70, 62, 48, 36, 28, 24],
    campus: [10, 8, 6, 6, 10, 18, 36, 62, 84, 92, 90, 86, 80, 78, 74, 68, 56, 42, 30, 22, 18, 14, 12, 10],
  };

  const docs: HistoricalCurveDoc[] = [];
  const categories: HistoricalCurveDoc['category'][] = ['commercial', 'ev_hub', 'p2p_driveway', 'campus'];

  for (const category of categories) {
    for (let dow = 0; dow < 7; dow++) {
      const isWeekend = dow === 0 || dow === 6;
      const curve = baseByCategory[category].map((val, hr) => {
        if (category === 'campus' && isWeekend) return Math.max(8, Math.round(val * 0.35));
        if (category === 'commercial' && isWeekend && hr >= 11 && hr <= 21) {
          return Math.min(96, Math.round(val * 1.1));
        }
        return val;
      });
      docs.push({ key: `${category}:${dow}`, category, dayOfWeek: dow, hourlyOccupancyPct: curve });
    }
  }
  return docs;
}

function buildSeedConvoyEvents(): StoredConvoyEvent[] {
  return [
    {
      id: 'convoy-hospital-bhilai',
      venueName: 'Sector-9 Hospital & OPD Block',
      venueType: 'Hospital',
      city: 'Bhilai / Durg',
      eventDateLabel: 'Daily OPD Peak · Staggered Arrival',
      rateInr: 40,
      waves: [
        { waveId: 'w1', label: 'Wave A · OPD Morning', window: '09:30 – 09:45 AM', capacity: 25, booked: 14 },
        { waveId: 'w2', label: 'Wave B · Specialist Slot', window: '10:00 – 10:15 AM', capacity: 25, booked: 9 },
        { waveId: 'w3', label: 'Wave C · Afternoon', window: '11:30 – 11:45 AM', capacity: 25, booked: 6 },
      ],
    },
    {
      id: 'convoy-banquet-raipur',
      venueName: 'Grand Celebration Marriage Lawn',
      venueType: 'Marriage Hall',
      city: 'Bhilai / Raipur',
      eventDateLabel: 'Tonight · 120-Car Staggered Convoy',
      rateInr: 60,
      waves: [
        { waveId: 'w1', label: 'Wave A · Baraat Early', window: '07:00 – 07:15 PM', capacity: 40, booked: 28 },
        { waveId: 'w2', label: 'Wave B · Reception Main', window: '07:30 – 07:45 PM', capacity: 40, booked: 19 },
        { waveId: 'w3', label: 'Wave C · Dinner Arrival', window: '08:00 – 08:15 PM', capacity: 40, booked: 11 },
      ],
    },
    {
      id: 'convoy-coaching-hub',
      venueName: 'Civic Centre Coaching & Exam Hub',
      venueType: 'Coaching Hub',
      city: 'Bhilai / Bengaluru',
      eventDateLabel: 'Weekend Mock Test · Zero Street Jam',
      rateInr: 25,
      waves: [
        { waveId: 'w1', label: 'Wave A · Batch 1', window: '08:15 – 08:25 AM', capacity: 35, booked: 21 },
        { waveId: 'w2', label: 'Wave B · Batch 2', window: '08:30 – 08:40 AM', capacity: 35, booked: 12 },
        { waveId: 'w3', label: 'Wave C · Parent Pickup', window: '12:10 – 12:25 PM', capacity: 35, booked: 7 },
      ],
    },
  ];
}

export function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { salt: usedSalt, hash: derived };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashPlate(plate: string): string {
  const normalized = plate.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function maskPlate(plate: string): string {
  const clean = plate.trim().toUpperCase();
  if (clean.length <= 4) return clean;
  const start = clean.slice(0, 5);
  const end = clean.slice(-4);
  return `${start}••${end}`;
}

function buildSeedCustomLots(now: number): StoredP2PLot[] {
  return [
    {
      id: 'micro-clinic-bhilai',
      placeId: 'micro-clinic-bhilai',
      name: 'Civic Centre Clinic Forecourt & 15A EV',
      address: 'Civic Centre Main Market, Bhilai, Chhattisgarh',
      location: { lat: 21.1944, lng: 81.3516 },
      entryGateLocation: { lat: 21.1941, lng: 81.3512 },
      pedestrianExitLocation: { lat: 21.1947, lng: 81.352 },
      entryGateLabel: 'Main Market Gate Apron',
      pedestrianExitLabel: 'Pharmacy Walk Exit',
      geo: { type: 'Point', coordinates: [81.3516, 21.1944] },
      entryGateGeo: { type: 'Point', coordinates: [81.3512, 21.1941] },
      pedestrianExitGeo: { type: 'Point', coordinates: [81.352, 21.1947] },
      category: 'p2p_driveway',
      hostName: 'Dr. Ananya Sharma',
      accessType: 'qr_gate',
      baseHourlyRate: 30,
      cameraFeedId: 'cam_driveway',
      isOnline: true,
      evChargers: [
        {
          plugType: '15A Domestic',
          powerKw: 3.3,
          bundledRateInr: 45,
          totalCount: 2,
          availableCount: 1,
          isMicroHost: true,
        },
      ],
      bays: [
        {
          id: 'micro-clinic-bhilai-b1',
          code: 'MS-01',
          lotId: 'micro-clinic-bhilai',
          status: 'available',
          footprint: 'Compact',
          spaceNote: 'Outdoor 15A micro-host socket',
          isEv: true,
          chargerKw: 3.3,
          chargerPlug: '15A Domestic',
        },
        {
          id: 'micro-clinic-bhilai-b2',
          code: 'MS-02',
          lotId: 'micro-clinic-bhilai',
          status: 'occupied',
          footprint: 'Compact',
          spaceNote: 'Outdoor 15A micro-host socket',
          isEv: true,
          chargerKw: 3.3,
          chargerPlug: '15A Domestic',
          vehiclePlate: 'CG-07-BC-2190',
        },
        {
          id: 'micro-clinic-bhilai-b3',
          code: 'NK-03',
          lotId: 'micro-clinic-bhilai',
          status: 'available',
          footprint: 'Leftover-Nook',
          spaceNote: 'Corner clinic apron nook',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
        },
        {
          id: 'micro-clinic-bhilai-b4',
          code: '2W-04',
          lotId: 'micro-clinic-bhilai',
          status: 'leaving_soon',
          footprint: '2W',
          spaceNote: '2-Wheeler shaded pillar gap',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
          leavingInMins: 4,
          vehiclePlate: 'CG-07-TW-8821',
        },
      ],
      predictedOccupancy: [50, 58, 64, 48],
      isCustomP2P: true,
      createdAt: now - 3 * 60 * 60 * 1000,
    },
    {
      id: 'micro-ev-plaza',
      placeId: 'micro-ev-plaza',
      name: 'Sector-6 Fast-Charge EV Plaza',
      address: 'Sector 6 Central Avenue, Bhilai, Chhattisgarh',
      location: { lat: 21.1912, lng: 81.3478 },
      entryGateLocation: { lat: 21.1909, lng: 81.3474 },
      pedestrianExitLocation: { lat: 21.1916, lng: 81.3483 },
      entryGateLabel: 'Central Ave Entry Lane',
      pedestrianExitLabel: 'Plaza Food Court Gate',
      geo: { type: 'Point', coordinates: [81.3478, 21.1912] },
      entryGateGeo: { type: 'Point', coordinates: [81.3474, 21.1909] },
      pedestrianExitGeo: { type: 'Point', coordinates: [81.3483, 21.1916] },
      category: 'ev_hub',
      hostName: 'GreenVolt Mobility',
      accessType: 'anpr_auto',
      baseHourlyRate: 45,
      cameraFeedId: 'cam_ev_hub',
      isOnline: true,
      evChargers: [
        {
          plugType: 'CCS2 DC Fast',
          powerKw: 60,
          bundledRateInr: 95,
          totalCount: 2,
          availableCount: 1,
        },
        {
          plugType: 'Type 2 AC',
          powerKw: 11,
          bundledRateInr: 80,
          totalCount: 2,
          availableCount: 1,
        },
      ],
      bays: [
        {
          id: 'micro-ev-plaza-b1',
          code: 'EV-01',
          lotId: 'micro-ev-plaza',
          status: 'available',
          footprint: 'SUV',
          spaceNote: '60kW CCS2 DC Fast bay',
          isEv: true,
          chargerKw: 60,
          chargerPlug: 'CCS2 DC Fast',
        },
        {
          id: 'micro-ev-plaza-b2',
          code: 'EV-02',
          lotId: 'micro-ev-plaza',
          status: 'available',
          footprint: 'Compact',
          spaceNote: '11kW Type 2 AC bay',
          isEv: true,
          chargerKw: 11,
          chargerPlug: 'Type 2 AC',
        },
        {
          id: 'micro-ev-plaza-b3',
          code: 'EV-03',
          lotId: 'micro-ev-plaza',
          status: 'occupied',
          footprint: 'Compact',
          spaceNote: '60kW CCS2 DC Fast bay',
          isEv: true,
          chargerKw: 60,
          chargerPlug: 'CCS2 DC Fast',
          vehiclePlate: 'CG-07-EV-4102',
        },
        {
          id: 'micro-ev-plaza-b4',
          code: 'EV-04',
          lotId: 'micro-ev-plaza',
          status: 'occupied',
          footprint: 'SUV',
          spaceNote: '11kW Type 2 AC bay',
          isEv: true,
          chargerKw: 11,
          chargerPlug: 'Type 2 AC',
          vehiclePlate: 'MH-12-EV-9041',
        },
        {
          id: 'micro-ev-plaza-b5',
          code: 'NK-05',
          lotId: 'micro-ev-plaza',
          status: 'available',
          footprint: 'Leftover-Nook',
          spaceNote: 'Side exit corner nook',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
        },
      ],
      predictedOccupancy: [40, 62, 74, 58],
      isCustomP2P: true,
      createdAt: now - 5 * 60 * 60 * 1000,
    },
    {
      id: 'micro-market-apron',
      placeId: 'micro-market-apron',
      name: 'Nehru Nagar Shopfront Apron (Flash Deal)',
      address: 'Nehru Nagar East Main Road, Bhilai, Chhattisgarh',
      location: { lat: 21.1972, lng: 81.3455 },
      entryGateLocation: { lat: 21.1969, lng: 81.3451 },
      pedestrianExitLocation: { lat: 21.1975, lng: 81.3459 },
      entryGateLabel: 'East Service Road Entry',
      pedestrianExitLabel: 'Electronics Row Walkway',
      geo: { type: 'Point', coordinates: [81.3455, 21.1972] },
      entryGateGeo: { type: 'Point', coordinates: [81.3451, 21.1969] },
      pedestrianExitGeo: { type: 'Point', coordinates: [81.3459, 21.1975] },
      category: 'p2p_driveway',
      hostName: 'Rohan Verma Electronics',
      accessType: 'otp_keypad',
      baseHourlyRate: 25,
      cameraFeedId: 'cam_garage',
      isOnline: true,
      evChargers: [],
      bays: [
        {
          id: 'micro-market-apron-b1',
          code: 'AP-01',
          lotId: 'micro-market-apron',
          status: 'available',
          footprint: 'Compact',
          spaceNote: 'Zero-hardware browser QR bay',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
        },
        {
          id: 'micro-market-apron-b2',
          code: 'AP-02',
          lotId: 'micro-market-apron',
          status: 'available',
          footprint: 'Compact',
          spaceNote: 'Zero-hardware browser QR bay',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
        },
        {
          id: 'micro-market-apron-b3',
          code: 'NK-03',
          lotId: 'micro-market-apron',
          status: 'available',
          footprint: 'Leftover-Nook',
          spaceNote: 'After-hours shopfront nook',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
        },
        {
          id: 'micro-market-apron-b4',
          code: '2W-04',
          lotId: 'micro-market-apron',
          status: 'occupied',
          footprint: '2W',
          spaceNote: '2-Wheeler side lane',
          isEv: false,
          chargerKw: 0,
          chargerPlug: null,
          vehiclePlate: 'CG-07-KL-5512',
        },
      ],
      predictedOccupancy: [25, 32, 40, 28],
      isCustomP2P: true,
      createdAt: now - 2 * 60 * 60 * 1000,
    },
  ];
}

function buildSeedBookings(now: number): StoredBooking[] {
  return [
    {
      id: 'PKP-LIVE-8841',
      bookingId: 'PKP-LIVE-8841',
      lotId: 'micro-ev-plaza',
      lotName: 'Sector-6 Fast-Charge EV Plaza',
      lotAddress: 'Sector 6 Central Avenue, Bhilai, Chhattisgarh',
      bayId: 'micro-ev-plaza-b3',
      bayCode: 'EV-03',
      vehicleFootprint: 'Compact',
      vehiclePlate: 'CG-07-EV-4102',
      sessionAlias: 'GUEST-4102',
      hourlyRate: 90,
      bookedHours: 2,
      isEvSession: true,
      chargerKw: 60,
      chargerPlug: 'CCS2 DC Fast',
      state: 'occupied',
      qrCodeToken: 'PKP-EVPLZ-EV03-8841A9',
      otpCode: '482916',
      createdAt: now - 35 * 60 * 1000,
      holdExpiresAt: now - 21 * 60 * 1000,
      trafficBufferMins: 4,
      checkedInAt: now - 28 * 60 * 1000,
      expectedExitAt: now + 92 * 60 * 1000,
      graceMinutes: 10,
      overstayMinutes: 0,
      overstayFee: 0,
      baseTotal: 180,
      totalDue: 180,
      leavingSoonSignaled: false,
      karmaEarned: 0,
      onTimeBonusEarned: 0,
    },
    {
      id: 'PKP-HIST-7721',
      bookingId: 'PKP-HIST-7721',
      lotId: 'micro-clinic-bhilai',
      lotName: 'Civic Centre Clinic Forecourt & 15A EV',
      lotAddress: 'Civic Centre Main Market, Bhilai, Chhattisgarh',
      bayId: 'micro-clinic-bhilai-b1',
      bayCode: 'MS-01',
      vehicleFootprint: 'Compact',
      vehiclePlate: 'CG-07-EV-4102',
      sessionAlias: 'GUEST-4102',
      hourlyRate: 45,
      bookedHours: 2,
      isEvSession: true,
      chargerKw: 3.3,
      chargerPlug: '15A Domestic',
      state: 'completed',
      qrCodeToken: 'PKP-CLNC-MS01-7721B2',
      otpCode: '319044',
      createdAt: now - 6 * 60 * 60 * 1000,
      holdExpiresAt: now - 5.75 * 60 * 60 * 1000,
      trafficBufferMins: 4,
      checkedInAt: now - 5.9 * 60 * 60 * 1000,
      expectedExitAt: now - 3.9 * 60 * 60 * 1000,
      graceMinutes: 10,
      overstayMinutes: 0,
      overstayFee: 0,
      baseTotal: 90,
      totalDue: 90,
      leavingSoonSignaled: true,
      karmaEarned: 15,
      onTimeBonusEarned: 20,
      exitMethod: 'qr_scan',
    },
    {
      id: 'PKP-HIST-7614',
      bookingId: 'PKP-HIST-7614',
      lotId: 'micro-market-apron',
      lotName: 'Nehru Nagar Shopfront Apron (Flash Deal)',
      lotAddress: 'Nehru Nagar East Main Road, Bhilai, Chhattisgarh',
      bayId: 'micro-market-apron-b3',
      bayCode: 'NK-03',
      vehicleFootprint: 'Leftover-Nook',
      vehiclePlate: 'KA-01-MJ-7740',
      sessionAlias: 'ANON-7740',
      hourlyRate: 20,
      bookedHours: 3,
      isEvSession: false,
      chargerKw: 0,
      chargerPlug: null,
      state: 'completed',
      qrCodeToken: 'PKP-MRKT-NK03-7614C8',
      otpCode: '758210',
      createdAt: now - 11 * 60 * 60 * 1000,
      holdExpiresAt: now - 10.75 * 60 * 60 * 1000,
      trafficBufferMins: 3,
      checkedInAt: now - 10.9 * 60 * 60 * 1000,
      expectedExitAt: now - 7.9 * 60 * 60 * 1000,
      graceMinutes: 10,
      overstayMinutes: 0,
      overstayFee: 0,
      baseTotal: 60,
      totalDue: 60,
      leavingSoonSignaled: true,
      karmaEarned: 15,
      onTimeBonusEarned: 15,
      exitMethod: 'gps_geofence',
    },
    {
      id: 'PKP-HIST-7490',
      bookingId: 'PKP-HIST-7490',
      lotId: 'micro-ev-plaza',
      lotName: 'Sector-6 Fast-Charge EV Plaza',
      lotAddress: 'Sector 6 Central Avenue, Bhilai, Chhattisgarh',
      bayId: 'micro-ev-plaza-b4',
      bayCode: 'EV-04',
      vehicleFootprint: 'SUV',
      vehiclePlate: 'MH-12-EV-9041',
      sessionAlias: 'ANON-9041',
      hourlyRate: 80,
      bookedHours: 2,
      isEvSession: true,
      chargerKw: 11,
      chargerPlug: 'Type 2 AC',
      state: 'completed',
      qrCodeToken: 'PKP-EVPLZ-EV04-7490D5',
      otpCode: '604921',
      createdAt: now - 18 * 60 * 60 * 1000,
      holdExpiresAt: now - 17.75 * 60 * 60 * 1000,
      trafficBufferMins: 5,
      checkedInAt: now - 17.9 * 60 * 60 * 1000,
      expectedExitAt: now - 15.9 * 60 * 60 * 1000,
      graceMinutes: 10,
      overstayMinutes: 24,
      overstayFee: 45,
      baseTotal: 160,
      totalDue: 205,
      leavingSoonSignaled: false,
      karmaEarned: 0,
      onTimeBonusEarned: 0,
      exitMethod: 'qr_scan',
    },
  ];
}

function buildSeedSpotRelays(now: number): StoredSpotRelay[] {
  return [
    {
      id: 'RLY-CIV04',
      lotId: 'micro-clinic-bhilai',
      lotName: 'Civic Centre Main Market Curb',
      bayCode: 'CURB-04',
      location: { lat: 21.1948, lng: 81.3519 },
      geo: { type: 'Point', coordinates: [81.3519, 21.1948] },
      departingAlias: 'ANON-4418',
      vehicleFootprint: 'Compact',
      rewardCreditsInr: 30,
      leavingAt: now + 5 * 60 * 1000,
      status: 'open',
      createdAt: now - 60 * 1000,
    },
    {
      id: 'RLY-HSP11',
      lotId: 'micro-ev-plaza',
      lotName: 'Sector-9 Hospital Gate 2 Apron',
      bayCode: 'CURB-11',
      location: { lat: 21.1904, lng: 81.3489 },
      geo: { type: 'Point', coordinates: [81.3489, 21.1904] },
      departingAlias: 'ANON-9027',
      vehicleFootprint: 'SUV',
      rewardCreditsInr: 30,
      leavingAt: now + 4 * 60 * 1000,
      status: 'claimed',
      claimedByAlias: 'GUEST-4102',
      createdAt: now - 2 * 60 * 1000,
    },
    {
      id: 'RLY-MAL07',
      lotId: 'micro-market-apron',
      lotName: 'Nehru Nagar Market Exit Lane',
      bayCode: 'CURB-07',
      location: { lat: 21.1968, lng: 81.3461 },
      geo: { type: 'Point', coordinates: [81.3461, 21.1968] },
      departingAlias: 'ANON-5183',
      vehicleFootprint: 'Leftover-Nook',
      rewardCreditsInr: 30,
      leavingAt: now + 6 * 60 * 1000,
      status: 'open',
      createdAt: now - 30 * 1000,
    },
  ];
}

function buildSeedBlockedAlerts(now: number): StoredBlockedAlert[] {
  return [
    {
      id: 'BLK-8102A',
      plateHash: hashPlate('CG-07-EV-4102'),
      maskedPlate: maskPlate('CG-07-EV-4102'),
      ownerSessionAlias: 'ANON-4821',
      reporterAlias: 'GUEST-7720',
      locationNote: 'Civic Centre Market Row · Double-parked near Gate 2',
      bridgeChannel: 'Socket.io Siren + Masked WhatsApp/Call Bridge',
      status: 'alerting',
      createdAt: now - 90 * 1000,
    },
    {
      id: 'BLK-8101B',
      plateHash: hashPlate('MH-12-AB-8839'),
      maskedPlate: maskPlate('MH-12-AB-8839'),
      ownerSessionAlias: 'ANON-7194',
      reporterAlias: 'ANON-2910',
      locationNote: 'Sector-9 Hospital OPD Exit Lane · Blocking ambulance bay',
      bridgeChannel: 'Socket.io Siren + Masked WhatsApp/Call Bridge',
      status: 'alerting',
      createdAt: now - 4 * 60 * 1000,
    },
    {
      id: 'BLK-8099C',
      plateHash: hashPlate('KA-01-MJ-2045'),
      maskedPlate: maskPlate('KA-01-MJ-2045'),
      ownerSessionAlias: 'ANON-3302',
      reporterAlias: 'GUEST-1190',
      locationNote: 'Nehru Nagar Pharmacy Front Row',
      bridgeChannel: 'Socket.io Siren + Masked WhatsApp/Call Bridge',
      status: 'acknowledged',
      etaMoveMins: 2,
      createdAt: now - 16 * 60 * 1000,
    },
  ];
}

function buildSeedConvoyPasses(now: number): StoredConvoyPass[] {
  return [
    {
      id: 'CNV-9401A',
      eventId: 'convoy-hospital-bhilai',
      venueName: 'Sector-9 Hospital & OPD Block',
      attendeeName: 'Aarav Deshmukh',
      vehiclePlate: 'CG-07-EV-4102',
      waveLabel: 'Wave A · OPD Morning',
      arrivalWindow: '09:30 – 09:45 AM',
      assignedLotName: 'Civic Centre Clinic Forecourt & 15A EV',
      qrToken: 'CNV-HOSP-W1-9401A',
      otpCode: '514820',
      amountInr: 40,
      createdAt: now - 45 * 60 * 1000,
    },
    {
      id: 'CNV-9388B',
      eventId: 'convoy-banquet-raipur',
      venueName: 'Grand Celebration Marriage Lawn',
      attendeeName: 'Priya Nair',
      vehiclePlate: 'CG-04-HN-6120',
      waveLabel: 'Wave B · Reception Main',
      arrivalWindow: '07:30 – 07:45 PM',
      assignedLotName: 'Sector-6 Fast-Charge EV Plaza',
      qrToken: 'CNV-LAWN-W2-9388B',
      otpCode: '829315',
      amountInr: 60,
      createdAt: now - 2 * 60 * 60 * 1000,
    },
  ];
}

const seedNow = Date.now();
const initialCustomLots = buildSeedCustomLots(seedNow);
const initialBookings = buildSeedBookings(seedNow);
const initialRelays = buildSeedSpotRelays(seedNow);
const initialBlockedAlerts = buildSeedBlockedAlerts(seedNow);
const initialConvoyPasses = buildSeedConvoyPasses(seedNow);

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoMode: 'mongodb' | 'memory' = 'memory';

// Clean in-memory store pre-seeded with realistic live sample data for every feature section
const memUsers = new Map<string, StoredUser>(); // keyed by lowercase email
const memSessions = new Map<string, StoredSession>(); // keyed by bearer token
const memPlateDirectory = new Map<string, string>([
  [hashPlate('CG-07-EV-4102'), 'ANON-4821'],
  [hashPlate('MH-12-AB-8839'), 'ANON-7194'],
  [hashPlate('KA-01-MJ-2045'), 'ANON-3302'],
]); // plateHash -> sessionAlias
const memBookings = new Map<string, StoredBooking>(
  initialBookings.map((b) => [b.id, b])
);
const memLocks = new Map<string, StoredBayLock>();
const memP2PLots = new Map<string, StoredP2PLot>(
  initialCustomLots.map((l) => [l.id, l])
);
const memRelays = new Map<string, StoredSpotRelay>(
  initialRelays.map((r) => [r.id, r])
);
const memBlockedAlerts: StoredBlockedAlert[] = [...initialBlockedAlerts];
const memConvoyEvents = new Map<string, StoredConvoyEvent>(
  buildSeedConvoyEvents().map((e) => [e.id, e])
);
const memConvoyPasses: StoredConvoyPass[] = [...initialConvoyPasses];
let memPolicy: StoredPricingPolicy = { ...DEFAULT_POLICY_INR };
let memWallet: StoredDriverWallet = {
  driverId: 'default-driver',
  walletCredits: 65,
  karmaPoints: 40,
  onTimeStreak: 3,
  totalCashbackEarned: 65,
};
let memPenaltyPool: StoredPenaltyPool = {
  key: 'global_pool',
  balance: 480,
  totalCollected: 720,
  totalDistributed: 240,
};
const memHistoricalCurves = new Map<string, HistoricalCurveDoc>(
  buildSeedHistoricalCurves().map((doc) => [doc.key, doc])
);

export async function initDatabase(): Promise<'mongodb' | 'memory'> {
  const rawUri = process.env.MONGODB_URI?.trim() || '';
  const uri = rawUri.replace(/^["']|["']$/g, '').trim();
  const dbName =
    (process.env.MONGODB_DB_NAME || 'parkpluse').replace(/^["']|["']$/g, '').trim() || 'parkpluse';

  const hasValidScheme = uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://');
  const hasPlaceholder =
    uri.includes('<db_user>') ||
    uri.includes('<db_password>') ||
    uri.includes('<cluster-host>') ||
    uri === 'MY_MONGODB_URI';

  if (!uri || !hasValidScheme || hasPlaceholder) {
    mongoMode = 'memory';
    console.info(
      'ParkPluse store: using in-memory store (set a valid mongodb:// or mongodb+srv:// MONGODB_URI secret to enable MongoDB persistence).'
    );
    return mongoMode;
  }

  try {
    mongoClient = new MongoClient(uri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    await mongoClient.connect();
    mongoDb = mongoClient.db(dbName);

    // Ensure 2dsphere indexes (entry gate + pedestrian exit + spot relays), unique locks, TTL sessions
    await mongoDb.collection<StoredP2PLot>('custom_lots').createIndex({ geo: '2dsphere' });
    await mongoDb.collection<StoredP2PLot>('custom_lots').createIndex({ entryGateGeo: '2dsphere' });
    await mongoDb.collection<StoredP2PLot>('custom_lots').createIndex({ pedestrianExitGeo: '2dsphere' });
    await mongoDb.collection<StoredP2PLot>('custom_lots').createIndex({ id: 1 }, { unique: true });
    await mongoDb.collection<StoredSpotRelay>('spot_relays').createIndex({ geo: '2dsphere' });
    await mongoDb.collection<StoredBooking>('bookings').createIndex({ id: 1 }, { unique: true });
    await mongoDb.collection<StoredBayLock>('bay_locks').createIndex({ lockKey: 1 }, { unique: true });
    await mongoDb.collection<StoredBayLock>('bay_locks').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await mongoDb.collection<StoredUser>('users').createIndex({ email: 1 }, { unique: true });
    await mongoDb.collection<StoredSession>('sessions').createIndex({ token: 1 }, { unique: true });
    await mongoDb.collection<StoredSession>('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await mongoDb.collection<StoredDriverWallet>('driver_wallets').createIndex({ driverId: 1 }, { unique: true });
    await mongoDb.collection<HistoricalCurveDoc>('historical_occupancy_curves').createIndex({ key: 1 }, { unique: true });

    // Seed wallet, penalty pool, curves, convoy events, and starter live demo records if empty
    await mongoDb.collection<StoredDriverWallet>('driver_wallets').updateOne(
      { driverId: 'default-driver' },
      {
        $setOnInsert: {
          driverId: 'default-driver',
          walletCredits: 65,
          karmaPoints: 40,
          onTimeStreak: 3,
          totalCashbackEarned: 65,
        },
      },
      { upsert: true }
    );
    await mongoDb.collection<StoredPenaltyPool>('penalty_pool').updateOne(
      { key: 'global_pool' },
      {
        $setOnInsert: {
          key: 'global_pool',
          balance: 480,
          totalCollected: 720,
          totalDistributed: 240,
        },
      },
      { upsert: true }
    );
    if ((await mongoDb.collection<HistoricalCurveDoc>('historical_occupancy_curves').countDocuments()) === 0) {
      await mongoDb.collection<HistoricalCurveDoc>('historical_occupancy_curves').insertMany(buildSeedHistoricalCurves());
    }
    if ((await mongoDb.collection<StoredConvoyEvent>('convoy_events').countDocuments()) === 0) {
      await mongoDb.collection<StoredConvoyEvent>('convoy_events').insertMany(buildSeedConvoyEvents());
    }
    const nowTs = Date.now();
    if ((await mongoDb.collection<StoredP2PLot>('custom_lots').countDocuments()) === 0) {
      await mongoDb.collection<StoredP2PLot>('custom_lots').insertMany(buildSeedCustomLots(nowTs));
    }
    if ((await mongoDb.collection<StoredBooking>('bookings').countDocuments()) === 0) {
      await mongoDb.collection<StoredBooking>('bookings').insertMany(buildSeedBookings(nowTs));
    }
    if ((await mongoDb.collection<StoredSpotRelay>('spot_relays').countDocuments()) === 0) {
      await mongoDb.collection<StoredSpotRelay>('spot_relays').insertMany(buildSeedSpotRelays(nowTs));
    }
    if ((await mongoDb.collection<StoredBlockedAlert>('blocked_car_alerts').countDocuments()) === 0) {
      await mongoDb.collection<StoredBlockedAlert>('blocked_car_alerts').insertMany(buildSeedBlockedAlerts(nowTs));
    }
    if ((await mongoDb.collection<StoredConvoyPass>('convoy_passes').countDocuments()) === 0) {
      await mongoDb.collection<StoredConvoyPass>('convoy_passes').insertMany(buildSeedConvoyPasses(nowTs));
    }

    mongoMode = 'mongodb';
    console.info(`ParkPluse store: connected to MongoDB database "${dbName}" with dual-2dsphere & TTL indexes.`);
    return mongoMode;
  } catch (err) {
    console.warn(
      'ParkPluse store: MongoDB unavailable, using in-memory store:',
      err instanceof Error ? err.message : String(err)
    );
    mongoDb = null;
    mongoMode = 'memory';
    return mongoMode;
  }
}

export function getStorageMode(): 'mongodb' | 'memory' {
  return mongoMode;
}

const col = <T extends object>(name: string): Collection<T> | null =>
  mongoDb ? mongoDb.collection<T>(name) : null;

// --- Authentication & Client Registration ---
export async function registerClientUser(input: {
  name: string;
  email: string;
  password: string;
  role: 'driver' | 'host';
  vehiclePlate: string;
  businessName?: string;
}): Promise<{ ok: true; user: StoredUser } | { ok: false; error: string }> {
  const email = input.email.trim().toLowerCase();
  const usersCol = col<StoredUser>('users');

  if (usersCol) {
    const existing = await usersCol.findOne({ email });
    if (existing) return { ok: false, error: 'An account with this email is already registered.' };
  } else if (memUsers.has(email)) {
    return { ok: false, error: 'An account with this email is already registered.' };
  }

  const { salt, hash } = hashPassword(input.password);
  const aliasSuffix = crypto.randomInt(1000, 9999);
  const user: StoredUser = {
    id: `usr-${crypto.randomBytes(6).toString('hex')}`,
    name: input.name,
    email,
    passwordSalt: salt,
    passwordHash: hash,
    role: input.role,
    vehiclePlate: input.vehiclePlate.toUpperCase(),
    businessName: input.businessName,
    sessionAlias: `ANON-${aliasSuffix}`,
    createdAt: Date.now(),
  };

  if (usersCol) {
    await usersCol.insertOne({ ...user });
  } else {
    memUsers.set(email, user);
  }
  await registerPlateAlias(user.vehiclePlate, user.sessionAlias);
  return { ok: true, user };
}

export async function authenticateClientUser(
  emailRaw: string,
  password: string
): Promise<StoredUser | null> {
  const email = emailRaw.trim().toLowerCase();
  const usersCol = col<StoredUser>('users');
  const user = usersCol
    ? await usersCol.findOne({ email }, { projection: { _id: 0 } })
    : memUsers.get(email) ?? null;

  if (!user) return null;
  const valid = verifyPassword(password, user.passwordSalt, user.passwordHash);
  return valid ? user : null;
}

export async function createSessionRecord(payload: {
  userId: string;
  name: string;
  email?: string;
  role: UserRole;
  vehiclePlate: string;
  businessName?: string;
  sessionAlias: string;
}): Promise<StoredSession> {
  const token = crypto.randomBytes(32).toString('hex');
  const session: StoredSession = {
    token,
    ...payload,
    createdAt: Date.now(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  };

  const sessionsCol = col<StoredSession>('sessions');
  if (sessionsCol) {
    await sessionsCol.insertOne({ ...session });
  } else {
    memSessions.set(token, session);
  }
  await registerPlateAlias(payload.vehiclePlate, payload.sessionAlias);
  return session;
}

export async function getSessionByToken(token: string): Promise<StoredSession | null> {
  if (!token || typeof token !== 'string') return null;
  const sessionsCol = col<StoredSession>('sessions');
  if (sessionsCol) {
    const found = await sessionsCol.findOne(
      { token, expiresAt: { $gt: new Date() } },
      { projection: { _id: 0 } }
    );
    return found ?? null;
  }
  const mem = memSessions.get(token);
  if (!mem || mem.expiresAt.getTime() <= Date.now()) {
    memSessions.delete(token);
    return null;
  }
  return mem;
}

export async function deleteSessionByToken(token: string): Promise<void> {
  const sessionsCol = col<StoredSession>('sessions');
  if (sessionsCol) {
    await sessionsCol.deleteOne({ token });
    return;
  }
  memSessions.delete(token);
}

// --- Privacy-First Plate -> Anonymized Session Alias Directory ---
export async function registerPlateAlias(plate: string, sessionAlias: string): Promise<void> {
  const pHash = hashPlate(plate);
  const dirCol = col<{ plateHash: string; sessionAlias: string; updatedAt: number }>('plate_aliases');
  if (dirCol) {
    await dirCol.updateOne(
      { plateHash: pHash },
      { $set: { plateHash: pHash, sessionAlias, updatedAt: Date.now() } },
      { upsert: true }
    );
    return;
  }
  memPlateDirectory.set(pHash, sessionAlias);
}

export async function lookupPlateSessionAlias(plate: string): Promise<string> {
  const pHash = hashPlate(plate);
  const dirCol = col<{ plateHash: string; sessionAlias: string }>('plate_aliases');
  if (dirCol) {
    const found = await dirCol.findOne({ plateHash: pHash }, { projection: { _id: 0 } });
    if (found?.sessionAlias) return found.sessionAlias;
  } else {
    const found = memPlateDirectory.get(pHash);
    if (found) return found;
  }
  // Deterministic anonymized session alias for any registered/parked plate
  const digits = parseInt(pHash.slice(0, 4), 16) % 9000 + 1000;
  return `ANON-${digits}`;
}

export async function createBlockedCarAlert(alert: StoredBlockedAlert): Promise<StoredBlockedAlert> {
  const alertsCol = col<StoredBlockedAlert>('blocked_car_alerts');
  if (alertsCol) {
    await alertsCol.insertOne({ ...alert });
    return alert;
  }
  memBlockedAlerts.unshift(alert);
  if (memBlockedAlerts.length > 30) memBlockedAlerts.pop();
  return alert;
}

export async function listBlockedCarAlerts(): Promise<StoredBlockedAlert[]> {
  const alertsCol = col<StoredBlockedAlert>('blocked_car_alerts');
  if (alertsCol) {
    return alertsCol.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(20).toArray();
  }
  return memBlockedAlerts.slice(0, 20);
}

export async function acknowledgeBlockedCarAlert(
  id: string,
  etaMoveMins = 2
): Promise<StoredBlockedAlert | null> {
  const alertsCol = col<StoredBlockedAlert>('blocked_car_alerts');
  if (alertsCol) {
    const updated = await alertsCol.findOneAndUpdate(
      { id },
      { $set: { status: 'acknowledged', etaMoveMins } },
      { returnDocument: 'after', projection: { _id: 0 } }
    );
    return updated ?? null;
  }
  const found = memBlockedAlerts.find((a) => a.id === id);
  if (!found) return null;
  found.status = 'acknowledged';
  found.etaMoveMins = etaMoveMins;
  return found;
}

// --- Driver-to-Driver Spot Relay Marketplace ---
export async function createSpotRelay(relay: StoredSpotRelay): Promise<StoredSpotRelay> {
  const relaysCol = col<StoredSpotRelay>('spot_relays');
  if (relaysCol) {
    await relaysCol.insertOne({ ...relay });
    return relay;
  }
  memRelays.set(relay.id, relay);
  return relay;
}

export async function listActiveSpotRelays(): Promise<StoredSpotRelay[]> {
  const cutoff = Date.now() - 10 * 60 * 1000;
  const relaysCol = col<StoredSpotRelay>('spot_relays');
  if (relaysCol) {
    return relaysCol
      .find({ status: { $in: ['open', 'claimed'] }, leavingAt: { $gt: cutoff } }, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
  }
  return Array.from(memRelays.values())
    .filter((r) => (r.status === 'open' || r.status === 'claimed') && r.leavingAt > cutoff)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function claimSpotRelay(
  id: string,
  claimedByAlias: string
): Promise<StoredSpotRelay | null> {
  const relaysCol = col<StoredSpotRelay>('spot_relays');
  if (relaysCol) {
    const updated = await relaysCol.findOneAndUpdate(
      { id, status: 'open' },
      { $set: { status: 'claimed', claimedByAlias } },
      { returnDocument: 'after', projection: { _id: 0 } }
    );
    return updated ?? null;
  }
  const found = memRelays.get(id);
  if (!found || found.status !== 'open') return null;
  found.status = 'claimed';
  found.claimedByAlias = claimedByAlias;
  return found;
}

export async function completeSpotRelayHandover(
  id: string,
  gpsVerifiedMeters: number
): Promise<StoredSpotRelay | null> {
  const relaysCol = col<StoredSpotRelay>('spot_relays');
  if (relaysCol) {
    const updated = await relaysCol.findOneAndUpdate(
      { id, status: { $in: ['open', 'claimed'] } },
      { $set: { status: 'completed', gpsVerifiedMeters } },
      { returnDocument: 'after', projection: { _id: 0 } }
    );
    return updated ?? null;
  }
  const found = memRelays.get(id);
  if (!found || found.status === 'completed') return null;
  found.status = 'completed';
  found.gpsVerifiedMeters = gpsVerifiedMeters;
  return found;
}

// --- Convoy B2B2C Events & Passes ---
export async function listConvoyEvents(): Promise<StoredConvoyEvent[]> {
  const eventsCol = col<StoredConvoyEvent>('convoy_events');
  if (eventsCol) {
    return eventsCol.find({}, { projection: { _id: 0 } }).toArray();
  }
  return Array.from(memConvoyEvents.values());
}

export async function listConvoyPasses(): Promise<StoredConvoyPass[]> {
  const passCol = col<StoredConvoyPass>('convoy_passes');
  if (passCol) {
    return passCol.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(20).toArray();
  }
  return memConvoyPasses.slice(0, 20);
}

export async function reserveConvoyWave(input: {
  eventId: string;
  waveId: string;
  attendeeName: string;
  vehiclePlate: string;
  assignedLotName: string;
}): Promise<{ ok: true; pass: StoredConvoyPass; events: StoredConvoyEvent[] } | { ok: false; error: string }> {
  const events = await listConvoyEvents();
  const event = events.find((e) => e.id === input.eventId);
  if (!event) return { ok: false, error: 'Selected event not found.' };
  const wave = event.waves.find((w) => w.waveId === input.waveId);
  if (!wave) return { ok: false, error: 'Selected arrival wave not found.' };
  if (wave.booked >= wave.capacity) return { ok: false, error: 'This staggered arrival wave is full.' };

  wave.booked += 1;
  const eventsCol = col<StoredConvoyEvent>('convoy_events');
  if (eventsCol) {
    await eventsCol.updateOne({ id: event.id }, { $set: { waves: event.waves } });
  } else {
    memConvoyEvents.set(event.id, event);
  }

  const pass: StoredConvoyPass = {
    id: `CNV-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    eventId: event.id,
    venueName: event.venueName,
    attendeeName: input.attendeeName,
    vehiclePlate: input.vehiclePlate.toUpperCase(),
    waveLabel: wave.label,
    arrivalWindow: wave.window,
    assignedLotName: input.assignedLotName,
    qrToken: `PKP-CONVOY-${event.id.slice(0, 6).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    otpCode: String(crypto.randomInt(100000, 999999)),
    amountInr: event.rateInr,
    createdAt: Date.now(),
  };

  const passCol = col<StoredConvoyPass>('convoy_passes');
  if (passCol) {
    await passCol.insertOne({ ...pass });
  } else {
    memConvoyPasses.unshift(pass);
  }

  return { ok: true, pass, events: await listConvoyEvents() };
}

// --- Atomic Bay Locks & Bookings ---
export async function pruneExpiredHolds(): Promise<StoredBooking[]> {
  const now = Date.now();
  const expiredRecords: StoredBooking[] = [];
  const bookingsCol = col<StoredBooking>('bookings');
  const locksCol = col<StoredBayLock>('bay_locks');

  if (bookingsCol && locksCol) {
    const expired = await bookingsCol
      .find({ state: 'held', holdExpiresAt: { $lte: now } }, { projection: { _id: 0 } })
      .toArray();
    for (const b of expired) {
      await bookingsCol.updateOne({ id: b.id }, { $set: { state: 'expired' } });
      await locksCol.updateOne(
        { lockKey: `${b.lotId}::${b.bayId}`, bookingId: b.id },
        { $set: { status: 'AVAILABLE', bookingId: null, lockedUntil: 0, expiresAt: new Date(now + 60_000) } }
      );
      expiredRecords.push({ ...b, state: 'expired' });
    }
    return expiredRecords;
  }

  for (const [id, b] of memBookings.entries()) {
    if (b.state === 'held' && b.holdExpiresAt <= now) {
      b.state = 'expired';
      const lockKey = `${b.lotId}::${b.bayId}`;
      const existingLock = memLocks.get(lockKey);
      if (existingLock && existingLock.bookingId === id) {
        memLocks.delete(lockKey);
      }
      expiredRecords.push({ ...b });
    }
  }
  return expiredRecords;
}

export async function listActiveLocks(): Promise<StoredBayLock[]> {
  await pruneExpiredHolds();
  const now = Date.now();
  const locksCol = col<StoredBayLock>('bay_locks');
  if (locksCol) {
    return locksCol
      .find({ status: { $in: ['LOCKED', 'OCCUPIED'] }, lockedUntil: { $gt: now } }, { projection: { _id: 0 } })
      .toArray();
  }
  return Array.from(memLocks.values()).filter(
    (l) => (l.status === 'LOCKED' || l.status === 'OCCUPIED') && l.lockedUntil > now
  );
}

export async function listAllBookings(): Promise<StoredBooking[]> {
  await pruneExpiredHolds();
  const bookingsCol = col<StoredBooking>('bookings');
  if (bookingsCol) {
    return bookingsCol.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(100).toArray();
  }
  return Array.from(memBookings.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getBookingById(id: string): Promise<StoredBooking | null> {
  await pruneExpiredHolds();
  const safeId = String(id);
  const bookingsCol = col<StoredBooking>('bookings');
  if (bookingsCol) {
    return bookingsCol.findOne({ id: safeId }, { projection: { _id: 0 } });
  }
  return memBookings.get(safeId) ?? null;
}

export async function findBookingByQrOrOtp(code: string): Promise<StoredBooking | null> {
  const clean = code.trim();
  if (!clean) return null;
  const all = await listAllBookings();
  return (
    all.find(
      (b) =>
        (b.state === 'held' || b.state === 'occupied') &&
        (b.otpCode === clean || b.qrCodeToken.toUpperCase() === clean.toUpperCase() || b.id.toUpperCase() === clean.toUpperCase())
    ) ?? null
  );
}

export async function createAtomicHold(
  record: StoredBooking
): Promise<{ ok: true; booking: StoredBooking } | { ok: false; conflictBookingId: string; lockedUntil?: number }> {
  await pruneExpiredHolds();
  const now = Date.now();
  const lockKey = `${record.lotId}::${record.bayId}`;
  const bookingsCol = col<StoredBooking>('bookings');
  const locksCol = col<StoredBayLock>('bay_locks');

  if (bookingsCol && locksCol) {
    try {
      const updated = await locksCol.findOneAndUpdate(
        {
          lockKey,
          $or: [{ status: 'AVAILABLE' }, { lockedUntil: { $lte: now } }],
        },
        {
          $set: {
            lockKey,
            lotId: record.lotId,
            bayId: record.bayId,
            bayCode: record.bayCode,
            status: 'LOCKED',
            bookingId: record.id,
            lockedUntil: record.holdExpiresAt,
            expiresAt: new Date(record.holdExpiresAt),
          },
        },
        { upsert: true, returnDocument: 'after' }
      );

      if (!updated || updated.bookingId !== record.id) {
        const existing = await locksCol.findOne({ lockKey });
        return {
          ok: false,
          conflictBookingId: existing?.bookingId || 'active-session',
          lockedUntil: existing?.lockedUntil,
        };
      }
    } catch {
      const existing = await locksCol.findOne({ lockKey });
      return {
        ok: false,
        conflictBookingId: existing?.bookingId || 'active-session',
        lockedUntil: existing?.lockedUntil,
      };
    }

    await bookingsCol.insertOne({ ...record });
    await registerPlateAlias(record.vehiclePlate, record.sessionAlias);
    return { ok: true, booking: record };
  }

  const existingLock = memLocks.get(lockKey);
  if (existingLock && existingLock.status !== 'AVAILABLE' && existingLock.lockedUntil > now) {
    return {
      ok: false,
      conflictBookingId: existingLock.bookingId || 'active-session',
      lockedUntil: existingLock.lockedUntil,
    };
  }

  memLocks.set(lockKey, {
    lockKey,
    lotId: record.lotId,
    bayId: record.bayId,
    bayCode: record.bayCode,
    status: 'LOCKED',
    bookingId: record.id,
    lockedUntil: record.holdExpiresAt,
    expiresAt: new Date(record.holdExpiresAt),
  });
  memBookings.set(record.id, record);
  await registerPlateAlias(record.vehiclePlate, record.sessionAlias);
  return { ok: true, booking: record };
}

export async function updateBookingRecord(
  record: StoredBooking,
  options?: { releaseLock?: boolean; extendLockMs?: number; lockStatus?: 'LOCKED' | 'OCCUPIED' }
): Promise<void> {
  const lockKey = `${record.lotId}::${record.bayId}`;
  const bookingsCol = col<StoredBooking>('bookings');
  const locksCol = col<StoredBayLock>('bay_locks');

  if (bookingsCol && locksCol) {
    await bookingsCol.updateOne({ id: record.id }, { $set: { ...record } });
    if (options?.releaseLock) {
      await locksCol.deleteOne({ lockKey, bookingId: record.id });
    } else if (options?.extendLockMs) {
      const nextUntil = Date.now() + options.extendLockMs;
      await locksCol.updateOne(
        { lockKey, bookingId: record.id },
        {
          $set: {
            status: options.lockStatus ?? 'OCCUPIED',
            lockedUntil: nextUntil,
            expiresAt: new Date(nextUntil),
          },
        }
      );
    }
    return;
  }

  memBookings.set(record.id, record);
  if (options?.releaseLock) {
    const existing = memLocks.get(lockKey);
    if (existing && existing.bookingId === record.id) memLocks.delete(lockKey);
  } else if (options?.extendLockMs) {
    const existing = memLocks.get(lockKey);
    const nextUntil = Date.now() + options.extendLockMs;
    if (existing && existing.bookingId === record.id) {
      memLocks.set(lockKey, {
        ...existing,
        status: options.lockStatus ?? 'OCCUPIED',
        lockedUntil: nextUntil,
        expiresAt: new Date(nextUntil),
      });
    }
  }
}

// --- Wallet & Penalty Pool ---
export async function getDriverWalletWithPool(driverId = 'default-driver'): Promise<DriverWalletWithPool> {
  const walletCol = col<StoredDriverWallet>('driver_wallets');
  const poolCol = col<StoredPenaltyPool>('penalty_pool');

  if (walletCol && poolCol) {
    const [wallet, pool] = await Promise.all([
      walletCol.findOne({ driverId }, { projection: { _id: 0 } }),
      poolCol.findOne({ key: 'global_pool' }, { projection: { _id: 0 } }),
    ]);
    return {
      driverId,
      walletCredits: wallet?.walletCredits ?? 65,
      karmaPoints: wallet?.karmaPoints ?? 40,
      onTimeStreak: wallet?.onTimeStreak ?? 3,
      totalCashbackEarned: wallet?.totalCashbackEarned ?? 65,
      penaltyPoolBalance: pool?.balance ?? 480,
    };
  }
  return { ...memWallet, penaltyPoolBalance: memPenaltyPool.balance };
}

export async function awardOnTimeCashback(
  bonusAmount: number,
  driverId = 'default-driver'
): Promise<DriverWalletWithPool> {
  const safeBonus = Math.max(0, Math.round(bonusAmount));
  const walletCol = col<StoredDriverWallet>('driver_wallets');
  const poolCol = col<StoredPenaltyPool>('penalty_pool');

  if (walletCol && poolCol) {
    const updatedWallet = await walletCol.findOneAndUpdate(
      { driverId },
      { $inc: { walletCredits: safeBonus, onTimeStreak: 1, totalCashbackEarned: safeBonus } },
      { upsert: true, returnDocument: 'after', projection: { _id: 0 } }
    );
    const updatedPool = await poolCol.findOneAndUpdate(
      { key: 'global_pool' },
      { $inc: { balance: -safeBonus, totalDistributed: safeBonus } },
      { upsert: true, returnDocument: 'after', projection: { _id: 0 } }
    );
    return {
      driverId,
      walletCredits: updatedWallet?.walletCredits ?? safeBonus,
      karmaPoints: updatedWallet?.karmaPoints ?? 40,
      onTimeStreak: updatedWallet?.onTimeStreak ?? 1,
      totalCashbackEarned: updatedWallet?.totalCashbackEarned ?? safeBonus,
      penaltyPoolBalance: Math.max(0, updatedPool?.balance ?? 0),
    };
  }

  memWallet.walletCredits += safeBonus;
  memWallet.onTimeStreak += 1;
  memWallet.totalCashbackEarned += safeBonus;
  memPenaltyPool.balance = Math.max(0, memPenaltyPool.balance - safeBonus);
  memPenaltyPool.totalDistributed += safeBonus;
  return { ...memWallet, penaltyPoolBalance: memPenaltyPool.balance };
}

export async function addKarmaCredits(karmaDelta: number, driverId = 'default-driver') {
  const delta = Math.max(0, Math.round(karmaDelta));
  const walletCol = col<StoredDriverWallet>('driver_wallets');
  if (walletCol) {
    await walletCol.updateOne(
      { driverId },
      { $inc: { karmaPoints: delta, walletCredits: delta } },
      { upsert: true }
    );
    return getDriverWalletWithPool(driverId);
  }
  memWallet.karmaPoints += delta;
  memWallet.walletCredits += delta;
  return getDriverWalletWithPool(driverId);
}

export async function fundPenaltyPoolFromOverstay(overstayFeeInr: number) {
  const contribution = Math.max(0, Math.round(overstayFeeInr * 0.4));
  if (contribution <= 0) return getDriverWalletWithPool();
  const poolCol = col<StoredPenaltyPool>('penalty_pool');
  if (poolCol) {
    await poolCol.updateOne(
      { key: 'global_pool' },
      { $inc: { balance: contribution, totalCollected: contribution } },
      { upsert: true }
    );
    return getDriverWalletWithPool();
  }
  memPenaltyPool.balance += contribution;
  memPenaltyPool.totalCollected += contribution;
  return getDriverWalletWithPool();
}

export async function getHistoricalOccupancyPct(
  category: 'commercial' | 'p2p_driveway' | 'ev_hub' | 'campus',
  targetDate: Date
): Promise<number> {
  const key = `${category}:${targetDate.getDay()}`;
  const hour = targetDate.getHours();
  const curvesCol = col<HistoricalCurveDoc>('historical_occupancy_curves');
  if (curvesCol) {
    const doc = await curvesCol.findOne({ key }, { projection: { _id: 0 } });
    if (doc && typeof doc.hourlyOccupancyPct?.[hour] === 'number') {
      return doc.hourlyOccupancyPct[hour];
    }
  }
  return memHistoricalCurves.get(key)?.hourlyOccupancyPct[hour] ?? 55;
}

export async function saveP2PLot(lot: StoredP2PLot): Promise<StoredP2PLot> {
  const lotsCol = col<StoredP2PLot>('custom_lots');
  if (lotsCol) {
    await lotsCol.updateOne({ id: lot.id }, { $set: { ...lot } }, { upsert: true });
    return lot;
  }
  memP2PLots.set(lot.id, lot);
  return lot;
}

export async function toggleMicroHostLotOnline(
  lotId: string,
  isOnline: boolean
): Promise<StoredP2PLot | null> {
  const lotsCol = col<StoredP2PLot>('custom_lots');
  if (lotsCol) {
    const updated = await lotsCol.findOneAndUpdate(
      { id: lotId },
      { $set: { isOnline } },
      { returnDocument: 'after', projection: { _id: 0 } }
    );
    return updated ?? null;
  }
  const found = memP2PLots.get(lotId);
  if (!found) return null;
  found.isOnline = isOnline;
  return found;
}

export async function listP2PLots(near?: { lat: number; lng: number; radiusMeters: number }): Promise<StoredP2PLot[]> {
  const lotsCol = col<StoredP2PLot>('custom_lots');
  if (lotsCol) {
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng) && Number.isFinite(near.radiusMeters)) {
      return lotsCol
        .find(
          {
            geo: {
              $near: {
                $geometry: { type: 'Point', coordinates: [near.lng, near.lat] },
                $maxDistance: Math.max(200, Math.min(25000, near.radiusMeters)),
              },
            },
          },
          { projection: { _id: 0 } }
        )
        .limit(50)
        .toArray();
    }
    return lotsCol.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(50).toArray();
  }
  return Array.from(memP2PLots.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getPricingPolicy(): Promise<StoredPricingPolicy> {
  const policyCol = col<StoredPricingPolicy>('pricing_policy');
  if (policyCol) {
    const found = await policyCol.findOne({ key: 'global' }, { projection: { _id: 0 } });
    return found ? { ...DEFAULT_POLICY_INR, ...found } : { ...DEFAULT_POLICY_INR };
  }
  return { ...memPolicy };
}

export async function savePricingPolicy(next: Partial<StoredPricingPolicy>): Promise<StoredPricingPolicy> {
  const current = await getPricingPolicy();
  const sanitized: StoredPricingPolicy = {
    key: 'global',
    dynamicEnabled: next.dynamicEnabled !== undefined ? Boolean(next.dynamicEnabled) : current.dynamicEnabled,
    idleDiscountPct: Math.max(5, Math.min(40, Number(next.idleDiscountPct ?? current.idleDiscountPct) || 20)),
    deadHourThresholdPct: Math.max(15, Math.min(45, Number(next.deadHourThresholdPct ?? current.deadHourThresholdPct) || 30)),
    deadHourDiscountPct: Math.max(30, Math.min(50, Number(next.deadHourDiscountPct ?? current.deadHourDiscountPct) || 40)),
    surgeThresholdPct: Math.max(65, Math.min(95, Number(next.surgeThresholdPct ?? current.surgeThresholdPct) || 80)),
    surgeMarkupPct: Math.max(10, Math.min(45, Number(next.surgeMarkupPct ?? current.surgeMarkupPct) || 25)),
    evBundlePerHour: Math.max(10, Math.min(120, Number(next.evBundlePerHour ?? current.evBundlePerHour) || 35)),
  };

  const policyCol = col<StoredPricingPolicy>('pricing_policy');
  if (policyCol) {
    await policyCol.updateOne({ key: 'global' }, { $set: sanitized }, { upsert: true });
    return sanitized;
  }
  memPolicy = sanitized;
  return sanitized;
}
