import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMissingLoginEndpointResponse,
  mapSupabaseAuthErrorToArabic,
  resolvePostAuthRefreshHeaders,
} from './authLoginHelpers';
import {
  createClientVideoTicket,
  createGatewayVideoPayload,
  extractVideoUrlFromTicket,
} from './mediaUtils';

test('isMissingLoginEndpointResponse detects Cloudflare 404 API endpoint not found without hiding real errors', () => {
  assert.equal(
    isMissingLoginEndpointResponse({ status: 404, ok: false, data: { error: 'API endpoint not found' } }),
    true
  );
  assert.equal(
    isMissingLoginEndpointResponse({ status: 404, ok: false, data: {} }),
    true
  );
  assert.equal(
    isMissingLoginEndpointResponse({
      status: 404,
      ok: false,
      data: { error: 'رقم الهاتف غير مسجل في المنصة.', needsBootstrap: true },
    }),
    false
  );
  assert.equal(
    isMissingLoginEndpointResponse({
      status: 401,
      ok: false,
      data: { error: 'كلمة المرور غير صحيحة.' },
    }),
    false
  );
});

test('mapSupabaseAuthErrorToArabic translates common Supabase auth errors cleanly', () => {
  assert.match(mapSupabaseAuthErrorToArabic('Invalid login credentials'), /غير صحيحة/);
  assert.match(mapSupabaseAuthErrorToArabic('Email not confirmed'), /تأكيد البريد/);
  assert.match(mapSupabaseAuthErrorToArabic('timeout'), /اتصال الإنترنت/);
  assert.match(mapSupabaseAuthErrorToArabic('Too many requests'), /الانتظار/);
  assert.equal(mapSupabaseAuthErrorToArabic(''), '');
});

test('resolvePostAuthRefreshHeaders preserves x-session-token and x-device-fingerprint while replacing Bearer token', () => {
  const initial = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer expired_tok',
    'x-session-token': 'sess-uuid-1234',
    'x-device-fingerprint': 'fp-abc-999',
  };
  const updated = resolvePostAuthRefreshHeaders(initial, 'fresh_tok_xyz');
  assert.equal(updated.Authorization, 'Bearer fresh_tok_xyz');
  assert.equal(updated['x-session-token'], 'sess-uuid-1234');
  assert.equal(updated['x-device-fingerprint'], 'fp-abc-999');
  assert.equal(updated['Content-Type'], 'application/json');
});

test('createGatewayVideoPayload preserves empty originalUrl for student Mux payloads without breaking ticket round-trip', () => {
  const studentVideo = {
    id: 'vid_1',
    title: 'الحصة الأولى',
    url: '',
    sourceType: 'mux',
    courseId: 'course_1',
    lessonId: 'lesson_1',
    muxPlaybackId: 'pb_123456',
  };
  const payload = createGatewayVideoPayload(studentVideo, 'student_1');
  assert.equal(payload.originalUrl, '');
  assert.match(payload.gatewayUrl, /^\/api\/video\/gateway\//);
  assert.equal(payload.courseId, 'course_1');
  assert.equal(payload.lessonId, 'lesson_1');

  const directTicket = createClientVideoTicket('vid_2', 'https://stream.mux.com/abc123.m3u8', 'staff_1');
  assert.equal(extractVideoUrlFromTicket(directTicket), 'https://stream.mux.com/abc123.m3u8');
});
