import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  LogOut,
  Save,
  Users,
  X,
  BookOpen,
  Upload,
  AlertCircle,
  Plus,
  Trash2,
  Edit,
  Layers,
  MessageSquare,
  Send,
  RefreshCw,
  Search,
  MessageCircle,
  UserPlus,
  Award,
  Key,
  Percent,
  Smartphone,
  Radio,
  Video,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppView,
  AssistantSpecialty,
  Course,
  CourseDeliveryMode,
  SchoolYearGrade,
  EssayGradingResult,
  LessonQAItem,
  StudentExamSubmission,
  User,
} from '../types';
import {
  getSavedSubmissions,
  saveSubmissions,
  fetchAndMergeSubmissions,
  saveUsers,
  saveSingleUserToServer,
  updateLocalUsersCacheOnly,
  getLastSingleUserSaveError,
  saveStudentEnrolledCourses,
  saveCourses,
  syncCoursesToServer,
  getLastServerCoursesSyncError,
  deleteCourseFromServer,
  addDeletedCourseId,
  mergeUsers,
} from '../data/initialData';
import { formatStudentDisplayName } from '../utils/nameUtils';
import { getClientAuthHeaders } from '../utils/authToken';
import { compressImageFile, uploadOptimizedImage } from '../utils/imageUtils';
import { ConfirmDialog } from './ConfirmDialog';
import { matchesUrlId } from '../utils/urlRouter';
const CourseLessonManagerModal = lazy(() => import('./CourseLessonManagerModal').then((m) => ({ default: m.CourseLessonManagerModal })));
import { TeacherAssistantsModal, getAssistantSpecialtyMeta } from './TeacherAssistantsModal';
import { ParentWhatsappReportModal, buildDirectParentWhatsappUrl } from './ParentWhatsappReportModal';
import { TeacherAccessCodesTab } from './TeacherAccessCodesTab';
import { WalletGatewayAdminTab } from './WalletGatewayAdminTab';
const LiveSessionsHub = lazy(() => import('./LiveSessionsHub').then((m) => ({ default: m.LiveSessionsHub })));

interface Props {
  currentTeacher: User;
  allCourses: Course[];
  allStudents: User[];
  onUpdateCourses?: (courses: Course[], skipPersist?: boolean) => void;
  onUpdateStudents?: (students: User[], skipPersist?: boolean) => void;
  onNavigate: (view: AppView) => void;
  onLogout: () => void;
  onRequireAuth?: () => void;
  lockedAssistantMode?: AssistantSpecialty;
  requestedTeacherTab?: string | null;
  requestedCourseId?: string | null;
  requestedSubmissionId?: string | null;
  requestedStudentId?: string | null;
  onTeacherRouteChange?: (next: {
    tab: string;
    courseId?: string | null;
    submissionId?: string | null;
    studentId?: string | null;
  }) => void;
}

const TEACHER_OWNER_NAME = 'أ/ سوزان كريم فهمي';

const getOwnedCourses = (teacher: User, courses: Course[], lockedAssistantMode?: AssistantSpecialty) => {
  // On this private single-teacher platform, أ/ سوزان كريم فهمي (and her assistants) own all platform courses
  if (
    lockedAssistantMode ||
    teacher.email?.toLowerCase() === 'almtflsft@gmail.com' ||
    teacher.role === 'teacher' ||
    teacher.role === 'admin'
  ) {
    return courses;
  }
  return courses.filter(
    (course) =>
      course.instructorId === teacher.id ||
      course.instructor === teacher.name ||
      course.teacherName === teacher.name
  );
};

