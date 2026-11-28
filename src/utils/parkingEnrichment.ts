import type {
  AccessType,
  ArrivalForecast,
  EvChargerSpec,
  EvPlugType,
  LatLngLiteral,
  LotCategory,
  ParkingBay,
  ParkingLot,
  PricingPolicy,
  VehicleFootprint,
} from '../types/parking';

export interface PresetCameraFeed {
  id: string;
  label: string;
  facilityType: string;
  imageUrl: string;
  bayCount: number;
  locationNote: string;
}

export const PRESET_CAMERA_FEEDS: PresetCameraFeed[] = [
  {
    id: 'cam_garage',
    label: 'Level 2 Covered Deck — Camera North-01',
    facilityType: 'Commercial Garage',
    imageUrl: '/src/assets/images/cam_bay_garage_1795844144565.jpg',
    bayCount: 6,
    locationNote: '6 striped indoor bays · Overhead wide-angle CCTV feed',
  },
  {
    id: 'cam_driveway',
    label: 'Residential & Shopfront Forecourt — Camera West-04',
    facilityType: 'Micro-Shopfront & Nooks',
    imageUrl: '/src/assets/images/cam_bay_driveway_1795844145942.jpg',
    bayCount: 4,
    locationNote: '4 shared shopfront bays + 15A micro-host outlet',
  },
  {
    id: 'cam_ev_hub',
    label: 'DC Fast-Charge EV Row — Camera EV-02',
    facilityType: 'EV Smart Bay Hub',
    imageUrl: '/src/assets/images/cam_bay_ev_hub_1795844147010.jpg',
    bayCount: 4,
    locationNote: '4 fast-charge bays (60–120 kW CCS2) · Automated EV allocation',
  },
];

export const DEFAULT_PRICING_POLICY: PricingPolicy = {
  dynamicEnabled: true,
  idleDiscountPct: 20,
  deadHourThresholdPct: 30,
  deadHourDiscountPct: 40,
  surgeThresholdPct: 80,
  surgeMarkupPct: 25,
  evBundlePerHour: 35,
};

