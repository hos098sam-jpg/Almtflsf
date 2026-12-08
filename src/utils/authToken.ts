import { getStableBrowserFingerprint } from './deviceFingerprint';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

const SERVER_TOKEN_STORAGE_KEY = 'al_motafalsifa_auth_token';
const SESSION_TOKEN_STORAGE_KEY = 'al_motafalsifa_current_session_token';
const LEGACY_SESSION_ID_KEY = 'al_motafalsifa_device_session_id';

let memorySessionToken: string | null = null;

export function saveSessionToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  memorySessionToken = clean || null;
  try {
    if (typeof window === 'undefined') return;
    if (clean) {
      localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, clean);
      localStorage.setItem(LEGACY_SESSION_ID_KEY, clean);
      localStorage.setItem('al_motafalsifa_session_login_ts', String(Date.now()));
    } else {
      localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
      localStorage.removeItem(LEGACY_SESSION_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getSessionToken(): string | null {
  if (memorySessionToken) return memorySessionToken;
  try {
    if (typeof window === 'undefined') return null;
    const val =
      localStorage.getItem(SESSION_TOKEN_STORAGE_KEY) ||
      localStorage.getItem(LEGACY_SESSION_ID_KEY);
    if (val && val.trim()) {
      memorySessionToken = val.trim();
      return memorySessionToken;
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearSessionToken(): void {
  memorySessionToken = null;
  try {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    localStorage.removeItem(LEGACY_SESSION_ID_KEY);
    localStorage.removeItem('al_motafalsifa_session_login_ts');
  } catch {
    // ignore
  }
}

export function saveServerAuthToken(token: string | null | undefined): void {
  try {
    if (typeof window === 'undefined') return;
    const clean = typeof token === 'string' ? token.trim() : '';
    if (clean) {
      localStorage.setItem(SERVER_TOKEN_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(SERVER_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getSavedServerAuthToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const val = localStorage.getItem(SERVER_TOKEN_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function clearServerAuthToken(): void {
  clearSessionToken();
  try {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(SERVER_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function decodeTokenPayload(token: string | null | undefined): Record<string, any> | null {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.trim().split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padLen);
    const json =
      typeof atob === 'function'
        ? decodeURIComponent(
            Array.from(atob(padded))
              .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
              .join('')
          )
        : '';
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

export function isAuthTokenExpired(token: string | null | undefined, bufferSeconds = 45): boolean {
  if (!token || !token.trim()) return true;
  const payload = decodeTokenPayload(token);
  if (!payload) return false;
  if (typeof payload.exp === 'number') {
    return payload.exp <= Math.floor(Date.now() / 1000) + bufferSeconds;
  }
  return false;
}

function getSavedActiveUserIdentity(): { id: string; email: string } {
  try {
    if (typeof window === 'undefined') return { id: '', email: '' };
    const raw = localStorage.getItem('al_motafalsifa_current_user');
    if (!raw) return { id: '', email: '' };
    const parsed = JSON.parse(raw);
    return {
      id: String(parsed?.id || '').trim(),
      email: String(parsed?.email || '').trim().toLowerCase(),
    };
  } catch {
    return { id: '', email: '' };
  }
}

export async function getClientAuthToken(): Promise<string | null> {
  const savedServerToken = getSavedServerAuthToken();
  const hasValidServerToken = Boolean(savedServerToken && !isAuthTokenExpired(savedServerToken, 15));
  const activeIdentity = getSavedActiveUserIdentity();

  if (isSupabaseConfigured()) {
    try {
      const sb = getSupabaseClient();
      if (sb) {
        const { data } = await sb.auth.getSession();
        let session = data?.session || null;

        if (session?.access_token) {
          const nowSec = Math.floor(Date.now() / 1000);
          const expiringSoon =
            (typeof session.expires_at === 'number' && session.expires_at <= nowSec + 60) ||
            isAuthTokenExpired(session.access_token, 60);

          if (expiringSoon) {
            try {
              const { data: refreshed } = await sb.auth.refreshSession();
              if (refreshed?.session?.access_token) {
                session = refreshed.session;
              }
            } catch {
              // ignore refresh errors and check fallback below
            }
          }

          const sbToken = session?.access_token?.trim() || '';
          const sbEmail = String(session?.user?.email || '').trim().toLowerCase();
          const emailMismatched =
            Boolean(activeIdentity.email) &&
            Boolean(sbEmail) &&
            activeIdentity.email !== sbEmail;

          if (sbToken && !isAuthTokenExpired(sbToken, 10) && !emailMismatched) {
            return sbToken;
          }
        }
      }
    } catch {
      // ignore Supabase token lookup errors
    }
  }

  return hasValidServerToken ? savedServerToken : null;
}

export async function getClientAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const token = await getClientAuthToken();
  const sessionToken = getSessionToken();
  const fingerprint = typeof window !== 'undefined' ? getStableBrowserFingerprint() : '';

  const headers: Record<string, string> = {
    ...extra,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (sessionToken) {
    headers['x-session-token'] = sessionToken;
  }
  if (fingerprint) {
    headers['x-device-fingerprint'] = fingerprint;
  }
  return headers;
}

