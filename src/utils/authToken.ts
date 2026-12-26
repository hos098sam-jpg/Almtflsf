import { getStableBrowserFingerprint } from './deviceFingerprint';
import { getSupabaseClient, initSupabaseConfigFromServer, isSupabaseConfigured } from '../lib/supabase';

const SERVER_TOKEN_STORAGE_KEY = 'al_motafalsifa_auth_token';
const SESSION_TOKEN_STORAGE_KEY = 'al_motafalsifa_current_session_token';
const LEGACY_SESSION_ID_KEY = 'al_motafalsifa_device_session_id';

let memorySessionToken: string | null = null;

export function saveSessionToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (!clean) return;
  memorySessionToken = clean;
  try {
    if (typeof window === 'undefined') return;
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, clean);
    localStorage.setItem(LEGACY_SESSION_ID_KEY, clean);
    localStorage.setItem('al_motafalsifa_session_login_ts', String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

export function getStoredSessionToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const val = localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
    if (val && val.trim()) {
      memorySessionToken = val.trim();
      return memorySessionToken;
    }
  } catch {
    // ignore
  }
  return null;
}

export function getOrCreateSessionToken(): string {
  const existing = getStoredSessionToken();
  if (existing) return existing;
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sess_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
  saveSessionToken(generated);
  return generated;
}

