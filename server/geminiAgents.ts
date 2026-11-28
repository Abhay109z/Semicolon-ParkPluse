import crypto from 'node:crypto';
import { GoogleGenAI, Type, type Content, type FunctionDeclaration, type Part } from '@google/genai';
import type { Server as SocketIOServer } from 'socket.io';
import {
  createAtomicHold,
  createBlockedCarAlert,
  createSpotRelay,
  findBookingByQrOrOtp,
  getDriverWalletWithPool,
  getHistoricalOccupancyPct,
  getPricingPolicy,
  hashPlate,
  listAllBookings,
  listConvoyEvents,
  listP2PLots,
  lookupPlateSessionAlias,
  maskPlate,
  reserveConvoyWave,
  savePricingPolicy,
  toggleMicroHostLotOnline,
  updateBookingRecord,
  type StoredBooking,
  type StoredSession,
} from './db.ts';

export interface LotContextSummary {
  id: string;
  name: string;
  address: string;
  category: string;
  dynamicHourlyRate: number;
  baseHourlyRate: number;
  isFlashDeadHour?: boolean;
  isOnline?: boolean;
  availableBays: number;
  totalBays: number;
  nookAvailable: number;
  evPlugs: string[];
  totalDoorstepMins: number;
  arrivalConfidence: number;
  location: { lat: number; lng: number };
  firstAvailableBay?: {
    id: string;
    code: string;
    footprint: 'Compact' | '2W' | 'SUV' | 'Leftover-Nook';
    isEv: boolean;
    chargerKw: number;
    chargerPlug: 'Type 2 AC' | 'CCS2 DC Fast' | '15A Domestic' | null;
  } | null;
}

export interface AgentToolExecution {
  toolName: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  status: 'ok' | 'error';
}

export interface AgentUiAction {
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

const CITY_COORDS: Record<string, { label: string; lat: number; lng: number }> = {
  bhilai: { label: 'Bhilai / Durg', lat: 21.1938, lng: 81.3509 },
  durg: { label: 'Bhilai / Durg', lat: 21.1938, lng: 81.3509 },
  bengaluru: { label: 'Bengaluru', lat: 12.9756, lng: 77.6066 },
  bangalore: { label: 'Bengaluru', lat: 12.9756, lng: 77.6066 },
  delhi: { label: 'New Delhi', lat: 28.6315, lng: 77.2167 },
  'new delhi': { label: 'New Delhi', lat: 28.6315, lng: 77.2167 },
  mumbai: { label: 'Mumbai', lat: 19.0653, lng: 72.8687 },
  hyderabad: { label: 'Hyderabad', lat: 17.4401, lng: 78.3489 },
  pune: { label: 'Pune', lat: 18.5204, lng: 73.8567 },
};

function createGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function makeOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

function makeQrToken(lotId: string, bayCode: string): string {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const cleanLot = lotId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'PKP';
  const cleanBay = bayCode.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 8).toUpperCase();
  return `PKP-${cleanLot}-${cleanBay}-${suffix}`;
}

function sanitizeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

