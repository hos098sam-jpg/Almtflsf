import {
  buildCorsHeaders,
  getClientIp,
  jsonResponse,
  requireRole,
  writeAuditLog,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, false);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
  }

  const guard = await requireRole(req, ['student'], corsHeaders);
  if (!guard.ok) return guard.response;

  const { adminClient, authUser, platformUser } = guard;
  const ip = getClientIp(req);

  try {
    const body = await req.json().catch(() => ({}));
    const cleanCode = String(body?.code || body?.purchaseCardCode || '')
      .trim()
      .toUpperCase();
    const requestedCourseId = String(body?.courseId || '').trim();

    if (!cleanCode || cleanCode.length > 100 || /[%_,\\]/.test(cleanCode)) {
      return jsonResponse(
        { success: false, error: 'الرجاء إدخال كود كارت شراء الكورس بشكل صحيح.' },
        400,
        corsHeaders
      );
    }

    // 1. Lookup code strictly via service_role (access_codes is revoked from browser roles)
    const { data: exactCode } = await adminClient
      .from('access_codes')
      .select('code, course_id, is_used, used_by, payload')
      .eq('code', cleanCode)
      .maybeSingle();

    let codeRow = exactCode;
    if (!codeRow) {
      const { data: icaseCode } = await adminClient
        .from('access_codes')
        .select('code, course_id, is_used, used_by, payload')
        .ilike('code', cleanCode)
        .maybeSingle();
      codeRow = icaseCode;
    }

    if (!codeRow) {
      return jsonResponse(
        { success: false, error: 'كود الاشتراك غير صحيح.' },
        400,
        corsHeaders
      );
    }

    if (codeRow.is_used) {
      return jsonResponse(
        { success: false, error: 'تم استخدام هذا الكود مسبقاً.' },
        400,
        corsHeaders
      );
    }

    const codePayload =
      codeRow.payload && typeof codeRow.payload === 'object'
        ? (codeRow.payload as Record<string, unknown>)
        : {};

    const expiresAtRaw = typeof codePayload.expiresAt === 'string' ? codePayload.expiresAt : '';
    if (expiresAtRaw) {
      const expiresMs = Date.parse(expiresAtRaw);
      if (Number.isFinite(expiresMs) && expiresMs < Date.now()) {
        return jsonResponse(
          { success: false, error: 'انتهت صلاحية هذا الكود.' },
          400,
          corsHeaders
        );
      }
    }

    const codeCourseId = String(codeRow.course_id || codePayload.courseId || '').trim();
    if (
      codeCourseId &&
      codeCourseId !== '*' &&
      requestedCourseId &&
      codeCourseId !== requestedCourseId
    ) {
      return jsonResponse(
        { success: false, error: 'هذا الكود مخصص لكورس آخر.' },
        400,
        corsHeaders
      );
    }

    const targetCourseId = requestedCourseId || (codeCourseId !== '*' ? codeCourseId : '');
    if (!targetCourseId) {
      return jsonResponse(
        { success: false, error: 'يرجى تحديد الكورس المطلوب تفعيله.' },
        400,
        corsHeaders
      );
    }

    // 2. Verify target course exists before consuming the code
    const { data: courseRow, error: courseErr } = await adminClient
      .from('courses')
      .select('id')
      .eq('id', targetCourseId)
      .maybeSingle();

    if (courseErr || !courseRow) {
      return jsonResponse(
        { success: false, error: 'الكورس المطلوب غير موجود.' },
        404,
        corsHeaders
      );
    }

    // 3. Load student's current enrolled_course_ids before mutation
    const { data: studentRow, error: studentErr } = await adminClient
      .from('platform_users')
      .select('id, auth_uid, name, enrolled_course_ids, profile_data')
      .eq('id', platformUser.id)
      .maybeSingle();

    if (studentErr || !studentRow) {
      return jsonResponse(
        { success: false, error: 'لم يتم العثور على ملف الطالب.' },
        404,
        corsHeaders
      );
    }

    // 4. Atomically consume the code (prevents double-redemption race conditions)
    const nowIso = new Date().toISOString();
    const nextCodePayload = {
      ...codePayload,
      isUsed: true,
      usedByStudentId: studentRow.id,
      usedByStudentName: studentRow.name || platformUser.name,
      usedAt: nowIso,
    };

    const { data: consumedRow, error: consumeErr } = await adminClient
      .from('access_codes')
      .update({
        is_used: true,
        used_by: studentRow.id,
        payload: nextCodePayload,
        updated_at: nowIso,
      })
      .eq('code', codeRow.code)
      .eq('is_used', false)
      .select('code')
      .maybeSingle();

    if (consumeErr) {
      return jsonResponse(
        { success: false, error: 'تعذر تحديث حالة الكود في قاعدة البيانات.' },
        500,
        corsHeaders
      );
    }

    if (!consumedRow) {
      return jsonResponse(
        { success: false, error: 'تم استخدام هذا الكود مسبقاً.' },
        409,
        corsHeaders
      );
    }

    // 5. Activate subscription row in course_subscriptions
    const codePrice = Math.max(0, Number(codePayload.price || 0) || 0);
    const safeStudentKey = String(studentRow.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeCourseKey = targetCourseId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const subId = `sub_${safeStudentKey}__${safeCourseKey}`;

    const { error: subErr } = await adminClient.from('course_subscriptions').upsert(
      {
        id: subId,
        student_id: studentRow.id,
        auth_uid: studentRow.auth_uid || authUser.id,
        course_id: targetCourseId,
        method: 'access_code',
        amount: codePrice,
        status: 'active',
        activated_by: null,
        reference_code: codeRow.code,
        updated_at: nowIso,
      },
      { onConflict: 'student_id,course_id' }
    );

    if (subErr) {
      // Roll back code consumption so the student does not lose a valid code
      await adminClient
        .from('access_codes')
        .update({
          is_used: false,
          used_by: null,
          payload: codePayload,
          updated_at: new Date().toISOString(),
        })
        .eq('code', codeRow.code);

      return jsonResponse(
        { success: false, error: 'تعذر تفعيل الاشتراك في الكورس.' },
        500,
        corsHeaders
      );
    }

    // 6. Sync platform_users.enrolled_course_ids and profile_data.enrolledCourseIds
    const prevEnrolled = Array.isArray(studentRow.enrolled_course_ids)
      ? studentRow.enrolled_course_ids.map(String)
      : [];
    const nextEnrolled = Array.from(new Set([...prevEnrolled, targetCourseId].filter(Boolean)));
    const existingProfile =
      studentRow.profile_data && typeof studentRow.profile_data === 'object'
        ? (studentRow.profile_data as Record<string, unknown>)
        : {};

    await adminClient
      .from('platform_users')
      .update({
        enrolled_course_ids: nextEnrolled,
        profile_data: {
          ...existingProfile,
          enrolledCourseIds: nextEnrolled,
          _enrolledSynced: true,
        },
        updated_at: nowIso,
      })
      .eq('id', studentRow.id);

    await writeAuditLog(adminClient, {
      actorAuthUid: authUser.id,
      actorUserId: studentRow.id,
      actorRole: platformUser.role,
      action: 'redeem_access_code',
      targetTable: 'course_subscriptions',
      targetId: subId,
      metadata: {
        courseId: targetCourseId,
        code: codeRow.code,
        amount: codePrice,
      },
      ipAddress: ip,
    });

    return jsonResponse(
      {
        success: true,
        courseId: targetCourseId,
        enrolledCourseIds: nextEnrolled,
        message: `🎉 تم التحقق من كارت شراء الكورس (${codeRow.code}) وتفعيل الكورس في حسابك بنجاح!`,
      },
      200,
      corsHeaders
    );
  } catch {
    return jsonResponse(
      { success: false, error: 'حدث خطأ داخلي أثناء تفعيل الكود.' },
      500,
      corsHeaders
    );
  }
});
