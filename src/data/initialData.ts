import {
  PlatformSettings,
  Course,
  Competition,
  User,
  CourseAccessCode,
  StudentExamSubmission,
  PlatformNotification,
  CourseExam,
  CourseLesson,
  LessonVideo,
  LessonPdf,
  WalletRechargeCode,
  WalletTransaction
} from '../types';
import { safeSetLocalStorage } from '../utils/imageUtils';
import {
  setSecureCache,
  getSecureCache,
  removeSecureCache,
  sanitizeCoursesForClientCache,
  sanitizeUsersForClientCache,
  sanitizeExamForStudentCache,
} from '../utils/secureStorage';
import { DEFAULT_COURSES } from './defaultCourses';
import { getClientAuthHeaders, getClientAuthToken } from '../utils/authToken';
import { deleteMuxVideoFromServer } from '../utils/muxUploadClient';
import { isSupabaseConfigured } from '../lib/supabase';
import { isPlaceholderPersonName, resolvePreferredPersonName } from '../utils/nameUtils';
import {
  DEFAULT_READ_TIMEOUT_MS,
  createAbortTimeout,
  deleteCourseFromSupabase,
  deleteUserFromSupabase,
  getLastSupabaseError,
  loadAccessCodesFromSupabase,
  loadCoursesCatalogFromSupabase,
  loadCoursesFromSupabase,
  loadPublicTeachersFromSupabase,
  loadStoreKeyFromSupabase,
  loadSubmissionsFromSupabase,
  loadUsersFromSupabase,
  loadWalletCodesFromSupabase,
  redeemWalletCodeViaSupabase,
  saveAccessCodesToSupabase,
  saveCoursesToSupabase,
  saveSingleUserToSupabase,
  saveStoreKeyToSupabase,
  saveSubmissionsToSupabase,
  saveUsersToSupabase,
  saveWalletCodesToSupabase,
  subscribeToSupabaseRealtime,
  withTimeout,
} from '../lib/supabaseSync';

export const INITIAL_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: 'المتفلسفة',
  heroTitle: 'منصة المتفلسفة — الصف الأول الثانوي',
  heroSubtitle: 'المنصة التعليمية الخاصة للأستاذة سوزان كريم فهمي لشرح مادة الفلسفة والمنطق للصف الأول الثانوي والامتحانات الإلكترونية التتابعية.',
  supervisorName: 'أ/ سوزان كريم فهمي',
  supervisorTitle: 'معلمة مادة الفلسفة والمنطق للصف الأول الثانوي',
  heroBannerImage: '/logo.png',
  announcementText: '',
  contactPhone: '+201551955096',
  supportWhatsapp: '+201551955096',
  homeSections: [
    { id: 'hero', visible: true, label: 'الواجهة الترحيبية الرئيسية (Hero Banner)' },
    { id: 'stats', visible: false, label: 'شريط الإحصائيات السريعة للمنصة' },
    { id: 'courses', visible: true, label: 'قسم استكشف الكورسات والمواد الدراسية' },
    { id: 'features', visible: true, label: 'قسم لماذا تختار المنصة؟ (المميزات)' },
  ],
};

export const INITIAL_STUDENTS: User[] = [
  {
    id: 'teacher-1791139743075',
    name: 'أ/ سوزان كريم فهمي',
    email: 'almtflsft@gmail.com',
    role: 'teacher',
    phone: '',
    parentPhone: '',
    status: 'active',
    registeredAt: '2026-09-20',
    bio: 'معلمة وموجهة مادة الفلسفة والمنطق للصف الأول الثانوي',
    subject: 'الفلسفة والمنطق',
    schoolYear: 'الصف الأول الثانوي',
    enrolledCourseIds: [],
  } as unknown as User,
];
export const INITIAL_COMPETITIONS: Competition[] = [];
export const INITIAL_ACCESS_CODES: CourseAccessCode[] = [];
export const INITIAL_SUBMISSIONS: StudentExamSubmission[] = [];
export const INITIAL_NOTIFICATIONS: PlatformNotification[] = [];

export const INITIAL_COURSES: Course[] = DEFAULT_COURSES;

export const STORAGE_KEYS = {
  CURRENT_USER: 'al_motafalsifa_current_user_live',
  USERS: 'al_motafalsifa_users_list_live',
  COURSES: 'al_motafalsifa_courses_list_live',
  COMPETITIONS: 'al_motafalsifa_competitions_list_live',
  PLATFORM_SETTINGS: 'al_motafalsifa_settings_live',
  ACCESS_CODES: 'al_motafalsifa_access_codes_live',
  SUBMISSIONS: 'al_motafalsifa_exam_submissions_live',
  NOTIFICATIONS: 'al_motafalsifa_notifications_live',
  EXAMS_STORE: 'al_motafalsifa_all_exams_store_live',
  BOOK_EXAMS: 'al_motafalsifa_book_exams_cache_live',
  WALLET_CODES: 'al_motafalsifa_wallet_codes_live',
};

try {
  const legacyKeys = [
    'qalb_alam_current_user_v3',
    'qalb_alam_users_list_v3',
    'qalb_alam_courses_list_v3',
    'qalb_alam_competitions_list_v3',
    'qalb_alam_access_codes_v3',
    'qalb_alam_exam_submissions_v3',
    'qalb_alam_courses_list',
    'qalb_alam_competitions_list',
    'qalb_alam_users_list',
    'qalb_alam_submissions',
    'qalb_alam_current_user',
    'qalb_alam_courses_list_live',
    'qalb_alam_competitions_list_live',
    'qalb_alam_settings_live',
    'qalb_alam_access_codes_live',
    'qalb_alam_exam_submissions_live',
    'qalb_alam_notifications_live',
    'qalb_alam_all_exams_store_live',
    'qalb_alam_book_exams_cache_live',
    'qalb_alam_wallet_codes_live',
    'qalb_alam_current_user_live',
  ];
  legacyKeys.forEach((k) => localStorage.removeItem(k));
} catch (e) {}

// === CLOUD SYNC HELPERS (SUPABASE POSTGRESQL + EXPRESS BACKEND) ===

export interface CloudSyncState {
  status: 'connecting' | 'connected' | 'error' | 'offline';
  lastSyncTime: string | null;
  errorDetails: string | null;
}

let currentCloudStatus: CloudSyncState = {
  status: isSupabaseConfigured() ? 'connecting' : 'offline',
  lastSyncTime: null,
  errorDetails: null,
};

export function getCloudSyncStatus(): CloudSyncState {
  return currentCloudStatus;
}

export function notifyCloudStatus(status: 'connecting' | 'connected' | 'error' | 'offline', errorDetails: string | null = null) {
  currentCloudStatus = {
    status,
    lastSyncTime: status === 'connected' ? new Date().toLocaleTimeString('ar-EG') : currentCloudStatus.lastSyncTime,
    errorDetails,
  };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('al_motafalsifa_cloud_status', { detail: currentCloudStatus }));
  }
}

function sanitizePayload(data: any): any {
  if (data === undefined) return null;
  return JSON.parse(JSON.stringify(data));
}

const writeDebounceTimers = new Map<string, any>();

export async function saveToCloud(
  collectionName: string,
  data: any,
  options?: { immediate?: boolean }
): Promise<boolean> {
  return new Promise((resolve) => {
    if (writeDebounceTimers.has(collectionName)) {
      clearTimeout(writeDebounceTimers.get(collectionName));
      writeDebounceTimers.delete(collectionName);
    }

    const executeWrite = async () => {
      writeDebounceTimers.delete(collectionName);
      const sanitized = sanitizePayload(data);
      const apiHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });

      let supabaseSuccess = false;
      if (isSupabaseConfigured()) {
        try {
          if (collectionName === "courses" && Array.isArray(sanitized)) {
            supabaseSuccess = await saveCoursesToSupabase(sanitized, getDeletedCourseIds());
          } else if (collectionName === "users" && Array.isArray(sanitized)) {
            supabaseSuccess = await saveUsersToSupabase(sanitized);
          } else if (collectionName === "accessCodes" || collectionName === "access_codes") {
            supabaseSuccess = await saveAccessCodesToSupabase(sanitized);
          } else if (collectionName === "wallet_codes") {
            supabaseSuccess = await saveWalletCodesToSupabase(sanitized);
          } else if (collectionName === "submissions" && Array.isArray(sanitized)) {
            supabaseSuccess = await saveSubmissionsToSupabase(sanitized);
          } else if (
            collectionName === "settings" ||
            collectionName === "notifications" ||
            collectionName === "competitions" ||
            collectionName === "deleted_ids" ||
            collectionName === "exams"
          ) {
            supabaseSuccess = await saveStoreKeyToSupabase(collectionName, sanitized);
          }
          if (supabaseSuccess) {
            notifyCloudStatus('connected', null);
          } else {
            notifyCloudStatus(
              'error',
              getLastSupabaseError() || 'تعذر الحفظ في قاعدة البيانات — تأكد من تشغيل schema.sql وتسجيل الدخول بحساب الإدارة.'
            );
          }
        } catch (err: any) {
          notifyCloudStatus('error', err?.message || getLastSupabaseError() || 'خطأ في الحفظ على الخادم');
        }
      } else {
        notifyCloudStatus('offline', 'قاعدة البيانات غير مربوطة بعد.');
      }

      if (collectionName === "users" && Array.isArray(sanitized)) {
        fetch('/api/users/save', {
          method: 'POST',
          headers: apiHeaders,
          body: JSON.stringify({ users: sanitized }),
        }).catch(() => {});
        resolve(supabaseSuccess || !isSupabaseConfigured());
        return;
      }

      resolve(supabaseSuccess || !isSupabaseConfigured());
    };

    if (options?.immediate) {
      void executeWrite();
      return;
    }

    const timer = setTimeout(executeWrite, 250);
    writeDebounceTimers.set(collectionName, timer);
  });
}

export async function loadFromCloud(
  collectionName: string,
  _preferCacheFirst: boolean = true,
  options?: { knownHasToken?: boolean; summaryOnly?: boolean }
): Promise<any | null> {
  const activeUser = getCurrentUser();
  const hasToken =
    typeof options?.knownHasToken === 'boolean'
      ? options.knownHasToken
      : Boolean(await getClientAuthToken());
  const activeEmail = (activeUser?.email || '').trim().toLowerCase();
  const isPrivileged =
    hasToken &&
    (activeUser?.role === 'admin' ||
      activeUser?.role === 'teacher' ||
      activeEmail === 'hos098sam@gmail.com' ||
      activeEmail === 'ho1029ssam@gmail.com');

  if (!isSupabaseConfigured()) {
    notifyCloudStatus('offline', 'يرجى ربط قاعدة البيانات من إعدادات لوحة التحكم لتفعيل المزامنة الدائمة.');
    return null;
  }

  try {
    notifyCloudStatus('connecting');
    let sbResult: any = null;
    if (collectionName === "courses") {
      sbResult =
        options?.summaryOnly && !isPrivileged
          ? await loadCoursesCatalogFromSupabase()
          : await loadCoursesFromSupabase({ includeProtectedMedia: hasToken });
    } else if (collectionName === "users") {
      sbResult = await loadUsersFromSupabase(isPrivileged, activeUser?.id);
    } else if (collectionName === "accessCodes" || collectionName === "access_codes") {
      sbResult = isPrivileged ? await loadAccessCodesFromSupabase() : null;
    } else if (collectionName === "wallet_codes") {
      sbResult = isPrivileged ? await loadWalletCodesFromSupabase() : null;
    } else if (collectionName === "submissions") {
      sbResult = await loadSubmissionsFromSupabase();
    } else if (
      collectionName === "settings" ||
      collectionName === "notifications" ||
      collectionName === "competitions" ||
      collectionName === "deleted_ids" ||
      collectionName === "exams"
    ) {
      sbResult = await loadStoreKeyFromSupabase(collectionName);
    }
    if (sbResult !== null) {
      notifyCloudStatus('connected', null);
      return sbResult;
    }
    const sbErr = getLastSupabaseError();
    if (sbErr) {
      notifyCloudStatus('error', sbErr);
    } else {
      notifyCloudStatus('connected', null);
    }
    return null;
  } catch (err: any) {
    notifyCloudStatus('error', err?.message || getLastSupabaseError() || 'تعذر التحميل من قاعدة البيانات');
    return null;
  }
}

// === DELETED ENTITY TRACKERS (PREVENTS ACCIDENTAL RESURRECTION) ===

export const PERMANENT_DEMO_COURSE_IDS = [
  'course-1821013405232',
  'course-sec2-chemistry',
  'course-sec3-mastery',
  'course-integrated-physics',
  'course-exams-chemistry',
];

export function getDeletedCourseIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_course_ids');
    const custom = saved ? JSON.parse(saved) : [];
    return Array.from(new Set([...PERMANENT_DEMO_COURSE_IDS, ...(Array.isArray(custom) ? custom : [])]));
  } catch {}
  return [...PERMANENT_DEMO_COURSE_IDS];
}

export function getDeletedExamIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_exam_ids');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

