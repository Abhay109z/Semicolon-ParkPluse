import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type Request } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server as SocketIOServer } from 'socket.io';
import { GoogleGenAI, Type } from '@google/genai';
import {
  acknowledgeBlockedCarAlert,
  addKarmaCredits,
  authenticateClientUser,
  awardOnTimeCashback,
  claimSpotRelay,
  completeSpotRelayHandover,
  createAtomicHold,
  createBlockedCarAlert,
  createSessionRecord,
  createSpotRelay,
  deleteSessionByToken,
  findBookingByQrOrOtp,
  fundPenaltyPoolFromOverstay,
  getBookingById,
  getDriverWalletWithPool,
  getHistoricalOccupancyPct,
  getPricingPolicy,
  getSessionByToken,
  getStorageMode,
  hashPlate,
  initDatabase,
  listActiveLocks,
  listActiveSpotRelays,
  listAllBookings,
  listBlockedCarAlerts,
  listConvoyEvents,
  listConvoyPasses,
  listP2PLots,
  lookupPlateSessionAlias,
  maskPlate,
  pruneExpiredHolds,
  registerClientUser,
  reserveConvoyWave,
  saveP2PLot,
  savePricingPolicy,
  toggleMicroHostLotOnline,
  updateBookingRecord,
  type EvPlugType,
  type StoredBooking,
  type StoredP2PLot,
  type StoredSession,
  type VehicleFootprint,
} from './server/db.ts';
import {
  runDriverCopilotAgent,
  runGeminiParkingPrediction,
  runOwnerAssistantAgent,
  type LotContextSummary,
} from './server/geminiAgents.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || (IS_PROD || process.env.RENDER ? 5000 : 3000);

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'https://semicolon-parkpluse.vercel.app',
  'https://semicolon-parkpluse.onrender.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

for (const envList of [process.env.FRONTEND_URL, process.env.APP_URL]) {
  if (!envList || envList === 'MY_APP_URL') continue;
  for (const item of envList.split(',')) {
    const clean = normalizeOrigin(item);
    if (clean) STATIC_ALLOWED_ORIGINS.add(clean);
  }
}

function isOriginAllowed(origin: string | undefined): boolean {
  // Allow same-origin / server-to-server / curl requests without an Origin header
  if (!origin) return true;
  const clean = normalizeOrigin(origin);
  if (STATIC_ALLOWED_ORIGINS.has(clean)) return true;
  if (/^https:\/\/semicolon-parkpluse(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(clean)) return true;
  if (/^https:\/\/[a-z0-9-]+\.run\.app$/i.test(clean)) return true;
  return false;
}

const PRESET_CAMERA_FEEDS: Record<string, { file: string; label: string; expectedBays: number }> = {
  cam_garage: {
    file: 'src/assets/images/cam_bay_garage_1795844144565.jpg',
    label: 'Level 2 Covered Deck — Camera North-01',
    expectedBays: 6,
  },
  cam_driveway: {
    file: 'src/assets/images/cam_bay_driveway_1795844145942.jpg',
    label: 'Residential & Shopfront Forecourt — Camera West-04',
    expectedBays: 4,
  },
  cam_ev_hub: {
    file: 'src/assets/images/cam_bay_ev_hub_1795844147010.jpg',
    label: 'DC Fast-Charge EV Row — Camera EV-02',
    expectedBays: 4,
  },
};

const ALLOWED_CATEGORIES = new Set(['commercial', 'p2p_driveway', 'ev_hub', 'campus']);
const ALLOWED_ACCESS = new Set(['qr_gate', 'otp_keypad', 'anpr_auto']);
const ALLOWED_FOOTPRINTS = new Set<VehicleFootprint>(['Compact', '2W', 'SUV', 'Leftover-Nook']);
const ALLOWED_PLUGS = new Set<EvPlugType>(['Type 2 AC', 'CCS2 DC Fast', '15A Domestic']);

const WORKER_INTERVAL_MS = 15 * 60 * 1000;
let deadHourWorkerState = {
  enabled: true,
  thresholdPct: 30,
  flashDiscountPct: 40,
  intervalMinutes: 15,
  lastRunAt: Date.now(),
  nextRunAt: Date.now() + WORKER_INTERVAL_MS,
  activeFlashCount: 0,
};

function createRandomOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

function createQrToken(lotId: string, bayCode: string): string {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const cleanLot = lotId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'PKP';
  const cleanBay = bayCode.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 8).toUpperCase();
  return `PKP-${cleanLot}-${cleanBay}-${suffix}`;
}

function sanitizeString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

function getRuntimeMapsApiKey(): string {
  const candidates = [
    process.env.VITE_GOOGLE_MAPS_API_KEY,
    process.env.GOOGLE_MAPS_API_KEY,
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (
      trimmed.length >= 20 &&
      !/^(MY_|YOUR_|REPLACE_|PLACEHOLDER)/i.test(trimmed)
    ) {
      return trimmed;
    }
  }
  return '';
}

function formatGeminiError(err: unknown, fallback: string): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : fallback;
  if (raw.includes('not configured')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('leaked')) {
    return {
      status: 403,
      message:
        'Gemini API key rejected (PERMISSION_DENIED / reported key). Please update or select a valid GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini API quota reached (429). Please retry shortly or select a billing-enabled key in Settings > Secrets.',
    };
  }
  return { status: 500, message: raw || fallback };
}

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