// ============================================================================
// 1. GEMINI DRIVER PARKING COPILOT AGENT (FUNCTION CALLING)
// ============================================================================
const DRIVER_COPILOT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_and_rank_parking',
    description:
      'Filter and rank live nearby parking lots by Total Doorstep Time, price in INR, EV plug availability, leftover nook/2W availability, or Flash Dead-Hour discount.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        maxHourlyRateInr: {
          type: Type.NUMBER,
          description: 'Optional maximum hourly rate in INR (e.g. 60).',
        },
        requireEv: {
          type: Type.BOOLEAN,
          description: 'Set true if the driver needs an EV charger bay.',
        },
        evPlugType: {
          type: Type.STRING,
          description: 'Optional plug filter: "CCS2 DC Fast", "Type 2 AC", or "15A Domestic".',
        },
        requireNookOr2W: {
          type: Type.BOOLEAN,
          description: 'Set true if the driver wants a Leftover-Nook or 2-Wheeler spot.',
        },
        preferCheapest: {
          type: Type.BOOLEAN,
          description: 'Set true to rank by lowest INR/hr instead of shortest Total Doorstep Time.',
        },
      },
    },
  },
  {
    name: 'lock_parking_bay',
    description:
      'Atomically lock a parking bay for a driver (10 min + traffic buffer shield), generating a live QR & 6-digit OTP Gate Pass and broadcasting via Socket.io.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lotId: {
          type: Type.STRING,
          description: 'The exact lot ID from the live lots context (or leave empty to auto-pick the top recommended available lot).',
        },
        bookedHours: {
          type: Type.NUMBER,
          description: 'Number of hours to book (1 to 6). Defaults to 2.',
        },
        vehiclePlate: {
          type: Type.STRING,
          description: 'Vehicle registration plate (e.g. CG-07-EV-4102).',
        },
      },
      required: ['bookedHours'],
    },
  },
  {
    name: 'broadcast_spot_relay',
    description:
      'Broadcast a live Driver-to-Driver "Leaving in 5 Mins" P2P Spot Relay pin within 500m so incoming drivers can claim it and reward the departing driver +₹30.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lotName: {
          type: Type.STRING,
          description: 'Name of the parking lot or market spot being vacated.',
        },
        leavingInMins: {
          type: Type.NUMBER,
          description: 'Minutes until departure (2 to 10, default 5).',
        },
      },
    },
  },
  {
    name: 'send_blocked_car_siren',
    description:
      'Trigger a privacy-first Blocked Car Socket.io siren alert + masked Call/WhatsApp bridge for a double-parked blocking license plate with zero phone exposure.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        blockingPlate: {
          type: Type.STRING,
          description: 'License plate of the blocking car (e.g. CG-07-EV-4102).',
        },
        locationNote: {
          type: Type.STRING,
          description: 'Short landmark note (e.g. "Sector 10 Market Gate 2").',
        },
      },
      required: ['blockingPlate'],
    },
  },
  {
    name: 'reserve_convoy_pass',
    description:
      'Book a time-staggered B2B2C Convoy parking pass for a hospital, marriage hall, or coaching hub.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        venueQuery: {
          type: Type.STRING,
          description: 'Venue keyword such as "hospital", "marriage", "wedding", or "coaching".',
        },
        waveLabel: {
          type: Type.STRING,
          description: 'Preferred wave: "Wave A", "Wave B", or "Wave C".',
        },
        vehiclePlate: {
          type: Type.STRING,
          description: 'Attendee vehicle plate.',
        },
      },
      required: ['venueQuery'],
    },
  },
  {
    name: 'switch_city_destination',
    description:
      'Switch the live Google Maps search center to another supported Indian city (Bhilai / Durg, Bengaluru, New Delhi, Mumbai, Hyderabad, or Pune).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cityName: {
          type: Type.STRING,
          description: 'Indian city name (e.g. Bengaluru, Mumbai, New Delhi, Bhilai, Pune, Hyderabad).',
        },
      },
      required: ['cityName'],
    },
  },
];

