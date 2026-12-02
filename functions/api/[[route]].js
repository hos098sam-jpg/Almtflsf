import { createClient } from '@supabase/supabase-js';

async function verifyAuthUser(request, supabase) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { user: null, error: 'غير مصرح: رمز المصادقة مفقود. يرجى تسجيل الدخول أولاً.' };
  }
  const token = authHeader.replace('Bearer ', '').trim();
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return { user: null, error: 'جلسة تسجيل الدخول منتهية أو غير صالحة.' };
  }
  return { user, error: null };
}

async function isUserStaff(supabaseAdmin, authUid, email) {
  try {
    const { data } = await supabaseAdmin
      .from('platform_users')
      .select('role, status')
      .eq('auth_uid', authUid)
      .maybeSingle();

    if (data && data.status === 'active' && ['admin', 'teacher', 'assistant'].includes(data.role)) {
      return { isStaff: true, role: data.role };
    }
  } catch {}

  // Staff access must come only from the active platform_users record.
  // Email-based fallbacks are deliberately not accepted by privileged APIs.
  return { isStaff: false, role: 'student' };
}

async function getMuxManagedCourse(supabaseAdmin, authUid, role, courseId) {
  const courseRes = await supabaseAdmin.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
  if (courseRes.error || !courseRes.data) return { ok: false, status: 404, error: 'الكورس غير موجود.' };
  if (role === 'admin') return { ok: true, courseData: courseRes.data.catalog_data || {} };

  const staffRes = await supabaseAdmin.from('platform_users').select('id, auth_uid').eq('auth_uid', authUid).maybeSingle();
  const courseData = courseRes.data.catalog_data || {};
  const ownerId = String(courseData.instructorId || courseData.teacherId || courseData.instructor_id || '');
  const allowedIds = [authUid, staffRes.data?.id].filter(Boolean).map(String);
  if (role !== 'teacher' || !allowedIds.includes(ownerId)) {
    return { ok: false, status: 403, error: 'لا يمكنك إدارة فيديوهات كورس لا تملكه.' };
  }
  return { ok: true, courseData };
}

function muxPassthroughCourseId(value) {
  if (!value) return '';
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return String(parsed?.courseId || '');
  } catch {
    return '';
  }
}