const DEFAULT_DELETED_NOTIF_IDS = ['notif-welcome-2027', 'notif-system-tracking'];
export function getDeletedNotificationIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_notification_ids');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return Array.from(new Set([...DEFAULT_DELETED_NOTIF_IDS, ...parsed]));
      }
    }
  } catch {}
  return [...DEFAULT_DELETED_NOTIF_IDS];
}

export function getDeletedCouponIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_coupon_ids');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function syncDeletedIds(
  courses?: string[],
  users?: string[],
  exams?: string[],
  notifications?: string[],
  coupons?: string[],
  videos?: string[],
  lessons?: string[]
) {
  try {
    if (Array.isArray(courses) && courses.length > 0) {
      const currentC = getDeletedCourseIds();
      const mergedC = Array.from(new Set([...currentC, ...courses.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_course_ids', JSON.stringify(mergedC));
    }
    if (Array.isArray(users) && users.length > 0) {
      const currentU = getDeletedUserIds();
      const mergedU = Array.from(new Set([...currentU, ...users.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_user_ids', JSON.stringify(mergedU));
    }
    if (Array.isArray(exams) && exams.length > 0) {
      const currentE = getDeletedExamIds();
      const mergedE = Array.from(new Set([...currentE, ...exams.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_exam_ids', JSON.stringify(mergedE));
    }
    if (Array.isArray(notifications) && notifications.length > 0) {
      const currentN = getDeletedNotificationIds();
      const mergedN = Array.from(new Set([...currentN, ...notifications.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_notification_ids', JSON.stringify(mergedN));
    }
    if (Array.isArray(coupons) && coupons.length > 0) {
      const currentCP = getDeletedCouponIds();
      const mergedCP = Array.from(new Set([...currentCP, ...coupons.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_coupon_ids', JSON.stringify(mergedCP));
    }
    if (Array.isArray(videos) && videos.length > 0) {
      const currentV = getDeletedVideoIds();
      const mergedV = Array.from(new Set([...currentV, ...videos.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_video_ids', JSON.stringify(mergedV));
    }
    if (Array.isArray(lessons) && lessons.length > 0) {
      const currentL = getDeletedLessonIds();
      const mergedL = Array.from(new Set([...currentL, ...lessons.filter(Boolean)]));
      localStorage.setItem('al_motafalsifa_deleted_lesson_ids', JSON.stringify(mergedL));
    }
  } catch {}
}

export function getDeletedVideoIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_video_ids');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function getDeletedLessonIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_lesson_ids');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function buildDeletedIdsSnapshot() {
  return {
    courses: getDeletedCourseIds(),
    users: getDeletedUserIds(),
    exams: getDeletedExamIds(),
    notifications: getDeletedNotificationIds(),
    coupons: getDeletedCouponIds(),
    videos: getDeletedVideoIds(),
    lessons: getDeletedLessonIds(),
  };
}

export function addDeletedLessonId(id: string) {
  if (!id) return;
  const current = getDeletedLessonIds();
  if (!current.includes(id)) {
    current.push(id);
    try {
      localStorage.setItem('al_motafalsifa_deleted_lesson_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'lessons', id }),
      })
    )
    .catch(() => {});
  saveToCloud('deleted_ids', buildDeletedIdsSnapshot()).catch(() => {});
}

export function addDeletedVideoId(id: string) {
  if (!id) return;
  const current = getDeletedVideoIds();
  if (!current.includes(id)) {
    current.push(id);
    try {
      localStorage.setItem('al_motafalsifa_deleted_video_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'videos', id }),
      })
    )
    .catch(() => {});
  saveToCloud('deleted_ids', buildDeletedIdsSnapshot()).catch(() => {});
}

export async function fetchServerDeletedIds(): Promise<{
  courses: string[];
  users: string[];
  exams: string[];
  notifications: string[];
  coupons: string[];
  videos: string[];
  lessons: string[];
}> {
  try {
    const res = await fetch('/api/deleted-ids', {
      headers: await getClientAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      const src = data?.deletedIds && typeof data.deletedIds === 'object' ? data.deletedIds : data;
      syncDeletedIds(src.courses, src.users, src.exams, src.notifications, src.coupons, src.videos, src.lessons);
    }
  } catch {}
  return buildDeletedIdsSnapshot();
}

// Auto-sync deleted IDs on startup
if (typeof window !== 'undefined') {
  fetchServerDeletedIds().catch(() => {});
}

export function addDeletedCourseId(id: string) {
  if (!id) return;
  const current = getDeletedCourseIds();
  if (!current.includes(id)) {
    current.push(id);
    try {
      localStorage.setItem('al_motafalsifa_deleted_course_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'courses', id }),
      })
    )
    .catch(() => {});
  saveToCloud('deleted_ids', buildDeletedIdsSnapshot()).catch(() => {});
}

export function getDeletedUserIds(): string[] {
  try {
    const saved = localStorage.getItem('al_motafalsifa_deleted_user_ids');
    if (saved) return JSON.parse(saved);
  } catch {}
  return [];
}

export function addDeletedUserId(id: string) {
  if (!id) return;
  const current = getDeletedUserIds();
  if (!current.includes(id)) {
    current.push(id);
    try {
      localStorage.setItem('al_motafalsifa_deleted_user_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'users', id }),
      })
    )
    .catch(() => {});
  saveToCloud("deleted_ids", buildDeletedIdsSnapshot()).catch(() => {});
}

export function addDeletedExamId(id: string) {
  if (!id) return;
  const current = getDeletedExamIds();
  if (!current.includes(id)) {
    current.push(id);
    try {
      localStorage.setItem('al_motafalsifa_deleted_exam_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'exams', id }),
      })
    )
    .catch(() => {});
  saveToCloud("deleted_ids", buildDeletedIdsSnapshot()).catch(() => {});
}

export function addDeletedNotificationId(id: string) {
  if (!id) return;
  const current = getDeletedNotificationIds();
  if (!current.includes(id)) {
    current.push(id);
    try {
      localStorage.setItem('al_motafalsifa_deleted_notification_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'notifications', id }),
      })
    )
    .catch(() => {});
  saveToCloud("deleted_ids", buildDeletedIdsSnapshot()).catch(() => {});
}

export function addDeletedCouponId(code: string) {
  if (!code) return;
  const current = getDeletedCouponIds();
  const cleanCode = code.trim().toUpperCase();
  if (!current.includes(cleanCode)) {
    current.push(cleanCode);
    try {
      localStorage.setItem('al_motafalsifa_deleted_coupon_ids', JSON.stringify(current));
    } catch {}
  }
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/deleted-ids', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'coupons', id: cleanCode }),
      })
    )
    .catch(() => {});
  saveToCloud("deleted_ids", buildDeletedIdsSnapshot()).catch(() => {});
}

// === LOADERS & SAVERS ===

export function getSavedPlatformSettings(): PlatformSettings {
  try {
    const cached = getSecureCache<PlatformSettings>(STORAGE_KEYS.PLATFORM_SETTINGS);
    if (cached.data && cached.data.platformName) return cached.data;
  } catch (e) {}
  return INITIAL_PLATFORM_SETTINGS;
}

export function savePlatformSettings(settings: PlatformSettings) {
  setSecureCache(STORAGE_KEYS.PLATFORM_SETTINGS, settings);
  saveToCloud("settings", settings);
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/settings/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ settings }),
      })
    )
    .catch(() => {});
}

export function isDemoOrDeletedUser(u: any): boolean {
  if (!u) return true;
  const deletedIds = getDeletedUserIds();
  if (deletedIds.includes(u.id) || (u.phone && deletedIds.includes(u.phone))) {
    return true;
  }
  // Reject any foreign Qalb Al-Elm user (database isolation)
  if (u.platform === 'qalb_al_elm' || /@qalb-?al(am|elm)\.edu$/i.test(String(u.email || ''))) {
    return true;
  }
  // Demo teacher Ahmed
  if (u.id === 'teacher-ahmed-chemistry' || u.accountNumber === '1002' || u.phone === '01011223344') {
    return true;
  }
  // Deleted or test teacher Hosam Ahmed Mosaed
  if (
    u.id === 'teacher-1822115595240' ||
    u.phone === 'teacher-4879' ||
    (u.role === 'teacher' && (u.name?.trim() === 'حسام احمد مساعد' || u.id?.includes('teacher-hosam')))
  ) {
    return true;
  }
  // Ghost / fallback test student accounts
  if (
    u.id === 'SfE3LtThTFfDbYBAQuTsdLaRXVs1' ||
    u.phone === '4879'
  ) {
    return true;
  }
  // Demo or fallback teacher accounts
  if (
    u.id === 'teacher-default' ||
    u.id === 'teacher-hosam-supervisor' ||
    u.id === 'teacher-supervisor' ||
    u.accountNumber === '1001' ||
    (u.role === 'teacher' && (u.accountNumber === '1001' || u.id?.includes('teacher-default')))
  ) {
    return true;
  }
  return false;
}

export function purgeDemoData() {
  try {
    const dummyCourseIds = new Set([
      'course-1821013405232',
      'course-1821013405233',
      'course-1821013405234',
      'course-1821013405235',
      'course-1821013405236',
      'course-integrated-physics',
      'course-exams-chemistry',
    ]);
    const cachedCourses = getSecureCache<Course[]>(STORAGE_KEYS.COURSES);
    if (Array.isArray(cachedCourses.data)) {
      const cleaned = cachedCourses.data.filter(
        (c: any) =>
          !dummyCourseIds.has(c.id) &&
          c.instructorId !== 'teacher-ahmed-chemistry' &&
          c.instructorId !== 'teacher-hosam-supervisor' &&
          c.instructorId !== 'teacher-default' &&
          c.instructorId !== '1001'
      );
      setSecureCache(STORAGE_KEYS.COURSES, cleaned);
    }

    const cachedUsers = getSecureCache<User[]>(STORAGE_KEYS.USERS);
    if (Array.isArray(cachedUsers.data)) {
      const cleaned = cachedUsers.data.filter((u: any) => !isDemoOrDeletedUser(u));
      setSecureCache(STORAGE_KEYS.USERS, cleaned);
      if (cleaned.length !== cachedUsers.data.length) {
        saveToCloud("users", cleaned);
      }
    }

    const cachedCurrentUser = getSecureCache<User>(STORAGE_KEYS.CURRENT_USER);
    if (cachedCurrentUser.data && isDemoOrDeletedUser(cachedCurrentUser.data)) {
      removeSecureCache(STORAGE_KEYS.CURRENT_USER);
    }
  } catch (e) {}
}

// Automatically purge demo data on evaluation
purgeDemoData();

let pendingCoursesSyncTimer: ReturnType<typeof setTimeout> | null = null;
let latestCoursesToSync: Course[] | null = null;
let pendingCoursesSyncWaiters: Array<(ok: boolean) => void> = [];
let activeCoursesSyncInFlight: Promise<void> | null = null;
let lastServerCoursesSyncError: string | null = null;

export function getLastServerCoursesSyncError(): string | null {
  return lastServerCoursesSyncError;
}

export async function syncCoursesToServer(
  courses: Course[],
  options?: { immediate?: boolean }
): Promise<boolean> {
  latestCoursesToSync = courses;
  if (pendingCoursesSyncTimer) {
    clearTimeout(pendingCoursesSyncTimer);
    pendingCoursesSyncTimer = null;
  }
  return new Promise((resolve) => {
    pendingCoursesSyncWaiters.push(resolve);
    const flush = async () => {
      pendingCoursesSyncTimer = null;
      if (activeCoursesSyncInFlight) {
        await activeCoursesSyncInFlight;
        if (pendingCoursesSyncWaiters.length === 0) return;
      }
      const runFlush = (async () => {
        while (pendingCoursesSyncWaiters.length > 0) {
          const waiters = pendingCoursesSyncWaiters;
          pendingCoursesSyncWaiters = [];
          const snapshot = latestCoursesToSync || courses;
          const payload = snapshot.filter((c) => c && c.id && !c._isCatalogSummary);
          if (payload.length === 0) {
            waiters.forEach((w) => w(true));
            continue;
          }
          try {
            const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
            const res = await fetch('/api/courses/save', {
              method: 'POST',
              headers,
              body: JSON.stringify({ courses: payload }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
              lastServerCoursesSyncError = body?.error || `HTTP ${res.status}`;
              waiters.forEach((w) => w(false));
              continue;
            }
            if (body?.cloudSynced === false) {
              lastServerCoursesSyncError = body?.error || 'تعذرت المزامنة مع قاعدة البيانات السحابية';
              waiters.forEach((w) => w(false));
              continue;
            }
            lastServerCoursesSyncError = null;
            waiters.forEach((w) => w(true));
          } catch (e: any) {
            lastServerCoursesSyncError = e?.message || 'تعذر الاتصال بالخادم';
            waiters.forEach((w) => w(false));
          }
        }
      })();
      activeCoursesSyncInFlight = runFlush;
      try {
        await runFlush;
      } finally {
        if (activeCoursesSyncInFlight === runFlush) {
          activeCoursesSyncInFlight = null;
        }
      }
    };

    if (options?.immediate) {
      void flush();
      return;
    }

    pendingCoursesSyncTimer = setTimeout(flush, 150);
  });
}

export async function syncExamToServer(exam: CourseExam): Promise<boolean> {
  try {
    const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/exams/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ exam, courseId: exam.courseId }),
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

function mergeLessonsList(
  olderLessons: CourseLesson[] = [],
  newerLessons: CourseLesson[] = [],
  options?: { authoritativeNewer?: boolean }
): CourseLesson[] {
  const authoritativeNewer = Boolean(options?.authoritativeNewer);
  const olderById = new Map<string, CourseLesson>();
  (olderLessons || []).forEach((l) => {
    if (l?.id) olderById.set(l.id, l);
  });

  const mergeVideoRecord = (prev: LessonVideo | undefined, next: LessonVideo): LessonVideo => {
    if (!prev) return next;
    const nextUrl = typeof next.url === 'string' ? next.url : '';
    const nextIsExplicitExternal =
      Boolean(nextUrl) &&
      Boolean(next.sourceType) &&
      next.sourceType !== 'mux' &&
      !nextUrl.includes('stream.mux.com');
    const resolvedMuxPlaybackId = nextIsExplicitExternal
      ? undefined
      : next.muxPlaybackId || (!nextUrl ? prev.muxPlaybackId : undefined);
    const resolvedMuxAssetId = nextIsExplicitExternal
      ? undefined
      : next.muxAssetId || (!nextUrl ? prev.muxAssetId : undefined);
    const resolvedUrl =
      nextUrl ||
      prev.url ||
      (resolvedMuxPlaybackId ? `https://stream.mux.com/${resolvedMuxPlaybackId}.m3u8` : '');
    const resolvedSourceType =
      next.sourceType && (next.sourceType !== 'url' || nextIsExplicitExternal)
        ? next.sourceType
        : resolvedMuxPlaybackId
        ? 'mux'
        : prev.sourceType || next.sourceType;
    return {
      ...prev,
      ...next,
      url: resolvedUrl,
      ...(!nextIsExplicitExternal && ((next as any).originalUrl || (prev as any).originalUrl)
        ? { originalUrl: (next as any).originalUrl || (prev as any).originalUrl }
        : {}),
      ...(resolvedSourceType ? { sourceType: resolvedSourceType } : {}),
      ...(resolvedMuxPlaybackId ? { muxPlaybackId: resolvedMuxPlaybackId } : { muxPlaybackId: undefined }),
      ...(resolvedMuxAssetId ? { muxAssetId: resolvedMuxAssetId } : { muxAssetId: undefined }),
      ...(next.vcdnVideoId || (!nextUrl && prev.vcdnVideoId)
        ? { vcdnVideoId: next.vcdnVideoId || prev.vcdnVideoId }
        : {}),
      ...(next.vcdnHlsUrl || (!nextUrl && prev.vcdnHlsUrl)
        ? { vcdnHlsUrl: next.vcdnHlsUrl || prev.vcdnHlsUrl }
        : {}),
    };
  };

  if (authoritativeNewer) {
    return (newerLessons || [])
      .filter((l) => l && l.id)
      .map((n, idx) => {
        const prevLesson = olderById.get(n.id);
        if (!prevLesson) return n;

        const prevVideoById = new Map<string, LessonVideo>();
        (prevLesson.videos || []).forEach((v) => {
          if (v?.id) prevVideoById.set(v.id, v);
        });
        const nextVideos = (n.videos || [])
          .filter(Boolean)
          .map((v) => (v?.id ? mergeVideoRecord(prevVideoById.get(v.id), v) : v))
          .sort((x, y) => (x.order || 0) - (y.order || 0));

        const prevPdfById = new Map<string, LessonPdf>();
        (prevLesson.pdfs || []).forEach((p) => {
          if (p?.id) prevPdfById.set(p.id, p);
        });
        const nextPdfs = (n.pdfs || []).map((p) => {
          if (!p?.id) return p;
          const prevPdf = prevPdfById.get(p.id);
          return prevPdf && !p.fileUrl ? { ...p, fileUrl: prevPdf.fileUrl } : p;
        });

        return {
          ...prevLesson,
          ...n,
          order: n.order ?? idx + 1,
          videos: nextVideos,
          pdfs: nextPdfs,
          exams: Array.isArray(n.exams) ? n.exams : [],
        };
      })
      .sort((x, y) => (x.order || 0) - (y.order || 0));
  }

  const lessonMap = new Map<string, CourseLesson>();
  (olderLessons || []).forEach((l) => { if (l?.id) lessonMap.set(l.id, l); });
  (newerLessons || []).forEach((b) => {
    if (!b?.id) return;
    const existing = lessonMap.get(b.id);
    if (!existing) {
      lessonMap.set(b.id, b);
    } else {
      const videoMap = new Map<string, LessonVideo>();
      (existing.videos || []).forEach((v) => { if (v?.id) videoMap.set(v.id, v); });
      (b.videos || []).forEach((v) => { if (v?.id) videoMap.set(v.id, mergeVideoRecord(videoMap.get(v.id), v)); });
      const mergedVideos = Array.from(videoMap.values()).sort((x, y) => (x.order || 0) - (y.order || 0));

      const pdfMap = new Map<string, LessonPdf>();
      (existing.pdfs || []).forEach((p) => { if (p?.id) pdfMap.set(p.id, p); });
      (b.pdfs || []).forEach((p) => { if (p?.id) pdfMap.set(p.id, p); });

      const examMap = new Map<string, CourseExam>();
      (existing.exams || []).forEach((e) => { if (e?.id) examMap.set(e.id, e); });
      (b.exams || []).forEach((e) => { if (e?.id) examMap.set(e.id, e); });

      lessonMap.set(b.id, {
        ...existing,
        ...b,
        videos: mergedVideos,
        pdfs: Array.from(pdfMap.values()),
        exams: Array.from(examMap.values()),
      });
    }
  });
  return Array.from(lessonMap.values()).sort((x, y) => (x.order || 0) - (y.order || 0));
}

function cleanLessonVideos(videos: LessonVideo[] = []): LessonVideo[] {
  const deletedVideos = getDeletedVideoIds();
  return (videos || [])
    .filter((v) => v && (v.id || v.url || v.vcdnVideoId) && (!v.id || !deletedVideos.includes(v.id)))
    .map((v, idx) => ({
      ...v,
      id: v.id || `vid_${Date.now()}_${idx}`,
      order: v.order || idx + 1,
    }));
}

function getSafeCourseTimestamp(iso?: string | number): number {
  if (!iso) return 0;
  const ms = typeof iso === 'number' ? iso : new Date(iso).getTime();
  // Reject future clock-skewed timestamps (e.g. 2027 container timestamps) so real saves always win
  if (!ms || Number.isNaN(ms) || ms > Date.now() + 300000) return 0;
  return ms;
}

function cleanCourseLessonsAndExams(course: Course): Course {
  const deletedLessonSet = new Set(getDeletedLessonIds());
  const deletedExamSet = new Set(getDeletedExamIds());
  const cleanExams = (course.exams || []).filter((e) => !e?.id || !deletedExamSet.has(e.id));
  const cleanLessons = (course.lessons || [])
    .filter((l) => l && (!l.id || !deletedLessonSet.has(l.id)))
    .map((l) => ({
      ...l,
      videos: cleanLessonVideos(l.videos),
      exams: (l.exams || []).filter((e) => !e?.id || !deletedExamSet.has(e.id)),
    }));
  return {
    ...course,
    exams: cleanExams,
    lessons: cleanLessons,
  };
}

export function mergeCourses(existingCourses: Course[], incomingCourses: Course[]): Course[] {
  const courseMap = new Map<string, Course>();
  const deletedIds = getDeletedCourseIds();

  const isDemoOrDeleted = (c: any) =>
    !c ||
    !c.id ||
    deletedIds.includes(c.id);

  // 1. Seed with existing (local/authoritative) courses
  (existingCourses || []).forEach((c) => {
    if (c?.id && !isDemoOrDeleted(c)) {
      courseMap.set(c.id, cleanCourseLessonsAndExams(c));
    }
  });

  // 2. Process incoming courses
  (incomingCourses || []).forEach((inc) => {
    if (!inc?.id || isDemoOrDeleted(inc)) return;
    const base = courseMap.get(inc.id);
    if (!base) {
      courseMap.set(inc.id, cleanCourseLessonsAndExams(inc));
    } else {
      const baseIsSummary = Boolean(base._isCatalogSummary);
      const incIsSummary = Boolean(inc._isCatalogSummary);
      const baseHasContent = !baseIsSummary && ((base.lessons?.length || 0) > 0 || (base.exams?.length || 0) > 0);
      const incHasContent = !incIsSummary && ((inc.lessons?.length || 0) > 0 || (inc.exams?.length || 0) > 0);

      // If incoming is a lightweight catalog summary, never wipe out already-loaded lessons/exams/paymentQrCode
      if (incIsSummary && (baseHasContent || !baseIsSummary)) {
        const { lessons: _incL, exams: _incE, _isCatalogSummary: _incFlag, ...incMeta } = inc;
        courseMap.set(inc.id, {
          ...base,
          ...incMeta,
          lessons: base.lessons || [],
          exams: base.exams || [],
          paymentQrCode: base.paymentQrCode || inc.paymentQrCode,
          _isCatalogSummary: baseIsSummary,
        });
        return;
      }

      // If base is a lightweight summary and incoming is full, promote cleanly to full
      if (baseIsSummary && (!incIsSummary || incHasContent)) {
        courseMap.set(
          inc.id,
          cleanCourseLessonsAndExams({
            ...base,
            ...inc,
            _isCatalogSummary: false,
          })
        );
        return;
      }

      const baseRev = Number((base as any).revision || 0);
      const incRev = Number((inc as any).revision || 0);
      const baseTime = getSafeCourseTimestamp(base.updatedAt || base.createdAt);
      const incTime = getSafeCourseTimestamp(inc.updatedAt || inc.createdAt);

      const isIncomingNewer =
        incRev > baseRev || (incRev === baseRev && incTime > baseTime && incTime > 0);
      const isBaseNewer =
        baseRev > incRev || (baseRev === incRev && baseTime > incTime && baseTime > 0);

      if (isIncomingNewer) {
        const mergedLessons = mergeLessonsList(base.lessons || [], inc.lessons || [], {
          authoritativeNewer: true,
        });
        courseMap.set(
          inc.id,
          cleanCourseLessonsAndExams({
            ...base,
            ...inc,
            lessons: mergedLessons,
            exams: Array.isArray(inc.exams) ? inc.exams : [],
            _isCatalogSummary: false,
          })
        );
      } else {
        const mergedLessons = mergeLessonsList(inc.lessons || [], base.lessons || [], {
          authoritativeNewer: isBaseNewer,
        });
        courseMap.set(
          inc.id,
          cleanCourseLessonsAndExams({
            ...inc,
            ...base,
            lessons: mergedLessons,
            exams: Array.isArray(base.exams) ? base.exams : inc.exams || [],
            _isCatalogSummary: false,
          })
        );
      }
    }
  });

  return Array.from(courseMap.values());
}

function getSafeUserTs(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function mergeUsers(existingUsers: User[], incomingUsers: User[]): User[] {
  const userMap = new Map<string, User>();
  const deletedIds = getDeletedUserIds();

  // 1. Seed with existing users
  (existingUsers || []).forEach((u) => {
    if (u && u.id && !isDemoOrDeletedUser(u) && !deletedIds.includes(u.id)) {
      userMap.set(u.id, u);
    }
  });

  // 2. Merge incoming users with timestamp-aware revocation & session handling
  (incomingUsers || []).forEach((inc) => {
    if (!inc || !inc.id || isDemoOrDeletedUser(inc) || deletedIds.includes(inc.id)) return;
    const base = userMap.get(inc.id);
    if (!base) {
      userMap.set(inc.id, inc);
      return;
    }

    const baseTs = getSafeUserTs(base.updatedAt);
    const incTs = getSafeUserTs(inc.updatedAt);
    const incIsNewer = incTs > baseTs;
    const baseIsNewer = baseTs > incTs;

    const mergedEnrolled = incIsNewer
      ? Array.from(new Set((inc.enrolledCourseIds || []).filter(Boolean)))
      : baseIsNewer
      ? Array.from(new Set((base.enrolledCourseIds || []).filter(Boolean)))
      : Array.from(new Set([...(base.enrolledCourseIds || []), ...(inc.enrolledCourseIds || [])].filter(Boolean)));

    const rawMergedExamResults = incIsNewer
      ? { ...(base.examResults || {}), ...(inc.examResults || {}) }
      : { ...(inc.examResults || {}), ...(base.examResults || {}) };
    const mergedExamResults: NonNullable<User['examResults']> = { ...rawMergedExamResults };
    for (const eid of Object.keys(mergedExamResults)) {
      const bCount = Math.max(0, Number(base.examResults?.[eid]?.attemptsCount) || 0);
      const iCount = Math.max(0, Number(inc.examResults?.[eid]?.attemptsCount) || 0);
      const bestCount = Math.max(bCount, iCount);
      if (bestCount > 0 && mergedExamResults[eid]) {
        mergedExamResults[eid] = { ...mergedExamResults[eid], attemptsCount: bestCount };
      }
    }

    const mergedCompletedVideos = {
      ...(inc.completedVideos || {}),
      ...(base.completedVideos || {}),
    };

    const newer = incIsNewer ? inc : base;
    const older = incIsNewer ? base : inc;

    const resolvedMergedName =
      resolvePreferredPersonName(newer, older) ||
      (!isPlaceholderPersonName(newer.name) ? newer.name : !isPlaceholderPersonName(older.name) ? older.name : newer.name || older.name);

    userMap.set(inc.id, {
      ...older,
      ...newer,
      name: resolvedMergedName,
      enrolledCourseIds: mergedEnrolled,
      examResults: mergedExamResults,
      completedVideos: mergedCompletedVideos,
      walletBalance:
        typeof newer.walletBalance === 'number'
          ? newer.walletBalance
          : typeof older.walletBalance === 'number'
          ? older.walletBalance
          : 0,
      walletTransactions:
        newer.walletTransactions && newer.walletTransactions.length > 0
          ? newer.walletTransactions
          : older.walletTransactions || [],
      status: newer.status === 'active' || older.status === 'active' ? 'active' : newer.status || older.status,
      isOnline: incIsNewer ? inc.isOnline : baseIsNewer ? base.isOnline : (inc.isOnline ?? base.isOnline),
      activeSessionId: incIsNewer
        ? inc.activeSessionId
        : baseIsNewer
        ? base.activeSessionId
        : base.activeSessionId ?? inc.activeSessionId,
      current_session_token: incIsNewer
        ? inc.current_session_token
        : baseIsNewer
        ? base.current_session_token
        : base.current_session_token ?? inc.current_session_token,
      currentDeviceId: incIsNewer
        ? inc.currentDeviceId
        : baseIsNewer
        ? base.currentDeviceId
        : base.currentDeviceId || inc.currentDeviceId,
      currentDeviceName: incIsNewer
        ? inc.currentDeviceName
        : baseIsNewer
        ? base.currentDeviceName
        : base.currentDeviceName || inc.currentDeviceName,
      device_fingerprint: incIsNewer
        ? inc.device_fingerprint
        : baseIsNewer
        ? base.device_fingerprint
        : base.device_fingerprint || inc.device_fingerprint,
      deviceChangesHistory: incIsNewer
        ? inc.deviceChangesHistory || []
        : baseIsNewer
        ? base.deviceChangesHistory || []
        : Array.isArray(base.deviceChangesHistory) && base.deviceChangesHistory.length >= (Array.isArray(inc.deviceChangesHistory) ? inc.deviceChangesHistory.length : 0)
        ? base.deviceChangesHistory
        : inc.deviceChangesHistory || [],
      lastLoginAt:
        getSafeUserTs(inc.lastLoginAt) >= getSafeUserTs(base.lastLoginAt)
          ? inc.lastLoginAt || base.lastLoginAt
          : base.lastLoginAt,
      lastActiveAt:
        getSafeUserTs(inc.lastActiveAt) >= getSafeUserTs(base.lastActiveAt)
          ? inc.lastActiveAt || base.lastActiveAt
          : base.lastActiveAt,
      lastSeenAt:
        getSafeUserTs(inc.lastSeenAt) >= getSafeUserTs(base.lastSeenAt)
          ? inc.lastSeenAt || base.lastSeenAt
          : base.lastSeenAt,
      lastLogoutAt:
        getSafeUserTs(inc.lastLogoutAt) >= getSafeUserTs(base.lastLogoutAt)
          ? inc.lastLogoutAt || base.lastLogoutAt
          : base.lastLogoutAt,
      updatedAt: newer.updatedAt || older.updatedAt,
    });
  });

  return Array.from(userMap.values());
}

export function getSavedExams(): CourseExam[] {
  try {
    const deletedExams = getDeletedExamIds();
    const cached = getSecureCache<CourseExam[]>(STORAGE_KEYS.EXAMS_STORE);
    if (Array.isArray(cached.data)) {
      return cached.data.filter((e) => e && e.id && !deletedExams.includes(e.id));
    }
  } catch (e) {}
  return [];
}

function normalizeCourseVideoUrls(course: Course): Course {
  if (!course || !Array.isArray(course.lessons)) return course;
  let changed = false;
  const lessons = course.lessons.map((lesson) => {
    if (!lesson || !Array.isArray(lesson.videos)) return lesson;
    let lessonChanged = false;
    const videos = lesson.videos.map((v: any) => {
      if (!v || typeof v !== 'object') return v;
      if (typeof v.url === 'string' && (!v.originalUrl || typeof v.originalUrl === 'string')) {
        return v;
      }
      lessonChanged = true;
      changed = true;
      const cleanUrl =
        typeof v.url === 'string'
          ? v.url
          : v.url && typeof v.url === 'object'
          ? String(v.url.url || v.url.playableUrl || v.url.streamUrl || '')
          : '';
      const cleanOrig =
        typeof v.originalUrl === 'string'
          ? v.originalUrl
          : v.originalUrl && typeof v.originalUrl === 'object'
          ? String(v.originalUrl.url || v.originalUrl.playableUrl || '')
          : undefined;
      return {
        ...v,
        url: cleanUrl,
        ...(cleanOrig !== undefined ? { originalUrl: cleanOrig } : {}),
      };
    });
    return lessonChanged ? { ...lesson, videos } : lesson;
  });
  return changed ? { ...course, lessons } : course;
}

export function getSavedCourses(): Course[] {
  try {
    const deletedIds = getDeletedCourseIds();
    const cached = getSecureCache<Course[]>(STORAGE_KEYS.COURSES);
    let courses: Course[] = [];
    if (Array.isArray(cached.data)) {
      courses = cached.data
        .filter((c) => c && c.id && !deletedIds.includes(c.id))
        .map(normalizeCourseVideoUrls);
    }

    if (courses.length === 0 && Array.isArray(DEFAULT_COURSES) && DEFAULT_COURSES.length > 0) {
      courses = DEFAULT_COURSES
        .filter((c) => c && c.id && !deletedIds.includes(c.id))
        .map(normalizeCourseVideoUrls);
    }

    return courses;
  } catch (e) {
    return Array.isArray(DEFAULT_COURSES) ? DEFAULT_COURSES : [];
  }
}

export function saveExamToStore(exam: CourseExam, targetCourseId?: string): { success: boolean; allExams: CourseExam[] } {
  try {
    const effectiveCourseId = targetCourseId || exam.courseId;
    const updatedExam: CourseExam = {
      ...exam,
      courseId: effectiveCourseId,
      createdAt: exam.createdAt || new Date().toISOString().split('T')[0],
    };

    // 1. Save to dedicated EXAMS_STORE in AES-encrypted LocalStorage
    const currentExams = getSavedExams();
    const existingIndex = currentExams.findIndex((e) => e.id === updatedExam.id);
    let allExams: CourseExam[];
    if (existingIndex >= 0) {
      allExams = [...currentExams];
      allExams[existingIndex] = updatedExam;
    } else {
      allExams = [updatedExam, ...currentExams];
    }
    const activeRole = getCurrentUser()?.role;
    const isPriv = activeRole === 'admin' || activeRole === 'teacher';
    setSecureCache(
      STORAGE_KEYS.EXAMS_STORE,
      allExams.map((ex) => sanitizeExamForStudentCache(ex, isPriv))
    );

    // 2. Attach exam to course in COURSES list
    const currentCourses = getSavedCourses();
    let courseFound = false;
    const updatedCourses = currentCourses.map((c) => {
      if (c.id === effectiveCourseId) {
        courseFound = true;
        const exams = c.exams || [];
        const eIdx = exams.findIndex((e) => e.id === updatedExam.id);
        const newExams = eIdx >= 0
          ? exams.map((e, i) => (i === eIdx ? updatedExam : e))
          : [...exams, updatedExam];

        let newLessons = c.lessons;
        if (Array.isArray(newLessons) && updatedExam.lessonTitle) {
          newLessons = newLessons.map((l) => {
            if (l.title === updatedExam.lessonTitle || l.id === updatedExam.lessonTitle) {
              const lExams = l.exams || [];
              const leIdx = lExams.findIndex((e) => e.id === updatedExam.id);
              return {
                ...l,
                exams: leIdx >= 0 ? lExams.map((e, i) => (i === leIdx ? updatedExam : e)) : [...lExams, updatedExam],
              };
            }
            return l;
          });
        }

        return {
          ...c,
          exams: newExams,
          lessons: newLessons,
          updatedAt: new Date().toISOString(),
        };
      }
      return c;
    });

    if (!courseFound && updatedCourses.length > 0 && effectiveCourseId) {
      const firstCourse = updatedCourses[0];
      firstCourse.exams = [...(firstCourse.exams || []), updatedExam];
      firstCourse.updatedAt = new Date().toISOString();
    }

    saveCourses(updatedCourses);

    // 3. Save to Cloud standalone document for exams
    saveToCloud("exams", allExams).catch((err) => {
      console.warn("Cloud save standalone exam notice:", err);
    });

    // 4. Sync to Server backend
    syncExamToServer(updatedExam).catch((err) => {
      console.warn("Server sync standalone exam notice:", err);
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('al_motafalsifa_exam_saved', { detail: updatedExam }));
    }

    return { success: true, allExams };
  } catch (e) {
    console.error("Error saving exam to store:", e);
    return { success: false, allExams: [] };
  }
}

export async function deleteExamFromStore(
  examId: string,
  courseId?: string,
  options?: { skipCourseSave?: boolean }
): Promise<{ success: boolean; allExams: CourseExam[] }> {
  try {
    if (!examId) return { success: false, allExams: [] };
    addDeletedExamId(examId);

    // 1. Remove from EXAMS_STORE
    const currentExams = getSavedExams().filter((e) => e && e.id !== examId);
    setSecureCache(STORAGE_KEYS.EXAMS_STORE, currentExams);

    // 2. Remove from courses in local storage (skip when caller commits full course immediately)
    if (!options?.skipCourseSave) {
      const currentCourses = getSavedCourses();
      const updatedCourses = currentCourses.map((c) => {
        const cExams = (c.exams || []).filter((e) => e && e.id !== examId);
        const cLessons = (c.lessons || []).map((l) => ({
          ...l,
          exams: (l.exams || []).filter((e) => e && e.id !== examId),
          videos: (l.videos || []).map((v) =>
            v && (v.quiz?.id === examId || v.quizId === examId)
              ? { ...v, quiz: undefined, quizId: undefined }
              : v
          ),
        }));
        return {
          ...c,
          exams: cExams,
          lessons: cLessons,
          updatedAt: new Date().toISOString(),
        };
      });
      saveCourses(updatedCourses);
    }

    // 3. Delete from Server
    const headers = await getClientAuthHeaders();
    fetch(`/api/exams/${encodeURIComponent(examId)}`, {
      method: 'DELETE',
      headers,
    }).catch(() => {});

    // 4. Save updated exams to Cloud
    saveToCloud("exams", currentExams).catch(() => {});

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('al_motafalsifa_exam_deleted', { detail: { examId, courseId } }));
    }

    return { success: true, allExams: currentExams };
  } catch (e) {
    console.error("Error deleting exam from store:", e);
    return { success: false, allExams: [] };
  }
}

export function saveCourses(
  courses: Course[],
  options?: { immediate?: boolean; skipServerSync?: boolean; skipCloudSave?: boolean }
) {
  const deletedIds = getDeletedCourseIds();
  const deletedLessonIds = getDeletedLessonIds();
  const deletedVideoIds = getDeletedVideoIds();
  const deletedExamIds = getDeletedExamIds();
  const now = new Date().toISOString();
  const cleaned = (courses || [])
    .filter((c) => c && c.id && !deletedIds.includes(c.id))
    .map((c) => {
      if (c._isCatalogSummary) return c;
      const lessons = (Array.isArray(c.lessons) ? c.lessons : [])
        .filter((l) => l && (!l.id || !deletedLessonIds.includes(l.id)))
        .map((l) => ({
          ...l,
          videos: (l.videos || []).filter((v) => v && (!v.id || !deletedVideoIds.includes(v.id))),
          exams: (l.exams || []).filter((e) => e && (!e.id || !deletedExamIds.includes(e.id))),
        }));
      const exams = (Array.isArray(c.exams) ? c.exams : []).filter((e) => e && (!e.id || !deletedExamIds.includes(e.id)));
      const videosCount = lessons.reduce((sum, l) => sum + (l?.videos?.length || 0), 0);
      const pdfsCount = lessons.reduce((sum, l) => sum + (l?.pdfs?.length || 0), 0);
      const examsCount = exams.length + lessons.reduce((sum, l) => sum + (l?.exams?.length || 0), 0);
      return {
        ...c,
        lessons,
        exams,
        lessonsCount: lessons.length,
        videosCount,
        pdfsCount,
        examsCount,
        revision: Number((c as any).revision || 1) + 1,
        updatedAt: now, // Always set to current timestamp so modifications supersede previous versions
      };
    });

  // Store only the active exams that currently belong to the courses
  try {
    const examMap = new Map<string, CourseExam>();

    cleaned.forEach((course) => {
      (course.exams || []).forEach((exam) => {
        if (exam?.id) {
          examMap.set(exam.id, { ...exam, courseId: course.id });
        }
      });
      (course.lessons || []).forEach((lesson) => {
        (lesson.exams || []).forEach((exam) => {
          if (exam?.id) {
            examMap.set(exam.id, { ...exam, courseId: course.id, lessonTitle: lesson.title });
          }
        });
      });
    });

    const allExams = Array.from(examMap.values());
    const activeRole = getCurrentUser()?.role;
    const isPriv = activeRole === 'admin' || activeRole === 'teacher';
    setSecureCache(
      STORAGE_KEYS.EXAMS_STORE,
      allExams.map((ex) => sanitizeExamForStudentCache(ex, isPriv))
    );
  } catch (e) {
    console.warn("Could not backup exams to EXAMS_STORE:", e);
  }

  const activeUser = getCurrentUser();
  setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(cleaned, activeUser?.role));

  if (!options?.skipCloudSave) {
    saveToCloud("courses", cleaned, { immediate: options?.immediate }).catch((err) => {
      console.warn("Client Cloud courses save notice:", err);
    });
  }

  if (!options?.skipServerSync) {
    syncCoursesToServer(cleaned, { immediate: options?.immediate }).catch((err) => {
      console.warn("Server API courses sync notice:", err);
    });
  }
}

export async function deleteCourseFromServer(courseId: string): Promise<boolean> {
  addDeletedCourseId(courseId);
  try {
    const current = getSavedCourses();
    const targetCourse = current.find((c) => c.id === courseId);
    if (targetCourse) {
      for (const lesson of targetCourse.lessons || []) {
        for (const vid of lesson.videos || []) {
          const isMux =
            vid.sourceType === 'mux' ||
            Boolean(vid.muxAssetId) ||
            Boolean(vid.muxPlaybackId) ||
            (vid.url || '').includes('stream.mux.com') ||
            !vid.sourceType;
          if (isMux) {
            deleteMuxVideoFromServer({
              assetId: vid.muxAssetId,
              playbackId: vid.muxPlaybackId,
              videoId: vid.id,
              url: vid.url,
              courseId,
            }).catch(() => {});
          }
        }
      }
    }
    const filtered = current.filter((c) => c.id !== courseId);
    const activeUser = getCurrentUser();
    setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(filtered, activeUser?.role));

    const authHeaders = await getClientAuthHeaders();

    // 1. Call server API with token
    fetch(`/api/courses/${encodeURIComponent(courseId)}`, {
      method: 'DELETE',
      headers: authHeaders,
    }).catch(() => {});

    // 2. Also register with /api/deleted-ids store to prevent resurrection
    fetch('/api/deleted-ids', {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'courses', id: courseId }),
    }).catch(() => {});

    // 3. Save filtered array & delete from Supabase
    if (isSupabaseConfigured()) {
      deleteCourseFromSupabase(courseId).catch(() => {});
    }
    saveToCloud("courses", filtered).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

let lastDeleteUserError: string | null = null;

export function getLastDeleteUserError(): string | null {
  return lastDeleteUserError;
}

export async function deleteUserFromServer(
  userId: string,
  meta?: { email?: string; phone?: string; authUid?: string; role?: string }
): Promise<boolean> {
  lastDeleteUserError = null;
  try {
    const current = getSavedUsers();
    const targetUser = current.find((u) => u.id === userId);
    const email = meta?.email || targetUser?.email || '';
    const phone = meta?.phone || targetUser?.phone || '';
    const authUid = meta?.authUid || targetUser?.auth_uid || targetUser?.uid || '';
    const role = meta?.role || targetUser?.role || '';

    const authHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
    const params = new URLSearchParams();
    if (email) params.set('email', email);
    if (phone) params.set('phone', phone);
    if (authUid) params.set('authUid', authUid);
    const qs = params.toString() ? `?${params.toString()}` : '';

    const signal =
      typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
        ? (AbortSignal as any).timeout(15000)
        : undefined;

    const res = await fetch(`/api/users/${encodeURIComponent(userId)}${qs}`, {
      method: 'DELETE',
      headers: authHeaders,
      body: JSON.stringify({ email, phone, authUid, role }),
      ...(signal ? { signal } : {}),
    });

    const ct = res.headers.get('content-type') || '';
    const payload = ct.includes('application/json') ? await res.json().catch(() => null) : null;
    if (!res.ok) {
      lastDeleteUserError = payload?.error || `تعذر حذف الحساب من الخادم (${res.status})`;
      return false;
    }

    // Server confirmed permanent deletion from Auth + DB: now purge local cache and record deleted IDs
    addDeletedUserId(userId);
    if (authUid) addDeletedUserId(authUid);
    if (email) addDeletedUserId(email.toLowerCase());
    const filtered = current.filter((u) => u.id !== userId && (!authUid || u.auth_uid !== authUid));
    const activeUser = getCurrentUser();
    setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(filtered, activeUser));

    return true;
  } catch (err: any) {
    lastDeleteUserError =
      err?.name === 'TimeoutError'
        ? 'انتهت مهلة الاتصال بالخادم أثناء حذف الحساب.'
        : err?.message || 'تعذر الاتصال بالخادم لحذف الحساب.';
    return false;
  }
}

let lastSingleUserSaveError: string | null = null;

export function getLastSingleUserSaveError(): string | null {
  return lastSingleUserSaveError;
}

export function updateLocalUsersCacheOnly(users: User[]) {
  const cleaned = (users || []).filter((u) => !isDemoOrDeletedUser(u));
  const activeUser = getCurrentUser();
  setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(cleaned, activeUser));
}

export async function saveSingleUserToServer(user: User): Promise<boolean> {
  lastSingleUserSaveError = null;
  try {
    const cleanName = resolvePreferredPersonName(user);
    const stampedUser: User = {
      ...user,
      ...(cleanName ? { name: cleanName } : isPlaceholderPersonName(user.name) ? { name: '' } : {}),
      updatedAt: user.updatedAt || new Date().toISOString(),
      _enrolledSynced: true,
    };
    delete (stampedUser as any)._freshServerSession;

    if (stampedUser.id && Array.isArray(stampedUser.enrolledCourseIds)) {
      saveStudentEnrolledCourses(stampedUser.id, stampedUser.enrolledCourseIds);
    }

    const current = getSavedUsers();
    const idx = current.findIndex((u) => u.id === stampedUser.id || (stampedUser.phone && u.phone === stampedUser.phone));
    const updated: User[] =
      idx >= 0
        ? current.map((u, i) => (i === idx ? { ...u, ...stampedUser, name: resolvePreferredPersonName(stampedUser, u) || stampedUser.name || u.name } : u))
        : [...current, stampedUser];

    const activeUser = getCurrentUser();
    setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(updated, activeUser || stampedUser));

    const apiHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
    const signal = typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
      ? (AbortSignal as any).timeout(12000)
      : undefined;

    // Always write via the server API first (uses SUPABASE_SERVICE_ROLE_KEY & syncs course_subscriptions).
    // Only fall back to direct browser Supabase upsert when the server route is unreachable/404,
    // preventing parallel RLS-restricted browser writes from racing against the authoritative server write.
    let serverOutcome: { ok: boolean; user: any; unreachable: boolean } = { ok: false, user: null, unreachable: false };
    try {
      const res = await fetch('/api/users/save-single', {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({ user: stampedUser }),
        ...(signal ? { signal } : {}),
      });
      const ct = res.headers.get('content-type') || '';
      const payload = ct.includes('application/json') ? await res.json().catch(() => null) : null;
      if (!res.ok) {
        lastSingleUserSaveError = payload?.error || `تعذر الحفظ على الخادم (${res.status})`;
        serverOutcome = { ok: false, user: null, unreachable: res.status === 404 || res.status === 502 || res.status === 504 };
      } else {
        serverOutcome = { ok: true, user: payload?.user || null, unreachable: false };
      }
    } catch (err: any) {
      lastSingleUserSaveError = err?.name === 'TimeoutError' ? 'انتهت مهلة الاتصال بالخادم.' : (err?.message || 'تعذر الاتصال بالخادم.');
      serverOutcome = { ok: false, user: null, unreachable: true };
    }

    let sbOutcome = false;
    if (!serverOutcome.ok && serverOutcome.unreachable && isSupabaseConfigured()) {
      sbOutcome = await saveSingleUserToSupabase(stampedUser).catch(() => false);
    }

    if (serverOutcome.ok && serverOutcome.user) {
      const mergedUpdated = updated.map((u) =>
        u.id === serverOutcome.user.id || (u.phone && u.phone === serverOutcome.user.phone)
          ? {
              ...u,
              ...serverOutcome.user,
              name: resolvePreferredPersonName(serverOutcome.user, u) || serverOutcome.user.name || u.name,
            }
          : u
      );
      setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(mergedUpdated, activeUser || serverOutcome.user));
    }

    if (!serverOutcome.ok && !sbOutcome) {
      lastSingleUserSaveError = lastSingleUserSaveError || getLastSupabaseError() || 'تعذر حفظ التعديلات في قاعدة البيانات السحابية.';
      return false;
    }

    lastSingleUserSaveError = null;
    return true;
  } catch (err: any) {
    lastSingleUserSaveError = err?.message || 'حدث خطأ غير متوقع أثناء الحفظ.';
    return false;
  }
}

export function getSavedCompetitions(): Competition[] {
  try {
    const cached = getSecureCache<Competition[]>(STORAGE_KEYS.COMPETITIONS);
    if (Array.isArray(cached.data)) return cached.data;
  } catch (e) {}
  return INITIAL_COMPETITIONS;
}

export function saveCompetitions(competitions: Competition[]) {
  setSecureCache(STORAGE_KEYS.COMPETITIONS, competitions);
  saveToCloud("competitions", competitions);
}

export function getSavedAccessCodes(): CourseAccessCode[] {
  try {
    const activeUser = getCurrentUser();
    if (activeUser && activeUser.role !== 'admin' && activeUser.role !== 'teacher') {
      return [];
    }
    const cached = getSecureCache<CourseAccessCode[]>(STORAGE_KEYS.ACCESS_CODES);
    if (Array.isArray(cached.data)) return cached.data;
  } catch (e) {}
  return INITIAL_ACCESS_CODES;
}

export function saveAccessCodes(codes: CourseAccessCode[]) {
  const activeUser = getCurrentUser();
  if (!activeUser || activeUser.role === 'admin' || activeUser.role === 'teacher') {
    setSecureCache(STORAGE_KEYS.ACCESS_CODES, codes);
  }
  saveToCloud("accessCodes", codes);
  saveToCloud("access_codes", codes);
  (async () => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch('/api/access-codes/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ codes }),
      });
    } catch {}
  })();
}

let lastAccessCodesFetchError: string | null = null;

export function getLastAccessCodesFetchError(): string | null {
  return lastAccessCodesFetchError;
}

/**
 * قراءة أكواد الاشتراك من السيرفر مع إعادة محاولة:
 * أول طلب بعد الدخول ساعات بيخرج من غير توكن (لسه Supabase ما اتهيأش) ويرجع 401،
 * وكان الفشل بيتبلع في صمت فالصفحة بتفضل فاضية. هنا بنعيد المحاولة ونسجّل سبب الفشل.
 */
export async function fetchAccessCodesFromServer(): Promise<CourseAccessCode[]> {
  lastAccessCodesFetchError = null;
  try {
    const activeUser = getCurrentUser();
    const isPriv = activeUser?.role === 'admin' || activeUser?.role === 'teacher';
    if (!isPriv) return getSavedAccessCodes();

    let serverRes: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const headers = await getClientAuthHeaders();
      if (!headers.Authorization) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      const res = await fetch('/api/access-codes', { headers }).catch(() => null);
      if (res && res.ok) {
        serverRes = await res.json().catch(() => null);
        break;
      }
      if (res && res.status === 403) {
        lastAccessCodesFetchError = 'الحساب مش متسجل كمعلمة/إدارة على السيرفر، فمش قادر يقرأ الأكواد.';
        break;
      }
      if (res && res.status === 401) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      if (res) {
        lastAccessCodesFetchError = `تعذر تحميل الأكواد من السيرفر (كود ${res.status}).`;
        break;
      }
    }

    if (!serverRes && !lastAccessCodesFetchError) {
      lastAccessCodesFetchError = 'تعذر تحميل الأكواد من السيرفر — جرّب إعادة تحميل الصفحة.';
    }

    const cloudData = await loadFromCloud('accessCodes', false).catch(() => null);
    const map = new Map<string, CourseAccessCode>();
    const local = getSavedAccessCodes();
    local.forEach((c) => {
      if (c?.code) map.set(c.code.toUpperCase(), c);
    });
    if (Array.isArray(cloudData)) {
      cloudData.forEach((c: CourseAccessCode) => {
        if (c?.code) {
          const existing = map.get(c.code.toUpperCase());
          map.set(c.code.toUpperCase(), existing?.isUsed ? existing : c);
        }
      });
    }
    if (serverRes && Array.isArray(serverRes.codes)) {
      serverRes.codes.forEach((c: CourseAccessCode) => {
        if (c?.code) {
          const existing = map.get(c.code.toUpperCase());
          map.set(c.code.toUpperCase(), existing?.isUsed ? existing : c);
        }
      });
    }
    const merged = Array.from(map.values());
    if (merged.length > 0) {
      setSecureCache(STORAGE_KEYS.ACCESS_CODES, merged);
      if (lastAccessCodesFetchError) lastAccessCodesFetchError = null;
    }
    return merged;
  } catch {
    lastAccessCodesFetchError = 'تعذر تحميل الأكواد من السيرفر.';
    return getSavedAccessCodes();
  }
}

export function getSavedWalletCodes(): WalletRechargeCode[] {
  try {
    const cached = getSecureCache<WalletRechargeCode[]>(STORAGE_KEYS.WALLET_CODES);
    if (Array.isArray(cached.data)) return cached.data;
  } catch (e) {}
  return [];
}

export function saveWalletCodes(codes: WalletRechargeCode[]) {
  setSecureCache(STORAGE_KEYS.WALLET_CODES, codes);
  saveToCloud("wallet_codes", codes);
  (async () => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch('/api/wallet/codes/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ codes }),
      });
    } catch {}
  })();
}

