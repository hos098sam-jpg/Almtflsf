import React, { useState, useRef, useEffect, lazy, Suspense } from 'react';
import {
  X,
  BookOpen,
  Plus,
  Trash2,
  Video,
  FileText,
  HelpCircle,
  Play,
  Upload,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Clock,
  Sparkles,
  Edit2,
  Check,
  Loader2,
  Shield,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  CloudUpload,
  RefreshCw,
  Globe,
  Film,
  Link as LinkIcon,
  Radio,
  Calendar,
} from 'lucide-react';
import { Course, CourseLesson, LessonVideo, LessonPdf, CourseExam, ExamQuestion, User } from '../types';
import {
  saveExamToStore,
  deleteExamFromStore,
  saveCourses,
  getSavedCourses,
  addDeletedVideoId,
  addDeletedLessonId,
  syncCoursesToServer,
  getLastServerCoursesSyncError,
} from '../data/initialData';
import { getClientAuthHeaders } from '../utils/authToken';
import { compressImageFile } from '../utils/imageUtils';
const SecureVideoPlayer = lazy(() => import('./SecureVideoPlayer').then((m) => ({ default: m.SecureVideoPlayer })));
import {
  uploadVideoToVcdn,
  fetchVcdnVideoStatus,
  type VcdnUploadProgress,
  type VcdnUploadResult,
} from '../utils/vcdnUploadClient';
import {
  uploadFileToOneDriveGraph,
  verifyOneDriveAccount,
  getSavedOneDriveToken,
  saveOneDriveToken,
  getSavedOneDriveFolder,
  saveOneDriveFolder,
  type OneDriveUploadProgress,
  type OneDriveAccountInfo,
} from '../utils/oneDriveUploadClient';
import { isOneDriveUrl, normalizeOneDriveUrl } from '../utils/mediaUtils';
import { uploadVideoDirectlyToMux, deleteMuxVideoFromServer } from '../utils/muxUploadClient';
import { ConfirmDialog } from './ConfirmDialog';

interface CourseLessonManagerModalProps {
  course: Course;
  currentUser?: User | null;
  isOpen: boolean;
  onClose: () => void;
  onSaveCourse: (updatedCourse: Course) => void;
  standalonePage?: boolean;
  initialLessonId?: string | null;
  initialAddingLesson?: boolean;
  initialEditingLessonId?: string | null;
  initialAddingVideoLessonId?: string | null;
  initialEditingVideoTarget?: { lessonId: string; videoId?: string; videoIndex?: number } | null;
  initialEditingExamTarget?: { lessonId?: string; examId: string; examIndex?: number } | null;
}

