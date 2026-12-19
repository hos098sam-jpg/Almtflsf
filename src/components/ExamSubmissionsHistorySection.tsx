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
  AlertCircle,
  Award,
  Calendar,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Course, CourseExam, ExamQuestion, StudentExamSubmission, User } from '../types';
import {
  fetchAndMergeSubmissions,
  getSavedSubmissions,
  sortSubmissionsNewestFirst,
} from '../data/initialData';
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

export interface NormalizedHistoryRow {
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

export interface ExamSubmissionsHistorySectionProps {
  currentUser: User;
  allCourses: Course[];
  /** Optional pre-fetched submissions list for this student (keeps charts & table synced). */
  submissions?: StudentExamSubmission[];
  isLoadingExternal?: boolean;
  onRefreshExternal?: () => void;
  onBrowseCourses?: () => void;
  sectionId?: string;
  onViewReview?: (submissionId: string) => void;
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
  onViewReview,
}) => {
  const isControlled = externalSubmissions !== undefined;
  const [internalSubmissions, setInternalSubmissions] = useState<StudentExamSubmission[]>(() =>
    isControlled ? [] : filterSubmissionsForStudent(getSavedSubmissions(), currentUser)
  );
  const [internalLoading, setInternalLoading] = useState(!isControlled);
  const [activeTab, setActiveTab] = useState<AssessmentKind>('all');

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

  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 6;

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab]);

  const filteredRows = useMemo(() => {
    if (activeTab === 'all') return allRows;
    return allRows.filter((r) => r.kind === activeTab);
  }, [allRows, activeTab]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const paginatedRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, currentPage, pageSize]);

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
      className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5 scroll-mt-24"
      dir="rtl"
    >
      {/* Header + Sub-tabs + Refresh */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-100 dark:border-neutral-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/50 text-[#E31B23] dark:text-[#E31B23] flex items-center justify-center shrink-0">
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
          <Loader2 className="w-7 h-7 text-[#E31B23] dark:text-[#E31B23] animate-spin mx-auto" />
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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>تصفح الكورسات</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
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
                {paginatedRows.map((row) => {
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
                    : 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/20 dark:bg-[#E31B23]/15 dark:text-[#FFFFFF] dark:border-[#E31B23]/30';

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
                                  : 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/20 dark:bg-[#E31B23]/10 dark:text-[#FFFFFF] dark:border-[#E31B23]/30'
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
                          onClick={() => {
                            const targetSubId = String(
                              row.submission.submissionId || (row.submission as any).id || ''
                            );
                            if (onViewReview && targetSubId) {
                              onViewReview(targetSubId);
                            } else if (targetSubId) {
                              window.location.assign(
                                `/userprofile/attempts/${encodeURIComponent(targetSubId)}`
                              );
                            }
                          }}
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

          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-neutral-200 dark:border-neutral-800 text-xs font-bold text-neutral-600 dark:text-neutral-300">
              <span>
                عرض الصفحة <span className="font-black text-neutral-900 dark:text-white">{currentPage}</span> من <span className="font-black text-neutral-900 dark:text-white">{totalPages}</span> (إجمالي النتائج: {filteredRows.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-40 transition-colors cursor-pointer inline-flex items-center gap-1 font-extrabold"
                  title="الصفحة السابقة"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابق (&gt;)</span>
                </button>
                <span className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-800 rounded-lg font-black tabular-nums">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-40 transition-colors cursor-pointer inline-flex items-center gap-1 font-extrabold"
                  title="الصفحة التالية"
                >
                  <span>(&lt;) التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