export async function fetchWalletCodesFromServer(): Promise<WalletRechargeCode[]> {
  try {
    const activeUser = getCurrentUser();
    const isPriv = activeUser?.role === 'admin' || activeUser?.role === 'teacher';
    const headers = await getClientAuthHeaders();
    const [serverRes, cloudData] = await Promise.all([
      isPriv ? fetch('/api/wallet/codes', { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
      isPriv ? loadFromCloud('wallet_codes', false).catch(() => null) : Promise.resolve(null),
    ]);
    const map = new Map<string, WalletRechargeCode>();
    const local = getSavedWalletCodes();
    local.forEach((c) => {
      if (c?.code) map.set(c.code.toUpperCase(), c);
    });
    if (Array.isArray(cloudData)) {
      cloudData.forEach((c: WalletRechargeCode) => {
        if (c?.code) {
          const existing = map.get(c.code.toUpperCase());
          map.set(c.code.toUpperCase(), existing?.isUsed ? existing : c);
        }
      });
    }
    if (serverRes && Array.isArray(serverRes.codes)) {
      serverRes.codes.forEach((c: WalletRechargeCode) => {
        if (c?.code) {
          const existing = map.get(c.code.toUpperCase());
          map.set(c.code.toUpperCase(), existing?.isUsed ? existing : c);
        }
      });
    }
    const merged = Array.from(map.values());
    if (merged.length > 0) {
      setSecureCache(STORAGE_KEYS.WALLET_CODES, merged);
    }
    return merged;
  } catch {
    return getSavedWalletCodes();
  }
}

export async function redeemStudentWalletCode(
  rawCode: string,
  student: User
): Promise<{
  success: boolean;
  amount?: number;
  newBalance?: number;
  updatedUser?: User;
  message?: string;
  error?: string;
}> {
  const cleanCode = String(rawCode || '').trim().toUpperCase();
  if (!cleanCode) {
    return { success: false, error: 'يرجى إدخال كود شحن المحفظة.' };
  }
  if (!student || !student.id) {
    return { success: false, error: 'يرجى تسجيل الدخول بحساب الطالب أولاً.' };
  }

  // 1. Try server endpoint first
  try {
    const res = await fetch('/api/wallet/redeem', {
      method: 'POST',
      headers: await getClientAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        code: cleanCode,
        studentId: student.id,
        studentName: student.name,
        studentPhone: student.phone,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      const addedAmount = Number(data.amount) || 0;
      const currentBal = Number(student.walletBalance) || 0;
      const newBalance = typeof data.newBalance === 'number' ? data.newBalance : currentBal + addedAmount;
      const tx: WalletTransaction = data.transaction || {
        id: `wtx_${Date.now()}`,
        type: 'recharge_code',
        amount: addedAmount,
        balanceAfter: newBalance,
        description: `شحن المحفظة بكود شحن (${cleanCode})`,
        codeUsed: cleanCode,
        createdAt: new Date().toLocaleDateString('ar-EG', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      const updatedUser: User = {
        ...student,
        walletBalance: newBalance,
        walletTransactions: [tx, ...(student.walletTransactions || [])].slice(0, 50),
      };

      // Update local wallet codes cache if present
      const localCodes = getSavedWalletCodes();
      if (localCodes.some((c) => c.code.toUpperCase() === cleanCode)) {
        const nextCodes = localCodes.map((c) =>
          c.code.toUpperCase() === cleanCode
            ? {
                ...c,
                isUsed: true,
                usedByStudentId: student.id,
                usedByStudentName: student.name,
                usedByStudentPhone: student.phone,
                usedAt: tx.createdAt,
              }
            : c
        );
        setSecureCache(STORAGE_KEYS.WALLET_CODES, nextCodes);
      }

      saveCurrentUser(updatedUser);
      await saveSingleUserToServer(updatedUser);

      return {
        success: true,
        amount: addedAmount,
        newBalance,
        updatedUser,
        message: data.message || `تم شحن محفظتك بمبلغ ${addedAmount} ج.م بنجاح! 🎉`,
      };
    }

    // If server returned a definitive "already used" error, return it immediately
    if (data.error && data.error.includes('مسبقاً')) {
      return { success: false, error: data.error };
    }
  } catch {}

  // 1b. If Supabase is configured, invoke atomic SECURITY DEFINER RPC (works identically on static sozan.pages.dev!)
  if (isSupabaseConfigured()) {
    try {
      const sbRes = await redeemWalletCodeViaSupabase(cleanCode);
      if (sbRes) {
        if (!sbRes.success) {
          return { success: false, error: sbRes.error || 'تعذر شحن الكود.' };
        }
        const addedAmount = Number(sbRes.amount) || 0;
        const newBalance = typeof sbRes.newBalance === 'number' ? sbRes.newBalance : (Number(student.walletBalance) || 0) + addedAmount;
        const tx: WalletTransaction = {
          id: `wtx_${Date.now()}`,
          type: 'recharge_code',
          amount: addedAmount,
          balanceAfter: newBalance,
          description: `شحن المحفظة بكود شحن (${cleanCode})`,
          codeUsed: cleanCode,
          createdAt: new Date().toLocaleDateString('ar-EG', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }),
        };
        const updatedUser: User = {
          ...student,
          walletBalance: newBalance,
          walletTransactions: [tx, ...(student.walletTransactions || [])].slice(0, 50),
        };
        saveCurrentUser(updatedUser);
        return {
          success: true,
          amount: addedAmount,
          newBalance,
          updatedUser,
          message: `تم شحن محفظتك بمبلغ ${addedAmount} ج.م بنجاح! 🎉`,
        };
      }
    } catch {}
  }

  // 2. Fallback: Check local / Cloud wallet_codes directly
  const allCodes = await fetchWalletCodesFromServer();
  const targetIdx = allCodes.findIndex((c) => String(c.code || '').trim().toUpperCase() === cleanCode);
  if (targetIdx === -1) {
    return { success: false, error: 'كود الشحن غير صحيح. تأكد من كتابة الكود كما استلمته من الإدارة.' };
  }
  const targetCode = allCodes[targetIdx];
  if (targetCode.isUsed) {
    return { success: false, error: 'هذا الكود تم استخدامه مسبقاً ولا يمكن شحنه مرة أخرى.' };
  }

  const addedAmount = Number(targetCode.amount) || 0;
  const nowFormatted = new Date().toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const updatedCodes = allCodes.map((c, idx) =>
    idx === targetIdx
      ? {
          ...c,
          isUsed: true,
          usedByStudentId: student.id,
          usedByStudentName: student.name,
          usedByStudentPhone: student.phone,
          usedAt: nowFormatted,
        }
      : c
  );
  saveWalletCodes(updatedCodes);

  const currentBal = Number(student.walletBalance) || 0;
  const newBalance = currentBal + addedAmount;
  const tx: WalletTransaction = {
    id: `wtx_${Date.now()}`,
    type: 'recharge_code',
    amount: addedAmount,
    balanceAfter: newBalance,
    description: `شحن المحفظة بكود شحن (${cleanCode})`,
    codeUsed: cleanCode,
    createdAt: nowFormatted,
  };

  const updatedUser: User = {
    ...student,
    walletBalance: newBalance,
    walletTransactions: [tx, ...(student.walletTransactions || [])].slice(0, 50),
  };

  saveCurrentUser(updatedUser);
  await saveSingleUserToServer(updatedUser);

  return {
    success: true,
    amount: addedAmount,
    newBalance,
    updatedUser,
    message: `تم شحن محفظتك بمبلغ ${addedAmount} ج.م بنجاح! 🎉`,
  };
}

export function deduplicateSubmissions(submissions: StudentExamSubmission[]): StudentExamSubmission[] {
  if (!Array.isArray(submissions)) return [];
  const byKey = new Map<string, StudentExamSubmission>();

  for (const sub of submissions) {
    if (!sub) continue;
    const idKey =
      sub.submissionId ||
      (sub as any).id ||
      `${sub.examId || 'ex'}-${sub.studentId || 'st'}-att${sub.attemptNumber || ''}-${sub.submittedAtIso || sub.submittedAt || ''}`;
    const existing = byKey.get(idKey);
    if (!existing) {
      byKey.set(idKey, sub);
      continue;
    }

    const existingGraded = existing.status === 'graded' ? 1 : 0;
    const incomingGraded = sub.status === 'graded' ? 1 : 0;
    const existingReviewTs = getSafeUserTs(existing.reviewedAt || existing.submittedAtIso || existing.createdAt || existing.submittedAt);
    const incomingReviewTs = getSafeUserTs(sub.reviewedAt || sub.submittedAtIso || sub.createdAt || sub.submittedAt);

    if (incomingGraded > existingGraded || (incomingGraded === existingGraded && incomingReviewTs >= existingReviewTs)) {
      byKey.set(idKey, { ...existing, ...sub });
    }
  }
  return Array.from(byKey.values());
}

export function getSubmissionSortTimestamp(sub: StudentExamSubmission | null | undefined): number {
  if (!sub) return 0;
  const raw = sub.submittedAtIso || sub.createdAt || sub.submittedAt || '';
  const ts = Date.parse(String(raw));
  return Number.isFinite(ts) ? ts : 0;
}

export function sortSubmissionsNewestFirst(submissions: StudentExamSubmission[]): StudentExamSubmission[] {
  return [...submissions].sort((a, b) => {
    const diff = getSubmissionSortTimestamp(b) - getSubmissionSortTimestamp(a);
    if (diff !== 0) return diff;
    return (Number(b?.attemptNumber) || 0) - (Number(a?.attemptNumber) || 0);
  });
}

export function getSavedSubmissions(): StudentExamSubmission[] {
  try {
    const cached = getSecureCache<StudentExamSubmission[]>(STORAGE_KEYS.SUBMISSIONS);
    if (Array.isArray(cached.data)) return deduplicateSubmissions(cached.data);
  } catch (e) {}
  return deduplicateSubmissions(INITIAL_SUBMISSIONS);
}

export function saveSubmissions(submissions: StudentExamSubmission[], options?: { localOnly?: boolean }) {
  const deduped = deduplicateSubmissions(submissions);
  setSecureCache(STORAGE_KEYS.SUBMISSIONS, deduped);
  if (!options?.localOnly) {
    getClientAuthHeaders({ 'Content-Type': 'application/json' })
      .then((headers) =>
        fetch('/api/submissions/save', {
          method: 'POST',
          headers,
          body: JSON.stringify({ submissions: deduped.slice(0, 100) }),
        })
      )
      .catch(() => {});
    saveToCloud("submissions", deduped);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('al_motafalsifa_submissions_updated', { detail: deduped }));
  }
}

export async function fetchAndMergeSubmissions(studentIds?: string[]): Promise<StudentExamSubmission[]> {
  const local = getSavedSubmissions();
  try {
    const headers = await getClientAuthHeaders();
    const [apiRes, sbSubs, storeSubs] = await Promise.all([
      fetch('/api/submissions', { headers })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      isSupabaseConfigured() ? loadSubmissionsFromSupabase(studentIds).catch(() => null) : Promise.resolve(null),
      isSupabaseConfigured() ? loadStoreKeyFromSupabase<StudentExamSubmission[]>('submissions').catch(() => null) : Promise.resolve(null),
    ]);

    const apiList = Array.isArray(apiRes?.submissions) ? apiRes.submissions : [];
    const sbList = Array.isArray(sbSubs) ? sbSubs : [];
    const storeList = Array.isArray(storeSubs) ? storeSubs : [];

    const merged = sortSubmissionsNewestFirst(deduplicateSubmissions([...local, ...storeList, ...sbList, ...apiList]));
    setSecureCache(STORAGE_KEYS.SUBMISSIONS, merged);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('al_motafalsifa_submissions_updated', { detail: merged }));
    }
    return merged;
  } catch {
    return sortSubmissionsNewestFirst(local);
  }
}

export function getSavedNotifications(): PlatformNotification[] {
  try {
    const deletedIds = getDeletedNotificationIds();
    const cached = getSecureCache<PlatformNotification[]>(STORAGE_KEYS.NOTIFICATIONS);
    if (Array.isArray(cached.data)) {
      return cached.data.filter((n) => n && n.id && !deletedIds.includes(n.id));
    }
  } catch (e) {}
  const deletedIds = getDeletedNotificationIds();
  return INITIAL_NOTIFICATIONS.filter((n) => !deletedIds.includes(n.id));
}

export function saveNotifications(notifications: PlatformNotification[]) {
  const deletedIds = getDeletedNotificationIds();
  const cleaned = (notifications || []).filter((n) => n && n.id && !deletedIds.includes(n.id));
  setSecureCache(STORAGE_KEYS.NOTIFICATIONS, cleaned);
  saveToCloud("notifications", cleaned);
  getClientAuthHeaders({ 'Content-Type': 'application/json' })
    .then((headers) =>
      fetch('/api/notifications', {
        method: 'POST',
        headers,
        body: JSON.stringify({ notifications: cleaned }),
      })
    )
    .catch(() => {});
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('al_motafalsifa_notifications_updated', { detail: cleaned }));
  }
}

