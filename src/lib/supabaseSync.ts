import type {
  Competition,
  Course,
  CourseAccessCode,
  CourseExam,
  CourseLesson,
  ExamQuestion,
  LessonPdf,
  LessonVideo,
  PlatformNotification,
  PlatformSettings,
  StudentExamSubmission,
  User,
  WalletRechargeCode,
} from '../types';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import {
  extractRegistrationProfileFields,
  formatStudentDisplayName,
  isPlaceholderPersonName,
  mergePreservingUserFields,
  resolvePreferredPersonName,
} from '../utils/nameUtils';
import { mapSupabaseAuthErrorToArabic } from '../utils/authLoginHelpers';
import { stripVideoMediaSecretsForCatalog } from '../utils/courseSecurity';
import { getClientAuthHeaders } from '../utils/authToken';

export const DEFAULT_READ_TIMEOUT_MS = 4000;

export function createAbortTimeout(ms: number = DEFAULT_READ_TIMEOUT_MS): {
  signal: AbortSignal | undefined;
  clear: () => void;
  abort: () => void;
} {
  if (typeof AbortController === 'undefined') {
    return { signal: undefined, clear: () => {}, abort: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
    abort: () => {
      clearTimeout(timer);
      try { controller.abort(); } catch {}
    },
  };
}

export function withTimeout<T>(promise: PromiseLike<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

const PLATFORM_USER_COLUMNS =
  'id, auth_uid, email, phone, name, role, status, wallet_balance, enrolled_course_ids, profile_data, updated_at';
const PUBLIC_TEACHER_COLUMNS =
  'id, name, status, school_year, subject, specialty, avatar_url, teacher_bio';

const inFlightProfileRequests = new Map<string, Promise<User | null>>();
const inFlightCourseRequests = new Map<string, Promise<Course | null>>();

let lastSupabaseError: string | null = null;

export function getLastSupabaseError(): string | null {
  return lastSupabaseError;
}

export function setLastSupabaseError(msg: string | null): void {
  lastSupabaseError = msg;
}

export interface SupabaseHealthStatus {
  configured: boolean;
  connected: boolean;
  tablesReady: boolean;
  signedInEmail: string | null;
  rlsWriteReady?: boolean;
  error: string | null;
}

export async function checkSupabaseHealth(): Promise<SupabaseHealthStatus> {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      connected: false,
      tablesReady: false,
      signedInEmail: null,
      rlsWriteReady: false,
      error: 'متغيرات البيئة إعدادات الاتصال غير مضافة في هذا البناء.',
    };
  }
  const client = getSupabaseClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      tablesReady: false,
      signedInEmail: null,
      rlsWriteReady: false,
      error: 'تعذر تهيئة عميل قاعدة البيانات.',
    };
  }
  try {
    let signedInEmail: string | null = null;
    try {
      const { data: sessionData } = await client.auth.getSession();
      signedInEmail = sessionData?.session?.user?.email || null;
    } catch {}

    const { error } = await client.from('courses').select('id').limit(1);
    if (error) {
      const msg = error.message || 'خطأ في الاستعلام';
      const tablesMissing = /does not exist|relation|42P01|schema cache/i.test(msg);
      lastSupabaseError = tablesMissing
        ? 'جداول قاعدة البيانات غير منشأة بعد — نفّذ ملف ملف قاعدة البيانات داخل SQL Editor في قاعدة البيانات.'
        : msg;
      return {
        configured: true,
        connected: false,
        tablesReady: !tablesMissing,
        signedInEmail,
        rlsWriteReady: Boolean(signedInEmail),
        error: lastSupabaseError,
      };
    }

    lastSupabaseError = null;
    return {
      configured: true,
      connected: true,
      tablesReady: true,
      signedInEmail,
      rlsWriteReady: Boolean(signedInEmail),
      error: null,
    };
  } catch (err: any) {
    lastSupabaseError = err?.message || 'تعذر الاتصال بالخادم';
    return {
      configured: true,
      connected: false,
      tablesReady: false,
      signedInEmail: null,
      rlsWriteReady: false,
      error: lastSupabaseError,
    };
  }
}

export function subscribeToSupabaseAuthChanges(
  callback: (user: User | null) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange(async (event, session) => {
    if (!session?.user) {
      if (event === 'SIGNED_OUT') {
        callback(null);
      }
      return;
    }
    const profile = await fetchOwnSupabaseProfile(session.user);
    if ((profile as any)?._accountDeleted) {
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      callback(null);
      return;
    }
    if (profile) {
      callback(profile);
    }
  });
  return () => {
    try {
      data?.subscription?.unsubscribe();
    } catch {}
  };
}

// ============================================================================
// Protected Course Catalog / Media Split (Row-Level Security Enforcement)
// Public catalog hides video URLs, PDF fileUrls, and exam answer keys.
// Only authenticated enrolled students and staff can read protected_course_media.
// ============================================================================

interface ProtectedVideoMedia {
  url?: string;
  originalUrl?: string;
  vcdnHlsUrl?: string;
  vcdnEmbedUrl?: string;
  vcdnVideoId?: string;
  sourceType?: string;
  muxPlaybackId?: string;
  muxAssetId?: string;
}

interface ProtectedPdfMedia {
  fileUrl?: string;
}

interface ProtectedQuestionKey {
  correctOptionIndex?: number;
  modelAnswer?: string;
  modelAnswerImage?: string;
}

interface ProtectedCourseMediaPayload {
  videos: Record<string, ProtectedVideoMedia>;
  pdfs: Record<string, ProtectedPdfMedia>;
  questionKeys: Record<string, ProtectedQuestionKey>;
}

function sanitizeQuestionsForCatalog(questions: ExamQuestion[] = []): ExamQuestion[] {
  return (questions || []).map((q) => ({
    ...q,
    correctOptionIndex: undefined,
    modelAnswer: '',
    modelAnswerImage: undefined,
  }));
}

function sanitizeExamForCatalog(exam: CourseExam): CourseExam {
  return {
    ...exam,
    questions: sanitizeQuestionsForCatalog(exam.questions),
  };
}

export function splitCourseForSupabase(course: Course): {
  catalog: Course;
  mediaPayload: ProtectedCourseMediaPayload;
} {
  const mediaPayload: ProtectedCourseMediaPayload = {
    videos: {},
    pdfs: {},
    questionKeys: {},
  };

  const collectExamKeys = (exam?: CourseExam) => {
    if (!exam || !Array.isArray(exam.questions)) return;
    exam.questions.forEach((q) => {
      if (!q?.id) return;
      mediaPayload.questionKeys[q.id] = {
        ...(typeof q.correctOptionIndex === 'number' ? { correctOptionIndex: q.correctOptionIndex } : {}),
        ...(q.modelAnswer ? { modelAnswer: q.modelAnswer } : {}),
        ...(q.modelAnswerImage ? { modelAnswerImage: q.modelAnswerImage } : {}),
      };
    });
  };

  const catalogLessons: CourseLesson[] = (course.lessons || []).map((lesson) => {
    const cleanVideos: LessonVideo[] = (lesson.videos || []).map((v: any) => {
      const candidateUrl = String(v?.originalUrl || v?.url || '').trim();
      const muxMatch = candidateUrl.match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
      const muxPlaybackId = v?.muxPlaybackId || muxMatch?.[1] || undefined;
      const isAgora = v?.sourceType === 'agora' || Boolean(v?.agoraChannel) || candidateUrl.startsWith('agora://');
      const effectiveSourceType = muxPlaybackId ? 'mux' : isAgora ? 'agora' : v?.sourceType;
      if (v?.id) {
        mediaPayload.videos[v.id] = {
          ...(v.url ? { url: v.url } : {}),
          ...(v.originalUrl ? { originalUrl: v.originalUrl } : {}),
          ...(v.vcdnHlsUrl ? { vcdnHlsUrl: v.vcdnHlsUrl } : {}),
          ...(v.vcdnEmbedUrl ? { vcdnEmbedUrl: v.vcdnEmbedUrl } : {}),
          ...(v.vcdnVideoId ? { vcdnVideoId: v.vcdnVideoId } : {}),
          ...(effectiveSourceType ? { sourceType: effectiveSourceType } : {}),
          ...(muxPlaybackId ? { muxPlaybackId } : {}),
          ...(v.muxAssetId ? { muxAssetId: v.muxAssetId } : {}),
        };
      }
      if (v?.quiz) collectExamKeys(v.quiz);
      const cleanCatalogVideo = stripVideoMediaSecretsForCatalog({
        ...v,
        ...(effectiveSourceType ? { sourceType: effectiveSourceType } : {}),
      });
      return {
        ...cleanCatalogVideo,
        ...(v.quiz ? { quiz: sanitizeExamForCatalog(v.quiz) } : {}),
      };
    });

    const cleanPdfs: LessonPdf[] = (lesson.pdfs || []).map((p) => {
      if (p?.id) {
        mediaPayload.pdfs[p.id] = {
          ...(p.fileUrl ? { fileUrl: p.fileUrl } : {}),
        };
      }
      return {
        ...p,
        fileUrl: '',
      };
    });

    const cleanLessonExams: CourseExam[] = (lesson.exams || []).map((ex) => {
      collectExamKeys(ex);
      return sanitizeExamForCatalog(ex);
    });

    return {
      ...lesson,
      videos: cleanVideos,
      pdfs: cleanPdfs,
      exams: cleanLessonExams,
    };
  });

  const cleanCourseExams: CourseExam[] = (course.exams || []).map((ex) => {
    collectExamKeys(ex);
    return sanitizeExamForCatalog(ex);
  });

  const videosCount = catalogLessons.reduce((sum, l) => sum + (l.videos?.length || 0), 0);
  const pdfsCount = catalogLessons.reduce((sum, l) => sum + (l.pdfs?.length || 0), 0);
  const examsCount =
    cleanCourseExams.length + catalogLessons.reduce((sum, l) => sum + (l.exams?.length || 0), 0);

  const catalog: Course = {
    ...course,
    accessCode: undefined,
    _isCatalogSummary: undefined,
    lessons: catalogLessons,
    exams: cleanCourseExams,
    lessonsCount: catalogLessons.length,
    videosCount,
    pdfsCount,
    examsCount,
  };

  return { catalog, mediaPayload };
}