export function formatInr(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (showDecimals || safe % 1 !== 0) {
    return `₹${safe.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `₹${Math.round(safe).toLocaleString('en-IN')}`;
}

export function formatArrivalClock(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return 'Soon';
  }
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function buildEvChargersSummary(
  bays: ParkingBay[],
  baseHourlyRate: number,
  evBundlePerHour = 35
): EvChargerSpec[] {
  const grouped = new Map<
    EvPlugType,
    { powerKw: number; totalCount: number; availableCount: number; isMicroHost: boolean }
  >();

  for (const bay of bays) {
    if (!bay.isEv || !bay.chargerPlug) continue;
    const isAvail = bay.status === 'available' || bay.status === 'leaving_soon';
    const existing = grouped.get(bay.chargerPlug);
    if (existing) {
      existing.totalCount += 1;
      existing.availableCount += isAvail ? 1 : 0;
      existing.powerKw = Math.max(existing.powerKw, bay.chargerKw);
    } else {
      grouped.set(bay.chargerPlug, {
        powerKw: bay.chargerKw || (bay.chargerPlug === '15A Domestic' ? 3.3 : 11),
        totalCount: 1,
        availableCount: isAvail ? 1 : 0,
        isMicroHost: bay.chargerPlug === '15A Domestic',
      });
    }
  }

  return Array.from(grouped.entries()).map(([plugType, info]) => {
    const chargerAddon =
      plugType === 'CCS2 DC Fast'
        ? Math.round(evBundlePerHour * 1.4)
        : plugType === 'Type 2 AC'
          ? evBundlePerHour
          : Math.max(10, Math.round(evBundlePerHour * 0.45));
    return {
      plugType,
      powerKw: info.powerKw,
      bundledRateInr: Math.round(baseHourlyRate + chargerAddon),
      totalCount: info.totalCount,
      availableCount: info.availableCount,
      isMicroHost: info.isMicroHost,
    };
  });
}

export function computeDynamicRate(
  baseRate: number,
  occupancyPct: number,
  policy: PricingPolicy
): { rate: number; label: string; deltaPct: number; isFlashDeadHour: boolean } {
  if (!policy.dynamicEnabled) {
    return {
      rate: Math.round(baseRate),
      label: 'Standard flat rate',
      deltaPct: 0,
      isFlashDeadHour: false,
    };
  }

  let multiplier = 1;
  let label = 'Standard demand';
  let deltaPct = 0;
  let isFlashDeadHour = false;

  if (occupancyPct < policy.deadHourThresholdPct) {
    multiplier = 1 - policy.deadHourDiscountPct / 100;
    deltaPct = -policy.deadHourDiscountPct;
    label = `Flash Dead-Hour -${policy.deadHourDiscountPct}%`;
    isFlashDeadHour = true;
  } else if (occupancyPct <= 48) {
    multiplier = 1 - policy.idleDiscountPct / 100;
    deltaPct = -policy.idleDiscountPct;
    label = `Off-peak idle -${policy.idleDiscountPct}%`;
  } else if (occupancyPct >= policy.surgeThresholdPct) {
    multiplier = 1 + policy.surgeMarkupPct / 100;
    deltaPct = policy.surgeMarkupPct;
    label = `Peak hub +${policy.surgeMarkupPct}%`;
  }

  const finalRate = Math.max(10, Math.round(baseRate * multiplier));
  return { rate: finalRate, label, deltaPct, isFlashDeadHour };
}

export function getOccupancyStats(lot: ParkingLot) {
  const total = lot.bays.length;
  const available = lot.bays.filter((b) => b.status === 'available').length;
  const leavingSoon = lot.bays.filter((b) => b.status === 'leaving_soon').length;
  const held = lot.bays.filter((b) => b.status === 'held').length;
  const occupied = lot.bays.filter((b) => b.status === 'occupied').length;
  const evTotal = lot.bays.filter((b) => b.isEv).length;
  const evAvailable = lot.bays.filter(
    (b) => b.isEv && (b.status === 'available' || b.status === 'leaving_soon')
  ).length;
  const nookTotal = lot.bays.filter(
    (b) => b.footprint === 'Leftover-Nook' || b.footprint === '2W'
  ).length;
  const nookAvailable = lot.bays.filter(
    (b) =>
      (b.footprint === 'Leftover-Nook' || b.footprint === '2W') &&
      (b.status === 'available' || b.status === 'leaving_soon')
  ).length;
  const occupancyPct =
    total > 0 ? Math.round(((occupied + held + leavingSoon) / total) * 100) : 0;

  return {
    total,
    available,
    leavingSoon,
    held,
    occupied,
    evTotal,
    evAvailable,
    nookTotal,
    nookAvailable,
    occupancyPct,
  };
}

export function computeFallbackArrivalForecast(
  lot: ParkingLot,
  driveEtaMins = 8
): ArrivalForecast {
  const stats = getOccupancyStats(lot);
  const now = Date.now();
  const arrivalDate = new Date(now + driveEtaMins * 60 * 1000);
  const historicalFreePct = Math.max(10, Math.min(92, 100 - lot.predictedOccupancy[1]));
  const projectedOpen = stats.available + stats.leavingSoon * 0.85;
  const liveRatio = Math.min(100, (projectedOpen / Math.max(1, stats.total)) * 100);
  let score = Math.round(liveRatio * 0.72 + historicalFreePct * 0.28);
  if (stats.available >= 2) score = Math.max(score, 66);
  if (stats.available === 0 && stats.leavingSoon === 0) score = Math.min(score, 26);
  score = Math.max(8, Math.min(99, score));

  return {
    score,
    label: score >= 75 ? 'High Confidence' : score >= 45 ? 'Moderate' : 'Tight',
    arrivalTimeIso: arrivalDate.toISOString(),
    driveEtaMins,
    signals: {
      currentOpen: stats.available,
      expiringBeforeArrival: 0,
      leavingSoonPings: stats.leavingSoon,
      historicalFreePct,
    },
  };
}

export function applyPricingPolicyToLot(lot: ParkingLot, policy: PricingPolicy): ParkingLot {
  const stats = getOccupancyStats(lot);
  const pricing = computeDynamicRate(lot.baseHourlyRate, stats.occupancyPct, policy);
  const evChargers = buildEvChargersSummary(lot.bays, pricing.rate, policy.evBundlePerHour);
  return {
    ...lot,
    entryGateLocation: lot.entryGateLocation ?? {
      lat: lot.location.lat + 0.00025,
      lng: lot.location.lng - 0.00022,
    },
    pedestrianExitLocation: lot.pedestrianExitLocation ?? {
      lat: lot.location.lat - 0.00024,
      lng: lot.location.lng + 0.00026,
    },
    entryGateLabel: lot.entryGateLabel || 'Vehicle Entry Gate (Roadside)',
    pedestrianExitLabel: lot.pedestrianExitLabel || 'Pedestrian Exit Gate (Market Side)',
    dynamicHourlyRate: pricing.rate,
    pricingLabel: pricing.label,
    pricingDeltaPct: pricing.deltaPct,
    isFlashDeadHour: pricing.isFlashDeadHour,
    evChargers,
  };
}

export function haversineDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Dual-Coordinate Total Doorstep Time estimator (Drive to Vehicle Entry Gate + Walk from Pedestrian Exit Gate).
 */
export function estimateDoorstepMins(
  driverOrigin: LatLngLiteral,
  lot: ParkingLot,
  destination: LatLngLiteral
): { driveMins: number; walkMins: number; totalMins: number } {
  const driveDist = haversineDistanceMeters(driverOrigin, lot.entryGateLocation);
  const walkDist = haversineDistanceMeters(lot.pedestrianExitLocation, destination);
  const driveMins = Math.max(2, Math.round(driveDist / 360));
  const walkMins = Math.max(1, Math.round(walkDist / 72));
  return { driveMins, walkMins, totalMins: driveMins + walkMins };
}

export function enrichGooglePlaceToParkingLot(
  place: {
    id: string;
    displayName: string;
    formattedAddress: string;
    location: { lat: number; lng: number };
    rating?: number;
  },
  index: number,
  policy: PricingPolicy
): ParkingLot {
  const seed = hashString(place.id || place.displayName || String(index));
  const categories: LotCategory[] = ['commercial', 'ev_hub', 'p2p_driveway', 'campus'];
  const category: LotCategory =
    index === 0
      ? 'commercial'
      : index === 1
        ? 'ev_hub'
        : index === 2
          ? 'p2p_driveway'
          : categories[seed % categories.length];

  const accessTypes: AccessType[] = ['qr_gate', 'anpr_auto', 'otp_keypad'];
  const accessType: AccessType =
    category === 'p2p_driveway'
      ? 'otp_keypad'
      : category === 'ev_hub'
        ? 'anpr_auto'
        : accessTypes[seed % accessTypes.length];

  const cameraFeedId =
    category === 'ev_hub'
      ? 'cam_ev_hub'
      : category === 'p2p_driveway'
        ? 'cam_driveway'
        : 'cam_garage';

  const bayCount = category === 'p2p_driveway' ? 4 : category === 'ev_hub' ? 6 : 8;
  const prefix = category === 'ev_hub' ? 'E' : category === 'p2p_driveway' ? 'M' : 'A';
  const plateStates = ['CG-07-EV', 'KA-01-EV', 'DL-08-CA', 'MH-12-PQ', 'TS-07-GH', 'HR-26-DK'];

  const forceDeadHourLot = index === 2 || index === 5;

  const bays: ParkingBay[] = Array.from({ length: bayCount }, (_, i) => {
    const baySeed = seed + i * 31;

    let footprint: VehicleFootprint = 'Compact';
    let spaceNote: string | undefined;
    if (i === bayCount - 1) {
      footprint = 'Leftover-Nook';
      spaceNote =
        category === 'p2p_driveway'
          ? 'After-hours shopfront apron'
          : 'Corner pillar gap · Compact/2W';
    } else if (i === bayCount - 2 && bayCount >= 4) {
      footprint = '2W';
      spaceNote = 'Between-pillar 2-wheeler strip';
    } else if (i === 0 || i === 1) {
      footprint = 'SUV';
    }

    let isEv = false;
    let chargerKw = 0;
    let chargerPlug: EvPlugType | null = null;

    if (category === 'ev_hub') {
      isEv = true;
      if (i % 2 === 0) {
        chargerKw = 120;
        chargerPlug = 'CCS2 DC Fast';
      } else {
        chargerKw = 22;
        chargerPlug = 'Type 2 AC';
      }
    } else if (category === 'p2p_driveway') {
      if (i <= 1) {
        isEv = true;
        chargerKw = 3.3;
        chargerPlug = '15A Domestic';
        spaceNote = spaceNote || 'Outdoor 15A domestic socket (micro-host)';
      }
    } else if (category === 'commercial') {
      if (i === 0) {
        isEv = true;
        chargerKw = 60;
        chargerPlug = 'CCS2 DC Fast';
      } else if (i === 1 || i === 2) {
        isEv = true;
        chargerKw = 11;
        chargerPlug = 'Type 2 AC';
      }
    } else if (i === 0) {
      isEv = true;
      chargerKw = 7.4;
      chargerPlug = 'Type 2 AC';
    }

    let status: ParkingBay['status'];
    if (forceDeadHourLot) {
      status = i === 0 ? 'occupied' : 'available';
    } else if (i === 0 || i === bayCount - 1) {
      status = 'available';
    } else if (i === 1 && index < 4) {
      status = 'leaving_soon';
    } else if (baySeed % 5 === 0) {
      status = 'available';
    } else if (baySeed % 7 === 0) {
      status = 'held';
    } else if (baySeed % 3 === 0) {
      status = 'available';
    } else {
      status = 'occupied';
    }

    const plate =
      status === 'occupied' || status === 'leaving_soon'
        ? `${plateStates[baySeed % plateStates.length]}-${1000 + (baySeed % 8999)}`
        : undefined;

    return {
      id: `${place.id}-bay-${i + 1}`,
      code: footprint === 'Leftover-Nook' ? `NK-0${i + 1}` : footprint === '2W' ? `2W-0${i + 1}` : `${prefix}-0${i + 1}`,
      lotId: place.id,
      status,
      footprint,
      spaceNote,
      isEv,
      chargerKw,
      chargerPlug,
      vehiclePlate: plate,
      leavingInMins: status === 'leaving_soon' ? 3 + (baySeed % 4) : undefined,
    };
  });

  const baseHourlyRate =
    category === 'p2p_driveway'
      ? 25 + (seed % 4) * 5
      : category === 'ev_hub'
        ? 60 + (seed % 5) * 10
        : 40 + (seed % 6) * 10;

  const hostNames: Record<LotCategory, string> = {
    commercial: 'ParkPluse Commercial Partner',
    ev_hub: 'VoltGrid India EV Partner',
    p2p_driveway: 'Micro-Shopfront Host',
    campus: 'Campus Visitor Access Layer',
  };

  // Distinct Vehicle Entry Gate vs Pedestrian Exit Gate coordinates for Dual-Coordinate Doorstep ETA
  const gateShiftLat = ((seed % 7) - 3) * 0.00012;
  const gateShiftLng = (((seed >> 3) % 7) - 3) * 0.00012;
  const entryGateLocation: LatLngLiteral = {
    lat: place.location.lat + 0.00032 + gateShiftLat,
    lng: place.location.lng - 0.00028 + gateShiftLng,
  };
  const pedestrianExitLocation: LatLngLiteral = {
    lat: place.location.lat - 0.00028 - gateShiftLat,
    lng: place.location.lng + 0.00032 - gateShiftLng,
  };

  const occupiedCount = bays.filter((b) => b.status !== 'available').length;
  const nowPct = Math.round((occupiedCount / bays.length) * 100);
  const p15 = Math.max(12, Math.min(98, nowPct + ((seed % 15) - 7)));
  const p30 = Math.max(12, Math.min(98, p15 + ((seed % 19) - 8)));
  const p45 = Math.max(12, Math.min(98, p30 + ((seed % 17) - 9)));

  const lot: ParkingLot = {
    id: place.id,
    placeId: place.id,
    name: place.displayName,
    address: place.formattedAddress,
    location: place.location,
    entryGateLocation,
    pedestrianExitLocation,
    entryGateLabel: 'Main Road Vehicle Entry Gate',
    pedestrianExitLabel: 'Pedestrian Exit Shortcut',
    category,
    hostName: hostNames[category],
    accessType,
    baseHourlyRate,
    dynamicHourlyRate: baseHourlyRate,
    pricingLabel: 'Standard demand',
    pricingDeltaPct: 0,
    isFlashDeadHour: false,
    isOnline: true,
    rating: place.rating,
    cameraFeedId,
    evChargers: [],
    bays,
    predictedOccupancy: [nowPct, p15, p30, p45],
  };

  return applyPricingPolicyToLot(lot, policy);
}

export function formatCategoryLabel(category: LotCategory): string {
  switch (category) {
    case 'commercial':
      return 'Commercial Lot';
    case 'p2p_driveway':
      return 'Micro-Shopfront';
    case 'ev_hub':
      return 'EV Charger Hub';
    case 'campus':
      return 'Gated Campus';
  }
}

export function formatAccessLabel(accessType: AccessType): string {
  switch (accessType) {
    case 'qr_gate':
      return 'Browser QR Scan';
    case 'otp_keypad':
      return 'Zero-Hardware OTP';
    case 'anpr_auto':
      return 'Smart Camera Gate';
  }
}