export function getSavedUsers(): User[] {
  try {
    const cached = getSecureCache<User[]>(STORAGE_KEYS.USERS);
    if (Array.isArray(cached.data) && cached.data.length > 0) {
      const filtered = cached.data.filter((u: any) => !isDemoOrDeletedUser(u));
      if (filtered.length > 0) return filtered;
    }
  } catch (e) {}
  return INITIAL_STUDENTS;
}

export function saveUsers(users: User[]) {
  const cleaned = users.filter((u) => !isDemoOrDeletedUser(u));
  const activeUser = getCurrentUser();
  const isStaff = activeUser && (activeUser.role === 'admin' || activeUser.role === 'teacher' || activeUser.email?.toLowerCase() === 'almtflsft@gmail.com');

  setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(cleaned, activeUser));

  if (!isStaff) {
    // Students only update local cache and call saveSingleUserToServer instead of full staff array
    return;
  }

  // 1. Save to Cloud (Supabase)
  saveToCloud("users", cleaned).catch((err) => {
    console.warn("Client Cloud users save notice:", err);
  });

  // 2. Sync to server backend /api/users/save for staff
  (async () => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch('/api/users/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ users: cleaned }),
      });
    } catch (e) {
      console.warn("Server API users save notice:", e);
    }
  })();
}

