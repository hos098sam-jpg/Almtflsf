import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ClipboardList,
  Eye,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  BookOpen,
  FileText,
  X,
  Loader2,
  AlertCircle,
  Award,
  Check,
  HelpCircle,
  Calendar,
} from 'lucide-react';
import { Course, CourseExam, ExamQuestion, StudentExamSubmission, User } from '../types';
import {
  fetchAndMergeSubmissions,
  getSavedSubmissions,
  sortSubmissionsNewestFirst,
} from '../data/initialData';
import { getClientAuthHeaders } from '../utils/authToken';
import { formatDetailedExamDuration, formatDetailedSubmissionDate } from '../utils/studentStats';

export type AssessmentKind = 'all' | 'exam' | 'homework';

interface ExamLookupMeta {
  examId: string;
  examTitle: string;
  courseTitle: string;
  courseId: string;
  lessonTitle?: string;
  questionsCount: number;
  questions: ExamQuestion[];
  isHomework: boolean;
  passingPercentage: number;
}

interface ReviewSolutionEntry {
  correctOptionIndex?: number;
  modelAnswer?: string;
  modelAnswerImage?: string;
  rubricCriteria?: string[];
  explanation?: string;
}

interface NormalizedHistoryRow {
  rowKey: string;
  submission: StudentExamSubmission;
  attemptNumber: number;
  examTitle: string;
  courseTitle: string;
  lessonTitle: string;
  questionsCount: number | null;
  kind: 'exam' | 'homework';
  isLegacySummary: boolean;
  displayDate: string;
  sortTs: number;
}

interface ExamSubmissionsHistorySectionProps {
  currentUser: User;
  allCourses: Course[];
  /** Optional pre-fetched submissions list for this student (keeps charts & table synced). */
  submissions?: StudentExamSubmission[];
  isLoadingExternal?: boolean;
  onRefreshExternal?: () => void;
  onBrowseCourses?: () => void;
  sectionId?: string;
}

const ARABIC_OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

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

export function classifySubmissionKind(
  sub: Pick<StudentExamSubmission, 'examId' | 'examTitle' | 'isHomework'>,
  meta?: { isHomework?: boolean; examTitle?: string }
): 'exam' | 'homework' {
  if (sub.isHomework === true || meta?.isHomework === true) return 'homework';
  const anySub = sub as any;
  const rawType = String(anySub?.examType || anySub?.type || '').toLowerCase();
  if (rawType === 'homework' || rawType === 'assignment' || rawType === 'task' || rawType === 'quiz') {
    return 'homework';
  }
  const examId = String(sub.examId || '');
  if (examId.startsWith('quiz_vid_') || examId.startsWith('hw_') || examId.startsWith('homework_')) {
    return 'homework';
  }
  const title = `${sub.examTitle || ''} ${meta?.examTitle || ''}`;
  if (/واجب|الواجب|تكليف|تطبيق|مهمة|homework|assignment/i.test(title)) {
    return 'homework';
  }
  return 'exam';
}

export function filterSubmissionsForStudent(
  submissions: StudentExamSubmission[],
  user: User
): StudentExamSubmission[] {
  const userIds = new Set(
    [user.id, (user as any).auth_uid, (user as any).authUid].filter(Boolean).map((v) => String(v))
  );
  const cleanPhone = String(user.phone || '').replace(/\s+/g, '');
  return sortSubmissionsNewestFirst(
    submissions.filter((s) => {
      if (!s) return false;
      const sid = String(s.studentId || '');
      if (sid && userIds.has(sid)) return true;
      if (!sid && cleanPhone && String(s.studentPhone || '').replace(/\s+/g, '') === cleanPhone) return true;
      return false;
    })
  );
}

