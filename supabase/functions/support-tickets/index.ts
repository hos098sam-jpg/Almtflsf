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

  // Reading or replying to other users' support tickets is strictly admin/teacher staff-only
  const guard = await requireRole(req, ['admin', 'teacher'], corsHeaders);
  if (!guard.ok) return guard.response;

  const { adminClient, authUser, platformUser } = guard;
  const ip = getClientIp(req);

  try {
    if (req.method === 'GET') {
      const url = new URL(req.url);
      const ticketId = String(url.searchParams.get('ticketId') || '').trim();

      if (ticketId) {
        const [{ data: ticket }, { data: messages }] = await Promise.all([
          adminClient.from('support_tickets').select('*').eq('id', ticketId).maybeSingle(),
          adminClient
            .from('support_messages')
            .select('*')
            .eq('ticket_id', ticketId)
            .order('created_at', { ascending: true }),
        ]);

        if (!ticket) return jsonResponse({ error: 'Not found' }, 404, corsHeaders);

        await writeAuditLog(adminClient, {
          actorAuthUid: authUser.id,
          actorUserId: platformUser.id,
          actorRole: platformUser.role,
          action: 'read_support_ticket',
          targetTable: 'support_tickets',
          targetId: ticketId,
          ipAddress: ip,
        });

        return jsonResponse({ success: true, ticket, messages: messages || [] }, 200, corsHeaders);
      }

      const { data: tickets, error } = await adminClient
        .from('support_tickets')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(200);

      if (error) return jsonResponse({ error: 'Request failed' }, 500, corsHeaders);
      return jsonResponse({ success: true, tickets: tickets || [] }, 200, corsHeaders);
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const action = String(body?.action || 'reply').trim();
      const ticketId = String(body?.ticketId || '').trim();
      if (!ticketId) return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);

      if (action === 'reply') {
        const text = String(body?.text || '').trim();
        if (!text) return jsonResponse({ error: 'Empty message' }, 400, corsHeaders);
        const nowIso = new Date().toISOString();
        const msgId = `msg_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

        await adminClient.from('support_messages').insert({
          id: msgId,
          ticket_id: ticketId,
          sender_auth_uid: authUser.id,
          sender_role: platformUser.role === 'teacher' ? 'teacher' : 'admin',
          sender_name: platformUser.name || 'الدعم الفني',
          body: text,
          created_at: nowIso,
        });

        await adminClient
          .from('support_tickets')
          .update({
            status: 'in_progress',
            last_message_text: text,
            last_message_at: nowIso,
            unread_by_admin: 0,
            unread_by_student: 1,
            updated_at: nowIso,
          })
          .eq('id', ticketId);

        await writeAuditLog(adminClient, {
          actorAuthUid: authUser.id,
          actorUserId: platformUser.id,
          actorRole: platformUser.role,
          action: 'reply_support_ticket',
          targetTable: 'support_messages',
          targetId: msgId,
          metadata: { ticketId },
          ipAddress: ip,
        });

        return jsonResponse({ success: true, messageId: msgId }, 200, corsHeaders);
      }

      if (action === 'close') {
        await adminClient
          .from('support_tickets')
          .update({ status: 'closed', unread_by_admin: 0, updated_at: new Date().toISOString() })
          .eq('id', ticketId);

        await writeAuditLog(adminClient, {
          actorAuthUid: authUser.id,
          actorUserId: platformUser.id,
          actorRole: platformUser.role,
          action: 'close_support_ticket',
          targetTable: 'support_tickets',
          targetId: ticketId,
          ipAddress: ip,
        });

        return jsonResponse({ success: true }, 200, corsHeaders);
      }

      return jsonResponse({ error: 'Unknown action' }, 400, corsHeaders);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Server error' }, 500, corsHeaders);
  }
});
