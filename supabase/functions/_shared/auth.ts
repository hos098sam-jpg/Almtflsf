import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export type PlatformRole = 'student' | 'teacher' | 'assistant' | 'admin' | 'parent';

export interface AuthGuardSuccess {
  ok: true;
  authUser: { id: string; email?: string; phone?: string };
  platformUser: {
    id: string;
    auth_uid: string;
    role: PlatformRole;
    status: string;
    name: string;
    email: string | null;
    phone: string | null;
  };
  adminClient: SupabaseClient;
}

export interface AuthGuardFailure {
  ok: false;
  response: Response;
}

function parseOriginList(envName: string): string[] {
  return String(Deno.env.get(envName) || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Strict CORS allowlist — NEVER returns '*'.
 * - staffOnly=true: allows ONLY Teacher & Admin origins (ALLOWED_STAFF_ORIGINS).
 * - staffOnly=false: allows configured Student, Teacher & Admin origins (ALLOWED_ORIGINS + ALLOWED_STAFF_ORIGINS).
 */
export function buildCorsHeaders(req: Request, staffOnly = true): Record<string, string> {
  const origin = String(req.headers.get('Origin') || '').trim().replace(/\/+$/, '');
  const staffOrigins = parseOriginList('ALLOWED_STAFF_ORIGINS');
  const publicOrigins = staffOnly ? [] : parseOriginList('ALLOWED_ORIGINS');
  const allowlist = new Set([...staffOrigins, ...publicOrigins]);

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-client-info',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };

  if (origin && allowlist.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

export function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
  });
}

export function createServiceRoleClient(): SupabaseClient {
  const supabaseUrl = String(Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = String(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function createAnonClient(): SupabaseClient {
  const supabaseUrl = String(Deno.env.get('SUPABASE_URL') || '').trim();
  const anonKey = String(Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
  if (!supabaseUrl || !anonKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY');
  }
  return createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function getClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return 'unknown';
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyTurnstileToken(token: string, remoteIp: string): Promise<boolean> {
  const secret = String(Deno.env.get('TURNSTILE_SECRET_KEY') || '').trim();
  // If Turnstile secret is not configured yet in env, skip remote verify without crashing.
  // Production setup checklist explicitly requires setting TURNSTILE_SECRET_KEY.
  if (!secret) return true;
  if (!token || token.trim().length < 10) return false;
  try {
    const body = new URLSearchParams({
      secret,
      response: token.trim(),
      remoteip: remoteIp,
    });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.success);
  } catch {
    return false;
  }
}

/**
 * Verifies Authorization Bearer JWT via Supabase Auth getUser(),
 * then reads caller's role STRICTLY from public.platform_users.role using service_role.
 * Never trusts user_metadata, hardcoded emails, or request payload fields.
 */
export async function requireRole(
  req: Request,
  allowedRoles: PlatformRole[],
  corsHeaders: Record<string, string>
): Promise<AuthGuardSuccess | AuthGuardFailure> {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, response: jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders) };
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return { ok: false, response: jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders) };
  }

  const adminClient = createServiceRoleClient();
  const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return { ok: false, response: jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders) };
  }

  const authUser = userData.user;
  const { data: row, error: roleErr } = await adminClient
    .from('platform_users')
    .select('id, auth_uid, role, status, name, email, phone')
    .eq('auth_uid', authUser.id)
    .maybeSingle();

  if (roleErr || !row || row.status !== 'active') {
    return { ok: false, response: jsonResponse({ error: 'Forbidden' }, 403, corsHeaders) };
  }

  const role = String(row.role || 'student').toLowerCase() as PlatformRole;
  if (!allowedRoles.includes(role)) {
    return { ok: false, response: jsonResponse({ error: 'Forbidden' }, 403, corsHeaders) };
  }

  return {
    ok: true,
    authUser: { id: authUser.id, email: authUser.email, phone: authUser.phone },
    platformUser: {
      id: String(row.id),
      auth_uid: String(row.auth_uid),
      role,
      status: String(row.status),
      name: String(row.name || ''),
      email: row.email || null,
      phone: row.phone || null,
    },
    adminClient,
  };
}

export async function writeAuditLog(
  adminClient: SupabaseClient,
  entry: {
    actorAuthUid: string;
    actorUserId: string;
    actorRole: string;
    action: string;
    targetTable: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
  }
): Promise<void> {
  try {
    await adminClient.from('audit_log').insert({
      actor_auth_uid: entry.actorAuthUid,
      actor_user_id: entry.actorUserId,
      actor_role: entry.actorRole,
      action: entry.action,
      target_table: entry.targetTable,
      target_id: entry.targetId ? String(entry.targetId) : null,
      metadata: entry.metadata || {},
      ip_address: entry.ipAddress || null,
    });
  } catch {
    // Do not leak audit table internals to clients
  }
}

export function normalizeEgyptianPhone(raw: string): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length >= 12) {
    digits = '0' + digits.slice(2);
  }
  return digits;
}
