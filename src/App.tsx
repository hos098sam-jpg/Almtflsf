/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, startTransition, lazy, Suspense } from 'react';
import { 
  Sparkles, 
  CheckCircle2, 
  ArrowLeft, 
  Zap, 
  BookOpen, 
  GraduationCap,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Smartphone,
  Trophy,
  Layers,
  MessageCircle,
  ExternalLink,
  AlertCircle,
  RefreshCw,
  Cloud,
  Check,
  CheckCircle,
  Clock,
  Radio,
  X,
  Home
} from 'lucide-react';
import {
  AppView,
  User,
  Course,
  CourseExam,
  PlatformSettings,
  TEACHER_PERMISSIONS,
  LiveClassSession
} from './types';
import { Navbar } from './components/Navbar';
import { ThemeToggleSwitch } from './components/ThemeToggleSwitch';
import { TikTokIcon } from './components/TikTokIcon';
import { AnimatedSidebar } from './components/AnimatedSidebar';
import { LandingHome } from './components/LandingHome';
import { CoursesView } from './components/CoursesView';
import { CourseDetailView } from './components/CourseDetailView';
import { ExamTakeView } from './components/ExamTakeView';
import { ExamAttemptReviewPage } from './components/ExamAttemptReviewPage';
import { ParentPortalView } from './components/ParentPortalView';
import { AuthModal } from './components/AuthModal';
import { ForumView } from './components/ForumView';
import { NotificationsView } from './components/NotificationsView';
import { MyCoursesView } from './components/MyCoursesView';
import { MyAccountView } from './components/MyAccountView';
import { StudentDashboard } from './components/StudentDashboard';
import { TeacherShowcaseView } from './components/TeacherShowcaseView';
import { LoginPage } from './components/LoginPage';
import { SignupPage } from './components/SignupPage';
import { StudentReviewStatus } from './components/StudentReviewStatus';
import { PrivacyTermsModal } from './components/PrivacyTermsModal';
import { FloatingSupportChat } from './components/FloatingSupportChat';
import { ThemeCustomizerModal } from './components/ThemeCustomizerModal';

// Keep only heavy staff-only dashboards & editors split into separate chunks (prefetched on idle for staff)
const loadAdminDashboard = () => import('./components/AdminDashboard');
const loadTeacherPermissionsDashboard = () => import('./components/TeacherPermissionsDashboard');
const loadCourseLessonManagerModal = () => import('./components/CourseLessonManagerModal');
const loadAdminCoursePages = () => import('./components/AdminCoursePages');
const loadTeacherAddCoursePage = () => import('./components/TeacherAddCoursePage');
const loadTeacherStudentsPage = () => import('./components/TeacherStudentsPage');
const loadTeacherStudentProgressPage = () => import('./components/TeacherStudentProgressPage');
const loadTeacherEssayGradingPage = () => import('./components/TeacherEssayGradingPage');
const loadAssistantWorkspaceView = () => import('./components/AssistantWorkspaceView');

const AdminDashboard = lazy(() => loadAdminDashboard().then((m) => ({ default: m.AdminDashboard })));
const TeacherPermissionsDashboard = lazy(() => loadTeacherPermissionsDashboard().then((m) => ({ default: m.TeacherPermissionsDashboard })));
const CourseLessonManagerModal = lazy(() => loadCourseLessonManagerModal().then((m) => ({ default: m.CourseLessonManagerModal })));
const AdminAddCoursePage = lazy(() => loadAdminCoursePages().then((m) => ({ default: m.AdminAddCoursePage })));
const AdminCourseDiscountPage = lazy(() => loadAdminCoursePages().then((m) => ({ default: m.AdminCourseDiscountPage })));
const AdminEditCoursePage = lazy(() => loadAdminCoursePages().then((m) => ({ default: m.AdminEditCoursePage })));
const AdminStandaloneHeader = lazy(() => loadAdminCoursePages().then((m) => ({ default: m.AdminStandaloneHeader })));
const TeacherAddCoursePage = lazy(() => loadTeacherAddCoursePage().then((m) => ({ default: m.TeacherAddCoursePage })));
const TeacherStudentsPage = lazy(() => loadTeacherStudentsPage().then((m) => ({ default: m.TeacherStudentsPage })));
const TeacherStudentProgressPage = lazy(() => loadTeacherStudentProgressPage().then((m) => ({ default: m.TeacherStudentProgressPage })));
const TeacherEssayGradingPage = lazy(() => loadTeacherEssayGradingPage().then((m) => ({ default: m.TeacherEssayGradingPage })));
const AssistantWorkspaceView = lazy(() => loadAssistantWorkspaceView().then((m) => ({ default: m.AssistantWorkspaceView })));
const loadLiveStudioRoom = () => import('./components/LiveStudioRoom');
const LiveStudioRoom = lazy(() => loadLiveStudioRoom().then((m) => ({ default: m.LiveStudioRoom })));
import {
  applyPlatformThemeColors,
  resetPlatformThemeColors,
  loadSavedThemeColors,
  isLightHex,
  PlatformThemeConfig,
} from './utils/themeEngine';
import { getDeviceInfoPayload, getStableBrowserFingerprint } from './utils/deviceFingerprint';
import { clearServerAuthToken, clearServerJwtOnly, getClientAuthHeaders, getClientAuthToken, getOrCreateSessionToken, getSavedServerAuthToken, getSessionToken, getStoredSessionToken, getSyncAuthTokenForBeacon, saveSessionToken } from './utils/authToken';
import { connectRealtimeSessionWatcher, installSessionFetchInterceptor } from './utils/sessionGuard';
import { isPlaceholderPersonName, resolvePreferredPersonName } from './utils/nameUtils';
import {
  getSavedPlatformSettings,
  savePlatformSettings,
  getSavedCourses,
  saveCourses,
  mergeCourses,
  getSavedUsers,
  saveUsers,
  mergeUsers,
  addDeletedUserId,
  saveSingleUserToServer,
  getCurrentUser,
  saveCurrentUser,
  getStudentEnrolledCourses,
  saveStudentEnrolledCourses,
  saveStudentEnrolledCourse,
  loadEssentialCatalogFromCloud,
  loadAllFromCloud,
  subscribeToCloudRealtime,
  getSavedNotifications,
  getCloudSyncStatus,
  forcePushAllToCloud,
  deleteCourseFromServer,
  deleteUserFromServer,
  syncDeletedIds,
  getDeletedCourseIds,
  getDeletedNotificationIds,
  getDeletedUserIds,
  saveNotifications,
  CloudSyncState
} from './data/initialData';
import {
  playNotificationSound,
  showDeviceNotification,
  notifyLiveLectureOnce,
} from './utils/notifications';
import { fetchUserProfile, logoutUser } from './auth';
import { Lock, ArrowRight } from 'lucide-react';
import {
  parsePathnameToRoute,
  buildPathFromState,
  matchesUrlId,
  CourseMediaRouteParams,
} from './utils/urlRouter';
import { isSupabaseConfigured, initSupabaseConfigFromServer } from './lib/supabase';
import {
  loadCoursesFromSupabase,
  loadSingleCourseFromSupabase,
  createAbortTimeout,
  DEFAULT_READ_TIMEOUT_MS,
  supabaseSignOut,
  subscribeToSupabaseAuthChanges,
  subscribeToOwnSessionChanges,
  saveSingleUserToSupabase,
  updateOwnSessionTokenInSupabase,
  clearOwnSessionTokenIfMatchesInSupabase,
  fetchOwnSupabaseProfile,
} from './lib/supabaseSync';

/**
 * Determine the user's primary/main control dashboard according to their role.
 * Ensures the destination is never rigidly confined to a single view.
 */
export const getMainDashboardView = (user: User | null): AppView => {
  if (!user) return 'home';
  if (user.role === 'admin' || user.email === 'hos098sam@gmail.com' || user.email === 'ho1029ssam@gmail.com') return 'admin';
  if (user.role === 'assistant' || user.isAssistant || Boolean(user.assistantSpecialty)) return 'assistant_workspace';
  if (user.role === 'teacher') return 'teacher_dashboard';
  if (user.role === 'parent') return 'parent_portal';
  if (user.role === 'student') return 'student_dashboard';
  return 'courses';
};

/**
 * Ensure administrative supervisor privileges for the platform owner
 * and guarantee all enrolled course IDs are preserved across local and remote states.
 */
export const ensureUserPrivileges = (u: User): User => {
  if (!u) return u;
  const localEnrolled = u.id ? getStudentEnrolledCourses(u.id) : [];
  const remoteEnrolled = Array.isArray(u.enrolledCourseIds) ? u.enrolledCourseIds : [];
  const mergedEnrolled = Array.from(new Set([...remoteEnrolled, ...localEnrolled]));

  if (mergedEnrolled.length > 0 && u.id) {
    saveStudentEnrolledCourses(u.id, mergedEnrolled);
  }

  const resolvedPreferred = resolvePreferredPersonName(u);

  let resolvedPhone = (u.phone || '').trim();
  if (!resolvedPhone && u.email && u.email.endsWith('@al-motafalsifa.edu')) {
    resolvedPhone = u.email.split('@')[0];
  }

  const resolvedParentPhone = (u.parentPhone || u.fatherPhone || u.motherPhone || '').trim();

  const fallbackName =
    u.email === 'hos098sam@gmail.com' || u.email === 'ho1029ssam@gmail.com' || u.role === 'admin'
      ? 'إدارة المنصة'
      : u.role === 'parent'
      ? 'ولي أمر'
      : 'طالب منصة المتفلسفة';

  const resolvedName = resolvedPreferred || fallbackName;

  const rawSchoolYear = (u.schoolYear || '').trim();
  const resolvedSchoolYear =
    rawSchoolYear && !isPlaceholderPersonName(rawSchoolYear)
      ? rawSchoolYear
      : u.role === 'admin' || u.email === 'hos098sam@gmail.com' || u.email === 'ho1029ssam@gmail.com'
      ? 'إدارة المنصة'
      : (u.grade || 'الصف الأول الثانوي');

  const updatedUser: User = {
    ...u,
    name: resolvedName,
    phone: resolvedPhone || u.phone || '',
    parentPhone: resolvedParentPhone || u.parentPhone || '',
    schoolYear: resolvedSchoolYear,
    enrolledCourseIds: mergedEnrolled,
    ...(u.examAttemptGrants && typeof u.examAttemptGrants === 'object'
      ? { examAttemptGrants: u.examAttemptGrants }
      : {}),
  };

  const lowerEmail = String(u.email || '').trim().toLowerCase();
  const deletedUserIds = getDeletedUserIds();
  const isUserDeleted =
    (u.id && deletedUserIds.includes(u.id)) ||
    (u.email && deletedUserIds.includes(lowerEmail)) ||
    ((u as any).auth_uid && deletedUserIds.includes((u as any).auth_uid));
  const isUserSuspended = ['rejected', 'suspended', 'inactive', 'disabled'].includes(String(u.status || '').toLowerCase());

  if (isUserDeleted || isUserSuspended) {
    return {
      ...u,
      status: isUserDeleted ? 'rejected' : (u.status || 'rejected'),
    };
  }

  if (lowerEmail === 'hos098sam@gmail.com' || lowerEmail === 'ho1029ssam@gmail.com' || u.role === 'admin') {
    return {
      ...updatedUser,
      role: 'admin',
      status: 'active',
      name: !isPlaceholderPersonName(updatedUser.name) ? updatedUser.name : 'إدارة المنصة',
      motherPhone: '',
      schoolName: '',
      educationSystem: '',
    };
  }
  if (lowerEmail === 'almtflsft@gmail.com' || u.role === 'teacher') {
    return {
      ...updatedUser,
      role: 'teacher',
      status: 'active',
      teacherPermissions: TEACHER_PERMISSIONS,
      name:
        updatedUser.name &&
        !isPlaceholderPersonName(updatedUser.name) &&
        !updatedUser.name.startsWith('طالب')
          ? updatedUser.name
          : 'أ/ سوزان كريم فهمي',
      subject: updatedUser.subject || 'الفلسفة والمنطق',
      schoolYear: updatedUser.schoolYear || 'الصف الأول الثانوي',
      motherPhone: '',
      schoolName: '',
      educationSystem: '',
    };
  }
  return updatedUser;
};

const defaultSafePlatformSettings: PlatformSettings = {
  platformName: 'منصة المتفلسفة التعليمية',
  heroTitle: 'منصة المتفلسفة التعليمية 2027',
  heroSubtitle: 'المنصة الخاصة للأستاذة سوزان كريم فهمي',
  supervisorName: 'أ/ سوزان كريم فهمي',
  supervisorTitle: 'معلمة الفلسفة والمنطق',
  heroBannerImage: '/logo.png',
  announcementText: '',
  contactPhone: '01551955096',
  supportWhatsapp: '01551955096',
};