export function hydrateCourseWithProtectedMedia(
  catalog: Course,
  media?: ProtectedCourseMediaPayload | null
): Course {

  const hydrateExam = (exam: CourseExam): CourseExam => ({
    ...exam,
    questions: (exam.questions || []).map((q) => {
      const k = media?.questionKeys?.[q.id];
      if (!k) return q;
      return {
        ...q,
        ...(typeof k.correctOptionIndex === 'number' ? { correctOptionIndex: k.correctOptionIndex } : {}),
        ...(k.modelAnswer ? { modelAnswer: k.modelAnswer } : {}),
        ...(k.modelAnswerImage ? { modelAnswerImage: k.modelAnswerImage } : {}),
      };
    }),
  });

  const hydratedLessons: CourseLesson[] = (catalog.lessons || []).map((lesson) => ({
    ...lesson,
    videos: (lesson.videos || []).map((v: any) => {
      const mv = media?.videos?.[v.id];
      const hydratedQuiz = v.quiz ? hydrateExam(v.quiz) : undefined;
      const muxPlaybackId = mv?.muxPlaybackId || v.muxPlaybackId;
      const sourceType = mv?.sourceType || (muxPlaybackId ? 'mux' : v.sourceType);
      const fallbackMuxUrl = muxPlaybackId ? `https://stream.mux.com/${muxPlaybackId}.m3u8` : '';
      return {
        ...v,
        ...(sourceType ? { sourceType } : {}),
        ...(muxPlaybackId ? { muxPlaybackId } : {}),
        ...(mv?.muxAssetId || v.muxAssetId ? { muxAssetId: mv?.muxAssetId || v.muxAssetId } : {}),
        url: mv?.url || v.url || fallbackMuxUrl || '',
        ...(mv?.originalUrl ? { originalUrl: mv.originalUrl } : {}),
        ...(mv?.vcdnHlsUrl ? { vcdnHlsUrl: mv.vcdnHlsUrl } : {}),
        ...(mv?.vcdnEmbedUrl ? { vcdnEmbedUrl: mv.vcdnEmbedUrl } : {}),
        ...(mv?.vcdnVideoId ? { vcdnVideoId: mv.vcdnVideoId } : {}),
        ...(hydratedQuiz ? { quiz: hydratedQuiz } : {}),
      };
    }),
    pdfs: (lesson.pdfs || []).map((p) => {
      const mp = media?.pdfs?.[p.id];
      if (!mp) return p;
      return {
        ...p,
        fileUrl: mp.fileUrl || p.fileUrl || '',
      };
    }),
    exams: (lesson.exams || []).map(hydrateExam),
  }));

  return {
    ...catalog,
    lessons: hydratedLessons,
    exams: (catalog.exams || []).map(hydrateExam),
  };
}

// ============================================================================
// Helpers for Mapping Platform Users <-> public.platform_users
// ============================================================================

function mapRowToUser(row: any): User | null {
  if (!row || !row.id) return null;
  const profile = (row.profile_data && typeof row.profile_data === 'object') ? row.profile_data : {};
  const extracted = extractRegistrationProfileFields({ ...profile, profile_data: profile, name: row.name || profile.name, phone: row.phone || profile.phone, email: row.email || profile.email });
  const rowEnrolled = Array.isArray(row.enrolled_course_ids) ? row.enrolled_course_ids.filter(Boolean) : [];
  const profileEnrolled = Array.isArray(profile.enrolledCourseIds) ? profile.enrolledCourseIds.filter(Boolean) : [];
  const resolvedEnrolled =
    rowEnrolled.length > 0
      ? rowEnrolled
      : !profile._enrolledSynced && profileEnrolled.length > 0
      ? profileEnrolled
      : rowEnrolled;
  const rawStatus = row.status || profile.status || 'active';
  const normalizedStatus = rawStatus === 'approved' ? 'active' : rawStatus;

  const resolvedName =
    resolvePreferredPersonName(extracted, row, profile) ||
    (!isPlaceholderPersonName(row.name) ? String(row.name).trim() : '') ||
    (!isPlaceholderPersonName(profile.name) ? String(profile.name).trim() : '') ||
    formatStudentDisplayName({ ...extracted, phone: row.phone || profile.phone }, row.phone || profile.phone);

  const merged: User = {
    ...profile,
    ...extracted,
    id: row.id,
    uid: row.auth_uid || profile.uid || row.id,
    email: row.email || profile.email || extracted.email || '',
    phone: row.phone || profile.phone || extracted.phone || '',
    name: resolvedName,
    role: row.role || profile.role || 'student',
    status: normalizedStatus,
    walletBalance:
      typeof row.wallet_balance === 'number'
        ? row.wallet_balance
        : Number(row.wallet_balance ?? profile.walletBalance ?? 0) || 0,
    enrolledCourseIds: Array.from(new Set(resolvedEnrolled)),
    examAttemptGrants: {},
    updatedAt: row.updated_at || profile.updatedAt || undefined,
    _enrolledSynced: true,
    registeredAt: profile.registeredAt || extracted.registeredAt || new Date().toISOString().split('T')[0],
    schoolYear: profile.schoolYear || extracted.schoolYear || 'الصف الأول الثانوي',
    parentPhone: profile.parentPhone || extracted.parentPhone || extracted.fatherPhone || extracted.motherPhone || '',
    platform: 'al_motafalsifa',
  };
  delete (merged as any).password;
  return merged;
}

function mapUserToRow(user: User, authUid?: string | null) {
  const enrolled = Array.from(new Set((Array.isArray(user.enrolledCourseIds) ? user.enrolledCourseIds : []).filter(Boolean)));
  const updatedAt = user.updatedAt || new Date().toISOString();
  const safeName = resolvePreferredPersonName(user) || (!isPlaceholderPersonName(user.name) ? String(user.name || '').trim() : '');
  const cleanProfile = {
    ...user,
    ...(safeName ? { name: safeName } : {}),
    enrolledCourseIds: enrolled,
    updatedAt,
    _enrolledSynced: true,
  };
  if (isPlaceholderPersonName(cleanProfile.name)) {
    cleanProfile.name = '';
  }
  delete (cleanProfile as any).password;
  delete (cleanProfile as any)._freshServerSession;
  const rawStatus = user.status || 'active';
  const dbStatus = rawStatus === 'pending' ? 'pending' : rawStatus === 'rejected' ? 'rejected' : 'active';
  return {
    id: user.id,
    ...(authUid ? { auth_uid: authUid } : {}),
    email: (user.email || '').trim().toLowerCase() || null,
    phone: (user.phone || '').trim() || null,
    name: safeName,
    role: user.role || 'student',
    status: dbStatus,
    wallet_balance: Number(user.walletBalance || 0),
    enrolled_course_ids: enrolled,
    profile_data: cleanProfile,
    updated_at: updatedAt,
  };
}

// ============================================================================
// Authentication (Supabase Auth + platform_users profile)
// ============================================================================

export async function getSupabaseAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}

export async function fetchOwnSupabaseProfile(providedAuthUser?: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, any>;
} | null): Promise<User | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    let authUser = providedAuthUser || null;
    if (!authUser) {
      const { data: userData } = await client.auth.getUser();
      authUser = userData?.user || null;
    }
    if (!authUser) return null;

    const requestKey = authUser.id;
    const existingInFlight = inFlightProfileRequests.get(requestKey);
    if (existingInFlight) return existingInFlight;

    const task = (async (): Promise<User | null> => {
      try {
        const email = (authUser!.email || '').trim().toLowerCase();
        const rawMetaPhone = String((authUser!.user_metadata as any)?.phone || (authUser as any).phone || '').replace(/\D/g, '');
        const derivedDigits = email.endsWith('@al-motafalsifa.edu') ? email.split('@')[0].replace(/\D/g, '') : '';
        const phoneDigits = rawMetaPhone || derivedDigits;
        const orConditions = [`auth_uid.eq.${authUser!.id}`, `id.eq."${authUser!.id}"`];
        if (email && !/[(),\\"]/.test(email)) {
          orConditions.push(`email.eq."${email}"`);
        }
        if (phoneDigits.length >= 10) {
          orConditions.push(`phone.eq."${phoneDigits}"`);
          if (phoneDigits.startsWith('20') && phoneDigits.length >= 12) {
            orConditions.push(`phone.eq."0${phoneDigits.slice(2)}"`);
          }
        }

        // Run authoritative server profile endpoint and direct RLS lookup with strict 4s timeout
        const sessionData = await withTimeout(
          client.auth.getSession().then((r) => r.data).catch(() => null),
          1500,
          null
        );
        const accessToken = sessionData?.session?.access_token;

        const serverMePromise = accessToken
          ? (async () => {
              const { signal, clear } = createAbortTimeout(DEFAULT_READ_TIMEOUT_MS);
              try {
                const meRes = await fetch('/api/auth/me', {
                  headers: { Authorization: `Bearer ${accessToken}` },
                  ...(signal ? { signal } : {}),
                });
                if (meRes.ok) {
                  const meJson = await meRes.json().catch(() => null);
                  if (meJson?.user) {
                    const metaFields = extractRegistrationProfileFields({ user_metadata: authUser!.user_metadata });
                    return mergePreservingUserFields<User>(
                      metaFields,
                      { ...meJson.user, uid: authUser!.id, auth_uid: authUser!.id },
                      { preferIncomingReal: true }
                    );
                  }
                } else if (meRes.status === 403) {
                  const errJson = await meRes.json().catch(() => null);
                  if (errJson?.code === 'ACCOUNT_DELETED') {
                    return { _accountDeleted: true } as any;
                  }
                }
              } catch {} finally {
                clear();
              }
              return null;
            })()
          : Promise.resolve(null);

        const directRlsPromise = withTimeout(
          Promise.all([
            client
              .from('platform_users')
              .select(PLATFORM_USER_COLUMNS)
              .or(orConditions.join(','))
              .limit(5),
            client
              .from('course_subscriptions')
              .select('course_id, status')
              .order('updated_at', { ascending: true }),
          ]),
          DEFAULT_READ_TIMEOUT_MS,
          null
        );

        const serverUser = await serverMePromise;
        if (serverUser) return serverUser;

        const directRes = await directRlsPromise;
        if (!directRes) return null;
        const [{ data: rows, error }, { data: subRows }] = directRes;

        if (!error && Array.isArray(rows) && rows.length > 0) {
          const byUid = rows.find((r) => r.auth_uid === authUser!.id);
          const matched = byUid || rows[0];
          if (!byUid && matched?.id) {
            void client
              .from('platform_users')
              .update({ auth_uid: authUser!.id })
              .eq('id', matched.id)
              .then(() => {}, () => {});
          }
          const mapped = mapRowToUser({ ...matched, auth_uid: matched.auth_uid || authUser!.id });
          if (!mapped) return null;

          if (Array.isArray(subRows) && subRows.length > 0) {
            const set = new Set<string>(Array.isArray(mapped.enrolledCourseIds) ? mapped.enrolledCourseIds.map(String) : []);
            for (const s of subRows) {
              if (s?.course_id) {
                if (s.status === 'active') set.add(String(s.course_id));
                else if (s.status === 'revoked') set.delete(String(s.course_id));
              }
            }
            mapped.enrolledCourseIds = Array.from(set);
          }

          const metaFields = extractRegistrationProfileFields({ user_metadata: authUser!.user_metadata });
          return mergePreservingUserFields<User>(
            metaFields,
            { ...mapped, uid: authUser!.id, auth_uid: authUser!.id },
            { preferIncomingReal: true }
          );
        }

        return null;
      } catch {
        return null;
      }
    })();

    inFlightProfileRequests.set(requestKey, task);
    try {
      return await task;
    } finally {
      inFlightProfileRequests.delete(requestKey);
    }
  } catch {
    return null;
  }
}