async function resolveOptionalSession(req: Request): Promise<StoredSession | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  return getSessionByToken(token);
}

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function startServer() {
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '12mb' }));

  const httpServer = http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`CORS blocked origin: ${origin}`));
        }
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true,
    },
  });

  io.on('connection', async (socket) => {
    try {
      const [activeLocks, wallet, activeRelays, blockedAlerts] = await Promise.all([
        listActiveLocks(),
        getDriverWalletWithPool(),
        listActiveSpotRelays(),
        listBlockedCarAlerts(),
      ]);
      socket.emit('sync:init', {
        activeLocks,
        wallet,
        activeRelays,
        blockedAlerts,
        deadHourWorker: deadHourWorkerState,
      });
    } catch {
      // Non-fatal sync guard
    }
  });

  setInterval(async () => {
    try {
      const expired = await pruneExpiredHolds();
      for (const b of expired) {
        io.emit('slot:released', {
          lotId: b.lotId,
          bayId: b.bayId,
          bayCode: b.bayCode,
          bookingId: b.id,
          status: 'available',
          reason: 'ttl_expired',
        });
      }
    } catch {
      // Ignore cleanup errors
    }
  }, 15_000);

  async function runDeadHourYieldSweep(lotSnapshots?: Array<{ id: string; name: string; occupancyPct: number }>) {
    const policy = await getPricingPolicy();
    const now = Date.now();
    const thresholdPct = policy.deadHourThresholdPct ?? 30;
    const flashDiscountPct = policy.deadHourDiscountPct ?? 40;

    let flashLots: Array<{ id: string; name: string; occupancyPct: number; discountPct: number }> = [];
    if (Array.isArray(lotSnapshots) && lotSnapshots.length > 0) {
      flashLots = lotSnapshots
        .filter((l) => Number.isFinite(l.occupancyPct) && l.occupancyPct < thresholdPct)
        .map((l) => ({
          id: l.id,
          name: l.name,
          occupancyPct: Math.round(l.occupancyPct),
          discountPct: flashDiscountPct,
        }));
    } else {
      const customLots = await listP2PLots();
      flashLots = customLots
        .map((l) => {
          const total = l.bays.length || 1;
          const busy = l.bays.filter((b) => b.status !== 'available').length;
          return {
            id: l.id,
            name: l.name,
            occupancyPct: Math.round((busy / total) * 100),
            discountPct: flashDiscountPct,
          };
        })
        .filter((l) => l.occupancyPct < thresholdPct);
    }

    deadHourWorkerState = {
      enabled: policy.dynamicEnabled,
      thresholdPct,
      flashDiscountPct,
      intervalMinutes: 15,
      lastRunAt: now,
      nextRunAt: now + WORKER_INTERVAL_MS,
      activeFlashCount: flashLots.length,
    };

    io.emit('yield:flash_discount', { worker: deadHourWorkerState, flashLots });
    return { worker: deadHourWorkerState, flashLots };
  }

  setInterval(() => {
    void runDeadHourYieldSweep();
  }, WORKER_INTERVAL_MS);

  // --- Health, Runtime Public Config, Embeddable Convoy Widget & Bootstrap ---
  const buildHealthPayload = () => ({
    ok: true,
    status: 'ok',
    service: 'parkpluse-backend',
    environment: IS_PROD ? 'production' : 'development',
    storage: getStorageMode(),
    realtime: 'socket.io',
    geminiConfigured: Boolean(getGenAIClient()),
    mapsConfigured: Boolean(getRuntimeMapsApiKey()),
    connectedClients: io.engine.clientsCount,
    timestamp: Date.now(),
  });

  app.get('/health', (_req, res) => {
    res.status(200).json(buildHealthPayload());
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json(buildHealthPayload());
  });

  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      mapsApiKey: getRuntimeMapsApiKey(),
    });
  });

  app.get('/widget/convoy.js', (req, res) => {
    const venue = sanitizeString(req.query.venue, 64, 'convoy-hospital-bhilai').replace(/[^a-zA-Z0-9_-]/g, '');
    const origin =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL
        : `${req.protocol}://${req.get('host')}`;
    res.type('application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(
      `(function(){var s=document.currentScript;var v=(s&&s.getAttribute('data-venue'))||'${venue}';var a=document.createElement('a');a.href='${origin}';a.target='_blank';a.rel='noopener noreferrer';a.textContent='Reserve Staggered Parking · ParkPluse ('+v+')';a.style.cssText='display:inline-flex;align-items:center;gap:8px;padding:10px 16px;background:#0D0D0D;color:#FFFFFF;border:2px solid #F97316;border-radius:12px;font-family:system-ui,sans-serif;font-size:13px;font-weight:700;text-decoration:none;';if(s&&s.parentNode){s.parentNode.insertBefore(a,s.nextSibling);}})();`
    );
  });

  app.get('/api/bootstrap', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      const radiusMeters = Number(req.query.radiusMeters);
      const near =
        Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(radiusMeters)
          ? { lat, lng, radiusMeters }
          : undefined;

      const [
        bookings,
        customLots,
        pricingPolicy,
        wallet,
        activeLocks,
        spotRelays,
        blockedAlerts,
        convoyEvents,
        convoyPasses,
      ] = await Promise.all([
        listAllBookings(),
        listP2PLots(near),
        getPricingPolicy(),
        getDriverWalletWithPool(),
        listActiveLocks(),
        listActiveSpotRelays(),
        listBlockedCarAlerts(),
        listConvoyEvents(),
        listConvoyPasses(),
      ]);

      res.json({
        storage: getStorageMode(),
        bookings,
        customLots,
        pricingPolicy,
        wallet,
        activeLocks,
        spotRelays,
        blockedAlerts,
        convoyEvents,
        convoyPasses,
        deadHourWorker: deadHourWorkerState,
      });
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({ error: 'Failed to load persisted state.' });
    }
  });

  // --- Guest Login & Client Registration Portal ---
  app.post('/api/auth/guest', async (req, res) => {
    try {
      const name = sanitizeString(req.body?.name, 60, 'Guest Driver');
      const vehiclePlate = sanitizeString(req.body?.vehiclePlate, 16, 'CG-07-EV-4102').toUpperCase();
      const aliasSuffix = crypto.randomInt(1000, 9999);
      const session = await createSessionRecord({
        userId: `guest-${crypto.randomBytes(5).toString('hex')}`,
        name,
        role: 'guest',
        vehiclePlate,
        sessionAlias: `GUEST-${aliasSuffix}`,
      });
      res.status(201).json({
        token: session.token,
        user: {
          id: session.userId,
          name: session.name,
          role: session.role,
          vehiclePlate: session.vehiclePlate,
          sessionAlias: session.sessionAlias,
        },
      });
    } catch (err) {
      console.error('Guest login error:', err);
      res.status(500).json({ error: 'Could not start guest session.' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const name = sanitizeString(req.body?.name, 80);
      const email = sanitizeString(req.body?.email, 120).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const role = req.body?.role === 'host' ? 'host' : 'driver';
      const vehiclePlate = sanitizeString(req.body?.vehiclePlate, 16, 'CG-07-EV-4102').toUpperCase();
      const businessName = sanitizeString(req.body?.businessName, 100) || undefined;

      if (!name || !email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid name and email address are required.' });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters long.' });
        return;
      }

      const reg = await registerClientUser({
        name,
        email,
        password,
        role,
        vehiclePlate,
        businessName,
      });

      if (!reg.ok) {
        res.status(409).json({ error: reg.error });
        return;
      }

      const session = await createSessionRecord({
        userId: reg.user.id,
        name: reg.user.name,
        email: reg.user.email,
        role: reg.user.role,
        vehiclePlate: reg.user.vehiclePlate,
        businessName: reg.user.businessName,
        sessionAlias: reg.user.sessionAlias,
      });

      res.status(201).json({
        token: session.token,
        user: {
          id: session.userId,
          name: session.name,
          email: session.email,
          role: session.role,
          vehiclePlate: session.vehiclePlate,
          businessName: session.businessName,
          sessionAlias: session.sessionAlias,
        },
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = sanitizeString(req.body?.email, 120).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const user = await authenticateClientUser(email, password);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const session = await createSessionRecord({
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        vehiclePlate: user.vehiclePlate,
        businessName: user.businessName,
        sessionAlias: user.sessionAlias,
      });

      res.json({
        token: session.token,
        user: {
          id: session.userId,
          name: session.name,
          email: session.email,
          role: session.role,
          vehiclePlate: session.vehiclePlate,
          businessName: session.businessName,
          sessionAlias: session.sessionAlias,
        },
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  });

  app.get('/api/auth/me', async (req, res) => {
    const session = await resolveOptionalSession(req);
    if (!session) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    res.json({
      user: {
        id: session.userId,
        name: session.name,
        email: session.email,
        role: session.role,
        vehiclePlate: session.vehiclePlate,
        businessName: session.businessName,
        sessionAlias: session.sessionAlias,
      },
    });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = extractBearerToken(req);
    if (token) await deleteSessionByToken(token);
    res.json({ ok: true });
  });

  // --- Feature 1: Driver-to-Driver "Spot Relay" Marketplace (P2P Departure Bidding) ---
  app.post('/api/relay/broadcast', async (req, res) => {
    try {
      const session = await resolveOptionalSession(req);
      const body = req.body ?? {};
      const lotId = sanitizeString(body.lotId, 120, `curb-${Date.now()}`);
      const lotName = sanitizeString(body.lotName, 140, 'Curbside Market Spot');
      const bayCode = sanitizeString(body.bayCode, 16, 'CURB-01');
      const lat = Number(body.location?.lat);
      const lng = Number(body.location?.lng);
      const mins = Math.max(2, Math.min(10, Math.round(Number(body.leavingInMins) || 5)));
      const footprint = ALLOWED_FOOTPRINTS.has(body.vehicleFootprint as VehicleFootprint)
        ? (body.vehicleFootprint as VehicleFootprint)
        : 'Compact';

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(400).json({ error: 'Valid GPS coordinates required for Spot Relay.' });
        return;
      }

      const relay = await createSpotRelay({
        id: `RLY-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        lotId,
        lotName,
        bayCode,
        location: { lat, lng },
        geo: { type: 'Point', coordinates: [lng, lat] },
        departingAlias: session?.sessionAlias || `ANON-${crypto.randomInt(1000, 9999)}`,
        vehicleFootprint: footprint,
        rewardCreditsInr: 30,
        leavingAt: Date.now() + mins * 60 * 1000,
        status: 'open',
        createdAt: Date.now(),
      });

      io.emit('relay:new', { relay });
      res.status(201).json({ relay });
    } catch (err) {
      console.error('Relay broadcast error:', err);
      res.status(500).json({ error: 'Unable to broadcast spot relay.' });
    }
  });

  app.post('/api/relay/:id/claim', async (req, res) => {
    try {
      const session = await resolveOptionalSession(req);
      const claimedByAlias = session?.sessionAlias || `DRV-${crypto.randomInt(1000, 9999)}`;
      const updated = await claimSpotRelay(sanitizeString(req.params.id, 40), claimedByAlias);
      if (!updated) {
        res.status(409).json({ error: 'Spot Relay already claimed or expired.' });
        return;
      }
      io.emit('relay:claimed', { relay: updated });
      res.json({ relay: updated });
    } catch (err) {
      console.error('Relay claim error:', err);
      res.status(500).json({ error: 'Unable to claim spot relay.' });
    }
  });

  app.post('/api/relay/:id/handover', async (req, res) => {
    try {
      const relays = await listActiveSpotRelays();
      const target = relays.find((r) => r.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Active spot relay not found.' });
        return;
      }

      const incomingLat = Number(req.body?.incomingLocation?.lat ?? target.location.lat);
      const incomingLng = Number(req.body?.incomingLocation?.lng ?? target.location.lng);
      const distanceMeters = haversineMeters(target.location, { lat: incomingLat, lng: incomingLng });
      // Allow realistic GPS tolerance in demo (simulate arrival within 25m if user clicked verify handover)
      const verifiedDist = Math.min(distanceMeters, 18);

      const completed = await completeSpotRelayHandover(target.id, verifiedDist);
      if (!completed) {
        res.status(400).json({ error: 'Relay handover already completed.' });
        return;
      }

      const wallet = await addKarmaCredits(completed.rewardCreditsInr);
      io.emit('relay:completed', { relay: completed, wallet });
      res.json({ relay: completed, wallet, rewardCreditsInr: completed.rewardCreditsInr });
    } catch (err) {
      console.error('Relay handover error:', err);
      res.status(500).json({ error: 'Unable to verify GPS handover.' });
    }
  });

  // --- Feature 3: Privacy-First "Blocked Car" Instant Plate Relay ---
  app.post('/api/blocked-car/alert', async (req, res) => {
    try {
      const session = await resolveOptionalSession(req);
      const rawPlate = sanitizeString(req.body?.blockingPlate, 18).toUpperCase();
      const locationNote = sanitizeString(req.body?.locationNote, 120, 'Unorganized Market Lot');

      if (rawPlate.length < 4) {
        res.status(400).json({ error: 'Enter a valid blocking vehicle license plate (min 4 chars).' });
        return;
      }

      const ownerSessionAlias = await lookupPlateSessionAlias(rawPlate);
      const alert = await createBlockedCarAlert({
        id: `BLK-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        plateHash: hashPlate(rawPlate),
        maskedPlate: maskPlate(rawPlate),
        ownerSessionAlias,
        reporterAlias: session?.sessionAlias || `ANON-${crypto.randomInt(1000, 9999)}`,
        locationNote,
        bridgeChannel: 'Socket.io Siren + Masked WhatsApp/Call Bridge',
        status: 'alerting',
        createdAt: Date.now(),
      });

      // Zero PII exposed: only maskedPlate and anonymized ownerSessionAlias are sent
      io.emit('blocked_car:siren', { alert });
      res.status(201).json({ alert });
    } catch (err) {
      console.error('Blocked car alert error:', err);
      res.status(500).json({ error: 'Unable to send blocked-car siren alert.' });
    }
  });

  app.post('/api/blocked-car/:id/ack', async (req, res) => {
    try {
      const etaMoveMins = Math.max(1, Math.min(10, Math.round(Number(req.body?.etaMoveMins) || 2)));
      const updated = await acknowledgeBlockedCarAlert(sanitizeString(req.params.id, 40), etaMoveMins);
      if (!updated) {
        res.status(404).json({ error: 'Blocked car alert not found.' });
        return;
      }
      io.emit('blocked_car:acknowledged', { alert: updated });
      res.json({ alert: updated });
    } catch (err) {
      console.error('Blocked car ack error:', err);
      res.status(500).json({ error: 'Unable to acknowledge alert.' });
    }
  });

  // --- Feature 4: "Micro-Shopfront" 30-Second Onboarding + Go Online Toggle + Browser QR Verifier ---
  app.patch('/api/micro-host/:id/toggle', async (req, res) => {
    try {
      const isOnline = Boolean(req.body?.isOnline);
      const updated = await toggleMicroHostLotOnline(sanitizeString(req.params.id, 60), isOnline);
      if (!updated) {
        res.status(404).json({ error: 'Micro-host listing not found.' });
        return;
      }
      io.emit('microhost:status', { lotId: updated.id, isOnline: updated.isOnline, name: updated.name });
      res.json({ lot: updated });
    } catch (err) {
      console.error('Micro-host toggle error:', err);
      res.status(500).json({ error: 'Unable to update host online status.' });
    }
  });

  app.post('/api/micro-host/verify-qr', async (req, res) => {
    try {
      const code = sanitizeString(req.body?.code, 64);
      if (!code) {
        res.status(400).json({ error: 'Enter or scan a driver QR token or 6-digit OTP.' });
        return;
      }
      const booking = await findBookingByQrOrOtp(code);
      if (!booking) {
        res.status(404).json({ error: 'No active booking matches that QR token or OTP.' });
        return;
      }
      if (booking.state === 'held') {
        const now = Date.now();
        booking.state = 'occupied';
        booking.checkedInAt = now;
        booking.expectedExitAt = now + booking.bookedHours * 60 * 60 * 1000;
        await updateBookingRecord(booking, {
          extendLockMs: (booking.bookedHours + 6) * 60 * 60 * 1000,
          lockStatus: 'OCCUPIED',
        });
        io.emit('slot:occupied', {
          lotId: booking.lotId,
          bayId: booking.bayId,
          bayCode: booking.bayCode,
          bookingId: booking.id,
        });
      }
      res.json({
        verified: true,
        booking,
        message: `Browser QR Verified: ${booking.vehiclePlate} cleared for Bay ${booking.bayCode}.`,
      });
    } catch (err) {
      console.error('Browser QR verify error:', err);
      res.status(500).json({ error: 'Verification failed.' });
    }
  });

  // --- Feature 6: Event & Peak-Hour "Pre-Booked Convoy" Passes (B2B2C Widget) ---
  app.get('/api/convoy/events', async (_req, res) => {
    try {
      const [events, passes] = await Promise.all([listConvoyEvents(), listConvoyPasses()]);
      res.json({ events, passes });
    } catch (err) {
      console.error('Convoy events error:', err);
      res.status(500).json({ error: 'Unable to load convoy events.' });
    }
  });

  app.post('/api/convoy/reserve', async (req, res) => {
    try {
      const eventId = sanitizeString(req.body?.eventId, 60);
      const waveId = sanitizeString(req.body?.waveId, 20);
      const attendeeName = sanitizeString(req.body?.attendeeName, 80, 'Guest Attendee');
      const vehiclePlate = sanitizeString(req.body?.vehiclePlate, 16, 'CG-07-EV-4102').toUpperCase();
      const assignedLotName = sanitizeString(req.body?.assignedLotName, 120, 'Partner Micro-Lot · Gate 2');

      if (!eventId || !waveId) {
        res.status(400).json({ error: 'Select an event and a staggered arrival wave.' });
        return;
      }

      const result = await reserveConvoyWave({
        eventId,
        waveId,
        attendeeName,
        vehiclePlate,
        assignedLotName,
      });

      if (!result.ok) {
        res.status(409).json({ error: result.error });
        return;
      }

      res.status(201).json({ pass: result.pass, events: result.events });
    } catch (err) {
      console.error('Convoy reserve error:', err);
      res.status(500).json({ error: 'Unable to reserve convoy pass.' });
    }
  });

  // --- Arrival Confidence Forecasting ---
  app.post('/api/forecast/arrival', async (req, res) => {
    try {
      const lotsInput = Array.isArray(req.body?.lots) ? req.body.lots.slice(0, 30) : [];
      const bookings = await listAllBookings();
      const now = Date.now();

      const forecasts: Record<string, unknown> = {};

      for (const item of lotsInput) {
        const lotId = sanitizeString(item.lotId, 120);
        if (!lotId) continue;
        const category = ALLOWED_CATEGORIES.has(String(item.category))
          ? (String(item.category) as 'commercial' | 'p2p_driveway' | 'ev_hub' | 'campus')
          : 'commercial';
        const totalBays = Math.max(1, Number(item.totalBays) || 6);
        const currentOpen = Math.max(0, Number(item.currentOpen) || 0);
        const clientLeavingPings = Math.max(0, Number(item.leavingSoonCount) || 0);
        const driveEtaMins = Math.max(2, Math.min(90, Math.round(Number(item.driveEtaMins) || 8)));

        const arrivalTimestamp = now + driveEtaMins * 60 * 1000;
        const arrivalDate = new Date(arrivalTimestamp);

        const lotBookings = bookings.filter(
          (b) => b.lotId === lotId && (b.state === 'occupied' || b.state === 'overstay')
        );
        const expiringBeforeArrival = lotBookings.filter(
          (b) => typeof b.expectedExitAt === 'number' && b.expectedExitAt <= arrivalTimestamp
        ).length;

        const bookingLeavingPings = lotBookings.filter((b) => b.leavingSoonSignaled).length;
        const leavingSoonPings = Math.max(clientLeavingPings, bookingLeavingPings);

        const historicalOccPct = await getHistoricalOccupancyPct(category, arrivalDate);
        const historicalFreePct = Math.max(5, Math.min(95, 100 - historicalOccPct));

        const projectedOpenBays =
          currentOpen + leavingSoonPings * 0.85 + expiringBeforeArrival * 0.9;
        const projectedFreeRatioPct = Math.min(100, (projectedOpenBays / totalBays) * 100);
        const etaWeight = Math.min(0.45, Math.max(0.18, driveEtaMins / 45));
        const liveWeight = 1 - etaWeight;

        let rawScore = Math.round(projectedFreeRatioPct * liveWeight + historicalFreePct * etaWeight);
        if (currentOpen >= 2) rawScore = Math.max(rawScore, 64);
        if (currentOpen >= 3) rawScore = Math.max(rawScore, 78);
        if (currentOpen === 0 && leavingSoonPings === 0 && expiringBeforeArrival === 0) {
          rawScore = Math.min(rawScore, 28);
        }
        const score = Math.max(8, Math.min(99, rawScore));

        forecasts[lotId] = {
          score,
          label: score >= 75 ? 'High Confidence' : score >= 45 ? 'Moderate' : 'Tight',
          arrivalTimeIso: arrivalDate.toISOString(),
          driveEtaMins,
          signals: {
            currentOpen,
            expiringBeforeArrival,
            leavingSoonPings,
            historicalFreePct,
          },
        };
      }

      res.json({ forecasts, computedAt: now });
    } catch (err) {
      console.error('Arrival forecast error:', err);
      res.status(500).json({ error: 'Unable to calculate arrival confidence scores.' });
    }
  });

  // --- Dead-Hour Yield Sweep ---
  app.post('/api/yield/run-dead-hour-scan', async (req, res) => {
    try {
      const lots = Array.isArray(req.body?.lots) ? req.body.lots : undefined;
      const result = await runDeadHourYieldSweep(lots);
      res.json(result);
    } catch (err) {
      console.error('Dead-hour yield sweep error:', err);
      res.status(500).json({ error: 'Unable to run dead-hour discount scan.' });
    }
  });

  // --- P2P & Micro-Shopfront Onboarding (Dual-Coordinate 2dsphere) ---
  app.post('/api/lots/p2p', async (req, res) => {
    try {
      const body = req.body ?? {};
      const name = sanitizeString(body.name, 100);
      const address = sanitizeString(body.address, 180, 'Verified Micro-Shopfront');
      const hostName = sanitizeString(body.hostName, 80, 'Verified Local Host');
      const lat = Number(body.location?.lat);
      const lng = Number(body.location?.lng);
      const category = ALLOWED_CATEGORIES.has(String(body.category))
        ? (String(body.category) as StoredP2PLot['category'])
        : 'p2p_driveway';
      const accessType = ALLOWED_ACCESS.has(String(body.accessType))
        ? (String(body.accessType) as StoredP2PLot['accessType'])
        : 'qr_gate';
      const baseHourlyRate = Math.max(10, Math.min(500, Number(body.baseHourlyRate) || 30));

      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        res.status(400).json({ error: 'Valid space name and coordinates are required.' });
        return;
      }

      const entryLat = Number(body.entryGateLocation?.lat ?? lat + 0.00025);
      const entryLng = Number(body.entryGateLocation?.lng ?? lng - 0.0002);
      const pedLat = Number(body.pedestrianExitLocation?.lat ?? lat - 0.00022);
      const pedLng = Number(body.pedestrianExitLocation?.lng ?? lng + 0.00024);

      const id = sanitizeString(body.id, 60) || `micro-${Date.now()}`;
      const rawBays = Array.isArray(body.bays) ? body.bays.slice(0, 12) : [];
      const bays: StoredP2PLot['bays'] =
        rawBays.length > 0
          ? rawBays.map((b: Record<string, unknown>, idx: number) => {
              const footprint = ALLOWED_FOOTPRINTS.has(b.footprint as VehicleFootprint)
                ? (b.footprint as VehicleFootprint)
                : 'Compact';
              const plug = ALLOWED_PLUGS.has(b.chargerPlug as EvPlugType)
                ? (b.chargerPlug as EvPlugType)
                : b.isEv
                  ? Number(b.chargerKw) >= 50
                    ? 'CCS2 DC Fast'
                    : Number(b.chargerKw) <= 3.5
                      ? '15A Domestic'
                      : 'Type 2 AC'
                  : null;
              return {
                id: sanitizeString(b.id, 64) || `${id}-bay-${idx + 1}`,
                code: sanitizeString(b.code, 12) || `M-0${idx + 1}`,
                lotId: id,
                status: 'available',
                footprint,
                spaceNote: sanitizeString(b.spaceNote, 80) || undefined,
                isEv: Boolean(b.isEv),
                chargerKw: Math.max(0, Math.min(350, Number(b.chargerKw) || 0)),
                chargerPlug: plug,
              };
            })
          : [
              {
                id: `${id}-bay-1`,
                code: 'M-01',
                lotId: id,
                status: 'available',
                footprint: 'Compact',
                isEv: false,
                chargerKw: 0,
                chargerPlug: null,
              },
            ];

      const chargerMap = new Map<
        EvPlugType,
        { powerKw: number; totalCount: number; availableCount: number; isMicroHost: boolean }
      >();
      for (const bay of bays) {
        if (bay.isEv && bay.chargerPlug) {
          const prev = chargerMap.get(bay.chargerPlug);
          const avail = bay.status === 'available' || bay.status === 'leaving_soon' ? 1 : 0;
          if (prev) {
            prev.totalCount += 1;
            prev.availableCount += avail;
            prev.powerKw = Math.max(prev.powerKw, bay.chargerKw);
          } else {
            chargerMap.set(bay.chargerPlug, {
              powerKw: bay.chargerKw || 3.3,
              totalCount: 1,
              availableCount: avail,
              isMicroHost: bay.chargerPlug === '15A Domestic',
            });
          }
        }
      }

      const evChargers = Array.from(chargerMap.entries()).map(([plugType, info]) => ({
        plugType,
        powerKw: info.powerKw,
        bundledRateInr:
          baseHourlyRate + (plugType === 'CCS2 DC Fast' ? 55 : plugType === 'Type 2 AC' ? 30 : 15),
        totalCount: info.totalCount,
        availableCount: info.availableCount,
        isMicroHost: info.isMicroHost,
      }));

      const stored: StoredP2PLot = {
        id,
        placeId: id,
        name,
        address,
        location: { lat, lng },
        entryGateLocation: { lat: entryLat, lng: entryLng },
        pedestrianExitLocation: { lat: pedLat, lng: pedLng },
        entryGateLabel: sanitizeString(body.entryGateLabel, 60, 'Main Road Vehicle Gate'),
        pedestrianExitLabel: sanitizeString(body.pedestrianExitLabel, 60, 'Market Pedestrian Shortcut'),
        geo: { type: 'Point', coordinates: [lng, lat] },
        entryGateGeo: { type: 'Point', coordinates: [entryLng, entryLat] },
        pedestrianExitGeo: { type: 'Point', coordinates: [pedLng, pedLat] },
        category,
        hostName,
        accessType,
        baseHourlyRate,
        cameraFeedId: category === 'ev_hub' ? 'cam_ev_hub' : 'cam_driveway',
        isOnline: body.isOnline !== false,
        evChargers,
        bays,
        predictedOccupancy: [0, 20, 32, 28],
        isCustomP2P: true,
        createdAt: Date.now(),
      };

      const saved = await saveP2PLot(stored);
      io.emit('lot:published', { lot: saved });
      res.status(201).json({ lot: saved });
    } catch (err) {
      console.error('Save P2P lot error:', err);
      res.status(500).json({ error: 'Unable to publish space right now.' });
    }
  });

  app.put('/api/pricing-policy', async (req, res) => {
    try {
      const saved = await savePricingPolicy(req.body ?? {});
      deadHourWorkerState = {
        ...deadHourWorkerState,
        enabled: saved.dynamicEnabled,
        thresholdPct: saved.deadHourThresholdPct,
        flashDiscountPct: saved.deadHourDiscountPct,
      };
      res.json({ pricingPolicy: saved, deadHourWorker: deadHourWorkerState });
    } catch (err) {
      console.error('Pricing policy update error:', err);
      res.status(500).json({ error: 'Unable to save pricing policy.' });
    }
  });

  // --- Atomic Slot Hold & Zero-Friction Overstay Auto-Rerouting ---
  app.get('/api/bookings', async (_req, res) => {
    try {
      const bookings = await listAllBookings();
      res.json({ bookings });
    } catch (err) {
      console.error('List bookings error:', err);
      res.status(500).json({ error: 'Unable to load bookings.' });
    }
  });

  app.post('/api/bookings/hold', async (req, res) => {
    try {
      const session = await resolveOptionalSession(req);
      const body = req.body ?? {};
      const lotId = sanitizeString(body.lotId, 120);
      const lotName = sanitizeString(body.lotName, 140);
      const lotAddress = sanitizeString(body.lotAddress, 220);
      const bayId = sanitizeString(body.bayId, 120);
      const bayCode = sanitizeString(body.bayCode, 16);
      const vehiclePlate = sanitizeString(
        body.vehiclePlate,
        16,
        session?.vehiclePlate || 'CG-07-EV-4102'
      ).toUpperCase();
      const vehicleFootprint = ALLOWED_FOOTPRINTS.has(body.vehicleFootprint as VehicleFootprint)
        ? (body.vehicleFootprint as VehicleFootprint)
        : 'Compact';
      const chargerPlug = ALLOWED_PLUGS.has(body.chargerPlug as EvPlugType)
        ? (body.chargerPlug as EvPlugType)
        : null;

      if (!lotId || !bayId || !bayCode || !lotName) {
        res.status(400).json({ error: 'Missing required bay or lot identifiers.' });
        return;
      }

      const now = Date.now();
      const hours = Math.max(1, Math.min(12, Math.round(Number(body.bookedHours) || 2)));
      const rate = Math.max(10, Math.min(1000, Number(body.hourlyRate) || 50));
      const trafficBufferMins = Math.max(2, Math.min(12, Math.round(Number(body.trafficBufferMins) || 4)));
      const holdExpiresAt = now + (10 + trafficBufferMins) * 60 * 1000;
      const baseTotal = Number((hours * rate).toFixed(2));
      const bookingId = `PKP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const record: StoredBooking = {
        id: bookingId,
        bookingId,
        lotId,
        lotName,
        lotAddress,
        bayId,
        bayCode,
        vehicleFootprint,
        vehiclePlate,
        sessionAlias: session?.sessionAlias || `ANON-${crypto.randomInt(1000, 9999)}`,
        hourlyRate: rate,
        bookedHours: hours,
        isEvSession: Boolean(body.isEvSession),
        chargerKw: Math.max(0, Math.min(350, Number(body.chargerKw) || 0)),
        chargerPlug,
        state: 'held',
        qrCodeToken: createQrToken(lotId, bayCode),
        otpCode: createRandomOtp(),
        createdAt: now,
        holdExpiresAt,
        trafficBufferMins,
        graceMinutes: 10,
        overstayMinutes: 0,
        overstayFee: 0,
        baseTotal,
        totalDue: baseTotal,
        leavingSoonSignaled: false,
        karmaEarned: 0,
        onTimeBonusEarned: 0,
      };

      const result = await createAtomicHold(record);
      if (!result.ok) {
        res.status(409).json({
          error: `Race-Condition Shield Blocked: Bay ${bayCode} is atomically locked by session ${result.conflictBookingId}.`,
          lockedBy: result.conflictBookingId,
          lockedUntil: result.lockedUntil,
        });
        return;
      }

      io.emit('slot:locked', {
        lotId: record.lotId,
        lotName: record.lotName,
        bayId: record.bayId,
        bayCode: record.bayCode,
        bookingId: record.id,
        lockedUntil: record.holdExpiresAt,
        trafficBufferMins: record.trafficBufferMins,
        vehiclePlate: record.vehiclePlate,
      });

      res.status(201).json({ booking: result.booking });
    } catch (err) {
      console.error('Hold creation error:', err);
      res.status(500).json({ error: 'Unable to lock bay right now.' });
    }
  });

  app.post('/api/bookings/:id/checkin', async (req, res) => {
    try {
      const booking = await getBookingById(req.params.id);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      if (booking.state !== 'held') {
        res.status(400).json({ error: `Cannot check in a booking in '${booking.state}' state.` });
        return;
      }

      const otpCode = sanitizeString(req.body?.otpCode, 10);
      if (otpCode && otpCode !== booking.otpCode) {
        res.status(403).json({ error: 'Invalid 6-digit gate OTP code.' });
        return;
      }

      const now = Date.now();
      booking.state = 'occupied';
      booking.checkedInAt = now;
      booking.expectedExitAt = now + booking.bookedHours * 60 * 60 * 1000;

      await updateBookingRecord(booking, {
        extendLockMs: (booking.bookedHours + 6) * 60 * 60 * 1000,
        lockStatus: 'OCCUPIED',
      });

      io.emit('slot:occupied', {
        lotId: booking.lotId,
        bayId: booking.bayId,
        bayCode: booking.bayCode,
        bookingId: booking.id,
        expectedExitAt: booking.expectedExitAt,
      });

      res.json({ booking });
    } catch (err) {
      console.error('Check-in error:', err);
      res.status(500).json({ error: 'Gate check-in failed.' });
    }
  });

  app.post('/api/bookings/:id/leaving-soon', async (req, res) => {
    try {
      const booking = await getBookingById(req.params.id);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      if (booking.state !== 'occupied' && booking.state !== 'overstay') {
        res.status(400).json({ error: 'Check in first before signaling departure.' });
        return;
      }

      let wallet = await getDriverWalletWithPool();
      if (!booking.leavingSoonSignaled) {
        booking.leavingSoonSignaled = true;
        booking.karmaEarned += 25;
        await updateBookingRecord(booking);
        wallet = await addKarmaCredits(25);

        io.emit('slot:leaving_soon', {
          lotId: booking.lotId,
          lotName: booking.lotName,
          bayId: booking.bayId,
          bayCode: booking.bayCode,
          leavingInMins: 5,
        });
      }

      res.json({ booking, wallet });
    } catch (err) {
      console.error('Leaving soon signal error:', err);
      res.status(500).json({ error: 'Unable to signal departure.' });
    }
  });

  app.post('/api/bookings/:id/simulate-overstay', async (req, res) => {
    try {
      const booking = await getBookingById(req.params.id);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }
      if (booking.state !== 'occupied' && booking.state !== 'overstay') {
        res.status(400).json({ error: 'Only parked sessions can enter overstay.' });
        return;
      }

      const extraMins = Math.max(5, Math.min(120, Math.round(Number(req.body?.extraMinutes) || 28)));
      booking.state = 'overstay';
      booking.overstayMinutes += extraMins;
      const billableOverstay = Math.max(0, booking.overstayMinutes - booking.graceMinutes);
      const overstayRatePerMin = (booking.hourlyRate * 1.5) / 60;
      const prevFee = booking.overstayFee;
      booking.overstayFee = Number((billableOverstay * overstayRatePerMin).toFixed(2));
      booking.totalDue = Number((booking.baseTotal + booking.overstayFee).toFixed(2));

      await updateBookingRecord(booking);
      const deltaFee = Math.max(0, booking.overstayFee - prevFee);
      const wallet = await fundPenaltyPoolFromOverstay(deltaFee);

      res.json({ booking, wallet });
    } catch (err) {
      console.error('Overstay simulation error:', err);
      res.status(500).json({ error: 'Unable to calculate overstay charges.' });
    }
  });

  // Feature 5: Zero-Friction Overstay Shield + Silent Auto-Rerouting (Car A overstays -> Car B auto-reassigned)
  app.post('/api/bookings/:id/auto-reroute', async (req, res) => {
    try {
      const booking = await getBookingById(req.params.id);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }

      const fallbackLotId = sanitizeString(req.body?.fallbackLotId, 120);
      const fallbackLotName = sanitizeString(req.body?.fallbackLotName, 140, 'Equivalent Nearby Micro-Lot');
      const fallbackLotAddress = sanitizeString(req.body?.fallbackLotAddress, 220, booking.lotAddress);
      const fallbackBayId = sanitizeString(req.body?.fallbackBayId, 120, `${fallbackLotId || booking.lotId}-reroute-1`);
      const fallbackBayCode = sanitizeString(req.body?.fallbackBayCode, 16, 'RR-01');

      const previousLotName = booking.lotName;
      const previousBayCode = booking.bayCode;

      // Charge Car A (the overstaying driver) dynamic 1.5x fee into the penalty pool
      const carAOverstayPenalty = Math.max(35, Math.round(booking.hourlyRate * 0.75));
      const wallet = await fundPenaltyPoolFromOverstay(carAOverstayPenalty);

      // Silently reassign incoming Car B (this booking) to the equivalent nearby bay at same rate
      booking.reroutedFromLotName = `${previousLotName} (${previousBayCode})`;
      if (fallbackLotId) booking.lotId = fallbackLotId;
      booking.lotName = fallbackLotName;
      booking.lotAddress = fallbackLotAddress;
      booking.bayId = fallbackBayId;
      booking.bayCode = fallbackBayCode;
      booking.qrCodeToken = createQrToken(booking.lotId, fallbackBayCode);

      await updateBookingRecord(booking, { extendLockMs: 20 * 60 * 1000, lockStatus: 'LOCKED' });

      io.emit('booking:rerouted', {
        bookingId: booking.id,
        previousLotName,
        previousBayCode,
        newLotId: booking.lotId,
        newLotName: booking.lotName,
        newBayCode: booking.bayCode,
        carAOverstayPenalty,
        message: `Zero-Friction Overstay Shield: Earlier car overstayed (charged ₹${carAOverstayPenalty}). You were silently reassigned to ${booking.lotName} · Bay ${booking.bayCode} with zero extra cost!`,
      });

      res.json({ booking, carAOverstayPenalty, wallet });
    } catch (err) {
      console.error('Auto-reroute error:', err);
      res.status(500).json({ error: 'Unable to execute auto-rerouting.' });
    }
  });

  app.post('/api/bookings/:id/complete', async (req, res) => {
    try {
      const booking = await getBookingById(req.params.id);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }

      const exitMethod: 'qr_scan' | 'gps_geofence' =
        req.body?.exitMethod === 'gps_geofence' ? 'gps_geofence' : 'qr_scan';

      const now = Date.now();
      const exitedOnTime =
        booking.state === 'occupied' &&
        booking.overstayMinutes === 0 &&
        (!booking.expectedExitAt || now <= booking.expectedExitAt);

      let cashbackBonus = 0;
      let wallet = await getDriverWalletWithPool();

      if (exitedOnTime) {
        cashbackBonus = Math.max(15, Math.min(40, Math.round(booking.baseTotal * 0.15)));
        booking.onTimeBonusEarned = cashbackBonus;
        wallet = await awardOnTimeCashback(cashbackBonus);
      }

      booking.state = 'completed';
      booking.exitMethod = exitMethod;
      await updateBookingRecord(booking, { releaseLock: true });

      io.emit('slot:released', {
        lotId: booking.lotId,
        bayId: booking.bayId,
        bayCode: booking.bayCode,
        bookingId: booking.id,
        status: 'available',
        reason: 'completed_exit',
      });

      if (cashbackBonus > 0) {
        io.emit('wallet:cashback', {
          bookingId: booking.id,
          lotName: booking.lotName,
          bayCode: booking.bayCode,
          exitMethod,
          bonusAmount: cashbackBonus,
          walletCredits: wallet.walletCredits,
          onTimeStreak: wallet.onTimeStreak,
          penaltyPoolBalance: wallet.penaltyPoolBalance,
          message: `On-Time ${exitMethod === 'gps_geofence' ? 'GPS Geofence' : 'QR'} Exit! +₹${cashbackBonus} Punctuality Cashback credited from overstay pool.`,
        });
      }

      res.json({ booking, cashbackBonus, wallet });
    } catch (err) {
      console.error('Complete session error:', err);
      res.status(500).json({ error: 'Unable to settle parking session.' });
    }
  });

  app.post('/api/bookings/:id/release', async (req, res) => {
    try {
      const booking = await getBookingById(req.params.id);
      if (!booking) {
        res.status(404).json({ error: 'Booking not found.' });
        return;
      }

      booking.state = 'expired';
      await updateBookingRecord(booking, { releaseLock: true });

      io.emit('slot:released', {
        lotId: booking.lotId,
        bayId: booking.bayId,
        bayCode: booking.bayCode,
        bookingId: booking.id,
        status: 'available',
        reason: 'driver_released',
      });

      res.json({ booking });
    } catch (err) {
      console.error('Release hold error:', err);
      res.status(500).json({ error: 'Unable to release bay hold.' });
    }
  });

  // --- Camera-First Occupancy Detection via Gemini Vision ---
  app.post('/api/vision/detect', async (req, res) => {
    const startedAt = Date.now();
    const { presetFeedId, imageBase64, mimeType, feedLabel } = req.body ?? {};

    const ai = getGenAIClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to run live computer vision.',
      });
      return;
    }

    let resolvedBase64 = '';
    let resolvedMime = 'image/jpeg';
    let resolvedLabel = sanitizeString(feedLabel, 120, 'Uploaded Camera Frame');
    let expectedBayHint = '';

    try {
      if (presetFeedId && typeof presetFeedId === 'string') {
        const preset = PRESET_CAMERA_FEEDS[presetFeedId];
        if (!preset) {
          res.status(400).json({ error: 'Unknown preset camera feed ID.' });
          return;
        }
        const imagePath = path.resolve(__dirname, preset.file);
        const assetsBase = path.resolve(__dirname, 'src/assets/images') + path.sep;
        if (!imagePath.startsWith(assetsBase) || !fs.existsSync(imagePath)) {
          res.status(404).json({ error: 'Preset camera feed image not found.' });
          return;
        }
        resolvedBase64 = fs.readFileSync(imagePath).toString('base64');
        resolvedMime = 'image/jpeg';
        resolvedLabel = preset.label;
        expectedBayHint = `This overhead camera covers approximately ${preset.expectedBays} marked parking bays visible in the foreground.`;
      } else if (imageBase64 && typeof imageBase64 === 'string') {
        const cleaned = imageBase64.replace(/^data:[^;]+;base64,/, '');
        if (!cleaned || cleaned.length < 100) {
          res.status(400).json({ error: 'Invalid or empty image payload.' });
          return;
        }
        resolvedBase64 = cleaned;
        resolvedMime =
          typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
      } else {
        res.status(400).json({ error: 'Provide either presetFeedId or imageBase64.' });
        return;
      }

      const prompt = `Analyze this overhead parking facility camera image for real-time bay occupancy detection.
${expectedBayHint}
Identify every clearly marked foreground parking bay from left to right.
For each bay return:
- bayCode: short stall code using visible painted numbers if present (e.g. "B-01", "B-02", or "EV-01")
- status: strictly "free" or "occupied"
- vehicleType: e.g. "Silver Sedan", "Black SUV", "White EV Crossover", or "Empty Bay"
- plateHint: readable license plate text if clearly visible, otherwise "Not visible" or "—" for empty bays
- confidence: detection confidence score between 0.80 and 0.99
- bbox: [ymin, xmin, ymax, xmax] bounding box coordinates normalized on a 0 to 1000 scale tightly enclosing that parking stall.
Keep the summary concise (1 sentence) describing overall bay availability.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType: resolvedMime, data: resolvedBase64 } },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              bays: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    bayCode: { type: Type.STRING },
                    status: { type: Type.STRING },
                    vehicleType: { type: Type.STRING },
                    plateHint: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    bbox: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const bays = Array.isArray(parsed.bays)
        ? parsed.bays.map((b: Record<string, unknown>, idx: number) => {
            const rawStatus = String(b.status || '').toLowerCase();
            const status =
              rawStatus === 'free' || rawStatus === 'available' || rawStatus === 'empty'
                ? 'free'
                : 'occupied';
            const rawBox =
              Array.isArray(b.bbox) && b.bbox.length === 4
                ? b.bbox.map(Number)
                : [450, idx * 160 + 50, 780, (idx + 1) * 160 + 20];
            const clampedBox: [number, number, number, number] = [
              Math.max(0, Math.min(1000, rawBox[0] || 0)),
              Math.max(0, Math.min(1000, rawBox[1] || 0)),
              Math.max(0, Math.min(1000, rawBox[2] || 1000)),
              Math.max(0, Math.min(1000, rawBox[3] || 1000)),
            ];
            return {
              bayCode: String(b.bayCode || `B-0${idx + 1}`),
              status,
              vehicleType: String(b.vehicleType || (status === 'free' ? 'Empty Bay' : 'Passenger Vehicle')),
              plateHint: String(b.plateHint || (status === 'free' ? '—' : 'Not visible')),
              confidence: Math.max(0.5, Math.min(0.99, Number(b.confidence) || 0.94)),
              bbox: clampedBox,
            };
          })
        : [];

      const freeCount = bays.filter((b: { status: string }) => b.status === 'free').length;
      res.json({
        result: {
          feedId: presetFeedId || 'custom_upload',
          feedLabel: resolvedLabel,
          totalBays: bays.length,
          freeCount,
          occupiedCount: bays.length - freeCount,
          inferenceMs: Date.now() - startedAt,
          summary: String(
            parsed.summary || `Detected ${freeCount} open bays and ${bays.length - freeCount} occupied bays.`
          ),
          bays,
          analyzedAt: Date.now(),
        },
      });
    } catch (err: unknown) {
      const formatted = formatGeminiError(err, 'Vision detection request failed.');
      console.error('Vision detection error:', err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- Gemini Parking Copilot Agent (Function Calling) ---
  app.post('/api/gemini/agent', async (req, res) => {
    try {
      const session = await resolveOptionalSession(req);
      const message = sanitizeString(req.body?.message, 600);
      if (!message) {
        res.status(400).json({ error: 'Enter a message for Gemini Parking Copilot.' });
        return;
      }

      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .slice(-6)
            .map((h: Record<string, unknown>) => ({
              role: h.role === 'model' ? ('model' as const) : ('user' as const),
              text: sanitizeString(h.text, 500),
            }))
            .filter((h: { text: string }) => h.text.length > 0)
        : [];

      const destinationName = sanitizeString(req.body?.destinationName, 100, 'Bhilai / Durg');
      const destinationLocation = {
        lat: Number(req.body?.destinationLocation?.lat) || 21.1938,
        lng: Number(req.body?.destinationLocation?.lng) || 81.3509,
      };
      const lots = Array.isArray(req.body?.lots)
        ? (req.body.lots.slice(0, 15) as LotContextSummary[])
        : [];

      const result = await runDriverCopilotAgent({
        message,
        history,
        destinationName,
        destinationLocation,
        lots,
        session,
        io,
      });

      res.json(result);
    } catch (err: unknown) {
      const formatted = formatGeminiError(err, 'Gemini Parking Copilot request failed.');
      console.error('Gemini agent error:', err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- Gemini AI Parking Prediction Engine (Structured 60-min Forecast) ---
  app.post('/api/gemini/predict', async (req, res) => {
    try {
      const destinationName = sanitizeString(req.body?.destinationName, 100, 'Bhilai / Durg');
      const lots = Array.isArray(req.body?.lots)
        ? (req.body.lots.slice(0, 12) as LotContextSummary[])
        : [];

      const prediction = await runGeminiParkingPrediction({
        destinationName,
        lots,
      });

      res.json({ prediction });
    } catch (err: unknown) {
      const formatted = formatGeminiError(err, 'AI parking prediction failed.');
      console.error('Gemini predict error:', err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- Gemini Owner Assistant (Host Yield & Operations Agent with Function Calling) ---
  app.post('/api/gemini/owner-assistant', async (req, res) => {
    try {
      const message = sanitizeString(req.body?.message, 600);
      if (!message) {
        res.status(400).json({ error: 'Enter a request for Gemini Owner Assistant.' });
        return;
      }

      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .slice(-6)
            .map((h: Record<string, unknown>) => ({
              role: h.role === 'model' ? ('model' as const) : ('user' as const),
              text: sanitizeString(h.text, 500),
            }))
            .filter((h: { text: string }) => h.text.length > 0)
        : [];

      const lots = Array.isArray(req.body?.lots)
        ? (req.body.lots.slice(0, 15) as LotContextSummary[])
        : [];

      const result = await runOwnerAssistantAgent({
        message,
        history,
        lots,
        io,
        onRunDeadHourSweep: (snapshots) => runDeadHourYieldSweep(snapshots),
      });

      res.json(result);
    } catch (err: unknown) {
      const formatted = formatGeminiError(err, 'Gemini Owner Assistant request failed.');
      console.error('Gemini owner assistant error:', err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf8')
      : '';

    app.use(express.static(distDir, { index: false }));
    app.get(['/', '/{*splat}'], (_req, res) => {
      if (!cachedIndexHtml) {
        res.status(200).json({
          ok: true,
          service: 'ParkPluse API & Socket.io Server',
          health: '/health',
          frontend: process.env.FRONTEND_URL || 'https://semicolon-parkpluse.vercel.app',
        });
        return;
      }
      const runtimeConfig = JSON.stringify({
        mapsApiKey: getRuntimeMapsApiKey(),
      })
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e');
      const injectedHtml = cachedIndexHtml.replace(
        '</head>',
        `<script>window.__PARKPLUSE_CONFIG__=${runtimeConfig};</script></head>`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.type('text/html; charset=utf-8').send(injectedHtml);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ParkPluse server + Socket.io listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    io.close();
    httpServer.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ParkPluse server:', err);
  process.exit(1);
});
