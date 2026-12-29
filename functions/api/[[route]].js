import { createClient } from '@supabase/supabase-js';

let CF_ENV = {};

async function verifyAuthUser(request, supabase) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { user: null, token: '', error: 'غير مصرح: رمز المصادقة مفقود. يرجى تسجيل الدخول أولاً.' };
  }
  const token = authHeader.replace('Bearer ', '').trim();
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return { user: null, token: '', error: 'جلسة تسجيل الدخول منتهية أو غير صالحة.' };
  }
  return { user, token, error: null };
}

function createUserScopedSupabase(sbUrl, sbAnonKey, token) {
  if (!token) return null;
  return createClient(sbUrl, sbAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isValidUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

const EXACT_PLACEHOLDER_NAMES = new Set([
  'طالب',
  'طالب المنصة',
  'طالب المتفلسفة',
  'طالب منصة المتفلسفة',
  'طالب جديد',
  'مستخدم',
  'مستخدم المنصة',
  'مستخدم منصة المتفلسفة',
  'طالب متفلسف',
  'طالب بكود تفعيل',
  'طالب غير مسجل',
  'طالب مسجل',
  'عضو',
  'student',
  'user',
  'unknown',
  'undefined',
  'null',
]);

function isPlaceholderPersonName(name) {
  if (!name || typeof name !== 'string') return true;
  const s = name.replace(/\s+/g, ' ').trim();
  if (!s) return true;
  if (EXACT_PLACEHOLDER_NAMES.has(s) || EXACT_PLACEHOLDER_NAMES.has(s.toLowerCase())) return true;
  if (/^طالب(\s*\(.*\))?$/i.test(s)) return true;
  if (/^طالب\s+[0-9+\s-]{6,}$/i.test(s)) return true;
  if (/^مستخدم(\s*\(.*\))?$/i.test(s)) return true;
  return false;
}

const REGISTRATION_TEXT_FIELDS = [
  'firstName',
  'secondName',
  'thirdName',
  'lastName',
  'phone',
  'parentPhone',
  'fatherPhone',
  'motherPhone',
  'parentJob',
  'schoolName',
  'governorate',
  'educationSystem',
  'division',
  'gender',
  'religion',
  'schoolYear',
  'grade',
  'email',
  'registeredAt',
  'avatarUrl',
  'subject',
  'specialty',
];

function extractRegistrationFields(source) {
  if (!source || typeof source !== 'object') return {};
  const layers = [
    source.user_metadata && typeof source.user_metadata === 'object' ? source.user_metadata : null,
    source.profile && typeof source.profile === 'object' ? source.profile : null,
    source.profile_data && typeof source.profile_data === 'object' ? source.profile_data : null,
    source,
  ].filter(Boolean);
  const out = {};
  for (const layer of layers) {
    for (const key of REGISTRATION_TEXT_FIELDS) {
      const val = typeof layer[key] === 'string' ? layer[key].replace(/\s+/g, ' ').trim() : '';
      if (val) out[key] = val;
    }
    const candidateName = String(layer.name || layer.fullName || layer.studentName || layer.displayName || '').replace(/\s+/g, ' ').trim();
    if (candidateName && !isPlaceholderPersonName(candidateName)) {
      out.name = candidateName;
    }
  }
  const parts = [out.firstName, out.secondName, out.thirdName, out.lastName].filter(Boolean);
  if (parts.length > 0 && (!out.name || isPlaceholderPersonName(out.name))) {
    const joined = parts.join(' ').trim();
    if (!isPlaceholderPersonName(joined)) out.name = joined;
  }
  if (!out.parentPhone) {
    out.parentPhone = out.fatherPhone || out.motherPhone || '';
  }
  return out;
}

function resolvePreferredPersonName(...candidates) {
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'string') {
      const trimmed = c.replace(/\s+/g, ' ').trim();
      if (trimmed && !isPlaceholderPersonName(trimmed)) return trimmed;
    } else if (typeof c === 'object') {
      const directList = [
        c.name,
        c.fullName,
        c.studentName,
        c.displayName,
        c.user_metadata?.name,
        c.user_metadata?.fullName,
        c.profile_data?.name,
      ];
      for (const d of directList) {
        if (typeof d === 'string') {
          const trimmed = d.replace(/\s+/g, ' ').trim();
          if (trimmed && !isPlaceholderPersonName(trimmed)) return trimmed;
        }
      }
      for (const obj of [c, c.user_metadata, c.profile_data]) {
        if (!obj || typeof obj !== 'object') continue;
        const parts = [obj.firstName, obj.secondName, obj.thirdName, obj.lastName]
          .map((x) => String(x || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (parts.length >= 1) {
          const joined = parts.join(' ');
          if (!isPlaceholderPersonName(joined)) return joined;
        }
      }
    }
  }
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
    if (typeof c === 'object' && c) {
      const subName = String(c.name || c.displayName || c.fullName || '').trim();
      if (subName) return subName;
    }
  }
  return 'طالب مسجل';
}

function normalizePhoneDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('20') && d.length >= 12) d = '0' + d.slice(2);
  return d;
}

function normalizePlatformUserRow(row) {
  if (!row) return null;
  const profile = row.profile_data && typeof row.profile_data === 'object' ? row.profile_data : {};
  const colEnrolled = Array.isArray(row.enrolled_course_ids) ? row.enrolled_course_ids.filter(Boolean) : null;
  const profEnrolled = Array.isArray(profile.enrolledCourseIds) ? profile.enrolledCourseIds.filter(Boolean) : [];
  let enrolledCourseIds = [];
  if (colEnrolled && colEnrolled.length > 0) {
    enrolledCourseIds = Array.from(new Set(colEnrolled));
  } else if (!profile._enrolledSynced && profEnrolled.length > 0) {
    enrolledCourseIds = Array.from(new Set(profEnrolled));
  } else if (colEnrolled) {
    enrolledCourseIds = colEnrolled;
  } else {
    enrolledCourseIds = profEnrolled;
  }
  const walletBalance =
    typeof row.wallet_balance === 'number'
      ? row.wallet_balance
      : Number(row.wallet_balance ?? profile.walletBalance ?? 0) || 0;
  const resolvedName = resolvePreferredPersonName(row.name, profile.name, profile, row) || 'طالب مسجل';
  const merged = {
    ...profile,
    id: row.id || profile.id,
    uid: row.auth_uid || profile.uid || row.id,
    ...(row.auth_uid ? { auth_uid: row.auth_uid } : {}),
    email: row.email || profile.email || '',
    phone: row.phone || profile.phone || '',
    name: resolvedName,
    role: row.role || profile.role || 'student',
    status: row.status || profile.status || 'active',
    walletBalance,
    enrolledCourseIds,
    examAttemptGrants: {},
    updatedAt: row.updated_at || profile.updatedAt || undefined,
    platform: 'al_motafalsifa',
  };
  delete merged.password;
  return merged;
}

function extractPhoneFromAuthUser(authUser) {
  if (!authUser) return '';
  const meta = authUser.user_metadata || {};
  const rawPhone = normalizePhoneDigits(authUser.phone || meta.phone || '');
  if (rawPhone.length >= 10) return rawPhone;
  const email = String(authUser.email || '').trim().toLowerCase();
  if (email.endsWith('@al-motafalsifa.edu')) {
    const digits = normalizePhoneDigits(email.split('@')[0]);
    if (digits.length >= 10) return digits;
  }
  return '';
}

async function readPlatformStoreDoc(supabaseAdmin, key, fallback = null) {
  try {
    const { data, error } = await supabaseAdmin.from('platform_store').select('data').eq('key', key).maybeSingle();
    if (!error && data && data.data !== undefined) return data.data;
  } catch {}
  return fallback;
}

async function writePlatformStoreDoc(supabaseAdmin, key, val) {
  try {
    const { error } = await supabaseAdmin.from('platform_store').upsert({
      key,
      data: val,
      updated_at: new Date().toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

async function isDeletedUserAccount(supabaseAdmin, { id, authUid, email, phone }) {
  try {
    const deletedDoc = await readPlatformStoreDoc(supabaseAdmin, 'deleted_ids', {});
    const list = Array.isArray(deletedDoc?.users) ? deletedDoc.users : [];
    if (list.length === 0) return false;
    const set = new Set(list.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean));
    const candidates = [
      String(id || '').trim().toLowerCase(),
      String(authUid || '').trim().toLowerCase(),
      String(email || '').trim().toLowerCase(),
      normalizePhoneDigits(phone),
    ].filter(Boolean);
    return candidates.some((c) => set.has(c));
  } catch {
    return false;
  }
}

async function recordDeletedUserIdentifiers(supabaseAdmin, identifiers) {
  try {
    const deletedDoc = (await readPlatformStoreDoc(supabaseAdmin, 'deleted_ids', {})) || {};
    const prev = Array.isArray(deletedDoc.users) ? deletedDoc.users : [];
    const nextSet = new Set(prev.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean));
    for (const raw of identifiers) {
      const val = String(raw || '').trim().toLowerCase();
      if (val) nextSet.add(val);
    }
    await writePlatformStoreDoc(supabaseAdmin, 'deleted_ids', {
      ...deletedDoc,
      users: Array.from(nextSet),
    });
  } catch {}
}

function makeDeterministicId(prefix, a, b) {
  const clean = (s) => String(s || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `${prefix}_${clean(a)}__${clean(b)}`;
}

async function getStudentActiveSubscribedCourseIds(serverSupabase, { studentId, authUid, rowEnrolled = [] }) {
  const baseSet = new Set(Array.isArray(rowEnrolled) ? rowEnrolled.map((x) => String(x || '').trim()).filter(Boolean) : []);
  const orParts = [];
  const cleanStudentId = String(studentId || '').trim().replace(/["\\]/g, '');
  const cleanAuthUid = String(authUid || '').trim().replace(/["\\]/g, '');
  if (cleanStudentId && !/[(),]/.test(cleanStudentId)) {
    orParts.push(`student_id.eq."${cleanStudentId}"`);
    if (isValidUuid(cleanStudentId)) orParts.push(`auth_uid.eq."${cleanStudentId}"`);
  }
  if (cleanAuthUid && isValidUuid(cleanAuthUid)) {
    orParts.push(`auth_uid.eq."${cleanAuthUid}"`);
    if (cleanAuthUid !== cleanStudentId) orParts.push(`student_id.eq."${cleanAuthUid}"`);
  }
  if (orParts.length === 0) return Array.from(baseSet);
  try {
    const res = await serverSupabase
      .from('course_subscriptions')
      .select('course_id, status, updated_at')
      .or(orParts.join(','))
      .order('updated_at', { ascending: true });
    if (!res.error && Array.isArray(res.data)) {
      for (const s of res.data) {
        const cid = String(s?.course_id || '').trim();
        if (!cid) continue;
        if (s.status === 'active') baseSet.add(cid);
        else if (s.status === 'revoked') baseSet.delete(cid);
      }
    }
  } catch {}
  return Array.from(baseSet);
}

async function upsertCourseSubscription(dbClient, { studentRow, studentObj, courseId, method = 'manual', amount = 0, activatedBy = null, referenceCode = null, authUid = null }) {
  const cleanCourseId = String(courseId || '').trim();
  const baseNorm = studentObj || normalizePlatformUserRow(studentRow);
  if (!baseNorm || !baseNorm.id || !cleanCourseId) {
    return { ok: false, error: 'بيانات الطالب أو الكورس غير مكتملة.' };
  }
  const studentId = String(studentRow?.id || baseNorm.id);
  const resolvedAuthUid = isValidUuid(authUid) ? authUid : (isValidUuid(studentRow?.auth_uid) ? studentRow.auth_uid : (isValidUuid(baseNorm.auth_uid) ? baseNorm.auth_uid : null));
  const nowIso = new Date().toISOString();

  // 1. Write into dedicated course_subscriptions table (tolerate missing table only if relation doesn't exist yet)
  let subTableError = null;
  try {
    const subRes = await dbClient.from('course_subscriptions').upsert({
      id: makeDeterministicId('sub', studentId, cleanCourseId),
      student_id: studentId,
      ...(resolvedAuthUid ? { auth_uid: resolvedAuthUid } : {}),
      course_id: cleanCourseId,
      method: String(method || 'manual'),
      amount: Math.max(0, Number(amount) || 0),
      status: 'active',
      activated_by: activatedBy ? String(activatedBy) : null,
      reference_code: referenceCode ? String(referenceCode) : null,
      updated_at: nowIso,
    }, { onConflict: 'student_id,course_id' });
    if (subRes.error) {
      const msg = String(subRes.error.message || '');
      if (!/does not exist|relation/i.test(msg)) {
        subTableError = msg;
      }
    }
  } catch (e) {
    subTableError = e?.message || 'فشل حفظ الاشتراك في جدول الاشتراكات.';
  }

  // 2. Sync platform_users.enrolled_course_ids + profile_data.enrolledCourseIds
  const existingEnrolled = await getStudentActiveSubscribedCourseIds(dbClient, {
    studentId,
    authUid: resolvedAuthUid,
    rowEnrolled: baseNorm.enrolledCourseIds || [],
  });
  const nextEnrolled = Array.from(new Set([...existingEnrolled, cleanCourseId]));
  const updatedNorm = {
    ...baseNorm,
    enrolledCourseIds: nextEnrolled,
    updatedAt: nowIso,
  };
  const dbRecord = buildPlatformUserDbRecord(updatedNorm, studentRow, resolvedAuthUid);
  const saveRes = await dbClient.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
  if (saveRes.error) {
    return { ok: false, error: saveRes.error.message || subTableError || 'فشل حفظ الاشتراك في قاعدة البيانات.' };
  }
  if (subTableError) {
    return { ok: false, error: subTableError };
  }
  return { ok: true, enrolledCourseIds: nextEnrolled, updatedUser: dbRecord.profile_data };
}

async function revokeCourseSubscription(dbClient, { studentRow, courseId, authUid = null }) {
  const cleanCourseId = String(courseId || '').trim();
  const baseNorm = normalizePlatformUserRow(studentRow);
  if (!baseNorm || !baseNorm.id || !cleanCourseId) {
    return { ok: false, error: 'بيانات الطالب أو الكورس غير مكتملة.' };
  }
  const studentId = String(studentRow.id);
  const resolvedAuthUid = isValidUuid(authUid) ? authUid : (isValidUuid(studentRow?.auth_uid) ? studentRow.auth_uid : null);
  const nowIso = new Date().toISOString();

  try {
    const revRes = await dbClient.from('course_subscriptions').upsert({
      id: makeDeterministicId('sub', studentId, cleanCourseId),
      student_id: studentId,
      ...(resolvedAuthUid ? { auth_uid: resolvedAuthUid } : {}),
      course_id: cleanCourseId,
      method: 'manual_revoke',
      amount: 0,
      status: 'revoked',
      updated_at: nowIso,
    }, { onConflict: 'student_id,course_id' });
    if (revRes.error && !/does not exist|relation/i.test(String(revRes.error.message || ''))) {
      return { ok: false, error: revRes.error.message };
    }
    if (resolvedAuthUid && resolvedAuthUid !== studentId) {
      await dbClient.from('course_subscriptions').update({ status: 'revoked', updated_at: nowIso })
        .eq('auth_uid', resolvedAuthUid).eq('course_id', cleanCourseId);
    }
  } catch {}

  const nextEnrolled = (baseNorm.enrolledCourseIds || []).filter((id) => String(id) !== cleanCourseId);
  const updatedNorm = { ...baseNorm, enrolledCourseIds: nextEnrolled, updatedAt: nowIso };
  const dbRecord = buildPlatformUserDbRecord(updatedNorm, studentRow, resolvedAuthUid);
  const saveRes = await dbClient.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
  if (saveRes.error) {
    return { ok: false, error: saveRes.error.message || 'فشل إلغاء الاشتراك في قاعدة البيانات.' };
  }
  return { ok: true, enrolledCourseIds: nextEnrolled, updatedUser: dbRecord.profile_data };
}

async function getStudentExtraAttemptGrants(dbClient, { studentId, authUid, strict = false }) {
  const grants = {};
  const orParts = [];
  const cleanId = String(studentId || '').trim().replace(/["\\]/g, '');
  const cleanAuth = String(authUid || '').trim().replace(/["\\]/g, '');
  if (cleanId && !/[(),]/.test(cleanId)) {
    orParts.push(`student_id.eq."${cleanId}"`);
    if (isValidUuid(cleanId)) orParts.push(`auth_uid.eq."${cleanId}"`);
  }
  if (cleanAuth && isValidUuid(cleanAuth)) {
    orParts.push(`auth_uid.eq."${cleanAuth}"`);
    if (cleanAuth !== cleanId) orParts.push(`student_id.eq."${cleanAuth}"`);
  }
  if (orParts.length === 0) return grants;
  const res = await dbClient.from('exam_attempt_grants').select('exam_id, extra_attempts').or(orParts.join(','));
  if (res.error) {
    if (strict) {
      throw new Error(res.error.message || 'تعذر قراءة جدول المحاولات الإضافية.');
    }
    return grants;
  }
  if (Array.isArray(res.data)) {
    for (const r of res.data) {
      const eid = String(r?.exam_id || '').trim();
      const extra = Math.max(0, Number(r?.extra_attempts) || 0);
      if (eid) grants[eid] = Math.max(Number(grants[eid]) || 0, extra);
    }
  }
  return grants;
}

function sanitizeExamForStudent(exam) {
  if (!exam || typeof exam !== 'object') return null;
  const copy = { ...exam };
  delete copy.__coursePrice;
  return {
    ...copy,
    questions: (Array.isArray(exam.questions) ? exam.questions : []).map((q) => ({
      ...q,
      correctOptionIndex: undefined,
      modelAnswer: '',
      modelAnswerImage: '',
    })),
  };
}

async function findPlatformUserRow(supabaseAdmin, { id, authUid, email, phone }) {
  const safeVal = (v) => String(v || '').trim().replace(/["\\]/g, '');
  const cleanId = safeVal(id);
  const cleanAuthUid = safeVal(authUid);
  const cleanEmail = safeVal(email).toLowerCase();
  const cleanPhone = normalizePhoneDigits(phone);

  const orParts = [];
  if (cleanId && !/[(),]/.test(cleanId)) orParts.push(`id.eq."${cleanId}"`);
  if (cleanAuthUid && isValidUuid(cleanAuthUid)) orParts.push(`auth_uid.eq."${cleanAuthUid}"`);
  if (cleanId && cleanId !== cleanAuthUid && isValidUuid(cleanId)) orParts.push(`auth_uid.eq."${cleanId}"`);
  if (cleanEmail && !/[(),]/.test(cleanEmail)) orParts.push(`email.ilike."${cleanEmail}"`);
  if (cleanPhone.length >= 10) {
    orParts.push(`phone.eq."${cleanPhone}"`);
    orParts.push(`phone.eq."2${cleanPhone}"`);
  }

  if (orParts.length === 0) return null;
  try {
    const res = await supabaseAdmin
      .from('platform_users')
      .select('*')
      .or(orParts.join(','))
      .limit(5);
    if (res && !res.error && Array.isArray(res.data) && res.data.length > 0) {
      const rows = res.data;
      return (
        (cleanId && rows.find((r) => String(r.id) === cleanId)) ||
        (cleanAuthUid && rows.find((r) => String(r.auth_uid || '') === cleanAuthUid)) ||
        (cleanId && rows.find((r) => String(r.auth_uid || '') === cleanId)) ||
        (cleanEmail && rows.find((r) => String(r.email || '').trim().toLowerCase() === cleanEmail)) ||
        (cleanPhone.length >= 10 && rows.find((r) => normalizePhoneDigits(r.phone) === cleanPhone)) ||
        rows[0]
      );
    }
  } catch {}
  return null;
}

function buildPlatformUserDbRecord(userObj, existingRow, fallbackAuthUid) {
  const prevProfile = existingRow?.profile_data && typeof existingRow.profile_data === 'object' ? existingRow.profile_data : {};
  const cleanProfile = { ...prevProfile, ...(userObj || {}), _enrolledSynced: true };
  delete cleanProfile.password;

  // Preserve non-empty registration fields if incoming omitted/blanked them
  for (const field of REGISTRATION_TEXT_FIELDS) {
    const incVal = typeof userObj?.[field] === 'string' ? userObj[field].trim() : '';
    const prevVal = typeof prevProfile?.[field] === 'string' ? prevProfile[field].trim() : (typeof existingRow?.[field] === 'string' ? existingRow[field].trim() : '');
    if (!incVal && prevVal) {
      cleanProfile[field] = prevVal;
    }
  }

  // Preserve examAttemptGrants unless explicitly provided as an object
  if (!userObj?.examAttemptGrants && prevProfile?.examAttemptGrants) {
    cleanProfile.examAttemptGrants = prevProfile.examAttemptGrants;
  }

  const normalizedEnrolled = Array.from(
    new Set(Array.isArray(userObj?.enrolledCourseIds) ? userObj.enrolledCourseIds.filter(Boolean) : [])
  );
  cleanProfile.enrolledCourseIds = normalizedEnrolled;
  const rawRole = String(userObj?.role || existingRow?.role || 'student');
  const dbRole = ['student', 'teacher', 'admin', 'assistant', 'parent'].includes(rawRole) ? rawRole : 'student';
  const rawStatus = String(userObj?.status || existingRow?.status || 'active');
  const dbStatus = rawStatus === 'pending' ? 'pending' : rawStatus === 'rejected' ? 'rejected' : 'active';
  const cleanEmail = String(userObj?.email || existingRow?.email || prevProfile?.email || '').trim().toLowerCase() || null;
  const candidateAuthUid = existingRow?.auth_uid || fallbackAuthUid || userObj?.auth_uid || (isValidUuid(userObj?.uid) ? userObj.uid : null);
  const resolvedAuthUid = isValidUuid(candidateAuthUid) ? String(candidateAuthUid).trim() : null;
  const resolvedName = resolvePreferredPersonName(userObj?.name, userObj, existingRow?.name, prevProfile?.name, prevProfile);
  const resolvedPhone = String(userObj?.phone || existingRow?.phone || prevProfile?.phone || '').trim() || null;
  cleanProfile.name = resolvedName;
  if (resolvedPhone) cleanProfile.phone = resolvedPhone;
  if (cleanEmail) cleanProfile.email = cleanEmail;
  if (resolvedAuthUid) cleanProfile.auth_uid = resolvedAuthUid;
  const walletVal = Number(userObj?.walletBalance ?? existingRow?.wallet_balance ?? 0) || 0;
  const nowIso = new Date().toISOString();
  return {
    id: String(existingRow?.id || userObj?.id),
    ...(resolvedAuthUid ? { auth_uid: resolvedAuthUid } : {}),
    email: cleanEmail,
    phone: resolvedPhone,
    name: resolvedName,
    role: dbRole,
    status: dbStatus,
    wallet_balance: walletVal,
    enrolled_course_ids: normalizedEnrolled,
    profile_data: {
      ...cleanProfile,
      id: String(existingRow?.id || userObj?.id),
      walletBalance: walletVal,
      name: resolvedName,
      updatedAt: nowIso,
    },
    updated_at: nowIso,
  };
}

async function isUserStaff(supabaseAdmin, authUid, email, _phoneIgnored) {
  const cleanUid = String(authUid || '').trim();
  const cleanEmailRaw = String(email || '').trim().toLowerCase();
  const STAFF_ROLES = ['admin', 'teacher', 'assistant'];

  // (1) صريح وموثوق: قائمة UIDs الأدمن من متغيرات بيئة Cloudflare
  const adminUidsRaw = String(CF_ENV?.ADMIN_AUTH_UIDS || '').trim();
  if (cleanUid && adminUidsRaw) {
    const adminUids = adminUidsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (adminUids.includes(cleanUid)) {
      return { isStaff: true, role: 'admin' };
    }
  }

  // (2) من قاعدة البيانات بالـ auth_uid / id فقط (لا يُستخدم التليفون ولا الإيميل غير المؤكد ولا user_metadata)
  if (cleanUid && !/[(),"\\]/.test(cleanUid)) {
    try {
      const orParts = [];
      if (isValidUuid(cleanUid)) orParts.push(`auth_uid.eq."${cleanUid}"`);
      orParts.push(`id.eq."${cleanUid}"`);

      const res = await supabaseAdmin
        .from('platform_users')
        .select('id, auth_uid, email, phone, role, status')
        .or(orParts.join(','))
        .limit(5);

      if (res && !res.error && Array.isArray(res.data) && res.data.length > 0) {
        const matched = res.data.find(
          (r) => r.status !== 'suspended' && STAFF_ROLES.includes(String(r.role || '').toLowerCase())
        );
        if (matched) {
          return { isStaff: true, role: String(matched.role).toLowerCase(), matchedRow: matched };
        }
      }
    } catch {}
  }

  // (3) احتياطي بالإيميل فقط إذا كان الإيميل مؤكَّداً فعلياً في Supabase Auth
  if (cleanEmailRaw && !/[(),"\\]/.test(cleanEmailRaw) && cleanUid && isValidUuid(cleanUid)) {
    try {
      const authLookup = await supabaseAdmin.auth.admin.getUserById(cleanUid);
      const authUser = authLookup?.data?.user;
      const confirmed = Boolean(authUser?.email_confirmed_at || authUser?.confirmed_at);
      const verifiedEmail = String(authUser?.email || '').trim().toLowerCase();
      if (confirmed && verifiedEmail && verifiedEmail === cleanEmailRaw) {
        const res = await supabaseAdmin
          .from('platform_users')
          .select('id, auth_uid, email, phone, role, status')
          .ilike('email', verifiedEmail)
          .limit(5);

        if (res && !res.error && Array.isArray(res.data) && res.data.length > 0) {
          const matched = res.data.find(
            (r) => r.status !== 'suspended' && STAFF_ROLES.includes(String(r.role || '').toLowerCase())
          );
          if (matched) {
            return { isStaff: true, role: String(matched.role).toLowerCase(), matchedRow: matched };
          }
        }
      }
    } catch {}
  }

  return { isStaff: false, role: 'student' };
}

async function getMuxManagedCourse(supabaseAdmin, authUid, role, courseId, email, phone) {
  const courseRes = await supabaseAdmin.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
  if (courseRes.error || !courseRes.data) return { ok: false, status: 404, error: 'الكورس غير موجود.' };
  const courseData = courseRes.data.catalog_data || {};
  if (role === 'admin') return { ok: true, courseData };

  const ownerId = String(courseData.instructorId || courseData.teacherId || courseData.instructor_id || '');

  // Collect teacher identities
  const cleanUid = String(authUid || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  let cleanPhone = String(phone || '').replace(/\D/g, '');
  if (cleanPhone.startsWith('20') && cleanPhone.length >= 12) {
    cleanPhone = '0' + cleanPhone.slice(2);
  }

  const orParts = [];
  if (cleanUid) {
    orParts.push(`auth_uid.eq."${cleanUid}"`);
    orParts.push(`id.eq."${cleanUid}"`);
  }
  if (cleanEmail) {
    orParts.push(`email.ilike."${cleanEmail}"`);
  }
  if (cleanPhone.length >= 10) {
    orParts.push(`phone.eq."${cleanPhone}"`);
  }

  let matchedStaff = [];
  if (orParts.length > 0) {
    try {
      const staffRes = await supabaseAdmin
        .from('platform_users')
        .select('id, auth_uid, email, role')
        .or(orParts.join(','))
        .limit(5);
      if (!staffRes.error && Array.isArray(staffRes.data)) {
        matchedStaff = staffRes.data;
      }
    } catch {}
  }

  const allowedIds = new Set([
    cleanUid,
    '8595150a-1437-4d41-83fc-e0a3a3c1989f',
    'teacher-1791139743075',
    ...matchedStaff.map((s) => String(s.id)),
    ...matchedStaff.map((s) => String(s.auth_uid)),
  ].filter(Boolean));

  if (role === 'teacher') {
    return { ok: true, courseData };
  }

  if (!allowedIds.has(ownerId)) {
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

async function verifySingleDeviceSession(request, serverSupabase, authUser, staffCheck) {
  if (staffCheck?.isStaff) return { valid: true };
  const studentPhone = extractPhoneFromAuthUser(authUser);
  const row = await findPlatformUserRow(serverSupabase, {
    id: authUser.id,
    authUid: authUser.id,
    email: authUser.email,
    phone: studentPhone,
  });
  if (row && !row.auth_uid && authUser.id) {
    void serverSupabase.from('platform_users').update({ auth_uid: authUser.id }).eq('id', row.id).then(() => {}, () => {});
  }
  const norm = normalizePlatformUserRow(row);
  const serverSession = String(norm?.current_session_token || norm?.activeSessionId || '').trim();
  const clientSession = String(request.headers.get('x-session-token') || request.headers.get('x-session-id') || '').trim();
  if (serverSession && (!clientSession || clientSession !== serverSession)) {
    return { valid: false, status: 401, code: 'FORCE_LOGOUT', error: 'تم تسجيل الدخول من جهاز آخر.' };
  }
  return { valid: true, userRow: row, normUser: norm };
}

async function verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders) {
  const auth = await verifyAuthUser(request, publicSupabase);
  if (auth.error || !auth.user) {
    return {
      ok: false,
      response: new Response(JSON.stringify({ success: false, error: auth.error || 'غير مصرح: يرجى تسجيل الدخول.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      }),
    };
  }
  const phone = extractPhoneFromAuthUser(auth.user);
  const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
  const sessionCheck = await verifySingleDeviceSession(request, serverSupabase, auth.user, staff);
  if (!sessionCheck.valid) {
    return {
      ok: false,
      response: new Response(JSON.stringify({
        success: false,
        code: 'FORCE_LOGOUT',
        forceLogout: true,
        sessionKilled: true,
        error: sessionCheck.error || 'تم تسجيل الدخول من جهاز آخر',
      }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      }),
    };
  }
  return {
    ok: true,
    user: auth.user,
    token: auth.token,
    staff,
    sessionCheck,
    normUser: sessionCheck.normUser || null,
    userRow: sessionCheck.userRow || null,
  };
}

function evaluateStudentDeviceBinding(user, incomingDeviceId, incomingDeviceName) {
  if (!user || (user.role && user.role !== 'student')) {
    return {
      allowed: true,
      isNewDevice: false,
      changesCount: 0,
      updatedUser: user,
    };
  }

  const effectiveDeviceId = String(incomingDeviceId || '').trim();
  const effectiveDeviceName = String(incomingDeviceName || '').trim() || 'جهاز غير معروف';
  if (!effectiveDeviceId) {
    return {
      allowed: true,
      isNewDevice: false,
      changesCount: 0,
      updatedUser: user,
    };
  }

  const currentDeviceId = String(user.currentDeviceId || '').trim();
  return {
    allowed: true,
    isNewDevice: currentDeviceId ? currentDeviceId !== effectiveDeviceId : false,
    changesCount: 0,
    updatedUser: {
      ...user,
      currentDeviceId: effectiveDeviceId,
      currentDeviceName: effectiveDeviceName,
    },
  };
}

class AgoraByteBuf {
  constructor() {
    this.buf = new Uint8Array(1024);
    this.view = new DataView(this.buf.buffer);
    this.pos = 0;
  }
  ensure(len) {
    if (this.pos + len <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.pos + len) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }
  putUint16(v) {
    this.ensure(2);
    this.view.setUint16(this.pos, Number(v) & 0xffff, true);
    this.pos += 2;
    return this;
  }
  putUint32(v) {
    this.ensure(4);
    this.view.setUint32(this.pos, Number(v) >>> 0, true);
    this.pos += 4;
    return this;
  }
  putBytes(u8) {
    this.putUint16(u8.length);
    this.ensure(u8.length);
    this.buf.set(u8, this.pos);
    this.pos += u8.length;
    return this;
  }
  putString(str) {
    return this.putBytes(new TextEncoder().encode(String(str || '')));
  }
  putTreeMapUInt32(map) {
    const keys = Object.keys(map || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    this.putUint16(keys.length);
    for (const k of keys) {
      this.putUint16(k);
      this.putUint32(map[k]);
    }
    return this;
  }
  pack() {
    return this.buf.slice(0, this.pos);
  }
}

async function hmacSha256Raw(keyBytes, msgBytes) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, msgBytes);
  return new Uint8Array(sig);
}

async function deflateZlibBytes(bytes) {
  const cs = new CompressionStream('deflate');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

function uint8ToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function toNumericAgoraUid(uid) {
  if (typeof uid === 'number' && Number.isFinite(uid) && uid > 0) {
    return Math.floor(uid) % 2147483647 || 1;
  }
  const str = String(uid || 'guest');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) % 2000000000;
  return positive > 0 ? positive : 10001;
}

async function buildAgoraRtcToken2(appId, appCertificate, channelName, uid, role = 'subscriber', expireSeconds = 14400) {
  const isHex32 = (v) => /^[0-9a-fA-F]{32}$/.test(String(v || '').trim());
  if (!isHex32(appId) || !isHex32(appCertificate)) {
    throw new Error('صيغة إعدادات البث المباشر غير صالحة (يجب أن تكون 32 حرفاً سداسي عشري).');
  }
  const enc = new TextEncoder();
  const issueTs = Math.floor(Date.now() / 1000);
  const randArr = crypto.getRandomValues(new Uint32Array(1));
  const salt = (randArr[0] % 99999998) + 1;

  const issueBuf = new AgoraByteBuf().putUint32(issueTs).pack();
  const saltBuf = new AgoraByteBuf().putUint32(salt).pack();
  let signing = await hmacSha256Raw(issueBuf, enc.encode(appCertificate));
  signing = await hmacSha256Raw(saltBuf, signing);

  const privileges = { 1: expireSeconds };
  if (role === 'publisher') {
    privileges[2] = expireSeconds;
    privileges[3] = expireSeconds;
    privileges[4] = expireSeconds;
  }

  const servicePack = new AgoraByteBuf()
    .putUint16(1)
    .putTreeMapUInt32(privileges)
    .putString(channelName)
    .putString(uid === 0 ? '' : String(uid))
    .pack();

  const headerInfo = new AgoraByteBuf()
    .putString(appId)
    .putUint32(issueTs)
    .putUint32(expireSeconds)
    .putUint32(salt)
    .putUint16(1)
    .pack();

  const signingInfo = new Uint8Array(headerInfo.length + servicePack.length);
  signingInfo.set(headerInfo, 0);
  signingInfo.set(servicePack, headerInfo.length);

  const signature = await hmacSha256Raw(signing, signingInfo);
  const sigWrapped = new AgoraByteBuf().putBytes(signature).pack();
  const content = new Uint8Array(sigWrapped.length + signingInfo.length);
  content.set(sigWrapped, 0);
  content.set(signingInfo, sigWrapped.length);

  const compressed = await deflateZlibBytes(content);
  return '007' + uint8ToBase64(compressed);
}

export const onRequest = async (context) => {
  const { request, env } = context;
  CF_ENV = env || {};
  const url = new URL(request.url);
  const path = url.pathname;

  const requestOrigin = request.headers.get('Origin') || '';
  const configuredOrigins = String(env?.ALLOWED_ORIGINS || env?.PLATFORM_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
  const allowedOrigin = configuredOrigins.includes(requestOrigin) ? requestOrigin : '';
  const corsHeaders = {
    ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin, 'Access-Control-Allow-Credentials': 'true' } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-session-token, x-device-fingerprint, x-session-id',
    Vary: 'Origin',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const sbUrl = String(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const sbAnonKey = String(
    env?.SUPABASE_ANON_KEY ||
      env?.VITE_SUPABASE_ANON_KEY ||
      env?.SUPABASE_PUBLISHABLE_KEY ||
      env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
      ''
  ).trim();
  const sbServiceKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SECRET_KEY || '').trim();

  // Health/config endpoints must remain available even when Supabase secrets are missing.
  // 1. Health Check
  if (path === '/api/health') {
    return new Response(JSON.stringify({ status: 'ok' }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 2. Public Config (Strictly NEVER return Service Role Key)
  if (path === '/api/supabase/public-config') {
    return new Response(JSON.stringify({
      configured: Boolean(sbUrl && sbAnonKey),
      url: sbUrl,
      anonKey: sbAnonKey,
    }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // Do not initialize Supabase clients until after health/config responses.
  if (!sbUrl || !sbAnonKey) {
    return new Response(JSON.stringify({
      success: false,
      configured: false,
      error: 'إعدادات الخادم غير مكتملة. تأكد من ضبط إعدادات الاتصال في إعدادات الخادم.',
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  let serverSupabase;
  let publicSupabase;
  try {
    const clientOpts = { auth: { autoRefreshToken: false, persistSession: false } };
    publicSupabase = createClient(sbUrl, sbAnonKey, clientOpts);
    serverSupabase = createClient(sbUrl, sbServiceKey || sbAnonKey, clientOpts);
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

  // Video Ticket & Gateway Security Engine
  const videoTicketB64 = (bytes) => {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };

  const videoTicketBytes = (b64) => {
    let pad = b64.length % 4;
    let s = b64.replace(/-/g, '+').replace(/_/g, '/');
    if (pad) {
      s += '='.repeat(4 - pad);
    }
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  };

  const videoTicketKey = async () => {
    if (globalThis.__mtafTicketHmacKey) return globalThis.__mtafTicketHmacKey;
    const secret = String(env?.VIDEO_TICKET_SECRET || sbServiceKey || sbUrl || 'al-motafalsifa-video-ticket-secret').trim();
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );
    globalThis.__mtafTicketHmacKey = key;
    return key;
  };

  const muxProxyAesKey = async () => {
    if (globalThis.__mtafMuxProxyAesKey) return globalThis.__mtafMuxProxyAesKey;
    const secret = String(env?.VIDEO_TICKET_SECRET || sbServiceKey || sbUrl || 'al-motafalsifa-video-ticket-secret').trim();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mux-proxy:${secret}`));
    const key = await crypto.subtle.importKey(
      'raw',
      digest,
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );
    globalThis.__mtafMuxProxyAesKey = key;
    return key;
  };

  const isAllowedMuxProxyUrl = (rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || ''));
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'stream.mux.com' ||
        host === 'mux.com' ||
        host.endsWith('.mux.com') ||
        host.endsWith('.edgemux.net') ||
        host.endsWith('.fastly.net')
      );
    } catch {
      return false;
    }
  };

  const encryptMuxProxyBase = async (baseUrl, exp) => {
    const key = await muxProxyAesKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify({ b: baseUrl, e: exp }));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    const cipherBytes = new Uint8Array(cipherBuf);
    const combined = new Uint8Array(iv.length + cipherBytes.length);
    combined.set(iv, 0);
    combined.set(cipherBytes, iv.length);
    return videoTicketB64(combined);
  };

  const decryptMuxProxyBase = async (token) => {
    try {
      const combined = videoTicketBytes(String(token || ''));
      if (combined.length < 16) return null;
      const iv = combined.slice(0, 12);
      const ciphertext = combined.slice(12);
      const key = await muxProxyAesKey();
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
      const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
      if (!parsed || typeof parsed.b !== 'string' || typeof parsed.e !== 'number') return null;
      if (parsed.e <= Date.now()) return null;
      if (!isAllowedMuxProxyUrl(parsed.b)) return null;
      return { base: parsed.b, exp: parsed.e };
    } catch {
      return null;
    }
  };

  const rewriteMuxHlsPlaylist = async (playlistText, finalManifestUrl, exp) => {
    const prefixCache = new Map();
    const getPrefixToken = async (dirUrl) => {
      let cached = prefixCache.get(dirUrl);
      if (!cached) {
        cached = await encryptMuxProxyBase(dirUrl, exp);
        prefixCache.set(dirUrl, cached);
      }
      return cached;
    };

    const toProxyUrl = async (rawRef) => {
      const trimmed = String(rawRef || '').trim();
      if (!trimmed || trimmed.startsWith('data:')) return rawRef;
      let absUrl;
      try {
        absUrl = new URL(trimmed, finalManifestUrl);
      } catch {
        return rawRef;
      }
      if (!isAllowedMuxProxyUrl(absUrl.toString())) return rawRef;
      const pathname = absUrl.pathname || '/';
      const lastSlash = pathname.lastIndexOf('/');
      const dirPath = lastSlash >= 0 ? pathname.slice(0, lastSlash + 1) : '/';
      const filePart = (lastSlash >= 0 ? pathname.slice(lastSlash + 1) : pathname) + absUrl.search;
      const baseOriginDir = `${absUrl.origin}${dirPath}`;
      const bToken = await getPrefixToken(baseOriginDir);
      if (!filePart) {
        return `/api/video/mux-proxy?b=${encodeURIComponent(bToken)}`;
      }
      return `/api/video/mux-proxy?b=${encodeURIComponent(bToken)}&f=${encodeURIComponent(filePart)}`;
    };

    const lines = String(playlistText || '').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        out.push(line);
        continue;
      }
      if (trimmed.startsWith('#')) {
        if (trimmed.includes('URI="')) {
          const matches = Array.from(line.matchAll(/URI="([^"]+)"/g));
          let updated = line;
          for (const m of matches) {
            const origUri = m[1];
            const proxied = await toProxyUrl(origUri);
            updated = updated.replace(`URI="${origUri}"`, `URI="${proxied}"`);
          }
          out.push(updated);
        } else {
          out.push(line);
        }
        continue;
      }
      out.push(await toProxyUrl(trimmed));
    }
    return out.join('\n');
  };

  const signVideoTicket = async (payload) => {
    const str = JSON.stringify(payload);
    const enc = new TextEncoder();
    const payloadBytes = enc.encode(str);
    const b64Payload = videoTicketB64(payloadBytes);
    const key = await videoTicketKey();
    const sig = await crypto.subtle.sign('HMAC', key, payloadBytes);
    const b64Sig = videoTicketB64(new Uint8Array(sig));
    return `${b64Payload}.${b64Sig}`;
  };

  const verifyVideoTicket = async (ticket) => {
    try {
      const parts = String(ticket || '').split('.');
      if (parts.length !== 2) return null;
      const [b64Payload, b64Sig] = parts;
      const payloadBytes = videoTicketBytes(b64Payload);
      const sigBytes = videoTicketBytes(b64Sig);
      const key = await videoTicketKey();
      const valid = await crypto.subtle.verify('HMAC', key, sigBytes, payloadBytes);
      if (!valid) return null;
      const jsonStr = new TextDecoder().decode(payloadBytes);
      const payload = JSON.parse(jsonStr);
      if (!payload || typeof payload !== 'object') return null;
      if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
      return payload;
    } catch {
      return null;
    }
  };

  const callerCanWatchCourse = async (uid, courseId, staffCheck) => {
    if (staffCheck?.isStaff) return true;
    const cleanCourseId = String(courseId || '').trim();
    if (!cleanCourseId) return false;

    try {
      const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', cleanCourseId).maybeSingle();
      if (courseRes.data) {
        const cData = courseRes.data.catalog_data || courseRes.data;
        if (Number(cData.price || 0) === 0) return true;
      }
    } catch {}

    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return false;

    try {
      const subRes = await serverSupabase
        .from('course_subscriptions')
        .select('status')
        .eq('course_id', cleanCourseId)
        .or(`student_id.eq."${cleanUid}",auth_uid.eq."${cleanUid}"`)
        .eq('status', 'active')
        .limit(1);
      if (!subRes.error && Array.isArray(subRes.data) && subRes.data.length > 0) {
        return true;
      }
    } catch {}

    try {
      const row = await findPlatformUserRow(serverSupabase, { id: cleanUid, authUid: cleanUid });
      if (row) {
        const norm = normalizePlatformUserRow(row);
        const enrolled = await getStudentActiveSubscribedCourseIds(serverSupabase, {
          studentId: row.id || cleanUid,
          authUid: cleanUid,
          rowEnrolled: Array.isArray(norm?.enrolledCourseIds) ? norm.enrolledCourseIds : [],
        });
        if (enrolled.includes(cleanCourseId)) {
          return true;
        }
      }
    } catch {}

    return false;
  };

  const videoTargetCache = globalThis.__mtafVideoTargetCache || (globalThis.__mtafVideoTargetCache = new Map());
  const muxSigningKeyCache = globalThis.__mtafMuxSigningKeyCache || (globalThis.__mtafMuxSigningKeyCache = { value: null, expiresAt: 0 });
  const muxPolicyCache = globalThis.__mtafMuxPolicyCache || (globalThis.__mtafMuxPolicyCache = new Map());

  const resolveVideoMediaTarget = async (courseId, videoId) => {
    const cleanCourseId = String(courseId || '').trim();
    const cleanVideoId = String(videoId || '').trim();
    if (!cleanCourseId || !cleanVideoId) return { muxPlaybackId: null, directUrl: '', sourceType: '' };

    const cacheKey = `${cleanCourseId}::${cleanVideoId}`;
    const cached = videoTargetCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    let fallbackAssetId = '';
    let fallbackDirectUrl = '';
    let fallbackSourceType = '';
    const inspectVideoObj = (obj) => {
      if (!obj || typeof obj !== 'object') return '';
      if (!fallbackSourceType && obj.sourceType) {
        fallbackSourceType = String(obj.sourceType).trim();
      }
      if (obj.muxPlaybackId) return String(obj.muxPlaybackId).trim();
      const fromUrl = extractMuxPlaybackIdFromString(obj.originalUrl || obj.url || '');
      if (fromUrl) return fromUrl;
      if (!fallbackAssetId && obj.muxAssetId) {
        fallbackAssetId = String(obj.muxAssetId).trim();
      }
      const candidateDirect = String(obj.vcdnHlsUrl || obj.originalUrl || obj.url || '').trim();
      if (!fallbackDirectUrl && /^https?:\/\//i.test(candidateDirect)) {
        fallbackDirectUrl = candidateDirect;
      }
      return '';
    };

    const rememberTarget = (val) => {
      if (val.muxPlaybackId || val.directUrl) {
        videoTargetCache.set(cacheKey, { value: val, expiresAt: Date.now() + 60000 });
        if (videoTargetCache.size > 500) {
          const oldestKey = videoTargetCache.keys().next().value;
          if (oldestKey) videoTargetCache.delete(oldestKey);
        }
      }
      return val;
    };

    try {
      const { data, error } = await serverSupabase
        .from('protected_course_media')
        .select('media_payload')
        .eq('course_id', cleanCourseId)
        .maybeSingle();
      if (!error && data?.media_payload?.videos) {
        const vMeta = data.media_payload.videos[cleanVideoId];
        const resolved = inspectVideoObj(vMeta);
        if (resolved) return rememberTarget({ muxPlaybackId: resolved, directUrl: '', sourceType: 'mux' });
        if (fallbackDirectUrl) {
          return rememberTarget({ muxPlaybackId: null, directUrl: fallbackDirectUrl, sourceType: fallbackSourceType || 'url' });
        }
      }
    } catch {}

    try {
      const { data } = await serverSupabase.from('courses').select('catalog_data').eq('id', cleanCourseId).maybeSingle();
      if (data?.catalog_data?.lessons) {
        for (const l of data.catalog_data.lessons) {
          if (Array.isArray(l.videos)) {
            for (const v of l.videos) {
              if (String(v?.id || '') === cleanVideoId) {
                const resolved = inspectVideoObj(v);
                if (resolved) return rememberTarget({ muxPlaybackId: resolved, directUrl: '', sourceType: 'mux' });
                if (fallbackDirectUrl) {
                  return rememberTarget({ muxPlaybackId: null, directUrl: fallbackDirectUrl, sourceType: fallbackSourceType || 'url' });
                }
              }
            }
          }
        }
      }
    } catch {}

    if (fallbackAssetId) {
      try {
        const { res: assetRes } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(fallbackAssetId), {
          headers: { Accept: 'application/json' },
        });
        if (assetRes.ok) {
          const assetPayload = await assetRes.json().catch(() => ({}));
          const pbList = assetPayload?.data?.playback_ids || [];
          const found = pbList.find((p) => p.policy === 'public')?.id || pbList.find((p) => p.policy === 'signed')?.id || pbList[0]?.id || '';
          if (found) return rememberTarget({ muxPlaybackId: String(found).trim(), directUrl: '', sourceType: 'mux' });
        }
      } catch {}
    }

    return rememberTarget({ muxPlaybackId: null, directUrl: fallbackDirectUrl, sourceType: fallbackSourceType });
  };

  // Shared non-secret state helper for active account index (1 | 2). All keys stay in Cloudflare Pages Env Vars.
  const loadMediaActiveAccounts = async () => {
    try {
      const { data } = await serverSupabase.from('platform_store').select('data').eq('key', 'media_active_accounts').maybeSingle();
      const d = data?.data || {};
      return {
        muxActiveAccount: d.muxActiveAccount === 2 ? 2 : 1,
        agoraActiveAccount: d.agoraActiveAccount === 2 ? 2 : 1,
      };
    } catch {
      return { muxActiveAccount: 1, agoraActiveAccount: 1 };
    }
  };
  const saveMediaActiveAccount = async (service, target) => {
    const current = await loadMediaActiveAccounts();
    const next = {
      ...current,
      ...(service === 'mux' ? { muxActiveAccount: target === 2 ? 2 : 1 } : { agoraActiveAccount: target === 2 ? 2 : 1 }),
    };
    await serverSupabase.from('platform_store').upsert({
      key: 'media_active_accounts',
      data: next,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key' }).catch(() => {});
    return next;
  };

  // Mux API for Cloudflare Pages: all credentials stay in Cloudflare Pages secrets (context.env).
  const muxJson = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
  const resolveMuxCreds = (idx) => {
    if (idx === 1) {
      return {
        tokenId: String(env.MUX_TOKEN_ID_1 || env.MUX_TOKEN_ID || '').trim(),
        tokenSecret: String(env.MUX_TOKEN_SECRET_1 || env.MUX_TOKEN_SECRET || '').trim(),
        label: 'حساب الفيديو الأساسي',
      };
    }
    return {
      tokenId: String(env.MUX_TOKEN_ID_2 || '').trim(),
      tokenSecret: String(env.MUX_TOKEN_SECRET_2 || '').trim(),
      label: 'حساب الفيديو الاحتياطي',
    };
  };
  const getMuxStatusSnapshot = async () => {
    const acc1 = resolveMuxCreds(1);
    const acc2 = resolveMuxCreds(2);
    const activeState = await loadMediaActiveAccounts();
    const acc1Ready = Boolean(acc1.tokenId && acc1.tokenSecret);
    const acc2Ready = Boolean(acc2.tokenId && acc2.tokenSecret);
    let activeAccount = activeState.muxActiveAccount;
    if (activeAccount === 1 && !acc1Ready && acc2Ready) activeAccount = 2;
    if (activeAccount === 2 && !acc2Ready && acc1Ready) activeAccount = 1;
    let signingKeyConfigured = Boolean(String(env.MUX_SIGNING_KEY_ID || '').trim() && String(env.MUX_SIGNING_PRIVATE_KEY || '').trim());
    if (!signingKeyConfigured) {
      try {
        const { data } = await serverSupabase.from('platform_store').select('data').eq('key', 'mux_signing_key').maybeSingle();
        if (data?.data?.keyId && data?.data?.encryptedPrivateKey) signingKeyConfigured = true;
      } catch {}
    }
    return {
      activeAccount,
      account1Configured: acc1Ready,
      account2Configured: acc2Ready,
      account1TokenPreview: acc1.tokenId ? `${acc1.tokenId.slice(0, 6)}••••` : '',
      account2TokenPreview: acc2.tokenId ? `${acc2.tokenId.slice(0, 6)}••••` : '',
      account1Label: acc1.label,
      account2Label: acc2.label,
      dualAccountReady: Boolean(acc1Ready && acc2Ready),
      signingKeyConfigured,
    };
  };
  const muxAuthFor = (idx) => {
    const chosen = resolveMuxCreds(idx);
    if (!chosen.tokenId || !chosen.tokenSecret) return '';
    return 'Basic ' + btoa(chosen.tokenId + ':' + chosen.tokenSecret);
  };
  const muxAuthPrimary = async () => {
    const { muxActiveAccount } = await loadMediaActiveAccounts();
    const primary = muxAuthFor(muxActiveAccount);
    if (primary) return { auth: primary, idx: muxActiveAccount };
    const fallbackIdx = muxActiveAccount === 1 ? 2 : 1;
    const secondary = muxAuthFor(fallbackIdx);
    if (secondary) return { auth: secondary, idx: fallbackIdx };
    throw new Error('إعدادات خدمة الفيديو غير مكتملة: أضف مفاتيح خدمة الفيديو في متغيرات البيئة على الخادم.');
  };
  const muxFetchWithTimeout = async (urlStr, fetchOptions = {}, timeoutMs = 4000) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const externalSignal = fetchOptions.signal;
    const onExternalAbort = () => controller?.abort();
    if (externalSignal && controller) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetch(urlStr, {
        ...fetchOptions,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal && controller) externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };
  const muxFetch = async (urlStr, options = {}) => {
    const { timeoutMs = 6000, ...fetchOpts } = options;
    const { auth, idx } = await muxAuthPrimary();
    const res = await muxFetchWithTimeout(urlStr, {
      ...fetchOpts,
      headers: { ...(fetchOpts.headers || {}), Authorization: auth },
    }, timeoutMs);
    const otherIdx = idx === 1 ? 2 : 1;
    const otherAuth = muxAuthFor(otherIdx);
    if (!res.ok && otherAuth && [400, 401, 402, 403, 404, 429].includes(res.status)) {
      const retryRes = await muxFetchWithTimeout(urlStr, {
        ...fetchOpts,
        headers: { ...(fetchOpts.headers || {}), Authorization: otherAuth },
      }, timeoutMs);
      return { res: retryRes, accountUsed: otherIdx };
    }
    return { res, accountUsed: idx };
  };

  // Keep the Mux signing private key encrypted in server-only platform_store if generated via one-click API.
  const muxEncryptionSecret = () => {
    const acc1 = resolveMuxCreds(1);
    const acc2 = resolveMuxCreds(2);
    const secret = acc1.tokenSecret || acc2.tokenSecret || String(env.MUX_TOKEN_SECRET || '');
    if (!secret) throw new Error('إعدادات خدمة الفيديو غير مكتملة على الخادم.');
    return secret;
  };
  const muxKeyCryptoKey = async () => {
    const secret = muxEncryptionSecret();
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
    if (!stored?.iv || !stored?.ciphertext || stored?.version !== 1) throw new Error('مفتاح توقيع الفيديو المحفوظ غير صالح.');
    const fromB64 = (value) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const key = await muxKeyCryptoKey();
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(stored.iv) }, key, fromB64(stored.ciphertext));
    return new TextDecoder().decode(plain);
  };
  const loadMuxSigningKey = async () => {
    const envKid = String(env.MUX_SIGNING_KEY_ID || '').trim();
    const envPriv = String(env.MUX_SIGNING_PRIVATE_KEY || '').trim();
    if (envKid && envPriv) {
      return { keyId: envKid, privateKey: envPriv };
    }
    if (muxSigningKeyCache.expiresAt > Date.now()) {
      return muxSigningKeyCache.value;
    }
    const { data, error } = await serverSupabase.from('platform_store').select('data').eq('key', 'mux_signing_key').maybeSingle();
    if (error || !data?.data?.keyId || !data?.data?.encryptedPrivateKey) {
      muxSigningKeyCache.value = null;
      muxSigningKeyCache.expiresAt = Date.now() + 60000;
      return null;
    }
    const privateKey = await decryptMuxPrivateKey(data.data.encryptedPrivateKey);
    const result = { keyId: data.data.keyId, privateKey };
    muxSigningKeyCache.value = result;
    muxSigningKeyCache.expiresAt = Date.now() + 300000;
    return result;
  };
  const signMuxPlaybackJwt = async (playbackId, keyId, privateKeyPem, ttlSeconds = 480) => {
    const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const enc = new TextEncoder();
    const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: keyId })));
    const now = Math.floor(Date.now() / 1000);
    const payload = b64url(enc.encode(JSON.stringify({ sub: playbackId, aud: 'v', iat: now, exp: now + ttlSeconds, nbf: now - 60 })));
    const unsigned = header + '.' + payload;
    let pemText = String(privateKeyPem || '').trim();
    if (!pemText.includes('-----BEGIN')) {
      try { pemText = atob(pemText); } catch {}
    }
    const cleanPem = pemText.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
    const binary = Uint8Array.from(atob(cleanPem), (c) => c.charCodeAt(0));
    const privateKey = await crypto.subtle.importKey('pkcs8', binary.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, enc.encode(unsigned));
    return { token: unsigned + '.' + b64url(signature), expiresIn: ttlSeconds, expiresAt: now + ttlSeconds };
  };
  const getMuxUser = async () => {
    const { user, error } = await verifyAuthUser(request, publicSupabase);
    if (error || !user) return { user: null, error };
    return { user, error: null };
  };
  const extractMuxPlaybackIdFromString = (val) => {
    const match = String(val || '').match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
    return match && match[1] ? match[1] : '';
  };
  const resolveAssetIdFromPlaybackId = async (playbackId) => {
    const cleanId = String(playbackId || '').trim();
    if (!cleanId) return null;
    try {
      const { res } = await muxFetch('https://api.mux.com/video/v1/playback-ids/' + encodeURIComponent(cleanId), {
        headers: { Accept: 'application/json' },
        timeoutMs: 10000,
      });
      if (!res.ok) return null;
      const payload = await res.json().catch(() => ({}));
      if (payload?.data?.object?.type === 'asset' && payload?.data?.object?.id) {
        return String(payload.data.object.id);
      }
      return null;
    } catch {
      return null;
    }
  };
  const ensurePublicPlaybackForPlaybackId = async (playbackId) => {
    const cleanId = String(playbackId || '').trim();
    const fallback = {
      playbackId: cleanId,
      playbackUrl: cleanId ? `https://stream.mux.com/${cleanId}.m3u8` : '',
      assetId: null,
    };
    const acc1 = resolveMuxCreds(1);
    const acc2 = resolveMuxCreds(2);
    if (!cleanId || (!(acc1.tokenId && acc1.tokenSecret) && !(acc2.tokenId && acc2.tokenSecret))) return fallback;
    try {
      const { res: pbRes } = await muxFetch('https://api.mux.com/video/v1/playback-ids/' + encodeURIComponent(cleanId), {
        headers: { Accept: 'application/json' },
      });
      if (!pbRes.ok) return fallback;
      const pbData = await pbRes.json().catch(() => ({}));
      const policy = pbData?.data?.policy;
      const assetId = pbData?.data?.object?.type === 'asset' ? pbData?.data?.object?.id : null;
      if (policy === 'public') {
        return { playbackId: cleanId, playbackUrl: `https://stream.mux.com/${cleanId}.m3u8`, assetId };
      }
      if (!assetId) return fallback;
      const { res: assetRes } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(assetId), {
        headers: { Accept: 'application/json' },
      });
      const assetData = await assetRes.json().catch(() => ({}));
      const existingPublic = assetData?.data?.playback_ids?.find((p) => p.policy === 'public')?.id;
      if (existingPublic) {
        return { playbackId: existingPublic, playbackUrl: `https://stream.mux.com/${existingPublic}.m3u8`, assetId };
      }
      const { res: addRes } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(assetId) + '/playback-ids', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ policy: 'public' }),
      });
      const addData = await addRes.json().catch(() => ({}));
      const createdId = addRes.ok ? addData?.data?.id : null;
      if (createdId) {
        return { playbackId: createdId, playbackUrl: `https://stream.mux.com/${createdId}.m3u8`, assetId };
      }
      return fallback;
    } catch {
      return fallback;
    }
  };
  const lookupStoredMuxIdsForVideo = async (courseId, videoId) => {
    const cleanCourseId = String(courseId || '').trim();
    const cleanVideoId = String(videoId || '').trim();
    if (!cleanCourseId || !cleanVideoId) return { assetId: '', playbackId: '', isMux: false };
    let assetId = '';
    let playbackId = '';
    let isMux = false;
    const inspect = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      if (!assetId && obj.muxAssetId) assetId = String(obj.muxAssetId).trim();
      if (!playbackId && obj.muxPlaybackId) playbackId = String(obj.muxPlaybackId).trim();
      const fromUrl = extractMuxPlaybackIdFromString(obj.originalUrl || obj.url || '');
      if (!playbackId && fromUrl) playbackId = fromUrl;
      if (obj.sourceType === 'mux' || assetId || playbackId) isMux = true;
    };
    try {
      const { data } = await serverSupabase
        .from('protected_course_media')
        .select('media_payload')
        .eq('course_id', cleanCourseId)
        .maybeSingle();
      inspect(data?.media_payload?.videos?.[cleanVideoId]);
    } catch {}
    if (!assetId || !playbackId) {
      try {
        const { data } = await serverSupabase
          .from('courses')
          .select('catalog_data')
          .eq('id', cleanCourseId)
          .maybeSingle();
        for (const l of data?.catalog_data?.lessons || []) {
          for (const v of l?.videos || []) {
            if (String(v?.id || '') === cleanVideoId) {
              inspect(v);
              break;
            }
          }
        }
      } catch {}
    }
    return { assetId, playbackId, isMux };
  };
  const removeVideoFromProtectedMedia = async (courseId, videoId) => {
    const cleanCourseId = String(courseId || '').trim();
    const cleanVideoId = String(videoId || '').trim();
    if (!cleanCourseId || !cleanVideoId) return;
    try {
      videoTargetCache.delete(`${cleanCourseId}::${cleanVideoId}`);
      const { data } = await serverSupabase
        .from('protected_course_media')
        .select('media_payload')
        .eq('course_id', cleanCourseId)
        .maybeSingle();
      const payload = data?.media_payload;
      if (payload?.videos && payload.videos[cleanVideoId]) {
        const nextVideos = { ...payload.videos };
        delete nextVideos[cleanVideoId];
        await serverSupabase.from('protected_course_media').upsert({
          course_id: cleanCourseId,
          media_payload: { ...payload, videos: nextVideos },
          updated_at: new Date().toISOString(),
        }, { onConflict: 'course_id' });
      }
    } catch {}
  };
  const deleteMuxAssetByTarget = async ({ assetId, playbackId }) => {
    let targetAssetId = String(assetId || '').trim();
    const cleanPlaybackId = String(playbackId || '').trim();
    const triedAssetIds = new Set();
    const tryDeleteAsset = async (idToDelete) => {
      const clean = String(idToDelete || '').trim();
      if (!clean || triedAssetIds.has(clean)) return null;
      triedAssetIds.add(clean);
      const { res: delRes } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(clean), {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
        timeoutMs: 10000,
      });
      return { clean, delRes };
    };

    if (targetAssetId) {
      const first = await tryDeleteAsset(targetAssetId);
      if (first?.delRes?.ok) {
        return { success: true, assetId: first.clean, alreadyDeleted: false };
      }
      if (first && first.delRes.status !== 404) {
        const errJson = await first.delRes.json().catch(() => ({}));
        return {
          success: false,
          status: first.delRes.status >= 400 ? first.delRes.status : 502,
          error: errJson?.error?.messages?.[0] || errJson?.error?.message || `فشل حذف الفيديو من سيرفر الفيديو (HTTP ${first.delRes.status}).`,
        };
      }
    }

    if (cleanPlaybackId) {
      const resolvedId = await resolveAssetIdFromPlaybackId(cleanPlaybackId);
      if (resolvedId && !triedAssetIds.has(resolvedId)) {
        const second = await tryDeleteAsset(resolvedId);
        if (second?.delRes?.ok) {
          return { success: true, assetId: second.clean, alreadyDeleted: false };
        }
        if (second && second.delRes.status !== 404) {
          const errJson = await second.delRes.json().catch(() => ({}));
          return {
            success: false,
            status: second.delRes.status >= 400 ? second.delRes.status : 502,
            error: errJson?.error?.messages?.[0] || errJson?.error?.message || `فشل حذف الفيديو من سيرفر الفيديو (HTTP ${second.delRes.status}).`,
          };
        }
        targetAssetId = resolvedId;
      }
    }

    if (targetAssetId) {
      return { success: true, assetId: targetAssetId, alreadyDeleted: true };
    }
    return { success: true, assetId: null, alreadyDeleted: true };
  };

  // Dual-Account Mux Status, Switch, and Env-Only Credentials Guard
  if (path === '/api/mux/dual-account/status' && request.method === 'GET') {
    const status = await getMuxStatusSnapshot();
    return muxJson({ success: true, ...status });
  }
  if (path === '/api/mux/dual-account/switch' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, extractPhoneFromAuthUser(auth.user));
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) {
      return muxJson({ success: false, error: 'غير مصرح بتبديل حساب الفيديو.' }, 403);
    }
    const body = await request.json().catch(() => ({}));
    const target = body?.target === 2 ? 2 : 1;
    await saveMediaActiveAccount('mux', target);
    const status = await getMuxStatusSnapshot();
    return muxJson({ success: true, message: `تم تفعيل حساب الفيديو رقم ${target} بنجاح!`, ...status });
  }
  if (path === '/api/mux/dual-account/credentials' && request.method === 'POST') {
    return muxJson({
      success: false,
      error: 'المفاتيح تُدار حصرياً عبر إعدادات الخادم (Variables & Secrets) ولا تُحفظ في ملفات المنصة.',
    }, 400);
  }

  // Teacher & Admin one-click setup: create the Mux signing key or detect Pages.dev env var signing key
  if (path === '/api/mux/signing-key/create' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, extractPhoneFromAuthUser(auth.user));
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) {
      return muxJson({ success: false, error: 'إعداد مفتاح توقيع الفيديو متاح للمعلمة وإدارة المنصة فقط.' }, 403);
    }
    try {
      if (env.MUX_SIGNING_KEY_ID && env.MUX_SIGNING_PRIVATE_KEY) {
        return muxJson({
          success: true,
          alreadyConfigured: true,
          signingKeyId: env.MUX_SIGNING_KEY_ID,
          message: 'مفتاح توقيع الفيديو مُفعّل بالفعل عبر متغيرات البيئة على الخادم 🔒',
        });
      }
      const existing = await serverSupabase.from('platform_store').select('data').eq('key', 'mux_signing_key').maybeSingle();
      if (!existing.error && existing.data?.data?.keyId && existing.data?.data?.encryptedPrivateKey) {
        return muxJson({ success: true, alreadyConfigured: true, signingKeyId: existing.data.data.keyId, message: 'مفتاح الفيديو محفوظ ومؤمّن بالفعل.' });
      }
      const acc1 = resolveMuxCreds(1);
      const tokenId = env.MUX_SYSTEM_TOKEN_ID || acc1.tokenId;
      const tokenSecret = env.MUX_SYSTEM_TOKEN_SECRET || acc1.tokenSecret;
      if (!tokenId || !tokenSecret) return muxJson({ success: false, error: 'بيانات وصول الفيديو غير موجودة في متغيرات البيئة على الخادم.' }, 503);
      const response = await fetch('https://api.mux.com/system/v1/signing-keys', {
        method: 'POST',
        headers: { Authorization: 'Basic ' + btoa(tokenId + ':' + tokenSecret), Accept: 'application/json' },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.data?.id || !result?.data?.private_key) {
        const message = response.status === 403
          ? 'مفتاح الفيديو الحالي لا يملك صلاحية System Write؛ أنشئ Signing Key من لوحة خدمة الفيديو ثم أضف مفتاح التوقيع في إعدادات الخادم.'
          : 'فشل إنشاء مفتاح توقيع الفيديو من خدمة الفيديو.';
        return muxJson({ success: false, error: message }, response.status === 403 ? 403 : 502);
      }
      const encryptedPrivateKey = await encryptMuxPrivateKey(result.data.private_key);
      const saved = await serverSupabase.from('platform_store').upsert({
        key: 'mux_signing_key',
        data: { keyId: result.data.id, encryptedPrivateKey, updatedAt: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });
      if (saved.error) throw new Error('تم إنشاء المفتاح على سيرفر الفيديو لكن تعذر حفظه مشفراً في قاعدة البيانات.');
      return muxJson({ success: true, signingKeyId: result.data.id, message: 'تم إنشاء مفتاح الفيديو وتفعيله بنجاح! 🔒' });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر إعداد مفتاح توقيع الفيديو.' }, 500);
    }
  }

  const muxPath = path;
  if (muxPath === '/api/mux/upload/init' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح برفع فيديوهات الكورسات.' }, 403);
    try {
      const body = await request.json();
      const courseId = String(body.courseId || '').trim();
      if (!courseId) return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
      const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId, auth.user.email, phone);
      if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);

      // This deployment uses public Mux playback so uploads work without
      // requiring signing-key configuration on the free Mux plan.
      const playbackPolicy = ['public'];
      const payloadBody = JSON.stringify({
        cors_origin: new URL(request.url).origin,
        new_asset_settings: {
          playback_policies: playbackPolicy,
          passthrough: JSON.stringify({ courseId, title: String(body.title || 'فيديو تعليمي').slice(0, 160) }),
        },
      });

      const activeState = await loadMediaActiveAccounts();
      const primaryIdx = activeState.muxActiveAccount;
      const fallbackIdx = primaryIdx === 1 ? 2 : 1;
      const primaryAuth = muxAuthFor(primaryIdx);
      const fallbackAuth = muxAuthFor(fallbackIdx);
      if (!primaryAuth && !fallbackAuth) {
        return muxJson({ success: false, error: 'إعدادات خدمة الفيديو غير مضافة في متغيرات البيئة على الخادم.' }, 503);
      }

      const tryInit = async (authHeader) => fetch('https://api.mux.com/video/v1/uploads', {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: payloadBody,
      });

      let usedIdx = primaryAuth ? primaryIdx : fallbackIdx;
      let muxResponse = await tryInit(primaryAuth || fallbackAuth);
      if (!muxResponse.ok && primaryAuth && fallbackAuth && [400, 402, 403, 429].includes(muxResponse.status)) {
        const retryRes = await tryInit(fallbackAuth);
        if (retryRes.ok) {
          muxResponse = retryRes;
          usedIdx = fallbackIdx;
          await saveMediaActiveAccount('mux', fallbackIdx);
        } else {
          muxResponse = retryRes;
        }
      }

      const muxData = await muxResponse.json().catch(() => ({}));
      if (!muxResponse.ok || !muxData?.data?.url) {
        return muxJson({ success: false, error: muxData?.error?.messages?.[0] || 'فشل إنشاء رابط الرفع على سيرفر الفيديو.' }, 502);
      }
      return muxJson({
        success: true,
        uploadId: muxData.data.id,
        uploadUrl: muxData.data.url,
        assetId: muxData.data.asset_id || null,
        accountUsed: usedIdx,
      });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر بدء رفع الفيديو.' }, 500);
    }
  }
  const muxUploadStatusMatch = muxPath.match(/^\/api\/mux\/upload\/([^/]+)\/status$/);
  if (muxUploadStatusMatch && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
    const courseId = url.searchParams.get('courseId') || '';
    if (!courseId) return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
    const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId, auth.user.email, phone);
    if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
    try {
      const { res: response } = await muxFetch('https://api.mux.com/video/v1/uploads/' + encodeURIComponent(muxUploadStatusMatch[1]));
      const payload = await response.json();
      if (!response.ok) return muxJson({ success: false, error: 'تعذر قراءة حالة الرفع.' }, 502);
      const uploadCourseId = muxPassthroughCourseId(payload?.data?.new_asset_settings?.passthrough);
      if (uploadCourseId && uploadCourseId !== courseId) return muxJson({ success: false, error: 'جلسة الرفع لا تخص هذا الكورس.' }, 403);
      const assetId = payload?.data?.asset_id;
      if (!assetId) return muxJson({ success: true, status: payload?.data?.status || 'waiting' });
      const { res: assetResponse } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(assetId));
      const assetPayload = await assetResponse.json();
      const asset = assetPayload?.data;
      let playbackId = asset?.playback_ids?.find(p => p.policy === 'public')?.id || null;
      if (asset?.status === 'ready' && !playbackId) {
        const { res: addPlayback } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(assetId) + '/playback-ids', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ policy: 'public' }),
        });
        const addPayload = await addPlayback.json().catch(() => ({}));
        if (addPlayback.ok) playbackId = addPayload?.data?.id || null;
        if (!playbackId) playbackId = asset?.playback_ids?.[0]?.id || null;
      }
      return muxJson({
        success: true,
        status: asset?.status || payload?.data?.status,
        assetId,
        playbackId,
        playbackUrl: playbackId ? 'https://stream.mux.com/' + playbackId + '.m3u8' : null,
        duration: asset?.duration || null,
        playbackPolicy: 'public',
      });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر قراءة حالة الفيديو.' }, 500);
    }
  }
  const muxAssetMatch = muxPath.match(/^\/api\/mux\/asset\/([^/]+)$/);
  if (muxAssetMatch && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
    const courseId = url.searchParams.get('courseId') || '';
    if (courseId) {
      const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId, auth.user.email, phone);
      if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
    } else if (staff.role !== 'admin') {
      return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
    }
    try {
      const { res: response } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(muxAssetMatch[1]));
      const payload = await response.json();
      if (!response.ok || !payload?.data) return muxJson({ success: false, error: 'الفيديو غير موجود.' }, 404);
      const asset = payload.data;
      if (courseId && muxPassthroughCourseId(asset.passthrough) && muxPassthroughCourseId(asset.passthrough) !== courseId) {
        return muxJson({ success: false, error: 'الفيديو لا يخص هذا الكورس.' }, 403);
      }
      const playbackId =
        asset.playback_ids?.find(p => p.policy === 'signed')?.id ||
        asset.playback_ids?.find(p => p.policy === 'public')?.id ||
        asset.playback_ids?.[0]?.id ||
        null;
      return muxJson({ success: true, id: asset.id, status: asset.status, playbackId, playbackUrl: playbackId ? 'https://stream.mux.com/' + playbackId + '.m3u8' : null, duration: asset.duration || null });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر جلب بيانات الفيديو.' }, 500);
    }
  }
  if (muxAssetMatch && request.method === 'DELETE') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح بحذف الفيديوهات.' }, 403);
    const courseId = url.searchParams.get('courseId') || '';
    if (courseId) {
      const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId, auth.user.email, phone);
      if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
    } else if (staff.role !== 'admin') {
      return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
    }
    try {
      const result = await deleteMuxAssetByTarget({ assetId: muxAssetMatch[1], playbackId: url.searchParams.get('playbackId') || '' });
      if (!result.success) return muxJson({ success: false, error: result.error }, result.status || 502);
      return muxJson(result);
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر حذف الفيديو من سيرفر الفيديو.' }, 500);
    }
  }
  if (muxPath === '/api/mux/delete' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) return muxJson({ success: false, error: 'غير مصرح بحذف الفيديوهات.' }, 403);
    try {
      const body = await request.json().catch(() => ({}));
      const courseId = String(body.courseId || '').trim();
      const videoId = String(body.videoId || '').trim();
      if (courseId) {
        const managedCourse = await getMuxManagedCourse(serverSupabase, auth.user.id, staff.role, courseId, auth.user.email, phone);
        if (!managedCourse.ok) return muxJson({ success: false, error: managedCourse.error }, managedCourse.status);
      } else if (staff.role !== 'admin') {
        return muxJson({ success: false, error: 'معرف الكورس مطلوب.' }, 400);
      }
      let playbackId = String(body.playbackId || extractMuxPlaybackIdFromString(body.url) || '').trim();
      let assetId = String(body.assetId || '').trim();
      if (courseId && videoId && (!assetId || !playbackId)) {
        const stored = await lookupStoredMuxIdsForVideo(courseId, videoId);
        if (!assetId && stored.assetId) assetId = stored.assetId;
        if (!playbackId && stored.playbackId) playbackId = stored.playbackId;
        if (!assetId && !playbackId && !stored.isMux) {
          return muxJson({ success: true, skipped: true, alreadyDeleted: true });
        }
      }
      if (!assetId && !playbackId) {
        return muxJson({ success: true, skipped: true, alreadyDeleted: true });
      }
      const result = await deleteMuxAssetByTarget({ assetId, playbackId });
      if (!result.success) return muxJson({ success: false, error: result.error }, result.status || 502);
      if (courseId && videoId) {
        await removeVideoFromProtectedMedia(courseId, videoId);
      }
      return muxJson(result);
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر حذف الفيديو من سيرفر الفيديو.' }, 500);
    }
  }
  if (muxPath === '/api/mux/playback-token' && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const requestedPlaybackId = String(url.searchParams.get('playbackId') || '').trim();
    let playbackId = requestedPlaybackId;
    const courseId = url.searchParams.get('courseId') || '';
    if (!playbackId || !courseId) return muxJson({ success: false, error: 'بيانات تشغيل الفيديو غير مكتملة.' }, 400);
    const phone = extractPhoneFromAuthUser(auth.user);
    // Fetch course catalog, protected media, staff status, and Mux signing key in parallel
    const [courseRes, mediaRes, staff, signingKey] = await Promise.all([
      serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle(),
      serverSupabase.from('protected_course_media').select('media_payload').eq('course_id', courseId).maybeSingle(),
      isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone),
      loadMuxSigningKey().catch(() => null),
    ]);
    if (courseRes.error || !courseRes.data) return muxJson({ success: false, error: 'الكورس غير موجود.' }, 404);
    const courseData = courseRes.data.catalog_data || {};
    const mediaVideos = mediaRes.data?.media_payload?.videos || {};
    const allMediaObjects = [];
    for (const lesson of (courseData.lessons || [])) {
      for (const video of (lesson.videos || [])) {
        if (video) allMediaObjects.push(video);
        const mv = video?.id ? mediaVideos[video.id] : null;
        if (mv) allMediaObjects.push(mv);
      }
    }
    for (const mv of Object.values(mediaVideos)) {
      if (mv) allMediaObjects.push(mv);
    }
    const matchesAsPlaybackId = (obj, candidate) => {
      if (!obj || !candidate) return false;
      const urlStr = typeof obj.url === 'string' ? obj.url : '';
      return (
        obj.muxPlaybackId === candidate ||
        urlStr.includes(`stream.mux.com/${candidate}`)
      );
    };
    const matchesTargetMux = (obj) => {
      if (!obj) return false;
      const urlStr = typeof obj.url === 'string' ? obj.url : '';
      return (
        obj.muxPlaybackId === playbackId ||
        obj.muxPlaybackId === requestedPlaybackId ||
        obj.muxAssetId === playbackId ||
        obj.muxAssetId === requestedPlaybackId ||
        urlStr.includes(playbackId) ||
        (requestedPlaybackId && urlStr.includes(requestedPlaybackId))
      );
    };
    // Only call Mux /assets/:id when the requested ID does not already match a stored playbackId (saves a wasted Mux API call on every standard 43-char playback ID)
    const alreadyKnownPlaybackId = allMediaObjects.some((obj) => matchesAsPlaybackId(obj, requestedPlaybackId));
    if (!alreadyKnownPlaybackId && playbackId.length >= 30) {
      try {
        const { res: assetResponse } = await muxFetch('https://api.mux.com/video/v1/assets/' + encodeURIComponent(playbackId));
        const assetPayload = await assetResponse.json().catch(() => ({}));
        const assetPlaybackIds = assetPayload?.data?.playback_ids || [];
        const resolvedId =
          assetPlaybackIds.find(p => p.policy === 'signed')?.id ||
          assetPlaybackIds.find(p => p.policy === 'public')?.id ||
          assetPlaybackIds[0]?.id || '';
        if (assetResponse.ok && resolvedId) playbackId = String(resolvedId).trim();
      } catch {}
    }
    const playbackBelongsToCourse = allMediaObjects.some((obj) => matchesTargetMux(obj));
    if (!playbackBelongsToCourse) return muxJson({ success: false, error: 'الفيديو غير مرتبط بهذا الكورس.' }, 403);
    const sessionCheck = await verifySingleDeviceSession(request, serverSupabase, auth.user, staff);
    if (!sessionCheck.valid) {
      return muxJson({ success: false, code: 'FORCE_LOGOUT', forceLogout: true, error: sessionCheck.error }, 401);
    }
    const isFreeCourse = Number(courseData.price || 0) === 0;
    if (!staff.isStaff && !isFreeCourse) {
      const studentRow = sessionCheck.userRow || null;
      const studentNorm = sessionCheck.normUser || null;
      const candidateStudentId = studentRow?.id || studentNorm?.id || auth.user.id;
      const rowEnrolled = Array.isArray(studentNorm?.enrolledCourseIds) ? studentNorm.enrolledCourseIds : [];
      let isSubscribed = rowEnrolled.includes(courseId);
      if (!isSubscribed) {
        // Fast direct subscription lookup before falling back to full student record scan
        const isUuidAuth = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(auth.user.id || ''));
        const [byStudentRes, byAuthRes] = await Promise.all([
          serverSupabase
            .from('course_subscriptions')
            .select('id')
            .eq('course_id', courseId)
            .eq('status', 'active')
            .eq('student_id', candidateStudentId)
            .maybeSingle()
            .then((r) => r, () => ({ data: null })),
          isUuidAuth
            ? serverSupabase
                .from('course_subscriptions')
                .select('id')
                .eq('course_id', courseId)
                .eq('status', 'active')
                .eq('auth_uid', auth.user.id)
                .maybeSingle()
                .then((r) => r, () => ({ data: null }))
            : Promise.resolve({ data: null }),
        ]);
        if (byStudentRes?.data?.id || byAuthRes?.data?.id) {
          isSubscribed = true;
        }
      }
      if (!isSubscribed) {
        let resolvedRow = studentRow;
        let resolvedNorm = studentNorm;
        if (!resolvedNorm) {
          resolvedRow = await findPlatformUserRow(serverSupabase, {
            id: auth.user.id,
            authUid: auth.user.id,
            email: auth.user.email,
            phone,
          });
          resolvedNorm = normalizePlatformUserRow(resolvedRow);
        }
        const enrolled = await getStudentActiveSubscribedCourseIds(serverSupabase, {
          studentId: resolvedRow?.id || resolvedNorm?.id || auth.user.id,
          authUid: auth.user.id,
          rowEnrolled: Array.isArray(resolvedNorm?.enrolledCourseIds) ? resolvedNorm.enrolledCourseIds : [],
        });
        isSubscribed = enrolled.includes(courseId);
      }
      if (!isSubscribed) {
        return muxJson({ success: false, error: 'هذا الفيديو متاح للمشتركين في الكورس فقط.' }, 403);
      }
    }
    try {
      // Check if playback ID on Mux is public (a JWT token on a public playback ID breaks playback with 400/403)
      let isExplicitPublic = false;
      try {
        const { res: pbRes } = await muxFetch('https://api.mux.com/video/v1/playback-ids/' + encodeURIComponent(playbackId));
        if (pbRes.ok) {
          const pbJson = await pbRes.json().catch(() => ({}));
          if (pbJson?.data?.policy === 'public') {
            isExplicitPublic = true;
          }
        }
      } catch {}

      if (isExplicitPublic) {
        return muxJson({
          success: true,
          publicPlayback: true,
          playbackId,
          playbackUrl: `https://stream.mux.com/${playbackId}.m3u8`,
          expiresIn: null,
        });
      }
      if (!signingKey) {
        const publicPlayback = await ensurePublicPlaybackForPlaybackId(playbackId);
        return muxJson({
          success: true,
          publicPlayback: true,
          playbackId: publicPlayback.playbackId || playbackId,
          playbackUrl: publicPlayback.playbackUrl || `https://stream.mux.com/${playbackId}.m3u8`,
          expiresIn: null,
        });
      }
      const signed = await signMuxPlaybackJwt(playbackId, signingKey.keyId, signingKey.privateKey, 480);
      return muxJson({ success: true, token: signed.token, expiresIn: signed.expiresIn, expiresAt: signed.expiresAt });
    } catch (err) {
      return muxJson({ success: false, error: 'تعذر إصدار تصريح تشغيل الفيديو.' }, 500);
    }
  }

  // Agora Dual-Account Live Streaming API for Cloudflare Pages (keys live strictly in Pages.dev env secrets)
  const resolveAgoraAccount = (idx) => {
    if (idx === 1) {
      return {
        appId: String(env.AGORA_APP_ID_1 || env.AGORA_APP_ID || '').trim(),
        appCertificate: String(env.AGORA_APP_CERTIFICATE_1 || env.AGORA_APP_CERTIFICATE || '').trim(),
      };
    }
    return {
      appId: String(env.AGORA_APP_ID_2 || '').trim(),
      appCertificate: String(env.AGORA_APP_CERTIFICATE_2 || '').trim(),
    };
  };
  const getSafeAgoraConfig = async () => {
    const acc1 = resolveAgoraAccount(1);
    const acc2 = resolveAgoraAccount(2);
    const { agoraActiveAccount } = await loadMediaActiveAccounts();
    const active = agoraActiveAccount === 2 ? acc2 : acc1;
    const fallback = agoraActiveAccount === 2 ? acc1 : acc2;
    const effective = active.appId ? active : fallback;
    const resolvedActiveIndex = active.appId ? agoraActiveAccount : (fallback.appId ? (agoraActiveAccount === 1 ? 2 : 1) : 1);
    return {
      appId: effective.appId || '',
      activeAccount: resolvedActiveIndex,
      account1Configured: Boolean(acc1.appId),
      account2Configured: Boolean(acc2.appId),
      account1AppId: acc1.appId ? `${acc1.appId.slice(0, 8)}••••` : '',
      account2AppId: acc2.appId ? `${acc2.appId.slice(0, 8)}••••` : '',
      account1HasCertificate: Boolean(acc1.appCertificate),
      account2HasCertificate: Boolean(acc2.appCertificate),
      dualAccountReady: Boolean(acc1.appId && acc2.appId),
    };
  };
  if (path === '/api/live/agora/config' && request.method === 'GET') {
    const cfg = await getSafeAgoraConfig();
    return muxJson({ success: true, ...cfg });
  }
  if (path === '/api/live/agora/switch-account' && request.method === 'POST') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: auth.error }, 401);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, extractPhoneFromAuthUser(auth.user));
    if (!staff.isStaff || !['admin', 'teacher'].includes(staff.role)) {
      return muxJson({ success: false, error: 'غير مصرح بتبديل حساب البث المباشر.' }, 403);
    }
    const body = await request.json().catch(() => ({}));
    const target = body?.target === 2 ? 2 : 1;
    await saveMediaActiveAccount('agora', target);
    const cfg = await getSafeAgoraConfig();
    return muxJson({ success: true, message: `تم تفعيل حساب البث المباشر رقم ${target} بنجاح!`, ...cfg });
  }
  if (path === '/api/live/agora/credentials' && request.method === 'POST') {
    return muxJson({
      success: false,
      error: 'مفاتيح البث المباشر تُدار حصرياً عبر إعدادات الخادم (Variables & Secrets) ولا تُحفظ في ملفات المنصة.',
    }, 400);
  }
  if (path === '/api/live/agora/token' && request.method === 'GET') {
    const auth = await getMuxUser();
    if (!auth.user) return muxJson({ success: false, error: 'يرجى تسجيل الدخول للانضمام إلى البث المباشر.' }, 401);
    try {
      const channel = String(url.searchParams.get('channel') || 'main_lecture').trim();
      const courseId = String(url.searchParams.get('courseId') || '').trim();
      const sessionId = String(url.searchParams.get('sessionId') || '').trim();
      const requestedAccountRaw = Number(url.searchParams.get('account') || 0);
      const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, extractPhoneFromAuthUser(auth.user));
      const sessionCheck = await verifySingleDeviceSession(request, serverSupabase, auth.user, staff);
      if (!sessionCheck.valid) {
        return muxJson({ success: false, code: 'FORCE_LOGOUT', forceLogout: true, error: sessionCheck.error }, 401);
      }

      if (!courseId) return muxJson({ success: false, error: 'معرّف الكورس مطلوب.' }, 400);
      const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
      const courseData = courseRes.data?.catalog_data || {};
      if (!courseRes.data) {
        return muxJson({ success: false, error: 'الكورس غير موجود.' }, 404);
      }

      let liveSession = null;
      const checkInlineAgoraChannel = async () => {
        const mediaRes = await serverSupabase.from('protected_course_media').select('media_payload').eq('course_id', courseId).maybeSingle();
        const protectedVideos = Object.values(mediaRes.data?.media_payload?.videos || {});
        const catalogVideos = (courseData.lessons || []).flatMap((l) => (Array.isArray(l?.videos) ? l.videos : []));
        return [...catalogVideos, ...protectedVideos].some((v) => {
          const ch = String(v?.agoraChannel || '').trim();
          const uStr = String(v?.url || '').trim();
          return ch === channel || uStr === `agora://${channel}`;
        });
      };

      if (sessionId) {
        const liveRes = await serverSupabase.from('platform_store').select('data').eq('key', 'live_sessions').maybeSingle();
        const liveList = Array.isArray(liveRes.data?.data) ? liveRes.data.data : [];
        liveSession = liveList.find((s) => s && String(s.id) === sessionId) || null;
        if (liveSession) {
          if (String(liveSession.courseId || '') !== courseId || String(liveSession.agoraChannel || '') !== channel) {
            return muxJson({ success: false, error: 'بيانات جلسة البث المباشر لا تطابق الحصة المجدولة.' }, 403);
          }
          if (!staff.isStaff && liveSession.status !== 'live') {
            const isEnded = liveSession.status === 'ended';
            return muxJson({
              success: false,
              ...(isEnded ? { sessionEnded: true } : {}),
              error: isEnded ? 'انتهت هذه الحصة المباشرة.' : 'لم تبدأ المعلمة البث لهذه الحصة بعد.',
            }, 403);
          }
          const hasInlineAgoraVideoForSession = (courseData.lessons || []).some((lesson) =>
            (lesson?.videos || []).some((v) => {
              const ch = String(v?.agoraChannel || '').trim();
              const uStr = String(v?.url || '').trim();
              return v?.sourceType === 'agora' || ch === channel || uStr === `agora://${channel}` || uStr.startsWith('agora://');
            })
          );
          if (courseData.deliveryMode !== 'live' && !hasInlineAgoraVideoForSession) {
            return muxJson({ success: false, error: 'الحصة غير مرتبطة بكورس مباشر صالح.' }, 403);
          }
        } else {
          // If sessionId was constructed client-side for an inline Agora video lesson, validate against course videos
          const hasInline = await checkInlineAgoraChannel();
          if (!hasInline) {
            return muxJson({ success: false, error: 'بيانات جلسة البث المباشر لا تطابق الحصة المجدولة.' }, 403);
          }
        }
      } else {
        // Inline lesson agora:// channel inside a recorded/integrated course
        const hasInlineAgoraVideo = await checkInlineAgoraChannel();
        if (!hasInlineAgoraVideo) {
          return muxJson({ success: false, error: 'قناة البث المباشر غير مسجلة في دروس هذا الكورس.' }, 403);
        }
      }

      if (!staff.isStaff) {
        const isFreeCourse = Number(courseData.price || 0) === 0;
        const enrolled = sessionCheck.normUser?.enrolledCourseIds || [];
        if (!isFreeCourse && (!Array.isArray(enrolled) || !enrolled.some((id) => String(id) === courseId))) {
          return muxJson({ success: false, error: 'هذا البث متاح للطلاب المشتركين في الكورس فقط.' }, 403);
        }
      }

      let isApprovedStudentSpeaker = false;
      if (!staff.isStaff && liveSession && Array.isArray(liveSession.approvedSpeakerIds)) {
          const callerNormId = String(sessionCheck.normUser?.id || auth.user.id);
          isApprovedStudentSpeaker = liveSession.approvedSpeakerIds.some(
            (sid) => String(sid) === String(auth.user.id) || String(sid) === callerNormId
          );
      }

      const acc1 = resolveAgoraAccount(1);
      const acc2 = resolveAgoraAccount(2);
      const { agoraActiveAccount } = await loadMediaActiveAccounts();
      const chosenIdx = requestedAccountRaw === 1 || requestedAccountRaw === 2 ? requestedAccountRaw : agoraActiveAccount;
      const active = chosenIdx === 2 ? acc2 : acc1;
      const fallback = chosenIdx === 2 ? acc1 : acc2;
      const effective = active.appId ? active : fallback;
      const resolvedAccount = active.appId ? chosenIdx : (fallback.appId ? (chosenIdx === 1 ? 2 : 1) : 1);

      if (!effective.appId) {
        return muxJson({
          success: false,
          error: 'حساب البث المباشر غير مربوط بعد: أضف إعدادات البث المباشر في إعدادات متغيرات البيئة على الخادم.',
        }, 400);
      }

      const safeChannel = channel.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'main_lecture';
      const uid = toNumericAgoraUid(auth.user.id);
      const expireSeconds = 14400;
      const expiresAt = Math.floor(Date.now() / 1000) + expireSeconds;
      const isHost = Boolean(staff.isStaff || isApprovedStudentSpeaker);
      const role = isHost ? 'publisher' : 'subscriber';
      const token = effective.appCertificate
        ? await buildAgoraRtcToken2(effective.appId, effective.appCertificate, safeChannel, uid, role, expireSeconds)
        : null;

      return muxJson({
        success: true,
        token,
        appId: effective.appId,
        activeAccount: resolvedAccount,
        channel: safeChannel,
        uid,
        role,
        expiresAt,
        testingMode: !effective.appCertificate,
        isHost,
        userName: sessionCheck.normUser?.name || auth.user.user_metadata?.name || 'طالب',
      });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'فشل توليد رمز البث المباشر.' }, 500);
    }
  }

  // 2c. Live Classroom Sessions & Studio API (Cloudflare Pages parity via Supabase platform_store)
  const loadLiveSessionsStore = async () => {
    const [res, delRes] = await Promise.all([
      serverSupabase.from('platform_store').select('data').eq('key', 'live_sessions').maybeSingle(),
      serverSupabase.from('platform_store').select('data').eq('key', 'deleted_ids').maybeSingle(),
    ]);
    const list = Array.isArray(res.data?.data) ? res.data.data : [];
    const deletedLiveIds = new Set(
      (Array.isArray(delRes.data?.data?.liveSessions) ? delRes.data.data.liveSessions : []).map(String)
    );
    return list.filter((s) => s && s.id && !deletedLiveIds.has(String(s.id)));
  };
  const saveLiveSessionsStore = async (list) => {
    const { error } = await serverSupabase.from('platform_store').upsert({
      key: 'live_sessions',
      data: list,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key' });
    if (error) throw new Error(error.message);
  };
  const sanitizeLiveSessionForCaller = (session, callerUid, normId, isStaff) => {
    if (!session || isStaff) return session;
    const matchId = (val) => {
      const s = String(val || '');
      return Boolean(s && (s === String(callerUid) || (normId && s === String(normId))));
    };
    const bookings = Array.isArray(session.bookings) ? session.bookings : [];
    const myBooking = bookings.find((b) => matchId(b?.studentId));
    const requests = Array.isArray(session.raiseHandRequests) ? session.raiseHandRequests : [];
    const myRequests = requests.filter((r) => matchId(r?.studentId));
    const questions = Array.isArray(session.privateQuestions) ? session.privateQuestions : [];
    const myQuestions = questions.filter((q) => matchId(q?.studentId));
    return {
      id: session.id,
      courseId: session.courseId,
      courseTitle: session.courseTitle,
      lessonVideoId: session.lessonVideoId,
      title: session.title,
      description: session.description,
      teacherId: session.teacherId,
      teacherName: session.teacherName,
      scheduledAt: session.scheduledAt,
      durationMinutes: session.durationMinutes,
      agoraChannel: session.agoraChannel,
      status: session.status,
      materials: Array.isArray(session.materials) ? session.materials : [],
      bookings: myBooking ? [myBooking] : [],
      isBookedByMe: Boolean(myBooking),
      approvedSpeakerIds: Array.isArray(session.approvedSpeakerIds) ? session.approvedSpeakerIds : [],
      raiseHandRequests: myRequests,
      privateQuestions: myQuestions,
      syncState: session.syncState || null,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
  };

  if (path === '/api/live/sessions' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff, sessionCheck } = authRes;
    try {
      const courseId = String(url.searchParams.get('courseId') || '').trim();
      const sessionIdParam = String(url.searchParams.get('id') || '').trim();
      const normCaller = sessionCheck.normUser || normalizePlatformUserRow(
        await findPlatformUserRow(serverSupabase, { id: user.id, authUid: user.id, email: user.email })
      );
      const all = await loadLiveSessionsStore();
      let filtered = all;
      if (sessionIdParam) {
        filtered = filtered.filter((s) => s && (String(s.id) === sessionIdParam || String(s.agoraChannel || '') === sessionIdParam));
      }
      if (courseId) {
        filtered = filtered.filter((s) => s && String(s.courseId) === courseId);
      }
      if (!staff.isStaff) {
        if (!filtered.length) return muxJson({ success: true, sessions: [] });
        const courseIds = Array.from(new Set(filtered.map((s) => String(s.courseId || '')).filter(Boolean)));
        const courseRows = courseIds.length
          ? await serverSupabase.from('courses').select('id,catalog_data').in('id', courseIds)
          : { data: [] };
        const enrolled = Array.isArray(normCaller?.enrolledCourseIds) ? normCaller.enrolledCourseIds.map(String) : [];
        const allowedCourseIds = new Set(
          (courseRows.data || [])
            .filter((row) => {
              const cd = row.catalog_data || {};
              const hasAgora = (cd.lessons || []).some((l) =>
                (l?.videos || []).some((v) =>
                  v?.sourceType === 'agora' ||
                  Boolean(v?.agoraChannel) ||
                  Boolean(v?.liveSessionId) ||
                  String(v?.originalUrl || v?.url || '').startsWith('agora://')
                )
              );
              const isEligible = cd.deliveryMode === 'live' || hasAgora;
              const isFreeOrEnrolled = enrolled.includes(String(row.id)) || Number(cd.price || 0) === 0;
              return isEligible && isFreeOrEnrolled;
            })
            .map((row) => String(row.id))
        );
        filtered = filtered.filter((s) => allowedCourseIds.has(String(s.courseId || '')));
      }
      const sessions = filtered.map((s) => sanitizeLiveSessionForCaller(s, user.id, normCaller?.id, staff.isStaff));
      return muxJson({ success: true, sessions });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر تحميل الحصص المباشرة.' }, 500);
    }
  }

  if (path === '/api/live/sessions' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff } = authRes;
    if (!staff.isStaff || !['admin', 'teacher', 'assistant'].includes(staff.role)) {
      return muxJson({ success: false, error: 'غير مصرح بإنشاء أو تعديل الحصص المباشرة.' }, 403);
    }
    try {
      const body = await request.json().catch(() => ({}));
      const title = String(body.title || '').trim();
      const courseId = String(body.courseId || '').trim();
      if (!title || !courseId) {
        return muxJson({ success: false, error: 'عنوان الحصة واختيار الكورس مطلوبان.' }, 400);
      }
      const sessions = await loadLiveSessionsStore();
      const requestedChannel = body.agoraChannel
        ? String(body.agoraChannel).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)
        : '';
      const requestedLessonVideoId = body.lessonVideoId ? String(body.lessonVideoId).trim() : '';
      const requestedStatus = ['scheduled', 'live', 'ended'].includes(body.status) ? body.status : undefined;
      const existingIdx = body.id
        ? sessions.findIndex((s) => s && s.id === String(body.id))
        : requestedLessonVideoId
        ? sessions.findIndex((s) => s && s.courseId === courseId && s.lessonVideoId === requestedLessonVideoId)
        : requestedChannel
        ? sessions.findIndex((s) => s && s.courseId === courseId && s.agoraChannel === requestedChannel)
        : -1;
      const nowIso = new Date().toISOString();

      if (existingIdx >= 0) {
        const prev = sessions[existingIdx];
        const updated = {
          ...prev,
          title,
          courseId,
          courseTitle: String(body.courseTitle || prev.courseTitle || '').trim(),
          description: String(body.description || prev.description || '').trim(),
          scheduledAt: String(body.scheduledAt || prev.scheduledAt || nowIso),
          durationMinutes: Math.max(15, Number(body.durationMinutes) || prev.durationMinutes || 60),
          ...(requestedChannel ? { agoraChannel: requestedChannel } : {}),
          ...(requestedLessonVideoId ? { lessonVideoId: requestedLessonVideoId } : {}),
          ...(requestedStatus ? { status: requestedStatus } : {}),
          materials: Array.isArray(body.materials) ? body.materials : (prev.materials || []),
          updatedAt: nowIso,
        };
        sessions[existingIdx] = updated;
        await saveLiveSessionsStore(sessions);
        return muxJson({ success: true, session: updated });
      }

      const id = `live_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
      const safeChannel = requestedChannel || `room_${courseId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24)}_${Date.now().toString(36)}`;
      const callerRow = await findPlatformUserRow(serverSupabase, { id: user.id, authUid: user.id, email: user.email });
      const normCaller = normalizePlatformUserRow(callerRow);
      const created = {
        id,
        courseId,
        courseTitle: String(body.courseTitle || '').trim(),
        ...(requestedLessonVideoId ? { lessonVideoId: requestedLessonVideoId } : {}),
        title,
        description: String(body.description || '').trim(),
        teacherId: String(normCaller?.id || user.id || 'teacher'),
        teacherName: String(normCaller?.name || user.user_metadata?.name || 'المعلمة'),
        scheduledAt: String(body.scheduledAt || nowIso),
        durationMinutes: Math.max(15, Number(body.durationMinutes) || 60),
        agoraChannel: safeChannel,
        status: requestedStatus || 'scheduled',
        materials: Array.isArray(body.materials) ? body.materials : [],
        bookings: [],
        approvedSpeakerIds: [],
        raiseHandRequests: [],
        privateQuestions: [],
        syncState: {
          activeMode: 'whiteboard',
          activeMaterialId: null,
          pdfPage: 1,
          pdfTotalPages: 1,
          zoom: 1,
          scrollX: 0,
          scrollY: 0,
          videoPlaying: false,
          videoCurrentTime: 0,
          videoUpdatedAt: Date.now(),
          teacherCamSize: 'corner',
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await saveLiveSessionsStore([created, ...sessions]);
      return muxJson({ success: true, session: created });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر حفظ الحصة المباشرة.' }, 500);
    }
  }

  const liveSessionDeleteMatch = path.match(/^\/api\/live\/sessions\/([^/]+)$/);
  if (liveSessionDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { staff } = authRes;
    if (!staff.isStaff) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
    try {
      const id = decodeURIComponent(liveSessionDeleteMatch[1]).trim();
      const [sessions, delRes] = await Promise.all([
        loadLiveSessionsStore(),
        serverSupabase.from('platform_store').select('data').eq('key', 'deleted_ids').maybeSingle(),
      ]);
      const currentDeleted = (delRes?.data?.data && typeof delRes.data.data === 'object') ? delRes.data.data : {};
      const nextDeletedLive = Array.from(new Set([...(Array.isArray(currentDeleted.liveSessions) ? currentDeleted.liveSessions : []), id]));
      await Promise.all([
        saveLiveSessionsStore(sessions.filter((s) => s && String(s.id) !== id)),
        serverSupabase.from('platform_store').upsert({
          key: 'deleted_ids',
          data: { ...currentDeleted, liveSessions: nextDeletedLive },
          updated_at: new Date().toISOString(),
        }, { onConflict: 'key' }),
      ]);
      return muxJson({ success: true, deletedId: id });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر حذف الحصة.' }, 500);
    }
  }

  const liveSessionActionMatch = path.match(/^\/api\/live\/sessions\/([^/]+)\/(status|sync|book|upload-material|hand|speaker|qa)$/);
  if (liveSessionActionMatch && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff, sessionCheck } = authRes;
    const auth = { user };
    const id = decodeURIComponent(liveSessionActionMatch[1]);
    const actionName = liveSessionActionMatch[2];
    const normCaller = sessionCheck.normUser || normalizePlatformUserRow(
      await findPlatformUserRow(serverSupabase, { id: user.id, authUid: user.id, email: user.email })
    );
    const callerId = String(normCaller?.id || user.id);

    try {
      const body = await request.json().catch(() => ({}));
      if (actionName === 'upload-material') {
        if (!staff.isStaff) return muxJson({ success: false, error: 'غير مصرح برفع الملفات.' }, 403);
        const { fileName, mimeType, base64Data, title } = body;
        if (!fileName || !base64Data || typeof base64Data !== 'string') {
          return muxJson({ success: false, error: 'بيانات الملف مطلوبة.' }, 400);
        }
        const lower = String(fileName).toLowerCase();
        const ext = lower.slice(lower.lastIndexOf('.'));
        const typeMap = {
          '.pdf': { type: 'pdf', mime: 'application/pdf' },
          '.png': { type: 'image', mime: 'image/png' },
          '.jpg': { type: 'image', mime: 'image/jpeg' },
          '.jpeg': { type: 'image', mime: 'image/jpeg' },
          '.webp': { type: 'image', mime: 'image/webp' },
          '.mp4': { type: 'video', mime: 'video/mp4' },
          '.webm': { type: 'video', mime: 'video/webm' },
        };
        const allowed = typeMap[ext];
        if (!allowed) {
          return muxJson({ success: false, error: 'صيغة الملف غير مدعومة.' }, 400);
        }
        const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
        const binStr = atob(cleanBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        if (bytes.length === 0 || bytes.length > 25 * 1024 * 1024) {
          return muxJson({ success: false, error: 'حجم الملف كبير جداً. للفيديوهات الكبيرة يمكنك وضع رابط MP4 مباشر.' }, 400);
        }
        const storagePath = `live_materials/${Date.now()}_${crypto.randomUUID().slice(0, 8)}${ext}`;
        let publicUrl = '';
        for (const bucket of ['course-materials', 'live-materials', 'public', 'uploads']) {
          try {
            const up = await serverSupabase.storage.from(bucket).upload(storagePath, bytes, {
              contentType: String(mimeType || allowed.mime),
              upsert: true,
            });
            if (!up.error) {
              const pub = serverSupabase.storage.from(bucket).getPublicUrl(storagePath);
              if (pub?.data?.publicUrl) {
                publicUrl = pub.data.publicUrl;
                break;
              }
            }
          } catch {}
        }
        if (!publicUrl) {
          if (bytes.length > 2.5 * 1024 * 1024) {
            return muxJson({
              success: false,
              error: 'حجم الملف يتجاوز حد التخزين السريع (2.5 ميجابايت). أضف رابط مباشر للملف/الفيديو أو أنشئ bucket باسم live-materials في التخزين السحابي.',
            }, 400);
          }
          publicUrl = `data:${String(mimeType || allowed.mime)};base64,${cleanBase64}`;
        }
        const material = {
          id: `m_${Date.now()}_${crypto.randomUUID().slice(0, 5)}`,
          type: allowed.type,
          title: String(title || fileName).trim(),
          url: publicUrl,
          fileSize: `${(bytes.length / (1024 * 1024)).toFixed(2)} MB`,
          mimeType: String(mimeType || allowed.mime),
          uploadedAt: new Date().toISOString(),
        };
        if (id && id !== 'draft') {
          const sessions = await loadLiveSessionsStore();
          const idx = sessions.findIndex((s) => s && s.id === id);
          if (idx >= 0) {
            const mats = Array.isArray(sessions[idx].materials) ? [...sessions[idx].materials] : [];
            mats.push(material);
            sessions[idx] = { ...sessions[idx], materials: mats, updatedAt: new Date().toISOString() };
            await saveLiveSessionsStore(sessions);
          }
        }
        return muxJson({ success: true, material });
      }

      const sessions = await loadLiveSessionsStore();
      const idx = sessions.findIndex((s) => s && s.id === id);
      if (idx < 0) return muxJson({ success: false, error: 'الحصة غير موجودة.' }, 404);
      const session = sessions[idx];

      if (actionName === 'status') {
        if (!staff.isStaff) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
        const status = body?.status;
        if (!['scheduled', 'live', 'ended'].includes(status)) return muxJson({ success: false, error: 'حالة غير صالحة.' }, 400);
        if (status === 'live') {
          const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', session.courseId).maybeSingle();
          const cd = courseRes.data?.catalog_data || {};
          const hasAgoraVideo = (cd.lessons || []).some((l) =>
            (l?.videos || []).some((v) => v?.sourceType === 'agora' || String(v?.url || '').startsWith('agora://'))
          );
          if (!courseRes.data || (cd.deliveryMode !== 'live' && !hasAgoraVideo)) {
            return muxJson({ success: false, error: 'لا يمكن بدء بث لحصة غير مرتبطة بكورس مباشر.' }, 403);
          }
        }
        sessions[idx] = {
          ...session,
          status,
          ...(status === 'ended' ? { approvedSpeakerIds: [] } : {}),
          updatedAt: new Date().toISOString(),
        };
        await saveLiveSessionsStore(sessions);
        if (status === 'live' && session.status !== 'live') {
          try {
            const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', session.courseId).maybeSingle();
            const courseData = courseRes.data?.catalog_data || {};
            const isFreeCourse = Number(courseData.price || 0) === 0;
            const studentsRes = await serverSupabase.from('platform_users')
              .select('id,auth_uid,role,status,enrolled_course_ids,profile_data')
              .eq('role', 'student');
            const recipientUserIds = Array.from(new Set((studentsRes.data || [])
              .filter((row) => row.status !== 'rejected')
              .filter((row) => {
                if (isFreeCourse) return true;
                const enrolled = Array.isArray(row.enrolled_course_ids)
                  ? row.enrolled_course_ids
                  : (Array.isArray(row.profile_data?.enrolledCourseIds) ? row.profile_data.enrolledCourseIds : []);
                return enrolled.some((courseId) => String(courseId) === String(session.courseId));
              })
              .flatMap((row) => [row.id, row.auth_uid].filter(Boolean).map(String))));
            if (recipientUserIds.length) {
              const notificationRes = await serverSupabase.from('platform_store').select('data').eq('key', 'notifications').maybeSingle();
              const existingNotifications = Array.isArray(notificationRes.data?.data) ? notificationRes.data.data : [];
              const notification = {
                id: `live-start-${session.id}-${Date.now()}`,
                title: `بدأت الحصة المباشرة: ${session.title}`,
                message: `بدأ بث حصة ${session.title} في كورس ${session.courseTitle || courseData.title || ''}. افتح الكورس للانضمام الآن.`,
                senderName: session.teacherName || 'المعلمة',
                timestamp: new Date().toISOString(),
                priority: 'urgent',
                target: 'course',
                courseId: session.courseId,
                liveSessionId: session.id,
                recipientUserIds,
                readByUserIds: [],
                read: false,
              };
              await serverSupabase.from('platform_store').upsert({
                key: 'notifications',
                data: [notification, ...existingNotifications].slice(0, 500),
                updated_at: new Date().toISOString(),
              }, { onConflict: 'key' });
            }
          } catch (notificationError) {
            console.warn('Could not persist course-specific live notification:', notificationError);
          }
        }
        return muxJson({ success: true, session: sessions[idx] });
      }

      if (actionName === 'sync') {
        if (!staff.isStaff) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
        if (!body?.syncState || typeof body.syncState !== 'object') return muxJson({ success: false, error: 'بيانات المزامنة مطلوبة.' }, 400);
        const merged = { ...(session.syncState || {}), ...body.syncState };
        sessions[idx] = { ...session, syncState: merged, updatedAt: new Date().toISOString() };
        await saveLiveSessionsStore(sessions);
        return muxJson({ success: true, syncState: merged });
      }

      if (actionName === 'book') {
        if (!session.courseId) return muxJson({ success: false, error: 'الحصة غير مرتبطة بكورس.' }, 400);
        const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', session.courseId).maybeSingle();
        if (!courseRes.data || courseRes.data.catalog_data?.deliveryMode !== 'live') {
          return muxJson({ success: false, error: 'الحجز متاح لحصص الكورسات المباشرة فقط.' }, 403);
        }
        if (!staff.isStaff) {
          const enrolled = normCaller?.enrolledCourseIds || [];
          if (!Array.isArray(enrolled) || !enrolled.some((courseId) => String(courseId) === String(session.courseId))) {
            return muxJson({ success: false, error: 'الحجز متاح للمشتركين في هذا الكورس فقط.' }, 403);
          }
        }
        const bookings = Array.isArray(session.bookings) ? [...session.bookings] : [];
        if (!bookings.some((b) => String(b?.studentId) === callerId || String(b?.studentId) === String(auth.user.id))) {
          bookings.push({
            studentId: callerId,
            studentName: String(normCaller?.name || auth.user.user_metadata?.name || 'طالب'),
            studentPhone: String(normCaller?.phone || ''),
            bookedAt: new Date().toISOString(),
          });
        }
        sessions[idx] = { ...session, bookings, updatedAt: new Date().toISOString() };
        await saveLiveSessionsStore(sessions);
        return muxJson({ success: true, session: sanitizeLiveSessionForCaller(sessions[idx], auth.user.id, normCaller?.id, staff.isStaff) });
      }

      if (actionName === 'hand') {
        const action = body?.action === 'cancel' ? 'cancel' : 'raise';
        const requestType = 'audio';
        const prevReqs = Array.isArray(session.raiseHandRequests) ? session.raiseHandRequests : [];
        const filtered = prevReqs.filter((r) => String(r?.studentId) !== callerId && String(r?.studentId) !== String(auth.user.id));
        let nextApproved = Array.isArray(session.approvedSpeakerIds) ? session.approvedSpeakerIds.map(String) : [];
        if (action === 'cancel') {
          nextApproved = nextApproved.filter((sid) => sid !== callerId && sid !== String(auth.user.id));
        } else {
          filtered.unshift({
            studentId: callerId,
            studentName: String(normCaller?.name || auth.user.user_metadata?.name || 'طالب'),
            studentPhone: String(normCaller?.phone || ''),
            requestType,
            requestedAt: new Date().toISOString(),
            status: 'pending',
          });
        }
        sessions[idx] = {
          ...session,
          raiseHandRequests: filtered,
          approvedSpeakerIds: nextApproved,
          updatedAt: new Date().toISOString(),
        };
        await saveLiveSessionsStore(sessions);
        return muxJson({ success: true });
      }

      if (actionName === 'speaker') {
        if (!staff.isStaff) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
        const studentId = String(body?.studentId || '').trim();
        const action = body?.action;
        if (!studentId || !['approve', 'reject', 'revoke'].includes(action)) {
          return muxJson({ success: false, error: 'بيانات غير مكتملة.' }, 400);
        }
        const approvedSet = new Set(Array.isArray(session.approvedSpeakerIds) ? session.approvedSpeakerIds.map(String) : []);
        if (action === 'approve') approvedSet.add(studentId);
        else approvedSet.delete(studentId);
        const reqs = Array.isArray(session.raiseHandRequests) ? session.raiseHandRequests : [];
        const nextReqs = reqs.map((r) =>
          String(r?.studentId) === studentId
            ? { ...r, status: action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revoked' }
            : r
        );
        sessions[idx] = {
          ...session,
          approvedSpeakerIds: Array.from(approvedSet),
          raiseHandRequests: nextReqs,
          updatedAt: new Date().toISOString(),
        };
        await saveLiveSessionsStore(sessions);
        return muxJson({ success: true, approvedSpeakerIds: Array.from(approvedSet), raiseHandRequests: nextReqs });
      }

      if (actionName === 'qa') {
        const text = String(body?.text || '').trim();
        if (!text) return muxJson({ success: false, error: 'يرجى كتابة السؤال أولاً.' }, 400);
        const question = {
          id: `qa_${Date.now()}_${crypto.randomUUID().slice(0, 5)}`,
          studentId: callerId,
          studentName: String(normCaller?.name || auth.user.user_metadata?.name || 'طالب'),
          studentPhone: String(normCaller?.phone || ''),
          text: text.slice(0, 600),
          createdAt: new Date().toISOString(),
        };
        const prevQ = Array.isArray(session.privateQuestions) ? session.privateQuestions : [];
        sessions[idx] = { ...session, privateQuestions: [question, ...prevQ].slice(0, 200), updatedAt: new Date().toISOString() };
        await saveLiveSessionsStore(sessions);
        return muxJson({ success: true, question });
      }
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر تنفيذ الطلب.' }, 500);
    }
  }

  const liveMaterialDeleteMatch = path.match(/^\/api\/live\/sessions\/([^/]+)\/materials\/([^/]+)$/);
  if (liveMaterialDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { staff } = authRes;
    if (!staff.isStaff) return muxJson({ success: false, error: 'غير مصرح.' }, 403);
    try {
      const id = decodeURIComponent(liveMaterialDeleteMatch[1]);
      const materialId = decodeURIComponent(liveMaterialDeleteMatch[2]);
      const sessions = await loadLiveSessionsStore();
      const idx = sessions.findIndex((s) => s && s.id === id);
      if (idx < 0) return muxJson({ success: false, error: 'الحصة غير موجودة.' }, 404);
      const mats = Array.isArray(sessions[idx].materials) ? sessions[idx].materials : [];
      const nextMats = mats.filter((m) => m && m.id !== materialId);
      sessions[idx] = { ...sessions[idx], materials: nextMats, updatedAt: new Date().toISOString() };
      await saveLiveSessionsStore(sessions);
      return muxJson({ success: true, materials: nextMats });
    } catch (err) {
      return muxJson({ success: false, error: err?.message || 'تعذر حذف الملف.' }, 500);
    }
  }

  // Video Ticket Issuance Endpoint
  if (path === '/api/video/ticket') {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
    }
    const auth = await verifyAuthUser(request, publicSupabase);
    if (auth.error || !auth.user) {
      return new Response(JSON.stringify({ success: false, error: "سجل الدخول من جديد" }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    try {
      const body = await request.json().catch(() => ({}));
      const courseId = String(body.courseId || '').trim();
      const lessonId = String(body.lessonId || '').trim();
      const videoId = String(body.videoId || '').trim();
      if (!courseId || !videoId) {
        return new Response(JSON.stringify({ success: false, error: 'بيانات الكورس والفيديو مطلوبة' }), { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      const [canWatch, target] = await Promise.all([
        callerCanWatchCourse(auth.user.id, courseId, staff),
        resolveVideoMediaTarget(courseId, videoId),
      ]);
      if (!canWatch) {
        return new Response(JSON.stringify({ success: false, error: 'غير مصرح لك بمشاهدة هذا الفيديو' }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      const now = Date.now();
      const exp = now + 120000;
      const ticketPayload = { u: auth.user.id, c: courseId, l: lessonId, v: videoId, iat: now, exp };
      const ticket = await signVideoTicket(ticketPayload);
      const muxPlaybackId = target?.muxPlaybackId;
      const directUrl = target?.directUrl || '';
      const isMux = Boolean(muxPlaybackId || directUrl.includes('stream.mux.com') || target?.sourceType === 'mux');

      if (isMux) {
        return new Response(JSON.stringify({
          success: true,
          ticket,
          gatewayUrl: `/api/video/gateway/${ticket}`,
          expiresAt: exp,
          sourceType: 'mux',
          isEmbed: false,
        }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...corsHeaders },
        });
      }

      const ytMatch = directUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/i);
      const gDriveMatch = directUrl.match(/(?:drive|docs)\.google\.com\/(?:file\/d\/|(?:open|uc)\?(?:[^&]*&)*id=)([a-zA-Z0-9_-]+)/i);
      const vimeoMatch = directUrl.match(/vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/(?:[^\/]*)\/videos\/|)(\d+)/i);
      const isTeraBox = /terabox|1024tera|mirrobox|nephobox|4funbox/i.test(directUrl);
      const isAvcap = /avcaption\.com|avcaption/i.test(directUrl);
      const isExternalEmbedVideo = Boolean(
        ytMatch ||
          gDriveMatch ||
          vimeoMatch ||
          isTeraBox ||
          isAvcap ||
          /dailymotion\.com|facebook\.com|fb\.watch|streamable\.com|loom\.com|ok\.ru|sharepoint\.com|onedrive\.live\.com|mediadelivery\.net|bunnycdn\.com|b-cdn\.net|wistia\.com|cloudflarestream\.com/i.test(directUrl)
      );

      return new Response(JSON.stringify({
        success: true,
        ticket,
        gatewayUrl: `/api/video/gateway/${ticket}`,
        expiresAt: exp,
        sourceType: ytMatch ? 'youtube' : gDriveMatch ? 'drive' : vimeoMatch ? 'vimeo' : isTeraBox ? 'terabox' : isAvcap ? 'avcaption' : (target?.sourceType || 'url'),
        resolvedUrl: directUrl,
        ytId: ytMatch ? ytMatch[1] : undefined,
        gDriveId: gDriveMatch ? gDriveMatch[1] : undefined,
        vimeoId: vimeoMatch ? vimeoMatch[1] : undefined,
        isEmbed: isExternalEmbedVideo,
      }), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'تعذر إصدار تذكرة الفيديو' }), { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
  }

  // Dedicated Secure Video Gateway Endpoint
  if (path.startsWith('/api/video/gateway/')) {
    const ticket = path.replace('/api/video/gateway/', '').trim();
    if (!ticket) {
      return new Response(JSON.stringify({ success: false, error: 'التذكرة مفقودة' }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    const payload = await verifyVideoTicket(ticket);
    if (!payload || !payload.u || !payload.c || !payload.v) {
      return new Response(JSON.stringify({ success: false, error: 'التذكرة غير صالحة أو منتهية الصلاحية' }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    // Tickets are HMAC-signed and strictly checked on issuance. Skip redundant DB re-checks within the first 20s so playback starts immediately.
    const isFreshTicket = typeof payload.iat === 'number' && Date.now() - payload.iat < 20000;
    const [canWatch, target] = await Promise.all([
      isFreshTicket
        ? Promise.resolve(true)
        : (async () => {
            const staffCheck = await isUserStaff(serverSupabase, payload.u, null, null);
            return callerCanWatchCourse(payload.u, payload.c, staffCheck);
          })(),
      resolveVideoMediaTarget(payload.c, payload.v),
    ]);
    if (!canWatch) {
      return new Response(JSON.stringify({ success: false, error: 'انتهت صلاحية اشتراك الكورس أو تم إيقافه' }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    const muxPlaybackId = target?.muxPlaybackId;
    if (!muxPlaybackId) {
      if (target?.directUrl) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: target.directUrl,
            'Cache-Control': 'no-store',
            ...corsHeaders,
          },
        });
      }
      return new Response(JSON.stringify({ success: false, error: 'معرّف الفيديو غير موجود' }), { status: 404, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    let redirectUrl = `https://stream.mux.com/${muxPlaybackId}.m3u8`;
    try {
      const signingKey = await loadMuxSigningKey().catch(() => null);
      if (signingKey) {
        let explicitPolicy = null;
        const cachedPolicy = muxPolicyCache.get(muxPlaybackId);
        if (cachedPolicy && cachedPolicy.expiresAt > Date.now()) {
          explicitPolicy = cachedPolicy.policy;
        } else {
          const acc1 = resolveMuxCreds(1);
          const acc2 = resolveMuxCreds(2);
          const hasMuxApiCreds = Boolean((acc1.tokenId && acc1.tokenSecret) || (acc2.tokenId && acc2.tokenSecret));
          if (hasMuxApiCreds) {
            explicitPolicy = await muxFetch('https://api.mux.com/video/v1/playback-ids/' + encodeURIComponent(muxPlaybackId), {
              headers: { Accept: 'application/json' },
            })
              .then(async ({ res: pbRes }) => {
                if (!pbRes.ok) return null;
                const pbJson = await pbRes.json().catch(() => ({}));
                const pol = pbJson?.data?.policy ? String(pbJson.data.policy) : null;
                if (pol) {
                  muxPolicyCache.set(muxPlaybackId, { policy: pol, expiresAt: Date.now() + 600000 });
                }
                return pol;
              })
              .catch(() => null);
          }
        }
        if (explicitPolicy === 'signed') {
          const signed = await signMuxPlaybackJwt(muxPlaybackId, signingKey.keyId, signingKey.privateKey, 480);
          redirectUrl = `https://stream.mux.com/${muxPlaybackId}.m3u8?token=${encodeURIComponent(signed.token)}`;
        }
      }
    } catch {}
    // Proxy the Mux HLS manifest through this platform's own domain (Same-Origin)
    // so school tablets never have to connect directly to stream.mux.com or chunk-*.mux.com.
    try {
      const upstreamRes = await fetch(redirectUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, */*',
          'User-Agent': 'Mozilla/5.0 (compatible; AlMotafalsifaVideoGateway/1.0)',
        },
      });
      if (!upstreamRes.ok) {
        return new Response(
          JSON.stringify({ success: false, error: `تعذر تحميل بث الفيديو (${upstreamRes.status})` }),
          {
            status: upstreamRes.status === 404 || upstreamRes.status === 412 ? upstreamRes.status : 502,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders },
          }
        );
      }
      const playlistText = await upstreamRes.text();
      const finalManifestUrl = upstreamRes.url || redirectUrl;
      const proxyExp = Date.now() + 2 * 60 * 60 * 1000;
      const rewritten = await rewriteMuxHlsPlaylist(playlistText, finalManifestUrl, proxyExp);
      return new Response(rewritten, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          ...corsHeaders,
        },
      });
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'تعذر الاتصال بخادم البث حالياً' }),
        { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }
  }

  // Same-Origin Mux HLS Segment & Nested Manifest Proxy (keeps traffic strictly on platform domain)
  if (path === '/api/video/mux-proxy') {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const reqUrl = new URL(request.url);
    const bToken = String(reqUrl.searchParams.get('b') || '').trim();
    const filePart = String(reqUrl.searchParams.get('f') || '');
    if (!bToken) {
      return new Response(JSON.stringify({ success: false, error: 'رابط البث غير مكتمل' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const baseInfo = await decryptMuxProxyBase(bToken);
    if (!baseInfo) {
      return new Response(JSON.stringify({ success: false, error: 'انتهت صلاحية جلسة البث، أعد فتح الفيديو' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    if (filePart && (filePart.includes('..') || filePart.startsWith('/') || filePart.startsWith('\\') || /^https?:/i.test(filePart))) {
      return new Response(JSON.stringify({ success: false, error: 'مسار مقطع غير مسموح' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    let targetUrl;
    try {
      const baseParsed = new URL(baseInfo.base);
      const resolved = filePart ? new URL(filePart, baseParsed) : baseParsed;
      if (resolved.origin !== baseParsed.origin || !isAllowedMuxProxyUrl(resolved.toString())) {
        return new Response(JSON.stringify({ success: false, error: 'مصدر بث غير مسموح' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      targetUrl = resolved.toString();
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'رابط بث غير صالح' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    try {
      const upstreamHeaders = {
        'User-Agent': 'Mozilla/5.0 (compatible; AlMotafalsifaVideoGateway/1.0)',
      };
      const rangeHeader = request.headers.get('Range');
      if (rangeHeader) {
        upstreamHeaders['Range'] = rangeHeader;
      }
      const upstreamRes = await fetch(targetUrl, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        redirect: 'follow',
        headers: upstreamHeaders,
      });
      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        return new Response(null, {
          status: upstreamRes.status,
          headers: { 'Cache-Control': 'no-store', ...corsHeaders },
        });
      }
      const contentType = String(upstreamRes.headers.get('Content-Type') || '').toLowerCase();
      const targetPathLower = new URL(upstreamRes.url || targetUrl).pathname.toLowerCase();
      const isPlaylist =
        contentType.includes('mpegurl') ||
        targetPathLower.endsWith('.m3u8');

      if (isPlaylist && request.method !== 'HEAD') {
        const playlistText = await upstreamRes.text();
        const rewritten = await rewriteMuxHlsPlaylist(
          playlistText,
          upstreamRes.url || targetUrl,
          baseInfo.exp
        );
        return new Response(rewritten, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            ...corsHeaders,
          },
        });
      }

      const respHeaders = new Headers(corsHeaders);
      const passHeaders = ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag'];
      for (const h of passHeaders) {
        const val = upstreamRes.headers.get(h);
        if (val) respHeaders.set(h, val);
      }
      respHeaders.set('Cache-Control', 'private, max-age=3600');
      respHeaders.set('X-Content-Type-Options', 'nosniff');
      return new Response(request.method === 'HEAD' ? null : upstreamRes.body, {
        status: upstreamRes.status,
        headers: respHeaders,
      });
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'تعذر جلب مقطع الفيديو' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders },
      });
    }
  }

  // قائمة المستخدمين للمعلمين والإدارة (نسخة خفيفة من /api/platform-data بدون كورسات وامتحانات)
  if (path === '/api/users' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher', 'assistant'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ success: false, error: 'غير مصرح.' }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    try {
      const [usersRes, subsRes] = await Promise.all([
        serverSupabase.from('platform_users').select('*'),
        serverSupabase.from('course_subscriptions').select('student_id, auth_uid, course_id, status').order('updated_at', { ascending: true }),
      ]);
      const deletedDoc = await readPlatformStoreDoc(serverSupabase, 'deleted_ids', {});
      const deletedUserSet = new Set(
        (Array.isArray(deletedDoc?.users) ? deletedDoc.users : [])
          .map((v) => String(v || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const subsByKey = new Map();
      if (!subsRes.error && Array.isArray(subsRes.data)) {
        for (const s of subsRes.data) {
          for (const k of [s.student_id, s.auth_uid].filter(Boolean).map(String)) {
            if (!subsByKey.has(k)) subsByKey.set(k, []);
            subsByKey.get(k).push(s);
          }
        }
      }
      const users = (Array.isArray(usersRes.data) ? usersRes.data : [])
        .map(normalizePlatformUserRow)
        .filter((u) => {
          if (!u) return false;
          const keys = [u.id, u.auth_uid, u.uid, u.email, normalizePhoneDigits(u.phone)]
            .filter(Boolean)
            .map((x) => String(x).toLowerCase());
          return !keys.some((k) => deletedUserSet.has(k));
        })
        .map((u) => {
          const set = new Set(Array.isArray(u.enrolledCourseIds) ? u.enrolledCourseIds.filter(Boolean) : []);
          for (const k of [u.id, u.auth_uid, u.uid].filter(Boolean).map(String)) {
            for (const s of (subsByKey.get(k) || [])) {
              if (s.status === 'active') set.add(String(s.course_id));
              else if (s.status === 'revoked') set.delete(String(s.course_id));
            }
          }
          return { ...u, enrolledCourseIds: Array.from(set) };
        });
      return new Response(JSON.stringify({ success: true, count: users.length, users }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'تعذر تحميل قائمة المستخدمين.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  const resolveStudentCourseEnrollmentIds = async (callerUser) => {
    if (!callerUser) return [];
    const phone = extractPhoneFromAuthUser(callerUser);
    const deleted = await isDeletedUserAccount(serverSupabase, { id: callerUser.id, authUid: callerUser.id, email: callerUser.email, phone });
    if (deleted) return [];
    const ownRow = await findPlatformUserRow(serverSupabase, {
      id: callerUser.id,
      authUid: callerUser.id,
      email: callerUser.email,
      phone,
    });
    if (!ownRow) return [];
    const ownProfile = normalizePlatformUserRow(ownRow);
    return getStudentActiveSubscribedCourseIds(serverSupabase, {
      studentId: ownRow.id,
      authUid: callerUser.id,
      rowEnrolled: ownProfile?.enrolledCourseIds || [],
    });
  };

  const sanitizeExamForCaller = (ex, { canAccessCourseExams, isStaff, questionKeys }) => {
    if (!ex || typeof ex !== 'object') return ex;
    const rawQuestions = Array.isArray(ex.questions) ? ex.questions : [];
    const questionsCount = rawQuestions.length > 0 ? rawQuestions.length : (Number(ex.questionsCount ?? 0) || 0);
    if (!canAccessCourseExams) {
      return {
        id: ex.id,
        ...(ex.courseId !== undefined ? { courseId: ex.courseId } : {}),
        title: ex.title || '',
        ...(ex.lessonTitle !== undefined ? { lessonTitle: ex.lessonTitle } : {}),
        ...(ex.order !== undefined ? { order: ex.order } : {}),
        ...(ex.durationMinutes !== undefined ? { durationMinutes: ex.durationMinutes } : {}),
        ...(ex.passingPercentage !== undefined ? { passingPercentage: ex.passingPercentage } : {}),
        ...(ex.maxAttempts !== undefined ? { maxAttempts: ex.maxAttempts } : {}),
        ...(ex.isPublished !== undefined ? { isPublished: ex.isPublished } : {}),
        ...(ex.createdAt !== undefined ? { createdAt: ex.createdAt } : {}),
        questionsCount,
        questions: [],
      };
    }
    if (isStaff) {
      return {
        ...ex,
        questionsCount,
        questions: rawQuestions.map((q) => {
          const qKey = (q?.id && questionKeys && questionKeys[q.id]) ? questionKeys[q.id] : null;
          if (!qKey) return q;
          return {
            ...q,
            ...(typeof qKey.correctOptionIndex === 'number' ? { correctOptionIndex: qKey.correctOptionIndex } : {}),
            ...(qKey.modelAnswer !== undefined && qKey.modelAnswer !== '' ? { modelAnswer: qKey.modelAnswer } : {}),
            ...(qKey.modelAnswerImage ? { modelAnswerImage: qKey.modelAnswerImage } : {}),
          };
        }),
      };
    }
    return {
      ...ex,
      questionsCount,
      questions: rawQuestions.map((q) => ({
        ...q,
        correctOptionIndex: undefined,
        modelAnswer: '',
        modelAnswerImage: '',
      })),
    };
  };

  const transformCoursesForCaller = ({ rawCourses, mediaMap, staffCheck, callerUser, enrolledCourseIds, deletedDoc }) => {
    const isStaff = Boolean(staffCheck?.isStaff);
    const enrolledSet = new Set(Array.isArray(enrolledCourseIds) ? enrolledCourseIds.map(String) : []);
    const delCourses = new Set((Array.isArray(deletedDoc?.courses) ? deletedDoc.courses : []).map(String));
    const delLessons = new Set((Array.isArray(deletedDoc?.lessons) ? deletedDoc.lessons : []).map(String));
    const delVideos = new Set((Array.isArray(deletedDoc?.videos) ? deletedDoc.videos : []).map(String));
    const delExams = new Set((Array.isArray(deletedDoc?.exams) ? deletedDoc.exams : []).map(String));
    return (rawCourses || [])
      .filter((course) => course && typeof course === 'object' && course.id && !delCourses.has(String(course.id)))
      .map((course) => {
      const media = mediaMap.get(course.id);
      const questionKeys = media?.questionKeys || null;
      const isEnrolledStudent = Boolean(callerUser) && enrolledSet.has(String(course.id));
      const canAccessCourseExams = isStaff || isEnrolledStudent;
      const canAccessCourseMedia =
        isStaff ||
        (Boolean(callerUser) && (Number(course.price || 0) === 0 || isEnrolledStudent));
      const lessonsList = (Array.isArray(course.lessons) ? course.lessons : []).filter(
        (l) => l && (!l.id || !delLessons.has(String(l.id)))
      );
      return {
        ...course,
        _isCatalogSummary: !canAccessCourseExams && lessonsList.length > 0,
        exams: (course.exams || [])
          .filter((ex) => ex && (!ex.id || !delExams.has(String(ex.id))))
          .map((ex) => sanitizeExamForCaller(ex, { canAccessCourseExams, isStaff, questionKeys })),
        lessons: lessonsList.map((l) => ({
          ...l,
          videos: (l.videos || [])
            .filter((v) => v && (!v.id || !delVideos.has(String(v.id))))
            .map((v) => {
            const mv = (media && media.videos && v?.id) ? media.videos[v.id] : null;
            const muxPlaybackId = mv?.muxPlaybackId || v.muxPlaybackId || extractMuxPlaybackIdFromString(mv?.originalUrl || mv?.url || v.originalUrl || v.url);
            const sourceType = mv?.sourceType || (muxPlaybackId ? 'mux' : v.sourceType);
            const qId = v.quiz?.id || v.quizId;
            const sanitizedQuiz = v.quiz && (!qId || !delExams.has(String(qId)))
              ? sanitizeExamForCaller(v.quiz, { canAccessCourseExams, isStaff, questionKeys })
              : undefined;
            if (isStaff) {
              return {
                ...v,
                courseId: course.id,
                lessonId: l.id,
                ...(sourceType ? { sourceType } : {}),
                ...(muxPlaybackId ? { muxPlaybackId } : {}),
                ...(mv?.muxAssetId || v.muxAssetId ? { muxAssetId: mv?.muxAssetId || v.muxAssetId } : {}),
                url: mv?.url || v.url || (muxPlaybackId ? `https://stream.mux.com/${muxPlaybackId}.m3u8` : ''),
                ...(mv?.originalUrl ? { originalUrl: mv.originalUrl } : {}),
                ...(mv?.vcdnHlsUrl ? { vcdnHlsUrl: mv.vcdnHlsUrl } : {}),
                ...(mv?.vcdnEmbedUrl ? { vcdnEmbedUrl: mv.vcdnEmbedUrl } : {}),
                ...(mv?.vcdnVideoId ? { vcdnVideoId: mv.vcdnVideoId } : {}),
                ...(sanitizedQuiz ? { quiz: sanitizedQuiz } : {}),
              };
            }
            if (canAccessCourseMedia) {
              return {
                id: v.id,
                title: v.title || mv?.title || '',
                duration: v.duration || mv?.duration || '',
                sourceType: sourceType || v.sourceType || 'mux',
                description: v.description || mv?.description || '',
                courseId: course.id,
                lessonId: l.id,
                ...(v.isLive !== undefined ? { isLive: v.isLive } : {}),
                ...(v.liveScheduledAt ? { liveScheduledAt: v.liveScheduledAt } : {}),
                ...(v.agoraChannel ? { agoraChannel: v.agoraChannel } : {}),
                ...(v.order !== undefined ? { order: v.order } : {}),
                ...(sanitizedQuiz ? { quiz: sanitizedQuiz } : {}),
              };
            }
            const copy = { ...v };
            delete copy.url;
            delete copy.muxPlaybackId;
            delete copy.muxAssetId;
            delete copy.originalUrl;
            delete copy.vcdnHlsUrl;
            delete copy.vcdnEmbedUrl;
            delete copy.vcdnVideoId;
            if (sanitizedQuiz) {
              copy.quiz = sanitizedQuiz;
            }
            return copy;
          }),
          pdfs: (l.pdfs || []).map((p) => {
            const mp = (media && media.pdfs && p?.id) ? media.pdfs[p.id] : null;
            if (canAccessCourseMedia) {
              return mp?.fileUrl ? { ...p, fileUrl: mp.fileUrl } : p;
            }
            const copy = { ...p };
            delete copy.fileUrl;
            return copy;
          }),
          exams: (l.exams || [])
            .filter((ex) => ex && (!ex.id || !delExams.has(String(ex.id))))
            .map((ex) => sanitizeExamForCaller(ex, { canAccessCourseExams, isStaff, questionKeys })),
        })),
      };
    });
  };

  // 3. Platform Data (Enforces RLS & Role Separation + Single-Device Session + Strips Exam Answer Keys for Students)
  if (path.includes('/api/platform-data') || path === '/api/platform-data') {
    try {
      const authHeader = request.headers.get('Authorization');
      let callerUser = null;
      let staffCheck = { isStaff: false, role: 'student' };

      if (authHeader && authHeader.startsWith('Bearer ')) {
        const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
        if (!authRes.ok) return authRes.response;
        callerUser = authRes.user;
        staffCheck = authRes.staff;
      }

      const [coursesRes, settingsRes, examsRes, deletedDoc] = await Promise.all([
        serverSupabase.from('courses').select('id, catalog_data, updated_at'),
        serverSupabase.from('platform_store').select('data').eq('key', 'settings').maybeSingle(),
        serverSupabase.from('platform_store').select('data').eq('key', 'exams').maybeSingle(),
        readPlatformStoreDoc(serverSupabase, 'deleted_ids', {}),
      ]);
      if (coursesRes.error) throw new Error(coursesRes.error.message);

      let usersList = [];
      let enrolledCourseIds = [];
      const deletedUserSet = new Set(
        (Array.isArray(deletedDoc?.users) ? deletedDoc.users : []).map((v) => String(v || '').trim().toLowerCase()).filter(Boolean)
      );
      if (staffCheck.isStaff) {
        const [usersRes, subsRes, grantsRes] = await Promise.all([
          serverSupabase.from('platform_users').select('*'),
          serverSupabase.from('course_subscriptions').select('student_id, auth_uid, course_id, status').order('updated_at', { ascending: true }),
          serverSupabase.from('exam_attempt_grants').select('student_id, auth_uid, exam_id, extra_attempts'),
        ]);
        const subsByKey = new Map();
        if (!subsRes.error && Array.isArray(subsRes.data)) {
          for (const s of subsRes.data) {
            const keys = [s.student_id, s.auth_uid].filter(Boolean).map(String);
            for (const k of keys) {
              if (!subsByKey.has(k)) subsByKey.set(k, []);
              subsByKey.get(k).push(s);
            }
          }
        }
        const grantsByKey = new Map();
        if (!grantsRes.error && Array.isArray(grantsRes.data)) {
          for (const g of grantsRes.data) {
            const keys = [g.student_id, g.auth_uid].filter(Boolean).map(String);
            for (const k of keys) {
              if (!grantsByKey.has(k)) grantsByKey.set(k, {});
              const eid = String(g.exam_id || '');
              if (eid) grantsByKey.get(k)[eid] = Math.max(grantsByKey.get(k)[eid] || 0, Number(g.extra_attempts) || 0);
            }
          }
        }
        if (!usersRes.error && usersRes.data) {
          usersList = usersRes.data
            .map(normalizePlatformUserRow)
            .filter((u) => {
              if (!u) return false;
              const keys = [u.id, u.auth_uid, u.uid, u.email, normalizePhoneDigits(u.phone)].filter(Boolean).map((x) => String(x).toLowerCase());
              return !keys.some((k) => deletedUserSet.has(k));
            })
            .map((u) => {
              const set = new Set(Array.isArray(u.enrolledCourseIds) ? u.enrolledCourseIds.filter(Boolean) : []);
              for (const k of [u.id, u.auth_uid, u.uid].filter(Boolean).map(String)) {
                const rows = subsByKey.get(k) || [];
                for (const s of rows) {
                  if (s.status === 'active') set.add(String(s.course_id));
                  else if (s.status === 'revoked') set.delete(String(s.course_id));
                }
              }
              const mergedGrants = {};
              for (const k of [u.id, u.auth_uid, u.uid].filter(Boolean).map(String)) {
                const g = grantsByKey.get(k);
                if (g) {
                  for (const [eid, val] of Object.entries(g)) {
                    mergedGrants[eid] = Math.max(Number(mergedGrants[eid]) || 0, Number(val) || 0);
                  }
                }
              }
              return { ...u, enrolledCourseIds: Array.from(set), examAttemptGrants: mergedGrants };
            });
        }
      } else if (callerUser) {
        const phone = extractPhoneFromAuthUser(callerUser);
        const deleted = await isDeletedUserAccount(serverSupabase, { id: callerUser.id, authUid: callerUser.id, email: callerUser.email, phone });
        if (!deleted) {
          const ownRow = await findPlatformUserRow(serverSupabase, {
            id: callerUser.id,
            authUid: callerUser.id,
            email: callerUser.email,
            phone,
          });
          if (ownRow) {
            if (!ownRow.auth_uid && callerUser.id && isValidUuid(callerUser.id) && sbServiceKey) {
              void serverSupabase.from('platform_users').update({ auth_uid: callerUser.id }).eq('id', ownRow.id).then(() => {}, () => {});
            }
            const ownProfile = normalizePlatformUserRow(ownRow);
            if (ownProfile) {
              const [mergedEnrolled, mergedGrants] = await Promise.all([
                getStudentActiveSubscribedCourseIds(serverSupabase, {
                  studentId: ownRow.id,
                  authUid: callerUser.id,
                  rowEnrolled: ownProfile.enrolledCourseIds,
                }),
                getStudentExtraAttemptGrants(serverSupabase, {
                  studentId: ownRow.id,
                  authUid: callerUser.id,
                }),
              ]);
              ownProfile.enrolledCourseIds = mergedEnrolled;
              ownProfile.examAttemptGrants = mergedGrants;
              usersList = [ownProfile];
              enrolledCourseIds = mergedEnrolled;
            }
          }
        }
      }

      const mediaMap = new Map();
      if (callerUser || staffCheck.isStaff) {
        const mediaRes = await serverSupabase.from('protected_course_media').select('course_id, media_payload');
        if (!mediaRes.error && Array.isArray(mediaRes.data)) {
          for (const row of mediaRes.data) {
            if (row?.course_id && row?.media_payload) {
              mediaMap.set(row.course_id, row.media_payload);
            }
          }
        }
      }

      const rawCourses = coursesRes.data?.map((r) => r.catalog_data || r) || [];
      const safeCourses = transformCoursesForCaller({
        rawCourses,
        mediaMap,
        staffCheck,
        callerUser,
        enrolledCourseIds,
        deletedDoc,
      });
      const delExamSet = new Set((Array.isArray(deletedDoc?.exams) ? deletedDoc.exams : []).map(String));
      const safeStandaloneExams = staffCheck.isStaff && Array.isArray(examsRes.data?.data)
        ? examsRes.data.data.filter((ex) => ex && (!ex.id || !delExamSet.has(String(ex.id))))
        : [];

      return new Response(JSON.stringify({
        success: true,
        courses: safeCourses,
        users: usersList,
        settings: settingsRes.data?.data || null,
        exams: safeStandaloneExams,
      }), {
        headers: {
          'Content-Type': 'application/json',
          'Vary': 'Authorization',
          'Cache-Control': 'private, no-store',
          ...corsHeaders,
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل جلب بيانات المنصة' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // 4. Users Save Endpoint (Supports bulk array for staff + strict single-user self update)
  if (path === '/api/users/save' || path === '/api/users/save-single') {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
    }
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck } = authRes;

    try {
      const body = await request.json();
      const incomingList = Array.isArray(body.users)
        ? body.users
        : body.user
        ? [body.user]
        : [];

      if (incomingList.length === 0) {
        return new Response(JSON.stringify({ error: 'بيانات المستخدم مطلوبة' }), { status: 400, headers: corsHeaders });
      }

      if (!staffCheck.isStaff) {
        if (incomingList.length > 1) {
          return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تعديل بيانات مستخدمين آخرين.' }), { status: 403, headers: corsHeaders });
        }
        const targetUser = incomingList[0];
        const existingRow = await findPlatformUserRow(serverSupabase, {
          id: targetUser.id,
          authUid: user.id,
          email: user.email,
        });
        const ownsRecord =
          targetUser.id === user.id ||
          existingRow?.auth_uid === user.id ||
          (existingRow?.email && user.email && existingRow.email.toLowerCase() === user.email.toLowerCase());
        if (!ownsRecord) {
          return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تعديل بيانات مستخدم آخر.' }), { status: 403, headers: corsHeaders });
        }

        const prevRecord = existingRow ? normalizePlatformUserRow(existingRow) : null;
        const safeUserData = {
          ...targetUser,
          id: existingRow?.id || user.id,
          role: prevRecord?.role || 'student',
          isAssistant: prevRecord?.isAssistant,
          assistantSpecialty: prevRecord?.assistantSpecialty,
          walletBalance: prevRecord?.walletBalance ?? 0,
          enrolledCourseIds: prevRecord?.enrolledCourseIds || [],
          examAttemptGrants: prevRecord?.examAttemptGrants || {},
        };
        const dbRecord = buildPlatformUserDbRecord(safeUserData, existingRow, user.id);
        const upsertRes = await serverSupabase.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
        if (upsertRes.error) {
          return new Response(JSON.stringify({ success: false, error: upsertRes.error.message }), { status: 500, headers: corsHeaders });
        }
        return new Response(JSON.stringify({ success: true, user: dbRecord.profile_data }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }

      // Staff batch / single save: use service_role when available, otherwise user-scoped staff client
      const staffDb = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token) || serverSupabase);
      const existingAllRes = await staffDb.from('platform_users').select('id, auth_uid, email, phone, name, role, status, wallet_balance, enrolled_course_ids, profile_data');
      const existingById = new Map();
      const existingByEmail = new Map();
      const existingByPhone = new Map();
      if (Array.isArray(existingAllRes.data)) {
        for (const r of existingAllRes.data) {
          if (r?.id) existingById.set(String(r.id), r);
          if (r?.auth_uid) existingById.set(String(r.auth_uid), r);
          if (r?.email) existingByEmail.set(String(r.email).trim().toLowerCase(), r);
          const norm = normalizePhoneDigits(r?.phone);
          if (norm.length >= 10) existingByPhone.set(norm, r);
        }
      }

      const recordsToUpsert = [];
      const subscriptionSyncOps = [];
      const nowIso = new Date().toISOString();
      for (const u of incomingList) {
        if (!u || !u.id) continue;
        const cleanEmail = String(u.email || '').trim().toLowerCase();
        const normPh = normalizePhoneDigits(u.phone);
        const existingRow =
          existingById.get(String(u.id)) ||
          (u.uid ? existingById.get(String(u.uid)) : null) ||
          (cleanEmail ? existingByEmail.get(cleanEmail) : null) ||
          (normPh.length >= 10 ? existingByPhone.get(normPh) : null) ||
          null;
        const sanitizedUser = { ...u };
        sanitizedUser.name = resolvePreferredPersonName(sanitizedUser.name, sanitizedUser, existingRow?.name, existingRow?.profile_data?.name);
        if (staffCheck.role !== 'admin') {
          // غير الأدمن ميقدرش يغيّر دور أي حساب — الدور بيفضل زي ما هو في الداتابيز
          sanitizedUser.role = existingRow?.role || 'student';
          sanitizedUser.isAssistant = existingRow?.profile_data?.isAssistant;
        }
        const prevEnrolledSet = new Set(Array.isArray(existingRow?.enrolled_course_ids) ? existingRow.enrolled_course_ids.map(String) : []);
        if (existingRow) {
          const prevNorm = normalizePlatformUserRow(existingRow);
          const liveTok = String(prevNorm?.current_session_token || prevNorm?.activeSessionId || '').trim();
          const incomingTok = String(sanitizedUser.current_session_token || sanitizedUser.activeSessionId || '').trim();
          const prevLoginTs = prevNorm?.lastLoginAt ? Date.parse(String(prevNorm.lastLoginAt)) || 0 : 0;
          const incomingLoginTs = sanitizedUser.lastLoginAt ? Date.parse(String(sanitizedUser.lastLoginAt)) || 0 : 0;
          const incomingLogoutTs = sanitizedUser.lastLogoutAt ? Date.parse(String(sanitizedUser.lastLogoutAt)) || 0 : 0;
          const isExplicitNewLogout = Boolean(!incomingTok && incomingLogoutTs && incomingLogoutTs >= prevLoginTs);
          if (!isExplicitNewLogout && liveTok && liveTok !== incomingTok && prevLoginTs >= incomingLoginTs) {
            sanitizedUser.current_session_token = liveTok;
            sanitizedUser.activeSessionId = liveTok;
            sanitizedUser.isOnline = prevNorm?.isOnline ?? sanitizedUser.isOnline;
            sanitizedUser.lastLoginAt = prevNorm?.lastLoginAt || sanitizedUser.lastLoginAt;
          }
        }
        const rec = buildPlatformUserDbRecord(sanitizedUser, existingRow, null);
        recordsToUpsert.push(rec);

        if (Array.isArray(u.enrolledCourseIds)) {
          const nextEnrolledSet = new Set(rec.enrolled_course_ids.map(String));
          for (const cid of nextEnrolledSet) {
            if (!prevEnrolledSet.has(cid)) {
              subscriptionSyncOps.push({
                id: makeDeterministicId('sub', rec.id, cid),
                student_id: rec.id,
                ...(rec.auth_uid ? { auth_uid: rec.auth_uid } : {}),
                course_id: cid,
                method: 'admin_manual',
                amount: 0,
                status: 'active',
                activated_by: user.id,
                updated_at: nowIso,
              });
            }
          }
          for (const cid of prevEnrolledSet) {
            if (!nextEnrolledSet.has(cid)) {
              subscriptionSyncOps.push({
                id: makeDeterministicId('sub', rec.id, cid),
                student_id: rec.id,
                ...(rec.auth_uid ? { auth_uid: rec.auth_uid } : {}),
                course_id: cid,
                method: 'admin_revoke',
                amount: 0,
                status: 'revoked',
                activated_by: user.id,
                updated_at: nowIso,
              });
            }
          }
        }
      }

      if (recordsToUpsert.length > 0) {
        const upsertRes = await staffDb.from('platform_users').upsert(recordsToUpsert, { onConflict: 'id' });
        if (upsertRes.error) {
          return new Response(JSON.stringify({ success: false, error: upsertRes.error.message }), { status: 500, headers: corsHeaders });
        }
      }
      if (subscriptionSyncOps.length > 0) {
        try {
          await staffDb.from('course_subscriptions').upsert(subscriptionSyncOps, { onConflict: 'student_id,course_id' });
        } catch {}
      }

      return new Response(JSON.stringify({
        success: true,
        count: recordsToUpsert.length,
        user: recordsToUpsert[0]?.profile_data || null,
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل حفظ بيانات المستخدم' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // 4b. Course Enrollment Status Endpoint
  const enrollStatusMatch = path.match(/^\/api\/courses\/([^/]+)\/enrollment-status$/);
  if (enrollStatusMatch && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck } = authRes;
    try {
      const courseId = decodeURIComponent(enrollStatusMatch[1]);
      const requestedStudentId = url.searchParams.get('studentId') || user.id;
      const requestedPhone = url.searchParams.get('studentPhone') || '';
      const effectiveId = staffCheck.isStaff ? requestedStudentId : user.id;

      const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
      const catalog = courseRes.data?.catalog_data || {};
      const authoritativePrice = Math.max(0, Number(catalog.price || 0));

      const row = await findPlatformUserRow(serverSupabase, {
        id: effectiveId,
        authUid: staffCheck.isStaff ? undefined : user.id,
        email: staffCheck.isStaff ? undefined : user.email,
        phone: requestedPhone,
      });
      const normUser = normalizePlatformUserRow(row);
      const enrolledCourseIds = await getStudentActiveSubscribedCourseIds(serverSupabase, {
        studentId: row?.id || normUser?.id || effectiveId,
        authUid: staffCheck.isStaff ? row?.auth_uid : user.id,
        rowEnrolled: Array.isArray(normUser?.enrolledCourseIds) ? normUser.enrolledCourseIds : [],
      });
      const isEnrolledInDb = enrolledCourseIds.includes(courseId);
      const walletBalance = normUser ? Number(normUser.walletBalance || 0) : null;

      return new Response(JSON.stringify({
        success: true,
        courseId,
        authoritative: Boolean(sbServiceKey),
        authoritativePrice,
        isCourseFree: authoritativePrice === 0,
        isEnrolledInDb,
        enrolledCourseIds,
        walletBalance,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'فشل التحقق من حالة الاشتراك.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // 5. Secure Course Subscription / Enrollment Endpoint (Wallet, Purchase Card, Free/100% Coupon)
  if (path.includes('/api/courses/subscribe-db') || path === '/api/courses/subscribe-db') {
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: corsHeaders });
    }
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, token: authToken, staff: staffCheck } = authRes;

    try {
      const body = await request.json();
      const { courseId, studentId, studentPhone, method, couponCode, purchaseCardCode } = body;
      if (!courseId) {
        return new Response(JSON.stringify({ error: 'معرف الكورس مطلوب.' }), { status: 400, headers: corsHeaders });
      }

      const effectiveStudentId = studentId || user.id;
      const existingRow = await findPlatformUserRow(serverSupabase, {
        id: effectiveStudentId,
        authUid: staffCheck.isStaff ? undefined : user.id,
        email: staffCheck.isStaff ? undefined : user.email,
        phone: studentPhone,
      });

      const userEmailLower = String(user.email || '').trim().toLowerCase();
      const userEmailPhone = userEmailLower.endsWith('@al-motafalsifa.edu')
        ? userEmailLower.split('@')[0].replace(/\D/g, '')
        : '';
      const cleanReqPhone = String(studentPhone || '').replace(/\D/g, '');
      const cleanRowPhone = String(existingRow?.phone || '').replace(/\D/g, '');
      const isSelf =
        user.id === effectiveStudentId ||
        existingRow?.auth_uid === user.id ||
        (existingRow?.email && userEmailLower && existingRow.email.toLowerCase() === userEmailLower) ||
        (userEmailPhone && (userEmailPhone === cleanReqPhone || userEmailPhone === cleanRowPhone));

      if (!staffCheck.isStaff && !isSelf) {
        return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تفعيل اشتراك لحساب طالب آخر.' }), { status: 403, headers: corsHeaders });
      }

      const userSupabase = createUserScopedSupabase(sbUrl, sbAnonKey, authToken) || serverSupabase;
      const writeDb = sbServiceKey ? serverSupabase : userSupabase;

      const ensureStudentRowExists = async () => {
        if (existingRow) return existingRow;
        const newRowId = String(effectiveStudentId || user.id);
        const extracted = extractRegistrationFields({ ...(body || {}), user_metadata: user.user_metadata || {} });
        const realName = resolvePreferredPersonName(body.studentName, extracted.name, user.user_metadata);
        const newRecord = buildPlatformUserDbRecord({
          ...extracted,
          id: newRowId,
          uid: isSelf ? user.id : undefined,
          email: user.email || `${newRowId}@al-motafalsifa.edu`,
          phone: studentPhone || extracted.phone || extractPhoneFromAuthUser(user) || '',
          name: realName,
          role: 'student',
          status: 'active',
          walletBalance: 0,
          enrolledCourseIds: [],
          registeredAt: new Date().toISOString().split('T')[0],
        }, null, isSelf ? user.id : null);
        await writeDb.from('platform_users').upsert(newRecord, { onConflict: 'id' });
        return newRecord;
      };

      // Method A: Wallet balance (atomic RPC with service_role subscription mirror + fallback)
      if (method === 'wallet_balance') {
        if (existingRow && !existingRow.auth_uid && isSelf && sbServiceKey && isValidUuid(user.id)) {
          await serverSupabase.from('platform_users').update({ auth_uid: user.id }).eq('id', existingRow.id);
        }
        const rpcRes = await userSupabase.rpc('enroll_with_wallet', { p_course_id: courseId });
        if (!rpcRes.error && rpcRes.data?.success) {
          const updatedRow = await findPlatformUserRow(serverSupabase, {
            id: existingRow?.id || effectiveStudentId,
            authUid: user.id,
            email: user.email,
          });
          const coursePriceRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
          const coursePrice = Math.max(0, Number(coursePriceRes.data?.catalog_data?.price || 0));
          const subSync = await upsertCourseSubscription(writeDb, {
            studentRow: updatedRow || existingRow,
            courseId,
            method: 'wallet_balance',
            amount: coursePrice,
            authUid: isSelf ? user.id : null,
          });
          const enrolledIds = subSync.ok ? subSync.enrolledCourseIds : (rpcRes.data.enrolledCourseIds || []);
          const updatedUser = subSync.ok ? subSync.updatedUser : normalizePlatformUserRow(updatedRow);
          return new Response(JSON.stringify({
            success: true,
            method: 'wallet_balance',
            newBalance: rpcRes.data.newBalance,
            enrolledCourseIds: enrolledIds,
            updatedUser,
            message: '🎉 تم خصم قيمة الكورس من رصيد المحفظة وتفعيل الكورس بنجاح!',
          }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
        }

        // Service-role fallback if RPC didn't exist or user row wasn't linked via auth_uid
        if (sbServiceKey && existingRow) {
          const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
          if (!courseRes.data) {
            return new Response(JSON.stringify({ error: 'الكورس غير موجود.' }), { status: 404, headers: corsHeaders });
          }
          const price = Math.max(0, Number(courseRes.data.catalog_data?.price || 0));
          const norm = normalizePlatformUserRow(existingRow);
          const already = await getStudentActiveSubscribedCourseIds(serverSupabase, {
            studentId: existingRow.id,
            authUid: isSelf ? user.id : existingRow.auth_uid,
            rowEnrolled: norm.enrolledCourseIds,
          });
          if (already.includes(courseId)) {
            return new Response(JSON.stringify({
              success: true,
              method: 'wallet_balance',
              alreadyEnrolled: true,
              newBalance: norm.walletBalance,
              enrolledCourseIds: already,
              updatedUser: norm,
              message: 'الكورس مفعل بالفعل في حسابك.',
            }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
          }
          if (Number(norm.walletBalance || 0) < price) {
            return new Response(JSON.stringify({ error: 'رصيد محفظتك غير كافٍ للاشتراك في هذا الكورس.' }), { status: 400, headers: corsHeaders });
          }
          const newBalance = Number(norm.walletBalance || 0) - price;
          const nextEnrolled = Array.from(new Set([...already, courseId]));
          const dbRec = buildPlatformUserDbRecord({ ...norm, walletBalance: newBalance, enrolledCourseIds: nextEnrolled }, existingRow, isSelf ? user.id : null);
          const saveRes = await serverSupabase.from('platform_users').upsert(dbRec, { onConflict: 'id' });
          if (saveRes.error) {
            return new Response(JSON.stringify({ error: saveRes.error.message || 'فشل تحديث الرصيد.' }), { status: 500, headers: corsHeaders });
          }
          const subSync = await upsertCourseSubscription(serverSupabase, {
            studentRow: dbRec,
            studentObj: { ...norm, walletBalance: newBalance, enrolledCourseIds: nextEnrolled },
            courseId,
            method: 'wallet_balance',
            amount: price,
            authUid: isSelf ? user.id : existingRow.auth_uid,
          });
          if (!subSync.ok) {
            return new Response(JSON.stringify({ error: subSync.error }), { status: 500, headers: corsHeaders });
          }
          return new Response(JSON.stringify({
            success: true,
            method: 'wallet_balance',
            newBalance,
            enrolledCourseIds: subSync.enrolledCourseIds,
            updatedUser: subSync.updatedUser,
            message: '🎉 تم خصم قيمة الكورس من رصيد المحفظة وتفعيل الكورس بنجاح!',
          }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
        }

        return new Response(JSON.stringify({ error: rpcRes.error?.message || rpcRes.data?.error || 'فشل الاشتراك من رصيد المحفظة.' }), { status: 400, headers: corsHeaders });
      }

      // Method B: Course purchase card / activation code
      if (method === 'purchase_card') {
        const cleanCardCode = String(purchaseCardCode || '').trim().toUpperCase();
        if (!cleanCardCode) {
          return new Response(JSON.stringify({ error: 'الرجاء إدخال كود كارت شراء الكورس أولاً.' }), { status: 400, headers: corsHeaders });
        }
        if (existingRow && !existingRow.auth_uid && isSelf && sbServiceKey && isValidUuid(user.id)) {
          await serverSupabase.from('platform_users').update({ auth_uid: user.id }).eq('id', existingRow.id);
        }
        const rpcRes = await userSupabase.rpc('redeem_course_access_code', {
          p_code: cleanCardCode,
          p_course_id: courseId,
        });
        if (!rpcRes.error && rpcRes.data?.success) {
          const updatedRow = await findPlatformUserRow(serverSupabase, {
            id: existingRow?.id || effectiveStudentId,
            authUid: user.id,
            email: user.email,
          });
          const subSync = await upsertCourseSubscription(writeDb, {
            studentRow: updatedRow || existingRow,
            courseId,
            method: 'access_code',
            referenceCode: cleanCardCode,
            authUid: isSelf ? user.id : null,
          });
          return new Response(JSON.stringify({
            success: true,
            method: 'purchase_card',
            enrolledCourseIds: subSync.ok ? subSync.enrolledCourseIds : rpcRes.data.enrolledCourseIds,
            updatedUser: subSync.ok ? subSync.updatedUser : normalizePlatformUserRow(updatedRow),
            message: `🎉 تم التحقق من كارت شراء الكورس (${cleanCardCode}) وتفعيل الكورس في حسابك بنجاح!`,
          }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
        }

        // Service-role fallback if codes live in access_codes table or platform_store
        if (sbServiceKey) {
          const codeRes = await serverSupabase.from('access_codes').select('*').ilike('code', cleanCardCode).maybeSingle();
          if (codeRes.data) {
            if (codeRes.data.is_used) {
              return new Response(JSON.stringify({ error: 'هذا الكارت تم استخدامه وتفعيله مسبقاً.' }), { status: 400, headers: corsHeaders });
            }
            if (codeRes.data.course_id && codeRes.data.course_id !== '*' && codeRes.data.course_id !== courseId) {
              return new Response(JSON.stringify({ error: 'هذا الكود مخصص لكورس آخر.' }), { status: 400, headers: corsHeaders });
            }
            const resolvedExistingRow = await ensureStudentRowExists();
            const normUser = normalizePlatformUserRow(resolvedExistingRow);
            const codePrice = Math.max(0, Number(codeRes.data.payload?.price || 0));

            const codeUpdate = await serverSupabase.from('access_codes').update({
              is_used: true,
              used_by: normUser.id,
              payload: { ...(codeRes.data.payload || {}), isUsed: true, usedByStudentId: normUser.id, usedByStudentName: normUser.name, usedAt: new Date().toISOString() },
              updated_at: new Date().toISOString(),
            }).eq('code', codeRes.data.code);
            if (codeUpdate.error) {
              return new Response(JSON.stringify({ error: 'تعذر تحديث حالة الكود في قاعدة البيانات.' }), { status: 500, headers: corsHeaders });
            }

            const subSync = await upsertCourseSubscription(serverSupabase, {
              studentRow: resolvedExistingRow,
              studentObj: normUser,
              courseId,
              method: 'access_code',
              amount: codePrice,
              referenceCode: cleanCardCode,
              authUid: isSelf ? user.id : null,
            });
            if (!subSync.ok) {
              return new Response(JSON.stringify({ error: subSync.error }), { status: 500, headers: corsHeaders });
            }
            return new Response(JSON.stringify({
              success: true,
              method: 'purchase_card',
              enrolledCourseIds: subSync.enrolledCourseIds,
              updatedUser: subSync.updatedUser,
              message: `🎉 تم التحقق من كارت شراء الكورس (${cleanCardCode}) وتفعيل الكورس فوراً!`,
            }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
          }

          const storeCodesList = await readPlatformStoreDoc(serverSupabase, 'access_codes', []);
          const codesArr = Array.isArray(storeCodesList) ? storeCodesList : [];
          const foundIdx = codesArr.findIndex((c) => c && String(c.code || '').trim().toUpperCase() === cleanCardCode);
          if (foundIdx !== -1) {
            const matchedCode = codesArr[foundIdx];
            if (matchedCode.isUsed) {
              return new Response(JSON.stringify({ error: 'هذا الكارت تم استخدامه وتفعيله مسبقاً.' }), { status: 400, headers: corsHeaders });
            }
            if (matchedCode.courseId && matchedCode.courseId !== '*' && matchedCode.courseId !== courseId) {
              return new Response(JSON.stringify({ error: 'هذا الكود مخصص لكورس آخر.' }), { status: 400, headers: corsHeaders });
            }
            const resolvedExistingRow = await ensureStudentRowExists();
            const normUser = normalizePlatformUserRow(resolvedExistingRow);
            codesArr[foundIdx] = {
              ...matchedCode,
              isUsed: true,
              usedByStudentId: normUser.id,
              usedByStudentName: normUser.name,
              usedAt: new Date().toISOString(),
            };
            await writePlatformStoreDoc(serverSupabase, 'access_codes', codesArr);

            const subSync = await upsertCourseSubscription(serverSupabase, {
              studentRow: resolvedExistingRow,
              studentObj: normUser,
              courseId,
              method: 'access_code',
              amount: Math.max(0, Number(matchedCode.price || 0)),
              referenceCode: cleanCardCode,
              authUid: isSelf ? user.id : null,
            });
            if (!subSync.ok) {
              return new Response(JSON.stringify({ error: subSync.error }), { status: 500, headers: corsHeaders });
            }
            return new Response(JSON.stringify({
              success: true,
              method: 'purchase_card',
              enrolledCourseIds: subSync.enrolledCourseIds,
              updatedUser: subSync.updatedUser,
              message: `🎉 تم التحقق من كارت شراء الكورس (${cleanCardCode}) وتفعيل الكورس فوراً!`,
            }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
          }
        }

        return new Response(JSON.stringify({
          error: rpcRes.data?.error || rpcRes.error?.message || 'كود كارت شراء الكورس غير صحيح أو تم استخدامه مسبقاً.',
        }), { status: 400, headers: corsHeaders });
      }

      // Method C: Free course, validated 100% coupon, or staff activation
      // SECURITY: Verify price / coupon / staff authorization BEFORE creating or mutating any user row!
      const courseRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
      if (!courseRes.data && !staffCheck.isStaff) {
        return new Response(JSON.stringify({ error: 'الكورس غير موجود.' }), { status: 404, headers: corsHeaders });
      }
      const courseCatalog = courseRes.data?.catalog_data || {};
      let serverFinalAmount = Math.max(0, Number(courseCatalog.price || 0));

      if (couponCode && String(couponCode).trim()) {
        const cleanCoupon = String(couponCode).trim().toUpperCase();
        const couponsList = await readPlatformStoreDoc(serverSupabase, 'coupons', []);
        const matchedCoupon = (Array.isArray(couponsList) ? couponsList : []).find(
          (c) => String(c?.code || '').trim().toUpperCase() === cleanCoupon && c?.isActive !== false
        );
        if (matchedCoupon) {
          if (matchedCoupon.discountType === 'percentage') {
            serverFinalAmount = Math.max(0, Math.round(serverFinalAmount - (serverFinalAmount * Number(matchedCoupon.discountValue || 0)) / 100));
          } else {
            serverFinalAmount = Math.max(0, serverFinalAmount - Number(matchedCoupon.discountValue || 0));
          }
        }
      }

      if (serverFinalAmount > 0 && !staffCheck.isStaff) {
        return new Response(JSON.stringify({
          error: `لا يمكن فتح الكورس مجاناً لأن المبلغ المطلوب هو ${serverFinalAmount} ج.م.`,
        }), { status: 403, headers: corsHeaders });
      }

      const resolvedExistingRow = await ensureStudentRowExists();
      const subSync = await upsertCourseSubscription(writeDb, {
        studentRow: resolvedExistingRow,
        courseId,
        method: staffCheck.isStaff ? 'admin_manual' : (couponCode ? 'coupon_100' : 'free'),
        amount: staffCheck.isStaff ? Number(courseCatalog.price || 0) : 0,
        activatedBy: staffCheck.isStaff ? user.id : null,
        referenceCode: couponCode ? String(couponCode).trim().toUpperCase() : null,
        authUid: isSelf ? user.id : resolvedExistingRow?.auth_uid,
      });
      if (!subSync.ok) {
        return new Response(JSON.stringify({ success: false, error: subSync.error }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({
        success: true,
        enrolledCourseIds: subSync.enrolledCourseIds,
        updatedUser: subSync.updatedUser,
        message: '🎉 تم تفعيل الاشتراك في الكورس وحفظه نهائياً في قاعدة البيانات!',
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

  // 5b. Admin / Staff Course Subscription Grant & Revoke (Direct Service Role persistence)
  if ((path === '/api/admin/subscriptions/grant' || path === '/api/admin/subscriptions/revoke') && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح: صلاحية الإدارة مطلوبة.' }), { status: 403, headers: corsHeaders });
    }
    try {
      const body = await request.json().catch(() => ({}));
      const { studentId, courseId, amount, studentPhone, studentEmail } = body;
      if (!studentId || !courseId) {
        return new Response(JSON.stringify({ error: 'معرف الطالب ومعرف الكورس مطلوبان.' }), { status: 400, headers: corsHeaders });
      }
      const staffDb = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token) || serverSupabase);
      const studentRow = await findPlatformUserRow(staffDb, {
        id: studentId,
        email: studentEmail,
        phone: studentPhone,
      });
      if (!studentRow) {
        return new Response(JSON.stringify({ error: 'لم يتم العثور على حساب الطالب في قاعدة البيانات.' }), { status: 404, headers: corsHeaders });
      }
      if (path.endsWith('/grant')) {
        const courseRes = await staffDb.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
        const resolvedAmount = amount !== undefined ? Math.max(0, Number(amount) || 0) : Math.max(0, Number(courseRes.data?.catalog_data?.price || 0));
        const res = await upsertCourseSubscription(staffDb, {
          studentRow,
          courseId,
          method: 'admin_manual',
          amount: resolvedAmount,
          activatedBy: authRes.user.id,
          authUid: studentRow.auth_uid,
        });
        if (!res.ok) {
          return new Response(JSON.stringify({ success: false, error: res.error }), { status: 500, headers: corsHeaders });
        }
        return new Response(JSON.stringify({
          success: true,
          enrolledCourseIds: res.enrolledCourseIds,
          user: res.updatedUser,
          message: 'تم تفعيل الكورس للطالب وحفظه نهائياً في قاعدة البيانات.',
        }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      } else {
        const res = await revokeCourseSubscription(staffDb, {
          studentRow,
          courseId,
          authUid: studentRow.auth_uid,
        });
        if (!res.ok) {
          return new Response(JSON.stringify({ success: false, error: res.error }), { status: 500, headers: corsHeaders });
        }
        return new Response(JSON.stringify({
          success: true,
          enrolledCourseIds: res.enrolledCourseIds,
          user: res.updatedUser,
          message: 'تم إلغاء اشتراك الطالب في الكورس نهائياً.',
        }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل تعديل الاشتراك.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 5c. Permanent User Deletion (Deletes from Supabase Auth + ALL tables + deleted_ids)
  const deleteUserMatch = path.match(/^\/api\/users\/([^/]+)$/);
  if ((deleteUserMatch && request.method === 'DELETE') || (path === '/api/admin/delete-user' && request.method === 'POST')) {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff } = authRes;
    if (!staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح: صلاحية الإدارة مطلوبة.' }), { status: 403, headers: corsHeaders });
    }
    if (!sbServiceKey) {
      return new Response(JSON.stringify({
        success: false,
        error: 'تعذر حذف الحساب نهائياً لأن مفتاح مفتاح الصلاحية غير مضبوط في إعدادات الخادم.',
      }), { status: 503, headers: corsHeaders });
    }
    try {
      const body = request.method === 'POST' ? await request.json().catch(() => ({})) : await request.json().catch(() => ({}));
      const targetId = decodeURIComponent(deleteUserMatch ? deleteUserMatch[1] : String(body?.userId || body?.id || '')).trim();
      if (!targetId) {
        return new Response(JSON.stringify({ error: 'معرف المستخدم مطلوب.' }), { status: 400, headers: corsHeaders });
      }
      if (targetId === user.id || targetId === authRes.normUser?.id) {
        return new Response(JSON.stringify({ error: 'لا يمكنك حذف حسابك الشخصي أثناء تسجيل الدخول.' }), { status: 400, headers: corsHeaders });
      }
      const targetRow = await findPlatformUserRow(serverSupabase, {
        id: targetId,
        authUid: body?.authUid || url.searchParams.get('authUid') || undefined,
        email: body?.email || url.searchParams.get('email') || undefined,
        phone: body?.phone || url.searchParams.get('phone') || undefined,
      });
      if (!targetRow) {
        return new Response(JSON.stringify({ error: 'المستخدم غير موجود في قاعدة البيانات.' }), {
          status: 404,
          headers: corsHeaders,
        });
      }
      const targetRole = String(targetRow?.role || 'student').toLowerCase();
      if (staff.role !== 'admin') {
        const isTeacherDeletingAssistant = staff.role === 'teacher' && (targetRole === 'assistant' || targetRow?.profile_data?.isAssistant === true);
        if (!isTeacherDeletingAssistant) {
          return new Response(JSON.stringify({ error: 'صلاحية غير كافية: حذف حسابات الطلاب مخصص للإدارة فقط.' }), { status: 403, headers: corsHeaders });
        }
      } else if (targetRole === 'admin') {
        return new Response(JSON.stringify({ error: 'لا يمكن حذف حساب مدير نظام آخر من هذه الواجهة.' }), { status: 403, headers: corsHeaders });
      }

      const targetEmail = String(targetRow?.email || body?.email || url.searchParams.get('email') || '').trim().toLowerCase();
      const targetPhone = normalizePhoneDigits(targetRow?.phone || body?.phone || url.searchParams.get('phone') || '');
      const rowId = String(targetRow?.id || targetId);

      // Resolve Supabase Auth UUID
      let resolvedAuthUid = isValidUuid(targetRow?.auth_uid)
        ? targetRow.auth_uid
        : (isValidUuid(body?.authUid) ? body.authUid : (isValidUuid(targetId) ? targetId : null));

      if (!resolvedAuthUid && targetEmail) {
        try {
          const listRes = await serverSupabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const authMatch = (listRes?.data?.users || []).find(
            (u) => String(u?.email || '').trim().toLowerCase() === targetEmail
          );
          if (authMatch?.id) resolvedAuthUid = authMatch.id;
        } catch {}
      }

      // Delete dependent records first
      const idVariants = Array.from(new Set([rowId, targetId, resolvedAuthUid].filter(Boolean)));
      for (const vid of idVariants) {
        try { await serverSupabase.from('course_subscriptions').delete().eq('student_id', vid); } catch {}
        try { await serverSupabase.from('exam_attempt_grants').delete().eq('student_id', vid); } catch {}
        try { await serverSupabase.from('exam_submissions').delete().eq('student_id', vid); } catch {}
      }
      if (resolvedAuthUid) {
        try { await serverSupabase.from('course_subscriptions').delete().eq('auth_uid', resolvedAuthUid); } catch {}
        try { await serverSupabase.from('exam_attempt_grants').delete().eq('auth_uid', resolvedAuthUid); } catch {}
      }

      // Delete from platform_users
      const delRowRes = await serverSupabase.from('platform_users').delete().in('id', idVariants);
      if (delRowRes.error) {
        return new Response(JSON.stringify({ success: false, error: delRowRes.error.message || 'فشل حذف بيانات الطالب من الجدول.' }), { status: 500, headers: corsHeaders });
      }
      if (resolvedAuthUid) {
        try { await serverSupabase.from('platform_users').delete().eq('auth_uid', resolvedAuthUid); } catch {}
      }

      // Delete permanently from Supabase Authentication
      let authDeleted = false;
      if (resolvedAuthUid) {
        const authDelRes = await serverSupabase.auth.admin.deleteUser(resolvedAuthUid);
        if (authDelRes?.error && !/not found|404/i.test(String(authDelRes.error.message || ''))) {
          return new Response(JSON.stringify({
            success: false,
            error: `تم حذف بيانات الطالب لكن تعذر حذفه من نظام المصادقة: ${authDelRes.error.message}`,
          }), { status: 500, headers: corsHeaders });
        }
        authDeleted = true;
      }

      // Record identifiers in deleted_ids so deleted accounts can never be auto-recreated on login
      await recordDeletedUserIdentifiers(serverSupabase, [rowId, targetId, resolvedAuthUid, targetEmail, targetPhone]);

      return new Response(JSON.stringify({
        success: true,
        deletedUserId: rowId,
        deletedAuthUid: resolvedAuthUid,
        authDeleted,
        message: 'تم حذف حساب الطالب نهائياً من قاعدة البيانات ونظام المصادقة.',
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل حذف حساب الطالب.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 5d. Complete Signup Profile (Persists real registration data via Service Role immediately)
  if (path === '/api/auth/complete-signup' && request.method === 'POST') {
    try {
      const body = await request.json().catch(() => ({}));
      const authHeader = request.headers.get('Authorization') || '';
      let authUser = null;
      let callerToken = '';
      let verifiedViaAdminLookup = false;

      if (authHeader.startsWith('Bearer ')) {
        const auth = await verifyAuthUser(request, publicSupabase);
        if (auth.user) {
          authUser = auth.user;
          callerToken = auth.token;
        }
      }

      if (!authUser) {
        // Pending email confirmation flow: strictly verify via Supabase Admin getUserById + email match + recent creation
        const rawAuthId = String(body?.authUserId || '').trim();
        const rawEmail = String(body?.email || '').trim().toLowerCase();
        if (!sbServiceKey || !isValidUuid(rawAuthId) || !rawEmail) {
          return new Response(JSON.stringify({ success: false, error: 'تعذر التحقق من هوية الحساب الجديد.' }), { status: 401, headers: corsHeaders });
        }
        const lookup = await serverSupabase.auth.admin.getUserById(rawAuthId);
        const found = lookup?.data?.user;
        if (!found || String(found.email || '').trim().toLowerCase() !== rawEmail) {
          return new Response(JSON.stringify({ success: false, error: 'بيانات الحساب غير متطابقة.' }), { status: 401, headers: corsHeaders });
        }
        const createdMs = Date.parse(found.created_at || '');
        if (!createdMs || Date.now() - createdMs > 15 * 60 * 1000) {
          return new Response(JSON.stringify({ success: false, error: 'انتهت مهلة استكمال التسجيل. يرجى تسجيل الدخول.' }), { status: 403, headers: corsHeaders });
        }
        authUser = found;
        verifiedViaAdminLookup = true;
      }

      const writeDb = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, callerToken) || serverSupabase);
      const existingRow = await findPlatformUserRow(writeDb, {
        id: authUser.id,
        authUid: authUser.id,
        email: authUser.email,
      });

      // Never allow unauthenticated admin-lookup path to overwrite an already-populated existing user
      if (verifiedViaAdminLookup && existingRow && !isPlaceholderPersonName(existingRow.name)) {
        return new Response(JSON.stringify({ success: true, user: normalizePlatformUserRow(existingRow) }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }

      // Extract strictly verified registration fields (for unauthenticated confirmation path, use authUser.user_metadata only)
      const extracted = verifiedViaAdminLookup
        ? extractRegistrationFields({ user_metadata: authUser.user_metadata || {}, email: authUser.email })
        : extractRegistrationFields({ ...(body?.profile || body || {}), user_metadata: authUser.user_metadata || {}, email: authUser.email });

      const cleanPhone = normalizePhoneDigits(extracted.phone || extractPhoneFromAuthUser(authUser));
      const cleanEmail = String(authUser.email || extracted.email || '').trim().toLowerCase();
      const staff = await isUserStaff(writeDb, authUser.id, cleanEmail, cleanPhone);
      const prevNorm = existingRow ? normalizePlatformUserRow(existingRow) : null;
      const realName = resolvePreferredPersonName(
        extracted.name,
        extracted,
        authUser.user_metadata,
        prevNorm?.name,
        prevNorm
      );

      const profilePayload = {
        ...extracted,
        id: existingRow?.id || authUser.id,
        uid: authUser.id,
        auth_uid: authUser.id,
        email: cleanEmail,
        phone: cleanPhone || prevNorm?.phone || '',
        name: realName,
        role: prevNorm?.role || (staff.isStaff ? staff.role : 'student'),
        status: prevNorm?.status || 'active',
        walletBalance: prevNorm?.walletBalance ?? 0,
        enrolledCourseIds: prevNorm?.enrolledCourseIds || [],
        registeredAt: prevNorm?.registeredAt || new Date().toISOString().split('T')[0],
      };

      const dbRecord = buildPlatformUserDbRecord(profilePayload, existingRow, authUser.id);
      const saveRes = await writeDb.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
      if (saveRes.error) {
        return new Response(JSON.stringify({ success: false, error: saveRes.error.message || 'فشل حفظ بيانات الحساب.' }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({ success: true, user: dbRecord.profile_data }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل حفظ بيانات التسجيل.' }), { status: 500, headers: corsHeaders });
    }
  }

  // بوابة ولي الأمر: تتحقق إن رقم الطالب ورقم ولي الأمر مربوطين بنفس الصف — قراءة فقط، بدون أي كتابة
  if (path === '/api/auth/parent-login' && request.method === 'POST') {
    try {
      if (!serverSupabase) {
        return new Response(JSON.stringify({ success: false, verified: false, error: 'خدمة الحسابات غير مهيأة على الخادم.' }), { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      const body = await request.json().catch(() => ({}));
      const parentDigits = String(body?.parentPhone || '').replace(/\D/g, '');
      const studentDigits = String(body?.studentPhone || '').replace(/\D/g, '');
      if (parentDigits.length < 9 || studentDigits.length < 9) {
        return new Response(JSON.stringify({ success: false, verified: false, error: 'لازم تدخل رقم الطالب ورقم ولي الأمر (9 أرقام على الأقل لكل واحد).' }), { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      const last9 = (v) => String(v || '').replace(/\D/g, '').slice(-9);
      const parentTail = last9(parentDigits);
      const studentTail = last9(studentDigits);
      const { data: rows, error: rowsErr } = await serverSupabase
        .from('platform_users')
        .select('id, auth_uid, name, phone, role, status, profile_data');
      if (rowsErr) throw rowsErr;
      const matched = (rows || []).find((u) => {
        const p = u.profile_data && typeof u.profile_data === 'object' ? u.profile_data : {};
        const role = String(u.role || p.role || 'student').toLowerCase();
        if (role !== 'student') return false;
        if (last9(u.phone || p.phone) !== studentTail) return false;
        return [p.parentPhone, p.fatherPhone, p.motherPhone].some((v) => last9(v) === parentTail);
      });
      if (!matched) {
        return new Response(JSON.stringify({ success: false, verified: false, error: 'الرقمين مش مربوطين بنفس حساب الطالب. تأكد من رقم الطالب ورقم ولي الأمر المسجلين في الاستمارة.' }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      const prof = matched.profile_data && typeof matched.profile_data === 'object' ? matched.profile_data : {};
      const student = {
        id: matched.id,
        name: matched.name || prof.name || '',
        phone: matched.phone || prof.phone || '',
        schoolYear: prof.schoolYear || '',
        governorate: prof.governorate || '',
        status: matched.status || prof.status || 'active',
        enrolledCourseIds: Array.isArray(prof.enrolledCourseIds) ? prof.enrolledCourseIds : [],
      };
      const parentUser = {
        id: `parent-${parentTail}`,
        name: `ولي أمر الطالب (${student.name || 'طالب المتفلسفة'})`,
        phone: parentDigits,
        parentPhone: parentDigits,
        role: 'parent',
        status: 'active',
        schoolYear: student.schoolYear,
        guardianVerified: true,
        linkedStudentId: student.id,
        linkedStudents: [student],
        registeredAt: new Date().toISOString().split('T')[0],
      };
      return new Response(JSON.stringify({ success: true, verified: true, user: parentUser, linkedStudents: [student] }), { status: 200, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, verified: false, error: err?.message || 'تعذر التحقق من بيانات ولي الأمر حالياً.' }), { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
  }

  // 5e. Authoritative Current User Profile Endpoint
  if (path === '/api/auth/me' && request.method === 'GET') {
    const auth = await verifyAuthUser(request, publicSupabase);
    if (auth.error || !auth.user) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'غير مصرح.' }), { status: 401, headers: corsHeaders });
    }
    try {
      const phone = extractPhoneFromAuthUser(auth.user);
      const dbClient = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, auth.token) || serverSupabase);
      const lookupIdentity = {
        id: auth.user.id,
        authUid: auth.user.id,
        email: auth.user.email,
        phone,
      };
      const [deleted, row] = await Promise.all([
        isDeletedUserAccount(serverSupabase, lookupIdentity),
        findPlatformUserRow(dbClient, lookupIdentity),
      ]);
      if (deleted) {
        return new Response(JSON.stringify({
          success: false,
          code: 'ACCOUNT_DELETED',
          forceLogout: true,
          error: 'تم حذف هذا الحساب نهائياً من المنصة.',
        }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      if (!row) {
        return new Response(JSON.stringify({ success: false, notFound: true, user: null }), {
          status: 404,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const norm = normalizePlatformUserRow(row);
      const [enrolledCourseIds, examAttemptGrants] = await Promise.all([
        getStudentActiveSubscribedCourseIds(dbClient, {
          studentId: row.id,
          authUid: auth.user.id,
          rowEnrolled: norm.enrolledCourseIds,
        }),
        getStudentExtraAttemptGrants(dbClient, {
          studentId: row.id,
          authUid: auth.user.id,
        }),
      ]);
      norm.enrolledCourseIds = enrolledCourseIds;
      norm.examAttemptGrants = examAttemptGrants;
      return new Response(JSON.stringify({ success: true, user: norm }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل تحميل بيانات الحساب.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 6. Single-Session & Live Online Status Endpoints
  if (path === '/api/auth/register-session' && request.method === 'POST') {
    const { user, token: authToken, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: authErr || 'غير مصرح.' }), { status: 401, headers: corsHeaders });
    }
    try {
      const dbClient = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authToken) || serverSupabase);
      const body = await request.json();
      const { userId, phone, deviceId, deviceName, deviceFingerprint } = body || {};
      const cleanFp = String(deviceFingerprint || request.headers.get('x-device-fingerprint') || '').trim();
      const cleanPhone = normalizePhoneDigits(phone || extractPhoneFromAuthUser(user));
      const [staffCheck, existingRow, isDeleted] = await Promise.all([
        isUserStaff(dbClient, user.id, user.email, cleanPhone),
        findPlatformUserRow(dbClient, {
          id: userId || user.id,
          authUid: user.id,
          email: user.email,
          phone: cleanPhone,
        }),
        isDeletedUserAccount(dbClient, {
          id: userId || user.id,
          authUid: user.id,
          email: user.email,
          phone: cleanPhone,
        }),
      ]);
      if (isDeleted && !staffCheck.isStaff) {
        return new Response(JSON.stringify({
          success: false,
          code: 'ACCOUNT_DELETED',
          forceLogout: true,
          error: 'تم حذف هذا الحساب نهائياً من المنصة.',
        }), { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      const ownsRow = !existingRow || existingRow.id === user.id || existingRow.auth_uid === user.id ||
        (existingRow.email && user.email && existingRow.email.toLowerCase() === user.email.toLowerCase());
      if (!staffCheck.isStaff && !ownsRow) {
        return new Response(JSON.stringify({ error: 'غير مصرح بتعديل جلسة مستخدم آخر.' }), { status: 403, headers: corsHeaders });
      }

      const extracted = extractRegistrationFields({ ...(body || {}), user_metadata: user.user_metadata || {}, email: user.email });
      const realIncomingName = resolvePreferredPersonName(extracted.name, extracted, user.user_metadata, body?.name);
      const normBase = existingRow
        ? {
            ...extracted,
            ...normalizePlatformUserRow(existingRow),
            name: resolvePreferredPersonName(existingRow.name, existingRow.profile_data?.name, realIncomingName, extracted),
          }
        : {
            ...extracted,
            id: String(userId || user.id),
            uid: user.id,
            auth_uid: user.id,
            email: user.email || '',
            phone: cleanPhone || extracted.phone || '',
            name: !isPlaceholderPersonName(realIncomingName) ? realIncomingName : (cleanPhone ? `طالب (${cleanPhone})` : 'طالب مسجل'),
            role: staffCheck.isStaff ? staffCheck.role : 'student',
            status: 'active',
            enrolledCourseIds: [],
            examAttemptGrants: {},
            walletBalance: 0,
            registeredAt: new Date().toISOString().split('T')[0],
            platform: 'al_motafalsifa',
          };

      // Merge authoritative course_subscriptions and exam_attempt_grants
      const [mergedEnrolled, mergedGrants] = await Promise.all([
        getStudentActiveSubscribedCourseIds(dbClient, {
          studentId: normBase.id,
          authUid: user.id,
          rowEnrolled: normBase.enrolledCourseIds,
        }),
        getStudentExtraAttemptGrants(dbClient, {
          studentId: normBase.id,
          authUid: user.id,
        }),
      ]);
      normBase.enrolledCourseIds = mergedEnrolled;
      normBase.examAttemptGrants = mergedGrants;

      const bindingEval = deviceId
        ? evaluateStudentDeviceBinding(normBase, deviceId, deviceName)
        : { allowed: true, updatedUser: normBase };

      // Accept a valid UUID provided by the authenticated owner (including reused localStorage
      // tokens on the same device/browser) so client and DB stay synchronized without false FORCE_LOGOUT.
      const rawClientToken = String(body?.current_session_token || body?.activeSessionId || '').trim();
      const isValidUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawClientToken);
      const nextToken = isValidUuid ? rawClientToken : crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const updatedProfile = {
        ...bindingEval.updatedUser,
        enrolledCourseIds: mergedEnrolled,
        examAttemptGrants: mergedGrants,
        current_session_token: nextToken,
        activeSessionId: nextToken,
        ...(cleanFp ? { device_fingerprint: cleanFp } : {}),
        isOnline: true,
        lastLoginAt: nowIso,
        lastActiveAt: nowIso,
        lastSeenAt: nowIso,
        updatedAt: nowIso,
      };
      const dbRecord = buildPlatformUserDbRecord(updatedProfile, existingRow, user.id);
      await dbClient.from('platform_users').upsert(dbRecord, { onConflict: 'id' });

      if (!staffCheck.isStaff && authToken) {
        fetch(`${sbUrl}/auth/v1/logout?scope=others`, {
          method: 'POST',
          headers: {
            apikey: sbAnonKey,
            Authorization: `Bearer ${authToken}`,
          },
        }).catch(() => {});
      }
      return new Response(JSON.stringify({
        success: true,
        activeSessionId: nextToken,
        current_session_token: nextToken,
        user: dbRecord.profile_data,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'Failed to register session' }), { status: 500, headers: corsHeaders });
    }
  }

  const checkSessionMatch = path.match(/^\/api\/auth\/check-session\/([^/]+)$/);
  if (checkSessionMatch && request.method === 'GET') {
    const { user, token: authToken, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: authErr || 'غير مصرح.' }), { status: 401, headers: corsHeaders });
    }
    try {
      const dbClient = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authToken) || serverSupabase);
      const paramUserId = decodeURIComponent(checkSessionMatch[1]);
      const clientSessionId = String(request.headers.get('x-session-token') || url.searchParams.get('sessionId') || '').trim();
      const claimedRole = String(url.searchParams.get('role') || '').trim().toLowerCase();
      const staffCheck = await isUserStaff(dbClient, user.id, user.email);
      const row = await findPlatformUserRow(dbClient, {
        id: paramUserId,
        authUid: staffCheck.isStaff ? undefined : user.id,
        email: staffCheck.isStaff ? url.searchParams.get('email') || undefined : user.email,
        phone: url.searchParams.get('phone') || undefined,
      });
      if (!staffCheck.isStaff && row && row.id !== user.id && row.auth_uid !== user.id &&
          !(row.email && user.email && row.email.toLowerCase() === user.email.toLowerCase())) {
        return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
      }
      const norm = normalizePlatformUserRow(row);
      const actualRole = staffCheck.isStaff ? staffCheck.role : (norm?.role || 'student');
      const activeSessionId = String(norm?.current_session_token || norm?.activeSessionId || '').trim() || null;
      const isStudent = actualRole === 'student' && !staffCheck.isStaff;
      const isStaffClaim = claimedRole === 'admin' || claimedRole === 'teacher' || claimedRole === 'assistant';
      const roleTampered = isStaffClaim && !staffCheck.isStaff;
      // Pure server session-token verification (never reject on hardware/browser fingerprint)
      const tokenMismatch = isStudent && Boolean(activeSessionId && (!clientSessionId || activeSessionId !== clientSessionId));
      const noActiveSession = isStudent && Boolean(!activeSessionId && clientSessionId && norm?.lastLogoutAt);
      const explicitlyTerminated = noActiveSession && Boolean(norm?.lastLogoutAt);
      const sessionKilled = tokenMismatch || noActiveSession || roleTampered;

      if (sessionKilled && !roleTampered) {
        const killMsg = explicitlyTerminated ? 'تم إنهاء جلستك من قِبل الإدارة.' : 'تم تسجيل الدخول من جهاز آخر';
        return new Response(JSON.stringify({
          success: false,
          code: 'FORCE_LOGOUT',
          forceLogout: true,
          sessionKilled: true,
          activeSessionId,
          current_session_token: activeSessionId,
          actualRole,
          roleTampered: false,
          error: killMsg,
          message: killMsg,
        }), { status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }

      return new Response(JSON.stringify({
        success: true,
        activeSessionId,
        current_session_token: activeSessionId,
        actualRole,
        roleTampered,
        sessionKilled: roleTampered,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'Failed to check session' }), { status: 500, headers: corsHeaders });
    }
  }

  if (path === '/api/auth/validate-session' && request.method === 'POST') {
    const { user, token: authToken, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ valid: false, error: authErr || 'غير مصرح.' }), { status: 401, headers: corsHeaders });
    }
    try {
      const dbClient = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authToken) || serverSupabase);
      const body = await request.json().catch(() => ({}));
      const clientToken = String(body.current_session_token || body.sessionId || request.headers.get('x-session-token') || '').trim();
      const staffCheck = await isUserStaff(dbClient, user.id, user.email);
      const row = await findPlatformUserRow(dbClient, {
        id: body.userId || user.id,
        authUid: staffCheck.isStaff ? undefined : user.id,
        email: user.email,
        phone: body.phone,
      });
      const norm = normalizePlatformUserRow(row);
      const serverSession = String(norm?.current_session_token || norm?.activeSessionId || '').trim();
      const tokenMismatch = !staffCheck.isStaff && Boolean(serverSession && (!clientToken || serverSession !== clientToken));
      if (tokenMismatch) {
        return new Response(JSON.stringify({
          valid: false,
          sessionKilled: true,
          forceLogout: true,
          code: 'FORCE_LOGOUT',
          error: 'تم تسجيل الدخول من جهاز آخر',
          activeSessionId: serverSession,
        }), { status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      return new Response(JSON.stringify({
        valid: true,
        activeSessionId: serverSession || clientToken,
        current_session_token: serverSession || clientToken,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ valid: false, error: err?.message }), { status: 500, headers: corsHeaders });
    }
  }

  if (path === '/api/auth/heartbeat' && request.method === 'POST') {
    const { user, token: authToken, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ success: false, error: 'سجل الدخول من جديد' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    try {
      const dbClient = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authToken) || serverSupabase);
      const body = await request.json().catch(() => ({}));
      const clientToken = String(body.sessionToken || request.headers.get('x-session-token') || '').trim();
      const nextOnline = body.isOnline !== false;
      const [staffCheck, row] = await Promise.all([
        isUserStaff(dbClient, user.id, user.email),
        findPlatformUserRow(dbClient, {
          id: body.userId || user.id,
          authUid: user.id,
          email: user.email,
        }),
      ]);
      if (row) {
        const norm = normalizePlatformUserRow(row);
        const serverSession = String(norm?.current_session_token || norm?.activeSessionId || '').trim();
        const tokenMismatch = !staffCheck.isStaff && Boolean(serverSession && (!clientToken || serverSession !== clientToken));
        if (tokenMismatch) {
          return new Response(JSON.stringify({
            success: false,
            skipped: true,
            isOnline: nextOnline,
          }), { status: 200, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
        }
        const nowIso = new Date().toISOString();
        const updatedProfile = {
          ...norm,
          isOnline: nextOnline,
          lastSeenAt: nowIso,
          ...(nextOnline ? { lastActiveAt: nowIso } : {}),
          updatedAt: nowIso,
        };
        const dbRecord = buildPlatformUserDbRecord(updatedProfile, row, user.id);
        await dbClient.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
      }
      return new Response(JSON.stringify({ success: true, isOnline: nextOnline }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'Heartbeat failed' }), { status: 500, headers: corsHeaders });
    }
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    const { user, token: authToken, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    try {
      const dbClient = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authToken) || serverSupabase);
      const body = await request.json().catch(() => ({}));
      const row = await findPlatformUserRow(dbClient, {
        id: body.userId || user.id,
        authUid: user.id,
        email: user.email,
      });
      if (row) {
        const norm = normalizePlatformUserRow(row);
        const clientSessionToken = String(
          body.current_session_token ||
            body.activeSessionId ||
            request.headers.get('x-session-token') ||
            request.headers.get('x-session-id') ||
            ''
        ).trim();
        const currentSessionToken = String(norm?.current_session_token || norm?.activeSessionId || '').trim();
        // Ignore a delayed or tokenless logout from an evicted device; only the active
        // session is allowed to clear the authoritative server-side token.
        if (currentSessionToken && (!clientSessionToken || currentSessionToken !== clientSessionToken)) {
          return new Response(JSON.stringify({ success: true, ignoredStaleLogout: true }), {
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          });
        }
        const nowIso = new Date().toISOString();
        const updatedProfile = {
          ...norm,
          isOnline: false,
          activeSessionId: '',
          current_session_token: '',
          lastSeenAt: nowIso,
          lastLogoutAt: nowIso,
          updatedAt: nowIso,
        };
        const dbRecord = buildPlatformUserDbRecord(updatedProfile, row, user.id);
        await dbClient.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch {
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  if ((path === '/api/admin/reset-student-device' || path === '/api/admin/terminate-student-session') && request.method === 'POST') {
    const { user, error: authErr } = await verifyAuthUser(request, publicSupabase);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: authErr || 'غير مصرح.' }), { status: 401, headers: corsHeaders });
    }
    try {
      const staffCheck = await isUserStaff(serverSupabase, user.id, user.email);
      if (staffCheck.role !== 'admin') {
        return new Response(JSON.stringify({ error: 'صلاحية غير كافية: هذا الإجراء مخصص لإدارة المنصة فقط.' }), { status: 403, headers: corsHeaders });
      }
      const body = await request.json().catch(() => ({}));
      const studentId = String(body.studentId || '').trim();
      if (!studentId) {
        return new Response(JSON.stringify({ error: 'معرّف الطالب مطلوب.' }), { status: 400, headers: corsHeaders });
      }
      const row = await findPlatformUserRow(serverSupabase, {
        id: studentId,
        phone: studentId,
      });
      if (!row) {
        return new Response(JSON.stringify({ error: 'لم يتم العثور على حساب الطالب.' }), { status: 404, headers: corsHeaders });
      }
      const norm = normalizePlatformUserRow(row);
      const nowIso = new Date().toISOString();
      const isReset = path === '/api/admin/reset-student-device';
      const updatedProfile = {
        ...norm,
        ...(isReset
          ? {
              currentDeviceId: '',
              currentDeviceName: '',
              device_fingerprint: '',
              deviceChangesHistory: [],
            }
          : {}),
        activeSessionId: '',
        current_session_token: '',
        isOnline: false,
        lastSeenAt: nowIso,
        lastLogoutAt: nowIso,
        updatedAt: nowIso,
      };
      const dbRecord = buildPlatformUserDbRecord(updatedProfile, row, row.auth_uid || null);
      const saveRes = await serverSupabase.from('platform_users').upsert(dbRecord, { onConflict: 'id' });
      if (saveRes.error) {
        return new Response(JSON.stringify({ success: false, error: saveRes.error.message }), { status: 500, headers: corsHeaders });
      }
      return new Response(JSON.stringify({
        success: true,
        user: dbRecord.profile_data,
        message: isReset
          ? `تمت إعادة ضبط اقتران جهاز الطالب (${norm?.name || norm?.phone}) بنجاح.`
          : `تم إنهاء جلسة الطالب (${norm?.name || norm?.phone}) وتسجيل خروجه فوراً.`,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'فشل تنفيذ الإجراء' }), { status: 500, headers: corsHeaders });
    }
  }

  // 7. Submissions Endpoints (Cloudflare Pages parity for Admin & Teacher reports)
  if (path === '/api/submissions' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck } = authRes;
    try {
      const map = new Map();
      const ownStudentIds = Array.from(
        new Set([user.id, authRes.normUser?.id, authRes.userRow?.id, authRes.userRow?.auth_uid].filter(Boolean).map(String))
      );
      const examDb = sbServiceKey ? serverSupabase : createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token);
      if (examDb) {
        const subRowsRes = staffCheck.isStaff
          ? await examDb.from('exam_submissions').select('*').order('created_at', { ascending: false }).limit(1000)
          : await examDb.from('exam_submissions').select('*').in('student_id', ownStudentIds).order('created_at', { ascending: false });
        if (Array.isArray(subRowsRes.data)) {
          for (const r of subRowsRes.data) {
            const payload = r.payload && typeof r.payload === 'object' ? r.payload : {};
            const createdIso = String(r.submitted_at || r.created_at || payload.submittedAtIso || payload.createdAt || '');
            const totalScore = Number(payload.totalScore ?? payload.score ?? r.score ?? 0);
            const maxScore = Number(payload.maxScore ?? r.max_score ?? 100);
            const percentage = Number(payload.percentage ?? r.percentage ?? (maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0));
            const item = {
              ...payload,
              id: r.id,
              submissionId: payload.submissionId || r.id,
              studentId: String(r.student_id || payload.studentId || ''),
              courseId: String(r.course_id || payload.courseId || ''),
              examId: String(r.exam_id || payload.examId || ''),
              attemptNumber: Math.max(1, Number(r.attempt_number || payload.attemptNumber) || 1),
              totalScore,
              score: totalScore,
              maxScore,
              percentage,
              passed: typeof payload.passed === 'boolean' ? payload.passed : Boolean(r.passed),
              submittedAt: payload.submittedAt || createdIso,
              submittedAtIso: createdIso,
              createdAt: createdIso,
              mcqAnswers: payload.mcqAnswers || {},
              essayAnswers: payload.essayAnswers || {},
              isSubmitted: payload.isSubmitted ?? true,
            };
            map.set(String(item.submissionId || item.id), item);
          }
        }
      }
      const storeRes = await serverSupabase.from('platform_store').select('data').eq('key', 'submissions').maybeSingle();
      const storeList = Array.isArray(storeRes.data?.data) ? storeRes.data.data : [];
      for (const s of storeList) {
        if (!s) continue;
        if (!staffCheck.isStaff && !ownStudentIds.includes(String(s.studentId || ''))) continue;
        const sid = String(s.submissionId || s.id || '');
        if (sid && !map.has(sid)) {
          const createdIso = String(s.submittedAtIso || s.createdAt || (s.submittedAt && !isNaN(Date.parse(s.submittedAt)) ? new Date(s.submittedAt).toISOString() : ''));
          map.set(sid, {
            ...s,
            attemptNumber: Math.max(1, Number(s.attemptNumber) || 1),
            submittedAtIso: createdIso,
            createdAt: createdIso,
          });
        }
      }
      const parseSubTs = (item) => {
        const raw = item?.submittedAtIso || item?.createdAt || item?.submittedAt || '';
        const t = Date.parse(String(raw));
        return Number.isFinite(t) ? t : 0;
      };
      const sorted = Array.from(map.values()).sort((a, b) => {
        const diff = parseSubTs(b) - parseSubTs(a);
        if (diff !== 0) return diff;
        return (Number(b.attemptNumber) || 0) - (Number(a.attemptNumber) || 0);
      });
      return new Response(JSON.stringify({ success: true, submissions: sorted }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch {
      return new Response(JSON.stringify({ success: true, submissions: [] }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  if (path === '/api/submissions/save' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck } = authRes;
    try {
      const body = await request.json().catch(() => ({}));
      const incoming = Array.isArray(body.submissions) ? body.submissions : [];
      const ownStudentIds = Array.from(
        new Set([user.id, authRes.normUser?.id, authRes.userRow?.id].filter(Boolean).map(String))
      );
      const canonicalStudentId = String(authRes.normUser?.id || authRes.userRow?.id || user.id);
      const allowed = staffCheck.isStaff
        ? incoming
        : incoming.filter((s) => s && (!s.studentId || ownStudentIds.includes(String(s.studentId))));
      const examDb = sbServiceKey ? serverSupabase : createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token);
      if (allowed.length > 0 && examDb) {
        const fullRows = [];
        const minimalRows = [];
        for (const s of allowed) {
          if (!s || !(s.submissionId || s.id)) continue;
          const sid = String(s.submissionId || s.id);
          const ownerId = staffCheck.isStaff ? String(s.studentId || user.id) : canonicalStudentId;
          const attemptNum = Math.max(1, Number(s.attemptNumber) || 1);
          const submittedIso = String(s.submittedAtIso || s.createdAt || new Date().toISOString());
          const totalScore = Number(s.totalScore ?? s.score ?? 0);
          const maxScore = Number(s.maxScore ?? 100);
          const percentage = Number(s.percentage ?? (maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0));
          const payload = { ...s, id: sid, submissionId: sid, studentId: ownerId, attemptNumber: attemptNum, submittedAtIso: submittedIso };
          fullRows.push({
            id: sid,
            student_id: ownerId,
            course_id: s.courseId || null,
            exam_id: s.examId || null,
            attempt_number: attemptNum,
            score: totalScore,
            max_score: maxScore,
            percentage,
            passed: Boolean(s.passed),
            submitted_at: submittedIso,
            payload,
          });
          minimalRows.push({
            id: sid,
            student_id: ownerId,
            course_id: s.courseId || null,
            exam_id: s.examId || null,
            payload,
          });
        }
        if (fullRows.length > 0) {
          // Staff may update rows (e.g. essay grading); students are strictly insert-only and can never overwrite prior attempts
          const opts = staffCheck.isStaff ? { onConflict: 'id' } : { onConflict: 'id', ignoreDuplicates: true };
          let saveRes = await examDb.from('exam_submissions').upsert(fullRows, opts);
          if (saveRes.error && /column .* does not exist/i.test(String(saveRes.error.message || ''))) {
            saveRes = await examDb.from('exam_submissions').upsert(minimalRows, opts);
          }
          if (saveRes?.error) {
            return new Response(JSON.stringify({ success: false, error: saveRes.error.message || 'فشل حفظ التسليمات في قاعدة البيانات.' }), {
              status: 500,
              headers: { 'Content-Type': 'application/json', ...corsHeaders },
            });
          }
        }
      }
      return new Response(JSON.stringify({ success: true, count: allowed.length }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch {
      return new Response(JSON.stringify({ error: 'فشل حفظ التسليمات.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 7b. Course Save & Delete Endpoints (Cloudflare Pages parity for Teacher & Admin)
  if (path === '/api/courses/save' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck } = authRes;
    if (!staffCheck.isStaff) {
      return new Response(JSON.stringify({ error: 'صلاحية غير كافية: هذا الإجراء مخصص للمعلمين والإدارة فقط.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    try {
      const body = await request.json().catch(() => ({}));
      const incomingCourses = Array.isArray(body.courses) ? body.courses : [];
      if (incomingCourses.length === 0) {
        return new Response(JSON.stringify({ error: 'بيانات الكورسات غير صالحة.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }

      const mediaRes = await serverSupabase.from('protected_course_media').select('course_id, media_payload');
      const mediaMap = new Map();
      if (!mediaRes.error && Array.isArray(mediaRes.data)) {
        for (const row of mediaRes.data) {
          if (row?.course_id && row?.media_payload) {
            mediaMap.set(row.course_id, row.media_payload);
          }
        }
      }

      const validCourses = incomingCourses.filter((c) => c?.id && !c._isCatalogSummary);
      const saveTasks = validCourses.map(async (course) => {
        const prevMedia = mediaMap.get(course.id) || { videos: {}, pdfs: {}, questionKeys: {} };
        const prevVideos = prevMedia.videos || {};
        const prevPdfs = prevMedia.pdfs || {};
        const prevQuestionKeys = prevMedia.questionKeys || {};
        const nextMedia = {
          videos: {},
          pdfs: {},
          questionKeys: {},
        };

        const sanitizeExamAndCollectKeys = (ex) => {
          if (!ex || typeof ex !== 'object') return ex;
          return {
            ...ex,
            questions: (ex.questions || []).map((q) => {
              if (q?.id) {
                const prevQ = prevQuestionKeys[q.id] || {};
                const hasOptIdx = typeof q.correctOptionIndex === 'number';
                const resolvedOptIdx = hasOptIdx
                  ? q.correctOptionIndex
                  : (typeof prevQ.correctOptionIndex === 'number' ? prevQ.correctOptionIndex : undefined);
                const resolvedModelAnswer = q.modelAnswer || prevQ.modelAnswer || '';
                const resolvedModelImage = q.modelAnswerImage || prevQ.modelAnswerImage;
                nextMedia.questionKeys[q.id] = {
                  ...(typeof resolvedOptIdx === 'number' ? { correctOptionIndex: resolvedOptIdx } : {}),
                  ...(resolvedModelAnswer ? { modelAnswer: resolvedModelAnswer } : {}),
                  ...(resolvedModelImage ? { modelAnswerImage: resolvedModelImage } : {}),
                };
              }
              return {
                ...q,
                correctOptionIndex: undefined,
                modelAnswer: '',
                modelAnswerImage: undefined,
              };
            }),
          };
        };

        const catalogLessons = (course.lessons || []).map((l) => ({
          ...l,
          videos: (l.videos || []).map((v) => {
            const prevVid = v?.id ? (prevVideos[v.id] || {}) : {};
            const candidateUrl = String(v?.originalUrl || v?.url || '').trim();
            const muxMatch = candidateUrl.match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
            const isExplicitNonMuxUrl =
              Boolean(candidateUrl) &&
              Boolean(v?.sourceType) &&
              v.sourceType !== 'mux' &&
              !candidateUrl.includes('stream.mux.com');
            const muxPlaybackId = isExplicitNonMuxUrl
              ? ''
              : (v?.muxPlaybackId || muxMatch?.[1] || (!candidateUrl ? prevVid.muxPlaybackId : '') || '');
            const isAgora =
              v?.sourceType === 'agora' ||
              Boolean(v?.agoraChannel || (!isExplicitNonMuxUrl && !candidateUrl && prevVid.agoraChannel)) ||
              candidateUrl.startsWith('agora://');
            const effectiveSourceType = muxPlaybackId
              ? 'mux'
              : isAgora
              ? 'agora'
              : (v?.sourceType || prevVid.sourceType || '');
            if (v?.id) {
              nextMedia.videos[v.id] = {
                id: v.id,
                title: v.title || '',
                url:
                  v.url ||
                  (!isExplicitNonMuxUrl ? prevVid.url : '') ||
                  (muxPlaybackId ? `https://stream.mux.com/${muxPlaybackId}.m3u8` : ''),
                originalUrl:
                  v.originalUrl || (!isExplicitNonMuxUrl ? prevVid.originalUrl : undefined) || undefined,
                sourceType: effectiveSourceType || 'mux',
                ...(isAgora && (v.agoraChannel || prevVid.agoraChannel)
                  ? { agoraChannel: v.agoraChannel || prevVid.agoraChannel }
                  : {}),
                muxPlaybackId,
                muxAssetId: isExplicitNonMuxUrl
                  ? ''
                  : (v.muxAssetId || (!candidateUrl ? prevVid.muxAssetId : '') || ''),
                vcdnHlsUrl: v.vcdnHlsUrl || (!candidateUrl ? prevVid.vcdnHlsUrl : '') || '',
                vcdnEmbedUrl: v.vcdnEmbedUrl || (!candidateUrl ? prevVid.vcdnEmbedUrl : '') || '',
                vcdnVideoId: v.vcdnVideoId || (!candidateUrl ? prevVid.vcdnVideoId : '') || '',
              };
            }
            return {
              ...v,
              ...(effectiveSourceType ? { sourceType: effectiveSourceType } : {}),
              muxPlaybackId: undefined,
              muxAssetId: undefined,
              url: '',
              originalUrl: undefined,
              vcdnHlsUrl: undefined,
              vcdnEmbedUrl: undefined,
              vcdnVideoId: undefined,
              ...(v.quiz ? { quiz: sanitizeExamAndCollectKeys(v.quiz) } : {}),
            };
          }),
          pdfs: (l.pdfs || []).map((p) => {
            if (p?.id) {
              const prevPdf = prevPdfs[p.id] || {};
              nextMedia.pdfs[p.id] = {
                fileUrl: p.fileUrl || prevPdf.fileUrl || '',
              };
            }
            return {
              ...p,
              fileUrl: '',
            };
          }),
          exams: (l.exams || []).map(sanitizeExamAndCollectKeys),
        }));

        const { accessCode: _ac, _isCatalogSummary: _sum, ...restCourse } = course;
        const cleanCourseExams = (course.exams || []).map(sanitizeExamAndCollectKeys);
        const videosCount = catalogLessons.reduce((sum, l) => sum + (l?.videos?.length || 0), 0);
        const pdfsCount = catalogLessons.reduce((sum, l) => sum + (l?.pdfs?.length || 0), 0);
        const examsCount = cleanCourseExams.length + catalogLessons.reduce((sum, l) => sum + (l?.exams?.length || 0), 0);
        const catalogCourse = {
          ...restCourse,
          lessons: catalogLessons,
          exams: cleanCourseExams,
          lessonsCount: catalogLessons.length,
          videosCount,
          pdfsCount,
          examsCount,
        };

        const nowIso = new Date().toISOString();
        const [courseUpsert, mediaUpsert] = await Promise.all([
          serverSupabase.from('courses').upsert({
            id: String(course.id),
            catalog_data: catalogCourse,
            updated_at: nowIso,
          }, { onConflict: 'id' }),
          serverSupabase.from('protected_course_media').upsert({
            course_id: String(course.id),
            media_payload: nextMedia,
            updated_at: nowIso,
          }, { onConflict: 'course_id' }),
        ]);
        if (courseUpsert?.error) {
          throw new Error(`تعذر حفظ الكورس في قاعدة البيانات: ${courseUpsert.error.message || 'خطأ غير معروف'}`);
        }
        if (mediaUpsert?.error) {
          throw new Error(`تعذر حفظ ملفات ووسائط الكورس: ${mediaUpsert.error.message || 'خطأ غير معروف'}`);
        }
      });

      await Promise.all(saveTasks);

      return new Response(JSON.stringify({ success: true, count: incomingCourses.length, courses: incomingCourses }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'فشل حفظ الكورسات.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  if (path === '/api/courses/upload-pdf' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { staff: staffCheck } = authRes;
    if (!staffCheck.isStaff) {
      return new Response(JSON.stringify({ success: false, error: 'صلاحية غير كافية لرفع الملفات.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    try {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string') {
        return new Response(JSON.stringify({ success: false, error: 'لم يتم استلام ملف PDF' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const origName = String(file.name || '').toLowerCase();
      const mime = String(file.type || '').toLowerCase();
      if (!origName.endsWith('.pdf') && !mime.includes('pdf')) {
        return new Response(JSON.stringify({ success: false, error: 'يرجى اختيار ملف بصيغة PDF فقط' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      if (bytes.length === 0 || bytes.length > 25 * 1024 * 1024) {
        return new Response(JSON.stringify({ success: false, error: 'حجم الملف يتجاوز الحد المسموح (25 ميجابايت).' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const safeFileName = `pdf_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.pdf`;
      const storagePath = `course_pdfs/${safeFileName}`;
      let fileUrl = '';
      for (const bucket of ['course-materials', 'live-materials', 'public', 'uploads']) {
        try {
          const up = await serverSupabase.storage.from(bucket).upload(storagePath, bytes, {
            contentType: 'application/pdf',
            upsert: true,
          });
          if (!up.error) {
            const pub = serverSupabase.storage.from(bucket).getPublicUrl(storagePath);
            if (pub?.data?.publicUrl) {
              fileUrl = pub.data.publicUrl;
              break;
            }
          }
        } catch {}
      }
      if (!fileUrl) {
        return new Response(JSON.stringify({
          success: false,
          error: 'تعذر رفع ملف الـ PDF للتخزين السحابي. يرجى وضع رابط مباشر للملف أو إعداد Storage Bucket باسم course-materials.',
        }), {
          status: 503,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      return new Response(JSON.stringify({
        success: true,
        fileName: safeFileName,
        fileUrl,
        sizeBytes: bytes.length,
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل رفع ملف الـ PDF' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  const courseDeleteMatch = path.match(/^\/api\/courses\/([^/]+)$/);
  if (courseDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { staff: staffCheck } = authRes;
    if (!staffCheck.isStaff) {
      return new Response(JSON.stringify({ error: 'صلاحية غير كافية.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const courseId = decodeURIComponent(courseDeleteMatch[1]);
    try {
      const [mediaRes, courseRes] = await Promise.all([
        serverSupabase.from('protected_course_media').select('media_payload').eq('course_id', courseId).maybeSingle(),
        serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle(),
      ]);
      const targets = new Map();
      const addTarget = (obj) => {
        if (!obj || typeof obj !== 'object') return;
        const assetId = String(obj.muxAssetId || '').trim();
        const playbackId = String(obj.muxPlaybackId || extractMuxPlaybackIdFromString(obj.originalUrl || obj.url || '') || '').trim();
        if (!assetId && !playbackId) return;
        const key = `${assetId}::${playbackId}`;
        if (!targets.has(key)) targets.set(key, { assetId, playbackId });
      };
      const mediaVideos = mediaRes?.data?.media_payload?.videos || {};
      for (const v of Object.values(mediaVideos)) addTarget(v);
      for (const l of courseRes?.data?.catalog_data?.lessons || []) {
        for (const v of l?.videos || []) addTarget(v);
      }
      if (targets.size > 0) {
        await Promise.allSettled(
          Array.from(targets.values()).map((t) => deleteMuxAssetByTarget(t))
        );
      }
    } catch {}
    await serverSupabase.from('courses').delete().eq('id', courseId);
    await serverSupabase.from('protected_course_media').delete().eq('course_id', courseId);
    try {
      const delDoc = (await readPlatformStoreDoc(serverSupabase, 'deleted_ids', {})) || {};
      const nextDelCourses = Array.from(new Set([...(Array.isArray(delDoc.courses) ? delDoc.courses : []), courseId]));
      await serverSupabase.from('platform_store').upsert({
        key: 'deleted_ids',
        data: { ...delDoc, courses: nextDelCourses },
        updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });
    } catch {}
    return new Response(JSON.stringify({ success: true, deletedCourseId: courseId }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 7c. Student-safe course PDF hydration (strictly checks enrollment; NEVER exposes raw video URLs or exam keys)
  const studentMediaMatch = path.match(/^\/api\/courses\/([^/]+)\/student-media$/);
  if (studentMediaMatch && request.method === 'GET') {
    const auth = await verifyAuthUser(request, publicSupabase);
    if (auth.error || !auth.user) {
      return new Response(JSON.stringify({ success: false, error: 'سجل الدخول من جديد' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const courseId = decodeURIComponent(studentMediaMatch[1]);
    const phone = extractPhoneFromAuthUser(auth.user);
    const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email, phone);
    const canAccess = await callerCanWatchCourse(auth.user.id, courseId, staff);
    if (!canAccess) {
      return new Response(JSON.stringify({ success: false, error: 'هذا المحتوى متاح للمشتركين في الكورس فقط.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const mediaRes = await serverSupabase
      .from('protected_course_media')
      .select('media_payload')
      .eq('course_id', courseId)
      .maybeSingle();
    const payload = mediaRes?.data?.media_payload || { videos: {}, pdfs: {}, questionKeys: {} };
    if (staff.isStaff) {
      return new Response(JSON.stringify({ success: true, mediaPayload: payload }), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...corsHeaders },
      });
    }
    return new Response(JSON.stringify({ success: true, pdfs: payload.pdfs || {} }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...corsHeaders },
    });
  }

  // 8. Public Courses Catalog (Edge Cached for Guests, Enrollment-Aware & No-Store for Logged-in/Staff)
  if (path === '/api/courses' && request.method === 'GET') {
    try {
      const authHeader = request.headers.get('Authorization');
      let callerUser = null;
      let staffCheck = { isStaff: false, role: 'student' };
      let hasAuthenticatedUser = false;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
        if (!authRes.ok) return authRes.response;
        callerUser = authRes.user;
        staffCheck = authRes.staff;
        hasAuthenticatedUser = true;
      }

      const [coursesRes, enrolledCourseIds, mediaRes, deletedDoc] = await Promise.all([
        serverSupabase.from('courses').select('id, catalog_data, updated_at'),
        callerUser && !staffCheck.isStaff
          ? resolveStudentCourseEnrollmentIds(callerUser)
          : Promise.resolve([]),
        callerUser || staffCheck.isStaff
          ? serverSupabase.from('protected_course_media').select('course_id, media_payload')
          : Promise.resolve({ data: [], error: null }),
        readPlatformStoreDoc(serverSupabase, 'deleted_ids', {}),
      ]);
      if (coursesRes.error) throw new Error(coursesRes.error.message);

      const mediaMap = new Map();
      if (!mediaRes?.error && Array.isArray(mediaRes?.data)) {
        for (const row of mediaRes.data) {
          if (row?.course_id && row?.media_payload) {
            mediaMap.set(row.course_id, row.media_payload);
          }
        }
      }

      const rawCourses = coursesRes.data?.map((r) => r.catalog_data || r) || [];
      const safeCourses = transformCoursesForCaller({
        rawCourses,
        mediaMap,
        staffCheck,
        callerUser,
        enrolledCourseIds,
        deletedDoc,
      });

      return new Response(JSON.stringify({ success: true, courses: safeCourses }), {
        headers: {
          'Content-Type': 'application/json',
          'Vary': 'Authorization',
          'Cache-Control': hasAuthenticatedUser || staffCheck.isStaff
            ? 'private, no-store'
            : 'public, max-age=30, s-maxage=120, stale-while-revalidate=300',
          ...corsHeaders,
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل تحميل الكورسات.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // ==========================================
  // SHARED PLATFORM_STORE HELPERS
  // ==========================================
  const getStoreDoc = async (key, fallback = null) => {
    try {
      const { data, error } = await serverSupabase.from('platform_store').select('data').eq('key', key).maybeSingle();
      if (!error && data && data.data !== undefined) return data.data;
    } catch {}
    return fallback;
  };

  const setStoreDoc = async (key, val) => {
    try {
      await serverSupabase.from('platform_store').upsert({
        key,
        data: val,
        updated_at: new Date().toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  };

  // 8c. Server-side platform_store API
  const STORE_PUBLIC_KEYS = ['settings', 'notifications', 'deleted_ids', 'competitions'];
  const isSafeStoreKey = (key) => typeof key === 'string' && /^[A-Za-z0-9_:-]{1,80}$/.test(key);

  if (path === '/api/store' && request.method === 'GET') {
    const key = String(url.searchParams.get('key') || '').trim();
    if (!isSafeStoreKey(key)) {
      return new Response(JSON.stringify({ success: false, error: 'مفتاح المستند غير صالح.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    if (!STORE_PUBLIC_KEYS.includes(key)) {
      const auth = await verifyAuthUser(request, publicSupabase);
      if (auth.error || !auth.user) {
        return new Response(JSON.stringify({ success: false, error: auth.error || 'غير مصرح.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const staff = await isUserStaff(serverSupabase, auth.user.id, auth.user.email);
      if (!staff.isStaff) {
        return new Response(JSON.stringify({ success: false, error: 'غير مصرح بقراءة هذا المستند.' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
    }
    try {
      const { data, error } = await serverSupabase
        .from('platform_store')
        .select('data')
        .eq('key', key)
        .maybeSingle();
      if (error) throw error;
      return new Response(JSON.stringify({ success: true, key, data: data ? data.data : null }), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          ...corsHeaders,
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'تعذر قراءة المستند من السيرفر.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  if (path === '/api/store' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ success: false, error: 'غير مصرح: صلاحية المعلمة أو الإدارة مطلوبة للحفظ.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const body = await request.json().catch(() => null);
    const key = String(body?.key || '').trim();
    if (!isSafeStoreKey(key) || body?.data === undefined) {
      return new Response(JSON.stringify({ success: false, error: 'بيانات الطلب غير صالحة.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    try {
      const updatedAt = new Date().toISOString();
      const { error } = await serverSupabase
        .from('platform_store')
        .upsert({ key, data: body.data, updated_at: updatedAt }, { onConflict: 'key' });
      if (error) throw error;
      return new Response(JSON.stringify({ success: true, key, updatedAt }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'تعذر حفظ المستند على السيرفر.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  // 9. Settings Save & Deleted IDs
  if (path === '/api/settings/save' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح: صلاحية المعلمة أو الإدارة مطلوبة.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const body = await request.json().catch(() => ({}));
    if (body?.settings) {
      await setStoreDoc('settings', body.settings);
    }
    return new Response(JSON.stringify({ success: true, settings: body?.settings }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/deleted-ids' && request.method === 'GET') {
    const deleted = (await getStoreDoc('deleted_ids', {})) || {};
    return new Response(JSON.stringify({ success: true, ...deleted, deletedIds: deleted }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders },
    });
  }

  if (path === '/api/deleted-ids' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ success: false, error: 'صلاحية غير كافية.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const body = await request.json().catch(() => ({}));
    const targetCategory = String(body?.type || body?.category || '').trim();
    const targetId = String(body?.id || '').trim();
    const allowedCategories = ['courses', 'users', 'videos', 'exams', 'lessons', 'liveSessions', 'notifications', 'coupons', 'bundles'];
    if (!allowedCategories.includes(targetCategory) || !targetId) {
      return new Response(JSON.stringify({ success: false, error: 'بيانات الحذف غير صالحة.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const current = (await getStoreDoc('deleted_ids', {})) || {};
    const list = Array.isArray(current[targetCategory]) ? current[targetCategory].map(String) : [];
    if (!list.includes(targetId)) {
      list.push(targetId);
      current[targetCategory] = list;
      await setStoreDoc('deleted_ids', current);
    }
    return new Response(JSON.stringify({ success: true, store: current }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 10. Discount Coupons
  if (path === '/api/coupons/validate' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const { code, originalPrice = 0, courseId } = body || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    let authPrice = Number(originalPrice) || 0;
    if (courseId) {
      try {
        const cRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
        if (cRes?.data?.catalog_data?.price !== undefined) authPrice = Number(cRes.data.catalog_data.price) || 0;
      } catch {}
    }
    const couponsList = (await getStoreDoc('coupons', [])) || [];
    const coupon = Array.isArray(couponsList) ? couponsList.find((c) => String(c.code || '').trim().toUpperCase() === cleanCode) : null;
    if (!coupon || !coupon.isActive) {
      return new Response(JSON.stringify({ valid: false, error: 'كود الخصم غير موجود أو غير مفعل.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
      return new Response(JSON.stringify({ valid: false, error: 'عذراً، انتهت صلاحية كود الخصم.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    if (coupon.maxUses && Number(coupon.usedCount || 0) >= Number(coupon.maxUses)) {
      return new Response(JSON.stringify({ valid: false, error: 'تم استهلاك الحد الأقصى لاستخدام كود الخصم.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    let discountAmount = 0;
    if (coupon.discountType === 'percentage') {
      discountAmount = Math.round((authPrice * Number(coupon.discountValue || 0)) / 100);
    } else {
      discountAmount = Math.min(authPrice, Number(coupon.discountValue || 0));
    }
    const finalAmount = Math.max(0, authPrice - discountAmount);
    return new Response(JSON.stringify({
      valid: true,
      code: coupon.code,
      discountAmount,
      finalAmount,
      authoritativePrice: authPrice,
      isFree100Percent: finalAmount === 0,
      coupon,
    }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
  }

  if (path === '/api/coupons' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const coupons = (await getStoreDoc('coupons', [])) || [];
    return new Response(JSON.stringify({ coupons: Array.isArray(coupons) ? coupons : [] }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/coupons' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    const cleanCode = String(body?.code || '').trim().toUpperCase();
    if (!cleanCode) {
      return new Response(JSON.stringify({ error: 'الرجاء إدخال كود الخصم.' }), { status: 400, headers: corsHeaders });
    }
    const currentCoupons = (await getStoreDoc('coupons', [])) || [];
    const list = Array.isArray(currentCoupons) ? [...currentCoupons] : [];
    const newCoupon = {
      id: `coupon_${Date.now()}`,
      code: cleanCode,
      discountType: body?.discountType === 'fixed' ? 'fixed' : 'percentage',
      discountValue: Number(body?.discountValue) || 0,
      maxUses: body?.maxUses ? Number(body.maxUses) : undefined,
      usedCount: 0,
      courseIds: Array.isArray(body?.courseIds) ? body.courseIds : [],
      minCoursePrice: body?.minCoursePrice ? Number(body.minCoursePrice) : undefined,
      expiresAt: body?.expiresAt || undefined,
      isActive: true,
      createdAt: new Date().toISOString(),
      note: body?.note || '',
    };
    const existingIdx = list.findIndex(c => String(c.code).trim().toUpperCase() === cleanCode);
    if (existingIdx >= 0) list[existingIdx] = newCoupon;
    else list.push(newCoupon);
    await setStoreDoc('coupons', list);
    return new Response(JSON.stringify({ success: true, coupon: newCoupon }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const couponToggleMatch = path.match(/^\/api\/coupons\/([^/]+)\/toggle$/);
  if (couponToggleMatch && request.method === 'PATCH') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const code = decodeURIComponent(couponToggleMatch[1]).trim().toUpperCase();
    const list = (await getStoreDoc('coupons', [])) || [];
    const c = list.find(x => String(x.code).trim().toUpperCase() === code);
    if (!c) {
      return new Response(JSON.stringify({ error: 'كود الخصم غير موجود.' }), { status: 404, headers: corsHeaders });
    }
    c.isActive = !c.isActive;
    await setStoreDoc('coupons', list);
    return new Response(JSON.stringify({ success: true, isActive: c.isActive }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const couponDeleteMatch = path.match(/^\/api\/coupons\/([^/]+)$/);
  if (couponDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const code = decodeURIComponent(couponDeleteMatch[1]).trim().toUpperCase();
    let list = (await getStoreDoc('coupons', [])) || [];
    list = list.filter(x => String(x.code).trim().toUpperCase() !== code);
    await setStoreDoc('coupons', list);
    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 10b. Notifications (Auth Required; Staff manages, Students read visible & mark own read/dismissed)
  const notifDeleteMatch = path.match(/^\/api\/notifications\/([^/]+)$/);
  if (path === '/api/notifications' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, normUser, staff } = authRes;
    const deletedDoc = (await getStoreDoc('deleted_ids', {})) || {};
    const deletedSet = new Set(
      (Array.isArray(deletedDoc?.notifications) ? deletedDoc.notifications : []).map((x) => String(x || ''))
    );
    const allNotifs = (await getStoreDoc('notifications', [])) || [];
    const list = Array.isArray(allNotifs) ? allNotifs.filter((n) => n && n.id && !deletedSet.has(String(n.id))) : [];
    const callerIds = new Set([user?.id, normUser?.id, normUser?.uid].filter(Boolean).map(String));
    const visible = list.filter((n) => {
      if (staff.isStaff) return true;
      if (Array.isArray(n.recipientUserIds) && n.recipientUserIds.length > 0) {
        return n.recipientUserIds.some((rid) => callerIds.has(String(rid)));
      }
      return true;
    });
    return new Response(JSON.stringify({ success: true, notifications: visible }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...corsHeaders },
    });
  }

  if (path === '/api/notifications' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, normUser, staff } = authRes;
    const body = await request.json().catch(() => ({}));
    const list = Array.isArray(body?.notifications) ? body.notifications : null;
    if (!list) {
      return new Response(JSON.stringify({ success: false, error: 'notifications array required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const deletedDoc = (await getStoreDoc('deleted_ids', {})) || {};
    const deletedSet = new Set(
      (Array.isArray(deletedDoc?.notifications) ? deletedDoc.notifications : []).map((x) => String(x || ''))
    );
    if (staff.isStaff) {
      const cleaned = list.filter((n) => n && n.id && !deletedSet.has(String(n.id))).slice(0, 500);
      await setStoreDoc('notifications', cleaned);
      return new Response(JSON.stringify({ success: true, count: cleaned.length }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    // Non-staff can only mark existing visible notifications as read/dismissed for themselves
    const existingRaw = (await getStoreDoc('notifications', [])) || [];
    const existing = Array.isArray(existingRaw) ? existingRaw : [];
    const callerId = String(normUser?.id || user?.id || '').trim();
    const incomingMap = new Map(list.filter((n) => n?.id).map((n) => [String(n.id), n]));
    const updated = existing.map((n) => {
      if (!n?.id || !callerId) return n;
      const inc = incomingMap.get(String(n.id));
      if (!inc) return n;
      const nextRead = Array.isArray(inc.readByUserIds) && inc.readByUserIds.includes(callerId)
        ? Array.from(new Set([...(Array.isArray(n.readByUserIds) ? n.readByUserIds : []), callerId]))
        : (Array.isArray(n.readByUserIds) ? n.readByUserIds : []);
      const nextDismissed = Array.isArray(inc.dismissedByUserIds) && inc.dismissedByUserIds.includes(callerId)
        ? Array.from(new Set([...(Array.isArray(n.dismissedByUserIds) ? n.dismissedByUserIds : []), callerId]))
        : (Array.isArray(n.dismissedByUserIds) ? n.dismissedByUserIds : []);
      return { ...n, readByUserIds: nextRead, dismissedByUserIds: nextDismissed };
    });
    await setStoreDoc('notifications', updated);
    return new Response(JSON.stringify({ success: true, count: updated.length }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (notifDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const id = decodeURIComponent(notifDeleteMatch[1] || '').trim();
    if (!id) {
      return new Response(JSON.stringify({ success: false }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const deletedDoc = (await getStoreDoc('deleted_ids', {})) || {};
    const nextDel = Array.from(new Set([...(Array.isArray(deletedDoc.notifications) ? deletedDoc.notifications : []), id]));
    await setStoreDoc('deleted_ids', { ...deletedDoc, notifications: nextDel });
    const existingRaw = (await getStoreDoc('notifications', [])) || [];
    const nextList = Array.isArray(existingRaw) ? existingRaw.filter((n) => String(n?.id || '') !== id) : [];
    await setStoreDoc('notifications', nextList);
    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/notifications' && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const existingRaw = (await getStoreDoc('notifications', [])) || [];
    const existing = Array.isArray(existingRaw) ? existingRaw : [];
    const deletedDoc = (await getStoreDoc('deleted_ids', {})) || {};
    const nextDel = Array.from(
      new Set([...(Array.isArray(deletedDoc.notifications) ? deletedDoc.notifications : []), ...existing.map((n) => n?.id).filter(Boolean).map(String)])
    );
    await setStoreDoc('deleted_ids', { ...deletedDoc, notifications: nextDel });
    await setStoreDoc('notifications', []);
    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 11. Mobile Wallet / Vodafone Cash Gateway (Auth required; webhookUrl staff-only)
  if (path === '/api/gateway/config' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const isAdminOrTeacher = authRes.staff.isStaff && ['admin', 'teacher'].includes(authRes.staff.role);
    const walletConfig = (await getStoreDoc('wallet_config', {})) || {};
    return new Response(JSON.stringify({
      receivingWalletNumber: walletConfig.receivingWalletNumber || env.VODAFONE_CASH_NUMBER || env.RECEIVING_WALLET_NUMBER || '01030102744',
      receivingWalletName: walletConfig.receivingWalletName || 'فودافون كاش - منصة المتفلسفة التعليمية',
      ...(isAdminOrTeacher ? { webhookUrl: `${url.origin}/api/gateway/sms-webhook` } : {}),
    }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...corsHeaders } });
  }

  if (path === '/api/gateway/config' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    const current = (await getStoreDoc('wallet_config', {})) || {};
    const updated = {
      ...current,
      receivingWalletNumber: String(body?.receivingWalletNumber || current.receivingWalletNumber || env.VODAFONE_CASH_NUMBER || '01030102744').trim(),
      receivingWalletName: String(body?.receivingWalletName || current.receivingWalletName || 'فودافون كاش - منصة المتفلسفة التعليمية').trim(),
      webhookSecret: body?.webhookSecret && String(body.webhookSecret).trim().length >= 8
        ? String(body.webhookSecret).trim()
        : (current.webhookSecret || ''),
      updatedAt: new Date().toISOString(),
    };
    await setStoreDoc('wallet_config', updated);
    return new Response(JSON.stringify({
      success: true,
      config: {
        receivingWalletNumber: updated.receivingWalletNumber,
        receivingWalletName: updated.receivingWalletName,
        webhookUrl: `${url.origin}/api/gateway/sms-webhook`,
      },
    }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/gateway/create-order' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const body = await request.json().catch(() => ({}));
    const {
      studentId,
      studentName,
      studentPhone,
      senderPhone,
      transactionId,
      courseId,
      courseTitle,
      coursePrice,
      couponCode,
      paymentMethod = 'vodafone_cash',
      receiptImageUrl,
      bundleId,
    } = body || {};

    if (!courseId && !bundleId) {
      return new Response(JSON.stringify({ error: 'معرف الكورس أو الباقة مطلوب.' }), { status: 400, headers: corsHeaders });
    }
    const effectiveStudentId = studentId || authRes.user.id;
    if (!senderPhone || String(senderPhone).trim().length < 4) {
      return new Response(JSON.stringify({ error: 'الرجاء إدخال رقم المحفظة أو الحساب المحول منه.' }), { status: 400, headers: corsHeaders });
    }

    let finalTitle = courseTitle || 'كورس تعليمي معتمد';
    let finalPrice = 0;
    let finalCourseId = courseId || bundleId;
    let resolvedBundleCourseIds = undefined;

    if (bundleId) {
      const bundles = (await getStoreDoc('bundles', [])) || [];
      const found = Array.isArray(bundles) ? bundles.find(b => String(b.id) === String(bundleId)) : null;
      if (found) {
        finalTitle = `باقة: ${found.title}`;
        finalPrice = Math.max(0, Number(found.bundlePrice) || 0);
        resolvedBundleCourseIds = Array.isArray(found.courseIds) ? found.courseIds : undefined;
      }
    } else if (courseId) {
      try {
        const cRes = await serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle();
        if (cRes?.data?.catalog_data) {
          finalTitle = cRes.data.catalog_data.title || finalTitle;
          finalPrice = Math.max(0, Number(cRes.data.catalog_data.price) || 0);
        }
      } catch {}
    }

    let finalAmount = finalPrice;
    let discountAmount = 0;
    let validatedCoupon = null;
    if (couponCode && String(couponCode).trim()) {
      const coupons = (await getStoreDoc('coupons', [])) || [];
      const c = Array.isArray(coupons) ? coupons.find(x => String(x.code).trim().toUpperCase() === String(couponCode).trim().toUpperCase() && x.isActive) : null;
      if (c) {
        if (c.discountType === 'percentage') {
          discountAmount = Math.round((finalPrice * Number(c.discountValue || 0)) / 100);
        } else {
          discountAmount = Math.min(finalPrice, Number(c.discountValue || 0));
        }
        finalAmount = Math.max(0, finalPrice - discountAmount);
        validatedCoupon = c;
      }
    }

    const resolvedStudentName = resolvePreferredPersonName(studentName, authRes.normUser?.name, authRes.user?.user_metadata?.name) || 'طالب المنصة';
    const nowIso = new Date().toISOString();
    const orderId = `order_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const instantActivated = finalAmount === 0;

    const newOrder = {
      id: orderId,
      studentId: effectiveStudentId,
      studentName: resolvedStudentName,
      studentPhone: studentPhone || '',
      senderPhone: String(senderPhone).trim(),
      transactionId: transactionId ? String(transactionId).trim() : undefined,
      courseId: finalCourseId,
      courseTitle: finalTitle,
      bundleId: bundleId || undefined,
      bundleCourseIds: resolvedBundleCourseIds,
      amount: finalPrice,
      finalAmount,
      discountAmount,
      couponCode: validatedCoupon?.code || couponCode || undefined,
      paymentMethod: paymentMethod === 'instapay' ? 'instapay' : 'vodafone_cash',
      receiptImageUrl: receiptImageUrl || undefined,
      status: instantActivated ? 'Completed' : 'Pending',
      createdAt: nowIso,
      approvedAt: instantActivated ? nowIso : undefined,
      reviewedBy: instantActivated ? 'System (100% Discount)' : undefined,
    };

    const currentOrders = (await getStoreDoc('wallet_orders', [])) || [];
    const ordersList = Array.isArray(currentOrders) ? [...currentOrders] : [];
    ordersList.unshift(newOrder);
    await setStoreDoc('wallet_orders', ordersList);

    // If instant free activation, unlock course in course_subscriptions + platform_users
    if (instantActivated) {
      try {
        const studentRow = await findPlatformUserRow(serverSupabase, { id: effectiveStudentId, phone: studentPhone || senderPhone });
        if (studentRow) {
          const toAdd = Array.from(new Set((Array.isArray(resolvedBundleCourseIds) && resolvedBundleCourseIds.length > 0 ? resolvedBundleCourseIds : [finalCourseId]).filter(Boolean)));
          for (const cid of toAdd) {
            await upsertCourseSubscription(serverSupabase, {
              studentRow,
              courseId: cid,
              method: 'free_discount_100',
              amount: 0,
              activatedBy: 'system_discount',
              referenceCode: newOrder.id,
            });
          }
        }
      } catch (err) {
        console.error('Instant activation unlock error:', err);
      }
    }

    return new Response(JSON.stringify({
      success: true,
      order: newOrder,
      instantActivated,
      message: instantActivated ? 'تم تفعيل الاشتراك مجاناً وبنجاح!' : 'تم تسجيل طلب التحويل بنجاح، جاري المراجعة والتفعيل فوراً.',
    }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
  }

  const orderStatusMatch = path.match(/^\/api\/gateway\/order-status\/([^/]+)$/);
  if (orderStatusMatch && request.method === 'GET') {
    const orderId = decodeURIComponent(orderStatusMatch[1]);
    const orders = (await getStoreDoc('wallet_orders', [])) || [];
    const order = Array.isArray(orders) ? orders.find(o => String(o.id) === orderId) : null;
    if (!order) {
      return new Response(JSON.stringify({ success: false, error: 'الطلب غير موجود.' }), { status: 404, headers: corsHeaders });
    }
    return new Response(JSON.stringify({
      success: true,
      orderId: order.id,
      status: order.status,
      paidAt: order.approvedAt || order.paidAt,
      transactionId: order.transactionId,
      courseId: order.courseId,
      isCompleted: order.status === 'Completed' || order.status === 'Approved',
    }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
  }

  if (path === '/api/gateway/orders' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const orders = (await getStoreDoc('wallet_orders', [])) || [];
    const unmatchedSms = (await getStoreDoc('wallet_unmatched_sms', [])) || [];
    const walletConfig = (await getStoreDoc('wallet_config', {})) || {};
    return new Response(JSON.stringify({
      orders: Array.isArray(orders) ? orders : [],
      unmatchedSmsCount: Array.isArray(unmatchedSms) ? unmatchedSms.length : 0,
      unmatchedSms: Array.isArray(unmatchedSms) ? unmatchedSms : [],
      config: {
        receivingWalletNumber: walletConfig.receivingWalletNumber || env.VODAFONE_CASH_NUMBER || env.RECEIVING_WALLET_NUMBER || '01030102744',
        receivingWalletName: walletConfig.receivingWalletName || 'فودافون كاش - منصة المتفلسفة التعليمية',
        webhookUrl: `${url.origin}/api/gateway/sms-webhook`,
      },
    }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
  }

  const orderApproveMatch = path.match(/^\/api\/gateway\/orders\/([^/]+)\/approve$/);
  if (orderApproveMatch && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const orderId = decodeURIComponent(orderApproveMatch[1]);
    const body = await request.json().catch(() => ({}));
    const orders = (await getStoreDoc('wallet_orders', [])) || [];
    const list = Array.isArray(orders) ? [...orders] : [];
    const order = list.find(o => String(o.id) === orderId);
    if (!order) {
      return new Response(JSON.stringify({ error: 'الطلب غير موجود.' }), { status: 404, headers: corsHeaders });
    }
    const nowIso = new Date().toISOString();
    order.status = 'Completed';
    order.approvedAt = nowIso;
    order.reviewedBy = body?.reviewedBy || authRes.normUser?.name || 'الإدارة والمعلمة';
    await setStoreDoc('wallet_orders', list);

    // Unlock in course_subscriptions + platform_users so reports & access stay in sync
    try {
      const studentRow = await findPlatformUserRow(serverSupabase, { id: order.studentId, phone: order.studentPhone || order.senderPhone });
      if (studentRow) {
        const toAdd = Array.from(new Set((Array.isArray(order.bundleCourseIds) && order.bundleCourseIds.length > 0 ? order.bundleCourseIds : [order.courseId]).filter(Boolean)));
        for (const cid of toAdd) {
          await upsertCourseSubscription(serverSupabase, {
            studentRow,
            courseId: cid,
            method: order.paymentMethod || 'manual_approval',
            amount: toAdd.length === 1 ? Number(order.amount || 0) : 0,
            activatedBy: order.reviewedBy || authRes.user?.id || 'admin',
            referenceCode: order.transactionId || order.id,
          });
        }
      }
    } catch (err) {
      console.error('Approval unlock error:', err);
    }

    return new Response(JSON.stringify({ success: true, order }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const orderRejectMatch = path.match(/^\/api\/gateway\/orders\/([^/]+)\/reject$/);
  if (orderRejectMatch && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const orderId = decodeURIComponent(orderRejectMatch[1]);
    const body = await request.json().catch(() => ({}));
    const orders = (await getStoreDoc('wallet_orders', [])) || [];
    const list = Array.isArray(orders) ? [...orders] : [];
    const order = list.find(o => String(o.id) === orderId);
    if (!order) {
      return new Response(JSON.stringify({ error: 'الطلب غير موجود.' }), { status: 404, headers: corsHeaders });
    }
    order.status = 'Rejected';
    order.rejectedReason = body?.reason || 'لم يتم تأكيد التحويل';
    await setStoreDoc('wallet_orders', list);
    return new Response(JSON.stringify({ success: true, order }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 12. Weekly Sales & Analytics (Teacher & Admin)
  if (path === '/api/admin/weekly-sales' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح: صلاحية المعلمة أو الإدارة مطلوبة.' }), { status: 403, headers: corsHeaders });
    }
    try {
      const [orders, coursesRes, usersRes, subsRes, codesRes] = await Promise.all([
        getStoreDoc('wallet_orders', []),
        serverSupabase.from('courses').select('id, catalog_data'),
        serverSupabase.from('platform_users').select('id, name, phone, role, enrolled_course_ids, profile_data, updated_at'),
        serverSupabase.from('course_subscriptions').select('*').eq('status', 'active'),
        serverSupabase.from('access_codes').select('*').eq('is_used', true),
      ]);
      const courseById = new Map();
      if (Array.isArray(coursesRes.data)) {
        for (const c of coursesRes.data) {
          if (c?.id) courseById.set(String(c.id), c.catalog_data || c);
        }
      }
      const userById = new Map();
      if (Array.isArray(usersRes.data)) {
        for (const u of usersRes.data) {
          if (u?.id) userById.set(String(u.id), u);
        }
      }
      const toSafeIso = (val) => {
        if (!val) return new Date().toISOString();
        const d = new Date(val);
        return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
      };
      const transactions = [];
      const coveredKeys = new Set();
      for (const o of (Array.isArray(orders) ? orders : [])) {
        const st = String(o?.status || '').toLowerCase();
        if (st !== 'completed' && st !== 'approved' && st !== 'paid') continue;
        const cid = String(o.courseId || '');
        const sid = String(o.studentId || '');
        const userObj = userById.get(sid);
        const courseObj = courseById.get(cid);
        const amount = Math.max(0, Number(o.finalAmount ?? o.amount ?? courseObj?.price ?? 0) || 0);
        if (sid && cid) coveredKeys.add(`${sid}::${cid}`);
        transactions.push({
          id: `wg_${o.id}`,
          studentId: sid,
          studentName: resolvePreferredPersonName(o.studentName, userObj?.name, userObj) || 'طالب',
          studentPhone: o.studentPhone || userObj?.phone || '',
          courseId: cid,
          courseTitle: o.courseTitle || courseObj?.title || 'كورس تعليمي',
          amount,
          dateIso: toSafeIso(o.approvedAt || o.createdAt),
          source: 'wallet_gateway',
          sourceLabel: 'فودافون كاش',
        });
      }
      // Include active course_subscriptions not already represented in wallet_orders
      if (!subsRes.error && Array.isArray(subsRes.data)) {
        for (const s of subsRes.data) {
          const cid = String(s.course_id || '');
          const sid = String(s.student_id || '');
          if (!cid || !sid || coveredKeys.has(`${sid}::${cid}`)) continue;
          const userObj = userById.get(sid);
          if (userObj && ['admin', 'teacher', 'assistant'].includes(String(userObj.role || ''))) continue;
          coveredKeys.add(`${sid}::${cid}`);
          const courseObj = courseById.get(cid);
          const method = String(s.method || 'manual');
          const amount = Math.max(0, Number(s.amount ?? courseObj?.price ?? 0) || 0);
          const source = method === 'access_code' ? 'access_code' : method === 'wallet_balance' ? 'wallet_gateway' : 'manual_enrollment';
          const sourceLabel = method === 'access_code' ? 'كود تفعيل كورس' : method === 'wallet_balance' ? 'رصيد المحفظة' : 'تفعيل مباشر / اشتراك مسجل';
          transactions.push({
            id: `sub_${s.id}`,
            studentId: sid,
            studentName: resolvePreferredPersonName(userObj?.name, userObj?.profile_data?.name, userObj) || 'طالب',
            studentPhone: userObj?.phone || '',
            courseId: cid,
            courseTitle: courseObj?.title || 'كورس تعليمي',
            amount,
            dateIso: toSafeIso(s.created_at || s.updated_at),
            source,
            sourceLabel,
          });
        }
      }
      // Include used access_codes not already covered
      if (!codesRes.error && Array.isArray(codesRes.data)) {
        for (const c of codesRes.data) {
          const cid = String(c.course_id || '');
          const sid = String(c.used_by || c.payload?.usedByStudentId || '');
          if (sid && cid && coveredKeys.has(`${sid}::${cid}`)) continue;
          if (sid && cid) coveredKeys.add(`${sid}::${cid}`);
          const userObj = sid ? userById.get(sid) : null;
          const courseObj = courseById.get(cid);
          const amount = Math.max(0, Number(c.payload?.price ?? courseObj?.price ?? 0) || 0);
          transactions.push({
            id: `ac_${c.code}`,
            studentId: sid,
            studentName: resolvePreferredPersonName(c.payload?.usedByStudentName, userObj?.name, userObj) || 'طالب بكود تفعيل',
            studentPhone: userObj?.phone || '',
            courseId: cid,
            courseTitle: c.payload?.courseTitle || courseObj?.title || 'كورس تعليمي',
            amount,
            dateIso: toSafeIso(c.payload?.usedAt || c.updated_at),
            source: 'access_code',
            sourceLabel: 'كود تفعيل كورس',
          });
        }
      }
      // Group by Saturday-Friday week
      const getWeekBounds = (iso) => {
        const parsed = new Date(iso);
        const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
        const day = d.getDay();
        const diffToSat = (day + 1) % 7;
        const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - diffToSat, 0, 0, 0, 0);
        const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);
        const startKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
        const endKey = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
        return { weekKey: startKey, weekStart: startKey, weekEnd: endKey, sortTime: start.getTime() };
      };
      transactions.sort((a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso));
      const weekMap = new Map();
      for (const tx of transactions) {
        const { weekKey, weekStart, weekEnd, sortTime } = getWeekBounds(tx.dateIso);
        if (!weekMap.has(weekKey)) {
          weekMap.set(weekKey, {
            weekKey,
            weekStart,
            weekEnd,
            coursesSold: 0,
            totalOrders: 0,
            totalRevenue: 0,
            totalAmount: 0,
            sortTime,
            transactions: [],
          });
        }
        const w = weekMap.get(weekKey);
        w.totalAmount += Number(tx.amount) || 0;
        w.totalRevenue += Number(tx.amount) || 0;
        w.totalOrders += 1;
        w.coursesSold += 1;
        w.transactions.push(tx);
      }
      const weeks = Array.from(weekMap.values()).sort((a, b) => b.sortTime - a.sortTime);
      const totalAllRevenue = transactions.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
      const totalCoursesSold = transactions.length;
      return new Response(JSON.stringify({
        success: true,
        totalCoursesSold,
        totalRevenue: totalAllRevenue,
        totalWeeks: weeks.length,
        summary: { totalRevenue: totalAllRevenue, totalOrders: totalCoursesSold, totalWeeks: weeks.length },
        weeks,
        transactions,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'فشل حساب المبيعات.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 13. Course Bundles
  if (path === '/api/bundles' && request.method === 'GET') {
    const bundles = (await getStoreDoc('bundles', [])) || [];
    return new Response(JSON.stringify({ bundles: Array.isArray(bundles) ? bundles : [] }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/bundles' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    const { title, description, grade, courseIds, originalTotalPrice, bundlePrice, thumbnail, badgeText, features } = body || {};
    if (!title || !Array.isArray(courseIds) || courseIds.length === 0) {
      return new Response(JSON.stringify({ error: 'يرجى إدخال اسم الباقة واختيار كورس واحد على الأقل.' }), { status: 400, headers: corsHeaders });
    }
    const orig = Math.max(1, Number(originalTotalPrice) || 500);
    const price = Math.max(0, Number(bundlePrice) || 300);
    const discountPercentage = orig > price ? Math.round(((orig - price) / orig) * 100) : 0;
    const newBundle = {
      id: `bundle_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: String(title).trim(),
      description: String(description || 'باقة كورسات مجمعة بسعر مخفض').trim(),
      grade: String(grade || 'الصف الأول الثانوي'),
      courseIds: courseIds.map(String),
      originalTotalPrice: orig,
      bundlePrice: price,
      discountPercentage,
      thumbnail: thumbnail || 'https://images.unsplash.com/photo-1532094349884-543bc11b234d?auto=format&fit=crop&w=900&q=80',
      badgeText: badgeText || (discountPercentage > 0 ? `وفر ${discountPercentage}% 🔥` : 'باقة مميزة'),
      features: Array.isArray(features) && features.length > 0 ? features : ['فتح جميع كورسات الباقة فوراً', 'امتحانات إلكترونية شاملة'],
      isActive: true,
      createdAt: new Date().toISOString().split('T')[0],
    };
    const currentBundles = (await getStoreDoc('bundles', [])) || [];
    const list = Array.isArray(currentBundles) ? [newBundle, ...currentBundles] : [newBundle];
    await setStoreDoc('bundles', list);
    return new Response(JSON.stringify({ success: true, bundle: newBundle, bundles: list }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const bundleDeleteMatch = path.match(/^\/api\/bundles\/([^/]+)$/);
  if (bundleDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const bundleId = decodeURIComponent(bundleDeleteMatch[1]);
    const currentBundles = (await getStoreDoc('bundles', [])) || [];
    const list = Array.isArray(currentBundles) ? currentBundles.filter(b => String(b.id) !== bundleId) : [];
    await setStoreDoc('bundles', list);
    return new Response(JSON.stringify({ success: true, bundles: list }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 14. Support Chat
  if (path === '/api/support-chat/start' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const { studentName, studentPhone, studentId, schoolYear } = body || {};
    const cleanPhone = String(studentPhone || '').replace(/\D/g, '');
    const cleanName = resolvePreferredPersonName(studentName) || 'طالب';
    const ticketId = `support_${cleanPhone || Date.now()}`;
    const tickets = (await getStoreDoc('support_tickets', [])) || [];
    const list = Array.isArray(tickets) ? [...tickets] : [];
    let ticket = list.find(t => t.id === ticketId || t.studentPhone === cleanPhone);
    const nowStr = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    const nowMs = Date.now();
    if (!ticket) {
      const welcomeMsg = {
        id: `msg_${nowMs}`,
        sender: 'admin',
        senderName: 'إدارة المنصة - الدعم الفني',
        text: `مرحباً بك يا ${cleanName} في خدمة الدعم الفني المباشر لمنصة المتفلسفة 👋\nاكتب استفسارك وسنقوم بالرد عليك فوراً.`,
        timestamp: nowStr,
        createdAtMs: nowMs,
      };
      ticket = {
        id: ticketId,
        studentName: cleanName,
        studentPhone: cleanPhone,
        studentId: studentId || undefined,
        schoolYear: schoolYear || undefined,
        status: 'open',
        unreadByAdmin: 0,
        unreadByStudent: 0,
        lastMessageText: welcomeMsg.text,
        lastMessageAt: nowStr,
        updatedAtMs: nowMs,
        messages: [welcomeMsg],
      };
      list.unshift(ticket);
    }
    await setStoreDoc('support_tickets', list);
    return new Response(JSON.stringify({ success: true, ticket }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const supportTicketMatch = path.match(/^\/api\/support-chat\/ticket\/([^/]+)$/);
  if (supportTicketMatch && request.method === 'GET') {
    const ticketId = decodeURIComponent(supportTicketMatch[1]);
    const tickets = (await getStoreDoc('support_tickets', [])) || [];
    const ticket = Array.isArray(tickets) ? tickets.find(t => t.id === ticketId || t.studentPhone === ticketId.replace(/\D/g, '')) : null;
    return new Response(JSON.stringify({ success: true, ticket: ticket || null }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/support-chat/tickets' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const tickets = (await getStoreDoc('support_tickets', [])) || [];
    const sorted = (Array.isArray(tickets) ? [...tickets] : []).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    return new Response(JSON.stringify({ success: true, tickets: sorted }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/support-chat/message' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const { ticketId, studentName, studentPhone, sender, senderName, text, imageUrl } = body || {};
    const cleanText = String(text || '').trim();
    if (!cleanText && !imageUrl) {
      return new Response(JSON.stringify({ error: 'الرسالة فارغة' }), { status: 400, headers: corsHeaders });
    }
    const cleanPhone = String(studentPhone || String(ticketId || '').replace(/^support_/, '')).replace(/\D/g, '');
    const resolvedId = ticketId || `support_${cleanPhone}`;
    const nowStr = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    const nowMs = Date.now();
    const tickets = (await getStoreDoc('support_tickets', [])) || [];
    const list = Array.isArray(tickets) ? [...tickets] : [];
    let ticket = list.find(t => t.id === resolvedId || t.studentPhone === cleanPhone);
    const newMsg = {
      id: `msg_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      sender: sender === 'admin' ? 'admin' : 'student',
      senderName: sender === 'admin' ? (senderName || 'إدارة المنصة') : (studentName || 'طالب'),
      text: cleanText,
      imageUrl: imageUrl || undefined,
      timestamp: nowStr,
      createdAtMs: nowMs,
    };
    if (!ticket) {
      ticket = {
        id: resolvedId,
        studentName: studentName || 'طالب',
        studentPhone: cleanPhone,
        status: 'open',
        unreadByAdmin: sender === 'admin' ? 0 : 1,
        unreadByStudent: sender === 'admin' ? 1 : 0,
        lastMessageText: cleanText || '📷 صورة مرفقة',
        lastMessageAt: nowStr,
        updatedAtMs: nowMs,
        messages: [newMsg],
      };
      list.unshift(ticket);
    } else {
      ticket.messages = [...(ticket.messages || []), newMsg];
      ticket.lastMessageText = cleanText || '📷 صورة مرفقة';
      ticket.lastMessageAt = nowStr;
      ticket.updatedAtMs = nowMs;
      ticket.status = 'open';
      if (sender === 'admin') {
        ticket.unreadByStudent = (ticket.unreadByStudent || 0) + 1;
        ticket.unreadByAdmin = 0;
      } else {
        ticket.unreadByAdmin = (ticket.unreadByAdmin || 0) + 1;
        ticket.unreadByStudent = 0;
      }
    }
    await setStoreDoc('support_tickets', list);
    return new Response(JSON.stringify({ success: true, ticket, message: newMsg }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/support-chat/mark-read' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const { ticketId, readerRole, status } = body || {};
    const tickets = (await getStoreDoc('support_tickets', [])) || [];
    const list = Array.isArray(tickets) ? [...tickets] : [];
    const ticket = list.find(t => t.id === ticketId);
    if (ticket) {
      if (readerRole === 'admin') ticket.unreadByAdmin = 0;
      if (readerRole === 'student') ticket.unreadByStudent = 0;
      if (status) ticket.status = status;
      await setStoreDoc('support_tickets', list);
    }
    return new Response(JSON.stringify({ success: true, ticket }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (supportTicketMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const ticketId = decodeURIComponent(supportTicketMatch[1]);
    const tickets = (await getStoreDoc('support_tickets', [])) || [];
    const list = Array.isArray(tickets) ? tickets.filter(t => t.id !== ticketId) : [];
    await setStoreDoc('support_tickets', list);
    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // 15. Video Infrastructure Providers (VCDN, Dood, GitHub HLS)
  if (path === '/api/vcdn/config') {
    if (request.method === 'GET') {
      const vcdnConfig = (await getStoreDoc('vcdn_config', {})) || {};
      const key = vcdnConfig.apiKey || env.VCDN_API_KEY || '';
      return new Response(JSON.stringify({
        isConfigured: Boolean(key && key.length > 5),
        accountName: vcdnConfig.accountName || 'VCDN Streaming',
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    if (request.method === 'POST') {
      const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
      if (!authRes.ok) return authRes.response;
      if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
        return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
      }
      const body = await request.json().catch(() => ({}));
      const updated = {
        apiKey: String(body?.apiKey || '').trim(),
        accountName: String(body?.accountName || 'VCDN Streaming').trim(),
        updatedAt: new Date().toISOString(),
      };
      await setStoreDoc('vcdn_config', updated);
      return new Response(JSON.stringify({ success: true, isConfigured: Boolean(updated.apiKey) }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
  }

  if (path === '/api/vcdn/test-sync' && request.method === 'POST') {
    return new Response(JSON.stringify({ success: true, message: 'اتصال سيرفر الفيديو نشط وجاهز لرفع الفيديوهات.' }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/dood/status' && request.method === 'GET') {
    return new Response(JSON.stringify({ isConfigured: true, status: 'ready' }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/github-hls/status' && request.method === 'GET') {
    return new Response(JSON.stringify({ isConfigured: true, status: 'ready' }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // ==========================================
  // 16. SMS WEBHOOK & SIMULATOR (VODAFONE CASH AUTO-MATCH)
  // ==========================================
  const normalizeArabicDigitsWorker = (str) => {
    if (!str || typeof str !== 'string') return '';
    return str
      .replace(/[٠۰]/g, '0')
      .replace(/[١۱]/g, '1')
      .replace(/[٢۲]/g, '2')
      .replace(/[٣۳]/g, '3')
      .replace(/[٤۴]/g, '4')
      .replace(/[٥۵]/g, '5')
      .replace(/[٦۶]/g, '6')
      .replace(/[٧۷]/g, '7')
      .replace(/[٨۸]/g, '8')
      .replace(/[٩۹]/g, '9')
      .replace(/[,،]/g, '.')
      .trim();
  };

  const normalizeEgyptianPhoneWorker = (phone) => {
    if (!phone) return '';
    const norm = normalizeArabicDigitsWorker(String(phone)).replace(/\D/g, '');
    if (norm.startsWith('201') && norm.length === 12) return '0' + norm.slice(2);
    if (norm.startsWith('01') && norm.length === 11) return norm;
    if (norm.startsWith('1') && norm.length === 10) return '0' + norm;
    return norm;
  };

  const parseVodafoneCashSmsWorker = (rawMessage) => {
    if (!rawMessage || typeof rawMessage !== 'string') {
      return { valid: false, error: 'نص الرسالة فارغ' };
    }
    const normalized = normalizeArabicDigitsWorker(rawMessage);
    let amountMatch = normalized.match(/(?:مبلغ|استقبال|استلام|تحويل|إيداع|received|amount)\s*[:]?\s*([\d.]+)/i);
    if (!amountMatch) {
      amountMatch = normalized.match(/([\d.]+)\s*(?:جنيها|جنيه|جم|ج\.م|egp|le)/i);
    }
    const phoneRegex = /(?:من\s*رقم|من|رقم)\s*[:]?\s*(01[0-25][\d]{8})/i;
    let phoneMatch = normalized.match(phoneRegex);
    if (!phoneMatch) {
      const fallbackPhone = normalized.match(/\b(01[0-25][\d]{8})\b/);
      if (fallbackPhone) phoneMatch = fallbackPhone;
    }
    const trxRegex = /(?:العملية|المعاملة|المرجعي|مرجع|كود|transaction\s*id|trx|ref)\s*[:#]?\s*([A-Za-z0-9]+)/i;
    let trxMatch = normalized.match(trxRegex);
    if (!trxMatch && phoneMatch) {
      const afterPhone = normalized.slice(normalized.indexOf(phoneMatch[1]) + phoneMatch[1].length);
      const trailingDigits = afterPhone.match(/\b(\d{6,14})\b/);
      if (trailingDigits) {
        trxMatch = trailingDigits;
      } else {
        const withoutPhone = normalized.replace(phoneMatch[1], '');
        const anyDigits = withoutPhone.match(/\b(\d{6,14})\b/);
        if (anyDigits) trxMatch = anyDigits;
      }
    }
    if (amountMatch && phoneMatch && trxMatch) {
      const amount = parseFloat(amountMatch[1]);
      const senderPhone = normalizeEgyptianPhoneWorker(phoneMatch[1]);
      const transactionId = trxMatch[1].trim();
      if (!isNaN(amount) && amount > 0 && senderPhone.length === 11 && transactionId.length >= 4) {
        return { valid: true, amount, senderPhone, transactionId, rawMessage };
      }
    }
    return {
      valid: false,
      rawMessage,
      error: 'تعذر استخراج العناصر الثلاثة (المبلغ، رقم المحول، رقم العملية) من نص الرسالة',
    };
  };

  const timingSafeEqualStrings = (a, b) => {
    const strA = String(a || '');
    const strB = String(b || '');
    if (!strA || !strB || strA.length !== strB.length) return false;
    let diff = 0;
    for (let i = 0; i < strA.length; i++) {
      diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
    }
    return diff === 0;
  };

  const handleWorkerSmsPayload = async (payload, bypassSecretCheck = false) => {
    const sender = String(
      payload?.sender || payload?.from || payload?.phone || payload?.originatingAddress || ''
    ).trim();
    const message = String(
      payload?.message || payload?.text || payload?.body || payload?.msg || payload?.content || payload?.sms || ''
    ).trim();

    if (!bypassSecretCheck) {
      const walletConfig = (await getStoreDoc('wallet_config', {})) || {};
      const expectedSecret = String(walletConfig.webhookSecret || env.SMS_GATEWAY_SECRET || '').trim();
      const providedSecret = String(payload?.secret || payload?.token || payload?.webhookSecret || '').trim();
      if (!expectedSecret || !timingSafeEqualStrings(providedSecret, expectedSecret)) {
        return {
          status: 403,
          success: false,
          error: 'Unauthorized SMS webhook request or invalid gateway secret',
        };
      }
    }

    const parsed = parseVodafoneCashSmsWorker(message);
    if (!parsed.valid || !parsed.amount || !parsed.senderPhone || !parsed.transactionId) {
      return {
        status: 422,
        success: false,
        error: parsed.error || 'Failed to parse SMS elements',
        rawMessage: message,
      };
    }

    const usedTrxList = (await getStoreDoc('wallet_used_trx_ids', [])) || [];
    const usedTrxSet = new Set(Array.isArray(usedTrxList) ? usedTrxList.map(String) : []);
    if (usedTrxSet.has(parsed.transactionId)) {
      return {
        status: 400,
        success: false,
        error: 'Transaction ID already processed',
        transactionId: parsed.transactionId,
      };
    }

    const orders = (await getStoreDoc('wallet_orders', [])) || [];
    const ordersList = Array.isArray(orders) ? [...orders] : [];
    const matchedOrder = ordersList.find((o) => {
      if (!o || o.status !== 'Pending') return false;
      const phoneMatches = normalizeEgyptianPhoneWorker(o.senderPhone) === parsed.senderPhone;
      const amountMatches = Math.abs(Number(o.finalAmount) - parsed.amount) < 0.5;
      const trxMatches = o.transactionId && String(o.transactionId).trim() === parsed.transactionId;
      return (phoneMatches && amountMatches) || trxMatches;
    });

    const nowIso = new Date().toISOString();
    if (matchedOrder) {
      usedTrxSet.add(parsed.transactionId);
      await setStoreDoc('wallet_used_trx_ids', Array.from(usedTrxSet).slice(-500));

      matchedOrder.status = 'Completed';
      matchedOrder.transactionId = parsed.transactionId;
      matchedOrder.rawSmsText = message;
      matchedOrder.paidAt = nowIso;
      matchedOrder.approvedAt = nowIso;
      matchedOrder.reviewedBy = 'Automated SMS Gateway';
      await setStoreDoc('wallet_orders', ordersList);

      const idsToUnlock =
        Array.isArray(matchedOrder.bundleCourseIds) && matchedOrder.bundleCourseIds.length > 0
          ? matchedOrder.bundleCourseIds
          : [matchedOrder.courseId].filter(Boolean);

      try {
        const studentRow = await findPlatformUserRow(serverSupabase, {
          id: matchedOrder.studentId,
          phone: matchedOrder.studentPhone || matchedOrder.senderPhone,
        });
        if (studentRow) {
          const uniqueIds = Array.from(new Set(idsToUnlock.filter(Boolean)));
          for (const cid of uniqueIds) {
            await upsertCourseSubscription(serverSupabase, {
              studentRow,
              courseId: cid,
              method: matchedOrder.paymentMethod || 'sms_gateway',
              amount: uniqueIds.length === 1 ? Number(parsed.amount || matchedOrder.amount || 0) : 0,
              activatedBy: 'sms_gateway',
              referenceCode: parsed.transactionId || matchedOrder.id,
            });
          }
        }
      } catch (err) {
        console.error('Worker SMS unlock error:', err);
      }

      return {
        status: 200,
        success: true,
        activated: true,
        orderId: matchedOrder.id,
        studentId: matchedOrder.studentId,
        studentName: matchedOrder.studentName,
        studentPhone: matchedOrder.studentPhone,
        courseId: matchedOrder.courseId,
        bundleCourseIds: idsToUnlock,
        transactionId: parsed.transactionId,
        amount: parsed.amount,
        courseTitle: matchedOrder.courseTitle,
        message: 'تمت مطابقة الرسالة وتفعيل الكورس للطالب فوراً بنجاح! 🚀',
      };
    }

    const unmatched = (await getStoreDoc('wallet_unmatched_sms', [])) || [];
    const unmatchedList = Array.isArray(unmatched) ? [...unmatched] : [];
    unmatchedList.push({
      sender,
      message,
      amount: parsed.amount,
      senderPhone: parsed.senderPhone,
      transactionId: parsed.transactionId,
      receivedAt: nowIso,
    });
    await setStoreDoc('wallet_unmatched_sms', unmatchedList.slice(-100));

    return {
      status: 200,
      success: true,
      activated: false,
      buffered: true,
      parsed: {
        amount: parsed.amount,
        senderPhone: parsed.senderPhone,
        transactionId: parsed.transactionId,
      },
      message: 'تم استلام وحفظ بيانات التحويل في ذاكرة الانتظار لحين تأكيد الطالب للطلب.',
    };
  };

  if (path === '/api/gateway/sms-webhook' || path === '/api/wallet/sms-webhook') {
    const queryParams = Object.fromEntries(url.searchParams.entries());
    const bodyParams = request.method !== 'GET' ? await request.json().catch(() => ({})) : {};
    const authHeader = request.headers.get('authorization');
    const secretFromHeaders =
      request.headers.get('x-secret-token') ||
      request.headers.get('x-sms-secret') ||
      (authHeader ? String(authHeader).replace(/^Bearer\s+/i, '') : '');
    const payload = {
      ...queryParams,
      ...(bodyParams || {}),
      secret: bodyParams?.secret || bodyParams?.token || queryParams?.secret || queryParams?.token || secretFromHeaders,
    };
    const resObj = await handleWorkerSmsPayload(payload, false);
    return new Response(JSON.stringify(resObj), {
      status: resObj.status || 200,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/gateway/simulate-sms' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    if (!body?.message) {
      return new Response(JSON.stringify({ error: 'نص الرسالة مطلوب للمحاكاة.' }), { status: 400, headers: corsHeaders });
    }
    const result = await handleWorkerSmsPayload(
      { sender: body?.sender || 'VF-Cash', message: body.message },
      true
    );
    return new Response(JSON.stringify({ simulation: true, result }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // ==========================================
  // 17. EXAMS SUBMIT, ESSAY GRADING & REVIEW SOLUTIONS
  // ==========================================
  const findExamDefinitionWorker = async (examId, courseId) => {
    const loadExamFromCourseObj = (courseData, mediaKeys = {}, fallbackCourseId = '') => {
      if (!courseData || typeof courseData !== 'object') return null;
      let found = null;
      let foundLessonTitle = '';
      if (Array.isArray(courseData.exams)) {
        const m = courseData.exams.find((e) => e && String(e.id) === String(examId));
        if (m) found = m;
      }
      const lessons = Array.isArray(courseData.lessons) ? courseData.lessons : [];
      if (!found) {
        for (const l of lessons) {
          if (Array.isArray(l?.exams)) {
            const m = l.exams.find((e) => e && String(e.id) === String(examId));
            if (m) { found = m; foundLessonTitle = l.title || ''; break; }
          }
          if (Array.isArray(l?.videos)) {
            for (const v of l.videos) {
              if (v?.quiz && String(v.quiz.id) === String(examId)) {
                found = v.quiz;
                foundLessonTitle = l.title || v.title || '';
                break;
              }
            }
            if (found) break;
          }
        }
      }
      if (!found && courseData.finalExam && String(courseData.finalExam.id) === String(examId)) {
        found = courseData.finalExam;
      }
      if (!found) return null;
      return {
        ...found,
        courseId: found.courseId || courseData.id || fallbackCourseId || '',
        __courseTitle: courseData.title || '',
        __coursePrice: Number(courseData.price || 0),
        __lessonTitle: foundLessonTitle || found.lessonTitle || '',
        questions: (found.questions || []).map((q) => {
          const key = (q?.id && mediaKeys?.[q.id]) || {};
          return {
            ...q,
            correctOptionIndex: typeof key.correctOptionIndex === 'number' ? key.correctOptionIndex : q.correctOptionIndex,
            modelAnswer: key.modelAnswer || q.modelAnswer || '',
            modelAnswerImage: key.modelAnswerImage || q.modelAnswerImage,
          };
        }),
      };
    };

    try {
      if (courseId) {
        const [cRes, mRes] = await Promise.all([
          serverSupabase.from('courses').select('catalog_data').eq('id', courseId).maybeSingle(),
          serverSupabase.from('protected_course_media').select('media_payload').eq('course_id', courseId).maybeSingle(),
        ]);
        const ex = loadExamFromCourseObj(cRes?.data?.catalog_data, mRes?.data?.media_payload?.questionKeys || {}, courseId);
        if (ex) return ex;
      }
      const allCourses = await serverSupabase.from('courses').select('id, catalog_data');
      const allMedia = await serverSupabase.from('protected_course_media').select('course_id, media_payload');
      const mediaMap = new Map();
      if (Array.isArray(allMedia?.data)) {
        for (const r of allMedia.data) {
          if (r?.course_id) mediaMap.set(String(r.course_id), r.media_payload?.questionKeys || {});
        }
      }
      if (Array.isArray(allCourses?.data)) {
        for (const c of allCourses.data) {
          const ex = loadExamFromCourseObj(c?.catalog_data, mediaMap.get(String(c?.id)) || {}, String(c?.id || ''));
          if (ex) return ex;
        }
      }
    } catch {}

    const examsDoc = (await getStoreDoc('exams', [])) || [];
    if (Array.isArray(examsDoc)) {
      const m = examsDoc.find((e) => e && String(e.id) === String(examId));
      if (m) return m;
    }
    return null;
  };

  // 17a. Authoritative Exam Attempts Status (plus sanitized exam payload for hard-refresh resilience)
  const examAttemptsMatch = path.match(/^\/api\/exams\/([^/]+)\/attempts$/);
  if (examAttemptsMatch && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck } = authRes;
    try {
      const examId = decodeURIComponent(examAttemptsMatch[1]);
      const courseIdParam = url.searchParams.get('courseId') || '';
      const requestedStudentId = staffCheck.isStaff && url.searchParams.get('studentId') ? url.searchParams.get('studentId') : user.id;
      const phone = extractPhoneFromAuthUser(user);

      const studentRow = staffCheck.isStaff && requestedStudentId !== user.id
        ? await findPlatformUserRow(serverSupabase, { id: requestedStudentId })
        : (authRes.userRow || await findPlatformUserRow(serverSupabase, { id: user.id, authUid: user.id, email: user.email, phone }));
      const studentNorm = normalizePlatformUserRow(studentRow);
      const canonicalStudentId = String(studentRow?.id || requestedStudentId || user.id);
      const studentIdVariants = Array.from(new Set([canonicalStudentId, staffCheck.isStaff ? studentRow?.auth_uid : user.id].filter(Boolean).map(String)));

      const examDb = sbServiceKey ? serverSupabase : createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token);
      if (!examDb) {
        return new Response(
          JSON.stringify({ success: false, error: 'تعذر تهيئة اتصال قاعدة البيانات للتحقق من المحاولات.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }

      const [matchedExam, subsRes, grants] = await Promise.all([
        findExamDefinitionWorker(examId, courseIdParam),
        examDb
          .from('exam_submissions')
          .select('*')
          .in('student_id', studentIdVariants)
          .eq('exam_id', examId)
          .order('created_at', { ascending: true }),
        getStudentExtraAttemptGrants(examDb, {
          studentId: canonicalStudentId,
          authUid: studentRow?.auth_uid || (staffCheck.isStaff ? null : user.id),
        }),
      ]);

      if (subsRes?.error) {
        return new Response(
          JSON.stringify({ success: false, error: 'تعذر التحقق من سجل محاولات الامتحان. يرجى المحاولة مرة أخرى.' }),
          { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }

      const submissions = (Array.isArray(subsRes?.data) ? subsRes.data : []).map((r, idx) => ({
        ...(r.payload || {}),
        id: r.id,
        submissionId: r.payload?.submissionId || r.id,
        attemptNumber: r.attempt_number || r.payload?.attemptNumber || idx + 1,
        totalScore: r.payload?.totalScore ?? r.score ?? 0,
        maxScore: r.payload?.maxScore ?? r.max_score ?? 100,
        percentage: r.payload?.percentage ?? r.percentage ?? 0,
        submittedAt: r.payload?.submittedAt || r.submitted_at || r.created_at,
      }));
      const baseMaxAttempts = Math.max(1, Number(matchedExam?.maxAttempts) || 1);
      const extraAttempts = Math.max(0, Number(grants?.[examId]) || 0);
      const effectiveMaxAttempts = baseMaxAttempts + extraAttempts;
      const savedProfileCount = Math.max(0, Number(studentNorm?.examResults?.[examId]?.attemptsCount) || 0);
      const attemptsUsed = Math.max(submissions.length, savedProfileCount);
      const remainingAttempts = Math.max(0, effectiveMaxAttempts - attemptsUsed);
      const hasExhaustedAttempts = !staffCheck.isStaff && attemptsUsed >= effectiveMaxAttempts;

      let examPayload = null;
      if (matchedExam) {
        const isFree = Number(matchedExam.__coursePrice || 0) === 0 || !matchedExam.courseId;
        let canViewExam = staffCheck.isStaff || isFree;
        if (!canViewExam && matchedExam.courseId) {
          const enrolled = await getStudentActiveSubscribedCourseIds(serverSupabase, {
            studentId: canonicalStudentId,
            authUid: user.id,
            rowEnrolled: studentNorm?.enrolledCourseIds || [],
          });
          canViewExam = enrolled.includes(String(matchedExam.courseId));
        }
        if (canViewExam) {
          examPayload = staffCheck.isStaff
            ? matchedExam
            : hasExhaustedAttempts
            ? { ...sanitizeExamForStudent(matchedExam), questions: [] }
            : sanitizeExamForStudent(matchedExam);
        }
      }

      return new Response(JSON.stringify({
        success: true,
        examId,
        studentId: canonicalStudentId,
        courseId: matchedExam?.courseId || courseIdParam || '',
        courseTitle: matchedExam?.__courseTitle || '',
        lessonTitle: matchedExam?.__lessonTitle || '',
        baseMaxAttempts,
        extraAttempts,
        effectiveMaxAttempts,
        attemptsUsed,
        remainingAttempts,
        hasExhaustedAttempts,
        submissions,
        latestSubmission: submissions.length > 0 ? submissions[submissions.length - 1] : null,
        exam: examPayload,
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل تحميل سجل محاولات الامتحان.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 17b. Admin / Teacher / Support: Grant Extra Exam Attempt (+1)
  if (path === '/api/admin/exams/grant-attempt' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح: صلاحية الإدارة أو المعلم أو الدعم الفني مطلوبة.' }), { status: 403, headers: corsHeaders });
    }
    try {
      const body = await request.json().catch(() => ({}));
      const studentId = String(body?.studentId || '').trim();
      const examId = String(body?.examId || '').trim();
      const courseId = String(body?.courseId || '').trim();
      const increment = 1;
      if (!studentId || !examId) {
        return new Response(JSON.stringify({ error: 'معرف الطالب ومعرف الامتحان مطلوبان.' }), { status: 400, headers: corsHeaders });
      }
      const staffDb = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token) || serverSupabase);
      const studentRow = await findPlatformUserRow(staffDb, { id: studentId });
      const canonicalStudentId = String(studentRow?.id || studentId);
      const studentAuthUid = isValidUuid(studentRow?.auth_uid) ? studentRow.auth_uid : (isValidUuid(studentId) ? studentId : null);
      const studentNorm = normalizePlatformUserRow(studentRow);
      const existingGrants = await getStudentExtraAttemptGrants(staffDb, {
        studentId: canonicalStudentId,
        authUid: studentAuthUid,
        strict: true,
      });
      const nextExtra = (Number(existingGrants[examId]) || 0) + increment;
      const nowIso = new Date().toISOString();

      const grantRes = await staffDb.from('exam_attempt_grants').upsert({
        id: makeDeterministicId('grant', canonicalStudentId, examId),
        student_id: canonicalStudentId,
        ...(studentAuthUid ? { auth_uid: studentAuthUid } : {}),
        exam_id: examId,
        course_id: courseId || null,
        extra_attempts: nextExtra,
        granted_by: authRes.user.id,
        granted_by_name: authRes.normUser?.name || authRes.user.email || 'الإدارة',
        updated_at: nowIso,
      }, { onConflict: 'student_id,exam_id' });
      if (grantRes.error) {
        const msg = /does not exist|relation/i.test(String(grantRes.error.message || ''))
          ? 'جدول exam_attempt_grants غير موجود في قاعدة البيانات. يرجى تشغيل كود SQL Editor أولاً.'
          : (grantRes.error.message || 'تعذر حفظ المحاولة الإضافية في قاعدة البيانات.');
        return new Response(JSON.stringify({ success: false, error: msg }), { status: 500, headers: corsHeaders });
      }

      const updatedGrants = { ...existingGrants, [examId]: nextExtra };
      if (studentRow && studentNorm) {
        const dbRec = buildPlatformUserDbRecord({ ...studentNorm, examAttemptGrants: updatedGrants, updatedAt: nowIso }, studentRow, studentAuthUid);
        await staffDb.from('platform_users').upsert(dbRec, { onConflict: 'id' });
      }

      const matchedExam = await findExamDefinitionWorker(examId, courseId);
      const baseMaxAttempts = Math.max(1, Number(matchedExam?.maxAttempts) || 1);

      return new Response(JSON.stringify({
        success: true,
        studentId: canonicalStudentId,
        examId,
        extraAttempts: nextExtra,
        baseMaxAttempts,
        effectiveMaxAttempts: baseMaxAttempts + nextExtra,
        grants: updatedGrants,
        message: 'تم منح الطالب محاولة إضافية (أخيرة) بنجاح.',
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    } catch (err) {
      return new Response(JSON.stringify({ success: false, error: err?.message || 'فشل منح المحاولة الإضافية.' }), { status: 500, headers: corsHeaders });
    }
  }

  // 17c. Admin / Staff: Read Student Exam Attempt Grants
  if (path === '/api/admin/exams/grants' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const studentId = String(url.searchParams.get('studentId') || '').trim();
    if (!studentId) {
      return new Response(JSON.stringify({ success: true, grants: {} }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }
    const staffDb = sbServiceKey ? serverSupabase : (createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token) || serverSupabase);
    const studentRow = await findPlatformUserRow(staffDb, { id: studentId });
    const grants = await getStudentExtraAttemptGrants(staffDb, {
      studentId: String(studentRow?.id || studentId),
      authUid: studentRow?.auth_uid || null,
    });
    return new Response(JSON.stringify({ success: true, grants }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/exams/submit' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const { user, staff: staffCheck, normUser, userRow } = authRes;
    const body = await request.json().catch(() => ({}));
    const {
      examId,
      courseId,
      courseTitle,
      lessonTitle,
      examTitle,
      studentId: bodyStudentId,
      studentName: bodyStudentName,
      studentPhone: bodyStudentPhone,
      parentPhone: bodyParentPhone,
      studentSchoolYear: bodyStudentSchoolYear,
      startedAt,
      submittedAtFormatted,
      durationTakenFormatted,
      durationMinutes,
      mcqAnswers,
      essayAnswers,
      essayAnswerImages,
      essayAnswerAudio,
      essayAnswerTranscripts,
      durationTakenSeconds,
      passingPercentage,
    } = body || {};

    if (!examId) {
      return new Response(JSON.stringify({ error: 'بيانات تسليم الامتحان غير مكتملة.' }), { status: 400, headers: corsHeaders });
    }

    // Resolve caller's canonical platform_users record so students whose id !== auth_uid are not rejected
    const phone = extractPhoneFromAuthUser(user);
    const studentRow = staffCheck.isStaff && bodyStudentId && bodyStudentId !== user.id
      ? await findPlatformUserRow(serverSupabase, { id: bodyStudentId, phone: bodyStudentPhone })
      : (userRow || await findPlatformUserRow(serverSupabase, { id: user.id, authUid: user.id, email: user.email, phone: phone || bodyStudentPhone }));
    const resolvedStudentNorm = normalizePlatformUserRow(studentRow) || normUser;
    const canonicalStudentId = String(studentRow?.id || resolvedStudentNorm?.id || user.id);

    if (!staffCheck.isStaff && bodyStudentId && String(bodyStudentId) !== user.id && String(bodyStudentId) !== canonicalStudentId) {
      return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك تسليم امتحان نيابةً عن طالب آخر.' }), {
        status: 403,
        headers: corsHeaders,
      });
    }
    const studentUid = staffCheck.isStaff && bodyStudentId ? String(bodyStudentId) : canonicalStudentId;

    // Load authoritative exam definition FIRST (never trust client maxAttempts or answers)
    const matchedExam = await findExamDefinitionWorker(examId, courseId);
    if (!matchedExam || !Array.isArray(matchedExam.questions) || matchedExam.questions.length === 0) {
      return new Response(JSON.stringify({ error: 'تعذر العثور على نموذج الامتحان المعتمد على الخادم للتصحيح.' }), {
        status: 404,
        headers: corsHeaders,
      });
    }

    const examDb = sbServiceKey ? serverSupabase : createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token);
    if (!examDb) {
      return new Response(
        JSON.stringify({ success: false, error: 'تعذر تهيئة اتصال قاعدة البيانات لتسليم الامتحان.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const isStaffSelfPreview =
      staffCheck.isStaff &&
      (!bodyStudentId || String(bodyStudentId) === String(user.id) || String(bodyStudentId) === canonicalStudentId);

    const baseMaxAttempts = Math.max(1, Number(matchedExam.maxAttempts) || 1);
    const grants = isStaffSelfPreview
      ? {}
      : await getStudentExtraAttemptGrants(examDb, {
          studentId: studentUid,
          authUid: studentRow?.auth_uid || (staffCheck.isStaff ? null : user.id),
        });
    const extraAttempts = Math.max(0, Number(grants?.[examId]) || 0);
    const effectiveMaxAttempts = baseMaxAttempts + extraAttempts;

    const studentIdVariants = Array.from(new Set([studentUid, staffCheck.isStaff ? studentRow?.auth_uid : user.id].filter(Boolean).map(String)));
    let prevSubsRes = isStaffSelfPreview
      ? { data: [], error: null }
      : await examDb
          .from('exam_submissions')
          .select('id, attempt_number, payload, created_at')
          .in('student_id', studentIdVariants)
          .eq('exam_id', examId)
          .order('created_at', { ascending: true });
    if (prevSubsRes?.error && /column .* does not exist/i.test(String(prevSubsRes.error.message || ''))) {
      prevSubsRes = await examDb
        .from('exam_submissions')
        .select('id, payload, created_at')
        .in('student_id', studentIdVariants)
        .eq('exam_id', examId)
        .order('created_at', { ascending: true });
    }
    if (prevSubsRes?.error) {
      return new Response(
        JSON.stringify({ success: false, error: 'تعذر التحقق من سجل محاولاتك السابقة. يرجى إعادة المحاولة.' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const priorSubs = Array.isArray(prevSubsRes?.data) ? prevSubsRes.data : [];
    const savedProfileCount = Math.max(0, Number(resolvedStudentNorm?.examResults?.[examId]?.attemptsCount) || 0);
    const totalPriorAttempts = Math.max(priorSubs.length, savedProfileCount);
    const maxPriorAttemptNum = priorSubs.reduce((mx, r) => Math.max(mx, Number(r?.attempt_number || r?.payload?.attemptNumber) || 0), 0);
    if (!staffCheck.isStaff && totalPriorAttempts >= effectiveMaxAttempts) {
      const profilePrev = resolvedStudentNorm?.examResults?.[examId];
      const lastSub = priorSubs.length > 0
        ? (priorSubs[priorSubs.length - 1]?.payload || {})
        : profilePrev
        ? {
            submissionId: `profile_${examId}_${totalPriorAttempts}`,
            examId,
            studentId: studentUid,
            totalScore: profilePrev.score ?? 0,
            maxScore: profilePrev.maxScore ?? 100,
            percentage: profilePrev.percentage ?? 0,
            passed: Boolean(profilePrev.passed),
            status: profilePrev.status || 'graded',
            attemptNumber: totalPriorAttempts,
            submittedAt: profilePrev.submittedAt || profilePrev.completedAt || '',
            durationTakenFormatted: profilePrev.durationTakenFormatted || '',
            durationTakenSeconds: profilePrev.durationTakenSeconds || 0,
            isSubmitted: true,
          }
        : {};
      return new Response(JSON.stringify({
        success: true,
        alreadySubmitted: true,
        attemptsExhausted: true,
        submission: lastSub,
        totalScore: lastSub?.totalScore ?? lastSub?.score ?? 0,
        maxScore: lastSub?.maxScore ?? 100,
        percentage: lastSub?.percentage ?? 0,
        attemptNumber: totalPriorAttempts,
        attemptsUsed: totalPriorAttempts,
        baseMaxAttempts,
        extraAttempts,
        effectiveMaxAttempts,
        maxAttempts: effectiveMaxAttempts,
        remainingAttempts: 0,
        message: 'لقد استنفدت جميع محاولاتك المتاحة لهذا الامتحان.',
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }

    const questionSolutions = {};
    let mcqScore = 0;
    let totalPossibleMcq = 0;
    let totalPossibleEssay = 0;

    matchedExam.questions.forEach((q, idx) => {
      const qId = String(q.id || `q_${idx}`);
      const qMarks = Number(q.marks) > 0 ? Number(q.marks) : 10;
      const isMCQ = q.type === 'mcq' || (!q.type && Array.isArray(q.options) && q.options.length > 0);
      questionSolutions[qId] = {
        correctOptionIndex: q.correctOptionIndex,
        modelAnswer: q.modelAnswer,
        modelAnswerImage: q.modelAnswerImage,
        rubricCriteria: q.rubricCriteria,
        explanation: q.explanation,
      };
      if (isMCQ) {
        totalPossibleMcq += qMarks;
        const studentAnswer = mcqAnswers?.[qId] ?? mcqAnswers?.[q.id] ?? mcqAnswers?.[`q_${idx}`];
        const correctOpt = q.correctOptionIndex;
        if (
          studentAnswer !== undefined &&
          studentAnswer !== null &&
          correctOpt !== undefined &&
          correctOpt !== null &&
          Number(studentAnswer) === Number(correctOpt)
        ) {
          mcqScore += qMarks;
        }
      } else {
        totalPossibleEssay += qMarks;
      }
    });

    const finalTotalScore = mcqScore;
    const finalMaxScore = totalPossibleMcq + totalPossibleEssay > 0 ? totalPossibleMcq + totalPossibleEssay : 100;
    const hasEssayQuestions =
      totalPossibleEssay > 0 ||
      (essayAnswers && Object.keys(essayAnswers).length > 0) ||
      (essayAnswerImages && Object.keys(essayAnswerImages).length > 0);
    const submissionStatus = hasEssayQuestions ? 'under_review' : 'graded';
    const finalPercentage = finalMaxScore > 0 ? Math.round((finalTotalScore / finalMaxScore) * 100) : 0;
    const effectivePassingPct = Number(matchedExam?.passingPercentage) || Number(passingPercentage) || 60;
    const isPassed = submissionStatus === 'under_review' ? false : finalPercentage >= effectivePassingPct;
    const currentAttemptIndex = isStaffSelfPreview ? 0 : Math.max(totalPriorAttempts, maxPriorAttemptNum) + 1;
    const submissionId = isStaffSelfPreview
      ? `preview-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      : `${makeDeterministicId('sub', studentUid, examId)}__att_${currentAttemptIndex}`;
    const submittedIso = new Date().toISOString();
    const nowFormatted = submittedAtFormatted || new Date().toLocaleString('ar-EG');

    const resolvedStudentName = resolvePreferredPersonName(
      resolvedStudentNorm?.name,
      normUser?.name,
      bodyStudentName,
      user.user_metadata
    ) || 'طالب مسجل';

    const submissionData = {
      id: submissionId,
      submissionId,
      examId,
      courseId: courseId || matchedExam.courseId || '',
      courseTitle: courseTitle || matchedExam.__courseTitle || 'كورس تعليمي',
      lessonTitle: lessonTitle || matchedExam.__lessonTitle || 'درس امتحاني',
      examTitle: examTitle || matchedExam.title || 'اختبار منصة المتفلسفة',
      studentId: studentUid,
      studentName: resolvedStudentName,
      studentPhone: resolvedStudentNorm?.phone || normUser?.phone || bodyStudentPhone || '',
      parentPhone: resolvedStudentNorm?.parentPhone || normUser?.parentPhone || bodyParentPhone || '',
      studentSchoolYear: resolvedStudentNorm?.schoolYear || normUser?.schoolYear || bodyStudentSchoolYear || 'الصف الأول الثانوي',
      mcqAnswers: mcqAnswers || {},
      essayAnswers: essayAnswers || {},
      essayAnswerImages: essayAnswerImages || {},
      essayAnswerAudio: essayAnswerAudio || {},
      essayAnswerTranscripts: essayAnswerTranscripts || {},
      essayGrades: {},
      status: submissionStatus,
      passingPercentage: effectivePassingPct,
      attemptNumber: currentAttemptIndex,
      maxAttempts: effectiveMaxAttempts,
      baseMaxAttempts,
      extraAttempts,
      mcqScore,
      totalPossibleMcq,
      essayScore: 0,
      totalPossibleEssay,
      totalScore: finalTotalScore,
      maxScore: finalMaxScore,
      score: finalTotalScore,
      percentage: finalPercentage,
      durationMinutes: Number(durationMinutes) || Number(matchedExam.durationMinutes) || 30,
      durationTakenSeconds: durationTakenSeconds || 0,
      durationTakenFormatted: durationTakenFormatted || '',
      startedAt: startedAt || nowFormatted,
      submittedAt: nowFormatted,
      submittedAtIso: submittedIso,
      createdAt: submittedIso,
      totalQuestions: Array.isArray(matchedExam.questions) ? matchedExam.questions.length : 0,
      isSubmitted: true,
      passed: isPassed,
    };

    if (isStaffSelfPreview) {
      return new Response(JSON.stringify({
        success: true,
        isPreview: true,
        submission: { ...submissionData, isPreview: true },
        questionSolutions,
        totalScore: finalTotalScore,
        maxScore: finalMaxScore,
        percentage: finalPercentage,
        passed: isPassed,
        attemptNumber: 0,
        attemptsUsed: 0,
        baseMaxAttempts,
        extraAttempts: 0,
        effectiveMaxAttempts: baseMaxAttempts,
        maxAttempts: baseMaxAttempts,
        remainingAttempts: baseMaxAttempts,
        message: 'معاينة تجريبية للإدارة / المعلمة — لم يتم تسجيل محاولة في قاعدة البيانات.',
      }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }

    const fullSubRow = {
      id: submissionId,
      student_id: String(studentUid),
      course_id: courseId || matchedExam.courseId || null,
      exam_id: examId,
      attempt_number: currentAttemptIndex,
      score: finalTotalScore,
      max_score: finalMaxScore,
      percentage: finalPercentage,
      passed: isPassed,
      submitted_at: submittedIso,
      payload: submissionData,
    };
    let subSaveRes = await examDb.from('exam_submissions').insert(fullSubRow);
    if (subSaveRes.error && /column .* does not exist/i.test(String(subSaveRes.error.message || ''))) {
      subSaveRes = await examDb.from('exam_submissions').insert({
        id: submissionId,
        student_id: String(studentUid),
        course_id: courseId || matchedExam.courseId || null,
        exam_id: examId,
        payload: submissionData,
      });
    }
    if (subSaveRes?.error) {
      const errCode = String(subSaveRes.error.code || '');
      const errMsg = String(subSaveRes.error.message || '');
      if (errCode === '23505' || /duplicate key/i.test(errMsg)) {
        let existingRes = await examDb.from('exam_submissions').select('payload').eq('id', submissionId).maybeSingle();
        if (!existingRes?.data) {
          existingRes = await examDb
            .from('exam_submissions')
            .select('payload')
            .eq('student_id', String(studentUid))
            .eq('exam_id', examId)
            .eq('attempt_number', currentAttemptIndex)
            .maybeSingle();
        }
        const savedSub = existingRes?.data?.payload || submissionData;
        return new Response(JSON.stringify({
          success: true,
          alreadySubmitted: true,
          attemptsExhausted: currentAttemptIndex >= effectiveMaxAttempts,
          submission: savedSub,
          totalScore: savedSub?.totalScore ?? finalTotalScore,
          maxScore: savedSub?.maxScore ?? finalMaxScore,
          percentage: savedSub?.percentage ?? finalPercentage,
          attemptNumber: currentAttemptIndex,
          attemptsUsed: currentAttemptIndex,
          baseMaxAttempts,
          extraAttempts,
          effectiveMaxAttempts,
          maxAttempts: effectiveMaxAttempts,
          remainingAttempts: Math.max(0, effectiveMaxAttempts - currentAttemptIndex),
          message: 'تم تسجيل هذه المحاولة مسبقاً.',
        }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
      return new Response(
        JSON.stringify({ success: false, error: 'تعذر حفظ محاولة الامتحان في قاعدة البيانات. يرجى إعادة المحاولة.' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    try {
      const targetUserRow = studentRow || await findPlatformUserRow(examDb, {
        id: studentUid,
        authUid: staffCheck.isStaff ? undefined : user.id,
        phone: resolvedStudentNorm?.phone || bodyStudentPhone,
      });
      if (targetUserRow) {
        const norm = normalizePlatformUserRow(targetUserRow);
        const prevRes = norm.examResults?.[examId];
        norm.examResults = {
          ...(norm.examResults || {}),
          [examId]: {
            score: finalTotalScore,
            maxScore: finalMaxScore,
            percentage: finalPercentage,
            passed: submissionStatus === 'under_review' ? false : prevRes?.passed ? true : isPassed,
            status: submissionStatus,
            attemptsCount: currentAttemptIndex,
            extraAttempts,
            effectiveMaxAttempts,
            completedAt: nowFormatted,
            startedAt: startedAt || prevRes?.startedAt || nowFormatted,
            submittedAt: nowFormatted,
            durationTakenSeconds: durationTakenSeconds ?? prevRes?.durationTakenSeconds ?? 0,
            durationTakenFormatted: durationTakenFormatted || prevRes?.durationTakenFormatted || '',
          },
        };
        norm.updatedAt = new Date().toISOString();
        const dbRec = buildPlatformUserDbRecord(norm, targetUserRow, targetUserRow.auth_uid || (staffCheck.isStaff ? null : user.id));
        await examDb.from('platform_users').upsert(dbRec, { onConflict: 'id' });
      }
    } catch {}

    return new Response(JSON.stringify({
      success: true,
      submission: submissionData,
      questionSolutions,
      totalScore: finalTotalScore,
      maxScore: finalMaxScore,
      percentage: finalPercentage,
      passed: isPassed,
      attemptNumber: currentAttemptIndex,
      attemptsUsed: currentAttemptIndex,
      baseMaxAttempts,
      extraAttempts,
      effectiveMaxAttempts,
      maxAttempts: effectiveMaxAttempts,
      remainingAttempts: Math.max(0, effectiveMaxAttempts - currentAttemptIndex),
      message: 'تم تسليم ورقة الإجابة وتصحيحها واعتماد النتيجة بنجاح في سجل الطالب.',
    }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
  }

  if (path === '/api/teacher/grade-essay' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff) {
      return new Response(JSON.stringify({ error: 'صلاحية غير كافية: التصحيح مخصص للمعلمين والإدارة.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    const { submissionId, essayGrades } = body || {};
    if (!submissionId || !essayGrades || typeof essayGrades !== 'object') {
      return new Response(JSON.stringify({ error: 'بيانات التصحيح غير مكتملة.' }), { status: 400, headers: corsHeaders });
    }
    const essayScore = Object.values(essayGrades).reduce((sum, g) => sum + (Number(g?.awardedMarks) || 0), 0);
    const subRes = await serverSupabase.from('exam_submissions').select('*').eq('id', submissionId).maybeSingle();
    const targetSub = subRes?.data?.payload;
    if (!targetSub) {
      return new Response(JSON.stringify({ error: 'ورقة الإجابة غير موجودة.' }), { status: 404, headers: corsHeaders });
    }
    const totalScore = (Number(targetSub.mcqScore ?? targetSub.score) || 0) + essayScore;
    const maxScore = Number(targetSub.maxScore) || 100;
    const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
    const passed = percentage >= (Number(targetSub.passingPercentage) || 60);
    const nowIso = new Date().toISOString();
    const updatedSubmission = {
      ...targetSub,
      id: submissionId,
      submissionId,
      essayGrades,
      essayScore,
      totalScore,
      score: totalScore,
      percentage,
      passed,
      status: 'graded',
      reviewedAt: nowIso,
      reviewedBy: authRes.normUser?.name || authRes.user?.email || 'المعلم المعتمد',
      updatedAt: nowIso,
    };
    const fullGradeRow = {
      id: submissionId,
      student_id: String(updatedSubmission.studentId || subRes.data.student_id),
      course_id: updatedSubmission.courseId || subRes.data.course_id || null,
      exam_id: updatedSubmission.examId || subRes.data.exam_id || null,
      attempt_number: Math.max(1, Number(updatedSubmission.attemptNumber || subRes.data.attempt_number) || 1),
      score: totalScore,
      max_score: maxScore,
      percentage,
      passed,
      submitted_at: updatedSubmission.submittedAtIso || subRes.data.submitted_at || nowIso,
      payload: updatedSubmission,
    };
    let gradeSaveRes = await serverSupabase.from('exam_submissions').upsert(fullGradeRow, { onConflict: 'id' });
    if (gradeSaveRes?.error && /column .* does not exist/i.test(String(gradeSaveRes.error.message || ''))) {
      gradeSaveRes = await serverSupabase.from('exam_submissions').upsert({
        id: submissionId,
        student_id: fullGradeRow.student_id,
        course_id: fullGradeRow.course_id,
        exam_id: fullGradeRow.exam_id,
        payload: updatedSubmission,
      }, { onConflict: 'id' });
    }
    if (gradeSaveRes?.error) {
      return new Response(JSON.stringify({
        success: false,
        error: gradeSaveRes.error.message || 'تعذر حفظ درجات التصحيح في قاعدة البيانات.',
      }), { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
    }

    if (updatedSubmission.studentId && updatedSubmission.examId) {
      try {
        const studentRow = await findPlatformUserRow(serverSupabase, { id: updatedSubmission.studentId });
        if (studentRow) {
          const norm = normalizePlatformUserRow(studentRow);
          norm.examResults = {
            ...(norm.examResults || {}),
            [updatedSubmission.examId]: {
              ...(norm.examResults?.[updatedSubmission.examId] || {}),
              score: updatedSubmission.totalScore,
              maxScore: updatedSubmission.maxScore,
              percentage: updatedSubmission.percentage,
              passed: updatedSubmission.passed,
              status: 'graded',
              completedAt: nowIso.split('T')[0],
            },
          };
          const dbRec = buildPlatformUserDbRecord(norm, studentRow, studentRow.auth_uid || null);
          await serverSupabase.from('platform_users').upsert(dbRec, { onConflict: 'id' });
        }
      } catch {}
    }

    return new Response(JSON.stringify({
      success: true,
      submission: updatedSubmission,
      message: 'تم حفظ وتوثيق درجات التصحيح بنجاح.',
    }), { headers: { 'Content-Type': 'application/json', ...corsHeaders } });
  }

  const reviewSolutionsMatch = path.match(/^\/api\/exams\/([^/]+)\/review-solutions$/);
  if (reviewSolutionsMatch && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const examId = decodeURIComponent(reviewSolutionsMatch[1]);
    const courseId = url.searchParams.get('courseId') || undefined;
    if (!authRes.staff.isStaff) {
      const ownStudentIds = Array.from(
        new Set([authRes.user.id, authRes.normUser?.id, authRes.userRow?.id, authRes.userRow?.auth_uid].filter(Boolean).map(String))
      );
      const examDb = sbServiceKey ? serverSupabase : createUserScopedSupabase(sbUrl, sbAnonKey, authRes.token);
      const subCheck = examDb
        ? await examDb
            .from('exam_submissions')
            .select('id')
            .in('student_id', ownStudentIds)
            .eq('exam_id', examId)
            .limit(1)
        : { data: [] };
      const hasResult = Boolean(authRes.normUser?.examResults?.[examId]);
      if (!subCheck?.data?.length && !hasResult) {
        return new Response(JSON.stringify({ error: 'غير مصرح: نموذج الإجابة متاح فقط بعد تسليم الامتحان.' }), {
          status: 403,
          headers: corsHeaders,
        });
      }
    }
    const matchedExam = await findExamDefinitionWorker(examId, courseId);
    if (!matchedExam || !Array.isArray(matchedExam.questions)) {
      return new Response(JSON.stringify({ success: true, questionSolutions: {}, questions: [] }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }
    const questionSolutions = {};
    const questions = [];
    matchedExam.questions.forEach((q, idx) => {
      const qId = String(q.id || `q_${idx}`);
      const isMCQ = q.type === 'mcq' || (!q.type && Array.isArray(q.options) && q.options.length > 0);
      questionSolutions[qId] = {
        correctOptionIndex: q.correctOptionIndex,
        modelAnswer: q.modelAnswer,
        modelAnswerImage: q.modelAnswerImage,
        rubricCriteria: q.rubricCriteria,
        explanation: q.explanation,
      };
      questions.push({
        id: qId,
        type: isMCQ ? 'mcq' : 'essay',
        questionText: q.questionText || '',
        questionImage: q.questionImage || '',
        marks: Number(q.marks) > 0 ? Number(q.marks) : 10,
        options: Array.isArray(q.options) ? q.options : [],
        optionImages: Array.isArray(q.optionImages) ? q.optionImages : [],
      });
    });
    return new Response(JSON.stringify({ success: true, questionSolutions, questions }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // ==========================================
  // 18. LESSON Q&A ("اسأل المستر تحت كل حصة")
  // ==========================================
  if (path === '/api/lesson-qa' && request.method === 'GET') {
    const courseId = url.searchParams.get('courseId');
    const lessonId = url.searchParams.get('lessonId');
    let items = (await getStoreDoc('lesson_qa', [])) || [];
    if (!Array.isArray(items)) items = [];
    if (courseId) items = items.filter((i) => String(i.courseId) === String(courseId));
    if (lessonId) items = items.filter((i) => String(i.lessonId) === String(lessonId));
    return new Response(JSON.stringify({ items }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/lesson-qa/ask' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const body = await request.json().catch(() => ({}));
    const { courseId, lessonId, lessonTitle, studentId, studentName, studentGrade, questionText, imageUrl, videoTimestamp } = body || {};
    if (!courseId || !questionText || !String(questionText).trim()) {
      return new Response(JSON.stringify({ error: 'يرجى كتابة السؤال أولاً.' }), { status: 400, headers: corsHeaders });
    }
    const effectiveStudentId = authRes.staff.isStaff ? (studentId || authRes.user.id) : authRes.user.id;
    const nowFormatted = new Date().toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const newItem = {
      id: `qa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      courseId: String(courseId),
      lessonId: String(lessonId || 'general'),
      lessonTitle: String(lessonTitle || 'سؤال عام على الكورس'),
      studentId: String(effectiveStudentId),
      studentName: resolvePreferredPersonName(studentName, authRes.normUser?.name) || 'طالب المنصة',
      studentGrade: String(studentGrade || ''),
      questionText: String(questionText).trim(),
      imageUrl: imageUrl || undefined,
      videoTimestamp: videoTimestamp || undefined,
      isResolved: false,
      createdAt: nowFormatted,
      replies: [],
    };
    const items = (await getStoreDoc('lesson_qa', [])) || [];
    const list = Array.isArray(items) ? [newItem, ...items] : [newItem];
    await setStoreDoc('lesson_qa', list);
    return new Response(JSON.stringify({ success: true, item: newItem, items: list }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const qaReplyMatch = path.match(/^\/api\/lesson-qa\/([^/]+)\/reply$/);
  if (qaReplyMatch && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const qaId = decodeURIComponent(qaReplyMatch[1]);
    const body = await request.json().catch(() => ({}));
    if (!body?.text || !String(body.text).trim()) {
      return new Response(JSON.stringify({ error: 'يرجى كتابة نص الرد.' }), { status: 400, headers: corsHeaders });
    }
    const items = (await getStoreDoc('lesson_qa', [])) || [];
    const list = Array.isArray(items) ? [...items] : [];
    const idx = list.findIndex((i) => String(i.id) === qaId);
    if (idx < 0) {
      return new Response(JSON.stringify({ error: 'السؤال غير موجود.' }), { status: 404, headers: corsHeaders });
    }
    const role = authRes.staff.role || 'student';
    const nowFormatted = new Date().toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const newReply = {
      id: `qar_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorId: String(authRes.user.id),
      authorName: String(body.authorName || authRes.normUser?.name || (authRes.staff.isStaff ? 'المعلم' : 'طالب')),
      authorRole: role,
      text: String(body.text).trim(),
      imageUrl: body.imageUrl || undefined,
      createdAt: nowFormatted,
    };
    list[idx].replies = [...(Array.isArray(list[idx].replies) ? list[idx].replies : []), newReply];
    if (authRes.staff.isStaff) list[idx].isResolved = true;
    await setStoreDoc('lesson_qa', list);
    return new Response(JSON.stringify({ success: true, item: list[idx], items: list }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const qaDeleteMatch = path.match(/^\/api\/lesson-qa\/([^/]+)$/);
  if (qaDeleteMatch && request.method === 'DELETE') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const qaId = decodeURIComponent(qaDeleteMatch[1]);
    const items = (await getStoreDoc('lesson_qa', [])) || [];
    const list = Array.isArray(items) ? [...items] : [];
    const target = list.find((i) => String(i.id) === qaId);
    if (!target) {
      return new Response(JSON.stringify({ error: 'السؤال غير موجود.' }), { status: 404, headers: corsHeaders });
    }
    if (!authRes.staff.isStaff && target.studentId !== authRes.user.id) {
      return new Response(JSON.stringify({ error: 'غير مصرح: لا يمكنك حذف سؤال طالب آخر.' }), { status: 403, headers: corsHeaders });
    }
    const nextList = list.filter((i) => String(i.id) !== qaId);
    await setStoreDoc('lesson_qa', nextList);
    return new Response(JSON.stringify({ success: true, items: nextList }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // ==========================================
  // 19. ACCESS CODES & WALLET CODES SYNC
  // ==========================================
  if (path === '/api/access-codes' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const map = new Map();
    try {
      const dbRes = await serverSupabase.from('access_codes').select('*');
      if (Array.isArray(dbRes?.data)) {
        for (const r of dbRes.data) {
          const item = { ...(r.payload || {}), code: r.code, courseId: r.course_id || r.payload?.courseId, isUsed: Boolean(r.is_used) };
          if (item.code) map.set(String(item.code).toUpperCase(), item);
        }
      }
    } catch {}
    const storeList = (await getStoreDoc('access_codes', [])) || [];
    if (Array.isArray(storeList)) {
      for (const c of storeList) {
        if (c?.code) map.set(String(c.code).toUpperCase(), c);
      }
    }
    return new Response(JSON.stringify({ success: true, codes: Array.from(map.values()) }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/access-codes/save' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    const codes = Array.isArray(body?.codes) ? body.codes : null;
    if (!codes) {
      return new Response(JSON.stringify({ error: 'صيغة أكواد الكورسات غير صالحة' }), { status: 400, headers: corsHeaders });
    }
    await setStoreDoc('access_codes', codes);
    try {
      const rows = codes
        .filter((c) => c && c.code)
        .map((c) => ({
          code: String(c.code).trim().toUpperCase(),
          course_id: c.courseId || '*',
          is_used: Boolean(c.isUsed),
          used_by: c.usedByStudentId || null,
          payload: c,
          updated_at: new Date().toISOString(),
        }));
      if (rows.length > 0) {
        await serverSupabase.from('access_codes').upsert(rows, { onConflict: 'code' });
      }
    } catch {}
    return new Response(JSON.stringify({ success: true, codes }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/wallet/codes' && request.method === 'GET') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const codes = (await getStoreDoc('wallet_codes', [])) || [];
    return new Response(JSON.stringify({ success: true, codes: Array.isArray(codes) ? codes : [] }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  if (path === '/api/wallet/codes/save' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    if (!authRes.staff.isStaff || !['admin', 'teacher'].includes(authRes.staff.role)) {
      return new Response(JSON.stringify({ error: 'غير مصرح.' }), { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => ({}));
    if (!Array.isArray(body?.codes)) {
      return new Response(JSON.stringify({ error: 'صيغة الأكواد غير صالحة' }), { status: 400, headers: corsHeaders });
    }
    await setStoreDoc('wallet_codes', body.codes);
    return new Response(JSON.stringify({ success: true, codes: body.codes }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  // ==========================================
  // 20. IMAGE STORAGE UPLOAD ENDPOINT
  // ==========================================
  if (path === '/api/storage/upload-image' && request.method === 'POST') {
    const authRes = await verifyAuthAndSingleSession(request, publicSupabase, serverSupabase, corsHeaders);
    if (!authRes.ok) return authRes.response;
    const body = await request.json().catch(() => ({}));
    const raw = String(body?.dataUrl || '').trim();
    const folder = String(body?.folder || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'general';
    const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return new Response(JSON.stringify({ success: false, error: 'صيغة الصورة غير صالحة.' }), { status: 400, headers: corsHeaders });
    }
    const mimeType = match[1].toLowerCase().replace('jpg', 'jpeg');
    const ext = mimeType.split('/')[1] || 'webp';
    const binStr = atob(match[2]);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    if (bytes.length === 0 || bytes.length > 4 * 1024 * 1024) {
      return new Response(JSON.stringify({ success: false, error: 'حجم الصورة يتجاوز الحد المسموح (4 ميجابايت).' }), { status: 400, headers: corsHeaders });
    }
    const safeFileName = `img_${folder}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const storagePath = `images/${folder}/${safeFileName}`;
    for (const bucket of ['course-materials', 'platform-media', 'public', 'uploads']) {
      try {
        const up = await serverSupabase.storage.from(bucket).upload(storagePath, bytes, {
          contentType: mimeType,
          upsert: true,
        });
        if (!up.error) {
          const pub = serverSupabase.storage.from(bucket).getPublicUrl(storagePath);
          if (pub?.data?.publicUrl) {
            return new Response(JSON.stringify({ success: true, url: pub.data.publicUrl, storage: 'supabase' }), {
              headers: { 'Content-Type': 'application/json', ...corsHeaders },
            });
          }
        }
      } catch {}
    }
    return new Response(JSON.stringify({ success: false, fallbackSuggested: true, error: 'Storage bucket unavailable' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  return new Response(JSON.stringify({ error: 'API endpoint not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
};