export async function checkDirectCourseSubscription(
  studentId: string,
  courseId: string,
  authUid?: string
): Promise<boolean | null> {
  const client = getSupabaseClient();
  const cleanStudentId = String(studentId || '').trim();
  const cleanCourseId = String(courseId || '').trim();
  const cleanAuthUid = String(authUid || '').trim();
  if (!client || !cleanStudentId || !cleanCourseId) return null;

  try {
    const queries: PromiseLike<{ data: any; error: any }>[] = [
      client
        .from('course_subscriptions')
        .select('id')
        .eq('student_id', cleanStudentId)
        .eq('course_id', cleanCourseId)
        .eq('status', 'active')
        .maybeSingle(),
    ];
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanAuthUid);
    if (isUuid && cleanAuthUid !== cleanStudentId) {
      queries.push(
        client
          .from('course_subscriptions')
          .select('id')
          .eq('auth_uid', cleanAuthUid)
          .eq('course_id', cleanCourseId)
          .eq('status', 'active')
          .maybeSingle()
      );
    }
    const results = await withTimeout(Promise.all(queries), DEFAULT_READ_TIMEOUT_MS, null);
    if (!results) return null;
    if (results.some((r) => !r.error && Boolean(r.data?.id))) return true;
    if (results.every((r) => !r.error)) return false;
    return null;
  } catch {
    return null;
  }
}

export async function supabaseLoginWithIdentifier(
  identifier: string,
  password: string,
  options?: {
    deferProfileFetch?: boolean;
    onProfileHydrated?: (profile: User | null, accountDeleted?: boolean) => void;
  }
): Promise<{ user: User | null; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { user: null };

  const cleanId = identifier.trim();
  const cleanPass = password.trim();
  const cleanDigits = cleanId.replace(/\D/g, '');
  const lowerCleanId = cleanId.toLowerCase();
  const isSupervisor =
    lowerCleanId === 'hos098sam@gmail.com' ||
    lowerCleanId === 'ho1029ssam@gmail.com';

  const candidateEmails = isSupervisor
    ? Array.from(
        new Set([
          ...(lowerCleanId.includes('@') ? [lowerCleanId] : []),
          'ho1029ssam@gmail.com',
          'hos098sam@gmail.com',
        ])
      )
    : cleanId.includes('@')
    ? [lowerCleanId]
    : cleanDigits.length >= 10
    ? [`${cleanDigits}@al-motafalsifa.edu`]
    : [];

  let lastAuthError = '';
  for (const email of candidateEmails) {
    try {
      const signInResult = await withTimeout(
        client.auth.signInWithPassword({
          email,
          password: cleanPass,
        }),
        12000,
        { data: { user: null, session: null }, error: { message: 'timeout' } } as any
      );
      const { data, error } = signInResult;
      if (error || !data?.user) {
        if (error?.message) {
          lastAuthError = String(error.message);
        }
        continue;
      }

      const authUser = data.user;
      const lowerEmail = email.toLowerCase();
      const isAdminEmail = lowerEmail === 'hos098sam@gmail.com' || lowerEmail === 'ho1029ssam@gmail.com';
      const isTeacherEmail = lowerEmail === 'almtflsft@gmail.com';

      const meta = (authUser.user_metadata || {}) as Record<string, any>;
      const metaFields = extractRegistrationProfileFields({ user_metadata: meta });
      const metaResolvedName = resolvePreferredPersonName(metaFields, meta);
      const fallbackPhone = metaFields.phone || meta.phone || cleanDigits || '';

      let profile: User | null = null;
      if (options?.deferProfileFetch) {
        // Hydrate full profile & subscriptions in parallel without blocking post-auth redirect
        void fetchOwnSupabaseProfile(authUser)
          .then(async (hydrated) => {
            if ((hydrated as any)?._accountDeleted) {
              await client.auth.signOut({ scope: 'local' }).catch(() => {});
              options.onProfileHydrated?.(null, true);
              return;
            }
            options.onProfileHydrated?.(hydrated, false);
          })
          .catch(() => {});
      } else {
        profile = await fetchOwnSupabaseProfile(authUser);
        if ((profile as any)?._accountDeleted) {
          await client.auth.signOut({ scope: 'local' }).catch(() => {});
          return { user: null, error: 'تم حذف هذا الحساب نهائياً من المنصة ولا يمكن تسجيل الدخول به.' };
        }
      }

      const resolvedRole = String(profile?.role || (isAdminEmail ? 'admin' : isTeacherEmail ? 'teacher' : 'student')).toLowerCase();

      if (resolvedRole === 'student') {
        void client.auth.signOut({ scope: 'others' }).catch(() => {});
      }

      if (!profile) {
        const synthesized: User = {
          id: authUser.id,
          uid: authUser.id,
          ...metaFields,
          name:
            metaResolvedName ||
            (isAdminEmail ? 'إدارة المنصة' : isTeacherEmail ? 'أ/ سوزان كريم فهمي' : formatStudentDisplayName(metaFields, fallbackPhone)),
          firstName: metaFields.firstName || meta.firstName || '',
          secondName: metaFields.secondName || meta.secondName || '',
          thirdName: metaFields.thirdName || meta.thirdName || '',
          lastName: metaFields.lastName || meta.lastName || '',
          email: lowerEmail,
          phone: fallbackPhone,
          parentPhone: metaFields.parentPhone || metaFields.fatherPhone || metaFields.motherPhone || meta.parentPhone || '',
          fatherPhone: metaFields.fatherPhone || meta.fatherPhone || '',
          motherPhone: metaFields.motherPhone || meta.motherPhone || '',
          parentJob: metaFields.parentJob || meta.parentJob || '',
          schoolName: metaFields.schoolName || meta.schoolName || '',
          governorate: metaFields.governorate || meta.governorate || '',
          educationSystem: metaFields.educationSystem || meta.educationSystem || '',
          division: metaFields.division || meta.division || '',
          gender: metaFields.gender || meta.gender || '',
          religion: metaFields.religion || meta.religion || '',
          schoolYear: metaFields.schoolYear || meta.schoolYear || 'الصف الأول الثانوي',
          role: isAdminEmail ? 'admin' : isTeacherEmail ? 'teacher' : 'student',
          status: 'active',
          enrolledCourseIds: [],
          walletBalance: 0,
          registeredAt: metaFields.registeredAt || new Date().toISOString().split('T')[0],
          platform: 'al_motafalsifa',
        };
        if (!metaResolvedName && !metaFields.schoolName && !metaFields.fatherPhone) {
          (synthesized as any)._isFallbackStub = true;
        }
        // Only upsert into platform_users immediately when we didn't defer profile hydration
        // so a deferred login never overwrites an existing fuller record in platform_users.
        if (
          !options?.deferProfileFetch &&
          (metaResolvedName || metaFields.schoolName || metaFields.fatherPhone || isAdminEmail || isTeacherEmail)
        ) {
          void client
            .from('platform_users')
            .upsert(mapUserToRow(synthesized, authUser.id), { onConflict: 'id' })
            .then(() => {}, () => {});
        }
        profile = synthesized;
      } else {
        profile = mergePreservingUserFields<User>(metaFields, profile, { preferIncomingReal: true });
      }

      // Strip any previous device's session tokens so new login mints a fresh single-device token
      const freshLoginProfile: User = {
        ...profile,
        uid: authUser.id,
        current_session_token: '',
        activeSessionId: '',
      };

      return { user: freshLoginProfile };
    } catch (err: any) {
      if (err?.message && !lastAuthError) {
        lastAuthError = String(err.message);
      }
    }
  }

  const mappedError = mapSupabaseAuthErrorToArabic(lastAuthError);
  return { user: null, ...(mappedError ? { error: mappedError } : {}) };
}

