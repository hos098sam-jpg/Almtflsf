import { buildCorsHeaders, jsonResponse, requireRole } from '../_shared/auth.ts';

const ALLOWED_PROFILE_KEYS = new Set([
  'bio',
  'governorate',
  'schoolName',
  'division',
  'schoolYear',
  'avatarUrl',
  'theme',
  'parentPhone',
  'current_session_token',
  'activeSessionId',
  'device_fingerprint',
  'currentDeviceId',
  'currentDeviceName',
  'isOnline',
  'lastLoginAt',
  'lastActiveAt',
  'lastSeenAt',
  'lastLogoutAt',
]);

const FORBIDDEN_TOP_LEVEL_KEYS = new Set([
  'role',
  'status',
  'wallet_balance',
  'walletBalance',
  'enrolled_course_ids',
  'enrolledCourseIds',
  'auth_uid',
  'id',
]);

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, false);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST' && req.method !== 'PATCH') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const guard = await requireRole(req, ['student', 'teacher', 'assistant', 'admin', 'parent'], corsHeaders);
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => ({}));
    for (const key of FORBIDDEN_TOP_LEVEL_KEYS) {
      if (Object.prototype.hasOwnProperty.call(body, key)) {
        return jsonResponse({ error: `Modifying "${key}" is forbidden` }, 403, corsHeaders);
      }
    }

    const incomingProfile = body?.profileData ?? body?.profile_data;
    if (!incomingProfile || typeof incomingProfile !== 'object' || Array.isArray(incomingProfile)) {
      return jsonResponse({ error: 'profileData object is required' }, 400, corsHeaders);
    }

    const { data: currentRow, error: readErr } = await guard.adminClient
      .from('platform_users')
      .select('id, profile_data')
      .eq('auth_uid', guard.authUser.id)
      .maybeSingle();

    if (readErr || !currentRow) {
      return jsonResponse({ error: 'Profile not found' }, 404, corsHeaders);
    }

    const existing =
      currentRow.profile_data && typeof currentRow.profile_data === 'object'
        ? (currentRow.profile_data as Record<string, unknown>)
        : {};
    const sanitizedPatch: Record<string, unknown> = {};

    for (const [k, v] of Object.entries(incomingProfile)) {
      if (!ALLOWED_PROFILE_KEYS.has(k)) continue;
      if (typeof v === 'string') {
        sanitizedPatch[k] = v.slice(0, 500);
      } else if (typeof v === 'boolean' || v === null) {
        sanitizedPatch[k] = v;
      }
    }

    const nowIso = new Date().toISOString();
    const mergedProfile = { ...existing, ...sanitizedPatch, updatedAt: nowIso };

    const { error: updErr } = await guard.adminClient
      .from('platform_users')
      .update({ profile_data: mergedProfile, updated_at: nowIso })
      .eq('id', currentRow.id);

    if (updErr) {
      return jsonResponse({ error: 'Failed to update profile' }, 500, corsHeaders);
    }

    return jsonResponse({ success: true, profile_data: mergedProfile }, 200, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Internal server error' }, 500, corsHeaders);
  }
});
