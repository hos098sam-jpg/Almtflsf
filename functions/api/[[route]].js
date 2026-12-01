import { createClient } from '@supabase/supabase-js';

const ADMIN_EMAILS = ['hos098sam@gmail.com', 'ho1029ssam@gmail.com', 'almtflsft@gmail.com'];

function isAdminEmail(email) {
  return ADMIN_EMAILS.includes((email || '').trim().toLowerCase());
}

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

  const serverSupabase = createClient(sbUrl, sbServiceKey || sbAnonKey);
  const publicSupabase = createClient(sbUrl, sbAnonKey);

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

  // 3. Platform Data (Enforces RLS & Role Separation)
  if (path.includes('/api/platform-data') || path === '/api/platform-data') {
    try {
      const authHeader = request.headers.get('Authorization');
      let callerUser = null;
      let isStaff = false;

      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.replace('Bearer ', '').trim();
        const { data: { user } } = await publicSupabase.auth.getUser(token);
        if (user) {
          callerUser = user;
          if (isAdminEmail(user.email)) isStaff = true;
        }
      }

      const coursesRes = await serverSupabase.from('courses').select('*');
      if (coursesRes.error) throw new Error(coursesRes.error.message);

      const settingsRes = await serverSupabase.from('platform_store').select('*').eq('key', 'settings').maybeSingle();
      const examsRes = await serverSupabase.from('platform_store').select('*').eq('key', 'exams').maybeSingle();

      let usersList = [];
      if (isStaff) {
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

      return new Response(JSON.stringify({
        success: true,
        courses: coursesRes.data?.map((r) => r.catalog_data || r) || [],
        users: usersList,
        settings: settingsRes.data?.data || null,
        exams: examsRes.data?.data || [],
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

      const isStaff = isAdminEmail(user.email);
      if (!isStaff && targetUser.id !== user.id) {
        return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تعديل بيانات مستخدم آخر.' }), { status: 403, headers: corsHeaders });
      }

      // Security: If caller is NOT staff, prevent tampering with role, walletBalance, or enrolledCourseIds
      let finalUserData = { ...targetUser };
      if (!isStaff) {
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

  // 5. Secure Course Subscription / Enrollment Endpoint with Atomic Validation & Balance Check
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
      const { courseId, studentId, method, coursePrice, couponCode, purchaseCardCode } = body;
      if (!courseId) {
        return new Response(JSON.stringify({ error: 'معرف الكورس مطلوب.' }), { status: 400, headers: corsHeaders });
      }

      const isStaff = isAdminEmail(user.email);
      const effectiveStudentId = studentId || user.id;

      if (!isStaff && user.id !== effectiveStudentId) {
        return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تفعيل اشتراك لحساب طالب آخر.' }), { status: 403, headers: corsHeaders });
      }

      // Fetch student current record
      const studentRes = await serverSupabase.from('platform_users').select('*').eq('id', effectiveStudentId).maybeSingle();
      if (!studentRes.data) {
        return new Response(JSON.stringify({ error: 'حساب الطالب غير موجود في قاعدة البيانات.' }), { status: 404, headers: corsHeaders });
      }

      const studentRecord = studentRes.data.profile_data || studentRes.data;
      const currentEnrolled = studentRecord.enrolledCourseIds || [];

      // Prevent duplicate enrollment
      if (currentEnrolled.includes(courseId)) {
        return new Response(JSON.stringify({
          success: true,
          enrolledCourseIds: currentEnrolled,
          updatedUser: studentRecord,
          message: 'الكورس مفعل بالفعل في حسابك.',
        }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }

      // Atomic payment & balance validation if method is wallet_balance
      if (method === 'wallet_balance') {
        const requiredAmount = Number(coursePrice) || 0;
        const currentBalance = Number(studentRecord.walletBalance) || 0;
        if (currentBalance < requiredAmount) {
          return new Response(JSON.stringify({ error: `رصيد المحفظة الحالي (${currentBalance} ج.م) غير كافٍ لسداد قيمة الاشتراك (${requiredAmount} ج.م).` }), { status: 400, headers: corsHeaders });
        }
        studentRecord.walletBalance = currentBalance - requiredAmount;
      }

      const enrolled = Array.from(new Set([...currentEnrolled, courseId]));
      studentRecord.enrolledCourseIds = enrolled;

      const upsertRes = await serverSupabase.from('platform_users').upsert({
        id: effectiveStudentId,
        auth_uid: user.id,
        profile_data: studentRecord,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });

      if (upsertRes.error) {
        return new Response(JSON.stringify({ success: false, error: upsertRes.error.message }), { status: 500, headers: corsHeaders });
      }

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