export async function supabaseSignupStudent(
  email: string,
  password: string,
  profileData: Partial<User>
): Promise<{ user: User | null; error?: string; needsEmailConfirmation?: boolean }> {
  const client = getSupabaseClient();
  if (!client) return { user: null };

  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = password.trim();
  const resolvedFullName = resolvePreferredPersonName(profileData);
  const cleanPhoneVal = (profileData.phone || '').trim();
  const cleanParentVal = (profileData.parentPhone || profileData.fatherPhone || profileData.motherPhone || '').trim();

  try {
    const { data, error } = await client.auth.signUp({
      email: cleanEmail,
      password: cleanPass,
      options: {
        data: {
          name: resolvedFullName,
          firstName: (profileData.firstName || '').trim(),
          secondName: (profileData.secondName || '').trim(),
          thirdName: (profileData.thirdName || '').trim(),
          lastName: (profileData.lastName || '').trim(),
          phone: cleanPhoneVal,
          parentPhone: cleanParentVal,
          fatherPhone: (profileData.fatherPhone || '').trim(),
          motherPhone: (profileData.motherPhone || '').trim(),
          parentJob: (profileData.parentJob || '').trim(),
          schoolYear: (profileData.schoolYear || '').trim(),
          division: (profileData.division || '').trim(),
          governorate: (profileData.governorate || '').trim(),
          schoolName: (profileData.schoolName || '').trim(),
          educationSystem: (profileData.educationSystem || '').trim(),
          gender: (profileData.gender || '').trim(),
          religion: (profileData.religion || '').trim(),
        },
      },
    });

    if (error) {
      if (/already registered|already exists/i.test(error.message)) {
        return { user: null, error: 'رقم الهاتف أو البريد الإلكتروني هذا مسجل بالفعل. يرجى تسجيل الدخول.' };
      }
      return { user: null, error: error.message };
    }

    const authUser = data?.user;
    if (!authUser) {
      return { user: null, error: 'تعذر إنشاء الحساب عبر قاعدة البيانات.' };
    }

    const finalUser: User = {
      id: authUser.id,
      uid: authUser.id,
      name: (resolvedFullName || formatStudentDisplayName(profileData, cleanPhoneVal)).trim(),
      firstName: (profileData.firstName || '').trim(),
      secondName: (profileData.secondName || '').trim(),
      thirdName: (profileData.thirdName || '').trim(),
      lastName: (profileData.lastName || '').trim(),
      email: cleanEmail,
      phone: cleanPhoneVal,
      parentPhone: cleanParentVal,
      fatherPhone: (profileData.fatherPhone || '').trim(),
      motherPhone: (profileData.motherPhone || '').trim(),
      parentJob: (profileData.parentJob || '').trim(),
      schoolName: (profileData.schoolName || '').trim(),
      governorate: (profileData.governorate || 'السويس').trim(),
      educationSystem: (profileData.educationSystem || '').trim(),
      division: (profileData.division || '').trim(),
      gender: (profileData.gender || 'ذكر').trim() as any,
      religion: (profileData.religion || 'التربية الدينية الإسلامية').trim(),
      schoolYear: (profileData.schoolYear || 'الصف الأول الثانوي').trim() as any,
      role: 'student',
      status: 'active',
      enrolledCourseIds: [],
      walletBalance: 0,
      examResults: {},
      registeredAt: profileData.registeredAt || new Date().toISOString().split('T')[0],
      platform: 'al_motafalsifa',
    };

    // Persist real registration profile immediately via server (SUPABASE_SERVICE_ROLE_KEY)
    // so RLS or email-confirmation state never drops the student's real name/fields.
    let persistedViaServer = false;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (data.session?.access_token) {
        headers.Authorization = `Bearer ${data.session.access_token}`;
      }
      const completeRes = await fetch('/api/auth/complete-signup', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          authUserId: authUser.id,
          email: cleanEmail,
          profile: finalUser,
        }),
        signal: AbortSignal.timeout(12000),
      }).catch(() => null);
      if (completeRes && completeRes.ok) {
        const completeJson = await completeRes.json().catch(() => null);
        if (completeJson?.success) {
          persistedViaServer = true;
          if (completeJson.user) {
            Object.assign(finalUser, mergePreservingUserFields<User>(finalUser, completeJson.user, { preferIncomingReal: true }));
          }
        }
      }
    } catch {}

    if (!persistedViaServer && data.session) {
      await client.from('platform_users').upsert(mapUserToRow(finalUser, authUser.id), { onConflict: 'id' });
    }

    return {
      user: finalUser,
      needsEmailConfirmation: !data.session,
    };
  } catch (err: any) {
    return { user: null, error: err?.message || 'تعذر التسجيل في قاعدة البيانات.' };
  }
}

export async function supabaseConnectAdminSession(
  email: string,
  password: string,
  mode: 'signin' | 'signup'
): Promise<{ success: boolean; signedInEmail?: string; needsEmailConfirmation?: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, error: 'لم يتم إدخال رابط ومفتاح الاتصال بعد.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = password.trim();
  if (!cleanEmail || !cleanPass) {
    return { success: false, error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' };
  }

  try {
    if (mode === 'signup') {
      const { data, error } = await client.auth.signUp({
        email: cleanEmail,
        password: cleanPass,
        options: {
          data: {
            name: 'إدارة المنصة',
          },
        },
      });
      if (error) {
        if (/already registered|already exists/i.test(error.message)) {
          const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
            email: cleanEmail,
            password: cleanPass,
          });
          if (!signInErr && signInData?.session) {
            return { success: true, signedInEmail: signInData.user?.email || cleanEmail };
          }
          return { success: false, error: 'هذا البريد مسجل مسبقاً في نظام الحسابات. يرجى اختيار تسجيل دخول جلسة الإدارة.' };
        }
        return { success: false, error: formatSupabaseSyncError(error, error.message) };
      }
      if (!data.session) {
        const { data: signInData2 } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPass,
        });
        if (signInData2?.session) {
          return { success: true, signedInEmail: signInData2.user?.email || cleanEmail };
        }
        return {
          success: false,
          needsEmailConfirmation: true,
          error: 'تم إنشاء الحساب في قاعدة البيانات ولكن يتطلب تأكيد البريد الإلكتروني، أو فعّل خيار Auto Confirm من لوحة نظام الحسابات.',
        };
      }
      const adminRow: User = {
        id: data.user?.id || `admin_${Date.now()}`,
        uid: data.user?.id,
        name: 'إدارة المنصة',
        email: cleanEmail,
        phone: '',
        parentPhone: '',
        role: 'admin',
        status: 'active',
        schoolYear: 'إدارة المنصة',
        enrolledCourseIds: [],
        walletBalance: 0,
        registeredAt: new Date().toISOString().split('T')[0],
        platform: 'al_motafalsifa',
      };
      if (data.user?.id) {
        await client.from('platform_users').upsert(mapUserToRow(adminRow, data.user.id), { onConflict: 'id' });
      }
      return { success: true, signedInEmail: data.user?.email || cleanEmail };
    }

    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password: cleanPass,
    });
    if (error || !data?.user) {
      return {
        success: false,
        error: formatSupabaseSyncError(error, 'بيانات الدخول غير صحيحة في نظام الحسابات.'),
      };
    }
    const adminRow: User = {
      id: data.user.id,
      uid: data.user.id,
      name: 'إدارة المنصة',
      email: cleanEmail,
      phone: '',
      parentPhone: '',
      role: 'admin',
      status: 'active',
      schoolYear: 'إدارة المنصة',
      enrolledCourseIds: [],
      walletBalance: 0,
      registeredAt: new Date().toISOString().split('T')[0],
      platform: 'al_motafalsifa',
    };
    await client.from('platform_users').upsert(mapUserToRow(adminRow, data.user.id), { onConflict: 'id' });
    return { success: true, signedInEmail: data.user.email || cleanEmail };
  } catch (err: any) {
    return { success: false, error: formatSupabaseSyncError(err, 'تعذر ربط جلسة الإدارة مع نظام الحسابات.') };
  }
}

export async function supabaseSignOut(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signOut({ scope: 'local' });
  } catch {}
}

// ============================================================================
// Courses, Media, Users, Store, Codes & Submissions Sync
// ============================================================================

const COURSE_CATALOG_SUMMARY_SELECT = [
  'id',
  'updated_at',
  'title:catalog_data->>title',
  'description:catalog_data->>description',
  'price:catalog_data->price',
  'originalPrice:catalog_data->originalPrice',
  'discountPercentage:catalog_data->discountPercentage',
  'priceCurrency:catalog_data->>priceCurrency',
  'coverImage:catalog_data->>coverImage',
  'schoolYear:catalog_data->>schoolYear',
  'division:catalog_data->>division',
  'instructor:catalog_data->>instructor',
  'instructorId:catalog_data->>instructorId',
  'teacherName:catalog_data->>teacherName',
  'teacherSubject:catalog_data->>teacherSubject',
  'subject:catalog_data->>subject',
  'branch:catalog_data->>branch',
  'deliveryMode:catalog_data->>deliveryMode',
  'courseType:catalog_data->>courseType',
  'paymentPhone:catalog_data->>paymentPhone',
  'isLocked:catalog_data->isLocked',
  'isPublished:catalog_data->isPublished',
  'requireSequentialLessons:catalog_data->requireSequentialLessons',
  'createdAt:catalog_data->>createdAt',
  'lessonsCount:catalog_data->lessonsCount',
  'videosCount:catalog_data->videosCount',
  'pdfsCount:catalog_data->pdfsCount',
  'examsCount:catalog_data->examsCount',
  'revision:catalog_data->revision',
].join(', ');

/**
 * Fetches ONLY lightweight course metadata (no lessons, videos, PDFs, or exam questions)
 * using PostgREST JSON path projection with a strict 4-second timeout.
 */
