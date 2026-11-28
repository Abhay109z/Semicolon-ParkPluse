import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getSocketUrl } from '../utils/env';
import type {
  BlockedCarAlert,
  DeadHourWorkerStatus,
  DriverWallet,
  ParkingLot,
  SpotRelayListing,
} from '../types/parking';

export interface SlotLockedPayload {
  lotId: string;
  lotName: string;
  bayId: string;
  bayCode: string;
  bookingId: string;
  lockedUntil: number;
  trafficBufferMins: number;
  vehiclePlate: string;
}

export interface SlotReleasedPayload {
  lotId: string;
  bayId: string;
  bayCode: string;
  bookingId: string;
  status: 'available';
  reason: string;
}

export interface SlotLeavingSoonPayload {
  lotId: string;
  lotName: string;
  bayId: string;
  bayCode: string;
  leavingInMins: number;
}

export interface WalletCashbackPayload {
  bookingId: string;
  lotName: string;
  bayCode: string;
  exitMethod: 'qr_scan' | 'gps_geofence';
  bonusAmount: number;
  walletCredits: number;
  onTimeStreak: number;
  penaltyPoolBalance: number;
  message: string;
}

export interface YieldFlashDiscountPayload {
  worker: DeadHourWorkerStatus;
  flashLots: Array<{ id: string; name: string; occupancyPct: number; discountPct: number }>;
}

export interface BookingReroutedPayload {
  bookingId: string;
  previousLotName: string;
  previousBayCode: string;
  newLotId: string;
  newLotName: string;
  newBayCode: string;
  carAOverstayPenalty: number;
  message: string;
}

interface UseParkingSocketHandlers {
  onSlotLocked: (payload: SlotLockedPayload) => void;
  onSlotReleased: (payload: SlotReleasedPayload) => void;
  onSlotLeavingSoon: (payload: SlotLeavingSoonPayload) => void;
  onWalletCashback: (payload: WalletCashbackPayload) => void;
  onYieldFlashDiscount: (payload: YieldFlashDiscountPayload) => void;
  onLotPublished: (lot: ParkingLot) => void;
  onRelayUpdated: (relay: SpotRelayListing, eventKind: 'new' | 'claimed' | 'completed') => void;
  onBlockedCarSiren: (alert: BlockedCarAlert) => void;
  onBlockedCarAck: (alert: BlockedCarAlert) => void;
  onMicroHostToggle: (payload: { lotId: string; isOnline: boolean; name: string }) => void;
  onBookingRerouted: (payload: BookingReroutedPayload) => void;
  onSyncInit?: (data: {
    activeLocks: Array<{ lotId: string; bayId: string; lockedUntil: number }>;
    wallet: DriverWallet;
    activeRelays: SpotRelayListing[];
    blockedAlerts: BlockedCarAlert[];
    deadHourWorker: DeadHourWorkerStatus;
  }) => void;
}

export function useParkingSocket(handlers: UseParkingSocketHandlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const socketUrl = getSocketUrl();
    if (!socketUrl) return;

    const socket: Socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1500,
    });

    socket.on('sync:init', (payload) => handlersRef.current.onSyncInit?.(payload));
    socket.on('slot:locked', (payload: SlotLockedPayload) => handlersRef.current.onSlotLocked(payload));
    socket.on('slot:released', (payload: SlotReleasedPayload) => handlersRef.current.onSlotReleased(payload));
    socket.on('slot:leaving_soon', (payload: SlotLeavingSoonPayload) => handlersRef.current.onSlotLeavingSoon(payload));
    socket.on('wallet:cashback', (payload: WalletCashbackPayload) => handlersRef.current.onWalletCashback(payload));
    socket.on('yield:flash_discount', (payload: YieldFlashDiscountPayload) =>
      handlersRef.current.onYieldFlashDiscount(payload)
    );
    socket.on('lot:published', (payload: { lot?: ParkingLot }) => {
      if (payload?.lot) handlersRef.current.onLotPublished(payload.lot);
    });
    socket.on('relay:new', (payload: { relay?: SpotRelayListing }) => {
      if (payload?.relay) handlersRef.current.onRelayUpdated(payload.relay, 'new');
    });
    socket.on('relay:claimed', (payload: { relay?: SpotRelayListing }) => {
      if (payload?.relay) handlersRef.current.onRelayUpdated(payload.relay, 'claimed');
    });
    socket.on('relay:completed', (payload: { relay?: SpotRelayListing }) => {
      if (payload?.relay) handlersRef.current.onRelayUpdated(payload.relay, 'completed');
    });
    socket.on('blocked_car:siren', (payload: { alert?: BlockedCarAlert }) => {
      if (payload?.alert) handlersRef.current.onBlockedCarSiren(payload.alert);
    });
    socket.on('blocked_car:acknowledged', (payload: { alert?: BlockedCarAlert }) => {
      if (payload?.alert) handlersRef.current.onBlockedCarAck(payload.alert);
    });
    socket.on('microhost:status', (payload: { lotId: string; isOnline: boolean; name: string }) => {
      handlersRef.current.onMicroHostToggle(payload);
    });
    socket.on('booking:rerouted', (payload: BookingReroutedPayload) => {
      handlersRef.current.onBookingRerouted(payload);
    });

    return () => {
      socket.disconnect();
    };
  }, []);
}
