import React, { useState } from 'react';
import { Building2, Car, LogOut, ShieldCheck, UserCheck, UserPlus, X } from 'lucide-react';
import type { AuthSession } from '../types/parking';
import { apiUrl } from '../utils/env';

interface AuthPortalModalProps {
  session: AuthSession | null;
  onClose: () => void;
  onAuthSuccess: (session: AuthSession) => void;
  onLogout: () => Promise<void>;
}

type AuthMode = 'guest' | 'register' | 'login';

export const AuthPortalModal: React.FC<AuthPortalModalProps> = ({
  session,
  onClose,
  onAuthSuccess,
  onLogout,
}) => {
  const [mode, setMode] = useState<AuthMode>('guest');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'driver' | 'host'>('driver');
  const [vehiclePlate, setVehiclePlate] = useState('CG-07-EV-4102');
  const [businessName, setBusinessName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/guest'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || 'Guest Driver',
          vehiclePlate: vehiclePlate.trim() || 'CG-07-EV-4102',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Guest login failed.');
      onAuthSuccess(data as AuthSession);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start guest session.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          role,
          vehiclePlate: vehiclePlate.trim() || 'CG-07-EV-4102',
          businessName: role === 'host' ? businessName.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Client registration failed.');
      onAuthSuccess(data as AuthSession);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to complete registration.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid credentials.');
      onAuthSuccess(data as AuthSession);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-portal-title"
    >
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Jet Black Header with Orange Accent */}
        <div className="px-6 py-5 bg-[#0D0D0D] text-white flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F97316]">
              ParkPluse Access Portal
            </div>
            <h2 id="auth-portal-title" className="text-lg font-bold mt-0.5">
              {session ? 'Active Parking Session' : 'Guest Login & Client Registration'}
            </h2>
            <p className="text-xs text-neutral-400 mt-1">
              Instant guest access for drivers or full client registration for drivers and micro-shopfront hosts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close access portal"
            className="p-1.5 text-neutral-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {session && (
            <div className="p-4 rounded-xl bg-[#FFF7ED] border border-[#FDBA74] space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#0D0D0D] flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#F97316]" />
                    <span>{session.user.name}</span>
                  </div>
                  <div className="text-xs text-neutral-600 mt-0.5 font-mono">
                    Role: {session.user.role.toUpperCase()} · Plate: {session.user.vehiclePlate} · Privacy Alias:{' '}
                    {session.user.sessionAlias}
                  </div>
                  {session.user.businessName && (
                    <div className="text-xs text-neutral-700 mt-0.5">
                      Shopfront / Organization: <strong>{session.user.businessName}</strong>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await onLogout();
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
              <div className="text-[11px] text-neutral-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                <span>Your plate is mapped to {session.user.sessionAlias} so Blocked-Car alerts never expose your phone number.</span>
              </div>
            </div>
          )}

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-neutral-100 rounded-xl border border-neutral-200">
            {(
              [
                { id: 'guest', label: 'Login as Guest' },
                { id: 'register', label: 'Client Register' },
                { id: 'login', label: 'Client Sign In' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMode(t.id);
                  setError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === t.id
                    ? 'bg-[#0D0D0D] text-white shadow-xs'
                    : 'text-neutral-600 hover:text-[#0D0D0D]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {mode === 'guest' && (
            <form onSubmit={handleGuestSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="guest-name" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Your Name (Optional)
                  </label>
                  <input
                    id="guest-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Guest Driver"
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
                <div>
                  <label htmlFor="guest-plate" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Vehicle Plate
                  </label>
                  <input
                    id="guest-plate"
                    type="text"
                    required
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value.toUpperCase())}
                    placeholder="CG-07-EV-4102"
                    className="w-full h-10 px-3 font-mono text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
              </div>
              <p className="text-xs text-neutral-600">
                Guest mode unlocks immediate Spot Relay claiming, Dual-Coordinate Doorstep ETA routing, Atomic Locks, and QR Gate Passes with zero form friction.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Starting Guest Session...' : 'Continue as Guest Driver'}
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              {/* Role Selector: Driver vs Micro-Host Client */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRole('driver')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    role === 'driver'
                      ? 'border-[#F97316] bg-[#FFF7ED]'
                      : 'border-neutral-200 bg-white hover:border-neutral-400'
                  }`}
                >
                  <Car className="w-4 h-4 text-[#F97316] mb-1" />
                  <div className="text-xs font-bold text-[#0D0D0D]">Driver Account</div>
                  <div className="text-[11px] text-neutral-600">Book spots, earn relay & cashback credits</div>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('host')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    role === 'host'
                      ? 'border-[#F97316] bg-[#FFF7ED]'
                      : 'border-neutral-200 bg-white hover:border-neutral-400'
                  }`}
                >
                  <Building2 className="w-4 h-4 text-[#F97316] mb-1" />
                  <div className="text-xs font-bold text-[#0D0D0D]">Parking Host / Shop</div>
                  <div className="text-[11px] text-neutral-600">Go online in 30s & scan driver QRs</div>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Abhay Kumar"
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
                <div>
                  <label htmlFor="reg-plate" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Primary Vehicle Plate
                  </label>
                  <input
                    id="reg-plate"
                    type="text"
                    required
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value.toUpperCase())}
                    placeholder="CG-07-EV-4102"
                    className="w-full h-10 px-3 font-mono text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
              </div>

              {role === 'host' && (
                <div>
                  <label htmlFor="reg-biz" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Shopfront / Clinic / Driveway Name
                  </label>
                  <input
                    id="reg-biz"
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Sharma Medical Forecourt"
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                    Password (min 6 chars)
                  </label>
                  <input
                    id="reg-pass"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Creating Client Account...'
                    : role === 'host'
                      ? 'Register Parking Host Account'
                      : 'Register Driver Account'}
                </span>
              </button>
            </form>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                  Registered Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                />
              </div>
              <div>
                <label htmlFor="login-pass" className="block text-xs font-semibold text-[#0D0D0D] mb-1">
                  Password
                </label>
                <input
                  id="login-pass"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-10 px-3 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#F97316]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0D0D0D] rounded-lg hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Signing In...' : 'Sign In to ParkPluse'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