export async function loadCoursesCatalogFromSupabase(): Promise<Course[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const res = await withTimeout(
      client.from('courses').select(COURSE_CATALOG_SUMMARY_SELECT),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );
    if (!res) return null;
    if (res.error || !Array.isArray(res.data)) {
      if (res.error) setLastSupabaseError(res.error.message);
      // Fallback to full catalog without protected media if JSON projection isn't supported
      return loadCoursesFromSupabase({ includeProtectedMedia: false });
    }
    setLastSupabaseError(null);
    return (res.data as any[])
      .map((row) => {
        if (!row?.id) return null;
        const summary: Course & { revision?: number } = {
          id: String(row.id),
          title: String(row.title || 'كورس بدون عنوان'),
          description: String(row.description || ''),
          price: Number(row.price ?? 0) || 0,
          ...(row.originalPrice !== null && row.originalPrice !== undefined
            ? { originalPrice: Number(row.originalPrice) || 0 }
            : {}),
          ...(row.discountPercentage !== null && row.discountPercentage !== undefined
            ? { discountPercentage: Number(row.discountPercentage) || 0 }
            : {}),
          priceCurrency: String(row.priceCurrency || 'جنيه'),
          coverImage: String(row.coverImage || ''),
          schoolYear: String(row.schoolYear || 'الصف الأول الثانوي'),
          ...(row.division ? { division: String(row.division) } : {}),
          instructor: String(row.instructor || 'أ/ سوزان كريم فهمي'),
          ...(row.instructorId ? { instructorId: String(row.instructorId) } : {}),
          ...(row.teacherName ? { teacherName: String(row.teacherName) } : {}),
          ...(row.teacherSubject ? { teacherSubject: String(row.teacherSubject) } : {}),
          subject: String(row.subject || 'الفلسفة والمنطق'),
          branch: (row.branch || 'both') as any,
          ...(row.deliveryMode ? { deliveryMode: row.deliveryMode as any } : {}),
          ...(row.courseType ? { courseType: row.courseType as any } : {}),
          ...(row.paymentPhone ? { paymentPhone: String(row.paymentPhone) } : {}),
          isLocked: Boolean(row.isLocked),
          isPublished: row.isPublished === undefined || row.isPublished === null ? true : Boolean(row.isPublished),
          requireSequentialLessons: Boolean(row.requireSequentialLessons),
          createdAt: String(row.createdAt || row.updated_at || new Date().toISOString()),
          updatedAt: row.updated_at || undefined,
          lessons: [],
          exams: [],
          _isCatalogSummary: true,
          lessonsCount: Number(row.lessonsCount ?? 0) || 0,
          videosCount: Number(row.videosCount ?? 0) || 0,
          pdfsCount: Number(row.pdfsCount ?? 0) || 0,
          examsCount: Number(row.examsCount ?? 0) || 0,
          ...(row.revision !== null && row.revision !== undefined ? { revision: Number(row.revision) || 1 } : {}),
        };
        return summary;
      })
      .filter((c): c is Course => Boolean(c));
  } catch (err: any) {
    setLastSupabaseError(err?.message || 'تعذر قراءة قائمة الكورسات من قاعدة البيانات');
    return null;
  }
}

/**
 * Lazy-loads a single course (full lessons, exams, and optionally protected media)
 * in parallel with a strict 4-second timeout.
 */
export async function loadSingleCourseFromSupabase(
  courseId: string,
  options?: { includeProtectedMedia?: boolean }
): Promise<Course | null> {
  const client = getSupabaseClient();
  const cleanId = String(courseId || '').trim();
  if (!client || !cleanId) return null;

  const includeMedia = options?.includeProtectedMedia !== false;
  const cacheKey = `${cleanId}::${includeMedia ? 'm' : 'c'}`;
  const existing = inFlightCourseRequests.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<Course | null> => {
    try {
      const fetchPair = Promise.all([
        client.from('courses').select('id, catalog_data, updated_at').eq('id', cleanId).maybeSingle(),
        includeMedia
          ? client
              .from('protected_course_media')
              .select('course_id, media_payload')
              .eq('course_id', cleanId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      const pair = await withTimeout(fetchPair, DEFAULT_READ_TIMEOUT_MS, null);
      if (!pair) return null;
      const [catRes, mediaRes] = pair;
      if (catRes.error || !catRes.data?.catalog_data) {
        return null;
      }
      const cat = {
        ...(catRes.data.catalog_data as Course),
        _isCatalogSummary: false,
      };
      let mediaPayload = (mediaRes?.data?.media_payload as ProtectedCourseMediaPayload) || null;
      if (includeMedia && !mediaPayload) {
        try {
          const authHeaders = await getClientAuthHeaders();
          if (authHeaders.Authorization) {
            const mediaApiRes = await withTimeout(
              fetch(`/api/courses/${encodeURIComponent(cleanId)}/student-media`, {
                headers: authHeaders,
              }),
              DEFAULT_READ_TIMEOUT_MS,
              null
            );
            if (mediaApiRes && mediaApiRes.ok) {
              const json = await mediaApiRes.json().catch(() => null);
              if (json?.mediaPayload) {
                mediaPayload = json.mediaPayload as ProtectedCourseMediaPayload;
              } else if (json?.pdfs && typeof json.pdfs === 'object') {
                mediaPayload = {
                  videos: {},
                  pdfs: json.pdfs as Record<string, ProtectedPdfMedia>,
                  questionKeys: {},
                };
              }
            }
          }
        } catch {}
      }
      return hydrateCourseWithProtectedMedia(cat, mediaPayload);
    } catch {
      return null;
    }
  })();

  inFlightCourseRequests.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightCourseRequests.delete(cacheKey);
  }
}

export async function loadCoursesFromSupabase(
  options?: { includeProtectedMedia?: boolean }
): Promise<Course[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const includeMedia = options?.includeProtectedMedia !== false;

  try {
    const fetchPromise = (async () => {
      const [catalogRes, mediaRes] = await Promise.all([
        client.from('courses').select('id, catalog_data, updated_at'),
        includeMedia
          ? client
              .from('protected_course_media')
              .select('course_id, media_payload')
              .then((r) => r, () => ({ data: null, error: null }))
          : Promise.resolve({ data: null, error: null }),
      ]);

      const { data: catalogRows, error } = catalogRes;
      if (error || !Array.isArray(catalogRows)) {
        if (error) setLastSupabaseError(error.message);
        return null;
      }
      setLastSupabaseError(null);

      // Protected media (RLS automatically filters out any course the user is not enrolled in)
      const mediaMap = new Map<string, ProtectedCourseMediaPayload>();
      const mediaRows = mediaRes?.data;
      if (Array.isArray(mediaRows)) {
        mediaRows.forEach((m: any) => {
          if (m?.course_id && m?.media_payload) {
            mediaMap.set(m.course_id, m.media_payload as ProtectedCourseMediaPayload);
          }
        });
      }

      return catalogRows
        .map((row: any) => {
          const cat = row?.catalog_data as Course | undefined;
          if (!cat?.id) return null;
          return hydrateCourseWithProtectedMedia(
            { ...cat, _isCatalogSummary: false },
            mediaMap.get(cat.id) || null
          );
        })
        .filter(Boolean) as Course[];
    })();

    return await withTimeout(fetchPromise, DEFAULT_READ_TIMEOUT_MS, null);
  } catch (err: any) {
    setLastSupabaseError(err?.message || 'تعذر قراءة الكورسات من قاعدة البيانات');
    return null;
  }
}

export async function saveCoursesToSupabase(courses: Course[], deletedCourseIds: string[] = []): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !Array.isArray(courses)) return false;

  try {
    const catalogRows: any[] = [];
    const mediaRows: any[] = [];
    const activeIds = new Set<string>();
    const now = new Date().toISOString();

    for (const course of courses) {
      if (!course?.id || deletedCourseIds.includes(course.id)) continue;
      activeIds.add(course.id);
      // Never overwrite a full course row with an unhydrated lightweight catalog summary
      if (course._isCatalogSummary) continue;
      const { catalog, mediaPayload } = splitCourseForSupabase(course);
      catalogRows.push({
        id: course.id,
        catalog_data: catalog,
        updated_at: now,
      });
      mediaRows.push({
        course_id: course.id,
        media_payload: mediaPayload,
        updated_at: now,
      });
    }

    if (catalogRows.length > 0) {
      // Preserve existing non-empty protected media if a stripped course object is re-saved
      const existingMediaMap = new Map<string, ProtectedCourseMediaPayload>();
      try {
        const { data: existingMediaRows } = await client
          .from('protected_course_media')
          .select('course_id, media_payload')
          .in('course_id', Array.from(activeIds));
        if (Array.isArray(existingMediaRows)) {
          existingMediaRows.forEach((row: any) => {
            if (row?.course_id && row?.media_payload) {
              existingMediaMap.set(row.course_id, row.media_payload as ProtectedCourseMediaPayload);
            }
          });
        }
      } catch {}

      const mergedMediaRows = mediaRows.map((row) => {
        const prevPayload = existingMediaMap.get(row.course_id);
        if (!prevPayload) return row;
        const nextVideos: Record<string, ProtectedVideoMedia> = { ...(row.media_payload.videos || {}) };
        for (const [vidId, vidMedia] of Object.entries(nextVideos)) {
          const prevVid = prevPayload.videos?.[vidId];
          if (prevVid) {
            nextVideos[vidId] = {
              ...prevVid,
              ...vidMedia,
              url: vidMedia.url || prevVid.url || '',
              originalUrl: vidMedia.originalUrl || prevVid.originalUrl,
              muxPlaybackId: vidMedia.muxPlaybackId || prevVid.muxPlaybackId,
              muxAssetId: vidMedia.muxAssetId || prevVid.muxAssetId,
              sourceType: vidMedia.muxPlaybackId || vidMedia.url ? vidMedia.sourceType : prevVid.sourceType,
            };
          }
        }
        const nextPdfs: Record<string, ProtectedPdfMedia> = { ...(row.media_payload.pdfs || {}) };
        for (const [pdfId, pdfMedia] of Object.entries(nextPdfs)) {
          const prevPdf = prevPayload.pdfs?.[pdfId];
          if (prevPdf && !pdfMedia.fileUrl && prevPdf.fileUrl) {
            nextPdfs[pdfId] = prevPdf;
          }
        }
        return {
          ...row,
          media_payload: {
            ...row.media_payload,
            videos: nextVideos,
            pdfs: nextPdfs,
          },
        };
      });

      const { error: catErr } = await client.from('courses').upsert(catalogRows, { onConflict: 'id' });
      if (catErr) {
        setLastSupabaseError(
          /row-level security|permission denied/i.test(catErr.message || '')
            ? 'رفض RLS الحفظ: تأكد من تسجيل الدخول بحساب الإدارة على نظام الحسابات.'
            : catErr.message
        );
        return false;
      }
      const { error: mediaErr } = await client.from('protected_course_media').upsert(mergedMediaRows, { onConflict: 'course_id' });
      if (mediaErr) {
        setLastSupabaseError(
          /row-level security|permission denied/i.test(mediaErr.message || '')
            ? 'رفض RLS حفظ ملفات وميديا الكورس: تأكد من تسجيل الدخول بحساب الإدارة على نظام الحسابات.'
            : mediaErr.message
        );
        return false;
      }
    }

    // Remove any course rows in Supabase that were deleted or cleared
    try {
      const { data: existingRows } = await client.from('courses').select('id');
      if (Array.isArray(existingRows)) {
        const toDelete = existingRows
          .map((r: any) => r?.id)
          .filter((id: string) => id && (deletedCourseIds.includes(id) || !activeIds.has(id)));
        if (toDelete.length > 0) {
          const { error: delErr } = await client.from('courses').delete().in('id', toDelete);
          if (delErr) {
            setLastSupabaseError(delErr.message);
            return false;
          }
        }
      } else if (deletedCourseIds.length > 0) {
        await client.from('courses').delete().in('id', deletedCourseIds);
      }
    } catch {}

    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(err?.message || 'تعذر حفظ الكورسات في قاعدة البيانات');
    return false;
  }
}