export function getCurrentUser(): User | null {
  try {
    const rawLocal = localStorage.getItem('al_motafalsifa_current_user');
    if (rawLocal) {
      try {
        const parsed = JSON.parse(rawLocal);
        if (parsed && parsed.id && !isDemoOrDeletedUser(parsed)) {
          return parsed;
        }
      } catch {}
    }
    const cached = getSecureCache<User>(STORAGE_KEYS.CURRENT_USER);
    if (cached.data && cached.data.id && !isDemoOrDeletedUser(cached.data)) {
      return cached.data;
    }
  } catch (e) {}
  return null;
}

export function saveCurrentUser(user: User | null) {
  try {
    if (!user || !user.id || isDemoOrDeletedUser(user)) {
      removeSecureCache(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem('al_motafalsifa_current_user');
    } else {
      const safeUser = { ...user };
      delete (safeUser as any).password;
      setSecureCache(STORAGE_KEYS.CURRENT_USER, safeUser);
      localStorage.setItem('al_motafalsifa_current_user', JSON.stringify(safeUser));
    }
  } catch (e) {}
}


// === STUDENT ENROLLED COURSES PERSISTENCE (AES-256 Encrypted) ===

export function getStudentEnrolledCourses(studentId?: string): string[] {
  if (!studentId) return [];
  try {
    const cached = getSecureCache<string[]>(`al_motafalsifa_enrolled_courses_${studentId}`);
    if (Array.isArray(cached.data)) {
      return cached.data.filter(Boolean);
    }
  } catch (e) {}
  return [];
}

export function saveStudentEnrolledCourses(studentId: string, courseIds: string[]) {
  if (!studentId) return;
  try {
    const uniqueList = Array.from(new Set(courseIds.filter(Boolean)));
    setSecureCache(`al_motafalsifa_enrolled_courses_${studentId}`, uniqueList);
  } catch (e) {}
}

export function saveStudentEnrolledCourse(studentId: string, courseId: string) {
  if (!studentId || !courseId) return;
  const current = getStudentEnrolledCourses(studentId);
  if (!current.includes(courseId)) {
    saveStudentEnrolledCourses(studentId, [...current, courseId]);
  }
}

export function removeStudentEnrolledCourse(studentId: string, courseId: string) {
  if (!studentId || !courseId) return;
  const current = getStudentEnrolledCourses(studentId);
  const updated = current.filter((id) => id !== courseId);
  saveStudentEnrolledCourses(studentId, updated);
}

// === PUSH ALL & PULL ALL UTILITIES ===

export async function forcePushAllToCloud() {
  const currentCourses = getSavedCourses();
  const currentUsers = getSavedUsers();
  const currentCompetitions = getSavedCompetitions();
  const currentSettings = getSavedPlatformSettings();
  const currentCodes = getSavedAccessCodes();
  const currentSubmissions = getSavedSubmissions();
  const currentNotifications = getSavedNotifications();

  console.log("🚀 جاري رفع كافة البيانات المحدثة إلى قاعدة البيانات...");
  notifyCloudStatus('connecting');

  const results = await Promise.all([
    saveToCloud("courses", currentCourses),
    saveToCloud("users", currentUsers),
    saveToCloud("competitions", currentCompetitions),
    saveToCloud("settings", currentSettings),
    saveToCloud("accessCodes", currentCodes),
    saveToCloud("submissions", currentSubmissions),
    saveToCloud("notifications", currentNotifications),
  ]);

  const allSuccess = results.every(Boolean);
  if (allSuccess) {
    notifyCloudStatus('connected', null);
    console.log("✅ تم رفع وحفظ كل البيانات بنجاح في قاعدة البيانات!");
  }
  return allSuccess;
}

// === ASYNC LOAD FROM SUPABASE CLOUD WITH DEMO DATA FILTERING ===

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = DEFAULT_READ_TIMEOUT_MS) {
  const { signal, clear } = createAbortTimeout(timeoutMs);
  try {
    const res = await fetch(url, { headers, ...(signal ? { signal } : {}) });
    return res.ok ? await res.json().catch(() => null) : null;
  } catch {
    return null;
  } finally {
    clear();
  }
}