export default function App() {
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(() => getSavedPlatformSettings());
  const [courses, setCourses] = useState<Course[]>(() => getSavedCourses());
  const [students, setStudents] = useState<User[]>(() => getSavedUsers());
  const initialParsedRoute =
    typeof window !== 'undefined'
      ? parsePathnameToRoute(`${window.location.pathname}${window.location.search || ''}`)
      : { view: 'home' as AppView };

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = getCurrentUser();
    return saved ? ensureUserPrivileges(saved) : null;
  });
  const [currentView, setCurrentViewRaw] = useState<AppView>(() => {
    const saved = getCurrentUser();
    const priv = saved ? ensureUserPrivileges(saved) : null;
    const lower = String(priv?.email || '').trim().toLowerCase();
    const isSavedAdmin = priv?.role === 'admin' || lower === 'hos098sam@gmail.com' || lower === 'ho1029ssam@gmail.com';
    const isSavedTeacher = !isSavedAdmin && (priv?.role === 'teacher' || lower === 'almtflsft@gmail.com');

    if (initialParsedRoute.view && initialParsedRoute.view !== 'home') {
      return initialParsedRoute.view;
    }
    if (isSavedAdmin) return 'admin';
    if (isSavedTeacher) return 'teacher_dashboard';
    return 'home';
  });
  const setCurrentView = useCallback((next: React.SetStateAction<AppView>) => {
    startTransition(() => {
      setCurrentViewRaw(next);
    });
  }, []);
  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const coursesRef = useRef<Course[]>(courses);
  coursesRef.current = courses;
  const currentViewRef = useRef<AppView>(currentView);
  currentViewRef.current = currentView;
  const hydratedCourseKeysRef = useRef<Set<string>>(new Set());
  const [isCloudLoading, setIsCloudLoading] = useState(() => getSavedCourses().length === 0);
  const [isSelectedCourseHydrating, setIsSelectedCourseHydrating] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncState>(getCloudSyncStatus());

  // Realtime notification banner when status transitions to 'active'
  const [accountActivatedNotice, setAccountActivatedNotice] = useState<{
    show: boolean;
    message: string;
    targetView: AppView;
  } | null>(null);

  // Urgent live broadcast alert banner for students
  const [activeLiveAlert, setActiveLiveAlert] = useState<{
    id: string;
    courseId: string;
    sessionId?: string;
    lessonId?: string;
    videoId?: string;
    title: string;
    message: string;
  } | null>(null);

  // Single-device session conflict notification
  const [sessionConflictNotice, setSessionConflictNotice] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);

  const [pendingCourseId, setPendingCourseId] = useState<string | null>(() => initialParsedRoute.courseId || null);
  const [pendingTeacherId, setPendingTeacherId] = useState<string | null>(() => initialParsedRoute.teacherId || null);
  const [courseInitialTab, setCourseInitialTab] = useState<'lessons' | 'enroll' | 'about'>(() => {
    if (initialParsedRoute.tab === 'enroll') return 'enroll';
    if (initialParsedRoute.tab === 'about') return 'about';
    return 'lessons';
  });
  const [activeCourseMedia, setActiveCourseMedia] = useState<CourseMediaRouteParams | null>(() => {
    if (initialParsedRoute.lessonId || initialParsedRoute.videoId || initialParsedRoute.fileId || initialParsedRoute.examId) {
      return {
        lessonId: initialParsedRoute.lessonId,
        videoId: initialParsedRoute.videoId,
        fileId: initialParsedRoute.fileId,
        examId: initialParsedRoute.examId,
      };
    }
    return null;
  });
  const [activeExamRoute, setActiveExamRoute] = useState<{
    courseId?: string;
    lessonId?: string;
    examId: string;
    reviewOnly?: boolean;
  } | null>(() =>
    initialParsedRoute.view === 'exam_take' && initialParsedRoute.examId
      ? {
          courseId: initialParsedRoute.courseId,
          lessonId: initialParsedRoute.lessonId,
          examId: initialParsedRoute.examId,
          reviewOnly: initialParsedRoute.reviewOnly,
        }
      : null
  );
  const [activeReviewSubmissionId, setActiveReviewSubmissionId] = useState<string | null>(
    () => initialParsedRoute.submissionId || null
  );
  const [activeLiveSessionId, setActiveLiveSessionId] = useState<string | null>(
    () => initialParsedRoute.sessionId || null
  );
  const [activeLiveStudioSession, setActiveLiveStudioSession] = useState<LiveClassSession | null>(() => {
    try {
      const st = window.history.state?.liveSession;
      if (st && st.id && (!initialParsedRoute.sessionId || st.id === initialParsedRoute.sessionId)) {
        return st;
      }
    } catch {}
    return null;
  });
  const [isLoadingLiveStudioSession, setIsLoadingLiveStudioSession] = useState<boolean>(false);
  const [liveStudioNotFound, setLiveStudioNotFound] = useState<boolean>(false);
  const [remoteExamState, setRemoteExamState] = useState<{
    examId: string;
    loading: boolean;
    exam: CourseExam | null;
    courseId: string;
    courseTitle: string;
    requiresEnrollment?: boolean;
    error: string | null;
  } | null>(null);

  const [selectedCourse, setSelectedCourse] = useState<Course | null>(() => {
    if (!initialParsedRoute.courseId) return null;
    const saved = getSavedCourses();
    return saved.find((c) => matchesUrlId(c.id, initialParsedRoute.courseId)) || null;
  });
  const [selectedTeacherForView, setSelectedTeacherForView] = useState<User | null>(() => {
    if (!initialParsedRoute.teacherId) return null;
    const saved = getSavedUsers();
    return saved.find((u) => u.role === 'teacher' && matchesUrlId(u.id, initialParsedRoute.teacherId)) || null;
  });

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup' | 'parent'>(() =>
    initialParsedRoute.view === 'login' && initialParsedRoute.tab === 'parent' ? 'parent' : 'login'
  );
  const [isPrivacyTermsModalOpen, setIsPrivacyTermsModalOpen] = useState(
    initialParsedRoute.view === 'privacy' || initialParsedRoute.view === 'terms'
  );
  const [privacyTermsInitialTab, setPrivacyTermsInitialTab] = useState<'privacy' | 'terms'>(
    initialParsedRoute.view === 'terms' ? 'terms' : 'privacy'
  );
  const [isHomeVisualEditorOpen, setIsHomeVisualEditorOpen] = useState(false);
  const [isThemeCustomizerOpen, setIsThemeCustomizerOpen] = useState(false);
  const [customThemeConfig, setCustomThemeConfig] = useState<PlatformThemeConfig | null>(() => loadSavedThemeColors());
  const [paymentToast, setPaymentToast] = useState<{ type: 'success' | 'failed'; message: string } | null>(null);
  const [cloudSyncNotice, setCloudSyncNotice] = useState<string | null>(null);
  const [adminRequestedTab, setAdminRequestedTab] = useState<string | null>(() => initialParsedRoute.adminTab || null);
  const [adminTabNonce, setAdminTabNonce] = useState<number>(0);
  const [teacherRequestedTab, setTeacherRequestedTab] = useState<string | null>(() => initialParsedRoute.teacherTab || null);
  const [teacherRequestedCourseId, setTeacherRequestedCourseId] = useState<string | null>(() =>
    initialParsedRoute.view === 'teacher_dashboard' ? initialParsedRoute.courseId || null : null
  );
  const [teacherRequestedSubmissionId, setTeacherRequestedSubmissionId] = useState<string | null>(() =>
    initialParsedRoute.view === 'teacher_dashboard' ? initialParsedRoute.submissionId || null : null
  );
  const [teacherRequestedStudentId, setTeacherRequestedStudentId] = useState<string | null>(() =>
    initialParsedRoute.view === 'teacher_dashboard' ? initialParsedRoute.studentId || null : null
  );
  const isPopStateNavRef = useRef<boolean>(false);

  // === URL QUERY PARAM LISTENER (e.g. ?view=privacy or ?payment_status=success) ===
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const viewParam = urlParams.get('view');
      const paymentStatus = urlParams.get('payment_status');
      const paymentCourseId = urlParams.get('courseId') || urlParams.get('course_id');

      if (paymentStatus === 'success' || paymentStatus === 'paid') {
        if (currentUser && paymentCourseId) {
          (async () => {
            try {
              const headers = await getClientAuthHeaders();
              const checkRes = await fetch(
                `/api/courses/${encodeURIComponent(paymentCourseId)}/enrollment-status`,
                { headers }
              );
              const checkData = await checkRes.json().catch(() => ({}));
              if (checkRes.ok && checkData?.isEnrolledInDb) {
                const prev = currentUser.enrolledCourseIds || [];
                if (!prev.includes(paymentCourseId)) {
                  const updated: User = {
                    ...currentUser,
                    enrolledCourseIds: Array.from(new Set([...prev, paymentCourseId])),
                  };
                  setCurrentUser(updated);
                  saveCurrentUser(updated);
                  saveStudentEnrolledCourse(currentUser.id, paymentCourseId);
                }
                setPaymentToast({
                  type: 'success',
                  message: '🎉 تم تأكيد الدفع بنجاح! تم تفعيل واشتراك الكورس في حسابك.',
                });
              } else {
                setPaymentToast({
                  type: 'failed',
                  message: 'جاري التحقق من حالة الاشتراك، يرجى إعادة تحميل الصفحة أو التواصل مع الدعم الفني.',
                });
              }
            } catch {
              setPaymentToast({
                type: 'failed',
                message: 'تعذر التحقق من حالة الدفع حالياً. يرجى تحديث الصفحة بعد قليل.',
              });
            }
          })();
        }
        if (paymentCourseId) {
          const matchedCourse = courses.find((c) => c.id === paymentCourseId);
          if (matchedCourse) {
            setSelectedCourse(matchedCourse);
            setCurrentView('course_detail');
          }
        }
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (paymentStatus === 'failed') {
        setPaymentToast({
          type: 'failed',
          message: 'عفواً، تم إلغاء عملية الدفع أو لم تكتمل. يمكنك المحاولة مجدداً في أي وقت.',
        });
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (viewParam === 'privacy') {
        setPrivacyTermsInitialTab('privacy');
        setIsPrivacyTermsModalOpen(true);
      } else if (viewParam === 'terms') {
        setPrivacyTermsInitialTab('terms');
        setIsPrivacyTermsModalOpen(true);
      } else if (viewParam === 'courses') {
        setCurrentView('courses');
      } else if (viewParam === 'home') {
        setCurrentView('home');
        window.history.replaceState({}, '', '/');
      }
    } catch (e) {}
  }, [courses]);

  // === CLEAN URL ROUTER: RESOLVE PENDING DEEP LINKS & SYNC HISTORY STATE ===
  useEffect(() => {
    const targetId = pendingCourseId || selectedCourse?.id;
    if (!targetId || courses.length === 0) return;
    const matched = courses.find((c) => matchesUrlId(c.id, targetId));
    if (matched) {
      setSelectedCourse(matched);
      if (pendingCourseId) setPendingCourseId(null);
    }
  }, [courses, pendingCourseId]);

  useEffect(() => {
    if (!pendingTeacherId) return;
    if (students.length > 0) {
      const matched = students.find((s) => s.role === 'teacher' && matchesUrlId(s.id, pendingTeacherId));
      if (matched) {
        setSelectedTeacherForView(matched);
        setPendingTeacherId(null);
      } else if (!isCloudLoading) {
        setPendingTeacherId(null);
      }
    } else if (!isCloudLoading) {
      setPendingTeacherId(null);
    }
  }, [students, pendingTeacherId, isCloudLoading]);

  useEffect(() => {
    const handlePopState = () => {
      if (currentUserRef.current?.role === 'parent') {
        isPopStateNavRef.current = true;
        setSelectedCourse(null);
        setPendingCourseId(null);
        setActiveCourseMedia(null);
        setActiveExamRoute(null);
        setCurrentView('parent_portal');
        window.history.replaceState({}, '', '/parent-portal');
        return;
      }
      const parsed = parsePathnameToRoute(`${window.location.pathname}${window.location.search || ''}`);
      isPopStateNavRef.current = true;

      if (parsed.view === 'privacy' || parsed.view === 'terms') {
        setPrivacyTermsInitialTab(parsed.view === 'terms' ? 'terms' : 'privacy');
        setCurrentView(parsed.view);
        return;
      }

      if (parsed.courseId) {
        const matched = courses.find((c) => matchesUrlId(c.id, parsed.courseId));
        setSelectedCourse(matched || null);
        setPendingCourseId(matched ? null : parsed.courseId);
        if (parsed.tab === 'enroll') {
          setCourseInitialTab('enroll');
        } else if (parsed.tab === 'about') {
          setCourseInitialTab('about');
        } else {
          setCourseInitialTab('lessons');
        }
        setActiveCourseMedia(
          parsed.lessonId || parsed.videoId || parsed.fileId || parsed.examId
            ? {
                lessonId: parsed.lessonId,
                videoId: parsed.videoId,
                fileId: parsed.fileId,
                examId: parsed.examId,
              }
            : null
        );
      } else {
        setSelectedCourse(null);
        setPendingCourseId(null);
        setActiveCourseMedia(null);
      }

      if (parsed.teacherId) {
        const matchedT = students.find((s) => s.role === 'teacher' && matchesUrlId(s.id, parsed.teacherId));
        setSelectedTeacherForView(matchedT || null);
        setPendingTeacherId(matchedT ? null : parsed.teacherId);
      } else {
        setPendingTeacherId(null);
      }

      if (parsed.adminTab) {
        setAdminRequestedTab(parsed.adminTab);
      }

      if (parsed.view === 'teacher_dashboard') {
        setTeacherRequestedTab(parsed.teacherTab || 'home');
        setTeacherRequestedCourseId(parsed.courseId || null);
        setTeacherRequestedSubmissionId(parsed.submissionId || null);
        setTeacherRequestedStudentId(parsed.studentId || null);
      }

      if (parsed.view === 'exam_take' && parsed.examId) {
        setActiveExamRoute({
          courseId: parsed.courseId,
          lessonId: parsed.lessonId,
          examId: parsed.examId,
          reviewOnly: parsed.reviewOnly,
        });
      } else {
        setActiveExamRoute(null);
      }

      if (parsed.view === 'exam_review' && parsed.submissionId) {
        setActiveReviewSubmissionId(parsed.submissionId);
      } else if (parsed.view !== 'exam_review') {
        setActiveReviewSubmissionId(null);
      }

      if (parsed.view === 'live_studio' && parsed.sessionId) {
        setActiveLiveSessionId(parsed.sessionId);
        setLiveStudioNotFound(false);
        const stateSession = (event as PopStateEvent)?.state?.liveSession;
        if (stateSession && (stateSession.id === parsed.sessionId || stateSession.agoraChannel === parsed.sessionId)) {
          setActiveLiveStudioSession(stateSession);
        }
      } else if (parsed.view !== 'live_studio') {
        setActiveLiveSessionId(null);
        setLiveStudioNotFound(false);
      }

      if (parsed.view === 'login') {
        setAuthInitialMode(parsed.tab === 'parent' ? 'parent' : 'login');
      }

      setCurrentView(parsed.view);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [courses, students]);

  // Resolve standalone exam from local courses cache (across course.exams, lesson.exams, video.quiz)
  const resolveLocalExamFromCourses = (
    examId?: string | null,
    courseIdHint?: string | null
  ): { exam: CourseExam; course: Course } | null => {
    if (!examId) return null;
    const ordered = courseIdHint
      ? [
          ...courses.filter((c) => matchesUrlId(c.id, courseIdHint)),
          ...courses.filter((c) => !matchesUrlId(c.id, courseIdHint)),
        ]
      : courses;
    for (const c of ordered) {
      const direct = (c.exams || []).find((ex) => matchesUrlId(ex.id, examId));
      if (direct) return { exam: direct, course: c };
      for (const lesson of c.lessons || []) {
        const lex = (lesson.exams || []).find((ex) => matchesUrlId(ex.id, examId));
        if (lex) return { exam: lex, course: c };
        for (const vid of lesson.videos || []) {
          if (vid?.quiz && matchesUrlId(vid.quiz.id, examId)) {
            return { exam: vid.quiz, course: c };
          }
        }
      }
    }
    return null;
  };

  // Cold-refresh hydration for standalone /exam/:examId when exam is not yet in courses list
  useEffect(() => {
    if (currentView !== 'exam_take' || !activeExamRoute?.examId) {
      setRemoteExamState(null);
      return;
    }
    const localHit = resolveLocalExamFromCourses(activeExamRoute.examId, activeExamRoute.courseId);
    if (localHit) {
      setRemoteExamState(null);
      return;
    }
    if (!currentUser?.id) return;
    let active = true;
    const targetExamId = activeExamRoute.examId;
    const targetCourseId = activeExamRoute.courseId || '';
    setRemoteExamState({
      examId: targetExamId,
      loading: true,
      exam: null,
      courseId: targetCourseId,
      courseTitle: '',
      error: null,
    });
    (async () => {
      try {
        const headers = await getClientAuthHeaders();
        if (!active) return;
        if (!headers.Authorization) {
          setRemoteExamState({
            examId: targetExamId,
            loading: false,
            exam: null,
            courseId: targetCourseId,
            courseTitle: '',
            error: null,
          });
          return;
        }
        const res = await fetch(
          `/api/exams/${encodeURIComponent(targetExamId)}/attempts?courseId=${encodeURIComponent(targetCourseId)}`,
          { headers, signal: AbortSignal.timeout(12000) }
        );
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (!active) return;
        if (data?.success && data.exam) {
          setRemoteExamState({
            examId: targetExamId,
            loading: false,
            exam: data.exam as CourseExam,
            courseId: String(data.courseId || targetCourseId),
            courseTitle: String(data.courseTitle || ''),
            error: null,
          });
        } else if (data?.success && !data.exam && data.courseId) {
          setRemoteExamState({
            examId: targetExamId,
            loading: false,
            exam: null,
            courseId: String(data.courseId),
            courseTitle: String(data.courseTitle || ''),
            requiresEnrollment: true,
            error: null,
          });
        } else {
          setRemoteExamState({
            examId: targetExamId,
            loading: false,
            exam: null,
            courseId: targetCourseId,
            courseTitle: '',
            error: data?.error || null,
          });
        }
      } catch {
        if (active) {
          setRemoteExamState({
            examId: targetExamId,
            loading: false,
            exam: null,
            courseId: targetCourseId,
            courseTitle: '',
            error: 'تعذر تحميل الامتحان من الخادم.',
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [currentView, activeExamRoute?.examId, activeExamRoute?.courseId, currentUser?.id, courses]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Keep deep-linked course/video/file/exam or admin course URL intact while course list finishes hydrating
    if (
      (currentView === 'course_detail' ||
        currentView === 'exam_take' ||
        currentView === 'admin_course_lessons' ||
        currentView === 'admin_course_edit' ||
        currentView === 'admin_course_discount') &&
      ((pendingCourseId && !selectedCourse) || (currentView === 'exam_take' && isCloudLoading && !activeExamRoute?.examId))
    ) {
      return;
    }

    const nextPath = buildPathFromState({
      view: currentView,
      courseId:
        currentView === 'exam_take'
          ? activeExamRoute?.courseId || selectedCourse?.id || pendingCourseId
          : currentView === 'teacher_dashboard'
          ? teacherRequestedCourseId
          : selectedCourse?.id || pendingCourseId,
      examId: currentView === 'exam_take' ? activeExamRoute?.examId : null,
      submissionId:
        currentView === 'exam_review'
          ? activeReviewSubmissionId
          : currentView === 'teacher_dashboard'
          ? teacherRequestedSubmissionId
          : null,
      studentId: currentView === 'teacher_dashboard' ? teacherRequestedStudentId : null,
      sessionId: currentView === 'live_studio' ? activeLiveSessionId : null,
      reviewOnly: currentView === 'exam_take' ? Boolean(activeExamRoute?.reviewOnly) : false,
      media: currentView === 'course_detail' ? activeCourseMedia : null,
      teacherId: selectedTeacherForView?.id || pendingTeacherId,
      adminTab: currentView === 'admin' ? adminRequestedTab : null,
      teacherTab: currentView === 'teacher_dashboard' ? teacherRequestedTab || 'home' : null,
      tab:
        currentView === 'course_detail'
          ? courseInitialTab
          : currentView === 'login'
          ? authInitialMode === 'parent'
            ? 'parent'
            : 'student'
          : null,
    });

    const cleanPathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    const currentPath = `${cleanPathname}${window.location.search || ''}`;
    const [nextPathname, nextSearch] = nextPath.split('?');
    const normalizedNext = `${(nextPathname || '/').replace(/\/+$/, '') || '/'}${nextSearch ? `?${nextSearch}` : ''}`;

    if (
      currentView !== 'login' &&
      currentView !== 'signup' &&
      currentView !== 'privacy' &&
      currentView !== 'terms'
    ) {
      try {
        sessionStorage.setItem('al_motafalsifa_session_last_path', normalizedNext);
        localStorage.setItem('al_motafalsifa_last_visited_path', normalizedNext);
      } catch {}
    }

    if (isPopStateNavRef.current) {
      isPopStateNavRef.current = false;
      if (currentPath !== normalizedNext) {
        window.history.replaceState({}, '', normalizedNext);
      }
      return;
    }

    if (currentPath !== normalizedNext) {
      window.history.pushState({}, '', normalizedNext);
    }
  }, [
    currentView,
    selectedCourse?.id,
    pendingCourseId,
    activeCourseMedia?.lessonId,
    activeCourseMedia?.videoId,
    activeCourseMedia?.fileId,
    activeCourseMedia?.examId,
    activeExamRoute?.examId,
    activeExamRoute?.courseId,
    activeExamRoute?.reviewOnly,
    activeReviewSubmissionId,
    activeLiveSessionId,
    selectedTeacherForView?.id,
    pendingTeacherId,
    adminRequestedTab,
    teacherRequestedTab,
    teacherRequestedCourseId,
    teacherRequestedSubmissionId,
    teacherRequestedStudentId,
    courseInitialTab,
    authInitialMode,
    isCloudLoading,
  ]);

  // Load live studio session when navigating directly to /live/:sessionId
  useEffect(() => {
    if (currentView !== 'live_studio' || !activeLiveSessionId) return;

    // 1. Reuse session already matching this route
    if (activeLiveStudioSession?.id === activeLiveSessionId || activeLiveStudioSession?.agoraChannel === activeLiveSessionId) {
      setLiveStudioNotFound(false);
      setIsLoadingLiveStudioSession(false);
      return;
    }

    // 2. Reuse session passed through history.state (instant navigation from hub / course)
    try {
      const stateSession = window.history.state?.liveSession;
      if (stateSession && (stateSession.id === activeLiveSessionId || stateSession.agoraChannel === activeLiveSessionId)) {
        setActiveLiveStudioSession(stateSession);
        setLiveStudioNotFound(false);
        setIsLoadingLiveStudioSession(false);
        return;
      }
    } catch {}

    let isMounted = true;
    setIsLoadingLiveStudioSession(true);
    setLiveStudioNotFound(false);

    (async () => {
      try {
        const headers = await getClientAuthHeaders();
        const res = await fetch(`/api/live/sessions?id=${encodeURIComponent(activeLiveSessionId)}`, {
          headers,
          signal: AbortSignal.timeout(10000),
        }).catch(() => null);
        const data = await res?.json().catch(() => null);
        const found =
          (data?.sessions || []).find(
            (s: any) => s.id === activeLiveSessionId || s.agoraChannel === activeLiveSessionId
          ) ||
          (data?.session &&
          (data.session.id === activeLiveSessionId || data.session.agoraChannel === activeLiveSessionId)
            ? data.session
            : null);

        if (!isMounted) return;
        if (found) {
          setActiveLiveStudioSession(found);
          setLiveStudioNotFound(false);
          return;
        }

        // 3. Try resolving an inline Agora live video from loaded courses so courseId is real
        for (const c of courses) {
          for (const l of c.lessons || []) {
            for (const v of l.videos || []) {
              const rawUrl = String((v as any).originalUrl || v.url || '');
              const ch = (
                v.agoraChannel ||
                (rawUrl.startsWith('agora://') ? rawUrl.replace(/^agora:\/\//, '') : '')
              ).trim();
              if (
                v.liveSessionId === activeLiveSessionId ||
                ch === activeLiveSessionId ||
                `live_${c.id}_${v.id}` === activeLiveSessionId
              ) {
                setActiveLiveStudioSession({
                  id: activeLiveSessionId,
                  courseId: c.id,
                  courseTitle: c.title,
                  lessonVideoId: v.id,
                  title: v.title || c.title,
                  description: v.description || '',
                  teacherId: c.instructorId || 'teacher',
                  teacherName: c.teacherName || c.instructor || 'المعلمة',
                  agoraChannel: (ch || activeLiveSessionId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60),
                  status: 'live',
                  scheduledAt: v.liveScheduledAt || new Date().toISOString(),
                  durationMinutes: 90,
                  materials: [],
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
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                });
                setLiveStudioNotFound(false);
                return;
              }
            }
          }
        }

        setLiveStudioNotFound(true);
      } catch {
        if (isMounted) setLiveStudioNotFound(true);
      } finally {
        if (isMounted) setIsLoadingLiveStudioSession(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [currentView, activeLiveSessionId, activeLiveStudioSession?.id, activeLiveStudioSession?.agoraChannel, courses]);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {}
    return 'light';
  });

  // === CLOUD STATUS LISTENER ===
  useEffect(() => {
    const handleStatus = (e: any) => {
      if (e.detail) setCloudStatus(e.detail);
    };
    window.addEventListener('al_motafalsifa_cloud_status', handleStatus);
    return () => window.removeEventListener('al_motafalsifa_cloud_status', handleStatus);
  }, []);

  const isLoggingOutRef = useRef<boolean>(false);
  const concurrentLogoutCheckInFlightRef = useRef<boolean>(false);

  // Helper to force logout immediately when another device logs into the same student account
  const triggerConcurrentDeviceLogout = (customMessage?: string, options?: { forceImmediate?: boolean }) => {
    if (isLoggingOutRef.current) return;
    const activeMe = currentUserRef.current;
    // Enforce strictly on student accounts
    if (!activeMe || activeMe.role !== 'student') return;

    // Brief grace window immediately after login so in-flight pre-login requests
    // don't race against the brand-new session establishment.
    try {
      const loginTs = Number(localStorage.getItem('al_motafalsifa_session_login_ts') || '0');
      if (loginTs && Date.now() - loginTs < 2500) {
        console.warn('[Single-Session Guard] Ignoring stale eviction during new-session establishment.');
        return;
      }
    } catch {}

    // When Supabase Realtime directly delivered a different active session token
    // from public.platform_users, evict immediately without waiting on an extra API call
    // that could fail or hang in preview/edge environments.
    if (options?.forceImmediate) {
      setSessionConflictNotice(customMessage || 'تم تسجيل الدخول من جهاز آخر');
      void performLogout('login', { remoteCleanup: false });
      return;
    }

    if (concurrentLogoutCheckInFlightRef.current) return;
    concurrentLogoutCheckInFlightRef.current = true;

    void (async () => {
      try {
        const localSessionId =
          getSessionToken() ||
          activeMe.current_session_token ||
          activeMe.activeSessionId ||
          '';
        const authHeaders = await getClientAuthHeaders();
        if (!authHeaders.Authorization || !localSessionId) return;

        const fp = getStableBrowserFingerprint();
        const checkUrl = `/api/auth/check-session/${encodeURIComponent(activeMe.id)}?phone=${encodeURIComponent(activeMe.phone || '')}&email=${encodeURIComponent(activeMe.email || '')}&sessionId=${encodeURIComponent(localSessionId)}&role=${encodeURIComponent(activeMe.role || '')}&fingerprint=${encodeURIComponent(fp)}`;
        let verifyRes = await fetch(checkUrl, { headers: authHeaders }).catch(() => null);

        if (!verifyRes) return;

        let verifyData = await verifyRes.json().catch(() => null);
        if (verifyRes.ok) {
          const authoritativeToken = verifyData?.current_session_token || verifyData?.activeSessionId || '';
          if (authoritativeToken && authoritativeToken === localSessionId && !verifyData?.sessionKilled) {
            return;
          }
          if (!authoritativeToken && !verifyData?.sessionKilled) {
            return;
          }
        }

        let confirmedEviction =
          verifyRes.status === 401 &&
          Boolean(
            verifyData?.forceLogout ||
              verifyData?.sessionKilled ||
              verifyData?.code === 'FORCE_LOGOUT'
          );

        // On Cloudflare Pages, signing in on Phone #2 also revokes Phone #1's Supabase JWT via scope=others,
        // causing verifyAuthUser to return 401 before reaching check-session. Attempt a forced refresh once;
        // if refresh fails or retry still returns 401, treat it as a confirmed session eviction.
        if (verifyRes.status === 401 && !confirmedEviction) {
          const refreshedTok = await getClientAuthToken(true).catch(() => null);
          if (!refreshedTok) {
            confirmedEviction = true;
          } else {
            verifyRes = await fetch(checkUrl, {
              headers: {
                ...authHeaders,
                Authorization: `Bearer ${refreshedTok}`,
              },
            }).catch(() => null);
            if (verifyRes && verifyRes.ok) {
              const retryData = await verifyRes.json().catch(() => null);
              const authTok = retryData?.current_session_token || retryData?.activeSessionId || '';
              if (authTok && authTok === localSessionId && !retryData?.sessionKilled) {
                return;
              }
              if (retryData?.sessionKilled || (authTok && authTok !== localSessionId)) {
                confirmedEviction = true;
              }
            } else if (verifyRes && verifyRes.status === 401) {
              confirmedEviction = true;
            }
          }
        }

        if (!confirmedEviction) return;

        if (isLoggingOutRef.current || currentUserRef.current?.id !== activeMe.id) return;
        setSessionConflictNotice(customMessage || 'تم تسجيل الدخول من جهاز آخر');
        await performLogout('login', { remoteCleanup: false });
      } finally {
        concurrentLogoutCheckInFlightRef.current = false;
      }
    })();
  };

  const triggerConcurrentLogoutRef = useRef(triggerConcurrentDeviceLogout);
  triggerConcurrentLogoutRef.current = triggerConcurrentDeviceLogout;

  // Install global fetch interceptor + real-time WebSocket/SSE eviction listener
  useEffect(() => {
    installSessionFetchInterceptor((msg) => {
      triggerConcurrentLogoutRef.current(msg || 'تم تسجيل الدخول من جهاز آخر');
    });

    const handleSessionExpired = () => {
      if (isLoggingOutRef.current || !currentUserRef.current) return;
      // Silently attempt background token refresh without disrupting active browsing with an alarm banner.
      // Single-device eviction is already enforced strictly via FORCE_LOGOUT.
      void getClientAuthToken(true).catch(() => null);
      setSessionExpiredNotice(null);
    };
    window.addEventListener('al_motafalsifa_session_expired', handleSessionExpired);
    return () => {
      window.removeEventListener('al_motafalsifa_session_expired', handleSessionExpired);
    };
  }, []);

  // Background monitor: poll /api/notifications + live sessions & scheduled live broadcast arrivals -> send phone notifications
  useEffect(() => {
    if (!currentUser?.id) return;
    let cancelled = false;
    const seenNotifIds = new Set<string>(getSavedNotifications().map((n) => n.id));

    const checkLiveBroadcastsAndNotifications = async () => {
      if (cancelled) return;
      const activeUser = currentUserRef.current;
      if (!activeUser?.id) return;
      const myIds = new Set([activeUser.id, activeUser.uid].filter(Boolean).map(String));
      const enrolledIds = new Set(
        Array.from(
          new Set([
            ...(activeUser.enrolledCourseIds || []),
            ...getStudentEnrolledCourses(activeUser.id),
          ])
        ).map(String)
      );
      const isStaff = activeUser.role === 'admin' || activeUser.role === 'teacher' || activeUser.role === 'assistant';
      const allCourses = coursesRef.current || [];

      try {
        const headers = await getClientAuthHeaders();
        const notifRes = await fetch('/api/notifications', { headers }).catch(() => null);
        if (notifRes && notifRes.ok) {
          const notifJson = await notifRes.json().catch(() => null);
          if (!cancelled && Array.isArray(notifJson?.notifications)) {
            const delIds = getDeletedNotificationIds();
            const incoming = notifJson.notifications.filter((n: any) => n && n.id && !delIds.includes(n.id));
            const currentLocal = getSavedNotifications();
            const currentMap = new Map(currentLocal.map((n) => [n.id, n]));
            const merged = incoming.map((n: any) => {
              const prev = currentMap.get(n.id);
              return prev ? { ...n, read: prev.read, readByUserIds: n.readByUserIds || prev.readByUserIds } : n;
            });
            for (const old of currentLocal) {
              if (!merged.some((m: any) => m.id === old.id)) merged.push(old);
            }
            saveNotifications(merged.slice(0, 500));

            const freshForMe = incoming.find(
              (n: any) =>
                !seenNotifIds.has(n.id) &&
                (!Array.isArray(n.recipientUserIds) ||
                  n.recipientUserIds.length === 0 ||
                  n.recipientUserIds.some((rid: any) => myIds.has(String(rid))))
            );
            incoming.forEach((n: any) => seenNotifIds.add(n.id));
            if (freshForMe) {
              await notifyLiveLectureOnce(`notif_${freshForMe.id}`, {
                title: freshForMe.title,
                body: freshForMe.message,
                tag: freshForMe.id,
                url: freshForMe.courseId ? `/course/${freshForMe.courseId}` : '/',
                requireInteraction: true,
              });
              if (freshForMe.courseId) {
                setActiveLiveAlert({
                  id: freshForMe.id,
                  courseId: String(freshForMe.courseId),
                  title: freshForMe.title,
                  message: freshForMe.message,
                });
              }
            }
          }
        }
      } catch {}

      try {
        const liveCourses = allCourses.filter(
          (c) =>
            c &&
            (c.deliveryMode === 'live' ||
              (c.lessons || []).some((l) =>
                (l.videos || []).some(
                  (v) => v?.sourceType === 'agora' || String(v?.url || '').startsWith('agora://')
                )
              )) &&
            (isStaff || c.price === 0 || enrolledIds.has(String(c.id)))
        );

        // Check server LiveClassSessions: ONLY notify students if the teacher explicitly started the broadcast (s.status === 'live')
        if (liveCourses.length > 0) {
          const headers = await getClientAuthHeaders();
          const res = await fetch('/api/live/sessions', { headers }).catch(() => null);
          if (res && res.ok) {
            const payload = await res.json().catch(() => null);
            const sessionsList = Array.isArray(payload?.sessions) ? payload.sessions : [];
            for (const s of sessionsList) {
              if (!s || s.status !== 'live') continue;
              const targetCourse = allCourses.find((c) => String(c.id) === String(s.courseId));
              const isEnrolledCourse =
                isStaff ||
                enrolledIds.has(String(s.courseId)) ||
                Number(targetCourse?.price || 0) === 0;
              if (!isEnrolledCourse) continue;
              const key = `session_live_${s.id}_started_${s.updatedAt || 'now'}`;
              const triggered = await notifyLiveLectureOnce(key, {
                title: `🔴 بدأت المعلمة المحاضرة المباشرة الآن: ${s.title}`,
                body: `اضغط لفتح البث المباشر لكورس ${s.courseTitle || ''} والانضمام إلى القاعة التفاعلية الآن.`,
                url: `/live/${encodeURIComponent(s.id)}`,
                requireInteraction: true,
              });
              if (triggered) {
                setActiveLiveAlert({
                  id: key,
                  courseId: String(s.courseId),
                  sessionId: String(s.id),
                  title: `بدأت المعلمة المحاضرة المباشرة: ${s.title}`,
                  message: `${s.courseTitle || 'كورس مباشر'} — اضغط للدخول الآن ومشاهدة السبورة والملفات المباشرة`,
                });
              }
            }
          }
        }
      } catch {}
    };

    const initialTimer = setTimeout(() => {
      void checkLiveBroadcastsAndNotifications();
    }, 2500);
    const interval = setInterval(() => {
      void checkLiveBroadcastsAndNotifications();
    }, 20000);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [currentUser?.id, currentUser?.role, (currentUser?.enrolledCourseIds || []).join(',')]);

  useEffect(() => {
    if (!currentUser?.id || currentUser.role !== 'student') return;
    const token =
      getSessionToken() ||
      currentUser.current_session_token ||
      currentUser.activeSessionId ||
      '';
    if (!token) return;

    const unsubWs = connectRealtimeSessionWatcher({
      userId: currentUser.id,
      phone: currentUser.phone,
      sessionToken: token,
      onForceLogout: (msg) => {
        triggerConcurrentLogoutRef.current(msg || 'تم تسجيل الدخول من جهاز آخر');
      },
    });

    const unsubSupabaseSession = subscribeToOwnSessionChanges({
      userId: currentUser.id,
      authUid: currentUser.uid,
      onSessionChanged: (incomingSessionId, lastLogoutAt) => {
        if (isLoggingOutRef.current) return;
        const activeMe = currentUserRef.current;
        if (!activeMe || activeMe.role !== 'student') return;
        const localTok =
          getSessionToken() || activeMe.current_session_token || activeMe.activeSessionId || '';
        const loginTs = Number(localStorage.getItem('al_motafalsifa_session_login_ts') || '0');
        const pastGrace = !loginTs || Date.now() - loginTs > 2500;
        if (!pastGrace || !localTok) return;

        if (incomingSessionId && incomingSessionId !== localTok) {
          triggerConcurrentLogoutRef.current('تم تسجيل الدخول من جهاز آخر', { forceImmediate: true });
          return;
        }
        if (!incomingSessionId && lastLogoutAt) {
          const logoutTs = Date.parse(lastLogoutAt) || 0;
          const myLoginTs = activeMe.lastLoginAt ? Date.parse(String(activeMe.lastLoginAt)) || loginTs : loginTs;
          if (logoutTs && logoutTs > myLoginTs) {
            triggerConcurrentLogoutRef.current('تم إنهاء الجلسة من جهاز آخر أو من الإدارة.', { forceImmediate: true });
          }
        }
      },
    });

    return () => {
      unsubWs();
      unsubSupabaseSession();
    };
  }, [currentUser?.id, currentUser?.uid, currentUser?.role, currentUser?.current_session_token, currentUser?.activeSessionId]);

  // === SUPABASE AUTH & PROFILE SYNC LISTENER ===
  useEffect(() => {
    let unsub = () => {};
    const attachAuthListener = () => {
      try { unsub(); } catch {}
      if (!isSupabaseConfigured()) {
        unsub = () => {};
        return;
      }
      unsub = subscribeToSupabaseAuthChanges((sbUser) => {
        if (isLoggingOutRef.current) return;
        const currentMe = currentUserRef.current;
        const loginTs = Number(localStorage.getItem('al_motafalsifa_session_login_ts') || '0');
        const inLoginGraceWindow = Boolean(loginTs && Date.now() - loginTs < 2500);
        if (!sbUser) {
          if (currentMe && currentMe.role === 'student' && !inLoginGraceWindow && !getSavedServerAuthToken()) {
            triggerConcurrentLogoutRef.current('تم تسجيل الدخول من جهاز آخر أو انتهت الجلسة.');
          }
          return;
        }
        if (sbUser) {
          const localTok = getSessionToken() || currentMe?.current_session_token || currentMe?.activeSessionId || '';
          const incomingTok = sbUser.current_session_token || sbUser.activeSessionId || '';
          if (
            currentMe &&
            currentMe.role === 'student' &&
            !inLoginGraceWindow &&
            localTok &&
            incomingTok &&
            incomingTok !== localTok
          ) {
            triggerConcurrentLogoutRef.current('تم تسجيل الدخول من جهاز آخر', { forceImmediate: true });
            return;
          }
          const sbTs = sbUser.updatedAt ? Date.parse(sbUser.updatedAt) || 0 : 0;
          const meTs = currentMe?.updatedAt ? Date.parse(currentMe.updatedAt) || 0 : 0;
          const keepLocalDeviceFields = Boolean(currentMe && (inLoginGraceWindow || meTs >= sbTs));
          const mergedIncoming: User = currentMe
            ? {
                ...sbUser,
                id: currentMe.id || sbUser.id,
                uid: sbUser.uid || currentMe.uid || currentMe.id,
                name: resolvePreferredPersonName(sbUser, currentMe) || currentMe.name || sbUser.name,
                firstName: sbUser.firstName || currentMe.firstName,
                secondName: sbUser.secondName || currentMe.secondName,
                thirdName: sbUser.thirdName || currentMe.thirdName,
                lastName: sbUser.lastName || currentMe.lastName,
                current_session_token: localTok || sbUser.current_session_token,
                activeSessionId: localTok || sbUser.activeSessionId,
                device_fingerprint: currentMe.device_fingerprint || sbUser.device_fingerprint,
                ...(keepLocalDeviceFields
                  ? {
                      currentDeviceId: currentMe.currentDeviceId || sbUser.currentDeviceId,
                      currentDeviceName: currentMe.currentDeviceName || sbUser.currentDeviceName,
                      isOnline: currentMe.isOnline ?? sbUser.isOnline,
                      lastLoginAt: currentMe.lastLoginAt || sbUser.lastLoginAt,
                      lastActiveAt: currentMe.lastActiveAt || sbUser.lastActiveAt,
                      lastSeenAt: currentMe.lastSeenAt || sbUser.lastSeenAt,
                      updatedAt: currentMe.updatedAt || sbUser.updatedAt,
                    }
                  : {}),
              }
            : sbUser;
          const previousStatus = currentUserRef.current?.status;
          const verified = ensureUserPrivileges(mergedIncoming);
          setCurrentUser(verified);
          saveCurrentUser(verified);

          if (verified.status === 'active' && previousStatus && previousStatus !== 'active') {
            playNotificationSound();
            const targetDashboard = getMainDashboardView(verified);
            setCurrentView(targetDashboard);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            setAccountActivatedNotice({
              show: true,
              message: `تم اعتماد وتفعيل حسابك بنجاح (${verified.name || 'مرحباً بك'})! تم التوجيه للوحة التحكم.`,
              targetView: targetDashboard,
            });
          }
        }
      });
    };

    attachAuthListener();
    window.addEventListener('al_motafalsifa_supabase_configured', attachAuthListener);
    return () => {
      window.removeEventListener('al_motafalsifa_supabase_configured', attachAuthListener);
      unsub();
    };
  }, []);

  // === IDLE PREFETCH FOR HEAVY STAFF DASHBOARD CHUNKS ===
  useEffect(() => {
    if (!currentUser) return;
    const lower = String(currentUser.email || '').trim().toLowerCase();
    const isStaffAdmin =
      currentUser.role === 'admin' || lower === 'hos098sam@gmail.com' || lower === 'ho1029ssam@gmail.com';
    const isStaffTeacher = !isStaffAdmin && (currentUser.role === 'teacher' || lower === 'almtflsft@gmail.com');
    const isStaffAssistant =
      currentUser.role === 'assistant' || currentUser.isAssistant || Boolean(currentUser.assistantSpecialty);
    if (!isStaffAdmin && !isStaffTeacher && !isStaffAssistant) return;

    const prefetch = () => {
      if (isStaffAdmin) {
        void loadAdminDashboard().catch(() => {});
        void loadAdminCoursePages().catch(() => {});
        void loadCourseLessonManagerModal().catch(() => {});
      } else if (isStaffTeacher) {
        void loadTeacherPermissionsDashboard().catch(() => {});
        void loadCourseLessonManagerModal().catch(() => {});
        void loadTeacherAddCoursePage().catch(() => {});
        void loadTeacherStudentsPage().catch(() => {});
        void loadTeacherStudentProgressPage().catch(() => {});
        void loadTeacherEssayGradingPage().catch(() => {});
      } else if (isStaffAssistant) {
        void loadAssistantWorkspaceView().catch(() => {});
      }
    };
    const win = window as any;
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(prefetch, 250);
    return () => clearTimeout(timer);
  }, [currentUser?.id, currentUser?.role, currentUser?.email, currentUser?.isAssistant, currentUser?.assistantSpecialty]);

  // === ON-DEMAND SINGLE-COURSE & STAFF FULL HYDRATION ===
  const enrolledCoursesKey = (currentUser?.enrolledCourseIds || []).join(',');
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const isCourseScopedView =
      currentView === 'course_detail' ||
      currentView === 'exam_take' ||
      currentView === 'admin_course_lessons' ||
      currentView === 'admin_course_edit' ||
      currentView === 'admin_course_discount';
    if (!isCourseScopedView) {
      setIsSelectedCourseHydrating(false);
      return;
    }
    const rawTargetId = selectedCourse?.id || activeExamRoute?.courseId || pendingCourseId || '';
    if (!rawTargetId) return;
    const matchedCourse = coursesRef.current.find((c) => matchesUrlId(c.id, rawTargetId));
    const resolvedId = matchedCourse?.id || rawTargetId;
    const needsSummaryHydration = Boolean(!matchedCourse || matchedCourse._isCatalogSummary || selectedCourse?._isCatalogSummary);
    const hydrationKey = `${resolvedId}:${currentUser?.id || 'anon'}:${enrolledCoursesKey}`;
    if (!needsSummaryHydration && hydratedCourseKeysRef.current.has(hydrationKey)) {
      setIsSelectedCourseHydrating(false);
      return;
    }
    let cancelled = false;
    if (needsSummaryHydration) setIsSelectedCourseHydrating(true);
    loadSingleCourseFromSupabase(resolvedId, { includeProtectedMedia: Boolean(currentUser?.id) })
      .then((fullCourse) => {
        if (cancelled || !fullCourse) return;
        hydratedCourseKeysRef.current.add(hydrationKey);
        setCourses((prev) => mergeCourses(prev, [fullCourse]));
        setSelectedCourse((prev) => {
          if (!prev || matchesUrlId(prev.id, fullCourse.id)) {
            return prev ? mergeCourses([prev], [fullCourse])[0] || fullCourse : fullCourse;
          }
          return prev;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsSelectedCourseHydrating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    currentView,
    selectedCourse?.id,
    pendingCourseId,
    activeExamRoute?.courseId,
    currentUser?.id,
    currentUser?.role,
    enrolledCoursesKey,
  ]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !currentUser?.id) return;
    const isStaffDashboardView =
      currentView === 'admin' ||
      currentView === 'admin_course_add' ||
      currentView === 'teacher_dashboard' ||
      currentView === 'teacher_add_course' ||
      currentView === 'teacher_students' ||
      currentView === 'teacher_progress' ||
      currentView === 'teacher_grading' ||
      currentView === 'assistant_workspace';
    if (!isStaffDashboardView) return;
    if (!coursesRef.current.some((c) => c._isCatalogSummary) && coursesRef.current.length > 0) return;
    let cancelled = false;
    loadCoursesFromSupabase({ includeProtectedMedia: true })
      .then((sbCourses) => {
        if (cancelled || !Array.isArray(sbCourses) || sbCourses.length === 0) return;
        setCourses((prev) => mergeCourses(prev, sbCourses));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentView, currentUser?.id, currentUser?.role]);

  // === SUPABASE CLOUD SYNC & REALTIME SUBSCRIPTION ===
  useEffect(() => {
    let isMounted = true;
    let unsubscribeRealtime = () => {};

    const knownNotifIds = new Set<string>();
    try {
      getSavedNotifications().forEach((n) => knownNotifIds.add(n.id));
    } catch {}

    const attachRealtime = () => {
      try { unsubscribeRealtime(); } catch {}
      unsubscribeRealtime = subscribeToCloudRealtime({
        onCourses: (newCourses) => {
          if (!isMounted) return;
          setCourses((prev) => mergeCourses(prev, newCourses));
          setSelectedCourse((prevSel) => {
            if (!prevSel) return prevSel;
            if (getDeletedCourseIds().includes(prevSel.id)) return null;
            const incomingMatch = newCourses.find((c) => c.id === prevSel.id);
            return incomingMatch ? mergeCourses([prevSel], [incomingMatch])[0] || incomingMatch : prevSel;
          });
        },
        onUsers: (newUsers) => {
          if (isMounted) {
            setStudents((prev) => mergeUsers(prev, newUsers));
            const currentMe = currentUserRef.current;
            if (currentMe) {
              const normalizePhoneDigits = (p?: string) => {
                const d = String(p || '').replace(/\D/g, '');
                if (d.startsWith('20') && d.length >= 12) return '0' + d.slice(2);
                return d;
              };
              const myPhone = normalizePhoneDigits(currentMe.phone);
              const fresh = newUsers.find(
                (u) =>
                  u.id === currentMe.id ||
                  u.uid === currentMe.id ||
                  (myPhone.length >= 10 && normalizePhoneDigits(u.phone) === myPhone)
              );
              if (fresh) {
                const localTok = getSessionToken() || currentMe.current_session_token || currentMe.activeSessionId || '';
                const incomingTok = String(fresh.current_session_token || fresh.activeSessionId || '').trim();
                const loginTs = Number(localStorage.getItem('al_motafalsifa_session_login_ts') || '0');
                const pastGrace = !loginTs || Date.now() - loginTs > 2500;
                const freshLogoutTs = fresh.lastLogoutAt ? Date.parse(String(fresh.lastLogoutAt)) || 0 : 0;
                const myLoginTs = currentMe.lastLoginAt ? Date.parse(String(currentMe.lastLoginAt)) || 0 : loginTs;
                if (
                  currentMe.role === 'student' &&
                  pastGrace &&
                  localTok &&
                  ((incomingTok && incomingTok !== localTok) || (!incomingTok && freshLogoutTs && freshLogoutTs > myLoginTs))
                ) {
                  triggerConcurrentLogoutRef.current('تم تسجيل الدخول من جهاز آخر', { forceImmediate: true });
                  return;
                }
                const previousStatus = currentMe.status;
                const freshUser: User = ensureUserPrivileges({
                  ...currentMe,
                  ...fresh,
                  activeSessionId: currentMe.activeSessionId || fresh.activeSessionId,
                  current_session_token: currentMe.current_session_token || fresh.current_session_token,
                });
                setCurrentUser(freshUser);
                saveCurrentUser(freshUser);

                if (freshUser.status === 'active' && previousStatus !== 'active') {
                  console.info('🎉 تم تفعيل الحساب من قِبل الإدارة! توجيه فوري للوحة التحكم الرئيسية...');
                  playNotificationSound();
                  const targetDashboard = getMainDashboardView(freshUser);
                  setCurrentView(targetDashboard);
                  window.scrollTo({ top: 0, behavior: 'smooth' });

                  setAccountActivatedNotice({
                    show: true,
                    message: `تم اعتماد تفعيل الحساب من السحابة بنجاح! تم التوجيه للوحة التحكم.`,
                    targetView: targetDashboard,
                  });
                }
              }
            }
          }
        },
        onSettings: (newSettings) => {
          if (isMounted) setPlatformSettings(newSettings);
        },
        onNotifications: (newNotifs) => {
          if (!isMounted) return;
          const activeUser = currentUserRef.current;
          const activeIds = new Set([activeUser?.id, activeUser?.uid].filter(Boolean).map(String));
          const brandNew = newNotifs.find(
            (n) => !knownNotifIds.has(n.id) &&
              (!Array.isArray(n.recipientUserIds) || n.recipientUserIds.some((id) => activeIds.has(String(id))))
          );
          if (brandNew) {
            playNotificationSound();
            void showDeviceNotification({
              title: brandNew.title,
              body: brandNew.message,
              tag: brandNew.id,
              url: brandNew.courseId ? `/course/${brandNew.courseId}` : '/',
              requireInteraction: true,
            });
            if (brandNew.courseId) {
              setActiveLiveAlert({
                id: brandNew.id,
                courseId: String(brandNew.courseId),
                title: brandNew.title,
                message: brandNew.message,
              });
            }
          }
          newNotifs.forEach((n) => knownNotifIds.add(n.id));
        },
      });
    };

    const syncFromCloud = async () => {
      await initSupabaseConfigFromServer().catch(() => false);
      if (!isMounted) return;

      const isSb = isSupabaseConfigured();
      // Phase 1: Fast essential catalog (lightweight metadata, settings, public teachers) with strict 4s timeout
      try {
        const essential = await loadEssentialCatalogFromCloud();
        if (isMounted && essential) {
          if (Array.isArray(essential.courses) && (isSb || essential.courses.length > 0)) {
            setCourses((prev) => mergeCourses(prev, essential.courses!));
          }
          if (Array.isArray(essential.teachers) && essential.teachers.length > 0) {
            setStudents((prev) => mergeUsers(prev, essential.teachers!));
          }
          if (essential.settings) {
            setPlatformSettings(essential.settings);
          }
        }
      } catch (e) {
        console.error("Essential catalog sync error", e);
      } finally {
        if (isMounted) setIsCloudLoading(false);
      }

      if (!isMounted) return;
      attachRealtime();

      // Phase 2: Silent background hydration without blocking initial UI (full heavy payload only for staff/dashboards)
      const activeUser = currentUserRef.current;
      const lowerEmail = String(activeUser?.email || '').trim().toLowerCase();
      const isStaffUser = Boolean(
        activeUser &&
          (activeUser.role === 'admin' ||
            activeUser.role === 'teacher' ||
            activeUser.role === 'assistant' ||
            activeUser.isAssistant ||
            lowerEmail === 'hos098sam@gmail.com' ||
            lowerEmail === 'ho1029ssam@gmail.com' ||
            lowerEmail === 'almtflsft@gmail.com')
      );
      const activeView = currentViewRef.current;
      const isPrivView =
        activeView === 'admin' ||
        activeView === 'admin_course_add' ||
        activeView === 'admin_course_lessons' ||
        activeView === 'admin_course_edit' ||
        activeView === 'admin_course_discount' ||
        activeView === 'teacher_dashboard' ||
        activeView === 'teacher_add_course' ||
        activeView === 'teacher_students' ||
        activeView === 'teacher_progress' ||
        activeView === 'teacher_grading' ||
        activeView === 'assistant_workspace';
      const needsHeavy = isStaffUser || isPrivView;

      if (activeUser?.id || needsHeavy || !isSb) {
        void loadAllFromCloud({ fullCourses: needsHeavy, includeHeavy: needsHeavy })
          .then((data) => {
            if (!isMounted || !data) return;
            if (Array.isArray(data.courses)) {
              if (isSb) {
                setCourses((prev) => {
                  const prevById = new Map(prev.map((c) => [c.id, c]));
                  return data.courses!.map((incoming) => {
                    const existing = prevById.get(incoming.id);
                    return existing ? mergeCourses([existing], [incoming])[0] || incoming : incoming;
                  });
                });
              } else if (data.courses.length > 0) {
                setCourses((prev) => mergeCourses(prev, data.courses!));
              }
            }
            if (Array.isArray(data.users) && data.users.length > 0) {
              setStudents((prev) => mergeUsers(prev, data.users!));
            }
            if (data.settings) {
              setPlatformSettings(data.settings);
            }
          })
          .catch(() => {});
      }
    };

    syncFromCloud();
    const safetyTimer = setTimeout(() => {
      if (isMounted) setIsCloudLoading(false);
    }, DEFAULT_READ_TIMEOUT_MS);

    const handleConfigured = () => {
      syncFromCloud();
    };
    window.addEventListener('al_motafalsifa_supabase_configured', handleConfigured);

    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
      window.removeEventListener('al_motafalsifa_supabase_configured', handleConfigured);
      unsubscribeRealtime();
    };
  }, []);

  const lowerCurrentEmail = String(currentUser?.email || '').trim().toLowerCase();
  const isAdminUser =
    currentUser?.role === 'admin' ||
    lowerCurrentEmail === 'hos098sam@gmail.com' ||
    lowerCurrentEmail === 'ho1029ssam@gmail.com';
  const isTeacherUser =
    !isAdminUser &&
    (currentUser?.role === 'teacher' || lowerCurrentEmail === 'almtflsft@gmail.com');
  const isParentUser = currentUser?.role === 'parent';

  useEffect(() => {
    if (isParentUser && currentView !== 'parent_portal') {
      setSelectedCourse(null);
      setPendingCourseId(null);
      setActiveCourseMedia(null);
      setSelectedTeacherForView(null);
      setPendingTeacherId(null);
      setActiveExamRoute(null);
      setActiveReviewSubmissionId(null);
      setIsHomeVisualEditorOpen(false);
      setCurrentView('parent_portal');
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/parent-portal');
      }
      return;
    }
    if (isAdminUser && currentView === 'my_courses') {
      setIsHomeVisualEditorOpen(false);
      setCurrentView('admin');
    } else if (isTeacherUser && currentView === 'my_courses') {
      setCurrentView('teacher_dashboard');
    }
  }, [isParentUser, isAdminUser, isTeacherUser, currentView]);

  useEffect(() => {
    const cloudCustom = platformSettings?.customTheme;
    const cloudSig = JSON.stringify({
      enabled: Boolean(cloudCustom?.enabled),
      primaryColor: cloudCustom?.primaryColor || '',
      bgColor: cloudCustom?.bgColor || '',
      textColor: cloudCustom?.textColor || '',
      defaultMode: cloudCustom?.defaultMode || '',
      updatedAt: cloudCustom?.updatedAt || 0,
    });

    let lastSeenSig = '';
    let hasLocalOverride = false;
    try {
      lastSeenSig = localStorage.getItem('sozan_last_cloud_theme_sig') || '';
      hasLocalOverride = localStorage.getItem('sozan_user_theme_override') === 'true';
    } catch {}

    const cloudChanged = cloudSig !== lastSeenSig;

    if (cloudChanged) {
      try {
        localStorage.setItem('sozan_last_cloud_theme_sig', cloudSig);
        localStorage.removeItem('sozan_user_theme_override');
      } catch {}
      hasLocalOverride = false;
    }

    if (hasLocalOverride) return;

    if (cloudCustom) {
      if (cloudCustom.enabled && cloudCustom.bgColor) {
        const applied = applyPlatformThemeColors(
          cloudCustom.primaryColor,
          cloudCustom.bgColor,
          cloudCustom.textColor,
          true
        );
        setCustomThemeConfig(applied);
        setTheme(isLightHex(applied.bgColor) ? 'light' : 'dark');
      } else {
        resetPlatformThemeColors(true);
        setCustomThemeConfig(null);
        if (cloudCustom.defaultMode === 'dark' || cloudCustom.defaultMode === 'light') {
          setTheme(cloudCustom.defaultMode);
        }
      }
      return;
    }

    const savedCustom = loadSavedThemeColors();
    if (savedCustom && savedCustom.enabled) {
      applyPlatformThemeColors(
        savedCustom.primaryColor,
        savedCustom.bgColor,
        savedCustom.textColor,
        false
      );
      setCustomThemeConfig(savedCustom);
    }
  }, [platformSettings?.customTheme]);

  useEffect(() => {
    try {
      if (customThemeConfig && customThemeConfig.enabled) return;
      if (theme === 'dark') document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', theme);
    } catch {}
  }, [theme, customThemeConfig]);

  const toggleTheme = () => {
    const nextTheme: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('sozan_user_theme_override', 'true');
      localStorage.setItem('theme', nextTheme);
    } catch {}
    resetPlatformThemeColors(true);
    setCustomThemeConfig(null);
    if (nextTheme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    setTheme(nextTheme);
  };

  const handleApplyGlobalCustomTheme = (cfg: PlatformThemeConfig) => {
    if (!isAdminUser) return;
    const now = Date.now();
    const applied = applyPlatformThemeColors(cfg.primaryColor, cfg.bgColor, cfg.textColor, true);
    const nextCustom = {
      enabled: true,
      primaryColor: applied.primaryColor,
      bgColor: applied.bgColor,
      textColor: applied.textColor,
      updatedAt: now,
    };
    try {
      localStorage.removeItem('sozan_user_theme_override');
      localStorage.setItem(
        'sozan_last_cloud_theme_sig',
        JSON.stringify({
          enabled: true,
          primaryColor: nextCustom.primaryColor,
          bgColor: nextCustom.bgColor,
          textColor: nextCustom.textColor,
          defaultMode: '',
          updatedAt: now,
        })
      );
    } catch {}
    setCustomThemeConfig(applied);
    setTheme(isLightHex(applied.bgColor) ? 'light' : 'dark');
    handleUpdateSettings({
      ...platformSettings,
      customTheme: nextCustom,
    });
  };

  const handleResetGlobalCustomTheme = () => {
    if (!isAdminUser) return;
    const now = Date.now();
    const nextCustom = {
      enabled: false,
      primaryColor: '',
      bgColor: '',
      textColor: '',
      defaultMode: 'light' as const,
      updatedAt: now,
    };
    try {
      localStorage.removeItem('sozan_user_theme_override');
      localStorage.setItem(
        'sozan_last_cloud_theme_sig',
        JSON.stringify({
          ...nextCustom,
        })
      );
    } catch {}
    resetPlatformThemeColors(true);
    setCustomThemeConfig(null);
    setTheme('light');
    handleUpdateSettings({
      ...platformSettings,
      customTheme: nextCustom,
    });
  };

  const handleSetGlobalDefaultMode = (mode: 'light' | 'dark') => {
    if (!isAdminUser) return;
    const now = Date.now();
    const nextCustom = {
      enabled: false,
      primaryColor: '',
      bgColor: '',
      textColor: '',
      defaultMode: mode,
      updatedAt: now,
    };
    try {
      localStorage.removeItem('sozan_user_theme_override');
      localStorage.setItem(
        'sozan_last_cloud_theme_sig',
        JSON.stringify({
          ...nextCustom,
        })
      );
    } catch {}
    resetPlatformThemeColors(true);
    setCustomThemeConfig(null);
    setTheme(mode);
    handleUpdateSettings({
      ...platformSettings,
      customTheme: nextCustom,
    });
  };

  const handleUpdateSettings = (newSettings: PlatformSettings, skipPersist = false) => {
    if (!isAdminUser) return;
    setPlatformSettings(newSettings);
    if (!skipPersist) savePlatformSettings(newSettings);
  };

  const handleUpdateCourses = (newCourses: Course[], skipPersist = false) => {
    setCourses(newCourses);
    if (!skipPersist) saveCourses(newCourses);
    if (selectedCourse) {
      const updated = newCourses.find((c) => c.id === selectedCourse.id);
      if (updated) setSelectedCourse(updated);
    }
  };

  const handleUpdateStudents = (newStudents: User[], skipPersist = false) => {
    setStudents(newStudents);
    if (!skipPersist) saveUsers(newStudents);
    if (currentUser) {
      const freshMe = newStudents.find((s) => s.id === currentUser.id || (s.phone && s.phone === currentUser.phone));
      if (freshMe) {
        setCurrentUser(freshMe);
        saveCurrentUser(freshMe);
        // مزامنة إنجاز الفيديوهات مع السيرفر (كان بيتحفظ في المتصفح بس)
        if (!skipPersist) {
          const before = Object.keys(currentUser.completedVideos || {}).length;
          const after = Object.keys(freshMe.completedVideos || {}).length;
          if (after > before) {
            void saveSingleUserToServer(freshMe).catch(() => {});
          }
        }
      }
    }
  };

  // مزامنة إنجاز الفيديوهات مع السيرفر — مستقلة عن onEnded
  useEffect(() => {
    const handleVideoCompleted = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      const videoId = String(detail.videoId || '').trim();
      if (!videoId || !currentUser) return;
      if (currentUser.completedVideos && currentUser.completedVideos[videoId]) return;

      const updatedUser: User = {
        ...currentUser,
        completedVideos: { ...(currentUser.completedVideos || {}), [videoId]: true },
        updatedAt: new Date().toISOString(),
      };

      setCurrentUser(updatedUser);
      saveCurrentUser(updatedUser);
      const updatedStudents = students.map((s) => (s.id === updatedUser.id ? updatedUser : s));
      setStudents(updatedStudents);
      saveUsers(updatedStudents);
      void saveSingleUserToServer(updatedUser).catch(() => {});
    };

    window.addEventListener('al_motafalsifa_video_completed', handleVideoCompleted);
    return () => window.removeEventListener('al_motafalsifa_video_completed', handleVideoCompleted);
  }, [currentUser, students]);

  const handleDeleteTeacherAndCourses = (teacher: User) => {
    const teacherId = teacher.id;
    const teacherNameTrimmed = (teacher.name || '').trim();
    const teacherAccount = teacher.accountNumber || teacher.phone || '';

    addDeletedUserId(teacherId);
    if (teacher.phone) addDeletedUserId(teacher.phone);
    if (teacher.accountNumber) addDeletedUserId(teacher.accountNumber);

    const updatedUsers = students.filter((s) => s.id !== teacherId);
    setStudents(updatedUsers);
    saveUsers(updatedUsers);
    deleteUserFromServer(teacherId).catch(() => {});

    const isTeacherCourse = (c: Course) => {
      if (c.instructorId && (c.instructorId === teacherId || (teacherAccount && c.instructorId === teacherAccount))) {
        return true;
      }
      if (teacherNameTrimmed) {
        if (c.instructor && c.instructor.trim() === teacherNameTrimmed) return true;
        if (c.teacherName && c.teacherName.trim() === teacherNameTrimmed) return true;
      }
      return false;
    };

    const teacherCoursesToDelete = courses.filter(isTeacherCourse);
    const remainingCourses = courses.filter((c) => !isTeacherCourse(c));
    setCourses(remainingCourses);
    saveCourses(remainingCourses);
    teacherCoursesToDelete.forEach((tc) => {
      deleteCourseFromServer(tc.id).catch(() => {});
    });

    if (selectedTeacherForView?.id === teacherId) {
      setSelectedTeacherForView(null);
      if (currentView === 'teacher_profile') {
        setCurrentView('home');
      }
    }
  };

  const handleRefreshStudentStatus = async () => {
    if (!currentUser?.id) return;
    try {
      const fresh = await fetchUserProfile(currentUser.id);
      if (fresh) {
        const freshUser = ensureUserPrivileges(fresh);
        setCurrentUser(freshUser);
        saveCurrentUser(freshUser);

        if (freshUser.status === 'active') {
          playNotificationSound();
          const targetDashboard = getMainDashboardView(freshUser);
          setCurrentView(targetDashboard);
          window.scrollTo({ top: 0, behavior: 'smooth' });

          setAccountActivatedNotice({
            show: true,
            message: 'تم تفعيل الحساب بنجاح من السحابة! تم التوجيه فوراً للوحة التحكم الرئيسية.',
            targetView: targetDashboard,
          });
        }
      }
    } catch (e) {
      console.error('Error refreshing student status:', e);
    }
  };

  const handleReSignupAfterRejection = () => { handleLogout(); handleOpenAuth('signup'); };

  const handleEnrollCourseClick = (course: Course) => {
    handleSelectCourse(course, 'enroll');
  };

  // === SERVER HEARTBEAT FOR SINGLE-DEVICE STUDENT SESSION, FINGERPRINT & ROLE INTEGRITY ===
  useEffect(() => {
    if (!currentUser?.id) return;

    // Ensure current device has a session token registered if missing
    try {
      const existingStoredToken = getStoredSessionToken();
      if (!existingStoredToken) {
        const localSessionId =
          currentUser.current_session_token ||
          currentUser.activeSessionId ||
          getOrCreateSessionToken();
        saveSessionToken(localSessionId);
      }
    } catch {}

    let disposed = false;
    const verifyActiveSession = async () => {
      if (disposed || isLoggingOutRef.current) return;
      const activeMe = currentUserRef.current;
      if (!activeMe?.id) return;

      const localSessionId =
        getSessionToken() ||
        activeMe.current_session_token ||
        activeMe.activeSessionId ||
        '';
      const loginTs = Number(localStorage.getItem('al_motafalsifa_session_login_ts') || '0');
      if (Date.now() - loginTs <= 3000) return;

      try {
        await initSupabaseConfigFromServer().catch(() => false);
        if (disposed || isLoggingOutRef.current) return;

        const authHeaders = await getClientAuthHeaders();
        if (!authHeaders.Authorization) {
          return;
        }

        const fp = getStableBrowserFingerprint();
        const checkUrl = `/api/auth/check-session/${encodeURIComponent(activeMe.id)}?phone=${encodeURIComponent(activeMe.phone || '')}&email=${encodeURIComponent(activeMe.email || '')}&sessionId=${encodeURIComponent(localSessionId)}&role=${encodeURIComponent(activeMe.role || '')}&fingerprint=${encodeURIComponent(fp)}`;
        let res = await fetch(checkUrl, { headers: authHeaders });
        if (res.status === 401) {
          const errData = await res.json().catch(() => null);
          if (errData?.forceLogout || errData?.sessionKilled || errData?.code === 'FORCE_LOGOUT') {
            triggerConcurrentDeviceLogout(errData?.error || 'تم تسجيل الدخول من جهاز آخر');
            return;
          }
          if (activeMe.role === 'student') {
            const refreshedTok = await getClientAuthToken(true).catch(() => null);
            if (!refreshedTok) {
              if (!isLoggingOutRef.current && currentUserRef.current?.id === activeMe.id) {
                setSessionConflictNotice('تم تسجيل الدخول من جهاز آخر');
                await performLogout('login', { remoteCleanup: false });
              }
              return;
            }
            res = await fetch(checkUrl, {
              headers: {
                ...authHeaders,
                Authorization: `Bearer ${refreshedTok}`,
              },
            });
            if (res.status === 401) {
              const retryErr = await res.json().catch(() => null);
              if (!isLoggingOutRef.current && currentUserRef.current?.id === activeMe.id) {
                setSessionConflictNotice(retryErr?.error || 'تم تسجيل الدخول من جهاز آخر');
                await performLogout('login', { remoteCleanup: false });
              }
              return;
            }
          } else {
            return;
          }
        }
        if (!res.ok) {
          return;
        }
        const data = await res.json();
        if (data && data.success) {
          // Immediate security ejection if client role was tampered with in DevTools/storage
          if (data.roleTampered) {
            console.error('🚨 [Security Guard] تم اكتشاف محاولة تلاعب بصلاحيات الحساب. جاري تسجيل الخروج الفوري.');
            handleLogout();
            return;
          }

          if (activeMe.role !== 'student') return;

          const serverToken = data.current_session_token || data.activeSessionId;
          if (data.sessionKilled || (localSessionId && serverToken && serverToken !== localSessionId)) {
            triggerConcurrentDeviceLogout('تم تسجيل الدخول من جهاز آخر');
            return;
          }

          if (!serverToken && localSessionId) {
            triggerConcurrentDeviceLogout('تم تسجيل الدخول من جهاز آخر');
          }
        }
      } catch {}
    };

    // Online activity heartbeat sender (every 60 seconds when tab is active)
    const sendHeartbeat = async (isOnline = true) => {
      if (disposed || isLoggingOutRef.current) return;
      const activeMe = currentUserRef.current;
      if (!activeMe?.id) return;
      try {
        const postHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        if (!postHeaders.Authorization) return;
        const tok = getSessionToken() || activeMe.current_session_token || activeMe.activeSessionId || '';
        await fetch('/api/auth/heartbeat', {
          method: 'POST',
          headers: postHeaders,
          body: JSON.stringify({
            userId: activeMe.id,
            phone: activeMe.phone || '',
            sessionToken: tok,
            isOnline,
          }),
        }).catch(() => null);
      } catch {}
    };

    // Run immediately on mount so an evicted browser/device is logged out right upon re-opening
    void verifyActiveSession();
    void sendHeartbeat(true);

    // Realtime is the primary eviction path. Keep a short fallback poll so a
    // Pages/preview deployment without WebSocket support still evicts quickly.
    const checkSessionInterval = setInterval(verifyActiveSession, 5000);
    const heartbeatInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void sendHeartbeat(true);
      }
    }, 60000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void verifyActiveSession();
        void sendHeartbeat(true);
      }
    };

    const handleWindowFocus = () => {
      void verifyActiveSession();
    };

    const handlePageHide = () => {
      const activeMe = currentUserRef.current;
      if (!activeMe?.id) return;
      try {
        const beaconToken = getSyncAuthTokenForBeacon();
        if (!beaconToken) return;
        const sessionToken = getSessionToken();
        const fp = getStableBrowserFingerprint();
        const bodyStr = JSON.stringify({
          userId: activeMe.id,
          phone: activeMe.phone || '',
          isOnline: false,
        });
        fetch('/api/auth/heartbeat', {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${beaconToken}`,
            ...(sessionToken ? { 'x-session-token': sessionToken } : {}),
            ...(fp ? { 'x-device-fingerprint': fp } : {}),
          },
          body: bodyStr,
        }).catch(() => {});
      } catch {}
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      disposed = true;
      clearInterval(checkSessionInterval);
      clearInterval(heartbeatInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
    };
  }, [currentUser?.id, currentUser?.role]);

  const handleAuthSuccess = async (user: User) => {
    isLoggingOutRef.current = false;
    setSessionExpiredNotice(null);
    setSessionConflictNotice(null);
    const rawUser = (user as any)?.serverUser ? (user as any).serverUser : user;
    const isFreshServer = Boolean((rawUser as any)?._freshServerSession);
    const isServerSessionRegistered = Boolean((rawUser as any)?._serverSessionRegistered);
    const providedDeviceInfo = (rawUser as any)?._deviceInfo;

    // Read saved session token from localStorage before generating a new UUID.
    // Generate a new UUID only if no value is saved at all (or after explicit logout cleared it).
    const existingStoredToken = getStoredSessionToken();
    let newSessionId =
      existingStoredToken ||
      (isFreshServer && (rawUser.current_session_token || rawUser.activeSessionId)
        ? rawUser.current_session_token || rawUser.activeSessionId
        : getOrCreateSessionToken());

    const nowIso = new Date().toISOString();
    saveSessionToken(newSessionId);
    try {
      localStorage.setItem('al_motafalsifa_session_login_ts', String(Date.now()));
    } catch {}

    const deviceInfo =
      providedDeviceInfo && (providedDeviceInfo.fingerprintHash || providedDeviceInfo.deviceId)
        ? providedDeviceInfo
        : await getDeviceInfoPayload().catch(() => ({
            deviceId: '',
            deviceName: '',
            fingerprintHash: getStableBrowserFingerprint(),
          }));

    const privileged = ensureUserPrivileges({
      ...rawUser,
      current_session_token: newSessionId,
      activeSessionId: newSessionId,
      device_fingerprint: deviceInfo.fingerprintHash || rawUser.device_fingerprint,
      currentDeviceId: rawUser.currentDeviceId || deviceInfo.deviceId,
      currentDeviceName: rawUser.currentDeviceName || deviceInfo.deviceName,
      isOnline: true,
      lastLoginAt: nowIso,
      lastActiveAt: nowIso,
      lastSeenAt: nowIso,
      updatedAt: nowIso,
    });
    delete (privileged as any)._freshServerSession;
    delete (privileged as any)._serverSessionRegistered;
    delete (privileged as any)._deviceInfo;

    // Apply authenticated user immediately so login redirects without waiting on background session registration
    try {
      localStorage.setItem('al_motafalsifa_session_login_ts', String(Date.now()));
    } catch {}
    currentUserRef.current = privileged;
    saveCurrentUser(privileged);
    setCurrentUser(privileged);

    const mergedUsersList = mergeUsers(getSavedUsers(), [privileged]);
    saveUsers(mergedUsersList);
    setStudents(mergedUsersList);

    const registerSessionPromise = !isServerSessionRegistered
      ? (async (): Promise<boolean> => {
          const regTimeout = createAbortTimeout(DEFAULT_READ_TIMEOUT_MS);
          try {
            if (isSupabaseConfigured()) {
              await updateOwnSessionTokenInSupabase({
                userId: privileged.id,
                sessionToken: newSessionId,
                device_fingerprint: deviceInfo.fingerprintHash || privileged.device_fingerprint,
                currentDeviceId: privileged.currentDeviceId || deviceInfo.deviceId,
                currentDeviceName: privileged.currentDeviceName || deviceInfo.deviceName,
              }).catch(() => false);
            }

            const regHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
            const regRes = await fetch('/api/auth/register-session', {
              method: 'POST',
              headers: regHeaders,
              body: JSON.stringify({
                userId: privileged.id,
                phone: privileged.phone || '',
                name: !isPlaceholderPersonName(privileged.name) ? privileged.name : '',
                firstName: privileged.firstName || '',
                secondName: privileged.secondName || '',
                thirdName: privileged.thirdName || '',
                lastName: privileged.lastName || '',
                parentPhone: privileged.parentPhone || '',
                fatherPhone: privileged.fatherPhone || '',
                motherPhone: privileged.motherPhone || '',
                schoolName: privileged.schoolName || '',
                governorate: privileged.governorate || '',
                schoolYear: privileged.schoolYear || '',
                division: privileged.division || '',
                educationSystem: privileged.educationSystem || '',
                gender: privileged.gender || '',
                religion: privileged.religion || '',
                current_session_token: newSessionId,
                activeSessionId: newSessionId,
                deviceId: deviceInfo.deviceId,
                deviceName: deviceInfo.deviceName,
                deviceFingerprint: deviceInfo.fingerprintHash,
              }),
              ...(regTimeout.signal ? { signal: regTimeout.signal } : {}),
            }).catch(() => null);

            if (regRes && !regRes.ok && regRes.status === 403) {
              const regErr = await regRes.json().catch(() => ({}));
              const isDeleted = regErr?.code === 'ACCOUNT_DELETED';
              setSessionConflictNotice(
                isDeleted
                  ? 'تم حذف هذا الحساب نهائياً من قبل الإدارة ولا يمكن تسجيل الدخول به مجدداً.'
                  : regErr.error || 'تعذر تفعيل الجلسة الجديدة، يرجى تسجيل الدخول مرة أخرى.'
              );
              performLogout('login', { remoteCleanup: !isDeleted });
              return false;
            }

            let syncedUser = currentUserRef.current || privileged;
            if (regRes && regRes.ok) {
              const regData = await regRes.json().catch(() => null);
              if (regData?.current_session_token && regData.current_session_token !== newSessionId) {
                newSessionId = regData.current_session_token;
                saveSessionToken(newSessionId);
              }
              if (regData?.user || regData?.current_session_token) {
                syncedUser = ensureUserPrivileges({
                  ...syncedUser,
                  ...(regData?.user && typeof regData.user === 'object' ? regData.user : {}),
                  current_session_token: newSessionId,
                  activeSessionId: newSessionId,
                  currentDeviceId: regData?.user?.currentDeviceId || syncedUser.currentDeviceId || deviceInfo.deviceId,
                  currentDeviceName: regData?.user?.currentDeviceName || syncedUser.currentDeviceName || deviceInfo.deviceName,
                  device_fingerprint: regData?.user?.device_fingerprint || syncedUser.device_fingerprint || deviceInfo.fingerprintHash,
                  isOnline: true,
                  lastLoginAt: regData?.user?.lastLoginAt || nowIso,
                  lastActiveAt: regData?.user?.lastActiveAt || nowIso,
                  lastSeenAt: regData?.user?.lastSeenAt || nowIso,
                  updatedAt: new Date().toISOString(),
                });
                currentUserRef.current = syncedUser;
                saveCurrentUser(syncedUser);
                setCurrentUser(syncedUser);
                if (String(syncedUser.role || '').toLowerCase() !== 'parent') {
                  const nextList = mergeUsers(getSavedUsers(), [syncedUser]);
                  saveUsers(nextList);
                  setStudents(nextList);
                }
              }
            }
            if (String(syncedUser.role || '').toLowerCase() !== 'parent') {
              void saveSingleUserToServer(syncedUser).catch(() => {});
            }
            return true;
          } catch {
            return true;
          } finally {
            regTimeout.clear();
          }
        })()
      : Promise.resolve(true);

    void (async () => {
      const sessionReady = await registerSessionPromise;
      if (!sessionReady || isLoggingOutRef.current) return;
      const activeAfterAuth = currentUserRef.current || privileged;
      if (!activeAfterAuth?.id) return;
      const afterEmail = String(activeAfterAuth.email || '').trim().toLowerCase();
      const isStaffAfterAuth = Boolean(
        activeAfterAuth.role === 'admin' ||
          activeAfterAuth.role === 'teacher' ||
          activeAfterAuth.role === 'assistant' ||
          activeAfterAuth.isAssistant ||
          afterEmail === 'hos098sam@gmail.com' ||
          afterEmail === 'ho1029ssam@gmail.com' ||
          afterEmail === 'almtflsft@gmail.com'
      );
      const isAdminOrTeacherAfterAuth = Boolean(
        activeAfterAuth.role === 'admin' ||
          activeAfterAuth.role === 'teacher' ||
          afterEmail === 'hos098sam@gmail.com' ||
          afterEmail === 'ho1029ssam@gmail.com' ||
          afterEmail === 'almtflsft@gmail.com'
      );
      try {
        const data = await loadAllFromCloud({
          fullCourses: isStaffAfterAuth,
          includeHeavy: isStaffAfterAuth,
        });
        if (!data || isLoggingOutRef.current) return;
        if (Array.isArray(data.courses)) {
          if (isSupabaseConfigured()) {
            setCourses((prev) => {
              const prevById = new Map(prev.map((c) => [c.id, c]));
              return data.courses!.map((incoming) => {
                const existing = prevById.get(incoming.id);
                return existing ? mergeCourses([existing], [incoming])[0] || incoming : incoming;
              });
            });
          } else if (data.courses.length > 0) {
            setCourses((prev) => mergeCourses(prev, data.courses!));
          }
        }
        if (Array.isArray(data.users) && data.users.length > 0) {
          setStudents((prev) =>
            isAdminOrTeacherAfterAuth
              ? mergeUsers([activeAfterAuth], data.users!)
              : mergeUsers(prev, data.users!)
          );
        }
        if (data.settings) {
          setPlatformSettings(data.settings);
        }
      } catch {}
    })();

    // Parent accounts are strictly locked to the read-only student progress portal
    if (privileged.role === 'parent') {
      try {
        sessionStorage.removeItem('pending_enroll_course_id');
        sessionStorage.removeItem('post_auth_redirect_path');
      } catch {}
      setSelectedCourse(null);
      setPendingCourseId(null);
      setActiveCourseMedia(null);
      setSelectedTeacherForView(null);
      setPendingTeacherId(null);
      setActiveExamRoute(null);
      setCurrentView('parent_portal');
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/parent-portal');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    // Check if user clicked "اشتراك في الكورس" and needs immediate checkout redirect!
    const pendingCourseIdEnroll = sessionStorage.getItem('pending_enroll_course_id');
    if (pendingCourseIdEnroll) {
      sessionStorage.removeItem('pending_enroll_course_id');
      sessionStorage.removeItem('post_auth_redirect_path');
      const targetCourse = courses.find((c) => c.id === pendingCourseIdEnroll);
      if (targetCourse) {
        setActiveCourseMedia(null);
        setSelectedCourse(targetCourse);
        setCurrentView('course_detail');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => {
          const el = document.getElementById('course-checkout') || document.getElementById('wallet-checkout') || document.getElementById('free-course-checkout');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 350);
        return;
      }
    }

    const lowerEmail = String(privileged.email || '').trim().toLowerCase();
    const isAdminLogin =
      privileged.role === 'admin' ||
      lowerEmail === 'hos098sam@gmail.com' ||
      lowerEmail === 'ho1029ssam@gmail.com';
    const isTeacherLogin =
      !isAdminLogin &&
      (privileged.role === 'teacher' || lowerEmail === 'almtflsft@gmail.com');
    const isAssistantLogin =
      privileged.role === 'assistant' ||
      Boolean(privileged.isAssistant) ||
      Boolean(privileged.assistantSpecialty);

    const isRouteAllowedForUser = (parsed: ReturnType<typeof parsePathnameToRoute>): boolean => {
      const v = parsed.view;
      if (privileged.role === 'parent') return v === 'parent_portal';
      if (!v || v === 'login' || v === 'signup' || v === 'privacy' || v === 'terms') return false;
      if (
        v === 'admin' ||
        v === 'admin_course_add' ||
        v === 'admin_course_lessons' ||
        v === 'admin_course_edit' ||
        v === 'admin_course_discount'
      ) {
        return isAdminLogin;
      }
      if (
        v === 'teacher_dashboard' ||
        v === 'teacher_add_course' ||
        v === 'teacher_students' ||
        v === 'teacher_progress' ||
        v === 'teacher_grading'
      ) {
        return isAdminLogin || isTeacherLogin;
      }
      if (v === 'assistant_workspace') return isAssistantLogin;
      if (v === 'my_courses' && (isAdminLogin || isTeacherLogin)) return false;
      return true;
    };

    const savedRedirectPath = sessionStorage.getItem('post_auth_redirect_path');
    if (savedRedirectPath) {
      sessionStorage.removeItem('post_auth_redirect_path');
    }
    let lastVisitedPath: string | null = null;
    try {
      lastVisitedPath =
        savedRedirectPath ||
        sessionStorage.getItem('al_motafalsifa_session_last_path') ||
        localStorage.getItem('al_motafalsifa_last_visited_path');
    } catch {
      lastVisitedPath = savedRedirectPath;
    }

    if (lastVisitedPath) {
      const parsedRedirect = parsePathnameToRoute(lastVisitedPath);
      if (isRouteAllowedForUser(parsedRedirect)) {
        if (parsedRedirect.courseId) {
          const targetCourse = courses.find((c) => matchesUrlId(c.id, parsedRedirect.courseId));
          setSelectedCourse(targetCourse || null);
          setPendingCourseId(targetCourse ? null : parsedRedirect.courseId);
          setCourseInitialTab(
            parsedRedirect.tab === 'enroll'
              ? 'enroll'
              : parsedRedirect.tab === 'about'
              ? 'about'
              : 'lessons'
          );
          setActiveCourseMedia(
            parsedRedirect.lessonId || parsedRedirect.videoId || parsedRedirect.fileId || parsedRedirect.examId
              ? {
                  lessonId: parsedRedirect.lessonId,
                  videoId: parsedRedirect.videoId,
                  fileId: parsedRedirect.fileId,
                  examId: parsedRedirect.examId,
                }
              : null
          );
        } else {
          setSelectedCourse(null);
          setPendingCourseId(null);
          setActiveCourseMedia(null);
        }

        if (parsedRedirect.teacherId) {
          const targetTeacher = mergedUsersList.find(
            (u) => u.role === 'teacher' && matchesUrlId(u.id, parsedRedirect.teacherId)
          );
          setSelectedTeacherForView(targetTeacher || null);
          setPendingTeacherId(targetTeacher ? null : parsedRedirect.teacherId);
        } else {
          setSelectedTeacherForView(null);
          setPendingTeacherId(null);
        }

        if (parsedRedirect.adminTab) {
          setAdminRequestedTab(parsedRedirect.adminTab);
        }

        if (parsedRedirect.view === 'exam_take' && parsedRedirect.examId) {
          setActiveExamRoute({
            courseId: parsedRedirect.courseId,
            lessonId: parsedRedirect.lessonId,
            examId: parsedRedirect.examId,
            reviewOnly: parsedRedirect.reviewOnly,
          });
        } else {
          setActiveExamRoute(null);
        }

        setCurrentView(parsedRedirect.view);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    setSelectedCourse(null);
    setPendingCourseId(null);
    setActiveCourseMedia(null);
    setSelectedTeacherForView(null);
    setPendingTeacherId(null);
    setCurrentView('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const performLogout = async (
    redirectView: AppView = 'home',
    options: { remoteCleanup?: boolean; explicit?: boolean } = {}
  ) => {
    isLoggingOutRef.current = true;
    const activeUser = currentUserRef.current || getCurrentUser();
    currentUserRef.current = null;
    const shouldRemoteCleanup = options.remoteCleanup !== false;
    const isExplicitLogout = options.explicit === true;

    // Logout is local-first: never block the UI on remote cleanup requests.
    if (activeUser?.id && shouldRemoteCleanup) {
      void (async () => {
        try {
          const activeSessionTok = getSessionToken() || activeUser.current_session_token || activeUser.activeSessionId || '';
          const authHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              userId: activeUser.id,
              phone: activeUser.phone,
              email: activeUser.email,
              current_session_token: activeSessionTok,
              activeSessionId: activeSessionTok,
            }),
          }).catch(() => {});

          if (isSupabaseConfigured() && activeSessionTok) {
            await clearOwnSessionTokenIfMatchesInSupabase(activeUser.id, activeSessionTok).catch(() => {});
          }
        } catch {}
      })();
    }

    if (isExplicitLogout) {
      clearServerAuthToken();
      try {
        localStorage.removeItem('al_motafalsifa_current_session_token');
        localStorage.removeItem('al_motafalsifa_device_session_id');
        localStorage.removeItem('al_motafalsifa_session_login_ts');
      } catch {}
    } else {
      clearServerJwtOnly();
      try {
        localStorage.removeItem('al_motafalsifa_session_login_ts');
      } catch {}
    }
    try {
      localStorage.removeItem('al_motafalsifa_current_user');
    } catch {}
    setCurrentUser(null);
    saveCurrentUser(null);
    setSelectedTeacherForView(null);
    setPendingTeacherId(null);
    setSelectedCourse(null);
    setPendingCourseId(null);
    setActiveCourseMedia(null);
    setActiveExamRoute(null);
    setRemoteExamState(null);
    setCurrentView(redirectView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void Promise.all([logoutUser(), supabaseSignOut()]).catch((e) => {
      console.error('Logout cleanup error:', e);
    });
    setTimeout(() => {
      isLoggingOutRef.current = false;
    }, 600);
  };

  const handleLogout = () => {
    try {
      sessionStorage.removeItem('post_auth_redirect_path');
      sessionStorage.setItem('al_motafalsifa_session_last_path', '/');
      localStorage.setItem('al_motafalsifa_last_visited_path', '/');
    } catch {}
    void performLogout('home', { explicit: true });
  };

  const handleOpenAuth = (mode: 'login' | 'signup' | 'parent' = 'login') => {
    if (
      currentView !== 'login' &&
      currentView !== 'signup' &&
      currentView !== 'privacy' &&
      currentView !== 'terms'
    ) {
      try {
        const currentPagePath = buildPathFromState({
          view: currentView,
          courseId: selectedCourse?.id || pendingCourseId,
          media: currentView === 'course_detail' ? activeCourseMedia : null,
          teacherId: selectedTeacherForView?.id || pendingTeacherId,
          adminTab: currentView === 'admin' ? adminRequestedTab : null,
          tab: currentView === 'course_detail' ? courseInitialTab : null,
        });
        if (!sessionStorage.getItem('post_auth_redirect_path')) {
          sessionStorage.setItem('post_auth_redirect_path', currentPagePath);
        }
        sessionStorage.setItem('al_motafalsifa_session_last_path', currentPagePath);
        localStorage.setItem('al_motafalsifa_last_visited_path', currentPagePath);
      } catch {}
    }
    setAuthInitialMode(mode);
    if (mode === 'login') {
      if (window.location.pathname !== '/login') {
        window.history.pushState({}, '', '/login');
      }
      setCurrentView('login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (mode === 'signup') {
      if (window.location.pathname !== '/register') {
        window.history.pushState({}, '', '/register');
      }
      setCurrentView('signup');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (mode === 'parent') {
      if (window.location.pathname !== '/login/parent') {
        window.history.pushState({}, '', '/login/parent');
      }
      setCurrentView('login');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setIsAuthModalOpen(true);
    }
  };

  const handleExamCompleted = (
    examId: string,
    score: number,
    maxScore: number,
    percentage: number,
    passed: boolean,
    timingMeta?: {
      startedAt?: string;
      submittedAt?: string;
      durationTakenSeconds?: number;
      durationTakenFormatted?: string;
      status?: 'submitted' | 'under_review' | 'graded' | 'pending_sync';
      attemptsCount?: number;
      extraAttempts?: number;
      effectiveMaxAttempts?: number;
    }
  ) => {
    if (!currentUser) return;
    const prevResult = currentUser.examResults?.[examId];
    const newAttemptsCount =
      timingMeta?.attemptsCount !== undefined
        ? Math.max(1, Number(timingMeta.attemptsCount) || 1)
        : (Number(prevResult?.attemptsCount) || 0) + 1;
    const nowStr = timingMeta?.submittedAt || new Date().toLocaleString('ar-EG');
    const updatedResults = {
      ...(currentUser.examResults || {}),
      [examId]: {
        score,
        maxScore,
        percentage,
        passed: (timingMeta?.status === 'under_review' || timingMeta?.status === 'pending_sync') ? false : (prevResult?.passed ? true : passed),
        status: timingMeta?.status || 'graded',
        attemptsCount: newAttemptsCount,
        ...(timingMeta?.extraAttempts !== undefined ? { extraAttempts: timingMeta.extraAttempts } : {}),
        ...(timingMeta?.effectiveMaxAttempts !== undefined ? { effectiveMaxAttempts: timingMeta.effectiveMaxAttempts } : {}),
        completedAt: nowStr,
        startedAt: timingMeta?.startedAt || prevResult?.startedAt,
        submittedAt: nowStr,
        durationTakenSeconds: timingMeta?.durationTakenSeconds ?? prevResult?.durationTakenSeconds,
        durationTakenFormatted: timingMeta?.durationTakenFormatted || prevResult?.durationTakenFormatted,
      },
    };
    const updatedGrants =
      timingMeta?.extraAttempts !== undefined
        ? { ...(currentUser.examAttemptGrants || {}), [examId]: timingMeta.extraAttempts }
        : currentUser.examAttemptGrants;
    const updatedUser: User = {
      ...currentUser,
      examResults: updatedResults,
      ...(updatedGrants ? { examAttemptGrants: updatedGrants } : {}),
      updatedAt: new Date().toISOString(),
    };
    setCurrentUser(updatedUser);
    saveCurrentUser(updatedUser);
    const updatedStudents = students.map((s) => (s.id === updatedUser.id ? updatedUser : s));
    setStudents(updatedStudents);
    saveUsers(updatedStudents);
    if (timingMeta?.attemptsCount === undefined) {
      saveSingleUserToServer(updatedUser);
    }
  };

  const navigateToExam = (examId: string, courseId?: string, reviewOnly = false) => {
    setActiveExamRoute({ examId, courseId, reviewOnly });
    if (courseId) {
      const matched = courses.find((c) => matchesUrlId(c.id, courseId));
      if (matched) setSelectedCourse(matched);
      else setPendingCourseId(courseId);
    }
    setActiveCourseMedia(null);
    setCurrentView('exam_take');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSelectCourse = (course: Course, tab: 'lessons' | 'enroll' | 'about' = 'lessons') => {
    // Kick off single-course hydration immediately on click (deduplicated with effect)
    if (isSupabaseConfigured() && course.id) {
      void loadSingleCourseFromSupabase(course.id, { includeProtectedMedia: Boolean(currentUserRef.current?.id) }).catch(() => {});
    }
    setSelectedCourse(course);
    setPendingCourseId(null);
    setCourseInitialTab(tab);
    setActiveCourseMedia(null);
    setCurrentView('course_detail');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const viewLoadingFallback = (
    <div className="min-h-[40vh] w-full flex flex-col items-center justify-center gap-2.5 py-16 text-center" dir="rtl">
      <RefreshCw className="w-7 h-7 text-[#E31B23] animate-spin" />
      <p className="text-xs font-bold text-slate-500 dark:text-slate-400">جاري الفتح...</p>
    </div>
  );

  const themeModalNode = isThemeCustomizerOpen ? (
    <ThemeCustomizerModal
      isOpen={isThemeCustomizerOpen}
      onClose={() => setIsThemeCustomizerOpen(false)}
      currentTheme={theme}
      customTheme={customThemeConfig}
      currentUser={currentUser}
      onToggleLightDark={toggleTheme}
      onSetGlobalMode={handleSetGlobalDefaultMode}
      onApplyCustomTheme={handleApplyGlobalCustomTheme}
      onResetCustomTheme={handleResetGlobalCustomTheme}
      onNavigate={(view) => {
        setCurrentView(view);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
    />
  ) : null;

  if (currentView === 'login') {
    return (
      <Suspense fallback={viewLoadingFallback}>
        <LoginPage
          initialRole={authInitialMode === 'parent' ? 'parent' : 'student'}
          onRoleChange={(role) => setAuthInitialMode(role === 'parent' ? 'parent' : 'login')}
          onNavigate={(view) => {
            setCurrentView(view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onAuthSuccess={handleAuthSuccess}
          theme={theme}
          onToggleTheme={toggleTheme}
          sessionConflictNotice={sessionConflictNotice}
          onDismissSessionConflict={() => setSessionConflictNotice(null)}
          supportWhatsapp={platformSettings.supportWhatsapp}
        />
      </Suspense>
    );
  }

  if (currentView === 'signup') {
    return (
      <Suspense fallback={viewLoadingFallback}>
        <SignupPage
          onNavigate={(view) => {
            setCurrentView(view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onAuthSuccess={handleAuthSuccess}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }

  // Dedicated Standalone Full-Screen Live Classroom Studio (/live/:roomId)
  if (currentView === 'live_studio') {
    if (!currentUser) {
      return (
        <div className="min-h-screen w-full bg-[#0D0D0F] text-white flex flex-col items-center justify-center p-6 text-center font-sans" dir="rtl">
          <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/30 flex items-center justify-center text-[#E31B23] mb-4">
            <Radio className="w-8 h-8 animate-pulse" />
          </div>
          <h2 className="text-xl sm:text-2xl font-black mb-2 text-white">قاعة البث المباشر التفاعلية</h2>
          <p className="text-sm text-neutral-400 max-w-md mb-6 font-medium">يرجى تسجيل الدخول إلى حسابك في المنصة للتمكن من دخول غرفة البث التفاعلية ومتابعة الشرح المباشر مع المعلمة.</p>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setAuthInitialMode('login');
                setIsAuthModalOpen(true);
              }}
              className="px-6 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-bold transition-all shadow-lg cursor-pointer"
            >
              تسجيل الدخول
            </button>
            <button
              onClick={() => {
                setCurrentView('courses');
                window.history.pushState({}, '', '/courses');
              }}
              className="px-5 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-bold transition-all cursor-pointer"
            >
              العودة للكورسات
            </button>
          </div>
        </div>
      );
    }

    if (liveStudioNotFound) {
      return (
        <div className="min-h-screen w-full bg-[#0D0D0F] text-white flex flex-col items-center justify-center p-6 text-center font-sans gap-4" dir="rtl">
          <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/15 border border-[#E31B23]/30 flex items-center justify-center">
            <Radio className="w-8 h-8 text-[#E31B23]" />
          </div>
          <h2 className="text-lg sm:text-xl font-black">تعذر العثور على قاعة البث المباشر</h2>
          <p className="text-xs sm:text-sm text-neutral-400 max-w-md leading-relaxed">
            قد تكون الحصة قد انتهت أو تم حذفها أو لا تملك صلاحية الوصول إلى الكورس المرتبط بها.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setLiveStudioNotFound(false);
                setActiveLiveStudioSession(null);
                setCurrentView(isTeacherUser ? 'teacher_dashboard' : 'student_dashboard');
                window.history.pushState({}, '', isTeacherUser ? '/teacher/dashboard' : '/userprofile/home');
              }}
              className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer"
            >
              العودة للوحة التحكم
            </button>
            <button
              type="button"
              onClick={() => {
                setLiveStudioNotFound(false);
                setCurrentView('courses');
                window.history.pushState({}, '', '/courses');
              }}
              className="px-5 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-bold cursor-pointer"
            >
              تصفح الكورسات
            </button>
          </div>
        </div>
      );
    }

    if (isLoadingLiveStudioSession || !activeLiveStudioSession) {
      return (
        <div className="min-h-screen w-full bg-[#0D0D0F] text-white flex flex-col items-center justify-center p-6 text-center font-sans" dir="rtl">
          <Radio className="w-10 h-10 text-[#E31B23] animate-pulse mb-4" />
          <p className="text-base font-bold text-white">جاري تحضير قاعة البث المباشر...</p>
          <p className="text-xs text-neutral-400 mt-2">مزامنة الغرفة وتجهيز أدوات الشرح</p>
        </div>
      );
    }

    return (
      <div className="min-h-screen w-full bg-[#0D0D0F] text-white flex flex-col font-sans" dir="rtl">
        <Suspense
          fallback={
            <div className="min-h-screen w-full bg-[#0D0D0F] text-white flex items-center justify-center">
              <p className="text-sm font-bold animate-pulse">جاري تحميل استوديو البث...</p>
            </div>
          }
        >
          <LiveStudioRoom
            session={activeLiveStudioSession}
            currentUser={currentUser}
            onBack={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                setCurrentView('courses');
                window.history.pushState({}, '', '/courses');
              }
            }}
            onUpdateSession={(updated) => setActiveLiveStudioSession(updated)}
            onSessionUpdated={(updated) => setActiveLiveStudioSession(updated)}
          />
        </Suspense>
      </div>
    );
  }

  // Dedicated Standalone Full-Screen Course Page (/course/:courseId)
  if (currentView === 'course_detail') {
    const isRequestingProtectedMedia = Boolean(
      activeCourseMedia?.videoId || activeCourseMedia?.fileId || activeCourseMedia?.examId
    );

    return (
      <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-[#151515] dark:text-[#F4F4F5] flex flex-col font-sans" dir="rtl">
        {/* Clean Static Top Navigation Bar for Standalone Course Page */}
        <header className="w-full border-b border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#16161A]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <a
                href={isAdminUser || isTeacherUser ? '/?view=home' : '/'}
                className="flex items-center gap-2.5 cursor-pointer shrink-0"
              >
                <img
                  src="/logo.png"
                  alt="منصة المتفلسفة"
                  className="h-10 w-auto rounded-lg object-contain"
                />
              </a>

              <div className="hidden sm:flex items-center gap-1.5 text-xs font-bold text-slate-400 min-w-0">
                <a
                  href={isAdminUser || isTeacherUser ? '/?view=home' : '/'}
                  className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-black transition-colors cursor-pointer flex items-center gap-1"
                >
                  <Home className="w-3.5 h-3.5 text-[#E31B23]" />
                  <span>الرئيسية</span>
                </a>
                <span>/</span>
                <a
                  href="/courses"
                  className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-black transition-colors cursor-pointer"
                >
                  الكورسات
                </a>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ThemeToggleSwitch theme={theme} onToggle={toggleTheme} />

              {currentUser ? (
                <a
                  href={buildPathFromState({ view: getMainDashboardView(currentUser) })}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-black cursor-pointer hover:opacity-90 transition-opacity"
                >
                  حسابي ({currentUser.name?.split(' ')[0] || 'المستخدم'})
                </a>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                      } catch {}
                      handleOpenAuth('login');
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-800 dark:text-neutral-200 text-xs font-black cursor-pointer hover:bg-slate-100 dark:hover:bg-neutral-800"
                  >
                    تسجيل الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                      } catch {}
                      handleOpenAuth('signup');
                    }}
                    className="px-3 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer"
                  >
                    حساب جديد
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Standalone Course Content */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {!currentUser && isRequestingProtectedMedia ? (
            <div className="max-w-xl mx-auto py-14 px-4 text-center animate-fadeIn">
              <div className="bg-white dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-700/60 rounded-[32px] p-7 sm:p-10 shadow-2xl space-y-6">
                <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 mx-auto">
                  <Lock className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <span className="inline-block text-xs font-black px-3.5 py-1 rounded-full bg-amber-500 text-slate-950">
                    رابط محمي للمشتركين فقط 🔒
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                    {activeCourseMedia?.fileId
                      ? 'يجب تسجيل الدخول والاشتراك لفتح هذا الملف'
                      : activeCourseMedia?.examId
                      ? 'يجب تسجيل الدخول والاشتراك لدخول هذا الامتحان'
                      : 'يجب تسجيل الدخول والاشتراك لمشاهدة هذا الفيديو'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    صفحة عرض الفيديوهات والمذكرات محمية بالكامل. يرجى تسجيل الدخول أو إنشاء حساب طالب جديد ثم الاشتراك في الكورس للوصول إلى المحتوى.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                      } catch {}
                      handleOpenAuth('login');
                    }}
                    className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-all shadow-md cursor-pointer"
                  >
                    تسجيل الدخول للمتابعة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                      } catch {}
                      handleOpenAuth('signup');
                    }}
                    className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white font-black text-xs transition-all cursor-pointer"
                  >
                    إنشاء حساب طالب جديد
                  </button>
                </div>
                {selectedCourse && (
                  <button
                    type="button"
                    onClick={() => setActiveCourseMedia(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E31B23] dark:text-[#E31B23] hover:underline cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>عرض تفاصيل الاشتراك في الكورس ({selectedCourse.title})</span>
                  </button>
                )}
              </div>
            </div>
          ) : selectedCourse ? (
            <CourseDetailView
              course={selectedCourse}
              currentUser={currentUser}
              initialLessonId={activeCourseMedia?.lessonId}
              initialVideoId={activeCourseMedia?.videoId}
              initialFileId={activeCourseMedia?.fileId}
              initialExamId={activeCourseMedia?.examId}
              initialTab={courseInitialTab}
              onTabChange={(tab) => setCourseInitialTab(tab)}
              onMediaRouteChange={(media) => setActiveCourseMedia(media)}
              onBack={() => {
                setActiveCourseMedia(null);
                setPendingCourseId(null);
                setSelectedCourse(null);
                setCurrentView('courses');
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              onOpenAuth={() => {
                try {
                  sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                } catch {}
                handleOpenAuth('login');
              }}
              onOpenExamPage={navigateToExam}
              onUpdateUserResults={handleExamCompleted}
              onUpdateUser={(updated) => {
                handleUpdateStudents(students.map((s) => (s.id === updated.id ? updated : s)));
                setCurrentUser(updated);
                saveCurrentUser(updated);
              }}
              onUpdateCourse={(updated) => {
                handleUpdateCourses(courses.map((c) => (c.id === updated.id ? updated : c)));
                setSelectedCourse(updated);
              }}
              onDeleteCourse={(courseId) => {
                handleUpdateCourses(courses.filter((c) => c.id !== courseId));
                setSelectedCourse(null);
                setCurrentView('courses');
              }}
            />
          ) : isCloudLoading || isSelectedCourseHydrating ? (
            <div className="max-w-md mx-auto py-20 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#E31B23] animate-spin mx-auto" />
              <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                جاري تحميل بيانات الكورس والتحقق من الصلاحيات...
              </p>
            </div>
          ) : (
            <div className="max-w-md mx-auto py-16 text-center space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm">
              <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
              <h3 className="text-lg font-black text-slate-900 dark:text-white">الكورس غير موجود</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تعذر العثور على الكورس المطلوب، ربما تم حذفه أو تغيير رابطه.
              </p>
              <a
                href="/courses"
                className="inline-block px-5 py-2.5 rounded-xl bg-[#E31B23] text-white font-black text-xs cursor-pointer"
              >
                العودة إلى الكورسات
              </a>
            </div>
          )}
        </main>

        {isAuthModalOpen && (
          <Suspense fallback={null}>
            <AuthModal isOpen={isAuthModalOpen} initialMode={authInitialMode} onClose={() => setIsAuthModalOpen(false)} onAuthSuccess={handleAuthSuccess} supportWhatsapp={platformSettings.supportWhatsapp} />
          </Suspense>
        )}
        {isAdminUser && themeModalNode}
      </div>
    );
  }

  // Dedicated Standalone Full-Screen Exam Page (/exam/:examId or /course/:courseId/exam/:examId)
  if (currentView === 'exam_take') {
    const localExamHit = resolveLocalExamFromCourses(activeExamRoute?.examId, activeExamRoute?.courseId);
    const resolvedExam: CourseExam | null = localExamHit?.exam || (remoteExamState?.examId === activeExamRoute?.examId ? remoteExamState?.exam || null : null);
    const resolvedCourse: Course | null =
      localExamHit?.course ||
      (remoteExamState?.courseId
        ? courses.find((c) => matchesUrlId(c.id, remoteExamState.courseId)) || null
        : activeExamRoute?.courseId
        ? courses.find((c) => matchesUrlId(c.id, activeExamRoute.courseId)) || selectedCourse
        : null);
    const resolvedCourseId = resolvedCourse?.id || remoteExamState?.courseId || activeExamRoute?.courseId || resolvedExam?.courseId || '';
    const resolvedCourseTitle = resolvedCourse?.title || remoteExamState?.courseTitle || 'المنصة التعليمية';
    const isStaffViewer =
      isAdminUser ||
      isTeacherUser ||
      currentUser?.role === 'assistant';
    const isEnrolledInResolvedCourse =
      isStaffViewer ||
      Boolean(remoteExamState?.exam && remoteExamState.examId === activeExamRoute?.examId) ||
      !resolvedCourse ||
      Number(resolvedCourse.price ?? 0) === 0 ||
      Boolean(
        currentUser &&
          ((currentUser.enrolledCourseIds || []).includes(resolvedCourse.id) ||
            getStudentEnrolledCourses(currentUser.id).includes(resolvedCourse.id))
      );

    const handleExitExamPage = () => {
      setActiveExamRoute(null);
      setRemoteExamState(null);
      if (resolvedCourse) {
        setSelectedCourse(resolvedCourse);
        setPendingCourseId(null);
        setActiveCourseMedia(null);
        setCurrentView('course_detail');
      } else if (resolvedCourseId) {
        setPendingCourseId(resolvedCourseId);
        setActiveCourseMedia(null);
        setCurrentView('course_detail');
      } else {
        setCurrentView('courses');
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    };

    const isRenderingExamView = Boolean(
      currentUser &&
        resolvedExam &&
        !remoteExamState?.requiresEnrollment &&
        isEnrolledInResolvedCourse
    );

    return (
      <div className="min-h-screen w-full bg-[#F3F4F6] dark:bg-[#0D0D0F] text-[#151515] dark:text-[#F4F4F5] flex flex-col font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        {/* Top Dark Brand Bar matching the dedicated exam workspace */}
        <header className="w-full border-b border-white/10 bg-[#0D0D0F] text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  setActiveExamRoute(null);
                  setCurrentView('home');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="flex items-center gap-3 min-w-0 shrink-0"
            >
              <img src="/logo.png" alt="منصة المتفلسفة" className="h-10 w-10 rounded-full object-cover border border-amber-400/40 shrink-0" />
              <div className="min-w-0">
                <span className="font-display text-sm sm:text-base font-extrabold text-white block leading-tight truncate">
                  منصة المتفلسفة التعليمية
                </span>
                <span className="text-[11px] font-semibold text-neutral-400 block leading-tight truncate">
                  أ/ سوزان كريم الخولى
                </span>
              </div>
            </a>

            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              {currentUser && (
                <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-white/10">
                  <div className="w-8 h-8 rounded-full bg-[#E31B23]/20 border border-white/15 overflow-hidden flex items-center justify-center text-xs font-extrabold text-white shrink-0">
                    {currentUser.avatarUrl ? (
                      <img src={currentUser.avatarUrl} alt={currentUser.name || 'الطالب'} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      <span>{(currentUser.name || 'ط').trim().charAt(0)}</span>
                    )}
                  </div>
                  <span className="text-xs font-bold text-neutral-100 max-w-[160px] truncate">
                    {currentUser.name || 'طالب'}
                  </span>
                </div>
              )}
              <ThemeToggleSwitch theme={theme} onToggle={toggleTheme} />
              <button
                type="button"
                onClick={handleExitExamPage}
                className="px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-neutral-100 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">العودة للكورس</span>
              </button>
            </div>
          </div>
        </header>

        <main className={isRenderingExamView ? 'flex-1 w-full' : 'flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8'}>
          {!currentUser ? (
            <div className="max-w-lg mx-auto py-14 text-center">
              <div className="bg-white dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-700/60 rounded-[32px] p-8 shadow-xl space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 mx-auto">
                  <Lock className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-black text-slate-900 dark:text-white">يجب تسجيل الدخول لدخول الامتحان</h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    صفحة الامتحان محمية لحفظ درجتك وعدد محاولاتك في حسابك.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                      } catch {}
                      handleOpenAuth('login');
                    }}
                    className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs cursor-pointer"
                  >
                    تسجيل الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                      } catch {}
                      handleOpenAuth('signup');
                    }}
                    className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-slate-900 text-white font-black text-xs cursor-pointer"
                  >
                    إنشاء حساب جديد
                  </button>
                </div>
              </div>
            </div>
          ) : !resolvedExam && (isCloudLoading || isSelectedCourseHydrating || (remoteExamState?.examId === activeExamRoute?.examId && remoteExamState?.loading)) ? (
            <div className="max-w-md mx-auto py-20 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#E31B23] animate-spin mx-auto" />
              <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                جاري تحميل صفحة الامتحان والتحقق من المحاولات...
              </p>
            </div>
          ) : remoteExamState?.requiresEnrollment || (resolvedExam && !isEnrolledInResolvedCourse) ? (
            <div className="max-w-lg mx-auto py-14 text-center">
              <div className="bg-white dark:bg-slate-900 border-2 border-[#E31B23]/20 dark:border-[#E31B23]/35 rounded-[32px] p-8 shadow-xl space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center mx-auto">
                  <Lock className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-black text-slate-900 dark:text-white">هذا الامتحان متاح للمشتركين في الكورس</h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    يرجى تفعيل اشتراكك في كورس ({resolvedCourseTitle}) أولاً للتمكن من دخول الامتحان.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (resolvedCourse) {
                      setActiveExamRoute(null);
                      handleSelectCourse(resolvedCourse, 'enroll');
                    } else if (resolvedCourseId) {
                      const targetPath = buildPathFromState({ view: 'course_detail', courseId: resolvedCourseId, tab: 'enroll' });
                      window.history.pushState({}, '', targetPath);
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    } else {
                      setActiveExamRoute(null);
                      setCurrentView('courses');
                    }
                  }}
                  className="px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs cursor-pointer"
                >
                  الانتقال للاشتراك في الكورس
                </button>
              </div>
            </div>
          ) : resolvedExam ? (
            <Suspense fallback={viewLoadingFallback}>
              <ExamTakeView
                key={`${resolvedExam.id}:${activeExamRoute?.reviewOnly ? 'review' : 'take'}`}
                exam={resolvedExam}
                courseTitle={resolvedCourseTitle}
                currentUser={currentUser}
                onBack={handleExitExamPage}
                onExamCompleted={handleExamCompleted}
                onOpenAuth={() => {
                  try {
                    sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                  } catch {}
                  handleOpenAuth('login');
                }}
                isReviewOnly={Boolean(activeExamRoute?.reviewOnly)}
              />
            </Suspense>
          ) : (
            <div className="max-w-md mx-auto py-16 text-center space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm">
              <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
              <h3 className="text-lg font-black text-slate-900 dark:text-white">الامتحان غير موجود</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تعذر العثور على الامتحان المطلوب، ربما تم حذفه أو تغيير رابطه.
              </p>
              <button
                type="button"
                onClick={handleExitExamPage}
                className="px-5 py-2.5 rounded-xl bg-[#E31B23] text-white font-black text-xs cursor-pointer"
              >
                العودة إلى الكورسات
              </button>
            </div>
          )}
        </main>

        {isAuthModalOpen && (
          <Suspense fallback={null}>
            <AuthModal isOpen={isAuthModalOpen} initialMode={authInitialMode} onClose={() => setIsAuthModalOpen(false)} onAuthSuccess={handleAuthSuccess} supportWhatsapp={platformSettings.supportWhatsapp} />
          </Suspense>
        )}
      </div>
    );
  }

  // Dedicated Standalone Full-Screen Admin Course Management Pages (/admin/courses/new, /admin/courses/:id/{lessons,edit,discount})
  if (
    currentView === 'admin_course_add' ||
    currentView === 'admin_course_lessons' ||
    currentView === 'admin_course_edit' ||
    currentView === 'admin_course_discount'
  ) {
    if (!isAdminUser) {
      return (
        <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-slate-900 dark:text-slate-100 flex flex-col font-sans" dir="rtl">
          <Suspense fallback={null}>
            <AdminStandaloneHeader
              title="صلاحية الإدارة مطلوبة"
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          </Suspense>
          <main className="flex-1 flex items-center justify-center p-4">
            <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center space-y-4 shadow-sm">
              <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] dark:text-[#E31B23] flex items-center justify-center mx-auto">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-slate-900 dark:text-white">صلاحية الإدارة مطلوبة</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                هذه الصفحة مخصصة لإدارة المنصة فقط. يرجى تسجيل الدخول بحساب الإدارة للمتابعة.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sessionStorage.setItem('post_auth_redirect_path', `${window.location.pathname}${window.location.search || ''}`);
                    } catch {}
                    handleOpenAuth('login');
                  }}
                  className="px-6 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs cursor-pointer"
                >
                  تسجيل الدخول للإدارة
                </button>
                <a
                  href="/?view=home"
                  className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-xs"
                >
                  الرئيسية
                </a>
              </div>
            </div>
          </main>
        </div>
      );
    }

    if (currentView === 'admin_course_add') {
      return (
        <Suspense fallback={viewLoadingFallback}>
          <AdminAddCoursePage
            courses={courses}
            onUpdateCourses={handleUpdateCourses}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </Suspense>
      );
    }

    if (selectedCourse && (!selectedCourse._isCatalogSummary || !isSelectedCourseHydrating)) {
      if (currentView === 'admin_course_lessons') {
        return (
          <Suspense fallback={viewLoadingFallback}>
            <CourseLessonManagerModal
              key={selectedCourse.id}
              course={selectedCourse}
              currentUser={currentUser}
              isOpen={true}
              standalonePage={true}
              onClose={() => window.location.assign('/admin/courses')}
              onSaveCourse={(updatedCourse) => {
                const exists = courses.some((c) => c.id === updatedCourse.id);
                const updated = exists
                  ? courses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
                  : [updatedCourse, ...courses];
                handleUpdateCourses(updated, true);
              }}
            />
          </Suspense>
        );
      }

      if (currentView === 'admin_course_edit') {
        return (
          <Suspense fallback={viewLoadingFallback}>
            <AdminEditCoursePage
              key={selectedCourse.id}
              course={selectedCourse}
              courses={courses}
              platformSettings={platformSettings}
              onUpdateCourses={handleUpdateCourses}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          </Suspense>
        );
      }

      if (currentView === 'admin_course_discount') {
        return (
          <Suspense fallback={viewLoadingFallback}>
            <AdminCourseDiscountPage
              key={selectedCourse.id}
              course={selectedCourse}
              courses={courses}
              onUpdateCourses={handleUpdateCourses}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          </Suspense>
        );
      }
    }

    if (isCloudLoading || isSelectedCourseHydrating) {
      return (
        <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-slate-900 dark:text-slate-100 flex flex-col font-sans" dir="rtl">
          <Suspense fallback={null}>
            <AdminStandaloneHeader title="جاري التحميل..." theme={theme} onToggleTheme={toggleTheme} />
          </Suspense>
          <main className="flex-1 flex items-center justify-center p-4">
            <div className="text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#E31B23] animate-spin mx-auto" />
              <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                جاري تحميل بيانات الكورس...
              </p>
            </div>
          </main>
        </div>
      );
    }

    return (
      <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-slate-900 dark:text-slate-100 flex flex-col font-sans" dir="rtl">
        <Suspense fallback={null}>
          <AdminStandaloneHeader title="الكورس غير موجود" theme={theme} onToggleTheme={toggleTheme} />
        </Suspense>
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center space-y-4 shadow-sm">
            <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
            <h3 className="text-lg font-black text-slate-900 dark:text-white">الكورس غير موجود</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تعذر العثور على الكورس المطلوب، ربما تم حذفه أو تغيير رابطه.
            </p>
            <a
              href="/admin/courses"
              className="inline-block px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs cursor-pointer"
            >
              العودة إلى إدارة الكورسات
            </a>
          </div>
        </main>
      </div>
    );
  }

  // Strictly lock Teaching Assistants to their assigned specialty workspace ONLY, hiding all other platform UI
  if (
    currentUser &&
    (currentUser.role === 'assistant' || currentUser.isAssistant || Boolean(currentUser.assistantSpecialty))
  ) {
    return (
      <Suspense fallback={viewLoadingFallback}>
        <AssistantWorkspaceView
          assistant={currentUser}
          allCourses={courses}
          allUsers={students}
          onUpdateCourses={handleUpdateCourses}
          onUpdateUsers={handleUpdateStudents}
          onNavigate={(view) => {
            setCurrentView(view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  const effectiveTeacher =
    currentUser?.role === 'teacher'
      ? currentUser
      : currentUser?.role === 'admin'
      ? selectedTeacherForView || currentUser
      : null;

  const defaultFallbackView: AppView = isAdminUser
    ? 'admin'
    : isTeacherUser
    ? 'teacher_dashboard'
    : isParentUser
    ? 'parent_portal'
    : 'home';

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-white dark:bg-[#0D0D0F] flex flex-col md:flex-row font-sans selection:bg-[#E31B23]/15 selection:text-[#E31B23] text-[#151515] dark:text-[#F4F4F5] transition-colors duration-200" dir="rtl">
      <AnimatedSidebar
        currentView={currentView}
        currentUser={currentUser}
        onNavigate={(view) => {
          setCurrentView(isParentUser ? 'parent_portal' : view);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onLogout={handleLogout}
        onOpenAuth={handleOpenAuth}
        activeAdminTab={adminRequestedTab || 'students'}
        onOpenAdminTab={(tab) => {
          if (isParentUser) return;
          setAdminRequestedTab(tab);
          setAdminTabNonce((n) => n + 1);
          setCurrentView('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenHomeVisualEditor={
          isAdminUser
            ? () => {
                setCurrentView('home');
                setIsHomeVisualEditorOpen(true);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            : undefined
        }
        onOpenThemeCustomizer={isAdminUser ? () => setIsThemeCustomizerOpen(true) : undefined}
      />
      <div className="flex-1 min-w-0 w-full flex flex-col transition-all duration-300">
        {/* Realtime Supabase Cloud Status Banner */}
        {cloudSyncNotice && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-md">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{cloudSyncNotice}</span>
          </div>
        )}

        <Navbar
          currentView={currentView}
          onNavigate={(view) => {
            setCurrentView(isParentUser ? 'parent_portal' : view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenAuth={handleOpenAuth}
          platformSettings={platformSettings}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenThemeCustomizer={isAdminUser ? () => setIsThemeCustomizerOpen(true) : undefined}
        />
        <main className="flex-1 min-w-0 w-full overflow-x-clip px-3 sm:px-6 lg:px-8 py-6 transition-all duration-300">
        {/* Session Expired / Renewal Prompt Banner */}
        {sessionExpiredNotice && currentUser && (
          <div className="mb-6 p-4 rounded-3xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="text-xs sm:text-sm font-black">{sessionExpiredNotice}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSessionExpiredNotice(null);
                  handleOpenAuth('login');
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer transition-colors"
              >
                إعادة تسجيل الدخول لتجديد الجلسة
              </button>
              <button
                type="button"
                onClick={() => setSessionExpiredNotice(null)}
                className="px-3 py-2 rounded-xl bg-amber-200/70 dark:bg-amber-900/50 hover:bg-amber-200 text-amber-900 dark:text-amber-200 text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}

        {/* Payment Result Toast Banner */}
        {paymentToast && (
          <div className={`mb-6 p-4 sm:p-5 rounded-3xl text-white shadow-xl flex items-center justify-between gap-4 border animate-fadeIn ${
            paymentToast.type === 'success'
              ? 'bg-[#16A34A] border-emerald-400/50'
              : 'bg-[#E31B23] border-[#B5121B]'
          }`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                {paymentToast.type === 'success' ? (
                  <CheckCircle className="w-6 h-6 text-white" />
                ) : (
                  <AlertCircle className="w-6 h-6 text-white" />
                )}
              </div>
              <span className="font-black text-sm sm:text-base">{paymentToast.message}</span>
            </div>
            <button
              onClick={() => setPaymentToast(null)}
              className="px-3.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-all cursor-pointer shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Realtime Account Activation Notice Banner */}
        {accountActivatedNotice && accountActivatedNotice.show && (
          <div className="mb-6 p-4 sm:p-5 rounded-3xl bg-[#16A34A] text-white shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4 border border-emerald-400/40 animate-fadeIn">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center shrink-0 border border-white/30 shadow-xs">
                <CheckCircle className="w-6 h-6 text-white" />
              </div>
              <div className="space-y-0.5">
                <div className="font-black text-sm sm:text-base flex items-center gap-2">
                  <span>🎉 تم تفعيل واعتماد الحساب رسمياً (Active)!</span>
                </div>
                <div className="text-white/90 text-xs sm:text-sm font-medium">
                  {accountActivatedNotice.message}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setCurrentView(accountActivatedNotice.targetView);
                  setAccountActivatedNotice(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-4 py-2.5 rounded-xl bg-white text-emerald-900 hover:bg-emerald-50 text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5"
              >
                <span>الانتقال للوحة التحكم الرئيسية 🚀</span>
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-3.5 py-2.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border border-white/30"
                title="إعادة تحميل التطبيق كاملاً"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة تحميل التطبيق (Reload) 🔄</span>
              </button>
              <button
                onClick={() => setAccountActivatedNotice(null)}
                className="p-2 rounded-xl hover:bg-white/20 text-white/80 hover:text-white transition-colors cursor-pointer"
                title="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {activeLiveAlert && (
          <div className="mb-5 p-4 rounded-3xl bg-gradient-to-l from-[#E31B23] via-[#B5121B] to-[#151515] text-white shadow-xl border border-[#E31B23]/40 flex flex-col sm:flex-row items-center justify-between gap-3 animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Radio className="w-6 h-6 text-white animate-pulse" />
              </div>
              <div className="text-right space-y-0.5">
                <div className="font-black text-sm sm:text-base">{activeLiveAlert.title}</div>
                <div className="text-xs text-white/90 font-bold">{activeLiveAlert.message}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  const target = courses.find((c) => c.id === activeLiveAlert.courseId);
                  const alertSessionId = activeLiveAlert.sessionId;
                  const alertMedia =
                    activeLiveAlert.lessonId || activeLiveAlert.videoId
                      ? {
                          lessonId: activeLiveAlert.lessonId,
                          videoId: activeLiveAlert.videoId,
                        }
                      : null;
                  setActiveLiveAlert(null);
                  if (alertSessionId) {
                    const livePath = `/live/${encodeURIComponent(alertSessionId)}`;
                    window.history.pushState({}, '', livePath);
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  } else if (target) {
                    const targetPath = buildPathFromState({
                      view: 'course_detail',
                      courseId: target.id,
                      media: alertMedia,
                    });
                    window.location.assign(targetPath);
                  } else {
                    window.location.assign('/courses');
                  }
                }}
                className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-white text-[#E31B23] hover:bg-[#E31B23]/15 font-black text-xs shadow-md cursor-pointer transition-all"
              >
                دخول المحاضرة المباشرة الآن 🔴
              </button>
              <button
                type="button"
                onClick={() => setActiveLiveAlert(null)}
                className="p-2 rounded-xl hover:bg-white/20 text-white/80 hover:text-white cursor-pointer"
                title="إغلاق التنبيه"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <Suspense fallback={viewLoadingFallback}>
        {currentUser && currentUser.role === 'student' && (currentUser.status === 'pending' || currentUser.status === 'rejected') && currentView !== 'home' ? (
          <StudentReviewStatus
            currentUser={currentUser}
            platformSettings={platformSettings}
            onRefreshStatus={handleRefreshStudentStatus}
            onLogout={handleLogout}
            onReSignup={handleReSignupAfterRejection}
            onGoToDashboard={() => {
              const target = getMainDashboardView(currentUser);
              setCurrentView(target);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateHome={() => {
              setCurrentView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : (
          <>
            {/* If pending and viewing home, display a non-restrictive notification banner */}
            {currentUser && currentUser.role === 'student' && (currentUser.status === 'pending' || currentUser.status === 'rejected') && currentView === 'home' && (
              <div className="mb-6 p-4 rounded-3xl bg-amber-500/10 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5 animate-spin" />
                  </div>
                  <div className="text-xs sm:text-sm">
                    <div className="font-black">حسابك قيد مراجعة وتدقيق الإدارة حالياً</div>
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                      يمكنك متابعة حالة الطلب أو إعادة تحميل التطبيق بمجرد اعتماد وتفعيل الحساب في السحابة.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    onClick={handleRefreshStudentStatus}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>التحقق من التفعيل</span>
                  </button>
                  <button
                    onClick={() => window.location.reload()}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 font-black text-xs transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة تحميل التطبيق 🔄</span>
                  </button>
                  <button
                    onClick={() => {
                      setCurrentView('courses');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-3.5 py-2 rounded-xl border border-amber-400/50 hover:bg-amber-200/50 text-amber-900 dark:text-amber-200 font-bold text-xs transition-colors cursor-pointer"
                  >
                    صفحة تفاصيل الطلب
                  </button>
                </div>
              </div>
            )}
            {currentView === 'home' && (
              <LandingHome
                platformSettings={platformSettings}
                courses={courses}
                currentUser={currentUser}
                teachers={students.filter((s) => s.role === 'teacher')}
                onNavigate={(view) => {
                  setIsHomeVisualEditorOpen(false);
                  setCurrentView(view);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onSelectCourse={handleSelectCourse}
                onSelectTeacher={(teacher) => {
                  setSelectedTeacherForView(teacher);
                  setCurrentView('teacher_profile');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenAuth={(mode) => handleOpenAuth(mode)}
                onEnrollCourse={handleEnrollCourseClick}
                onDeleteTeacher={handleDeleteTeacherAndCourses}
                isVisualEditMode={Boolean(isAdminUser && isHomeVisualEditorOpen)}
                onSaveVisualSettings={(updatedSettings) => {
                  handleUpdateSettings(updatedSettings);
                }}
                onExitVisualEditMode={() => {
                  setIsHomeVisualEditorOpen(false);
                  setCurrentView('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onUpdateCourses={handleUpdateCourses}
              />
            )}
            {currentView === 'courses' && (
              <CoursesView
                courses={courses}
                currentUser={currentUser}
                teachers={students.filter((s) => s.role === 'teacher')}
                onSelectCourse={handleSelectCourse}
                onSelectTeacher={(teacher) => {
                  setSelectedTeacherForView(teacher);
                  setCurrentView('teacher_profile');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenAuth={() => handleOpenAuth('login')}
                onUpdateUser={(updated) => {
                  handleUpdateStudents(students.map((s) => (s.id === updated.id ? updated : s)));
                  setCurrentUser(updated);
                  saveCurrentUser(updated);
                }}
                onUpdateCourses={handleUpdateCourses}
              />
            )}
            {currentView === 'my_courses' && !isAdminUser && !isTeacherUser && (
              <MyCoursesView currentUser={currentUser} courses={courses} onSelectCourse={handleSelectCourse} onNavigate={setCurrentView} onOpenAuth={(mode) => handleOpenAuth(mode)} />
            )}
            {currentView === 'forum' && <ForumView currentUser={currentUser} onOpenAuth={(mode) => handleOpenAuth(mode)} />}
            {currentView === 'notifications' && (
              <NotificationsView
                currentUser={currentUser}
                platformSettings={platformSettings}
                onNavigateHome={() => setCurrentView(defaultFallbackView)}
                onNavigateToAdmin={() => setCurrentView('admin')}
                onNavigateToCourses={() => setCurrentView('courses')}
              />
            )}
            {currentView === 'my_account' && !isTeacherUser && (
              <MyAccountView
                currentUser={currentUser}
                allCourses={courses}
                platformSettings={platformSettings}
                onLogout={handleLogout}
                onNavigate={setCurrentView}
                onUpdateUser={(updated) => {
                  handleUpdateStudents(students.map((s) => (s.id === updated.id ? updated : s)));
                  setCurrentUser(updated);
                  saveCurrentUser(updated);
                }}
                onUpdateCourses={handleUpdateCourses}
                onOpenAuth={(mode) => handleOpenAuth(mode)}
                onViewReview={(subId) => {
                  setActiveReviewSubmissionId(subId);
                  setCurrentView('exam_review');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}
            {currentView === 'exam_review' && (
              <ExamAttemptReviewPage
                submissionId={activeReviewSubmissionId || ''}
                currentUser={currentUser}
                allCourses={courses}
                onBack={() => {
                  setCurrentView('my_account');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onRequireAuth={() => handleOpenAuth('login')}
              />
            )}
            {currentView === 'my_account' && isTeacherUser && effectiveTeacher && (
              <TeacherPermissionsDashboard
                currentTeacher={effectiveTeacher}
                allCourses={courses}
                allStudents={students}
                onUpdateCourses={handleUpdateCourses}
                onUpdateStudents={handleUpdateStudents}
                onNavigate={setCurrentView}
                onLogout={handleLogout}
              />
            )}
            {currentView === 'student_dashboard' && (
              currentUser ? (
                <StudentDashboard
                  currentUser={currentUser}
                  courses={courses}
                  onSelectCourse={handleSelectCourse}
                  onNavigate={setCurrentView}
                  onTakeExam={(exam, course) => {
                    const matchedLesson = (course.lessons || []).find((l) =>
                      (l.exams || []).some((e) => e.id === exam.id)
                    );
                    const targetPath = buildPathFromState({
                      view: 'course_detail',
                      courseId: course.id,
                      media: exam?.id ? { lessonId: matchedLesson?.id || 'general', examId: exam.id } : null,
                    });
                    window.history.pushState({}, '', targetPath);
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }}
                  onUpdateUser={(updated) => {
                    handleUpdateStudents(students.map((s) => (s.id === updated.id ? updated : s)));
                    setCurrentUser(updated);
                    saveCurrentUser(updated);
                  }}
                  onRequireAuth={() => handleOpenAuth('login')}
                />
              ) : (
                <div className="max-w-md mx-auto py-16 text-center space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm" dir="rtl">
                  <div className="w-14 h-14 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] flex items-center justify-center mx-auto">
                    <Lock className="w-7 h-7" />
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white">حساب الطالب مطلوب</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    يرجى تسجيل الدخول أو إنشاء حساب طالب للوصول إلى لوحة الطالب وكورساتك.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          sessionStorage.setItem('post_auth_redirect_path', window.location.pathname);
                        } catch {}
                        handleOpenAuth('login');
                      }}
                      className="px-5 py-2.5 rounded-xl bg-[#E31B23] text-white font-black text-xs cursor-pointer"
                    >
                      تسجيل الدخول
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          sessionStorage.setItem('post_auth_redirect_path', window.location.pathname);
                        } catch {}
                        handleOpenAuth('signup');
                      }}
                      className="px-5 py-2.5 rounded-xl bg-slate-900 text-white font-black text-xs cursor-pointer"
                    >
                      إنشاء حساب
                    </button>
                  </div>
                </div>
              )
            )}
            {currentView === 'admin' && (
              <AdminDashboard
                currentUser={currentUser}
                courses={courses}
                students={students}
                platformSettings={platformSettings}
                requestedTab={adminRequestedTab}
                requestedTabNonce={adminTabNonce}
                onUpdateCourses={handleUpdateCourses}
                onUpdateStudents={handleUpdateStudents}
                onUpdateSettings={handleUpdateSettings}
                onOpenAuth={() => handleOpenAuth('login')}
                onOpenThemeCustomizer={() => setIsThemeCustomizerOpen(true)}
                onNavigateHome={() => {
                  setIsHomeVisualEditorOpen(false);
                  setCurrentView('home');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenHomeVisualEditor={() => {
                  setIsHomeVisualEditorOpen(true);
                  setCurrentView('home');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onActiveTabChange={(tab) => {
                  setAdminRequestedTab(tab);
                  if (tab !== 'manual_exam') {
                    setSelectedCourse(null);
                    setPendingCourseId(null);
                  }
                }}
              />
            )}
            {currentView === 'teacher_dashboard' && (
              effectiveTeacher ? (
                <TeacherPermissionsDashboard
                  currentTeacher={effectiveTeacher}
                  allCourses={courses}
                  allStudents={students}
                  onUpdateCourses={handleUpdateCourses}
                  onUpdateStudents={handleUpdateStudents}
                  onNavigate={(nextView) => {
                    if (nextView === 'teacher_add_course') {
                      setCurrentView('teacher_dashboard');
                      setTeacherRequestedTab('courses/new');
                      setTeacherRequestedCourseId(null);
                      setTeacherRequestedSubmissionId(null);
                      setTeacherRequestedStudentId(null);
                      return;
                    }
                    setCurrentView(nextView);
                  }}
                  onLogout={handleLogout}
                  onRequireAuth={() => handleOpenAuth('login')}
                  requestedTeacherTab={teacherRequestedTab}
                  requestedCourseId={teacherRequestedCourseId}
                  requestedSubmissionId={teacherRequestedSubmissionId}
                  requestedStudentId={teacherRequestedStudentId}
                  onTeacherRouteChange={({ tab, courseId, submissionId, studentId }) => {
                    setTeacherRequestedTab(tab);
                    setTeacherRequestedCourseId(courseId || null);
                    setTeacherRequestedSubmissionId(submissionId || null);
                    setTeacherRequestedStudentId(studentId || null);
                  }}
                />
              ) : (
                <div className="max-w-md mx-auto py-16 text-center space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm" dir="rtl">
                  <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                    <ShieldCheck className="w-8 h-8" />
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white">لوحة تحكم المعلم</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    يرجى تسجيل الدخول بحساب المعلم أولاً لعرض كورساتك ومتابعة طلابك وتصحيح الأسئلة المقالية.
                  </p>
                  <button
                    onClick={() => {
                      setCurrentView('login');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full py-3 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-colors cursor-pointer"
                  >
                    تسجيل الدخول كمعلم
                  </button>
                </div>
              )
            )}
            {(currentView === 'teacher_add_course' ||
              currentView === 'teacher_students' ||
              currentView === 'teacher_progress' ||
              currentView === 'teacher_grading') && (
              !effectiveTeacher ? (
                <div className="max-w-md mx-auto py-16 text-center space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm" dir="rtl">
                  <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] dark:text-[#E31B23] flex items-center justify-center mx-auto">
                    <ShieldCheck className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-black text-slate-900 dark:text-white">تسجيل الدخول كمعلم مطلوب</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                    هذه الصفحة مخصصة لحسابات المدرسين فقط. يرجى تسجيل الدخول بحساب المعلم أولاً للوصول لصلاحيات إدارة الكورسات والطلاب.
                  </p>
                  <div className="flex flex-col gap-2 pt-2">
                    <button
                      onClick={() => {
                        setCurrentView('login');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-full py-3 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-colors cursor-pointer"
                    >
                      تسجيل الدخول كمعلم
                    </button>
                    <button
                      onClick={() => {
                        setCurrentView(defaultFallbackView);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
                    >
                      العودة
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {currentView === 'teacher_add_course' && (
                    <TeacherAddCoursePage
                      currentTeacher={effectiveTeacher}
                      allCourses={courses}
                      onUpdateCourses={handleUpdateCourses}
                      onNavigate={(view) => {
                        setCurrentView(view);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  )}
                  {currentView === 'teacher_students' && (
                    <TeacherStudentsPage
                      currentTeacher={effectiveTeacher}
                      allCourses={courses}
                      allStudents={students}
                      onNavigate={(view) => {
                        setCurrentView(view);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  )}
                  {currentView === 'teacher_progress' && (
                    <TeacherStudentProgressPage
                      currentTeacher={effectiveTeacher}
                      allCourses={courses}
                      allStudents={students}
                      onNavigate={(view) => {
                        setCurrentView(view);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  )}
                  {currentView === 'teacher_grading' && (
                    <TeacherEssayGradingPage
                      currentTeacher={effectiveTeacher}
                      allCourses={courses}
                      allStudents={students}
                      onUpdateStudents={handleUpdateStudents}
                      onNavigate={(view) => {
                        setCurrentView(view);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  )}
                </>
              )
            )}
            {currentView === 'teacher_profile' && (
              (selectedTeacherForView || students.find((s) => s.role === 'teacher')) ? (
                <TeacherShowcaseView
                  teacher={(selectedTeacherForView || students.find((s) => s.role === 'teacher'))!}
                  allTeachers={students.filter((s) => s.role === 'teacher')}
                  courses={courses}
                  currentUser={currentUser}
                  platformSettings={platformSettings}
                  onBack={() => setCurrentView(defaultFallbackView)}
                  onSelectCourse={handleSelectCourse}
                  onSelectTeacher={(teacher) => {
                    setSelectedTeacherForView(teacher);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onDeleteTeacher={handleDeleteTeacherAndCourses}
                />
              ) : (
                <div className="py-20 text-center space-y-4 max-w-md mx-auto bg-white rounded-3xl p-8 border border-slate-200 shadow-xs">
                  <p className="text-slate-700 font-bold text-base">لا يوجد مدرس محدد لعرض صفحته حالياً</p>
                  <button
                    onClick={() => setCurrentView(defaultFallbackView)}
                    className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-colors"
                  >
                    العودة للرئيسية
                  </button>
                </div>
              )
            )}
            {currentView === 'parent_portal' && <ParentPortalView parentPhone={currentUser?.phone || ''} linkedStudents={currentUser?.linkedStudents || []} allCourses={courses} platformSettings={platformSettings} onLogout={handleLogout} onBackToHome={() => setCurrentView('parent_portal')} />}
            {(currentView === 'privacy' || currentView === 'terms') && (
              <PrivacyTermsModal
                isOpen={true}
                standalonePage={true}
                initialTab={currentView === 'terms' ? 'terms' : 'privacy'}
                onClose={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    setCurrentView(defaultFallbackView);
                    window.history.pushState({}, '', '/');
                  }
                }}
              />
            )}
          </>
        )}
        </Suspense>
      </main>
      {isParentUser ? (
        <footer className="mt-auto border-t border-[#E4E4E7] bg-[#F3F4F6] text-[#151515] transition-colors duration-200 dark:border-[#27272A] dark:bg-[#0D0D0F] dark:text-[#FFFFFF] theme-surface">
          <div className="mx-auto w-full max-w-7xl px-5 py-6 text-center text-xs font-medium text-neutral-500 dark:text-neutral-400">
            © {new Date().getFullYear()} {platformSettings.platformName || 'منصة المتفلسفة التعليمية'}. بوابة متابعة ولي الأمر (للقراءة فقط).
          </div>
        </footer>
      ) : (
      <footer className="mt-auto border-t border-[#E4E4E7] bg-[#F3F4F6] text-[#151515] transition-colors duration-200 dark:border-[#27272A] dark:bg-[#0D0D0F] dark:text-[#FFFFFF] theme-surface">
        <div className="mx-auto w-full max-w-7xl px-5 pt-12 pb-8 sm:px-8 lg:px-10">
          {/* Brand Header */}
          <div className="flex flex-col items-start gap-2.5 border-b border-[#E4E4E7] pb-8 dark:border-[#27272A]">
            <button
              type="button"
              onClick={() => {
                setCurrentView(defaultFallbackView);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="cursor-pointer rounded-xl text-right transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]"
              aria-label="العودة إلى الصفحة الرئيسية"
            >
              <img
                src="/assets/media/motafalsifa_wordmark.webp"
                alt="منصة المتفلسفة"
                width={900}
                height={305}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-14 w-auto max-w-full select-none object-contain sm:h-16"
              />
            </button>
            <p className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
              المنصة التعليمية المتكاملة للفلسفة والمنطق · بإشراف أ/ سوزان كريم الخولى
            </p>
          </div>

          {/* Main Grid: Platform Sections under Logo | Follow Us beside it + Support underneath */}
          <div className="grid grid-cols-1 items-start gap-10 py-10 sm:grid-cols-12 sm:gap-8 lg:gap-12">
            {/* أقسام المنصة */}
            <nav aria-label="أقسام المنصة" className="space-y-4 sm:col-span-4 lg:col-span-4">
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-extrabold text-[#151515] dark:text-white">
                  أقسام المنصة
                </h2>
                <div className="h-0.5 w-8 rounded-full bg-[#E31B23]" aria-hidden="true" />
              </div>
              <ul className="flex flex-col items-start gap-1 text-sm text-neutral-600 dark:text-neutral-300">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentView('courses');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                  >
                    كافة الكورسات والدروس
                  </button>
                </li>
                {currentUser ? (
                  <>
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentView(getMainDashboardView(currentUser));
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                      >
                        {isAdminUser
                          ? 'لوحة الإدارة والتحكم'
                          : isTeacherUser
                          ? 'لوحة تحكم المعلمة'
                          : currentUser.role === 'parent'
                          ? 'بوابة متابعة ولي الأمر'
                          : currentUser.role === 'assistant' || currentUser.isAssistant
                          ? 'مساحة عمل المساعد'
                          : 'لوحة الطالب ومتابعة التقدم'}
                      </button>
                    </li>
                    {currentUser.role === 'student' && (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentView('my_courses');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                        >
                          كورساتي المشترك بها
                        </button>
                      </li>
                    )}
                    {isAdminUser && (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setAdminRequestedTab('courses');
                            setAdminTabNonce((n) => n + 1);
                            setCurrentView('admin');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                        >
                          إدارة الكورسات
                        </button>
                      </li>
                    )}
                    {isTeacherUser && (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentView('teacher_progress');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                        >
                          متابعة تقدم الطلاب
                        </button>
                      </li>
                    )}
                  </>
                ) : (
                  <>
                    <li>
                      <button
                        type="button"
                        onClick={() => handleOpenAuth('signup')}
                        className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                      >
                        إنشاء حساب طالب
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => handleOpenAuth('login')}
                        className="inline-flex min-h-[40px] cursor-pointer items-center font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#E31B23] focus-visible:outline-none focus-visible:underline"
                      >
                        تسجيل الدخول
                      </button>
                    </li>
                  </>
                )}
              </ul>
            </nav>

            {/* تابعنا على منصات التواصل + الدعم الفني */}
            <div className="flex flex-col items-start gap-7 sm:col-span-8 lg:col-span-8">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h2 className="font-display text-base font-extrabold text-[#151515] dark:text-white">
                    تابعنا على منصات التواصل
                  </h2>
                  <div className="h-0.5 w-8 rounded-full bg-[#E31B23]" aria-hidden="true" />
                </div>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  تابع أحدث الشروحات والمراجعات والأخبار أولاً بأول عبر حساباتنا الرسمية.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href="https://youtu.be/-froqXMh2xI?si=zAt_eBIAZ8WoOWVu"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex h-11 shrink-0 items-center gap-2.5 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 text-sm font-bold whitespace-nowrap text-[#151515] transition-colors duration-150 hover:border-[#E31B23] hover:bg-[#E31B23] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23] dark:border-[#27272A] dark:bg-[#16161A] dark:text-[#FFFFFF] dark:hover:border-[#E31B23] dark:hover:bg-[#E31B23] dark:hover:text-white"
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0 text-[#E31B23] transition-colors duration-150 group-hover:text-white" aria-hidden="true">
                      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                    </svg>
                    <span>يوتيوب</span>
                  </a>
                  <a
                    href="https://www.facebook.com/share/1D5N6nsAsX/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex h-11 shrink-0 items-center gap-2.5 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 text-sm font-bold whitespace-nowrap text-[#151515] transition-colors duration-150 hover:border-[#151515] hover:bg-[#151515] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#151515] dark:border-[#27272A] dark:bg-[#16161A] dark:text-[#FFFFFF] dark:hover:border-[#FFFFFF] dark:hover:bg-[#FFFFFF] dark:hover:text-[#151515]"
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0 text-[#151515] transition-colors duration-150 group-hover:text-white dark:text-[#FFFFFF] dark:group-hover:text-[#151515]" aria-hidden="true">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                    </svg>
                    <span>فيسبوك</span>
                  </a>
                  <a
                    href="https://www.tiktok.com/@11_11_11enough?_r=1&_t=ZS-95CGmPOt29s"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex h-11 shrink-0 items-center gap-2.5 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 text-sm font-bold whitespace-nowrap text-[#151515] transition-colors duration-150 hover:border-[#151515] hover:bg-[#151515] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#151515] dark:border-[#27272A] dark:bg-[#16161A] dark:text-[#FFFFFF] dark:hover:border-[#FFFFFF] dark:hover:bg-[#FFFFFF] dark:hover:text-[#151515]"
                  >
                    <TikTokIcon className="h-4 w-4 shrink-0 text-[#151515] transition-colors duration-150 group-hover:text-white dark:text-[#FFFFFF] dark:group-hover:text-[#151515]" />
                    <span>تيك توك</span>
                  </a>
                </div>
              </div>

              {/* الدعم الفني */}
              <div className="w-full space-y-3 border-t border-[#E4E4E7] pt-6 dark:border-[#27272A]">
                <p className="font-display text-sm font-extrabold text-[#151515] dark:text-white">
                  الدعم الفني
                </p>
                <div className="flex flex-col items-start gap-3 md:flex-row md:items-center md:gap-4">
                  <a
                    href="https://wa.me/201551955096"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 shrink-0 items-center gap-2.5 rounded-xl bg-emerald-700 px-5 text-sm font-bold whitespace-nowrap text-white transition-colors duration-150 hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0D0D0F]"
                    title="الدعم الفني للمنصة"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" />
                    <span>تواصل عبر واتساب</span>
                  </a>
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    للمساعدة في الحساب أو الكورسات والاشتراكات
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Bar */}
          <div className="flex flex-col items-start justify-between gap-3 border-t border-neutral-200/80 pt-6 text-xs text-neutral-500 sm:flex-row sm:items-center dark:border-neutral-800/80 dark:text-neutral-400">
            <p className="font-medium">
              © {new Date().getFullYear()} {platformSettings.platformName || 'منصة المتفلسفة التعليمية'}. جميع الحقوق محفوظة.
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPrivacyTermsInitialTab('privacy');
                  setCurrentView('privacy');
                  window.history.pushState({}, '', '/privacy');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="cursor-pointer font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#151515] dark:hover:text-white"
              >
                سياسة الخصوصية
              </button>
              <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
              <button
                type="button"
                onClick={() => {
                  setPrivacyTermsInitialTab('terms');
                  setCurrentView('terms');
                  window.history.pushState({}, '', '/terms');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="cursor-pointer font-semibold whitespace-nowrap transition-colors duration-150 hover:text-[#151515] dark:hover:text-white"
              >
                الشروط والأحكام
              </button>
            </div>
          </div>
        </div>
      </footer>
      )}
      </div>
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal isOpen={isAuthModalOpen} initialMode={authInitialMode} onClose={() => setIsAuthModalOpen(false)} onAuthSuccess={handleAuthSuccess} supportWhatsapp={platformSettings.supportWhatsapp} />
        </Suspense>
      )}
      {isPrivacyTermsModalOpen && currentView !== 'privacy' && currentView !== 'terms' && (
        <Suspense fallback={null}>
          <PrivacyTermsModal isOpen={isPrivacyTermsModalOpen} initialTab={privacyTermsInitialTab} onClose={() => setIsPrivacyTermsModalOpen(false)} />
        </Suspense>
      )}
      {!isParentUser && (
        <Suspense fallback={null}>
          <FloatingSupportChat
            currentUser={currentUser}
            platformName={platformSettings.platformName}
            onOpenAdminSupport={() => {
              setAdminRequestedTab('support_chat');
              setAdminTabNonce((n) => n + 1);
              setCurrentView('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </Suspense>
      )}

      {/* Concurrent Device / Session Conflict Notification Modal */}
      {sessionConflictNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-[#E31B23]/20 dark:border-[#E31B23]/50 rounded-[32px] w-full max-w-md shadow-2xl p-6 sm:p-8 text-center space-y-5">
            <div className="w-16 h-16 rounded-3xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/40 text-[#E31B23] flex items-center justify-center mx-auto shadow-sm">
              <AlertCircle className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                تنبيه أمان الحساب
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                {sessionConflictNotice}
              </p>
            </div>
            <button
              onClick={() => {
                setSessionConflictNotice(null);
                handleOpenAuth('login');
              }}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-all shadow-md cursor-pointer"
            >
              تسجيل الدخول من جديد
            </button>
          </div>
        </div>
      )}
      {isAdminUser && themeModalNode}
    </div>
  );
}
