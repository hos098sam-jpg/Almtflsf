import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  User as UserIcon,
  Phone,
  Calendar,
  ShieldCheck,
  CheckCircle2,
  Users,
  BookOpen,
  GraduationCap,
  ChevronLeft,
  TrendingUp,
  TrendingDown,
  BarChart3,
  PieChart as PieChartIcon,
  Activity,
  Filter,
  Target,
  Smartphone,
  Bell,
  Headset,
  ClipboardList,
  LogOut,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  AreaChart,
  Area,
  Line,
  ComposedChart,
  ReferenceLine,
  PieChart,
  Pie,
  Cell,
} from '../utils/rechartsShim';
import { User, Course, AppView, PlatformSettings, StudentExamSubmission } from '../types';
import { getSavedSubmissions, fetchAndMergeSubmissions } from '../data/initialData';
import {
  ExamSubmissionsHistorySection,
  filterSubmissionsForStudent,
} from './ExamSubmissionsHistorySection';

// Custom Interactive Tooltip for Recharts Progression Chart
const CustomProgressionTooltip: React.FC<any> = ({ active, payload }) => {
  if (active && payload && payload.length) {
    const item = payload[0].payload;
    if (!item) return null;
    return (
      <div className="bg-slate-950/95 backdrop-blur-md text-white p-3.5 rounded-2xl border border-[#E31B23]/40 shadow-2xl text-xs space-y-2 min-w-[220px]" dir="rtl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2 gap-2">
          <span className="font-black text-[#E4E4E7] text-xs truncate max-w-[150px]">
            {item.displayTitle || item.examTitle || item.name}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${item.passed ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-[#E31B23]/20 text-[#E4E4E7] border border-[#E31B23]/30'}`}>
            {item.passed ? 'اجتياز بنجاح ✅' : 'يحتاج إعادة ⚠️'}
          </span>
        </div>
        {item.courseTitle && (
          <div className="text-slate-300 text-[11px] flex items-center justify-between">
            <span className="text-slate-400">المقرر:</span>
            <span className="font-bold text-slate-200 truncate max-w-[130px]">{item.courseTitle}</span>
          </div>
        )}
        <div className="text-slate-300 text-[11px] flex items-center justify-between">
          <span className="text-slate-400">الدرجة الفعلية:</span>
          <span className="font-black text-amber-400 font-mono text-xs">{item.score} من {item.maxScore}</span>
        </div>
        <div className="text-slate-300 text-[11px] flex items-center justify-between">
          <span className="text-slate-400">النسبة المئوية:</span>
          <span className="font-black text-emerald-400 font-mono text-sm">{item.percentage}%</span>
        </div>
        {item.delta !== undefined && (
          <div className="text-slate-300 text-[11px] flex items-center justify-between">
            <span className="text-slate-400">التغير عن السابق:</span>
            <span className={`font-black font-mono text-xs ${item.delta >= 0 ? 'text-emerald-400' : 'text-[#E31B23]'}`}>
              {item.delta >= 0 ? `+${item.delta}% ↗` : `${item.delta}% ↘`}
            </span>
          </div>
        )}
        {item.date && (
          <div className="text-slate-400 text-[10px] pt-1.5 border-t border-slate-800/80 flex items-center justify-between">
            <span>تاريخ التسليم:</span>
            <span className="font-mono">{item.date}</span>
          </div>
        )}
      </div>
    );
  }
  return null;
};

interface MyAccountViewProps {
  currentUser: User | null;
  allCourses: Course[];
  onNavigate?: (view: AppView) => void;
  onLogout: () => void;
  onOpenAuth?: (mode?: 'login' | 'signup' | 'parent') => void;
  onUpdateUser?: (updatedUser: User) => void;
  onUpdateCourses?: (newCourses: Course[]) => void;
  platformSettings?: PlatformSettings;
  onViewReview?: (submissionId: string) => void;
}

export const MyAccountView: React.FC<MyAccountViewProps> = ({
  currentUser,
  allCourses,
  onNavigate,
  onLogout,
  onOpenAuth,
  onUpdateUser,
  onUpdateCourses,
  platformSettings,
  onViewReview,
}) => {
  const [progressionChartType, setProgressionChartType] = useState<'area' | 'composed' | 'bar'>('area');
  const [progressionMetricMode, setProgressionMetricMode] = useState<'percentage' | 'score'>('percentage');
  const [selectedProgressionSubject, setSelectedProgressionSubject] = useState<string>('all');

  // Hydrate all independent student exam submissions from server + Supabase (newest-to-oldest)
  const [allSubmissions, setAllSubmissions] = useState<StudentExamSubmission[]>(() =>
    currentUser ? filterSubmissionsForStudent(getSavedSubmissions(), currentUser) : []
  );
  const [isLoadingSubmissions, setIsLoadingSubmissions] = useState<boolean>(Boolean(currentUser));

  const currentStudentIds = useMemo(() => {
    if (!currentUser) return [];
    return Array.from(
      new Set(
        [currentUser.id, (currentUser as any).auth_uid, (currentUser as any).authUid]
          .filter(Boolean)
          .map((v) => String(v))
      )
    );
  }, [currentUser]);

  const refreshSubmissions = useCallback(async () => {
    if (!currentUser) {
      setAllSubmissions([]);
      setIsLoadingSubmissions(false);
      return;
    }
    setIsLoadingSubmissions(true);
    try {
      const merged = await fetchAndMergeSubmissions(currentStudentIds);
      setAllSubmissions(filterSubmissionsForStudent(merged, currentUser));
    } finally {
      setIsLoadingSubmissions(false);
    }
  }, [currentUser, currentStudentIds]);

  useEffect(() => {
    if (!currentUser) {
      setAllSubmissions([]);
      setIsLoadingSubmissions(false);
      return;
    }
    setAllSubmissions(filterSubmissionsForStudent(getSavedSubmissions(), currentUser));
    refreshSubmissions();

    const handleUpdated = (e: Event) => {
      const detail = (e as CustomEvent<StudentExamSubmission[]>).detail;
      if (Array.isArray(detail)) {
        setAllSubmissions(filterSubmissionsForStudent(detail, currentUser));
      }
    };
    window.addEventListener('al_motafalsifa_submissions_updated', handleUpdated);
    return () => window.removeEventListener('al_motafalsifa_submissions_updated', handleUpdated);
  }, [currentUser, refreshSubmissions]);

  const scrollToHistorySection = () => {
    const el = document.getElementById('exam-results-history');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleOpenSupportChat = () => {
    window.dispatchEvent(new Event('al_motafalsifa_open_support'));
  };

  if (!currentUser) {
    return (
      <div className="p-12 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4 max-w-md mx-auto my-8">
        <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] flex items-center justify-center mx-auto font-black">
          <UserIcon className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-slate-900 dark:text-white">يرجى تسجيل الدخول لعرض الحساب</h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          سجل دخولك الآن لعرض ملفك الشخصي، ولوحة إحصائيات تقدمك الأكاديمي، وتقرير درجاتك لولي الأمر.
        </p>
        <button
          onClick={() => onOpenAuth && onOpenAuth('login')}
          className="px-6 py-3 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm"
        >
          <span>تسجيل الدخول الآن</span>
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const examResults = currentUser.examResults || {};
  const examEntries = Object.entries(examResults);

  // Enrolled courses (only actually enrolled or free courses)
  const enrolledCourses = allCourses.filter(
    (c) => currentUser.enrolledCourseIds?.includes(c.id) || c.price === 0
  );

  // 1. Chart Data: Course Completion Breakdown
  const courseCompletionData = enrolledCourses.slice(0, 6).map((c) => {
    const examsInCourse = (c.exams?.length || 0) + (c.lessons?.reduce((acc, l) => acc + (l.exams?.length || 0), 0) || 0);
    // Count passed
    const passedExams = (c.exams || []).filter((ex) => examResults[ex.id]?.passed).length;
    const completionPct = examsInCourse > 0 ? Math.round((passedExams / examsInCourse) * 100) : 0;

    return {
      name: c.title.length > 15 ? c.title.substring(0, 15) + '...' : c.title,
      fullTitle: c.title,
      إجمالي_الامتحانات: examsInCourse,
      المجتاز_بنجاح: passedExams,
      نسبة_الإنجاز: completionPct,
    };
  });

  // =========================================================================
  // RECHARTS PROGRESSION ENGINE: EXAM SCORES DEVELOPMENT
  // =========================================================================
  // 1. Build an exam info lookup from allCourses
  const examMetadataMap = useMemo(() => {
    const map = new Map<string, { examTitle: string; courseTitle: string; subject: string; passingPercentage: number }>();
    allCourses.forEach((course) => {
      (course.exams || []).forEach((ex) => {
        map.set(ex.id, {
          examTitle: ex.title || 'امتحان مقرر',
          courseTitle: course.title,
          subject: course.subject || course.title,
          passingPercentage: ex.passingPercentage || 60,
        });
      });
      (course.lessons || []).forEach((lesson) => {
        (lesson.exams || []).forEach((ex) => {
          map.set(ex.id, {
            examTitle: ex.title || `${lesson.title} - امتحان`,
            courseTitle: course.title,
            subject: course.subject || course.title,
            passingPercentage: ex.passingPercentage || 60,
          });
        });
        (lesson.videos || []).forEach((vid: any) => {
          if (vid?.quiz?.id) {
            map.set(vid.quiz.id, {
              examTitle: vid.quiz.title || `واجب: ${vid.title || lesson.title}`,
              courseTitle: course.title,
              subject: course.subject || course.title,
              passingPercentage: vid.quiz.passingPercentage || 60,
            });
          }
        });
      });
    });
    return map;
  }, [allCourses]);

  // 2. All independent submissions for current student (already sorted newest-to-oldest)
  const studentSubmissions = allSubmissions;

  // 3. Real Progression Items from User's Account
  interface ExamProgressionItem {
    id: string;
    index: number;
    shortName: string;
    examTitle: string;
    courseTitle: string;
    subject: string;
    score: number;
    maxScore: number;
    percentage: number;
    passed: boolean;
    date: string;
    delta?: number;
  }

  const realProgressionItems = useMemo(() => {
    const items: Array<ExamProgressionItem & { sortTs: number; attemptNumber: number }> = [];
    const seenExamIds = new Set<string>();
    const countsByExam = new Map<string, number>();

    studentSubmissions.forEach((sub) => {
      if (!sub?.examId) return;
      countsByExam.set(sub.examId, (countsByExam.get(sub.examId) || 0) + 1);
    });

    // Include every independent submission attempt (never collapse repeat attempts of the same exam)
    studentSubmissions.forEach((sub, subIdx) => {
      if (!sub?.examId) return;
      seenExamIds.add(sub.examId);
      const meta = examMetadataMap.get(sub.examId);
      const baseTitle = sub.examTitle || meta?.examTitle || `امتحان #${subIdx + 1}`;
      const attemptNum = Math.max(1, Number(sub.attemptNumber) || 1);
      const hasMultiple = (countsByExam.get(sub.examId) || 0) > 1;
      const examTitle = hasMultiple ? `${baseTitle} (محاولة #${attemptNum})` : baseTitle;
      const courseTitle = sub.courseTitle || meta?.courseTitle || 'مقرر دراسي';
      const subject = meta?.subject || 'مقرر عام';
      const score = Number(sub.totalScore ?? sub.score ?? 0);
      const maxScore = Number(sub.maxScore ?? 100);
      const percentage = Number(sub.percentage ?? (maxScore > 0 ? Math.round((score / maxScore) * 100) : 0));
      const passed = typeof sub.passed === 'boolean' ? sub.passed : percentage >= 60;
      const isoRaw = sub.submittedAtIso || sub.createdAt || sub.submittedAt || '';
      const ts = Date.parse(String(isoRaw));

      items.push({
        id: String(sub.submissionId || (sub as any).id || `${sub.examId}-att${attemptNum}-${subIdx}`),
        index: subIdx + 1,
        shortName: `اختبار ${subIdx + 1}`,
        examTitle,
        courseTitle,
        subject,
        score,
        maxScore,
        percentage,
        passed,
        date: sub.submittedAt || isoRaw || '',
        sortTs: Number.isFinite(ts) ? ts : 0,
        attemptNumber: attemptNum,
      });
    });

    // Legacy fallback from currentUser.examResults ONLY when zero submission rows exist for that examId
    examEntries.forEach(([examId, res], idx) => {
      if (seenExamIds.has(examId)) return;
      const meta = examMetadataMap.get(examId);
      const examTitle = meta?.examTitle || `امتحان #${idx + 1}`;
      const courseTitle = meta?.courseTitle || 'مقرر دراسي';
      const subject = meta?.subject || 'مقرر عام';
      const date = res.submittedAt || res.completedAt || '';
      const score = Number(res.score ?? 0);
      const maxScore = Number(res.maxScore ?? 100);
      const percentage = Number(res.percentage ?? (maxScore > 0 ? Math.round((score / maxScore) * 100) : 0));
      const passed = typeof res.passed === 'boolean' ? res.passed : percentage >= 60;
      const ts = Date.parse(String(date));

      items.push({
        id: `legacy_${examId}`,
        index: items.length + 1,
        shortName: `اختبار ${items.length + 1}`,
        examTitle,
        courseTitle,
        subject,
        score,
        maxScore,
        percentage,
        passed,
        date,
        sortTs: Number.isFinite(ts) ? ts : 0,
        attemptNumber: Math.max(1, Number(res.attemptsCount) || 1),
      });
    });

    // Sort chronologically (oldest -> newest) for progression chart delta calculation
    items.sort((a, b) => {
      if (a.sortTs !== b.sortTs) return a.sortTs - b.sortTs;
      return a.attemptNumber - b.attemptNumber;
    });

    return items.map((item, i) => {
      const prev = items[i - 1];
      const delta = prev !== undefined ? item.percentage - prev.percentage : undefined;
      return {
        ...item,
        index: i + 1,
        shortName: `محاولة ${i + 1}`,
        delta,
      };
    });
  }, [examEntries, examMetadataMap, studentSubmissions]);

  // Top KPI stats derived from all recorded attempts (never stale after refresh)
  const totalExamsTaken = realProgressionItems.length;
  const totalPercentage =
    totalExamsTaken > 0
      ? Math.round(realProgressionItems.reduce((sum, item) => sum + (item.percentage || 0), 0) / totalExamsTaken)
      : 0;
  const passedCount = realProgressionItems.filter((item) => item.passed).length;

  
  // Active items: real exams by default (empty array when student has 0 exams)
  const activeProgressionItems = useMemo(() => {
    const raw = realProgressionItems;

    if (selectedProgressionSubject === 'all') return raw;
    return raw.filter((item) => item.subject === selectedProgressionSubject);
  }, [realProgressionItems, selectedProgressionSubject]);

  // Available subjects for filtering
  const availableProgressionSubjects = useMemo(() => {
    const source = realProgressionItems;
    const subjects = new Set(source.map((item) => item.subject));
    return Array.from(subjects).filter(Boolean);
  }, [realProgressionItems]);

  // Key KPI metrics on active data
  const progressionStats = useMemo(() => {
    if (activeProgressionItems.length === 0) {
      return { peak: 0, lowest: 0, avg: 0, delta: 0, passedCount: 0, passRate: 0 };
    }
    const percentages = activeProgressionItems.map((d) => d.percentage);
    const peak = Math.max(...percentages);
    const lowest = Math.min(...percentages);
    const avg = Math.round(percentages.reduce((a, b) => a + b, 0) / percentages.length);
    const first = activeProgressionItems[0].percentage;
    const last = activeProgressionItems[activeProgressionItems.length - 1].percentage;
    const delta = activeProgressionItems.length > 1 ? last - first : 0;
    const passed = activeProgressionItems.filter((d) => d.passed).length;
    const passRate = Math.round((passed / activeProgressionItems.length) * 100);

    return { peak, lowest, avg, delta, passedCount: passed, passRate };
  }, [activeProgressionItems]);

  // Recharts formatted data
  const rechartsProgressionData = useMemo(() => {
    return activeProgressionItems.map((item) => ({
      ...item,
      name: item.shortName,
      displayTitle: item.examTitle,
      النسبة_المئوية: item.percentage,
      الدرجة_المحققة: item.score,
      الدرجة_القصوى: item.maxScore,
    }));
  }, [activeProgressionItems]);

  // Legacy fallback for other sections
  const examProgressionData = rechartsProgressionData;

  // 3. Chart Data: Performance Tier Distribution
  let excellentCount = 0; // >= 85
  let veryGoodCount = 0;  // 75-84
  let passCount = 0;      // 60-74
  let needsPracticeCount = 0; // < 60

  const distributionSource = realProgressionItems;
  distributionSource.forEach((res) => {
    const pct = res.percentage || 0;
    if (pct >= 85) excellentCount++;
    else if (pct >= 75) veryGoodCount++;
    else if (pct >= 60) passCount++;
    else needsPracticeCount++;
  });

  const performancePieData = [
    { name: 'ممتاز (85%+)', value: excellentCount, color: '#16A34A' },
    { name: 'جيد جداً (75-84%)', value: veryGoodCount, color: '#E31B23' },
    { name: 'ناجح (60-74%)', value: passCount, color: '#D97706' },
    { name: 'يحتاج تدريب (<60%)', value: needsPracticeCount, color: '#E31B23' },
  ].filter((item) => item.value > 0);

  const lowerUserEmail = String(currentUser.email || '').trim().toLowerCase();
  const isTeacherAccount = currentUser.role === 'teacher' || lowerUserEmail === 'almtflsft@gmail.com';
  const isAdminAccount =
    currentUser.role === 'admin' ||
    lowerUserEmail === 'hos098sam@gmail.com' ||
    lowerUserEmail === 'ho1029ssam@gmail.com';
  const isAssistantAccount = currentUser.role === 'assistant' || Boolean(currentUser.isAssistant);
  const isStaffAccount = isTeacherAccount || isAdminAccount || isAssistantAccount;

  return (
    <div className="space-y-6 animate-fadeIn pb-12" dir="rtl">
      {/* Account Hero Card */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-l from-slate-900 via-[#151515] to-slate-900 text-white shadow-xl border border-[#B5121B]/50 relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#E31B23] text-white font-black text-2xl sm:text-3xl flex items-center justify-center ring-4 ring-white/10 shadow-lg shrink-0">
              {isAdminAccount ? (
                <ShieldCheck className="w-10 h-10 text-amber-400" />
              ) : isTeacherAccount ? (
                <GraduationCap className="w-10 h-10 text-amber-300" />
              ) : currentUser.role === 'parent' ? (
                <Users className="w-10 h-10 text-amber-300" />
              ) : (
                (
                  (currentUser.name && currentUser.name !== 'مستخدم منصة المتفلسفة '
                    ? currentUser.name
                    : [currentUser.firstName, currentUser.secondName, currentUser.thirdName, currentUser.lastName]
                        .filter(Boolean)
                        .join(' ')) || 'ط'
                ).charAt(0)
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-white">
                  {(currentUser.name && currentUser.name !== 'مستخدم منصة المتفلسفة '
                    ? currentUser.name
                    : [currentUser.firstName, currentUser.secondName, currentUser.thirdName, currentUser.lastName]
                        .filter(Boolean)
                        .join(' ')) || 'مستخدم المنصة'}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold text-xs flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>حساب مفعل رسمياً</span>
                </span>
                {isAdminAccount && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs">
                    المشرف العام
                  </span>
                )}
                {isTeacherAccount && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs">
                    معلمة المنصة
                  </span>
                )}
                {isAssistantAccount && !isTeacherAccount && !isAdminAccount && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#E31B23]/10 text-[#151515] dark:text-[#FFFFFF] font-black text-xs">
                    مساعد المعلمة
                  </span>
                )}
              </div>

              <p className="text-xs text-[#FFFFFF] font-medium">
                {isTeacherAccount
                  ? `${currentUser.subject || 'الفلسفة والمنطق'} • حساب المعلمة المالكة بالمنصة`
                  : isAdminAccount
                  ? 'الإدارة العامة والدعم الفني لمنصة المتفلسفة'
                  : isAssistantAccount
                  ? `مساحة عمل المساعد • ${currentUser.assistantSpecialty || 'إدارة ومراجعة'}`
                  : `${currentUser.schoolYear || 'طالب بالمنصة'} • دفعة 2027 تحت إشراف إدارة المنصة`}
              </p>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300 pt-1">
                {(currentUser.phone || currentUser.email) && (
                  <>
                    <span className="flex items-center gap-1 font-mono" dir="ltr">
                      <Phone className="w-3.5 h-3.5 text-[#E31B23]" />
                      {currentUser.phone || currentUser.email}
                    </span>
                    <span>•</span>
                  </>
                )}
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#E31B23]" />
                  تاريخ الانضمام: {currentUser.registeredAt ? String(currentUser.registeredAt).split('T')[0] : '2026'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isTeacherAccount ? (
              <button
                onClick={() => onNavigate && onNavigate('teacher_dashboard')}
                className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors shadow-xs cursor-pointer"
              >
                لوحة تحكم المعلمة 👩‍🏫
              </button>
            ) : isAdminAccount ? (
              <button
                onClick={() => onNavigate && onNavigate('admin')}
                className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors shadow-xs cursor-pointer"
              >
                لوحة الكنترول الرئيسية 🛡️
              </button>
            ) : isAssistantAccount ? (
              <button
                onClick={() => onNavigate && onNavigate('assistant_workspace')}
                className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors shadow-xs cursor-pointer"
              >
                مساحة عمل المساعد 💼
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate && onNavigate('my_courses')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors shadow-xs cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>كورساتي الحالية</span>
                </button>
                <button
                  type="button"
                  onClick={scrollToHistorySection}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold transition-colors cursor-pointer"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>سجل النتائج</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate && onNavigate('notifications')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>الإشعارات</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenSupportChat}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Headset className="w-3.5 h-3.5" />
                  <span>الدعم الفني</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-[#0D0D0F]/80 text-[#E4E4E7] border border-slate-700 text-xs font-bold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>

      {isStaffAccount ? (
        <div className="space-y-6">
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h3 className="font-black text-base text-slate-900 dark:text-white flex items-center gap-2">
              <UserIcon className="w-5 h-5 text-[#E31B23]" />
              <span>{isTeacherAccount ? 'بيانات حساب المعلمة بالمنصة' : isAdminAccount ? 'بيانات حساب الإدارة بالمنصة' : 'بيانات حساب المساعد بالمنصة'}</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">الاسم الكامل:</span>
                <span className="font-black text-slate-900 dark:text-white text-sm">{currentUser.name}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">البريد الإلكتروني الرسمي:</span>
                <span className="font-black font-mono text-slate-900 dark:text-white" dir="ltr">{currentUser.email || '—'}</span>
              </div>

              {isTeacherAccount && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">المادة الدراسية:</span>
                  <span className="font-black text-[#E31B23] dark:text-[#E31B23]">{currentUser.subject || 'الفلسفة والمنطق'}</span>
                </div>
              )}

              {currentUser.phone && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">رقم الهاتف:</span>
                  <span className="font-black font-mono text-slate-900 dark:text-white" dir="ltr">{currentUser.phone}</span>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">حالة الحساب في المنصة:</span>
                <span className="font-black text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>نشط ومعتمد رسمياً</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
      <div className="space-y-6">
          {/* Single-Session Protection Status Card */}
          {currentUser.role === 'student' && (
            <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-[#E31B23]/20 dark:border-[#E31B23]/60 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/40 text-[#E31B23] dark:text-[#E31B23] flex items-center justify-center shrink-0 shadow-xs">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-black text-slate-900 dark:text-white">
                      أمان الحساب والجلسة النشطة
                    </h4>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" />
                      جلسة واحدة نشطة
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    يمكنك تسجيل الدخول من أي هاتف بحرية، وعند تسجيل الدخول من جهاز جديد تُنهى الجلسة السابقة تلقائياً.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs">
                <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 rounded-2xl border border-slate-200/70 dark:border-slate-700/60">
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-bold">
                    الجلسة الحالية:
                  </span>
                  <span className="font-bold text-xs text-emerald-600 dark:text-emerald-400">
                    {currentUser.currentDeviceName || 'نشطة الآن'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Quick Academic Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('my_courses')}
              className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#E31B23] shadow-xs space-y-1 text-right transition-colors cursor-pointer"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">الكورسات المشترك بها</div>
              <div className="text-xl sm:text-2xl font-black text-[#E31B23] dark:text-[#E31B23] tabular-nums">
                {enrolledCourses.length} كورس
              </div>
            </button>

            <button
              type="button"
              onClick={scrollToHistorySection}
              className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 shadow-xs space-y-1 text-right transition-colors cursor-pointer"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">المحاولات المنجزة</div>
              <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                {totalExamsTaken} محاولة
              </div>
            </button>

            <button
              type="button"
              onClick={scrollToHistorySection}
              className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 shadow-xs space-y-1 text-right transition-colors cursor-pointer"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">متوسط الدرجات</div>
              <div className="text-xl sm:text-2xl font-black text-amber-500 tabular-nums">
                {totalPercentage}%
              </div>
            </button>

            <button
              type="button"
              onClick={scrollToHistorySection}
              className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#E31B23] shadow-xs space-y-1 text-right transition-colors cursor-pointer"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">محاولات تم اجتيازها</div>
              <div className="text-xl sm:text-2xl font-black text-[#151515] dark:text-[#FFFFFF] tabular-nums">
                {passedCount} ناجح
              </div>
            </button>
          </div>

          {/* Detailed Exams & Homeworks Results History */}
          <ExamSubmissionsHistorySection
            currentUser={currentUser}
            allCourses={allCourses}
            submissions={studentSubmissions}
            isLoadingExternal={isLoadingSubmissions}
            onRefreshExternal={refreshSubmissions}
            onBrowseCourses={() => onNavigate && onNavigate('courses')}
            onViewReview={onViewReview}
          />



          {/* ===================================================================== */}
          {/* RECHARTS STATISTICAL DASHBOARD (لوحة الإحصائيات والرسوم البيانية) */}
          {/* ===================================================================== */}
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#E31B23]" />
                <h3 className="font-black text-base text-slate-900 dark:text-white">
                  لوحة التحليل البياني والإحصاءات التعليمية للطالب 📈
                </h3>
              </div>
              <span className="text-[11px] font-bold px-3 py-1 rounded-lg bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] dark:text-[#FFFFFF] border border-[#E31B23]/20 dark:border-[#E31B23]/50">
                تحديث تلقائي من سجل النتائج
              </span>
            </div>

            {/* Grid for Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* ========================================================= */}
              {/* EXAM SCORES PROGRESSION CHART */}
              {/* ========================================================= */}
              <div className="lg:col-span-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-7 shadow-xs space-y-6">
                {/* Header & Controls */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] dark:text-[#E31B23] flex items-center justify-center">
                        <TrendingUp className="w-4 h-4" />
                      </div>
                      <h4 className="font-black text-base text-slate-900 dark:text-white">
                        مخطط تطور درجات الطالب في الاختبارات المختلفة
                      </h4>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      تحليل بياني تفاعلي لتتبع مسار درجاتك والتحسن الأكاديمي عبر جميع محاولاتك
                    </p>
                  </div>

                  {/* Chart Controls Bar */}
                  <div className="flex flex-wrap items-center gap-2">
                    {/* View Type Toggle (Area / Composed / Bar) */}
                    <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-bold">
                      <button
                        onClick={() => setProgressionChartType('area')}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                          progressionChartType === 'area'
                            ? 'bg-white dark:bg-slate-700 text-[#E31B23] dark:text-white shadow-xs font-black'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        منحنى التطور (Area)
                      </button>
                      <button
                        onClick={() => setProgressionChartType('composed')}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                          progressionChartType === 'composed'
                            ? 'bg-white dark:bg-slate-700 text-[#E31B23] dark:text-white shadow-xs font-black'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        مخطط مدمج (Composed)
                      </button>
                      <button
                        onClick={() => setProgressionChartType('bar')}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                          progressionChartType === 'bar'
                            ? 'bg-white dark:bg-slate-700 text-[#E31B23] dark:text-white shadow-xs font-black'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        أعمدة مقارنة (Bar)
                      </button>
                    </div>

                    {/* Metric Mode Toggle (% vs Score) */}
                    <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-bold">
                      <button
                        onClick={() => setProgressionMetricMode('percentage')}
                        className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                          progressionMetricMode === 'percentage'
                            ? 'bg-[#E31B23] text-white shadow-xs font-black'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        النسبة %
                      </button>
                      <button
                        onClick={() => setProgressionMetricMode('score')}
                        className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                          progressionMetricMode === 'score'
                            ? 'bg-[#E31B23] text-white shadow-xs font-black'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        الدرجة الفعلية
                      </button>
                    </div>
                  </div>
                </div>

                {/* Subject Filter Pills (if multiple subjects exist) */}
                {availableProgressionSubjects.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
                      <Filter className="w-3.5 h-3.5" />
                      <span>تصفية بالمادة:</span>
                    </span>
                    <button
                      onClick={() => setSelectedProgressionSubject('all')}
                      className={`px-3 py-1 rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer ${
                        selectedProgressionSubject === 'all'
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 hover:bg-slate-200'
                      }`}
                    >
                      جميع المواد ({activeProgressionItems.length})
                    </button>
                    {availableProgressionSubjects.map((subj) => (
                      <button
                        key={subj}
                        onClick={() => setSelectedProgressionSubject(subj)}
                        className={`px-3 py-1 rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer ${
                          selectedProgressionSubject === subj
                            ? 'bg-[#E31B23] text-white'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 hover:bg-slate-200'
                        }`}
                      >
                        {subj}
                      </button>
                    ))}
                  </div>
                )}

                {/* KPI Metrics Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">أعلى درجة محققة 🏆</div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
                        {progressionStats.peak}%
                      </span>
                      {activeProgressionItems.length > 0 && (
                        <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded-md">
                          {progressionStats.peak >= 85 ? 'ممتاز' : progressionStats.peak >= 60 ? 'ناجح' : 'قيد التحسن'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">المعدل العام للدرجات 📊</div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-[#E31B23] dark:text-[#E31B23] font-mono">
                        {progressionStats.avg}%
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        من {activeProgressionItems.length} اختبار
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">معدل التطور والتحسن 📈</div>
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={`text-2xl font-black font-mono ${
                          progressionStats.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#E31B23] dark:text-[#E31B23]'
                        }`}
                      >
                        {progressionStats.delta >= 0 ? `+${progressionStats.delta}%` : `${progressionStats.delta}%`}
                      </span>
                      {progressionStats.delta >= 0 ? (
                        <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <TrendingDown className="w-4 h-4 text-[#E31B23] shrink-0" />
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">نسبة اجتياز الاختبارات ✅</div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-[#151515] dark:text-[#FFFFFF] font-mono">
                        {progressionStats.passRate}%
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        ({progressionStats.passedCount} ناجح)
                      </span>
                    </div>
                  </div>
                </div>

                {/* THE RECHARTS CANVAS */}
                {rechartsProgressionData.length === 0 ? (
                  <div className="h-60 w-full rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center text-center p-6 space-y-2">
                    <BarChart3 className="w-10 h-10 text-slate-400 dark:text-slate-500" />
                    <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                      لا توجد امتحانات مسجلة في حسابك حتى الآن
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                      ستظهر درجاتك الحقيقية ومنحنى تطور مستواك هنا فور أداء وتسليم أول امتحان في الكورسات المشترك بها.
                    </p>
                  </div>
                ) : (
                <div className="h-72 sm:h-80 w-full pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    {progressionChartType === 'area' ? (
                      <AreaChart
                        data={rechartsProgressionData}
                        margin={{ top: 15, right: 15, left: -15, bottom: 5 }}
                      >
                        <defs>
                          <linearGradient id="examProgressionGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#E31B23" stopOpacity={0.85} />
                            <stop offset="95%" stopColor="#E31B23" stopOpacity={0.05} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                        />
                        <YAxis
                          domain={progressionMetricMode === 'percentage' ? [0, 100] : ['dataMin - 5', 'dataMax + 5']}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                          unit={progressionMetricMode === 'percentage' ? '%' : ''}
                        />
                        <Tooltip content={<CustomProgressionTooltip />} />
                        {progressionMetricMode === 'percentage' && (
                          <>
                            <ReferenceLine
                              y={60}
                              stroke="#D97706"
                              strokeDasharray="4 4"
                              strokeWidth={1.5}
                              label={{ value: 'حد النجاح (60%)', fill: '#d97706', fontSize: 10, position: 'insideTopRight' }}
                            />
                            <ReferenceLine
                              y={85}
                              stroke="#16A34A"
                              strokeDasharray="4 4"
                              strokeWidth={1.5}
                              label={{ value: 'مرتبة الامتياز (85%)', fill: '#16A34A', fontSize: 10, position: 'insideTopRight' }}
                            />
                          </>
                        )}
                        <Area
                          type="monotone"
                          dataKey={progressionMetricMode === 'percentage' ? 'النسبة_المئوية' : 'الدرجة_المحققة'}
                          name={progressionMetricMode === 'percentage' ? 'النسبة المئوية' : 'الدرجة المحققة'}
                          stroke="#E31B23"
                          strokeWidth={3}
                          fillOpacity={1}
                          fill="url(#examProgressionGradient)"
                          dot={{ r: 4, strokeWidth: 2, fill: '#fff', stroke: '#E31B23' }}
                          activeDot={{ r: 7, strokeWidth: 2, fill: '#E31B23', stroke: '#fff' }}
                        />
                      </AreaChart>
                    ) : progressionChartType === 'composed' ? (
                      <ComposedChart
                        data={rechartsProgressionData}
                        margin={{ top: 15, right: 15, left: -15, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                        />
                        <YAxis
                          domain={[0, 100]}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                          unit="%"
                        />
                        <Tooltip content={<CustomProgressionTooltip />} />
                        <Legend
                          verticalAlign="top"
                          height={36}
                          wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }}
                        />
                        <ReferenceLine
                          y={60}
                          stroke="#D97706"
                          strokeDasharray="4 4"
                          strokeWidth={1.5}
                          label={{ value: 'حد النجاح (60%)', fill: '#d97706', fontSize: 10, position: 'insideTopRight' }}
                        />
                        <ReferenceLine
                          y={85}
                          stroke="#16A34A"
                          strokeDasharray="4 4"
                          strokeWidth={1.5}
                          label={{ value: 'الامتياز (85%)', fill: '#16A34A', fontSize: 10, position: 'insideTopRight' }}
                        />
                        <Bar
                          dataKey="النسبة_المئوية"
                          name="النسبة المئوية (%)"
                          fill="#E31B23"
                          radius={[6, 6, 0, 0]}
                          barSize={28}
                        />
                        <Line
                          type="monotone"
                          dataKey="النسبة_المئوية"
                          name="منحنى التطور"
                          stroke="#16A34A"
                          strokeWidth={3}
                          dot={{ r: 5, fill: '#fff', stroke: '#16A34A', strokeWidth: 2 }}
                          activeDot={{ r: 8 }}
                        />
                      </ComposedChart>
                    ) : (
                      <BarChart
                        data={rechartsProgressionData}
                        margin={{ top: 15, right: 15, left: -15, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                        />
                        <YAxis
                          domain={progressionMetricMode === 'percentage' ? [0, 100] : ['dataMin - 5', 'dataMax + 5']}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                          unit={progressionMetricMode === 'percentage' ? '%' : ''}
                        />
                        <Tooltip content={<CustomProgressionTooltip />} />
                        {progressionMetricMode === 'percentage' && (
                          <ReferenceLine
                            y={60}
                            stroke="#D97706"
                            strokeDasharray="4 4"
                            strokeWidth={1.5}
                            label={{ value: 'حد النجاح 60%', fill: '#d97706', fontSize: 10, position: 'insideTopRight' }}
                          />
                        )}
                        <Bar
                          dataKey={progressionMetricMode === 'percentage' ? 'النسبة_المئوية' : 'الدرجة_المحققة'}
                          name={progressionMetricMode === 'percentage' ? 'النسبة المئوية' : 'الدرجة المحققة'}
                          radius={[6, 6, 0, 0]}
                          barSize={32}
                        >
                          {rechartsProgressionData.map((entry, index) => {
                            const pct = entry.النسبة_المئوية;
                            const color = pct >= 85 ? '#16A34A' : pct >= 75 ? '#E31B23' : pct >= 60 ? '#D97706' : '#E31B23';
                            return <Cell key={`bar-cell-${index}`} fill={color} />;
                          })}
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
                )}

                {/* Exam Breakdown List / Cards */}
                <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="font-bold text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-[#E31B23]" />
                      <span>تفاصيل الاختبارات ومسار التطور الزمني</span>
                    </h5>
                    <span className="text-[10px] text-slate-400 font-medium">
                      مرتبة حسب التسلسل الزمني للاختبارات
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {activeProgressionItems.map((test, testIdx) => {
                      const pctColor =
                        test.percentage >= 85
                          ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200'
                          : test.percentage >= 75
                          ? 'text-[#E31B23] bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border-[#E31B23]/20'
                          : test.percentage >= 60
                          ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 border-amber-200'
                          : 'text-[#E31B23] bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border-[#E31B23]/20';

                      return (
                        <div
                          key={`${test.id}-${testIdx}`}
                          className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 flex flex-col justify-between gap-2.5 hover:shadow-xs transition-shadow"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                  #{test.index}
                                </span>
                                <span className="font-bold text-xs text-slate-900 dark:text-white truncate block">
                                  {test.examTitle}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                                {test.courseTitle} ({test.subject})
                              </span>
                            </div>

                            <span className={`px-2 py-0.5 rounded-lg text-xs font-black border shrink-0 ${pctColor}`}>
                              {test.percentage}%
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {/* Progress bar */}
                            <div className="w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  test.percentage >= 85
                                    ? 'bg-emerald-500'
                                    : test.percentage >= 75
                                    ? 'bg-[#E31B23]'
                                    : test.percentage >= 60
                                    ? 'bg-amber-500'
                                    : 'bg-[#E31B23]'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, test.percentage))}%` }}
                              />
                            </div>

                            <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                              <span>
                                الدرجة: <strong className="text-slate-800 dark:text-slate-200">{test.score}</strong> / {test.maxScore}
                              </span>

                              {test.delta !== undefined ? (
                                <span
                                  className={`font-black flex items-center gap-0.5 ${
                                    test.delta >= 0 ? 'text-emerald-600' : 'text-[#E31B23]'
                                  }`}
                                >
                                  {test.delta >= 0 ? `+${test.delta}%` : `${test.delta}%`}
                                  {test.delta >= 0 ? (
                                    <TrendingUp className="w-3 h-3" />
                                  ) : (
                                    <TrendingDown className="w-3 h-3" />
                                  )}
                                </span>
                              ) : (
                                <span className="text-slate-400">الاختبار الأول</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Chart 2: Performance Levels Distribution (PieChart) */}
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4 flex flex-col justify-between">
                <div>
                  <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                    <PieChartIcon className="w-4 h-4 text-[#E31B23]" />
                    <span>توزيع مستويات الأداء في الامتحانات</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    نسبة الامتحانات المقسمة بحسب التقدير
                  </p>
                </div>

                <div className="h-52 w-full">
                  {performancePieData.length === 0 ? (
                    <div className="h-full w-full rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center text-center p-4">
                      <PieChartIcon className="w-8 h-8 text-slate-400 mb-1.5" />
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        لا توجد تقييمات مسجلة بعد
                      </span>
                      <span className="text-[10px] text-slate-400 mt-0.5">
                        يتم حساب التوزيع تلقائياً بعد أداء الامتحانات
                      </span>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={performancePieData}
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={75}
                          paddingAngle={4}
                          dataKey="value"
                        >
                          {performancePieData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            borderRadius: '12px',
                            color: '#fff',
                            fontSize: '12px',
                            direction: 'rtl',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {/* Legend Chips */}
                <div className="grid grid-cols-2 gap-2 text-[10px] font-bold">
                  <div className="flex items-center gap-1.5 text-emerald-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <span>ممتاز (85%+)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[#E31B23]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E31B23]" />
                    <span>جيد جداً (75%+)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-amber-500">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    <span>ناجح (60%+)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[#E31B23]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E31B23]" />
                    <span>يحتاج تدريب</span>
                  </div>
                </div>
              </div>

              {/* Chart 3: Course Progress Breakdown (BarChart) */}
              <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[#151515]" />
                      <span>مقارنة التقدم والامتحانات المجتازة في الكورسات المشترك بها</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      مقارنة بين إجمالي الامتحانات المقررة والامتحانات التي تم اجتيازها بنجاح في كل مادة
                    </p>
                  </div>
                </div>

                {courseCompletionData.length > 0 ? (
                  <div className="h-64 sm:h-72 w-full pt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={courseCompletionData}
                        margin={{ top: 10, right: 10, left: -20, bottom: 25 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          interval={0}
                          angle={-10}
                          textAnchor="end"
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          allowDecimals={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            borderRadius: '12px',
                            color: '#fff',
                            fontSize: '12px',
                            direction: 'rtl',
                          }}
                        />
                        <Legend
                          wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }}
                          verticalAlign="bottom"
                        />
                        <Bar
                          dataKey="إجمالي_الامتحانات"
                          fill="#cbd5e1"
                          radius={[6, 6, 0, 0]}
                        />
                        <Bar
                          dataKey="المجتاز_بنجاح"
                          fill="#16A34A"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="p-8 text-center text-slate-400 text-xs italic">
                    لا توجد كورسات مضافة بعد لحسابك لعرض رسم المقارنة البياني.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Student Profile Data Table */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h3 className="font-black text-base text-slate-900 dark:text-white flex items-center gap-2">
              <UserIcon className="w-5 h-5 text-[#E31B23]" />
              <span>بيانات الطالب واستمارة التسجيل الرسمية 2027</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">الاسم الكامل:</span>
                <span className="font-black text-slate-900 dark:text-white text-sm">{currentUser.name}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">رقم هاتف الطالب:</span>
                <span className="font-black font-mono text-slate-900 dark:text-white" dir="ltr">{currentUser.phone}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">رقم ولي الأمر (الأب / الأم):</span>
                <span className="font-black font-mono text-amber-600 dark:text-amber-400" dir="ltr">{currentUser.parentPhone || currentUser.fatherPhone || 'غير محدد'}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">الصف الدراسي:</span>
                <span className="font-black text-[#E31B23] dark:text-[#E31B23]">{currentUser.schoolYear || 'غير محدد'}</span>
              </div>

              {(currentUser.division || currentUser.educationSystem) && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">الشعبة / نظام المرحلة الثانوية:</span>
                  <span className="font-black text-amber-600 dark:text-amber-400">
                    {currentUser.division || currentUser.educationSystem}
                  </span>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">المحافظة:</span>
                <span className="font-black text-slate-900 dark:text-white">{currentUser.governorate || 'القاهرة'}</span>
              </div>

              {currentUser.role !== 'admin' && currentUser.role !== 'teacher' && (currentUser.schoolName || currentUser.educationSystem) && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">المدرسة ونظام التعليم:</span>
                  <span className="font-black text-slate-900 dark:text-white">
                    {[currentUser.schoolName, currentUser.educationSystem ? `(${currentUser.educationSystem})` : ''].filter(Boolean).join(' ')}
                  </span>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-medium">حالة الحساب في المنصة:</span>
                <span className="font-black text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>نشط ومعتمد رسمياً</span>
                </span>
              </div>

            </div>
          </div>
        </div>
      )}
    </div>
  );
};