export const TeacherPermissionsDashboard: React.FC<Props> = ({
  currentTeacher,
  allCourses,
  allStudents,
  onUpdateCourses,
  onUpdateStudents,
  onNavigate,
  onLogout,
  onRequireAuth,
  lockedAssistantMode,
  requestedTeacherTab,
  requestedCourseId,
  requestedSubmissionId,
  requestedStudentId,
  onTeacherRouteChange,
}) => {
  const [submissions, setSubmissions] = useState<StudentExamSubmission[]>(() => getSavedSubmissions());

  useEffect(() => {
    fetchAndMergeSubmissions().then(setSubmissions).catch(() => {});
    const handleSubUpdate = (e: any) => {
      if (Array.isArray(e.detail)) setSubmissions(e.detail);
    };
    window.addEventListener('al_motafalsifa_submissions_updated', handleSubUpdate);
    return () => window.removeEventListener('al_motafalsifa_submissions_updated', handleSubUpdate);
  }, []);

  type TeacherMainTab =
    | 'home'
    | 'scientific_support'
    | 'courses'
    | 'live'
    | 'students'
    | 'grading'
    | 'parent_reports'
    | 'assistants'
    | 'access_codes'
    | 'coupons'
    | 'vodafone_cash';

  const resolveMainTabFromRoute = (routeTab?: string | null): TeacherMainTab => {
    if (lockedAssistantMode === 'essay_grading') return 'grading';
    if (lockedAssistantMode === 'content_management') return 'courses';
    if (!routeTab || routeTab === 'home') return 'home';
    if (routeTab === 'scientific_support') return 'scientific_support';
    if (routeTab === 'courses' || routeTab.startsWith('courses/') || routeTab === 'quick_coupons') return 'courses';
    if (routeTab === 'live') return 'live';
    if (routeTab === 'students') return 'students';
    if (routeTab === 'grading' || routeTab.startsWith('grading/')) return 'grading';
    if (routeTab === 'parent_reports' || routeTab.startsWith('parent_reports/')) return 'parent_reports';
    if (routeTab === 'assistants' || routeTab.startsWith('assistants/')) return 'assistants';
    if (routeTab === 'access_codes') return 'access_codes';
    if (routeTab === 'coupons') return 'coupons';
    if (routeTab === 'vodafone_cash') return 'vodafone_cash';
    return 'home';
  };

  const [activeTab, setActiveTabState] = useState<TeacherMainTab>(() => resolveMainTabFromRoute(requestedTeacherTab));

  const [gradingSubView, setGradingSubView] = useState<'essay' | 'scores'>('essay');
  const [showCouponsModal, setShowCouponsModal] = useState(false);

  const navigateTeacherRoute = (
    tab: string,
    params?: { courseId?: string | null; submissionId?: string | null; studentId?: string | null }
  ) => {
    const main = resolveMainTabFromRoute(tab);
    setActiveTabState(main);
    if (onTeacherRouteChange) {
      onTeacherRouteChange({
        tab,
        courseId: params?.courseId || null,
        submissionId: params?.submissionId || null,
        studentId: params?.studentId || null,
      });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const setActiveTab = (tab: TeacherMainTab) => {
    navigateTeacherRoute(tab);
  };

  const [isAssistantsModalOpen, setIsAssistantsModalOpen] = useState(false);
  const [selectedSubmission, setSelectedSubmission] = useState<StudentExamSubmission | null>(null);
  const [draftGrades, setDraftGrades] = useState<Record<string, EssayGradingResult>>({});
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Scientific Support (Lesson Q&A) state
  const [qaItems, setQaItems] = useState<LessonQAItem[]>([]);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaFilter, setQaFilter] = useState<'all' | 'unanswered' | 'resolved'>('unanswered');
  const [qaCourseFilter, setQaCourseFilter] = useState<string>('all');
  const [qaReplyDrafts, setQaReplyDrafts] = useState<Record<string, string>>({});
  const [sendingQaId, setSendingQaId] = useState<string | null>(null);

  // Students & Subscriptions search + Parent Report modal
  const [studentSearch, setStudentSearch] = useState('');
  const [reportSearch, setReportSearch] = useState('');
  const [reportModalStudent, setReportModalStudent] = useState<User | null>(null);

  // Course Management States
  const [isAddCourseModalOpen, setIsAddCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [pendingDeleteCourse, setPendingDeleteCourse] = useState<{ id: string; title: string } | null>(null);

  const teacherDisplayName =
    currentTeacher.email?.toLowerCase() === 'almtflsft@gmail.com'
      ? TEACHER_OWNER_NAME
      : currentTeacher.name || TEACHER_OWNER_NAME;
  const teacherSubject = currentTeacher.subject || 'الفلسفة والمنطق';
  const teacherSpecialty = currentTeacher.specialty || 'عام لجميع الشعب';

  const [courseTitle, setCourseTitle] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<CourseDeliveryMode>('recorded');
  const [courseYear, setCourseYear] = useState<SchoolYearGrade>('الصف الأول الثانوي');
  const [courseDivision, setCourseDivision] = useState<string>('');
  const [coursePrice, setCoursePrice] = useState<number | ''>('');
  const [courseDescription, setCourseDescription] = useState('');
  const [courseCoverImage, setCourseCoverImage] = useState('');
  const [managingLessonsCourse, setManagingLessonsCourse] = useState<Course | null>(null);
  const [isSavingCourse, setIsSavingCourse] = useState(false);
  const hydratedCourseRouteKeyRef = useRef<string>('');

  // Mux & Agora Video Upload / Live Streaming Infrastructure State for Teacher
  const [muxStatus, setMuxStatus] = useState<any>(null);
  const [agoraStatus, setAgoraStatus] = useState<any>(null);
  const [isUpdatingMediaServer, setIsUpdatingMediaServer] = useState(false);
  const [savingEnrollmentKey, setSavingEnrollmentKey] = useState<string | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadTeacherMediaInfra = async () => {
    try {
      const [muxRes, agoraRes] = await Promise.all([
        fetch('/api/mux/dual-account/status', { signal: AbortSignal.timeout(12000) }).then((r) => r.json()).catch(() => null),
        fetch('/api/live/agora/config', { signal: AbortSignal.timeout(12000) }).then((r) => r.json()).catch(() => null),
      ]);
      if (muxRes?.success) setMuxStatus(muxRes);
      if (agoraRes?.success) setAgoraStatus(agoraRes);
    } catch {}
  };

  useEffect(() => {
    if (activeTab === 'live' || activeTab === 'courses') {
      loadTeacherMediaInfra();
    }
  }, [activeTab]);

  // Synchronize URL-driven dedicated teacher sub-pages (supports direct links, refresh & browser back/forward)
  useEffect(() => {
    if (lockedAssistantMode) return;
    const rt = requestedTeacherTab || 'home';
    setActiveTabState(resolveMainTabFromRoute(rt));

    setShowCouponsModal(rt === 'quick_coupons');
    setIsAssistantsModalOpen(rt === 'assistants/manage');

    const routeKey = `${rt}::${requestedCourseId || ''}`;

    if (rt === 'courses/new') {
      if (hydratedCourseRouteKeyRef.current !== routeKey) {
        hydratedCourseRouteKeyRef.current = routeKey;
        setEditingCourse(null);
        setCourseTitle('');
        setDeliveryMode('recorded');
        setCourseYear('الصف الأول الثانوي');
        setCourseDivision(teacherSpecialty && teacherSpecialty !== 'عام لجميع الشعب' ? teacherSpecialty : '');
        setCoursePrice('');
        setCourseDescription('');
        setCourseCoverImage('');
      }
      setIsAddCourseModalOpen(true);
      setManagingLessonsCourse(null);
    } else if (rt === 'courses/edit' && requestedCourseId) {
      const target = allCourses.find((c) => matchesUrlId(c.id, requestedCourseId));
      if (target) {
        if (hydratedCourseRouteKeyRef.current !== routeKey) {
          hydratedCourseRouteKeyRef.current = routeKey;
          setEditingCourse(target);
          setCourseTitle(target.title || '');
          setDeliveryMode(target.deliveryMode || 'recorded');
          setCourseYear((target.schoolYear || 'الصف الأول الثانوي') as SchoolYearGrade);
          setCourseDivision(target.division || '');
          setCoursePrice(target.price ?? '');
          setCourseDescription(target.description || '');
          setCourseCoverImage(target.coverImage || '');
        }
        setIsAddCourseModalOpen(true);
      } else {
        setEditingCourse(null);
        setIsAddCourseModalOpen(true);
      }
      setManagingLessonsCourse(null);
    } else if (rt === 'courses/lessons' && requestedCourseId) {
      const target = allCourses.find((c) => matchesUrlId(c.id, requestedCourseId));
      if (target) {
        setManagingLessonsCourse((prev) => (prev?.id === target.id ? prev : target));
      }
      hydratedCourseRouteKeyRef.current = '';
      setIsAddCourseModalOpen(false);
    } else {
      hydratedCourseRouteKeyRef.current = '';
      setIsAddCourseModalOpen(false);
      setManagingLessonsCourse(null);
    }

    if (rt === 'grading/detail' && requestedSubmissionId) {
      const targetSub = submissions.find((s) => s.submissionId === requestedSubmissionId);
      if (targetSub) {
        setSelectedSubmission((prev) => {
          if (prev?.submissionId === targetSub.submissionId) return prev;
          const grades = Object.fromEntries(
            Object.entries(targetSub.essayGrades || {}).map(([questionId, grade]) => [
              questionId,
              { ...grade },
            ])
          );
          setDraftGrades(grades);
          return targetSub;
        });
      }
    } else {
      setSelectedSubmission(null);
    }

    if (rt === 'parent_reports/detail' && requestedStudentId) {
      const targetSt = allStudents.find((s) => matchesUrlId(s.id, requestedStudentId));
      setReportModalStudent(targetSt || null);
    } else {
      setReportModalStudent(null);
    }
  }, [
    lockedAssistantMode,
    requestedTeacherTab,
    requestedCourseId,
    requestedSubmissionId,
    requestedStudentId,
    allCourses,
    allStudents,
    submissions,
    teacherSpecialty,
  ]);

  const handleTeacherSwitchMux = async (target: 1 | 2) => {
    setIsUpdatingMediaServer(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/mux/dual-account/switch', {
        method: 'POST',
        headers,
        body: JSON.stringify({ target }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setMuxStatus(data);
        showToast(data.message || `تم تفعيل حساب Mux رقم ${target} بنجاح ✅`);
      } else {
        showToast(data?.error || 'تعذر تبديل حساب Mux.', 'error');
      }
    } catch {
      showToast('تعذر الاتصال بالخادم.', 'error');
    } finally {
      setIsUpdatingMediaServer(false);
    }
  };

  const handleTeacherVerifyMuxSigningKey = async () => {
    setIsUpdatingMediaServer(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/mux/signing-key/create', {
        method: 'POST',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        await loadTeacherMediaInfra();
        showToast(data.message || 'تم التحقق من مفتاح توقيع Mux وتفعيله بنجاح 🔒');
      } else {
        showToast(data?.error || 'تعذر تفعيل مفتاح التوقيع.', 'error');
      }
    } catch {
      showToast('تعذر الاتصال بالخادم.', 'error');
    } finally {
      setIsUpdatingMediaServer(false);
    }
  };

  const handleTeacherSwitchAgora = async (target: 1 | 2) => {
    setIsUpdatingMediaServer(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/live/agora/switch-account', {
        method: 'POST',
        headers,
        body: JSON.stringify({ target }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setAgoraStatus(data);
        showToast(data.message || `تم تفعيل حساب Agora رقم ${target} بنجاح ✅`);
      } else {
        showToast(data?.error || 'تعذر تبديل حساب Agora.', 'error');
      }
    } catch {
      showToast('تعذر الاتصال بالخادم.', 'error');
    } finally {
      setIsUpdatingMediaServer(false);
    }
  };

  const courses = useMemo(
    () => getOwnedCourses(currentTeacher, allCourses, lockedAssistantMode),
    [currentTeacher, allCourses, lockedAssistantMode]
  );
  const courseIds = useMemo(() => new Set(courses.map((course) => course.id)), [courses]);

  const registeredStudents = useMemo(
    () =>
      allStudents.filter(
        (u) => u.role !== 'teacher' && u.role !== 'admin' && u.role !== 'assistant' && !u.isAssistant
      ),
    [allStudents]
  );

  const totalSubscriptionsCount = useMemo(
    () =>
      registeredStudents.reduce(
        (sum, st) =>
          sum + (st.enrolledCourseIds || []).filter((cid) => courseIds.has(cid)).length,
        0
      ),
    [registeredStudents, courseIds]
  );

  const teacherAssistants = useMemo(
    () =>
      allStudents.filter(
        (u) =>
          (u.role === 'assistant' || u.isAssistant) &&
          (currentTeacher.email?.toLowerCase() === 'almtflsft@gmail.com' ||
            u.assistantForTeacherId === currentTeacher.id ||
            u.assistantForTeacherId === 'teacher-1791139743075' ||
            u.assistantForTeacherName === currentTeacher.name ||
            u.assistantForTeacherName?.includes('سوزان'))
      ),
    [allStudents, currentTeacher]
  );

  // تحميل احتياطي لبيانات الطلاب: لو القائمة وصلت فاضية (فشل تحميل صامت أو جلسة لسه بتتهيأ)
  // بنجيبها من /api/users مرة واحدة ونمرّرها للتطبيق من غير ما نكتبها على السيرفر.
  const studentsSelfHealRef = useRef(false);
  useEffect(() => {
    if (lockedAssistantMode || studentsSelfHealRef.current) return;
    const hasAnyStudent = allStudents.some(
      (u) => u.role !== 'teacher' && u.role !== 'admin' && u.role !== 'assistant' && !u.isAssistant
    );
    if (hasAnyStudent) return;
    studentsSelfHealRef.current = true;
    (async () => {
      try {
        const headers = await getClientAuthHeaders();
        if (!headers.Authorization) return;
        const res = await fetch('/api/users', { headers });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const list = Array.isArray(data?.users) ? data.users : [];
        if (list.length === 0) return;
        onUpdateStudents?.(mergeUsers(allStudents, list), true);
      } catch {}
    })();
  }, [allStudents, lockedAssistantMode, onUpdateStudents]);

  const loadLessonQA = async () => {
    setQaLoading(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/lesson-qa', { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.items)) {
          setQaItems(data.items);
        }
      }
    } catch {
      // ignore transient error
    } finally {
      setQaLoading(false);
    }
  };

  useEffect(() => {
    if (!lockedAssistantMode) {
      loadLessonQA();
    }
  }, [lockedAssistantMode]);

  const handleSendQaReply = async (qaId: string) => {
    const text = (qaReplyDrafts[qaId] || '').trim();
    if (!text) return;
    setSendingQaId(qaId);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/lesson-qa/${encodeURIComponent(qaId)}/reply`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          authorId: currentTeacher.id,
          authorName: teacherDisplayName,
          authorRole: 'teacher',
          text,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.item) {
          setQaItems((prev) => prev.map((it) => (it.id === qaId ? data.item : it)));
        }
        setQaReplyDrafts((prev) => ({ ...prev, [qaId]: '' }));
        showToast('تم إرسال الرد العلمي للطالب بنجاح ✅');
      } else {
        showToast('تعذر إرسال الرد حالياً، يرجى المحاولة مرة أخرى', 'error');
      }
    } catch {
      showToast('حدث خطأ أثناء الاتصال بالخادم', 'error');
    } finally {
      setSendingQaId(null);
    }
  };

  const handleOpenAddCourse = (defaultMode: CourseDeliveryMode = 'recorded') => {
    setEditingCourse(null);
    setCourseTitle('');
    setDeliveryMode(defaultMode);
    setCourseYear('الصف الأول الثانوي');
    setCourseDivision(teacherSpecialty && teacherSpecialty !== 'عام لجميع الشعب' ? teacherSpecialty : '');
    setCoursePrice('');
    setCourseDescription('');
    setCourseCoverImage('');
    setIsAddCourseModalOpen(true);
    if (!lockedAssistantMode) {
      navigateTeacherRoute('courses/new');
    }
  };

  const handleOpenEditCourse = (course: Course) => {
    hydratedCourseRouteKeyRef.current = `courses/edit::${course.id}`;
    setEditingCourse(course);
    setCourseTitle(course.title || '');
    setDeliveryMode(course.deliveryMode || 'recorded');
    setCourseYear((course.schoolYear || 'الصف الأول الثانوي') as SchoolYearGrade);
    setCourseDivision(course.division || '');
    setCoursePrice(course.price ?? '');
    setCourseDescription(course.description || '');
    setCourseCoverImage(course.coverImage || '');
    setIsAddCourseModalOpen(true);
    if (!lockedAssistantMode) {
      navigateTeacherRoute('courses/edit', { courseId: course.id });
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingCourse) return;
    if (!courseTitle.trim()) {
      showToast('يرجى إدخال اسم الكورس', 'error');
      return;
    }

    const effectiveDivision =
      teacherSpecialty && teacherSpecialty !== 'عام لجميع الشعب'
        ? teacherSpecialty
        : courseDivision;

    const nowIso = new Date().toISOString();
    let updated: Course[];
    if (editingCourse) {
      updated = allCourses.map((c) =>
        c.id === editingCourse.id
          ? {
              ...c,
              title: courseTitle.trim(),
              deliveryMode,
              schoolYear: courseYear,
              division: effectiveDivision,
              price: Number(coursePrice) || 0,
              description: courseDescription.trim(),
              coverImage: courseCoverImage,
              subject: c.subject || teacherSubject,
              instructor: c.instructor || TEACHER_OWNER_NAME,
              teacherName: c.teacherName || TEACHER_OWNER_NAME,
              revision: Number((c as any).revision || 1) + 1,
              updatedAt: nowIso,
            }
          : c
      );
    } else {
      const newCourse: Course = {
        id: `course-teacher-${Date.now()}`,
        title: courseTitle.trim(),
        deliveryMode,
        schoolYear: courseYear,
        division: effectiveDivision,
        price: Number(coursePrice) || 0,
        priceCurrency: 'ج.م',
        description: courseDescription.trim(),
        instructor: TEACHER_OWNER_NAME,
        instructorId: currentTeacher.id || 'teacher-1791139743075',
        teacherName: TEACHER_OWNER_NAME,
        teacherSubject,
        subject: teacherSubject,
        branch: 'literary',
        isLocked: false,
        lessons: [],
        exams: [],
        isPublished: true,
        createdAt: new Date().toISOString().split('T')[0],
        updatedAt: nowIso,
        coverImage: courseCoverImage,
      };
      updated = [newCourse, ...allCourses];
    }

    setIsSavingCourse(true);
    try {
      onUpdateCourses?.(updated);
      const synced = await syncCoursesToServer(updated);
      if (!synced) {
        const errText = getLastServerCoursesSyncError() || 'تم الحفظ محلياً، تعذر حفظ التعديل على الخادم.';
        showToast(errText, 'error');
      } else {
        showToast(
          editingCourse
            ? 'تم حفظ تعديلات الكورس على المنصة بنجاح ✅'
            : 'تم إنشاء الكورس بنجاح وسيظهر للطلاب فوراً ✅'
        );
      }
      hydratedCourseRouteKeyRef.current = '';
      setIsAddCourseModalOpen(false);
      if (!lockedAssistantMode) {
        navigateTeacherRoute('courses');
      }
    } finally {
      setIsSavingCourse(false);
    }
  };

  const handleDeleteCourse = (courseId: string, title: string) => {
    setPendingDeleteCourse({ id: courseId, title });
  };

  const confirmDeleteCourse = () => {
    if (!pendingDeleteCourse) return;
    const { id: courseId } = pendingDeleteCourse;
    setPendingDeleteCourse(null);
    addDeletedCourseId(courseId);
    const updated = allCourses.filter((c) => c.id !== courseId);
    onUpdateCourses?.(updated);
    saveCourses(updated);
    deleteCourseFromServer(courseId)
      .then((ok) => {
        if (ok === false) {
          showToast('تم الحذف محلياً، تعذر تأكيد الحذف من السحابة حالياً.', 'error');
        } else {
          showToast('تم حذف الكورس بنجاح', 'success');
        }
      })
      .catch(() => {
        showToast('تعذر الاتصال بالخادم لحذف الكورس نهائياً.', 'error');
      });
  };

  const ownedExamIds = useMemo(() => {
    const ids = new Set<string>();
    courses.forEach((c) => {
      (c.exams || []).forEach((e) => ids.add(e.id));
      (c.lessons || []).forEach((l) => {
        (l.exams || []).forEach((e) => ids.add(e.id));
        (l.videos || []).forEach((v) => {
          if (v.quiz?.id) ids.add(v.quiz.id);
        });
      });
    });
    return ids;
  }, [courses]);

  const visibleSubmissions = useMemo(
    () =>
      submissions.filter(
        (submission) =>
          (submission.courseId && courseIds.has(submission.courseId)) ||
          (submission.examId && ownedExamIds.has(submission.examId))
      ),
    [submissions, courseIds, ownedExamIds]
  );

  const pendingGradingCount = useMemo(
    () => visibleSubmissions.filter((s) => s.status === 'under_review').length,
    [visibleSubmissions]
  );

  const getStudentName = (submission: StudentExamSubmission) =>
    formatStudentDisplayName(
      submission.studentName ||
      allStudents.find((student) => student.id === submission.studentId)
    );

  const getCourse = (submission: StudentExamSubmission) =>
    courses.find((course) => course.id === submission.courseId);

  const enrolledCount = (courseId: string) =>
    registeredStudents.filter((student) => student.enrolledCourseIds?.includes(courseId)).length;

  const openEssayReview = (submission: StudentExamSubmission) => {
    const grades = Object.fromEntries(
      Object.entries(submission.essayGrades || {}).map(([questionId, grade]) => [
        questionId,
        { ...grade },
      ])
    );
    setDraftGrades(grades);
    setSelectedSubmission(submission);
    if (!lockedAssistantMode) {
      navigateTeacherRoute('grading/detail', { submissionId: submission.submissionId });
    }
  };

  const handleGradeImageUpload = (questionId: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    getClientAuthHeaders()
      .then((headers) => uploadOptimizedImage(file, 'grading_models', 1000, 0.75, headers))
      .then((compressed) => {
      if (compressed) {
        setDraftGrades((current) => ({
          ...current,
          [questionId]: {
            ...(current[questionId] || {
              questionId,
              awardedMarks: 0,
              maxMarks: 20,
              feedback: '',
              strengths: [],
              missingPoints: [],
              improvementTip: '',
            }),
            modelAnswerImage: compressed,
          },
        }));
      }
    });
  };

  const saveEssayReview = async () => {
    if (!selectedSubmission) return;
    const mcqScore =
      Number((selectedSubmission as any).mcqScore) ||
      selectedSubmission.totalScore -
        Object.values(selectedSubmission.essayGrades || {}).reduce(
          (sum, grade) => sum + (grade.awardedMarks || 0),
          0
        );
    const totalScore =
      mcqScore +
      Object.values(draftGrades).reduce((sum, grade) => sum + (grade.awardedMarks || 0), 0);
    const percentage =
      selectedSubmission.maxScore > 0 ? Math.round((totalScore / selectedSubmission.maxScore) * 100) : 0;
    const updatedSubmission: StudentExamSubmission = {
      ...selectedSubmission,
      essayGrades: draftGrades,
      status: 'graded',
      totalScore,
      percentage,
      passed: percentage >= ((selectedSubmission as any).passingPercentage || 60),
      reviewedAt: new Date().toLocaleDateString('ar-EG'),
      reviewedBy: teacherDisplayName,
    };

    const updated = submissions.map((item) =>
      item.submissionId === selectedSubmission.submissionId ? updatedSubmission : item
    );
    setSubmissions(updated);
    saveSubmissions(updated);

    if (selectedSubmission.studentId) {
      let targetStudent: User | null = null;
      const updatedStudents = allStudents.map((student) => {
        if (student.id === selectedSubmission.studentId) {
          const updatedStudent = {
            ...student,
            updatedAt: new Date().toISOString(),
            examResults: {
              ...(student.examResults || {}),
              [selectedSubmission.examId]: {
                ...(student.examResults?.[selectedSubmission.examId] || {}),
                score: totalScore,
                maxScore: selectedSubmission.maxScore,
                percentage,
                passed: percentage >= ((selectedSubmission as any).passingPercentage || 60),
                status: 'graded' as const,
                completedAt: new Date().toISOString().split('T')[0],
              },
            },
          };
          targetStudent = updatedStudent;
          return updatedStudent;
        }
        return student;
      });
      onUpdateStudents?.(updatedStudents);
      saveUsers(updatedStudents);
      if (targetStudent) {
        saveSingleUserToServer(targetStudent).then((ok) => {
          if (!ok) {
            showToast(getLastSingleUserSaveError() || 'تم التصحيح محلياً، تعذر تحديث ملف الطالب في السحابة.', 'error');
          }
        }).catch(() => {
          showToast('تعذر الاتصال بالخادم لحفظ درجة الطالب سحابياً.', 'error');
        });
      }
    }

    try {
      const gradeHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const gradeRes = await fetch('/api/teacher/grade-essay', {
        method: 'POST',
        headers: gradeHeaders,
        body: JSON.stringify({
          submissionId: selectedSubmission.submissionId,
          courseId: selectedSubmission.courseId,
          essayGrades: draftGrades,
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (!gradeRes.ok) {
        const errData = await gradeRes.json().catch(() => null);
        showToast(errData?.error || 'تم الحفظ محلياً، تعذر تأكيد حفظ التصحيح على السيرفر.', 'error');
        return;
      }
    } catch {
      showToast('تم الحفظ محلياً، تعذر الوصول للسيرفر لتوثيق التصحيح.', 'error');
      return;
    }

    showToast(`تم اعتماد وتصحيح إجابات الطالب (${getStudentName(selectedSubmission)}) بنجاح!`);
    setSelectedSubmission(null);
    if (!lockedAssistantMode) {
      navigateTeacherRoute('grading');
    }
  };

  const filteredQaItems = useMemo(() => {
    return qaItems.filter((item) => {
      if (qaCourseFilter !== 'all' && item.courseId !== qaCourseFilter) return false;
      const hasStaffReply = (item.replies || []).some((r) => r.authorRole !== 'student');
      if (qaFilter === 'unanswered') return !item.isResolved && !hasStaffReply;
      if (qaFilter === 'resolved') return Boolean(item.isResolved || hasStaffReply);
      return true;
    });
  }, [qaItems, qaFilter, qaCourseFilter]);

  const unansweredQaCount = useMemo(
    () =>
      qaItems.filter(
        (it) => !it.isResolved && !(it.replies || []).some((r) => r.authorRole !== 'student')
      ).length,
    [qaItems]
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return registeredStudents;
    return registeredStudents.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.phone?.includes(q) ||
        s.email?.toLowerCase().includes(q) ||
        s.parentPhone?.includes(q)
    );
  }, [registeredStudents, studentSearch]);

  const filteredReportStudents = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    if (!q) return registeredStudents;
    return registeredStudents.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.phone?.includes(q) ||
        s.parentPhone?.includes(q) ||
        s.fatherPhone?.includes(q)
    );
  }, [registeredStudents, reportSearch]);

  return (
    <div className="space-y-8 animate-fadeIn pb-16 min-w-0 w-full" dir="rtl">
      {/* Feedback Toast */}
      {toastMsg && (
        <div
          className={`fixed top-6 left-1/2 -translate-x-1/2 z-50 px-6 py-3.5 rounded-2xl shadow-xl border text-xs sm:text-sm font-black flex items-center gap-2.5 animate-bounce ${
            toastMsg.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500 shadow-emerald-600/30'
              : 'bg-[#E31B23] text-white border-[#E31B23] shadow-[#E31B23]/30'
          }`}
        >
          {toastMsg.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {/* Admin-Style Top Teacher Departments Navigation Bar (always visible across main sections; each tab has its own URL) */}
      {!lockedAssistantMode &&
        !managingLessonsCourse &&
        !reportModalStudent &&
        !isAssistantsModalOpen &&
        !showCouponsModal &&
        !selectedSubmission &&
        !isAddCourseModalOpen && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-black text-slate-900 dark:text-white text-sm">
                أقسام لوحة المعلمة ({teacherDisplayName})
              </span>
              <span className="hidden sm:inline text-[11px] text-slate-400">| {teacherSubject}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>القسم المفتوح:</span>
                <span className="font-black text-[#E31B23]">
                  {activeTab === 'home' && '🏠 نظرة عامة'}
                  {activeTab === 'students' && '👥 الطلاب والاشتراكات'}
                  {activeTab === 'courses' && '📚 إدارة الكورسات'}
                  {activeTab === 'live' && '🔴 البث المباشر'}
                  {activeTab === 'grading' && '📝 تصحيح المقالي'}
                  {activeTab === 'scientific_support' && '💬 الدعم العلمي'}
                  {activeTab === 'parent_reports' && '📲 تقارير أولياء الأمور'}
                  {activeTab === 'assistants' && '🧑‍🏫 المعلمون المساعدون'}
                  {activeTab === 'access_codes' && '🔑 أكواد الكورسات والشحن'}
                  {activeTab === 'coupons' && '🏷️ كوبونات الخصم'}
                  {activeTab === 'vodafone_cash' && '📱 فودافون كاش (SMS)'}
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-1.5 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>خروج</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700">
            {[
              {
                tab: 'home' as const,
                href: '/teacher/dashboard',
                label: 'الرئيسية',
                icon: BarChart3,
                activeClass: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md',
              },
              {
                tab: 'students' as const,
                href: '/teacher/students',
                label: 'الطلاب والاشتراكات',
                count: registeredStudents.length,
                icon: Users,
                activeClass: 'bg-[#E31B23] text-white shadow-md shadow-[#E31B23]/25',
              },
              {
                tab: 'courses' as const,
                href: '/teacher/courses',
                label: 'إدارة الكورسات',
                count: courses.length,
                icon: BookOpen,
                activeClass: 'bg-[#E31B23] text-white shadow-md shadow-[#E31B23]/25',
              },
              {
                tab: 'live' as const,
                href: '/teacher/live',
                label: 'البث المباشر',
                icon: Radio,
                activeClass: 'bg-[#E31B23] text-white shadow-md shadow-[#E31B23]/25',
              },
              {
                tab: 'grading' as const,
                href: '/teacher/grading',
                label: 'تصحيح المقالي',
                count: pendingGradingCount,
                icon: ClipboardCheck,
                activeClass: 'bg-amber-600 text-white shadow-md shadow-amber-600/25',
              },
              {
                tab: 'scientific_support' as const,
                href: '/teacher/support',
                label: 'الدعم العلمي',
                count: unansweredQaCount,
                icon: MessageSquare,
                activeClass: 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25',
              },
              {
                tab: 'parent_reports' as const,
                href: '/teacher/parent-reports',
                label: 'تقارير أولياء الأمور',
                icon: MessageCircle,
                activeClass: 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25',
              },
              {
                tab: 'assistants' as const,
                href: '/teacher/assistants',
                label: 'المساعدون',
                count: teacherAssistants.length,
                icon: UserPlus,
                activeClass: 'bg-[#151515] text-white shadow-md shadow-black/25',
              },
              {
                tab: 'access_codes' as const,
                href: '/teacher/access-codes',
                label: 'الأكواد والشحن',
                icon: Key,
                activeClass: 'bg-slate-800 text-white shadow-md',
              },
              {
                tab: 'coupons' as const,
                href: '/teacher/coupons',
                label: 'كوبونات الخصم',
                icon: Percent,
                activeClass: 'bg-[#E31B23] text-white shadow-md shadow-[#E31B23]/25',
              },
              {
                tab: 'vodafone_cash' as const,
                href: '/teacher/wallet',
                label: 'فودافون كاش',
                icon: Smartphone,
                activeClass: 'bg-amber-500 text-slate-950 shadow-md',
              },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.tab;
              return (
                <a
                  key={item.tab}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    setActiveTab(item.tab);
                  }}
                  className={`px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                    isActive
                      ? item.activeClass
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Teacher Overview (/teacher/dashboard) */}
      {!lockedAssistantMode &&
        activeTab === 'home' &&
        !(
          showCouponsModal ||
          selectedSubmission ||
          managingLessonsCourse ||
          isAddCourseModalOpen ||
          reportModalStudent ||
          isAssistantsModalOpen
        ) && (
        <>
          {/* KPI Summary Cards (Admin-style compact grid) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center shrink-0">
                <BookOpen className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">إجمالي الكورسات</p>
                <p className="text-2xl font-black text-slate-900 dark:text-white">{courses.length}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">عدد الطلاب</p>
                <p className="text-2xl font-black text-slate-900 dark:text-white">{registeredStudents.length}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-[#F3F4F6] dark:bg-slate-800 text-[#151515] dark:text-white flex items-center justify-center shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">عدد الاشتراكات</p>
                <p className="text-2xl font-black text-slate-900 dark:text-white">{totalSubscriptionsCount}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">بانتظار التصحيح</p>
                <p className="text-2xl font-black text-slate-900 dark:text-white">{pendingGradingCount}</p>
              </div>
            </div>
          </div>

          {/* Dedicated Standalone Section Links (matches Admin department cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                href: '/teacher/students',
                tab: 'students' as const,
                title: `الطلاب والاشتراكات (${registeredStudents.length})`,
                desc: 'متابعة الطلاب وتفعيل أو إيقاف اشتراكات الكورسات',
                icon: Users,
                accent: 'bg-slate-100 dark:bg-slate-800 text-[#151515] dark:text-white border-slate-200 dark:border-slate-700',
              },
              {
                href: '/teacher/courses',
                tab: 'courses' as const,
                title: `إدارة الكورسات (${courses.length})`,
                desc: 'إنشاء وتعديل الكورسات وإدارة الدروس والفيديوهات',
                icon: BookOpen,
                accent: 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/25',
              },
              {
                href: '/teacher/live',
                tab: 'live' as const,
                title: 'استوديو البث المباشر',
                desc: 'إنشاء وإدارة الحصص المباشرة بمشاركة الشاشة والصوت',
                icon: Radio,
                accent: 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/25',
              },
              {
                href: '/teacher/grading',
                tab: 'grading' as const,
                title: 'تصحيح الإجابات والمقالي',
                desc: 'مراجعة إجابات الامتحانات المقالية ورصد الدرجات',
                badge: pendingGradingCount > 0 ? `${pendingGradingCount} بانتظار التصحيح` : undefined,
                icon: ClipboardCheck,
                accent: 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800',
              },
              {
                href: '/teacher/support',
                tab: 'scientific_support' as const,
                title: 'متابعة الطلاب (الدعم العلمي)',
                desc: 'الرد على أسئلة الطلاب العلمية داخل الدروس',
                badge: unansweredQaCount > 0 ? `${unansweredQaCount} سؤال جديد` : undefined,
                icon: MessageSquare,
                accent: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
              },
              {
                href: '/teacher/parent-reports',
                tab: 'parent_reports' as const,
                title: 'تقارير أولياء الأمور',
                desc: 'إرسال تقارير المتابعة التفصيلية عبر واتساب',
                icon: MessageCircle,
                accent: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
              },
              {
                href: '/teacher/assistants',
                tab: 'assistants' as const,
                title: `المعلمون المساعدون (${teacherAssistants.length})`,
                desc: 'إدارة حسابات المساعدين وتحديد صلاحياتهم',
                icon: UserPlus,
                accent: 'bg-slate-100 dark:bg-slate-800 text-[#151515] dark:text-white border-slate-200 dark:border-slate-700',
              },
              {
                href: '/teacher/access-codes',
                tab: 'access_codes' as const,
                title: 'أكواد الكورسات والشحن',
                desc: 'توليد وإدارة أكواد تفعيل الكورسات وشحن الرصيد',
                icon: Key,
                accent: 'bg-slate-100 dark:bg-slate-800 text-[#151515] dark:text-white border-slate-200 dark:border-slate-700',
              },
              {
                href: '/teacher/coupons',
                tab: 'coupons' as const,
                title: 'كوبونات الخصم',
                desc: 'إنشاء كوبونات خصم مخصصة للكورسات',
                icon: Percent,
                accent: 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/25',
              },
              {
                href: '/teacher/wallet',
                tab: 'vodafone_cash' as const,
                title: 'بوابة فودافون كاش (SMS)',
                desc: 'مراجعة وتأكيد طلبات الدفع والتحويل الإلكتروني',
                icon: Smartphone,
                accent: 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    setActiveTab(item.tab);
                  }}
                  className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#E31B23]/50 hover:shadow-md p-5 transition-all flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${item.accent}`}>
                      <Icon className="w-6 h-6" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-[#E31B23] transition-colors">
                          {item.title}
                        </h3>
                        {item.badge && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        </>
      )}

      {/* Dedicated Sub-Page Mode Flag (Hides parent tab list so every sub-page renders standalone without floating overlays) */}
      {!(
        showCouponsModal ||
        selectedSubmission ||
        managingLessonsCourse ||
        isAddCourseModalOpen ||
        reportModalStudent ||
        isAssistantsModalOpen
      ) && (
      <>
      {/* Section 1: متابعة الطلاب (الدعم العلمي) */}
      {activeTab === 'scientific_support' && !lockedAssistantMode && (
        <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-emerald-600" />
                <span>قسم متابعة الطلاب (الدعم العلمي)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                متابعة استفسارات وأسئلة الطلاب العلمية في الدروس والرد عليها مباشرة أو عبر المنتدى العلمي.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('forum')}
                className="px-4 py-2 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/20 text-xs font-black cursor-pointer"
              >
                الانتقال للمنتدى العلمي 🎓
              </button>
              <button
                type="button"
                onClick={loadLessonQA}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${qaLoading ? 'animate-spin' : ''}`} />
                <span>تحديث الأسئلة</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQaFilter('unanswered')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                  qaFilter === 'unanswered'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                بانتظار الرد ({unansweredQaCount})
              </button>
              <button
                type="button"
                onClick={() => setQaFilter('resolved')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                  qaFilter === 'resolved'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                تم الرد عليها
              </button>
              <button
                type="button"
                onClick={() => setQaFilter('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                  qaFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                الكل ({qaItems.length})
              </button>
            </div>

            <select
              value={qaCourseFilter}
              onChange={(e) => setQaCourseFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
            >
              <option value="all">جميع الكورسات ({courses.length})</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          {filteredQaItems.length === 0 ? (
            <div className="p-10 rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 text-center text-xs font-bold text-slate-500">
              لا توجد أسئلة طلابية في هذا التصنيف حالياً.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredQaItems.map((item) => {
                const courseTitle =
                  courses.find((c) => c.id === item.courseId)?.title || item.courseTitle || 'كورس بالمنصة';
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-black text-slate-900">{item.studentName}</span>
                        <span className="text-[11px] text-slate-500 mr-2">
                          • {courseTitle} {item.lessonTitle ? `— ${item.lessonTitle}` : ''}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-400">{item.createdAt}</span>
                    </div>

                    <p className="text-xs sm:text-sm font-bold text-slate-800 bg-white p-3 rounded-xl border border-slate-200">
                      {item.questionText}
                    </p>

                    {(item.replies || []).length > 0 && (
                      <div className="space-y-2 pr-3 border-r-2 border-emerald-400">
                        {(item.replies || []).map((rep) => (
                          <div key={rep.id} className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl text-xs">
                            <div className="font-black text-emerald-900 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{rep.authorName}</span>
                            </div>
                            <p className="text-slate-700 mt-1">{rep.content || rep.text}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={qaReplyDrafts[item.id] || ''}
                        onChange={(e) =>
                          setQaReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="اكتبي ردك العلمي للطالب هنا..."
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={sendingQaId === item.id}
                        onClick={() => handleSendQaReply(item.id)}
                        className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>إرسال الرد</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 2: إضافة وإدارة الكورسات */}
      {activeTab === 'courses' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-[#E31B23]" />
                <span>إضافة وإدارة الكورسات ({courses.length})</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                إنشاء وتعديل الكورسات وإضافة الدروس والفيديوهات وملفات الـ PDF والامتحانات التفاعلية.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  if (!lockedAssistantMode) {
                    navigateTeacherRoute('quick_coupons');
                  } else {
                    setShowCouponsModal(true);
                  }
                }}
                className="px-4 py-3 rounded-2xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Key className="w-4 h-4" />
                <span>أكواد التفعيل السريعة</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenAddCourse()}
                className="px-5 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-all shadow-md shadow-[#E31B23]/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة كورس جديد +</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {courses.map((course) => (
              <div
                key={course.id}
                className="bg-white border border-slate-200 rounded-[28px] overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="relative h-44 bg-slate-100 overflow-hidden">
                    {course.coverImage ? (
                      <img
                        src={course.coverImage}
                        alt={course.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-[#151515] flex items-center justify-center text-white/40">
                        <BookOpen className="w-10 h-10" />
                      </div>
                    )}
                    <div className="absolute top-3 right-3 flex items-center gap-1.5">
                      <span className="text-[11px] font-black px-3 py-1 rounded-full bg-slate-900/80 text-white backdrop-blur-md">
                        {course.schoolYear}
                      </span>
                    </div>

                    <div className="absolute bottom-3 left-3">
                      <span
                        className={`text-xs font-black px-3 py-1 rounded-full shadow-md ${
                          course.price === 0 ? 'bg-emerald-500 text-white' : 'bg-[#E31B23] text-white'
                        }`}
                      >
                        {course.price === 0 ? 'مجاني' : `${course.price} ج.م`}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-3">
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-bold">
                      <span>{course.subject}</span>
                      <span>•</span>
                      <span>{course.division}</span>
                    </div>

                    <h3 className="text-base font-black text-slate-900 line-clamp-2 leading-snug">
                      {course.title}
                    </h3>

                    <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                      {course.description}
                    </p>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-bold">
                      <div className="flex items-center gap-2">
                        <span>{course.lessons?.length || 0} درس</span>
                        <span>•</span>
                        <span>{course.exams?.length || 0} امتحان</span>
                      </div>
                      <span className="text-emerald-700 font-black">
                        {enrolledCount(course.id)} طالب مشترك
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-5 pt-0 space-y-2">
                  <button
                    onClick={() => {
                      setManagingLessonsCourse(course);
                      if (!lockedAssistantMode) {
                        navigateTeacherRoute('courses/lessons', { courseId: course.id });
                      }
                    }}
                    className="w-full py-2.5 px-3 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-black text-xs transition-all flex items-center justify-center gap-2 cursor-pointer border border-[#E31B23]/60"
                  >
                    <Layers className="w-4 h-4" />
                    <span>إدارة الدروس والمحتوى (فيديوهات • PDF • امتحانات) 🎬</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleOpenEditCourse(course)}
                      className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>تعديل الكورس ✏️</span>
                    </button>

                    <button
                      onClick={() => handleDeleteCourse(course.id, course.title)}
                      className="p-2 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] transition-all cursor-pointer"
                      title="حذف الكورس"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {courses.length === 0 && (
              <div className="col-span-full p-12 text-center bg-white rounded-3xl border border-slate-200 space-y-4">
                <BookOpen className="w-12 h-12 text-slate-300 mx-auto" />
                <h4 className="text-base font-black text-slate-800">لا توجد كورسات مضافة حتى الآن</h4>
                <button
                  onClick={() => handleOpenAddCourse()}
                  className="px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-all shadow-md cursor-pointer"
                >
                  إضافة أول كورس الآن +
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section 3: عدد الطلاب وعدد الاشتراكات */}
      {activeTab === 'students' && !lockedAssistantMode && (
        <section className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-[#151515]" />
                <span>عدد الطلاب وعدد الاشتراكات بالمنصة</span>
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                متابعة عدد الطلاب المسجلين وإجمالي الاشتراكات لكل كورس وتفعيل الاشتراكات مباشرة.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-black text-emerald-800">
                الطلاب: {registeredStudents.length} طالب
              </div>
              <div className="px-3.5 py-1.5 rounded-full bg-[#F3F4F6] border border-[#E4E4E7] text-xs font-black text-[#151515]">
                الاشتراكات: {totalSubscriptionsCount} اشتراك
              </div>
              <button
                type="button"
                onClick={() => onNavigate('teacher_students')}
                className="px-3.5 py-1.5 rounded-full bg-slate-900 text-white text-xs font-black cursor-pointer"
              >
                عرض صفحة الطلاب الكاملة ↗
              </button>
            </div>
          </div>

          {/* Per-Course Subscriber Counts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {courses.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900 truncate">{c.title}</p>
                  <p className="text-[11px] text-slate-500">{c.schoolYear}</p>
                </div>
                <span className="px-3 py-1 rounded-xl bg-white border border-slate-200 text-xs font-black text-[#151515] shrink-0">
                  {enrolledCount(c.id)} مشترك
                </span>
              </div>
            ))}
          </div>

          {/* Search Bar */}
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute top-3 right-3.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="ابحثي باسم الطالب أو رقم الهاتف..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold focus:outline-none focus:border-[#E31B23]"
            />
          </div>

          {/* Students List Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-700 border-b border-slate-200">
                  <th className="py-3 px-4 font-black">اسم الطالب</th>
                  <th className="py-3 px-4 font-black">رقم الهاتف</th>
                  <th className="py-3 px-4 font-black">الصف الدراسي</th>
                  <th className="py-3 px-4 font-black">الاشتراكات المفعلة</th>
                  <th className="py-3 px-4 font-black text-center">إدارة اشتراكات الكورسات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500 text-sm">
                      لا يوجد طلاب مطابقون للبحث حالياً.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50/80">
                      <td className="py-3.5 px-4 font-black text-slate-900">
                        {formatStudentDisplayName(st)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600">{st.phone || '—'}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-[#E31B23]/10 text-[#E31B23] font-bold">
                          {st.schoolYear || 'الصف الأول الثانوي'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 font-black">
                        {(st.enrolledCourseIds || []).length} كورس
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center flex-wrap gap-1.5">
                          {courses.map((c) => {
                            const isEnrolled = (st.enrolledCourseIds || []).includes(c.id);
                            const enrollKey = `${st.id}_${c.id}`;
                            const isSavingThis = savingEnrollmentKey === enrollKey;
                            return (
                              <button
                                key={c.id}
                                disabled={isSavingThis}
                                onClick={async () => {
                                  setSavingEnrollmentKey(enrollKey);
                                  const cur = st.enrolledCourseIds || [];
                                  const updatedCourses = isEnrolled
                                    ? cur.filter((id) => id !== c.id)
                                    : [...cur, c.id];
                                  const updatedUser: User = {
                                    ...st,
                                    enrolledCourseIds: updatedCourses,
                                    status: 'active',
                                    updatedAt: new Date().toISOString(),
                                  };
                                  const nextStudents = allStudents.map((s) =>
                                    s.id === st.id ? updatedUser : s
                                  );
                                  onUpdateStudents?.(nextStudents);
                                  updateLocalUsersCacheOnly(nextStudents);
                                  saveStudentEnrolledCourses(st.id, updatedCourses);

                                  try {
                                    const ok = await saveSingleUserToServer(updatedUser);
                                    if (ok) {
                                      showToast(
                                        isEnrolled
                                          ? `تم إلغاء اشتراك ${c.title}`
                                          : `تم تفعيل كورس ${c.title} للطالب بنجاح!`
                                      );
                                    } else {
                                      // Rollback
                                      onUpdateStudents?.(allStudents);
                                      updateLocalUsersCacheOnly(allStudents);
                                      saveStudentEnrolledCourses(st.id, cur);
                                      const err = getLastSingleUserSaveError();
                                      showToast(err || 'تعذر حفظ تعديل الاشتراك سحابياً.', 'error');
                                    }
                                  } catch {
                                    onUpdateStudents?.(allStudents);
                                    updateLocalUsersCacheOnly(allStudents);
                                    saveStudentEnrolledCourses(st.id, cur);
                                    showToast('فشل حفظ الاشتراك في السيرفر.', 'error');
                                  } finally {
                                    setSavingEnrollmentKey(null);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg font-black text-[11px] transition-all cursor-pointer ${
                                  isSavingThis ? 'opacity-50 cursor-wait' : ''
                                } ${
                                  isEnrolled
                                    ? 'bg-emerald-500 text-slate-950 hover:bg-[#B5121B] hover:text-white'
                                    : 'bg-amber-400 hover:bg-amber-500 text-slate-950'
                                }`}
                              >
                                {isSavingThis
                                  ? 'جاري الحفظ...'
                                  : isEnrolled
                                  ? `مشترك: ${c.title.slice(0, 14)} ✓`
                                  : `+ تفعيل: ${c.title.slice(0, 14)}`}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Section 4: تصحيح الإجابات */}
      {activeTab === 'grading' && (
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGradingSubView('essay')}
                className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
                  gradingSubView === 'essay'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                تصحيح الأسئلة المقالية ({pendingGradingCount} بانتظار التصحيح)
              </button>
              <button
                type="button"
                onClick={() => setGradingSubView('scores')}
                className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
                  gradingSubView === 'scores'
                    ? 'bg-[#E31B23] text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                سجل درجات الامتحانات ({visibleSubmissions.length})
              </button>
            </div>
            {!lockedAssistantMode && (
              <button
                type="button"
                onClick={() => onNavigate('teacher_grading')}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black cursor-pointer"
              >
                صفحة التصحيح الكاملة ↗
              </button>
            )}
          </div>

          {gradingSubView === 'essay' ? (
            <div className="space-y-3">
              {visibleSubmissions
                .filter(
                  (submission) =>
                    submission.status === 'under_review' ||
                    Object.keys(submission.essayAnswers || {}).length > 0 ||
                    Object.keys(submission.essayAnswerImages || {}).length > 0 ||
                    Object.keys(submission.essayGrades || {}).length > 0
                )
                .map((submission, index) => (
                  <div
                    key={
                      submission.submissionId
                        ? `${submission.submissionId}-${index}`
                        : `${submission.examId}-${index}`
                    }
                    className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
                  >
                    <div>
                      <h3 className="font-black text-slate-900 text-sm">{getStudentName(submission)}</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {submission.courseTitle} • {submission.examTitle} •{' '}
                        <span className="font-bold text-[#E31B23]">
                          {submission.status === 'graded'
                            ? 'تم التصحيح ✅'
                            : 'قيد التصحيح (بانتظار مراجعة المعلمة) ⏳'}
                        </span>
                      </p>
                    </div>
                    <button
                      onClick={() => openEssayReview(submission)}
                      className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs flex items-center gap-2 cursor-pointer transition-all shadow-xs"
                    >
                      <BarChart3 className="w-4 h-4" />
                      <span>{submission.status === 'graded' ? 'تعديل الدرجات' : 'تصحيح الإجابات الآن'}</span>
                    </button>
                  </div>
                ))}
              {visibleSubmissions.filter(
                (s) =>
                  s.status === 'under_review' ||
                  Object.keys(s.essayAnswers || {}).length > 0 ||
                  Object.keys(s.essayAnswerImages || {}).length > 0 ||
                  Object.keys(s.essayGrades || {}).length > 0
              ).length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-400 font-bold bg-white">
                  لا توجد إجابات مقالية بحاجة إلى التصحيح حالياً.
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold">
                  <tr>
                    <th className="p-4">اسم الطالب</th>
                    <th className="p-4">الكورس</th>
                    <th className="p-4">الامتحان</th>
                    <th className="p-4">الدرجة</th>
                    <th className="p-4">النسبة</th>
                    <th className="p-4">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleSubmissions.map((submission, index) => (
                    <tr
                      key={
                        submission.submissionId
                          ? `${submission.submissionId}-${index}`
                          : `${submission.examId}-${index}`
                      }
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="p-4 font-black text-slate-900">{getStudentName(submission)}</td>
                      <td className="p-4">{submission.courseTitle || getCourse(submission)?.title || '—'}</td>
                      <td className="p-4">{submission.examTitle || '—'}</td>
                      <td className="p-4 font-mono font-black">
                        {submission.totalScore} / {submission.maxScore}
                      </td>
                      <td className="p-4 font-black text-[#E31B23]">
                        {Math.round(submission.percentage || 0)}%
                      </td>
                      <td className="p-4">
                        {submission.status === 'under_review' ? (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
                            بانتظار التصحيح
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                            تم التصحيح
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {visibleSubmissions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-10 text-center text-slate-400 font-bold">
                        لا توجد امتحانات مكتملة حتى الآن.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Section 5: إرسال تقرير ولي الأمر */}
      {activeTab === 'parent_reports' && !lockedAssistantMode && (
        <section className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-emerald-600" />
                <span>إرسال تقرير مستوى الطالب لولي الأمر (واتساب)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                إرسال تقرير شامل بالدرجات والمشاهدة والالتزام مباشرة إلى رقم هاتف ولي الأمر بضغطة زر.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 absolute top-3 right-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="ابحثي باسم الطالب أو رقم ولي الأمر..."
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
              />
            </div>
          </div>

          {filteredReportStudents.length === 0 ? (
            <div className="p-10 text-center text-xs font-bold text-slate-500">
              لا يوجد طلاب مطابقون للبحث.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredReportStudents.map((st) => {
                const watchedCount = Object.values(st.completedVideos || {}).filter(Boolean).length;
                const examsCount = Object.keys(st.examResults || {}).length;
                const parentPhone = st.parentPhone || st.fatherPhone || st.motherPhone || '';
                return (
                  <div
                    key={st.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-black text-slate-900">{st.name}</h3>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#E31B23]/10 text-[#E31B23]">
                          {st.schoolYear}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-bold">
                        رقم الطالب: <span className="font-mono">{st.phone || '—'}</span>
                      </p>
                      <p className="text-xs text-slate-600 font-bold">
                        رقم ولي الأمر: <span className="font-mono text-emerald-700">{parentPhone || 'غير مسجل'}</span>
                      </p>
                      <div className="flex items-center gap-3 pt-1 text-[11px] font-black text-slate-600">
                        <span>🎬 {watchedCount} فيديو مكتمل</span>
                        <span>📝 {examsCount} امتحان</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          setReportModalStudent(st);
                          if (!lockedAssistantMode) {
                            navigateTeacherRoute('parent_reports/detail', { studentId: st.id });
                          }
                        }}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer transition-all"
                      >
                        معاينة وإرسال التقرير 📋
                      </button>
                      {parentPhone && (
                        <a
                          href={buildDirectParentWhatsappUrl(st, courses, submissions, teacherDisplayName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black transition-all"
                          title="إرسال مباشر عبر واتساب"
                        >
                          واتساب ↗
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 6: إضافة وإدارة المعلمين والمعلمات المساعدين */}
      {activeTab === 'assistants' && !lockedAssistantMode && (
        <section className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#151515]" />
                <span>المعلمون والمعلمات المساعدون (حسب التخصص فقط)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                إضافة معلم أو معلمة مساعدة وتحديد تخصص واحد فقط لكل مساعد بحيث لا يظهر له سوى قسم تخصصه.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateTeacherRoute('assistants/manage')}
              className="px-5 py-2.5 rounded-2xl bg-[#151515] hover:bg-[#0D0D0F] text-white text-xs font-black flex items-center gap-2 cursor-pointer shadow-sm"
            >
              <UserPlus className="w-4 h-4" />
              <span>إضافة / تعديل مساعد جديد +</span>
            </button>
          </div>

          {teacherAssistants.length === 0 ? (
            <div className="p-10 rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 text-center space-y-3">
              <p className="text-sm font-black text-slate-700">لا يوجد معلمون أو معلمات مساعدون حتى الآن</p>
              <button
                type="button"
                onClick={() => navigateTeacherRoute('assistants/manage')}
                className="px-5 py-2.5 rounded-xl bg-[#151515] hover:bg-[#0D0D0F] text-white text-xs font-black cursor-pointer"
              >
                إضافة أول معلم / معلمة مساعدة الآن
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {teacherAssistants.map((assistant) => {
                const specMeta = getAssistantSpecialtyMeta(assistant.assistantSpecialty);
                const isFemale = assistant.gender === 'أنثى';
                return (
                  <div
                    key={assistant.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-900">{assistant.name}</h3>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                          isFemale ? 'bg-[#E31B23]/10 text-[#B5121B] dark:text-[#FFFFFF]' : 'bg-[#F3F4F6] dark:bg-[#27272A] text-[#151515] dark:text-[#FFFFFF]'
                        }`}
                      >
                        {isFemale ? '👩‍🏫 معلمة مساعدة' : '👨‍🏫 معلم مساعد'}
                      </span>
                    </div>
                    <span
                      className={`inline-block text-[10px] font-black px-2.5 py-0.5 rounded-full border ${specMeta.badgeColor}`}
                    >
                      {specMeta.shortLabel}
                    </span>
                    <div className="text-xs text-slate-600 font-bold pt-1">
                      رقم الدخول: <span className="font-mono text-slate-900">{assistant.accountNumber || assistant.phone}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 7: أكواد الكورسات والشحن */}
      {activeTab === 'access_codes' && !lockedAssistantMode && (
        <TeacherAccessCodesTab
          courses={allCourses}
          defaultTeacherName={teacherDisplayName}
          onNotify={(text, type) => showToast(text, type || 'success')}
        />
      )}

      {/* Section 8: توليد كوبونات الخصم */}
      {activeTab === 'coupons' && !lockedAssistantMode && (
        <WalletGatewayAdminTab courses={allCourses} students={allStudents} initialSubTab="coupons" />
      )}

      {/* Section 9: بوابة فودافون كاش (SMS) */}
      {activeTab === 'vodafone_cash' && !lockedAssistantMode && (
        <WalletGatewayAdminTab courses={allCourses} students={allStudents} initialSubTab="orders" />
      )}

      {/* Section 10: استوديو البث المباشر وإعدادات رفع وبث الفيديو */}
      {activeTab === 'live' && !lockedAssistantMode && (
        <div className="space-y-6 animate-fadeIn">
          {/* Media Servers Readiness Card (Mux & Agora) */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  <span>صلاحيات وإعدادات رفع الفيديوهات (Mux) والبث المباشر (Agora)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  التبديل بين الحسابات الاحتياطية لرفع الفيديوهات وبث الحصص المباشرة والتحقق من جاهزية التشفير.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenAddCourse('live')}
                  className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>إنشاء كورس بث مباشر جديد</span>
                </button>
                <button
                  type="button"
                  onClick={loadTeacherMediaInfra}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>تحديث الحالة</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Mux Controls */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-[#E31B23] text-white flex items-center justify-center font-black text-xs">
                      <Video className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-slate-900">رفع الفيديوهات المسجلة (Mux)</h3>
                      <p className="text-[11px] text-slate-500 font-bold">
                        الحساب النشط حالياً: #{muxStatus?.activeAccount || 1}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isUpdatingMediaServer}
                      onClick={() => handleTeacherSwitchMux(1)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition-all ${
                        (muxStatus?.activeAccount || 1) === 1
                          ? 'bg-[#E31B23] text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      حساب 1 {muxStatus?.account1Configured ? '✅' : '⚪'}
                    </button>
                    <button
                      type="button"
                      disabled={isUpdatingMediaServer}
                      onClick={() => handleTeacherSwitchMux(2)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition-all ${
                        muxStatus?.activeAccount === 2
                          ? 'bg-[#E31B23] text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      حساب 2 {muxStatus?.account2Configured ? '✅' : '⚪'}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#E31B23]/10 border border-[#E31B23]/20 text-xs">
                  <span className="font-bold text-[#151515]">
                    مفتاح توقيع الحماية: <b>{muxStatus?.signingKeyConfigured ? 'مُفعّل 🔒' : 'غير مُفعّل'}</b>
                  </span>
                  <button
                    type="button"
                    disabled={isUpdatingMediaServer}
                    onClick={handleTeacherVerifyMuxSigningKey}
                    className="px-3 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                  >
                    تحقق / تفعيل 🔒
                  </button>
                </div>
              </div>

              {/* Agora Controls */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-[#E31B23] text-white flex items-center justify-center">
                      <Radio className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-slate-900">البث المباشر التفاعلي (Agora)</h3>
                      <p className="text-[11px] text-slate-500 font-bold">
                        الحساب النشط حالياً: #{agoraStatus?.activeAccount || 1}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isUpdatingMediaServer}
                      onClick={() => handleTeacherSwitchAgora(1)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition-all ${
                        (agoraStatus?.activeAccount || 1) === 1
                          ? 'bg-[#E31B23] text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      حساب 1 {agoraStatus?.account1Configured ? '✅' : '⚪'}
                    </button>
                    <button
                      type="button"
                      disabled={isUpdatingMediaServer}
                      onClick={() => handleTeacherSwitchAgora(2)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition-all ${
                        agoraStatus?.activeAccount === 2
                          ? 'bg-[#E31B23] text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      حساب 2 {agoraStatus?.account2Configured ? '✅' : '⚪'}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 font-bold bg-white p-2.5 rounded-xl border border-slate-200">
                  يمكنك جدولة حصص مباشرة من الاستوديو أدناه أو إضافة حصة بث مباشر (Agora) مباشرة داخل دروس أي كورس من قسم «إضافة الكورسات ← إدارة الدروس والمحتوى».
                </p>
              </div>
            </div>
          </div>

          <Suspense fallback={<div className="p-8 text-center text-sm font-bold text-slate-500">جاري تحميل مركز البث المباشر...</div>}>
            <LiveSessionsHub
              mode="teacher"
              currentUser={currentTeacher}
              courses={courses}
              onRequireAuth={onRequireAuth}
            />
          </Suspense>
        </div>
      )}

      </>
      )}

      {/* Dedicated Full-Page View: Quick Coupons (/teacher/quick-coupons) */}
      {showCouponsModal && (
        <section className="w-full rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-5 shadow-xs animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <Key className="w-5 h-5 text-amber-500" />
              <span>أكواد التفعيل والاشتراك السريعة للكورسات</span>
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowCouponsModal(false);
                if (!lockedAssistantMode) navigateTeacherRoute('courses');
              }}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center gap-1.5 text-xs font-black text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>العودة للكورسات</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {courses.map((c) => (
              <div key={c.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2.5">
                <h4 className="text-sm font-black text-slate-900 truncate">{c.title}</h4>
                <div className="text-xs font-mono bg-white p-2 rounded-xl border border-dashed border-amber-400 text-center font-bold text-amber-700">
                  {c.accessCode || `SOZAN_${c.id.slice(-4).toUpperCase()}`}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const code = c.accessCode || `SOZAN_${c.id.slice(-4).toUpperCase()}`;
                    navigator.clipboard.writeText(code);
                    showToast(`تم نسخ كود الكورس (${code})!`);
                  }}
                  className="w-full py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-xs cursor-pointer"
                >
                  نسخ الكود 📋
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Dedicated Full-Page View: Essay Grading (/teacher/grading/:submissionId) */}
      {selectedSubmission && (
        <section className="w-full max-w-4xl mx-auto rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-5 shadow-xs animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-black text-lg text-slate-900">
                تصحيح إجابات: {getStudentName(selectedSubmission)}
              </h2>
              <p className="text-xs text-slate-500">{selectedSubmission.examTitle}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedSubmission(null);
                if (!lockedAssistantMode) navigateTeacherRoute('grading');
              }}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center gap-1.5 text-xs font-black text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>العودة للتصحيح</span>
            </button>
          </div>

            {Array.from(
              new Set([
                ...Object.keys(selectedSubmission.essayAnswers || {}),
                ...Object.keys(selectedSubmission.essayAnswerImages || {}),
                ...Object.keys(selectedSubmission.essayAnswerAudio || {}),
                ...Object.keys(selectedSubmission.essayGrades || {}),
              ])
            ).map((questionId) => {
              const answer = selectedSubmission.essayAnswers?.[questionId] || '';
              const grade: any = draftGrades[questionId] || {
                questionId,
                awardedMarks: 0,
                maxMarks: 20,
                feedback: '',
                strengths: [],
                missingPoints: [],
                improvementTip: '',
              };
              return (
                <div
                  key={questionId}
                  className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-slate-500">نص إجابة الطالب:</p>
                  <p className="text-sm text-slate-900 whitespace-pre-wrap bg-white p-3 rounded-xl border border-slate-100 leading-relaxed font-medium">
                    {answer || 'لم يكتب الطالب إجابة نصية.'}
                  </p>

                  {selectedSubmission.essayAnswerImages?.[questionId] && (
                    <div className="space-y-1">
                      <span className="text-xs font-bold text-slate-500">صورة خط اليد المرفقة:</span>
                      <img
                        src={selectedSubmission.essayAnswerImages[questionId]}
                        alt="إجابة الطالب بخط اليد"
                        className="max-h-56 w-full rounded-xl object-contain bg-white border border-slate-200"
                      />
                    </div>
                  )}

                  {selectedSubmission.essayAnswerAudio?.[questionId] && (
                    <div className="space-y-1">
                      <span className="text-xs font-bold text-[#E31B23]">التسجيل الصوتي لإجابة الطالب:</span>
                      <audio
                        controls
                        src={selectedSubmission.essayAnswerAudio[questionId]}
                        className="w-full"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <label className="text-xs font-bold text-slate-700">
                      الدرجة المستحقة:
                      <input
                        type="number"
                        min={0}
                        max={grade.maxMarks || 20}
                        value={grade?.awardedMarks ?? 0}
                        onChange={(e) =>
                          setDraftGrades({
                            ...draftGrades,
                            [questionId]: { ...grade, awardedMarks: Number(e.target.value) },
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-xs font-bold text-slate-900 bg-white"
                      />
                    </label>
                    <label className="text-xs font-bold text-slate-700">
                      الدرجة القصوى:
                      <input
                        type="number"
                        min={1}
                        value={grade?.maxMarks ?? 20}
                        onChange={(e) =>
                          setDraftGrades({
                            ...draftGrades,
                            [questionId]: { ...grade, maxMarks: Number(e.target.value) },
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-xs font-bold text-slate-900 bg-white"
                      />
                    </label>
                  </div>

                  <label className="text-xs font-bold block text-slate-700">
                    ملاحظات وتعليق المعلمة على الإجابة:
                    <textarea
                      value={grade?.feedback ?? ''}
                      onChange={(e) =>
                        setDraftGrades({
                          ...draftGrades,
                          [questionId]: { ...grade, feedback: e.target.value },
                        })
                      }
                      placeholder="اكتبي ملاحظاتك التوجيهية للطالب..."
                      className="mt-1 w-full rounded-xl border border-slate-200 p-2.5 text-xs text-slate-900 bg-white min-h-[70px]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-2 rounded-xl border border-[#E31B23]/20 bg-white px-3 py-2 text-xs font-black text-[#E31B23] cursor-pointer hover:bg-[#E31B23]/15 transition-all">
                    <Upload className="w-3.5 h-3.5" />
                    <span>إرفاق صورة نموذج الإجابة الصحيحة للطالب</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleGradeImageUpload(questionId, e)}
                    />
                  </label>
                  {grade.modelAnswerImage && (
                    <img
                      src={grade.modelAnswerImage}
                      alt="نموذج الإجابة"
                      className="max-h-40 w-full rounded-xl object-contain bg-white border border-[#E31B23]/20"
                    />
                  )}
                </div>
              );
            })}

            <button
              onClick={saveEssayReview}
              className="w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white py-3.5 font-black text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all"
            >
              <Save className="w-4 h-4" />
              <span>حفظ واعتماد التصحيح النهائي</span>
            </button>
        </section>
      )}

      {/* Dedicated Full-Page View: Course Lesson & Content Manager (/teacher/courses/:courseId/lessons) */}
      {managingLessonsCourse && (
        <Suspense fallback={<div className="w-full py-20 rounded-3xl bg-white border border-slate-200 flex items-center justify-center text-slate-700 text-sm font-bold">جاري تحميل إدارة الدروس...</div>}>
          <CourseLessonManagerModal
            standalonePage={true}
            isOpen={Boolean(managingLessonsCourse)}
            course={managingLessonsCourse}
            currentUser={currentTeacher}
            onClose={() => {
              setManagingLessonsCourse(null);
              if (!lockedAssistantMode) navigateTeacherRoute('courses');
            }}
            onSaveCourse={async (updatedCourse) => {
              const exists = allCourses.some((c) => c.id === updatedCourse.id);
              const updated = exists
                ? allCourses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
                : [updatedCourse, ...allCourses];
              onUpdateCourses?.(updated, true);
              setManagingLessonsCourse(updatedCourse);
              const synced = await syncCoursesToServer(updated, { immediate: true });
              if (!synced) {
                showToast(getLastServerCoursesSyncError() || 'تم الحفظ محلياً، تعذر الحفظ على الخادم.', 'error');
              } else {
                showToast('تم حفظ وتحديث الدروس والمحتوى بنجاح ✅');
              }
            }}
          />
        </Suspense>
      )}

      {/* Dedicated Full-Page View: Add / Edit Course (/teacher/courses/new | /teacher/courses/:id/edit) */}
      {isAddCourseModalOpen && (
        <section className="w-full max-w-3xl mx-auto bg-white border border-slate-200 rounded-[32px] shadow-xs p-6 sm:p-8 space-y-5 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center font-black">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base sm:text-lg">
                  {requestedTeacherTab === 'courses/edit' ? 'تعديل بيانات الكورس' : editingCourse ? 'تعديل بيانات الكورس' : 'إنشاء كورس تعليمي جديد'}
                </h3>
                <span className="text-[11px] text-slate-400">
                  {TEACHER_OWNER_NAME} • {teacherSubject}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                hydratedCourseRouteKeyRef.current = '';
                setIsAddCourseModalOpen(false);
                if (!lockedAssistantMode) navigateTeacherRoute('courses');
              }}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة للكورسات</span>
            </button>
          </div>

          {requestedTeacherTab === 'courses/edit' && !editingCourse ? (
            <div className="py-16 text-center space-y-3 text-slate-500">
              <RefreshCw className="w-7 h-7 animate-spin mx-auto text-[#E31B23]" />
              <p className="text-sm font-bold">جاري تحميل بيانات الكورس للتعديل...</p>
            </div>
          ) : (
            <form onSubmit={handleSaveCourse} className="space-y-4 text-xs font-bold text-slate-700">
              <div>
                <label className="block mb-1">اسم الكورس *:</label>
                <input
                  type="text"
                  required
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  placeholder="مثال: كورس الفلسفة - الموضوع الأول (الصف الأول الثانوي)"
                  className="w-full p-3 rounded-2xl border border-slate-200 text-xs font-bold focus:ring-2 focus:ring-[#E31B23]/20 focus:border-[#E31B23]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">نوع الكورس:</label>
                  <select
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value as CourseDeliveryMode)}
                    className="w-full p-3 rounded-2xl border border-slate-200 text-xs bg-white font-bold"
                  >
                    <option value="recorded">كورس مسجل — فيديوهات ومواد تعليمية</option>
                    <option value="live">كورس مباشر — حصص وبث Agora داخل دروس الكورس</option>
                  </select>
                </div>

                <div>
                  <label className="block mb-1">السنة الدراسية:</label>
                  <select
                    value={courseYear}
                    onChange={(e) => setCourseYear(e.target.value as SchoolYearGrade)}
                    className="w-full p-3 rounded-2xl border border-slate-200 text-xs bg-white font-bold"
                  >
                    <option value="الصف الأول الثانوي">الصف الأول الثانوي</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">سعر الكورس (ج.م):</label>
                  <input
                    type="number"
                    min={0}
                    value={coursePrice}
                    onChange={(e) => setCoursePrice(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="0 = كورس مجاني"
                    className="w-full p-3 rounded-2xl border border-slate-200 text-xs font-bold focus:ring-2 focus:ring-[#E31B23]/20"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">0 = مجاني لجميع الطلاب</span>
                </div>

                <div>
                  <label className="block mb-1">الشعبة / التخصص:</label>
                  <input
                    type="text"
                    value={courseDivision}
                    onChange={(e) => setCourseDivision(e.target.value)}
                    placeholder="مثال: عام لجميع الشعب / بكالوريا"
                    className="w-full p-3 rounded-2xl border border-slate-200 text-xs font-bold focus:ring-2 focus:ring-[#E31B23]/20"
                  />
                </div>
              </div>

              <div>
                <label className="block mb-1">وصف الكورس ومحتواه:</label>
                <textarea
                  rows={3}
                  value={courseDescription}
                  onChange={(e) => setCourseDescription(e.target.value)}
                  placeholder="اكتبي نبذة توضيحية للطلاب عن هذا الكورس..."
                  className="w-full p-3 rounded-2xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#E31B23]/20"
                />
              </div>

              <div className="space-y-2">
                <label className="block mb-1">صورة غلاف الكورس:</label>
                {courseCoverImage && (
                  <div className="relative w-32 h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    <img src={courseCoverImage} alt="غلاف الكورس" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setCourseCoverImage('')}
                      className="absolute top-1 left-1 w-5 h-5 rounded-full bg-[#E31B23] text-white text-[10px] font-black flex items-center justify-center cursor-pointer shadow"
                      title="حذف الصورة"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={courseCoverImage.startsWith('data:') ? '' : courseCoverImage}
                    onChange={(e) => setCourseCoverImage(e.target.value)}
                    placeholder="رابط الصورة (URL) - اختياري"
                    className="flex-1 p-3 rounded-2xl border border-slate-200 text-xs font-mono"
                    dir="ltr"
                  />
                  <label className="px-4 py-3 rounded-2xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors">
                    <Upload className="w-4 h-4" />
                    <span>رفع صورة</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          getClientAuthHeaders()
                            .then((headers) => uploadOptimizedImage(file, 'course_covers', 1000, 0.75, headers))
                            .then((uploaded) => {
                              if (uploaded) setCourseCoverImage(uploaded);
                            })
                            .catch(() => compressImageFile(file, 1000, 0.75).then((compressed) => {
                              if (compressed) setCourseCoverImage(compressed);
                            }));
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddCourseModalOpen(false);
                    if (!lockedAssistantMode) navigateTeacherRoute('courses');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSavingCourse}
                  className="px-6 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] disabled:opacity-60 text-white font-black text-xs shadow-md shadow-[#E31B23]/20 cursor-pointer transition-all"
                >
                  {isSavingCourse ? 'جاري الحفظ...' : editingCourse ? 'حفظ التعديلات' : 'إنشاء الكورس'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Dedicated Full-Page View: Parent WhatsApp Report (/teacher/parent-reports/:studentId) */}
      {reportModalStudent && (
        <ParentWhatsappReportModal
          standalonePage={true}
          isOpen={Boolean(reportModalStudent)}
          student={reportModalStudent}
          courses={courses}
          submissions={submissions}
          onClose={() => {
            setReportModalStudent(null);
            if (!lockedAssistantMode) navigateTeacherRoute('parent_reports');
          }}
        />
      )}

      {/* Dedicated Full-Page View: Teaching Assistants Management (/teacher/assistants/manage) */}
      {isAssistantsModalOpen && (
        <TeacherAssistantsModal
          standalonePage={true}
          isOpen={isAssistantsModalOpen}
          teacher={currentTeacher}
          allUsers={allStudents}
          onUpdateUsers={(updated) => onUpdateStudents?.(updated)}
          onClose={() => {
            setIsAssistantsModalOpen(false);
            if (!lockedAssistantMode) navigateTeacherRoute('assistants');
          }}
        />
      )}
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteCourse)}
        title="حذف الكورس"
        message={`هل أنتِ متأكدة من حذف الكورس: "${pendingDeleteCourse?.title || ''}"؟`}
        confirmLabel="حذف الكورس"
        onConfirm={confirmDeleteCourse}
        onCancel={() => setPendingDeleteCourse(null)}
      />
    </div>
  );
};