export async function deleteCourseFromSupabase(courseId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !courseId) return false;
  try {
    const { error } = await client.from('courses').delete().eq('id', courseId);
    return !error;
  } catch {
    return false;
  }
}

function formatSupabaseSyncError(err: any, fallback: string): string {
  const msg = err?.message || fallback;
  if (/row-level security|permission denied/i.test(msg)) {
    return 'رفض RLS العملية: تأكد من تسجيل الدخول بحساب الإدارة على نظام الحسابات.';
  }
  return msg;
}

export async function loadPublicTeachersFromSupabase(): Promise<User[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const res = await withTimeout(
      client.from('public_teachers').select(PUBLIC_TEACHER_COLUMNS),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );
    if (!res || res.error || !Array.isArray(res.data)) return null;
    return res.data
      .map((t: any) => {
        if (!t?.id) return null;
        return {
          id: t.id,
          name: t.name || 'معلم المنصة',
          role: 'teacher',
          status: t.status || 'active',
          phone: '',
          parentPhone: '',
          email: '',
          schoolYear: t.school_year || 'الصف الأول الثانوي',
          subject: t.subject || '',
          specialty: t.specialty || '',
          avatarUrl: t.avatar_url || undefined,
          teacherBio: t.teacher_bio || undefined,
          registeredAt: '',
          platform: 'al_motafalsifa',
        } as User;
      })
      .filter((u): u is User => Boolean(u));
  } catch {
    return null;
  }
}

export async function loadUsersFromSupabase(isPrivileged: boolean, ownUserId?: string): Promise<User[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    if (isPrivileged) {
      const pair = await withTimeout(
        Promise.all([
          client.from('platform_users').select(PLATFORM_USER_COLUMNS),
          loadStoreKeyFromSupabase('users').catch(() => null),
        ]),
        DEFAULT_READ_TIMEOUT_MS,
        null
      );
      if (!pair) return null;
      const [{ data, error }, storeUsers] = pair;
      const tableUsers = !error && Array.isArray(data)
        ? data.map(mapRowToUser).filter((u): u is User => Boolean(u))
        : [];
      const fallbackStoreUsers = Array.isArray(storeUsers)
        ? (storeUsers as User[]).filter((u) => u && u.id)
        : [];

      if (error && fallbackStoreUsers.length === 0) {
        setLastSupabaseError(formatSupabaseSyncError(error, 'تعذر قراءة المستخدمين من قاعدة البيانات'));
        return null;
      }

      const mergedMap = new Map<string, User>();
      for (const su of fallbackStoreUsers) {
        if (!su?.id) continue;
        mergedMap.set(su.id, su);
      }
      for (const tu of tableUsers) {
        if (!tu?.id) continue;
        const prev = mergedMap.get(tu.id);
        mergedMap.set(tu.id, prev ? mergePreservingUserFields<User>(prev, tu, { preferIncomingReal: true }) : tu);
      }

      setLastSupabaseError(null);
      return Array.from(mergedMap.values());
    }

    // Run non-PII public_teachers and own platform_users in PARALLEL with strict 4s timeout
    const pair = await withTimeout(
      Promise.all([
        client.from('public_teachers').select(PUBLIC_TEACHER_COLUMNS),
        ownUserId
          ? client.from('platform_users').select(PLATFORM_USER_COLUMNS)
          : Promise.resolve({ data: null, error: null }),
      ]),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );
    if (!pair) return null;
    const [{ data: teacherRows }, { data: ownRows }] = pair;

    const resultMap = new Map<string, User>();
    if (Array.isArray(teacherRows)) {
      teacherRows.forEach((t: any) => {
        if (!t?.id) return;
        resultMap.set(t.id, {
          id: t.id,
          name: t.name || 'معلم المنصة',
          role: 'teacher',
          status: t.status || 'active',
          phone: '',
          parentPhone: '',
          email: '',
          schoolYear: t.school_year || 'الصف الأول الثانوي',
          subject: t.subject || '',
          specialty: t.specialty || '',
          avatarUrl: t.avatar_url || undefined,
          teacherBio: t.teacher_bio || undefined,
          registeredAt: '',
          platform: 'al_motafalsifa',
        });
      });
    }

    if (Array.isArray(ownRows)) {
      ownRows.forEach((r: any) => {
        const mapped = mapRowToUser(r);
        if (mapped) resultMap.set(mapped.id, mapped);
      });
    }

    return Array.from(resultMap.values());
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر قراءة المستخدمين من قاعدة البيانات'));
    return null;
  }
}

export async function saveSingleUserToSupabase(user: User): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !user?.id) return false;
  try {
    const sessionData = await Promise.race([
      client.auth.getSession().then((r) => r.data).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
    const authUid =
      sessionData?.session?.user && (user.id === sessionData.session.user.id || user.email === sessionData.session.user.email)
        ? sessionData.session.user.id
        : undefined;

    let userToSave = user;
    try {
      const existingRes = await withTimeout(
        client
          .from('platform_users')
          .select(PLATFORM_USER_COLUMNS)
          .eq('id', user.id)
          .limit(1),
        DEFAULT_READ_TIMEOUT_MS,
        null
      );
      const existingRows = existingRes?.data;
      if (Array.isArray(existingRows) && existingRows[0]) {
        const existingMapped = mapRowToUser(existingRows[0]);
        if (existingMapped) {
          userToSave = mergePreservingUserFields<User>(existingMapped, user, { preferIncomingReal: true });
        }
      }
    } catch {}

    const upsertOutcome = await Promise.race([
      client.from('platform_users').upsert(mapUserToRow(userToSave, authUid), { onConflict: 'id' }),
      new Promise<{ error: { message: string } }>((resolve) =>
        setTimeout(() => resolve({ error: { message: 'انتهت مهلة الحفظ في السحابة.' } }), 6000)
      ),
    ]);
    if (upsertOutcome?.error) {
      setLastSupabaseError(formatSupabaseSyncError(upsertOutcome.error, 'تعذر حفظ بيانات المستخدم في قاعدة البيانات'));
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر حفظ بيانات المستخدم في قاعدة البيانات'));
    return false;
  }
}

/**
 * Updates ONLY the active session fields for the signed-in user in public.platform_users
 * so a new login immediately triggers Realtime eviction on any older device without
 * overwriting enrollment, wallet, or registration details.
 */
export async function updateOwnSessionTokenInSupabase(params: {
  userId: string;
  sessionToken: string;
  device_fingerprint?: string;
  currentDeviceId?: string;
  currentDeviceName?: string;
}): Promise<boolean> {
  const client = getSupabaseClient();
  const cleanId = String(params.userId || '').trim();
  const cleanToken = String(params.sessionToken || '').trim();
  if (!client || !cleanId || !cleanToken) return false;
  try {
    const { data: sessionData } = await client.auth.getSession().catch(() => ({ data: { session: null } }));
    const authUid = sessionData?.session?.user?.id || null;
    if (!authUid) return false;

    const loadOwnRow = async () => {
      const byAuth = await withTimeout(
        client
          .from('platform_users')
          .select('id, auth_uid, profile_data')
          .eq('auth_uid', authUid)
          .limit(1),
        4000,
        null
      );
      if (Array.isArray(byAuth?.data) && byAuth.data[0]?.id) return byAuth.data[0];
      const byId = await withTimeout(
        client
          .from('platform_users')
          .select('id, auth_uid, profile_data')
          .eq('id', cleanId)
          .limit(1),
        4000,
        null
      );
      return Array.isArray(byId?.data) && byId.data[0]?.id ? byId.data[0] : null;
    };
    const existingRow = await loadOwnRow();
    if (!existingRow?.id) return false;

    const nowIso = new Date().toISOString();
    const prevProfile =
      existingRow.profile_data && typeof existingRow.profile_data === 'object'
        ? existingRow.profile_data
        : {};
    const nextProfile = {
      ...prevProfile,
      current_session_token: cleanToken,
      activeSessionId: cleanToken,
      ...(params.device_fingerprint ? { device_fingerprint: params.device_fingerprint } : {}),
      ...(params.currentDeviceId ? { currentDeviceId: params.currentDeviceId } : {}),
      ...(params.currentDeviceName ? { currentDeviceName: params.currentDeviceName } : {}),
      isOnline: true,
      lastLoginAt: nowIso,
      lastActiveAt: nowIso,
      lastSeenAt: nowIso,
      updatedAt: nowIso,
    };

    const { error } = await client
      .from('platform_users')
      .update({
        profile_data: nextProfile,
        updated_at: nowIso,
      })
      .eq('id', existingRow.id);

    return !error;
  } catch {
    return false;
  }
}

/**
 * Clears the session token in public.platform_users ONLY if it still matches
 * the token held by the logging-out device, preventing a stale logout from
 * kicking out a newer device that has already signed in.
 */
export async function clearOwnSessionTokenIfMatchesInSupabase(
  userId: string,
  sessionToken: string
): Promise<boolean> {
  const client = getSupabaseClient();
  const cleanId = String(userId || '').trim();
  const cleanToken = String(sessionToken || '').trim();
  if (!client || !cleanId || !cleanToken) return false;
  try {
    const { data: sessionData } = await client.auth.getSession().catch(() => ({ data: { session: null } }));
    const authUid = sessionData?.session?.user?.id || null;
    if (!authUid) return false;

    const byAuth = await withTimeout(
      client
        .from('platform_users')
        .select('id, auth_uid, profile_data')
        .eq('auth_uid', authUid)
        .limit(1),
      4000,
      null
    );
    let existingRow = Array.isArray(byAuth?.data) && byAuth.data[0]?.id ? byAuth.data[0] : null;
    if (!existingRow) {
      const byId = await withTimeout(
        client
          .from('platform_users')
          .select('id, auth_uid, profile_data')
          .eq('id', cleanId)
          .limit(1),
        4000,
        null
      );
      existingRow = Array.isArray(byId?.data) && byId.data[0]?.id ? byId.data[0] : null;
    }
    if (!existingRow?.id) return false;

    const prevProfile =
      existingRow.profile_data && typeof existingRow.profile_data === 'object'
        ? existingRow.profile_data
        : {};
    const storedToken = String(
      prevProfile.current_session_token || prevProfile.activeSessionId || ''
    ).trim();

    if (storedToken && storedToken !== cleanToken) {
      // Another device already owns the active session; never clear it!
      return false;
    }

    const nowIso = new Date().toISOString();
    const nextProfile = {
      ...prevProfile,
      isOnline: false,
      activeSessionId: '',
      current_session_token: '',
      lastSeenAt: nowIso,
      lastLogoutAt: nowIso,
      updatedAt: nowIso,
    };

    const { error } = await client
      .from('platform_users')
      .update({
        profile_data: nextProfile,
        updated_at: nowIso,
      })
      .eq('id', existingRow.id);

    return !error;
  } catch {
    return false;
  }
}

export async function saveUsersToSupabase(users: User[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !Array.isArray(users)) return false;
  if (users.length === 0) return true;
  try {
    const rows = users.filter((u) => u?.id).map((u) => mapUserToRow(u));
    if (rows.length === 0) return true;
    const { error } = await client.from('platform_users').upsert(rows, { onConflict: 'id' });
    if (error) {
      setLastSupabaseError(formatSupabaseSyncError(error, 'تعذر حفظ المستخدمين في قاعدة البيانات'));
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر حفظ المستخدمين في قاعدة البيانات'));
    return false;
  }
}

export async function deleteUserFromSupabase(userId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !userId) return false;
  try {
    const { error } = await client.from('platform_users').delete().eq('id', userId);
    if (error) {
      setLastSupabaseError(formatSupabaseSyncError(error, 'تعذر حذف المستخدم من قاعدة البيانات'));
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر حذف المستخدم من قاعدة البيانات'));
    return false;
  }
}

const STORE_API_PATH = '/api/store';

async function buildStoreApiHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  try {
    return await getClientAuthHeaders(extra);
  } catch {
    return { ...extra };
  }
}

export async function loadStoreKeyFromSupabase<T = any>(key: string): Promise<T | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const headers = await buildStoreApiHeaders();
    const res = await withTimeout<Response | null>(
      fetch(`${STORE_API_PATH}?key=${encodeURIComponent(key)}`, { headers, cache: 'no-store' }),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );
    if (!res) return null;
    if (res.status === 401 || res.status === 403) return null;
    const payload: any = await res.json().catch(() => null);
    if (!res.ok || !payload || payload.success !== true) {
      setLastSupabaseError(
        formatSupabaseSyncError(null, `تعذر قراءة ${key} من السيرفر (${res.status})`)
      );
      return null;
    }
    if (payload.data === undefined || payload.data === null) return null;
    return payload.data as T;
  } catch {
    return null;
  }
}

