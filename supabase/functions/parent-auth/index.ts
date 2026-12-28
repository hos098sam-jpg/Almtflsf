import {
  buildCorsHeaders,
  createServiceRoleClient,
  getClientIp,
  jsonResponse,
  normalizeEgyptianPhone,
  sha256Hex,
  verifyTurnstileToken,
} from '../_shared/auth.ts';

const GENERIC_PARENT_MSG = 'إذا كان الرقم مسجلاً ومرتبطاً بحساب معتمد، سيصلك رمز التحقق خلال لحظات.';
const GENERIC_OTP_ERR = 'تعذر التحقق من الرمز. يرجى التأكد والمحاولة مرة أخرى.';
const OTP_TTL_MS = 5 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_PHONE_REQUESTS_PER_HOUR = 5;
const MAX_OTP_ATTEMPTS = 3;

function generateSixDigitOtp(): string {
  const arr = crypto.getRandomValues(new Uint32Array(1));
  return String(100000 + (arr[0] % 900000));
}

async function sendOtpViaWhatsappOrSms(phone: string, code: string): Promise<boolean> {
  const waToken = String(Deno.env.get('META_WHATSAPP_TOKEN') || '').trim();
  const waPhoneId = String(Deno.env.get('META_WHATSAPP_PHONE_NUMBER_ID') || '').trim();
  const smsWebhook = String(Deno.env.get('SMS_GATEWAY_WEBHOOK_URL') || '').trim();
  const intlPhone = phone.startsWith('0') ? `2${phone}` : phone;

  if (waToken && waPhoneId) {
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: intlPhone,
          type: 'text',
          text: { body: `رمز الدخول إلى بوابة ولي الأمر هو: ${code}\nصالح لمدة 5 دقائق فقط.` },
        }),
      });
      if (res.ok) return true;
    } catch {}
  }

  if (smsWebhook) {
    try {
      const secret = String(Deno.env.get('SMS_GATEWAY_SECRET') || '').trim();
      const res = await fetch(smsWebhook, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret ? { 'x-webhook-secret': secret } : {}),
        },
        body: JSON.stringify({ to: intlPhone, code, message: `رمز التحقق: ${code}` }),
      });
      if (res.ok) return true;
    } catch {}
  }
  return false;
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
    const action = String(body?.action || '').trim();
    const adminClient = createServiceRoleClient();
    const ip = getClientIp(req);
    const pepper = String(Deno.env.get('OTP_PEPPER') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'parent-otp');

    // Step 1: Request 6-digit OTP (rate-limited: 5/hour/phone, generic response always)
    if (action === 'request_otp') {
      const cleanPhone = normalizeEgyptianPhone(String(body?.parentPhone || ''));
      const turnstileToken = String(body?.turnstileToken || '');

      const turnstileOk = await verifyTurnstileToken(turnstileToken, ip);
      if (!turnstileOk) {
        return jsonResponse({ error: 'تعذر التحقق الأمني.' }, 403, corsHeaders);
      }

      if (cleanPhone.length < 10) {
        return jsonResponse({ success: true, message: GENERIC_PARENT_MSG }, 200, corsHeaders);
      }

      const phoneHash = await sha256Hex(`${pepper}:phone:${cleanPhone}`);
      const oneHourAgo = new Date(Date.now() - HOUR_MS).toISOString();

      const { count } = await adminClient
        .from('parent_otps')
        .select('id', { count: 'exact', head: true })
        .eq('phone_hash', phoneHash)
        .gte('created_at', oneHourAgo);

      if ((count || 0) >= MAX_PHONE_REQUESTS_PER_HOUR) {
        return jsonResponse({ error: 'تم تجاوز الحد المسموح. يرجى المحاولة بعد 15 دقيقة.' }, 429, corsHeaders);
      }

      // Verify parent exists and has at least one approved link in parents_link
      const { data: parentRow } = await adminClient
        .from('platform_users')
        .select('id, phone, role, status')
        .eq('phone', cleanPhone)
        .eq('role', 'parent')
        .eq('status', 'active')
        .maybeSingle();

      if (parentRow?.id) {
        const { data: links } = await adminClient
          .from('parents_link')
          .select('id')
          .eq('parent_user_id', parentRow.id)
          .eq('status', 'approved')
          .limit(1);

        if (Array.isArray(links) && links.length > 0) {
          const otp = generateSixDigitOtp();
          const codeHash = await sha256Hex(`${pepper}:otp:${phoneHash}:${otp}`);
          const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

          await adminClient.from('parent_otps').insert({
            phone_hash: phoneHash,
            parent_user_id: parentRow.id,
            code_hash: codeHash,
            expires_at: expiresAt,
            attempts: 0,
            max_attempts: MAX_OTP_ATTEMPTS,
            ip_address: ip,
          });

          await sendOtpViaWhatsappOrSms(cleanPhone, otp);
        }
      }

      // Always return identical generic message so phone existence cannot be enumerated
      return jsonResponse({ success: true, message: GENERIC_PARENT_MSG }, 200, corsHeaders);
    }

    // Step 2: Verify 6-digit OTP & return strictly read-only linked student summaries
    if (action === 'verify_otp') {
      const cleanPhone = normalizeEgyptianPhone(String(body?.parentPhone || ''));
      const code = String(body?.code || '').trim();
      if (cleanPhone.length < 10 || !/^\d{6}$/.test(code)) {
        return jsonResponse({ error: GENERIC_OTP_ERR }, 400, corsHeaders);
      }

      const phoneHash = await sha256Hex(`${pepper}:phone:${cleanPhone}`);
      const now = Date.now();
      const lockoutWindow = new Date(now - LOCKOUT_MS).toISOString();

      const { data: latestOtp } = await adminClient
        .from('parent_otps')
        .select('id, parent_user_id, code_hash, expires_at, attempts, max_attempts, consumed_at, created_at')
        .eq('phone_hash', phoneHash)
        .is('consumed_at', null)
        .gte('created_at', lockoutWindow)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!latestOtp || !latestOtp.parent_user_id) {
        return jsonResponse({ error: GENERIC_OTP_ERR }, 401, corsHeaders);
      }

      if (latestOtp.attempts >= latestOtp.max_attempts) {
        return jsonResponse({ error: 'تم إيقاف التحقق مؤقتاً. يرجى المحاولة بعد 15 دقيقة.' }, 429, corsHeaders);
      }

      if (Date.parse(latestOtp.expires_at) <= now) {
        await adminClient.from('parent_otps').update({ consumed_at: new Date(now).toISOString() }).eq('id', latestOtp.id);
        return jsonResponse({ error: GENERIC_OTP_ERR }, 401, corsHeaders);
      }

      const expectedHash = await sha256Hex(`${pepper}:otp:${phoneHash}:${code}`);
      if (expectedHash !== latestOtp.code_hash) {
        await adminClient
          .from('parent_otps')
          .update({ attempts: latestOtp.attempts + 1 })
          .eq('id', latestOtp.id);
        return jsonResponse({ error: GENERIC_OTP_ERR }, 401, corsHeaders);
      }

      // Single-use: consume immediately
      await adminClient
        .from('parent_otps')
        .update({ consumed_at: new Date(now).toISOString(), attempts: latestOtp.attempts + 1 })
        .eq('id', latestOtp.id);

      // Load approved linked students (strictly read-only summary)
      const { data: approvedLinks } = await adminClient
        .from('parents_link')
        .select('student_user_id')
        .eq('parent_user_id', latestOtp.parent_user_id)
        .eq('status', 'approved');

      const studentIds = (approvedLinks || []).map((l: { student_user_id: string }) => l.student_user_id);
      if (studentIds.length === 0) {
        return jsonResponse({ error: GENERIC_OTP_ERR }, 403, corsHeaders);
      }

      const [{ data: students }, { data: submissions }] = await Promise.all([
        adminClient
          .from('platform_users')
          .select('id, name, school_year:profile_data->>schoolYear, enrolled_course_ids, completed_videos:profile_data->completedVideos, exam_results:profile_data->examResults')
          .in('id', studentIds),
        adminClient
          .from('exam_submissions')
          .select('id, student_id, course_id, exam_id, score, max_score, percentage, passed, submitted_at, attempt_number')
          .in('student_id', studentIds)
          .order('submitted_at', { ascending: false })
          .limit(200),
      ]);

      return jsonResponse(
        {
          success: true,
          readOnly: true,
          parentPhone: cleanPhone,
          students: (students || []).map((s: Record<string, unknown>) => ({
            id: s.id,
            name: s.name,
            schoolYear: s.school_year || '',
            enrolledCourseIds: Array.isArray(s.enrolled_course_ids) ? s.enrolled_course_ids : [],
            completedVideos: s.completed_videos || {},
            examResults: s.exam_results || {},
          })),
          submissions: submissions || [],
        },
        200,
        corsHeaders
      );
    }

    return jsonResponse({ error: 'Unknown action' }, 400, corsHeaders);
  } catch {
    return jsonResponse({ error: GENERIC_OTP_ERR }, 500, corsHeaders);
  }
});
