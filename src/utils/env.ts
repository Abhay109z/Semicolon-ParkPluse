// Centralized runtime environment configuration for Vite frontend (Vercel / Local Dev / AI Studio)

declare global {
  interface Window {
    __PARKPLUSE_CONFIG__?: {
      mapsApiKey?: string;
    };
  }
}

const DEFAULT_RENDER_BACKEND_URL = 'https://semicolon-parkpluse.onrender.com';
const LOCAL_BACKEND_FALLBACK = 'http://localhost:5000';

let warnedMissingMapsKey = false;
let warnedMissingApiUrl = false;
let warnedMissingSocketUrl = false;

function stripTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function isPlaceholder(value: string): boolean {
  return /^(MY_|YOUR_|REPLACE_|PLACEHOLDER)/i.test(value.trim());
}

function isVercelHost(): boolean {
  return typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
}

function isStandaloneViteDev(): boolean {
  return (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    (window.location.port === '5173' || window.location.port === '4173')
  );
}

/**
 * Resolves the REST API base URL from Vite env (`VITE_API_URL`).
 * - Production on Vercel: uses `VITE_API_URL` (falls back to Render URL if unset so requests never hit Vercel 404).
 * - Local standalone Vite dev (`localhost:5173`): falls back to `http://localhost:5000`.
 * - Single-origin Express + Vite host (port 3000 / Cloud Run preview): returns `""` for same-origin `/api/...`.
 */
export function getApiBaseUrl(): string {
  const configured = typeof import.meta.env.VITE_API_URL === 'string'
    ? stripTrailingSlash(import.meta.env.VITE_API_URL)
    : '';
  if (configured && !isPlaceholder(configured)) {
    return configured;
  }

  if (isStandaloneViteDev()) {
    return LOCAL_BACKEND_FALLBACK;
  }

  if (isVercelHost()) {
    if (!warnedMissingApiUrl) {
      warnedMissingApiUrl = true;
      console.warn(
        '[ParkPluse] VITE_API_URL is not set in Vercel environment variables. Falling back to https://semicolon-parkpluse.onrender.com. Set VITE_API_URL in Vercel Project Settings.'
      );
    }
    return DEFAULT_RENDER_BACKEND_URL;
  }

  return '';
}

/**
 * Builds a full API or backend asset URL (e.g., `/api/bootstrap`, `/widget/convoy.js`).
 */
export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

/**
 * Resolves the Socket.io backend URL from Vite env (`VITE_SOCKET_URL`, falling back to `VITE_API_URL`).
 * Never connects to Vercel's serverless origin (`wss://semicolon-parkpluse.vercel.app/socket.io`).
 */
export function getSocketUrl(): string {
  const configuredSocket = typeof import.meta.env.VITE_SOCKET_URL === 'string'
    ? stripTrailingSlash(import.meta.env.VITE_SOCKET_URL)
    : '';
  if (configuredSocket && !isPlaceholder(configuredSocket)) {
    return configuredSocket;
  }

  const configuredApi = typeof import.meta.env.VITE_API_URL === 'string'
    ? stripTrailingSlash(import.meta.env.VITE_API_URL)
    : '';
  if (configuredApi && !isPlaceholder(configuredApi)) {
    return configuredApi;
  }

  if (isStandaloneViteDev()) {
    return LOCAL_BACKEND_FALLBACK;
  }

  if (isVercelHost()) {
    if (!warnedMissingSocketUrl) {
      warnedMissingSocketUrl = true;
      console.warn(
        '[ParkPluse] VITE_SOCKET_URL is not set in Vercel environment variables. Using Render backend https://semicolon-parkpluse.onrender.com for Socket.io.'
      );
    }
    return DEFAULT_RENDER_BACKEND_URL;
  }

  return typeof window !== 'undefined' ? window.location.origin : LOCAL_BACKEND_FALLBACK;
}

export function sanitizeGoogleMapsKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 20 || isPlaceholder(trimmed)) {
    return '';
  }
  return trimmed;
}

/**
 * Strictly reads Google Maps API key from `import.meta.env.VITE_GOOGLE_MAPS_API_KEY`
 * (with optional single-server runtime injection fallback when served directly by Express).
 * Logs a clear console warning when missing so deployment issues are immediately visible.
 */
export function getGoogleMapsApiKey(): string {
  const fromViteEnv = sanitizeGoogleMapsKey(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  if (fromViteEnv) return fromViteEnv;

  const fromRuntimeWindow =
    typeof window !== 'undefined'
      ? sanitizeGoogleMapsKey(window.__PARKPLUSE_CONFIG__?.mapsApiKey)
      : '';
  if (fromRuntimeWindow) return fromRuntimeWindow;

  if (!warnedMissingMapsKey) {
    warnedMissingMapsKey = true;
    console.warn(
      '[ParkPluse] VITE_GOOGLE_MAPS_API_KEY is missing or invalid at runtime. Add VITE_GOOGLE_MAPS_API_KEY in Vercel Environment Variables (and redeploy) to enable Google Maps JS & Places API (New).'
    );
  }
  return '';
}
