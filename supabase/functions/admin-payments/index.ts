import {
  buildCorsHeaders,
  getClientIp,
  jsonResponse,
  requireRole,
  writeAuditLog,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, true);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const guard = await requireRole(req, ['admin'], corsHeaders);
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim();
    const ipAddress = getClientIp(req);

    if (action === 'confirm_subscription') {
      const studentId = String(body?.studentId || '').trim();
      const courseId = String(body?.courseId || '').trim();
      const status = body?.status === 'revoked' ? 'revoked' : 'active';
      if (!studentId || !courseId) {
        return jsonResponse({ error: 'studentId and courseId are required' }, 400, corsHeaders);
      }

      const { data: student, error: sErr } = await guard.adminClient
        .from('platform_users')
        .select('id, auth_uid, enrolled_course_ids')
        .eq('id', studentId)
        .maybeSingle();

      if (sErr || !student) {
        return jsonResponse({ error: 'Student not found' }, 404, corsHeaders);
      }

      const nowIso = new Date().toISOString();
      const { error: subErr } = await guard.adminClient
        .from('course_subscriptions')
        .upsert(
          {
            student_id: student.id,
            auth_uid: student.auth_uid || null,
            course_id: courseId,
            status,
            source: 'admin_payments_edge',
            updated_at: nowIso,
          },
          { onConflict: 'student_id,course_id' }
        );
      if (subErr) {
        return jsonResponse({ error: 'Failed to update subscription' }, 500, corsHeaders);
      }

      const prevEnrolled = Array.isArray(student.enrolled_course_ids)
        ? student.enrolled_course_ids.map(String)
        : [];
      const nextEnrolled =
        status === 'active'
          ? Array.from(new Set([...prevEnrolled, courseId]))
          : prevEnrolled.filter((id) => id !== courseId);

      await guard.adminClient
        .from('platform_users')
        .update({ enrolled_course_ids: nextEnrolled, updated_at: nowIso })
        .eq('id', student.id);

      await writeAuditLog(guard.adminClient, {
        actorAuthUid: guard.authUser.id,
        actorUserId: guard.platformUser.id,
        actorRole: guard.platformUser.role,
        action: `subscription_${status}`,
        targetTable: 'course_subscriptions',
        targetId: `${student.id}:${courseId}`,
        metadata: { studentId: student.id, courseId, status },
        ipAddress,
      });

      return jsonResponse({ success: true, studentId: student.id, courseId, status }, 200, corsHeaders);
    }

    if (action === 'adjust_wallet') {
      const studentId = String(body?.studentId || '').trim();
      const delta = Number(body?.delta);
      const reason = String(body?.reason || '').trim().slice(0, 200);
      if (!studentId || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) {
        return jsonResponse({ error: 'Valid studentId and non-zero delta required' }, 400, corsHeaders);
      }

      const { data: student, error: sErr } = await guard.adminClient
        .from('platform_users')
        .select('id, wallet_balance')
        .eq('id', studentId)
        .maybeSingle();

      if (sErr || !student) {
        return jsonResponse({ error: 'Student not found' }, 404, corsHeaders);
      }

      const currentBalance = Number(student.wallet_balance || 0);
      const nextBalance = Math.max(0, Math.round((currentBalance + delta) * 100) / 100);
      const nowIso = new Date().toISOString();

      const { error: updErr } = await guard.adminClient
        .from('platform_users')
        .update({ wallet_balance: nextBalance, updated_at: nowIso })
        .eq('id', student.id);

      if (updErr) {
        return jsonResponse({ error: 'Failed to update wallet balance' }, 500, corsHeaders);
      }

      await writeAuditLog(guard.adminClient, {
        actorAuthUid: guard.authUser.id,
        actorUserId: guard.platformUser.id,
        actorRole: guard.platformUser.role,
        action: 'wallet_adjust',
        targetTable: 'platform_users',
        targetId: student.id,
        metadata: { previousBalance: currentBalance, delta, nextBalance, reason },
        ipAddress,
      });

      return jsonResponse({ success: true, studentId: student.id, walletBalance: nextBalance }, 200, corsHeaders);
    }

    return jsonResponse({ error: 'Unknown action' }, 400, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Internal server error' }, 500, corsHeaders);
  }
});