/**
 * Fast initial-paint catalog fetch (Stale-While-Revalidate companion).
 * Loads only lightweight course metadata, platform settings, deleted IDs, and public teachers
 * in parallel with a strict 4-second timeout—skipping lessons, exam questions, and submissions.
 */
export async function loadEssentialCatalogFromCloud(): Promise<{
  courses: Course[] | null;
  settings: PlatformSettings | null;
  teachers: User[] | null;
}> {
  if (!isSupabaseConfigured()) {
    const headers = await getClientAuthHeaders();
    const sData = await fetchJsonWithTimeout('/api/platform-data', headers, DEFAULT_READ_TIMEOUT_MS);
    if (!sData) return { courses: null, settings: null, teachers: null };
    syncDeletedIds(
      sData.deletedCourseIds,
      sData.deletedUserIds,
      sData.deletedExamIds,
      sData.deletedNotificationIds,
      sData.deletedCouponIds
    );
    const deletedCourseIds = getDeletedCourseIds();
    const nextCourses = Array.isArray(sData.courses)
      ? mergeCourses(
          getSavedCourses().filter((c) => !deletedCourseIds.includes(c.id)),
          sData.courses.filter((c: any) => c?.id && !deletedCourseIds.includes(c.id))
        )
      : null;
    if (nextCourses && nextCourses.length > 0) {
      setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(nextCourses, getCurrentUser()?.role));
    }
    const nextSettings = sData.settings?.platformName ? (sData.settings as PlatformSettings) : null;
    if (nextSettings) setSecureCache(STORAGE_KEYS.PLATFORM_SETTINGS, nextSettings);
    const nextTeachers = Array.isArray(sData.users) ? (sData.users as User[]) : null;
    return { courses: nextCourses, settings: nextSettings, teachers: nextTeachers };
  }

  try {
    const [catalogCourses, settingsDoc, teachers, deletedDoc] = await Promise.all([
      loadCoursesCatalogFromSupabase(),
      loadStoreKeyFromSupabase<PlatformSettings>('settings'),
      loadPublicTeachersFromSupabase(),
      loadStoreKeyFromSupabase<any>('deleted_ids'),
    ]);

    if (deletedDoc && typeof deletedDoc === 'object') {
      syncDeletedIds(
        deletedDoc.courses,
        deletedDoc.users,
        deletedDoc.exams,
        deletedDoc.notifications,
        deletedDoc.coupons,
        deletedDoc.videos
      );
    }

    const deletedCourseIds = getDeletedCourseIds();
    let mergedCourses: Course[] | null = null;
    if (Array.isArray(catalogCourses)) {
      const cleanIncoming = catalogCourses.filter((c) => c?.id && !deletedCourseIds.includes(c.id));
      const localCached = getSavedCourses().filter((c) => !deletedCourseIds.includes(c.id));
      mergedCourses = localCached.length > 0 ? mergeCourses(localCached, cleanIncoming) : cleanIncoming;
      setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(mergedCourses, getCurrentUser()?.role));
      notifyCloudStatus('connected', null);
    }

    const validSettings = settingsDoc && (settingsDoc as any).platformName ? settingsDoc : null;
    if (validSettings) {
      setSecureCache(STORAGE_KEYS.PLATFORM_SETTINGS, validSettings);
    }

    return {
      courses: mergedCourses,
      settings: validSettings,
      teachers: Array.isArray(teachers) ? teachers : null,
    };
  } catch {
    return { courses: null, settings: null, teachers: null };
  }
}

