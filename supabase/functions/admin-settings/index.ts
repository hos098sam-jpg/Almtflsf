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
    if (req.method === 'GET') {
      const { data, error } = await adminClient
        .from('platform_store')
        .select('key, data, updated_at')
        .in('key', ['settings', 'wallet_config']);
      if (error) return jsonResponse({ error: 'Request failed' }, 500, corsHeaders);

      const map: Record<string, unknown> = {};
      for (const row of data || []) {
        map[String(row.key)] = row.data;
      }
      return jsonResponse({ success: true, settings: map.settings || {}, walletConfig: map.wallet_config || {} }, 200, corsHeaders);
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const body = await req.json().catch(() => ({}));
      const targetKey = body?.key === 'wallet_config' ? 'wallet_config' : 'settings';
      const nextData = body?.data && typeof body.data === 'object' ? body.data : null;
      if (!nextData) return jsonResponse({ error: 'Invalid input' }, 400, corsHeaders);

      // Never allow persisting webhook secrets in platform_store from client payload if empty
      const { error } = await adminClient.from('platform_store').upsert(
        {
          key: targetKey,
          data: nextData,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
      if (error) return jsonResponse({ error: 'Save failed' }, 500, corsHeaders);

      await writeAuditLog(adminClient, {
        actorAuthUid: authUser.id,
        actorUserId: platformUser.id,
        actorRole: platformUser.role,
        action: 'update_settings',
        targetTable: 'platform_store',
        targetId: targetKey,
        metadata: { keysUpdated: Object.keys(nextData) },
        ipAddress: ip,
      });

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Server error' }, 500, corsHeaders);
  }
});
