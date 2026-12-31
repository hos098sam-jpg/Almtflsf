import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ShieldAlert,
  BookOpen,
  Lock,
  Unlock,
  CheckCircle2,
  Clock,
  Award,
  Sparkles,
  ShieldCheck,
  AlertCircle,
  Play,
  FileText,
  UserCheck,
  Key,
  MessageCircle,
  Phone,
  Check,
  Video,
  ExternalLink,
  Download,
  Eye,
  X,
  ChevronRight,
  ChevronLeft,
  Layers,
  HelpCircle,
  RotateCcw,
  CheckCircle,
  GraduationCap,
  Maximize2,
  FileDown,
  Info,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Wallet,
  Tag,
  Percent,
  Zap,
  Loader2,
  Copy,
  Smartphone,
  Send,
  Radio,
  Calendar,
  Bell,
  FolderOpen,
  RefreshCw,
  Edit3,
  Trash2,
  Plus,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { CourseLessonManagerModal } from './CourseLessonManagerModal';
import { Course, CourseExam, User, CourseAccessCode, CourseLesson, LessonVideo, LessonPdf, WalletOrder, LiveClassSession } from '../types';
import { ExamTakeView } from './ExamTakeView';
const loadSecureVideoPlayer = () => import('./SecureVideoPlayer');
const SecureVideoPlayer = lazy(() => loadSecureVideoPlayer().then((m) => ({ default: m.SecureVideoPlayer })));
const LiveSessionsHub = lazy(() => import('./LiveSessionsHub').then((m) => ({ default: m.LiveSessionsHub })));
const PdfViewerFrame = lazy(() => import('./PdfViewerFrame').then((m) => ({ default: m.PdfViewerFrame })));
import { createGatewayVideoPayload } from '../utils/mediaUtils';
import { getClientAuthHeaders, getClientAuthToken, getFallbackAlternateToken } from '../utils/authToken';
import { resolvePostAuthRefreshHeaders } from '../utils/authLoginHelpers';
import { uploadOptimizedImage, compressImageFile } from '../utils/imageUtils';
import { matchesUrlId } from '../utils/urlRouter';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import {
  redeemCourseAccessCodeViaSupabase,
  checkDirectCourseSubscription,
  createAbortTimeout,
  DEFAULT_READ_TIMEOUT_MS,
} from '../lib/supabaseSync';
import { requestDeviceNotificationPermission, showDeviceNotification } from '../utils/notifications';
import { getVideoProgress, clearVideoProgress, formatSecondsToTime } from '../utils/videoProgress';
import {
  getSavedAccessCodes,
  saveAccessCodes,
  getSavedUsers,
  saveUsers,
  saveCurrentUser,
  saveStudentEnrolledCourse,
  getStudentEnrolledCourses,
  saveCourses,
  getSavedCourses,
  addDeletedLessonId,
  addDeletedVideoId,
  deleteExamFromStore,
  deleteCourseFromServer,
  syncCoursesToServer,
} from '../data/initialData';
import { deleteMuxVideoFromServer } from '../utils/muxUploadClient';
import {
  getCompletedVideos,
  isVideoCompleted,
  markVideoCompleted,
  getVideoQuiz,
  isLessonVideoUnlocked,
  isLessonVideoQuizUnlocked,
  isCourseLessonUnlocked,
  isCourseLessonCompleted,
  getLessonProgressStats,
  getNextDueVideo,
  DueVideoResult
} from '../utils/lessonProgress';

interface CourseDetailViewProps {
  course: Course;
  currentUser: User | null;
  onBack: () => void;
  onOpenAuth: () => void;
  onUpdateUserResults: (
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
  onUpdateUser?: (updated: User) => void;
  onUpdateCourse?: (updatedCourse: Course) => void;
  onDeleteCourse?: (courseId: string) => void;
  onOpenExamPage?: (examId: string, courseId?: string, reviewOnly?: boolean) => void;
  initialLessonId?: string;
  initialVideoId?: string;
  initialFileId?: string;
  initialExamId?: string;
  initialTab?: 'lessons' | 'enroll' | 'about';
  onTabChange?: (tab: 'lessons' | 'enroll' | 'about') => void;
  onMediaRouteChange?: (
    media: { lessonId?: string; videoId?: string; fileId?: string; examId?: string } | null
  ) => void;
}

export type TopMediaState =
  | {
      type: 'video';
      video: LessonVideo;
      lessonTitle?: string;
      lessonId?: string;
    }
  | {
      type: 'pdf';
      pdf: LessonPdf;
      lessonTitle?: string;
      lessonId?: string;
    }
  | {
      type: 'exam_confirm';
      exam: CourseExam;
      lessonTitle?: string;
      videoTitle?: string;
      lessonId?: string;
    }
  | null;

export const CourseDetailView: React.FC<CourseDetailViewProps> = ({
  course: incomingCourse,
  currentUser,
  onBack,
  onOpenAuth,
  onUpdateUserResults,
  onUpdateUser,
  onUpdateCourse,
  onDeleteCourse,
  onOpenExamPage,
  initialLessonId,
  initialVideoId,
  initialFileId,
  initialExamId,
  initialTab = 'lessons',
  onTabChange,
  onMediaRouteChange,
}) => {
  const [course, setCourse] = useState<Course>(incomingCourse);
  useEffect(() => {
    setCourse(incomingCourse);
  }, [incomingCourse]);

  const [isLessonManagerOpen, setIsLessonManagerOpen] = useState(false);
  const [managerInitialTarget, setManagerInitialTarget] = useState<{
    initialLessonId?: string | null;
    initialAddingLesson?: boolean;
    initialEditingLessonId?: string | null;
    initialAddingVideoLessonId?: string | null;
    initialEditingVideoTarget?: { lessonId: string; videoId?: string; videoIndex?: number } | null;
    initialEditingExamTarget?: { lessonId?: string; examId: string; examIndex?: number } | null;
  }>({});

  const [confirmDialogState, setConfirmDialogState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'تأكيد الحذف',
    onConfirm: () => {},
  });

  const [managementToast, setManagementToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showManagementToast = (text: string, type: 'success' | 'error' = 'success') => {
    setManagementToast({ text, type });
    setTimeout(() => setManagementToast(null), 4000);
  };

  const commitCourseUpdate = (updatedCourse: Course) => {
    const nextRevision = Math.max(
      Number((course as any)?.revision || 1),
      Number((updatedCourse as any)?.revision || 1)
    ) + 1;
    const stampedCourse: Course = {
      ...updatedCourse,
      updatedAt: updatedCourse.updatedAt || new Date().toISOString(),
      ...({ revision: nextRevision } as any),
    };
    setCourse(stampedCourse);
    onUpdateCourse?.(stampedCourse);
    const allCourses = getSavedCourses();
    const nextCourses = allCourses.some((c) => c.id === stampedCourse.id)
      ? allCourses.map((c) => (c.id === stampedCourse.id ? stampedCourse : c))
      : [stampedCourse, ...allCourses];
    saveCourses(nextCourses, { immediate: true });
    syncCoursesToServer(nextCourses, { immediate: true }).catch(() => {});
  };

  const handleOpenManager = (target: typeof managerInitialTarget = {}) => {
    setManagerInitialTarget(target);
    setIsLessonManagerOpen(true);
  };

  const handleRequestDeleteCourse = () => {
    setConfirmDialogState({
      isOpen: true,
      title: 'حذف الكورس بالكامل',
      message: `هل أنت متأكد من رغبتك في حذف الكورس "${course.title}" نهائياً؟\nسيتم حذف جميع الحصص والدروس والفيديوهات والامتحانات التابعة له. هذا الإجراء لا يمكن التراجع عنه.`,
      confirmLabel: 'نعم، احذف الكورس نهائياً',
      onConfirm: async () => {
        setConfirmDialogState((p) => ({ ...p, isOpen: false }));
        try {
          await deleteCourseFromServer(course.id);
          onDeleteCourse?.(course.id);
          onBack();
        } catch {
          showManagementToast('حدث خطأ أثناء محاولة حذف الكورس.', 'error');
        }
      },
    });
  };

  const handleRequestDeleteLesson = (lessonId: string, lessonTitle: string) => {
    setConfirmDialogState({
      isOpen: true,
      title: 'حذف الحصة / الدرس',
      message: `هل أنت متأكد من رغبتك في حذف الدرس "${lessonTitle}"؟\nسيتم حذف جميع الفيديوهات والامتحانات والمذكرات التابعة له نهائياً.`,
      confirmLabel: 'تأكيد حذف الدرس',
      onConfirm: async () => {
        setConfirmDialogState((p) => ({ ...p, isOpen: false }));
        addDeletedLessonId(lessonId);
        const targetLesson = (course.lessons || []).find((l) => l.id === lessonId);
        for (const ex of targetLesson?.exams || []) {
          if (ex?.id) deleteExamFromStore(ex.id, course.id, { skipCourseSave: true }).catch(() => {});
        }
        for (const vid of targetLesson?.videos || []) {
          if (vid.id) addDeletedVideoId(vid.id);
          const qId = vid.quiz?.id || vid.quizId;
          if (qId) deleteExamFromStore(qId, course.id, { skipCourseSave: true }).catch(() => {});
          if (vid.sourceType === 'mux' || (vid.url || '').includes('stream.mux.com')) {
            void deleteMuxVideoFromServer({
              assetId: vid.muxAssetId,
              playbackId: vid.muxPlaybackId,
              videoId: vid.id,
              url: vid.url,
              courseId: course.id,
            });
          }
          if (vid.liveSessionId || vid.sourceType === 'agora' || String(vid.url || '').startsWith('agora://')) {
            const sid = vid.liveSessionId || vid.id;
            getClientAuthHeaders().then((headers) => {
              fetch(`/api/live/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE', headers }).catch(() => {});
            });
          }
        }
        const updatedLessons = (course.lessons || [])
          .filter((l) => l.id !== lessonId)
          .map((l, idx) => ({ ...l, order: idx + 1 }));
        const updatedCourse: Course = {
          ...course,
          lessons: updatedLessons,
          lessonsCount: updatedLessons.length,
          videosCount: updatedLessons.reduce((sum, l) => sum + (l?.videos?.length || 0), 0),
          pdfsCount: updatedLessons.reduce((sum, l) => sum + (l?.pdfs?.length || 0), 0),
          examsCount: (course.exams?.length || 0) + updatedLessons.reduce((sum, l) => sum + (l?.exams?.length || 0), 0),
          updatedAt: new Date().toISOString(),
        };
        commitCourseUpdate(updatedCourse);
        if (selectedLessonId === lessonId) setSelectedLessonId(null);
        showManagementToast('تم حذف الدرس بنجاح ✅');
      },
    });
  };

  const handleRequestDeleteVideo = (lessonId: string, videoId: string, videoTitle: string) => {
    setConfirmDialogState({
      isOpen: true,
      title: 'حذف الفيديو',
      message: `هل أنت متأكد من حذف الفيديو "${videoTitle}" من هذا الدرس؟`,
      confirmLabel: 'تأكيد حذف الفيديو',
      onConfirm: async () => {
        setConfirmDialogState((p) => ({ ...p, isOpen: false }));
        if (videoId) addDeletedVideoId(videoId);
        const targetLesson = (course.lessons || []).find((l) => l.id === lessonId);
        const targetVid = (targetLesson?.videos || []).find((v) => v.id === videoId);
        if (targetVid) {
          const qId = targetVid.quiz?.id || targetVid.quizId;
          if (qId) deleteExamFromStore(qId, course.id, { skipCourseSave: true }).catch(() => {});
          if (targetVid.sourceType === 'mux' || (targetVid.url || '').includes('stream.mux.com')) {
            void deleteMuxVideoFromServer({
              assetId: targetVid.muxAssetId,
              playbackId: targetVid.muxPlaybackId,
              videoId: targetVid.id,
              url: targetVid.url,
              courseId: course.id,
            });
          }
          if (targetVid.liveSessionId || targetVid.sourceType === 'agora' || String(targetVid.url || '').startsWith('agora://')) {
            const sid = targetVid.liveSessionId || targetVid.id;
            getClientAuthHeaders().then((headers) => {
              fetch(`/api/live/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE', headers }).catch(() => {});
            });
          }
        }
        const updatedLessons = (course.lessons || []).map((l) => {
          if (l.id !== lessonId) return l;
          const nextVids = (l.videos || []).filter((v) => v.id !== videoId).map((v, i) => ({ ...v, order: i + 1 }));
          return { ...l, videos: nextVids };
        });
        const updatedCourse: Course = {
          ...course,
          lessons: updatedLessons,
          videosCount: updatedLessons.reduce((sum, l) => sum + (l?.videos?.length || 0), 0),
          updatedAt: new Date().toISOString(),
        };
        commitCourseUpdate(updatedCourse);
        if (activeTopMedia?.type === 'video' && activeTopMedia.video.id === videoId) {
          setActiveTopMedia(null);
        }
        showManagementToast('تم حذف الفيديو بنجاح ✅');
      },
    });
  };

  const handleRequestDeleteQuiz = (lessonId: string, videoId: string, quizId: string, quizTitle: string) => {
    setConfirmDialogState({
      isOpen: true,
      title: 'حذف كويز الفيديو',
      message: `هل أنت متأكد من حذف كويز "${quizTitle}"؟`,
      confirmLabel: 'تأكيد حذف الكويز',
      onConfirm: async () => {
        setConfirmDialogState((p) => ({ ...p, isOpen: false }));
        if (quizId) deleteExamFromStore(quizId, course.id, { skipCourseSave: true }).catch(() => {});
        const updatedLessons = (course.lessons || []).map((l) => {
          if (l.id !== lessonId) return l;
          const nextVids = (l.videos || []).map((v) => {
            if (v.id === videoId || v.quiz?.id === quizId || v.quizId === quizId) {
              return { ...v, quiz: undefined, quizId: undefined };
            }
            return v;
          });
          return { ...l, videos: nextVids };
        });
        const updatedCourse: Course = {
          ...course,
          lessons: updatedLessons,
          updatedAt: new Date().toISOString(),
        };
        commitCourseUpdate(updatedCourse);
        showManagementToast('تم حذف الكويز بنجاح ✅');
      },
    });
  };

  const handleRequestDeleteExam = (examId: string, examTitle: string, lessonId?: string) => {
    setConfirmDialogState({
      isOpen: true,
      title: 'حذف الامتحان',
      message: `هل أنت متأكد من حذف امتحان "${examTitle}"؟`,
      confirmLabel: 'تأكيد حذف الامتحان',
      onConfirm: async () => {
        setConfirmDialogState((p) => ({ ...p, isOpen: false }));
        deleteExamFromStore(examId, course.id, { skipCourseSave: true }).catch(() => {});
        let updatedCourseExams = course.exams || [];
        let updatedLessons = course.lessons || [];
        if (lessonId) {
          updatedLessons = updatedLessons.map((l) => {
            if (l.id !== lessonId) return l;
            return { ...l, exams: (l.exams || []).filter((e) => e.id !== examId) };
          });
        } else {
          updatedCourseExams = updatedCourseExams.filter((e) => e.id !== examId);
        }
        const updatedCourse: Course = {
          ...course,
          exams: updatedCourseExams,
          lessons: updatedLessons,
          examsCount: updatedCourseExams.length + updatedLessons.reduce((sum, l) => sum + (l?.exams?.length || 0), 0),
          updatedAt: new Date().toISOString(),
        };
        commitCourseUpdate(updatedCourse);
        showManagementToast('تم حذف الامتحان بنجاح ✅');
      },
    });
  };

  const handleRequestDeletePdf = (lessonId: string, pdfId: string, pdfTitle: string) => {
    setConfirmDialogState({
      isOpen: true,
      title: 'حذف المذكرة',
      message: `هل أنت متأكد من حذف مذكرة "${pdfTitle}" من هذا الدرس؟`,
      confirmLabel: 'تأكيد حذف المذكرة',
      onConfirm: async () => {
        setConfirmDialogState((p) => ({ ...p, isOpen: false }));
        const updatedLessons = (course.lessons || []).map((l) => {
          if (l.id !== lessonId) return l;
          return { ...l, pdfs: (l.pdfs || []).filter((p) => p.id !== pdfId) };
        });
        const updatedCourse: Course = {
          ...course,
          lessons: updatedLessons,
          pdfsCount: updatedLessons.reduce((sum, l) => sum + (l?.pdfs?.length || 0), 0),
          updatedAt: new Date().toISOString(),
        };
        commitCourseUpdate(updatedCourse);
        if (activeTopMedia?.type === 'pdf' && activeTopMedia.pdf.id === pdfId) {
          setActiveTopMedia(null);
        }
        showManagementToast('تم حذف المذكرة بنجاح ✅');
      },
    });
  };

  const [activeExam, setActiveExam] = useState<CourseExam | null>(null);
  const [isExamReviewOnly, setIsExamReviewOnly] = useState<boolean>(false);
  const [enteredCode, setEnteredCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeSuccess, setCodeSuccess] = useState<string | null>(null);
  const [isEnrollingFree, setIsEnrollingFree] = useState(false);
  const [localEnrolled, setLocalEnrolled] = useState<boolean>(() =>
    Boolean(
      currentUser && (
        (currentUser.enrolledCourseIds && currentUser.enrolledCourseIds.includes(course.id)) ||
        getStudentEnrolledCourses(currentUser.id).includes(course.id)
      )
    )
  );

  // Admin / Teacher preview bypass toggle
  const [adminBypassLocks, setAdminBypassLocks] = useState<boolean>(false);
  const isAdminOrTeacher = currentUser?.role === 'admin' || currentUser?.role === 'teacher';
  const isStaffPreview = isAdminOrTeacher || currentUser?.role === 'assistant';

  // Completed videos local tracking & reactive state
  const [completedVideosMap, setCompletedVideosMap] = useState<Record<string, boolean>>(() =>
    getCompletedVideos(currentUser?.id)
  );

  // Real-time video progress event listener for reactive watch progress bars
  const [, setProgressTick] = useState(0);
  useEffect(() => {
    const handleProgressUpdate = () => {
      setProgressTick((prev) => prev + 1);
    };
    window.addEventListener('video-progress-updated', handleProgressUpdate);
    return () => {
      window.removeEventListener('video-progress-updated', handleProgressUpdate);
    };
  }, []);

  // Interactive lock warning popup / notice
  const [lockNotice, setLockNotice] = useState<string | null>(null);

  // Payment & Promo Code States
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountType: 'percentage' | 'fixed';
    discountValue: number;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);

  // Selected Payment Method:
  // 'vodafone_cash' | 'purchase_card'
  const [selectedPaymentTab, setSelectedPaymentTab] = useState<'vodafone_cash' | 'purchase_card'>('vodafone_cash');
  const [highlightPaymentMethods, setHighlightPaymentMethods] = useState(false);
  const paymentMethodsGridRef = useRef<HTMLDivElement | null>(null);
  const activePaymentPanelRef = useRef<HTMLDivElement | null>(null);

  // Authoritative server-verified price (Anti-Price-Tampering Protection)
  const initialCoursePrice = Math.max(0, Number(course.price ?? 0));
  const [serverVerifiedPrice, setServerVerifiedPrice] = useState<number>(initialCoursePrice);

  // Manual Vodafone Cash Transfer State
  const [senderWalletPhone, setSenderWalletPhone] = useState(currentUser?.phone || '');
  const [transactionRefId, setTransactionRefId] = useState('');
  const [activePendingOrder, setActivePendingOrder] = useState<WalletOrder | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletSuccess, setWalletSuccess] = useState<string | null>(null);
  const [copiedWalletNumber, setCopiedWalletNumber] = useState(false);
  const [showCodeInputAccordion, setShowCodeInputAccordion] = useState(false);

  // Target platform wallet number (or custom course wallet number if configured)
  const PLATFORM_VODAFONE_WALLET = '01030102744';
  const [gatewayWalletNumber, setGatewayWalletNumber] = useState(PLATFORM_VODAFONE_WALLET);
  const effectiveReceivingWallet = course.paymentPhone?.trim() || gatewayWalletNumber || PLATFORM_VODAFONE_WALLET;
  const [showQrModal, setShowQrModal] = useState(false);