export async function runDriverCopilotAgent(params: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  destinationName: string;
  destinationLocation: { lat: number; lng: number };
  lots: LotContextSummary[];
  session: StoredSession | null;
  io: SocketIOServer;
}): Promise<{
  reply: string;
  toolExecutions: AgentToolExecution[];
  uiActions: AgentUiAction[];
  model: string;
}> {
  const ai = createGenAI();
  if (!ai) {
    throw new Error(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to run Gemini Parking Copilot.'
    );
  }

  const { message, history, destinationName, destinationLocation, lots, session, io } = params;
  const wallet = await getDriverWalletWithPool();
  const convoyEvents = await listConvoyEvents();

  const compactLotsContext = lots.slice(0, 12).map((l) => ({
    id: l.id,
    name: l.name,
    category: l.category,
    rateInr: l.dynamicHourlyRate,
    flashDeadHour: Boolean(l.isFlashDeadHour),
    availableBays: l.availableBays,
    totalBays: l.totalBays,
    nookAvailable: l.nookAvailable,
    evPlugs: l.evPlugs,
    totalDoorstepMins: l.totalDoorstepMins,
    arrivalConfidencePct: l.arrivalConfidence,
  }));

  const systemInstruction = `You are ParkPluse Gemini Parking Copilot — an autonomous AI agent for India's zero-hardware smart parking platform.
You have real Function Calling tools that directly execute actions on the live platform (locking bays, broadcasting Spot Relays, triggering Blocked Car privacy sirens, booking staggered Convoy passes, filtering lots, and switching cities).
Always use ₹ (Indian Rupees). Be concise, action-oriented, and transparent about actions taken.
When the user asks to find, lock, book, broadcast, alert, or switch cities, ALWAYS invoke the relevant function tool(s) instead of just giving hypothetical advice.

Current Context:
- Destination: ${destinationName} (${destinationLocation.lat.toFixed(4)}, ${destinationLocation.lng.toFixed(4)})
- Active Driver: ${session ? `${session.name} (${session.role}, plate ${session.vehiclePlate}, alias ${session.sessionAlias})` : 'Guest (default plate CG-07-EV-4102)'}
- Driver Wallet: ₹${wallet.walletCredits} credits · ${wallet.onTimeStreak} on-time exit streak
- Live Nearby Lots (${compactLotsContext.length}): ${JSON.stringify(compactLotsContext)}
- Available Convoy B2B2C Venues: ${JSON.stringify(convoyEvents.map((e) => ({ id: e.id, venueName: e.venueName, venueType: e.venueType, rateInr: e.rateInr, waves: e.waves.map((w) => `${w.label} (${w.window})`) })))}`;

  const contents: Content[] = [
    ...history.slice(-6).map((h) => ({
      role: h.role,
      parts: [{ text: h.text }],
    })),
    { role: 'user', parts: [{ text: message }] },
  ];

  const toolExecutions: AgentToolExecution[] = [];
  const uiActions: AgentUiAction[] = [];

  // Multi-turn function calling loop (max 3 rounds)
  for (let step = 0; step < 3; step++) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: DRIVER_COPILOT_TOOLS }],
      },
    });

    const functionCalls = response.functionCalls;
    const modelContent = response.candidates?.[0]?.content;

    if (!functionCalls || functionCalls.length === 0 || !modelContent) {
      return {
        reply: (response.text ?? 'Done! Let me know what else you need for your parking trip.').trim(),
        toolExecutions,
        uiActions,
        model: 'gemini-4-hydrogen',
      };
    }

    contents.push(modelContent);
    const responseParts: Part[] = [];

    for (const call of functionCalls) {
      const name = call.name || '';
      const args = (call.args ?? {}) as Record<string, unknown>;
      let toolResult: Record<string, unknown> = {};
      let status: 'ok' | 'error' = 'ok';

      try {
        if (name === 'search_and_rank_parking') {
          const maxRate = typeof args.maxHourlyRateInr === 'number' ? args.maxHourlyRateInr : null;
          const requireEv = Boolean(args.requireEv);
          const evPlugType = sanitizeStr(args.evPlugType, 40);
          const requireNook = Boolean(args.requireNookOr2W);
          const preferCheapest = Boolean(args.preferCheapest);

          let matches = lots.filter((l) => l.isOnline !== false && l.availableBays > 0);
          if (maxRate !== null) matches = matches.filter((l) => l.dynamicHourlyRate <= maxRate);
          if (requireEv) matches = matches.filter((l) => l.evPlugs.length > 0);
          if (evPlugType) {
            matches = matches.filter((l) =>
              l.evPlugs.some((p) => p.toLowerCase().includes(evPlugType.toLowerCase()))
            );
          }
          if (requireNook) matches = matches.filter((l) => l.nookAvailable > 0);

          matches.sort((a, b) =>
            preferCheapest
              ? a.dynamicHourlyRate - b.dynamicHourlyRate
              : a.totalDoorstepMins - b.totalDoorstepMins
          );

          const top = matches.slice(0, 3);
          if (top[0]) {
            uiActions.push({ type: 'select_lot', payload: { lotId: top[0].id } });
          }
          uiActions.push({
            type: 'apply_filter',
            payload: {
              filterMode: requireEv ? 'ev' : requireNook ? 'nooks' : 'all',
              plugFilter: evPlugType || 'all',
            },
          });

          toolResult = {
            matchCount: matches.length,
            topRecommendations: top.map((l) => ({
              id: l.id,
              name: l.name,
              rateInr: l.dynamicHourlyRate,
              totalDoorstepMins: l.totalDoorstepMins,
              arrivalConfidence: l.arrivalConfidence,
              availableBays: l.availableBays,
              evPlugs: l.evPlugs,
              nookAvailable: l.nookAvailable,
            })),
          };
        } else if (name === 'lock_parking_bay') {
          const requestedLotId = sanitizeStr(args.lotId, 120);
          const targetLot =
            lots.find((l) => l.id === requestedLotId && l.availableBays > 0) ||
            lots.find((l) => l.availableBays > 0 && l.firstAvailableBay);

          if (!targetLot || !targetLot.firstAvailableBay) {
            status = 'error';
            toolResult = { error: 'No open parking bay is currently loaded in this map view.' };
          } else {
            const bookedHours = Math.max(1, Math.min(6, Math.round(Number(args.bookedHours) || 2)));
            const plate = sanitizeStr(
              args.vehiclePlate,
              16,
              session?.vehiclePlate || 'CG-07-EV-4102'
            ).toUpperCase();
            const bay = targetLot.firstAvailableBay;
            const now = Date.now();
            const trafficBufferMins = 4;
            const holdExpiresAt = now + (10 + trafficBufferMins) * 60 * 1000;
            const baseTotal = Number((bookedHours * targetLot.dynamicHourlyRate).toFixed(2));
            const bookingId = `PKP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

            const record: StoredBooking = {
              id: bookingId,
              bookingId,
              lotId: targetLot.id,
              lotName: targetLot.name,
              lotAddress: targetLot.address,
              bayId: bay.id,
              bayCode: bay.code,
              vehicleFootprint: bay.footprint,
              vehiclePlate: plate,
              sessionAlias: session?.sessionAlias || `ANON-${crypto.randomInt(1000, 9999)}`,
              hourlyRate: targetLot.dynamicHourlyRate,
              bookedHours,
              isEvSession: bay.isEv,
              chargerKw: bay.chargerKw,
              chargerPlug: bay.chargerPlug,
              state: 'held',
              qrCodeToken: makeQrToken(targetLot.id, bay.code),
              otpCode: makeOtp(),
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

            const holdRes = await createAtomicHold(record);
            if (!holdRes.ok) {
              status = 'error';
              toolResult = {
                error: `Bay ${bay.code} is already locked by ${holdRes.conflictBookingId}.`,
              };
            } else {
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
              uiActions.push({
                type: 'booking_created',
                payload: { booking: holdRes.booking },
              });
              toolResult = {
                bookingId: record.id,
                lotName: record.lotName,
                bayCode: record.bayCode,
                otpCode: record.otpCode,
                qrCodeToken: record.qrCodeToken,
                totalDueInr: record.totalDue,
                lockShieldMins: 10 + trafficBufferMins,
              };
            }
          }
        } else if (name === 'broadcast_spot_relay') {
          const lotName = sanitizeStr(args.lotName, 120, lots[0]?.name || `${destinationName} Curbside`);
          const leavingInMins = Math.max(2, Math.min(10, Math.round(Number(args.leavingInMins) || 5)));
          const anchor = lots[0]?.location || destinationLocation;
          const loc = {
            lat: anchor.lat + (Math.random() - 0.5) * 0.001,
            lng: anchor.lng + (Math.random() - 0.5) * 0.001,
          };
          const relay = await createSpotRelay({
            id: `RLY-${Date.now().toString(36).toUpperCase().slice(-5)}`,
            lotId: lots[0]?.id || `curb-${Date.now()}`,
            lotName,
            bayCode: 'AI-RLY1',
            location: loc,
            geo: { type: 'Point', coordinates: [loc.lng, loc.lat] },
            departingAlias: session?.sessionAlias || `ANON-${crypto.randomInt(1000, 9999)}`,
            vehicleFootprint: 'Compact',
            rewardCreditsInr: 30,
            leavingAt: Date.now() + leavingInMins * 60 * 1000,
            status: 'open',
            createdAt: Date.now(),
          });
          io.emit('relay:new', { relay });
          uiActions.push({ type: 'relay_created', payload: { relay } });
          toolResult = {
            relayId: relay.id,
            lotName: relay.lotName,
            leavingInMins,
            rewardCreditsInr: relay.rewardCreditsInr,
          };
        } else if (name === 'send_blocked_car_siren') {
          const rawPlate = sanitizeStr(args.blockingPlate, 18).toUpperCase();
          const locationNote = sanitizeStr(args.locationNote, 120, `${destinationName} Market Row`);
          if (rawPlate.length < 4) {
            status = 'error';
            toolResult = { error: 'Valid license plate required (min 4 chars).' };
          } else {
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
            io.emit('blocked_car:siren', { alert });
            uiActions.push({ type: 'blocked_alert_created', payload: { alert } });
            toolResult = {
              alertId: alert.id,
              maskedPlate: alert.maskedPlate,
              ownerSessionAlias: alert.ownerSessionAlias,
              locationNote: alert.locationNote,
              privacyGuaranteed: true,
            };
          }
        } else if (name === 'reserve_convoy_pass') {
          const q = sanitizeStr(args.venueQuery, 80).toLowerCase();
          const wavePref = sanitizeStr(args.waveLabel, 20).toLowerCase();
          const plate = sanitizeStr(
            args.vehiclePlate,
            16,
            session?.vehiclePlate || 'CG-07-EV-4102'
          ).toUpperCase();

          const matchedEvent =
            convoyEvents.find(
              (e) =>
                e.venueName.toLowerCase().includes(q) ||
                e.venueType.toLowerCase().includes(q)
            ) || convoyEvents[0];

          const matchedWave =
            matchedEvent.waves.find((w) => w.label.toLowerCase().includes(wavePref)) ||
            matchedEvent.waves[0];

          const res = await reserveConvoyWave({
            eventId: matchedEvent.id,
            waveId: matchedWave.waveId,
            attendeeName: session?.name || 'Guest Attendee',
            vehiclePlate: plate,
            assignedLotName: lots[0]?.name || 'Partner Micro-Lot · Main Gate',
          });

          if (!res.ok) {
            status = 'error';
            toolResult = { error: res.error };
          } else {
            uiActions.push({
              type: 'convoy_booked',
              payload: { pass: res.pass, events: res.events },
            });
            toolResult = {
              passId: res.pass.id,
              venueName: res.pass.venueName,
              arrivalWindow: res.pass.arrivalWindow,
              otpCode: res.pass.otpCode,
              amountInr: res.pass.amountInr,
            };
          }
        } else if (name === 'switch_city_destination') {
          const key = sanitizeStr(args.cityName, 50).toLowerCase();
          const city = CITY_COORDS[key];
          if (!city) {
            status = 'error';
            toolResult = {
              error: `Supported quick cities: Bhilai / Durg, Bengaluru, New Delhi, Mumbai, Hyderabad, Pune.`,
            };
          } else {
            uiActions.push({
              type: 'switch_city',
              payload: {
                name: city.label,
                address: `${city.label}, India`,
                location: { lat: city.lat, lng: city.lng },
              },
            });
            toolResult = { switchedTo: city.label, coordinates: { lat: city.lat, lng: city.lng } };
          }
        } else {
          status = 'error';
          toolResult = { error: `Unknown tool: ${name}` };
        }
      } catch (err: unknown) {
        status = 'error';
        toolResult = { error: err instanceof Error ? err.message : 'Tool execution error.' };
      }

      toolExecutions.push({ toolName: name, args, result: toolResult, status });
      responseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: toolResult,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return {
    reply: 'All requested actions have been executed on your live ParkPluse workspace.',
    toolExecutions,
    uiActions,
    model: 'gemini-4-hydrogen',
  };
}

// ============================================================================
// 2. GEMINI AI PARKING PREDICTION ENGINE (STRUCTURED JSON)
// ============================================================================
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

export async function runGeminiParkingPrediction(params: {
  destinationName: string;
  lots: LotContextSummary[];
}): Promise<GeminiParkingPrediction> {
  const ai = createGenAI();
  if (!ai) {
    throw new Error(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to run AI Parking Prediction.'
    );
  }

  const { destinationName, lots } = params;
  const now = new Date();
  const dow = now.getDay();
  const histCommercial = await getHistoricalOccupancyPct('commercial', now);
  const histEv = await getHistoricalOccupancyPct('ev_hub', now);
  const bookings = await listAllBookings();
  const activeHolds = bookings.filter((b) => b.state === 'held' || b.state === 'occupied').length;
  const leavingSoonCount = bookings.filter((b) => b.leavingSoonSignaled).length;

  const lotSnapshot = lots.slice(0, 8).map((l) => ({
    id: l.id,
    name: l.name,
    category: l.category,
    rateInr: l.dynamicHourlyRate,
    availableBays: l.availableBays,
    totalBays: l.totalBays,
    doorstepMins: l.totalDoorstepMins,
    evPlugs: l.evPlugs,
    isFlashDeadHour: Boolean(l.isFlashDeadHour),
  }));

  const prompt = `You are ParkPluse's AI Parking Demand & Arrival Forecasting model for Indian urban parking.
Analyze the live telemetry below and predict parking occupancy and dynamic INR pricing over the next 60 minutes (5 intervals: "Now", "+15m", "+30m", "+45m", "+60m").

Live Telemetry:
- Destination: ${destinationName}
- Local Time: ${now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} (Day ${dow})
- Historical Baseline Occupancy: Commercial ${histCommercial}%, EV Hub ${histEv}%
- Active Platform Bookings: ${activeHolds}, Live "Leaving in 5m" Pings: ${leavingSoonCount}
- Live Nearby Facilities: ${JSON.stringify(lotSnapshot)}

Return strict JSON matching the schema:
- surgeRisk: one of "Low", "Moderate", "High", "Peak"
- bestArrivalWindow: concise string (e.g. "Next 10–18 mins before evening peak")
- recommendedLotId: exact id from Live Nearby Facilities (or "best-nearby" if list is empty)
- recommendedLotName: exact facility name
- recommendedAction: crisp 5-10 word directive (e.g. "Instant Lock Bay Now · 14m Shield")
- summary: 2 concise sentences explaining why occupancy will shift and how to save INR
- estimatedSavingsInr: integer INR saved via Flash Dead-Hour, Leftover-Nook, or Punctuality Cashback
- timeline: exactly 5 objects for ["Now", "+15m", "+30m", "+45m", "+60m"] with predictedOccupancyPct (10-98), predictedRateInr (15-200), confidencePct (72-97)
- keySignals: 3 concise bullet strings explaining the exact telemetry signals driving this prediction.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          surgeRisk: { type: Type.STRING },
          bestArrivalWindow: { type: Type.STRING },
          recommendedLotId: { type: Type.STRING },
          recommendedLotName: { type: Type.STRING },
          recommendedAction: { type: Type.STRING },
          summary: { type: Type.STRING },
          estimatedSavingsInr: { type: Type.NUMBER },
          timeline: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                offsetLabel: { type: Type.STRING },
                predictedOccupancyPct: { type: Type.NUMBER },
                predictedRateInr: { type: Type.NUMBER },
                confidencePct: { type: Type.NUMBER },
              },
            },
          },
          keySignals: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const validRisks = new Set(['Low', 'Moderate', 'High', 'Peak']);
  const surgeRisk = validRisks.has(parsed.surgeRisk)
    ? (parsed.surgeRisk as 'Low' | 'Moderate' | 'High' | 'Peak')
    : 'Moderate';

  const fallbackLot = lots[0];
  const timeline =
    Array.isArray(parsed.timeline) && parsed.timeline.length >= 4
      ? parsed.timeline.slice(0, 5).map((t: Record<string, unknown>, idx: number) => ({
          offsetLabel: String(t.offsetLabel || ['Now', '+15m', '+30m', '+45m', '+60m'][idx]),
          predictedOccupancyPct: Math.max(5, Math.min(99, Math.round(Number(t.predictedOccupancyPct) || 55))),
          predictedRateInr: Math.max(15, Math.min(300, Math.round(Number(t.predictedRateInr) || 45))),
          confidencePct: Math.max(60, Math.min(99, Math.round(Number(t.confidencePct) || 88))),
        }))
      : [
          { offsetLabel: 'Now', predictedOccupancyPct: histCommercial, predictedRateInr: 40, confidencePct: 92 },
          { offsetLabel: '+15m', predictedOccupancyPct: Math.min(95, histCommercial + 6), predictedRateInr: 45, confidencePct: 89 },
          { offsetLabel: '+30m', predictedOccupancyPct: Math.min(95, histCommercial + 12), predictedRateInr: 50, confidencePct: 86 },
          { offsetLabel: '+45m', predictedOccupancyPct: Math.min(95, histCommercial + 8), predictedRateInr: 45, confidencePct: 83 },
          { offsetLabel: '+60m', predictedOccupancyPct: histCommercial, predictedRateInr: 40, confidencePct: 80 },
        ];

  return {
    destinationName,
    generatedAt: Date.now(),
    surgeRisk,
    bestArrivalWindow: String(parsed.bestArrivalWindow || 'Within next 15 minutes'),
    recommendedLotId: String(parsed.recommendedLotId || fallbackLot?.id || ''),
    recommendedLotName: String(parsed.recommendedLotName || fallbackLot?.name || destinationName),
    recommendedAction: String(parsed.recommendedAction || 'Instant Lock Bay Now'),
    summary: String(
      parsed.summary || 'Moderate urban demand expected over the next hour with open EV and nook bays.'
    ),
    estimatedSavingsInr: Math.max(10, Math.min(150, Math.round(Number(parsed.estimatedSavingsInr) || 35))),
    timeline,
    keySignals: Array.isArray(parsed.keySignals)
      ? parsed.keySignals.slice(0, 4).map(String)
      : ['Historical hourly occupancy curve', 'Live active holds & leaving-soon pings'],
  };
}

