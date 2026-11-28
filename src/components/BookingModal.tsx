import React, { useMemo, useState } from 'react';
import { Footprints, Gift, Lock, Navigation, X, Zap } from 'lucide-react';
import type { ParkingBay, ParkingLot, PricingPolicy } from '../types/parking';
import { formatAccessLabel, formatInr } from '../utils/parkingEnrichment';

interface BookingModalProps {
  lot: ParkingLot;
  pricingPolicy: PricingPolicy;
  initialBayId?: string | null;
  defaultPlate?: string;
  trafficBufferMins: number;
  doorstepSummary?: { driveMins: number; walkMins: number; totalMins: number } | null;
  onClose: () => void;
  onConfirmHold: (payload: {
    lot: ParkingLot;
    bay: ParkingBay;
    vehiclePlate: string;
    bookedHours: number;
    hourlyRate: number;
    trafficBufferMins: number;
  }) => Promise<string | null>;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  lot,
  pricingPolicy,
  initialBayId,
  defaultPlate,
  trafficBufferMins,
  doorstepSummary,
  onClose,
  onConfirmHold,
}) => {
  const reservableBays = useMemo(
    () => lot.bays.filter((b) => b.status === 'available' || b.status === 'leaving_soon'),
    [lot.bays]
  );

  const [selectedBayId, setSelectedBayId] = useState<string>(
    () =>
      (initialBayId && reservableBays.find((b) => b.id === initialBayId)?.id) ||
      reservableBays[0]?.id ||
      ''
  );
  const [bookedHours, setBookedHours] = useState<number>(2);
  const [vehiclePlate, setVehiclePlate] = useState<string>(defaultPlate || 'CG-07-EV-4102');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedBay = reservableBays.find((b) => b.id === selectedBayId) ?? null;

  const evBundle = useMemo(() => {
    if (!selectedBay?.isEv) return 0;
    if (selectedBay.chargerPlug === 'CCS2 DC Fast') {
      return Math.round(pricingPolicy.evBundlePerHour * 1.4);
    }
    if (selectedBay.chargerPlug === '15A Domestic') {
      return Math.max(10, Math.round(pricingPolicy.evBundlePerHour * 0.45));
    }
    return pricingPolicy.evBundlePerHour;
  }, [selectedBay, pricingPolicy.evBundlePerHour]);

  const footprintMultiplier =
    selectedBay?.footprint === '2W'
      ? 0.5
      : selectedBay?.footprint === 'Leftover-Nook'
        ? 0.75
        : 1;

  const adjustedBaseRate = Math.max(10, Math.round(lot.dynamicHourlyRate * footprintMultiplier));
  const effectiveHourlyRate = Number((adjustedBaseRate + evBundle).toFixed(2));
  const totalEstimate = Number((effectiveHourlyRate * bookedHours).toFixed(2));
  const onTimeCashbackPreview = Math.max(15, Math.min(40, Math.round(totalEstimate * 0.15)));
  const totalAtomicShieldMins = 10 + trafficBufferMins;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBay) return;
    setError(null);
    setSubmitting(true);
    const err = await onConfirmHold({
      lot,
      bay: selectedBay,
      vehiclePlate: vehiclePlate.trim() || defaultPlate || 'CG-07-EV-4102',
      bookedHours,
      hourlyRate: effectiveHourlyRate,
      trafficBufferMins,
    });
    setSubmitting(false);
    if (err) {
      setError(err);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-5 bg-[#0D0D0D] text-white">
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F97316]">
              Atomic Lock + Zero-Turnaround Shield
            </div>
            <h2 id="booking-modal-title" className="text-lg font-bold truncate mt-0.5">
              Instant Lock Spot at {lot.name}
            </h2>
            <p className="text-xs text-neutral-400 mt-1 truncate">
              {lot.address} · {formatAccessLabel(lot.accessType)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reservation dialog"
            className="p-1.5 text-neutral-400 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Dual-Coordinate Entry & Pedestrian Exit Preview */}
          <div className="p-3.5 rounded-xl bg-[#FFF8F3] border border-[#FED7AA] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#0D0D0D]">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Navigation className="w-3.5 h-3.5 text-[#F97316]" />
                {lot.entryGateLabel}
              </span>
              <span aria-hidden="true" className="text-neutral-400">→</span>
              <span className="inline-flex items-center gap-1 font-semibold">
                <Footprints className="w-3.5 h-3.5 text-[#0D0D0D]" />
                {lot.pedestrianExitLabel}
              </span>
            </div>
            {doorstepSummary && (
              <span className="font-mono font-bold text-[#EA580C] tabular-nums">
                {doorstepSummary.totalMins}m Total Doorstep ({doorstepSummary.driveMins}m drive +{' '}
                {doorstepSummary.walkMins}m walk)
              </span>
            )}
          </div>

          {reservableBays.length === 0 ? (
            <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 text-sm text-neutral-600">
              All bays at this facility are currently occupied or atomically locked. Pick another lot or claim a live Spot Relay pin on the map.
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-[#0D0D0D]">
                    Select Bay by Footprint & EV Plug
                  </label>
                  <span className="text-xs text-neutral-500 tabular-nums">
                    {reservableBays.length} ready to lock
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {reservableBays.map((bay) => {
                    const active = bay.id === selectedBayId;
                    return (
                      <button
                        key={bay.id}
                        type="button"
                        onClick={() => setSelectedBayId(bay.id)}
                        className={`text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#F97316] bg-[#FFF7ED] text-[#0D0D0D]'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-sm font-bold tabular-nums">
                            {bay.code}
                          </span>
                          <span className="text-[10px] font-semibold text-[#0D0D0D]">
                            {bay.footprint}
                          </span>
                        </div>

                        {bay.isEv && bay.chargerPlug && (
                          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#EA580C] mt-1 tabular-nums">
                            <Zap className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {bay.chargerPlug} ({bay.chargerKw}kW)
                            </span>
                          </div>
                        )}

                        <div
                          className={`text-[11px] mt-1 ${
                            bay.status === 'leaving_soon'
                              ? 'text-[#EA580C] font-medium'
                              : 'text-emerald-700'
                          }`}
                        >
                          {bay.status === 'leaving_soon'
                            ? `Vacating in ${bay.leavingInMins ?? 4}m`
                            : bay.spaceNote
                              ? bay.spaceNote
                              : 'Free now'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="plate-input"
                    className="block text-xs font-semibold text-[#0D0D0D] mb-1.5"
                  >
                    Vehicle Registration Number
                  </label>
                  <input
                    id="plate-input"
                    type="text"
                    required
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value.toUpperCase())}
                    maxLength={15}
                    placeholder="CG-07-EV-4102"
                    className="w-full h-10 px-3 font-mono text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                    Booking Duration
                  </label>
                  <div className="grid grid-cols-5 gap-1 bg-neutral-100 p-1 rounded-lg border border-neutral-200">
                    {[1, 2, 3, 4, 6].map((hr) => (
                      <button
                        key={hr}
                        type="button"
                        onClick={() => setBookedHours(hr)}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors tabular-nums cursor-pointer ${
                          bookedHours === hr
                            ? 'bg-[#0D0D0D] text-white shadow-xs'
                            : 'text-neutral-600 hover:text-[#0D0D0D]'
                        }`}
                      >
                        {hr}h
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-t border-b border-neutral-200 py-4 space-y-2 text-sm">
                <div className="flex items-center justify-between text-neutral-600">
                  <span>
                    {selectedBay?.footprint === 'Leftover-Nook' || selectedBay?.footprint === '2W'
                      ? `${selectedBay.footprint} space tariff (${lot.pricingLabel})`
                      : `Dynamic bay rate (${lot.pricingLabel})`}
                  </span>
                  <span className="font-mono tabular-nums text-[#0D0D0D]">
                    {formatInr(adjustedBaseRate)}/hr
                  </span>
                </div>
                {selectedBay?.isEv && (
                  <div className="flex items-center justify-between text-neutral-600">
                    <span>
                      Bundled Park + Charge ({selectedBay.chargerPlug} · {selectedBay.chargerKw} kW)
                    </span>
                    <span className="font-mono tabular-nums text-[#EA580C]">
                      +{formatInr(evBundle)}/hr
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-neutral-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#F97316]" />
                    Atomic Race-Condition Shield
                  </span>
                  <span className="text-xs font-mono text-[#0D0D0D] tabular-nums">
                    10m + {trafficBufferMins}m traffic = {totalAtomicShieldMins}m lock
                  </span>
                </div>
                <div className="flex items-center justify-between text-neutral-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5 text-emerald-700" />
                    On-Time Exit Punctuality Cashback
                  </span>
                  <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                    Earn +{formatInr(onTimeCashbackPreview)} wallet credit
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-neutral-100 font-bold text-[#0D0D0D]">
                  <span>Estimated total ({bookedHours} hr)</span>
                  <span className="font-mono text-base tabular-nums text-[#EA580C]">
                    {formatInr(totalEstimate)}
                  </span>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-sm font-medium text-[#0D0D0D] bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !selectedBay}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{submitting ? 'Freezing Bay...' : `Lock Spot (${totalAtomicShieldMins}m Shield)`}</span>
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
