import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Store,
  Zap,
} from 'lucide-react';
import type {
  BayStatus,
  Booking,
  DeadHourWorkerStatus,
  DriverWallet,
  ParkingLot,
  PricingPolicy,
  RevenueEntry,
} from '../types/parking';
import { formatCategoryLabel, formatInr, getOccupancyStats } from '../utils/parkingEnrichment';

interface OwnerConsoleViewProps {
  lots: ParkingLot[];
  customMicroHostLots: ParkingLot[];
  activeBooking: Booking | null;
  pricingPolicy: PricingPolicy;
  revenueEntries: RevenueEntry[];
  wallet: DriverWallet;
  deadHourWorker: DeadHourWorkerStatus;
  onUpdatePricingPolicy: (next: PricingPolicy) => void;
  onCycleBayStatus: (lotId: string, bayId: string, nextStatus: BayStatus) => void;
  onToggleMicroHostOnline: (lotId: string, isOnline: boolean) => Promise<void>;
  onVerifyDriverQr: (code: string) => Promise<{ ok: boolean; message: string }>;
  onRunDeadHourSweep: () => Promise<void>;
  onOpenListBayModal: () => void;
  onOpenOwnerAssistant?: () => void;
}

const NEXT_STATUS_CYCLE: Record<BayStatus, BayStatus> = {
  available: 'occupied',
  occupied: 'leaving_soon',
  leaving_soon: 'available',
  held: 'occupied',
  maintenance: 'available',
};

