import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Edit3,
  FileCheck2,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import type {
  AppView,
  Course,
  CourseAccessCode,
  CourseExam,
  CourseLesson,
  ExamQuestion,
  LessonPdf,
  LessonQAItem,
  LessonVideo,
  LiveClassSession,
  MuxStatusSnapshot,
  StudentExamSubmission,
  SupportChatTicket,
  User,
} from '../types';
import { getClientAuthHeaders, getClientAuthToken } from '../utils/authToken';
import { computeTeacherStats, reorderList, computeDiscountPercentage, generateCourseAccessCodes } from '../../apps/teacher-app/src/utils/teacherHelpers';

interface TeacherPortalViewProps {
  currentUser: User;
  courses: Course[];
  students: User[];
  onUpdateCourses: (courses: Course[], skipPersist?: boolean) => void;
  onUpdateStudents: (students: User[], skipPersist?: boolean) => void;
  onNavigate: (view: AppView) => void;
  onLogout: () => void;
  initialTab?: string | null;
}

type TeacherTabId =
  | 'overview'
  | 'students'
  | 'courses'
  | 'upload_lesson'
  | 'grading'
  | 'inbox'
  | 'codes'
  | 'live'
  | 'team';

export const TeacherPortalView: React.FC<TeacherPortalViewProps> = ({
  currentUser,
  courses,
  students,
  onUpdateCourses,
  onUpdateStudents,
  onNavigate,
  onLogout,
  initialTab,
}) => {
  const [activeTab, setActiveTab] = useState<TeacherTabId>(() => {
    if (initialTab && ['overview', 'students', 'courses', 'upload_lesson', 'grading', 'inbox', 'codes', 'live', 'team'].includes(initialTab)) {
      return initialTab as TeacherTabId;
    }
    return 'overview';
  });

  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  const [loadingData, setLoadingData] = useState(false);
  const [submissions, setSubmissions] = useState<StudentExamSubmission[]>([]);
  const [accessCodes, setAccessCodes] = useState<CourseAccessCode[]>([]);
  const [tickets, setTickets] = useState<SupportChatTicket[]>([]);
  const [lessonQuestions, setLessonQuestions] = useState<LessonQAItem[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveClassSession[]>([]);
  const [muxStatus, setMuxStatus] = useState<MuxStatusSnapshot | null>(null);

  // Active studio view for deeply managing a course
  const [studioCourseId, setStudioCourseId] = useState<string | null>(null);

  // Quick Lesson Upload State
  const [quickCourseId, setQuickCourseId] = useState<string>(() => courses[0]?.id || '');
  const [quickLessonTitle, setQuickLessonTitle] = useState('');
  const [quickVideoTitle, setQuickVideoTitle] = useState('');
  const [quickVideoDuration, setQuickVideoDuration] = useState('');
  const [quickVideoMode, setQuickVideoMode] = useState<'mux' | 'url'>('mux');
  const [quickVideoUrl, setQuickVideoUrl] = useState('');
  const [quickVideoSourceType, setQuickVideoSourceType] = useState<'url' | 'mux' | 'agora'>('url');
  const [quickPdfTitle, setQuickPdfTitle] = useState('');
  const [quickPdfUrl, setQuickPdfUrl] = useState('');
  const [quickUploadingVideoPct, setQuickUploadingVideoPct] = useState<number | null>(null);
  const [quickUploadingPdf, setQuickUploadingPdf] = useState(false);
  const [quickStagedVideo, setQuickStagedVideo] = useState<{ playbackId: string; assetId?: string; url: string; fileName: string } | null>(null);
  const [quickStagedExam, setQuickStagedExam] = useState<CourseExam | null>(null);
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);
  const [editingExamTarget, setEditingExamTarget] = useState<{ scope: 'quick' | 'studio_course' | 'studio_lesson' | 'studio_video'; lessonId?: string; videoId?: string; exam: CourseExam } | null>(null);

  // Create / Edit Course Modal State
  const [editingCourse, setEditingCourse] = useState<Partial<Course> | null>(null);
  const [courseSearch, setCourseSearch] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);

  // Load secondary staff data
  const loadStaffData = useCallback(async () => {
    setLoadingData(true);
    try {
      const headers = await getClientAuthHeaders();
      await Promise.allSettled([
        fetch('/api/submissions', { headers })
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.submissions)) setSubmissions(data.submissions);
          })
          .catch(() => {}),
        fetch('/api/access-codes', { headers })
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.codes)) setAccessCodes(data.codes);
          })
          .catch(() => {}),
        fetch('/api/support-chat/tickets', { headers })
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.tickets)) setTickets(data.tickets);
          })
          .catch(() => {}),
        fetch('/api/lesson-qa', { headers })
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.items)) setLessonQuestions(data.items);
          })
          .catch(() => {}),
        fetch('/api/live/sessions', { headers })
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.sessions)) setLiveSessions(data.sessions);
          })
          .catch(() => {}),
        fetch('/api/mux/dual-account/status', { headers })
          .then((r) => r.json())
          .then((data) => {
            if (data && (data.account1Configured || data.account2Configured)) {
              setMuxStatus({
                muxActiveAccount: data.muxActiveAccount === 2 ? 2 : 1,
                account1Configured: Boolean(data.account1Configured),
                account2Configured: Boolean(data.account2Configured),
                account1Label: data.account1Label,
                account2Label: data.account2Label,
              });
            }
          })
          .catch(() => {}),
      ]);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void loadStaffData();
  }, [loadStaffData]);

  useEffect(() => {
    if (!quickCourseId && courses[0]?.id) {
      setQuickCourseId(courses[0].id);
    }
  }, [courses, quickCourseId]);

  const stats = useMemo(
    () =>
      computeTeacherStats({
        users: students as any,
        courses: courses as any,
        submissions: submissions as any,
        tickets: tickets as any,
        lessonQuestions: lessonQuestions as any,
      }),
    [students, courses, submissions, tickets, lessonQuestions]
  );

  const selectedQuickCourse = courses.find((c) => c.id === quickCourseId) || courses[0] || null;
  const activeStudioCourse = studioCourseId ? courses.find((c) => c.id === studioCourseId) || null : null;

  // Save courses array to server helper
  const persistCourses = async (nextCourses: Course[], msg = 'تم حفظ التعديلات بنجاح.') => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/courses/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({ courses: nextCourses }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify(data?.error || 'تعذر حفظ الكورسات على السيرفر.', true);
        return false;
      }
      onUpdateCourses(nextCourses, false);
      notify(msg);
      return true;
    } catch {
      notify('فشل الاتصال بالسيرفر لحفظ الكورسات.', true);
      return false;
    }
  };

  // Quick 1-Click Lesson Add
  const handleAddQuickLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuickCourse) {
      notify('يرجى اختيار الكورس أولاً.', true);
      return;
    }
    const title = quickLessonTitle.trim();
    if (!title) {
      notify('يرجى إدخال عنوان الدرس.', true);
      return;
    }

    setSavingCourse(true);
    try {
      const existingLessons = Array.isArray(selectedQuickCourse.lessons) ? selectedQuickCourse.lessons : [];
      const lessonId = `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

      const videos: LessonVideo[] = [];
      const cleanPlaybackId = quickStagedVideo?.playbackId;
      const cleanUrl = quickVideoMode === 'mux' ? quickStagedVideo?.url : quickVideoUrl.trim();
      if (cleanPlaybackId || cleanUrl) {
        videos.push({
          id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          title: quickVideoTitle.trim() || title,
          url: cleanUrl || '',
          duration: quickVideoDuration.trim() || undefined,
          order: 1,
          sourceType: cleanPlaybackId ? 'mux' : quickVideoSourceType,
          ...(cleanPlaybackId ? { muxPlaybackId: cleanPlaybackId, vcdnStatus: 'ready' } : {}),
          ...(quickStagedVideo?.assetId ? { muxAssetId: quickStagedVideo.assetId } : {}),
        });
      }

      const pdfs: LessonPdf[] = [];
      if (quickPdfUrl.trim()) {
        pdfs.push({
          id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          title: quickPdfTitle.trim() || `ملزمة: ${title}`,
          fileUrl: quickPdfUrl.trim(),
          order: 1,
        });
      }

      const exams: CourseExam[] = quickStagedExam
        ? [{ ...quickStagedExam, courseId: selectedQuickCourse.id, lessonTitle: title, order: 1 }]
        : [];

      const newLesson: CourseLesson = {
        id: lessonId,
        title,
        order: existingLessons.length + 1,
        videos,
        pdfs,
        exams,
      };

      const updatedCourse: Course = {
        ...selectedQuickCourse,
        lessons: [...existingLessons, newLesson],
        updatedAt: new Date().toISOString(),
      };

      const updatedList = courses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c));
      const ok = await persistCourses(updatedList, `تمت إضافة درس "${title}" إلى كورس "${updatedCourse.title}" وحفظه بنجاح.`);
      if (ok) {
        setQuickLessonTitle('');
        setQuickVideoTitle('');
        setQuickVideoDuration('');
        setQuickVideoUrl('');
        setQuickStagedVideo(null);
        setQuickPdfTitle('');
        setQuickPdfUrl('');
        setQuickStagedExam(null);
      }
    } finally {
      setSavingCourse(false);
    }
  };

  // Mux Upload Handler
  const handleUploadMuxVideo = async (file: File) => {
    if (!selectedQuickCourse) return;
    setQuickUploadingVideoPct(0);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const initRes = await fetch('/api/mux/upload/init', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          courseId: selectedQuickCourse.id,
          title: quickVideoTitle.trim() || quickLessonTitle.trim() || file.name,
        }),
      });
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData?.uploadUrl) {
        notify(initData?.error || 'تعذر بدء الرفع على سيرفر الفيديو.', true);
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', initData.uploadUrl, true);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            setQuickUploadingVideoPct(Math.round((ev.loaded / ev.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`فشل رفع الفيديو (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error('تعذر الاتصال بخدمة الفيديو'));
        xhr.send(file);
      });

      // Poll status
      const uploadId = initData.uploadId;
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const stRes = await fetch(`/api/mux/upload/${encodeURIComponent(uploadId)}/status?courseId=${encodeURIComponent(selectedQuickCourse.id)}`, { headers });
        const stData = await stRes.json().catch(() => ({}));
        if (stRes.ok && stData?.status === 'ready' && stData?.playbackId) {
          setQuickStagedVideo({
            playbackId: stData.playbackId,
            assetId: stData.assetId,
            url: stData.playbackUrl || `https://stream.mux.com/${stData.playbackId}.m3u8`,
            fileName: file.name,
          });
          notify('تم رفع ومعالجة الفيديو على سيرفر الفيديو بنجاح!');
          return;
        }
      }
      notify('تم رفع الفيديو وفي انتظار انتهاء المعالجة التلقائية.', false);
    } catch (err: any) {
      notify(err?.message || 'حدث خطأ أثناء رفع الفيديو.', true);
    } finally {
      setQuickUploadingVideoPct(null);
    }
  };

  const navItems: Array<{ id: TeacherTabId; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', label: 'نظرة عامة', icon: <LayoutDashboard className="w-5 h-5 shrink-0" /> },
    { id: 'students', label: 'الطلاب', icon: <Users className="w-5 h-5 shrink-0" />, count: stats.totalStudents },
    { id: 'courses', label: 'محتوى الكورسات', icon: <BookOpen className="w-5 h-5 shrink-0" />, count: courses.length },
    { id: 'upload_lesson', label: 'رفع الدروس', icon: <Upload className="w-5 h-5 shrink-0" /> },
    { id: 'grading', label: 'تصحيح التسليمات', icon: <FileCheck2 className="w-5 h-5 shrink-0" />, count: stats.pendingGradingCount || undefined },
    { id: 'inbox', label: 'تذاكر الدعم', icon: <MessageSquare className="w-5 h-5 shrink-0" />, count: (stats.openTicketsCount + stats.unresolvedQuestionsCount) || undefined },
    { id: 'codes', label: 'أكواد التفعيل', icon: <KeyRound className="w-5 h-5 shrink-0" />, count: accessCodes.length },
    { id: 'live', label: 'الحصص المباشرة', icon: <Radio className="w-5 h-5 shrink-0" /> },
    { id: 'team', label: 'الصلاحيات والمساعدون', icon: <ShieldCheck className="w-5 h-5 shrink-0" /> },
  ];

  return (
    <div className="w-full space-y-6" dir="rtl">
      {/* Notice Banner */}
      {notice && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 shadow-xs ${
            notice.isError
              ? 'bg-[#E31B23]/10 border-[#E31B23]/40 text-[#B5121B] dark:bg-[#E31B23]/15 dark:text-white'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.isError ? (
              <AlertCircle className="w-4 h-4 text-[#E31B23] shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Header / Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-4 sm:p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/25 flex items-center justify-center text-[#E31B23]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-black text-[#151515] dark:text-white flex items-center gap-2">
              <span>لوحة المعلمة</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#E31B23]/10 text-[#E31B23] font-bold">
                أ/ سوزان كريم فهمي
              </span>
            </h1>
            <p className="text-xs text-[#52525B] dark:text-neutral-400 font-medium">
              إدارة الكورسات، رفع الدروس، تصحيح التسليمات، ومتابعة الطلاب
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingData}
            onClick={() => void loadStaffData()}
            className="px-3.5 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 text-xs font-bold text-[#151515] dark:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('upload_lesson');
              setStudioCourseId(null);
            }}
            className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>رفع درس جديد</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 hover:border-[#E31B23] text-xs font-bold text-[#151515] dark:text-white hover:text-[#E31B23] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {navItems.map((item) => {
          const active = activeTab === item.id && !studioCourseId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setStudioCourseId(null);
              }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black flex items-center gap-2 whitespace-nowrap cursor-pointer transition-all ${
                active
                  ? 'bg-[#E31B23] text-white shadow-md shadow-[#E31B23]/25'
                  : 'bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-[#52525B] dark:text-neutral-300 hover:text-[#151515] dark:hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num tabular-nums ${
                    active ? 'bg-white/25 text-white' : 'bg-neutral-100 dark:bg-neutral-800 text-[#151515] dark:text-neutral-200'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Content: Studio or Tabs */}
      {studioCourseId && activeStudioCourse ? (
        <div className="space-y-5 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 sm:p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStudioCourseId(null)}
                className="p-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 text-xs font-bold cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 rotate-180" />
              </button>
              <div>
                <h2 className="text-base font-black text-[#151515] dark:text-white">
                  استوديو محتوى: {activeStudioCourse.title}
                </h2>
                <p className="text-xs text-[#52525B] dark:text-neutral-400">
                  {(activeStudioCourse.lessons || []).length} درس · {(activeStudioCourse.exams || []).length} امتحان شامل
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuickCourseId(activeStudioCourse.id);
                setActiveTab('upload_lesson');
                setStudioCourseId(null);
              }}
              className="px-4 py-2 rounded-xl bg-[#E31B23] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>+ رفع درس جديد في هذا الكورس</span>
            </button>
          </div>

          {/* Lessons List in Studio */}
          <div className="space-y-3">
            {(activeStudioCourse.lessons || []).map((l, i) => (
              <div
                key={l.id}
                className="p-4 rounded-2xl bg-[#F3F4F6]/70 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <h3 className="text-sm font-black text-[#151515] dark:text-white">
                    {i + 1}. {l.title}
                  </h3>
                  <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
                    {l.videos?.length || 0} فيديو · {l.pdfs?.length || 0} ملزمة PDF · {l.exams?.length || 0} امتحان
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const nextLessons = (activeStudioCourse.lessons || []).filter((item) => item.id !== l.id);
                      const updated: Course = { ...activeStudioCourse, lessons: nextLessons, updatedAt: new Date().toISOString() };
                      const updatedList = courses.map((c) => (c.id === updated.id ? updated : c));
                      await persistCourses(updatedList, 'تم حذف الدرس.');
                    }}
                    className="p-2 rounded-xl hover:bg-[#E31B23]/10 text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Hero Banner */}
              <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#151515] via-[#151515] to-slate-900 border border-[#E31B23]/30 p-6 sm:p-8 text-white shadow-xl">
                <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-2 max-w-xl">
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#E31B23]/20 text-white border border-[#E31B23]/40">
                      لوحة تحكم المعلمة المعتمدة
                    </span>
                    <h2 className="text-xl sm:text-2xl font-black text-white">
                      أهلاً بك، أ/ سوزان كريم فهمي
                    </h2>
                    <p className="text-xs sm:text-sm text-neutral-300">
                      متابعة شاملة لجميع كورسات الفلسفة والمنطق، رفع الدروس السريع، تصحيح التسليمات، وإدارة حسابات واشتراكات الطلاب.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('upload_lesson')}
                      className="px-5 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>رفع درس جديد</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('courses')}
                      className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>إدارة الكورسات</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'الطلاب المسجلين', val: stats.totalStudents, sub: `${stats.subscribedStudents} مشترك`, tab: 'students' as TeacherTabId, icon: <Users className="w-5 h-5 text-white" />, bg: 'bg-[#151515]' },
                  { label: 'الكورسات المنشورة', val: stats.totalCourses, sub: `${stats.totalLessons} درس · ${stats.totalVideos} فيديو`, tab: 'courses' as TeacherTabId, icon: <BookOpen className="w-5 h-5 text-white" />, bg: 'bg-[#E31B23]' },
                  { label: 'تسليمات تنتظر التصحيح', val: stats.pendingGradingCount, sub: `${submissions.length} إجمالي التسليمات`, tab: 'grading' as TeacherTabId, icon: <FileCheck2 className="w-5 h-5 text-slate-900" />, bg: 'bg-amber-400' },
                  { label: 'تذاكر الدعم والأسئلة', val: stats.openTicketsCount + stats.unresolvedQuestionsCount, sub: `${stats.openTicketsCount} تذكرة مفتوحة`, tab: 'inbox' as TeacherTabId, icon: <MessageSquare className="w-5 h-5 text-white" />, bg: 'bg-emerald-600' },
                ].map((k) => (
                  <button
                    key={k.label}
                    type="button"
                    onClick={() => setActiveTab(k.tab)}
                    className="p-5 rounded-3xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-right space-y-3 hover:border-[#E31B23] transition-all cursor-pointer shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#52525B] dark:text-neutral-400">{k.label}</span>
                      <div className={`w-10 h-10 rounded-2xl ${k.bg} flex items-center justify-center`}>
                        {k.icon}
                      </div>
                    </div>
                    <div className="text-3xl font-black text-[#151515] dark:text-white font-mono-num">
                      {k.val}
                    </div>
                    <div className="text-xs text-[#52525B] dark:text-neutral-400 font-bold flex items-center justify-between">
                      <span>{k.sub}</span>
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: UPLOAD LESSON (The exact requested quick 1-click upload workflow!) */}
          {activeTab === 'upload_lesson' && (
            <form
              onSubmit={handleAddQuickLesson}
              className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 sm:p-7 shadow-xs space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-black text-[#151515] dark:text-white">
                      رفع درس جديد
                    </h2>
                    <p className="text-xs text-[#52525B] dark:text-neutral-400">
                      أدخلي بيانات الدرس واضغطي إضافة الدرس إلى الكورس للحفظ المباشر
                    </p>
                  </div>
                </div>

                {muxStatus && (
                  <div className="text-xs font-bold px-3 py-1.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-[#52525B] dark:text-neutral-300">
                    Mux النشط: حساب #{muxStatus.muxActiveAccount}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2 space-y-1.5">
                  <label htmlFor="portal-course-select" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                    الكورس
                  </label>
                  <select
                    id="portal-course-select"
                    value={selectedQuickCourse?.id || ''}
                    onChange={(e) => setQuickCourseId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm font-bold text-[#151515] dark:text-white"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.schoolYear} · {(c.lessons || []).length} درس)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label htmlFor="portal-lesson-title" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                    عنوان الدرس *
                  </label>
                  <input
                    id="portal-lesson-title"
                    required
                    value={quickLessonTitle}
                    onChange={(e) => setQuickLessonTitle(e.target.value)}
                    placeholder="عنوان الدرس"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white focus:outline-none focus:border-[#E31B23]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="portal-video-title" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                    عنوان الفيديو (اختياري)
                  </label>
                  <input
                    id="portal-video-title"
                    value={quickVideoTitle}
                    onChange={(e) => setQuickVideoTitle(e.target.value)}
                    placeholder="عنوان الفيديو (اختياري)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="portal-video-duration" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                    مدة الفيديو (مثال: 45:00)
                  </label>
                  <input
                    id="portal-video-duration"
                    value={quickVideoDuration}
                    onChange={(e) => setQuickVideoDuration(e.target.value)}
                    placeholder="مدة الفيديو (مثال: 45:00)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white"
                  />
                </div>
              </div>

              {/* Video Box */}
              <div className="p-4 rounded-2xl bg-[#F3F4F6]/70 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#151515] dark:text-white flex items-center gap-1.5">
                    <Film className="w-4 h-4 text-[#E31B23]" />
                    <span>فيديو الشرح (اختياري)</span>
                  </span>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-xs">
                    <button
                      type="button"
                      onClick={() => setQuickVideoMode('mux')}
                      className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                        quickVideoMode === 'mux' ? 'bg-[#E31B23] text-white' : 'text-[#52525B] dark:text-neutral-400'
                      }`}
                    >
                      رفع على سيرفر الفيديو
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickVideoMode('url')}
                      className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                        quickVideoMode === 'url' ? 'bg-[#E31B23] text-white' : 'text-[#52525B] dark:text-neutral-400'
                      }`}
                    >
                      رابط خارجي / بث
                    </button>
                  </div>
                </div>

                {quickVideoMode === 'mux' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-bold text-[#52525B] dark:text-neutral-300">
                      {quickUploadingVideoPct !== null ? (
                        <span>جارٍ رفع الفيديو... {quickUploadingVideoPct}%</span>
                      ) : quickStagedVideo ? (
                        <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" /> تم رفع الفيديو جاهزاً على Mux
                        </span>
                      ) : (
                        <span>اختاري ملف الفيديو للرفع المباشر على سيرفر الفيديو</span>
                      )}
                    </div>
                    <label className="px-4 py-2 rounded-xl bg-[#151515] hover:bg-[#27272A] dark:bg-neutral-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>اختيار ملف فيديو</span>
                      <input
                        type="file"
                        accept="video/*"
                        disabled={quickUploadingVideoPct !== null}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadMuxVideo(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={quickVideoSourceType}
                      onChange={(e) => setQuickVideoSourceType(e.target.value as any)}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                    >
                      <option value="url">رابط مباشر / يوتيوب</option>
                      <option value="mux">رابط فيديو مباشر (.m3u8)</option>
                      <option value="agora">قناة بث مباشر</option>
                    </select>
                    <input
                      value={quickVideoUrl}
                      onChange={(e) => setQuickVideoUrl(e.target.value)}
                      placeholder="https://... رابط الفيديو"
                      dir="ltr"
                      className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                    />
                  </div>
                )}
              </div>

              {/* PDF & Exam Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-[#F3F4F6]/70 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-2">
                  <span className="text-xs font-black text-[#151515] dark:text-white flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-sky-600" />
                    <span>ملزمة PDF (اختياري)</span>
                  </span>
                  <input
                    value={quickPdfTitle}
                    onChange={(e) => setQuickPdfTitle(e.target.value)}
                    placeholder="عنوان الملزمة"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                  <input
                    value={quickPdfUrl}
                    onChange={(e) => setQuickPdfUrl(e.target.value)}
                    placeholder="رابط PDF مباشر"
                    dir="ltr"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[#F3F4F6]/70 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 flex flex-col justify-between gap-3">
                  <span className="text-xs font-black text-[#151515] dark:text-white flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-500" />
                    <span>امتحان الدرس (اختياري)</span>
                  </span>
                  {quickStagedExam ? (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-[#16161A] border border-emerald-200 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <span>{quickStagedExam.title} ({quickStagedExam.questions.length} سؤال)</span>
                      <button
                        type="button"
                        onClick={() => setQuickStagedExam(null)}
                        className="text-[#E31B23] text-xs hover:underline cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsExamModalOpen(true)}
                      className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-[#16161A] border border-dashed border-neutral-300 dark:border-neutral-700 text-xs font-black text-[#151515] dark:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-[#E31B23]" />
                      <span>+ إضافة امتحان للدرس</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingCourse}
                  className="px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg shadow-[#E31B23]/25 cursor-pointer disabled:opacity-50 transition-all"
                >
                  {savingCourse ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>إضافة الدرس إلى الكورس</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: COURSES */}
          {activeTab === 'courses' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black text-[#151515] dark:text-white">
                  جميع الكورسات ({courses.length})
                </h2>
                <div className="relative min-w-[220px]">
                  <Search className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    placeholder="بحث في الكورسات..."
                    className="w-full pr-9 pl-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {courses
                  .filter((c) => !courseSearch || c.title.toLowerCase().includes(courseSearch.toLowerCase()))
                  .map((c) => (
                    <div
                      key={c.id}
                      className="p-4 rounded-3xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 shadow-xs hover:border-[#E31B23] transition-all flex flex-col justify-between gap-3 group"
                    >
                      <div className="space-y-2">
                        <div className="h-36 rounded-2xl bg-neutral-100 dark:bg-neutral-900 overflow-hidden relative">
                          <img
                            src={c.coverImage || '/logo.png'}
                            alt={c.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <span className="absolute top-2 right-2 px-2.5 py-1 rounded-full text-[10px] font-black bg-[#151515]/80 text-white">
                            {c.schoolYear}
                          </span>
                          <span className="absolute top-2 left-2 px-2.5 py-1 rounded-full text-[10px] font-black bg-[#E31B23] text-white">
                            {Number(c.price) > 0 ? `${c.price} ج.م` : 'مجاني'}
                          </span>
                        </div>
                        <h3 className="text-sm font-black text-[#151515] dark:text-white truncate">{c.title}</h3>
                        <p className="text-xs text-[#52525B] dark:text-neutral-400">
                          {(c.lessons || []).length} درس · {(c.exams || []).length} امتحان
                        </p>
                      </div>

                      <div className="flex flex-col gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                        <button
                          type="button"
                          onClick={() => setStudioCourseId(c.id)}
                          className="w-full py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>إدارة الدروس والمحتوى</span>
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* TAB 4: STUDENTS */}
          {activeTab === 'students' && (
            <div className="space-y-4 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-xs">
              <h2 className="text-base font-black text-[#151515] dark:text-white">
                قائمة الطلاب ({students.filter((s) => s.role === 'student').length})
              </h2>
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[500px] overflow-y-auto">
                {students
                  .filter((s) => s.role === 'student')
                  .slice(0, 40)
                  .map((st) => (
                    <div key={st.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-[#151515] dark:text-white">{st.name}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400 font-mono-num">{st.phone || st.email}</p>
                      </div>
                      <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-[#151515] dark:text-neutral-300">
                        {st.schoolYear || 'الصف الأول الثانوي'}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* TAB 5: GRADING */}
          {activeTab === 'grading' && (
            <div className="space-y-4 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-xs">
              <h2 className="text-base font-black text-[#151515] dark:text-white">
                تصحيح التسليمات ({submissions.length})
              </h2>
              {submissions.length === 0 ? (
                <p className="text-xs text-[#52525B] dark:text-neutral-400 py-6 text-center">لا توجد تسليمات بانتظار المراجعة حالياً.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {submissions.slice(0, 30).map((sub) => (
                    <div key={sub.submissionId || (sub as any).id || Math.random().toString()} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-black text-[#151515] dark:text-white">{sub.studentName || sub.studentId}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400">{sub.examTitle || sub.examId}</p>
                      </div>
                      <span className="text-xs font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-3 py-1 rounded-xl">
                        {sub.status === 'under_review' ? 'بانتظار التصحيح' : 'تم التصحيح'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: INBOX */}
          {activeTab === 'inbox' && (
            <div className="space-y-4 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-xs">
              <h2 className="text-base font-black text-[#151515] dark:text-white">
                تذاكر الدعم والأسئلة ({tickets.length + lessonQuestions.length})
              </h2>
              {tickets.length === 0 && lessonQuestions.length === 0 ? (
                <p className="text-xs text-[#52525B] dark:text-neutral-400 py-6 text-center">لا توجد رسائل جديدة.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {tickets.slice(0, 20).map((t) => (
                    <div key={t.id} className="py-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-[#151515] dark:text-white">{t.studentName}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400">{t.lastMessageText}</p>
                      </div>
                      <span className="text-[11px] text-[#52525B] dark:text-neutral-400 font-mono-num">{t.lastMessageAt}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 7: ACCESS CODES */}
          {activeTab === 'codes' && (
            <div className="space-y-4 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black text-[#151515] dark:text-white">
                  أكواد التفعيل ({accessCodes.length})
                </h2>
                <button
                  type="button"
                  onClick={async () => {
                    if (!courses[0]) return;
                    const created = generateCourseAccessCodes({
                      courseId: courses[0].id,
                      courseTitle: courses[0].title,
                      teacherName: 'أ/ سوزان كريم فهمي',
                      count: 10,
                      existingCodes: accessCodes,
                    });
                    const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
                    const res = await fetch('/api/access-codes/save', {
                      method: 'POST',
                      headers,
                      body: JSON.stringify({ codes: [...created, ...accessCodes] }),
                    });
                    if (res.ok) {
                      setAccessCodes([...created, ...accessCodes]);
                      notify('تم إنشاء 10 أكواد تفعيل جديدة.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#E31B23] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>توليد 10 أكواد جديدة</span>
                </button>
              </div>
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[420px] overflow-y-auto">
                {accessCodes.slice(0, 30).map((c) => (
                  <div key={c.code} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#151515] dark:text-white">{c.code}</span>
                    <span className="text-xs text-[#52525B] dark:text-neutral-400">{c.courseTitle}</span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${c.isUsed ? 'bg-neutral-100 text-neutral-500' : 'bg-emerald-50 text-emerald-700'}`}>
                      {c.isUsed ? 'مستخدم' : 'متاح'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 8: LIVE */}
          {activeTab === 'live' && (
            <div className="space-y-4 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-xs">
              <h2 className="text-base font-black text-[#151515] dark:text-white">
                الحصص المباشرة ({liveSessions.length})
              </h2>
              {liveSessions.length === 0 ? (
                <p className="text-xs text-[#52525B] dark:text-neutral-400 py-6 text-center">لا توجد حصص مباشرة مجدولة حالياً.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {liveSessions.map((s) => (
                    <div key={s.id} className="py-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-[#151515] dark:text-white">{s.title}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400">{s.scheduledAt}</p>
                      </div>
                      <span className="text-xs px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-bold">
                        {s.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 9: TEAM */}
          {activeTab === 'team' && (
            <div className="space-y-4 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-xs">
              <h2 className="text-base font-black text-[#151515] dark:text-white">
                فريق العمل والمساعدون
              </h2>
              <div className="p-4 rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                <div>
                  <p className="text-xs font-black text-[#151515] dark:text-white">أ/ سوزان كريم فهمي</p>
                  <p className="text-[11px] text-[#52525B] dark:text-neutral-400">المعلمة وصاحبة المنصة (كامل الصلاحيات)</p>
                </div>
                <span className="text-xs px-3 py-1 rounded-full bg-[#E31B23]/10 text-[#E31B23] font-bold">
                  المالك الرئيسي
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {/* Exam Builder Modal */}
      {isExamModalOpen && selectedQuickCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-6 space-y-4 my-8 shadow-2xl">
            <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
              <h3 className="text-base font-black text-[#151515] dark:text-white">
                إضافة امتحان للدرس
              </h3>
              <button
                type="button"
                onClick={() => setIsExamModalOpen(false)}
                className="p-1 hover:opacity-75 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                id="exam-title-input"
                defaultValue={quickStagedExam?.title || (quickLessonTitle ? `امتحان: ${quickLessonTitle}` : 'امتحان الدرس')}
                placeholder="عنوان الامتحان"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  id="exam-duration-input"
                  type="number"
                  defaultValue={quickStagedExam?.durationMinutes || 20}
                  placeholder="المدة بالدقائق"
                  className="px-3.5 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                />
                <input
                  id="exam-pass-input"
                  type="number"
                  defaultValue={quickStagedExam?.passingPercentage || 60}
                  placeholder="نسبة النجاح %"
                  className="px-3.5 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setIsExamModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#F3F4F6] dark:bg-neutral-800 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const titleEl = document.getElementById('exam-title-input') as HTMLInputElement | null;
                  const durEl = document.getElementById('exam-duration-input') as HTMLInputElement | null;
                  const passEl = document.getElementById('exam-pass-input') as HTMLInputElement | null;
                  const newExam: CourseExam = {
                    id: quickStagedExam?.id || `exam_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    courseId: selectedQuickCourse.id,
                    title: titleEl?.value?.trim() || 'امتحان الدرس',
                    lessonTitle: quickLessonTitle.trim() || 'الدرس الجديد',
                    order: 1,
                    durationMinutes: Number(durEl?.value) || 20,
                    passingPercentage: Number(passEl?.value) || 60,
                    maxAttempts: 1,
                    isPublished: true,
                    questions: quickStagedExam?.questions || [],
                    createdAt: new Date().toISOString(),
                  };
                  setQuickStagedExam(newExam);
                  setIsExamModalOpen(false);
                  notify('تم ربط الامتحان بالدرس.');
                }}
                className="px-5 py-2 rounded-xl bg-[#E31B23] text-white text-xs font-black cursor-pointer"
              >
                حفظ الامتحان
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