export const CourseLessonManagerModal: React.FC<CourseLessonManagerModalProps> = ({
  course,
  currentUser,
  isOpen,
  onClose,
  onSaveCourse,
  standalonePage = false,
  initialLessonId,
  initialAddingLesson,
  initialEditingLessonId,
  initialAddingVideoLessonId,
  initialEditingVideoTarget,
  initialEditingExamTarget,
}) => {
  const effectiveStaffUser: User =
    currentUser ||
    ({
      id: 'staff_preview',
      name: 'معاينة المعلم / الإدارة',
      phone: '',
      role: 'teacher',
    } as User);
  const [lessons, setLessons] = useState<CourseLesson[]>(course.lessons || []);
  const [globalExams, setGlobalExams] = useState<CourseExam[]>(course.exams || []);
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(
    initialLessonId || (course.lessons && course.lessons.length > 0 ? course.lessons[0].id : null)
  );
  const [pendingDeleteLesson, setPendingDeleteLesson] = useState<{ id: string; title: string } | null>(null);

  // New Lesson form state
  const [isAddingLesson, setIsAddingLesson] = useState(Boolean(initialAddingLesson));
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [newLessonDesc, setNewLessonDesc] = useState('');

  // Edit Lesson state
  const [editingLessonId, setEditingLessonId] = useState<string | null>(initialEditingLessonId || null);
  const [editLessonTitle, setEditLessonTitle] = useState('');
  const [editLessonDesc, setEditLessonDesc] = useState('');

  // Add / Edit Video state
  const [addingVideoLessonId, setAddingVideoLessonId] = useState<string | null>(initialAddingVideoLessonId || null);
  const [editingVideoTarget, setEditingVideoTarget] = useState<{ lessonId: string; videoId: string; videoIndex: number } | null>(
    initialEditingVideoTarget
      ? { lessonId: initialEditingVideoTarget.lessonId, videoId: initialEditingVideoTarget.videoId || '', videoIndex: initialEditingVideoTarget.videoIndex || 0 }
      : null
  );
  const [editVideoTitle, setEditVideoTitle] = useState('');
  const [editVideoDuration, setEditVideoDuration] = useState('');
  const [editVideoDesc, setEditVideoDesc] = useState('');
  const [editVideoUrl, setEditVideoUrl] = useState('');
  const [editVideoSourceMode, setEditVideoSourceMode] = useState<'keep_mux' | 'agora' | 'url'>('url');
  const [editVideoAgoraChannel, setEditVideoAgoraChannel] = useState('');
  const [editVideoLiveScheduledAt, setEditVideoLiveScheduledAt] = useState('');
  const [editVideoIsLive, setEditVideoIsLive] = useState(false);
  const [editVideoError, setEditVideoError] = useState<string | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [attachQuizToVideo, setAttachQuizToVideo] = useState(false);
  const [videoQuizPassingPercentage, setVideoQuizPassingPercentage] = useState(60);
  const [videoQuizQuestions, setVideoQuizQuestions] = useState<ExamQuestion[]>([]);
  const [editingQuizVideoId, setEditingQuizVideoId] = useState<string | null>(null);
  const [existingVideoQuizQuestions, setExistingVideoQuizQuestions] = useState<ExamQuestion[]>([]);
  const [existingVideoQuizPassing, setExistingVideoQuizPassing] = useState<number>(60);

  // Video Source Mode: 'mux' = Recorded Upload to Mux, 'agora' = Agora Interactive Live, 'url' = External Protected Link
  const [videoSourceMode, setVideoSourceMode] = useState<'mux' | 'agora' | 'url'>('mux');
  const [agoraChannelInput, setAgoraChannelInput] = useState<string>('');
  const [agoraIsLiveNow, setAgoraIsLiveNow] = useState<boolean>(false);
  const [agoraScheduledAt, setAgoraScheduledAt] = useState<string>(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [vcdnFile, setVcdnFile] = useState<File | null>(null);
  const [isUploadingVcdn, setIsUploadingVcdn] = useState(false);
  const [vcdnUploadProgress, setVcdnUploadProgress] = useState<VcdnUploadProgress | null>(null);
  const [vcdnUploadError, setVcdnUploadError] = useState<string | null>(null);
  const [vcdnUploadSuccess, setVcdnUploadSuccess] = useState<VcdnUploadResult | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const pendingMuxUploadRef = useRef<{ assetId: string; playbackId: string; playbackUrl: string } | null>(null);

  // DoodStream Direct Upload State
  const doodFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingDood, setIsUploadingDood] = useState(false);
  const [doodUploadProgress, setDoodUploadProgress] = useState<string | null>(null);
  const [doodUploadError, setDoodUploadError] = useState<string | null>(null);
  const [doodUploadSuccess, setDoodUploadSuccess] = useState<any | null>(null);

  // Microsoft OneDrive (1TB Unified Email) Direct Graph API Upload State
  const [showOneDrivePanel, setShowOneDrivePanel] = useState(false);
  const [showOneDriveGuide, setShowOneDriveGuide] = useState(false);
  const [oneDriveToken, setOneDriveToken] = useState<string>(() => getSavedOneDriveToken());
  const [oneDriveFolder, setOneDriveFolder] = useState<string>(() => getSavedOneDriveFolder());
  const [oneDriveAccount, setOneDriveAccount] = useState<OneDriveAccountInfo | null>(null);
  const [isVerifyingOneDrive, setIsVerifyingOneDrive] = useState(false);
  const [isUploadingOneDrive, setIsUploadingOneDrive] = useState(false);
  const [oneDriveProgress, setOneDriveProgress] = useState<OneDriveUploadProgress | null>(null);
  const [oneDriveError, setOneDriveError] = useState<string | null>(null);
  const [oneDriveSuccessMsg, setOneDriveSuccessMsg] = useState<string | null>(null);
  const oneDriveAbortRef = useRef<AbortController | null>(null);
  const [unifiedEmailInput, setUnifiedEmailInput] = useState<string>('');
  const [copiedUnifiedEmail, setCopiedUnifiedEmail] = useState<boolean>(false);

  // Fixes reversed Egyptian MOE unified emails like "fayoum3.moe.edu.eg@471331550" -> "471331550@fayoum3.moe.edu.eg"
  // and strips hidden RTL/BiDi Unicode control characters so Microsoft login accepts it immediately.
  const normalizeUnifiedEmail = (raw: string): string => {
    const cleaned = raw
      .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\s]/g, '')
      .replace(/٠/g, '0')
      .replace(/١/g, '1')
      .replace(/٢/g, '2')
      .replace(/٣/g, '3')
      .replace(/٤/g, '4')
      .replace(/٥/g, '5')
      .replace(/٦/g, '6')
      .replace(/٧/g, '7')
      .replace(/٨/g, '8')
      .replace(/٩/g, '9');
    const parts = cleaned.split('@');
    if (parts.length === 2) {
      const [left, right] = parts;
      // If domain is on the left and student/teacher numeric code is on the right, flip them to code@domain
      if (left.includes('.') && /^\d+$/.test(right)) {
        return `${right}@${left}`;
      }
    }
    return cleaned;
  };

  const handleCopyUnifiedEmail = async () => {
    const fixed = normalizeUnifiedEmail(unifiedEmailInput);
    setUnifiedEmailInput(fixed);
    try {
      await navigator.clipboard.writeText(fixed);
      setCopiedUnifiedEmail(true);
      setTimeout(() => setCopiedUnifiedEmail(false), 3000);
    } catch {
      // Fallback copy if clipboard API is restricted
      const textArea = document.createElement('textarea');
      textArea.value = fixed;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopiedUnifiedEmail(true);
      setTimeout(() => setCopiedUnifiedEmail(false), 3000);
    }
  };

  const getAutoSyncCurlCommand = () => {
    return `# انسخ التوكن يدوياً من Microsoft Graph Explorer أو استخدم الرفع المباشر للمنصة`;
  };

  const handlePullCloudShellToken = async (silent = false) => {
    try {
      const pulledToken = '';
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/onedrive/cloudshell-sync', {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data && data.hasToken && data.token) {
        if (data.token !== oneDriveToken) {
          setOneDriveToken(data.token);
          saveOneDriveToken(data.token);
        }
        if (data.driveOk) {
          setOneDriveAccount({
            ownerName: data.ownerName || 'حساب البريد الموحد',
            ownerEmail: data.ownerEmail || '',
            driveType: 'business',
            totalGB: data.totalGB || '1024.0',
            usedGB: '0.0',
            remainingGB: data.remainingGB || '1024.0',
          });
          setOneDriveError(null);
          setOneDriveSuccessMsg(
            `🎉 تم استلام التوكن تلقائياً من الشاشة السوداء والاتصال بحساب (${data.ownerName}) بنجاح!`
          );
        } else if (!silent) {
          try {
            const info = await verifyOneDriveAccount(data.token);
            setOneDriveAccount(info);
          } catch (vErr: any) {
            setOneDriveError(vErr?.message || null);
          }
        }
      } else if (!silent) {
        setOneDriveError(
          'لم يصل التوكن بعد. انسخ «أمر الإرسال التلقائي للمنصة» المحدّث بالأسفل والصقه في الشاشة السوداء واضغط Enter ليصل هنا تلقائياً!'
        );
      }
    } catch {}
  };


  useEffect(() => {
    if (!isOpen) return;
    handlePullCloudShellToken(true);
    if (!showOneDrivePanel) return;
    const timer = setInterval(() => {
      handlePullCloudShellToken(true);
    }, 3500);
    return () => clearInterval(timer);
  }, [isOpen, showOneDrivePanel, oneDriveToken]);

  const handleVerifyOneDrive = async () => {
    setOneDriveError(null);
    setOneDriveSuccessMsg(null);
    setIsVerifyingOneDrive(true);
    try {
      saveOneDriveToken(oneDriveToken);
      saveOneDriveFolder(oneDriveFolder);
      const info = await verifyOneDriveAccount(oneDriveToken);
      setOneDriveAccount(info);
      setOneDriveSuccessMsg(
        `تم الاتصال بنجاح بحساب (${info.ownerName}) — المساحة المتبقية: ${info.remainingGB} جيجابايت من أصل ${info.totalGB} جيجابايت ✅`
      );
    } catch (err: any) {
      setOneDriveAccount(null);
      setOneDriveError(err.message || 'تعذر التحقق من حساب OneDrive');
    } finally {
      setIsVerifyingOneDrive(false);
    }
  };


  const handleDirectUploadToOneDrive = async (file: File, targetType: 'video' | 'pdf' = 'video') => {
    if (!file) return;
    const isVideoTarget = () => targetType === 'video';
    if (isVideoTarget()) {
      setOneDriveError('رفع فيديوهات الكورسات يتم عبر الفيديو فقط. استخدم زر رفع الفيديو داخل الدرس.');
      return;
    }
    setOneDriveError(null);
    setOneDriveSuccessMsg(null);

    if (!oneDriveToken.trim() && targetType === 'pdf') {
      setShowOneDrivePanel(true);
      setOneDriveError('يرجى لصق رمز الوصول (Microsoft Graph Access Token) أولاً لرفع الملفات مباشرة إلى سحابة OneDrive.');
      return;
    }

    if (oneDriveToken.trim()) {
      saveOneDriveToken(oneDriveToken);
      saveOneDriveFolder(oneDriveFolder);
    }
    setIsUploadingOneDrive(true);

    const controller = new AbortController();
    oneDriveAbortRef.current = controller;

    const targetLessonId = addingVideoLessonId || expandedLessonId || lessons[0]?.id;

    try {
      if (!oneDriveToken.trim()) {
        throw new Error('NO_ONEDRIVE_TOKEN');
      }

      const targetSubfolder =
        targetType === 'pdf'
          ? `${oneDriveFolder.replace(/\/+$/, '')}/PDFs`
          : oneDriveFolder;

      const result = await uploadFileToOneDriveGraph(
        file,
        oneDriveToken,
        targetSubfolder,
        (prog) => {
          setOneDriveProgress(prog);
        },
        controller.signal
      );

      setIsUploadingOneDrive(false);
      setOneDriveProgress(null);

      const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ').trim();

      if (targetType === 'video') {
        const finalTitle = videoTitle.trim() || cleanTitle || 'فيديو الشرح';
        const estMinutes = Math.max(5, Math.round(file.size / (1024 * 1024 * 5)));
        const finalDuration = videoDuration.trim() || `${estMinutes} دقيقة`;
        setVideoUrl(result.playableUrl || '');
        setVideoTitle(finalTitle || '');
        setVideoDuration(finalDuration || '');

        if (targetLessonId) {
          const currentLesson = lessons.find((l) => l.id === targetLessonId);
          const nextOrder = (currentLesson?.videos?.length || 0) + 1;
          const autoSavedVideo: LessonVideo = {
            id: 'vid_' + Date.now(),
            title: finalTitle,
            url: result.playableUrl,
            sourceType: 'onedrive',
            duration: finalDuration,
            description: videoDesc.trim(),
            order: nextOrder,
          };
          const updated = lessons.map((l) => {
            if (l.id === targetLessonId) {
              const existing = (l.videos || []).filter((v) => v.url !== result.playableUrl);
              return { ...l, videos: [...existing, autoSavedVideo] };
            }
            return l;
          });
          commitLessons(updated);
          setPreviewingVideo(autoSavedVideo);
        }

        setOneDriveSuccessMsg(
          `✅ تم رفع الفيديو "${result.name}" إلى حسابك في OneDrive وحفظه وتشغيله تلقائياً داخل الدرس!`
        );
      } else {
        setPdfUrl(result.playableUrl || '');
        if (!pdfTitle.trim() && cleanTitle) {
          setPdfTitle(cleanTitle);
        }
        setOneDriveSuccessMsg(
          `تم رفع المذكرة "${result.name}" إلى OneDrive وتوليد الرابط المباشر تلقائياً! ✅`
        );
      }
    } catch (err: any) {
      if (targetType === 'video' && !controller.signal.aborted) {
        if (ghHlsConnected) {
          setIsUploadingOneDrive(false);
          setOneDriveProgress(null);
          await handleUploadToGitHubHls(file);
          return;
        }
        try {
          const cleanTitle = (
            videoTitle ||
            file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ')
          ).trim() || 'فيديو الشرح';
          const totalMB = (file.size / (1024 * 1024)).toFixed(1);
          const vcdnRes = await uploadVideoToVcdn(
            file,
            cleanTitle,
            (prog) => {
              const uploadedMB = (prog.uploadedBytes / (1024 * 1024)).toFixed(1);
              setOneDriveProgress({
                percentage: prog.percentage,
                uploadedBytes: prog.uploadedBytes,
                totalBytes: prog.totalBytes,
                uploadedMB,
                totalMB,
                statusText: `جاري رفع وحفظ الفيديو على سحابة المنصة (${uploadedMB} MB / ${totalMB} MB)...`,
              });
            },
            controller.signal
          );
          setIsUploadingOneDrive(false);
          setOneDriveProgress(null);
          const streamUrl = `/api/vcdn/stream/${encodeURIComponent(vcdnRes.videoId)}`;
          const estMinutes = Math.max(5, Math.round(file.size / (1024 * 1024 * 5)));
          const finalDuration = videoDuration.trim() || `${estMinutes} دقيقة`;
          setVideoUrl(streamUrl || '');
          setVideoTitle(cleanTitle || '');
          setVideoDuration(finalDuration || '');

          if (targetLessonId) {
            const currentLesson = lessons.find((l) => l.id === targetLessonId);
            const nextOrder = (currentLesson?.videos?.length || 0) + 1;
            const autoSavedVideo: LessonVideo = {
              id: 'vid_' + Date.now(),
              title: cleanTitle,
              url: streamUrl,
              sourceType: 'vcdn',
              vcdnVideoId: vcdnRes.videoId,
              vcdnStatus: 'ready',
              vcdnHlsUrl: streamUrl,
              vcdnEmbedUrl: (vcdnRes as any).embedUrl || (vcdnRes as any).hlsUrl || streamUrl,
              duration: finalDuration,
              description: videoDesc.trim(),
              order: nextOrder,
            };
            const updated = lessons.map((l) => {
              if (l.id === targetLessonId) {
                const existing = (l.videos || []).filter(
                  (v) => v.vcdnVideoId !== vcdnRes.videoId && v.url !== streamUrl
                );
                return { ...l, videos: [...existing, autoSavedVideo] };
              }
              return l;
            });
            commitLessons(updated);
            setPreviewingVideo(autoSavedVideo);
          }

          loadServerLibraryVideos();
          setOneDriveError(null);
          setOneDriveSuccessMsg(
            `🎉 تم رفع الفيديو "${file.name}" وحفظه تلقائياً في الدرس على سحابة المنصة وتشغيله الآن! ✅`
          );
          return;
        } catch (fallbackErr: any) {
          setIsUploadingOneDrive(false);
          setOneDriveProgress(null);
          setOneDriveError(
            fallbackErr?.message || err?.message || 'حدث خطأ أثناء رفع الفيديو'
          );
          return;
        }
      }
      setIsUploadingOneDrive(false);
      setOneDriveProgress(null);
      setOneDriveError(err.message || 'حدث خطأ أثناء الرفع إلى OneDrive عبر Microsoft Graph API');
    }
  };


  const handleCancelOneDriveUpload = () => {
    if (oneDriveAbortRef.current) {
      oneDriveAbortRef.current.abort();
      oneDriveAbortRef.current = null;
    }
    setIsUploadingOneDrive(false);
    setOneDriveProgress(null);
  };

  // ============================================================================
  // ENCRYPTED CLOUD VAULT (HLS AES-128) + SMART SECURITY GUARD
  // ============================================================================
  const [showGhHlsPanel, setShowGhHlsPanel] = useState<boolean>(false);
  const [ghHlsTokenInput, setGhHlsTokenInput] = useState<string>('');
  const [ghHlsConnected, setGhHlsConnected] = useState<boolean>(false);
  const [ghHlsUsername, setGhHlsUsername] = useState<string>('');
  const [ghHlsActiveRepo, setGhHlsActiveRepo] = useState<string>('');
  const [ghHlsVideosCount, setGhHlsVideosCount] = useState<number>(0);
  const [isConnectingGhHls, setIsConnectingGhHls] = useState<boolean>(false);
  const [isUploadingGhHls, setIsUploadingGhHls] = useState<boolean>(false);
  const [ghHlsProgress, setGhHlsProgress] = useState<{
    percentage: number;
    uploadedMB?: string;
    totalMB?: string;
    speedMBps?: string;
    statusText: string;
  } | null>(null);
  const [ghHlsSuccessMsg, setGhHlsSuccessMsg] = useState<string | null>(null);
  const [ghHlsError, setGhHlsError] = useState<string | null>(null);
  const ghHlsFileInputRef = useRef<HTMLInputElement | null>(null);
  const muxAbortRef = useRef<AbortController | null>(null);
  const [courseSaveError, setCourseSaveError] = useState<string | null>(null);
  const latestCourseSyncPromiseRef = useRef<Promise<boolean> | null>(null);
  const latestRevisionRef = useRef<number>(Number((course as any).revision || 1));
  const prevCourseIdRef = useRef<string>(course.id);
  const prevIsOpenRef = useRef<boolean>(isOpen);
  const prevUpdatedAtRef = useRef<string | number | undefined>(course.updatedAt);
  const lessonsRef = useRef<CourseLesson[]>(lessons);
  lessonsRef.current = lessons;
  const globalExamsRef = useRef<CourseExam[]>(globalExams);
  globalExamsRef.current = globalExams;

  useEffect(() => {
    const incomingRev = Number((course as any).revision || 0);
    const justOpened = isOpen && !prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (course.id !== prevCourseIdRef.current) {
      prevCourseIdRef.current = course.id;
      prevUpdatedAtRef.current = course.updatedAt;
      latestRevisionRef.current = Math.max(1, incomingRev || 1);
      const nextLessons = course.lessons || [];
      setLessons(nextLessons);
      setGlobalExams(course.exams || []);
      lessonsRef.current = nextLessons;
      globalExamsRef.current = course.exams || [];
      setExpandedLessonId(nextLessons[0]?.id || null);
      setEditingLessonId(null);
      setEditingVideoTarget(null);
      setEditingExamTarget(null);
      setAddingExamLessonId(null);
      return;
    }

    const updatedExternally =
      incomingRev > latestRevisionRef.current ||
      (justOpened && incomingRev >= latestRevisionRef.current) ||
      (Boolean(course.updatedAt) &&
        course.updatedAt !== prevUpdatedAtRef.current &&
        incomingRev !== latestRevisionRef.current);

    if (updatedExternally) {
      latestRevisionRef.current = Math.max(latestRevisionRef.current, incomingRev || 1);
      prevUpdatedAtRef.current = course.updatedAt;
      const nextLessons = course.lessons || [];
      const nextGlobalExams = course.exams || [];
      setLessons(nextLessons);
      setGlobalExams(nextGlobalExams);
      lessonsRef.current = nextLessons;
      globalExamsRef.current = nextGlobalExams;
    }
  }, [course, isOpen]);

  const handleCancelMuxUpload = () => {
    if (muxAbortRef.current) {
      muxAbortRef.current.abort();
      muxAbortRef.current = null;
    }
    setIsUploadingGhHls(false);
    setGhHlsProgress(null);
    setGhHlsError('تم إلغاء عملية الرفع.');
  };

  const [ghHlsShards, setGhHlsShards] = useState<
    Array<{
      id: string;
      username: string;
      activeRepo: string;
      repoIndex: number;
      isPrimary: boolean;
      videosCount: number;
      totalSizeMB: number;
      status: string;
      repoUrl: string;
    }>
  >([]);
  const [ghShardTokensInput, setGhShardTokensInput] = useState<string>('');
  const [isInitializingShards, setIsInitializingShards] = useState<boolean>(false);

  const loadGitHubHlsStatus = async () => {
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/github-hls/status', {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = await res.json();
        setGhHlsConnected(Boolean(data.connected));
        if (data.username) setGhHlsUsername(data.username);
        if (data.activeRepo) setGhHlsActiveRepo(data.activeRepo);
        if (typeof data.videosCount === 'number') setGhHlsVideosCount(data.videosCount);
        if (Array.isArray(data.shards)) setGhHlsShards(data.shards);
        return;
      }
    } catch {}
    setGhHlsConnected(false);
    setGhHlsUsername('');
    setGhHlsActiveRepo('');
  };

  const handleAutoInitGhShards = async () => {
    if (!ghShardTokensInput.trim()) {
      setGhHlsError('يرجى لصق مفتاح سري واحد أو عدة مفاتيح (كل مفتاح في سطر) لتهيئة الحسابات الثانوية تلقائياً.');
      return;
    }
    setIsInitializingShards(true);
    setGhHlsError(null);
    setGhHlsSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/github-hls/shards/auto-init', {
        method: 'POST',
        headers,
        body: JSON.stringify({ tokens: ghShardTokensInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'تعذر تهيئة الحسابات الثانوية.');
      }
      if (Array.isArray(data.shards)) setGhHlsShards(data.shards);
      setGhShardTokensInput('');
      setGhHlsConnected(true);
      setGhHlsSuccessMsg(data.message || 'تم تهيئة الحسابات الثانوية وتفعيل التوزيع التلقائي (Auto-Sharding) بنجاح! 🚀');
    } catch (err: any) {
      setGhHlsError(err?.message || 'حدث خطأ أثناء تهيئة الحسابات الثانوية.');
    } finally {
      setIsInitializingShards(false);
    }
  };

  const handleRemoveGhShard = async (username: string) => {
    setGhHlsError(null);
    setGhHlsSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/github-hls/shards/remove', {
        method: 'POST',
        headers,
        body: JSON.stringify({ username }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'تعذر حذف الحساب الثانوي.');
      }
      if (Array.isArray(data.shards)) setGhHlsShards(data.shards);
      setGhHlsSuccessMsg(data.message);
    } catch (err: any) {
      setGhHlsError(err?.message || 'تعذر حذف الحساب الثانوي.');
    }
  };

  useEffect(() => {
    loadGitHubHlsStatus();
  }, []);

  const handleConnectGitHubHls = async () => {
    if (!ghHlsTokenInput.trim()) {
      setGhHlsError('يرجى لصق المفتاح السري للسحابة المشفرة أولاً.');
      return;
    }
    setIsConnectingGhHls(true);
    setGhHlsError(null);
    setGhHlsSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/github-hls/connect', {
        method: 'POST',
        headers,
        body: JSON.stringify({ token: ghHlsTokenInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'فشل ربط السحابة المشفرة.');
      }
      setGhHlsConnected(true);
      setGhHlsUsername(data.username || '');
      setGhHlsActiveRepo(data.activeRepo || '');
      setGhHlsTokenInput('');
      setShowGhHlsPanel(false);
      setGhHlsSuccessMsg('تم تفعيل المخزن السحابي المشفر بنجاح! 🔒🚀');
      loadGitHubHlsStatus();
    } catch (err: any) {
      setGhHlsError(err?.message || 'حدث خطأ أثناء الاتصال بالسحابة المشفرة.');
    } finally {
      setIsConnectingGhHls(false);
    }
  };

  const handleUploadToGitHubHls = async (file: File) => {
    if (!file) return;
    setGhHlsError(null);
    setGhHlsSuccessMsg(null);

    // CRITICAL FOR ANDROID/TABLET: Open the file stream AND start the first read() synchronously
    // at 0ms inside the user's file-picker gesture BEFORE any network `await`, so Android's
    // ContentResolver locks the InputStream open immediately and never revokes permission.
    let streamReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let firstReadPromise: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
    try {
      if (typeof file.stream === 'function') {
        streamReader = file.stream().getReader();
        firstReadPromise = streamReader.read();
      }
    } catch {
      streamReader = null;
      firstReadPromise = null;
    }

    // Keep mobile screen awake during upload so Android does not suspend background file access
    let wakeLock: any = null;
    if (typeof navigator !== 'undefined' && (navigator as any).wakeLock?.request) {
      (navigator as any).wakeLock
        .request('screen')
        .then((wl: any) => {
          wakeLock = wl;
        })
        .catch(() => {});
    }

    const targetLessonId = addingVideoLessonId || expandedLessonId || lessons[0]?.id;
    // IMPORTANT: Never overwrite videoTitle with file.name! Only use what the teacher explicitly typed.
    const manualTitle = videoTitle.trim();

    if (muxAbortRef.current) {
      muxAbortRef.current.abort();
    }
    const controller = new AbortController();
    muxAbortRef.current = controller;

    setIsUploadingGhHls(true);
    const totalMB = (file.size / (1024 * 1024)).toFixed(1);

    try {
      setGhHlsProgress({
        percentage: 5,
        uploadedMB: '0.0',
        totalMB,
        speedMBps: '0.0',
        statusText: `جاري قراءة وتجهيز الفيديو (${totalMB} MB)...`,
      });

      const muxResult = await uploadVideoDirectlyToMux(
        file,
        manualTitle,
        course.id,
        (prog) => {
          setGhHlsProgress({
            percentage: prog.percentage,
            uploadedMB: prog.uploadedMB,
            totalMB: prog.totalMB,
            speedMBps: prog.speedMBps,
            statusText: prog.statusText,
          });
        },
        controller.signal
      );
      const playlistUrl = muxResult.videoUrl;
      pendingMuxUploadRef.current = {
        assetId: muxResult.assetId,
        playbackId: muxResult.playbackId,
        playbackUrl: playlistUrl,
      };

      setIsUploadingGhHls(false);
      setGhHlsProgress(null);
      const estMinutes = Math.max(1, Math.round(file.size / (1024 * 1024 * 3)));
      const finalDuration = videoDuration.trim() || `${estMinutes} دقيقة`;

      setVideoUrl(playlistUrl || '');
      setVideoDuration(finalDuration || '');

      const currentTypedTitle = videoTitle.trim();
      if (targetLessonId && currentTypedTitle) {
        const currentLesson = lessons.find((l) => l.id === targetLessonId);
        const nextOrder = (currentLesson?.videos?.length || 0) + 1;
        const autoSavedVideo: LessonVideo = {
          id: 'vid_' + Date.now(),
          title: currentTypedTitle,
          url: playlistUrl,
          sourceType: 'mux',
          muxAssetId: muxResult.assetId,
          muxPlaybackId: muxResult.playbackId,
          duration: finalDuration,
          description: videoDesc.trim(),
          order: nextOrder,
        };
        const updated = lessons.map((l) => {
          if (l.id === targetLessonId) {
            const existing = (l.videos || []).filter((v) => v.url !== playlistUrl);
            return { ...l, videos: [...existing, autoSavedVideo] };
          }
          return l;
        });
        commitLessons(updated);
        setPreviewingVideo(autoSavedVideo);
        setGhHlsSuccessMsg(
          `🎉 تم رفع وتشفير الفيديو وحفظه باسم "${currentTypedTitle}" في الدرس بنجاح! 🔒✅`
        );
      } else {
        setGhHlsSuccessMsg(
          '✅ تم رفع وتشفير الفيديو بنجاح! اكتب اسم الفيديو في خانة (عنوان الفيديو *) بالأعلى ثم اضغط (حفظ الفيديو بالدرس).'
        );
      }

      loadGitHubHlsStatus();
    } catch (err: any) {
      setIsUploadingGhHls(false);
      setGhHlsProgress(null);
      const rawMsg = String(err?.message || '');
      if (controller.signal.aborted || err?.name === 'AbortError' || /تم إلغاء|aborted/i.test(rawMsg)) {
        setGhHlsError('تم إلغاء عملية الرفع.');
      } else if (/could not be read|permission problems|NotReadableError/i.test(rawMsg)) {
        setGhHlsError(
          'تعذر قراءة ملف الفيديو من الهاتف لأن النظام سحب صلاحية الملف المؤقتة. يرجى اختيار الفيديو من "مدير الملفات / التنزيلات" مباشرة وإبقاء الشاشة مفتوحة أثناء الرفع.'
        );
      } else {
        setGhHlsError(rawMsg || 'حدث خطأ أثناء تقطيع وتشفير الفيديو.');
      }
    } finally {
      if (muxAbortRef.current === controller) {
        muxAbortRef.current = null;
      }
      try {
        await streamReader?.cancel();
      } catch {}
      try {
        await wakeLock?.release();
      } catch {}
      if (ghHlsFileInputRef.current) {
        ghHlsFileInputRef.current.value = '';
      }
    }
  };

  const handleUploadToDoodStream = async (file: File) => {
    if (!file) return;
    setDoodUploadError(null);
    setIsUploadingDood(true);
    setDoodUploadProgress('جاري رفع الفيديو من الجهاز إلى DoodStream...');

    const formData = new FormData();
    formData.append('file', file);

    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/dood/upload/local', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'فشل رفع الفيديو إلى DoodStream');
      }
      const resultItem = Array.isArray(data.data.result) ? data.data.result[0] : data.data.result;
      setDoodUploadSuccess(resultItem);
      setIsUploadingDood(false);
      setDoodUploadProgress(null);

      const fileCode = resultItem.filecode || resultItem.file_code;
      let embedUrl = `https://doodstream.com/e/${fileCode}`;
      if (resultItem.protected_embed) {
        embedUrl = resultItem.protected_embed.replace(/(?:playmogo\.com|dsvplay\.com|dood\.to|ds2play\.com)/gi, 'doodstream.com');
      } else if (resultItem.embed_url) {
        embedUrl = resultItem.embed_url.replace(/(?:playmogo\.com|dsvplay\.com|dood\.to|ds2play\.com)/gi, 'doodstream.com');
      }
      setVideoUrl(embedUrl || '');

      const effectiveTitle = (videoTitle || file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ')).trim();
      if (!videoTitle.trim() && effectiveTitle) {
        setVideoTitle(effectiveTitle);
      }
      const estMinutes = Math.max(5, Math.round(file.size / (1024 * 1024 * 5)));
      if (!videoDuration.trim()) {
        setVideoDuration(`${estMinutes} دقيقة`);
      }
    } catch (err: any) {
      setDoodUploadError(err.message || 'حدث خطأ أثناء الرفع إلى DoodStream');
      setIsUploadingDood(false);
      setDoodUploadProgress(null);
    }
  };

  // VCDN Account Settings State
  const [showVcdnSettings, setShowVcdnSettings] = useState(false);
  const [vcdnConfigInfo, setVcdnConfigInfo] = useState<{
    isConfigured: boolean;
    domain: string;
    baseUrl: string;
  }>({
    isConfigured: true,
    domain: typeof window !== 'undefined' ? window.location.host : 'ms-souzan.pages.dev',
    baseUrl: 'https://cdn.vcdn.me',
  });
  const [vcdnApiKeyInput, setVcdnApiKeyInput] = useState('');
  const [vcdnBaseUrlInput, setVcdnBaseUrlInput] = useState('https://cdn.vcdn.me');
  const [vcdnConfigSavedMsg, setVcdnConfigSavedMsg] = useState<string | null>(null);
  const [isSyncingVcdn, setIsSyncingVcdn] = useState(false);
  const [previewingVideo, setPreviewingVideo] = useState<LessonVideo | null>(null);
  const [serverLibraryVideos, setServerLibraryVideos] = useState<
    Array<{
      videoId: string;
      title: string;
      fileSizeMB: number;
      createdAt: string;
      streamUrl: string;
    }>
  >([]);

  const loadServerLibraryVideos = () => {
    getClientAuthHeaders()
      .then((headers) => fetch('/api/vcdn/library', { headers }))
      .then((r) => r.json())
      .then((d) => {
        if (d && Array.isArray(d.videos)) {
          setServerLibraryVideos(d.videos);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!isOpen) return;
    loadServerLibraryVideos();
    getClientAuthHeaders()
      .then((headers) => fetch('/api/vcdn/config', { headers }))
      .then((r) => r.json())
      .then((data) => {
        if (data && data.success) {
          setVcdnConfigInfo({
            isConfigured: Boolean(data.isConfigured),
            domain: data.domain || 'motafalsifa.vercel.app',
            baseUrl: data.baseUrl || 'https://cdn.vcdn.me',
          });
          if (data.baseUrl) setVcdnBaseUrlInput(data.baseUrl);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const handleSaveVcdnSettings = async () => {
    setIsSyncingVcdn(true);
    setVcdnConfigSavedMsg('جارٍ الاتصال بسيرفر الفيديو ومزامنة الفيديوهات...');
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/vcdn/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...(vcdnApiKeyInput.trim() ? { apiKey: vcdnApiKeyInput.trim() } : {}),
          baseUrl: vcdnBaseUrlInput.trim(),
          syncNow: true,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setVcdnConfigInfo((prev) => ({
          ...prev,
          isConfigured: Boolean(data.isConfigured),
          baseUrl: vcdnBaseUrlInput.trim(),
        }));
        setVcdnConfigSavedMsg(data.message || 'تم حفظ وربط بيانات حساب الفيديو بنجاح ✅');
      }
    } catch {
      setVcdnConfigSavedMsg('تم حفظ الإعدادات محلياً ✅');
    } finally {
      setIsSyncingVcdn(false);
    }
  };

  // Add PDF state
  const [addingPdfLessonId, setAddingPdfLessonId] = useState<string | null>(null);
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfPageCount, setPdfPageCount] = useState<number | ''>('');
  const [pdfDesc, setPdfDesc] = useState('');
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [pdfUploadError, setPdfUploadError] = useState<string | null>(null);

  // Add / Edit Exam state
  const [addingExamLessonId, setAddingExamLessonId] = useState<string | null>(null);
  const [editingExamTarget, setEditingExamTarget] = useState<{ lessonId: string; examId: string; examIndex: number } | null>(null);
  const [examTitle, setExamTitle] = useState('');
  const [examDuration, setExamDuration] = useState<number>(30);
  const [examPassingGrade, setExamPassingGrade] = useState<number>(60);
  const [examMaxAttempts, setExamMaxAttempts] = useState<number>(1);
  const [examQuestionsCount, setExamQuestionsCount] = useState<number>(5);
  const [manualQuestions, setManualQuestions] = useState<ExamQuestion[]>([]);
  const [examFormError, setExamFormError] = useState('');

  const createManualQuestion = (type: 'mcq' | 'essay'): ExamQuestion => ({
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    questionText: '',
    questionImage: '',
    type,
    marks: type === 'mcq' ? 5 : 10,
    options: type === 'mcq' ? ['', '', '', ''] : undefined,
    optionImages: type === 'mcq' ? ['', '', '', ''] : undefined,
    correctOptionIndex: type === 'mcq' ? 0 : undefined,
    modelAnswer: '',
    modelAnswerImage: '',
    rubricCriteria: [],
  });

  const updateManualQuestion = (index: number, patch: Partial<ExamQuestion>) => {
    setManualQuestions((current) =>
      current.map((question, itemIndex) => (itemIndex === index ? { ...question, ...patch } : question))
    );
  };

  const readImage = (file: File, callback: (value: string) => void) => {
    compressImageFile(file, 1000, 0.75).then((compressed) => {
      if (compressed) callback(compressed);
    }).catch(() => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' && callback(reader.result);
      reader.readAsDataURL(file);
    });
  };

  // Auto-verify and update any processing videos to ready on open, and heal any object video.url
  useEffect(() => {
    if (!isOpen) return;
    let needsUpdate = false;
    lessons.forEach((l) => {
      (l.videos || []).forEach((v) => {
        if (v && typeof v.url === 'object' && v.url !== null) {
          needsUpdate = true;
        }
        const safeUrl = typeof v.url === 'string' ? v.url : String((v.url as any)?.url || '');
        if ((v.sourceType === 'vcdn' || safeUrl.startsWith('vcdn:') || v.vcdnVideoId) && v.vcdnStatus === 'processing') {
          needsUpdate = true;
        }
      });
    });

    if (needsUpdate) {
      const updated = lessons.map((l) => ({
        ...l,
        videos: (l.videos || []).map((v) => {
          const cleanUrl =
            typeof v.url === 'string'
              ? v.url
              : String((v.url as any)?.url || (v.url as any)?.playableUrl || '');
          const nextVid = typeof v.url === 'string' ? v : { ...v, url: cleanUrl };
          if (nextVid.sourceType === 'vcdn' || cleanUrl.startsWith('vcdn:') || nextVid.vcdnVideoId) {
            return { ...nextVid, vcdnStatus: 'ready' as const };
          }
          return nextVid;
        }),
      }));
      commitLessons(updated);
    }

    if (initialLessonId) {
      setExpandedLessonId(initialLessonId);
    }
    if (initialAddingLesson) {
      setIsAddingLesson(true);
    }
    if (initialEditingLessonId) {
      setEditingLessonId(initialEditingLessonId);
      const l = lessons.find((x) => x.id === initialEditingLessonId);
      if (l) {
        setEditLessonTitle(l.title);
        setEditLessonDesc(l.description || '');
      }
    }
    if (initialAddingVideoLessonId) {
      setAddingVideoLessonId(initialAddingVideoLessonId);
      setExpandedLessonId(initialAddingVideoLessonId);
    }
    if (initialEditingVideoTarget) {
      setEditingVideoTarget({
        lessonId: initialEditingVideoTarget.lessonId,
        videoId: initialEditingVideoTarget.videoId || '',
        videoIndex: initialEditingVideoTarget.videoIndex || 0,
      });
      setExpandedLessonId(initialEditingVideoTarget.lessonId);
      const l = lessons.find((x) => x.id === initialEditingVideoTarget.lessonId);
      const vid = l?.videos.find((v, idx) =>
        initialEditingVideoTarget.videoId ? v.id === initialEditingVideoTarget.videoId : idx === (initialEditingVideoTarget.videoIndex || 0)
      );
      if (vid) {
        setEditVideoTitle(vid.title || '');
        setEditVideoDuration(vid.duration || '');
        setEditVideoDesc(vid.description || '');
        setEditVideoUrl(typeof vid.url === 'string' ? vid.url : '');
        setEditVideoAgoraChannel(vid.agoraChannel || '');
        setEditVideoLiveScheduledAt(vid.liveScheduledAt || '');
        setEditVideoIsLive(Boolean(vid.isLive));
        setEditVideoSourceMode(vid.sourceType === 'agora' ? 'agora' : vid.sourceType === 'mux' ? 'keep_mux' : 'url');
      }
    }
    if (initialEditingExamTarget) {
      setEditingExamTarget({
        lessonId: initialEditingExamTarget.lessonId || '',
        examId: initialEditingExamTarget.examId,
        examIndex: initialEditingExamTarget.examIndex || 0,
      });
      if (initialEditingExamTarget.lessonId) {
        setExpandedLessonId(initialEditingExamTarget.lessonId);
      }
      const l = lessons.find((x) => x.id === initialEditingExamTarget.lessonId);
      const ex = l
        ? l.exams?.find((e, idx) =>
            initialEditingExamTarget.examId ? e.id === initialEditingExamTarget.examId : idx === (initialEditingExamTarget.examIndex || 0)
          )
        : globalExamsRef.current.find((e, idx) =>
            initialEditingExamTarget.examId ? e.id === initialEditingExamTarget.examId : idx === (initialEditingExamTarget.examIndex || 0)
          );
      if (ex) {
        setExamTitle(ex.title);
        setExamDuration(ex.durationMinutes || 30);
        setExamPassingGrade(ex.passingPercentage || 60);
        setExamMaxAttempts(ex.maxAttempts || 1);
        setManualQuestions(Array.isArray(ex.questions) ? ex.questions : []);
      }
    }
  }, [isOpen, initialLessonId, initialAddingLesson, initialEditingLessonId, initialAddingVideoLessonId, initialEditingVideoTarget, initialEditingExamTarget]);

  if (!isOpen) return null;

  // Persist updated lessons
  const commitLessons = (updated: CourseLesson[], updatedGlobalExams: CourseExam[] = globalExamsRef.current) => {
    lessonsRef.current = updated;
    globalExamsRef.current = updatedGlobalExams;
    setLessons(updated);
    setGlobalExams(updatedGlobalExams);
    setCourseSaveError(null);
    const nextRevision = Math.max(latestRevisionRef.current, Number((course as any).revision || 1)) + 1;
    latestRevisionRef.current = nextRevision;
    const videosCount = updated.reduce((sum, l) => sum + (l?.videos?.length || 0), 0);
    const pdfsCount = updated.reduce((sum, l) => sum + (l?.pdfs?.length || 0), 0);
    const examsCount =
      updatedGlobalExams.length + updated.reduce((sum, l) => sum + (l?.exams?.length || 0), 0);
    const nextUpdatedAt = new Date().toISOString();
    prevUpdatedAtRef.current = nextUpdatedAt;
    const updatedCourse: Course = {
      ...course,
      lessons: updated,
      exams: updatedGlobalExams,
      courseType: course.courseType || 'integrated',
      lessonsCount: updated.length,
      videosCount,
      pdfsCount,
      examsCount,
      _isCatalogSummary: false,
      updatedAt: nextUpdatedAt,
      ...({ revision: nextRevision } as any),
    };
    onSaveCourse(updatedCourse);

    // Direct store, server disk & cloud persistence guarantee: flush immediately without relying on parent re-renders or debounce races
    try {
      const allSaved = getSavedCourses();
      const exists = allSaved.some((c) => c.id === updatedCourse.id);
      const nextSaved = exists
        ? allSaved.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
        : [updatedCourse, ...allSaved];
      saveCourses(nextSaved, { immediate: true, skipServerSync: true, skipCloudSave: true });
      const syncPromise = syncCoursesToServer(nextSaved, { immediate: true })
        .then((ok) => {
          if (!ok) {
            const errMsg = getLastServerCoursesSyncError() || 'خطأ غير متوقع';
            console.warn("Direct course save from lesson modal failed:", errMsg);
            setCourseSaveError(
              `تعذر مزامنة التغييرات مع الخادم (${errMsg}). التعديلات محفوظة محلياً مؤقتاً، يرجى التحقق من تسجيل الدخول والاتصال.`
            );
          }
          return ok;
        })
        .catch((err: any) => {
          console.warn("Direct course save from lesson modal failed:", err);
          setCourseSaveError(
            `تعذر مزامنة التغييرات مع الخادم (${err?.message || 'خطأ غير متوقع'}). التعديلات محفوظة محلياً مؤقتاً، يرجى التحقق من تسجيل الدخول والاتصال.`
          );
          return false;
        });
      latestCourseSyncPromiseRef.current = syncPromise;
    } catch (e: any) {
      console.warn("Direct course save from lesson modal:", e);
      setCourseSaveError(e?.message || 'حدث خطأ أثناء حفظ الكورس.');
    }
  };

  const handleSafeClose = async () => {
    const pending = latestCourseSyncPromiseRef.current;
    if (pending) {
      await Promise.race([
        pending.catch(() => false),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
    } else if (standalonePage) {
      const syncTarget = getSavedCourses().map((c) =>
        c.id === course.id ? { ...c, lessons, _isCatalogSummary: false } : c
      );
      await Promise.race([
        syncCoursesToServer(syncTarget, { immediate: true }).catch(() => false),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
    }
    onClose();
  };

  // Add Lesson
  const handleCreateLesson = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLessonTitle.trim()) return;

    const newLesson: CourseLesson = {
      id: 'lesson_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      title: newLessonTitle.trim(),
      description: newLessonDesc.trim(),
      order: lessons.length + 1,
      videos: [],
      pdfs: [],
      exams: [],
    };

    const updated = [...lessons, newLesson];
    commitLessons(updated);
    setNewLessonTitle('');
    setNewLessonDesc('');
    setIsAddingLesson(false);
    setExpandedLessonId(newLesson.id);
  };

  // Delete Lesson
  const handleDeleteLesson = (lessonId: string, title: string) => {
    setPendingDeleteLesson({ id: lessonId, title });
  };

  const cleanupLinkedLiveSessions = async (videos: LessonVideo[]) => {
    const agoraVideos = (videos || []).filter(
      (vid) =>
        vid &&
        (vid.sourceType === 'agora' ||
          Boolean(vid.agoraChannel) ||
          Boolean(vid.liveSessionId) ||
          String(vid.url || '').startsWith('agora://'))
    );
    if (agoraVideos.length === 0) return;
    try {
      const headers = await getClientAuthHeaders();
      const targetIds = new Set<string>();
      const channels = new Set<string>();
      const videoIds = new Set<string>();
      agoraVideos.forEach((v) => {
        if (v.liveSessionId) targetIds.add(String(v.liveSessionId));
        if (v.agoraChannel) channels.add(String(v.agoraChannel));
        if (v.id) videoIds.add(String(v.id));
        const urlStr = String(v.url || '');
        if (urlStr.startsWith('agora://')) channels.add(urlStr.replace(/^agora:\/\//, '').trim());
      });
      if (channels.size > 0 || videoIds.size > 0) {
        const res = await fetch(`/api/live/sessions?courseId=${encodeURIComponent(course.id)}`, { headers }).catch(() => null);
        const json = res && res.ok ? await res.json().catch(() => null) : null;
        if (Array.isArray(json?.sessions)) {
          for (const s of json.sessions) {
            if (
              (s?.lessonVideoId && videoIds.has(String(s.lessonVideoId))) ||
              (s?.agoraChannel && channels.has(String(s.agoraChannel)))
            ) {
              if (s?.id) targetIds.add(String(s.id));
            }
          }
        }
      }
      if (targetIds.size > 0) {
        await Promise.allSettled(
          Array.from(targetIds).map((sid) =>
            fetch(`/api/live/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE', headers })
          )
        );
        window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
      }
    } catch {}
  };

  const confirmDeleteLesson = () => {
    if (!pendingDeleteLesson) return;
    const { id: lessonId } = pendingDeleteLesson;
    setPendingDeleteLesson(null);
    addDeletedLessonId(lessonId);
    const targetLesson = lessons.find((l) => l.id === lessonId);
    const deletedExamIds = new Set<string>();
    for (const ex of targetLesson?.exams || []) {
      if (ex?.id) deletedExamIds.add(ex.id);
    }
    for (const vid of targetLesson?.videos || []) {
      const qId = vid.quiz?.id || vid.quizId;
      if (qId) deletedExamIds.add(qId);
      const isMux =
        vid.sourceType === 'mux' ||
        Boolean(vid.muxAssetId) ||
        Boolean(vid.muxPlaybackId) ||
        (vid.url || '').includes('stream.mux.com');
      if (isMux) {
        void deleteMuxVideoFromServer({
          assetId: vid.muxAssetId,
          playbackId: vid.muxPlaybackId,
          videoId: vid.id,
          url: vid.url,
          courseId: course.id,
        }).then((res) => {
          if (!res.success) {
            setCourseSaveError(
              `تم حذف الفيديو "${vid.title}" من المنصة، لكن تعذر حذفه من سيرفر الفيديو (${res.error || 'خطأ غير متوقع'}).`
            );
          }
        });
      }
      if (vid.id) addDeletedVideoId(vid.id);
    }
    if (targetLesson?.videos?.length) {
      void cleanupLinkedLiveSessions(targetLesson.videos);
    }
    deletedExamIds.forEach((eid) => {
      deleteExamFromStore(eid, course.id, { skipCourseSave: true }).catch(() => {});
    });
    if (editingLessonId === lessonId) setEditingLessonId(null);
    if (editingVideoTarget?.lessonId === lessonId) setEditingVideoTarget(null);
    if (editingExamTarget?.lessonId === lessonId) setEditingExamTarget(null);
    if (addingExamLessonId === lessonId) setAddingExamLessonId(null);
    const nextGlobalExams = globalExamsRef.current.filter((e) => !deletedExamIds.has(e.id));
    const updated = lessons
      .filter((l) => l.id !== lessonId)
      .map((l, idx) => ({ ...l, order: idx + 1 }));
    commitLessons(updated, nextGlobalExams);
    if (expandedLessonId === lessonId) {
      setExpandedLessonId(updated[0]?.id || null);
    }
  };

  // Save edited lesson title & description
  const handleSaveLessonTitle = (lessonId: string) => {
    if (!editLessonTitle.trim()) return;
    const trimmedTitle = editLessonTitle.trim();
    const trimmedDesc = editLessonDesc.trim();
    const updated = lessons.map((l) =>
      l.id === lessonId
        ? {
            ...l,
            title: trimmedTitle,
            description: trimmedDesc,
            exams: (l.exams || []).map((ex) => ({ ...ex, lessonTitle: trimmedTitle })),
          }
        : l
    );
    commitLessons(updated);
    setEditingLessonId(null);
  };

  // Cancel VCDN Upload
  const handleCancelVcdnUpload = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    setIsUploadingVcdn(false);
    setVcdnUploadProgress(null);
  };

  // Start VCDN Parallel Binary Upload
  const handleStartVcdnUpload = async (overrideFile?: File, overrideTitle?: string): Promise<VcdnUploadResult | null> => {
    const targetFile = overrideFile || vcdnFile;
    if (!targetFile) {
      setVcdnUploadError('يرجى اختيار ملف الفيديو من جهازك أولاً.');
      return null;
    }
    const effectiveTitle = (overrideTitle || videoTitle || targetFile.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ')).trim();
    if (!videoTitle.trim() && effectiveTitle) {
      setVideoTitle(effectiveTitle);
    }

    setVcdnUploadError(null);
    setIsUploadingVcdn(true);
    setVcdnUploadSuccess(null);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const result = await uploadVideoToVcdn(
        targetFile,
        effectiveTitle,
        (progress) => {
          setVcdnUploadProgress(progress);
        },
        controller.signal
      );

      setVcdnUploadSuccess(result);
      setIsUploadingVcdn(false);
      loadServerLibraryVideos();

      // Estimate duration if empty based on file size
      const estMinutes = Math.max(5, Math.round(targetFile.size / (1024 * 1024 * 5)));
      const effectiveDur = videoDuration.trim() || `${estMinutes} دقيقة`;
      if (!videoDuration.trim()) {
        setVideoDuration(effectiveDur);
      }

      // Immediately persist the uploaded video to the active lesson if the user isn't currently building a quiz!
      const targetLessonId = addingVideoLessonId || expandedLessonId || lessons[0]?.id;
      if (targetLessonId && !attachQuizToVideo) {
        const currentLesson = lessons.find((l) => l.id === targetLessonId);
        const alreadyExists = (currentLesson?.videos || []).some(
          (v) => v.vcdnVideoId === result.videoId || v.url === `vcdn:${result.videoId}`
        );
        if (!alreadyExists) {
          const nextOrder = (currentLesson?.videos?.length || 0) + 1;
          const autoSavedVideo: LessonVideo = {
            id: 'vid_' + Date.now(),
            title: effectiveTitle,
            url: `vcdn:${result.videoId}`,
            sourceType: 'vcdn',
            vcdnVideoId: result.videoId,
            vcdnStatus: 'ready',
            duration: effectiveDur,
            description: videoDesc.trim(),
            order: nextOrder,
            fileSize: targetFile.size,
          };
          const updated = lessons.map((l) =>
            l.id === targetLessonId
              ? { ...l, videos: [...(l.videos || []), autoSavedVideo] }
              : l
          );
          commitLessons(updated);
          setPreviewingVideo(autoSavedVideo);
        }
      }

      return result;
    } catch (err: any) {
      if (controller.signal.aborted) {
        setVcdnUploadError('تم إلغاء عملية الرفع.');
      } else {
        setVcdnUploadError(err.message || 'حدث خطأ أثناء الرفع إلى سيرفر الفيديو.');
      }
      setIsUploadingVcdn(false);
      return null;
    }
  };

  // Add Video to Lesson
  const handleAddVideo = async (lessonId: string, e: React.FormEvent) => {
    e.preventDefault();
    const currentLesson = lessons.find((l) => l.id === lessonId);
    const nextIdx = (currentLesson?.videos?.length || 0) + 1;
    const effectiveVideoTitle =
      videoTitle.trim() ||
      (videoSourceMode === 'agora'
        ? `بث مباشر تفاعلي #${nextIdx} - ${currentLesson?.title || 'حصة لايف'}`
        : `الجزء ${nextIdx} - ${currentLesson?.title || 'فيديو الشرح'}`);

    let rawTargetUrl = videoUrl.trim();
    let generatedAgoraChannel = '';
    if (videoSourceMode === 'agora') {
      generatedAgoraChannel = (
        agoraChannelInput.trim() || `live_${course.id}_${lessonId}_${Date.now()}`
      )
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 60);
      rawTargetUrl = `agora://${generatedAgoraChannel}`;
    } else if (!rawTargetUrl) {
      if (videoSourceMode === 'mux') {
        setVcdnUploadError('يرجى رفع ملف الفيديو إلى سيرفر الفيديو أولاً أو اختيار تبويب (رابط خارجي) أو (بث مباشر).');
      } else {
        setVcdnUploadError('يرجى إدخال رابط الفيديو (يوتيوب، درايف، OneDrive، Streamtape، أو رابط مباشر) قبل الحفظ.');
      }
      return;
    }

    let attachedQuiz: CourseExam | undefined = undefined;
    if (attachQuizToVideo) {
      const validQuizQuestions = videoQuizQuestions.filter((q) => q.questionText.trim() || q.questionImage);
      if (validQuizQuestions.length === 0) {
        setVcdnUploadError('يرجى كتابة سؤال واحد على الأقل لكويز الفيديو أو إلغاء تفعيل الكويز.');
        return;
      }
      const qId = 'quiz_vid_' + Date.now();
      const currentLessonTitle = currentLesson?.title || 'الدرس';
      attachedQuiz = {
        id: qId,
        courseId: course.id,
        lessonTitle: currentLessonTitle,
        title: `كويز تقييمي: ${effectiveVideoTitle}`,
        order: 1,
        durationMinutes: 15,
        passingPercentage: Number(videoQuizPassingPercentage) || 60,
        maxAttempts: 3,
        isPublished: true,
        createdAt: new Date().toISOString(),
        questions: validQuizQuestions,
      };
      saveExamToStore(attachedQuiz);
    }

    const nextOrder = (currentLesson?.videos?.length || 0) + 1;

    const isAgoraMode = videoSourceMode === 'agora' || rawTargetUrl.startsWith('agora://');
    const agoraChannel = isAgoraMode
      ? generatedAgoraChannel || rawTargetUrl.replace(/^agora:\/\//, '').trim()
      : '';
    const isAvcap = !isAgoraMode && rawTargetUrl.includes('avcaption');
    const isStape = !isAgoraMode && /streamtape|strtape|strcloud|stape|shavetape/i.test(rawTargetUrl);
    const isPixeldrain = !isAgoraMode && /pixeldrain\.com/i.test(rawTargetUrl);
    const isOneDrive = !isAgoraMode && isOneDriveUrl(rawTargetUrl);
    const vcdnMatch = rawTargetUrl.match(/(?:\/api\/vcdn\/stream\/|vcdn:|embed\.vcdn\.me\/embed\/)([a-zA-Z0-9_-]{8,})/i);
    const extractedVcdnId = !isAgoraMode && vcdnMatch && vcdnMatch[1] ? decodeURIComponent(vcdnMatch[1]) : undefined;
    const isVcdnVideo = Boolean(extractedVcdnId);
    const muxMatch = rawTargetUrl.match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
    const extractedMuxPlaybackId = !isAgoraMode && muxMatch && muxMatch[1] ? muxMatch[1] : undefined;
    const matchedPendingMux =
      !isAgoraMode &&
      pendingMuxUploadRef.current &&
      (pendingMuxUploadRef.current.playbackUrl === rawTargetUrl ||
        (extractedMuxPlaybackId && pendingMuxUploadRef.current.playbackId === extractedMuxPlaybackId))
        ? pendingMuxUploadRef.current
        : null;
    const isMuxUrl = Boolean(extractedMuxPlaybackId || matchedPendingMux);
    const finalVideoUrl = isOneDrive ? normalizeOneDriveUrl(rawTargetUrl).url : rawTargetUrl;
    const videoId = 'vid_' + Date.now();
    const parsedLiveDate = isAgoraMode && agoraScheduledAt ? new Date(agoraScheduledAt) : null;
    const liveScheduledIso =
      isAgoraMode && parsedLiveDate && !Number.isNaN(parsedLiveDate.getTime())
        ? parsedLiveDate.toISOString()
        : isAgoraMode
        ? new Date().toISOString()
        : undefined;

    let linkedLiveSessionId: string | undefined = undefined;
    if (isAgoraMode && course.deliveryMode === 'live') {
      try {
        const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        const durationMatch = videoDuration.match(/\d+/);
        const parsedMinutes = durationMatch ? Math.max(15, Number(durationMatch[0])) : 60;
        const sessionRes = await fetch('/api/live/sessions', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            courseId: course.id,
            courseTitle: course.title,
            lessonVideoId: videoId,
            title: effectiveVideoTitle,
            description: videoDesc.trim(),
            scheduledAt: liveScheduledIso || new Date().toISOString(),
            durationMinutes: parsedMinutes,
            agoraChannel,
            status: agoraIsLiveNow ? 'live' : 'scheduled',
          }),
          signal: AbortSignal.timeout(4000),
        }).catch(() => null);
        if (sessionRes && sessionRes.ok) {
          const sJson = await sessionRes.json().catch(() => null);
          if (sJson?.session?.id) {
            linkedLiveSessionId = String(sJson.session.id);
            window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
          }
        }
      } catch {}
    }

    const newVideo: LessonVideo = {
      id: videoId,
      title: effectiveVideoTitle,
      url: finalVideoUrl,
      sourceType: isAgoraMode
        ? 'agora'
        : isMuxUrl
        ? 'mux'
        : isVcdnVideo
        ? 'vcdn'
        : isOneDrive
        ? 'onedrive'
        : isStape
        ? 'streamtape'
        : isPixeldrain
        ? 'pixeldrain'
        : isAvcap
        ? 'avcaption'
        : 'url',
      ...(isAgoraMode
        ? {
            agoraChannel,
            isLive: agoraIsLiveNow,
            liveScheduledAt: liveScheduledIso,
            ...(linkedLiveSessionId ? { liveSessionId: linkedLiveSessionId } : {}),
          }
        : {}),
      ...(isMuxUrl
        ? {
            muxPlaybackId: matchedPendingMux?.playbackId || extractedMuxPlaybackId,
            ...(matchedPendingMux?.assetId ? { muxAssetId: matchedPendingMux.assetId } : {}),
          }
        : {}),
      ...(extractedVcdnId
        ? {
            vcdnVideoId: extractedVcdnId,
            vcdnStatus: 'ready' as const,
            vcdnHlsUrl: `/api/vcdn/stream/${encodeURIComponent(extractedVcdnId)}`,
          }
        : {}),
      duration: videoDuration.trim() || (isAgoraMode ? '60 دقيقة' : '30 دقيقة'),
      description: videoDesc.trim(),
      order: nextOrder,
      quiz: attachedQuiz,
      quizId: attachedQuiz?.id,
    };

    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        const currentVideos = l.videos || [];
        const existingIdx = currentVideos.findIndex(
          (v) =>
            v.url === finalVideoUrl ||
            (extractedVcdnId && v.vcdnVideoId === extractedVcdnId) ||
            (extractedMuxPlaybackId && v.muxPlaybackId === extractedMuxPlaybackId)
        );
        if (existingIdx !== -1) {
          const nextList = [...currentVideos];
          nextList[existingIdx] = {
            ...nextList[existingIdx],
            ...newVideo,
            muxAssetId: newVideo.muxAssetId || nextList[existingIdx].muxAssetId,
            muxPlaybackId: newVideo.muxPlaybackId || nextList[existingIdx].muxPlaybackId,
            id: nextList[existingIdx].id,
            order: nextList[existingIdx].order || nextOrder,
          };
          return { ...l, videos: nextList };
        }
        return {
          ...l,
          videos: [...currentVideos, newVideo],
        };
      }
      return l;
    });

    commitLessons(updated);
    pendingMuxUploadRef.current = null;
    setPreviewingVideo(newVideo);
    setAddingVideoLessonId(null);
    setVideoTitle('');
    setVideoUrl('');
    setAgoraChannelInput('');
    setAgoraIsLiveNow(false);
    setVideoDuration('');
    setVideoDesc('');
    setAttachQuizToVideo(false);
    setVideoQuizPassingPercentage(60);
    setVideoQuizQuestions([]);
    setVideoSourceMode('mux');
    setVcdnUploadError(null);
  };

  // Save manual quiz to existing video
  const handleSaveManualQuizForExistingVideo = (lessonId: string, videoId: string) => {
    const lesson = lessons.find((l) => l.id === lessonId);
    const video = lesson?.videos.find((v) => v.id === videoId);
    if (!video) return;

    const validQuestions = existingVideoQuizQuestions.filter((q) => q.questionText.trim() || q.questionImage);
    if (validQuestions.length === 0) return;

    const qId = video.quiz?.id || 'quiz_vid_' + Date.now();
    const newQuiz: CourseExam = {
      id: qId,
      courseId: course.id,
      lessonTitle: lesson?.title || 'الدرس',
      title: `كويز تقييمي: ${video.title}`,
      order: 1,
      durationMinutes: 15,
      passingPercentage: Number(existingVideoQuizPassing) || 60,
      maxAttempts: 3,
      isPublished: true,
      createdAt: new Date().toISOString(),
      questions: validQuestions,
    };

    saveExamToStore(newQuiz);

    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        return {
          ...l,
          videos: l.videos.map((v) => (v.id === videoId ? { ...v, quiz: newQuiz, quizId: qId } : v)),
        };
      }
      return l;
    });

    commitLessons(updated);
    setEditingQuizVideoId(null);
    setExistingVideoQuizQuestions([]);
  };

  // Remove quiz from video
  const handleRemoveQuizFromVideo = (lessonId: string, videoId: string) => {
    const targetLesson = lessons.find((l) => l.id === lessonId);
    const targetVideo = (targetLesson?.videos || []).find((v) => v.id === videoId);
    const removedQuizId = targetVideo?.quiz?.id || targetVideo?.quizId;
    if (removedQuizId) {
      deleteExamFromStore(removedQuizId, course.id, { skipCourseSave: true }).catch(() => {});
    }
    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        return {
          ...l,
          videos: (l.videos || []).map((v) =>
            v.id === videoId ? { ...v, quiz: undefined, quizId: undefined } : v
          ),
          exams: removedQuizId
            ? (l.exams || []).filter((e) => e.id !== removedQuizId)
            : l.exams,
        };
      }
      return l;
    });

    const updatedGlobalExams = removedQuizId
      ? globalExamsRef.current.filter((exam) => exam.id !== removedQuizId)
      : globalExamsRef.current;
    commitLessons(updated, updatedGlobalExams);
  };

  // Start Editing Video
  const handleStartEditVideo = (lessonId: string, vid: LessonVideo, vidIdx: number) => {
    const safeUrl = typeof vid.url === 'string' ? vid.url : String((vid.url as any)?.url || '');
    const isMux = vid.sourceType === 'mux' || Boolean(vid.muxPlaybackId) || safeUrl.includes('stream.mux.com');
    const isAgora = vid.sourceType === 'agora' || safeUrl.startsWith('agora://');
    const keyId = vid.id || String(vidIdx);

    setEditingVideoTarget({ lessonId, videoId: keyId, videoIndex: vidIdx });
    setEditVideoTitle(vid.title || '');
    setEditVideoDuration(vid.duration || '');
    setEditVideoDesc(vid.description || '');
    setEditVideoUrl(isAgora ? '' : safeUrl);
    setEditVideoSourceMode(isMux ? 'keep_mux' : isAgora ? 'agora' : 'url');
    setEditVideoAgoraChannel(vid.agoraChannel || (isAgora ? safeUrl.replace(/^agora:\/\//, '') : ''));
    if (vid.liveScheduledAt) {
      const d = new Date(vid.liveScheduledAt);
      if (!Number.isNaN(d.getTime())) {
        const pad = (n: number) => String(n).padStart(2, '0');
        setEditVideoLiveScheduledAt(
          `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
        );
      } else {
        setEditVideoLiveScheduledAt('');
      }
    } else {
      setEditVideoLiveScheduledAt('');
    }
    setEditVideoIsLive(Boolean(vid.isLive));
    setEditVideoError(null);
  };

  // Save Edited Video
  const handleSaveEditVideo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVideoTarget) return;
    const trimmedTitle = editVideoTitle.trim();
    if (!trimmedTitle) {
      setEditVideoError('يرجى إدخال عنوان الفيديو.');
      return;
    }

    const { lessonId, videoId, videoIndex } = editingVideoTarget;
    if (editVideoSourceMode === 'url' && !editVideoUrl.trim()) {
      setEditVideoError('يرجى إدخال رابط الفيديو.');
      return;
    }

    const updated = lessons.map((l) => {
      if (l.id !== lessonId) return l;
      return {
        ...l,
        videos: (l.videos || []).map((v, idx) => {
          const matches = v.id ? v.id === videoId : idx === videoIndex;
          if (!matches) return v;

          if (editVideoSourceMode === 'keep_mux') {
            return {
              ...v,
              title: trimmedTitle,
              duration: editVideoDuration.trim() || v.duration || '30 دقيقة',
              description: editVideoDesc.trim(),
            };
          }

          if (editVideoSourceMode === 'agora') {
            const cleanChannel = (
              editVideoAgoraChannel.trim() ||
              v.agoraChannel ||
              `live_${course.id}_${lessonId}_${Date.now()}`
            )
              .replace(/[^a-zA-Z0-9_-]/g, '_')
              .slice(0, 60);
            const parsedDate = editVideoLiveScheduledAt ? new Date(editVideoLiveScheduledAt) : null;
            const liveIso =
              parsedDate && !Number.isNaN(parsedDate.getTime())
                ? parsedDate.toISOString()
                : v.liveScheduledAt;
            return {
              ...v,
              title: trimmedTitle,
              duration: editVideoDuration.trim() || v.duration || '60 دقيقة',
              description: editVideoDesc.trim(),
              sourceType: 'agora' as const,
              url: `agora://${cleanChannel}`,
              agoraChannel: cleanChannel,
              isLive: editVideoIsLive,
              liveScheduledAt: liveIso,
              muxPlaybackId: undefined,
              muxAssetId: undefined,
              vcdnVideoId: undefined,
              vcdnHlsUrl: undefined,
            };
          }

          const rawUrl = editVideoUrl.trim();
          const isOneDrive = isOneDriveUrl(rawUrl);
          const finalUrl = isOneDrive ? normalizeOneDriveUrl(rawUrl).url : rawUrl;
          const isAvcap = rawUrl.includes('avcaption');
          const isStape = /streamtape|strtape|strcloud|stape|shavetape/i.test(rawUrl);
          const isPixeldrain = /pixeldrain\.com/i.test(rawUrl);
          const muxMatch = rawUrl.match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
          const vcdnMatch = rawUrl.match(/(?:\/api\/vcdn\/stream\/|vcdn:|embed\.vcdn\.me\/embed\/)([a-zA-Z0-9_-]{8,})/i);
          const nextSourceType = muxMatch?.[1]
            ? 'mux'
            : vcdnMatch?.[1]
            ? 'vcdn'
            : isOneDrive
            ? 'onedrive'
            : isStape
            ? 'streamtape'
            : isPixeldrain
            ? 'pixeldrain'
            : isAvcap
            ? 'avcaption'
            : 'url';
          return {
            ...v,
            title: trimmedTitle,
            duration: editVideoDuration.trim() || v.duration || '30 دقيقة',
            description: editVideoDesc.trim(),
            url: finalUrl,
            originalUrl: finalUrl,
            sourceType: nextSourceType as LessonVideo['sourceType'],
            muxPlaybackId: muxMatch?.[1] ? muxMatch[1] : undefined,
            muxAssetId: muxMatch?.[1] ? v.muxAssetId : undefined,
            vcdnVideoId: vcdnMatch?.[1] ? decodeURIComponent(vcdnMatch[1]) : undefined,
            vcdnHlsUrl: vcdnMatch?.[1] ? `/api/vcdn/stream/${encodeURIComponent(decodeURIComponent(vcdnMatch[1]))}` : undefined,
            agoraChannel: undefined,
            isLive: undefined,
          };
        }),
      };
    });

    commitLessons(updated);
    if (previewingVideo && (previewingVideo.id === videoId || !previewingVideo.id)) {
      const updatedVid = updated
        .find((l) => l.id === lessonId)
        ?.videos.find((v, idx) => (v.id ? v.id === videoId : idx === videoIndex));
      if (updatedVid) setPreviewingVideo(updatedVid);
    }
    setEditingVideoTarget(null);
    setEditVideoError(null);
  };

  // Delete Video
  const handleDeleteVideo = (lessonId: string, videoId: string, videoIndex?: number) => {
    const targetLesson = lessons.find((l) => l.id === lessonId);
    const targetVideo = (targetLesson?.videos || []).find((v, idx) =>
      videoId ? v.id === videoId : idx === videoIndex
    );
    let removedQuizId: string | undefined;
    if (targetVideo) {
      removedQuizId = targetVideo.quiz?.id || targetVideo.quizId;
      if (removedQuizId) {
        deleteExamFromStore(removedQuizId, course.id, { skipCourseSave: true }).catch(() => {});
      }
      const isMux =
        targetVideo.sourceType === 'mux' ||
        Boolean(targetVideo.muxAssetId) ||
        Boolean(targetVideo.muxPlaybackId) ||
        (targetVideo.url || '').includes('stream.mux.com');
      if (isMux) {
        void deleteMuxVideoFromServer({
          assetId: targetVideo.muxAssetId,
          playbackId: targetVideo.muxPlaybackId,
          videoId: targetVideo.id,
          url: targetVideo.url,
          courseId: course.id,
        }).then((res) => {
          if (!res.success) {
            setCourseSaveError(
              `تم حذف الفيديو "${targetVideo.title}" من المنصة، لكن تعذر حذفه من سيرفر الفيديو (${res.error || 'خطأ غير متوقع'}).`
            );
          }
        });
      }
      void cleanupLinkedLiveSessions([targetVideo]);
    }
    if (previewingVideo && (videoId ? previewingVideo.id === videoId : false)) {
      setPreviewingVideo(null);
    }
    if (editingVideoTarget?.lessonId === lessonId && (videoId ? editingVideoTarget.videoId === videoId : editingVideoTarget.videoIndex === videoIndex)) {
      setEditingVideoTarget(null);
    }
    const resolvedDeletedVidId = targetVideo?.id || videoId;
    if (resolvedDeletedVidId) addDeletedVideoId(resolvedDeletedVidId);
    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        return {
          ...l,
          videos: (l.videos || [])
            .filter((v, idx) => (videoId ? v.id !== videoId : idx !== videoIndex))
            .map((v, idx) => ({ ...v, order: idx + 1 })),
          exams: removedQuizId
            ? (l.exams || []).filter((e) => e.id !== removedQuizId)
            : l.exams,
        };
      }
      return l;
    });
    const nextGlobalExams = removedQuizId
      ? globalExamsRef.current.filter((e) => e.id !== removedQuizId)
      : globalExamsRef.current;
    commitLessons(updated, nextGlobalExams);
  };

  // Add PDF to Lesson
  const handleAddPdf = (lessonId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfTitle.trim() || !pdfUrl.trim()) return;

    const newPdf: LessonPdf = {
      id: 'pdf_' + Date.now(),
      title: pdfTitle.trim(),
      fileUrl: pdfUrl.trim(),
      pageCount: pdfPageCount ? Number(pdfPageCount) : undefined,
      description: pdfDesc.trim(),
      order: 1,
    };

    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        return {
          ...l,
          pdfs: [...(l.pdfs || []), newPdf],
        };
      }
      return l;
    });

    commitLessons(updated);
    setAddingPdfLessonId(null);
    setPdfTitle('');
    setPdfUrl('');
    setPdfPageCount('');
    setPdfDesc('');
  };

  // Delete PDF
  const handleDeletePdf = (lessonId: string, pdfId: string) => {
    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        return {
          ...l,
          pdfs: l.pdfs.filter((p) => p.id !== pdfId),
        };
      }
      return l;
    });
    commitLessons(updated);
  };

  // Handle PDF file upload from device (Uploads to server disk to prevent 20MB base64 bloating localStorage)
  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfUploadError(null);
    if (file.size > 20 * 1024 * 1024) {
      setPdfUploadError('حجم الملف كبير جداً، الحد الأقصى 20 ميجابايت.');
      e.currentTarget.value = '';
      return;
    }

    setIsUploadingPdf(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/courses/upload-pdf', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.fileUrl) {
        setPdfUrl(data.fileUrl);
        if (!pdfTitle.trim()) {
          setPdfTitle(file.name.replace(/\.[^/.]+$/, ''));
        }
        return;
      }
      throw new Error(data?.error || `فشل رفع الملف (${res.status})`);
    } catch (err: any) {
      // Safe fallback ONLY for small PDFs (<= 1.5MB) to avoid overflowing localStorage
      if (file.size <= 1.5 * 1024 * 1024) {
        const reader = new FileReader();
        reader.onload = () => {
          setPdfUrl(typeof reader.result === 'string' ? reader.result : '');
          if (!pdfTitle.trim()) {
            setPdfTitle(file.name.replace(/\.[^/.]+$/, ''));
          }
        };
        reader.readAsDataURL(file);
      } else {
        setPdfUploadError(
          err?.message || 'تعذر رفع ملف الـ PDF للخادم. للملفات الأكبر من 1.5 ميجابايت يرجى التأكد من الاتصال أو وضع رابط مباشر للملف.'
        );
      }
    } finally {
      setIsUploadingPdf(false);
      e.currentTarget.value = '';
    }
  };

  // Start Editing Lesson Exam
  const handleStartEditExam = (lessonId: string, exam: CourseExam, examIdx: number) => {
    setAddingExamLessonId(null);
    setEditingExamTarget({ lessonId, examId: exam.id || '', examIndex: examIdx });
    setExamTitle(exam.title || '');
    setExamDuration(Number(exam.durationMinutes) || 30);
    setExamPassingGrade(Number(exam.passingPercentage) || 60);
    setExamMaxAttempts(Math.max(1, Number(exam.maxAttempts) || 1));
    const normalizedQuestions: ExamQuestion[] = (exam.questions || []).map((q, qIdx) => ({
      ...q,
      id: q.id || `q_${Date.now()}_${qIdx}`,
      type: q.type || 'mcq',
      questionText: q.questionText || '',
      questionImage: q.questionImage || '',
      marks: Math.max(1, Number(q.marks) || 5),
      options: q.type === 'essay' ? undefined : [0, 1, 2, 3].map((i) => q.options?.[i] || ''),
      optionImages: q.type === 'essay' ? undefined : [0, 1, 2, 3].map((i) => q.optionImages?.[i] || ''),
      correctOptionIndex: q.type === 'essay' ? undefined : (typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0),
      modelAnswer: q.modelAnswer || '',
      modelAnswerImage: q.modelAnswerImage || '',
    }));
    setManualQuestions(normalizedQuestions.length > 0 ? normalizedQuestions : [createManualQuestion('mcq')]);
    setExamFormError('');
  };

  // Add or Update Exam in Lesson (or Course-level Exams when lessonId === '__course__')
  const handleAddExam = (lessonId: string, e: React.FormEvent) => {
    e.preventDefault();
    setExamFormError('');
    if (!examTitle.trim()) {
      setExamFormError('يرجى كتابة عنوان الامتحان.');
      return;
    }

    const isCourseLevel = lessonId === '__course__';
    const targetLesson = isCourseLevel ? undefined : lessons.find((l) => l.id === lessonId);
    const lessonTitle = isCourseLevel ? 'امتحان شامل على الكورس' : (targetLesson?.title || 'الدرس');

    if (manualQuestions.length === 0) {
      setExamFormError('يرجى إضافة سؤال واحد على الأقل في الامتحان.');
      return;
    }
    if (manualQuestions.some((question) => !question.questionText.trim() && !question.questionImage)) {
      setExamFormError('يرجى كتابة نص السؤال أو إرفاق صورة للسؤال.');
      return;
    }
    if (
      manualQuestions.some(
        (question) =>
          question.type === 'mcq' &&
          (question.options || []).some(
            (option, idx) => !option.trim() && !(question.optionImages && question.optionImages[idx])
          )
      )
    ) {
      setExamFormError('يرجى ملء نص الخيار أو إرفاق صورة لكل خيار في الأسئلة الاختيارية.');
      return;
    }

    const isEditing = Boolean(editingExamTarget && editingExamTarget.lessonId === lessonId);
    const existingExam = isEditing
      ? isCourseLevel
        ? globalExamsRef.current.find((ex, idx) =>
            editingExamTarget!.examId ? ex.id === editingExamTarget!.examId : idx === editingExamTarget!.examIndex
          )
        : (targetLesson?.exams || []).find((ex, idx) =>
            editingExamTarget!.examId ? ex.id === editingExamTarget!.examId : idx === editingExamTarget!.examIndex
          )
      : undefined;

    const savedExam: CourseExam = {
      id: existingExam?.id || 'exam_' + Date.now(),
      courseId: course.id,
      title: examTitle.trim(),
      lessonTitle: existingExam?.lessonTitle || lessonTitle,
      order: existingExam?.order || (isCourseLevel ? globalExamsRef.current.length + 1 : (targetLesson?.exams?.length || 0) + 1),
      durationMinutes: Math.max(5, Number(examDuration) || 30),
      passingPercentage: Math.max(10, Math.min(100, Number(examPassingGrade) || 60)),
      maxAttempts: Math.max(1, Number(examMaxAttempts) || 1),
      isPublished: true,
      questions: manualQuestions,
      isManual: true,
      createdAt: existingExam?.createdAt || new Date().toISOString(),
    };

    const updated = isCourseLevel
      ? lessons
      : lessons.map((l) => {
          if (l.id !== lessonId) return l;
          const list = [...(l.exams || [])];
          if (isEditing && editingExamTarget) {
            const matchIdx = list.findIndex((ex, idx) =>
              editingExamTarget.examId ? ex.id === editingExamTarget.examId : idx === editingExamTarget.examIndex
            );
            if (matchIdx !== -1) {
              list[matchIdx] = savedExam;
            } else {
              list.push(savedExam);
            }
          } else {
            list.push(savedExam);
          }
          return { ...l, exams: list };
        });

    let updatedGlobalExams: CourseExam[];
    if (isEditing && editingExamTarget) {
      const idxInGlobal = globalExamsRef.current.findIndex((item, idx) =>
        editingExamTarget.examId ? item.id === editingExamTarget.examId : idx === editingExamTarget.examIndex
      );
      if (idxInGlobal !== -1) {
        updatedGlobalExams = globalExamsRef.current.map((item, idx) =>
          idx === idxInGlobal ? savedExam : item
        );
      } else {
        updatedGlobalExams = [...globalExamsRef.current.filter((item) => item.id !== savedExam.id), savedExam];
      }
    } else {
      updatedGlobalExams = [...globalExamsRef.current.filter((item) => item.id !== savedExam.id), savedExam];
    }

    saveExamToStore(savedExam, course.id);
    commitLessons(updated, updatedGlobalExams);

    setAddingExamLessonId(null);
    setEditingExamTarget(null);
    setExamTitle('');
    setManualQuestions([]);
    setExamFormError('');
  };

  // Delete Exam from lesson or course-level exams (and detach any matching video quiz reference)
  const handleDeleteExam = (lessonId: string, examId: string, examIdx?: number) => {
    if (examId) {
      deleteExamFromStore(examId, course.id, { skipCourseSave: true }).catch(() => {});
    }
    if (
      editingExamTarget?.lessonId === lessonId &&
      (examId ? editingExamTarget.examId === examId : editingExamTarget.examIndex === examIdx)
    ) {
      setEditingExamTarget(null);
      setExamTitle('');
      setManualQuestions([]);
    }
    if (lessonId === '__course__') {
      const nextGlobalExams = globalExamsRef.current
        .filter((exam, idx) => (examId ? exam.id !== examId : idx !== examIdx))
        .map((exam, idx) => ({ ...exam, order: idx + 1 }));
      commitLessons(lessons, nextGlobalExams);
      return;
    }
    const updated = lessons.map((l) => {
      if (l.id === lessonId) {
        return {
          ...l,
          exams: (l.exams || [])
            .filter((e, idx) => (examId ? e.id !== examId : idx !== examIdx))
            .map((e, idx) => ({ ...e, order: idx + 1 })),
          videos: (l.videos || []).map((v) =>
            examId && (v.quiz?.id === examId || v.quizId === examId)
              ? { ...v, quiz: undefined, quizId: undefined }
              : v
          ),
        };
      }
      return l;
    });
    const nextGlobalExams = examId
      ? globalExamsRef.current.filter((exam) => exam.id !== examId)
      : globalExamsRef.current;
    commitLessons(updated, nextGlobalExams);
  };

  return (
    <div
      className={
        standalonePage
          ? 'min-h-screen w-full bg-slate-50 dark:bg-slate-950 flex flex-col animate-fadeIn'
          : 'fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 overflow-y-auto animate-fadeIn'
      }
      dir="rtl"
    >
      <div className="min-h-screen w-full flex flex-col">
        {/* Full Page Top Header */}
        <div className={`${standalonePage ? '' : 'sticky top-0 z-30 '}p-4 sm:px-8 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 shadow-xs shrink-0`}>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#E31B23] text-white flex items-center justify-center font-black shadow-md shadow-[#E31B23]/20">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-tight">
                  إدارة دروس ومحتوى الكورس المتكامل
                </h2>
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  فيديوهات + PDF + امتحانات
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                كورس: <b>{course.title}</b> • المادة: {course.subject} • المشرف: {course.instructor}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSafeClose}
            className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm"
          >
            <X className="w-4 h-4" />
            <span>العودة للوحة الكورسات والتحكم</span>
          </button>
        </div>

        {/* Full Page Body */}
        <div className="max-w-7xl w-full mx-auto p-4 sm:p-8 space-y-6 flex-1 text-xs">
          {courseSaveError && (
            <div className="p-3.5 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/20 text-[#B5121B] dark:text-[#FFFFFF] font-bold flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#E31B23] shrink-0" />
                <span>{courseSaveError}</span>
              </div>
              <button
                type="button"
                onClick={() => setCourseSaveError(null)}
                className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#B5121B] dark:text-[#FFFFFF] text-[11px] font-black cursor-pointer shrink-0"
              >
                إغلاق
              </button>
            </div>
          )}

          {/* Top Bar: Add Lesson Trigger & Stats */}
          <div className="bg-[#E31B23]/10 border border-[#E31B23]/20 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-black text-[#151515] text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#E31B23]" />
                <span>إجمالي دروس الكورس: {lessons.length} درس</span>
              </div>
              <p className="text-[11px] text-[#E31B23]">
                يمكنك إضافة عدد لا نهائي من الفيديوهات، ملفات الـ PDF، والامتحانات داخل كل درس
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsAddingLesson(true)}
              className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-all shadow-md shadow-[#E31B23]/20 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة درس جديد ➕</span>
            </button>
          </div>

          {/* Add Lesson Form Inline */}
          {isAddingLesson && (
            <form
              onSubmit={handleCreateLesson}
              className="p-5 rounded-2xl bg-white border-2 border-[#E31B23]/35 shadow-lg space-y-3 animate-fadeIn"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-black text-slate-900">إضافة درس جديد للكورس:</span>
                <button
                  type="button"
                  onClick={() => setIsAddingLesson(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">عنوان الدرس *</label>
                <input
                  type="text"
                  required
                  placeholder="اكتب عنوان الدرس..."
                  value={newLessonTitle}
                  onChange={(e) => setNewLessonTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#E31B23]/20 focus:border-[#E31B23]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">وصف أو أهداف الدرس (اختياري)</label>
                <textarea
                  rows={2}
                  placeholder="نبذة عن محاور الشرح والمسائل المتناولة في هذا الدرس..."
                  value={newLessonDesc}
                  onChange={(e) => setNewLessonDesc(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#E31B23]/20 focus:border-[#E31B23]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsAddingLesson(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black shadow-xs cursor-pointer"
                >
                  حفظ وإضافة الدرس ✅
                </button>
              </div>
            </form>
          )}

          {/* Lessons List Accordion */}
          {lessons.length === 0 ? (
            <div className="text-center py-12 px-4 rounded-3xl border-2 border-dashed border-slate-200 bg-slate-50/50 space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center mx-auto text-xl font-black">
                📚
              </div>
              <h4 className="text-sm font-black text-slate-800">لا توجد دروس مضافة في هذا الكورس حتى الآن</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                ابدأ بإضافة أول درس الآن، ثم أضف بداخله الفيديوهات وملفات الـ PDF والامتحانات.
              </p>
              <button
                type="button"
                onClick={() => setIsAddingLesson(true)}
                className="px-5 py-2.5 rounded-xl bg-[#E31B23] text-white font-black hover:bg-[#B5121B] transition-all shadow-sm cursor-pointer"
              >
                إضافة أول درس الآن
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {lessons.map((lesson, index) => {
                const isExpanded = expandedLessonId === lesson.id;
                const totalVideos = lesson.videos?.length || 0;
                const totalPdfs = lesson.pdfs?.length || 0;
                const totalExams = lesson.exams?.length || 0;

                return (
                  <div
                    key={lesson.id}
                    className="border border-slate-200 rounded-2xl bg-white overflow-hidden shadow-xs transition-all hover:border-slate-300"
                  >
                    {/* Lesson Accordion Header */}
                    <div className="p-3.5 sm:p-4 bg-slate-50/90 border-b border-slate-200/80 space-y-3">
                      {/* Top Line: Number + Title (or edit form) + Action Buttons */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start sm:items-center gap-2.5 flex-1 min-w-0">
                          <span className="w-8 h-8 rounded-xl bg-[#E31B23] text-white font-black text-xs flex items-center justify-center shrink-0 shadow-sm mt-0.5 sm:mt-0">
                            {index + 1}
                          </span>

                          {editingLessonId === lesson.id ? (
                            <div className="flex flex-col gap-2 flex-1 max-w-xl">
                              <input
                                type="text"
                                value={editLessonTitle ?? ''}
                                onChange={(e) => setEditLessonTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveLessonTitle(lesson.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingLessonId(null);
                                  }
                                }}
                                placeholder="عنوان الدرس..."
                                className="px-3 py-2 rounded-xl border-2 border-[#E31B23]/40 text-xs font-bold text-slate-900 w-full bg-white shadow-xs focus:outline-none focus:border-[#E31B23]"
                              />
                              <input
                                type="text"
                                value={editLessonDesc ?? ''}
                                onChange={(e) => setEditLessonDesc(e.target.value)}
                                placeholder="وصف الدرس (اختياري)..."
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] text-slate-700 w-full bg-white"
                              />
                              <div className="flex items-center gap-2 flex-wrap pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleSaveLessonTitle(lesson.id)}
                                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs cursor-pointer shadow-xs flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>حفظ التعديل</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLessonId(null)}
                                  className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLesson(lesson.id, lesson.title)}
                                  className="px-3 py-1.5 rounded-lg bg-red-100 hover:bg-red-200 text-red-700 border border-red-300 font-black text-xs cursor-pointer flex items-center gap-1 mr-auto"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>حذف هذا الدرس</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="min-w-0 flex-1">
                              <h3 className="font-black text-slate-900 text-sm sm:text-base leading-snug break-words">
                                {lesson.title}
                              </h3>
                              {lesson.description && (
                                <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">{lesson.description}</p>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Lesson Main Actions (تعديل + حذف) */}
                        {editingLessonId !== lesson.id && (
                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLessonId(lesson.id);
                                setEditLessonTitle(lesson.title || '');
                                setEditLessonDesc(lesson.description || '');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-black flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                              title="تعديل عنوان ووصف الدرس"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>تعديل</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteLesson(lesson.id, lesson.title)}
                              className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-black flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                              title="حذف الدرس كاملاً"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Bottom Line: Badges + Expand Toggle Button */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 text-[#E31B23] font-bold text-[11px] flex items-center gap-1 border border-[#E31B23]/20">
                            <Video className="w-3.5 h-3.5 text-[#E31B23]" />
                            <span>{totalVideos} فيديوهات</span>
                          </span>

                          <span className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 text-[#E31B23] font-bold text-[11px] flex items-center gap-1 border border-[#E31B23]/20">
                            <FileText className="w-3.5 h-3.5 text-[#E31B23]" />
                            <span>{totalPdfs} مذكرات PDF</span>
                          </span>

                          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-[11px] flex items-center gap-1 border border-emerald-200">
                            <HelpCircle className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{totalExams} امتحانات</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedLessonId(isExpanded ? null : lesson.id)}
                          className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors shrink-0"
                        >
                          <span>{isExpanded ? 'إغلاق محتوى الدرس' : 'عرض محتوى الدرس والفيديوهات'}</span>
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* Lesson Contents Expanded Body */}
                    {isExpanded && (
                      <div className="p-4 sm:p-6 space-y-6 border-t border-slate-100 bg-white animate-fadeIn">
                        {/* 1. Videos Section */}
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="font-black text-slate-800 text-xs flex items-center gap-1.5">
                              <Video className="w-4 h-4 text-[#E31B23]" />
                              <span>فيديوهات الشرح بالدرس ({totalVideos})</span>
                            </h4>

                            <button
                              type="button"
                              onClick={() =>
                                setAddingVideoLessonId(addingVideoLessonId === lesson.id ? null : lesson.id)
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-bold text-[11px] flex items-center gap-1 border border-[#E31B23]/20 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة فيديو 🎥</span>
                            </button>
                          </div>

                          {/* Add Video Form */}
                          {addingVideoLessonId === lesson.id && (
                            <form
                              onSubmit={(e) => handleAddVideo(lesson.id, e)}
                              className="p-4 rounded-xl bg-[#E31B23]/10 border border-[#E31B23]/20 space-y-4 animate-fadeIn"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#E31B23]/60">
                                <span className="font-black text-[#151515] block text-xs">
                                  🎥 إضافة فيديو جديد للدرس:
                                </span>
                              </div>

                              {/* Title is common */}
                              <div className="space-y-1">
                                <label className="font-bold text-slate-700 block text-xs">عنوان الفيديو *</label>
                                <input
                                  type="text"
                                  required
                                  placeholder="مثال: الجزء الأول - شرح القوانين بالتفصيل"
                                  value={videoTitle}
                                  onChange={(e) => setVideoTitle(e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 bg-white"
                                />
                              </div>

                              {/* 3-Mode Selector: Mux Recorded | Agora Live | Protected External Link */}
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVideoSourceMode('mux');
                                    setVcdnUploadError(null);
                                  }}
                                  className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                                    videoSourceMode === 'mux'
                                      ? 'bg-[#E31B23] text-white border-[#E31B23] shadow-sm'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  <CloudUpload className="w-4 h-4" />
                                  <span>رفع مسجل على سيرفر الفيديو</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVideoSourceMode('agora');
                                    setVcdnUploadError(null);
                                    if (!agoraChannelInput) {
                                      setAgoraChannelInput(`live_${course.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}_${Date.now().toString(36)}`);
                                    }
                                  }}
                                  className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                                    videoSourceMode === 'agora'
                                      ? 'bg-[#E31B23] text-white border-[#E31B23] shadow-sm'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  <Radio className="w-4 h-4" />
                                  <span>بث مباشر</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVideoSourceMode('url');
                                    setVcdnUploadError(null);
                                  }}
                                  className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                                    videoSourceMode === 'url'
                                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  <LinkIcon className="w-4 h-4" />
                                  <span>رابط خارجي محمي</span>
                                </button>
                              </div>

                              {videoSourceMode === 'mux' && (
                                <div className="space-y-3 p-3.5 bg-white/95 rounded-xl border border-slate-200 animate-fadeIn">
                                  <div className="flex items-center gap-2 text-xs font-black text-[#151515]">
                                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                    <span>رفع الحصص المسجلة على سيرفر الفيديو (تعمل بحماية وتبديل تلقائي بين الحسابين)</span>
                                  </div>
                                  <input
                                    ref={ghHlsFileInputRef}
                                    type="file"
                                    accept="video/*,.mp4,.mkv,.mov,.webm"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) handleUploadToGitHubHls(f);
                                      e.currentTarget.value = '';
                                    }}
                                  />
                                  <button
                                    type="button"
                                    disabled={isUploadingGhHls}
                                    onClick={() => ghHlsFileInputRef.current?.click()}
                                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#E31B23] to-[#151515] hover:from-[#B5121B] hover:to-[#27272A] disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-all"
                                  >
                                    <CloudUpload className="w-4 h-4" />
                                    <span>{isUploadingGhHls ? 'جاري رفع الفيديو إلى سيرفر الفيديو...' : '📤 اختر ملف الفيديو من الجهاز للرفع على سيرفر الفيديو'}</span>
                                  </button>
                                  {ghHlsProgress && (
                                    <div className="p-3 rounded-xl bg-[#F3F4F6]/70 border border-[#E4E4E7] space-y-1.5">
                                      <div className="flex items-center justify-between gap-2 text-[11px] font-black text-[#151515]">
                                        <span>{ghHlsProgress.statusText}</span>
                                        <div className="flex items-center gap-2 shrink-0">
                                          <span>{ghHlsProgress.percentage}%</span>
                                          <button
                                            type="button"
                                            onClick={handleCancelMuxUpload}
                                            className="px-2 py-0.5 rounded bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#E31B23] text-[10px] font-black cursor-pointer"
                                          >
                                            إلغاء الرفع ✕
                                          </button>
                                        </div>
                                      </div>
                                      <div className="w-full h-2.5 rounded-full bg-[#F3F4F6] overflow-hidden">
                                        <div className="h-full bg-[#151515] transition-all duration-300" style={{ width: `${ghHlsProgress.percentage}%` }} />
                                      </div>
                                    </div>
                                  )}
                                  {ghHlsError && <div className="p-2.5 rounded-lg bg-[#E31B23]/10 border border-[#E31B23]/20 text-[#E31B23] text-[11px] font-bold">⚠️ {ghHlsError}</div>}
                                  {ghHlsSuccessMsg && <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950 text-[11px] font-black">{ghHlsSuccessMsg}</div>}
                                  {videoUrl && videoUrl.includes('stream.mux.com') && !isUploadingGhHls && (
                                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950 text-[11px] font-bold">
                                      تم رفع الفيديو إلى سيرفر الفيديو بنجاح. راجع العنوان ثم اضغط حفظ لإضافته إلى الدرس.
                                    </div>
                                  )}
                                </div>
                              )}

                              {videoSourceMode === 'agora' && (
                                <div className="space-y-3 p-3.5 bg-white/95 rounded-xl border border-[#E31B23]/20 animate-fadeIn">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 text-xs font-black text-[#B5121B] dark:text-[#FFFFFF]">
                                      <Radio className="w-4 h-4 text-[#E31B23] animate-pulse" />
                                      <span>إنشاء غرفة بث مباشر تفاعلي عبر البث المباشر داخل مشغل المنصة الموحد</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setAgoraChannelInput(`live_${course.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}_${Date.now().toString(36)}`)}
                                      className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] text-[11px] font-black border border-[#E31B23]/20 cursor-pointer"
                                    >
                                      توليد اسم قناة جديد
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1">
                                      <label className="font-bold text-slate-700 block text-[11px] flex items-center gap-1">
                                        <Calendar className="w-3.5 h-3.5 text-[#E31B23]" />
                                        <span>تاريخ وموعد عرض البث المباشر للطلاب</span>
                                      </label>
                                      <input
                                        type="datetime-local"
                                        dir="ltr"
                                        value={agoraScheduledAt}
                                        onChange={(e) => setAgoraScheduledAt(e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-[#E31B23]/20 text-xs font-bold text-slate-900 bg-[#E31B23]/10"
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <label className="font-bold text-slate-700 block text-[11px]">معرف قناة البث</label>
                                      <input
                                        type="text"
                                        dir="ltr"
                                        value={agoraChannelInput}
                                        onChange={(e) => setAgoraChannelInput(e.target.value)}
                                        placeholder="live_chemistry_lesson_1"
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 bg-slate-50"
                                      />
                                    </div>
                                  </div>
                                  <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={agoraIsLiveNow}
                                      onChange={(e) => setAgoraIsLiveNow(e.target.checked)}
                                      className="rounded border-slate-300 text-[#E31B23] focus:ring-[#E31B23]"
                                    />
                                    <span>بدء البث مباشر الآن فوراً (اتركه غير محدد ليظهر الموعد للطلاب قبل البث)</span>
                                  </label>
                                </div>
                              )}

                              {videoSourceMode === 'url' && (
                                <div className="space-y-2.5 p-3.5 bg-white/95 rounded-xl border border-slate-200 animate-fadeIn">
                                  <div className="flex items-center gap-2 text-xs font-black text-slate-900">
                                    <Globe className="w-4 h-4 text-[#E31B23]" />
                                    <span>تشغيل جميع الروابط الخارجية (YouTube, Google Drive, OneDrive, Streamtape, Pixeldrain, AVCaption, HLS/MP4) داخل المشغل الموحد</span>
                                  </div>
                                  <input
                                    type="url"
                                    dir="ltr"
                                    value={videoUrl}
                                    onChange={(e) => setVideoUrl(e.target.value)}
                                    placeholder="https://www.youtube.com/watch?v=... أو رابط Drive / OneDrive / Streamtape / HLS (.m3u8)"
                                    className="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 bg-slate-50"
                                  />
                                  <p className="text-[11px] text-slate-500">
                                    يتم إخفاء الرابط الأصلي عن الطالب وتطبيق العلامة المائية وصلاحيات الحماية تلقائياً داخل مشغل المنصة.
                                  </p>
                                </div>
                              )}

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block text-xs">مدة الفيديو (مثال: 45 دقيقة)</label>
                                  <input
                                    type="text"
                                    placeholder="45 دقيقة"
                                    value={videoDuration}
                                    onChange={(e) => setVideoDuration(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block text-xs">ملاحظات / وصف الفيديو (اختياري)</label>
                                  <input
                                    type="text"
                                    placeholder="يغطي النقاط 1 إلى 5 ومسائل المستويات العليا"
                                    value={videoDesc}
                                    onChange={(e) => setVideoDesc(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                  />
                                </div>
                              </div>

                              {/* Dedicated Manual Video Quiz Options */}
                              <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-3">
                                <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-amber-950">
                                  <input
                                    type="checkbox"
                                    checked={attachQuizToVideo}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setAttachQuizToVideo(checked);
                                      if (checked && videoQuizQuestions.length === 0) {
                                        setVideoQuizQuestions([createManualQuestion('mcq')]);
                                      }
                                    }}
                                    className="w-4 h-4 rounded text-[#E31B23] focus:ring-[#E31B23]"
                                  />
                                  <span>إضافة كويز يدوي لهذا الفيديو (تقوم بكتابة الأسئلة بنفسك) 📝</span>
                                </label>

                                {attachQuizToVideo && (
                                  <div className="space-y-3 pt-1">
                                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-slate-600">
                                      <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-700">نسبة النجاح المطلوبة بالكويز:</span>
                                        <input
                                          type="number"
                                          min={10}
                                          max={100}
                                          value={videoQuizPassingPercentage}
                                          onChange={(e) => setVideoQuizPassingPercentage(Number(e.target.value))}
                                          className="w-20 px-2.5 py-1 rounded-lg border border-amber-300 text-xs text-center font-black bg-white"
                                        />
                                        <span>%</span>
                                      </div>

                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setVideoQuizQuestions((prev) => [...prev, createManualQuestion('mcq')])}
                                          className="px-2.5 py-1 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-[11px] cursor-pointer"
                                        >
                                          + إضافة سؤال اختياري
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setVideoQuizQuestions((prev) => [...prev, createManualQuestion('essay')])}
                                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-black text-[11px] cursor-pointer"
                                        >
                                          + إضافة سؤال مقالي
                                        </button>
                                      </div>
                                    </div>

                                    {/* Manual Questions Builder for Video Quiz */}
                                    <div className="space-y-3">
                                      {videoQuizQuestions.map((q, qIdx) => (
                                        <div key={q.id} className="p-3.5 rounded-xl bg-white border border-amber-200 space-y-3 shadow-2xs">
                                          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                            <span className="font-black text-xs text-slate-800">
                                              السؤال {qIdx + 1} ({q.type === 'mcq' ? 'اختيار من متعدد' : 'مقالي'})
                                            </span>
                                            <div className="flex items-center gap-2">
                                              <label className="text-[10px] font-bold text-slate-600 flex items-center gap-1">
                                                <span>الدرجة:</span>
                                                <input
                                                  type="number"
                                                  min={1}
                                                  value={q.marks || 5}
                                                  onChange={(e) =>
                                                    setVideoQuizQuestions((prev) =>
                                                      prev.map((item, i) =>
                                                        i === qIdx ? { ...item, marks: Math.max(1, Number(e.target.value) || 5) } : item
                                                      )
                                                    )
                                                  }
                                                  className="w-14 px-1.5 py-0.5 rounded border border-slate-200 text-center font-bold"
                                                />
                                              </label>
                                              <button
                                                type="button"
                                                onClick={() => setVideoQuizQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                                                className="text-[10px] font-bold text-[#E31B23] hover:underline cursor-pointer"
                                              >
                                                حذف السؤال ✕
                                              </button>
                                            </div>
                                          </div>

                                          {/* Question Text + Question Image Upload */}
                                          <div className="space-y-2">
                                            <div className="flex flex-col sm:flex-row gap-2">
                                              <textarea
                                                value={q.questionText ?? ''}
                                                onChange={(e) =>
                                                  setVideoQuizQuestions((prev) =>
                                                    prev.map((item, i) => (i === qIdx ? { ...item, questionText: e.target.value } : item))
                                                  )
                                                }
                                                rows={2}
                                                placeholder="اكتب نص السؤال هنا (أو ارفع صورة للسؤال بالزر المجاور)..."
                                                className="flex-1 rounded-lg border border-slate-200 p-2 text-xs text-slate-900"
                                              />
                                              <label className="px-3 py-2 rounded-lg border-2 border-dashed border-[#E31B23]/35 bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-black text-[11px] cursor-pointer flex items-center justify-center gap-1.5 shrink-0 transition-all">
                                                <Upload className="w-3.5 h-3.5" />
                                                <span>{q.questionImage ? 'تغيير صورة السؤال 🖼️' : 'إضافة صورة للسؤال 🖼️'}</span>
                                                <input
                                                  type="file"
                                                  accept="image/*"
                                                  className="hidden"
                                                  onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                      readImage(file, (imgVal) => {
                                                        setVideoQuizQuestions((prev) =>
                                                          prev.map((item, i) => (i === qIdx ? { ...item, questionImage: imgVal } : item))
                                                        );
                                                      });
                                                    }
                                                  }}
                                                />
                                              </label>
                                            </div>

                                            {q.questionImage && (
                                              <div className="relative rounded-xl border border-[#E31B23]/20 bg-slate-50 p-2 flex items-center justify-between gap-2">
                                                <img
                                                  src={q.questionImage}
                                                  alt="صورة السؤال"
                                                  className="max-h-36 rounded-lg object-contain mx-auto"
                                                />
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setVideoQuizQuestions((prev) =>
                                                      prev.map((item, i) => (i === qIdx ? { ...item, questionImage: '' } : item))
                                                    )
                                                  }
                                                  className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#E31B23] text-[10px] font-black shrink-0 cursor-pointer"
                                                >
                                                  حذف صورة السؤال ✕
                                                </button>
                                              </div>
                                            )}
                                          </div>

                                          {/* MCQ Options with Image Upload for Each Answer Option */}
                                          {q.type === 'mcq' && (
                                            <div className="space-y-1.5">
                                              <span className="text-[11px] font-bold text-slate-600 block">
                                                خيارات الإجابة (حدد الإجابة الصحيحة، ويمكنك كتابة نص أو إرفاق صورة لكل إجابة):
                                              </span>
                                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                {(q.options || ['', '', '', '']).map((opt, optIdx) => {
                                                  const optImg = q.optionImages?.[optIdx];
                                                  return (
                                                    <div
                                                      key={optIdx}
                                                      className={`rounded-xl border p-2 space-y-2 transition-all ${
                                                        q.correctOptionIndex === optIdx
                                                          ? 'border-emerald-400 bg-emerald-50/40'
                                                          : 'border-slate-200 bg-slate-50'
                                                      }`}
                                                    >
                                                      <div className="flex items-center gap-1.5">
                                                        <input
                                                          type="radio"
                                                          name={`vid-quiz-correct-${q.id}`}
                                                          checked={q.correctOptionIndex === optIdx}
                                                          onChange={() =>
                                                            setVideoQuizQuestions((prev) =>
                                                              prev.map((item, i) =>
                                                                i === qIdx ? { ...item, correctOptionIndex: optIdx } : item
                                                              )
                                                            )
                                                          }
                                                          className="cursor-pointer"
                                                        />
                                                        <input
                                                          type="text"
                                                          value={opt ?? ''}
                                                          onChange={(e) =>
                                                            setVideoQuizQuestions((prev) =>
                                                              prev.map((item, i) =>
                                                                i === qIdx
                                                                  ? {
                                                                      ...item,
                                                                      options: (item.options || ['', '', '', '']).map((o, oi) =>
                                                                        oi === optIdx ? e.target.value : o
                                                                      ),
                                                                    }
                                                                  : item
                                                              )
                                                            )
                                                          }
                                                          placeholder={`الخيار ${optIdx + 1} ${
                                                            q.correctOptionIndex === optIdx ? '(الإجابة الصحيحة ✓)' : ''
                                                          }`}
                                                          className="min-w-0 flex-1 text-xs outline-none bg-transparent text-slate-900 font-bold"
                                                        />
                                                        <label className="px-2 py-1 rounded-lg bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#151515] dark:text-[#FFFFFF] text-[10px] font-black cursor-pointer shrink-0 flex items-center gap-1 transition-all">
                                                          <Upload className="w-3 h-3" />
                                                          <span>{optImg ? 'تغيير الصورة 🖼️' : '+ صورة للإجابة 🖼️'}</span>
                                                          <input
                                                            type="file"
                                                            accept="image/*"
                                                            className="hidden"
                                                            onChange={(e) => {
                                                              const file = e.target.files?.[0];
                                                              if (file) {
                                                                readImage(file, (imgVal) => {
                                                                  setVideoQuizQuestions((prev) =>
                                                                    prev.map((item, i) => {
                                                                      if (i !== qIdx) return item;
                                                                      const nextOptionImages = [
                                                                        ...(item.optionImages || ['', '', '', '']),
                                                                      ];
                                                                      nextOptionImages[optIdx] = imgVal;
                                                                      return { ...item, optionImages: nextOptionImages };
                                                                    })
                                                                  );
                                                                });
                                                              }
                                                            }}
                                                          />
                                                        </label>
                                                      </div>

                                                      {optImg && (
                                                        <div className="flex items-center justify-between gap-2 bg-white p-1.5 rounded-lg border border-slate-200">
                                                          <img
                                                            src={optImg}
                                                            alt={`صورة الخيار ${optIdx + 1}`}
                                                            className="max-h-20 rounded object-contain"
                                                          />
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              setVideoQuizQuestions((prev) =>
                                                                prev.map((item, i) => {
                                                                  if (i !== qIdx) return item;
                                                                  const nextOptionImages = [
                                                                    ...(item.optionImages || ['', '', '', '']),
                                                                  ];
                                                                  nextOptionImages[optIdx] = '';
                                                                  return { ...item, optionImages: nextOptionImages };
                                                                })
                                                              )
                                                            }
                                                            className="px-2 py-0.5 rounded bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] text-[10px] font-bold cursor-pointer"
                                                          >
                                                            حذف الصورة ✕
                                                          </button>
                                                        </div>
                                                      )}
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            </div>
                                          )}

                                          {/* Model Answer Text + Model Answer Image */}
                                          <div className="space-y-2 pt-1">
                                            <div className="flex flex-col sm:flex-row gap-2">
                                              <input
                                                type="text"
                                                value={q.modelAnswer || ''}
                                                onChange={(e) =>
                                                  setVideoQuizQuestions((prev) =>
                                                    prev.map((item, i) => (i === qIdx ? { ...item, modelAnswer: e.target.value } : item))
                                                  )
                                                }
                                                placeholder="الإجابة النموذجية أو التفسير (اختياري)..."
                                                className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 bg-slate-50"
                                              />
                                              <label className="px-2.5 py-1.5 rounded-lg border border-dashed border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-black cursor-pointer flex items-center justify-center gap-1 shrink-0">
                                                <Upload className="w-3 h-3" />
                                                <span>{q.modelAnswerImage ? 'تغيير صورة الحل 🖼️' : '+ صورة للحل النموذجي 🖼️'}</span>
                                                <input
                                                  type="file"
                                                  accept="image/*"
                                                  className="hidden"
                                                  onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                      readImage(file, (imgVal) => {
                                                        setVideoQuizQuestions((prev) =>
                                                          prev.map((item, i) =>
                                                            i === qIdx ? { ...item, modelAnswerImage: imgVal } : item
                                                          )
                                                        );
                                                      });
                                                    }
                                                  }}
                                                />
                                              </label>
                                            </div>

                                            {q.modelAnswerImage && (
                                              <div className="flex items-center justify-between gap-2 bg-emerald-50/50 p-1.5 rounded-lg border border-emerald-200">
                                                <img
                                                  src={q.modelAnswerImage}
                                                  alt="صورة الحل النموذجي"
                                                  className="max-h-24 rounded object-contain"
                                                />
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setVideoQuizQuestions((prev) =>
                                                      prev.map((item, i) =>
                                                        i === qIdx ? { ...item, modelAnswerImage: '' } : item
                                                      )
                                                    )
                                                  }
                                                  className="px-2 py-0.5 rounded bg-[#E31B23]/10 text-[#E31B23] text-[10px] font-bold cursor-pointer"
                                                >
                                                  حذف صورة الحل ✕
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingVideoLessonId(null);
                                    if (isUploadingVcdn) handleCancelVcdnUpload();
                                    if (isUploadingGhHls) handleCancelMuxUpload();
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="submit"
                                  className="px-4 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs cursor-pointer shadow-xs"
                                >
                                  حفظ الفيديو ✅
                                </button>
                              </div>
                            </form>
                          )}

                          {/* Video items list */}
                          {lesson.videos && lesson.videos.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {lesson.videos.map((vid, vidIdx) => {
                                const safeVidUrl =
                                  typeof vid.url === 'string'
                                    ? vid.url
                                    : String((vid.url as any)?.url || '');
                                const isVidVcdn = vid.sourceType === 'vcdn' || safeVidUrl.startsWith('vcdn:') || Boolean(vid.vcdnVideoId);
                                return (
                                  <div
                                    key={vid.id}
                                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 space-y-2.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0 flex-1">
                                        <div className="w-8 h-8 rounded-lg bg-[#E31B23] text-white flex items-center justify-center shrink-0 font-black text-xs">
                                          {vidIdx + 1}
                                        </div>
                                        <div className="min-w-0">
                                          <div className="font-bold text-slate-900 text-xs truncate flex items-center gap-1.5 flex-wrap">
                                            <span>{vid.title}</span>
                                            {(vid.sourceType === 'agora' || safeVidUrl.startsWith('agora://')) && (
                                              <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/20 shrink-0">
                                                🔴 بث مباشر
                                              </span>
                                            )}
                                            {(vid.sourceType === 'mux' || safeVidUrl.includes('stream.mux.com')) && (
                                              <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-[#E31B23]/10 text-[#151515] dark:text-[#FFFFFF] border border-[#E31B23]/20 shrink-0">
                                                🎬 الفيديو مسجل
                                              </span>
                                            )}
                                            {isVidVcdn && (
                                              <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/20 shrink-0">
                                                ☁️ VCDN HLS
                                              </span>
                                            )}
                                            {(vid.sourceType === 'avcaption' || safeVidUrl.includes('avcaption')) && (
                                              <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-[#F3F4F6] text-[#151515] border border-[#E4E4E7] shrink-0">
                                                🔒 AVCaption
                                              </span>
                                            )}
                                            {(vid.sourceType === 'streamtape' || /streamtape|strtape|strcloud|stape/i.test(safeVidUrl)) && (
                                              <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                                                🛡️ مشغل المنصة (Streamtape محمي)
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5 flex-wrap">
                                            <Clock className="w-3 h-3 text-slate-400" />
                                            <span>{vid.duration || '30 دقيقة'}</span>
                                            {isVidVcdn && (
                                              <span className="flex items-center gap-1">
                                                <span className={`font-bold ${vid.vcdnStatus === 'ready' ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                  • {vid.vcdnStatus === 'ready' ? 'جاهز للبث ✅' : 'قيد المعالجة ⏳'}
                                                </span>
                                                {vid.vcdnStatus !== 'ready' && (
                                                  <button
                                                    type="button"
                                                    onClick={async () => {
                                                      try {
                                                        const headers = await getClientAuthHeaders();
                                                        await fetch(`/api/vcdn/videos/${encodeURIComponent(vid.vcdnVideoId || vid.id)}/mark-ready`, { method: 'POST', headers });
                                                      } catch {}
                                                      const updated = lessons.map((l) => ({
                                                        ...l,
                                                        videos: (l.videos || []).map((v) => (v.id === vid.id ? { ...v, vcdnStatus: 'ready' as const } : v)),
                                                      }));
                                                      commitLessons(updated);
                                                    }}
                                                    className="px-1.5 py-0.2 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[9px] font-black border border-emerald-300 transition-all cursor-pointer shadow-2xs"
                                                    title="تأكيد جاهزية الفيديو للبث فوراً"
                                                  >
                                                    تأكيد الجاهزية ⚡
                                                  </button>
                                                )}
                                              </span>
                                            )}
                                            {(vid.sourceType === 'agora' || safeVidUrl.startsWith('agora://')) && vid.liveScheduledAt && (
                                              <span className="font-bold text-[#E31B23] flex items-center gap-1">
                                                <span>• 📅 موعد البث:</span>
                                                <span>
                                                  {new Date(vid.liveScheduledAt).toLocaleString('ar-EG', {
                                                    weekday: 'short',
                                                    month: 'short',
                                                    day: 'numeric',
                                                    hour: '2-digit',
                                                    minute: '2-digit',
                                                  })}
                                                </span>
                                              </span>
                                            )}
                                            {vid.description && <span className="truncate">• {vid.description}</span>}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => setPreviewingVideo(previewingVideo?.id === vid.id ? null : vid)}
                                          className={`px-2.5 py-1 rounded-lg font-black text-[10px] flex items-center gap-1 transition-all cursor-pointer shadow-2xs ${
                                            previewingVideo?.id === vid.id
                                              ? 'bg-[#E31B23] text-white'
                                              : 'bg-[#E31B23] hover:bg-[#B5121B] text-white'
                                          }`}
                                          title="تشغيل ومعاينة الفيديو الآن داخل لوحة التحكم"
                                        >
                                          <Play className="w-3 h-3 fill-current" />
                                          <span>{previewingVideo?.id === vid.id ? 'إغلاق المعاينة ✕' : 'معاينة وتشغيل ▶️'}</span>
                                        </button>
                                        {!isVidVcdn && vid.sourceType !== 'agora' && vid.sourceType !== 'mux' && !safeVidUrl.startsWith('agora://') && (
                                          <a
                                            href={vid.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="p-1.5 text-slate-400 hover:text-[#B5121B]"
                                            title="فتح الرابط الأصلي"
                                          >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                          </a>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => handleStartEditVideo(lesson.id, vid, vidIdx)}
                                          className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-black flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                          title="تعديل بيانات الفيديو"
                                        >
                                          <Edit2 className="w-3 h-3" />
                                          <span>تعديل</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteVideo(lesson.id, vid.id || '', vidIdx)}
                                          className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[11px] font-black flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                          title="حذف الفيديو"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                          <span>حذف</span>
                                        </button>
                                      </div>
                                    </div>

                                    {/* Inline Edit Video Form */}
                                    {editingVideoTarget?.lessonId === lesson.id &&
                                      (vid.id
                                        ? editingVideoTarget.videoId === vid.id
                                        : editingVideoTarget.videoIndex === vidIdx) && (
                                        <form
                                          onSubmit={handleSaveEditVideo}
                                          className="p-3 rounded-xl bg-white border border-[#E31B23]/30 space-y-2.5 animate-fadeIn"
                                        >
                                          <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                                            <span className="font-black text-slate-900 text-[11px]">
                                              تعديل بيانات الفيديو
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingVideoTarget(null);
                                                setEditVideoError(null);
                                              }}
                                              className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                                            >
                                              ✕
                                            </button>
                                          </div>

                                          {editVideoError && (
                                            <p className="text-[11px] font-bold text-[#E31B23]">{editVideoError}</p>
                                          )}

                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            <input
                                              type="text"
                                              required
                                              value={editVideoTitle}
                                              onChange={(e) => setEditVideoTitle(e.target.value)}
                                              placeholder="عنوان الفيديو *"
                                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 bg-white"
                                            />
                                            <input
                                              type="text"
                                              value={editVideoDuration}
                                              onChange={(e) => setEditVideoDuration(e.target.value)}
                                              placeholder="المدة (مثال: 45 دقيقة)"
                                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                            />
                                          </div>

                                          <input
                                            type="text"
                                            value={editVideoDesc}
                                            onChange={(e) => setEditVideoDesc(e.target.value)}
                                            placeholder="وصف مختصر للفيديو (اختياري)"
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                          />

                                          <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                                            {(vid.sourceType === 'mux' || Boolean(vid.muxPlaybackId) || safeVidUrl.includes('stream.mux.com')) && (
                                              <button
                                                type="button"
                                                onClick={() => setEditVideoSourceMode('keep_mux')}
                                                className={`px-2 py-1 rounded-lg border cursor-pointer ${
                                                  editVideoSourceMode === 'keep_mux'
                                                    ? 'bg-[#151515] text-white border-[#151515]'
                                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                                }`}
                                              >
                                                إبقاء الفيديو المرفوع الحالي
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => setEditVideoSourceMode('url')}
                                              className={`px-2 py-1 rounded-lg border cursor-pointer ${
                                                editVideoSourceMode === 'url'
                                                  ? 'bg-[#E31B23] text-white border-[#E31B23]'
                                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                                              }`}
                                            >
                                              رابط فيديو
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditVideoSourceMode('agora')}
                                              className={`px-2 py-1 rounded-lg border cursor-pointer ${
                                                editVideoSourceMode === 'agora'
                                                  ? 'bg-[#E31B23] text-white border-[#E31B23]'
                                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                                              }`}
                                            >
                                              بث مباشر
                                            </button>
                                          </div>

                                          {editVideoSourceMode === 'url' && (
                                            <input
                                              type="text"
                                              dir="ltr"
                                              value={editVideoUrl}
                                              onChange={(e) => setEditVideoUrl(e.target.value)}
                                              placeholder="https://..."
                                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                                            />
                                          )}

                                          {editVideoSourceMode === 'agora' && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                              <input
                                                type="text"
                                                dir="ltr"
                                                value={editVideoAgoraChannel}
                                                onChange={(e) => setEditVideoAgoraChannel(e.target.value)}
                                                placeholder="اسم قناة البث"
                                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                                              />
                                              <input
                                                type="datetime-local"
                                                value={editVideoLiveScheduledAt}
                                                onChange={(e) => setEditVideoLiveScheduledAt(e.target.value)}
                                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                              />
                                              <label className="sm:col-span-2 flex items-center gap-2 text-[11px] font-bold text-slate-700 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={editVideoIsLive}
                                                  onChange={(e) => setEditVideoIsLive(e.target.checked)}
                                                />
                                                <span>البث شغال الآن (مباشر)</span>
                                              </label>
                                            </div>
                                          )}

                                          <div className="flex items-center justify-end gap-2 pt-1">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingVideoTarget(null);
                                                setEditVideoError(null);
                                              }}
                                              className="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                                            >
                                              إلغاء
                                            </button>
                                            <button
                                              type="submit"
                                              className="px-3.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer"
                                            >
                                              حفظ التعديل ✅
                                            </button>
                                          </div>
                                        </form>
                                      )}

                                    {/* Inline Video Player Preview inside Lesson Manager */}
                                    {previewingVideo?.id === vid.id && (
                                      <div className="pt-2 animate-fadeIn">
                                        <div className="rounded-xl overflow-hidden border-2 border-[#E31B23] bg-black shadow-lg">
                                          <Suspense fallback={<div className="aspect-video w-full flex items-center justify-center bg-slate-950 text-white text-xs font-bold">جاري تحميل المشغل...</div>}>
                                            <SecureVideoPlayer
                                              key={vid.id}
                                              video={{ ...vid, courseId: course.id }}
                                              currentUser={effectiveStaffUser}
                                            />
                                          </Suspense>
                                        </div>
                                      </div>
                                    )}

                                    {/* Attached Video Quiz Status & Manual Builder */}
                                    <div className="pt-2 border-t border-slate-200/60 space-y-2">
                                      <div className="flex items-center justify-between gap-2">
                                        {vid.quiz ? (
                                          <div className="flex items-center justify-between w-full text-[10px] bg-amber-100/70 border border-amber-200 text-amber-900 px-2 py-1 rounded-lg">
                                            <span className="font-bold flex items-center gap-1">
                                              <span>📝 كويز الفيديو ({vid.quiz.questions?.length || 0} أسئلة):</span>
                                              <span className="truncate max-w-[120px]">{vid.quiz.title}</span>
                                              <span>({vid.quiz.passingPercentage}%)</span>
                                            </span>
                                            <div className="flex items-center gap-2 shrink-0">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  if (editingQuizVideoId === vid.id) {
                                                    setEditingQuizVideoId(null);
                                                  } else {
                                                    setEditingQuizVideoId(vid.id);
                                                    setExistingVideoQuizQuestions(
                                                      vid.quiz?.questions?.length ? [...vid.quiz.questions] : [createManualQuestion('mcq')]
                                                    );
                                                    setExistingVideoQuizPassing(vid.quiz?.passingPercentage || 60);
                                                  }
                                                }}
                                                className="text-[#E31B23] hover:text-[#151515] font-black cursor-pointer"
                                              >
                                                {editingQuizVideoId === vid.id ? 'إغلاق ✕' : 'تعديل الأسئلة ✏️'}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleRemoveQuizFromVideo(lesson.id, vid.id)}
                                                className="text-[#E31B23] hover:text-[#B5121B] font-bold cursor-pointer"
                                                title="إلغاء كويز هذا الفيديو"
                                              >
                                                حذف ✕
                                              </button>
                                            </div>
                                          </div>
                                        ) : (
                                          <div className="flex items-center justify-between w-full text-[10px] text-slate-500">
                                            <span>بدون كويز (اختياري)</span>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (editingQuizVideoId === vid.id) {
                                                  setEditingQuizVideoId(null);
                                                } else {
                                                  setEditingQuizVideoId(vid.id);
                                                  setExistingVideoQuizQuestions([createManualQuestion('mcq')]);
                                                  setExistingVideoQuizPassing(60);
                                                }
                                              }}
                                              className="text-[#E31B23] hover:text-[#151515] font-bold flex items-center gap-1 cursor-pointer"
                                            >
                                              <span>{editingQuizVideoId === vid.id ? 'إلغاء ✕' : '➕ إنشاء كويز يدوي لهذا الفيديو'}</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>

                                      {/* Inline Manual Quiz Editor for Existing Video */}
                                      {editingQuizVideoId === vid.id && (
                                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 animate-fadeIn">
                                          <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-950">
                                              <span>نسبة النجاح:</span>
                                              <input
                                                type="number"
                                                min={10}
                                                max={100}
                                                value={existingVideoQuizPassing}
                                                onChange={(e) => setExistingVideoQuizPassing(Number(e.target.value))}
                                                className="w-16 px-2 py-0.5 rounded border border-amber-300 bg-white text-center font-black"
                                              />
                                              <span>%</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                              <button
                                                type="button"
                                                onClick={() => setExistingVideoQuizQuestions((prev) => [...prev, createManualQuestion('mcq')])}
                                                className="px-2 py-1 rounded bg-[#E31B23] text-white text-[10px] font-black cursor-pointer"
                                              >
                                                + سؤال اختياري
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setExistingVideoQuizQuestions((prev) => [...prev, createManualQuestion('essay')])}
                                                className="px-2 py-1 rounded bg-amber-600 text-white text-[10px] font-black cursor-pointer"
                                              >
                                                + سؤال مقالي
                                              </button>
                                            </div>
                                          </div>

                                          {existingVideoQuizQuestions.map((q, qIdx) => (
                                            <div key={q.id} className="p-3 rounded-xl bg-white border border-amber-200 space-y-2.5 shadow-2xs">
                                              <div className="flex items-center justify-between text-[11px] border-b border-slate-100 pb-1.5">
                                                <span className="font-black text-slate-800">
                                                  السؤال {qIdx + 1} ({q.type === 'mcq' ? 'اختياري' : 'مقالي'})
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() => setExistingVideoQuizQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                                                  className="text-[#E31B23] font-bold text-[10px] cursor-pointer"
                                                >
                                                  حذف السؤال ✕
                                                </button>
                                              </div>

                                              {/* Question Text + Question Image */}
                                              <div className="space-y-2">
                                                <div className="flex flex-col sm:flex-row gap-2">
                                                  <textarea
                                                    value={q.questionText ?? ''}
                                                    onChange={(e) =>
                                                      setExistingVideoQuizQuestions((prev) =>
                                                        prev.map((item, i) => (i === qIdx ? { ...item, questionText: e.target.value } : item))
                                                      )
                                                    }
                                                    rows={2}
                                                    placeholder="اكتب نص السؤال (أو ارفع صورة للسؤال)..."
                                                    className="flex-1 rounded-lg border border-slate-200 p-1.5 text-xs text-slate-900"
                                                  />
                                                  <label className="px-2.5 py-1.5 rounded-lg border border-dashed border-[#E31B23]/35 bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-black text-[10px] cursor-pointer flex items-center justify-center gap-1 shrink-0">
                                                    <Upload className="w-3 h-3" />
                                                    <span>{q.questionImage ? 'تغيير صورة السؤال 🖼️' : '+ صورة للسؤال 🖼️'}</span>
                                                    <input
                                                      type="file"
                                                      accept="image/*"
                                                      className="hidden"
                                                      onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        if (file) {
                                                          readImage(file, (imgVal) => {
                                                            setExistingVideoQuizQuestions((prev) =>
                                                              prev.map((item, i) => (i === qIdx ? { ...item, questionImage: imgVal } : item))
                                                            );
                                                          });
                                                        }
                                                      }}
                                                    />
                                                  </label>
                                                </div>

                                                {q.questionImage && (
                                                  <div className="flex items-center justify-between gap-2 bg-slate-50 p-1.5 rounded-lg border border-[#E31B23]/20">
                                                    <img
                                                      src={q.questionImage}
                                                      alt="صورة السؤال"
                                                      className="max-h-28 rounded object-contain"
                                                    />
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setExistingVideoQuizQuestions((prev) =>
                                                          prev.map((item, i) => (i === qIdx ? { ...item, questionImage: '' } : item))
                                                        )
                                                      }
                                                      className="px-2 py-0.5 rounded bg-[#E31B23]/10 text-[#E31B23] text-[10px] font-bold cursor-pointer"
                                                    >
                                                      حذف الصورة ✕
                                                    </button>
                                                  </div>
                                                )}
                                              </div>

                                              {/* MCQ Options with Image Upload for Each Answer */}
                                              {q.type === 'mcq' && (
                                                <div className="grid grid-cols-1 gap-1.5">
                                                  {(q.options || ['', '', '', '']).map((opt, optIdx) => {
                                                    const optImg = q.optionImages?.[optIdx];
                                                    return (
                                                      <div
                                                        key={optIdx}
                                                        className={`rounded-lg border p-1.5 space-y-1.5 ${
                                                          q.correctOptionIndex === optIdx
                                                            ? 'border-emerald-400 bg-emerald-50/40'
                                                            : 'border-slate-200 bg-slate-50'
                                                        }`}
                                                      >
                                                        <div className="flex items-center gap-1.5">
                                                          <input
                                                            type="radio"
                                                            name={`exist-vid-quiz-${q.id}`}
                                                            checked={q.correctOptionIndex === optIdx}
                                                            onChange={() =>
                                                              setExistingVideoQuizQuestions((prev) =>
                                                                prev.map((item, i) => (i === qIdx ? { ...item, correctOptionIndex: optIdx } : item))
                                                              )
                                                            }
                                                            className="cursor-pointer"
                                                          />
                                                          <input
                                                            type="text"
                                                            value={opt ?? ''}
                                                            onChange={(e) =>
                                                              setExistingVideoQuizQuestions((prev) =>
                                                                prev.map((item, i) =>
                                                                  i === qIdx
                                                                    ? {
                                                                        ...item,
                                                                        options: (item.options || ['', '', '', '']).map((o, oi) =>
                                                                          oi === optIdx ? e.target.value : o
                                                                        ),
                                                                      }
                                                                    : item
                                                                )
                                                              )
                                                            }
                                                            placeholder={`الخيار ${optIdx + 1} ${
                                                              q.correctOptionIndex === optIdx ? '(الإجابة الصحيحة ✓)' : ''
                                                            }`}
                                                            className="min-w-0 flex-1 text-xs outline-none bg-transparent text-slate-900 font-bold"
                                                          />
                                                          <label className="px-2 py-0.5 rounded bg-[#E31B23]/10 hover:bg-[#E31B23]/25 text-[#151515] dark:text-[#FFFFFF] text-[10px] font-black cursor-pointer shrink-0 flex items-center gap-1">
                                                            <Upload className="w-2.5 h-2.5" />
                                                            <span>{optImg ? 'تغيير الصورة 🖼️' : '+ صورة للإجابة 🖼️'}</span>
                                                            <input
                                                              type="file"
                                                              accept="image/*"
                                                              className="hidden"
                                                              onChange={(e) => {
                                                                const file = e.target.files?.[0];
                                                                if (file) {
                                                                  readImage(file, (imgVal) => {
                                                                    setExistingVideoQuizQuestions((prev) =>
                                                                      prev.map((item, i) => {
                                                                        if (i !== qIdx) return item;
                                                                        const nextOptionImages = [
                                                                          ...(item.optionImages || ['', '', '', '']),
                                                                        ];
                                                                        nextOptionImages[optIdx] = imgVal;
                                                                        return { ...item, optionImages: nextOptionImages };
                                                                      })
                                                                    );
                                                                  });
                                                                }
                                                              }}
                                                            />
                                                          </label>
                                                        </div>

                                                        {optImg && (
                                                          <div className="flex items-center justify-between gap-2 bg-white p-1 rounded border border-slate-200">
                                                            <img
                                                              src={optImg}
                                                              alt={`صورة الخيار ${optIdx + 1}`}
                                                              className="max-h-16 rounded object-contain"
                                                            />
                                                            <button
                                                              type="button"
                                                              onClick={() =>
                                                                setExistingVideoQuizQuestions((prev) =>
                                                                  prev.map((item, i) => {
                                                                    if (i !== qIdx) return item;
                                                                    const nextOptionImages = [
                                                                      ...(item.optionImages || ['', '', '', '']),
                                                                    ];
                                                                    nextOptionImages[optIdx] = '';
                                                                    return { ...item, optionImages: nextOptionImages };
                                                                  })
                                                                )
                                                              }
                                                              className="px-1.5 py-0.5 rounded bg-[#E31B23]/10 text-[#E31B23] text-[9px] font-bold cursor-pointer"
                                                            >
                                                              حذف الصورة ✕
                                                            </button>
                                                          </div>
                                                        )}
                                                      </div>
                                                    );
                                                  })}
                                                </div>
                                              )}

                                              {/* Model Answer + Model Answer Image */}
                                              <div className="space-y-1.5 pt-1">
                                                <div className="flex items-center gap-1.5">
                                                  <input
                                                    type="text"
                                                    value={q.modelAnswer || ''}
                                                    onChange={(e) =>
                                                      setExistingVideoQuizQuestions((prev) =>
                                                        prev.map((item, i) => (i === qIdx ? { ...item, modelAnswer: e.target.value } : item))
                                                      )
                                                    }
                                                    placeholder="التفسير أو الإجابة النموذجية (اختياري)..."
                                                    className="flex-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-900 bg-slate-50"
                                                  />
                                                  <label className="px-2 py-1 rounded border border-dashed border-emerald-400 bg-emerald-50 text-emerald-800 text-[10px] font-black cursor-pointer shrink-0">
                                                    <span>{q.modelAnswerImage ? 'تغيير صورة الحل 🖼️' : '+ صورة للحل 🖼️'}</span>
                                                    <input
                                                      type="file"
                                                      accept="image/*"
                                                      className="hidden"
                                                      onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        if (file) {
                                                          readImage(file, (imgVal) => {
                                                            setExistingVideoQuizQuestions((prev) =>
                                                              prev.map((item, i) =>
                                                                i === qIdx ? { ...item, modelAnswerImage: imgVal } : item
                                                              )
                                                            );
                                                          });
                                                        }
                                                      }}
                                                    />
                                                  </label>
                                                </div>

                                                {q.modelAnswerImage && (
                                                  <div className="flex items-center justify-between gap-2 bg-emerald-50/50 p-1 rounded border border-emerald-200">
                                                    <img
                                                      src={q.modelAnswerImage}
                                                      alt="صورة الحل النموذجي"
                                                      className="max-h-20 rounded object-contain"
                                                    />
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setExistingVideoQuizQuestions((prev) =>
                                                          prev.map((item, i) =>
                                                            i === qIdx ? { ...item, modelAnswerImage: '' } : item
                                                          )
                                                        )
                                                      }
                                                      className="px-1.5 py-0.5 rounded bg-[#E31B23]/10 text-[#E31B23] text-[9px] font-bold cursor-pointer"
                                                    >
                                                      حذف ✕
                                                    </button>
                                                  </div>
                                                )}
                                              </div>
                                            </div>
                                          ))}

                                          <div className="flex justify-end gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setEditingQuizVideoId(null)}
                                              className="px-2.5 py-1 rounded bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                                            >
                                              إلغاء
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleSaveManualQuizForExistingVideo(lesson.id, vid.id)}
                                              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black cursor-pointer"
                                            >
                                              حفظ الكويز اليدوي ✅
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                              لا توجد فيديوهات مضافة لهذا الدرس بعد. اضغط على "إضافة فيديو 🎥" أعلاه.
                            </div>
                          )}
                        </div>

                        {/* 2. PDFs Section */}
                        <div className="space-y-3 pt-4 border-t border-slate-100">
                          <div className="flex items-center justify-between">
                            <h4 className="font-black text-slate-800 text-xs flex items-center gap-1.5">
                              <FileText className="w-4 h-4 text-[#E31B23]" />
                              <span>مذكرات وملفات الـ PDF والملخصات ({totalPdfs})</span>
                            </h4>

                            <button
                              onClick={() => setAddingPdfLessonId(addingPdfLessonId === lesson.id ? null : lesson.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] font-bold text-[11px] flex items-center gap-1 border border-[#E31B23]/20 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة مذكرة PDF 📄</span>
                            </button>
                          </div>

                          {/* Add PDF Form */}
                          {addingPdfLessonId === lesson.id && (
                            <form
                              onSubmit={(e) => handleAddPdf(lesson.id, e)}
                              className="p-4 rounded-xl bg-[#E31B23]/10 border border-[#E31B23]/20 space-y-3 animate-fadeIn"
                            >
                              <span className="font-black text-[#B5121B] dark:text-[#FFFFFF] block">إضافة مذكرة أو ملف PDF:</span>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">عنوان المذكرة / الملف *</label>
                                  <input
                                    type="text"
                                    required
                                    placeholder="مثال: مذكرة شرح الدرس الأول + بنك الأسئلة"
                                    value={pdfTitle}
                                    onChange={(e) => setPdfTitle(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 bg-white"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">رابط ملف الـ PDF المباشر *</label>
                                  <div className="space-y-1.5">
                                    <input
                                      type="text"
                                      required
                                      placeholder="https://.../notes.pdf"
                                      value={pdfUrl}
                                      onChange={(e) => setPdfUrl(e.target.value)}
                                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 bg-white"
                                      dir="ltr"
                                    />
                                    <label className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">
                                      {isUploadingPdf ? (
                                        <Loader2 className="w-3 h-3 text-[#E31B23] animate-spin" />
                                      ) : (
                                        <Upload className="w-3 h-3 text-[#E31B23]" />
                                      )}
                                      <span>{isUploadingPdf ? 'جاري رفع ملف الـ PDF...' : 'أو ارفع ملف PDF من جهازك'}</span>
                                      <input
                                        type="file"
                                        accept="application/pdf"
                                        disabled={isUploadingPdf}
                                        className="hidden"
                                        onChange={handlePdfUpload}
                                      />
                                    </label>
                                    {pdfUploadError && (
                                      <p className="text-[11px] font-bold text-[#E31B23] bg-[#E31B23]/10 border border-[#E31B23]/20 rounded-lg px-2.5 py-1.5">
                                        ⚠️ {pdfUploadError}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">عدد الصفحات (اختياري)</label>
                                  <input
                                    type="number"
                                    min="1"
                                    placeholder="مثال: 18"
                                    value={pdfPageCount}
                                    onChange={(e) => setPdfPageCount(e.target.value ? Number(e.target.value) : '')}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">وصف المذكرة (اختياري)</label>
                                  <input
                                    type="text"
                                    placeholder="تحتوي على القوانين، الشرح الكامل، وأهم المسائل"
                                    value={pdfDesc}
                                    onChange={(e) => setPdfDesc(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingPdfLessonId(null);
                                    setPdfUploadError(null);
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="submit"
                                  disabled={isUploadingPdf}
                                  className="px-4 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] disabled:opacity-50 text-white font-black"
                                >
                                  {isUploadingPdf ? 'جاري الرفع...' : 'حفظ المذكرة ✅'}
                                </button>
                              </div>
                            </form>
                          )}

                          {/* PDF items list */}
                          {lesson.pdfs && lesson.pdfs.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {lesson.pdfs.map((pdf, pdfIdx) => (
                                <div
                                  key={pdf.id}
                                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <div className="w-8 h-8 rounded-lg bg-[#E31B23] text-white flex items-center justify-center shrink-0">
                                      <FileText className="w-3.5 h-3.5" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 text-xs truncate">
                                        {pdfIdx + 1}. {pdf.title}
                                      </div>
                                      <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                        {pdf.pageCount && <span>{pdf.pageCount} صفحة</span>}
                                        {pdf.description && <span className="truncate">• {pdf.description}</span>}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <a
                                      href={pdf.fileUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1.5 text-slate-400 hover:text-[#B5121B]"
                                      title="فتح الملف"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => handleDeletePdf(lesson.id, pdf.id)}
                                      className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-black flex items-center gap-1 cursor-pointer transition-colors"
                                      title="حذف الملف"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>حذف</span>
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">لا توجد مذكرات أو ملفات PDF مضافة بعد.</p>
                          )}
                        </div>

                        {/* 3. Exams Section */}
                        <div className="space-y-3 pt-4 border-t border-slate-100">
                          <div className="flex items-center justify-between">
                            <h4 className="font-black text-slate-800 text-xs flex items-center gap-1.5">
                              <HelpCircle className="w-4 h-4 text-emerald-600" />
                              <span>الامتحانات التقييمية للدرس ({totalExams})</span>
                            </h4>

                            <button
                              type="button"
                              onClick={() => {
                                const opening = addingExamLessonId !== lesson.id;
                                setEditingExamTarget(null);
                                setAddingExamLessonId(opening ? lesson.id : null);
                                if (opening) {
                                  setExamTitle('');
                                  setExamDuration(30);
                                  setExamPassingGrade(60);
                                  setExamMaxAttempts(1);
                                  setManualQuestions([createManualQuestion('mcq')]);
                                }
                                setExamFormError('');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] flex items-center gap-1 border border-emerald-200 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إنشاء امتحان للدرس 📝</span>
                            </button>
                          </div>

                          {/* Add / Edit Exam Form */}
                          {(addingExamLessonId === lesson.id || editingExamTarget?.lessonId === lesson.id) && (
                            <form
                              onSubmit={(e) => handleAddExam(lesson.id, e)}
                              className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3 animate-fadeIn"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-black text-emerald-950 block">
                                  {editingExamTarget?.lessonId === lesson.id
                                    ? 'تعديل الامتحان والأسئلة:'
                                    : 'إنشاء امتحان تقييمي جديد مرتبط بالدرس:'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingExamLessonId(null);
                                    setEditingExamTarget(null);
                                    setExamFormError('');
                                  }}
                                  className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                                >
                                  ✕
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                <div className="space-y-1 sm:col-span-1">
                                  <label className="font-bold text-slate-700 block">عنوان الامتحان *</label>
                                  <input
                                    type="text"
                                    required
                                    placeholder="مثال: كويز إلكتروني على الدرس 1"
                                    value={examTitle}
                                    onChange={(e) => setExamTitle(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 bg-white"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">المدة (بالدقائق)</label>
                                  <input
                                    type="number"
                                    min="5"
                                    value={examDuration}
                                    onChange={(e) => setExamDuration(Number(e.target.value))}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">نسبة النجاح %</label>
                                  <input
                                    type="number"
                                    min="30"
                                    max="100"
                                    value={examPassingGrade}
                                    onChange={(e) => setExamPassingGrade(Number(e.target.value))}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="font-bold text-slate-700 block">عدد المحاولات المسموحة</label>
                                  <input
                                    type="number"
                                    min="1"
                                    max="10"
                                    value={examMaxAttempts}
                                    onChange={(e) => setExamMaxAttempts(Math.max(1, Number(e.target.value) || 1))}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                                  />
                                </div>
                              </div>

                              {/* Manual Questions Section */}
                              <div className="rounded-2xl border border-[#E31B23]/20 bg-white p-3 space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="font-black text-[#151515] text-sm">
                                    أسئلة الامتحان ({manualQuestions.length})
                                  </span>
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setManualQuestions((current) => [...current, createManualQuestion('mcq')])}
                                      className="rounded-lg bg-[#E31B23]/10 px-2.5 py-1 text-[11px] font-black text-[#151515] dark:text-[#FFFFFF] hover:bg-[#E31B23]/25"
                                    >
                                      + سؤال اختيار من متعدد
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setManualQuestions((current) => [...current, createManualQuestion('essay')])}
                                      className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-black text-amber-800 hover:bg-amber-200"
                                    >
                                      + سؤال مقالي
                                    </button>
                                  </div>
                                </div>

                                {manualQuestions.length === 0 && (
                                  <p className="text-[11px] text-slate-500">لا توجد أسئلة مضافة بعد. اضغط أزرار الإضافة بالأعلى.</p>
                                )}

                                {manualQuestions.map((question, questionIndex) => (
                                  <div key={question.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                                    <div className="flex items-center justify-between">
                                      <b className="text-xs text-slate-800">
                                        السؤال {questionIndex + 1} ({question.type === 'mcq' ? 'اختيار من متعدد' : 'سؤال مقالي'})
                                      </b>
                                      <button
                                        type="button"
                                        onClick={() => setManualQuestions((current) => current.filter((_, index) => index !== questionIndex))}
                                        className="text-[10px] font-bold text-[#E31B23] hover:underline"
                                      >
                                        حذف السؤال
                                      </button>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2">
                                      <textarea
                                        value={question.questionText ?? ''}
                                        onChange={(event) => updateManualQuestion(questionIndex, { questionText: event.target.value })}
                                        rows={2}
                                        placeholder="نص السؤال..."
                                        className="w-full rounded-lg border border-slate-200 p-2 text-xs"
                                      />
                                      <label className="rounded-lg border border-dashed border-[#E31B23]/35 p-2 text-center text-[10px] font-bold text-[#E31B23] cursor-pointer hover:bg-[#E31B23]/15 flex items-center justify-center">
                                        <span>{question.questionImage ? 'تغيير صورة السؤال 🖼️' : '+ إرفاق صورة للسؤال 🖼️'}</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          className="hidden"
                                          onChange={(event) => {
                                            const file = event.target.files?.[0];
                                            if (file) readImage(file, (value) => updateManualQuestion(questionIndex, { questionImage: value }));
                                          }}
                                        />
                                      </label>
                                    </div>
                                    {question.questionImage && (
                                      <div className="flex items-center justify-between gap-2 bg-slate-50 p-2 rounded-lg border border-[#E31B23]/20">
                                        <img src={question.questionImage} alt="صورة السؤال" className="max-h-28 rounded object-contain" />
                                        <button
                                          type="button"
                                          onClick={() => updateManualQuestion(questionIndex, { questionImage: '' })}
                                          className="px-2 py-1 rounded bg-[#E31B23]/10 text-[#E31B23] text-[10px] font-bold cursor-pointer"
                                        >
                                          حذف صورة السؤال ✕
                                        </button>
                                      </div>
                                    )}

                                    <div className="flex items-center gap-3">
                                      <label className="block text-[10px] font-bold text-slate-700">
                                        الدرجة:
                                        <input
                                          type="number"
                                          min="1"
                                          value={question.marks ?? 1}
                                          onChange={(event) => updateManualQuestion(questionIndex, { marks: Math.max(1, Number(event.target.value) || 1) })}
                                          className="mr-1 w-20 rounded-lg border border-slate-200 p-1.5 text-xs text-center"
                                        />
                                      </label>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px] gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2">
                                      <textarea
                                        value={question.modelAnswer ?? ''}
                                        onChange={(event) => updateManualQuestion(questionIndex, { modelAnswer: event.target.value })}
                                        rows={2}
                                        placeholder="الإجابة النموذجية والتفسير (يظهر للطالب بعد الحل)"
                                        className="w-full rounded-lg border border-emerald-200 bg-white p-2 text-xs"
                                      />
                                      <label className="rounded-lg border border-dashed border-emerald-300 bg-white p-2 text-center text-[10px] font-bold text-emerald-800 cursor-pointer hover:bg-emerald-50 flex items-center justify-center">
                                        <span>{question.modelAnswerImage ? 'تغيير صورة النموذج' : 'صورة نموذج الإجابة'}</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          className="hidden"
                                          onChange={(event) => {
                                            const file = event.target.files?.[0];
                                            if (file) readImage(file, (value) => updateManualQuestion(questionIndex, { modelAnswerImage: value }));
                                          }}
                                        />
                                      </label>
                                      {question.modelAnswerImage && (
                                        <img src={question.modelAnswerImage} alt="model answer" className="sm:col-span-2 max-h-28 w-full rounded-lg border border-emerald-200 bg-white object-contain" />
                                      )}
                                    </div>

                                    {question.type === 'mcq' && (
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {(question.options || []).map((option, optionIndex) => {
                                          const optImg = question.optionImages?.[optionIndex];
                                          return (
                                            <div key={optionIndex} className="rounded-lg border border-slate-200 p-1.5 bg-slate-50 space-y-1.5">
                                              <div className="flex items-center gap-1">
                                                <input
                                                  type="radio"
                                                  name={`correct-${question.id}`}
                                                  checked={question.correctOptionIndex === optionIndex}
                                                  onChange={() => updateManualQuestion(questionIndex, { correctOptionIndex: optionIndex })}
                                                />
                                                <input
                                                  value={option ?? ''}
                                                  onChange={(event) =>
                                                    updateManualQuestion(questionIndex, {
                                                      options: (question.options || []).map((item, index) =>
                                                        index === optionIndex ? event.target.value : item
                                                      ),
                                                    })
                                                  }
                                                  placeholder={`الخيار ${optionIndex + 1}`}
                                                  className="min-w-0 flex-1 text-xs outline-none bg-transparent"
                                                />
                                                <label className="cursor-pointer px-2 py-0.5 rounded bg-[#E31B23]/10 text-[10px] font-black text-[#151515] dark:text-[#FFFFFF] hover:bg-[#E31B23]/25">
                                                  <span>{optImg ? 'تغيير الصورة 🖼️' : '+ صورة للإجابة 🖼️'}</span>
                                                  <input
                                                    type="file"
                                                    accept="image/*"
                                                    className="hidden"
                                                    onChange={(event) => {
                                                      const file = event.target.files?.[0];
                                                      if (file)
                                                        readImage(file, (value) =>
                                                          updateManualQuestion(questionIndex, {
                                                            optionImages: (question.optionImages || ['', '', '', '']).map((item, index) =>
                                                              index === optionIndex ? value : item
                                                            ),
                                                          })
                                                        );
                                                    }}
                                                  />
                                                </label>
                                              </div>
                                              {optImg && (
                                                <div className="flex items-center justify-between gap-2 bg-white p-1 rounded border border-slate-200">
                                                  <img src={optImg} alt={`الخيار ${optionIndex + 1}`} className="max-h-16 rounded object-contain" />
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      updateManualQuestion(questionIndex, {
                                                        optionImages: (question.optionImages || ['', '', '', '']).map((item, index) =>
                                                          index === optionIndex ? '' : item
                                                        ),
                                                      })
                                                    }
                                                    className="px-1.5 py-0.5 rounded bg-[#E31B23]/10 text-[#E31B23] text-[9px] font-bold cursor-pointer"
                                                  >
                                                    حذف ✕
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                {examFormError && <p className="ml-auto text-[11px] font-bold text-[#E31B23]">{examFormError}</p>}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingExamLessonId(null);
                                    setEditingExamTarget(null);
                                    setExamFormError('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="submit"
                                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer"
                                >
                                  {editingExamTarget?.lessonId === lesson.id
                                    ? 'حفظ تعديلات الامتحان ✅'
                                    : 'حفظ الامتحان بالأسئلة ✅'}
                                </button>
                              </div>
                            </form>
                          )}

                          {/* Exam items list */}
                          {lesson.exams && lesson.exams.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {lesson.exams.map((exam, exIdx) => (
                                <div
                                  key={`${exam.id || 'exam'}-${exIdx}`}
                                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                      <HelpCircle className="w-3.5 h-3.5" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 text-xs truncate">
                                        {exIdx + 1}. {exam.title}
                                      </div>
                                      <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                        <Clock className="w-3 h-3 text-slate-400" />
                                        <span>{exam.durationMinutes} دقيقة</span>
                                        <span>• {exam.questions.length} أسئلة</span>
                                        <span>• نجاح {exam.passingPercentage}%</span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditExam(lesson.id, exam, exIdx)}
                                      className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-black flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                      title="تعديل الامتحان والأسئلة"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                      <span>تعديل</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteExam(lesson.id, exam.id || '', exIdx)}
                                      className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-black flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                      title="حذف الامتحان"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>حذف</span>
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">لا توجد امتحانات مرتبطة بهذا الدرس بعد.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Course-Level Exams Section */}
          {(() => {
            const lessonExamIds = new Set<string>();
            lessons.forEach((l) => {
              (l.exams || []).forEach((le) => {
                if (le?.id) lessonExamIds.add(le.id);
              });
            });
            const standaloneCourseExams = globalExams.filter((g) => !g?.id || !lessonExamIds.has(g.id));
            return (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                      <HelpCircle className="w-4 h-4 text-emerald-600" />
                      <span>الامتحانات الشاملة المرتبطة بالكورس ({standaloneCourseExams.length})</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      الامتحانات العامة والتسلسلية على مستوى الكورس (يمكنك تعديلها أو حذفها من هنا)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const opening = addingExamLessonId !== '__course__';
                      setEditingExamTarget(null);
                      setAddingExamLessonId(opening ? '__course__' : null);
                      if (opening) {
                        setExamTitle('');
                        setExamDuration(30);
                        setExamPassingGrade(60);
                        setExamMaxAttempts(1);
                        setManualQuestions([createManualQuestion('mcq')]);
                      }
                      setExamFormError('');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-black text-xs flex items-center gap-1.5 border border-emerald-200 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة امتحان شامل للكورس 📝</span>
                  </button>
                </div>

                {(addingExamLessonId === '__course__' || editingExamTarget?.lessonId === '__course__') && (
                  <form
                    onSubmit={(e) => handleAddExam('__course__', e)}
                    className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3 animate-fadeIn"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-emerald-950 block">
                        {editingExamTarget?.lessonId === '__course__'
                          ? 'تعديل الامتحان الشامل والأسئلة:'
                          : 'إنشاء امتحان شامل جديد للكورس:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingExamLessonId(null);
                          setEditingExamTarget(null);
                          setExamFormError('');
                        }}
                        className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="space-y-1 sm:col-span-1">
                        <label className="font-bold text-slate-700 block">عنوان الامتحان *</label>
                        <input
                          type="text"
                          required
                          placeholder="مثال: امتحان شامل على الوحدة"
                          value={examTitle}
                          onChange={(e) => setExamTitle(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700 block">المدة (بالدقائق)</label>
                        <input
                          type="number"
                          min="5"
                          value={examDuration}
                          onChange={(e) => setExamDuration(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700 block">نسبة النجاح %</label>
                        <input
                          type="number"
                          min="10"
                          max="100"
                          value={examPassingGrade}
                          onChange={(e) => setExamPassingGrade(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700 block">عدد المحاولات المسموحة</label>
                        <input
                          type="number"
                          min="1"
                          max="10"
                          value={examMaxAttempts}
                          onChange={(e) => setExamMaxAttempts(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white font-mono"
                        />
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[#E31B23]/20 bg-white p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-black text-[#151515] text-sm">
                          أسئلة الامتحان ({manualQuestions.length})
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setManualQuestions((current) => [...current, createManualQuestion('mcq')])}
                            className="rounded-lg bg-[#E31B23]/10 px-2.5 py-1 text-[11px] font-black text-[#151515] hover:bg-[#E31B23]/25 cursor-pointer"
                          >
                            + سؤال اختيار من متعدد
                          </button>
                          <button
                            type="button"
                            onClick={() => setManualQuestions((current) => [...current, createManualQuestion('essay')])}
                            className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-black text-amber-800 hover:bg-amber-200 cursor-pointer"
                          >
                            + سؤال مقالي
                          </button>
                        </div>
                      </div>

                      {manualQuestions.map((question, questionIndex) => (
                        <div key={question.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <b className="text-xs text-slate-800">
                              السؤال {questionIndex + 1} ({question.type === 'mcq' ? 'اختيار من متعدد' : 'سؤال مقالي'})
                            </b>
                            <button
                              type="button"
                              onClick={() => setManualQuestions((current) => current.filter((_, index) => index !== questionIndex))}
                              className="text-[10px] font-bold text-[#E31B23] hover:underline cursor-pointer"
                            >
                              حذف السؤال
                            </button>
                          </div>
                          <textarea
                            value={question.questionText ?? ''}
                            onChange={(event) => updateManualQuestion(questionIndex, { questionText: event.target.value })}
                            rows={2}
                            placeholder="نص السؤال..."
                            className="w-full rounded-lg border border-slate-200 p-2 text-xs"
                          />
                          <div className="flex items-center gap-3">
                            <label className="block text-[10px] font-bold text-slate-700">
                              الدرجة:
                              <input
                                type="number"
                                min="1"
                                value={question.marks ?? 1}
                                onChange={(event) => updateManualQuestion(questionIndex, { marks: Math.max(1, Number(event.target.value) || 1) })}
                                className="mr-1 w-20 rounded-lg border border-slate-200 p-1.5 text-xs text-center"
                              />
                            </label>
                          </div>
                          {question.type === 'mcq' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {(question.options || []).map((option, optionIndex) => (
                                <div key={optionIndex} className="rounded-lg border border-slate-200 p-1.5 bg-slate-50 flex items-center gap-1.5">
                                  <input
                                    type="radio"
                                    name={`course-correct-${question.id}`}
                                    checked={question.correctOptionIndex === optionIndex}
                                    onChange={() => updateManualQuestion(questionIndex, { correctOptionIndex: optionIndex })}
                                  />
                                  <input
                                    value={option ?? ''}
                                    onChange={(event) =>
                                      updateManualQuestion(questionIndex, {
                                        options: (question.options || []).map((item, index) =>
                                          index === optionIndex ? event.target.value : item
                                        ),
                                      })
                                    }
                                    placeholder={`الخيار ${optionIndex + 1}`}
                                    className="min-w-0 flex-1 text-xs outline-none bg-transparent"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      {examFormError && <p className="ml-auto text-[11px] font-bold text-[#E31B23]">{examFormError}</p>}
                      <button
                        type="button"
                        onClick={() => {
                          setAddingExamLessonId(null);
                          setEditingExamTarget(null);
                          setExamFormError('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer"
                      >
                        {editingExamTarget?.lessonId === '__course__'
                          ? 'حفظ تعديلات الامتحان ✅'
                          : 'حفظ الامتحان بالأسئلة ✅'}
                      </button>
                    </div>
                  </form>
                )}

                {standaloneCourseExams.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {standaloneCourseExams.map((exam, exIdx) => {
                      const globalIdx = globalExams.findIndex((g) => (exam.id ? g.id === exam.id : g === exam));
                      return (
                        <div
                          key={`${exam.id || 'course-exam'}-${exIdx}`}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <HelpCircle className="w-3.5 h-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 text-xs truncate">
                                {exIdx + 1}. {exam.title}
                              </div>
                              <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                <Clock className="w-3 h-3 text-slate-400" />
                                <span>{exam.durationMinutes} دقيقة</span>
                                <span>• {(exam.questions || []).length} أسئلة</span>
                                <span>• نجاح {exam.passingPercentage}%</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditExam('__course__', exam, globalIdx >= 0 ? globalIdx : exIdx)}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-black flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                              title="تعديل الامتحان والأسئلة"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteExam('__course__', exam.id || '', globalIdx >= 0 ? globalIdx : exIdx)}
                              className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-black flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                              title="حذف الامتحان"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">لا توجد امتحانات شاملة مستقلة على الكورس حالياً.</p>
                )}
              </div>
            );
          })()}
        </div>

        {/* Full Page Footer */}
        <div className="p-4 sm:px-8 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
          <span className="text-xs text-slate-500 font-bold">
            💡 يتم حفظ كافة الدروس والمحتويات تلقائياً في بيانات الكورس والمنصة.
          </span>
          <button
            type="button"
            onClick={handleSafeClose}
            className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs cursor-pointer shadow-xs"
          >
            تم الانتهاء والعودة للوحة التحكم
          </button>
        </div>
      </div>
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteLesson)}
        title="حذف الدرس"
        message={`هل أنت متأكد من حذف الدرس (${pendingDeleteLesson?.title || ''}) وكل ما يحتويه من فيديوهات ومذكرات وامتحانات؟`}
        confirmLabel="حذف الدرس"
        onConfirm={confirmDeleteLesson}
        onCancel={() => setPendingDeleteLesson(null)}
      />
    </div>
  );
};