export const OwnerConsoleView: React.FC<OwnerConsoleViewProps> = ({
  lots,
  customMicroHostLots,
  activeBooking,
  pricingPolicy,
  revenueEntries,
  wallet,
  deadHourWorker,
  onUpdatePricingPolicy,
  onCycleBayStatus,
  onToggleMicroHostOnline,
  onVerifyDriverQr,
  onRunDeadHourSweep,
  onOpenListBayModal,
  onOpenOwnerAssistant,
}) => {
  const [selectedLotId, setSelectedLotId] = useState<string>(() => lots[0]?.id || '');
  const [sweeping, setSweeping] = useState(false);
  const [qrScanInput, setQrScanInput] = useState('');
  const [verifyingQr, setVerifyingQr] = useState(false);
  const [qrResult, setQrResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [togglingLotId, setTogglingLotId] = useState<string | null>(null);

  const activeLot = lots.find((l) => l.id === selectedLotId) || lots[0] || null;

  const portfolioMetrics = useMemo(() => {
    let totalBays = 0;
    let occupiedOrHeld = 0;
    let nookTotal = 0;
    let nookAvailable = 0;
    let flashDiscountLots = 0;

    for (const lot of lots) {
      const s = getOccupancyStats(lot);
      totalBays += s.total;
      occupiedOrHeld += s.occupied + s.held + s.leavingSoon;
      nookTotal += s.nookTotal;
      nookAvailable += s.nookAvailable;
      if (lot.isFlashDeadHour) flashDiscountLots += 1;
    }

    const totalRevenue = revenueEntries.reduce((sum, r) => sum + r.totalAmount, 0);
    const utilizationPct = totalBays > 0 ? Math.round((occupiedOrHeld / totalBays) * 100) : 0;

    return {
      totalBays,
      utilizationPct,
      nookTotal,
      nookAvailable,
      flashDiscountLots,
      totalRevenue,
    };
  }, [lots, revenueEntries]);

  const activeLotStats = activeLot ? getOccupancyStats(activeLot) : null;

  const handleManualSweep = async () => {
    setSweeping(true);
    await onRunDeadHourSweep();
    setSweeping(false);
  };

  const handleQrVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrScanInput.trim()) return;
    setVerifyingQr(true);
    setQrResult(null);
    const res = await onVerifyDriverQr(qrScanInput.trim());
    setQrResult(res);
    setVerifyingQr(false);
    if (res.ok) setQrScanInput('');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-md shadow-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0D0D0D] tracking-tight">
            Host Portal · Micro-Shopfront & Automated Yield Engine
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Go online like Uber with 1–5 spots in 30 seconds, verify driver QRs on any mobile browser with ₹0 hardware, and automate Dead-Hour Flash Discounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-auto">
          {onOpenOwnerAssistant && (
            <button
              type="button"
              onClick={onOpenOwnerAssistant}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0D0D0D] rounded-xl hover:bg-neutral-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F97316]" />
              <span>Gemini Owner Assistant</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenListBayModal}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-[#F97316] rounded-xl hover:bg-[#EA580C] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>30-Sec Micro-Shopfront Onboard</span>
          </button>
        </div>
      </div>

      {/* Feature 4: "Go Online Like Uber" Micro-Shopfront Control + Zero-Hardware Browser QR Verifier */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-[#0D0D0D] text-white rounded-2xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#F97316]">
                <Store className="w-3.5 h-3.5" />
                <span>Micro-Shopfront Mode ("Go Online Like Uber")</span>
              </div>
              <h2 className="text-base font-bold mt-1">Your Instant Shopfront & Driveway Listings</h2>
              <p className="text-xs text-neutral-400 mt-0.5">
                Toggle Online/Offline anytime — offline shopfronts vanish immediately from driver maps via Socket.io.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenListBayModal}
              className="px-3 py-1.5 text-xs font-semibold text-[#0D0D0D] bg-white rounded-lg hover:bg-neutral-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Add Spot
            </button>
          </div>

          {customMicroHostLots.length === 0 ? (
            <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-neutral-300">
                No micro-shopfronts listed yet. Onboard a clinic forecourt, shopfront apron, or 15A driveway plug in 30 seconds to test instant Online/Offline toggling.
              </p>
              <button
                type="button"
                onClick={onOpenListBayModal}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Go Online Now
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {customMicroHostLots.map((lot) => {
                const online = lot.isOnline !== false;
                return (
                  <div
                    key={lot.id}
                    className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white truncate">{lot.name}</span>
                        <span
                          className={`text-[11px] font-mono font-semibold ${
                            online ? 'text-emerald-400' : 'text-neutral-500'
                          }`}
                        >
                          {online ? 'ONLINE' : 'OFFLINE'}
                        </span>
                      </div>
                      <div className="text-xs text-neutral-400 mt-0.5 font-mono tabular-nums">
                        {lot.bays.length} spots · {formatInr(lot.dynamicHourlyRate)}/hr · Host:{' '}
                        {lot.hostName}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={togglingLotId === lot.id}
                      onClick={async () => {
                        setTogglingLotId(lot.id);
                        await onToggleMicroHostOnline(lot.id, !online);
                        setTogglingLotId(null);
                      }}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        online
                          ? 'bg-[#F97316] text-white hover:bg-[#EA580C]'
                          : 'bg-neutral-800 text-neutral-300 border border-neutral-700 hover:text-white'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{online ? 'Online · Tap to Pause' : 'Offline · Go Online'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Zero-Hardware Browser QR / OTP Gate Verifier */}
        <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#F97316] uppercase">
              <QrCode className="w-3.5 h-3.5" />
              <span>Zero-Hardware Gate Scanner</span>
            </div>
            <h2 className="text-base font-bold text-[#0D0D0D] mt-1">
              Browser-Based Driver QR / OTP Verifier
            </h2>
            <p className="text-xs text-neutral-600 mt-0.5">
              Shopkeepers & guards verify incoming drivers straight from their phone browser—no boom barriers or RFID readers needed.
            </p>
          </div>

          <form onSubmit={handleQrVerify} className="space-y-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={qrScanInput}
                onChange={(e) => setQrScanInput(e.target.value)}
                placeholder="Paste QR token or 6-digit OTP"
                className="flex-1 h-10 px-3 font-mono text-xs bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
              <button
                type="submit"
                disabled={verifyingQr || !qrScanInput.trim()}
                className="px-4 h-10 text-xs font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {verifyingQr ? 'Checking...' : 'Verify Entry'}
              </button>
            </div>

            {activeBooking && (
              <button
                type="button"
                onClick={() => setQrScanInput(activeBooking.otpCode)}
                className="text-xs font-medium text-[#EA580C] hover:underline cursor-pointer"
              >
                Auto-fill active booking OTP ({activeBooking.otpCode} · {activeBooking.vehiclePlate})
              </button>
            )}

            {qrResult && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                  qrResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {qrResult.ok && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />}
                <span>{qrResult.message}</span>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* 4-Column Portfolio KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-neutral-200 rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-neutral-200">
        <div className="p-5">
          <div className="text-xs text-neutral-500">Network Occupancy</div>
          <div className="font-mono text-2xl font-bold text-[#0D0D0D] mt-1 tabular-nums">
            {portfolioMetrics.utilizationPct}%
          </div>
          <div className="text-xs text-neutral-600 mt-1 tabular-nums">
            {portfolioMetrics.totalBays} bays · {portfolioMetrics.flashDiscountLots} in Flash Dead-Hour
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-neutral-500">Spatial Left-Over Nooks</div>
          <div className="font-mono text-2xl font-bold text-[#F97316] mt-1 tabular-nums">
            {portfolioMetrics.nookAvailable} / {portfolioMetrics.nookTotal}
          </div>
          <div className="text-xs text-neutral-600 mt-1">
            2W pillar gaps & corner aprons active
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-neutral-500">Tracked Session Revenue</div>
          <div className="font-mono text-2xl font-bold text-[#0D0D0D] mt-1 tabular-nums">
            {formatInr(portfolioMetrics.totalRevenue, portfolioMetrics.totalRevenue % 1 !== 0)}
          </div>
          <div className="text-xs text-emerald-700 mt-1">
            Includes dynamic & micro-EV yield
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-neutral-500">Punctuality Cashback Pool</div>
          <div className="font-mono text-2xl font-bold text-[#EA580C] mt-1 tabular-nums">
            {formatInr(wallet.penaltyPoolBalance)}
          </div>
          <div className="text-xs text-neutral-600 mt-1">
            Funded by overstay fees → on-time exits
          </div>
        </div>
      </div>

      {/* Middle Split: Interactive Bay Matrix + Dead-Hour Worker & Pricing Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Bay Simulator */}
        <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0D0D0D]">
                Live Facility & Spatial Footprint Matrix
              </h2>
              <p className="text-xs text-neutral-600 mt-0.5">
                Click any bay to toggle occupancy. Dropping below {pricingPolicy.deadHourThresholdPct}% automatically triggers a Flash Dead-Hour discount.
              </p>
            </div>
            <select
              aria-label="Select parking facility to manage"
              value={activeLot?.id || ''}
              onChange={(e) => setSelectedLotId(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] max-w-xs focus:outline-none focus:border-[#F97316]"
            >
              {lots.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  {lot.name} ({formatCategoryLabel(lot.category)})
                </option>
              ))}
            </select>
          </div>

          {!activeLot ? (
            <div className="py-10 text-center text-sm text-neutral-600">
              No facilities loaded yet. Search a location on Find Parking or onboard a micro-shopfront.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 pb-3 border-b border-neutral-200 tabular-nums">
                <span>
                  Base:{' '}
                  <strong className="font-mono text-[#0D0D0D]">
                    {formatInr(activeLot.baseHourlyRate)}/hr
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Live:{' '}
                  <strong className="font-mono text-[#EA580C]">
                    {formatInr(activeLot.dynamicHourlyRate)}/hr
                  </strong>{' '}
                  <span className={activeLot.isFlashDeadHour ? 'text-[#F97316] font-semibold' : ''}>
                    ({activeLot.pricingLabel})
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Occupancy:{' '}
                  <strong className="font-mono text-[#0D0D0D]">{activeLotStats?.occupancyPct}%</strong>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {activeLot.bays.map((bay) => {
                  const nextStatus = NEXT_STATUS_CYCLE[bay.status];
                  const statusColor =
                    bay.status === 'available'
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                      : bay.status === 'leaving_soon'
                        ? 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]'
                        : bay.status === 'held'
                          ? 'border-[#F97316] bg-amber-50 text-[#0D0D0D]'
                          : 'border-neutral-300 bg-neutral-100 text-neutral-800';

                  const statusLabel =
                    bay.status === 'available'
                      ? 'Free'
                      : bay.status === 'leaving_soon'
                        ? `Leaving ${bay.leavingInMins ?? 5}m`
                        : bay.status === 'held'
                          ? 'Locked (TTL)'
                          : bay.status === 'occupied'
                            ? 'Parked'
                            : 'Maintenance';

                  return (
                    <button
                      key={bay.id}
                      type="button"
                      onClick={() => onCycleBayStatus(activeLot.id, bay.id, nextStatus)}
                      className={`text-left p-3.5 rounded-xl border transition-colors hover:border-[#0D0D0D] cursor-pointer ${statusColor}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-sm font-bold tabular-nums">{bay.code}</span>
                        <span className="text-[10px] font-semibold text-[#0D0D0D]">
                          {bay.footprint}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-2">
                        <span className="text-xs font-semibold">{statusLabel}</span>
                        {bay.isEv && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#EA580C] tabular-nums">
                            <Zap className="w-3 h-3" />
                            {bay.chargerKw}kW
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] opacity-75 font-mono truncate mt-0.5">
                        {bay.vehiclePlate || bay.chargerPlug || 'Click to toggle'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 45-Minute Predictive Occupancy Curve */}
              <div className="pt-4 border-t border-neutral-200">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0D0D0D]">
                      Arrival Probability & 45-Min Occupancy Curve
                    </h3>
                    <p className="text-xs text-neutral-600">
                      Feeds the Express Arrival Confidence Score alongside active booking expiries & Leaving Soon pings.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-neutral-500 tabular-nums">
                    Dead-hour &lt;{pricingPolicy.deadHourThresholdPct}%
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-3 items-end h-28 pt-4">
                  {(['Now', '+15 min', '+30 min', '+45 min'] as const).map((label, idx) => {
                    const value =
                      idx === 0 && activeLotStats
                        ? activeLotStats.occupancyPct
                        : activeLot.predictedOccupancy[idx];
                    const isSurge = value >= pricingPolicy.surgeThresholdPct;
                    const isDeadHour = value < pricingPolicy.deadHourThresholdPct;

                    return (
                      <div key={label} className="flex flex-col items-center gap-1.5 h-full justify-end">
                        <span className="font-mono text-xs font-bold text-[#0D0D0D] tabular-nums">
                          {value}%
                        </span>
                        <div className="w-full bg-neutral-100 rounded-md h-16 flex items-end overflow-hidden">
                          <div
                            style={{ height: `${Math.max(8, value)}%` }}
                            className={`w-full rounded-t-md transition-all duration-300 ${
                              isSurge
                                ? 'bg-[#0D0D0D]'
                                : isDeadHour
                                  ? 'bg-[#FDBA74]'
                                  : 'bg-[#F97316]'
                            }`}
                          />
                        </div>
                        <span className="text-[11px] text-neutral-600">{label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right: Temporal Left-Over Worker + Dynamic Yield Sliders */}
        <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
          {/* Express 15-Min Dead-Hour Worker Card */}
          <div className="p-4 rounded-xl bg-[#FFF7ED] border border-[#FDBA74] space-y-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0D0D0D]">
                <Flame className="w-4 h-4 text-[#F97316]" />
                <span>Dead-Hour Yield Worker (15-min Cron)</span>
              </div>
              <p className="text-xs text-neutral-700 mt-1">
                Scans lots below {pricingPolicy.deadHourThresholdPct}% occupancy and pushes -{pricingPolicy.deadHourDiscountPct}% Flash Discounts via Socket.io.
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-neutral-700 pt-2 border-t border-[#FED7AA] tabular-nums">
              <span>
                Last sweep:{' '}
                <strong className="font-mono text-[#0D0D0D]">
                  {new Date(deadHourWorker.lastRunAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </strong>{' '}
                · {portfolioMetrics.flashDiscountLots} active
              </span>
              <button
                type="button"
                disabled={sweeping}
                onClick={() => void handleManualSweep()}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#F97316] ${sweeping ? 'animate-spin' : ''}`} />
                <span>Run Sweep Now</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#F97316]" />
              <h2 className="text-base font-bold text-[#0D0D0D]">
                Dynamic Surge & Dead-Hour Sliders
              </h2>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pricingPolicy.dynamicEnabled}
              onClick={() =>
                onUpdatePricingPolicy({
                  ...pricingPolicy,
                  dynamicEnabled: !pricingPolicy.dynamicEnabled,
                })
              }
              className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                pricingPolicy.dynamicEnabled
                  ? 'bg-[#0D0D0D] text-white border-[#0D0D0D]'
                  : 'bg-white text-neutral-600 border-neutral-300'
              }`}
            >
              {pricingPolicy.dynamicEnabled ? 'Auto-Yield On' : 'Flat Rate'}
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="dead-hour-discount" className="font-medium text-[#0D0D0D]">
                  Flash Dead-Hour Discount (&lt;{pricingPolicy.deadHourThresholdPct}% full)
                </label>
                <span className="font-mono font-bold text-[#F97316] tabular-nums">
                  -{pricingPolicy.deadHourDiscountPct}%
                </span>
              </div>
              <input
                id="dead-hour-discount"
                type="range"
                min={30}
                max={50}
                step={5}
                disabled={!pricingPolicy.dynamicEnabled}
                value={pricingPolicy.deadHourDiscountPct}
                onChange={(e) =>
                  onUpdatePricingPolicy({
                    ...pricingPolicy,
                    deadHourDiscountPct: Number(e.target.value),
                  })
                }
                className="w-full accent-[#F97316]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="dead-hour-threshold" className="font-medium text-[#0D0D0D]">
                  Dead-Hour Occupancy Trigger
                </label>
                <span className="font-mono font-bold text-[#0D0D0D] tabular-nums">
                  &lt;{pricingPolicy.deadHourThresholdPct}%
                </span>
              </div>
              <input
                id="dead-hour-threshold"
                type="range"
                min={15}
                max={45}
                step={5}
                disabled={!pricingPolicy.dynamicEnabled}
                value={pricingPolicy.deadHourThresholdPct}
                onChange={(e) =>
                  onUpdatePricingPolicy({
                    ...pricingPolicy,
                    deadHourThresholdPct: Number(e.target.value),
                  })
                }
                className="w-full accent-[#F97316]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="surge-markup" className="font-medium text-[#0D0D0D]">
                  Peak Demand Markup (≥{pricingPolicy.surgeThresholdPct}%)
                </label>
                <span className="font-mono font-bold text-[#0D0D0D] tabular-nums">
                  +{pricingPolicy.surgeMarkupPct}%
                </span>
              </div>
              <input
                id="surge-markup"
                type="range"
                min={10}
                max={45}
                step={5}
                disabled={!pricingPolicy.dynamicEnabled}
                value={pricingPolicy.surgeMarkupPct}
                onChange={(e) =>
                  onUpdatePricingPolicy({
                    ...pricingPolicy,
                    surgeMarkupPct: Number(e.target.value),
                  })
                }
                className="w-full accent-[#0D0D0D]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="ev-bundle" className="font-medium text-[#0D0D0D]">
                  Base EV Charging Bundle Add-On
                </label>
                <span className="font-mono font-bold text-[#F97316] tabular-nums">
                  +{formatInr(pricingPolicy.evBundlePerHour)}/hr
                </span>
              </div>
              <input
                id="ev-bundle"
                type="range"
                min={15}
                max={100}
                step={5}
                value={pricingPolicy.evBundlePerHour}
                onChange={(e) =>
                  onUpdatePricingPolicy({
                    ...pricingPolicy,
                    evBundlePerHour: Number(e.target.value),
                  })
                }
                className="w-full accent-[#F97316]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Live Revenue Ledger */}
      <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#0D0D0D]">Live Revenue & Cashback Payout Ledger</h2>
          <span className="text-xs text-neutral-500 tabular-nums">
            {revenueEntries.length} transactions
          </span>
        </div>

        {revenueEntries.length === 0 ? (
          <div className="px-6 py-8 text-sm text-neutral-600 text-center">
            Lock a bay from Find Parking to watch real-time holds, check-ins, overstay fees, and punctuality cashback stream into the ₹ ledger.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 font-semibold">
                  <th className="py-2.5 px-6">Booking</th>
                  <th className="py-2.5 px-4">Site & Bay</th>
                  <th className="py-2.5 px-4">Vehicle</th>
                  <th className="py-2.5 px-4">State</th>
                  <th className="py-2.5 px-4 text-right">Base</th>
                  <th className="py-2.5 px-4 text-right">Cashback</th>
                  <th className="py-2.5 px-4 text-right">Overstay</th>
                  <th className="py-2.5 px-6 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-neutral-700">
                {revenueEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#FFF8F3]">
                    <td className="py-3 px-6 font-mono text-[#0D0D0D] tabular-nums">{entry.id}</td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-[#0D0D0D]">{entry.lotName}</span> ·{' '}
                      <span className="font-mono">{entry.bayCode}</span>
                    </td>
                    <td className="py-3 px-4 font-mono">{entry.plate}</td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          entry.status === 'settled'
                            ? 'text-emerald-700 font-semibold'
                            : entry.status === 'active'
                              ? 'text-[#F97316] font-semibold'
                              : 'text-[#0D0D0D] font-semibold'
                        }
                      >
                        {entry.status === 'settled'
                          ? 'Done'
                          : entry.status === 'active'
                            ? 'Parked'
                            : 'Locked'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatInr(entry.baseAmount, entry.baseAmount % 1 !== 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 tabular-nums">
                      {entry.cashbackBonus > 0 ? `+${formatInr(entry.cashbackBonus)}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatInr(entry.overstayAmount, entry.overstayAmount % 1 !== 0)}
                    </td>
                    <td className="py-3 px-6 text-right font-mono font-bold text-[#EA580C] tabular-nums">
                      {formatInr(entry.totalAmount, entry.totalAmount % 1 !== 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
