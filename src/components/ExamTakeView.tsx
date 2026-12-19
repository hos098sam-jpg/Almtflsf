import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  BookOpen,
  Award,
  Lock,
  Copy,
  Check,
  Upload,
  ShieldAlert,
  WifiOff,
  CloudOff,
  Loader2,
  Flag,
  Mic,
  Square,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { CourseExam, ExamQuestion, StudentExamSubmission, EssayGradingResult, User } from '../types';
import { getSavedSubmissions, saveSubmissions } from '../data/initialData';
import { getClientAuthHeaders } from '../utils/authToken';
import { compressImageFile, uploadOptimizedImage } from '../utils/imageUtils';
import { formatDetailedExamDuration, formatDetailedSubmissionDate } from '../utils/studentStats';
import { CertificateModal } from './CertificateModal';

interface ExamTakeViewProps {
  exam: CourseExam;
  courseTitle: string;
  currentUser: User | null;
  onBack: () => void;
  onExamCompleted: (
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
  ) => void;
  onOpenAuth: () => void;
  attemptNumber?: number;
  isReviewOnly?: boolean;
}

const ARABIC_OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

const formatMarksArabic = (raw: number | undefined): string => {
  const m = Number(raw) > 0 ? Number(raw) : 1;
  if (m === 1) return 'درجة واحدة';
  if (m === 2) return 'درجتان';
  if (m >= 3 && m <= 10) return `${m} درجات`;
  return `${m} درجة`;
};

const formatQuestionCountArabic = (count: number): string => {
  if (count === 1) return 'سؤال واحد';
  if (count === 2) return 'سؤالان';
  if (count >= 3 && count <= 10) return `${count} أسئلة`;
  return `${count} سؤالاً`;
};

const isMcqQuestion = (q: ExamQuestion): boolean =>
  q.type === 'mcq' || (!q.type && Array.isArray(q.options) && q.options.length > 0);

