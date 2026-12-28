import {
  buildCorsHeaders,
  getClientIp,
  jsonResponse,
  normalizeEgyptianPhone,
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

    if (req.method === 'GET' || action === 'list') {
      const { data, error } = await adminClient
        .from('platform_users')
        .select('id, auth_uid, email, phone, name, role, status, wallet_balance, enrolled_course_ids, profile_data, updated_at')
        .order('updated_at', { ascending: false });
      if (error) return jsonResponse({ error: 'Request failed' }, 500, corsHeaders);
      return jsonResponse({ success: true, users: data || [] }, 200, corsHeaders);
    }

    if (action === 'create_user') {
      const email = String(body?.email || '').trim().toLowerCase();
      const phone = normalizeEgyptianPhone(String(body?.phone || ''));
      const password = String(body?.password || '');
      const name = String(body?.name || '').trim();
      const role = ['student', 'teacher', 'assistant', 'admin', 'parent'].includes(String(body?.role || ''))
        ? String(body.role)
        : 'student';
      const status = ['active', 'pending', 'rejected'].includes(String(body?.status || ''))
        ? String(body.status)
        : 'active';

      const effectiveEmail = email || (phone.length >= 10 ? `${phone}@al-motafalsifa.edu` : '');
      if (!effectiveEmail || password.length < 8 || !name) {
        return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);
      }

      // Create auth user ONLY via auth.admin.createUser (never store password in tables)
      const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email: effectiveEmail,
        password,
        email_confirm: true,
        user_metadata: { name, phone },
      });
      if (authErr || !createdAuth?.user) {
        return jsonResponse({ error: 'Could not create account' }, 400, corsHeaders);
      }

      const newId = createdAuth.user.id;
      const nowIso = new Date().toISOString();
      const { data: inserted, error: dbErr } = await adminClient
        .from('platform_users')
        .insert({
          id: newId,
          auth_uid: createdAuth.user.id,
          email: effectiveEmail,
          phone: phone || null,
          name,
          role,
          status,
          wallet_balance: 0,
          enrolled_course_ids: [],
          profile_data: {
            id: newId,
            name,
            email: effectiveEmail,
            phone: phone || '',
            role,
            status,
            subject: String(body?.subject || ''),
            specialty: String(body?.specialty || ''),
            schoolYear: String(body?.schoolYear || ''),
          },
          updated_at: nowIso,
        })
        .select('id, auth_uid, email, phone, name, role, status, wallet_balance, enrolled_course_ids, updated_at')
        .single();

      if (dbErr) {
        await adminClient.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
        return jsonResponse({ error: 'Could not save user profile' }, 500, corsHeaders);
      }

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'create_user',
        targetTable: 'platform_users',
        targetId: newId,
        metadata: { role, status, email: effectiveEmail },
        ipAddress: ip,
      });

      return jsonResponse({ success: true, user: inserted }, 201, corsHeaders);
    }

    if (action === 'update_user') {
      const targetId = String(body?.id || '').trim();
      if (!targetId) return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body?.name === 'string' && body.name.trim()) updates.name = body.name.trim();
      if (typeof body?.phone === 'string') updates.phone = normalizeEgyptianPhone(body.phone) || null;
      if (['student', 'teacher', 'assistant', 'admin', 'parent'].includes(String(body?.role || ''))) {
        updates.role = String(body.role);
      }
      if (['active', 'pending', 'rejected'].includes(String(body?.status || ''))) {
        updates.status = String(body.status);
      }

      const { data: updated, error } = await adminClient
        .from('platform_users')
        .update(updates)
        .eq('id', targetId)
        .select('id, auth_uid, email, phone, name, role, status, wallet_balance, enrolled_course_ids, updated_at')
        .single();

      if (error) return jsonResponse({ error: 'Update failed' }, 400, corsHeaders);

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'update_user',
        targetTable: 'platform_users',
        targetId,
        metadata: { changedFields: Object.keys(updates) },
        ipAddress: ip,
      });

      return jsonResponse({ success: true, user: updated }, 200, corsHeaders);
    }

    if (action === 'delete_user') {
      const targetId = String(body?.id || '').trim();
      if (!targetId || targetId === platformUser.id) {
        return jsonResponse({ error: 'Invalid target' }, 400, corsHeaders);
      }

      const { data: existing } = await adminClient
        .from('platform_users')
        .select('id, auth_uid')
        .eq('id', targetId)
        .maybeSingle();

      await adminClient.from('platform_users').delete().eq('id', targetId);
      if (existing?.auth_uid) {
        await adminClient.auth.admin.deleteUser(existing.auth_uid).catch(() => {});
      }

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'delete_user',
        targetTable: 'platform_users',
        targetId,
        metadata: { deletedAuthUid: existing?.auth_uid || null },
        ipAddress: ip,
      });

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    if (action === 'link_parent' || action === 'unlink_parent' || action === 'list_parent_links') {
      if (action === 'list_parent_links') {
        const { data, error } = await adminClient
          .from('parents_link')
          .select('id, parent_user_id, student_user_id, status, approved_by, created_at, updated_at')
          .order('created_at', { ascending: false });
        if (error) return jsonResponse({ error: 'Request failed' }, 500, corsHeaders);
        return jsonResponse({ success: true, links: data || [] }, 200, corsHeaders);
      }

      const parentUserId = String(body?.parentUserId || '').trim();
      const studentUserId = String(body?.studentUserId || '').trim();
      if (!parentUserId || !studentUserId) {
        return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);
      }

      if (action === 'link_parent') {
        const { data, error } = await adminClient
          .from('parents_link')
          .upsert(
            {
              parent_user_id: parentUserId,
              student_user_id: studentUserId,
              status: 'approved',
              approved_by: platformUser.id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'parent_user_id,student_user_id' }
          )
          .select()
          .single();
        if (error) return jsonResponse({ error: 'Could not link parent' }, 400, corsHeaders);

        await writeAuditLog(adminClient, {
          actorAuthUid: authUser.id,
          actorUserId: platformUser.id,
          actorRole: platformUser.role,
          action: 'link_parent',
          targetTable: 'parents_link',
          targetId: data?.id,
          metadata: { parentUserId, studentUserId },
          ipAddress: ip,
        });
        return jsonResponse({ success: true, link: data }, 200, corsHeaders);
      }

      await adminClient
        .from('parents_link')
        .delete()
        .eq('parent_user_id', parentUserId)
        .eq('student_user_id', studentUserId);

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'unlink_parent',
        targetTable: 'parents_link',
        targetId: `${parentUserId}:${studentUserId}`,
        metadata: { parentUserId, studentUserId },
        ipAddress: ip,
      });
      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    return jsonResponse({ error: 'Unknown action' }, 400, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Server error' }, 500, corsHeaders);
  }
});
