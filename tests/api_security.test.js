import assert from 'assert';

console.log('🚀 بدء تشغيل الاختبارات الأمنية والوظيفية لوظائف Cloudflare Pages API...');

async function runTests() {
  const baseUrl = 'http://localhost:3000';

  // Test 1: Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthData = await healthRes.json();
  assert.strictEqual(healthRes.status, 200);
  assert.strictEqual(healthData.status, 'ok');
  console.log('✅ اختبار الصحة (Health Check) نجح بنجاح.');

  // Test 2: Public config check (Ensure Service Role Key is NOT exposed)
  const configRes = await fetch(`${baseUrl}/api/supabase/public-config`);
  const configData = await configRes.json();
  assert.strictEqual(configRes.status, 200);
  assert.strictEqual(typeof configData.anonKey, 'string');
  assert.strictEqual(configData.serviceRoleKey, undefined);
  console.log('✅ اختبار إعدادات العميل (Public Config) نجح: لم يتم كشف المفتاح السري (Service Role Key).');

  // Test 3: Unauthorized access attempt to subscribe API without Bearer token
  const subRes = await fetch(`${baseUrl}/api/courses/subscribe-db`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ courseId: 'test-course-1' }),
  });
  const subData = await subRes.json();
  assert.strictEqual(subRes.status, 401);
  assert.strictEqual(subData.error, 'غير مصرح: رمز المصادقة مفقود. يرجى تسجيل الدخول أولاً.');
  console.log('✅ اختبار الحماية: تم منع الوصول غير المصرح به بنجاح (الرد 401).');

  // Test 4: Unauthorized attempt to modify another user's profile
  const fakeTokenUser2 = 'invalid-token-or-other-user';
  const saveUserRes = await fetch(`${baseUrl}/api/users/save`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${fakeTokenUser2}`,
    },
    body: JSON.stringify({ user: { id: 'victim-student-id', role: 'admin', walletBalance: 9999 } }),
  });
  assert.strictEqual(saveUserRes.status, 401);
  console.log('✅ اختبار الصلاحيات: تم منع محاولة التعديل غير المصرح بها بنجاح.');

  console.log('\n🎉 جميع الاختبارات الأمنية والوظيفية اجتازت الفحص بنجاح تام!');
}

runTests().catch((err) => {
  console.error('❌ فشل أحد الاختبارات:', err);
  process.exit(1);
});
