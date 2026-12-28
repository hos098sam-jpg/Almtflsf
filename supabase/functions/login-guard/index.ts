import {
  buildCorsHeaders,
  createAnonClient,
  createServiceRoleClient,
  getClientIp,
  jsonResponse,
  normalizeEgyptianPhone,
  sha256Hex,
  verifyTurnstileToken,
} from '../_shared/auth.ts';

const GENERIC_AUTH_ERROR = 'بيانات الدخول غير صحيحة. يرجى التأكد من البيانات والمحاولة مرة أخرى.';
const LOCKOUT_ERROR = 'تم إيقاف المحاولات مؤقتاً بسبب تكرار المحاولات الفاشلة. يرجى المحاولة بعد 15 دقيقة.';
const WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_FAILURES_BEFORE_LOCK = 10;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, false);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawIdentifier = String(body?.identifier || body?.email || '').trim();
    const password = String(body?.password || '');
    const turnstileToken = String(body?.turnstileToken || '');

    if (!rawIdentifier || !password) {
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 400, corsHeaders);
    }

    const ip = getClientIp(req);
    const turnstileOk = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstileOk) {
      return jsonResponse({ error: 'تعذر التحقق الأمني. يرجى إعادة المحاولة.' }, 403, corsHeaders);
    }

    // Resolve email syntax (Egyptian phone numbers map to @al-motafalsifa.edu)
    const isEmail = rawIdentifier.includes('@');
    const normalizedPhone = isEmail ? '' : normalizeEgyptianPhone(rawIdentifier);
    const loginEmail = isEmail
      ? rawIdentifier.toLowerCase()
      : normalizedPhone.length >= 10
      ? `${normalizedPhone}@al-motafalsifa.edu`
      : rawIdentifier.toLowerCase();

    const pepper = String(Deno.env.get('RATE_LIMIT_PEPPER') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'login-guard');
    const ipHash = await sha256Hex(`${pepper}:ip:${ip}`);
    const emailHash = await sha256Hex(`${pepper}:email:${loginEmail}`);

    const adminClient = createServiceRoleClient();
    const now = Date.now();

    const { data: attemptRow } = await adminClient
      .from('login_attempts')
      .select('id, failed_count, first_failed_at, last_failed_at, locked_until')
      .eq('ip_hash', ipHash)
      .eq('email_hash', emailHash)
      .maybeSingle();

    if (attemptRow?.locked_until && Date.parse(attemptRow.locked_until) > now) {
      return jsonResponse({ error: LOCKOUT_ERROR, locked: true }, 429, corsHeaders);
    }

    // Progressive delay after 5 failures in 1 minute; 15-min lockout after 10 failures in 10 minutes
    const priorWindowValid =
      attemptRow?.first_failed_at && now - Date.parse(attemptRow.first_failed_at) <= WINDOW_MS;
    const recentMinuteFailure =
      attemptRow?.last_failed_at && now - Date.parse(attemptRow.last_failed_at) <= 60 * 1000;
    const currentFails = priorWindowValid ? Number(attemptRow?.failed_count || 0) : 0;
    if (currentFails >= 5 && recentMinuteFailure) {
      const delayMs = Math.min(5000, (currentFails - 4) * 800);
      await sleep(delayMs);
    }

    const anonClient = createAnonClient();
    const { data: signInData, error: signInError } = await anonClient.auth.signInWithPassword({
      email: loginEmail,
      password,
    });

    if (signInError || !signInData?.session || !signInData?.user) {
      const nextFails = currentFails + 1;
      const shouldLock = nextFails >= MAX_FAILURES_BEFORE_LOCK;
      const lockedUntil = shouldLock ? new Date(now + LOCKOUT_MS).toISOString() : null;
      const nowIso = new Date(now).toISOString();

      await adminClient.from('login_attempts').upsert(
        {
          ip_hash: ipHash,
          email_hash: emailHash,
          failed_count: nextFails,
          first_failed_at: priorWindowValid && attemptRow?.first_failed_at ? attemptRow.first_failed_at : nowIso,
          last_failed_at: nowIso,
          locked_until: lockedUntil,
          updated_at: nowIso,
        },
        { onConflict: 'ip_hash,email_hash' }
      );

      if (shouldLock) {
        return jsonResponse({ error: LOCKOUT_ERROR, locked: true }, 429, corsHeaders);
      }
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 401, corsHeaders);
    }

    // Successful sign-in: reset failed counter
    if (attemptRow?.id) {
      await adminClient.from('login_attempts').delete().eq('id', attemptRow.id);
    }

    // Fetch authoritative platform_users profile
    const { data: profileRow } = await adminClient
      .from('platform_users')
      .select('id, auth_uid, email, phone, name, role, status, wallet_balance, enrolled_course_ids, profile_data, updated_at')
      .eq('auth_uid', signInData.user.id)
      .maybeSingle();

    if (profileRow && profileRow.status === 'rejected') {
      return jsonResponse({ error: GENERIC_AUTH_ERROR }, 403, corsHeaders);
    }

    return jsonResponse(
      {
        success: true,
        session: signInData.session,
        user: profileRow || null,
      },
      200,
      corsHeaders
    );
  } catch {
    return jsonResponse({ error: GENERIC_AUTH_ERROR }, 500, corsHeaders);
  }
});
