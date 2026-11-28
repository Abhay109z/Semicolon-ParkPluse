import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Gift,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  QrCode,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Wallet,
  Zap,
} from 'lucide-react';
import type { Booking, DriverWallet } from '../types/parking';
import { formatInr } from '../utils/parkingEnrichment';
import { QrCodeMatrix } from './QrCodeMatrix';

interface GatePassViewProps {
  activeBooking: Booking | null;
  bookingHistory: Booking[];
  wallet: DriverWallet;
  onGoToFindParking: () => void;
  onCheckIn: (bookingId: string, otpCode?: string) => Promise<string | null>;
  onSignalLeavingSoon: (bookingId: string) => Promise<string | null>;
  onBroadcastSpotRelay: (booking: Booking) => Promise<string | null>;
  onSimulateOverstay: (bookingId: string) => Promise<string | null>;
  onAutoReroute: (booking: Booking) => Promise<string | null>;
  onCompleteExit: (
    bookingId: string,
    exitMethod: 'qr_scan' | 'gps_geofence'
  ) => Promise<{ error: string | null; cashbackBonus?: number }>;
  onReleaseHold: (bookingId: string) => Promise<string | null>;
  onTestRaceCondition: (booking: Booking) => Promise<string>;
}

function formatCountdown(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const GatePassView: React.FC<GatePassViewProps> = ({
  activeBooking,
  bookingHistory,
  wallet,
  onGoToFindParking,
  onCheckIn,
  onSignalLeavingSoon,
  onBroadcastSpotRelay,
  onSimulateOverstay,
  onAutoReroute,
  onCompleteExit,
  onReleaseHold,
  onTestRaceCondition,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [otpInput, setOtpInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const runAction = async (label: string, fn: () => Promise<string | null>, successMsg: string) => {
    setBusyAction(label);
    setFeedback(null);
    const err = await fn();
    setBusyAction(null);
    if (err) {
      setFeedback({ type: 'err', text: err });
    } else {
      setFeedback({ type: 'ok', text: successMsg });
    }
  };

  const handleExit = async (method: 'qr_scan' | 'gps_geofence') => {
    if (!activeBooking) return;
    setBusyAction(`exit-${method}`);
    setFeedback(null);
    const res = await onCompleteExit(activeBooking.id, method);
    setBusyAction(null);
    if (res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else if (res.cashbackBonus && res.cashbackBonus > 0) {
      setFeedback({
        type: 'ok',
        text: `On-Time ${method === 'gps_geofence' ? 'GPS Geofence' : 'QR'} Exit confirmed! +${formatInr(res.cashbackBonus)} Punctuality Cashback credited atomically to your wallet.`,
      });
    } else {
      setFeedback({
        type: 'ok',
        text: `Exit settled for ${formatInr(activeBooking.totalDue, activeBooking.totalDue % 1 !== 0)}. Bay ${activeBooking.bayCode} released back to Free pool.`,
      });
    }
  };

  const holdRemainingMs = activeBooking ? activeBooking.holdExpiresAt - now : 0;
  const onTimeEligible =
    activeBooking?.state === 'occupied' && activeBooking.overstayMinutes === 0;
  const potentialBonus = activeBooking
    ? Math.max(15, Math.min(40, Math.round(activeBooking.baseTotal * 0.15)))
    : 0;

  const steps: Array<{ key: string; label: string; active: boolean; done: boolean }> = [
    {
      key: 'held',
      label: `01. Locked (${10 + (activeBooking?.trafficBufferMins ?? 4)}m TTL)`,
      active: activeBooking?.state === 'held',
      done: Boolean(activeBooking && ['occupied', 'overstay', 'completed'].includes(activeBooking.state)),
    },
    {
      key: 'occupied',
      label: '02. Parked (QR / OTP)',
      active: activeBooking?.state === 'occupied',
      done: Boolean(activeBooking && ['overstay', 'completed'].includes(activeBooking.state)),
    },
    {
      key: 'overstay',
      label: '03. Punctuality / Auto-Reroute',
      active: activeBooking?.state === 'overstay',
      done: activeBooking?.state === 'completed',
    },
    {
      key: 'completed',
      label: '04. Settled & Rewarded',
      active: activeBooking?.state === 'completed',
      done: activeBooking?.state === 'completed',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-md shadow-black/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0D0D0D] tracking-tight">
            QR / OTP Gate Pass, Spot Relay & Zero-Turnaround Shield
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Atomic bay locks prevent sniping, P2P Spot Relay pays you +₹30 when departing, and Zero-Friction Overstay Shield auto-reroutes incoming drivers if a prior car overstays.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 bg-[#0D0D0D] text-white rounded-2xl px-5 py-3.5 shrink-0">
          <div>
            <div className="text-[11px] text-neutral-400 inline-flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5 text-[#F97316]" />
              Wallet Credits
            </div>
            <div className="font-mono text-lg font-bold text-[#F97316] tabular-nums">
              {formatInr(wallet.walletCredits)}
            </div>
          </div>
          <div className="h-8 w-px bg-neutral-700" />
          <div>
            <div className="text-[11px] text-neutral-400">On-Time Streak</div>
            <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums">
              {wallet.onTimeStreak} exits
            </div>
          </div>
          <div className="h-8 w-px bg-neutral-700" />
          <div>
            <div className="text-[11px] text-neutral-400">Overstay Pool</div>
            <div className="font-mono text-lg font-bold text-white tabular-nums">
              {formatInr(wallet.penaltyPoolBalance)}
            </div>
          </div>
        </div>
      </div>

      {!activeBooking ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-[#0D0D0D] flex items-center justify-center mx-auto mb-4 text-[#F97316]">
            <QrCode className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-[#0D0D0D]">No active gate pass</h2>
          <p className="text-sm text-neutral-600 mt-2 max-w-md mx-auto">
            Select any nearby parking facility on the live map and tap Instant Lock Spot to freeze a bay and generate your zero-hardware QR & OTP pass.
          </p>
          <button
            type="button"
            onClick={onGoToFindParking}
            className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors cursor-pointer"
          >
            Find Nearby Parking
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Zero-Friction Overstay Shield Auto-Reroute Banner */}
          {activeBooking.reroutedFromLotName && (
            <div className="p-4 rounded-2xl bg-[#0D0D0D] text-white border border-[#F97316] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <ArrowRightLeft className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-[#F97316]">
                    100% Zero-Turnaround Promise Activated
                  </div>
                  <p className="text-neutral-300">
                    The previous driver at <strong>{activeBooking.reroutedFromLotName}</strong> overstayed and was charged dynamically. Your pass & QR were silently reassigned to{' '}
                    <strong className="text-white">
                      {activeBooking.lotName} · Bay {activeBooking.bayCode}
                    </strong>{' '}
                    with zero extra cost.
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs text-emerald-400 whitespace-nowrap shrink-0">
                Guaranteed Bay
              </span>
            </div>
          )}

          {/* State Machine Progress Bar */}
          <div className="bg-white border border-neutral-200 rounded-2xl p-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {steps.map((step) => (
                <div
                  key={step.key}
                  className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                    step.active
                      ? 'border-[#F97316] bg-[#FFF7ED] text-[#0D0D0D]'
                      : step.done
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-neutral-200 bg-neutral-50 text-neutral-500'
                  }`}
                >
                  {step.label}
                </div>
              ))}
            </div>
          </div>

          {feedback && (
            <div
              className={`px-4 py-3 rounded-xl border text-sm ${
                feedback.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Main Pass + Actions Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Digital Gate Pass */}
            <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 bg-[#0D0D0D] text-white flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-neutral-400 font-mono tabular-nums">
                    {activeBooking.id} · Privacy Alias {activeBooking.sessionAlias}
                  </div>
                  <h2 className="text-base font-bold mt-0.5 truncate">{activeBooking.lotName}</h2>
                  <p className="text-xs text-neutral-400 mt-0.5 truncate">
                    {activeBooking.lotAddress}
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold whitespace-nowrap ${
                    activeBooking.state === 'held'
                      ? 'text-[#F97316]'
                      : activeBooking.state === 'occupied'
                        ? 'text-emerald-400'
                        : activeBooking.state === 'overstay'
                          ? 'text-red-400'
                          : 'text-neutral-300'
                  }`}
                >
                  {activeBooking.state === 'held'
                    ? 'Atomically Locked'
                    : activeBooking.state === 'occupied'
                      ? 'Parked In Bay'
                      : activeBooking.state === 'overstay'
                        ? 'Overstay Billing'
                        : 'Done'}
                </span>
              </div>

              <div className="p-6 space-y-5">
                <div className="flex flex-col sm:flex-row items-center gap-5 pb-4 border-b border-neutral-200">
                  <QrCodeMatrix value={activeBooking.qrCodeToken} size={152} />
                  <div className="space-y-3 text-center sm:text-left">
                    <div>
                      <div className="text-xs text-neutral-500">Assigned Bay & Footprint</div>
                      <div className="font-mono text-2xl font-bold text-[#0D0D0D] tabular-nums">
                        {activeBooking.bayCode}
                        <span className="text-xs font-sans font-semibold text-[#F97316] ml-2">
                          {activeBooking.vehicleFootprint}
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-neutral-500">Gate Keypad / Host Browser OTP</div>
                      <div className="font-mono text-xl font-bold tracking-wider text-[#0D0D0D] tabular-nums">
                        {activeBooking.otpCode}
                      </div>
                    </div>
                    <div className="text-xs text-neutral-600 font-mono tabular-nums">
                      Plate {activeBooking.vehiclePlate}
                      {activeBooking.isEvSession
                        ? ` · ${activeBooking.chargerPlug || 'EV'} (${activeBooking.chargerKw} kW)`
                        : ''}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="text-neutral-500">Session Rate</div>
                    <div className="font-mono font-semibold text-[#0D0D0D] mt-0.5 tabular-nums">
                      {formatInr(activeBooking.hourlyRate)}/hr × {activeBooking.bookedHours}h
                    </div>
                  </div>
                  <div>
                    <div className="text-neutral-500">On-Time Cashback</div>
                    <div className="font-mono font-semibold text-emerald-700 mt-0.5 tabular-nums">
                      {activeBooking.onTimeBonusEarned > 0
                        ? `+${formatInr(activeBooking.onTimeBonusEarned)} credited`
                        : onTimeEligible
                          ? `+${formatInr(potentialBonus)} eligible`
                          : 'Forfeited (late)'}
                    </div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Overstay Charges</div>
                    <div
                      className={`font-mono font-semibold mt-0.5 tabular-nums ${
                        activeBooking.overstayFee > 0 ? 'text-red-700' : 'text-[#0D0D0D]'
                      }`}
                    >
                      {formatInr(activeBooking.overstayFee, activeBooking.overstayFee % 1 !== 0)}{' '}
                      {activeBooking.overstayMinutes > 0
                        ? `(${activeBooking.overstayMinutes}m late)`
                        : '(none)'}
                    </div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Total Running Bill</div>
                    <div className="font-mono text-base font-bold text-[#EA580C] mt-0.5 tabular-nums">
                      {formatInr(activeBooking.totalDue, activeBooking.totalDue % 1 !== 0)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Live Gate, Zero-Friction Reroute, Spot Relay & Cashback Controls */}
            <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl p-6 space-y-6">
              {activeBooking.state === 'held' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4 pb-4 border-b border-neutral-200">
                    <div>
                      <h3 className="text-base font-bold text-[#0D0D0D] inline-flex items-center gap-2">
                        <Lock className="w-4 h-4 text-[#F97316]" />
                        Atomic Race-Condition Shield Active
                      </h3>
                      <p className="text-xs text-neutral-600 mt-1">
                        Bay {activeBooking.bayCode} is frozen in MongoDB for 10 mins + {activeBooking.trafficBufferMins}m traffic buffer. Show QR or OTP to the micro-host's browser scanner.
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs text-neutral-500">Lock TTL left</div>
                      <div className="font-mono text-xl font-bold text-[#F97316] tabular-nums">
                        {formatCountdown(holdRemainingMs)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction(
                          'qr-checkin',
                          () => onCheckIn(activeBooking.id),
                          `Gate opened via QR token ${activeBooking.qrCodeToken}. Bay ${activeBooking.bayCode} is now Parked.`
                        )
                      }
                      className="px-4 py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>Simulate QR Gate Check-In</span>
                    </button>

                    <div className="flex items-center gap-2 flex-1">
                      <input
                        type="text"
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder={`Enter OTP (${activeBooking.otpCode})`}
                        className="flex-1 h-10 px-3 font-mono text-sm border border-neutral-300 rounded-xl text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                      />
                      <button
                        type="button"
                        disabled={busyAction !== null || otpInput.length !== 6}
                        onClick={() =>
                          void runAction(
                            'otp-checkin',
                            () => onCheckIn(activeBooking.id, otpInput),
                            `OTP verified. Entry cleared for bay ${activeBooking.bayCode}.`
                          )
                        }
                        className="px-3.5 h-10 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#F97316]" />
                        <span>Verify OTP</span>
                      </button>
                    </div>
                  </div>

                  {/* Feature 5: Zero-Friction Overstay Shield Auto-Reroute Demo */}
                  <div className="p-4 rounded-xl bg-[#FFF8F3] border border-[#FED7AA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-neutral-700">
                      <span className="font-bold text-[#0D0D0D]">
                        Zero-Friction Overstay Shield (Car A → Car B):
                      </span>{' '}
                      Simulate the prior car overstaying in this bay. ParkPluse charges Car A dynamically and silently reroutes your booking to an equivalent nearby spot.
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction(
                          'auto-reroute',
                          () => onAutoReroute(activeBooking),
                          'Zero-Friction Auto-Reroute executed! Earlier car penalized and your pass silently reassigned to an equivalent nearby spot.'
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>Simulate Auto-Reroute</span>
                    </button>
                  </div>

                  {/* Live Race-Condition Shield Verification Demo */}
                  <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-neutral-600">
                      <span className="font-semibold text-[#0D0D0D]">Verify Atomic Lock:</span>{' '}
                      Simulate a second driver trying to snipe bay {activeBooking.bayCode} concurrently.
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        setBusyAction('race-test');
                        const msg = await onTestRaceCondition(activeBooking);
                        setBusyAction(null);
                        setFeedback({ type: 'ok', text: msg });
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-[#0D0D0D] bg-white border border-neutral-300 rounded-lg hover:border-[#F97316] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>Test Competing Booking</span>
                    </button>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction(
                          'release',
                          () => onReleaseHold(activeBooking.id),
                          'Lock released via Socket.io. Map pins restored to Free immediately.'
                        )
                      }
                      className="text-xs font-medium text-neutral-500 hover:text-red-700 transition-colors cursor-pointer"
                    >
                      Cancel & release atomic bay lock
                    </button>
                  </div>
                </div>
              )}

              {(activeBooking.state === 'occupied' || activeBooking.state === 'overstay') && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-4 pb-4 border-b border-neutral-200">
                    <div>
                      <h3 className="text-base font-bold text-[#0D0D0D]">
                        Active Parking Session
                      </h3>
                      <p className="text-xs text-neutral-600 mt-1">
                        {activeBooking.isEvSession
                          ? `${activeBooking.chargerPlug || 'EV'} active at ${activeBooking.chargerKw} kW · `
                          : ''}
                        {onTimeEligible
                          ? `Check out within your booked window to earn +${formatInr(potentialBonus)} Punctuality Cashback.`
                          : 'Overstay active — 40% of overstay penalty funds the community Punctuality Pool.'}
                      </p>
                    </div>
                    {activeBooking.isEvSession && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#EA580C] whitespace-nowrap">
                        <Zap className="w-4 h-4" />
                        Charging {activeBooking.chargerKw} kW
                      </span>
                    )}
                  </div>

                  {/* Feature 1: Driver-to-Driver P2P Spot Relay Broadcast + Leaving Soon Ping */}
                  <div className="p-4 rounded-xl bg-[#0D0D0D] text-white space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold inline-flex items-center gap-1.5 text-[#F97316]">
                          <Radio className="w-4 h-4" />
                          <span>Driver-to-Driver "Spot Relay" Broadcast</span>
                        </div>
                        <p className="text-xs text-neutral-300 mt-1">
                          Broadcast a live 5-min countdown pin to drivers within 500m. Once an incoming driver claims and completes GPS handover, you earn +₹30 credits!
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runAction(
                            'spot-relay',
                            () => onBroadcastSpotRelay(activeBooking),
                            'Live Spot Relay pin broadcast to drivers within 500m! Complete GPS handover on Find Parking to claim +₹30.'
                          )
                        }
                        className="px-4 py-2.5 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        Broadcast Spot Relay (+₹30)
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-neutral-800">
                      <span className="text-xs text-neutral-400">
                        {activeBooking.leavingSoonSignaled
                          ? 'Arrival Confidence departure ping is live (+₹25 credit earned).'
                          : 'Or send a quick Leaving-in-5-Mins ping to raise facility Arrival Confidence (+₹25).'}
                      </span>
                      <button
                        type="button"
                        disabled={busyAction !== null || activeBooking.leavingSoonSignaled}
                        onClick={() =>
                          void runAction(
                            'leaving-soon',
                            () => onSignalLeavingSoon(activeBooking.id),
                            'Broadcasted "Leaving in 5 mins" over Socket.io. +25 Karma (₹25 wallet credit) added.'
                          )
                        }
                        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                          activeBooking.leavingSoonSignaled
                            ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700'
                            : 'bg-white text-[#0D0D0D] hover:bg-neutral-200'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {activeBooking.leavingSoonSignaled
                            ? 'Departure Ping Live'
                            : 'Leaving in 5m (+₹25)'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* On-Time Exit Bonus Controls */}
                  <div className="p-4 rounded-xl bg-[#FFF8F3] border border-[#FED7AA] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 text-sm font-bold text-[#0D0D0D]">
                        <Gift className="w-4 h-4 text-[#F97316]" />
                        <span>On-Time Exit Bonus ("Punctuality Cashback Loop")</span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {onTimeEligible ? `+${formatInr(potentialBonus)} instant credit` : 'Overstay active'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleExit('qr_scan')}
                        className="px-4 py-2.5 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>
                          Scan Exit QR ({formatInr(activeBooking.totalDue, activeBooking.totalDue % 1 !== 0)})
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleExit('gps_geofence')}
                        className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                      >
                        <MapPin className="w-4 h-4 text-[#F97316]" />
                        <span>Trigger GPS Geofence Exit</span>
                      </button>
                    </div>
                  </div>

                  {/* Overstay Simulator */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-neutral-600">
                      Demo late checkout (40% of penalty funds the Punctuality Cashback Pool):
                    </span>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction(
                          'overstay',
                          () => onSimulateOverstay(activeBooking.id),
                          'Simulated +28m overstay (10m grace deducted; 40% of fee routed to Punctuality Cashback Pool).'
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold text-[#0D0D0D] bg-white border border-neutral-300 rounded-lg hover:border-[#F97316] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                    >
                      <Timer className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>Simulate +28m Overstay</span>
                    </button>
                  </div>
                </div>
              )}

              {activeBooking.state === 'completed' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5 text-emerald-700">
                    <CheckCircle2 className="w-5 h-5" />
                    <h3 className="text-base font-bold text-[#0D0D0D]">
                      Session Settled & Bay Released
                    </h3>
                  </div>
                  <p className="text-sm text-neutral-600">
                    Receipt finalized for{' '}
                    {formatInr(activeBooking.totalDue, activeBooking.totalDue % 1 !== 0)} via{' '}
                    {activeBooking.exitMethod === 'gps_geofence' ? 'GPS Geofence Exit' : 'Exit QR Scan'}.
                    {activeBooking.onTimeBonusEarned > 0
                      ? ` You earned +${formatInr(activeBooking.onTimeBonusEarned)} Punctuality Cashback in your wallet!`
                      : ''}
                  </p>
                  <button
                    type="button"
                    onClick={onGoToFindParking}
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors cursor-pointer"
                  >
                    Book Another Bay
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Completed & Past Sessions Table */}
      {bookingHistory.length > 0 && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0D0D0D]">Recent Session History</h3>
            <span className="text-xs text-neutral-500 tabular-nums">{bookingHistory.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 font-semibold">
                  <th className="py-2.5 px-6">Session ID</th>
                  <th className="py-2.5 px-4">Facility & Bay</th>
                  <th className="py-2.5 px-4">Plate</th>
                  <th className="py-2.5 px-4">Exit</th>
                  <th className="py-2.5 px-4 text-right">Cashback</th>
                  <th className="py-2.5 px-4 text-right">Overstay</th>
                  <th className="py-2.5 px-6 text-right">Total Settled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-neutral-700">
                {bookingHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FFF8F3]">
                    <td className="py-3 px-6 font-mono tabular-nums text-[#0D0D0D]">{item.id}</td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-[#0D0D0D]">{item.lotName}</span> ·{' '}
                      <span className="font-mono">{item.bayCode}</span>
                    </td>
                    <td className="py-3 px-4 font-mono">{item.vehiclePlate}</td>
                    <td className="py-3 px-4">
                      {item.state === 'completed'
                        ? item.exitMethod === 'gps_geofence'
                          ? 'GPS Exit'
                          : 'QR Exit'
                        : 'Released'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 tabular-nums">
                      {item.onTimeBonusEarned > 0 ? `+${formatInr(item.onTimeBonusEarned)}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatInr(item.overstayFee, item.overstayFee % 1 !== 0)}
                    </td>
                    <td className="py-3 px-6 text-right font-mono font-bold text-[#EA580C] tabular-nums">
                      {formatInr(item.totalDue, item.totalDue % 1 !== 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
