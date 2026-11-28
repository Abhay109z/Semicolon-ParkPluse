import React, { useState } from 'react';
import {
  BellRing,
  CalendarClock,
  Camera,
  CheckCircle2,
  Code2,
  Copy,
  PhoneCall,
  ShieldAlert,
  Ticket,
} from 'lucide-react';
import type {
  BlockedCarAlert,
  ConvoyEvent,
  ConvoyPass,
  ParkingLot,
  VisionAnalysisResult,
} from '../types/parking';
import { formatInr } from '../utils/parkingEnrichment';
import { getApiBaseUrl } from '../utils/env';
import { QrCodeMatrix } from './QrCodeMatrix';
import { VisionDetectView } from './VisionDetectView';

interface CivicAndB2BViewProps {
  lots: ParkingLot[];
  blockedAlerts: BlockedCarAlert[];
  convoyEvents: ConvoyEvent[];
  convoyPasses: ConvoyPass[];
  defaultPlate: string;
  defaultUserName: string;
  onSendBlockedCarAlert: (plate: string, locationNote: string) => Promise<string | null>;
  onAckBlockedCarAlert: (id: string) => Promise<void>;
  onReserveConvoyPass: (payload: {
    eventId: string;
    waveId: string;
    attendeeName: string;
    vehiclePlate: string;
    assignedLotName: string;
  }) => Promise<{ error: string | null; pass?: ConvoyPass }>;
  onSyncVisionToLot: (lotId: string, analysis: VisionAnalysisResult) => void;
  demoVisionAnalysis?: VisionAnalysisResult | null;
}

type SubPanel = 'blocked' | 'convoy' | 'vision';