// ============================================================================
// 3. GEMINI OWNER ASSISTANT (HOST YIELD & OPS AGENT WITH FUNCTION CALLING)
// ============================================================================
const OWNER_ASSISTANT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_owner_portfolio_summary',
    description:
      'Retrieve live host metrics including total bookings, revenue in INR, Punctuality Cashback Pool balance, dynamic pricing policy, and listed micro-shopfronts.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'update_pricing_policy',
    description:
      'Update the host dynamic pricing policy: Dead-Hour flash discount % (30-50), Dead-Hour occupancy trigger % (15-45), Peak Surge markup % (10-45), and EV charging bundle INR/hr (15-100).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dynamicEnabled: { type: Type.BOOLEAN },
        deadHourDiscountPct: { type: Type.NUMBER, description: 'Flash discount between 30 and 50.' },
        deadHourThresholdPct: { type: Type.NUMBER, description: 'Occupancy trigger between 15 and 45.' },
        surgeMarkupPct: { type: Type.NUMBER, description: 'Peak surge markup between 10 and 45.' },
        evBundlePerHour: { type: Type.NUMBER, description: 'EV charging add-on in INR/hr (15-100).' },
      },
    },
  },
  {
    name: 'run_dead_hour_yield_sweep',
    description:
      'Immediately run the Express Dead-Hour yield scan across low-occupancy lots and broadcast Flash Dead-Hour discounts over Socket.io.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'toggle_micro_shopfront',
    description:
      'Toggle a host micro-shopfront lot Online or Offline via Socket.io ("Go Online Like Uber").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lotId: { type: Type.STRING, description: 'Micro-shopfront lot ID (optional; defaults to first custom lot).' },
        isOnline: { type: Type.BOOLEAN, description: 'True to set Online, false to pause Offline.' },
      },
      required: ['isOnline'],
    },
  },
  {
    name: 'verify_driver_qr_or_otp',
    description:
      'Verify an incoming driver 6-digit OTP or QR token straight from the host browser without physical gate hardware.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: { type: Type.STRING, description: '6-digit OTP or QR token string.' },
      },
      required: ['code'],
    },
  },
];

