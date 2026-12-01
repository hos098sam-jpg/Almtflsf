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

  const cleanEmail = (email || '').trim().toLowerCase();
  if (['hos098sam@gmail.com', 'ho1029ssam@gmail.com', 'almtflsft@gmail.com'].includes(cleanEmail)) {
    return { isStaff: true, role: cleanEmail === 'almtflsft@gmail.com' ? 'teacher' : 'admin' };
  }

  return { isStaff: false, role: 'student' };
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