export async function loadAllFromCloud(options?: { fullCourses?: boolean; includeHeavy?: boolean }) {
  const supabaseActive = isSupabaseConfigured();
  const activeUserEarly = getCurrentUser();
  const lowerEarlyEmail = String(activeUserEarly?.email || '').trim().toLowerCase();
  const isPrivilegedEarly = Boolean(
    activeUserEarly &&
      (activeUserEarly.role === 'admin' ||
        activeUserEarly.role === 'teacher' ||
        lowerEarlyEmail === 'hos098sam@gmail.com' ||
        lowerEarlyEmail === 'ho1029ssam@gmail.com' ||
        lowerEarlyEmail === 'almtflsft@gmail.com')
  );
  const includeHeavy = options?.includeHeavy !== false;

  // Run fast server fetch and Cloud DB fetch in PARALLEL
  let serverCourses: Course[] = [];
  let serverExams: CourseExam[] = [];
  let serverUsers: User[] = [];
  let serverSettings: PlatformSettings | null = null;
  let sData: any = null;

  let fbCourses: any = null;
  let fbUsers: any = null;
  let fbCompetitions: any = null;
  let fbSettings: any = null;
  let fbCodes: any = null;
  let fbSubmissions: any = null;
  let fbNotifications: any = null;
  let fbExams: any = null;

  const authHeaders = !supabaseActive || isPrivilegedEarly ? await getClientAuthHeaders() : {};
  const knownHasToken = Boolean(
    authHeaders.Authorization ||
      (supabaseActive ? await withTimeout(getClientAuthToken(), 2000, null) : null)
  );
  const summaryOnly = !options?.fullCourses && !isPrivilegedEarly;

  try {
    const serverFetchPromise =
      !supabaseActive || isPrivilegedEarly
        ? fetchJsonWithTimeout('/api/platform-data', authHeaders, DEFAULT_READ_TIMEOUT_MS)
        : Promise.resolve(null);

    const fbAllPromise = withTimeout(
      Promise.all([
        loadFromCloud("courses", true, { knownHasToken, summaryOnly }),
        loadFromCloud("users", true, { knownHasToken }),
        includeHeavy ? loadFromCloud("competitions", true, { knownHasToken }) : Promise.resolve(null),
        loadFromCloud("settings", true, { knownHasToken }),
        includeHeavy ? loadFromCloud("accessCodes", true, { knownHasToken }) : Promise.resolve(null),
        includeHeavy && knownHasToken ? loadFromCloud("submissions", true, { knownHasToken }) : Promise.resolve(null),
        loadFromCloud("notifications", true, { knownHasToken }),
        includeHeavy ? loadFromCloud("exams", true, { knownHasToken }) : Promise.resolve(null),
        loadFromCloud("deleted_ids", true, { knownHasToken }),
      ]),
      DEFAULT_READ_TIMEOUT_MS,
      null
    );

    const [fetchedServerData, fbResults] = await Promise.all([serverFetchPromise, fbAllPromise]);
    sData = fetchedServerData;

    if (sData) {
      if (Array.isArray(sData.courses) && sData.courses.length > 0) serverCourses = sData.courses;
      if (Array.isArray(sData.exams) && sData.exams.length > 0) serverExams = sData.exams;
      if (Array.isArray(sData.users) && sData.users.length > 0) serverUsers = sData.users;
      if (sData.settings && sData.settings.platformName) serverSettings = sData.settings;
    }

    if (Array.isArray(fbResults)) {
      const fbDeleted = fbResults[8];
      if (fbDeleted && typeof fbDeleted === 'object') {
        syncDeletedIds(
          fbDeleted.courses,
          fbDeleted.users,
          fbDeleted.exams,
          fbDeleted.notifications,
          fbDeleted.coupons,
          fbDeleted.videos,
          fbDeleted.lessons
        );
      }
      [fbCourses, fbUsers, fbCompetitions, fbSettings, fbCodes, fbSubmissions, fbNotifications, fbExams] = fbResults;
    }
  } catch {}

  if (!supabaseActive && (serverCourses.length === 0 || (includeHeavy && serverExams.length === 0))) {
    const [scRes, seRes] = await Promise.all([
      serverCourses.length === 0 ? fetchJsonWithTimeout('/api/courses', authHeaders, DEFAULT_READ_TIMEOUT_MS) : Promise.resolve(null),
      includeHeavy && serverExams.length === 0 ? fetchJsonWithTimeout('/api/exams', authHeaders, DEFAULT_READ_TIMEOUT_MS) : Promise.resolve(null),
    ]);
    if (scRes && Array.isArray(scRes.courses)) serverCourses = scRes.courses;
    if (seRes && Array.isArray(seRes.exams)) serverExams = seRes.exams;
  }

  const deletedCourseIds = getDeletedCourseIds();
  const rawFbCourses = (Array.isArray(fbCourses) ? fbCourses : []).filter((c) => c && c.id && !deletedCourseIds.includes(c.id));

  const localCourses = getSavedCourses().filter((c) => !deletedCourseIds.includes(c.id));
  const validServerCourses = (Array.isArray(serverCourses) ? serverCourses : []).filter((c) => c && c.id && !deletedCourseIds.includes(c.id));
  const mergedLocalServer = localCourses.length > 0 ? mergeCourses(validServerCourses, localCourses) : validServerCourses;

  let finalCourses: Course[] = [];
  if (supabaseActive && Array.isArray(fbCourses)) {
    if (rawFbCourses.length === 0 && mergedLocalServer.length > 0) {
      finalCourses = mergedLocalServer;
      saveToCloud("courses", finalCourses).catch(() => {});
    } else {
      finalCourses = rawFbCourses.length > 0 && mergedLocalServer.length > 0
        ? mergeCourses(rawFbCourses, mergedLocalServer)
        : (rawFbCourses.length > 0 ? rawFbCourses : mergedLocalServer);
    }
  } else {
    const serverAndCloudCourses =
      rawFbCourses.length > 0
        ? mergeCourses(mergedLocalServer, rawFbCourses)
        : mergedLocalServer;
    finalCourses = serverAndCloudCourses;

    if (!supabaseActive && finalCourses.length > rawFbCourses.length && finalCourses.length > 0) {
      saveToCloud("courses", finalCourses).catch(() => {});
      syncCoursesToServer(finalCourses).catch(() => {});
    }
  }

  // Merge standalone exams (from Cloud 'exams' and server '/api/exams')
  const allStandaloneExams: CourseExam[] = [];
  if (Array.isArray(fbExams)) allStandaloneExams.push(...fbExams);
  if (Array.isArray(serverExams) && serverExams.length > 0) allStandaloneExams.push(...serverExams);
  if (!supabaseActive) {
    allStandaloneExams.push(...getSavedExams());
  }

  if (allStandaloneExams.length > 0 && finalCourses.length > 0) {
    const deletedExamIds = getDeletedExamIds();
    const examMap = new Map<string, CourseExam>();
    allStandaloneExams.forEach((e) => {
      if (e?.id && !deletedExamIds.includes(e.id) && !examMap.has(e.id)) {
        examMap.set(e.id, e);
      }
    });

    finalCourses = finalCourses.map((course) => {
      const courseExams = (course.exams || []).filter((e) => e && e.id && !deletedExamIds.includes(e.id));
      const updatedExams = courseExams.map((ce) => {
        const se = examMap.get(ce.id);
        if (se && (se.questions?.length || 0) > (ce.questions?.length || 0)) {
          return { ...ce, ...se };
        }
        return ce;
      });

      const updatedLessons = (course.lessons || []).map((l) => {
        const lExams = (l.exams || []).filter((e) => e && e.id && !deletedExamIds.includes(e.id));
        const updatedLExams = lExams.map((le) => {
          const se = examMap.get(le.id);
          if (se && (se.questions?.length || 0) > (le.questions?.length || 0)) {
            return { ...le, ...se };
          }
          return le;
        });
        return { ...l, exams: updatedLExams };
      });

      return {
        ...course,
        exams: updatedExams,
        lessons: updatedLessons,
      };
    });
  }

  const activeUser = getCurrentUser();
  const lowerActiveEmail = String(activeUser?.email || '').trim().toLowerCase();
  const isPrivileged = Boolean(
    activeUser &&
      (activeUser.role === 'admin' ||
        activeUser.role === 'teacher' ||
        lowerActiveEmail === 'hos098sam@gmail.com' ||
        lowerActiveEmail === 'ho1029ssam@gmail.com' ||
        lowerActiveEmail === 'almtflsft@gmail.com')
  );

  // Load users
  let finalUsers: User[] = [];
  try {
    const currentDeletedUserIds = getDeletedUserIds();
    if (isPrivileged && sData && Array.isArray(sData.users) && sData.users.length > 0) {
      finalUsers = serverUsers.filter((u: any) => u && u.id && !isDemoOrDeletedUser(u) && !currentDeletedUserIds.includes(u.id));
    } else if (supabaseActive && Array.isArray(fbUsers)) {
      finalUsers = fbUsers.filter((u: any) => u && u.id && !isDemoOrDeletedUser(u) && !currentDeletedUserIds.includes(u.id));
    } else {
      const userMap = new Map<string, User>();
      if (serverUsers.length > 0) {
        serverUsers.forEach((u) => {
          if (u?.id && !userMap.has(u.id) && !isDemoOrDeletedUser(u)) {
            userMap.set(u.id, u);
          }
        });
      }
      if (isPrivileged && serverUsers.length === 0) {
        try {
          const headers = await getClientAuthHeaders();
          const serverUsersRes = await fetchJsonWithTimeout('/api/users', headers, DEFAULT_READ_TIMEOUT_MS);
          if (serverUsersRes && Array.isArray(serverUsersRes.users)) {
            serverUsersRes.users.forEach((u: any) => {
              if (u?.id && !isDemoOrDeletedUser(u)) {
                if (!userMap.has(u.id)) {
                  userMap.set(u.id, u);
                } else {
                  const existing = userMap.get(u.id)!;
                  userMap.set(u.id, { ...existing, ...u });
                }
              }
            });
          }
        } catch {}
      }

      getSavedUsers().forEach((u) => {
        if (u?.id && !isDemoOrDeletedUser(u)) {
          if (!userMap.has(u.id)) {
            userMap.set(u.id, u);
          }
        }
      });

      finalUsers = Array.from(userMap.values()).filter((u) => u && u.id && !currentDeletedUserIds.includes(u.id));
    }
  } catch (err) {
    console.warn('Error aggregating users in loadAllFromCloud:', err);
    finalUsers = getSavedUsers();
  }

  const finalCompetitions = fbCompetitions || getSavedCompetitions();
  const finalSettings = fbSettings || serverSettings || getSavedPlatformSettings();
  const finalCodes = isPrivileged ? (fbCodes || getSavedAccessCodes()) : [];
  const finalSubmissions = deduplicateSubmissions(fbSubmissions || getSavedSubmissions());
  const deletedNotifIds = getDeletedNotificationIds();
  const rawNotifs = Array.isArray(fbNotifications) ? fbNotifications : getSavedNotifications();
  const finalNotifications = (rawNotifs || []).filter((n: any) => n && n.id && !deletedNotifIds.includes(n.id));

  try {
    if ((supabaseActive && Array.isArray(fbCourses)) || finalCourses.length > 0) {
      setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(finalCourses, activeUser?.role));
    }
    setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(finalUsers, activeUser));
    if (fbCompetitions) setSecureCache(STORAGE_KEYS.COMPETITIONS, fbCompetitions);
    if (fbSettings) setSecureCache(STORAGE_KEYS.PLATFORM_SETTINGS, fbSettings);
    if (isPrivileged && fbCodes) setSecureCache(STORAGE_KEYS.ACCESS_CODES, fbCodes);
    if (fbSubmissions) setSecureCache(STORAGE_KEYS.SUBMISSIONS, fbSubmissions);
    setSecureCache(STORAGE_KEYS.NOTIFICATIONS, finalNotifications);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('al_motafalsifa_notifications_updated', { detail: finalNotifications }));
    }
  } catch (e) {}

  return {
    courses: finalCourses,
    users: finalUsers,
    competitions: finalCompetitions,
    settings: finalSettings,
    accessCodes: finalCodes,
    submissions: finalSubmissions,
    notifications: finalNotifications,
  };
}