export function getSessionToken(): string | null {
  try {
    if (typeof window !== 'undefined') {
      const val =
        localStorage.getItem(SESSION_TOKEN_STORAGE_KEY) ||
        localStorage.getItem(LEGACY_SESSION_ID_KEY);
      if (val && val.trim()) {
        memorySessionToken = val.trim();
        return memorySessionToken;
      }
      memorySessionToken = null;
      return null;
    }
  } catch {
    // ignore
  }
  return memorySessionToken;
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

export function clearServerJwtOnly(): void {
  try {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(SERVER_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function clearServerAuthToken(): void {
  clearSessionToken();
  clearServerJwtOnly();
}

function normalizePhoneDigits(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('20') && digits.length >= 12) return '0' + digits.slice(2);
  return digits;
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

let serverClockOffsetMs = 0;

export function syncServerClockFromResponse(res?: Response | null): void {
  try {
    const dateHeader = res?.headers?.get('Date');
    if (!dateHeader) return;
    const serverMs = Date.parse(dateHeader);
    if (Number.isFinite(serverMs)) {
      serverClockOffsetMs = serverMs - Date.now();
    }
  } catch {
    // ignore invalid Date headers
  }
}

export function getServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

export function isAuthTokenExpired(token: string | null | undefined, bufferSeconds = 45): boolean {
  if (!token || !token.trim()) return true;
  const payload = decodeTokenPayload(token);
  if (!payload) return false;
  if (typeof payload.exp === 'number') {
    return payload.exp <= Math.floor(getServerNowMs() / 1000) + bufferSeconds;
  }
  return false;
}

function getSavedActiveUserIdentity(): { id: string; uid: string; email: string; phone: string; role: string } {
  try {
    if (typeof window === 'undefined') return { id: '', uid: '', email: '', phone: '', role: '' };
    const raw = localStorage.getItem('al_motafalsifa_current_user');
    if (!raw) return { id: '', uid: '', email: '', phone: '', role: '' };
    const parsed = JSON.parse(raw);
    const rawId = String(parsed?.id || '').trim();
    const rawUid = String(parsed?.uid || '').trim();
    const rawEmail = String(parsed?.email || '').trim().toLowerCase();
    let phone = normalizePhoneDigits(parsed?.phone);
    if (!phone && rawEmail.endsWith('@al-motafalsifa.edu')) {
      phone = normalizePhoneDigits(rawEmail.split('@')[0]);
    }
    let role = String(parsed?.role || '').trim().toLowerCase();
    if (!role || role === 'student') {
      if (rawEmail === 'almtflsft@gmail.com' || rawId === '8595150a-1437-4d41-83fc-e0a3a3c1989f' || rawId === 'teacher-1791139743075' || rawUid === '8595150a-1437-4d41-83fc-e0a3a3c1989f' || rawUid === 'teacher-1791139743075') {
        role = 'teacher';
      } else if (rawEmail === 'hos098sam@gmail.com' || rawEmail === 'ho1029ssam@gmail.com' || rawId === 'admin-hosam-supervisor' || phone === '01040672314') {
        role = 'admin';
      }
    }
    return {
      id: rawId,
      uid: rawUid,
      email: rawEmail,
      phone,
      role,
    };
  } catch {
    return { id: '', uid: '', email: '', phone: '', role: '' };
  }
}

function isSupervisorAliasPair(emailA: string, emailB: string): boolean {
  const admins = new Set(['hos098sam@gmail.com', 'ho1029ssam@gmail.com']);
  return admins.has(emailA) && admins.has(emailB);
}

function doesServerTokenMatchIdentity(
  token: string | null | undefined,
  identity: { id: string; uid: string; email: string; phone: string; role: string }
): boolean {
  if (!token) return false;
  if (!identity.id && !identity.uid && !identity.email && !identity.phone) return true;
  const payload = decodeTokenPayload(token);
  if (!payload) return false;
  const tokUid = String(payload.uid || payload.id || '').trim();
  const tokEmail = String(payload.email || '').trim().toLowerCase();
  const tokPhone = normalizePhoneDigits(payload.phone_number || payload.phone);
  if (tokUid && (tokUid === identity.id || tokUid === identity.uid)) return true;
  if (identity.role === 'teacher' && (tokEmail === 'almtflsft@gmail.com' || tokUid === '8595150a-1437-4d41-83fc-e0a3a3c1989f' || tokUid === 'teacher-1791139743075')) {
    return true;
  }
  if (tokEmail && identity.email && (tokEmail === identity.email || isSupervisorAliasPair(tokEmail, identity.email))) {
    return true;
  }
  if (tokPhone && identity.phone && tokPhone === identity.phone) return true;
  return false;
}

function doesSupabaseSessionMatchIdentity(
  sbUid: string,
  sbEmail: string,
  identity: { id: string; uid: string; email: string; phone: string; role: string }
): boolean {
  if (!identity.id && !identity.uid && !identity.email && !identity.phone) return true;
  if (sbUid && (sbUid === identity.id || sbUid === identity.uid)) return true;
  if (identity.role === 'teacher') {
    if (sbEmail === 'almtflsft@gmail.com' || sbUid === '8595150a-1437-4d41-83fc-e0a3a3c1989f' || sbUid === 'teacher-1791139743075') {
      return true;
    }
  }
  if (identity.role === 'admin') {
    if (sbEmail === 'hos098sam@gmail.com' || sbEmail === 'ho1029ssam@gmail.com') return true;
  }
  if (sbEmail && identity.email) {
    if (sbEmail === identity.email || isSupervisorAliasPair(sbEmail, identity.email)) return true;
  }
  if (sbEmail && identity.phone && sbEmail.endsWith('@al-motafalsifa.edu')) {
    const localDigits = normalizePhoneDigits(sbEmail.split('@')[0]);
    if (localDigits && localDigits === identity.phone) return true;
  }
  return false;
}

/**
 * Synchronous token lookup for keepalive pagehide/beforeunload requests.
 */
export function getSyncAuthTokenForBeacon(): string | null {
  const identity = getSavedActiveUserIdentity();
  const serverTok = getSavedServerAuthToken();
  if (serverTok && !isAuthTokenExpired(serverTok, 10) && doesServerTokenMatchIdentity(serverTok, identity)) {
    return serverTok;
  }
  try {
    if (typeof window !== 'undefined') {
      const rawSb = localStorage.getItem('al_motafalsifa_supabase_auth');
      if (rawSb) {
        const parsed = JSON.parse(rawSb);
        const accessTok =
          parsed?.access_token ||
          parsed?.currentSession?.access_token ||
          parsed?.session?.access_token ||
          '';
        if (accessTok && !isAuthTokenExpired(accessTok, 10)) {
          return String(accessTok).trim();
        }
      }
    }
  } catch {}
  return null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

async function getValidSupabaseToken(
  activeIdentity: { id: string; uid: string; email: string; phone: string; role: string },
  forceRefresh: boolean
): Promise<string | null> {
  if (!isSupabaseConfigured()) {
    await withTimeout(initSupabaseConfigFromServer().catch(() => false), 1800, false);
  }
  if (!isSupabaseConfigured()) return null;

  try {
    const sb = getSupabaseClient();
    if (!sb) return null;

    const { data } = await withTimeout(sb.auth.getSession(), 2000, { data: { session: null } } as any);
    let session = data?.session || null;
    if (!session && !forceRefresh) {
      return null;
    }

    const nowSec = Math.floor(getServerNowMs() / 1000);
    const expiringSoon =
      !session?.access_token ||
      forceRefresh ||
      (typeof session.expires_at === 'number' && session.expires_at <= nowSec + 90) ||
      isAuthTokenExpired(session.access_token, 90);

    if (expiringSoon && session?.refresh_token) {
      try {
        const { data: refreshed } = await withTimeout(
          sb.auth.refreshSession(),
          2500,
          { data: { session: null } } as any
        );
        if (refreshed?.session?.access_token) {
          session = refreshed.session;
        }
      } catch {
        // ignore refresh errors and check fallback below
      }
    }

    const sbToken = session?.access_token?.trim() || '';
    const sbEmail = String(session?.user?.email || '').trim().toLowerCase();
    const sbUid = String(session?.user?.id || '').trim();

    if (
      sbToken &&
      !isAuthTokenExpired(sbToken, 10) &&
      doesSupabaseSessionMatchIdentity(sbUid, sbEmail, activeIdentity)
    ) {
      return sbToken;
    }
  } catch {
    // ignore Supabase token lookup errors
  }
  return null;
}

export async function getClientAuthToken(forceRefresh = false): Promise<string | null> {
  const activeIdentity = getSavedActiveUserIdentity();
  const savedServerToken = getSavedServerAuthToken();
  const hasValidServerToken = Boolean(
    savedServerToken &&
      !isAuthTokenExpired(savedServerToken, 15) &&
      doesServerTokenMatchIdentity(savedServerToken, activeIdentity)
  );

  // If we already hold a valid server HMAC token and caller didn't force refresh,
  // don't let slow Supabase network refreshes stall the UI.
  const sbToken = await withTimeout(
    getValidSupabaseToken(activeIdentity, forceRefresh),
    hasValidServerToken && !forceRefresh ? 1500 : 4500,
    null
  );
  if (sbToken) {
    return sbToken;
  }

  return hasValidServerToken ? savedServerToken : null;
}

export async function getFallbackAlternateToken(failedToken: string): Promise<string | null> {
  const activeIdentity = getSavedActiveUserIdentity();
  const cleanFailed = String(failedToken || '').trim();
  const savedServerToken = getSavedServerAuthToken();
  const hasValidServerToken = Boolean(
    savedServerToken &&
      savedServerToken !== cleanFailed &&
      !isAuthTokenExpired(savedServerToken, 15) &&
      doesServerTokenMatchIdentity(savedServerToken, activeIdentity)
  );
  if (hasValidServerToken) {
    return savedServerToken;
  }
  const sbToken = await getValidSupabaseToken(activeIdentity, true);
  if (sbToken && sbToken !== cleanFailed) {
    return sbToken;
  }
  return null;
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