export const ExamSubmissionsHistorySection: React.FC<ExamSubmissionsHistorySectionProps> = ({
  currentUser,
  allCourses,
  submissions: externalSubmissions,
  isLoadingExternal,
  onRefreshExternal,
  onBrowseCourses,
  sectionId = 'exam-results-history',
}) => {
  const isControlled = externalSubmissions !== undefined;
  const [internalSubmissions, setInternalSubmissions] = useState<StudentExamSubmission[]>(() =>
    isControlled ? [] : filterSubmissionsForStudent(getSavedSubmissions(), currentUser)
  );
  const [internalLoading, setInternalLoading] = useState(!isControlled);
  const [activeTab, setActiveTab] = useState<AssessmentKind>('all');

  // Answer Review Modal state
  const [selectedRow, setSelectedRow] = useState<NormalizedHistoryRow | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSolutions, setReviewSolutions] = useState<Record<string, ReviewSolutionEntry>>({});
  const [reviewQuestions, setReviewQuestions] = useState<ExamQuestion[]>([]);

  const studentIds = useMemo(
    () =>
      Array.from(
        new Set(
          [currentUser.id, (currentUser as any).auth_uid, (currentUser as any).authUid]
            .filter(Boolean)
            .map((v) => String(v))
        )
      ),
    [currentUser]
  );

  const loadInternal = useCallback(async () => {
    setInternalLoading(true);
    try {
      const merged = await fetchAndMergeSubmissions(studentIds);
      setInternalSubmissions(filterSubmissionsForStudent(merged, currentUser));
    } finally {
      setInternalLoading(false);
    }
  }, [currentUser, studentIds]);

  useEffect(() => {
    if (isControlled) return;
    loadInternal();
    const handleUpdated = (e: Event) => {
      const detail = (e as CustomEvent<StudentExamSubmission[]>).detail;
      if (Array.isArray(detail)) {
        setInternalSubmissions(filterSubmissionsForStudent(detail, currentUser));
      }
    };
    window.addEventListener('al_motafalsifa_submissions_updated', handleUpdated);
    return () => window.removeEventListener('al_motafalsifa_submissions_updated', handleUpdated);
  }, [isControlled, loadInternal, currentUser]);

  // Build authoritative metadata map from allCourses (course exams, lesson exams, video quizzes)
  const examLookup = useMemo(() => {
    const map = new Map<string, ExamLookupMeta>();
    const registerExam = (ex: CourseExam | undefined, course: Course, lessonTitle?: string, fromVideoQuiz = false) => {
      if (!ex || !ex.id) return;
      const rawType = String((ex as any).type || (ex as any).examType || '').toLowerCase();
      const isHw =
        fromVideoQuiz ||
        Boolean((ex as any).isHomework) ||
        rawType === 'homework' ||
        rawType === 'assignment' ||
        /واجب|الواجب|تكليف|تطبيق|مهمة|homework|assignment/i.test(ex.title || '');
      const qs = Array.isArray(ex.questions) ? ex.questions : [];
      map.set(String(ex.id), {
        examId: String(ex.id),
        examTitle: ex.title || (fromVideoQuiz ? `واجب: ${lessonTitle || 'الدرس'}` : 'امتحان إلكتروني'),
        courseTitle: course.title || 'مقرر دراسي',
        courseId: course.id,
        lessonTitle: lessonTitle || ex.lessonTitle || '',
        questionsCount: qs.length,
        questions: qs,
        isHomework: isHw,
        passingPercentage: Number(ex.passingPercentage) || 60,
      });
    };
    (allCourses || []).forEach((course) => {
      (course.exams || []).forEach((ex) => registerExam(ex, course));
      (course.lessons || []).forEach((lesson) => {
        (lesson.exams || []).forEach((ex) => registerExam(ex, course, lesson.title));
        (lesson.videos || []).forEach((vid: any) => {
          if (vid?.quiz) registerExam(vid.quiz, course, vid.title || lesson.title, true);
        });
      });
    });
    return map;
  }, [allCourses]);

  const rawSubmissions = isControlled ? externalSubmissions || [] : internalSubmissions;
  const isLoading = isControlled ? Boolean(isLoadingExternal) : internalLoading;

  // Build rows: every independent submission row is kept (newest-to-oldest).
  // Legacy examResults entries are appended ONLY when zero submission rows exist for that examId.
  const allRows = useMemo<NormalizedHistoryRow[]>(() => {
    const rows: NormalizedHistoryRow[] = [];
    const seenExamIds = new Set<string>();
    const sorted = sortSubmissionsNewestFirst(rawSubmissions);

    // Fallback sequential attempt numbering per examId (oldest -> newest) if any legacy row lacks attemptNumber
    const missingCountByExam = new Map<string, number>();
    const orderedAsc = [...sorted].reverse();
    const assignedAttemptByKey = new Map<string, number>();
    orderedAsc.forEach((sub, idx) => {
      const k = String(sub.submissionId || (sub as any).id || `${sub.examId}-${idx}`);
      const existingNum = Number(sub.attemptNumber);
      if (Number.isFinite(existingNum) && existingNum >= 1) {
        const clean = Math.floor(existingNum);
        assignedAttemptByKey.set(k, clean);
        missingCountByExam.set(sub.examId, Math.max(missingCountByExam.get(sub.examId) || 0, clean));
      } else {
        const next = (missingCountByExam.get(sub.examId) || 0) + 1;
        assignedAttemptByKey.set(k, next);
        missingCountByExam.set(sub.examId, next);
      }
    });

    sorted.forEach((sub, idx) => {
      if (!sub || !sub.examId) return;
      seenExamIds.add(String(sub.examId));
      const meta = examLookup.get(String(sub.examId));
      const rowKey = String(sub.submissionId || (sub as any).id || `${sub.examId}-row-${idx}`);
      const attemptNumber = assignedAttemptByKey.get(rowKey) || 1;
      const examTitle = sub.examTitle || meta?.examTitle || 'امتحان إلكتروني';
      const courseTitle = sub.courseTitle || meta?.courseTitle || 'مقرر دراسي';
      const lessonTitle = sub.lessonTitle || meta?.lessonTitle || '';
      const answeredKeys = new Set<string>([
        ...Object.keys(sub.mcqAnswers || {}),
        ...Object.keys(sub.essayAnswers || {}),
        ...Object.keys(sub.essayAnswerImages || {}),
        ...Object.keys(sub.essayAnswerAudio || {}),
      ]);
      const recordedTotal = Number(sub.totalQuestions || (sub as any).questionsCount || 0);
      const questionsCount =
        meta && meta.questionsCount > 0
          ? meta.questionsCount
          : recordedTotal > 0
          ? recordedTotal
          : answeredKeys.size > 0
          ? answeredKeys.size
          : null;
      const rawDate = sub.submittedAtIso || sub.createdAt || sub.submittedAt || '';
      const parsedTs = Date.parse(String(rawDate));
      rows.push({
        rowKey,
        submission: { ...sub, attemptNumber },
        attemptNumber,
        examTitle,
        courseTitle,
        lessonTitle,
        questionsCount,
        kind: classifySubmissionKind(sub, meta),
        isLegacySummary: false,
        displayDate: rawDate ? formatDetailedSubmissionDate(rawDate) : 'غير مسجل',
        sortTs: Number.isFinite(parsedTs) ? parsedTs : 0,
      });
    });

    // Legacy fallback from currentUser.examResults for exams without stored exam_submissions rows
    Object.entries(currentUser.examResults || {}).forEach(([examId, res]) => {
      if (!res || seenExamIds.has(String(examId))) return;
      const meta = examLookup.get(String(examId));
      const rawDate = res.submittedAt || res.completedAt || '';
      const parsedTs = Date.parse(String(rawDate));
      const attemptNumber = Math.max(1, Number(res.attemptsCount) || 1);
      const synthetic: StudentExamSubmission = {
        submissionId: `legacy_${examId}_${attemptNumber}`,
        examId,
        courseId: meta?.courseId || '',
        courseTitle: meta?.courseTitle || 'مقرر دراسي',
        lessonTitle: meta?.lessonTitle || '',
        examTitle: meta?.examTitle || 'امتحان إلكتروني',
        studentId: currentUser.id,
        mcqAnswers: {},
        essayAnswers: {},
        isSubmitted: true,
        status: (res.status as StudentExamSubmission['status']) || 'graded',
        totalScore: Number(res.score ?? 0),
        score: Number(res.score ?? 0),
        maxScore: Number(res.maxScore ?? 100),
        percentage: Number(res.percentage ?? 0),
        passed: Boolean(res.passed),
        attemptNumber,
        submittedAt: rawDate,
        durationTakenSeconds: res.durationTakenSeconds,
        durationTakenFormatted: res.durationTakenFormatted,
      };
      rows.push({
        rowKey: `legacy_${examId}`,
        submission: synthetic,
        attemptNumber,
        examTitle: synthetic.examTitle || 'امتحان إلكتروني',
        courseTitle: synthetic.courseTitle || 'مقرر دراسي',
        lessonTitle: synthetic.lessonTitle || '',
        questionsCount: meta && meta.questionsCount > 0 ? meta.questionsCount : null,
        kind: classifySubmissionKind(synthetic, meta),
        isLegacySummary: true,
        displayDate: rawDate ? formatDetailedSubmissionDate(rawDate) : 'غير مسجل',
        sortTs: Number.isFinite(parsedTs) ? parsedTs : 0,
      });
    });

    return rows.sort((a, b) => {
      if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
      return b.attemptNumber - a.attemptNumber;
    });
  }, [rawSubmissions, examLookup, currentUser]);

  const counts = useMemo(() => {
    let exam = 0;
    let homework = 0;
    allRows.forEach((r) => {
      if (r.kind === 'homework') homework += 1;
      else exam += 1;
    });
    return { all: allRows.length, exam, homework };
  }, [allRows]);

  const filteredRows = useMemo(() => {
    if (activeTab === 'all') return allRows;
    return allRows.filter((r) => r.kind === activeTab);
  }, [allRows, activeTab]);

  // Open answer review modal and fetch authoritative solutions/questions if available
  const handleOpenReview = async (row: NormalizedHistoryRow) => {
    setSelectedRow(row);
    setReviewError(null);
    const meta = examLookup.get(String(row.submission.examId));
    setReviewQuestions(meta?.questions || []);
    setReviewSolutions({});

    if (row.isLegacySummary) return;

    setReviewLoading(true);
    try {
      const headers = await getClientAuthHeaders();
      if (!headers.Authorization) {
        setReviewLoading(false);
        return;
      }
      const courseQuery = row.submission.courseId
        ? `?courseId=${encodeURIComponent(row.submission.courseId)}`
        : '';
      const res = await fetch(
        `/api/exams/${encodeURIComponent(row.submission.examId)}/review-solutions${courseQuery}`,
        { headers, signal: AbortSignal.timeout(10000) }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (data.questionSolutions && typeof data.questionSolutions === 'object') {
          setReviewSolutions(data.questionSolutions);
        }
        if (Array.isArray(data.questions) && data.questions.length > 0) {
          setReviewQuestions(data.questions);
        }
      } else if (data?.error) {
        setReviewError(data.error);
      }
    } catch {
      setReviewError('تعذر جلب نموذج الإجابة حالياً؛ تم عرض إجاباتك المسجلة فقط.');
    } finally {
      setReviewLoading(false);
    }
  };

  // Close modal on Escape
  useEffect(() => {
    if (!selectedRow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRow(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedRow]);

  // Build ordered question list for the review modal (even when exam metadata was removed)
  const modalQuestions = useMemo(() => {
    if (!selectedRow) return [];
    const sub = selectedRow.submission;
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
        localCorrectIndex: q.correctOptionIndex,
        localModelAnswer: q.modelAnswer,
        localModelAnswerImage: q.modelAnswerImage,
      }));
    }
    const keys = Array.from(
      new Set([
        ...Object.keys(sub.mcqAnswers || {}),
        ...Object.keys(sub.essayAnswers || {}),
        ...Object.keys(sub.essayAnswerImages || {}),
        ...Object.keys(sub.essayAnswerAudio || {}),
      ])
    );
    return keys.map((k, idx) => {
      const isMcq = sub.mcqAnswers && Object.prototype.hasOwnProperty.call(sub.mcqAnswers, k);
      return {
        id: k,
        index: idx,
        type: isMcq ? ('mcq' as const) : ('essay' as const),
        questionText: `السؤال رقم ${idx + 1}`,
        questionImage: '',
        marks: 0,
        options: [] as string[],
        optionImages: [] as string[],
        localCorrectIndex: undefined,
        localModelAnswer: '',
        localModelAnswerImage: '',
      };
    });
  }, [selectedRow, reviewQuestions]);

  const handleRefresh = () => {
    if (isControlled) {
      onRefreshExternal?.();
    } else {
      loadInternal();
    }
  };

  return (
    <section
      id={sectionId}
      className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5 scroll-mt-24"
      dir="rtl"
    >
      {/* Header + Sub-tabs + Refresh */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-100 dark:border-neutral-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-black text-base sm:text-lg text-neutral-900 dark:text-white leading-snug">
              سجل نتائج الامتحانات والواجبات
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              تُحفظ كل محاولة في سجل مستقل مرتب من الأحدث إلى الأقدم، مع إمكانية مراجعة إجاباتك لكل محاولة.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Sub-tabs: الكل | الامتحانات | الواجبات */}
          <div
            role="tablist"
            aria-label="تصفية سجل النتائج"
            className="inline-flex items-center rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-1 gap-1"
          >
            {(
              [
                { id: 'all', label: 'الكل', count: counts.all },
                { id: 'exam', label: 'الامتحانات', count: counts.exam },
                { id: 'homework', label: 'الواجبات', count: counts.homework },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E31B23] text-white shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-300 hover:bg-white/70 dark:hover:bg-neutral-800'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer disabled:opacity-60"
            title="تحديث السجل"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Table / Loading / Empty State */}
      {isLoading && allRows.length === 0 ? (
        <div className="py-14 text-center space-y-2.5">
          <Loader2 className="w-7 h-7 text-indigo-600 dark:text-indigo-400 animate-spin mx-auto" />
          <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
            جاري تحميل سجل الامتحانات والواجبات...
          </p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="py-12 px-4 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-dashed border-neutral-200 dark:border-neutral-800 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-neutral-400 flex items-center justify-center mx-auto">
            {activeTab === 'homework' ? <BookOpen className="w-6 h-6" /> : <FileText className="w-6 h-6" />}
          </div>
          <div className="space-y-1">
            <h4 className="text-sm font-black text-neutral-800 dark:text-neutral-100">
              {activeTab === 'homework'
                ? 'لا توجد واجبات مسجلة حتى الآن'
                : activeTab === 'exam'
                ? 'لا توجد امتحانات مسجلة حتى الآن'
                : 'لم تقم بتسليم أي امتحان أو واجب بعد'}
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
              بمجرد تسليم أي امتحان أو واجب داخل كورساتك، ستظهر كل محاولة هنا بالتفصيل مع درجتها وإجاباتها.
            </p>
          </div>
          {onBrowseCourses && (
            <button
              type="button"
              onClick={onBrowseCourses}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>تصفح الكورسات</span>
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full min-w-[720px] text-right border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-[11px] font-extrabold text-neutral-500 dark:text-neutral-400 bg-neutral-50/80 dark:bg-[#0D0D0F]">
                <th className="py-3 px-3.5 rounded-r-xl w-24">المحاولة</th>
                <th className="py-3 px-3.5">اسم الامتحان / الواجب</th>
                <th className="py-3 px-3.5 text-center w-28">عدد الأسئلة</th>
                <th className="py-3 px-3.5 w-48">الدرجة والنسبة المئوية</th>
                <th className="py-3 px-3.5 w-52">تاريخ ووقت التسليم</th>
                <th className="py-3 px-3.5 text-center rounded-l-xl w-36">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80 text-xs">
              {filteredRows.map((row) => {
                const sub = row.submission;
                const isUnderReview = sub.status === 'under_review';
                const isPendingSync = sub.status === 'pending_sync';
                const maxScore = Number(sub.maxScore) > 0 ? Number(sub.maxScore) : 100;
                const totalScore = Number(sub.totalScore ?? sub.score ?? 0);
                const percentage =
                  sub.percentage !== undefined && sub.percentage !== null
                    ? Math.round(Number(sub.percentage))
                    : Math.round((totalScore / maxScore) * 100);
                const isPassed = typeof sub.passed === 'boolean' ? sub.passed : percentage >= 60;

                const pctBadgeClass = isPassed
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';

                return (
                  <tr
                    key={row.rowKey}
                    className="hover:bg-neutral-50/90 dark:hover:bg-neutral-900/50 transition-colors"
                  >
                    {/* Attempt # */}
                    <td className="py-3.5 px-3.5 align-middle">
                      <span className="inline-flex items-center justify-center min-w-[2.5rem] px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-100 font-black tabular-nums border border-neutral-200/80 dark:border-neutral-700">
                        #{row.attemptNumber}
                      </span>
                    </td>

                    {/* Exam Title + Course + Kind */}
                    <td className="py-3.5 px-3.5 align-middle">
                      <div className="space-y-0.5 max-w-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-neutral-900 dark:text-white leading-snug">
                            {row.examTitle}
                          </span>
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                              row.kind === 'homework'
                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/30'
                            }`}
                          >
                            {row.kind === 'homework' ? 'واجب' : 'امتحان'}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {row.courseTitle}
                          {row.lessonTitle ? ` • ${row.lessonTitle}` : ''}
                        </p>
                      </div>
                    </td>

                    {/* Questions count */}
                    <td className="py-3.5 px-3.5 align-middle text-center">
                      <span className="font-extrabold text-neutral-700 dark:text-neutral-200 tabular-nums">
                        {row.questionsCount !== null ? `${row.questionsCount} سؤال` : '—'}
                      </span>
                    </td>

                    {/* Score & Percentage / Status Badge */}
                    <td className="py-3.5 px-3.5 align-middle">
                      {isPendingSync ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-100 text-neutral-700 border border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 font-extrabold text-[11px]">
                          <Clock className="w-3.5 h-3.5" />
                          <span>بانتظار المزامنة</span>
                        </span>
                      ) : isUnderReview ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 font-extrabold text-[11px]">
                            <Clock className="w-3.5 h-3.5" />
                            <span>قيد التصحيح</span>
                          </span>
                          <span className="block text-[10px] font-bold text-neutral-500 dark:text-neutral-400 tabular-nums">
                            الاختياري: {totalScore} / {maxScore}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-sm text-neutral-900 dark:text-white tabular-nums">
                            {totalScore} / {maxScore}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-black text-[11px] tabular-nums ${pctBadgeClass}`}
                          >
                            {isPassed ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            <span>{percentage}%</span>
                          </span>
                        </div>
                      )}
                    </td>

                    {/* Submitted Date & Time */}
                    <td className="py-3.5 px-3.5 align-middle text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                      <span className="inline-flex items-start gap-1.5 leading-snug">
                        <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" />
                        <span>{row.displayDate}</span>
                      </span>
                    </td>

                    {/* Action Button */}
                    <td className="py-3.5 px-3.5 align-middle text-center">
                      <button
                        type="button"
                        onClick={() => handleOpenReview(row)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 hover:bg-[#E31B23] dark:bg-white dark:text-neutral-900 dark:hover:bg-[#E31B23] dark:hover:text-white text-white text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>عرض الإجابات</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Answer Review Modal */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-[10020] flex items-center justify-center p-3 sm:p-5 bg-neutral-950/70 backdrop-blur-xs"
          onClick={() => setSelectedRow(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="attempt-review-modal-title"
          dir="rtl"
        >
          <div
            className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0D0D0F] flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#E31B23] text-white text-[11px] font-black tabular-nums">
                    المحاولة #{selectedRow.attemptNumber}
                  </span>
                  <h4
                    id="attempt-review-modal-title"
                    className="font-black text-base sm:text-lg text-neutral-900 dark:text-white truncate"
                  >
                    {selectedRow.examTitle}
                  </h4>
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {selectedRow.courseTitle}
                  {selectedRow.lessonTitle ? ` • ${selectedRow.lessonTitle}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                aria-label="إغلاق النافذة"
                className="p-2 rounded-xl text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary Strip */}
            <div className="px-5 sm:px-6 py-3.5 border-b border-neutral-200 dark:border-neutral-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-white dark:bg-[#141418]">
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 block">
                  النتيجة
                </span>
                {selectedRow.submission.status === 'under_review' ? (
                  <span className="font-black text-amber-600 dark:text-amber-400">قيد التصحيح</span>
                ) : (
                  <span className="font-black text-neutral-900 dark:text-white tabular-nums">
                    {selectedRow.submission.totalScore ?? 0} / {selectedRow.submission.maxScore ?? 100} (
                    {Math.round(Number(selectedRow.submission.percentage ?? 0))}%)
                  </span>
                )}
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 block">
                  الحالة
                </span>
                <span
                  className={`font-black ${
                    selectedRow.submission.status === 'under_review'
                      ? 'text-amber-600 dark:text-amber-400'
                      : selectedRow.submission.passed ?? Number(selectedRow.submission.percentage ?? 0) >= 60
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {selectedRow.submission.status === 'under_review'
                    ? 'بانتظار تصحيح المقالي'
                    : selectedRow.submission.passed ?? Number(selectedRow.submission.percentage ?? 0) >= 60
                    ? 'تم الاجتياز'
                    : 'لم يتم الاجتياز'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 block">
                  تاريخ التسليم
                </span>
                <span className="font-bold text-neutral-800 dark:text-neutral-200 text-[11px] leading-tight block">
                  {selectedRow.displayDate}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 block">
                  المدة المستغرقة
                </span>
                <span className="font-bold text-neutral-800 dark:text-neutral-200 text-[11px] leading-tight block">
                  {selectedRow.submission.durationTakenSeconds || selectedRow.submission.durationTakenFormatted
                    ? formatDetailedExamDuration(
                        selectedRow.submission.durationTakenSeconds,
                        selectedRow.submission.durationTakenFormatted
                      )
                    : 'غير مسجل'}
                </span>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              {reviewLoading && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/50 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>جاري تحميل تفاصيل الأسئلة ونموذج الإجابة...</span>
                </div>
              )}

              {reviewError && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 text-xs font-bold text-amber-800 dark:text-amber-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{reviewError}</span>
                </div>
              )}

              {selectedRow.isLegacySummary ? (
                <div className="p-8 rounded-xl bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 text-center space-y-2">
                  <Award className="w-9 h-9 text-indigo-500 mx-auto" />
                  <p className="text-sm font-black text-neutral-800 dark:text-neutral-100">
                    تم حفظ الدرجة الإجمالية فقط لهذه المحاولة السابقة
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
                    أُجريت هذه المحاولة قبل تفعيل حفظ تفاصيل الأسئلة لكل محاولة، وجميع المحاولات الجديدة تعرض كل سؤال وإجابته بالكامل.
                  </p>
                </div>
              ) : modalQuestions.length === 0 ? (
                <div className="p-8 rounded-xl bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 text-center space-y-2">
                  <HelpCircle className="w-9 h-9 text-neutral-400 mx-auto" />
                  <p className="text-sm font-black text-neutral-700 dark:text-neutral-200">
                    لا توجد تفاصيل إجابات مسجلة لهذه المحاولة
                  </p>
                </div>
              ) : (
                modalQuestions.map((q) => {
                  const sub = selectedRow.submission;
                  const sol = reviewSolutions[q.id];
                  const fallbackKey = `q_${q.index}`;
                  const studentMcqRaw =
                    sub.mcqAnswers?.[q.id] !== undefined
                      ? sub.mcqAnswers[q.id]
                      : sub.mcqAnswers?.[fallbackKey];
                  const studentMcqIdx =
                    studentMcqRaw !== undefined && studentMcqRaw !== null ? Number(studentMcqRaw) : null;
                  const correctIdx =
                    sol?.correctOptionIndex !== undefined && sol?.correctOptionIndex !== null
                      ? Number(sol.correctOptionIndex)
                      : q.localCorrectIndex !== undefined && q.localCorrectIndex !== null
                      ? Number(q.localCorrectIndex)
                      : null;
                  const isMcqCorrect =
                    q.type === 'mcq' && studentMcqIdx !== null && correctIdx !== null && studentMcqIdx === correctIdx;
                  const isMcqWrong =
                    q.type === 'mcq' && correctIdx !== null && (studentMcqIdx === null || studentMcqIdx !== correctIdx);

                  const essayText = sub.essayAnswers?.[q.id] ?? sub.essayAnswers?.[fallbackKey] ?? '';
                  const essayTranscript =
                    sub.essayAnswerTranscripts?.[q.id] ?? sub.essayAnswerTranscripts?.[fallbackKey] ?? '';
                  const essayImage = sub.essayAnswerImages?.[q.id] ?? sub.essayAnswerImages?.[fallbackKey] ?? '';
                  const essayAudio = sub.essayAnswerAudio?.[q.id] ?? sub.essayAnswerAudio?.[fallbackKey] ?? '';
                  const essayReview = sub.essayReviews?.[q.id] ?? sub.essayReviews?.[fallbackKey];
                  const essayGrade = sub.essayGrades?.[q.id] ?? sub.essayGrades?.[fallbackKey];
                  const modelAnswer = sol?.modelAnswer || q.localModelAnswer || '';
                  const modelAnswerImage = sol?.modelAnswerImage || q.localModelAnswerImage || '';

                  return (
                    <div
                      key={q.id}
                      className="p-4 sm:p-5 rounded-xl bg-neutral-50/70 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 tabular-nums">
                              س{q.index + 1}
                            </span>
                            <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400">
                              {q.type === 'mcq' ? 'اختيار من متعدد' : 'سؤال مقالي'}
                            </span>
                            {q.marks > 0 && (
                              <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                ({q.marks} درجة)
                              </span>
                            )}
                          </div>
                          {q.questionText && (
                            <p className="text-sm font-bold text-neutral-900 dark:text-white leading-relaxed whitespace-pre-line">
                              {q.questionText}
                            </p>
                          )}
                        </div>

                        {q.type === 'mcq' && correctIdx !== null && (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black shrink-0 ${
                              isMcqCorrect
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'
                            }`}
                          >
                            {isMcqCorrect ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>صحيحة</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5" />
                                <span>{studentMcqIdx === null ? 'متروك' : 'غير صحيحة'}</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>

                      {isSafeImageUrl(q.questionImage) && (
                        <img
                          src={q.questionImage}
                          alt={`صورة السؤال ${q.index + 1}`}
                          className="max-h-64 rounded-xl border border-neutral-200 dark:border-neutral-800 object-contain bg-white"
                          referrerPolicy="no-referrer"
                        />
                      )}

                      {q.type === 'mcq' ? (
                        q.options.length > 0 ? (
                          <div className="space-y-2">
                            {q.options.map((optText, optIdx) => {
                              const isChosen = studentMcqIdx === optIdx;
                              const isCorrect = correctIdx === optIdx;
                              let rowCls =
                                'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141418] text-neutral-800 dark:text-neutral-200';
                              if (isCorrect) {
                                rowCls =
                                  'border-emerald-400 dark:border-emerald-500/60 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-200';
                              } else if (isChosen && isMcqWrong) {
                                rowCls =
                                  'border-rose-400 dark:border-rose-500/60 bg-rose-50 dark:bg-rose-500/10 text-rose-900 dark:text-rose-200';
                              } else if (isChosen) {
                                rowCls =
                                  'border-indigo-400 dark:border-indigo-500/60 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-900 dark:text-indigo-200';
                              }
                              const optImg = q.optionImages[optIdx];
                              return (
                                <div
                                  key={optIdx}
                                  className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 ${rowCls}`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="w-6 h-6 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 flex items-center justify-center font-black shrink-0 text-[11px]">
                                      {ARABIC_OPTION_LETTERS[optIdx] || optIdx + 1}
                                    </span>
                                    <div className="space-y-1.5 min-w-0">
                                      {optText && <span className="block break-words">{optText}</span>}
                                      {isSafeImageUrl(optImg) && (
                                        <img
                                          src={optImg}
                                          alt={`اختيار ${optIdx + 1}`}
                                          className="max-h-32 rounded-lg border border-neutral-200 dark:border-neutral-700 object-contain bg-white"
                                          referrerPolicy="no-referrer"
                                        />
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 text-[10px] font-black">
                                    {isChosen && (
                                      <span className="px-2 py-0.5 rounded-md bg-neutral-900/10 dark:bg-white/10">
                                        اختيارك
                                      </span>
                                    )}
                                    {isCorrect && (
                                      <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                        <Check className="w-3.5 h-3.5" />
                                        <span>الصحيحة</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200">
                            {studentMcqIdx !== null
                              ? `إجابتك المسجلة: الاختيار (${ARABIC_OPTION_LETTERS[studentMcqIdx] || studentMcqIdx + 1})`
                              : 'لم يتم اختيار إجابة لهذا السؤال.'}
                          </div>
                        )
                      ) : (
                        <div className="space-y-2.5 text-xs">
                          <div className="p-3.5 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 space-y-2">
                            <span className="text-[10px] font-extrabold text-neutral-500 dark:text-neutral-400 block">
                              إجابتك:
                            </span>
                            {essayText ? (
                              <p className="text-neutral-800 dark:text-neutral-100 leading-relaxed whitespace-pre-line font-medium">
                                {essayText}
                              </p>
                            ) : !essayImage && !essayAudio ? (
                              <p className="text-neutral-400 italic">لم تُكتب إجابة نصية.</p>
                            ) : null}
                            {essayTranscript && (
                              <p className="text-[11px] text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-900 p-2 rounded-lg">
                                نص التسجيل الصوتي: {essayTranscript}
                              </p>
                            )}
                            {isSafeImageUrl(essayImage) && (
                              <img
                                src={essayImage}
                                alt={`إجابة الطالب للسؤال ${q.index + 1}`}
                                className="max-h-64 rounded-lg border border-neutral-200 dark:border-neutral-700 object-contain bg-white"
                                referrerPolicy="no-referrer"
                              />
                            )}
                            {isSafeAudioUrl(essayAudio) && (
                              <audio controls src={essayAudio} className="w-full max-w-md" />
                            )}
                          </div>

                          {(essayReview?.isReviewed || essayGrade) ? (
                            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-1">
                              <span className="font-black text-emerald-800 dark:text-emerald-300 block tabular-nums">
                                الدرجة الممنوحة:{' '}
                                {essayReview?.awardedMarks ??
                                  essayGrade?.awardedMarks ??
                                  (essayReview as any)?.teacherScore ??
                                  (essayGrade as any)?.score ??
                                  0}
                                {(essayReview?.maxMarks || essayGrade?.maxMarks || q.marks) > 0
                                  ? ` / ${essayReview?.maxMarks || essayGrade?.maxMarks || q.marks}`
                                  : ''}
                              </span>
                              {(essayReview?.feedback ||
                                essayGrade?.feedback ||
                                (essayReview as any)?.teacherFeedback) && (
                                <p className="text-emerald-900 dark:text-emerald-200 leading-relaxed">
                                  ملاحظة المعلمة:{' '}
                                  {essayReview?.feedback ||
                                    essayGrade?.feedback ||
                                    (essayReview as any)?.teacherFeedback}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 font-bold text-[11px] flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>هذا السؤال قيد التصحيح من المعلمة.</span>
                            </div>
                          )}

                          {(modelAnswer || isSafeImageUrl(modelAnswerImage)) && (
                            <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 space-y-1.5">
                              <span className="text-[10px] font-black text-indigo-700 dark:text-indigo-300 block">
                                الإجابة النموذجية:
                              </span>
                              {modelAnswer && (
                                <p className="text-indigo-950 dark:text-indigo-100 leading-relaxed whitespace-pre-line">
                                  {modelAnswer}
                                </p>
                              )}
                              {isSafeImageUrl(modelAnswerImage) && (
                                <img
                                  src={modelAnswerImage}
                                  alt="الإجابة النموذجية"
                                  className="max-h-56 rounded-lg border border-indigo-200 dark:border-indigo-800 object-contain bg-white"
                                  referrerPolicy="no-referrer"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {sol?.explanation && (
                        <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 text-xs text-indigo-950 dark:text-indigo-100 leading-relaxed">
                          <span className="font-black text-indigo-700 dark:text-indigo-300 ml-1">التوضيح:</span>
                          {sol.explanation}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0D0D0F] flex items-center justify-end">
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="px-5 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 text-white text-xs font-black transition-colors cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
