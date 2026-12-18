import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowRight,
  ClipboardList,
  CheckCircle2,
  XCircle,
  Clock,
  Calendar,
  Award,
  AlertCircle,
  Loader2,
  Check,
  HelpCircle,
  FileText,
  Volume2,
  Image as ImageIcon,
  BookOpen,
  Lock,
  RefreshCw,
} from 'lucide-react';
import {
  Course,
  CourseExam,
  ExamQuestion,
  StudentExamSubmission,
  User,
} from '../types';
import {
  fetchAndMergeSubmissions,
  getSavedSubmissions,
  sortSubmissionsNewestFirst,
} from '../data/initialData';
import { getClientAuthHeaders } from '../utils/authToken';
import {
  formatDetailedExamDuration,
  formatDetailedSubmissionDate,
} from '../utils/studentStats';

const ARABIC_OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

interface ReviewSolutionEntry {
  correctOptionIndex?: number;
  modelAnswer?: string;
  modelAnswerImage?: string;
  rubricCriteria?: string[];
  explanation?: string;
}

interface ExamAttemptReviewPageProps {
  submissionId: string;
  currentUser: User | null;
  allCourses: Course[];
  onBack: () => void;
  onRequireAuth?: () => void;
}

function isSafeImageUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeAudioUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^data:audio\/(webm|ogg|mp3|mpeg|wav|mp4|m4a);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const ExamAttemptReviewPage: React.FC<ExamAttemptReviewPageProps> = ({
  submissionId,
  currentUser,
  allCourses,
  onBack,
  onRequireAuth,
}) => {
  const [submission, setSubmission] = useState<StudentExamSubmission | null>(() => {
    const local = getSavedSubmissions();
    return (
      local.find(
        (s) =>
          String(s.submissionId || (s as any).id) === String(submissionId) ||
          String(s.submissionId) === String(submissionId)
      ) || null
    );
  });

  const [isLoading, setIsLoading] = useState(!submission);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [reviewSolutions, setReviewSolutions] = useState<Record<string, ReviewSolutionEntry>>({});
  const [reviewQuestions, setReviewQuestions] = useState<ExamQuestion[]>([]);
  const [isSolutionsLoading, setIsSolutionsLoading] = useState(false);
  const [solutionsError, setSolutionsError] = useState<string | null>(null);

  // 1. Resolve Submission (from memory or server)
  const loadSubmission = useCallback(async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      // First check local storage
      const local = getSavedSubmissions();
      let matched = local.find(
        (s) =>
          String(s.submissionId || (s as any).id) === String(submissionId) ||
          String(s.submissionId) === String(submissionId)
      );

      if (!matched) {
        // Try to fetch fresh submissions from server
        const studentIds = currentUser?.id ? [currentUser.id] : [];
        const merged = await fetchAndMergeSubmissions(studentIds);
        matched = merged.find(
          (s) =>
            String(s.submissionId || (s as any).id) === String(submissionId) ||
            String(s.submissionId) === String(submissionId)
        );
      }

      if (matched) {
        setSubmission(matched);
      } else {
        setFetchError('لم يتم العثور على ورقة إجابة هذه المحاولة، قد تكون حُذفت أو غير مسجلة.');
      }
    } catch {
      setFetchError('تعذر تحميل بيانات المحاولة من الخادم.');
    } finally {
      setIsLoading(false);
    }
  }, [submissionId, currentUser?.id]);

  useEffect(() => {
    if (!submission) {
      loadSubmission();
    }
  }, [submission, loadSubmission]);

  // Listen to background sync updates
  useEffect(() => {
    const handleSubUpdated = (e: Event) => {
      const detail = (e as CustomEvent<StudentExamSubmission[]>).detail;
      if (Array.isArray(detail)) {
        const match = detail.find(
          (s) =>
            String(s.submissionId || (s as any).id) === String(submissionId) ||
            String(s.submissionId) === String(submissionId)
        );
        if (match) {
          setSubmission(match);
        }
      }
    };
    window.addEventListener('al_motafalsifa_submissions_updated', handleSubUpdated);
    return () => window.removeEventListener('al_motafalsifa_submissions_updated', handleSubUpdated);
  }, [submissionId]);

  // 2. Resolve Course & Exam definition from allCourses
  const resolvedMeta = useMemo(() => {
    if (!submission) return null;
    const targetExamId = String(submission.examId);
    let matchedCourse: Course | null = null;
    let matchedExam: CourseExam | null = null;
    let matchedLessonTitle = submission.lessonTitle || '';

    for (const course of allCourses) {
      for (const ex of course.exams || []) {
        if (String(ex.id) === targetExamId) {
          matchedCourse = course;
          matchedExam = ex;
          break;
        }
      }
      if (matchedExam) break;

      for (const lesson of course.lessons || []) {
        for (const ex of lesson.exams || []) {
          if (String(ex.id) === targetExamId) {
            matchedCourse = course;
            matchedExam = ex;
            matchedLessonTitle = lesson.title || matchedLessonTitle;
            break;
          }
        }
        if (matchedExam) break;

        for (const vid of lesson.videos || []) {
          if (vid?.quiz && String(vid.quiz.id) === targetExamId) {
            matchedCourse = course;
            matchedExam = vid.quiz;
            matchedLessonTitle = vid.title || lesson.title || matchedLessonTitle;
            break;
          }
        }
        if (matchedExam) break;
      }
      if (matchedExam) break;
    }

    return {
      course: matchedCourse,
      exam: matchedExam,
      courseTitle: matchedCourse?.title || submission.courseTitle || 'مقرر دراسي',
      examTitle: matchedExam?.title || submission.examTitle || 'امتحان إلكتروني',
      lessonTitle: matchedLessonTitle,
      passingPercentage: Number(matchedExam?.passingPercentage) || 60,
      questions: Array.isArray(matchedExam?.questions) ? matchedExam.questions : [],
    };
  }, [submission, allCourses]);

  // 3. Fetch authoritative solutions & questions from API
  useEffect(() => {
    if (!submission) return;
    let active = true;

    // Pre-populate with local course questions if present
    if (resolvedMeta?.questions && resolvedMeta.questions.length > 0) {
      setReviewQuestions(resolvedMeta.questions);
    }

    const fetchSolutions = async () => {
      setIsSolutionsLoading(true);
      setSolutionsError(null);
      try {
        const headers = await getClientAuthHeaders();
        if (!headers.Authorization) {
          setIsSolutionsLoading(false);
          return;
        }
        const courseQuery = submission.courseId
          ? `?courseId=${encodeURIComponent(submission.courseId)}`
          : '';
        const res = await fetch(
          `/api/exams/${encodeURIComponent(submission.examId)}/review-solutions${courseQuery}`,
          { headers, signal: AbortSignal.timeout(10000) }
        );
        const data = await res.json().catch(() => null);
        if (!active) return;

        if (res.ok && data?.success) {
          if (data.questionSolutions && typeof data.questionSolutions === 'object') {
            setReviewSolutions(data.questionSolutions);
          }
          if (Array.isArray(data.questions) && data.questions.length > 0) {
            setReviewQuestions(data.questions);
          }
        } else if (data?.error) {
          setSolutionsError(data.error);
        }
      } catch {
        if (active) {
          setSolutionsError('تعذر جلب نموذج الإجابة الرسمي حالياً؛ تم عرض إجاباتك المسجلة.');
        }
      } finally {
        if (active) setIsSolutionsLoading(false);
      }
    };

    fetchSolutions();
    return () => {
      active = false;
    };
  }, [submission?.examId, submission?.courseId, resolvedMeta]);

  // 4. Security Check: Is the student authorized to view this submission?
  const isAuthorized = useMemo(() => {
    if (!currentUser) return false;
    // Staff/Teacher/Admin can review any submission
    if (
      currentUser.role === 'admin' ||
      currentUser.role === 'teacher' ||
      currentUser.role === 'assistant' ||
      currentUser.email?.toLowerCase() === 'hos098sam@gmail.com' ||
      currentUser.email?.toLowerCase() === 'almtflsft@gmail.com'
    ) {
      return true;
    }
    if (!submission) return true; // not determined yet
    const studentIds = new Set(
      [currentUser.id, (currentUser as any).auth_uid, (currentUser as any).authUid]
        .filter(Boolean)
        .map((v) => String(v))
    );
    const subStudentId = String(submission.studentId || '');
    if (subStudentId && studentIds.has(subStudentId)) return true;

    const myPhone = String(currentUser.phone || '').replace(/\s+/g, '');
    const subPhone = String(submission.studentPhone || '').replace(/\s+/g, '');
    if (myPhone && subPhone && myPhone === subPhone) return true;

    return false;
  }, [currentUser, submission]);

  // 5. Build ordered question list combining exam definition and submission answer keys
  const orderedQuestions = useMemo(() => {
    if (!submission) return [];

    if (reviewQuestions.length > 0) {
      return reviewQuestions.map((q, idx) => ({
        id: String(q.id || `q_${idx}`),
        index: idx,
        type:
          q.type === 'mcq' || (!q.type && Array.isArray(q.options) && q.options.length > 0)
            ? ('mcq' as const)
            : ('essay' as const),
        questionText: q.questionText || '',
        questionImage: q.questionImage || '',
        marks: Number(q.marks) > 0 ? Number(q.marks) : 0,
        options: Array.isArray(q.options) ? q.options : [],
        optionImages: Array.isArray(q.optionImages) ? q.optionImages : [],
        correctOptionIndex:
          reviewSolutions[String(q.id)]?.correctOptionIndex ?? q.correctOptionIndex,
        modelAnswer:
          reviewSolutions[String(q.id)]?.modelAnswer || q.modelAnswer || '',
        modelAnswerImage:
          reviewSolutions[String(q.id)]?.modelAnswerImage || q.modelAnswerImage || '',
        explanation: reviewSolutions[String(q.id)]?.explanation,
      }));
    }

    // Fallback if exam definition questions were not available
    const mcqKeys = Object.keys(submission.mcqAnswers || {});
    const essayKeys = Array.from(
      new Set([
        ...Object.keys(submission.essayAnswers || {}),
        ...Object.keys(submission.essayAnswerImages || {}),
        ...Object.keys(submission.essayAnswerAudio || {}),
        ...Object.keys(submission.essayGrades || {}),
        ...Object.keys(submission.essayReviews || {}),
      ])
    );

    const questions: Array<{
      id: string;
      index: number;
      type: 'mcq' | 'essay';
      questionText: string;
      questionImage: string;
      marks: number;
      options: string[];
      optionImages: string[];
      correctOptionIndex?: number;
      modelAnswer: string;
      modelAnswerImage: string;
      explanation?: string;
    }> = [];

    mcqKeys.forEach((key, idx) => {
      questions.push({
        id: key,
        index: idx,
        type: 'mcq',
        questionText: `سؤال الاختيار من متعدد رقم ${idx + 1}`,
        questionImage: '',
        marks: 0,
        options: [],
        optionImages: [],
        correctOptionIndex: reviewSolutions[key]?.correctOptionIndex,
        modelAnswer: reviewSolutions[key]?.modelAnswer || '',
        modelAnswerImage: reviewSolutions[key]?.modelAnswerImage || '',
        explanation: reviewSolutions[key]?.explanation,
      });
    });

    essayKeys.forEach((key, idx) => {
      questions.push({
        id: key,
        index: mcqKeys.length + idx,
        type: 'essay',
        questionText: `السؤال المقالي رقم ${idx + 1}`,
        questionImage: '',
        marks: 0,
        options: [],
        optionImages: [],
        modelAnswer: reviewSolutions[key]?.modelAnswer || '',
        modelAnswerImage: reviewSolutions[key]?.modelAnswerImage || '',
      });
    });

    return questions;
  }, [submission, reviewQuestions, reviewSolutions]);

  // Compute question statistics
  const stats = useMemo(() => {
    if (!submission) return null;
    const isUnderReview = submission.status === 'under_review';
    const totalScore = Number(submission.totalScore ?? submission.score ?? 0);
    const maxScore = Number(submission.maxScore ?? 100);
    const percentage =
      maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : Number(submission.percentage ?? 0);
    const passingPct = resolvedMeta?.passingPercentage || 60;
    const passed = submission.passed ?? percentage >= passingPct;

    const displayDate = formatDetailedSubmissionDate(
      submission.submittedAt || submission.submittedAtIso || (submission as any).createdAt
    );

    const durationText =
      submission.durationTakenSeconds || submission.durationTakenFormatted
        ? formatDetailedExamDuration(
            submission.durationTakenSeconds,
            submission.durationTakenFormatted
          )
        : 'غير مسجل';

    return {
      isUnderReview,
      totalScore,
      maxScore,
      percentage,
      passed,
      displayDate,
      durationText,
      attemptNumber: submission.attemptNumber || 1,
    };
  }, [submission, resolvedMeta]);

  // Auth gate if user is logged out
  if (!currentUser) {
    return (
      <div className="w-full max-w-2xl mx-auto py-16 px-4 text-center space-y-4" dir="rtl">
        <div className="w-16 h-16 rounded-3xl bg-neutral-100 dark:bg-neutral-800 text-neutral-500 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-neutral-900 dark:text-white">
          تسجيل الدخول مطلوب لعرض نتيجة الامتحان
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          يرجى تسجيل الدخول بحسابك لمشاهدة تفاصيل ورقة إجابتك ونموذج التصحيح.
        </p>
        <div className="flex gap-3 justify-center pt-2">
          {onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-6 py-2.5 rounded-xl bg-[#E31B23] text-white text-xs font-black cursor-pointer shadow-md"
            >
              تسجيل الدخول الآن
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 text-xs font-bold cursor-pointer"
          >
            العودة للرئيسية
          </button>
        </div>
      </div>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="w-full min-h-[60vh] flex flex-col items-center justify-center py-20 px-4 space-y-4" dir="rtl">
        <Loader2 className="w-10 h-10 animate-spin text-[#E31B23]" />
        <p className="text-sm font-black text-neutral-800 dark:text-neutral-200">
          جاري تحميل ورقة الإجابة وتفاصيل المحاولة...
        </p>
      </div>
    );
  }

  // Forbidden / Error state
  if (!isAuthorized) {
    return (
      <div className="w-full max-w-2xl mx-auto py-16 px-4 text-center space-y-4" dir="rtl">
        <div className="w-16 h-16 rounded-3xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] flex items-center justify-center mx-auto">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-neutral-900 dark:text-white">
          غير مصرح باستعراض هذه النتيجة
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          عفواً، ورقة الإجابة هذه تخص طالباً آخر ولا تملك صلاحية الاطلاع عليها.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-6 py-2.5 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-black cursor-pointer inline-flex items-center gap-2 mt-2"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى سجل نتائجي</span>
        </button>
      </div>
    );
  }

  if (fetchError || !submission) {
    return (
      <div className="w-full max-w-2xl mx-auto py-16 px-4 text-center space-y-4" dir="rtl">
        <div className="w-16 h-16 rounded-3xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center mx-auto">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-neutral-900 dark:text-white">
          تعذر العثور على ورقة الإجابة
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          {fetchError || 'لم يتم العثور على محاولة مطابقة في السجلات.'}
        </p>
        <div className="flex gap-3 justify-center pt-2">
          <button
            type="button"
            onClick={loadSubmission}
            className="px-5 py-2.5 rounded-xl bg-[#E31B23] text-white text-xs font-black cursor-pointer inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة المحاولة</span>
          </button>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 text-xs font-bold cursor-pointer"
          >
            العودة لسجل النتائج
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6" dir="rtl">
      {/* Top Sticky/Header Navigation Bar */}
      <div className="sticky top-16 z-30 bg-white/90 dark:bg-[#0D0D0F]/90 backdrop-blur-md p-3 sm:p-4 rounded-2xl border border-neutral-200/80 dark:border-neutral-800/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-neutral-900 hover:bg-[#E31B23] text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-[#E31B23] dark:hover:text-white text-xs font-black transition-all cursor-pointer shadow-xs shrink-0"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى سجل النتائج</span>
        </button>

        <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 truncate">
          <span className="font-bold text-neutral-700 dark:text-neutral-200 truncate">
            {resolvedMeta?.courseTitle}
          </span>
          {resolvedMeta?.lessonTitle && (
            <>
              <span>•</span>
              <span className="truncate">{resolvedMeta.lessonTitle}</span>
            </>
          )}
        </div>
      </div>

      {/* Main Exam Title Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-l from-neutral-900 via-neutral-950 to-neutral-900 dark:from-[#16161A] dark:via-[#0D0D0F] dark:to-[#16161A] text-white border border-neutral-800 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E31B23]/90 text-white text-xs font-black">
            <ClipboardList className="w-3.5 h-3.5" />
            <span>مراجعة إجابات المحاولة #{stats?.attemptNumber}</span>
          </div>

          <span
            className={`px-3 py-1 rounded-full text-xs font-black border ${
              stats?.isUnderReview
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
                : stats?.passed
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                : 'bg-[#E31B23]/20 text-[#E4E4E7] border-[#E31B23]/30'
            }`}
          >
            {stats?.isUnderReview
              ? 'قيد التصحيح من المعلمة ⏳'
              : stats?.passed
              ? 'تم الاجتياز بنجاح 🎉'
              : 'لم يتم الاجتياز'}
          </span>
        </div>

        <div>
          <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-white leading-tight">
            {resolvedMeta?.examTitle}
          </h1>
          <p className="text-xs sm:text-sm text-neutral-300 mt-1">
            {resolvedMeta?.courseTitle}
            {resolvedMeta?.lessonTitle ? ` • ${resolvedMeta.lessonTitle}` : ''}
          </p>
        </div>

        {/* Detailed Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-neutral-800 text-xs">
          <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <span className="text-[10px] text-neutral-400 font-bold block">الدرجة النهائية</span>
            {stats?.isUnderReview ? (
              <span className="font-black text-amber-400 text-sm block">قيد التصحيح ⏳</span>
            ) : (
              <span className="font-black text-white text-sm block tabular-nums">
                {stats?.totalScore} / {stats?.maxScore} ({stats?.percentage}%)
              </span>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <span className="text-[10px] text-neutral-400 font-bold block">تاريخ التسليم</span>
            <div className="flex items-center gap-1.5 text-neutral-200 font-bold text-[11px]">
              <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span className="truncate">{stats?.displayDate}</span>
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <span className="text-[10px] text-neutral-400 font-bold block">المدة المستغرقة</span>
            <div className="flex items-center gap-1.5 text-neutral-200 font-bold text-[11px]">
              <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span className="truncate">{stats?.durationText}</span>
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <span className="text-[10px] text-neutral-400 font-bold block">إجمالي الأسئلة</span>
            <div className="flex items-center gap-1.5 text-neutral-200 font-bold text-[11px]">
              <BookOpen className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span>{orderedQuestions.length} سؤال</span>
            </div>
          </div>
        </div>
      </div>

      {/* Solutions / Questions Loading Notification */}
      {isSolutionsLoading && (
        <div className="flex items-center gap-2 p-3.5 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/30 dark:border-[#E31B23]/35 text-xs font-bold text-[#E31B23] dark:text-[#FFFFFF]">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>جاري تحميل نموذج الإجابة المعتمد وتفاصيل الأسئلة...</span>
        </div>
      )}

      {solutionsError && (
        <div className="flex items-center gap-2 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs font-bold text-amber-800 dark:text-amber-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{solutionsError}</span>
        </div>
      )}

      {/* Questions Review Section */}
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-black text-neutral-900 dark:text-white flex items-center gap-2">
            <Award className="w-5 h-5 text-[#E31B23]" />
            <span>تفاصيل إجاباتك لكل سؤال ونموذج التصحيح</span>
          </h2>
          <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
            {orderedQuestions.length} سؤال
          </span>
        </div>

        {orderedQuestions.length === 0 ? (
          <div className="p-8 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-center text-xs text-neutral-500">
            لا توجد أسئلة مسجلة لعرضها في هذه المحاولة.
          </div>
        ) : (
          orderedQuestions.map((q) => {
            const isMcq = q.type === 'mcq';
            const studentMcqIdx =
              submission.mcqAnswers?.[q.id] !== undefined
                ? Number(submission.mcqAnswers[q.id])
                : null;
            const correctOptIdx =
              q.correctOptionIndex !== undefined ? Number(q.correctOptionIndex) : null;
            const hasAuthoritativeCorrect = correctOptIdx !== null;
            const isMcqAnswerCorrect =
              hasAuthoritativeCorrect &&
              studentMcqIdx !== null &&
              studentMcqIdx === correctOptIdx;

            const essayText = submission.essayAnswers?.[q.id] || '';
            const essayImage = submission.essayAnswerImages?.[q.id];
            const essayAudio = submission.essayAnswerAudio?.[q.id];
            const essayTranscript = submission.essayAnswerTranscripts?.[q.id];
            const essayReview = submission.essayReviews?.[q.id];
            const essayGrade = submission.essayGrades?.[q.id];

            const isEssayReviewed = Boolean(
              essayReview?.isReviewed ||
              (essayGrade && (essayGrade as any).isReviewed !== false) ||
              essayReview?.awardedMarks !== undefined ||
              essayGrade?.awardedMarks !== undefined ||
              (essayReview as any)?.teacherScore !== undefined ||
              (essayGrade as any)?.score !== undefined
            );

            const awardedEssayMarks =
              essayReview?.awardedMarks ??
              essayGrade?.awardedMarks ??
              (essayReview as any)?.teacherScore ??
              (essayGrade as any)?.score ??
              0;

            const maxEssayMarks =
              essayReview?.maxMarks || essayGrade?.maxMarks || q.marks || 10;

            const teacherFeedback =
              essayReview?.feedback ||
              essayGrade?.feedback ||
              (essayReview as any)?.teacherFeedback ||
              '';

            const effectiveModelAnswer =
              essayReview?.modelAnswerImage ||
              essayGrade?.modelAnswerImage ||
              q.modelAnswerImage ||
              '';

            return (
              <div
                key={q.id}
                className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-4 transition-all"
              >
                {/* Question Header */}
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="w-8 h-8 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 flex items-center justify-center font-black text-xs shrink-0">
                      {q.index + 1}
                    </span>
                    <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                      {isMcq ? 'اختيار من متعدد' : 'سؤال مقالي'}
                    </span>
                    {q.marks > 0 && (
                      <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                        ({q.marks} {q.marks === 1 ? 'درجة' : 'درجات'})
                      </span>
                    )}
                  </div>

                  {/* Right Score Pill */}
                  {isMcq ? (
                    hasAuthoritativeCorrect ? (
                      <span
                        className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black ${
                          isMcqAnswerCorrect
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-[#E31B23]/15 text-[#E31B23] dark:text-[#FFFFFF] border border-[#E31B23]/30'
                        }`}
                      >
                        {isMcqAnswerCorrect ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>إجابة صحيحة ({q.marks || 1}/{q.marks || 1})</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3.5 h-3.5" />
                            <span>إجابة خاطئة (0/{q.marks || 1})</span>
                          </>
                        )}
                      </span>
                    ) : null
                  ) : isEssayReviewed ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 tabular-nums">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        الدرجة الممنوحة: {awardedEssayMarks} من {maxEssayMarks}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      <Clock className="w-3.5 h-3.5" />
                      <span>قيد التصحيح من المعلمة ⏳</span>
                    </span>
                  )}
                </div>

                {/* Question Text & Question Image */}
                <div className="space-y-3 pt-1">
                  {q.questionText ? (
                    <p className="font-bold text-sm sm:text-base text-neutral-900 dark:text-neutral-100 leading-relaxed whitespace-pre-line">
                      {q.questionText}
                    </p>
                  ) : (
                    <p className="font-bold text-sm text-neutral-500 italic">
                      السؤال رقم {q.index + 1}
                    </p>
                  )}

                  {isSafeImageUrl(q.questionImage) && (
                    <div className="pt-1">
                      <img
                        src={q.questionImage}
                        alt={`صورة السؤال ${q.index + 1}`}
                        className="max-h-72 rounded-2xl border border-neutral-200 dark:border-neutral-700 object-contain bg-neutral-50 dark:bg-neutral-900"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  )}
                </div>

                {/* MCQ Choices & Evaluation */}
                {isMcq ? (
                  Array.isArray(q.options) && q.options.length > 0 ? (
                    <div className="space-y-2.5 pt-2">
                      {q.options.map((optText, optIdx) => {
                        const isChosen = studentMcqIdx === optIdx;
                        const isCorrect = correctOptIdx === optIdx;
                        const optImg = q.optionImages?.[optIdx];

                        let borderClass = 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#16161A]';
                        if (hasAuthoritativeCorrect) {
                          if (isCorrect) {
                            borderClass =
                              'border-emerald-500/80 bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-950 dark:text-emerald-100 ring-1 ring-emerald-500/30';
                          } else if (isChosen && !isCorrect) {
                            borderClass =
                              'border-[#E31B23]/30 bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#B5121B] dark:text-[#FFFFFF] ring-1 ring-[#E31B23]/30';
                          }
                        } else if (isChosen) {
                          borderClass =
                            'border-neutral-900 dark:border-white bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-white';
                        }

                        return (
                          <div
                            key={optIdx}
                            className={`p-3.5 rounded-2xl border ${borderClass} flex items-center justify-between gap-3 text-xs font-bold transition-all`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : isChosen
                                    ? 'bg-[#E31B23] text-white'
                                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                                }`}
                              >
                                {ARABIC_OPTION_LETTERS[optIdx] || optIdx + 1}
                              </span>
                              <div className="space-y-1.5 min-w-0">
                                {optText && <span className="block break-words leading-relaxed">{optText}</span>}
                                {isSafeImageUrl(optImg) && (
                                  <img
                                    src={optImg}
                                    alt={`اختيار ${optIdx + 1}`}
                                    className="max-h-32 rounded-xl border border-neutral-200 dark:border-neutral-700 object-contain bg-white"
                                    referrerPolicy="no-referrer"
                                  />
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 text-[11px] font-black">
                              {isChosen && (
                                <span
                                  className={`px-2.5 py-1 rounded-lg ${
                                    isCorrect
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-[#E31B23] text-white'
                                  }`}
                                >
                                  اختيارك
                                </span>
                              )}
                              {isCorrect && (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 bg-emerald-500/20 px-2.5 py-1 rounded-lg border border-emerald-500/30">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>الإجابة الصحيحة</span>
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      {studentMcqIdx !== null
                        ? `إجابتك المسجلة: الاختيار (${ARABIC_OPTION_LETTERS[studentMcqIdx] || studentMcqIdx + 1})`
                        : 'لم يتم اختيار إجابة لهذا السؤال.'}
                    </div>
                  )
                ) : (
                  /* Essay Question Section */
                  <div className="space-y-4 pt-2 text-xs">
                    {/* Student's Submission Answer Box */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-3">
                      <span className="text-[11px] font-extrabold text-neutral-500 dark:text-neutral-400 block">
                        إجابتك المسجلة:
                      </span>
                      {essayText ? (
                        <p className="text-neutral-900 dark:text-neutral-100 leading-relaxed whitespace-pre-line font-medium text-sm">
                          {essayText}
                        </p>
                      ) : !essayImage && !essayAudio ? (
                        <p className="text-neutral-400 italic">لم تُكتب إجابة نصية لهذا السؤال.</p>
                      ) : null}

                      {essayTranscript && (
                        <p className="text-[11px] text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-900 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800">
                          نص التسجيل الصوتي: {essayTranscript}
                        </p>
                      )}

                      {isSafeImageUrl(essayImage) && (
                        <div className="space-y-1.5 pt-2">
                          <span className="text-[11px] font-black text-[#E31B23] dark:text-[#E31B23] block">
                            📸 صورة ورقة إجابتك المرفقة:
                          </span>
                          <img
                            src={essayImage}
                            alt={`إجابة الطالب للسؤال ${q.index + 1}`}
                            className="max-h-80 rounded-2xl border border-neutral-200 dark:border-neutral-700 object-contain bg-white"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      )}

                      {isSafeAudioUrl(essayAudio) && (
                        <div className="space-y-1.5 pt-2">
                          <span className="text-[11px] font-black text-[#E31B23] dark:text-[#E31B23] block">
                            🎙️ التسجيل الصوتي لإجابتك:
                          </span>
                          <audio controls src={essayAudio} className="w-full max-w-md h-10" />
                        </div>
                      )}
                    </div>

                    {/* Teacher's Approved Grade and Feedback */}
                    {isEssayReviewed ? (
                      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-emerald-900 dark:text-emerald-300 text-sm tabular-nums flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              الدرجة الممنوحة من المعلمة: {awardedEssayMarks} من {maxEssayMarks} درجة
                            </span>
                          </span>
                        </div>
                        {teacherFeedback && (
                          <div className="pt-1.5 border-t border-emerald-200 dark:border-emerald-500/20">
                            <p className="text-emerald-950 dark:text-emerald-200 text-xs leading-relaxed font-bold">
                              ملاحظات وتوجيهات المعلمة: {teacherFeedback}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-900 dark:text-amber-300 font-bold text-xs flex items-center gap-2">
                        <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>هذا السؤال قيد التصحيح من المعلمة، ستظهر الدرجة والملاحظات هنا فور اعتمادها.</span>
                      </div>
                    )}

                    {/* Model Answer (if released) */}
                    {(q.modelAnswer || isSafeImageUrl(effectiveModelAnswer)) && (
                      <div className="p-4 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/50 space-y-2">
                        <span className="text-[11px] font-black text-[#E31B23] dark:text-[#FFFFFF] block">
                          الإجابة النموذجية المعتمدة:
                        </span>
                        {q.modelAnswer && (
                          <p className="text-[#151515] dark:text-[#FFFFFF] leading-relaxed whitespace-pre-line font-medium text-xs">
                            {q.modelAnswer}
                          </p>
                        )}
                        {isSafeImageUrl(effectiveModelAnswer) && (
                          <img
                            src={effectiveModelAnswer}
                            alt="الإجابة النموذجية"
                            className="max-h-72 rounded-xl border border-[#E31B23]/20 dark:border-[#E31B23]/35 object-contain bg-white"
                            referrerPolicy="no-referrer"
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Explanation note for MCQ if provided */}
                {isMcq && q.explanation && (
                  <div className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-300 space-y-1">
                    <span className="font-bold text-neutral-700 dark:text-neutral-200 block">
                      توضيح الحل:
                    </span>
                    <p className="leading-relaxed">{q.explanation}</p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Sticky Action Bar */}
      <div className="pt-4 flex justify-center">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-8 py-3.5 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs sm:text-sm font-black transition-all cursor-pointer shadow-lg shadow-[#E31B23]/25"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى سجل النتائج</span>
        </button>
      </div>
    </div>
  );
};