export async function runOwnerAssistantAgent(params: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  lots: LotContextSummary[];
  io: SocketIOServer;
  onRunDeadHourSweep: (
    lotSnapshots: Array<{ id: string; name: string; occupancyPct: number }>
  ) => Promise<{ worker: Record<string, unknown>; flashLots: Array<{ id: string; name: string; occupancyPct: number; discountPct: number }> }>;
}): Promise<{
  reply: string;
  toolExecutions: AgentToolExecution[];
  uiActions: AgentUiAction[];
  model: string;
}> {
  const ai = createGenAI();
  if (!ai) {
    throw new Error(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to run Gemini Owner Assistant.'
    );
  }

  const { message, history, lots, io, onRunDeadHourSweep } = params;
  const [policy, bookings, wallet, customLots] = await Promise.all([
    getPricingPolicy(),
    listAllBookings(),
    getDriverWalletWithPool(),
    listP2PLots(),
  ]);

  const systemInstruction = `You are ParkPluse Gemini Owner Assistant — an AI yield manager and micro-shopfront operations copilot for Indian parking lot owners, clinics, and shopkeepers.
You can inspect real revenue, edit live Dead-Hour/Surge pricing sliders, trigger live Socket.io Flash Dead-Hour sweeps, toggle Micro-Shopfronts Online/Offline, and verify driver OTP/QR codes using Function Calling tools.
Always report figures in ₹ (INR), stay concise, and execute tools whenever the owner asks to optimize revenue, change rates, pause/resume a shopfront, or verify a guest pass.

Current Host State:
- Dynamic Policy: ${JSON.stringify(policy)}
- Tracked Bookings: ${bookings.length}, Punctuality Cashback Pool: ₹${wallet.penaltyPoolBalance}
- Micro-Shopfront Listings: ${JSON.stringify(customLots.map((c) => ({ id: c.id, name: c.name, isOnline: c.isOnline !== false, rateInr: c.baseHourlyRate })))}
- Network Facilities Tracked: ${lots.length}`;

  const contents: Content[] = [
    ...history.slice(-6).map((h) => ({
      role: h.role,
      parts: [{ text: h.text }],
    })),
    { role: 'user', parts: [{ text: message }] },
  ];

  const toolExecutions: AgentToolExecution[] = [];
  const uiActions: AgentUiAction[] = [];

  for (let step = 0; step < 3; step++) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: OWNER_ASSISTANT_TOOLS }],
      },
    });

    const functionCalls = response.functionCalls;
    const modelContent = response.candidates?.[0]?.content;

    if (!functionCalls || functionCalls.length === 0 || !modelContent) {
      return {
        reply: (response.text ?? 'Host optimization complete.').trim(),
        toolExecutions,
        uiActions,
        model: 'gemini-4-hydrogen',
      };
    }

    contents.push(modelContent);
    const responseParts: Part[] = [];

    for (const call of functionCalls) {
      const name = call.name || '';
      const args = (call.args ?? {}) as Record<string, unknown>;
      let toolResult: Record<string, unknown> = {};
      let status: 'ok' | 'error' = 'ok';

      try {
        if (name === 'get_owner_portfolio_summary') {
          const liveBookings = await listAllBookings();
          const liveWallet = await getDriverWalletWithPool();
          const livePolicy = await getPricingPolicy();
          const liveCustom = await listP2PLots();
          const totalRevenueInr = liveBookings
            .filter((b) => b.state !== 'expired')
            .reduce((sum, b) => sum + b.totalDue, 0);
          const lowOccupancyLots = lots.filter(
            (l) => l.totalBays > 0 && (l.totalBays - l.availableBays) / l.totalBays < 0.35
          );
          toolResult = {
            totalBookings: liveBookings.length,
            activeSessions: liveBookings.filter((b) => b.state === 'occupied' || b.state === 'held').length,
            totalRevenueInr: Number(totalRevenueInr.toFixed(2)),
            punctualityPoolInr: liveWallet.penaltyPoolBalance,
            lowOccupancyLotCount: lowOccupancyLots.length,
            microShopfrontCount: liveCustom.length,
            currentPolicy: livePolicy,
          };
        } else if (name === 'update_pricing_policy') {
          const existing = await getPricingPolicy();
          const updated = await savePricingPolicy({
            dynamicEnabled:
              typeof args.dynamicEnabled === 'boolean' ? args.dynamicEnabled : existing.dynamicEnabled,
            idleDiscountPct: existing.idleDiscountPct,
            deadHourThresholdPct:
              typeof args.deadHourThresholdPct === 'number'
                ? Math.max(15, Math.min(45, Math.round(args.deadHourThresholdPct)))
                : existing.deadHourThresholdPct,
            deadHourDiscountPct:
              typeof args.deadHourDiscountPct === 'number'
                ? Math.max(30, Math.min(50, Math.round(args.deadHourDiscountPct)))
                : existing.deadHourDiscountPct,
            surgeThresholdPct: existing.surgeThresholdPct,
            surgeMarkupPct:
              typeof args.surgeMarkupPct === 'number'
                ? Math.max(10, Math.min(45, Math.round(args.surgeMarkupPct)))
                : existing.surgeMarkupPct,
            evBundlePerHour:
              typeof args.evBundlePerHour === 'number'
                ? Math.max(15, Math.min(100, Math.round(args.evBundlePerHour)))
                : existing.evBundlePerHour,
          });
          uiActions.push({ type: 'pricing_updated', payload: { pricingPolicy: updated } });
          toolResult = { updatedPolicy: updated };
        } else if (name === 'run_dead_hour_yield_sweep') {
          const snapshots = lots.map((l) => ({
            id: l.id,
            name: l.name,
            occupancyPct:
              l.totalBays > 0 ? Math.round(((l.totalBays - l.availableBays) / l.totalBays) * 100) : 0,
          }));
          const sweepRes = await onRunDeadHourSweep(snapshots);
          uiActions.push({ type: 'dead_hour_swept', payload: sweepRes });
          toolResult = {
            discountedCount: sweepRes.flashLots.length,
            flashLots: sweepRes.flashLots.slice(0, 5),
          };
        } else if (name === 'toggle_micro_shopfront') {
          const liveCustom = await listP2PLots();
          const targetId = sanitizeStr(args.lotId, 80) || liveCustom[0]?.id || '';
          const isOnline = Boolean(args.isOnline);
          if (!targetId) {
            status = 'error';
            toolResult = {
              error: 'No custom micro-shopfront found yet. Onboard one via "30-Sec Micro-Shopfront Onboard".',
            };
          } else {
            const toggled = await toggleMicroHostLotOnline(targetId, isOnline);
            if (!toggled) {
              status = 'error';
              toolResult = { error: 'Micro-shopfront listing not found.' };
            } else {
              io.emit('microhost:status', {
                lotId: toggled.id,
                isOnline: toggled.isOnline,
                name: toggled.name,
              });
              uiActions.push({
                type: 'microhost_toggled',
                payload: { lotId: toggled.id, isOnline: toggled.isOnline, name: toggled.name },
              });
              toolResult = { lotId: toggled.id, name: toggled.name, isOnline: toggled.isOnline };
            }
          }
        } else if (name === 'verify_driver_qr_or_otp') {
          const code = sanitizeStr(args.code, 64);
          const booking = await findBookingByQrOrOtp(code);
          if (!booking) {
            status = 'error';
            toolResult = { error: `No active booking matches code "${code}".` };
          } else {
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
            toolResult = {
              verified: true,
              bookingId: booking.id,
              vehiclePlate: booking.vehiclePlate,
              bayCode: booking.bayCode,
              state: booking.state,
            };
          }
        } else {
          status = 'error';
          toolResult = { error: `Unknown owner tool: ${name}` };
        }
      } catch (err: unknown) {
        status = 'error';
        toolResult = { error: err instanceof Error ? err.message : 'Owner tool execution failed.' };
      }

      toolExecutions.push({ toolName: name, args, result: toolResult, status });
      responseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: toolResult,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return {
    reply: 'Owner yield actions completed and synced across the network.',
    toolExecutions,
    uiActions,
    model: 'gemini-4-hydrogen',
  };
}