export async function saveStoreKeyToSupabase(key: string, data: any): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const headers = await buildStoreApiHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(STORE_API_PATH, {
      method: 'POST',
      headers,
      body: JSON.stringify({ key, data }),
    });
    const payload: any = await res.json().catch(() => null);
    if (!res.ok || !payload || payload.success !== true) {
      const serverError = payload && payload.error ? String(payload.error) : '';
      setLastSupabaseError(
        formatSupabaseSyncError(null, serverError || `تعذر حفظ ${key} على السيرفر (${res.status})`)
      );
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, `تعذر حفظ ${key} على السيرفر`));
    return false;
  }
}

export async function loadAccessCodesFromSupabase(): Promise<CourseAccessCode[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const res = await withTimeout(
      client.from('access_codes').select('payload, code, course_id, is_used, used_by'),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );
    if (!res || res.error || !Array.isArray(res.data)) return null;
    const { data } = res;
    return data.map((row: any) => ({
      ...(row.payload || {}),
      code: row.code,
      courseId: row.course_id || row.payload?.courseId || '',
      isUsed: Boolean(row.is_used),
      ...(row.used_by ? { usedByStudentId: row.used_by } : {}),
    }));
  } catch {
    return null;
  }
}

export async function saveAccessCodesToSupabase(codes: CourseAccessCode[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !Array.isArray(codes)) return false;
  try {
    const now = new Date().toISOString();
    const rows = codes
      .filter((c) => c?.code)
      .map((c) => ({
        code: c.code.trim().toUpperCase(),
        course_id: c.courseId || null,
        is_used: Boolean(c.isUsed),
        used_by: c.usedByStudentId || null,
        payload: c,
        updated_at: now,
      }));
    if (rows.length === 0) return true;
    const { error } = await client.from('access_codes').upsert(rows, { onConflict: 'code' });
    if (error) {
      setLastSupabaseError(formatSupabaseSyncError(error, 'تعذر حفظ أكواد الكورسات في قاعدة البيانات'));
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر حفظ أكواد الكورسات في قاعدة البيانات'));
    return false;
  }
}

export async function loadWalletCodesFromSupabase(): Promise<WalletRechargeCode[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const res = await withTimeout(
      client.from('wallet_codes').select('payload, code, amount, is_used, used_by'),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );
    if (!res || res.error || !Array.isArray(res.data)) return null;
    const { data } = res;
    return data.map((row: any) => ({
      ...(row.payload || {}),
      code: row.code,
      amount: Number(row.amount || row.payload?.amount || 0),
      isUsed: Boolean(row.is_used),
      ...(row.used_by ? { usedByStudentId: row.used_by } : {}),
    }));
  } catch {
    return null;
  }
}

export async function saveWalletCodesToSupabase(codes: WalletRechargeCode[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !Array.isArray(codes)) return false;
  try {
    const now = new Date().toISOString();
    const rows = codes
      .filter((c) => c?.code)
      .map((c) => ({
        code: c.code.trim().toUpperCase(),
        amount: Number(c.amount || 0),
        is_used: Boolean(c.isUsed),
        used_by: c.usedByStudentId || null,
        payload: c,
        updated_at: now,
      }));
    if (rows.length === 0) return true;
    const { error } = await client.from('wallet_codes').upsert(rows, { onConflict: 'code' });
    if (error) {
      setLastSupabaseError(formatSupabaseSyncError(error, 'تعذر حفظ أكواد المحفظة في قاعدة البيانات'));
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر حفظ أكواد المحفظة في قاعدة البيانات'));
    return false;
  }
}

function normalizeSupabaseSubmissionRow(r: any): StudentExamSubmission | null {
  if (!r || typeof r !== 'object') return null;
  const payload = r.payload && typeof r.payload === 'object' ? r.payload : {};
  const createdIso = String(r.submitted_at || r.created_at || payload.submittedAtIso || payload.createdAt || '');
  const id = String(r.id || payload.submissionId || payload.id || '');
  if (!id) return null;
  const totalScore = Number(payload.totalScore ?? payload.score ?? r.score ?? 0);
  const maxScore = Number(payload.maxScore ?? r.max_score ?? 100);
  const percentage = Number(payload.percentage ?? r.percentage ?? (maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0));
  return {
    ...payload,
    id,
    submissionId: String(payload.submissionId || id),
    studentId: String(r.student_id || payload.studentId || ''),
    courseId: String(r.course_id || payload.courseId || ''),
    examId: String(r.exam_id || payload.examId || ''),
    attemptNumber: Math.max(1, Number(r.attempt_number || payload.attemptNumber) || 1),
    totalScore,
    score: totalScore,
    maxScore,
    percentage,
    passed: typeof payload.passed === 'boolean' ? payload.passed : Boolean(r.passed),
    submittedAt: String(payload.submittedAt || createdIso),
    submittedAtIso: createdIso,
    createdAt: createdIso,
    mcqAnswers: payload.mcqAnswers || {},
    essayAnswers: payload.essayAnswers || {},
    isSubmitted: payload.isSubmitted ?? true,
  } as StudentExamSubmission;
}

export async function loadSubmissionsFromSupabase(studentIds?: string[]): Promise<StudentExamSubmission[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const cleanIds = Array.isArray(studentIds)
      ? Array.from(new Set(studentIds.map((v) => String(v || '').trim()).filter(Boolean)))
      : [];
    let query = client
      .from('exam_submissions')
      .select('id, student_id, course_id, exam_id, attempt_number, score, max_score, percentage, passed, submitted_at, created_at, payload')
      .order('created_at', { ascending: false });
    if (cleanIds.length > 0) {
      query = query.in('student_id', cleanIds);
    }
    const firstRes = await withTimeout(query, DEFAULT_READ_TIMEOUT_MS, null);
    if (!firstRes) return null;
    let { data, error } = firstRes;
    if (error && /column .* does not exist/i.test(String(error.message || ''))) {
      let fallback = client
        .from('exam_submissions')
        .select('id, student_id, course_id, exam_id, created_at, payload')
        .order('created_at', { ascending: false });
      if (cleanIds.length > 0) {
        fallback = fallback.in('student_id', cleanIds);
      }
      const fbRes = await withTimeout(fallback, DEFAULT_READ_TIMEOUT_MS, null);
      if (!fbRes) return null;
      data = fbRes.data as any;
      error = fbRes.error;
    }
    if (error || !Array.isArray(data)) return null;
    return data.map(normalizeSupabaseSubmissionRow).filter((x): x is StudentExamSubmission => Boolean(x));
  } catch {
    return null;
  }
}