  useEffect(() => {
    if (!currentUser?.id) return;
    let active = true;
    const timeout = createAbortTimeout(DEFAULT_READ_TIMEOUT_MS);
    getClientAuthHeaders()
      .then((headers) => fetch('/api/gateway/config', { headers, signal: timeout.signal }))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.receivingWalletNumber) {
          setGatewayWalletNumber(String(data.receivingWalletNumber).trim() || PLATFORM_VODAFONE_WALLET);
        }
      })
      .catch(() => {})
      .finally(() => timeout.clear());
    return () => {
      active = false;
      timeout.abort();
    };
  }, [currentUser?.id]);

  // Sync authoritative price & enrollment status from server database on mount
  useEffect(() => {
    setServerVerifiedPrice(Math.max(0, Number(course.price ?? 0)));
    let cancelled = false;
    const markEnrolled = () => {
      if (cancelled || !currentUser) return;
      setLocalEnrolled(true);
      const prev = currentUser.enrolledCourseIds || [];
      if (!prev.includes(course.id)) {
        const next = Array.from(new Set([...prev, course.id]));
        const updated: User = { ...currentUser, enrolledCourseIds: next, updatedAt: new Date().toISOString() };
        saveCurrentUser(updated);
        saveStudentEnrolledCourse(currentUser.id, course.id);
        onUpdateUser?.(updated);
      }
    };
    const verifyFromServerDb = async () => {
      if (!currentUser?.id) return;
      const directSubPromise = isSupabaseConfigured()
        ? checkDirectCourseSubscription(currentUser.id, course.id, currentUser.uid)
            .then((subscribed) => {
              if (subscribed) markEnrolled();
            })
            .catch(() => {})
        : Promise.resolve();
      const serverPromise = (async () => {
        const timeout = createAbortTimeout(DEFAULT_READ_TIMEOUT_MS);
        try {
          const headers = await getClientAuthHeaders();
          if (!headers.Authorization || cancelled) return;
          const q = new URLSearchParams();
          q.set('studentId', currentUser.id);
          if (currentUser?.phone) q.set('studentPhone', currentUser.phone);
          const res = await fetch(`/api/courses/${encodeURIComponent(course.id)}/enrollment-status?${q.toString()}`, {
            headers,
            signal: timeout.signal,
          });
          const ct = res.headers.get("content-type") || "";
          if (!res.ok || !ct.includes("application/json") || cancelled) return;
          const data = await res.json();
          if (cancelled) return;
          if (typeof data.authoritativePrice === 'number' && data.authoritativePrice >= 0) {
            setServerVerifiedPrice(data.authoritativePrice);
          }
          if (data.isEnrolledInDb) {
            markEnrolled();
          }
        } catch {} finally {
          timeout.clear();
        }
      })();
      await Promise.all([directSubPromise, serverPromise]);
    };
    verifyFromServerDb();
    return () => {
      cancelled = true;
    };
  }, [course.id, course.price, currentUser?.id, currentUser?.phone, currentUser?.uid]);

  // Exact course price handling: strictly uses authoritative price to block DevTools manipulation
  const hasCourseDiscount =
    typeof course.originalPrice === 'number' &&
    course.originalPrice > Number(course.price ?? 0) &&
    course.originalPrice > 0;
  const courseDiscountPercent = hasCourseDiscount
    ? course.discountPercentage && course.discountPercentage > 0
      ? Math.round(course.discountPercentage)
      : Math.round(((course.originalPrice! - Number(course.price ?? 0)) / course.originalPrice!) * 100)
    : 0;
  const courseRawPrice =
    hasCourseDiscount && serverVerifiedPrice === course.originalPrice
      ? Math.max(0, Number(course.price ?? 0))
      : Math.max(Number(course.price ?? 0), serverVerifiedPrice);
  const isCourseFree = courseRawPrice === 0;
  const courseBasePrice = isCourseFree ? 0 : courseRawPrice;
  const currentDiscountAmount = appliedCoupon ? appliedCoupon.discountAmount : 0;
  const finalPayableAmount = appliedCoupon
    ? Math.max(0, appliedCoupon.finalAmount)
    : Math.max(0, courseBasePrice - currentDiscountAmount);

  // Helper: Unlock course immediately via server database when coupon gives 100% discount
  const unlockCourseWith100CouponInDB = async (cleanCode: string) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setCouponLoading(true);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const requestBody = JSON.stringify({
        method: 'coupon_100',
        courseId: course.id,
        courseTitle: course.title,
        coursePrice: courseBasePrice,
        studentId: currentUser.id,
        studentName: currentUser.name,
        studentPhone: currentUser.phone,
        couponCode: cleanCode,
      });
      let res = await fetch('/api/courses/subscribe-db', {
        method: 'POST',
        headers,
        body: requestBody,
        signal: AbortSignal.timeout(12000),
      });
      let contentType = res.headers.get('content-type') || '';
      let data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
      if (res.status === 401 && data?.code !== 'FORCE_LOGOUT' && !data?.forceLogout) {
        const refreshedToken = await getClientAuthToken(true).catch(() => null);
        const primaryTok = headers.Authorization ? headers.Authorization.replace(/^Bearer\s+/i, '') : '';
        const altTok =
          refreshedToken && refreshedToken !== primaryTok
            ? refreshedToken
            : await getFallbackAlternateToken(primaryTok);
        if (altTok) {
          res = await fetch('/api/courses/subscribe-db', {
            method: 'POST',
            headers: resolvePostAuthRefreshHeaders(headers, altTok),
            body: requestBody,
            signal: AbortSignal.timeout(12000),
          });
          contentType = res.headers.get('content-type') || '';
          data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
        }
      }
      if (!res.ok || !data?.success) {
        setCouponError(data?.error || 'تعذر فتح الكورس بكود الخصم، يرجى المحاولة مرة أخرى.');
        return;
      }

      const serverIds = Array.isArray(data.enrolledCourseIds)
        ? data.enrolledCourseIds
        : Array.isArray(data.updatedUser?.enrolledCourseIds)
        ? data.updatedUser.enrolledCourseIds
        : [];
      const nextEnrolled = Array.from(new Set([...(currentUser.enrolledCourseIds || []), ...serverIds, course.id]));
      const updatedUser: User = {
        ...currentUser,
        ...(data.updatedUser || {}),
        enrolledCourseIds: nextEnrolled,
        updatedAt: new Date().toISOString(),
      };

      saveCurrentUser(updatedUser);
      saveStudentEnrolledCourse(currentUser.id, course.id);

      const allUsers = getSavedUsers();
      if (allUsers.some((u) => u.id === currentUser.id)) {
        saveUsers(allUsers.map((u) => (u.id === currentUser.id ? updatedUser : u)));
      }

      onUpdateUser?.(updatedUser);
      setLocalEnrolled(true);
      setWalletSuccess(data.message || '🎉 تم تطبيق خصم 100% وفتح الكورس في حسابك فوراً عبر قاعدة البيانات!');
    } catch {
      setCouponError('حدث خطأ في الاتصال بقاعدة البيانات أثناء تفعيل كود الخصم 100%.');
    } finally {
      setCouponLoading(false);
    }
  };

  // Live preview of payable amount as soon as the student types a valid discount code
  useEffect(() => {
    const cleanCode = couponInput.trim().toUpperCase();
    if (!cleanCode || cleanCode.length < 3) {
      if (appliedCoupon && !cleanCode) {
        setAppliedCoupon(null);
      }
      return;
    }
    if (appliedCoupon && appliedCoupon.code === cleanCode) return;

    const timer = setTimeout(async () => {
      try {
        const couponHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/coupons/validate', {
          method: 'POST',
          headers: couponHeaders,
          body: JSON.stringify({
            code: cleanCode,
            originalPrice: courseBasePrice,
            courseId: course.id,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.valid) {
          const authoritativeBase =
            typeof data.authoritativePrice === 'number' ? data.authoritativePrice : courseBasePrice;
          setAppliedCoupon({
            code: cleanCode,
            discountType: data.coupon?.discountType || 'percentage',
            discountValue: data.coupon?.discountValue || 0,
            discountAmount: data.discountAmount || 0,
            finalAmount: data.finalAmount ?? Math.max(0, authoritativeBase - (data.discountAmount || 0)),
          });
          setCouponError(null);
        }
      } catch {}
    }, 350);

    return () => clearTimeout(timer);
  }, [couponInput, courseBasePrice, course.id]);

  // Real-time polling effect when an order is in 'Pending' status
  useEffect(() => {
    if (!activePendingOrder || activePendingOrder.status !== 'Pending') return;

    let pollCount = 0;
    const interval = setInterval(async () => {
      try {
        pollCount++;
        const orderHeaders = await getClientAuthHeaders();
        const res = await fetch(`/api/gateway/order-status/${activePendingOrder.id}`, {
          headers: orderHeaders,
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.isCompleted) {
            setLocalEnrolled(true);
            if (currentUser) {
              const updated: User = {
                ...currentUser,
                enrolledCourseIds: Array.from(new Set([...(currentUser.enrolledCourseIds || []), course.id])),
                updatedAt: new Date().toISOString(),
              };
              saveCurrentUser(updated);
              saveStudentEnrolledCourse(currentUser.id, course.id);
              onUpdateUser?.(updated);
            }
            setActivePendingOrder(null);
            setWalletSuccess('🎉 تم استلام التحويل وتأكيد العملية في قاعدة البيانات بنجاح! تم تفعيل الكورس في حسابك فوراً.');
          } else if (data.status === 'Rejected') {
            setActivePendingOrder(null);
            setWalletError('تم رفض طلب التحويل من قبل الإدارة. يرجى مراجعة الدعم الفني أو التأكد من إيصال التحويل.');
          }
        } else if (res.status === 404 && pollCount > 10) {
          setActivePendingOrder(null);
          setWalletError('لم يتم العثور على الطلب في السيرفر. يرجى إعادة المحاولة.');
        }
      } catch {}
    }, 3500);

    return () => clearInterval(interval);
  }, [activePendingOrder, currentUser, course.id]);

  const handleApplyCoupon = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCouponError(null);
    const cleanCode = couponInput.trim().toUpperCase();
    if (!cleanCode) {
      setCouponError('الرجاء كتابة كود الخصم أولاً');
      return;
    }
    setCouponLoading(true);
    try {
      const couponHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: couponHeaders,
        body: JSON.stringify({ code: cleanCode, originalPrice: courseBasePrice, courseId: course.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setCouponError(data.error || 'كود الخصم غير صالح أو منتهي الصلاحية');
        setAppliedCoupon(null);
      } else {
        const authoritativeBase =
          typeof data.authoritativePrice === 'number' ? data.authoritativePrice : courseBasePrice;
        const computedFinal = data.finalAmount ?? Math.max(0, authoritativeBase - (data.discountAmount || 0));

        setAppliedCoupon({
          code: cleanCode,
          discountType: data.coupon?.discountType || 'percentage',
          discountValue: data.coupon?.discountValue || 0,
          discountAmount: data.discountAmount || 0,
          finalAmount: computedFinal,
        });
        setCouponError(null);

        // If 100% discount (finalAmount === 0), unlock course immediately via server database!
        if (computedFinal === 0 || data.isFree100Percent) {
          await unlockCourseWith100CouponInDB(cleanCode);
          return;
        }

        // Otherwise (< 100% discount), direct student to the 4 payment buttons below with the discounted price
        setHighlightPaymentMethods(true);
        setTimeout(() => setHighlightPaymentMethods(false), 3500);
        setTimeout(() => {
          paymentMethodsGridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }
    } catch (err: any) {
      setCouponError('تعذر التحقق من كود الخصم حالياً');
    } finally {
      setCouponLoading(false);
    }
  };

  const handleWalletCheckout = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }

    // 100% discount or free course instant enrollment via database
    if (isCourseFree || finalPayableAmount === 0) {
      if (appliedCoupon) {
        await unlockCourseWith100CouponInDB(appliedCoupon.code);
      } else {
        await handleEnrollFreeCourse();
      }
      return;
    }

    if (!senderWalletPhone.trim() || senderWalletPhone.trim().length < 5) {
      setWalletError('الرجاء إدخال رقم فودافون كاش الذي قمت بالتحويل منه.');
      return;
    }

    setWalletLoading(true);
    setWalletError(null);
    setWalletSuccess(null);

    try {
      const orderPayload = {
        studentId: currentUser.id,
        studentName: currentUser.name,
        studentPhone: currentUser.phone || "",
        senderPhone: senderWalletPhone.trim(),
        transactionId: transactionRefId.trim() || "",
        courseId: course.id,
        courseTitle: course.title,
        coursePrice: courseBasePrice,
        couponCode: appliedCoupon?.code || "",
        paymentMethod: "vodafone_cash",
        receiptImageUrl: receiptImageUrl || "",
      };
      const orderHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/gateway/create-order', {
        method: 'POST',
        headers: orderHeaders,
        body: JSON.stringify(orderPayload),
        signal: AbortSignal.timeout(15000),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data) {
        throw new Error(data?.error || 'حدث خطأ أثناء إرسال طلب التحويل إلى السيرفر.');
      }

      if (data.instantActivated || data.status === 'Completed') {
        const prevEnrolled = currentUser.enrolledCourseIds || [];
        const updatedCourseIds = Array.from(new Set([...prevEnrolled, course.id]));
        const updatedUser: User = {
          ...currentUser,
          enrolledCourseIds: updatedCourseIds,
        };
        saveCurrentUser(updatedUser);
        saveStudentEnrolledCourse(currentUser.id, course.id);
        onUpdateUser?.(updatedUser);
        setLocalEnrolled(true);
        setWalletSuccess(data.message || '🎉 تم التحقق الفوري من التحويل وتفعيل الكورس في حسابك بنجاح!');
        setActivePendingOrder(null);
        return;
      }

      // Order created in Pending state waiting for verification
      setActivePendingOrder(data.order || data);
      setWalletSuccess("تم إرسال طلب التحويل بنجاح! سيتم مراجعة الإيصال وتفعيل الكورس في حسابك فور التأكيد.");
      setWalletSuccess(
        'تم إرسال طلبك بنجاح! في انتظار مراجعة إيصال التحويل عبر فودافون كاش ليتم التفعيل فوراً...'
      );
    } catch (err: any) {
      console.error('Wallet order error:', err);
      setWalletError(err.message || 'تعذر تسجيل طلب التحويل.');
    } finally {
      setWalletLoading(false);
    }
  };

  // Integrated course states
  const hasLessons = Boolean(course.lessons && course.lessons.length > 0);
  const [activeViewTab, setActiveViewTab] = useState<'lessons' | 'exams'>(
    hasLessons ? 'lessons' : 'exams'
  );
  const [activePageTab, setActivePageTab] = useState<'lessons' | 'enroll' | 'about'>(initialTab || 'lessons');

  useEffect(() => {
    if (initialTab) {
      setActivePageTab(initialTab);
    }
  }, [initialTab, course.id]);

  // Prefetch the video player chunk quietly when entering a course page so playback opens immediately
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSecureVideoPlayer().catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, []);

  // Switch from exams fallback to lessons tab once lazy-loaded summary lessons hydrate
  useEffect(() => {
    if (hasLessons && activeViewTab === 'exams' && !(course.exams && course.exams.length > 0)) {
      setActiveViewTab('lessons');
    }
  }, [hasLessons, course.id]);

  const handleSwitchPageTab = (tab: 'lessons' | 'enroll' | 'about') => {
    setActivePageTab(tab);
    onTabChange?.(tab);
  };

  // Active selected lesson ID (null by default so lesson content does NOT open automatically until clicked!)
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);

  // Top Area Media & Action Stage state (فيديوهات • ملفات • تأكيد دخول الامتحان)
  const [activeTopMedia, setActiveTopMedia] = useState<TopMediaState>(null);
  const topMediaRef = useRef<HTMLDivElement>(null);

  // Currently playing video reference
  const [selectedVideo, setSelectedVideo] = useState<LessonVideo | null>(null);
  const [previewPdf, setPreviewPdf] = useState<LessonPdf | null>(null);
  const [receiptImageUrl, setReceiptImageUrl] = useState<string>('');

  const handleReceiptImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const headers = await getClientAuthHeaders();
      const uploadedUrl = await uploadOptimizedImage(file, 'receipts', 1000, 0.72, headers);
      if (uploadedUrl) {
        setReceiptImageUrl(uploadedUrl);
      }
    } catch {
      try {
        const compressed = await compressImageFile(file, 800, 0.75);
        if (compressed) setReceiptImageUrl(compressed);
      } catch {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') setReceiptImageUrl(reader.result);
        };
        reader.readAsDataURL(file);
      }
    }
  };

  // Active lesson reference (only defined when user explicitly selected a lesson)
  const activeLesson = selectedLessonId ? course.lessons?.find((l) => l.id === selectedLessonId) : null;
  const activeLessonIndex = activeLesson && course.lessons ? course.lessons.findIndex((l) => l.id === activeLesson.id) : -1;

  // Listen to video completion events across the platform
  useEffect(() => {
    const handleVideoCompletedEvent = () => {
      setCompletedVideosMap(getCompletedVideos(currentUser?.id));
    };
    window.addEventListener('al_motafalsifa_video_completed', handleVideoCompletedEvent);
    return () => window.removeEventListener('al_motafalsifa_video_completed', handleVideoCompletedEvent);
  }, [currentUser?.id]);

  // Auto-dismiss lock notice after 5 seconds
  useEffect(() => {
    if (lockNotice) {
      const timer = setTimeout(() => setLockNotice(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [lockNotice]);

  // Live Sessions & Interactive Room Linking for Live Courses / Agora Lesson Videos
  const [courseLiveSessions, setCourseLiveSessions] = useState<LiveClassSession[]>([]);
  const [isPreparingLiveStudio, setIsPreparingLiveStudio] = useState<boolean>(false);
  const [liveStudioMsg, setLiveStudioMsg] = useState<string | null>(null);
  const [liveNowTick, setLiveNowTick] = useState<number>(() => Date.now());
  const [notifPermissionState, setNotifPermissionState] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const hasAnyAgoraVideo = Boolean(
    course.deliveryMode === 'live' ||
      (course.lessons || []).some((l) =>
        (l.videos || []).some((v) => v.sourceType === 'agora' || String(v.url || '').startsWith('agora://'))
      )
  );

  const [isRefreshingLiveSessions, setIsRefreshingLiveSessions] = useState(false);
  const refreshCourseLiveSessions = useCallback(async (showNotice = false) => {
    if (!currentUser?.id) return;
    if (showNotice) setIsRefreshingLiveSessions(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/live/sessions?courseId=${encodeURIComponent(course.id)}`, { headers });
      const json = await res.json().catch(() => null);
      if (res.ok && Array.isArray(json?.sessions)) {
        setCourseLiveSessions(json.sessions);
      }
      if (showNotice) {
        setLiveStudioMsg('✅ تم فحص وتحديث حالة البث من الخادم بنجاح.');
        setTimeout(() => setLiveStudioMsg(null), 3500);
      }
    } catch {
      if (showNotice) {
        setLiveStudioMsg('⚠️ تعذر الاتصال بالخادم لفحص حالة البث.');
        setTimeout(() => setLiveStudioMsg(null), 3500);
      }
    } finally {
      if (showNotice) setIsRefreshingLiveSessions(false);
    }
  }, [course.id, currentUser?.id]);

  useEffect(() => {
    if (!hasAnyAgoraVideo || !currentUser?.id) return;
    void refreshCourseLiveSessions();
    const poll = setInterval(() => {
      void refreshCourseLiveSessions();
    }, 5000);
    const onLiveUpdated = () => {
      void refreshCourseLiveSessions();
    };
    window.addEventListener('al_motafalsifa_live_sessions_updated', onLiveUpdated);

    let sbCh: any = null;
    if (isSupabaseConfigured()) {
      try {
        const sb = getSupabaseClient();
        if (sb) {
          sbCh = sb.channel(`live_course_${course.id}`, { config: { broadcast: { self: false } } });
          sbCh
            .on('broadcast', { event: 'live_status' }, () => {
              void refreshCourseLiveSessions();
            })
            .subscribe();
        }
      } catch {}
    }

    return () => {
      clearInterval(poll);
      window.removeEventListener('al_motafalsifa_live_sessions_updated', onLiveUpdated);
      if (sbCh) {
        try { getSupabaseClient()?.removeChannel(sbCh); } catch {}
      }
    };
  }, [hasAnyAgoraVideo, currentUser?.id, course.id, refreshCourseLiveSessions]);

  useEffect(() => {
    if (!hasAnyAgoraVideo) return;
    const ticker = setInterval(() => setLiveNowTick(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, [hasAnyAgoraVideo]);

  const isAgoraVideoItem = (vid?: LessonVideo | null): boolean =>
    Boolean(
      vid &&
        (vid.sourceType === 'agora' ||
          Boolean(vid.agoraChannel) ||
          Boolean(vid.liveSessionId) ||
          String((vid as any).originalUrl || vid.url || '').startsWith('agora://'))
    );

  const resolveLiveSessionForVideo = (vid: LessonVideo): LiveClassSession | null => {
    if (!courseLiveSessions.length) return null;
    if (vid.liveSessionId) {
      const byId = courseLiveSessions.find((s) => s.id === vid.liveSessionId);
      if (byId) return byId;
    }
    const byLessonVid = courseLiveSessions.find((s) => s.lessonVideoId && s.lessonVideoId === vid.id);
    if (byLessonVid) return byLessonVid;
    const vidRawUrl = String((vid as any).originalUrl || vid.url || '');
    const channel = (vid.agoraChannel || (vidRawUrl.startsWith('agora://') ? vidRawUrl.replace(/^agora:\/\//, '') : '')).trim();
    if (channel) {
      const byChannel = courseLiveSessions.find((s) => s.agoraChannel === channel);
      if (byChannel) return byChannel;
    }
    const byTitle = courseLiveSessions.find((s) => s.title && vid.title && s.title.trim() === vid.title.trim());
    if (byTitle) return byTitle;
    const allAgoraVideosCount = (course.lessons || []).reduce(
      (acc, l) => acc + (l.videos || []).filter((v) => isAgoraVideoItem(v)).length,
      0
    );
    if (allAgoraVideosCount === 1 && courseLiveSessions.length === 1) {
      return courseLiveSessions[0];
    }
    return null;
  };

  const getVideoLiveInfo = (vid: LessonVideo) => {
    const isAgora = isAgoraVideoItem(vid);
    const session = isAgora ? resolveLiveSessionForVideo(vid) : null;
    const scheduledAtIso = session?.scheduledAt || vid.liveScheduledAt || null;
    const scheduledMs = scheduledAtIso ? Date.parse(scheduledAtIso) : NaN;
    const isTeacherLive = Boolean(session && session.status === 'live');
    const isEnded = Boolean(session && session.status === 'ended');

    let effectiveStatus: 'scheduled' | 'live' | 'ended' = 'scheduled';
    if (isEnded) {
      effectiveStatus = 'ended';
    } else if (isTeacherLive) {
      effectiveStatus = 'live';
    } else {
      effectiveStatus = 'scheduled';
    }

    const isAwaitingTeacherStart =
      effectiveStatus === 'scheduled' &&
      !Number.isNaN(scheduledMs) &&
      liveNowTick >= scheduledMs;

    return {
      isAgora,
      session,
      effectiveStatus,
      isTeacherLive,
      isAwaitingTeacherStart,
      scheduledAtIso,
      scheduledMs,
    };
  };

  const formatCountdownParts = (targetMs: number) => {
    const diff = Math.max(0, targetMs - liveNowTick);
    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return { days, hours: pad(hours), mins: pad(mins), secs: pad(secs) };
  };

  const navigateToDedicatedLiveStudio = (sessionToOpen: LiveClassSession) => {
    const targetUrl = `/live/${encodeURIComponent(sessionToOpen.id)}`;
    try {
      window.history.pushState(
        { liveSession: sessionToOpen },
        '',
        targetUrl
      );
      window.dispatchEvent(new PopStateEvent('popstate', { state: { liveSession: sessionToOpen } }));
    } catch {
      window.location.assign(targetUrl);
    }
  };

  const handleOpenInteractiveStudio = async (vid: LessonVideo, startLiveNow = false) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setLiveStudioMsg(null);
    const existing = resolveLiveSessionForVideo(vid);
    if (existing) {
      if (startLiveNow && isAdminOrTeacher && existing.status !== 'live') {
        setIsPreparingLiveStudio(true);
        try {
          const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch(`/api/live/sessions/${existing.id}/status`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ status: 'live' }),
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.session) {
            setCourseLiveSessions((prev) => prev.map((s) => (s.id === json.session.id ? json.session : s)));
            window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
            if (isSupabaseConfigured()) {
              try {
                const sb = getSupabaseClient();
                if (sb) {
                  const ch = sb.channel(`live_course_${course.id}`, { config: { broadcast: { self: false } } });
                  await Promise.race([
                    new Promise<void>((resolve) => {
                      ch.subscribe(async (st: string) => {
                        if (st === 'SUBSCRIBED') {
                          try {
                            await ch.send({
                              type: 'broadcast',
                              event: 'live_status',
                              payload: { sessionId: json.session.id, courseId: course.id, status: 'live' },
                            });
                          } catch {}
                          resolve();
                        } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
                          resolve();
                        }
                      });
                    }),
                    new Promise<void>((resolve) => setTimeout(resolve, 600)),
                  ]);
                  try { sb.removeChannel(ch); } catch {}
                }
              } catch {}
            }
            navigateToDedicatedLiveStudio(json.session);
            setIsPreparingLiveStudio(false);
            return;
          }
        } catch {}
        setIsPreparingLiveStudio(false);
      }
      navigateToDedicatedLiveStudio(existing);
      return;
    }

    const vidRawUrl = String((vid as any).originalUrl || vid.url || '');
    const channel = (
      vid.agoraChannel ||
      (vidRawUrl.startsWith('agora://') ? vidRawUrl.replace(/^agora:\/\//, '') : '') ||
      `room_${course.id}_${vid.id}`
    )
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60);

    if (isAdminOrTeacher && (isAgoraVideoItem(vid) || course.deliveryMode === 'live')) {
      setIsPreparingLiveStudio(true);
      try {
        const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        const createRes = await fetch('/api/live/sessions', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            courseId: course.id,
            courseTitle: course.title,
            lessonVideoId: vid.id,
            title: vid.title,
            description: vid.description || '',
            scheduledAt: vid.liveScheduledAt || new Date().toISOString(),
            durationMinutes: 60,
            agoraChannel: channel,
            status: startLiveNow ? 'live' : 'scheduled',
          }),
        });
        const createdJson = await createRes.json().catch(() => null);
        if (createRes.ok && createdJson?.session) {
          let targetSession: LiveClassSession = createdJson.session;
          if (startLiveNow && targetSession.status !== 'live') {
            const stRes = await fetch(`/api/live/sessions/${targetSession.id}/status`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ status: 'live' }),
            }).catch(() => null);
            const stJson = await stRes?.json().catch(() => null);
            if (stJson?.session) targetSession = stJson.session;
          }
          setCourseLiveSessions((prev) => [targetSession, ...prev.filter((s) => s.id !== targetSession.id)]);
          if (targetSession.status === 'live') {
            window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
            if (isSupabaseConfigured()) {
              try {
                const sb = getSupabaseClient();
                if (sb) {
                  const ch = sb.channel(`live_course_${course.id}`, { config: { broadcast: { self: false } } });
                  await Promise.race([
                    new Promise<void>((resolve) => {
                      ch.subscribe(async (st: string) => {
                        if (st === 'SUBSCRIBED') {
                          try {
                            await ch.send({
                              type: 'broadcast',
                              event: 'live_status',
                              payload: { sessionId: targetSession.id, courseId: course.id, status: 'live' },
                            });
                          } catch {}
                          resolve();
                        } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
                          resolve();
                        }
                      });
                    }),
                    new Promise<void>((resolve) => setTimeout(resolve, 600)),
                  ]);
                  try { sb.removeChannel(ch); } catch {}
                }
              } catch {}
            }
          }
          navigateToDedicatedLiveStudio(targetSession);
          setIsPreparingLiveStudio(false);
          return;
        }
      } catch {}
      setIsPreparingLiveStudio(false);
    }

    // Fallback constructed interactive room session matching exact course & video channel
    const fallbackSession: LiveClassSession = {
      id: vid.liveSessionId || `live_${course.id}_${vid.id}`,
      courseId: course.id,
      courseTitle: course.title,
      lessonVideoId: vid.id,
      title: vid.title,
      description: vid.description || '',
      teacherId: course.instructorId || 'teacher',
      teacherName: course.teacherName || course.instructor || 'المعلمة',
      scheduledAt: vid.liveScheduledAt || new Date().toISOString(),
      durationMinutes: 60,
      agoraChannel: channel,
      status: startLiveNow ? 'live' : 'scheduled',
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
    };
    navigateToDedicatedLiveStudio(fallbackSession);
  };

  // Dedicated handler to play a video in the Top Stage (أعلى فهرس الدروس)
  const handlePlayVideoInTopArea = (vid: LessonVideo, lesson: CourseLesson) => {
    // Pass video through the dedicated platform Gateway and mask original source
    const gatewayVideo = createGatewayVideoPayload(vid, currentUser?.id);
    setSelectedVideo(gatewayVideo);
    setActiveTopMedia({
      type: 'video',
      video: gatewayVideo,
      lessonTitle: lesson.title,
      lessonId: lesson.id,
    });
    onMediaRouteChange?.({ lessonId: lesson.id, videoId: vid.id });
    // Smoothly scroll to the top media area
    setTimeout(() => {
      topMediaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  // Play the video whose turn it is (الفيديو اللى عليه الدور) in the Top Stage
  const handlePlayDueVideo = () => {
    const due = getNextDueVideo(course, effectiveUserForLocks);
    if (due) {
      const gatewayVideo = createGatewayVideoPayload(due.video, currentUser?.id);
      setSelectedVideo(gatewayVideo);
      setActiveTopMedia({
        type: 'video',
        video: gatewayVideo,
        lessonTitle: due.lesson.title,
        lessonId: due.lesson.id,
      });
      // Optionally open the lesson to highlight its position in the list
      setSelectedLessonId(due.lesson.id);
      onMediaRouteChange?.({ lessonId: due.lesson.id, videoId: due.video.id });
      setTimeout(() => {
        topMediaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
  };

  // Dedicated handler to open and view a PDF in the Top Stage
  const handleOpenPdfInTopArea = (pdf: LessonPdf, lessonTitle?: string, lessonId?: string) => {
    setActiveTopMedia({
      type: 'pdf',
      pdf,
      lessonTitle,
      lessonId,
    });
    if (lessonId) {
      onMediaRouteChange?.({ lessonId, fileId: pdf.id });
    }
    setTimeout(() => {
      topMediaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  // Dedicated handler to show Exam Entrance Confirmation (تأكيد دخول الامتحان) in the Top Stage
  const getEffectiveMaxAttempts = (exam?: CourseExam | null) => {
    const base = Math.max(1, Number(exam?.maxAttempts) || 1);
    const extra = Math.max(0, Number(exam?.id ? currentUser?.examAttemptGrants?.[exam.id] : 0) || 0);
    return base + extra;
  };

  const openExamScreen = (exam: CourseExam, reviewOnly = false) => {
    if (onOpenExamPage) {
      setActiveTopMedia(null);
      onOpenExamPage(exam.id, course.id, reviewOnly);
      return;
    }
    setActiveExam(exam);
    setIsExamReviewOnly(reviewOnly);
  };

  const handleRequestExamConfirmation = (
    exam: CourseExam,
    lessonTitle?: string,
    videoTitle?: string,
    lessonId?: string
  ) => {
    setActiveTopMedia({
      type: 'exam_confirm',
      exam,
      lessonTitle,
      videoTitle,
      lessonId,
    });
    setTimeout(() => {
      topMediaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleCloseTopMedia = () => {
    setActiveTopMedia(null);
    onMediaRouteChange?.(null);
  };

  // Confirm start exam handler (navigates to dedicated full-page exam route)
  const handleConfirmStartExam = (exam: CourseExam) => {
    openExamScreen(exam, false);
  };

  // Is course locked for student?
  const isEnrolled =
    isAdminOrTeacher ||
    Boolean(
      currentUser && (
        localEnrolled ||
        (currentUser.enrolledCourseIds && currentUser.enrolledCourseIds.includes(course.id)) ||
        getStudentEnrolledCourses(currentUser.id).includes(course.id)
      )
    );

  // Effective currentUser for permission checking (taking admin preview into account)
  const effectiveUserForLocks = adminBypassLocks ? ({ ...currentUser, role: 'admin' } as User) : currentUser;

  // Protected Deep-Link Resolver: NEVER expose video/file/exam unless logged in, enrolled, AND sequentially unlocked
  const prevMediaRouteKeyRef = useRef<string>('');
  useEffect(() => {
    const routeKey = `${course.id}::${initialLessonId || ''}::${initialVideoId || ''}::${initialFileId || ''}::${initialExamId || ''}`;
    const hasRequestedMedia = Boolean(initialVideoId || initialFileId || initialExamId);

    if (!currentUser || !isEnrolled) {
      if (activeTopMedia) {
        setActiveTopMedia(null);
      }
      prevMediaRouteKeyRef.current = routeKey;
      return;
    }

    if (!hasRequestedMedia) {
      if (prevMediaRouteKeyRef.current && prevMediaRouteKeyRef.current !== routeKey && activeTopMedia) {
        setActiveTopMedia(null);
      }
      if (initialLessonId && course.lessons) {
        const lIdx = course.lessons.findIndex((l) => matchesUrlId(l.id, initialLessonId));
        if (lIdx >= 0 && isCourseLessonUnlocked(course, lIdx, effectiveUserForLocks)) {
          setSelectedLessonId(course.lessons[lIdx].id);
        }
      }
      prevMediaRouteKeyRef.current = routeKey;
      return;
    }

    const lessonsList = course.lessons || [];
    let targetLessonIdx = initialLessonId
      ? lessonsList.findIndex((l) => matchesUrlId(l.id, initialLessonId))
      : -1;

    if (targetLessonIdx < 0) {
      if (initialVideoId) {
        targetLessonIdx = lessonsList.findIndex((l) =>
          (l.videos || []).some((v) => matchesUrlId(v.id, initialVideoId))
        );
      } else if (initialFileId) {
        targetLessonIdx = lessonsList.findIndex((l) =>
          (l.pdfs || []).some((p) => matchesUrlId(p.id, initialFileId))
        );
      } else if (initialExamId) {
        targetLessonIdx = lessonsList.findIndex(
          (l) =>
            (l.exams || []).some((ex) => matchesUrlId(ex.id, initialExamId)) ||
            (l.videos || []).some((v) => v.quiz && matchesUrlId(v.quiz.id, initialExamId))
        );
      }
    }

    if (targetLessonIdx < 0) {
      prevMediaRouteKeyRef.current = routeKey;
      return;
    }

    const targetLesson = lessonsList[targetLessonIdx];
    const lessonUnlocked = isCourseLessonUnlocked(course, targetLessonIdx, effectiveUserForLocks);
    if (!lessonUnlocked) {
      setActiveTopMedia(null);
      setLockNotice(
        `الدرس (${targetLessonIdx + 1}: ${targetLesson.title}) مقفل حالياً 🔒. يجب عليك إتمام الدرس السابق أولاً للوصول إلى هذا الرابط.`
      );
      prevMediaRouteKeyRef.current = routeKey;
      return;
    }

    setSelectedLessonId(targetLesson.id);

    if (initialVideoId) {
      const vidIdx = (targetLesson.videos || []).findIndex((v) => matchesUrlId(v.id, initialVideoId));
      if (vidIdx >= 0) {
        const vid = targetLesson.videos[vidIdx];
        const vidUnlocked = isLessonVideoUnlocked(course, targetLesson, vidIdx, effectiveUserForLocks);
        if (!vidUnlocked) {
          setActiveTopMedia(null);
          setLockNotice(
            `الفيديو (${vidIdx + 1}: ${vid.title}) مقفل حالياً 🔒. يجب إكمال الفيديو السابق والكويز الخاص به قبل فتح هذا الرابط.`
          );
        } else {
          const gatewayVideo = createGatewayVideoPayload(vid, currentUser.id);
          setSelectedVideo(gatewayVideo);
          setActiveTopMedia({
            type: 'video',
            video: gatewayVideo,
            lessonTitle: targetLesson.title,
            lessonId: targetLesson.id,
          });
        }
      }
    } else if (initialFileId) {
      const pdf = (targetLesson.pdfs || []).find((p) => matchesUrlId(p.id, initialFileId));
      if (pdf) {
        setActiveTopMedia({
          type: 'pdf',
          pdf,
          lessonTitle: targetLesson.title,
          lessonId: targetLesson.id,
        });
      }
    } else if (initialExamId) {
      const directExam = (targetLesson.exams || []).find((ex) => matchesUrlId(ex.id, initialExamId));
      let quizExam: CourseExam | undefined = directExam;
      let quizVideoTitle: string | undefined;
      if (!quizExam) {
        (targetLesson.videos || []).forEach((v, idx) => {
          const q = getVideoQuiz(targetLesson, v, idx);
          if (q && matchesUrlId(q.id, initialExamId)) {
            if (isLessonVideoQuizUnlocked(course, targetLesson, idx, effectiveUserForLocks)) {
              quizExam = q;
              quizVideoTitle = v.title;
            } else {
              setLockNotice(`كويز الفيديو (${q.title}) مقفل 🔒. يرجى مشاهدة الفيديو أولاً.`);
            }
          }
        });
      }
      if (quizExam) {
        setActiveTopMedia({
          type: 'exam_confirm',
          exam: quizExam,
          lessonTitle: targetLesson.title,
          videoTitle: quizVideoTitle,
          lessonId: targetLesson.id,
        });
      }
    }

    prevMediaRouteKeyRef.current = routeKey;
  }, [course.id, isEnrolled, currentUser?.id, initialLessonId, initialVideoId, initialFileId, initialExamId, adminBypassLocks]);

  // Check if an individual exam inside course is unlocked
  const isExamUnlocked = (exam: CourseExam, index: number) => {
    if (adminBypassLocks || isAdminOrTeacher) return true;
    if (index === 0) return true;
    const prevExam = course.exams[index - 1];
    if (!prevExam) return true;
    const prevResult = currentUser?.examResults?.[prevExam.id];
    return Boolean(prevResult && prevResult.passed);
  };

  const getExamResult = (examId: string) => {
    return currentUser?.examResults?.[examId];
  };

  // Video completion handler
  const handleMarkVideoCompleted = (videoId: string) => {
    const updated = markVideoCompleted(videoId, currentUser, onUpdateUser);
    setCompletedVideosMap(updated);
  };

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError(null);
    setCodeSuccess(null);

    if (!currentUser) {
      onOpenAuth();
      return;
    }

    const trimmed = enteredCode.trim().toUpperCase();
    if (!trimmed) {
      setCodeError('الرجاء إدخال كود كارت شراء الكورس أولاً.');
      return;
    }

    try {
      const localKnownCodes = getSavedAccessCodes();
      const cardHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const cardBody = JSON.stringify({
        method: 'purchase_card',
        courseId: course.id,
        courseTitle: course.title,
        coursePrice: courseBasePrice,
        studentId: currentUser.id,
        studentName: currentUser.name,
        studentPhone: currentUser.phone,
        purchaseCardCode: trimmed,
        clientKnownCodes: localKnownCodes,
      });
      let res = await fetch('/api/courses/subscribe-db', {
        method: 'POST',
        headers: cardHeaders,
        body: cardBody,
      }).catch(() => null);

      let contentType = res?.headers.get('content-type') || '';
      let data: any = res && contentType.includes('application/json') ? await res.json().catch(() => ({})) : null;

      if (res && res.status === 401 && data?.code !== 'FORCE_LOGOUT' && !data?.forceLogout) {
        const refreshedToken = await getClientAuthToken(true).catch(() => null);
        const primaryTok = cardHeaders.Authorization ? cardHeaders.Authorization.replace(/^Bearer\s+/i, '') : '';
        const altTok =
          refreshedToken && refreshedToken !== primaryTok
            ? refreshedToken
            : await getFallbackAlternateToken(primaryTok);
        if (altTok) {
          res = await fetch('/api/courses/subscribe-db', {
            method: 'POST',
            headers: resolvePostAuthRefreshHeaders(cardHeaders, altTok),
            body: cardBody,
          }).catch(() => null);
          contentType = res?.headers.get('content-type') || '';
          data = res && contentType.includes('application/json') ? await res.json().catch(() => ({})) : null;
        }
      }

      if ((!res || !contentType.includes('application/json')) && isSupabaseConfigured()) {
        const sbRes = await redeemCourseAccessCodeViaSupabase(trimmed, course.id);
        if (sbRes) {
          data = sbRes;
        }
      }

      if (!data || !data.success) {
        setCodeError(data?.error || 'عذراً، كود كارت شراء الكورس غير صحيح أو تم استخدامه مسبقاً.');
        return;
      }

      if (Array.isArray(data.updatedAccessCodes)) {
        saveAccessCodes(data.updatedAccessCodes);
      }

      const prevEnrolled = currentUser.enrolledCourseIds || [];
      const serverIds = Array.isArray(data.enrolledCourseIds)
        ? data.enrolledCourseIds
        : Array.isArray(data.updatedUser?.enrolledCourseIds)
        ? data.updatedUser.enrolledCourseIds
        : [];
      const updatedCourseIds = Array.from(new Set([...prevEnrolled, ...serverIds, course.id]));
      const updatedUser: User = {
        ...currentUser,
        ...(data.updatedUser || {}),
        enrolledCourseIds: updatedCourseIds,
        updatedAt: new Date().toISOString(),
      };

      saveCurrentUser(updatedUser);
      saveStudentEnrolledCourse(currentUser.id, course.id);

      const allUsers = getSavedUsers();
      const updatedUsers = allUsers.map((u) => (u.id === updatedUser.id ? updatedUser : u));
      saveUsers(updatedUsers);

      onUpdateUser?.(updatedUser);
      setLocalEnrolled(true);
      setCodeSuccess(data.message || 'تم تفعيل اشتراك الكورس بنجاح عبر قاعدة البيانات! تم حفظ الكورس في حسابك وفتح المحتوى والامتحانات.');
    } catch {
      setCodeError('تعذر الاتصال بقاعدة البيانات للتحقق من الكارت. يرجى المحاولة مرة أخرى.');
    }
  };

  const handleEnrollFreeCourse = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setCodeError(null);
    setCodeSuccess(null);
    setIsEnrollingFree(true);
    try {
      const requestBody = JSON.stringify({
        method: 'coupon_100',
        courseId: course.id,
        courseTitle: course.title,
        coursePrice: courseBasePrice,
        studentId: currentUser.id,
        studentName: currentUser.name,
        studentPhone: currentUser.phone,
        couponCode: appliedCoupon?.code,
      });

      const freeHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      let res = await fetch('/api/courses/subscribe-db', {
        method: 'POST',
        headers: freeHeaders,
        body: requestBody,
        signal: AbortSignal.timeout(15000),
      });

      let contentType = res.headers.get('content-type') || '';
      let data = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : null;

      // Silent auth recovery retry if the first request hit an expired access token without FORCE_LOGOUT
      if (res.status === 401 && data?.code !== 'FORCE_LOGOUT' && !data?.forceLogout) {
        const refreshedToken = await getClientAuthToken(true).catch(() => null);
        const primaryTok = freeHeaders.Authorization ? freeHeaders.Authorization.replace(/^Bearer\s+/i, '') : '';
        const altTok =
          refreshedToken && refreshedToken !== primaryTok
            ? refreshedToken
            : await getFallbackAlternateToken(primaryTok);
        if (altTok) {
          res = await fetch('/api/courses/subscribe-db', {
            method: 'POST',
            headers: resolvePostAuthRefreshHeaders(freeHeaders, altTok),
            body: requestBody,
            signal: AbortSignal.timeout(15000),
          });
          contentType = res.headers.get('content-type') || '';
          data = contentType.includes('application/json')
            ? await res.json().catch(() => null)
            : null;
        }
      }

      if (!res.ok || !data?.success) {
        if (res.status === 401 && (data?.code === 'FORCE_LOGOUT' || data?.forceLogout)) {
          setCodeError(data?.error || 'تم تسجيل الدخول من جهاز آخر. يرجى إعادة تسجيل الدخول.');
          return;
        }
        setCodeError(
          data?.error ||
            (res.status >= 500
              ? 'تعذر تفعيل الكورس في الخادم حالياً. يرجى المحاولة مرة أخرى.'
              : 'تعذر تفعيل الكورس المجاني حالياً. يرجى المحاولة مرة أخرى.')
        );
        return;
      }

      const prevEnrolled = currentUser.enrolledCourseIds || [];
      const serverIds = Array.isArray(data.enrolledCourseIds)
        ? data.enrolledCourseIds
        : Array.isArray(data.updatedUser?.enrolledCourseIds)
        ? data.updatedUser.enrolledCourseIds
        : [];
      const updatedCourseIds = Array.from(new Set([...prevEnrolled, ...serverIds, course.id]));
      const updatedUser: User = {
        ...currentUser,
        ...(data.updatedUser || {}),
        enrolledCourseIds: updatedCourseIds,
        updatedAt: new Date().toISOString(),
      };

      saveCurrentUser(updatedUser);
      saveStudentEnrolledCourse(currentUser.id, course.id);

      const allUsers = getSavedUsers();
      const updatedUsers = allUsers.map((u) => (u.id === updatedUser.id ? updatedUser : u));
      saveUsers(updatedUsers);

      onUpdateUser?.(updatedUser);
      setLocalEnrolled(true);
      setCodeSuccess(data.message || 'تم حفظ وتثبيت الكورس في حسابك وقائمة كورساتك المشتركة بنجاح!');
    } catch (e: any) {
      console.error('Error enrolling in free course:', e);
      const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      setCodeError(
        isTimeout
          ? 'انتهت مهلة الاتصال بالخادم أثناء التفعيل. يرجى المحاولة مرة أخرى.'
          : 'حدث خطأ في الاتصال أثناء تفعيل الكورس. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setIsEnrollingFree(false);
    }
  };

  if (activeExam) {
    return (
      <ExamTakeView
        exam={activeExam}
        courseTitle={course.title}
        currentUser={currentUser}
        onBack={() => {
          setActiveExam(null);
          setIsExamReviewOnly(false);
        }}
        onExamCompleted={(examId, score, maxScore, percentage, passed, timingMeta) => {
          onUpdateUserResults(examId, score, maxScore, percentage, passed, timingMeta);
        }}
        onOpenAuth={onOpenAuth}
        isReviewOnly={isExamReviewOnly}
      />
    );
  }

  const supervisorWhatsappLink = `https://wa.me/201551955096?text=${encodeURIComponent(
    `مرحباً إدارة المنصة، أود الاشتراك في كورس (${course.title}) والحصول على كود التفعيل الخاص بي.`
  )}`;

  // Calculate totals (falling back to lightweight summary counts while lessons hydrate)
  const totalLessonsCount = (course.lessons?.length || 0) || (course.lessonsCount || 0);
  const totalVideosCount =
    (course.lessons?.reduce((sum, l) => sum + (l.videos?.length || 0), 0) || 0) || (course.videosCount || 0);
  const totalPdfsCount =
    (course.lessons?.reduce((sum, l) => sum + (l.pdfs?.length || 0), 0) || 0) || (course.pdfsCount || 0);
  const totalExamsCount =
    ((course.exams?.length || 0) +
      (course.lessons?.reduce((sum, l) => sum + (l.exams?.length || 0), 0) || 0)) ||
    (course.examsCount || 0);

  // Calculate Course Total Progress
  let totalCourseSteps = 0;
  let completedCourseSteps = 0;
  (course.lessons || []).forEach((lesson) => {
    const stats = getLessonProgressStats(course, lesson, effectiveUserForLocks);
    totalCourseSteps += stats.totalSteps;
    completedCourseSteps += stats.completedSteps;
  });
  const courseOverallProgress = totalCourseSteps > 0
    ? Math.round((completedCourseSteps / totalCourseSteps) * 100)
    : 100;

  // Next due video in the sequential curriculum (الفيديو اللى عليه الدور)
  const dueVideoInfo = getNextDueVideo(course, effectiveUserForLocks);

  // Security check: Teacher cannot open, view, or modify another teacher's course
  const isTeacherOwner =
    course.instructorId === currentUser?.id ||
    course.instructor === currentUser?.name ||
    course.teacherName === currentUser?.name;

  if (currentUser?.role === 'teacher' && !isTeacherOwner) {
    return (
      <div className="max-w-2xl mx-auto py-16 px-4 text-center animate-fadeIn" dir="rtl">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[36px] p-8 sm:p-12 shadow-2xl space-y-6">
          <div className="w-20 h-20 rounded-3xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 mx-auto shadow-inner">
            <ShieldAlert className="w-10 h-10" />
          </div>
          <div className="space-y-2">
            <span className="text-xs font-black px-3.5 py-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200 border border-amber-300">
              حدود وصلاحيات حساب المعلم 🔒
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              غير مصرح للمعلم بفتح أو تعديل كورسات معلم آخر
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg mx-auto">
              وفقاً لسياسة منصة المتفلسفة  وصلاحيات المدرسين، يمكنك فقط فتح وتعديل ومتابعة الكورسات الخاصة بك، وإضافة الدروس ومتابعة طلابك المشتركين وتصحيح الأسئلة المقالية لكورساتك فقط.
            </p>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={onBack}
              className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-all shadow-md cursor-pointer flex items-center justify-center gap-2"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة لكورساتي الخاصة</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fadeIn pb-16" dir="rtl">
      {/* Top Breadcrumb & Standalone Page Navigation (Hidden when activeTopMedia is open to keep view 100% focused) */}
      {!activeTopMedia && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-2xl px-4 py-3 shadow-xs">
          <nav className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-neutral-400 flex-wrap">
            <a
              href="/courses"
              className="hover:text-[#E31B23] transition-colors cursor-pointer font-black text-slate-700 dark:text-neutral-200"
            >
              الكورسات
            </a>
            <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-900 dark:text-white font-black truncate max-w-[220px] sm:max-w-md">
              {course.title}
            </span>
          </nav>

          <a
            href="/courses"
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 text-xs font-black text-slate-700 dark:text-neutral-200 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة لقائمة الكورسات</span>
          </a>
        </div>
      )}

      {/* Teacher/Admin Course Management Toolbar */}
      {isAdminOrTeacher && !activeTopMedia && (
        <div className="bg-gradient-to-r from-red-50 to-amber-50 dark:from-neutral-900 dark:to-neutral-800 border-2 border-[#E31B23]/30 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#E31B23] text-white flex items-center justify-center font-black shadow-md shrink-0">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white">
                لوحة إدارة وتعديل الكورس والحصص
              </h3>
              <p className="text-xs text-slate-600 dark:text-neutral-400 font-bold">
                يمكنك تعديل محتوى الكورس، إضافة حصص وفيديوهات، أو حذف أي حصة أو فيديو
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => handleOpenManager({ initialAddingLesson: true })}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة حصة / درس جديد</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenManager({})}
              className="px-3.5 py-2 rounded-xl bg-[#151515] dark:bg-white text-white dark:text-[#151515] hover:bg-black dark:hover:bg-neutral-100 font-black text-xs transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              <span>تعديل محتوى الكورس بالكامل</span>
            </button>
            <button
              type="button"
              onClick={handleRequestDeleteCourse}
              className="px-3.5 py-2 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-950/40 dark:hover:bg-red-900/60 dark:text-red-300 font-black text-xs transition-all border border-red-300 dark:border-red-800 flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>حذف الكورس</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Interactive Lock Notice */}
      {lockNotice && !activeTopMedia && (
        <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 shadow-lg text-amber-950 flex items-start justify-between gap-3 animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 font-black shadow-xs">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-black text-xs sm:text-sm">تنبيه القفل التسلسلي</h4>
              <p className="text-xs font-bold text-amber-800 mt-0.5">{lockNotice}</p>
            </div>
          </div>
          <button
            onClick={() => setLockNotice(null)}
            className="p-1 text-amber-600 hover:text-amber-900 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Course Banner (Hidden when activeTopMedia is open, and sleek/compact when enrolled) */}
      {!activeTopMedia && (
        !isEnrolled ? (
          /* Standalone Course Overview Banner for non-enrolled visitors */
          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] overflow-hidden shadow-xs">
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Cover Image */}
              <div className="lg:col-span-5 relative min-h-[220px] sm:min-h-[260px] bg-slate-900">
                {course.coverImage ? (
                  <img
                    src={course.coverImage}
                    alt={`كورس ${course.title} - ${course.schoolYear} - إشراف ${course.instructor}`}
                    className="w-full h-full object-cover opacity-90"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-[#151515] flex items-center justify-center text-white/25">
                    <BookOpen className="w-16 h-16" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
                <div className="absolute top-3.5 right-3.5 flex flex-wrap gap-2">
                  {courseBasePrice === 0 ? (
                    <span className="px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-black shadow-md flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>كورس مجاني</span>
                    </span>
                  ) : (
                    <span className="px-3 py-1 rounded-xl bg-[#E31B23] text-white text-xs font-black shadow-md font-mono">
                      {courseBasePrice} {course.priceCurrency || 'ج.م'}
                    </span>
                  )}
                  {course.deliveryMode === 'live' && (
                    <span className="px-3 py-1 rounded-xl bg-[#E31B23]/95 text-white text-xs font-black shadow-md flex items-center gap-1">
                      <Radio className="w-3.5 h-3.5" />
                      <span>بث مباشر تفاعلي</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Course Info & Primary Action Body */}
              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-black">
                    {course.schoolYear && (
                      <span className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] dark:text-[#FFFFFF] border border-[#E31B23]/30 dark:border-[#E31B23]/35">
                        {course.schoolYear}
                      </span>
                    )}
                    {course.subject && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200">
                        {course.subject}
                      </span>
                    )}
                    {course.instructor && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800">
                        بإشراف: {course.instructor}
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-snug">
                    {course.title}
                  </h1>

                  {course.description && (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-neutral-300 leading-relaxed">
                      {course.description}
                    </p>
                  )}
                </div>

                {/* Quick Metrics Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/50 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#E31B23] text-white flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-neutral-400 block">الدروس</span>
                      <span className="text-xs font-black text-[#151515] dark:text-white">{totalLessonsCount} دروس</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900/50 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                      <Video className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-neutral-400 block">الفيديوهات</span>
                      <span className="text-xs font-black text-amber-950 dark:text-white">{totalVideosCount} فيديو</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/20 dark:border-[#E31B23]/50 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#E31B23] text-white flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-neutral-400 block">المذكرات</span>
                      <span className="text-xs font-black text-[#B5121B] dark:text-white">{totalPdfsCount} مذكرة</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/50 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <HelpCircle className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-neutral-400 block">الاختبارات</span>
                      <span className="text-xs font-black text-emerald-950 dark:text-white">{totalExamsCount} امتحان</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Sleek, Compact Header for Enrolled Students (No clutter, straight to studying) */
          <div className="bg-white border border-slate-200 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-black px-2.5 py-0.5 bg-[#E31B23]/10 text-[#E31B23] rounded-lg border border-[#E31B23]/20">
                    {course.schoolYear}
                  </span>
                  <span className="text-[11px] font-black px-2.5 py-0.5 bg-emerald-50 text-emerald-700 rounded-lg border border-emerald-200 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>مشترك ومفعّل</span>
                  </span>
                </div>
                <h1 className="text-lg sm:text-xl font-black text-slate-900 leading-snug">
                  {course.title}
                </h1>
              </div>

              {/* Progress Summary */}
              {totalLessonsCount > 0 && (
                <div className="sm:text-left bg-slate-50 border border-slate-200/80 p-3 rounded-2xl min-w-[200px] space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-black text-slate-700">
                    <span className="flex items-center gap-1 text-[#E31B23]">
                      <GraduationCap className="w-4 h-4" />
                      <span>الإنجاز بالكورس:</span>
                    </span>
                    <span className="text-emerald-700 font-black">{courseOverallProgress}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#E31B23] to-emerald-500 transition-all duration-500"
                      style={{ width: `${courseOverallProgress}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 font-bold block text-left">
                    {completedCourseSteps} من {totalCourseSteps} خطوة مكتملة
                  </span>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Standalone Page Section Tabs & Content for Non-Enrolled View */}
      {!isEnrolled ? (
        <div className="space-y-6 animate-fadeIn">
          {/* Clear Top Page Navigation Tabs */}
          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-2xl p-2 grid grid-cols-3 gap-2 shadow-xs">
            <button
              type="button"
              onClick={() => handleSwitchPageTab('enroll')}
              className={`py-3 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activePageTab === 'enroll'
                  ? 'bg-[#E31B23] text-white shadow-md'
                  : 'text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>{courseBasePrice === 0 ? 'تفعيل الدخول المجاني' : 'الاشتراك والدفع'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchPageTab('lessons')}
              className={`py-3 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activePageTab === 'lessons'
                  ? 'bg-[#E31B23] text-white shadow-md'
                  : 'text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>محتوى الكورس ({totalLessonsCount})</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchPageTab('about')}
              className={`py-3 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activePageTab === 'about'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md'
                  : 'text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Info className="w-4 h-4 shrink-0" />
              <span>عن الكورس والدعم</span>
            </button>
          </div>

          {activePageTab === 'lessons' && (
            <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 sm:p-8 space-y-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-neutral-800 pb-4">
                <div>
                  <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Layers className="w-5 h-5 text-[#E31B23]" />
                    <span>فهرس الحصص والمحتوى الدراسي الكامل</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
                    جميع الدروس والفيديوهات والمذكرات والاختبارات المتاحة داخل هذا الكورس:
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSwitchPageTab('enroll')}
                  className="px-5 py-3 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-colors cursor-pointer shrink-0 flex items-center justify-center gap-2 shadow-sm"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{courseBasePrice === 0 ? 'اشترك الآن مجاناً لفتح المحتوى' : 'اشترك الآن لفتح جميع الحصص'}</span>
                </button>
              </div>

              {course.lessons && course.lessons.length > 0 ? (
                <div className="space-y-4">
                  {course.lessons.map((lesson, idx) => (
                    <div
                      key={lesson.id}
                      className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-900/50 p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <span className="w-8 h-8 rounded-xl bg-[#E31B23] text-white text-xs font-black flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div>
                            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                              {lesson.title}
                            </h3>
                            {lesson.description && (
                              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
                                {lesson.description}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300 text-[11px] font-bold">
                          <Lock className="w-3 h-3" />
                          <span>يُفتح بعد الاشتراك</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-neutral-800">
                        {(lesson.videos || []).map((v) => (
                          <div key={v.id} className="flex items-center gap-2 rounded-xl bg-white dark:bg-neutral-900 px-3 py-2 border border-slate-200/80 dark:border-neutral-800 text-xs font-bold text-slate-700 dark:text-neutral-200">
                            <Video className="w-3.5 h-3.5 text-[#E31B23] shrink-0" />
                            <span className="truncate">{v.title}</span>
                          </div>
                        ))}
                        {(lesson.pdfs || []).map((p) => (
                          <div key={p.id} className="flex items-center gap-2 rounded-xl bg-white dark:bg-neutral-900 px-3 py-2 border border-slate-200/80 dark:border-neutral-800 text-xs font-bold text-slate-700 dark:text-neutral-200">
                            <FileText className="w-3.5 h-3.5 text-[#151515] shrink-0" />
                            <span className="truncate">{p.title}</span>
                          </div>
                        ))}
                        {(lesson.exams || []).map((ex) => (
                          <div key={ex.id} className="flex items-center gap-2 rounded-xl bg-white dark:bg-neutral-900 px-3 py-2 border border-slate-200/80 dark:border-neutral-800 text-xs font-bold text-slate-700 dark:text-neutral-200">
                            <HelpCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">{ex.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center rounded-2xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-xs font-bold text-slate-500">
                  سيتم إضافة الحصص والمحاضرات الخاصة بهذا الكورس قريباً.
                </div>
              )}
            </div>
          )}

          {activePageTab === 'about' && (
            <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 sm:p-8 space-y-6 shadow-xs">
              <div className="space-y-2 border-b border-slate-100 dark:border-neutral-800 pb-4">
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                  معلومات الكورس والإشراف الأكاديمي
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-neutral-300 leading-relaxed">
                  {course.description || 'كورس متكامل يشمل الشرح المفصل، المذكرات، والتدريبات المستمرة لضمان أعلى الدرجات.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-500">مقدمة الكورس</span>
                  <p className="text-sm font-black text-slate-900 dark:text-white">{course.instructor || 'أ/ سوزان كريم فهمي'}</p>
                  <p className="text-xs text-slate-500">{course.schoolYear} — {course.subject}</p>
                </div>

                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 space-y-2">
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 block">الدعم الفني والاستفسارات</span>
                  <a
                    href={supervisorWhatsappLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>تواصل واتساب مع الدعم الفني (01551955096)</span>
                  </a>
                </div>
              </div>
            </div>
          )}

          {activePageTab === 'enroll' && (
          <div className="bg-gradient-to-br from-[#151515]/5 via-white to-amber-500/10 border-2 border-[#E31B23]/80 rounded-[36px] p-6 sm:p-10 shadow-xl space-y-8 animate-fadeIn">
          {(initialVideoId || initialFileId || initialExamId) && (
            <div className="max-w-2xl mx-auto p-4 sm:p-5 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 flex items-start gap-3 shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1 text-right">
                <h4 className="font-black text-sm">
                  {initialFileId
                    ? 'ملف المذكرة محمي للمشتركين فقط 🔒'
                    : initialExamId
                    ? 'الامتحان محمي للمشتركين فقط 🔒'
                    : 'صفحة عرض الفيديو محمية للمشتركين فقط 🔒'}
                </h4>
                <p className="text-xs font-bold text-amber-900/90 leading-relaxed">
                  {!currentUser
                    ? 'يرجى تسجيل الدخول أو إنشاء حساب طالب أولاً ثم الاشتراك في هذا الكورس لفتح الفيديو والملفات فوراً.'
                    : 'هذا الرابط مخصص للطلاب المشتركين في الكورس فقط. يرجى إتمام الاشتراك بالأسفل ليتم فتح المحتوى لك مباشرة.'}
                </p>
              </div>
            </div>
          )}

          {!currentUser && (
            <div className="max-w-2xl mx-auto p-4 sm:p-5 rounded-2xl bg-[#E31B23]/10 border-2 border-[#E31B23]/20 text-[#151515] dark:text-[#FFFFFF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 text-right">
                <h4 className="font-black text-sm">هل لديك حساب على المنصة؟</h4>
                <p className="text-xs font-bold text-[#151515]/90">
                  سجّل دخولك أولاً ليتم حفظ الكورس وتفعيله في حسابك الشخصي فوراً.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs shrink-0 cursor-pointer transition-colors shadow-sm"
              >
                تسجيل الدخول / حساب جديد
              </button>
            </div>
          )}

          {/* Lock Header */}
          <div className="text-center space-y-3 max-w-xl mx-auto">
            <div className="w-16 h-16 rounded-3xl bg-[#E31B23] text-white flex items-center justify-center mx-auto shadow-lg shadow-[#E31B23]/20">
              <Lock className="w-8 h-8" />
            </div>
            <h3 className="text-2xl sm:text-3xl font-black text-slate-900">
              الاشتراك في كورس: {course.title}
            </h3>
          </div>

          {/* Free Course Instant Activation or Paid Wallet/Code Payment Card */}
          {courseBasePrice === 0 ? (
            /* Free Course Immediate Activation Box */
            <div id="free-course-checkout" className="max-w-xl mx-auto rounded-3xl bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-950 text-white p-6 sm:p-8 shadow-2xl space-y-6 border border-emerald-500/40 text-center scroll-mt-24">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/30 shadow-lg shadow-emerald-500/10">
                <Sparkles className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <span className="text-xs font-black px-4 py-1.5 rounded-full bg-emerald-500 text-slate-950 inline-block shadow-md">
                  كورس مجاني بالكامل 100% 🎁
                </span>
                <h3 className="text-2xl font-black">
                  {course.title}
                </h3>
                <p className="text-xs sm:text-sm text-emerald-200/90 leading-relaxed max-w-md mx-auto">
                  هذا الكورس متاح مجاناً لكافة طلاب المنصة بدون أي رسوم. اضغط على زر «اشترك الآن مجاناً» بالأسفل لفتح المحتوى والبدء في الدراسة فوراً!
                </p>
              </div>

              {codeError && (
                <div className="text-xs font-bold text-[#FFFFFF] bg-[#0D0D0F]/70 border border-[#E31B23]/60 p-3 rounded-2xl flex items-center justify-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#E31B23] shrink-0" />
                  <span>{codeError}</span>
                </div>
              )}

              {codeSuccess && (
                <div className="text-xs font-bold text-emerald-300 bg-emerald-900/50 border border-emerald-600 p-3 rounded-2xl flex items-center justify-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>{codeSuccess}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleEnrollFreeCourse}
                disabled={isEnrollingFree}
                className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-emerald-400 via-emerald-500 to-emerald-400 hover:from-emerald-300 hover:to-emerald-300 text-slate-950 font-black text-sm sm:text-base shadow-xl shadow-emerald-500/25 active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {isEnrollingFree ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>جاري تفعيل الكورس في حسابك...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>اشترك الآن مجاناً وابدأ التعلم فوراً 🚀</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            /* Unified Course Subscription Card (Vodafone Cash & Course Cards) with Top Discount Code */
            <div id="course-checkout" className="max-w-2xl mx-auto rounded-3xl bg-slate-900 text-white p-5 sm:p-8 shadow-2xl space-y-6 border border-slate-800 scroll-mt-24">
              {/* 1. TOP SECTION: DISCOUNT CODE INPUT & LIVE PAYABLE AMOUNT */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 pb-3.5">
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 block">
                      {appliedCoupon
                        ? 'المبلغ المطلوب دفعه بعد تطبيق كود الخصم:'
                        : hasCourseDiscount
                        ? 'سعر الاشتراك في الكورس بعد الخصم:'
                        : 'قيمة الاشتراك في الكورس:'}
                    </span>
                    <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
                      {appliedCoupon ? (
                        <>
                          <span className="text-3xl sm:text-4xl font-black text-emerald-400">{finalPayableAmount}</span>
                          <span className="text-xs font-bold text-emerald-300">ج.م فقط</span>
                          <span className="text-sm font-bold text-slate-500 line-through mr-1">
                            {hasCourseDiscount ? course.originalPrice : courseBasePrice} ج.م
                          </span>
                        </>
                      ) : hasCourseDiscount ? (
                        <>
                          <span className="text-lg sm:text-xl font-bold text-[#E31B23] line-through decoration-[#E31B23] decoration-2">
                            {course.originalPrice} ج.م
                          </span>
                          <span className="text-3xl sm:text-4xl font-black text-emerald-400">{courseBasePrice}</span>
                          <span className="text-xs font-bold text-emerald-300">ج.م</span>
                          <span className="px-2.5 py-1 rounded-full bg-[#E31B23] text-white text-xs font-black shadow-sm">
                            🔥 خصم {courseDiscountPercent}%
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-3xl sm:text-4xl font-black text-amber-400">{courseBasePrice}</span>
                          <span className="text-xs font-bold text-amber-300">ج.م</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Discount Code Input at Top */}
                <div className="space-y-2.5">
                  <label className="text-xs font-black text-amber-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-4 h-4 text-amber-400" />
                      <span>خانة كود الخصم (أدخل كود الخصم إن وجد لمعرفة المبلغ المطلوب):</span>
                    </span>
                    {appliedCoupon && (
                      <span className="text-[11px] font-black text-emerald-400 bg-emerald-500/15 px-2.5 py-0.5 rounded-lg border border-emerald-500/30">
                        خصم {appliedCoupon.discountType === 'percentage' ? `${appliedCoupon.discountValue}%` : `${appliedCoupon.discountValue} ج.م`}
                      </span>
                    )}
                  </label>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="اكتب كود الخصم هنا..."
                      disabled={couponLoading}
                      className="flex-1 px-4 py-3 rounded-2xl bg-slate-900 border border-slate-700 text-white placeholder-slate-500 text-xs sm:text-sm font-bold font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />

                    {appliedCoupon ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponInput('');
                          setCouponError(null);
                        }}
                        className="px-4 py-3 rounded-2xl bg-[#E31B23]/20 hover:bg-[#E31B23]/30 text-[#E4E4E7] text-xs font-bold transition-all cursor-pointer"
                      >
                        إلغاء الكود
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={couponLoading || !couponInput.trim()}
                      className="px-5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-black transition-all flex items-center gap-1.5 shrink-0 cursor-pointer shadow-md shadow-amber-500/20"
                    >
                      {couponLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Percent className="w-4 h-4" />
                      )}
                      <span>تطبيق كود الخصم</span>
                    </button>
                  </div>

                  {couponError && (
                    <div className="text-[11px] font-bold text-[#E31B23] bg-[#0D0D0F]/50 border border-[#B5121B]/60 p-2.5 rounded-xl">
                      {couponError}
                    </div>
                  )}

                  {/* Live Payable Amount Banner when Coupon is Entered */}
                  {appliedCoupon && (
                    <div className="p-3.5 rounded-2xl bg-emerald-950/60 border-2 border-emerald-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-fadeIn">
                      <div className="space-y-0.5">
                        <span className="text-xs font-black text-emerald-300 block">
                          ✅ تم تطبيق كود الخصم ({appliedCoupon.code}) بنجاح! (وفرت {currentDiscountAmount} ج.م)
                        </span>
                        <span className="text-[11px] text-slate-300 block">
                          {finalPayableAmount === 0
                            ? '🎉 خصم 100% — اضغط على الزر لفتح الكورس مجاناً الآن!'
                            : 'اختر الآن إحدى وسائل الدفع الأربع بالأسفل لسداد المبلغ بعد الخصم:'}
                        </span>
                      </div>
                      <div className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-sm text-center shrink-0 shadow-md">
                        المبلغ المطلوب دفعه: {finalPayableAmount} ج.م
                      </div>
                    </div>
                  )}

                  {appliedCoupon && finalPayableAmount === 0 && (
                    <button
                      type="button"
                      onClick={() => unlockCourseWith100CouponInDB(appliedCoupon.code)}
                      disabled={couponLoading}
                      className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-emerald-400 hover:from-emerald-300 hover:to-emerald-300 text-slate-950 font-black text-sm shadow-xl flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {couponLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Unlock className="w-5 h-5" />}
                      <span>فتح الكورس فوراً ومجاناً (خصم 100%) 🎓</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 2. THE 4 MAIN SUBSCRIPTION METHOD BUTTONS */}
              <div
                ref={paymentMethodsGridRef}
                className={`space-y-3 rounded-2xl p-2 transition-all duration-300 ${
                  highlightPaymentMethods ? 'ring-4 ring-emerald-400 bg-emerald-500/10' : ''
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs sm:text-sm font-black text-white">
                    اختر وسيلة الاشتراك والتفعيل الفوري ({finalPayableAmount} ج.م):
                  </span>
                  <span className="text-[11px] font-bold text-amber-400">طريقتان متاحتان</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* Button 2: Vodafone Cash */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPaymentTab('vodafone_cash');
                      setWalletError(null);
                      setTimeout(() => activePaymentPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
                    }}
                    className={`p-3.5 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-2 ${
                      selectedPaymentTab === 'vodafone_cash'
                        ? 'bg-gradient-to-b from-[#E31B23]/30 to-[#151515]/40 border-[#E31B23]/35 text-white shadow-lg shadow-[#E31B23]/20 scale-[1.02]'
                        : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-300'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black shadow-md ${
                      selectedPaymentTab === 'vodafone_cash' ? 'bg-[#E31B23] text-white' : 'bg-slate-800 text-[#E31B23]'
                    }`}>
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-xs sm:text-sm font-black block">فودافون كاش</span>
                      <span className="text-[10px] text-[#E4E4E7] font-bold block mt-0.5">Vodafone Cash</span>
                    </div>
                  </button>

                  {/* Button 3: Course Purchase Card */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPaymentTab('purchase_card');
                      setCodeError(null);
                      setTimeout(() => activePaymentPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
                    }}
                    className={`p-3.5 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-2 ${
                      selectedPaymentTab === 'purchase_card'
                        ? 'bg-gradient-to-b from-amber-500/30 to-amber-950/40 border-amber-400 text-white shadow-lg shadow-amber-500/20 scale-[1.02]'
                        : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-300'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black shadow-md ${
                      selectedPaymentTab === 'purchase_card' ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-amber-400'
                    }`}>
                      <Key className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-xs sm:text-sm font-black block">كارت شراء الكورس</span>
                      <span className="text-[10px] text-amber-300 font-bold block mt-0.5">كود التفعيل</span>
                    </div>
                  </button>
                </div>
              </div>

              {/* 3. ACTIVE PAYMENT METHOD PANEL */}
              <div ref={activePaymentPanelRef} className="pt-1">
                {/* PANEL A: VODAFONE CASH MANUAL TRANSFER */}
                {selectedPaymentTab === 'vodafone_cash' && (
                  <div className="p-4 sm:p-6 rounded-2xl bg-slate-950 border border-slate-800 space-y-4 animate-fadeIn">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full animate-pulse bg-[#E31B23]" />
                        <span className="text-xs sm:text-sm font-black text-white">
                          الدفع والتحويل عبر فودافون كاش (Vodafone Cash) — المبلغ المطلوب: {finalPayableAmount} ج.م
                        </span>
                      </div>
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-md font-mono border bg-[#0D0D0F]/80 text-[#E31B23] border-[#B5121B]/60">
                        Vodafone Cash
                      </span>
                    </div>

                    {/* Recipient Number Box */}
                    <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-700/80 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg text-white flex items-center justify-center font-black shrink-0 shadow-md bg-[#E31B23]">
                          <Smartphone className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">
                            رقم فودافون كاش المعتمد لاستلام التحويل:
                          </span>
                          <span className="text-base sm:text-lg font-black font-mono text-white tracking-wider select-all">
                            {effectiveReceivingWallet}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(effectiveReceivingWallet);
                          setCopiedWalletNumber(true);
                          setTimeout(() => setCopiedWalletNumber(false), 2500);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95 shrink-0"
                      >
                        {copiedWalletNumber ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>تم النسخ!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ الرقم</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Optional QR Code */}
                    {course.paymentQrCode && (
                      <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-400/40 flex flex-col sm:flex-row items-center gap-4">
                        <div
                          onClick={() => setShowQrModal(true)}
                          className="w-32 h-32 rounded-2xl bg-white p-2 border-2 border-amber-400 shrink-0 cursor-pointer hover:scale-105 transition-transform shadow-md"
                          title="اضغط لتكبير الباركود"
                        >
                          <img
                            src={course.paymentQrCode}
                            alt="باركود الدفع"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="space-y-2 text-center sm:text-right flex-1">
                          <h5 className="text-xs sm:text-sm font-black text-amber-300">
                            📱 مسح باركود الدفع السريع (QR Code)
                          </h5>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            يمكنك فتح تطبيق فودافون كاش ومسح الباركود لتحويل قيمة الاشتراك (<b>{finalPayableAmount} ج.م</b>) مباشرةً.
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowQrModal(true)}
                            className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>تكبير صورة الباركود</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Sender & Reference Inputs */}
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                          <span>رقم فودافون كاش الذي قمت بالتحويل منه:</span>
                          <span className="text-[#E31B23] font-black">*</span>
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={senderWalletPhone}
                          onChange={(e) => setSenderWalletPhone(e.target.value)}
                          placeholder="مثال: 01012345678"
                          className="w-full px-4 py-3 rounded-2xl bg-slate-900 border border-slate-700 text-white placeholder-slate-500 text-sm font-bold font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400 text-right"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-200 flex items-center justify-between">
                          <span>رقم العملية المرجعي (Transaction Reference - اختياري):</span>
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={transactionRefId}
                          onChange={(e) => setTransactionRefId(e.target.value)}
                          placeholder="أدخل رقم العملية الموجود في إيصال التحويل أو الرسالة"
                          className="w-full px-4 py-3 rounded-2xl bg-slate-900 border border-slate-700 text-white placeholder-slate-500 text-sm font-bold font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400 text-right"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-amber-300 flex items-center justify-between">
                          <span>📸 إرفاق صورة إيصال التحويل (للتفعيل السريع من قسم مراجعة الإيصالات):</span>
                        </label>
                        <label className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-2xl border-2 border-dashed border-amber-400/50 hover:border-amber-400 bg-slate-900/80 text-xs font-black text-amber-300 cursor-pointer transition">
                          <FileDown className="w-4 h-4" />
                          <span>
                            {receiptImageUrl
                              ? 'تم إرفاق صورة إيصال الدفع بنجاح ✓ (اضغط لتغييرها)'
                              : 'اضغط هنا لرفع صورة إيصال التحويل (فودافون كاش)'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleReceiptImageChange}
                            className="hidden"
                          />
                        </label>
                        {receiptImageUrl && (
                          <div className="relative mt-2 inline-block">
                            <img
                              src={receiptImageUrl}
                              alt="معاينة الإيصال"
                              className="max-h-40 rounded-xl border border-amber-400/50 object-contain mx-auto"
                            />
                            <button
                              type="button"
                              onClick={() => setReceiptImageUrl('')}
                              className="mt-1 text-[11px] text-[#E31B23] font-black hover:underline block"
                            >
                              حذف الصورة المرفقة
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {walletError && (
                      <div className="p-3.5 rounded-2xl bg-[#0D0D0F]/60 border border-[#B5121B] text-xs font-bold text-[#E4E4E7] flex items-start gap-2">
                        <span className="shrink-0 mt-0.5">⚠️</span>
                        <div className="flex-1 leading-relaxed">{walletError}</div>
                      </div>
                    )}

                    {walletSuccess && (
                      <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-800 text-xs font-bold text-emerald-300 flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <div className="flex-1 leading-relaxed">{walletSuccess}</div>
                      </div>
                    )}

                    {activePendingOrder && activePendingOrder.status === 'Pending' && (
                      <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 space-y-2 animate-pulse">
                        <div className="flex items-center justify-between text-xs font-black text-amber-300">
                          <span className="flex items-center gap-2">
                            <Radio className="w-4 h-4 text-amber-400 animate-spin" />
                            <span>جاري التحقق من التحويل وتفعيل الكورس...</span>
                          </span>
                          <span className="font-mono text-[10px] bg-amber-500/20 px-2 py-0.5 rounded">
                            #{activePendingOrder.id}
                          </span>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleWalletCheckout}
                      disabled={walletLoading}
                      className="w-full py-4 rounded-2xl font-black text-sm shadow-xl transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 active:scale-98 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-amber-500/20"
                    >
                      {walletLoading ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>جاري تسجيل وتوثيق طلب الاشتراك...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-5 h-5" />
                          <span>
                            تأكيد تحويل فودافون كاش ({finalPayableAmount} ج.م) وتفعيل الكورس 🚀
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* PANEL C: COURSE PURCHASE CARD (كارت شراء الكورس) */}
                {selectedPaymentTab === 'purchase_card' && (
                  <form
                    onSubmit={handleRedeemCode}
                    className="p-5 sm:p-6 rounded-2xl bg-slate-950 border-2 border-amber-400/50 space-y-4 animate-fadeIn"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center font-black shrink-0 shadow-md">
                          <Key className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs sm:text-sm font-black text-amber-300 block">
                            تفعيل الكورس بواسطة كارت شراء الكورس
                          </span>
                          <span className="text-[11px] text-slate-400 block">
                            أدخل الكود الموجود على كارت شراء الكورس ليتم فحصه في قاعدة البيانات وفتح الكورس فوراً
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        value={enteredCode}
                        onChange={(e) => setEnteredCode(e.target.value.toUpperCase())}
                        placeholder="أدخل كود كارت شراء الكورس هنا (مثال: MTAF-PHIL-9821)"
                        className="w-full pl-4 pr-11 py-3.5 rounded-2xl border-2 border-amber-400/60 bg-slate-900 text-white placeholder-slate-500 text-xs sm:text-sm font-black font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400 text-center"
                      />
                      <Key className="w-5 h-5 text-amber-400 absolute right-3.5 top-3.5 pointer-events-none" />
                    </div>

                    {codeError && (
                      <div className="text-xs font-bold text-[#E4E4E7] bg-[#0D0D0F]/60 border border-[#B5121B] p-3 rounded-xl">
                        {codeError}
                      </div>
                    )}

                    {codeSuccess && (
                      <div className="text-xs font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-800 p-3 rounded-xl flex items-center justify-center gap-1.5">
                        <Check className="w-4 h-4 text-emerald-400" />
                        <span>{codeSuccess}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-amber-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Unlock className="w-5 h-5" />
                      <span>تفعيل كارت شراء الكورس وفتح المحتوى الآن 🚀</span>
                    </button>
                  </form>
                )}
              </div>

              {/* QR Modal */}
              {showQrModal && course.paymentQrCode && (
                <div
                  className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
                  onClick={() => setShowQrModal(false)}
                >
                  <div
                    className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-black text-slate-900">باركود استلام اشتراك الكورس</h4>
                      <button
                        type="button"
                        onClick={() => setShowQrModal(false)}
                        className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 font-black"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="w-64 h-64 mx-auto bg-white p-2 rounded-2xl border-2 border-slate-200">
                      <img
                        src={course.paymentQrCode}
                        alt="QR Code"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <p className="text-xs font-bold text-slate-600">
                      الرقم المرتبط: <span className="font-mono font-black text-slate-900">{effectiveReceivingWallet}</span>
                    </p>
                  </div>
                </div>
              )}

            </div>
          )}

          {/* Contact Supervisor Box */}
          <div className="pt-4 border-t border-slate-200/80 max-w-xl mx-auto space-y-2 text-center">
            <span className="text-xs text-slate-500 font-bold block">
              هل تواجه أي مشكلة أو تود المساعدة في الاشتراك؟
            </span>

            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <a
                href={supervisorWhatsappLink}
                target="_blank"
                rel="noreferrer"
                className="px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-all shadow-md shadow-emerald-200 flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>تواصل مع الإدارة عبر واتساب (01551955096)</span>
              </a>
            </div>
          </div>
          </div>
          )}
        </div>
      ) : (
        /* Enrolled Content Area */
        <div className="space-y-8">
          {/* ========================================================================= */}
          {/* TOP STAGE: DEDICATED MEDIA & EXAM CONFIRMATION AREA (أعلى فهرس الدروس) */}
          {/* ========================================================================= */}
          <div ref={topMediaRef} className="scroll-mt-6">
            {activeTopMedia?.type === 'video' ? (
              (() => {
                const topVid = activeTopMedia.video;
                const liveInfo = getVideoLiveInfo(topVid);

                if (liveInfo.isAgora) {
                  const isLiveNow = liveInfo.effectiveStatus === 'live';
                  const isEnded = liveInfo.effectiveStatus === 'ended';
                  const hasValidDate = Boolean(liveInfo.scheduledAtIso && !Number.isNaN(liveInfo.scheduledMs));
                  const countdown = hasValidDate && liveInfo.scheduledMs > liveNowTick
                    ? formatCountdownParts(liveInfo.scheduledMs)
                    : null;

                  // Build inline session object when live so the full interactive Studio Room renders immediately inside the video area
                  const rawTopUrl = String((topVid as any).originalUrl || topVid.url || '');
                  const topChannel = (
                    topVid.agoraChannel ||
                    (rawTopUrl.startsWith('agora://') ? rawTopUrl.replace(/^agora:\/\//, '') : '') ||
                    `room_${course.id}_${topVid.id}`
                  ).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);

                  const inlineStudioSession: LiveClassSession | null =
                    isLiveNow && currentUser
                      ? liveInfo.session || {
                          id: topVid.liveSessionId || `live_${course.id}_${topVid.id}`,
                          courseId: course.id,
                          courseTitle: course.title,
                          lessonVideoId: topVid.id,
                          title: topVid.title,
                          description: topVid.description || '',
                          teacherId: course.instructorId || 'teacher',
                          teacherName: course.teacherName || course.instructor || 'المعلمة',
                          scheduledAt: liveInfo.scheduledAtIso || new Date().toISOString(),
                          durationMinutes: 60,
                          agoraChannel: topChannel,
                          status: 'live',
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
                        }
                      : null;

                  return (
                    <div className="space-y-3 animate-fadeIn">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <div className="flex items-center gap-2 text-xs font-black text-slate-700 dark:text-slate-200 flex-wrap">
                          <Radio className={`w-4 h-4 ${isLiveNow ? 'text-[#E31B23] animate-pulse' : 'text-[#E31B23]'}`} />
                          <span>{topVid.title}</span>
                          {activeTopMedia.lessonTitle && (
                            <span className="text-slate-400 font-bold">• {activeTopMedia.lessonTitle}</span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              isLiveNow
                                ? 'bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/20'
                                : isEnded
                                ? 'bg-slate-200 text-slate-700'
                                : liveInfo.isAwaitingTeacherStart
                                ? 'bg-amber-100 text-amber-800 border border-amber-300 animate-pulse'
                                : 'bg-[#F3F4F6] text-[#151515] border border-[#E4E4E7]'
                            }`}
                          >
                            {isLiveNow
                              ? '🔴 بث مباشر شغال الآن'
                              : isEnded
                              ? 'انتهى البث'
                              : liveInfo.isAwaitingTeacherStart
                              ? '⏳ حان الموعد — في انتظار بدء المعلمة'
                              : '📅 مجدول للعرض المباشر'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {isLiveNow && inlineStudioSession && (
                            <button
                              type="button"
                              onClick={() => handleOpenInteractiveStudio(topVid, false)}
                              className="px-3.5 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                              <span>ملء الشاشة الكامل للقاعة</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleCloseTopMedia}
                            className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#E31B23]/15 hover:text-[#B5121B] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>إغلاق والعودة للكورس</span>
                          </button>
                        </div>
                      </div>

                      {isLiveNow && inlineStudioSession && currentUser ? (
                        <div className="rounded-3xl border-2 border-[#E31B23]/50 bg-gradient-to-br from-[#0D0D0F] via-[#151515] to-[#0D0D0F] text-white p-8 sm:p-10 shadow-2xl space-y-5 text-center">
                          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#E31B23]/20 border border-[#E31B23]/50 flex items-center justify-center text-[#E31B23] shadow-lg">
                            <Radio className="w-8 h-8 animate-pulse" />
                          </div>
                          <div className="space-y-2 max-w-xl mx-auto">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E31B23]/20 text-[#E31B23] border border-[#E31B23]/40 text-xs font-black">
                              البث المباشر شغال الآن
                            </span>
                            <h3 className="text-lg sm:text-2xl font-black text-white">
                              {topVid.title}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                              افتحي قاعة البث المباشر المخصصة (مشاركة الشاشة والصوت فقط بدون كاميرا) عبر رابطها المستقل.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => handleOpenInteractiveStudio(topVid, false)}
                              className="px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-sm font-black flex items-center gap-2 cursor-pointer shadow-lg shadow-[#E31B23]/30 transition-all"
                            >
                              <Maximize2 className="w-4 h-4" />
                              <span>{isAdminOrTeacher ? 'فتح استوديو البث المخصص' : 'دخول قاعة البث المباشر الآن'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Scheduled / Pre-Broadcast Date & Phone Notification Card (Instead of Agora Spinner) */
                        <div className="rounded-3xl border-2 border-[#E31B23]/20 dark:border-[#E31B23]/35 bg-gradient-to-br from-slate-900 via-[#151515] to-slate-950 text-white p-6 sm:p-8 shadow-2xl space-y-6 text-center">
                          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#E31B23]/20 border border-[#E31B23]/40 flex items-center justify-center text-[#E4E4E7] shadow-lg">
                            {liveInfo.isAwaitingTeacherStart ? (
                              <Radio className="w-8 h-8 text-amber-400 animate-pulse" />
                            ) : (
                              <Calendar className="w-8 h-8" />
                            )}
                          </div>

                          <div className="space-y-2 max-w-xl mx-auto">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30 text-xs font-black">
                              <Clock className="w-3.5 h-3.5" />
                              <span>
                                {isEnded
                                  ? 'انتهى عرض هذا البث المباشر'
                                  : liveInfo.isAwaitingTeacherStart
                                  ? 'حان الموعد المحدد للمحاضرة — في انتظار بدء المعلمة للبث المباشر ⏳'
                                  : 'موعد عرض المحاضرة المباشرة'}
                              </span>
                            </span>
                            <h3 className="text-lg sm:text-2xl font-black text-white">
                              {liveInfo.isAwaitingTeacherStart
                                ? 'المعلمة تجهز السبورة والمذكرات التفاعلية حالياً ⏳'
                                : hasValidDate
                                ? new Date(liveInfo.scheduledMs).toLocaleString('ar-EG', {
                                    weekday: 'long',
                                    year: 'numeric',
                                    month: 'long',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'سيتم تحديد موعد البث المباشر قريباً من قِبل المعلمة'}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                              {isEnded
                                ? 'انتهى البث المباشر لهذه الحصة. إذا أضافت المعلمة تسجيلاً أو ملفات فستجدها في محتوى الحصة.'
                                : liveInfo.isAwaitingTeacherStart
                                ? 'لقد حان الموعد المحدد للمحاضرة المباشرة. سيتم نقلك تلقائياً للقاعة التفاعلية وستصلك رسالة إشعار على هاتفك فور ضغط المعلمة على زر بدء البث المباشر.'
                                : 'بمجرد حلول موعد البث وبدء المعلمة للمحاضرة، ستصلك رسالة إشعار على هاتفك تلقائياً، وعند الدخول ستجد السبورة والملفات والأزرار التفاعلية الخاصة بالمعلمة.'}
                            </p>
                          </div>

                          {liveInfo.isAwaitingTeacherStart && (
                            <div className="flex justify-center">
                              <button
                                type="button"
                                disabled={isRefreshingLiveSessions}
                                onClick={() => void refreshCourseLiveSessions(true)}
                                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-black flex items-center gap-2 cursor-pointer transition-all shadow-md active:scale-98"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 text-amber-300 ${isRefreshingLiveSessions ? 'animate-spin' : ''}`} />
                                <span>{isRefreshingLiveSessions ? 'جاري فحص حالة البث...' : 'فحص وتحديث حالة البث الآن 🔄'}</span>
                              </button>
                            </div>
                          )}

                          {countdown && !isEnded && !liveInfo.isAwaitingTeacherStart && (
                            <div className="grid grid-cols-4 gap-2.5 max-w-md mx-auto" dir="ltr">
                              <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                                <div className="text-xl sm:text-2xl font-black text-amber-300">{countdown.days}</div>
                                <div className="text-[11px] font-bold text-slate-300">يوم</div>
                              </div>
                              <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                                <div className="text-xl sm:text-2xl font-black text-white">{countdown.hours}</div>
                                <div className="text-[11px] font-bold text-slate-300">ساعة</div>
                              </div>
                              <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                                <div className="text-xl sm:text-2xl font-black text-white">{countdown.mins}</div>
                                <div className="text-[11px] font-bold text-slate-300">دقيقة</div>
                              </div>
                              <div className="p-3 rounded-2xl bg-white/10 border border-white/15">
                                <div className="text-xl sm:text-2xl font-black text-[#E31B23]">{countdown.secs}</div>
                                <div className="text-[11px] font-bold text-slate-300">ثانية</div>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                            {!isEnded && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const perm = await requestDeviceNotificationPermission();
                                  setNotifPermissionState(perm);
                                  if (perm === 'granted') {
                                    await showDeviceNotification({
                                      title: 'تم تفعيل تنبيهات البث المباشر على هاتفك',
                                      body: `ستصلك رسالة على الهاتف فور بدء محاضرة "${topVid.title}".`,
                                      tag: `live_sched_${topVid.id}`,
                                      url: `/course/${course.id}`,
                                    });
                                    setLiveStudioMsg('✅ تم تفعيل إشعارات الهاتف بنجاح! ستصلك رسالة فور بدء المحاضرة.');
                                  } else if (perm === 'denied') {
                                    setLiveStudioMsg('⚠️ الإشعارات محظورة من إعدادات المتصفح. افتح قفل المتصفح واختر السماح بالإشعارات.');
                                  }
                                }}
                                className={`px-5 py-3 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition-all shadow-lg ${
                                  notifPermissionState === 'granted'
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-[#E31B23] hover:bg-[#B5121B] text-white'
                                }`}
                              >
                                <Bell className="w-4 h-4" />
                                <span>
                                  {notifPermissionState === 'granted'
                                    ? 'إشعارات الهاتف مفعّلة للمحاضرة ✅'
                                    : 'تفعيل إشعار الهاتف فور بدء البث 🔔'}
                                </span>
                              </button>
                            )}

                            {isAdminOrTeacher && (
                              <>
                                <button
                                  type="button"
                                  disabled={isPreparingLiveStudio}
                                  onClick={() => handleOpenInteractiveStudio(topVid, false)}
                                  className="px-5 py-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/20 text-white font-black text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition-all"
                                >
                                  <FolderOpen className="w-4 h-4 text-amber-300" />
                                  <span>تجهيز السبورة والملفات قبل البث</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isPreparingLiveStudio}
                                  onClick={() => handleOpenInteractiveStudio(topVid, true)}
                                  className="px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs sm:text-sm flex items-center gap-2 cursor-pointer shadow-xl shadow-[#E31B23]/30 transition-all"
                                >
                                  <Radio className="w-4 h-4 animate-pulse" />
                                  <span>
                                    {isPreparingLiveStudio
                                      ? 'جاري الفتح وإرسال الإشعارات...'
                                      : 'بدء البث المباشر وإرسال إشعار لهواتف الطلاب الآن 🚀'}
                                  </span>
                                </button>
                              </>
                            )}
                          </div>

                          {liveStudioMsg && (
                            <div className="max-w-lg mx-auto p-3 rounded-2xl bg-white/10 border border-white/20 text-xs font-bold text-amber-200">
                              {liveStudioMsg}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                /* Standard Recorded Video Player */
                return (
                  <div className="space-y-3 animate-fadeIn">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <div className="flex items-center gap-2 text-xs font-black text-slate-700 dark:text-slate-200">
                        <Video className="w-4 h-4 text-[#151515]" />
                        <span>{topVid.title}</span>
                        {activeTopMedia.lessonTitle && (
                          <span className="text-slate-400 font-bold">• {activeTopMedia.lessonTitle}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleCloseTopMedia}
                        className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#E31B23]/15 hover:text-[#B5121B] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>إغلاق الفيديو والعودة للكورس</span>
                      </button>
                    </div>
                    <div className="w-full max-w-full rounded-xl sm:rounded-2xl overflow-hidden border border-slate-800 shadow-2xl bg-black">
                      <Suspense fallback={<div className="aspect-video w-full flex items-center justify-center bg-slate-950 text-white text-xs font-bold">جاري تحميل المشغل...</div>}>
                        <SecureVideoPlayer
                          key={topVid.id || topVid.url || 'top-video'}
                          video={{
                            ...topVid,
                            courseId: course.id,
                            ...(activeTopMedia.lessonId || (topVid as any).lessonId
                              ? { lessonId: activeTopMedia.lessonId || (topVid as any).lessonId }
                              : {}),
                          }}
                          currentUser={currentUser}
                          onEnded={() => handleMarkVideoCompleted(topVid.id || topVid.url)}
                        />
                      </Suspense>
                    </div>
                  </div>
                );
              })()
            ) : activeTopMedia?.type === 'pdf' ? (
              /* 2. TOP PDF VIEWER VIEW */
              <div className="rounded-[32px] border-2 border-[#E31B23]/80 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xl space-y-4 animate-fadeIn">
                {/* PDF Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-[#E31B23]/10 text-[#E31B23] dark:bg-[#E31B23]/15 dark:text-[#FFFFFF]">
                        عارض المذكرات والملفات (المنطقة العلوية)
                      </span>
                      {activeTopMedia.lessonTitle && (
                        <span className="text-xs text-slate-500 font-bold">
                          ملف تابع لـ: {activeTopMedia.lessonTitle}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <FileText className="w-5 h-5 text-[#E31B23]" />
                      <span>{activeTopMedia.pdf.title}</span>
                    </h3>
                  </div>

                  {/* Action buttons */}
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <a
                      href={activeTopMedia.pdf.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5"
                      title="فتح في صفحة جديدة"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>فتح بتبويب مستقل</span>
                    </a>

                    <a
                      href={activeTopMedia.pdf.fileUrl}
                      download={activeTopMedia.pdf.title + '.pdf'}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
                      title="تحميل الملف على جهازك"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تحميل الملف</span>
                    </a>

                    <button
                      onClick={handleCloseTopMedia}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-[#E31B23]/15 hover:text-[#B5121B] hover:border-[#E31B23] text-slate-600 text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>إغلاق الملف</span>
                    </button>
                  </div>
                </div>

                {/* Cross-platform PDF Viewer (PDF.js canvas + Drive/Docs fallback) */}
                <Suspense
                  fallback={
                    <div className="w-full h-[520px] sm:h-[620px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                      <Loader2 className="w-7 h-7 animate-spin text-[#E31B23]" />
                    </div>
                  }
                >
                  <PdfViewerFrame
                    fileUrl={activeTopMedia.pdf.fileUrl}
                    title={activeTopMedia.pdf.title}
                    className="w-full h-[520px] sm:h-[620px]"
                  />
                </Suspense>
              </div>
            ) : activeTopMedia?.type === 'exam_confirm' ? (
              /* 3. TOP EXAM ENTRANCE CONFIRMATION VIEW (تأكيد دخول الامتحان) */
              <div className="rounded-[32px] border-2 border-amber-400 bg-gradient-to-br from-amber-500/10 via-white to-[#E31B23]/10 p-6 sm:p-8 shadow-xl space-y-6 animate-fadeIn">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/80 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 shadow-xs">
                        بوابة تأكيد دخول الامتحان (المنطقة العلوية)
                      </span>
                      {activeTopMedia.lessonTitle && (
                        <span className="text-xs text-slate-600 font-bold">
                          الدرس: {activeTopMedia.lessonTitle}
                        </span>
                      )}
                      {activeTopMedia.videoTitle && (
                        <span className="text-xs text-slate-500 font-medium">
                          • كويز فيديو: {activeTopMedia.videoTitle}
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg sm:text-2xl font-black text-slate-900 flex items-center gap-2">
                      <HelpCircle className="w-6 h-6 text-amber-600" />
                      <span>{activeTopMedia.exam.title}</span>
                    </h3>
                  </div>

                  <button
                    onClick={handleCloseTopMedia}
                    className="self-start sm:self-center px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-black transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span>تراجع وإلغاء</span>
                  </button>
                </div>

                {/* Notice & Specifications */}
                <div className="space-y-4">
                  <p className="text-xs sm:text-sm text-slate-700 font-bold">
                    يرجى مراجعة تفاصيل وضوابط الاختبار بدقة قبل بدء احتساب العداد التنازلي:
                  </p>

                  {/* 4 Stat Cards */}
                  {(() => {
                    const exam = activeTopMedia.exam;
                    const result = currentUser?.examResults?.[exam.id];
                    const isUnderReview = result?.status === 'under_review';
                    const isPassed = Boolean(result && result.passed && !isUnderReview);
                    const maxAttempts = getEffectiveMaxAttempts(exam);
                    const attemptsCount = Number(result?.attemptsCount) || 0;
                    const hasExhausted = !isStaffPreview && attemptsCount >= maxAttempts;

                    return (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="p-4 rounded-2xl bg-white border border-amber-200/80 shadow-xs space-y-1 text-center">
                            <span className="text-2xl block">⏱️</span>
                            <span className="text-[11px] font-bold text-slate-500 block">مدة الامتحان</span>
                            <span className="text-base sm:text-lg font-black text-slate-900">
                              {exam.durationMinutes || 25} دقيقة
                            </span>
                          </div>

                          <div className="p-4 rounded-2xl bg-white border border-amber-200/80 shadow-xs space-y-1 text-center">
                            <span className="text-2xl block">❓</span>
                            <span className="text-[11px] font-bold text-slate-500 block">عدد الأسئلة</span>
                            <span className="text-base sm:text-lg font-black text-slate-900">
                              {exam.questions?.length || 0} أسئلة
                            </span>
                          </div>

                          <div className="p-4 rounded-2xl bg-white border border-amber-200/80 shadow-xs space-y-1 text-center">
                            <span className="text-2xl block">🎯</span>
                            <span className="text-[11px] font-bold text-slate-500 block">نسبة النجاح</span>
                            <span className="text-base sm:text-lg font-black text-emerald-600">
                              {exam.passingPercentage || 60}%
                            </span>
                          </div>

                          <div className="p-4 rounded-2xl bg-white border border-amber-200/80 shadow-xs space-y-1 text-center">
                            <span className="text-2xl block">🔄</span>
                            <span className="text-[11px] font-bold text-slate-500 block">
                              {isStaffPreview ? 'حد المحاولات للطلاب' : 'المحاولات المستخدمة'}
                            </span>
                            <span className={`text-base sm:text-lg font-black ${hasExhausted ? 'text-[#E31B23]' : 'text-slate-900'}`}>
                              {isStaffPreview ? `${maxAttempts} (معاينة إدارة)` : `${attemptsCount} من ${maxAttempts}`}
                            </span>
                          </div>
                        </div>

                        {/* Previous Result Banner if any */}
                        {attemptsCount > 0 && result && (
                          <div
                            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isPassed
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-[#E31B23]/10 border-[#E31B23]/20 text-[#B5121B] dark:text-[#FFFFFF]'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              {isPassed ? (
                                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                              ) : (
                                <AlertCircle className="w-5 h-5 text-[#E31B23] shrink-0" />
                              )}
                              <span className="text-xs sm:text-sm font-bold">
                                آخر نتيجة لك: {result.percentage}% ({result.score} من {result.maxScore}) — {isPassed ? 'تم الاجتياز بنجاح ✅' : 'لم يتم الاجتياز بعد ⚠️'}
                              </span>
                            </div>

                            <button
                              onClick={() => openExamScreen(exam, true)}
                              className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#E31B23]" />
                              <span>{hasExhausted ? 'عرض الدرجة المسجلة' : 'مراجعة النتيجة السابقة'}</span>
                            </button>
                          </div>
                        )}

                        {/* Exam Rules Checklist */}
                        <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2 text-xs text-amber-950">
                          <div className="font-black flex items-center gap-1.5 text-amber-900">
                            <ShieldCheck className="w-4 h-4 text-amber-600" />
                            <span>تعليمات هامة قبل بدء الامتحان:</span>
                          </div>
                          <ul className="space-y-1 font-medium text-[11px] sm:text-xs list-disc list-inside">
                            <li>يبدأ العداد الزمني بالعد التنازلي فور الضغط على زر "أؤكد دخولي للامتحان" بالأسفل.</li>
                            <li>يرجى الحفاظ على استقرار اتصال الإنترنت، وعدم إغلاق أو إعادة تحميل الصفحة أثناء الإجابة.</li>
                            <li>تأكد من الضغط على زر "تسليم الامتحان" في النهاية لتسجيل درجتك الرسمية بحسابك وتحديث تقدمك بالكورس.</li>
                          </ul>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                          {!hasExhausted ? (
                            <button
                              onClick={() => handleConfirmStartExam(exam)}
                              className="w-full sm:w-auto px-8 py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-sm shadow-xl shadow-amber-500/25 flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-[1.01]"
                            >
                              <Play className="w-4 h-4 fill-current" />
                              <span>
                                {isStaffPreview
                                  ? '👁️ معاينة الامتحان (وضع الإدارة — لا تُحتسب محاولة)'
                                  : '🚀 أؤكد دخولي للامتحان وبدء الوقت الآن'}
                              </span>
                            </button>
                          ) : (
                            <div className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-200 text-slate-600 font-black text-xs sm:text-sm flex items-center justify-center gap-2">
                              <Lock className="w-4 h-4" />
                              <span>تم استنفاد كافة المحاولات المسموحة لهذا الامتحان</span>
                            </div>
                          )}

                          <button
                            onClick={handleCloseTopMedia}
                            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm transition-all cursor-pointer"
                          >
                            ✕ إلغاء والعودة للفهرس
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            ) : null}
          </div>

          {/* LIVE COURSE SESSIONS STUDIO / SCHEDULE */}
          {(course.deliveryMode === 'live' ||
            courseLiveSessions.length > 0 ||
            (course.lessons || []).some((l) =>
              (l.videos || []).some((v) => isAgoraVideoItem(v))
            )) &&
            currentUser && (
              <Suspense fallback={<div className="p-6 text-center text-xs font-bold text-slate-500">جاري تحميل جدول البث المباشر...</div>}>
                <LiveSessionsHub
                  mode={isAdminOrTeacher ? 'teacher' : 'student'}
                  currentUser={currentUser}
                  courses={[course]}
                  filterCourseId={course.id}
                  onRequireAuth={onOpenAuth}
                  compact
                />
              </Suspense>
            )}

          {/* INLINE SKELETON WHILE COURSE LESSONS HYDRATE FROM SUMMARY */}
          {course._isCatalogSummary && !hasLessons && (
            <div className="space-y-3 py-2" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-16 w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800/50 animate-pulse"
                />
              ))}
            </div>
          )}

          {/* VIEW 1: INTEGRATED LESSONS VIEW */}
          {hasLessons && (
            <div className="space-y-8">
              {/* SECTION: LESSONS ACCORDION INDEX */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-black text-slate-900 text-base sm:text-lg flex items-center gap-2">
                      <Layers className="w-5 h-5 text-[#E31B23]" />
                      <span>فهرس دروس الكورس</span>
                    </h3>
                  </div>
                </div>

                {/* Lessons Vertical Accordion List */}
                <div className="space-y-2.5">
                  {course.lessons?.map((lesson, idx) => {
                    const isUnlocked = isCourseLessonUnlocked(course, idx, effectiveUserForLocks);
                    const isCompleted = isCourseLessonCompleted(course, lesson, effectiveUserForLocks);
                    const isExpanded = selectedLessonId === lesson.id;
                    const stats = getLessonProgressStats(course, lesson, effectiveUserForLocks);

                    const vCount = lesson.videos?.length || 0;
                    const pCount = lesson.pdfs?.length || 0;
                    const eCount = (lesson.exams?.length || 0) + (lesson.videos?.filter((v) => v.quiz)?.length || 0);

                    return (
                      <div
                        key={lesson.id}
                        id={`lesson_accordion_${lesson.id}`}
                        className={`rounded-3xl border-2 transition-all overflow-hidden ${
                          !isUnlocked
                            ? 'bg-slate-50/90 border-slate-200 opacity-80'
                            : isExpanded
                            ? 'bg-white border-[#27272A] shadow-xl ring-2 ring-[#27272A]/20'
                            : isCompleted
                            ? 'bg-white border-emerald-300 hover:border-emerald-500 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-[#E31B23]/40 hover:shadow-sm'
                        }`}
                      >
                        {/* 1. LESSON HEADER ROW (يظهر اسم الدرس بوضوح ومعلوماته الأساسية) */}
                        <div
                          onClick={() => {
                            if (isUnlocked) {
                              setSelectedLessonId(isExpanded ? null : lesson.id);
                            } else {
                              setLockNotice(
                                `الدرس (${idx + 1}: ${lesson.title}) مقفل حالياً 🔒. يجب عليك إتمام جميع فيديوهات واختبارات الدرس السابق (${idx}) أولاً لفتحه.`
                              );
                            }
                          }}
                          className={`px-3.5 py-2.5 sm:px-4 sm:py-3 cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-2.5 transition-all select-none ${
                            isExpanded ? 'bg-[#F3F4F6]/50 border-b border-[#E4E4E7]' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          {/* Title & Info */}
                          <div className="flex items-start gap-2.5 sm:gap-3 flex-1">
                            <div
                              className={`w-9 h-9 rounded-xl font-black text-xs flex items-center justify-center shrink-0 shadow-xs transition-all ${
                                !isUnlocked
                                  ? 'bg-slate-200 text-slate-500'
                                  : isCompleted
                                  ? 'bg-emerald-600 text-white'
                                  : isExpanded
                                  ? 'bg-[#0D0D0F] text-white shadow-md shadow-black/20'
                                  : 'bg-[#F3F4F6] dark:bg-[#27272A] text-[#151515] dark:text-[#FFFFFF]'
                              }`}
                            >
                              {!isUnlocked ? (
                                <Lock className="w-4 h-4" />
                              ) : isCompleted ? (
                                <CheckCircle2 className="w-4 h-4" />
                              ) : (
                                <span>{idx + 1}</span>
                              )}
                            </div>

                            <div className="space-y-0.5 flex-1 min-w-0">
                              <h4 className="font-black text-slate-900 text-xs sm:text-sm leading-snug">
                                {lesson.title}
                              </h4>

                              {lesson.description && (
                                <p className="text-[11px] text-slate-500 font-medium line-clamp-1">
                                  {lesson.description}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Progress bar & Toggle action button */}
                          <div className="flex flex-row md:flex-col items-center md:items-end justify-between md:justify-center gap-1.5 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                            {isUnlocked && (
                              <div className="text-left space-y-0.5 w-28 md:w-36">
                                <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                                  <span>الإنجاز:</span>
                                  <span className="font-black text-[#151515]">{stats.percentage}%</span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                  <div
                                    className={`h-full transition-all duration-300 ${
                                      isCompleted ? 'bg-emerald-500' : 'bg-[#0D0D0F]'
                                    }`}
                                    style={{ width: `${stats.percentage}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {isAdminOrTeacher && (
                              <div
                                className="flex items-center gap-1.5 flex-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleOpenManager({ initialLessonId: lesson.id, initialEditingLessonId: lesson.id })}
                                  className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 text-[11px] font-black flex items-center gap-1 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                  title="تعديل الحصة"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>تعديل الحصة</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenManager({ initialLessonId: lesson.id, initialAddingVideoLessonId: lesson.id })}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[11px] font-black flex items-center gap-1 border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer"
                                  title="إضافة فيديو للحصة"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>إضافة فيديو</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRequestDeleteLesson(lesson.id, lesson.title)}
                                  className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 text-[11px] font-black flex items-center gap-1 border border-red-200 dark:border-red-800 transition-colors cursor-pointer"
                                  title="حذف الحصة بالكامل"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>حذف الحصة</span>
                                </button>
                              </div>
                            )}

                            <div
                              className={`px-3 py-1.5 rounded-xl font-black text-[11px] flex items-center gap-1.5 transition-all shadow-xs ${
                                !isUnlocked
                                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                  : isExpanded
                                  ? 'bg-[#0D0D0F] text-white shadow-black/20'
                                  : 'bg-slate-100 text-slate-700 hover:bg-[#0D0D0F] hover:text-white'
                              }`}
                            >
                              {!isUnlocked ? (
                                <>
                                  <Lock className="w-3 h-3" />
                                  <span>الدرس مقفل 🔒</span>
                                </>
                              ) : isExpanded ? (
                                <>
                                  <span>إغلاق محتوى الدرس 🔼</span>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                </>
                              ) : (
                                <>
                                  <span>فتح محتوى الدرس ⬇️</span>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 2. IN-PLACE LESSON CONTENT (يفتح محتوى الدرس تحت اسم الدرس في نفس المكان مباشرة) */}
                        {isExpanded && isUnlocked && (
                          <div className="p-2 sm:p-2.5 bg-slate-50/60 space-y-2 animate-fadeIn border-t border-slate-100">


                            {/* Videos & Quizzes Section */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                                  <Video className="w-3.5 h-3.5 text-[#151515]" />
                                  <span>فيديوهات الشرح والكويزات التابعة لها ({lesson.videos?.length || 0}):</span>
                                </h4>
                              </div>

                              {lesson.videos && lesson.videos.length > 0 ? (
                                <div className="space-y-1.5">
                                  {lesson.videos.map((vid, vidIdx) => {
                                    const isVidUnlocked = isLessonVideoUnlocked(course, lesson, vidIdx, effectiveUserForLocks);
                                    const isVidCompleted = isVideoCompleted(vid.id || vid.url, currentUser);
                                    const isTopPlaying = activeTopMedia?.type === 'video' && activeTopMedia.video.id === vid.id;
                                    const isDueVideo = dueVideoInfo?.video.id === vid.id;

                                    // Dedicated Quiz under this video
                                    const quiz = getVideoQuiz(lesson, vid, vidIdx);
                                    const isQuizUnlocked = isLessonVideoQuizUnlocked(course, lesson, vidIdx, effectiveUserForLocks);
                                    const quizResult = quiz ? getExamResult(quiz.id) : undefined;
                                    const isQuizUnderReview = quizResult?.status === 'under_review';
                                    const isQuizPassed = Boolean(quizResult && quizResult.passed && !isQuizUnderReview);
                                    const maxAttempts = getEffectiveMaxAttempts(quiz);
                                    const attemptsCount = Number(quizResult?.attemptsCount) || 0;
                                    const hasExhaustedAttempts = !isStaffPreview && attemptsCount >= maxAttempts;

                                    return (
                                      <div
                                        key={vid.id}
                                        className={`rounded-xl border-2 p-2 sm:p-2.5 transition-all space-y-1.5 bg-white ${
                                          !isVidUnlocked
                                            ? 'border-slate-200 opacity-75'
                                            : isTopPlaying
                                            ? 'border-[#27272A] shadow-md ring-2 ring-[#27272A]/20 bg-[#F3F4F6]/40'
                                            : isDueVideo
                                            ? 'border-[#27272A]/60 shadow-sm bg-[#F3F4F6]/25'
                                            : isVidCompleted && (!quiz || isQuizPassed)
                                            ? 'border-emerald-200 bg-emerald-50/20'
                                            : 'border-slate-200 hover:border-[#E31B23]/40'
                                        }`}
                                      >
                                        {/* 1. Video Row */}
                                        <div className="flex flex-row items-center justify-between gap-2">
                                          <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <div
                                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 font-black ${
                                                !isVidUnlocked
                                                  ? 'bg-slate-200 text-slate-500'
                                                  : isVidCompleted
                                                  ? 'bg-emerald-600 text-white'
                                                  : isTopPlaying
                                                  ? 'bg-[#0D0D0F] text-white shadow-md shadow-black/30 animate-pulse ring-2 ring-[#27272A]'
                                                  : isDueVideo
                                                  ? 'bg-[#0D0D0F] text-white shadow-md shadow-black/30'
                                                  : 'bg-[#0D0D0F] text-white shadow-xs'
                                              }`}
                                            >
                                              {!isVidUnlocked ? (
                                                <Lock className="w-4 h-4" />
                                              ) : isVidCompleted ? (
                                                <CheckCircle2 className="w-4 h-4" />
                                              ) : (
                                                <Play className="w-4 h-4 fill-current" />
                                              )}
                                            </div>

                                            <div className="space-y-0.5 min-w-0 flex-1">
                                                <div className="flex items-center gap-1 flex-wrap">
                                                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-[#0D0D0F]/10 text-[#151515]">
                                                    فيديو {vidIdx + 1} من {lesson.videos.length}
                                                  </span>
                                                  {(() => {
                                                    const rowLiveInfo = getVideoLiveInfo(vid);
                                                    if (!rowLiveInfo.isAgora) return null;
                                                    return (
                                                      <>
                                                        <span
                                                          className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border ${
                                                            rowLiveInfo.effectiveStatus === 'live'
                                                              ? 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/20 animate-pulse'
                                                              : rowLiveInfo.effectiveStatus === 'ended'
                                                              ? 'bg-slate-100 text-slate-600 border-slate-200'
                                                              : rowLiveInfo.isAwaitingTeacherStart
                                                              ? 'bg-amber-100 text-amber-800 border-amber-300 animate-pulse'
                                                              : 'bg-[#F3F4F6] dark:bg-[#27272A] text-[#151515] dark:text-[#FFFFFF] border-[#E4E4E7] dark:border-[#27272A]'
                                                          }`}
                                                        >
                                                          {rowLiveInfo.effectiveStatus === 'live'
                                                            ? '🔴 البث المباشر شغال الآن'
                                                            : rowLiveInfo.effectiveStatus === 'ended'
                                                            ? 'انتهى البث المباشر'
                                                            : rowLiveInfo.isAwaitingTeacherStart
                                                            ? '⏳ حان الموعد (في انتظار المعلمة)'
                                                            : rowLiveInfo.scheduledAtIso && !Number.isNaN(rowLiveInfo.scheduledMs)
                                                            ? `📅 موعد البث: ${new Date(rowLiveInfo.scheduledMs).toLocaleString('ar-EG', {
                                                                month: 'short',
                                                                day: 'numeric',
                                                                hour: '2-digit',
                                                                minute: '2-digit',
                                                              })}`
                                                            : '📅 بث مباشر مجدول'}
                                                        </span>
                                                      </>
                                                    );
                                                  })()}

                                                  {!isVidUnlocked ? (
                                                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-700 flex items-center gap-1">
                                                      <Lock className="w-2.5 h-2.5" />
                                                      <span>مقفل (أكمل الفيديو والكويز السابق أولاً)</span>
                                                    </span>
                                                  ) : isVidCompleted ? (
                                                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                                                      <Check className="w-2.5 h-2.5 text-emerald-600" />
                                                      <span>تمت المشاهدة ✅</span>
                                                    </span>
                                                  ) : (
                                                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-[#F3F4F6] text-[#151515] border border-[#E4E4E7]">
                                                      متاح للمشاهدة الآن
                                                    </span>
                                                  )}
                                                </div>

                                                <h5 className="font-black text-slate-900 text-xs sm:text-sm leading-tight truncate flex items-center gap-1.5 flex-wrap">
                                                  <span>{vid.title}</span>
                                                </h5>

                                                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                                                  <span className="flex items-center gap-1 shrink-0">
                                                    <Clock className="w-3 h-3 text-slate-400" />
                                                    <span>{vid.duration || '30 دقيقة'}</span>
                                                  </span>
                                                  {vid.description && <span className="truncate">• {vid.description}</span>}
                                                </div>
                                              </div>
                                            </div>

                                            {/* Video Action Button (تشغيل في المنطقة العلوية) */}
                                            <div className="flex items-center gap-1.5 shrink-0">
                                              {isVidUnlocked ? (
                                                (() => {
                                                  const rowLive = getVideoLiveInfo(vid);
                                                  const mobileLabel = isTopPlaying
                                                    ? 'يُعرض الآن 🎬'
                                                    : rowLive.isAgora
                                                    ? rowLive.effectiveStatus === 'live'
                                                      ? 'دخول البث 🔴'
                                                      : rowLive.isAwaitingTeacherStart
                                                      ? 'في انتظار المعلمة ⏳'
                                                      : 'موعد البث 📅'
                                                    : isDueVideo
                                                    ? 'تشغيل الآن'
                                                    : 'تشغيل';
                                                  const desktopLabel = isTopPlaying
                                                    ? 'يُعرض الآن بالمشغل العلوي 🎬'
                                                    : rowLive.isAgora
                                                    ? rowLive.effectiveStatus === 'live'
                                                      ? 'دخول البث التفاعلي الآن 🔴'
                                                      : isAdminOrTeacher
                                                      ? 'فتح / بدء البث المباشر 🚀'
                                                      : rowLive.isAwaitingTeacherStart
                                                      ? 'موعد البث حان (في انتظار المعلمة) ⏳'
                                                      : 'عرض موعد البث 📅'
                                                    : isDueVideo
                                                    ? 'تشغيل الفيديو (عليه الدور)'
                                                    : 'تشغيل في المنطقة العلوية';
                                                  return (
                                                    <button
                                                      onClick={() => handlePlayVideoInTopArea(vid, lesson)}
                                                      className={`px-2.5 py-1.5 rounded-lg font-black text-[11px] flex items-center gap-1 transition-all cursor-pointer shadow-xs shrink-0 whitespace-nowrap ${
                                                        isTopPlaying
                                                          ? 'bg-[#0D0D0F] text-white ring-2 ring-[#27272A] shadow-md'
                                                          : rowLive.isAgora && rowLive.effectiveStatus === 'live'
                                                          ? 'bg-[#E31B23] hover:bg-[#B5121B] text-white font-black shadow-md shadow-[#E31B23]/25'
                                                          : isDueVideo
                                                          ? 'bg-[#0D0D0F] hover:bg-[#0D0D0F] text-white font-black ring-2 ring-[#27272A] shadow-md shadow-black/20'
                                                          : 'bg-[#0D0D0F] hover:bg-[#0D0D0F] text-white shadow-md shadow-black/20'
                                                      }`}
                                                    >
                                                      <Play className="w-3 h-3 fill-current shrink-0" />
                                                      <span className="sm:hidden">{mobileLabel}</span>
                                                      <span className="hidden sm:inline">{desktopLabel}</span>
                                                    </button>
                                                  );
                                                })()
                                              ) : (
                                              <button
                                                onClick={() => {
                                                  setLockNotice(
                                                    `الفيديو (${vidIdx + 1}: ${vid.title}) مقفل حالياً 🔒. لا يمكن فتحه إلا بعد مشاهدة الفيديو السابق (${vidIdx}) واجتياز الكويز الخاص به بنجاح.`
                                                  );
                                                }}
                                                className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-600 font-black text-[11px] flex items-center gap-1 cursor-not-allowed shrink-0 whitespace-nowrap"
                                              >
                                                <Lock className="w-3 h-3 shrink-0" />
                                                <span>مقفل 🔒</span>
                                              </button>
                                            )}

                                            {isAdminOrTeacher && (
                                              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <button
                                                  type="button"
                                                  onClick={() => handleOpenManager({ initialLessonId: lesson.id, initialEditingVideoTarget: { lessonId: lesson.id, videoId: vid.id } })}
                                                  className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                                  title="تعديل الفيديو"
                                                >
                                                  <Edit3 className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => handleRequestDeleteVideo(lesson.id, vid.id, vid.title)}
                                                  className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 border border-red-200 dark:border-red-800 transition-colors cursor-pointer"
                                                  title="حذف الفيديو"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </div>

                                        {/* Video Watch Progress Bar (شريط التقدم في المشاهدة واستئناف التشغيل) */}
                                        {(() => {
                                          const vidProgress = getVideoProgress(vid.id || vid.url, currentUser?.id);
                                          const isFinished = isVidCompleted || vidProgress.completed || vidProgress.percentage >= 90;
                                          const percent = isFinished ? 100 : vidProgress.percentage;
                                          return (
                                            <div className="pt-1 border-t border-slate-100 flex flex-col gap-0.5">
                                              <div className="flex items-center justify-between text-[10px] font-bold">
                                                <span className="text-slate-600 flex items-center gap-1">
                                                  <Clock className="w-3 h-3 text-[#151515]" />
                                                  <span>شريط التقدم في المشاهدة:</span>
                                                </span>
                                                <span className={isFinished ? 'text-emerald-600 font-black' : percent > 0 ? 'text-[#151515] font-black' : 'text-slate-400 font-medium'}>
                                                  {isFinished
                                                    ? 'تمت المشاهدة بالكامل (100%) ✅'
                                                    : percent > 0
                                                    ? `${percent}% (دقيقة ${formatSecondsToTime(vidProgress.currentTime)} من ${formatSecondsToTime(vidProgress.duration || 1800)})`
                                                    : 'لم تبدأ المشاهدة بعد (0%)'}
                                                </span>
                                              </div>

                                              {/* Visual Progress Bar */}
                                              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden relative border border-slate-200/70 shadow-inner">
                                                <div
                                                  className={`h-full rounded-full transition-all duration-500 ${
                                                    isFinished
                                                      ? 'bg-gradient-to-r from-emerald-500 to-emerald-500'
                                                      : percent > 0
                                                      ? 'bg-gradient-to-r from-[#27272A] via-[#E31B23] to-[#151515]'
                                                      : 'bg-slate-200'
                                                  }`}
                                                  style={{ width: `${isFinished ? 100 : Math.max(percent > 0 ? 3 : 0, percent)}%` }}
                                                />
                                              </div>


                                            </div>
                                          );
                                        })()}

                                        {/* 2. Dedicated Quiz Under Video */}
                                        {quiz ? (
                                          <div
                                            className={`rounded-xl border-2 p-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                              !isQuizUnlocked
                                                ? 'bg-slate-100/80 border-slate-200 text-slate-500'
                                                : isQuizPassed
                                                ? 'bg-emerald-50 border-emerald-300'
                                                : 'bg-[#F3F4F6]/60 border-[#27272A]/25'
                                            }`}
                                          >
                                            <div className="flex items-center gap-2">
                                              <div
                                                className={`w-8 h-8 rounded-lg flex items-center justify-center font-black shrink-0 ${
                                                  !isQuizUnlocked
                                                    ? 'bg-slate-200 text-slate-500'
                                                    : isQuizPassed
                                                    ? 'bg-emerald-500 text-white'
                                                    : 'bg-[#0D0D0F] text-white shadow-sm shadow-black/20'
                                                }`}
                                              >
                                                {!isQuizUnlocked ? (
                                                  <Lock className="w-4 h-4" />
                                                ) : isQuizPassed ? (
                                                  <CheckCircle2 className="w-4 h-4" />
                                                ) : (
                                                  <HelpCircle className="w-4 h-4" />
                                                )}
                                              </div>

                                              <div className="space-y-0.5">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                                                    كويز الفيديو #{vidIdx + 1}
                                                  </span>

                                                  {!isQuizUnlocked ? (
                                                    <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-600 flex items-center gap-1">
                                                      <Lock className="w-3 h-3" />
                                                      <span>مقفل (شاهد الفيديو أعلاه أولاً لفتحه)</span>
                                                    </span>
                                                  ) : isQuizUnderReview ? (
                                                    <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                                                      <Clock className="w-3 h-3" />
                                                      <span>قيد التصحيح ⏳ (بانتظار تصحيح المدرس)</span>
                                                    </span>
                                                  ) : isQuizPassed ? (
                                                    <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-600 text-white flex items-center gap-1">
                                                      <Check className="w-3 h-3" />
                                                      <span>تم الاجتياز بنجاح ({quizResult?.percentage}%)</span>
                                                    </span>
                                                  ) : attemptsCount > 0 ? (
                                                    <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-[#E31B23]/10 text-[#E31B23]">
                                                      لم يُجتز بعد ({quizResult?.percentage}% - المطلوب {quiz.passingPercentage}%)
                                                    </span>
                                                  ) : (
                                                    <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-[#F3F4F6] text-[#151515] font-bold border border-[#E4E4E7]">
                                                      مطلوب اجتيازه لفتح الفيديو التالي 🔓
                                                    </span>
                                                  )}
                                                </div>

                                                <h6 className="font-black text-xs sm:text-sm text-slate-900">{quiz.title}</h6>

                                                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                                                  <span>المدة: {quiz.durationMinutes} دقيقة</span>
                                                  <span>•</span>
                                                  <span>{quiz.questions.length} أسئلة</span>
                                                  <span>•</span>
                                                  <span>نسبة النجاح: {quiz.passingPercentage}%</span>
                                                  {isStaffPreview ? (
                                                    <span>• حد الطلاب: {maxAttempts} (معاينة إدارة)</span>
                                                  ) : attemptsCount > 0 ? (
                                                    <span>• المحاولات: {attemptsCount} من {maxAttempts}</span>
                                                  ) : null}
                                                </div>
                                              </div>
                                            </div>

                                            {/* Quiz Action Buttons (يفتح تأكيد الدخول بالمنطقة العلوية) */}
                                            <div className="flex items-center gap-2 shrink-0">
                                              {!isQuizUnlocked ? (
                                                <button
                                                  onClick={() => {
                                                    setLockNotice(
                                                      `كويز الفيديو (${quiz.title}) مقفل 🔒. يجب إنهاء مشاهدة الفيديو أعلاه وتأكيد فهم الشرح أولاً لبدء الكويز.`
                                                    );
                                                  }}
                                                  className="px-4 py-2 rounded-xl bg-slate-200 text-slate-500 font-black text-xs flex items-center gap-1 cursor-pointer"
                                                >
                                                  <Lock className="w-3.5 h-3.5" />
                                                  <span>مقفل 🔒</span>
                                                </button>
                                              ) : (
                                                <>
                                                  {attemptsCount > 0 && !isStaffPreview && (
                                                    <button
                                                      onClick={() => openExamScreen(quiz, true)}
                                                      className="px-3 py-2 rounded-xl bg-white border border-[#27272A]/20 hover:bg-[#E4E4E7] text-[#151515] font-bold text-xs flex items-center gap-1 cursor-pointer"
                                                    >
                                                      <Eye className="w-3.5 h-3.5 text-[#151515]" />
                                                      <span>{hasExhaustedAttempts ? 'عرض الدرجة' : 'مراجعة النتيجة'}</span>
                                                    </button>
                                                  )}

                                                  {!hasExhaustedAttempts ? (
                                                    <button
                                                      onClick={() => {
                                                        handleRequestExamConfirmation(quiz, lesson.title, vid.title, lesson.id);
                                                      }}
                                                      className={`px-4 py-2 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 shadow-sm cursor-pointer ${
                                                        isQuizPassed && !isStaffPreview
                                                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                          : 'bg-[#0D0D0F] hover:bg-[#0D0D0F] text-white shadow-md shadow-black/25 ring-1 ring-[#27272A]'
                                                      }`}
                                                    >
                                                      <Play className="w-3.5 h-3.5 fill-current" />
                                                      <span>
                                                        {isStaffPreview
                                                          ? 'معاينة الكويز (وضع الإدارة)'
                                                          : attemptsCount > 0
                                                          ? `تأكيد المحاولة (${attemptsCount + 1}/${maxAttempts}) ⏱️`
                                                          : 'تأكيد ودخول كويز الفيديو ⏱️'}
                                                      </span>
                                                    </button>
                                                  ) : (
                                                    <div className="px-3 py-2 rounded-xl bg-slate-200 text-slate-600 text-xs font-bold flex items-center gap-1">
                                                      <Lock className="w-3.5 h-3.5" />
                                                      <span>استُنفدت المحاولات</span>
                                                    </div>
                                                  )}
                                                </>
                                              )}

                                              {isAdminOrTeacher && (
                                                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                  <button
                                                    type="button"
                                                    onClick={() => handleOpenManager({ initialLessonId: lesson.id, initialEditingExamTarget: { lessonId: lesson.id, examId: quiz.id } })}
                                                    className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                                    title="تعديل الكويز"
                                                  >
                                                    <Edit3 className="w-3.5 h-3.5" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => handleRequestDeleteQuiz(lesson.id, vid.id, quiz.id, quiz.title)}
                                                    className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 border border-red-200 dark:border-red-800 transition-colors cursor-pointer"
                                                    title="حذف الكويز"
                                                  >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        ) : null}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-xs text-slate-400 italic">لا توجد فيديوهات مضافة بعد في هذا الدرس.</p>
                              )}
                            </div>

                            {/* PDFs & Notes Section (تفتح للمعاينة بالمنطقة العلوية) */}
                            {lesson.pdfs && lesson.pdfs.length > 0 && (
                              <div className="space-y-4 pt-4 border-t border-slate-200/80">
                                <h4 className="font-black text-slate-900 text-sm flex items-center gap-2">
                                  <FileText className="w-4 h-4 text-[#E31B23]" />
                                  <span>المذكرات وملفات الـ PDF والملخصات بالدرس ({lesson.pdfs.length}):</span>
                                </h4>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  {lesson.pdfs.map((pdf) => (
                                    <div
                                      key={pdf.id}
                                      className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition-all flex flex-col justify-between space-y-3"
                                    >
                                      <div className="flex items-start gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center shrink-0">
                                          <FileText className="w-5 h-5" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                          <h5 className="font-bold text-xs text-slate-900 leading-snug">{pdf.title}</h5>
                                          <div className="text-[11px] text-slate-500 mt-1">
                                            {pdf.pageCount && <span>{pdf.pageCount} صفحة • </span>}
                                            <span>{pdf.description || 'مذكرة دراسية مخصصة للمطالعة والتحميل'}</span>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                                        <button
                                          onClick={() => handleOpenPdfInTopArea(pdf, lesson.title, lesson.id)}
                                          className="flex-1 py-2 px-2.5 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-black text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>فتح ومعاينة بالمنطقة العلوية</span>
                                        </button>

                                        <a
                                          href={pdf.fileUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all flex items-center justify-center gap-1"
                                          title="فتح في تبويب مستقل"
                                        >
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </a>

                                        <a
                                          href={pdf.fileUrl}
                                          download={pdf.title + '.pdf'}
                                          className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all flex items-center justify-center gap-1"
                                          title="تحميل الملف"
                                        >
                                          <Download className="w-3.5 h-3.5" />
                                        </a>

                                        {isAdminOrTeacher && (
                                          <button
                                            type="button"
                                            onClick={() => handleRequestDeletePdf(lesson.id, pdf.id, pdf.title)}
                                            className="py-2 px-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-300 font-bold text-xs transition-all flex items-center justify-center gap-1 cursor-pointer border border-red-200 dark:border-red-800"
                                            title="حذف المذكرة"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Lesson Exams Section (if any) */}
                            {lesson.exams && lesson.exams.length > 0 && (
                              <div className="space-y-3 pt-4 border-t border-slate-200/80">
                                <h4 className="font-black text-slate-900 text-sm flex items-center gap-2">
                                  <BookOpen className="w-4 h-4 text-[#E31B23]" />
                                  <span>امتحانات شاملة لهذا الدرس ({lesson.exams.length}):</span>
                                </h4>

                                <div className="space-y-2">
                                  {lesson.exams.map((lexam) => {
                                    const examResult = getExamResult(lexam.id);
                                    const isExamPassed = Boolean(examResult && examResult.passed);
                                    const maxAttempts = getEffectiveMaxAttempts(lexam);
                                    const attemptsCount = Number(examResult?.attemptsCount) || 0;
                                    const hasExhausted = !isStaffPreview && attemptsCount >= maxAttempts;

                                    return (
                                      <div
                                        key={lexam.id}
                                        className="p-4 rounded-2xl border border-[#E31B23]/20 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                      >
                                        <div className="space-y-1.5">
                                          <h5 className="font-black text-xs sm:text-sm text-slate-900">{lexam.title}</h5>
                                          <span className="text-[11px] text-slate-500 font-medium block">
                                            المدة: {lexam.durationMinutes} دقيقة • {lexam.questions.length} أسئلة • نسبة النجاح: {lexam.passingPercentage}% • {isStaffPreview ? `حد الطلاب: ${maxAttempts} (معاينة إدارة)` : `المحاولات: ${attemptsCount} من ${maxAttempts}`}
                                          </span>
                                          {examResult && (
                                            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                                              <span className="px-2 py-0.5 rounded-lg bg-[#E31B23]/10 text-[#151515] dark:text-[#FFFFFF] font-black font-mono border border-[#E31B23]/20">
                                                الدرجة: {examResult.score}/{examResult.maxScore} (%{examResult.percentage})
                                              </span>
                                              <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold">
                                                التسليم: {examResult.submittedAt || examResult.completedAt || 'تم التسليم'}
                                              </span>
                                              <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 font-bold border border-amber-100">
                                                الوقت المستغرق: {examResult.durationTakenFormatted || 'أقل من دقيقة'}
                                              </span>
                                            </div>
                                          )}
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                          {attemptsCount > 0 && !isStaffPreview && (
                                            <button
                                              onClick={() => openExamScreen(lexam, true)}
                                              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer border border-slate-200"
                                            >
                                              <Eye className="w-3.5 h-3.5 text-[#E31B23]" />
                                              <span>{hasExhausted ? 'عرض الدرجة' : 'مراجعة النتيجة'}</span>
                                            </button>
                                          )}
                                          {!hasExhausted ? (
                                            <button
                                              onClick={() => handleRequestExamConfirmation(lexam, lesson.title, undefined, lesson.id)}
                                              className={`px-4 py-2 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 shadow-xs cursor-pointer ${
                                                isExamPassed && !isStaffPreview
                                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                  : 'bg-[#E31B23] hover:bg-[#B5121B] text-white shadow-[#E31B23]/20'
                                              }`}
                                            >
                                              <Play className="w-3.5 h-3.5 fill-current" />
                                              <span>
                                                {isStaffPreview
                                                  ? 'معاينة الامتحان (وضع الإدارة)'
                                                  : attemptsCount > 0
                                                  ? `دخول المحاولة (${attemptsCount + 1}/${maxAttempts}) ⏱️`
                                                  : 'تأكيد ودخول الامتحان ⏱️'}
                                              </span>
                                            </button>
                                          ) : (
                                            <div className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-500 text-xs font-black flex items-center gap-1.5 border border-slate-200">
                                              <Lock className="w-3.5 h-3.5" />
                                              <span>استُنفدت المحاولات</span>
                                            </div>
                                          )}

                                          {isAdminOrTeacher && (
                                            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                              <button
                                                type="button"
                                                onClick={() => handleOpenManager({ initialLessonId: lesson.id, initialEditingExamTarget: { lessonId: lesson.id, examId: lexam.id } })}
                                                className="p-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                                title="تعديل الامتحان"
                                              >
                                                <Edit3 className="w-3.5 h-3.5" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleRequestDeleteExam(lexam.id, lexam.title, lesson.id)}
                                                className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 border border-red-200 dark:border-red-800 transition-colors cursor-pointer"
                                                title="حذف الامتحان"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Celebration Banner when Lesson is 100% Completed */}
                            {isCompleted && idx < (course.lessons?.length || 0) - 1 && (
                              <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white shadow-md space-y-2 animate-fadeIn">
                                <div className="flex items-center gap-2">
                                  <Award className="w-5 h-5 text-amber-300" />
                                  <h4 className="font-black text-sm">أحسنت صنعاً! لقد أتممت هذا الدرس بنجاح بنسبة 100% 🎉</h4>
                                </div>
                                <p className="text-xs text-emerald-50 font-medium">
                                  تم فتح الدرس التالي ({course.lessons![idx + 1].title}) تلقائياً ويمكنك البدء في دراسته الآن.
                                </p>
                                <button
                                  onClick={() => {
                                    const nextLesson = course.lessons![idx + 1];
                                    setSelectedLessonId(nextLesson.id);
                                    setTimeout(() => {
                                      const el = document.getElementById(`lesson_accordion_${nextLesson.id}`);
                                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    }, 100);
                                  }}
                                  className="px-4 py-2 rounded-xl bg-white text-emerald-900 hover:bg-emerald-50 font-black text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer mt-2"
                                >
                                  <span>الانتقال إلى الدرس التالي ({course.lessons![idx + 1].title})</span>
                                  <ChevronLeft className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: GLOBAL SEQUENTIAL EXAMS TIMELINE */}
          {!(course._isCatalogSummary && !hasLessons) && (activeViewTab === 'exams' || !hasLessons) && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-[#E31B23]" />
                  <span>مسار الامتحانات التسلسلي للكورس:</span>
                </h3>
              </div>

              {course.exams && course.exams.length > 0 ? (
                <div className="space-y-4">
                  {course.exams.map((exam, index) => {
                    const unlocked = isExamUnlocked(exam, index);
                    const result = getExamResult(exam.id);
                    const isUnderReview = result?.status === 'under_review';
                    const isPassed = Boolean(result && result.passed && !isUnderReview);
                    const maxAttempts = getEffectiveMaxAttempts(exam);
                    const attemptsCount = Number(result?.attemptsCount) || 0;
                    const hasExhaustedAttempts = !isStaffPreview && attemptsCount >= maxAttempts;

                    return (
                      <div
                        key={exam.id}
                        className={`bg-white border rounded-[30px] p-6 shadow-xs transition-all ${
                          unlocked
                            ? 'border-slate-200 hover:border-[#E31B23]'
                            : 'border-slate-200 opacity-75 bg-slate-50/70'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex items-start sm:items-center gap-4">
                            {/* Status Icon */}
                            <div
                              className={`w-12 h-12 rounded-2xl flex items-center justify-center text-base font-black shrink-0 ${
                                isPassed
                                  ? 'bg-emerald-500 text-white shadow-md shadow-emerald-200'
                                  : unlocked
                                  ? 'bg-[#E31B23] text-white shadow-md shadow-[#E31B23]/20'
                                  : 'bg-slate-200 text-slate-500'
                              }`}
                            >
                              {isPassed ? (
                                <CheckCircle2 className="w-6 h-6" />
                              ) : unlocked ? (
                                <Unlock className="w-5 h-5" />
                              ) : (
                                <Lock className="w-5 h-5" />
                              )}
                            </div>

                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                  الامتحان #{exam.order || index + 1}
                                </span>
                                <span className="text-xs text-slate-500 font-bold">
                                  الدرس: {exam.lessonTitle}
                                </span>
                                {isUnderReview ? (
                                  <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    <span>قيد التصحيح ⏳ (بانتظار تصحيح المدرس)</span>
                                  </span>
                                ) : isPassed ? (
                                  <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    تم الاجتياز بنسبة {result?.percentage}% ({result?.score}/{result?.maxScore})
                                  </span>
                                ) : null}
                                <span
                                  className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                                    hasExhaustedAttempts
                                      ? 'bg-[#E31B23]/10 text-[#E31B23] border-[#E31B23]/20'
                                      : attemptsCount > 0
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {isStaffPreview
                                    ? `حد الطلاب: ${maxAttempts} · معاينة إدارة`
                                    : `المحاولات: ${attemptsCount} من ${maxAttempts}`}
                                </span>
                              </div>

                              <h4 className="text-base sm:text-lg font-black text-slate-900">
                                {exam.title}
                              </h4>

                              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-medium">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                                  <span>المدة: {exam.durationMinutes || 25} دقيقة</span>
                                </span>
                                <span>•</span>
                                <span>{exam.questions.length} أسئلة (اختياري ومقالي)</span>
                                <span>•</span>
                                <span>نسبة النجاح المطلوبة: {exam.passingPercentage || 60}%</span>
                              </div>

                              {/* Detailed Submission Time, Duration, and Score on Exam Card */}
                              {result && (
                                <div className="mt-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                  <div className="p-2 rounded-xl bg-white border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 block">درجة الطالب في الامتحان:</span>
                                    <span className="font-mono font-black text-[#E31B23]">
                                      {isUnderReview
                                        ? `قيد التصحيح ⏳ (الاختياري: ${result.score}/${result.maxScore})`
                                        : `${result.score} / ${result.maxScore} (%${result.percentage})`}
                                    </span>
                                  </div>
                                  <div className="p-2 rounded-xl bg-white border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 block">زمن تسليم الامتحان:</span>
                                    <span className="font-bold text-slate-800 text-[11px]">
                                      {result.submittedAt || result.completedAt || 'تم التسليم'}
                                    </span>
                                  </div>
                                  <div className="p-2 rounded-xl bg-white border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 block">الوقت المستغرق (يوم/ساعة/دقيقة/ثانية):</span>
                                    <span className="font-bold text-amber-800 text-[11px]">
                                      {result.durationTakenFormatted || 'أقل من دقيقة'}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="shrink-0 pt-2 sm:pt-0">
                            {unlocked ? (
                              <div className="flex flex-col sm:flex-row items-center gap-2">
                                {attemptsCount > 0 && !isStaffPreview && (
                                  <button
                                    onClick={() => openExamScreen(exam, true)}
                                    className="w-full sm:w-auto px-5 py-3 rounded-2xl font-black text-xs sm:text-sm text-slate-700 bg-slate-100 hover:bg-slate-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200"
                                  >
                                    <Eye className="w-4 h-4 text-[#E31B23]" />
                                    <span>{hasExhaustedAttempts ? 'عرض الدرجة المسجلة' : 'عرض النتيجة'}</span>
                                  </button>
                                )}

                                {!hasExhaustedAttempts ? (
                                  <button
                                    onClick={() => {
                                      handleRequestExamConfirmation(exam, exam.lessonTitle);
                                    }}
                                    className="w-full sm:w-auto px-6 py-3.5 rounded-2xl font-black text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer bg-[#E31B23] hover:bg-[#B5121B] text-white shadow-[#E31B23]/20"
                                  >
                                    <Play className="w-4 h-4 fill-current" />
                                    <span>
                                      {isStaffPreview
                                        ? 'معاينة الامتحان (وضع الإدارة)'
                                        : attemptsCount > 0
                                        ? `تأكيد ودخول المحاولة (${attemptsCount + 1} من ${maxAttempts}) ⏱️`
                                        : 'تأكيد ودخول الامتحان ⏱️'}
                                    </span>
                                  </button>
                                ) : (
                                  <div className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-slate-100 text-slate-500 text-xs font-black flex items-center justify-center gap-1.5 border border-slate-200">
                                    <Lock className="w-4 h-4" />
                                    <span>استُنفدت المحاولات</span>
                                  </div>
                                )}

                                {isAdminOrTeacher && (
                                  <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenManager({ initialEditingExamTarget: { examId: exam.id } })}
                                      className="p-3 rounded-2xl bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer flex items-center gap-1 text-xs font-black"
                                      title="تعديل الامتحان"
                                    >
                                      <Edit3 className="w-4 h-4" />
                                      <span className="hidden sm:inline">تعديل</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRequestDeleteExam(exam.id, exam.title)}
                                      className="p-3 rounded-2xl bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 border border-red-200 dark:border-red-800 transition-colors cursor-pointer flex items-center gap-1 text-xs font-black"
                                      title="حذف الامتحان"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                      <span className="hidden sm:inline">حذف</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400 bg-slate-100 px-4 py-3 rounded-2xl">
                                <Lock className="w-4 h-4" />
                                <span>مقفل (اجتز الامتحان #{index} أولاً)</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 text-center bg-white border border-slate-200 rounded-3xl">
                  <p className="text-xs text-slate-500">لا توجد امتحانات عامة مضافة بعد في هذا الكورس.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* PDF Inline Preview Modal */}
      {previewPdf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-[32px] w-full max-w-5xl h-[88vh] shadow-2xl flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#E31B23]" />
                <h3 className="font-black text-slate-900 text-sm truncate max-w-md">{previewPdf.title}</h3>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewPdf.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح بصفحة جديدة</span>
                </a>
                <button
                  onClick={() => setPreviewPdf(null)}
                  className="w-8 h-8 rounded-full bg-slate-200 text-slate-600 hover:bg-slate-300 flex items-center justify-center font-bold"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 p-2 min-h-0">
              <Suspense
                fallback={
                  <div className="w-full h-full rounded-2xl border border-slate-300 bg-white flex items-center justify-center">
                    <Loader2 className="w-7 h-7 animate-spin text-[#E31B23]" />
                  </div>
                }
              >
                <PdfViewerFrame
                  fileUrl={previewPdf.fileUrl}
                  title={previewPdf.title}
                  className="w-full h-full"
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Delete / Action Confirmation Dialog */}
      <ConfirmDialog
        isOpen={confirmDialogState.isOpen}
        title={confirmDialogState.title}
        message={confirmDialogState.message}
        confirmLabel={confirmDialogState.confirmLabel}
        onConfirm={confirmDialogState.onConfirm}
        onCancel={() => setConfirmDialogState((p) => ({ ...p, isOpen: false }))}
      />

      {/* Lesson / Video / Exam Manager Modal */}
      {isLessonManagerOpen && (
        <CourseLessonManagerModal
          isOpen={isLessonManagerOpen}
          onClose={() => setIsLessonManagerOpen(false)}
          course={course}
          onSaveCourse={(updatedCourse) => {
            commitCourseUpdate(updatedCourse);
            setIsLessonManagerOpen(false);
            showManagementToast('تم حفظ التعديلات بنجاح ✅');
          }}
          initialLessonId={managerInitialTarget.initialLessonId}
          initialAddingLesson={managerInitialTarget.initialAddingLesson}
          initialEditingLessonId={managerInitialTarget.initialEditingLessonId}
          initialAddingVideoLessonId={managerInitialTarget.initialAddingVideoLessonId}
          initialEditingVideoTarget={managerInitialTarget.initialEditingVideoTarget}
          initialEditingExamTarget={managerInitialTarget.initialEditingExamTarget}
        />
      )}

    </div>
  );
};
