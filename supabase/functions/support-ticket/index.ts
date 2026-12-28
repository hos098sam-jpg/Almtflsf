import { buildCorsHeaders, jsonResponse, requireRole } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req, false);
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const guard = await requireRole(req, ['student', 'teacher', 'assistant', 'admin'], corsHeaders);
  if (!guard.ok) return guard.response;

  const isStaff = ['admin', 'teacher', 'assistant'].includes(guard.platformUser.role);

  try {
    if (req.method === 'GET') {
      const query = guard.adminClient
        .from('support_tickets')
        .select('*')
        .order('last_message_at', { ascending: false });

      if (!isStaff) {
        query.eq('auth_uid', guard.authUser.id);
      }

      const { data: tickets, error } = await query;
      if (error) {
        return jsonResponse({ error: 'Failed to load tickets' }, 500, corsHeaders);
      }
      return jsonResponse({ success: true, tickets: tickets || [] }, 200, corsHeaders);
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const messageBody = String(body?.message || body?.body || '').trim().slice(0, 2000);
      if (!messageBody) {
        return jsonResponse({ error: 'Message text is required' }, 400, corsHeaders);
      }

      const nowIso = new Date().toISOString();
      let ticketId = String(body?.ticketId || '').trim();

      if (ticketId) {
        const { data: ticket } = await guard.adminClient
          .from('support_tickets')
          .select('id, auth_uid')
          .eq('id', ticketId)
          .maybeSingle();

        if (!ticket) {
          return jsonResponse({ error: 'Ticket not found' }, 404, corsHeaders);
        }
        if (!isStaff && ticket.auth_uid !== guard.authUser.id) {
          return jsonResponse({ error: 'Forbidden' }, 403, corsHeaders);
        }
      } else {
        // Student starts or reuses their own ticket
        const { data: existing } = await guard.adminClient
          .from('support_tickets')
          .select('id')
          .eq('auth_uid', guard.authUser.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (existing?.id) {
          ticketId = String(existing.id);
        } else {
          ticketId = `tkt_${crypto.randomUUID()}`;
          const { error: tErr } = await guard.adminClient.from('support_tickets').insert({
            id: ticketId,
            user_id: guard.platformUser.id,
            auth_uid: guard.authUser.id,
            student_name: guard.platformUser.name,
            student_phone: guard.platformUser.phone || '',
            status: 'open',
            unread_by_admin: isStaff ? 0 : 1,
            unread_by_student: isStaff ? 1 : 0,
            last_message_text: messageBody.slice(0, 200),
            last_message_at: nowIso,
            created_at: nowIso,
            updated_at: nowIso,
          });
          if (tErr) {
            return jsonResponse({ error: 'Failed to create ticket' }, 500, corsHeaders);
          }
        }
      }

      const msgId = `msg_${crypto.randomUUID()}`;
      const { error: mErr } = await guard.adminClient.from('support_messages').insert({
        id: msgId,
        ticket_id: ticketId,
        sender_auth_uid: guard.authUser.id,
        sender_role: guard.platformUser.role,
        sender_name: guard.platformUser.name,
        body: messageBody,
        created_at: nowIso,
      });

      if (mErr) {
        return jsonResponse({ error: 'Failed to save message' }, 500, corsHeaders);
      }

      await guard.adminClient
        .from('support_tickets')
        .update({
          last_message_text: messageBody.slice(0, 200),
          last_message_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', ticketId);

      return jsonResponse({ success: true, ticketId, messageId: msgId }, 201, corsHeaders);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Internal server error' }, 500, corsHeaders);
  }
});