export async function saveSubmissionsToSupabase(
  submissions: StudentExamSubmission[],
  options?: { allowOverwrite?: boolean }
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !Array.isArray(submissions)) return false;
  try {
    const allowOverwrite = Boolean(options?.allowOverwrite);
    // Track highest attempt number per (student_id, exam_id) inside this batch so every row gets an ascending attempt_number
    const highestAttemptByPair = new Map<string, number>();
    const validSubs = submissions.filter((s) => s && (s.submissionId || (s as any).id || (s.studentId && s.examId)));
    for (const s of validSubs) {
      const pairKey = `${String(s.studentId || '')}::${String(s.examId || '')}`;
      const num = Number(s.attemptNumber);
      if (Number.isFinite(num) && num >= 1) {
        highestAttemptByPair.set(pairKey, Math.max(highestAttemptByPair.get(pairKey) || 0, Math.floor(num)));
      }
    }

    const fullRows: any[] = [];
    const minimalRows: any[] = [];
    for (const s of validSubs) {
      const studentId = String(s.studentId || '').trim();
      const examId = String(s.examId || '').trim();
      const pairKey = `${studentId}::${examId}`;
      let attemptNumber = Number(s.attemptNumber);
      if (!Number.isFinite(attemptNumber) || attemptNumber < 1) {
        attemptNumber = (highestAttemptByPair.get(pairKey) || 0) + 1;
        highestAttemptByPair.set(pairKey, attemptNumber);
      } else {
        attemptNumber = Math.floor(attemptNumber);
      }
      const rawId = String(s.submissionId || (s as any).id || '').trim();
      const safeStu = studentId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'st';
      const safeEx = examId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'ex';
      const rowId = rawId || `sub_${safeStu}__${safeEx}__att_${attemptNumber}`;
      const submittedIso = String(
        (s as any).submittedAtIso || (s as any).createdAt || (s.submittedAt && !isNaN(Date.parse(s.submittedAt)) ? new Date(s.submittedAt).toISOString() : new Date().toISOString())
      );
      const totalScore = Number(s.totalScore ?? s.score ?? 0);
      const maxScore = Number(s.maxScore ?? 100);
      const percentage = Number(s.percentage ?? (maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0));
      const payload = {
        ...s,
        id: rowId,
        submissionId: rowId,
        attemptNumber,
        submittedAtIso: submittedIso,
      };
      fullRows.push({
        id: rowId,
        student_id: studentId,
        course_id: s.courseId || null,
        exam_id: examId || null,
        attempt_number: attemptNumber,
        score: totalScore,
        max_score: maxScore,
        percentage,
        passed: Boolean(s.passed),
        submitted_at: submittedIso,
        payload,
      });
      minimalRows.push({
        id: rowId,
        student_id: studentId,
        course_id: s.courseId || null,
        exam_id: examId || null,
        payload,
      });
    }

    if (fullRows.length === 0) return true;

    const upsertOpts = allowOverwrite
      ? { onConflict: 'id' }
      : { onConflict: 'id', ignoreDuplicates: true };

    let { error } = await client.from('exam_submissions').upsert(fullRows, upsertOpts);
    if (error && /column .* does not exist/i.test(String(error.message || ''))) {
      const fbRes = await client.from('exam_submissions').upsert(minimalRows, upsertOpts);
      error = fbRes.error;
    }
    if (error && !allowOverwrite && (String(error.code || '') === '23505' || /duplicate key/i.test(String(error.message || '')))) {
      // Unique (student_id, exam_id, attempt_number) already exists — never overwrite prior attempts
      setLastSupabaseError(null);
      return true;
    }
    if (error) {
      setLastSupabaseError(formatSupabaseSyncError(error, 'تعذر حفظ تسليمات الامتحانات في قاعدة البيانات'));
      return false;
    }
    setLastSupabaseError(null);
    return true;
  } catch (err: any) {
    setLastSupabaseError(formatSupabaseSyncError(err, 'تعذر حفظ تسليمات الامتحانات في قاعدة البيانات'));
    return false;
  }
}

// ============================================================================
// Atomic Database RPCs (Wallet Recharge, Access Code Redemption, Course Purchase)
// ============================================================================

export async function redeemWalletCodeViaSupabase(code: string): Promise<{
  success: boolean;
  amount?: number;
  newBalance?: number;
  error?: string;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('redeem_wallet_code', { p_code: code });
    if (error) return null;
    return data as any;
  } catch {
    return null;
  }
}

export async function redeemCourseAccessCodeViaSupabase(code: string, courseId: string): Promise<{
  success: boolean;
  courseId?: string;
  enrolledCourseIds?: string[];
  error?: string;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('redeem_course_access_code', {
      p_code: code,
      p_course_id: courseId,
    });
    if (error) return null;
    return data as any;
  } catch {
    return null;
  }
}

export async function enrollWithWalletViaSupabase(courseId: string): Promise<{
  success: boolean;
  newBalance?: number;
  enrolledCourseIds?: string[];
  error?: string;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('enroll_with_wallet', { p_course_id: courseId });
    if (error) return null;
    return data as any;
  } catch {
    return null;
  }
}

// ============================================================================
// Live Realtime Subscription (Syncs AI Studio <-> sozan.pages.dev Instantly)
// ============================================================================

export function subscribeToOwnSessionChanges(params: {
  userId: string;
  authUid?: string;
  onSessionChanged: (incomingSessionId: string, lastLogoutAt?: string) => void;
}): () => void {
  if (!isSupabaseConfigured()) return () => {};
  const client = getSupabaseClient();
  const cleanId = String(params.userId || '').trim();
  const cleanAuthUid = String(params.authUid || '').trim();
  if (!client || (!cleanId && !cleanAuthUid)) return () => {};

  let disposed = false;
  let activeChannel: any = null;

  const extractSessionFromRow = (row: any) => {
    const prof =
      row?.profile_data && typeof row.profile_data === 'object'
        ? row.profile_data
        : {};
    const incomingToken = String(
      row?.active_session_id ||
        prof.current_session_token ||
        prof.activeSessionId ||
        ''
    ).trim();
    const lastLogoutAt = prof.lastLogoutAt ? String(prof.lastLogoutAt) : undefined;
    return { incomingToken, lastLogoutAt };
  };

  void (async () => {
    let resolvedRowId = cleanId;
    try {
      const { data: sessionData } = await client.auth.getSession().catch(() => ({ data: { session: null } }));
      const effectiveAuthUid = sessionData?.session?.user?.id || cleanAuthUid;

      let initialRow: any = null;
      if (effectiveAuthUid) {
        const byAuth = await withTimeout(
          client
            .from('platform_users')
            .select('id, auth_uid, profile_data')
            .eq('auth_uid', effectiveAuthUid)
            .limit(1),
          4000,
          null
        );
        if (Array.isArray(byAuth?.data) && byAuth.data[0]?.id) {
          initialRow = byAuth.data[0];
        }
      }
      if (!initialRow && cleanId) {
        const byId = await withTimeout(
          client
            .from('platform_users')
            .select('id, auth_uid, profile_data')
            .eq('id', cleanId)
            .limit(1),
          4000,
          null
        );
        if (Array.isArray(byId?.data) && byId.data[0]?.id) {
          initialRow = byId.data[0];
        }
      }

      if (disposed) return;
      if (initialRow?.id) {
        resolvedRowId = String(initialRow.id);
        const { incomingToken, lastLogoutAt } = extractSessionFromRow(initialRow);
        params.onSessionChanged(incomingToken, lastLogoutAt);
      }
    } catch {}

    if (disposed) return;
    const channelName = `session-guard-${resolvedRowId || cleanAuthUid}-${Math.random().toString(36).slice(2, 8)}`;
    activeChannel = client
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'platform_users',
          ...(resolvedRowId ? { filter: `id=eq.${resolvedRowId}` } : { filter: `auth_uid=eq.${cleanAuthUid}` }),
        },
        (payload: any) => {
          if (disposed || !payload?.new) return;
          const { incomingToken, lastLogoutAt } = extractSessionFromRow(payload.new);
          params.onSessionChanged(incomingToken, lastLogoutAt);
        }
      )
      .subscribe();
  })();

  return () => {
    disposed = true;
    try {
      if (activeChannel) client.removeChannel(activeChannel);
    } catch {}
  };
}

export function subscribeToSupabaseRealtime(callbacks: {
  onCoursesUpdated?: () => void;
  onUsersUpdated?: () => void;
  onSettingsUpdated?: (settings: PlatformSettings) => void;
  onNotificationsUpdated?: (notifications: PlatformNotification[]) => void;
  onDeletedIdsUpdated?: (deleted: {
    courses?: string[];
    users?: string[];
    exams?: string[];
    notifications?: string[];
    coupons?: string[];
    videos?: string[];
  }) => void;
}): () => void {
  if (!isSupabaseConfigured()) return () => {};
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel = client
    .channel('al-motafalsifa-realtime-sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'courses' },
      () => {
        callbacks.onCoursesUpdated?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'platform_users' },
      () => {
        callbacks.onUsersUpdated?.();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'platform_store' },
      (payload: any) => {
        const key = payload?.new?.key;
        const val = payload?.new?.data;
        if (!key || val === undefined) return;
        if (key === 'settings' && val?.platformName) {
          callbacks.onSettingsUpdated?.(val as PlatformSettings);
        } else if (key === 'notifications' && Array.isArray(val)) {
          callbacks.onNotificationsUpdated?.(val as PlatformNotification[]);
        } else if (key === 'deleted_ids' && val && typeof val === 'object') {
          callbacks.onDeletedIdsUpdated?.(val);
        } else if (key === 'live_sessions' && Array.isArray(val)) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated', { detail: val }));
          }
        }
      }
    )
    .subscribe();

  return () => {
    try {
      client.removeChannel(channel);
    } catch {}
  };
}