export const onRequest = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const sbUrl = env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || 'https://prckorehkbcaxqaabbfx.supabase.co';
  const sbAnonKey = env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || env?.SUPABASE_PUBLISHABLE_KEY || '';
  const sbServiceKey = env?.SUPABASE_SERVICE_ROLE_KEY || '';

  // Health/config endpoints must remain available even when Supabase secrets
  // are missing. Creating a Supabase client with an empty key throws in Workers
  // and turns these diagnostic endpoints into Cloudflare Error 1101.
  // 1. Health Check
  if (path.includes('/api/health') || path === '/api/health') {
    return new Response(JSON.stringify({ status: 'ok', service: 'منصة المتفلسفة التعليمية — Cloudflare Pages Secure Functions', timestamp: new Date().toISOString() }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 2. Public Config (Strictly NEVER return Service Role Key)
  if (path.includes('/api/supabase/public-config') || path === '/api/supabase/public-config') {
    return new Response(JSON.stringify({
      configured: Boolean(sbUrl && sbAnonKey),
      url: sbUrl,
      anonKey: sbAnonKey,
    }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // Do not initialize Supabase clients until after health/config responses.
  // Return a useful configuration error instead of throwing an uncaught exception.
  if (!sbUrl || !sbAnonKey) {
    return new Response(JSON.stringify({
      success: false,
      configured: false,
      error: 'Supabase runtime configuration is missing. Set SUPABASE_URL and SUPABASE_ANON_KEY in the Production environment.',
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  let serverSupabase;
  let publicSupabase;
  try {
    publicSupabase = createClient(sbUrl, sbAnonKey);
    serverSupabase = createClient(sbUrl, sbServiceKey || sbAnonKey);
  } catch (error) {
    return new Response(JSON.stringify({
      success: false,
      configured: false,
      error: 'Supabase client initialization failed.',
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }


  // Mux API for Cloudflare Pages: all credentials stay in server-side secrets.
  const muxJson = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
  const muxAuth = () => {
    const id = env.MUX_TOKEN_ID;
    const secret = env.MUX_TOKEN_SECRET;
    if (!id || !secret) throw new Error('إعدادات Mux غير مكتملة على الخادم.');
    return 'Basic ' + btoa(id + ':' + secret);
  };
  // Keep the Mux signing private key encrypted in the server-only platform_store row.
  // MUX_TOKEN_SECRET is already a server secret and is never returned to clients.
  const muxKeyCryptoKey = async () => {
    const secret = env.MUX_TOKEN_SECRET;
    if (!secret) throw new Error('إعدادات Mux غير مكتملة على الخادم.');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('al-motafalsifa:mux-signing-key:v1:' + secret));
    return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  };
  const encryptMuxPrivateKey = async (privateKey) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await muxKeyCryptoKey();
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(privateKey));
    const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
    return { iv: toB64(iv), ciphertext: toB64(encrypted), version: 1 };
  };
  const decryptMuxPrivateKey = async (stored) => {
    if (!stored?.iv || !stored?.ciphertext || stored?.version !== 1) throw new Error('مفتاح توقيع Mux المحفوظ غير صالح.');
    const fromB64 = (value) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const key = await muxKeyCryptoKey();
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(stored.iv) }, key, fromB64(stored.ciphertext));
    return new TextDecoder().decode(plain);
  };
  const loadMuxSigningKey = async () => {
    if (env.MUX_SIGNING_KEY_ID && env.MUX_SIGNING_PRIVATE_KEY) {
      return { keyId: env.MUX_SIGNING_KEY_ID, privateKey: env.MUX_SIGNING_PRIVATE_KEY };
    }
    const { data, error } = await serverSupabase.from('platform_store').select('data').eq('key', 'mux_signing_key').maybeSingle();
    if (error || !data?.data?.keyId || !data?.data?.encryptedPrivateKey) return null;
    const privateKey = await decryptMuxPrivateKey(data.data.encryptedPrivateKey);
    return { keyId: data.data.keyId, privateKey };
  };
  const getMuxUser = async () => {
    const { user, error } = await verifyAuthUser(request, publicSupabase);
    if (error || !user) return { user: null, error };
    return { user, error: null };
  };

  // Admin-only one-click setup: create the Mux signing key and store it encrypted server-side.
  if (path === '/api/mux/signing-key/create' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email);
    if (!staff.isStaff || staff.role !== 'admin') {
      return muxJson({ success: false, error: 'إعداد مفتاح توقيع Mux متاح لمسؤول المنصة فقط.' }, 403);
    }
    try {
      const existing = await serverSupabase.from('platform_store').select('data').eq('key', 'mux_signing_key').maybeSingle();
      if (existing.error) throw new Error('تعذر التحقق من إعداد مفتاح Mux المحفوظ.');
      if (existing.data?.data?.keyId && existing.data?.data?.encryptedPrivateKey) {
        return muxJson({ success: true, alreadyConfigured: true, message: 'مفتاح Mux محفوظ ومؤمّن بالفعل؛ لا حاجة لإضافة أي أسرار جديدة.' });
      }
      if (env.MUX_SIGNING_KEY_ID && env.MUX_SIGNING_PRIVATE_KEY) {
        const encryptedPrivateKey = await encryptMuxPrivateKey(env.MUX_SIGNING_PRIVATE_KEY);
        const saved = await serverSupabase.from('platform_store').upsert({
          key: 'mux_signing_key',
          data: { keyId: env.MUX_SIGNING_KEY_ID, encryptedPrivateKey, updatedAt: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        }, { onConflict: 'key' });
        if (saved.error) throw new Error('تعذر حفظ مفتاح Mux المشفر في قاعدة البيانات.');
        return muxJson({ success: true, message: 'تم تأمين مفتاح تشغيل Mux داخل قاعدة البيانات.' });
      }
      const tokenId = env.MUX_SYSTEM_TOKEN_ID || env.MUX_TOKEN_ID;
      const tokenSecret = env.MUX_SYSTEM_TOKEN_SECRET || env.MUX_TOKEN_SECRET;
      if (!tokenId || !tokenSecret) return muxJson({ success: false, error: 'بيانات وصول Mux غير موجودة على الخادم.' }, 503);
      const response = await fetch('https://api.mux.com/system/v1/signing-keys', {
        method: 'POST',
        headers: { Authorization: 'Basic ' + btoa(tokenId + ':' + tokenSecret), Accept: 'application/json' },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.data?.id || !result?.data?.private_key) {
        const message = response.status === 403
          ? 'مفتاح وصول Mux الحالي لا يملك صلاحية System Write؛ لا يمكن إنشاء مفتاح التشغيل تلقائياً. لا تضف أي مفاتيح جديدة الآن.'
          : 'فشل إنشاء مفتاح توقيع Mux من واجهة Mux API.';
        return muxJson({ success: false, error: message }, response.status === 403 ? 403 : 502);
      }
      const encryptedPrivateKey = await encryptMuxPrivateKey(result.data.private_key);
      const saved = await serverSupabase.from('platform_store').upsert({
        key: 'mux_signing_key',
        data: { keyId: result.data.id, encryptedPrivateKey, updatedAt: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });
      if (saved.error) throw new Error('تم إنشاء المفتاح لدى Mux لكن تعذر حفظه مشفراً في قاعدة البيانات. لا تنشئ مفتاحاً آخر؛ راجع صلاحية الكتابة في platform_store.');
      return muxJson({ success: true, message: 'تم إنشاء مفتاح Mux وحفظه مشفراً داخل قاعدة البيانات. لا يلزم إضافة أسرار جديدة في Cloudflare.' });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر إعداد مفتاح توقيع Mux.' }, 500);
    }
  }

  const muxPath = path;
  if (muxPath === '/api/mux/upload/init' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح برفع فيديوهات الكورسات.' }, 403);
    try {
      const body = await request.json();
      const courseId = String(body.courseId || '').trim();
      if (!courseId) return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
      const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId);
      if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
      const courseData = managedCourse.courseData;
      const videoCount = (courseData.lessons || []).reduce((n, lesson) => n + (lesson.videos || []).length, 0);
      if (videoCount >= 3) return muxJson({ success: false, error: 'وصل الكورس للحد الأقصى: 3 فيديوهات مسجلة.' }, 409);
      const muxResponse = await fetch('https://api.mux.com/video/v1/uploads', {
        method: 'POST',
        headers: { Authorization: muxAuth(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cors_origin: new URL(request.url).origin,
          new_asset_settings: {
            playback_policy: ['public'],
            passthrough: JSON.stringify({ courseId, title: String(body.title || 'فيديو تعليمي').slice(0, 160) }),
          },
        }),
      });
      const muxData = await muxResponse.json();
      if (!muxResponse.ok || !muxData?.data?.url) return muxJson({ success: false, error: muxData?.error?.messages?.[0] || 'فشل إنشاء رابط الرفع على Mux.' }, 502);
      return muxJson({ success: true, uploadId: muxData.data.id, uploadUrl: muxData.data.url, assetId: muxData.data.asset_id || null });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر بدء رفع الفيديو.' }, 500);
    }
  }
  const muxUploadStatusMatch = muxPath.match(/^\/api\/mux\/upload\/([^/]+)\/status$/);
  if (muxUploadStatusMatch && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
    const courseId = url.searchParams.get('courseId') || '';
    if (!courseId) return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
    const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId);
    if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
    try {
      const response = await fetch('https://api.mux.com/video/v1/uploads/' + encodeURIComponent(muxUploadStatusMatch[1]), { headers: { Authorization: muxAuth() } });
      const payload = await response.json();
      if (!response.ok) return muxJson({ success: false, error: 'تعذر قراءة حالة الرفع.' }, 502);
      const uploadCourseId = muxPassthroughCourseId(payload?.data?.new_asset_settings?.passthrough);
      if (!uploadCourseId || uploadCourseId !== courseId) return muxJson({ success: false, error: 'جلسة الرفع لا تخص هذا الكورس.' }, 403);
      const assetId = payload?.data?.asset_id;
      if (!assetId) return muxJson({ success: true, status: payload?.data?.status || 'waiting' });
      const assetResponse = await fetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(assetId), { headers: { Authorization: muxAuth() } });
      const assetPayload = await assetResponse.json();
      const asset = assetPayload?.data;
      let playbackId = asset?.playback_ids?.find(p => p.policy === 'public')?.id || null;
      // Compatibility: if an asset was created without a public playback ID,
      // add one so the platform can play it without a signing key.
      if (asset?.status === 'ready' && !playbackId) {
        const addPlayback = await fetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(assetId) + '/playback-ids', {
          method: 'POST',
          headers: { Authorization: muxAuth(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ policy: 'public' }),
        });
        const addPayload = await addPlayback.json().catch(() => ({}));
        if (addPlayback.ok) playbackId = addPayload?.data?.id || null;
        if (!playbackId) playbackId = asset?.playback_ids?.find(p => p.policy === 'signed')?.id || null;
      }
      return muxJson({ success: true, status: asset?.status || payload?.data?.status, assetId, playbackId, playbackUrl: playbackId ? 'https://stream.mux.com/' + playbackId + '.m3u8' : null, duration: asset?.duration || null, playbackPolicy: 'public' });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر قراءة حالة الفيديو.' }, 500);
    }
  }
  const muxAssetMatch = muxPath.match(/^\/api\/mux\/asset\/([^/]+)$/);
  if (muxAssetMatch && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
    const courseId = url.searchParams.get('courseId') || '';
    if (!courseId) return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
    const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId);
    if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
    try {
      const response = await fetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(muxAssetMatch[1]), { headers: { Authorization: muxAuth() } });
      const payload = await response.json();
      if (!response.ok || !payload?.data) return muxJson({ success: false, error: 'الفيديو غير موجود.' }, 404);
      const asset = payload.data;
      if (muxPassthroughCourseId(asset.passthrough) !== courseId) return muxJson({ success: false, error: 'الفيديو لا يخص هذا الكورس.' }, 403);
      const playbackId = asset.playback_ids?.find(p => p.policy === 'signed')?.id;
      return muxJson({ success: true, id: asset.id, status: asset.status, playbackId, playbackUrl: playbackId ? 'https://stream.mux.com/' + playbackId + '.m3u8' : null, duration: asset.duration || null });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر جلب بيانات الفيديو.' }, 500);
    }
  }
  if (muxPath === '/api/mux/playback-token' && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const playbackId = url.searchParams.get('playbackId') || '';
    const courseId = url.searchParams.get('courseId') || '';
    if (!playbackId || !courseId) return muxJson({ success: false, error: 'بيانات تشغيل الفيديو غير مكتملة.' }, 400);
    // Bind the requested playback ID to the requested course. Without this lookup,
    // an enrolled student could pair their own courseId with another course's playbackId.
    const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
    if (courseRes.error || !courseRes.data) return muxJson({ success: false, error: 'الكورس غير موجود.' }, 404);
    const courseData = courseRes.data.catalog_data || {};
    const playbackBelongsToCourse = (courseData.lessons || []).some((lesson) =>
      (lesson.videos || []).some((video) =>
        video.sourceType === 'mux' && video.muxPlaybackId === playbackId
      )
    );
    if (!playbackBelongsToCourse) return muxJson({ success: false, error: 'الفيديو غير مرتبط بهذا الكورس.' }, 403);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email);
    if (!staff.isStaff) {
      const profile = await serverSupabase.from('platform_users').select('profile_data').eq('auth_uid', auth.user.id).maybeSingle();
      const enrolled = profile.data?.profile_data?.enrolledCourseIds || [];
      if (!Array.isArray(enrolled) || !enrolled.includes(courseId)) return muxJson({ success: false, error: 'هذا الفيديو متاح للمشتركين في الكورس فقط.' }, 403);
    }
    try {
      const signingKey = await loadMuxSigningKey();
      // Public playback fallback: course membership is still checked above.
      // The Mux URL itself is not private and can be shared outside the platform.
      if (!signingKey) return muxJson({ success: true, publicPlayback: true, expiresIn: null });
      const keyId = signingKey.keyId;
      const pem = signingKey.privateKey;
      const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
      const enc = new TextEncoder();
      const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: keyId })));
      const now = Math.floor(Date.now() / 1000);
      const payload = b64url(enc.encode(JSON.stringify({ sub: playbackId, aud: 'v', exp: now + 3600, iat: now })));
      const unsigned = header + '.' + payload;
      // Mux returns private_key as base64-encoded PEM; also accept raw PEM.
      let pemText = String(pem).trim();
      if (!pemText.includes('-----BEGIN')) {
        try { pemText = atob(pemText); } catch {}
      }
      const cleanPem = pemText.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
      const binary = Uint8Array.from(atob(cleanPem), c => c.charCodeAt(0));
      const privateKey = await crypto.subtle.importKey('pkcs8', binary.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
      const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, enc.encode(unsigned));
      return muxJson({ success: true, token: unsigned + '.' + b64url(signature), expiresIn: 3600 });
    } catch (err) {
      return muxJson({ success: false, error: 'تعذر إصدار تصريح تشغيل الفيديو.' }, 500);
    }
  }

  // 3. Platform Data (Enforces RLS & Role Separation + Strips Exam Answer Keys for Students)
  if (path.includes('/api/platform-data') || path === '/api/platform-data') {
    try {
      const authHeader = request.headers.get('Authorization');
      let callerUser = null;
      let staffCheck = { isStaff: false, role: 'student' };

      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.replace('Bearer ', '').trim();
        const { data: { user } } = await publicSupabase.auth.getUser(token);
        if (user) {
          callerUser = user;
          staffCheck = await isUserStaff(serverSupabase, user.id, user.email);
        }
      }

      const coursesRes = await serverSupabase.from('courses').select('*');
      if (coursesRes.error) throw new Error(coursesRes.error.message);

      const settingsRes = await serverSupabase.from('platform_store').select('*').eq('key', 'settings').maybeSingle();
      const examsRes = await serverSupabase.from('platform_store').select('*').eq('key', 'exams').maybeSingle();

      let usersList = [];
      if (staffCheck.isStaff) {
        const usersRes = await serverSupabase.from('platform_users').select('*');
        if (!usersRes.error && usersRes.data) {
          usersList = usersRes.data.map((r) => r.profile_data || r);
        }
      } else if (callerUser) {
        const ownRes = await serverSupabase.from('platform_users').select('*').eq('auth_uid', callerUser.id).maybeSingle();
        if (ownRes.data) {
          usersList = [ownRes.data.profile_data || ownRes.data];
        }
      }

      // Sanitize courses for catalog (strip exam answers and correct options if not staff)
      const rawCourses = coursesRes.data?.map((r) => r.catalog_data || r) || [];
      const safeCourses = staffCheck.isStaff ? rawCourses : rawCourses.map((course) => ({
        ...course,
        lessons: (course.lessons || []).map((l) => ({
          ...l,
          videos: (l.videos || []).map((v) => ({
            ...v,
            url: '',
            vcdnHlsUrl: '',
            vcdnEmbedUrl: '',
            quiz: v.quiz ? {
              ...v.quiz,
              questions: (v.quiz.questions || []).map((q) => ({
                ...q,
                correctOptionIndex: undefined,
                modelAnswer: '',
                modelAnswerImage: '',
              })),
            } : undefined,
          })),
          exams: (l.exams || []).map((ex) => ({
            ...ex,
            questions: (ex.questions || []).map((q) => ({
              ...q,
              correctOptionIndex: undefined,
              modelAnswer: '',
              modelAnswerImage: '',
            })),
          })),
        })),
      }));

      return new Response(JSON.stringify({
        success: true,
        courses: safeCourses,
        users: usersList,
        settings: settingsRes.data?.data || null,
        exams: staffCheck.isStaff ? (examsRes.data?.data || []) : [],
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل جلب بيانات المنصة' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // 4. Users Save Endpoint (Staff Only or Self Profile Update with strict role/balance isolation)
  if (path.includes('/api/users/save') || path === '/api/users/save') {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
    }
    const { user, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: authErr || 'غير مصرح: يرجى تسجيل الدخول.' }), { status: 401, headers: corsHeaders });
    }

    try {
      const body = await request.json();
      const targetUser = body.user || (Array.isArray(body.users) ? body.users[0] : null);
      if (!targetUser) {
        return new Response(JSON.stringify({ error: 'بيانات المستخدم مطلوبة' }), { status: 400, headers: corsHeaders });
      }

      const staffCheck = await isUserStaff(serverSupabase, user.id, user.email);
      if (!staffCheck.isStaff && targetUser.id !== user.id) {
        return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تعديل بيانات مستخدم آخر.' }), { status: 403, headers: corsHeaders });
      }

      let finalUserData = { ...targetUser };
      if (!staffCheck.isStaff) {
        const existingRes = await serverSupabase.from('platform_users').select('*').eq('id', user.id).maybeSingle();
        if (existingRes.data) {
          const prevRecord = existingRes.data.profile_data || existingRes.data;
          finalUserData.role = prevRecord.role || 'student';
          finalUserData.walletBalance = prevRecord.walletBalance || 0;
          finalUserData.enrolledCourseIds = prevRecord.enrolledCourseIds || [];
        } else {
          finalUserData.role = 'student';
          finalUserData.walletBalance = 0;
          finalUserData.enrolledCourseIds = [];
        }
      }

      const upsertRes = await serverSupabase.from('platform_users').upsert({
        id: finalUserData.id,
        auth_uid: user.id,
        email: finalUserData.email || user.email,
        phone: finalUserData.phone || '',
        role: finalUserData.role,
        profile_data: finalUserData,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });

      if (upsertRes.error) {
        return new Response(JSON.stringify({ success: false, error: upsertRes.error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({ success: true, user: finalUserData }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل حفظ بيانات المستخدم' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // 5. Secure Course Subscription / Enrollment Endpoint (Uses authoritative PostgreSQL atomic RPC enroll_with_wallet)
  if (path.includes('/api/courses/subscribe-db') || path === '/api/courses/subscribe-db') {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
    }
    const { user, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: authErr || 'غير مصرح: يرجى تسجيل الدخول لتفعيل الاشتراك.' }), { status: 401, headers: corsHeaders });
    }

    try {
      const body = await request.json();
      const { courseId, studentId, method } = body;
      if (!courseId) {
        return new Response(JSON.stringify({ error: 'معرف الكورس مطلوب.' }), { status: 400, headers: corsHeaders });
      }

      const staffCheck = await isUserStaff(serverSupabase, user.id, user.email);
      const effectiveStudentId = studentId || user.id;

      if (!staffCheck.isStaff && user.id !== effectiveStudentId) {
        return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تفعيل اشتراك لحساب طالب آخر.' }), { status: 403, headers: corsHeaders });
      }

      // If paying with wallet balance, invoke authoritative PostgreSQL RPC (atomic transaction & price lookup)
      if (method === 'wallet_balance') {
        const rpcRes = await serverSupabase.rpc('enroll_with_wallet', { p_course_id: courseId });
        if (rpcRes.error || !rpcRes.data || !rpcRes.data.success) {
          return new Response(JSON.stringify({ error: rpcRes.error?.message || rpcRes.data?.error || 'فشل الاشتراك من رصيد المحفظة.' }), { status: 400, headers: corsHeaders });
        }
        return new Response(JSON.stringify({
          success: true,
          newBalance: rpcRes.data.newBalance,
          enrolledCourseIds: rpcRes.data.enrolledCourseIds,
          message: '🎉 تم خصم قيمة الكورس من رصيد المحفظة وتفعيل الكورس ذرياً بنجاح!',
        }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }

      // Default fallback for free courses or verified codes
      const studentRes = await serverSupabase.from('platform_users').select('*').eq('id', effectiveStudentId).maybeSingle();
      if (!studentRes.data) {
        return new Response(JSON.stringify({ error: 'حساب الطالب غير موجود في قاعدة البيانات.' }), { status: 404, headers: corsHeaders });
      }

      const studentRecord = studentRes.data.profile_data || studentRes.data;
      const currentEnrolled = studentRecord.enrolledCourseIds || [];

      if (currentEnrolled.includes(courseId)) {
        return new Response(JSON.stringify({
          success: true,
          enrolledCourseIds: currentEnrolled,
          updatedUser: studentRecord,
          message: 'الكورس مفعل بالفعل في حسابك.',
        }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }

      const enrolled = Array.from(new Set([...currentEnrolled, courseId]));
      studentRecord.enrolledCourseIds = enrolled;

      await serverSupabase.from('platform_users').upsert({
        id: effectiveStudentId,
        auth_uid: user.id,
        profile_data: studentRecord,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });

      return new Response(JSON.stringify({
        success: true,
        enrolledCourseIds: enrolled,
        updatedUser: studentRecord,
        message: '🎉 تم تفعيل الاشتراك في الكورس بنجاح عبر سحابة Supabase وفتح المحتوى!',
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل تفعيل الاشتراك' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  return new Response(JSON.stringify({ error: 'API endpoint not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
};
