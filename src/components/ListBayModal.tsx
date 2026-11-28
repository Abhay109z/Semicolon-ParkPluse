import React, { useState } from 'react';
import { Store, X } from 'lucide-react';
import type {
  AccessType,
  EvPlugType,
  LatLngLiteral,
  LotCategory,
  ParkingBay,
  ParkingLot,
  PricingPolicy,
  VehicleFootprint,
} from '../types/parking';
import { applyPricingPolicyToLot } from '../utils/parkingEnrichment';

interface ListBayModalProps {
  anchorLocation: LatLngLiteral;
  anchorAreaName: string;
  pricingPolicy: PricingPolicy;
  defaultHostName?: string;
  defaultBusinessName?: string;
  onClose: () => void;
  onPublishLot: (lot: ParkingLot) => Promise<void>;
}

const PLUG_POWER_MAP: Record<EvPlugType, number> = {
  '15A Domestic': 3.3,
  'Type 2 AC': 11,
  'CCS2 DC Fast': 60,
};

export const ListBayModal: React.FC<ListBayModalProps> = ({
  anchorLocation,
  anchorAreaName,
  pricingPolicy,
  defaultHostName,
  defaultBusinessName,
  onClose,
  onPublishLot,
}) => {
  const [name, setName] = useState(defaultBusinessName || '');
  const [hostName, setHostName] = useState(defaultHostName || '');
  const [category, setCategory] = useState<LotCategory>('p2p_driveway');
  const [accessType, setAccessType] = useState<AccessType>('qr_gate');
  const [footprint, setFootprint] = useState<VehicleFootprint>('Leftover-Nook');
  const [bayCount, setBayCount] = useState(3);
  const [baseHourlyRate, setBaseHourlyRate] = useState(30);
  const [entryGateLabel, setEntryGateLabel] = useState('Main Road Entry Apron');
  const [pedestrianExitLabel, setPedestrianExitLabel] = useState('Market Side Walk Exit');
  const [hasEvCharger, setHasEvCharger] = useState(true);
  const [chargerPlug, setChargerPlug] = useState<EvPlugType>('15A Domestic');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const id = `micro-${Date.now()}`;
    const offsetLat = (Math.random() - 0.5) * 0.004;
    const offsetLng = (Math.random() - 0.5) * 0.004;
    const baseLoc = {
      lat: anchorLocation.lat + offsetLat,
      lng: anchorLocation.lng + offsetLng,
    };

    const powerKw = PLUG_POWER_MAP[chargerPlug];

    const bays: ParkingBay[] = Array.from({ length: bayCount }, (_, idx) => {
      const evBay = hasEvCharger && idx < Math.max(1, Math.ceil(bayCount / 2));
      const bayFootprint: VehicleFootprint =
        idx === bayCount - 1 && bayCount > 1 ? 'Leftover-Nook' : footprint;
      return {
        id: `${id}-bay-${idx + 1}`,
        code:
          bayFootprint === 'Leftover-Nook'
            ? `NK-0${idx + 1}`
            : bayFootprint === '2W'
              ? `2W-0${idx + 1}`
              : `MS-0${idx + 1}`,
        lotId: id,
        status: 'available',
        footprint: bayFootprint,
        spaceNote:
          bayFootprint === 'Leftover-Nook'
            ? 'After-hours shopfront / corner nook'
            : evBay && chargerPlug === '15A Domestic'
              ? 'Outdoor 15A micro-host socket'
              : 'Zero-hardware browser QR bay',
        isEv: evBay,
        chargerKw: evBay ? powerKw : 0,
        chargerPlug: evBay ? chargerPlug : null,
      };
    });

    const newLot = applyPricingPolicyToLot(
      {
        id,
        placeId: id,
        name: name.trim() || `Micro-Shopfront near ${anchorAreaName}`,
        address: `Zero-Hardware Micro-Host · Near ${anchorAreaName}`,
        location: baseLoc,
        entryGateLocation: { lat: baseLoc.lat - 0.00045, lng: baseLoc.lng - 0.00035 },
        pedestrianExitLocation: { lat: baseLoc.lat + 0.0004, lng: baseLoc.lng + 0.00035 },
        entryGateLabel: entryGateLabel.trim() || 'Main Road Entry Apron',
        pedestrianExitLabel: pedestrianExitLabel.trim() || 'Market Side Walk Exit',
        category,
        hostName: hostName.trim() || 'Verified Shopfront Host',
        accessType,
        baseHourlyRate,
        dynamicHourlyRate: baseHourlyRate,
        pricingLabel: 'Standard demand',
        pricingDeltaPct: 0,
        isOnline: true,
        cameraFeedId: category === 'ev_hub' ? 'cam_ev_hub' : 'cam_driveway',
        evChargers: [],
        bays,
        predictedOccupancy: [0, 20, 32, 28],
        isCustomP2P: true,
      },
      pricingPolicy
    );

    await onPublishLot(newLot);
    setSubmitting(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="list-bay-modal-title"
    >
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-5 bg-[#0D0D0D] text-white">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#F97316]">
              <Store className="w-3.5 h-3.5" />
              <span>30-Second Micro-Shopfront Onboarding</span>
            </div>
            <h2 id="list-bay-modal-title" className="text-lg font-bold mt-0.5">
              Go Online Like Uber — ₹0 Hardware
            </h2>
            <p className="text-xs text-neutral-400 mt-1">
              Drop a pin near {anchorAreaName}, list 1–5 spots or leftover nooks, and verify driver QRs directly on your smartphone browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close listing dialog"
            className="p-1.5 text-neutral-400 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <div>
            <label htmlFor="lot-name" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
              Shopfront / Clinic / Driveway Name
            </label>
            <input
              id="lot-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sharma Medical Forecourt & 15A Socket"
              className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="host-name" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                Host / Shopkeeper Name
              </label>
              <input
                id="host-name"
                type="text"
                required
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="e.g. Rohan Verma"
                className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
            </div>

            <div>
              <label htmlFor="lot-category" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                Space Type
              </label>
              <select
                id="lot-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as LotCategory)}
                className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              >
                <option value="p2p_driveway">Micro-Shopfront / Driveway</option>
                <option value="commercial">Commercial Lot</option>
                <option value="ev_hub">EV Charging Hub</option>
                <option value="campus">Clinic / Apartment Forecourt</option>
              </select>
            </div>
          </div>

          {/* Quick 1–5 Spots Slider + Rate + Footprint */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="bay-count" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                Spots (1–5)
              </label>
              <select
                id="bay-count"
                value={bayCount}
                onChange={(e) => setBayCount(Number(e.target.value))}
                className="w-full h-10 px-2.5 font-mono text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Spot' : 'Spots'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hourly-rate" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                Rate ₹/hr
              </label>
              <input
                id="hourly-rate"
                type="number"
                min={15}
                max={300}
                step={5}
                value={baseHourlyRate}
                onChange={(e) => setBaseHourlyRate(Math.max(15, Number(e.target.value) || 30))}
                className="w-full h-10 px-3 font-mono text-sm bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
            </div>

            <div>
              <label htmlFor="bay-footprint" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                Footprint
              </label>
              <select
                id="bay-footprint"
                value={footprint}
                onChange={(e) => setFootprint(e.target.value as VehicleFootprint)}
                className="w-full h-10 px-2 text-xs bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              >
                <option value="Leftover-Nook">Leftover-Nook</option>
                <option value="2W">2-Wheeler (2W)</option>
                <option value="Compact">Compact Car</option>
                <option value="SUV">SUV / Full</option>
              </select>
            </div>

            <div>
              <label htmlFor="access-type" className="block text-xs font-semibold text-[#0D0D0D] mb-1.5">
                Verification
              </label>
              <select
                id="access-type"
                value={accessType}
                onChange={(e) => setAccessType(e.target.value as AccessType)}
                className="w-full h-10 px-2 text-xs bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              >
                <option value="qr_gate">Browser QR</option>
                <option value="otp_keypad">6-Digit OTP</option>
                <option value="anpr_auto">Camera AI</option>
              </select>
            </div>
          </div>

          {/* Dual-Coordinate Entry & Pedestrian Gate Labels */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="entry-gate" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                Vehicle Entry Gate Pin
              </label>
              <input
                id="entry-gate"
                type="text"
                value={entryGateLabel}
                onChange={(e) => setEntryGateLabel(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
            </div>
            <div>
              <label htmlFor="ped-exit" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                Pedestrian Exit Pin
              </label>
              <input
                id="ped-exit"
                type="text"
                value={pedestrianExitLabel}
                onChange={(e) => setPedestrianExitLabel(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-neutral-300 rounded-lg text-[#0D0D0D] focus:outline-none focus:border-[#F97316]"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 pb-1 border-t border-neutral-200">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0D0D0D] cursor-pointer">
              <input
                type="checkbox"
                checked={hasEvCharger}
                onChange={(e) => setHasEvCharger(e.target.checked)}
                className="rounded border-neutral-300 accent-[#F97316]"
              />
              <span>Includes 15A Socket / EV Charger</span>
            </label>

            {hasEvCharger && (
              <select
                aria-label="Select EV plug type"
                value={chargerPlug}
                onChange={(e) => setChargerPlug(e.target.value as EvPlugType)}
                className="h-8 px-2 text-xs font-mono bg-white border border-neutral-300 rounded-md text-[#0D0D0D]"
              >
                <option value="15A Domestic">15A Domestic (3.3 kW)</option>
                <option value="Type 2 AC">Type 2 AC (11 kW)</option>
                <option value="CCS2 DC Fast">CCS2 DC Fast (60 kW)</option>
              </select>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#0D0D0D] bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Going Online...' : 'Go Online Live Now'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