export const ExamTakeView: React.FC<ExamTakeViewProps> = ({
  exam,
  courseTitle,
  currentUser,
  onBack,
  onExamCompleted,
  onOpenAuth,
  attemptNumber: propAttemptNumber,
  isReviewOnly = false,
}) => {
  const isStaff =
    currentUser?.role === 'admin' ||
    currentUser?.role === 'teacher' ||
    currentUser?.role === 'assistant';

  const getLocalStudentSubmissions = useCallback((): StudentExamSubmission[] => {
    return getSavedSubmissions().filter(
      (item) =>
        item.examId === exam.id &&
        ((currentUser?.id && item.studentId === currentUser.id) ||
          (currentUser?.phone && item.studentPhone === currentUser.phone))
    );
  }, [exam.id, currentUser?.id, currentUser?.phone]);

  // Extra attempts ALWAYS initialize to 0 and are populated strictly from the server's exam_attempt_grants table
  const [attemptInfo, setAttemptInfo] = useState<{
    baseMaxAttempts: number;
    extraAttempts: number;
    effectiveMaxAttempts: number;
    attemptsUsed: number;
    submissions: StudentExamSubmission[];
    hydratedFromServer: boolean;
  }>(() => {
    const localSubs = getLocalStudentSubmissions();
    const base = Math.max(1, Number(exam.maxAttempts) || 1);
    const used = Math.max(localSubs.length, Number(currentUser?.examResults?.[exam.id]?.attemptsCount) || 0);
    return {
      baseMaxAttempts: base,
      extraAttempts: 0,
      effectiveMaxAttempts: base,
      attemptsUsed: used,
      submissions: localSubs,
      hydratedFromServer: false,
    };
  });

  const [isLoadingAttempts, setIsLoadingAttempts] = useState<boolean>(Boolean(currentUser?.id));
  const [attemptsLoadError, setAttemptsLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const hasSubmittedThisSessionRef = useRef<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);

  const maxAttempts = Math.max(1, attemptInfo.effectiveMaxAttempts);
  const extraAttempts = Math.max(0, attemptInfo.extraAttempts);
  const priorSubmissions = attemptInfo.submissions;
  const priorAttemptsCount = Math.max(0, attemptInfo.attemptsUsed);
  const hasExhaustedAttempts = !isStaff && priorAttemptsCount >= maxAttempts;
  const isReviewMode = Boolean(isReviewOnly || hasExhaustedAttempts);
  const currentAttemptNumber = propAttemptNumber || Math.min(maxAttempts, priorAttemptsCount + 1);
  const remainingAttempts = Math.max(0, maxAttempts - priorAttemptsCount);

  const initialSubmission = isReviewMode && priorSubmissions.length > 0
    ? priorSubmissions[priorSubmissions.length - 1]
    : null;

  // Entry timestamp
  const [entryTimestamp] = useState<Date>(() => new Date());
  const formattedStartTime =
    entryTimestamp.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) +
    ` (${entryTimestamp.toLocaleDateString('ar-EG', { year: 'numeric', month: 'numeric', day: 'numeric' })})`;

  // Timer
  const totalSeconds = Math.max(60, (Number(exam.durationMinutes) || 25) * 60);
  const [secondsRemaining, setSecondsRemaining] = useState(totalSeconds);
  const [timerActive, setTimerActive] = useState(false);

  // Answers & Navigation State
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [flaggedQuestions, setFlaggedQuestions] = useState<Record<string, boolean>>({});
  const [saveToast, setSaveToast] = useState<{ type: 'saved' | 'empty'; text: string } | null>(null);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);

  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>(() =>
    initialSubmission?.mcqAnswers ? { ...initialSubmission.mcqAnswers } : {}
  );
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>(() =>
    initialSubmission?.essayAnswers ? { ...initialSubmission.essayAnswers } : {}
  );
  const [essayImages, setEssayImages] = useState<Record<string, string>>(() =>
    initialSubmission?.essayAnswerImages ? { ...initialSubmission.essayAnswerImages } : {}
  );
  const [essayAudio, setEssayAudio] = useState<Record<string, string>>({});
  const [recordingQuestionId, setRecordingQuestionId] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submission, setSubmission] = useState<StudentExamSubmission | null>(initialSubmission);
  const [copiedSolution, setCopiedSolution] = useState(false);
  const [showCertificateModal, setShowCertificateModal] = useState(false);
  const [compressingQuestions, setCompressingQuestions] = useState<Record<string, boolean>>({});
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [revealedSolutions, setRevealedSolutions] = useState<
    Record<
      string,
      {
        correctOptionIndex?: number;
        modelAnswer?: string;
        modelAnswerImage?: string;
        rubricCriteria?: string;
        explanation?: string;
      }
    >
  >({});

  // Anti-cheat state
  const [tabSwitchesCount, setTabSwitchesCount] = useState<number>(0);
  const [antiCheatWarning, setAntiCheatWarning] = useState<string | null>(null);
  const [autoSubmittedByAntiCheat, setAutoSubmittedByAntiCheat] = useState<boolean>(false);

  const loadSubmissionIntoView = useCallback((target: StudentExamSubmission | null) => {
    setSubmission(target);
    setMcqAnswers(target?.mcqAnswers ? { ...target.mcqAnswers } : {});
    setEssayAnswers(target?.essayAnswers ? { ...target.essayAnswers } : {});
    setEssayImages(target?.essayAnswerImages ? { ...target.essayAnswerImages } : {});
  }, []);

  // Randomized question + option order per attempt (while preserving original indices for grading)
  const [randomizedQuestions] = useState(() => {
    const rawQuestions = Array.isArray(exam.questions) ? exam.questions : [];
    const indexed = rawQuestions.map((q, originalQIdx) => {
      const qId = String(q.id || `q_${originalQIdx}`);
      const isMCQ = isMcqQuestion(q);
      const optionIndices = isMCQ && Array.isArray(q.options) ? q.options.map((_, i) => i) : [];
      if (!isReviewOnly && optionIndices.length > 1) {
        for (let i = optionIndices.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [optionIndices[i], optionIndices[j]] = [optionIndices[j], optionIndices[i]];
        }
      }
      return { q, qId, originalQIdx, shuffledOptionIndices: optionIndices };
    });
    if (!isReviewOnly && indexed.length > 1) {
      for (let i = indexed.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
      }
    }
    return indexed;
  });

  // Hydrate authoritative attempts & extra-attempt grants strictly from server (exam_attempt_grants)
  useEffect(() => {
    if (!currentUser?.id) {
      setIsLoadingAttempts(false);
      setTimerActive(false);
      return;
    }
    let active = true;
    setIsLoadingAttempts(true);
    setAttemptsLoadError(null);

    (async () => {
      const localSubs = getLocalStudentSubmissions();
      const profileCount = Math.max(0, Number(currentUser?.examResults?.[exam.id]?.attemptsCount) || 0);
      const baseFallback = Math.max(1, Number(exam.maxAttempts) || 1);

      try {
        const headers = await getClientAuthHeaders();
        if (!headers.Authorization) {
          if (!active) return;
          // Fail closed: never open an exam without verifying attempts against the server
          setTimerActive(false);
          setAttemptsLoadError('تعذر التحقق من جلسة الدخول الحالية. يرجى تحديث الصفحة أو تسجيل الدخول مرة أخرى.');
          return;
        }

        const res = await fetch(
          `/api/exams/${encodeURIComponent(exam.id)}/attempts?courseId=${encodeURIComponent(exam.courseId || '')}`,
          { headers, signal: AbortSignal.timeout(10000) }
        );
        const data = await res.json().catch(() => null);
        if (!active) return;

        if (!res.ok || !data?.success) {
          // Fail closed so a student can never bypass attempt limits on a server error
          setTimerActive(false);
          setAttemptsLoadError(data?.error || 'تعذر التحقق من عدد محاولاتك المتاحة من الخادم. يرجى المحاولة مرة أخرى.');
          return;
        }

        const serverSubs: StudentExamSubmission[] = Array.isArray(data.submissions) ? data.submissions : [];
        if (serverSubs.length > 0) {
          const existing = getSavedSubmissions();
          const map = new Map<string, StudentExamSubmission>();
          existing.forEach((s) => map.set(String(s.submissionId || (s as any).id), s));
          serverSubs.forEach((s) => map.set(String(s.submissionId || (s as any).id), s));
          saveSubmissions(Array.from(map.values()), { localOnly: true });
        }

        const base = Math.max(1, Number(data.baseMaxAttempts ?? exam.maxAttempts) || 1);
        const extra = Math.max(0, Number(data.extraAttempts) || 0);
        const effective = base + extra;
        const pendingLocalCount = localSubs.filter((s) => s.status === 'pending_sync').length;
        const used = Math.max(serverSubs.length, Number(data.attemptsUsed) || 0, pendingLocalCount, profileCount);
        const exhausted = !isStaff && used >= effective;

        setAttemptInfo({
          baseMaxAttempts: base,
          extraAttempts: extra,
          effectiveMaxAttempts: effective,
          attemptsUsed: used,
          submissions: serverSubs.length > 0 ? serverSubs : localSubs,
          hydratedFromServer: true,
        });

        if (!hasSubmittedThisSessionRef.current) {
          if (isReviewOnly || exhausted) {
            setTimerActive(false);
            const latest =
              (data.latestSubmission as StudentExamSubmission | null) ||
              serverSubs[serverSubs.length - 1] ||
              localSubs[localSubs.length - 1] ||
              null;
            loadSubmissionIntoView(latest);
          } else {
            loadSubmissionIntoView(null);
            setSecondsRemaining(totalSeconds);
            setTimerActive(true);
          }
        }
      } catch {
        if (!active) return;
        setTimerActive(false);
        setAttemptsLoadError('تعذر الاتصال بالخادم للتحقق من عدد محاولاتك المتاحة.');
      } finally {
        if (active) setIsLoadingAttempts(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [exam.id, exam.courseId, exam.maxAttempts, currentUser?.id, isReviewOnly, isStaff, totalSeconds, reloadNonce, getLocalStudentSubmissions, loadSubmissionIntoView]);

  // Fetch model solutions for staff/review after submission
  useEffect(() => {
    if (!submission || submission.status === 'pending_sync') return;
    if (!isStaff && hasExhaustedAttempts) return;
    const rawQuestions = Array.isArray(exam.questions) ? exam.questions : [];
    const needsSolutions = rawQuestions.some((q, idx) => {
      const qId = String(q.id || `q_${idx}`);
      const sol = revealedSolutions[qId] || revealedSolutions[q.id];
      return q.correctOptionIndex === undefined && sol?.correctOptionIndex === undefined && !q.modelAnswer && !sol?.modelAnswer;
    });
    if (!needsSolutions) return;
    let active = true;
    (async () => {
      try {
        const headers = await getClientAuthHeaders();
        const res = await fetch(
          `/api/exams/${encodeURIComponent(exam.id)}/review-solutions?courseId=${encodeURIComponent(exam.courseId || '')}`,
          { headers, signal: AbortSignal.timeout(12000) }
        );
        if (res.ok && active) {
          const data = await res.json();
          if (data?.questionSolutions) {
            setRevealedSolutions((prev) => ({ ...prev, ...data.questionSolutions }));
          }
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, [submission?.submissionId, submission?.examId, submission?.status, exam.id, exam.courseId, isStaff, hasExhaustedAttempts]);

  // Anti-cheat visibility detection
  useEffect(() => {
    if (isStaff || isReviewMode || isLoadingAttempts || Boolean(attemptsLoadError) || hasExhaustedAttempts || submission) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setTabSwitchesCount((prev) => {
          const next = prev + 1;
          if (next >= 3) {
            setAutoSubmittedByAntiCheat(true);
            setAntiCheatWarning('تم رصد مغادرة شاشة الامتحان 3 مرات؛ سيتم تسليم الامتحان تلقائياً.');
          } else {
            setAntiCheatWarning(
              `تحذير (${next}/3): يُمنع مغادرة تبويب الامتحان أثناء الحل. عند التحذير الثالث يُسلَّم الامتحان تلقائياً.`
            );
          }
          return next;
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isStaff, isReviewMode, isLoadingAttempts, attemptsLoadError, hasExhaustedAttempts, submission]);

  // Format MM:SS (or HH:MM:SS when >= 1 hour)
  const formatTime = (secs: number) => {
    const safe = Math.max(0, Math.floor(secs));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const remainder = safe % 60;
    if (hrs > 0) {
      return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
  };

  // Submit Exam (strict server-side grading & attempt enforcement)
  const handleSubmit = async () => {
    if (submission || isSubmitting || isSubmittingRef.current) return;
    if (!isStaff && hasExhaustedAttempts) return;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setShowSubmitConfirm(false);
    setSubmitError(null);

    let totalScore = 0;
    let maxScore = 0;
    const essayGrades: Record<string, EssayGradingResult> = {};
    const rawQuestions = Array.isArray(exam.questions) ? exam.questions : [];
    const hasEssayQuestions = rawQuestions.some((q) => !isMcqQuestion(q));

    rawQuestions.forEach((q, idx) => {
      const qMarks = Number(q.marks) > 0 ? Number(q.marks) : 10;
      maxScore += qMarks;
      if (!isMcqQuestion(q)) {
        const qId = String(q.id || `q_${idx}`);
        essayGrades[qId] = {
          questionId: qId,
          awardedMarks: 0,
          maxMarks: qMarks,
          feedback: 'قيد التصحيح والمراجعة من قِبل المعلمة.',
          strengths: [],
          missingPoints: [],
          improvementTip: 'ستظهر درجتك فور اعتماد التصحيح.',
          ...(q.modelAnswerImage ? { modelAnswerImage: q.modelAnswerImage } : {}),
        };
      }
    });

    const submissionStatus: 'under_review' | 'graded' = hasEssayQuestions ? 'under_review' : 'graded';
    let calculatedPercentage = 0;
    let passed = false;

    const exitTimestamp = new Date();
    const dayName = exitTimestamp.toLocaleDateString('ar-EG', { weekday: 'long' });
    const dateStr = exitTimestamp.toLocaleDateString('ar-EG', { year: 'numeric', month: 'numeric', day: 'numeric' });
    const timeStr = exitTimestamp.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const formattedExitTime = `${dayName} ${dateStr} - الساعة ${timeStr}`;

    const exactElapsedSecs = Math.max(
      1,
      Math.round((exitTimestamp.getTime() - entryTimestamp.getTime()) / 1000) || (totalSeconds - secondsRemaining)
    );
    const formattedDuration = formatDetailedExamDuration(exactElapsedSecs);

    const studentId = currentUser?.id || `student_${Date.now()}`;
    const studentName = currentUser?.name || 'طالب';
    const studentPhone = currentUser?.phone || '';
    const parentPhone = currentUser?.parentPhone || currentUser?.fatherPhone || currentUser?.motherPhone || '';
    const studentSchoolYear = currentUser?.schoolYear || 'الصف الأول الثانوي';

    const payload = {
      examId: exam.id,
      courseId: exam.courseId || '',
      courseTitle: courseTitle || '',
      lessonTitle: exam.lessonTitle || '',
      examTitle: exam.title || '',
      studentId,
      studentName,
      studentPhone,
      parentPhone,
      studentSchoolYear,
      startedAt: formattedStartTime,
      submittedAtFormatted: formattedExitTime,
      durationTakenFormatted: formattedDuration,
      durationMinutes: exam.durationMinutes || 30,
      mcqAnswers,
      essayAnswers,
      essayAnswerImages: essayImages,
      essayAnswerAudio: essayAudio,
      essayAnswerTranscripts: essayAnswers,
      status: submissionStatus,
      hasEssayQuestions,
      attemptNumber: currentAttemptNumber,
      priorAttemptsCount,
      maxAttempts,
      durationTakenSeconds: exactElapsedSecs,
      passingPercentage: exam.passingPercentage || 60,
    };

    let finalSubmission: StudentExamSubmission;
    let serverAttemptMeta: {
      attemptsUsed?: number;
      baseMaxAttempts?: number;
      extraAttempts?: number;
      effectiveMaxAttempts?: number;
      alreadySubmitted?: boolean;
      isPreview?: boolean;
    } = {};

    try {
      const authHeaders = await Promise.race([
        getClientAuthHeaders({ 'Content-Type': 'application/json' }).catch(() => ({ 'Content-Type': 'application/json' })),
        new Promise<Record<string, string>>((resolve) => setTimeout(() => resolve({ 'Content-Type': 'application/json' }), 2500)),
      ]);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      const res = await fetch('/api/exams/submit', {
        method: 'POST',
        signal: controller.signal,
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      clearTimeout(timeoutId);

      const resData = await res.json().catch(() => ({}));

      if (resData?.attemptsExhausted || resData?.alreadySubmitted) {
        serverAttemptMeta = {
          attemptsUsed: resData.attemptsUsed ?? resData.attemptNumber ?? maxAttempts,
          baseMaxAttempts: resData.baseMaxAttempts,
          extraAttempts: resData.extraAttempts,
          effectiveMaxAttempts: resData.effectiveMaxAttempts ?? resData.maxAttempts,
          alreadySubmitted: true,
        };
        finalSubmission = resData.submission && Object.keys(resData.submission).length > 0
          ? {
              ...resData.submission,
              isSubmitted: true,
              status: resData.submission.status || 'graded',
              totalScore: resData.submission.totalScore ?? resData.totalScore ?? 0,
              maxScore: resData.submission.maxScore ?? resData.maxScore ?? maxScore,
              percentage: resData.submission.percentage ?? resData.percentage ?? 0,
            }
          : {
              submissionId: `locked_${exam.id}_${Date.now()}`,
              examId: exam.id,
              courseId: exam.courseId || '',
              courseTitle: courseTitle || '',
              lessonTitle: exam.lessonTitle || '',
              examTitle: exam.title || '',
              studentId,
              studentName,
              studentPhone,
              parentPhone,
              studentSchoolYear,
              mcqAnswers: {},
              essayAnswers: {},
              isSubmitted: true,
              status: 'graded',
              totalScore: resData.totalScore ?? 0,
              maxScore: resData.maxScore ?? maxScore,
              percentage: resData.percentage ?? 0,
              passed: Boolean(resData.passed),
              essayGrades: {},
              startedAt: formattedStartTime,
              submittedAt: formattedExitTime,
              durationMinutes: exam.durationMinutes || 30,
              durationTakenSeconds: exactElapsedSecs,
              durationTakenFormatted: formattedDuration,
            };
        totalScore = finalSubmission.totalScore ?? 0;
        maxScore = finalSubmission.maxScore || maxScore;
        calculatedPercentage = finalSubmission.percentage ?? 0;
        passed = Boolean(finalSubmission.passed);
      } else if (res.ok && resData?.submission) {
        serverAttemptMeta = {
          attemptsUsed: resData.attemptsUsed ?? resData.attemptNumber,
          baseMaxAttempts: resData.baseMaxAttempts,
          extraAttempts: resData.extraAttempts,
          effectiveMaxAttempts: resData.effectiveMaxAttempts ?? resData.maxAttempts,
          alreadySubmitted: false,
          isPreview: Boolean(resData.isPreview || isStaff),
        };
        if (resData?.questionSolutions) {
          setRevealedSolutions((prev) => ({ ...prev, ...resData.questionSolutions }));
        }
        finalSubmission = {
          ...resData.submission,
          status: resData.submission.status || submissionStatus,
          startedAt: resData.submission.startedAt || formattedStartTime,
          submittedAt: resData.submission.submittedAt || formattedExitTime,
          durationMinutes: exam.durationMinutes || 30,
          durationTakenSeconds: resData.submission.durationTakenSeconds ?? exactElapsedSecs,
          durationTakenFormatted: resData.submission.durationTakenFormatted || formattedDuration,
          tabSwitchesCount,
          autoSubmittedByAntiCheat,
        };
        if (resData.totalScore !== undefined && resData.maxScore > 0) {
          totalScore = resData.totalScore;
          maxScore = resData.maxScore;
          calculatedPercentage = Math.round((totalScore / maxScore) * 100);
          passed = finalSubmission.status === 'under_review' ? false : (resData.passed ?? calculatedPercentage >= (exam.passingPercentage || 60));
        } else if (finalSubmission.maxScore > 0) {
          totalScore = finalSubmission.totalScore ?? 0;
          maxScore = finalSubmission.maxScore;
          calculatedPercentage = finalSubmission.percentage ?? Math.round((totalScore / maxScore) * 100);
          passed = Boolean(finalSubmission.passed);
        }
      } else if (res.status >= 400 && res.status < 500) {
        // Explicit client/auth rejection: do NOT store a phantom pending_sync attempt
        setSubmitError(resData?.error || 'تعذر تسليم الامتحان. يرجى التحقق من جلسة الدخول والمحاولة مرة أخرى.');
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      } else {
        throw new Error(resData?.error || 'Server submission error');
      }
    } catch {
      const fallbackId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      finalSubmission = {
        submissionId: fallbackId,
        examId: exam.id,
        courseId: exam.courseId || '',
        courseTitle: courseTitle || '',
        lessonTitle: exam.lessonTitle || '',
        examTitle: exam.title || '',
        studentId,
        studentName,
        studentPhone,
        parentPhone,
        studentSchoolYear,
        mcqAnswers: { ...mcqAnswers },
        essayAnswers: { ...essayAnswers },
        essayAnswerImages: { ...essayImages },
        isSubmitted: true,
        status: 'pending_sync',
        offlineNotice: 'تم حفظ إجاباتك بأمان على جهازك، وستظهر نتيجتك فور عودة الإنترنت تلقائياً والتحقق من الخادم.',
        totalScore: 0,
        maxScore,
        percentage: 0,
        passed: false,
        essayGrades,
        startedAt: formattedStartTime,
        submittedAt: formattedExitTime,
        durationMinutes: exam.durationMinutes || 30,
        durationTakenSeconds: exactElapsedSecs,
        durationTakenFormatted: formattedDuration,
        tabSwitchesCount,
        autoSubmittedByAntiCheat,
      };
      try {
        const rawQueue = localStorage.getItem('al_motafalsifa_pending_sync_queue');
        const queue = rawQueue ? JSON.parse(rawQueue) : {};
        queue[exam.id] = payload;
        localStorage.setItem('al_motafalsifa_pending_sync_queue', JSON.stringify(queue));
      } catch {}
    }

    hasSubmittedThisSessionRef.current = true;
    const isDryRunPreview = Boolean(isStaff || serverAttemptMeta.isPreview);

    if (isDryRunPreview) {
      setSubmission(finalSubmission);
      setTimerActive(false);
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const currentSubs = getSavedSubmissions();
    const finalId = finalSubmission.submissionId || (finalSubmission as any).id;
    saveSubmissions([
      finalSubmission,
      ...currentSubs.filter((s) => (s.submissionId || (s as any).id) !== finalId),
    ], { localOnly: true });

    const nextBase = Math.max(1, Number(serverAttemptMeta.baseMaxAttempts ?? attemptInfo.baseMaxAttempts));
    const nextExtra = Math.max(0, Number(serverAttemptMeta.extraAttempts ?? attemptInfo.extraAttempts));
    const nextEffective = nextBase + nextExtra;
    const nextAttemptsUsed = serverAttemptMeta.alreadySubmitted
      ? Math.max(priorAttemptsCount, nextEffective, Number(serverAttemptMeta.attemptsUsed ?? priorAttemptsCount))
      : Math.max(priorAttemptsCount + 1, Number(serverAttemptMeta.attemptsUsed ?? (priorAttemptsCount + 1)));

    setAttemptInfo((prev) => {
      const merged = [
        ...prev.submissions.filter((s) => String(s.submissionId || (s as any).id) !== String(finalId)),
        finalSubmission,
      ].sort((a, b) => (Number(a.attemptNumber) || 0) - (Number(b.attemptNumber) || 0));
      return {
        baseMaxAttempts: nextBase,
        extraAttempts: nextExtra,
        effectiveMaxAttempts: nextEffective,
        attemptsUsed: Math.max(merged.length, nextAttemptsUsed),
        submissions: merged,
        hydratedFromServer: finalSubmission.status !== 'pending_sync' ? true : prev.hydratedFromServer,
      };
    });

    if (serverAttemptMeta.alreadySubmitted && finalSubmission.mcqAnswers) {
      loadSubmissionIntoView(finalSubmission);
    } else {
      setSubmission(finalSubmission);
    }
    setTimerActive(false);

    if (passed && finalSubmission.status !== 'pending_sync' && !serverAttemptMeta.alreadySubmitted) {
      try {
        confetti({ particleCount: 100, spread: 75, origin: { y: 0.6 } });
      } catch {}
    }

    if (finalSubmission.status !== 'pending_sync') {
      onExamCompleted(exam.id, totalScore, maxScore, calculatedPercentage, passed, {
        startedAt: finalSubmission.startedAt || formattedStartTime,
        submittedAt: finalSubmission.submittedAt || formattedExitTime,
        durationTakenSeconds: finalSubmission.durationTakenSeconds ?? exactElapsedSecs,
        durationTakenFormatted: finalSubmission.durationTakenFormatted || formattedDuration,
        status: finalSubmission.status || submissionStatus,
        attemptsCount: nextAttemptsUsed,
        extraAttempts: nextExtra,
        effectiveMaxAttempts: nextEffective,
      });
    } else {
      onExamCompleted(exam.id, 0, maxScore, 0, false, {
        startedAt: formattedStartTime,
        submittedAt: formattedExitTime,
        durationTakenSeconds: exactElapsedSecs,
        durationTakenFormatted: formattedDuration,
        status: 'pending_sync',
        attemptsCount: nextAttemptsUsed,
      });
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;

  // Auto-submit on anti-cheat limit
  useEffect(() => {
    if (autoSubmittedByAntiCheat && !submission && !isSubmitting && !isLoadingAttempts && !hasExhaustedAttempts) {
      handleSubmitRef.current();
    }
  }, [autoSubmittedByAntiCheat, submission, isSubmitting, isLoadingAttempts, hasExhaustedAttempts]);

  // Stable countdown interval
  useEffect(() => {
    if (!timerActive || isLoadingAttempts || Boolean(attemptsLoadError) || hasExhaustedAttempts || submission) return;

    const interval = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTimerActive(false);
          handleSubmitRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [timerActive, isLoadingAttempts, attemptsLoadError, hasExhaustedAttempts, submission]);

  // Sync pending offline submission
  const handleSyncPendingSubmission = async () => {
    if (isSyncing || !submission || submission.status !== 'pending_sync') return;
    setIsSyncing(true);
    setSyncFeedback(null);
    try {
      const rawQueue = localStorage.getItem('al_motafalsifa_pending_sync_queue');
      const queue = rawQueue ? JSON.parse(rawQueue) : {};
      const pendingPayload = queue[exam.id];

      if (!pendingPayload) {
        setSyncFeedback('لا توجد بيانات معلقة للمزامنة.');
        return;
      }

      const authHeaders = await Promise.race([
        getClientAuthHeaders({ 'Content-Type': 'application/json' }).catch(() => ({ 'Content-Type': 'application/json' })),
        new Promise<Record<string, string>>((resolve) => setTimeout(() => resolve({ 'Content-Type': 'application/json' }), 2500)),
      ]);

      const res = await fetch('/api/exams/submit', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(pendingPayload),
        signal: AbortSignal.timeout(12000),
      });

      const resData = await res.json().catch(() => ({}));
      if (resData?.attemptsExhausted || resData?.alreadySubmitted || (res.ok && resData?.submission)) {
        const syncedSub: StudentExamSubmission = {
          ...(resData.submission || {}),
          submissionId: resData.submission?.submissionId || submission.submissionId,
          examId: exam.id,
          status: resData.submission?.status || 'graded',
          totalScore: resData.submission?.totalScore ?? resData.totalScore ?? 0,
          maxScore: resData.submission?.maxScore ?? resData.maxScore ?? 100,
          percentage: resData.submission?.percentage ?? resData.percentage ?? 0,
          isSubmitted: true,
        };
        delete queue[exam.id];
        localStorage.setItem('al_motafalsifa_pending_sync_queue', JSON.stringify(queue));

        setSubmission(syncedSub);
        const currentSubs = getSavedSubmissions();
        const syncedId = String(syncedSub.submissionId || (syncedSub as any).id);
        const mergedLocal = [
          syncedSub,
          ...currentSubs.filter(
            (s) =>
              String(s.submissionId || (s as any).id) !== String(submission.submissionId) &&
              String(s.submissionId || (s as any).id) !== syncedId
          ),
        ];
        saveSubmissions(mergedLocal, { localOnly: true });

        const nextBase = Math.max(1, Number(resData.baseMaxAttempts ?? attemptInfo.baseMaxAttempts));
        const nextExtra = Math.max(0, Number(resData.extraAttempts ?? attemptInfo.extraAttempts));
        const nextEffective = nextBase + nextExtra;
        const nextUsed = Math.max(Number(resData.attemptsUsed ?? priorAttemptsCount) || 1, resData.attemptsExhausted ? nextEffective : 1);
        setAttemptInfo((prev) => ({
          baseMaxAttempts: nextBase,
          extraAttempts: nextExtra,
          effectiveMaxAttempts: nextEffective,
          attemptsUsed: nextUsed,
          submissions: [
            ...prev.submissions.filter(
              (s) =>
                String(s.submissionId || (s as any).id) !== String(submission.submissionId) &&
                String(s.submissionId || (s as any).id) !== syncedId
            ),
            syncedSub,
          ],
          hydratedFromServer: true,
        }));

        const score = resData.totalScore ?? syncedSub.totalScore ?? 0;
        const max = resData.maxScore || syncedSub.maxScore || 100;
        const pct = Math.round((score / max) * 100);
        const isPass = syncedSub.status === 'under_review' ? false : (resData.passed ?? pct >= (exam.passingPercentage || 60));

        if (!isStaff && !resData.isPreview) {
          onExamCompleted(exam.id, score, max, pct, isPass, {
            startedAt: syncedSub.startedAt,
            submittedAt: syncedSub.submittedAt,
            durationTakenSeconds: syncedSub.durationTakenSeconds,
            durationTakenFormatted: syncedSub.durationTakenFormatted,
            status: syncedSub.status,
            attemptsCount: nextUsed,
            extraAttempts: nextExtra,
            effectiveMaxAttempts: nextEffective,
          });
        }
      } else {
        setSyncFeedback(resData?.error || 'تعذر الاتصال بالخادم حالياً. يرجى المحاولة بعد قليل.');
      }
    } catch {
      setSyncFeedback('تعذر الاتصال بالخادم حالياً. يرجى التحقق من اتصال الإنترنت.');
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    const handleOnline = () => {
      if (submission && submission.status === 'pending_sync') {
        handleSyncPendingSubmission();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [submission]);

  // Essay image upload
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, questionId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingQuestions((prev) => ({ ...prev, [questionId]: true }));
    getClientAuthHeaders()
      .then((headers) => uploadOptimizedImage(file, 'exam_essays', 1100, 0.7, headers))
      .then((uploaded) => {
        if (uploaded) setEssayImages((prev) => ({ ...prev, [questionId]: uploaded }));
      })
      .catch(() =>
        compressImageFile(file, 1100, 0.7).then((compressed) => {
          if (compressed) setEssayImages((prev) => ({ ...prev, [questionId]: compressed }));
        })
      )
      .finally(() => {
        setCompressingQuestions((prev) => ({ ...prev, [questionId]: false }));
      });
  };

  // Essay voice recording / dictation
  const toggleVoiceAnswer = async (questionId: string) => {
    if (recordingQuestionId === questionId) {
      recorderRef.current?.stop();
      (window as any).__motafalsifaRecognition?.stop?.();
      setRecordingQuestionId(null);
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.lang = 'ar-EG';
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.onresult = (event: any) => {
          const transcript = Array.from(event.results as ArrayLike<any>)
            .map((result: any) => result[0].transcript)
            .join(' ');
          setEssayAnswers((prev) => ({ ...prev, [questionId]: `${prev[questionId] || ''} ${transcript}`.trim() }));
        };
        recognition.onend = () => setRecordingQuestionId(null);
        recognition.start();
        (window as any).__motafalsifaRecognition = recognition;
      } catch {}
    }
    try {
      const stream = await navigator.mediaDevices?.getUserMedia({ audio: true });
      if (stream && typeof MediaRecorder !== 'undefined') {
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.ondataavailable = (event) => audioChunksRef.current.push(event.data);
        recorder.onstop = () => {
          const reader = new FileReader();
          reader.onloadend = () => setEssayAudio((prev) => ({ ...prev, [questionId]: String(reader.result || '') }));
          reader.readAsDataURL(new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
          stream.getTracks().forEach((track) => track.stop());
        };
        recorderRef.current = recorder;
        recorder.start();
      }
    } catch {}
    setRecordingQuestionId(questionId);
  };

  const handleCopySolutions = () => {
    const rawQuestions = Array.isArray(exam.questions) ? exam.questions : [];
    const text = `
=== نموذج الإجابات الرسمية ===
الكورس: ${courseTitle}
الامتحان: ${exam.title}
${rawQuestions
  .map((q, idx) => {
    const qId = String(q.id || `q_${idx}`);
    const sol = revealedSolutions[qId] || revealedSolutions[q.id] || {};
    const mAnswer = q.modelAnswer || sol.modelAnswer || 'غير متاح';
    return `[السؤال ${idx + 1}]: ${q.questionText}\nالإجابة النموذجية: ${mAnswer}`;
  })
  .join('\n\n')}
    `.trim();
    navigator.clipboard.writeText(text);
    setCopiedSolution(true);
    setTimeout(() => setCopiedSolution(false), 2500);
  };

  const isQuestionAnswered = (q: ExamQuestion, qId: string): boolean => {
    if (isMcqQuestion(q)) {
      const val = mcqAnswers[qId] ?? mcqAnswers[q.id];
      return val !== undefined && val !== null;
    }
    const txt = String(essayAnswers[qId] ?? essayAnswers[q.id] ?? '').trim();
    return Boolean(txt || essayImages[qId] || essayImages[q.id] || essayAudio[qId] || essayAudio[q.id]);
  };

  const totalQuestions = randomizedQuestions.length;
  const answeredCount = randomizedQuestions.filter(({ q, qId }) => isQuestionAnswered(q, qId)).length;
  const unansweredCount = Math.max(0, totalQuestions - answeredCount);
  const flaggedCount = Object.values(flaggedQuestions).filter(Boolean).length;
  const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  const showTemporaryToast = (type: 'saved' | 'empty', text: string) => {
    setSaveToast({ type, text });
    window.setTimeout(() => {
      setSaveToast((curr) => (curr?.text === text ? null : curr));
    }, 1800);
  };

  const savedSummaryResult = currentUser?.examResults?.[exam.id];
  const headerSubtitle = exam.lessonTitle || currentUser?.schoolYear || courseTitle || '';

  // 1. Unauthenticated fallback
  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 shadow-xs space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-extrabold text-[#151515] dark:text-white">يجب تسجيل الدخول أولاً</h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            سجّل الدخول بحسابك لبدء الامتحان وحفظ درجتك ومحاولاتك.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-6 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-extrabold text-sm cursor-pointer transition-colors"
          >
            تسجيل الدخول
          </button>
        </div>
      </div>
    );
  }

  // 2. Loading attempts from server
  if (isLoadingAttempts) {
    return (
      <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-4 font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="w-14 h-14 rounded-2xl bg-[#E31B23]/10 flex items-center justify-center mx-auto">
          <Loader2 className="w-7 h-7 text-[#E31B23] animate-spin" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-extrabold text-[#151515] dark:text-white">
            جاري تجهيز الامتحان والتحقق من المحاولات...
          </h3>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
            يتم التحقق من سجل محاولاتك من قاعدة البيانات.
          </p>
        </div>
      </div>
    );
  }

  // 3. Server check failed (fail-closed)
  if (attemptsLoadError) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 shadow-xs space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-extrabold text-[#151515] dark:text-white">تعذر فتح الامتحان حالياً</h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">{attemptsLoadError}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-extrabold text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة التحقق</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0D0D0F] text-neutral-800 dark:text-neutral-200 font-bold text-xs sm:text-sm cursor-pointer"
            >
              العودة إلى الكورس
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Pending offline sync (attempt locked locally awaiting server sync)
  if (submission && submission.status === 'pending_sync') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="bg-white dark:bg-[#16161A] border border-amber-300 dark:border-amber-500/40 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <WifiOff className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1.5">
              <CloudOff className="w-4 h-4" />
              <span>تم حفظ الإجابات محلياً بانتظار المزامنة</span>
            </p>
            <h2 className="text-xl font-extrabold text-[#151515] dark:text-white">
              تم تسجيل محاولتك بأمان على جهازك
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
              ستظهر نتيجتك فور عودة الاتصال بالإنترنت ومزامنة الإجابات مع الخادم.
            </p>
          </div>
          {syncFeedback && (
            <p className="text-xs font-bold text-[#E31B23] dark:text-[#E31B23]">{syncFeedback}</p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleSyncPendingSubmission}
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-neutral-950 font-extrabold text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{isSyncing ? 'جاري المزامنة...' : 'مزامنة النتيجة الآن'}</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0D0D0F] text-neutral-800 dark:text-neutral-200 font-bold text-sm cursor-pointer"
            >
              العودة إلى الكورس
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5. Permanently locked for students once attempts are exhausted — previous grade ONLY, NO retake button, NO exam questions
  if (!isStaff && hasExhaustedAttempts) {
    const latestGrade = submission
      ? {
          score: submission.totalScore ?? 0,
          maxScore: submission.maxScore ?? 100,
          percentage: submission.percentage ?? 0,
          passed: Boolean(submission.passed || (submission.status !== 'under_review' && (submission.percentage ?? 0) >= (exam.passingPercentage || 60))),
          status: submission.status,
          submittedAt: submission.submittedAt,
          durationTakenSeconds: submission.durationTakenSeconds,
          durationTakenFormatted: submission.durationTakenFormatted,
        }
      : savedSummaryResult
      ? {
          score: savedSummaryResult.score ?? 0,
          maxScore: savedSummaryResult.maxScore ?? 100,
          percentage: savedSummaryResult.percentage ?? 0,
          passed: Boolean(savedSummaryResult.passed),
          status: savedSummaryResult.status,
          submittedAt: savedSummaryResult.submittedAt || savedSummaryResult.completedAt,
          durationTakenSeconds: savedSummaryResult.durationTakenSeconds,
          durationTakenFormatted: savedSummaryResult.durationTakenFormatted,
        }
      : null;

    return (
      <div className="max-w-xl mx-auto px-4 py-12 sm:py-16 font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-7 sm:p-10 shadow-xs text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
              {exam.title}{headerSubtitle ? ` — ${headerSubtitle}` : ''}
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#151515] dark:text-white leading-snug">
              لقد استنفدت جميع محاولاتك المتاحة لهذا الامتحان
            </h2>
            <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400 tabular-nums">
              المحاولات المستخدمة: {priorAttemptsCount} من {maxAttempts}
            </p>
          </div>

          {latestGrade && (
            <div className="p-5 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-3">
              <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 block">
                درجتك السابقة المسجلة
              </span>
              {latestGrade.status === 'under_review' ? (
                <div className="space-y-1">
                  <p className="text-lg font-extrabold text-amber-600 dark:text-amber-400">
                    الأسئلة المقالية قيد التصحيح
                  </p>
                  <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200 tabular-nums">
                    درجة الاختياري المبدئية: {latestGrade.score} / {latestGrade.maxScore}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-3xl font-black text-[#151515] dark:text-white tabular-nums">
                    {latestGrade.score} / {latestGrade.maxScore}
                    <span className="text-lg font-extrabold text-neutral-500 dark:text-neutral-400 mr-2">
                      ({latestGrade.percentage}%)
                    </span>
                  </p>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full ${
                      latestGrade.passed
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-[#E31B23]/10 text-[#B5121B] dark:bg-[#E31B23]/15 dark:text-[#FFFFFF]'
                    }`}
                  >
                    {latestGrade.passed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                    <span>{latestGrade.passed ? 'تم الاجتياز بنجاح' : 'لم يتم الاجتياز'}</span>
                  </span>
                </div>
              )}
              {(latestGrade.submittedAt || latestGrade.durationTakenSeconds || latestGrade.durationTakenFormatted) && (
                <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                  {latestGrade.submittedAt && (
                    <span>تاريخ التسليم: {formatDetailedSubmissionDate(latestGrade.submittedAt)}</span>
                  )}
                  {(latestGrade.durationTakenSeconds || latestGrade.durationTakenFormatted) && (
                    <span>
                      المدة: {formatDetailedExamDuration(latestGrade.durationTakenSeconds, latestGrade.durationTakenFormatted)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {priorSubmissions.length > 1 && (
            <div className="text-right space-y-2">
              <p className="text-xs font-extrabold text-neutral-600 dark:text-neutral-300">
                سجل درجاتك السابقة ({priorSubmissions.length}):
              </p>
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden bg-neutral-50/60 dark:bg-[#0D0D0F]">
                {[...priorSubmissions]
                  .sort((a, b) => {
                    const ta = Date.parse(String(a.submittedAtIso || a.createdAt || a.submittedAt || '')) || 0;
                    const tb = Date.parse(String(b.submittedAtIso || b.createdAt || b.submittedAt || '')) || 0;
                    if (tb !== ta) return tb - ta;
                    return (Number(b.attemptNumber) || 0) - (Number(a.attemptNumber) || 0);
                  })
                  .map((sub, idx, arr) => (
                  <div
                    key={String(sub.submissionId || (sub as any).id || idx)}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-neutral-800 dark:text-neutral-200 block">
                        المحاولة #{sub.attemptNumber || arr.length - idx}
                      </span>
                      {(sub.submittedAtIso || sub.createdAt || sub.submittedAt) && (
                        <span className="text-[10px] text-neutral-500 dark:text-neutral-400 block truncate">
                          {formatDetailedSubmissionDate(sub.submittedAtIso || sub.createdAt || sub.submittedAt)}
                        </span>
                      )}
                    </div>
                    <span className="font-extrabold text-neutral-900 dark:text-white tabular-nums shrink-0">
                      {sub.status === 'under_review'
                        ? 'قيد التصحيح'
                        : `${sub.totalScore ?? 0} / ${sub.maxScore ?? 100} (${sub.percentage ?? 0}%)`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200 bg-[#E31B23]/10 dark:bg-[#E31B23]/10 border border-[#E31B23]/20 dark:border-[#E31B23]/30 rounded-xl px-4 py-3">
            لطلب محاولة إضافية يرجى التواصل مع الدعم الفني أو المعلمة
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {latestGrade && latestGrade.status !== 'under_review' && latestGrade.passed && (
              <button
                type="button"
                onClick={() => setShowCertificateModal(true)}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-neutral-950 font-extrabold text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Award className="w-4 h-4" />
                <span>شهادة التقدير (PDF)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="px-6 py-2.5 rounded-xl bg-[#151515] hover:bg-neutral-800 dark:bg-white dark:text-[#151515] dark:hover:bg-neutral-200 text-white font-extrabold text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى الكورس</span>
            </button>
          </div>
        </div>

        {latestGrade && (
          <CertificateModal
            isOpen={showCertificateModal}
            onClose={() => setShowCertificateModal(false)}
            studentName={currentUser?.name || submission?.studentName || 'طالب متفوق'}
            studentGrade={currentUser?.grade || currentUser?.schoolYear || submission?.studentSchoolYear}
            courseTitle={courseTitle}
            examTitle={exam.title}
            scorePercentage={latestGrade.percentage}
            scoreText={`${latestGrade.score} / ${latestGrade.maxScore}`}
            issuedDate={latestGrade.submittedAt || ''}
          />
        )}
      </div>
    );
  }

  // 6. Submitted result view (when student still has remaining attempts or staff preview / review mode) — NO retake button!
  if (submission) {
    const isUnderReview = submission.status === 'under_review';
    const isPassed = !isUnderReview && (submission.percentage ?? 0) >= (exam.passingPercentage || 60);
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent border border-amber-300/60 dark:border-amber-500/30 rounded-2xl p-5 sm:p-6 space-y-3 text-right shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center font-black">
              ✨
            </span>
            <h3 className="font-black text-sm sm:text-base text-neutral-900 dark:text-white">
              تم تسليم الامتحان بنجاح يا صديقي 😍
            </h3>
          </div>
          <div className="space-y-2 text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed font-bold">
            <p>
              حاليًا امتحانك قيد التصحيح والنتيجة هتظهرلك بعد الانتهاء من تصحيح المقالي متقلقش!
            </p>
            <p className="font-extrabold text-[#E31B23]">
              شكرًا لمجهودك، ونتمنى لك كل التوفيق والنجاح يا بطل! 💪🏻📚
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              ملحوظة يا صديقي ⚠️:- تصحيح المقالي بيستغرق من 24 ساعة لـ 48 ساعة 👀.
            </p>
            <div className="pt-2 border-t border-amber-200/50 dark:border-amber-500/20 space-y-1 text-xs text-neutral-600 dark:text-neutral-300">
              <p className="font-extrabold">
                💡 تقدر تتابع نتائج الواجبات والامتحانات الخاصة بك عن طريق صورة البروفايل هتختار <span className="text-[#E31B23]">حسابي</span> وبعد كدا <span className="text-[#E31B23]">نتائج الواجبات والاختبارات</span> ثم تختار نتائج الاختبارات عشان تتابع نتيجة الامتحان الشامل.
              </p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                لو لقيت أسهم (<span className="font-mono font-black">&lt; &gt;</span>) تحت الجدول تقدر تضغط عليها للتنقل بين الصفحات وعرض باقي النتائج.
              </p>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-black shrink-0 tabular-nums ${
                  isUnderReview
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                    : isPassed
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-[#E31B23]/10 text-[#B5121B] dark:bg-[#E31B23]/20 dark:text-[#FFFFFF]'
                }`}
              >
                {isUnderReview ? <Clock className="w-7 h-7" /> : `${submission.percentage ?? 0}%`}
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400">{exam.title}</p>
                <h2 className="text-xl font-extrabold text-[#151515] dark:text-white">
                  {isUnderReview
                    ? 'تم تسليم الامتحان — المقالي قيد التصحيح'
                    : isPassed
                    ? 'تم اجتياز الامتحان بنجاح'
                    : 'تم تسليم الامتحان وحفظ النتيجة'}
                </h2>
                <p className="text-xs sm:text-sm font-bold text-neutral-600 dark:text-neutral-300 tabular-nums">
                  {isUnderReview
                    ? `درجة الاختياري المبدئية: ${submission.totalScore ?? 0} / ${submission.maxScore ?? 100}`
                    : `الدرجة: ${submission.totalScore ?? 0} من ${submission.maxScore ?? 100}`}
                  {!isStaff && ` · المحاولة ${submission.attemptNumber || priorAttemptsCount} من ${maxAttempts}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {isPassed && (
                <button
                  type="button"
                  onClick={() => setShowCertificateModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-neutral-950 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Award className="w-4 h-4" />
                  <span>شهادة التقدير (PDF)</span>
                </button>
              )}
              {isStaff && (
                <button
                  type="button"
                  onClick={handleCopySolutions}
                  className="px-4 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0D0D0F] text-neutral-800 dark:text-neutral-200 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedSolution ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedSolution ? 'تم النسخ' : 'نسخ الإجابات النموذجية'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-2.5 rounded-xl bg-[#151515] hover:bg-neutral-800 dark:bg-white dark:text-[#151515] text-white font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة إلى الكورس</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-neutral-200 dark:border-neutral-800 text-xs">
            <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-1">
              <span className="text-neutral-500 dark:text-neutral-400 font-bold block">وقت التسليم</span>
              <span className="font-extrabold text-[#151515] dark:text-white block">
                {formatDetailedSubmissionDate(submission.submittedAt)}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-1">
              <span className="text-neutral-500 dark:text-neutral-400 font-bold block">الوقت المستغرق</span>
              <span className="font-extrabold text-[#151515] dark:text-white block tabular-nums">
                {formatDetailedExamDuration(submission.durationTakenSeconds, submission.durationTakenFormatted)}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-1">
              <span className="text-neutral-500 dark:text-neutral-400 font-bold block">الحالة</span>
              <span className="font-extrabold text-[#151515] dark:text-white block">
                {isStaff
                  ? 'معاينة تجريبية للإدارة — لم تُسجَّل كمحاولة'
                  : remainingAttempts > 0
                  ? `متبقي ${remainingAttempts} محاولة من أصل ${maxAttempts}`
                  : 'تم استنفاد المحاولات'}
              </span>
            </div>
          </div>
        </div>

        {/* Staff-only answer key review */}
        {isStaff && randomizedQuestions.length > 0 && (
          <div className="space-y-4">
            <h3 className="text-base font-extrabold text-[#151515] dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#E31B23]" />
              <span>مراجعة الأسئلة والإجابات النموذجية (للإدارة / المعلمة)</span>
            </h3>
            {randomizedQuestions.map(({ q, qId }, idx) => {
              const isMCQ = isMcqQuestion(q);
              const selected = mcqAnswers[qId] ?? mcqAnswers[q.id];
              const sol = revealedSolutions[qId] || revealedSolutions[q.id] || {};
              const correctOpt = q.correctOptionIndex ?? sol.correctOptionIndex;
              const effModel = q.modelAnswer || sol.modelAnswer;
              return (
                <div
                  key={qId}
                  className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-3"
                >
                  <p className="text-sm sm:text-base font-extrabold text-[#151515] dark:text-white">
                    {idx + 1}. {q.questionText}
                  </p>
                  {isMCQ && q.options && (
                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => {
                        const isCorr = correctOpt !== undefined && Number(correctOpt) === oIdx;
                        const isSel = selected !== undefined && Number(selected) === oIdx;
                        return (
                          <div
                            key={oIdx}
                            className={`px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between ${
                              isCorr
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-200'
                                : isSel
                                ? 'bg-[#E31B23]/10 border-[#E31B23]/35 text-[#B5121B] dark:bg-[#E31B23]/15 dark:border-[#E31B23]/40 dark:text-[#FFFFFF]'
                                : 'bg-neutral-50 border-neutral-200 text-neutral-700 dark:bg-[#0D0D0F] dark:border-neutral-800 dark:text-neutral-300'
                            }`}
                          >
                            <span>{ARABIC_OPTION_LETTERS[oIdx] || oIdx + 1}) {opt}</span>
                            {isCorr && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                            {isSel && !isCorr && <XCircle className="w-4 h-4 text-[#E31B23] shrink-0" />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {effModel && (
                    <p className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 bg-neutral-50 dark:bg-[#0D0D0F] p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                      <strong className="text-[#151515] dark:text-white">الإجابة النموذجية: </strong>
                      {effModel}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <CertificateModal
          isOpen={showCertificateModal}
          onClose={() => setShowCertificateModal(false)}
          studentName={currentUser?.name || submission.studentName || 'طالب متفوق'}
          studentGrade={currentUser?.grade || currentUser?.schoolYear || submission.studentSchoolYear}
          courseTitle={courseTitle}
          examTitle={exam.title}
          scorePercentage={submission.percentage ?? 0}
          scoreText={`${submission.totalScore ?? 0} / ${submission.maxScore ?? 100}`}
          issuedDate={submission.submittedAt || ''}
        />
      </div>
    );
  }

  // 7. Empty exam guard
  if (totalQuestions === 0) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center font-['Cairo','Tajawal',sans-serif]" dir="rtl">
        <div className="bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 space-y-4">
          <AlertCircle className="w-9 h-9 text-amber-500 mx-auto" />
          <h3 className="text-lg font-extrabold text-[#151515] dark:text-white">لا توجد أسئلة في هذا الامتحان بعد</h3>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-xl bg-[#E31B23] text-white font-extrabold text-sm cursor-pointer"
          >
            العودة إلى الكورس
          </button>
        </div>
      </div>
    );
  }

  // 8. Active Exam-Taking View (matches the attached reference design)
  const safeIndex = Math.min(Math.max(0, currentQuestionIndex), totalQuestions - 1);
  const activeItem = randomizedQuestions[safeIndex];
  const { q: activeQuestion, qId: activeQId, shuffledOptionIndices } = activeItem;
  const activeIsMCQ = isMcqQuestion(activeQuestion);
  const activeSelectedOption = mcqAnswers[activeQId] ?? mcqAnswers[activeQuestion.id];
  const activeIsFlagged = Boolean(flaggedQuestions[activeQId]);
  const isTimerUrgent = secondsRemaining < 180;

  const handleSaveCurrentAnswer = () => {
    if (isQuestionAnswered(activeQuestion, activeQId)) {
      showTemporaryToast('saved', 'تم حفظ إجابتك لهذا السؤال بنجاح');
    } else {
      showTemporaryToast('empty', 'يرجى اختيار أو كتابة إجابة أولاً قبل الحفظ');
    }
  };

  return (
    <div className="w-full min-h-[calc(100vh-4rem)] bg-[#F3F4F6] dark:bg-[#0D0D0F] font-['Cairo','Tajawal',sans-serif] pb-12" dir="rtl">
      {/* Sticky Exam Sub-Header (3 zones: Right title, Center countdown capsule, Left submit CTA) */}
      <div className="sticky top-0 z-30 w-full bg-white dark:bg-[#16161A] border-b border-neutral-200 dark:border-neutral-800 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 sm:py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 lg:gap-4">
          {/* Right: Exam Title & Lesson / Grade */}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-sm sm:text-base lg:text-lg font-extrabold text-[#151515] dark:text-white truncate">
              {exam.title}
              {headerSubtitle ? ` - ${headerSubtitle}` : ''}
            </h1>
            {isStaff ? (
              <p className="hidden sm:block text-[11px] font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                وضع معاينة الإدارة / المعلمة — لا تُحتسب كمحاولة (يُقفل تلقائياً للطالب بعد {maxAttempts})
              </p>
            ) : (
              <p className="hidden sm:block text-[11px] font-bold text-neutral-500 dark:text-neutral-400 tabular-nums mt-0.5">
                المحاولة {currentAttemptNumber} من {maxAttempts}
                {extraAttempts > 0 ? ` · تشمل +${extraAttempts} محاولة إضافية من الإدارة` : ''}
              </p>
            )}
          </div>

          {/* Center & Left (Side-by-side on mobile, spread cleanly on desktop) */}
          <div className="flex items-center justify-between lg:justify-end gap-2.5 sm:gap-4 shrink-0">
            {/* Center: Countdown Capsule */}
            <div
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl border text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                isTimerUrgent
                  ? 'bg-[#E31B23] border-[#E31B23] text-white'
                  : 'bg-[#E31B23]/10 border-[#E31B23]/20 text-[#B5121B] dark:bg-[#E31B23]/15 dark:border-[#E31B23]/40 dark:text-[#FFFFFF]'
              }`}
              role="timer"
              aria-live="off"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>الوقت المتبقي: {formatTime(secondsRemaining)}</span>
            </div>

            {/* Left: Prominent Red Finish & Submit Button */}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setShowSubmitConfirm(true)}
              className="px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
            >
              <span>{isSubmitting ? 'جاري التسليم...' : 'إنهاء وتسليم الامتحان'}</span>
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowLeft className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 space-y-5">
        {/* Anti-cheat warning (only rendered when triggered) */}
        {antiCheatWarning && (
          <div className="p-3.5 sm:p-4 rounded-xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/35 dark:border-[#E31B23]/50 text-[#B5121B] dark:text-[#FFFFFF] text-xs sm:text-sm font-bold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-5 h-5 text-[#E31B23] shrink-0" />
              <span>{antiCheatWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setAntiCheatWarning(null)}
              className="px-3 py-1 rounded-lg bg-[#E31B23] text-white text-xs font-extrabold cursor-pointer shrink-0"
            >
              فهمت
            </button>
          </div>
        )}

        {submitError && (
          <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-bold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{submitError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSubmitError(null)}
              className="px-3 py-1 rounded-lg bg-amber-500 text-neutral-950 text-xs font-extrabold cursor-pointer shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Two-Column Layout: Question Area (Right, 8 cols) + Question Navigator (Left, 4 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Main Column: Question Card */}
          <section className="lg:col-span-8 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-xs overflow-hidden">
            {/* Card Header */}
            <div className="px-5 sm:px-7 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="px-4 py-1.5 rounded-full bg-[#151515] dark:bg-[#E31B23] text-white text-xs sm:text-sm font-extrabold tabular-nums">
                  السؤال {safeIndex + 1} من {totalQuestions}
                </span>
                <span className="px-3 py-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-xs font-bold">
                  {formatMarksArabic(activeQuestion.marks)}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setFlaggedQuestions((prev) => ({
                    ...prev,
                    [activeQId]: !prev[activeQId],
                  }))
                }
                className={`px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  activeIsFlagged
                    ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/50 dark:text-amber-200'
                    : 'bg-white dark:bg-[#0D0D0F] border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-amber-50/60 dark:hover:bg-amber-500/10'
                }`}
              >
                <Flag
                  className={`w-4 h-4 ${
                    activeIsFlagged ? 'text-amber-500 fill-amber-500' : 'text-amber-500'
                  }`}
                />
                <span>{activeIsFlagged ? 'مميز للمراجعة' : 'تمييز السؤال'}</span>
              </button>
            </div>

            {/* Card Body */}
            <div
              className="p-5 sm:p-8 space-y-6 select-none"
              onCopy={(e) => {
                if (!isStaff) e.preventDefault();
              }}
              onContextMenu={(e) => {
                if (!isStaff) e.preventDefault();
              }}
            >
              {activeQuestion.questionImage && (
                <div className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0D0D0F] max-h-80 flex items-center justify-center">
                  <img
                    src={activeQuestion.questionImage}
                    alt={`صورة السؤال ${safeIndex + 1}`}
                    referrerPolicy="no-referrer"
                    className="max-h-80 object-contain w-full"
                  />
                </div>
              )}

              <h2 className="font-['Cairo','Tajawal',sans-serif] text-lg sm:text-[22px] font-extrabold text-[#151515] dark:text-white leading-[1.7] whitespace-pre-wrap">
                {activeQuestion.questionText}
              </h2>

              {/* MCQ Options (4 wide stacked clickable cards) */}
              {activeIsMCQ && activeQuestion.options && (
                <div className="space-y-3" role="radiogroup" aria-label={`خيارات السؤال ${safeIndex + 1}`}>
                  {(shuffledOptionIndices.length === activeQuestion.options.length
                    ? shuffledOptionIndices
                    : activeQuestion.options.map((_, i) => i)
                  ).map((originalOptIdx, displayIdx) => {
                    const optText = activeQuestion.options![originalOptIdx];
                    const optionImg = activeQuestion.optionImages?.[originalOptIdx];
                    const isSelected = activeSelectedOption === originalOptIdx;
                    const letter = ARABIC_OPTION_LETTERS[displayIdx] || String(displayIdx + 1);

                    return (
                      <button
                        key={originalOptIdx}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => {
                          setMcqAnswers((prev) => ({ ...prev, [activeQId]: originalOptIdx }));
                          setSaveToast(null);
                        }}
                        className={`w-full text-right p-4 sm:px-5 sm:py-4 rounded-xl border-2 transition-all cursor-pointer flex flex-col gap-3 ${
                          isSelected
                            ? 'border-[#E31B23] bg-[#E31B23]/[0.06] dark:bg-[#E31B23]/15 text-[#151515] dark:text-white'
                            : 'border-neutral-200 dark:border-neutral-700 bg-neutral-50/70 dark:bg-[#0D0D0F] hover:border-neutral-300 dark:hover:border-neutral-500 text-neutral-800 dark:text-neutral-100'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 w-full">
                          <span
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? 'border-[#E31B23]'
                                : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-[#16161A]'
                            }`}
                          >
                            {isSelected && <span className="w-2.5 h-2.5 rounded-full bg-[#E31B23]" />}
                          </span>
                          <span className="text-sm sm:text-base font-bold leading-relaxed flex-1">
                            {letter}) {optText}
                          </span>
                        </div>

                        {optionImg && (
                          <div className="rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#16161A] p-1.5 max-h-40 flex items-center justify-center">
                            <img
                              src={optionImg}
                              alt={`خيار ${letter}`}
                              referrerPolicy="no-referrer"
                              className="max-h-36 object-contain"
                            />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Essay Question Input */}
              {!activeIsMCQ && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs sm:text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      اكتب إجابتك بالتفصيل هنا:
                    </label>
                    <button
                      type="button"
                      onClick={() => toggleVoiceAnswer(activeQId)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        recordingQuestionId === activeQId
                          ? 'bg-[#E31B23] border-[#E31B23] text-white'
                          : 'bg-neutral-50 dark:bg-[#0D0D0F] border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {recordingQuestionId === activeQId ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{recordingQuestionId === activeQId ? 'إيقاف التسجيل الصوتي' : 'إجابة صوتية'}</span>
                    </button>
                  </div>

                  <textarea
                    rows={5}
                    value={essayAnswers[activeQId] ?? essayAnswers[activeQuestion.id] ?? ''}
                    onChange={(e) => {
                      setEssayAnswers((prev) => ({ ...prev, [activeQId]: e.target.value }));
                      setSaveToast(null);
                    }}
                    placeholder="اكتب إجابتك أو خطوات الحل بوضوح..."
                    className="w-full p-4 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50/70 dark:bg-[#0D0D0F] text-[#151515] dark:text-white text-sm sm:text-base font-medium focus:outline-none focus:border-[#E31B23] transition-colors"
                  />

                  {(essayAudio[activeQId] || essayAudio[activeQuestion.id]) && (
                    <div className="p-3 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-700 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200">التسجيل الصوتي المحفوظ:</span>
                      <audio controls src={essayAudio[activeQId] || essayAudio[activeQuestion.id]} className="h-8" />
                    </div>
                  )}

                  <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-neutral-600 dark:text-neutral-400">
                      <span className="font-bold text-neutral-800 dark:text-neutral-200 block">
                        إرفاق صورة ورقة الإجابة (اختياري)
                      </span>
                      <span>يمكنك تصوير ورقة حلك ورفعها لمراجعتها من قِبل المعلمة.</span>
                    </div>
                    <label className="px-4 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-100 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                      {compressingQuestions[activeQId] ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E31B23]" />
                          <span>جاري تجهيز الصورة...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-[#E31B23]" />
                          <span>{essayImages[activeQId] || essayImages[activeQuestion.id] ? 'تغيير الصورة' : 'رفع صورة الإجابة'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={Boolean(compressingQuestions[activeQId])}
                            className="hidden"
                            onChange={(e) => handleImageUpload(e, activeQId)}
                          />
                        </>
                      )}
                    </label>
                  </div>

                  {(essayImages[activeQId] || essayImages[activeQuestion.id]) && (
                    <div className="h-32 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-[#0D0D0F] flex items-center justify-center">
                      <img
                        src={essayImages[activeQId] || essayImages[activeQuestion.id]}
                        alt="معاينة ورقة الإجابة"
                        className="h-full object-contain"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Subtle save confirmation */}
              {saveToast && (
                <div
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                    saveToast.type === 'saved'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                  }`}
                >
                  {saveToast.type === 'saved' ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                  <span>{saveToast.text}</span>
                </div>
              )}
            </div>

            {/* Card Footer: Previous (Right) | Save + Next (Left) */}
            <div className="px-5 sm:px-7 py-4 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#16161A] flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={safeIndex <= 0}
                onClick={() => {
                  setCurrentQuestionIndex((i) => Math.max(0, i - 1));
                  setSaveToast(null);
                }}
                className="px-4 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0D0D0F] hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed text-neutral-800 dark:text-neutral-200 font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
                <span>السابق</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSaveCurrentAnswer}
                  className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-extrabold text-xs sm:text-sm cursor-pointer transition-colors shadow-xs"
                >
                  حفظ الإجابة
                </button>
                <button
                  type="button"
                  disabled={safeIndex >= totalQuestions - 1}
                  onClick={() => {
                    setCurrentQuestionIndex((i) => Math.min(totalQuestions - 1, i + 1));
                    setSaveToast(null);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0D0D0F] hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed text-neutral-800 dark:text-neutral-200 font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          {/* Sidebar Column: Question Navigator */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-xs p-5 space-y-4">
            <h3 className="font-display text-sm sm:text-base font-extrabold text-[#151515] dark:text-white">
              جدول الأسئلة ({formatQuestionCountArabic(totalQuestions)})
            </h3>

            {/* Status Legend */}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" />
                <span>تمت الإجابة</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] border-2 border-[#E31B23]" />
                <span>الحالي</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Flag className="w-3 h-3 text-amber-500 fill-amber-500" />
                <span>مؤجل/مميز</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-[#0D0D0F]" />
                <span>لم يحل</span>
              </span>
            </div>

            {/* Numbered Question Grid */}
            <div className="grid grid-cols-7 sm:grid-cols-8 lg:grid-cols-5 gap-2">
              {randomizedQuestions.map(({ q, qId }, idx) => {
                const isCurrent = idx === safeIndex;
                const isAnswered = isQuestionAnswered(q, qId);
                const isFlagged = Boolean(flaggedQuestions[qId]);

                let cellClasses =
                  'bg-white dark:bg-[#0D0D0F] text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:border-neutral-400 dark:hover:border-neutral-500';
                if (isCurrent) {
                  cellClasses =
                    'bg-[#E31B23] text-white border-2 border-[#E31B23] ring-2 ring-[#E31B23]/25 ring-offset-1 dark:ring-offset-[#16161A]';
                } else if (isFlagged) {
                  cellClasses =
                    'bg-amber-100/90 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-400 dark:border-amber-500/60';
                } else if (isAnswered) {
                  cellClasses =
                    'bg-[#16A34A] dark:bg-emerald-600 text-white border border-[#16A34A] dark:border-emerald-600';
                }

                return (
                  <button
                    key={qId}
                    type="button"
                    onClick={() => {
                      setCurrentQuestionIndex(idx);
                      setSaveToast(null);
                    }}
                    aria-label={`السؤال ${idx + 1}${isAnswered ? ' - تمت الإجابة' : ''}${isFlagged ? ' - مميز للمراجعة' : ''}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`relative aspect-square rounded-lg text-xs sm:text-sm font-extrabold tabular-nums flex items-center justify-center transition-all cursor-pointer ${cellClasses}`}
                  >
                    <span>{idx + 1}</span>
                    {isFlagged && !isCurrent && (
                      <Flag className="w-3 h-3 text-amber-500 fill-amber-500 absolute -top-1.5 -left-1 drop-shadow-2xs" />
                    )}
                    {isFlagged && isAnswered && !isCurrent && (
                      <span className="w-2 h-2 rounded-full bg-[#16A34A] absolute -bottom-0.5 -right-0.5 border border-white dark:border-[#16161A]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Progress Bar Box */}
            <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 space-y-2.5">
              <div className="text-xs font-bold text-neutral-700 dark:text-neutral-200 tabular-nums text-center">
                تمت الإجابة: {answeredCount} / {totalQuestions} | المتبقي: {unansweredCount}
              </div>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-2.5 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E31B23] transition-all duration-200"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="text-xs font-extrabold text-[#151515] dark:text-white tabular-nums shrink-0">
                  {progressPercent}%
                </span>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Submit Confirmation Modal */}
      {showSubmitConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-exam-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 shadow-xl space-y-5 text-right">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 id="submit-exam-title" className="text-lg font-extrabold text-[#151515] dark:text-white">
                  تأكيد إنهاء وتسليم الامتحان
                </h3>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
                  بعد التسليم لن تتمكن من تعديل إجاباتك لهذه المحاولة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                <span className="text-lg font-black text-emerald-700 dark:text-emerald-300 tabular-nums block">
                  {answeredCount}
                </span>
                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200">تمت الإجابة</span>
              </div>
              <div className="p-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700">
                <span className="text-lg font-black text-neutral-800 dark:text-white tabular-nums block">
                  {unansweredCount}
                </span>
                <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">متبقي</span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                <span className="text-lg font-black text-amber-700 dark:text-amber-300 tabular-nums block">
                  {flaggedCount}
                </span>
                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200">مميز للمراجعة</span>
              </div>
            </div>

            {unansweredCount > 0 && (
              <p className="text-xs font-bold text-[#E31B23] dark:text-[#FFFFFF] bg-[#E31B23]/10 dark:bg-[#E31B23]/10 border border-[#E31B23]/20 dark:border-[#E31B23]/30 rounded-xl px-3.5 py-2.5">
                تنبيه: لا يزال لديك {formatQuestionCountArabic(unansweredCount)} بدون إجابة.
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="px-4 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0D0D0F] text-neutral-800 dark:text-neutral-200 font-bold text-xs sm:text-sm cursor-pointer"
              >
                العودة للمراجعة
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSubmit()}
                className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>تأكيد التسليم النهائي</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExamTakeView;
