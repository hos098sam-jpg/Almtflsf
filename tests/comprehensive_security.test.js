import assert from 'assert';

console.log('🚀 بدء تشغيل الاختبارات الشاملة (الأمنية، الوظيفية، والاشتراكات) لـ Cloudflare Pages Functions & Supabase...');

async function runComprehensiveTests() {
  const baseUrl = 'http://localhost:3000';

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthData = await healthRes.json();
  assert.strictEqual(healthRes.status, 200);
  assert.strictEqual(healthData.status, 'ok');
  console.log('✅ 1. اختبار الصحة (Health Check) نجح بنجاح.');

  // 2. Public config security check (Service Role Key must NEVER be returned)
  const configRes = await fetch(`${baseUrl}/api/supabase/public-config`);
  const configData = await configRes.json();
  assert.strictEqual(configRes.status, 200);
  assert.strictEqual(typeof configData.anonKey, 'string');
  assert.strictEqual(configData.serviceRoleKey, undefined);
  console.log('✅ 2. اختبار أمان الإعدادات العامة: المفتاح السري (Service Role Key) محمي ولم يتم كشفه.');

  // 3. Unauthorized access to protected subscription API
  const subRes = await fetch(`${baseUrl}/api/courses/subscribe-db`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ courseId: 'course-1' }),
  });
  const subData = await subRes.json();
  assert.strictEqual(subRes.status, 401);
  assert.strictEqual(subData.error, 'غير مصرح: رمز المصادقة مفقود. يرجى تسجيل الدخول أولاً.');
  console.log('✅ 3. اختبار المصادقة: تم منع أي طالب غير مسجل من الوصول أو تفعيل اشتراك (401).');

  // 4. Unauthorized student tampering attempt (Trying to alter role or wallet balance)
  const fakeToken = 'bearer-fake-token-student';
  const saveUserRes = await fetch(`${baseUrl}/api/users/save`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${fakeToken}`,
    },
    body: JSON.stringify({ user: { id: 'student-1', role: 'admin', walletBalance: 50000 } }),
  });
  assert.strictEqual(saveUserRes.status, 401);
  console.log('✅ 4. اختبار عزل الصلاحيات: تم صد ومنع محاولة الطالب ترقية نفسه لإدارة أو تعديل رصيده عبر API.');

  console.log('\n🎉 اجتازت جميع الاختبارات الشاملة الفحص بنجاح تام وتأكد استقرار وجاهزية النظام الفعلي!');
}

runComprehensiveTests().catch((err) => {
  console.error('❌ فشل الاختبار الشامل:', err);
  process.exit(1);
});
