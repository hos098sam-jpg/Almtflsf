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

  const guard = await requireRole(req, ['admin'], corsHeaders);
  if (!guard.ok) return guard.response;

  const { adminClient, authUser, platformUser } = guard;
  const ip = getClientIp(req);

  try {
    const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
    const action = String(body?.action || new URL(req.url).searchParams.get('action') || '').trim();

    if (req.method === 'GET' || action === 'list_subscriptions') {
      const { data, error } = await adminClient
        .from('course_subscriptions')
        .select('id, student_id, auth_uid, course_id, method, amount, status, activated_by, reference_code, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(500);
      if (error) return jsonResponse({ error: 'Request failed' }, 500, corsHeaders);
      return jsonResponse({ success: true, subscriptions: data || [] }, 200, corsHeaders);
    }

    if (action === 'grant_subscription' || action === 'revoke_subscription') {
      const studentId = String(body?.studentId || '').trim();
      const courseId = String(body?.courseId || '').trim();
      if (!studentId || !courseId) {
        return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);
      }

      const { data: studentRow } = await adminClient
        .from('platform_users')
        .select('id, auth_uid, enrolled_course_ids, profile_data')
        .eq('id', studentId)
        .maybeSingle();

      if (!studentRow) {
        return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
      }

      const status = action === 'grant_subscription' ? 'active' : 'revoked';
      const nowIso = new Date().toISOString();
      const amount = action === 'grant_subscription' ? Math.max(0, Number(body?.amount) || 0) : 0;
      const subId = `sub_${studentId.replace(/[^a-zA-Z0-9_-]/g, '_')}__${courseId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      await adminClient.from('course_subscriptions').upsert(
        {
          id: subId,
          student_id: studentRow.id,
          auth_uid: studentRow.auth_uid || null,
          course_id: courseId,
          method: action === 'grant_subscription' ? String(body?.method || 'admin_grant') : 'admin_revoke',
          amount,
          status,
          activated_by: platformUser.id,
          reference_code: body?.referenceCode ? String(body.referenceCode) : null,
          updated_at: nowIso,
        },
        { onConflict: 'student_id,course_id' }
      );

      const prevEnrolled = Array.isArray(studentRow.enrolled_course_ids) ? studentRow.enrolled_course_ids : [];
      const nextEnrolled =
        status === 'active'
          ? Array.from(new Set([...prevEnrolled, courseId]))
          : prevEnrolled.filter((c: string) => c !== courseId);

      await adminClient
        .from('platform_users')
        .update({
          enrolled_course_ids: nextEnrolled,
          updated_at: nowIso,
        })
        .eq('id', studentRow.id);

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action,
        targetTable: 'course_subscriptions',
        targetId: subId,
        metadata: { studentId, courseId, status, amount },
        ipAddress: ip,
      });

      return jsonResponse({ success: true, status, enrolledCourseIds: nextEnrolled }, 200, corsHeaders);
    }

    if (action === 'adjust_wallet') {
      const studentId = String(body?.studentId || '').trim();
      const delta = Number(body?.delta);
      if (!studentId || !Number.isFinite(delta)) {
        return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);
      }

      const { data: studentRow } = await adminClient
        .from('platform_users')
        .select('id, wallet_balance')
        .eq('id', studentId)
        .maybeSingle();

      if (!studentRow) return jsonResponse({ error: 'Not found' }, 404, corsHeaders);

      const nextBalance = Math.max(0, Number(studentRow.wallet_balance || 0) + delta);
      await adminClient
        .from('platform_users')
        .update({ wallet_balance: nextBalance, updated_at: new Date().toISOString() })
        .eq('id', studentId);

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'adjust_wallet',
        targetTable: 'platform_users',
        targetId: studentId,
        metadata: { delta, nextBalance, note: String(body?.note || '').slice(0, 200) },
        ipAddress: ip,
      });

      return jsonResponse({ success: true, walletBalance: nextBalance }, 200, corsHeaders);
    }

    if (action === 'list_access_codes' || action === 'create_access_codes') {
      if (action === 'list_access_codes') {
        const { data, error } = await adminClient
          .from('access_codes')
          .select('code, course_id, is_used, used_by, payload, updated_at')
          .order('updated_at', { ascending: false })
          .limit(500);
        if (error) return jsonResponse({ error: 'Request failed' }, 500, corsHeaders);
        return jsonResponse({ success: true, codes: data || [] }, 200, corsHeaders);
      }

      const courseId = String(body?.courseId || '').trim();
      const count = Math.min(200, Math.max(1, Number(body?.count) || 1));
      if (!courseId) return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);

      const nowIso = new Date().toISOString();
      const rows = Array.from({ length: count }, () => {
        const rnd = crypto.getRandomValues(new Uint8Array(6));
        const code = Array.from(rnd, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
        return {
          code: `CRS-${code}`,
          course_id: courseId,
          is_used: false,
          used_by: null,
          payload: { createdBy: platformUser.id, createdAt: nowIso, note: String(body?.note || '').slice(0, 200) },
          updated_at: nowIso,
        };
      });

      const { error } = await adminClient.from('access_codes').insert(rows);
      if (error) return jsonResponse({ error: 'Insert failed' }, 500, corsHeaders);

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'create_access_codes',
        targetTable: 'access_codes',
        targetId: courseId,
        metadata: { count },
        ipAddress: ip,
      });

      return jsonResponse({ success: true, codes: rows }, 201, corsHeaders);
    }

    return jsonResponse({ error: 'Unknown action' }, 400, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Server error' }, 500, corsHeaders);
  }
});