export function subscribeToCloudRealtime(callbacks: {
  onCourses?: (courses: Course[]) => void;
  onUsers?: (users: User[]) => void;
  onCompetitions?: (competitions: Competition[]) => void;
  onSettings?: (settings: PlatformSettings) => void;
  onNotifications?: (notifications: PlatformNotification[]) => void;
}) {
  const unsubs: (() => void)[] = [];

  if (isSupabaseConfigured()) {
    const sbUnsub = subscribeToSupabaseRealtime({
      onCoursesUpdated: async () => {
        if (!callbacks.onCourses) return;
        const activeUser = getCurrentUser();
        const isPriv = activeUser?.role === 'admin' || activeUser?.role === 'teacher';
        const fresh = isPriv
          ? await loadCoursesFromSupabase({ includeProtectedMedia: true })
          : await loadCoursesCatalogFromSupabase();
        if (Array.isArray(fresh)) {
          const deletedIds = getDeletedCourseIds();
          const cleaned = fresh.filter((c) => c?.id && !deletedIds.includes(c.id));
          const merged = mergeCourses(getSavedCourses(), cleaned);
          setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(merged, activeUser?.role));
          callbacks.onCourses(merged);
          notifyCloudStatus('connected', null);
        }
      },
      onUsersUpdated: async () => {
        if (!callbacks.onUsers) return;
        const activeUser = getCurrentUser();
        const lowerActiveEmail = String(activeUser?.email || '').trim().toLowerCase();
        const isPriv = Boolean(
          activeUser &&
            (activeUser.role === 'admin' ||
              activeUser.role === 'teacher' ||
              lowerActiveEmail === 'hos098sam@gmail.com' ||
              lowerActiveEmail === 'ho1029ssam@gmail.com' ||
              lowerActiveEmail === 'almtflsft@gmail.com')
        );
        let fresh: User[] | null = null;
        if (isPriv) {
          const headers = await getClientAuthHeaders();
          const sData = await fetchJsonWithTimeout('/api/platform-data', headers, DEFAULT_READ_TIMEOUT_MS);
          if (sData && Array.isArray(sData.users)) {
            fresh = sData.users;
          }
        } else {
          fresh = await loadUsersFromSupabase(false, activeUser?.id);
        }
        if (Array.isArray(fresh) && fresh.length > 0) {
          const deletedIds = getDeletedUserIds();
          const cleaned = fresh.filter((u) => u?.id && !deletedIds.includes(u.id) && !isDemoOrDeletedUser(u));
          setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(cleaned, activeUser));
          callbacks.onUsers(cleaned);
          notifyCloudStatus('connected', null);
        }
      },
      onSettingsUpdated: (settings) => {
        setSecureCache(STORAGE_KEYS.PLATFORM_SETTINGS, settings);
        callbacks.onSettings?.(settings);
      },
      onNotificationsUpdated: (notifications) => {
        const deletedNotifIds = getDeletedNotificationIds();
        const cleanNotifs = (notifications || []).filter((n) => n?.id && !deletedNotifIds.includes(n.id));
        setSecureCache(STORAGE_KEYS.NOTIFICATIONS, cleanNotifs);
        callbacks.onNotifications?.(cleanNotifs);
      },
      onDeletedIdsUpdated: async (deleted) => {
        syncDeletedIds(
          deleted.courses,
          deleted.users,
          deleted.exams,
          deleted.notifications,
          deleted.coupons,
          deleted.videos,
          deleted.lessons
        );
        if (Array.isArray(deleted.liveSessions) && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
        }
        if (callbacks.onCourses && Array.isArray(deleted.courses)) {
          const remaining = getSavedCourses().filter((c) => !deleted.courses!.includes(c.id));
          const activeUser = getCurrentUser();
          setSecureCache(STORAGE_KEYS.COURSES, sanitizeCoursesForClientCache(remaining, activeUser?.role));
          callbacks.onCourses(remaining);
        }
        if (callbacks.onUsers && Array.isArray(deleted.users)) {
          const remaining = getSavedUsers().filter((u) => !deleted.users!.includes(u.id));
          setSecureCache(STORAGE_KEYS.USERS, sanitizeUsersForClientCache(remaining, getCurrentUser()));
          callbacks.onUsers(remaining);
        }
      },
    });
    unsubs.push(sbUnsub);
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function clearLocalCache() {
  try {
    Object.values(STORAGE_KEYS).forEach((k) => {
      if (k !== STORAGE_KEYS.CURRENT_USER) {
        removeSecureCache(k);
      }
    });
    console.log("🧹 تم مسح الكاش المحلي بنجاح.");
  } catch (e) {}
}