export const CivicAndB2BView: React.FC<CivicAndB2BViewProps> = ({
  lots,
  blockedAlerts,
  convoyEvents,
  convoyPasses,
  defaultPlate,
  defaultUserName,
  onSendBlockedCarAlert,
  onAckBlockedCarAlert,
  onReserveConvoyPass,
  onSyncVisionToLot,
  demoVisionAnalysis,
}) => {
  const [subPanel, setSubPanel] = useState<SubPanel>('blocked');

  // Blocked Car state
  const [blockingPlate, setBlockingPlate] = useState('');
  const [locationNote, setLocationNote] = useState('Civic Centre Market Row · Double-parked');
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  // Convoy B2B2C state
  const [selectedEventId, setSelectedEventId] = useState<string>(convoyEvents[0]?.id || '');
  const activeEvent = convoyEvents.find((e) => e.id === selectedEventId) || convoyEvents[0] || null;
  const [selectedWaveId, setSelectedWaveId] = useState<string>(activeEvent?.waves[0]?.waveId || 'w1');
  const resolvedWaveId =
    activeEvent?.waves.some((w) => w.waveId === selectedWaveId)
      ? selectedWaveId
      : activeEvent?.waves[0]?.waveId || 'w1';
  const [attendeeName, setAttendeeName] = useState(defaultUserName || 'Guest Attendee');
  const [convoyPlate, setConvoyPlate] = useState(defaultPlate || 'CG-07-EV-4102');
  const [bookingConvoy, setBookingConvoy] = useState(false);
  const [latestConvoyPass, setLatestConvoyPass] = useState<ConvoyPass | null>(null);
  const activeConvoyPass = latestConvoyPass ?? convoyPasses[0] ?? null;
  const [convoyFeedback, setConvoyFeedback] = useState<string | null>(null);
  const [copiedEmbed, setCopiedEmbed] = useState(false);

  const playSirenTone = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1120, ctx.currentTime + 0.18);
      osc.frequency.exponentialRampToValueAtTime(760, ctx.currentTime + 0.36);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.44);
    } catch {
      // Audio playback blocked by browser autoplay policy
    }
  };

  const handleBlockedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockingPlate.trim()) return;
    setSendingAlert(true);
    setAlertFeedback(null);
    const err = await onSendBlockedCarAlert(blockingPlate.trim(), locationNote.trim());
    setSendingAlert(false);
    if (err) {
      setAlertFeedback(err);
    } else {
      playSirenTone();
      setBlockingPlate('');
      setAlertFeedback(
        'High-priority Socket.io siren + masked WhatsApp/Call bridge dispatched with zero phone-number exposure.'
      );
    }
  };

  const handleReserveConvoy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEvent) return;
    setBookingConvoy(true);
    setConvoyFeedback(null);
    const assignedLot = lots[0]?.name || 'Partner Micro-Lot · Main Gate';
    const res = await onReserveConvoyPass({
      eventId: activeEvent.id,
      waveId: resolvedWaveId,
      attendeeName: attendeeName.trim() || 'Guest Attendee',
      vehiclePlate: convoyPlate.trim() || 'CG-07-EV-4102',
      assignedLotName: assignedLot,
    });
    setBookingConvoy(false);
    if (res.error) {
      setConvoyFeedback(res.error);
    } else if (res.pass) {
      setLatestConvoyPass(res.pass);
      setConvoyFeedback(
        `Guaranteed Convoy Pass ${res.pass.id} issued for ${res.pass.arrivalWindow} — street jam prevented!`
      );
    }
  };

  const widgetOrigin = getApiBaseUrl() || window.location.origin;
  const embedSnippet = `<script src="${widgetOrigin}/widget/convoy.js" data-venue="${activeEvent?.id || 'convoy-hospital-bhilai'}" data-theme="orange-black"></script>`;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-md shadow-black/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0D0D0D] tracking-tight">
            Plate Relay, Event Waves & Camera Feed
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Ping blocked vehicles without sharing phone numbers, manage timed hospital or stadium arrivals, and inspect overhead camera feeds.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl border border-neutral-200 shrink-0 overflow-x-auto">
          {(
            [
              { id: 'blocked', label: 'Blocked Car Relay', icon: ShieldAlert },
              { id: 'convoy', label: 'Convoy B2B2C Widget', icon: Ticket },
              { id: 'vision', label: 'Camera Vision AI', icon: Camera },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubPanel(tab.id)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  subPanel === tab.id
                    ? 'bg-[#0D0D0D] text-white'
                    : 'text-neutral-600 hover:text-[#0D0D0D]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${subPanel === tab.id ? 'text-[#F97316]' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* PANEL 1: Privacy-First "Blocked Car" Instant Plate Relay */}
      {subPanel === 'blocked' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#F97316] uppercase">
                <BellRing className="w-3.5 h-3.5" />
                <span>Zero Phone Exposure</span>
              </div>
              <h2 className="text-lg font-bold text-[#0D0D0D] mt-1">
                Privacy-First "Blocked Car" Plate Relay
              </h2>
              <p className="text-xs text-neutral-600 mt-1 leading-relaxed">
                Trapped by a double-parked car? Enter the blocking license plate below. ParkPluse maps it to an anonymized session ID and triggers an instant high-priority Socket.io siren + masked Call/WhatsApp bridge without ever revealing personal numbers.
              </p>
            </div>

            <form onSubmit={handleBlockedSubmit} className="space-y-4">
              <div>
                <label htmlFor="blocking-plate" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                  Blocking Car License Plate
                </label>
                <input
                  id="blocking-plate"
                  type="text"
                  required
                  value={blockingPlate}
                  onChange={(e) => setBlockingPlate(e.target.value.toUpperCase())}
                  placeholder="e.g. CG-07-EV-4102 or MH-12-AB-9041"
                  className="w-full h-11 px-3 font-mono text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                />
              </div>
              <div>
                <label htmlFor="block-loc" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                  Location / Row Landmark
                </label>
                <input
                  id="block-loc"
                  type="text"
                  value={locationNote}
                  onChange={(e) => setLocationNote(e.target.value)}
                  placeholder="e.g. Near Medical Store Gate 2"
                  className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                />
              </div>

              {alertFeedback && (
                <div className="p-3 rounded-lg bg-[#FFF7ED] border border-[#FDBA74] text-xs text-[#0D0D0D]">
                  {alertFeedback}
                </div>
              )}

              <button
                type="submit"
                disabled={sendingAlert}
                className="w-full py-3 text-sm font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <BellRing className="w-4 h-4" />
                <span>{sendingAlert ? 'Triggering Siren Bridge...' : 'Trigger Instant Plate Siren Alert'}</span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#0D0D0D] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Live Anonymized Plate Relay Feed</h3>
                <p className="text-[11px] text-neutral-400">
                  Real-time Socket.io siren queue — phone numbers & names strictly hidden
                </p>
              </div>
              <span className="font-mono text-xs text-[#F97316] tabular-nums">
                {blockedAlerts.length} alerts
              </span>
            </div>

            {blockedAlerts.length === 0 ? (
              <div className="p-10 text-center text-sm text-neutral-500">
                No active blocked-car alerts. Enter any plate on the left (such as your own vehicle plate) to test the real-time Socket.io siren relay.
              </div>
            ) : (
              <div className="divide-y divide-neutral-200">
                {blockedAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                      alert.status === 'alerting' ? 'bg-[#FFF7ED]' : 'bg-white'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#0D0D0D]">
                          {alert.maskedPlate}
                        </span>
                        <span className="text-xs font-mono text-neutral-600">
                          Owner ID: {alert.ownerSessionAlias}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            alert.status === 'acknowledged' ? 'text-emerald-700' : 'text-[#EA580C]'
                          }`}
                        >
                          {alert.status === 'acknowledged'
                            ? `Owner moving in ${alert.etaMoveMins ?? 2} mins`
                            : 'SIREN ALERTING'}
                        </span>
                      </div>
                      <div className="text-xs text-neutral-600">
                        {alert.locationNote} · {alert.bridgeChannel}
                      </div>
                      <div className="text-[11px] text-neutral-500 inline-flex items-center gap-1.5">
                        <PhoneCall className="w-3 h-3 text-[#F97316]" />
                        <span>Masked bridge active · Zero PII exposed</span>
                      </div>
                    </div>

                    {alert.status === 'alerting' ? (
                      <button
                        type="button"
                        onClick={() => void onAckBlockedCarAlert(alert.id)}
                        className="px-4 py-2 text-xs font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Owner: Moving Car Now (2m)
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        <CheckCircle2 className="w-4 h-4" />
                        Resolved
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PANEL 2: Event & Peak-Hour "Pre-Booked Convoy" Passes (B2B2C Widget) */}
      {subPanel === 'convoy' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#F97316] uppercase">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Embeddable B2B2C API Widget</span>
              </div>
              <h2 className="text-lg font-bold text-[#0D0D0D] mt-1">
                Pre-Booked Convoy Passes (Time-Staggered Arrival Waves)
              </h2>
              <p className="text-xs text-neutral-600 mt-1">
                Embedded directly in Hospital OPD appointments, Marriage Hall invitations, and Coaching Hub portals so 100 cars arrive in smooth staggered waves instead of jamming the street at once.
              </p>
            </div>

            {/* Venue Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {convoyEvents.map((ev) => {
                const active = activeEvent?.id === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedEventId(ev.id);
                      setSelectedWaveId(ev.waves[0]?.waveId || 'w1');
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#F97316] bg-[#FFF7ED]'
                        : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-[#F97316]">{ev.venueType}</div>
                    <div className="text-xs font-bold text-[#0D0D0D] mt-0.5 line-clamp-2">
                      {ev.venueName}
                    </div>
                    <div className="text-[11px] text-neutral-600 mt-1 font-mono tabular-nums">
                      {formatInr(ev.rateInr)} flat pass
                    </div>
                  </button>
                );
              })}
            </div>

            {activeEvent && (
              <form onSubmit={handleReserveConvoy} className="space-y-4 pt-2 border-t border-neutral-200">
                <div>
                  <label className="block text-xs font-semibold text-[#0D0D0D] mb-2">
                    Select Time-Staggered Arrival Wave ({activeEvent.eventDateLabel})
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {activeEvent.waves.map((wave) => {
                      const active = resolvedWaveId === wave.waveId;
                      const remaining = Math.max(0, wave.capacity - wave.booked);
                      return (
                        <button
                          key={wave.waveId}
                          type="button"
                          onClick={() => setSelectedWaveId(wave.waveId)}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0D0D0D] bg-[#0D0D0D] text-white'
                              : 'border-neutral-200 bg-neutral-50 text-[#0D0D0D] hover:border-neutral-400'
                          }`}
                        >
                          <div className="text-xs font-bold">{wave.label}</div>
                          <div
                            className={`text-[11px] font-mono mt-0.5 ${
                              active ? 'text-[#F97316]' : 'text-neutral-600'
                            }`}
                          >
                            {wave.window}
                          </div>
                          <div
                            className={`text-[11px] mt-1 tabular-nums ${
                              active ? 'text-neutral-300' : 'text-neutral-500'
                            }`}
                          >
                            {remaining}/{wave.capacity} slots open
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="convoy-name" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                      Guest / Patient / Attendee Name
                    </label>
                    <input
                      id="convoy-name"
                      type="text"
                      required
                      value={attendeeName}
                      onChange={(e) => setAttendeeName(e.target.value)}
                      className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                    />
                  </div>
                  <div>
                    <label htmlFor="convoy-plate" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                      Vehicle Registration
                    </label>
                    <input
                      id="convoy-plate"
                      type="text"
                      required
                      value={convoyPlate}
                      onChange={(e) => setConvoyPlate(e.target.value.toUpperCase())}
                      className="w-full h-10 px-3 font-mono text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                    />
                  </div>
                </div>

                {convoyFeedback && (
                  <div className="p-3 rounded-lg bg-[#FFF7ED] border border-[#FDBA74] text-xs text-[#0D0D0D]">
                    {convoyFeedback}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={bookingConvoy}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {bookingConvoy
                    ? 'Issuing Convoy Pass...'
                    : `Reserve Parking with Ticket (${formatInr(activeEvent.rateInr)})`}
                </button>
              </form>
            )}

            {/* Embeddable B2B2C Snippet */}
            <div className="p-4 rounded-xl bg-[#0D0D0D] text-white space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F97316]">
                  <Code2 className="w-3.5 h-3.5" />
                  Embeddable Partner Widget Code
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(embedSnippet);
                    setCopiedEmbed(true);
                    window.setTimeout(() => setCopiedEmbed(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 text-neutral-300 hover:text-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedEmbed ? 'Copied' : 'Copy Snippet'}</span>
                </button>
              </div>
              <code className="block text-[11px] font-mono text-neutral-300 break-all">
                {embedSnippet}
              </code>
            </div>
          </div>

          {/* Right: Issued Convoy Pass Preview */}
          <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#0D0D0D]">Guaranteed Convoy Pass</h3>
            {!activeConvoyPass ? (
              <p className="text-xs text-neutral-600">
                Book any staggered wave on the left to generate a live B2B2C Convoy QR Pass with guaranteed micro-lot allocation.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-4 pb-4 border-b border-neutral-200">
                  <QrCodeMatrix value={activeConvoyPass.qrToken} size={132} />
                  <div className="space-y-1.5 text-xs">
                    <div className="font-mono font-bold text-[#F97316]">{activeConvoyPass.id}</div>
                    <div className="font-bold text-sm text-[#0D0D0D]">{activeConvoyPass.venueName}</div>
                    <div className="text-neutral-600">
                      Wave: <strong className="text-[#0D0D0D]">{activeConvoyPass.arrivalWindow}</strong>
                    </div>
                    <div className="font-mono text-[#0D0D0D]">
                      OTP: <strong>{activeConvoyPass.otpCode}</strong> · {activeConvoyPass.vehiclePlate}
                    </div>
                    <div className="text-neutral-600">Lot: {activeConvoyPass.assignedLotName}</div>
                  </div>
                </div>
                {convoyPasses.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-neutral-500">Recent Issued Convoy Passes</div>
                    {convoyPasses.slice(0, 4).map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between text-xs py-1.5 border-b border-neutral-100 last:border-0"
                      >
                        <span className="truncate font-medium text-[#0D0D0D]">
                          {p.venueName} ({p.arrivalWindow})
                        </span>
                        <span className="font-mono text-[#F97316] shrink-0 ml-2">
                          {p.vehiclePlate}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PANEL 3: Camera-First Vision AI */}
      {subPanel === 'vision' && (
        <VisionDetectView
          lots={lots}
          externalAnalysis={demoVisionAnalysis}
          onSyncVisionToLot={onSyncVisionToLot}
        />
      )}
    </div>
  );
};
