import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  FileText,
  Film,
  FolderOpen,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  fetchMuxDualStatus,
  saveCoursesToServer,
  switchMuxAccount,
  uploadPdfFileToServer,
  uploadVideoToMux,
} from '../lib/api';
import { buildQuickLessonCourseUpdate } from '../utils/teacherHelpers';
import { ExamBuilderModal } from './ExamBuilderModal';
import type { Course, CourseExam, MuxStatusSnapshot } from '../types';

interface UploadLessonTabProps {
  accessToken: string;
  courses: Course[];
  muxStatus?: MuxStatusSnapshot | null;
  onMuxStatusChange?: (status: MuxStatusSnapshot) => void;
  onCoursesChange: (nextCourses: Course[]) => void;
  onOpenStudio: (courseId: string) => void;
  onCreateNewCourse: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const UploadLessonTab: React.FC<UploadLessonTabProps> = ({
  accessToken,
  courses,
  muxStatus: cachedMuxStatus,
  onMuxStatusChange,
  onCoursesChange,
  onOpenStudio,
  onCreateNewCourse,
  onNotify,
}) => {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => courses[0]?.id || '');
  const [lessonTitle, setLessonTitle] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDuration, setVideoDuration] = useState('');
  const [videoMode, setVideoMode] = useState<'mux' | 'url'>('mux');
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoSourceType, setVideoSourceType] = useState<'url' | 'mux' | 'agora'>('url');

  // Optional direct Mux upload staged on the lesson before clicking "إضافة الدرس إلى الكورس"
  const [muxStatus, setMuxStatus] = useState<MuxStatusSnapshot | null>(cachedMuxStatus || null);
  const [uploadingVideoPct, setUploadingVideoPct] = useState<number | null>(null);
  const [uploadStage, setUploadStage] = useState<'uploading' | 'processing' | 'ready' | null>(null);
  const [stagedMuxVideo, setStagedMuxVideo] = useState<{
    playbackId: string;
    assetId?: string;
    url: string;
    fileName: string;
  } | null>(null);

  // Optional PDF staged on the lesson
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // Optional Exam staged on the lesson
  const [stagedExam, setStagedExam] = useState<CourseExam | null>(null);
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!selectedCourseId && courses[0]?.id) {
      setSelectedCourseId(courses[0].id);
    } else if (selectedCourseId && courses.length > 0 && !courses.some((c) => c.id === selectedCourseId)) {
      setSelectedCourseId(courses[0].id);
    }
  }, [courses, selectedCourseId]);

  useEffect(() => {
    if (cachedMuxStatus) {
      setMuxStatus(cachedMuxStatus);
      return;
    }
    void fetchMuxDualStatus(accessToken).then((st) => {
      if (st) {
        setMuxStatus(st);
        onMuxStatusChange?.(st);
      }
    });
  }, [accessToken, cachedMuxStatus, onMuxStatusChange]);

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || courses[0] || null;

  const handleSwitchMux = async (target: 1 | 2) => {
    const res = await switchMuxAccount(target, accessToken);
    if (res.ok) {
      const next: MuxStatusSnapshot = muxStatus
        ? { ...muxStatus, muxActiveAccount: target }
        : { muxActiveAccount: target, account1Configured: true, account2Configured: true };
      setMuxStatus(next);
      onMuxStatusChange?.(next);
      onNotify(res.data?.message || `تم التبديل إلى حساب الفيديو #${target}.`);
    } else {
      onNotify(res.data?.error || 'تعذر تبديل حساب الفيديو.', true);
    }
  };

  const handleMuxFilePick = async (file: File) => {
    if (!selectedCourse) {
      onNotify('اختاري كورساً أولاً قبل رفع الفيديو.', true);
      return;
    }
    const cleanTitle =
      videoTitle.trim() ||
      lessonTitle.trim() ||
      file.name.replace(/\.[^.]+$/, '') ||
      'شرح الدرس';
    setUploadingVideoPct(0);
    setUploadStage('uploading');
    try {
      const res = await uploadVideoToMux({
        courseId: selectedCourse.id,
        title: cleanTitle,
        file,
        token: accessToken,
        onProgress: (pct, stage) => {
          setUploadingVideoPct(pct);
          setUploadStage(stage);
        },
      });
      if (!res.ok || !res.playbackId) {
        onNotify(res.error || 'تعذر رفع الفيديو على سيرفر الفيديو.', true);
        return;
      }
      setStagedMuxVideo({
        playbackId: res.playbackId,
        assetId: res.assetId,
        url: res.url || `https://stream.mux.com/${res.playbackId}.m3u8`,
        fileName: file.name,
      });
      if (!videoTitle.trim()) {
        setVideoTitle(cleanTitle);
      }
      onNotify('تم تجهيز الفيديو على سيرفر الفيديو — اضغطي "إضافة الدرس إلى الكورس" للحفظ.');
    } catch (err: any) {
      onNotify(err?.message || 'حدث خطأ أثناء رفع الفيديو.', true);
    } finally {
      setUploadingVideoPct(null);
      setUploadStage(null);
    }
  };

  const handlePdfPick = async (file: File) => {
    setUploadingPdf(true);
    try {
      const res = await uploadPdfFileToServer(file, accessToken);
      if (!res.ok || !res.data?.fileUrl) {
        onNotify(res.data?.error || 'تعذر رفع ملف الـ PDF. يمكنك لصق رابط مباشر بدلاً منه.', true);
        return;
      }
      setPdfUrl(res.data.fileUrl);
      if (!pdfTitle.trim()) {
        setPdfTitle(file.name.replace(/\.pdf$/i, '') || 'ملزمة الدرس');
      }
      onNotify('تم رفع ملف الـ PDF وإرفاقه بالدرس.');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleAddLessonToCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse) {
      onNotify('يرجى إنشاء كورس أولاً لإضافة الدروس إليه.', true);
      return;
    }
    const cleanTitle = lessonTitle.trim();
    if (!cleanTitle) {
      onNotify('يرجى كتابة عنوان الدرس أولاً.', true);
      return;
    }

    setSaving(true);
    try {
      const { updatedCourse } = buildQuickLessonCourseUpdate({
        course: selectedCourse,
        lessonTitle: cleanTitle,
        videoTitle,
        videoDuration,
        videoUrl: videoMode === 'mux' ? stagedMuxVideo?.url : videoUrlInput,
        videoSourceType: videoMode === 'mux' ? 'mux' : videoSourceType,
        muxPlaybackId: videoMode === 'mux' ? stagedMuxVideo?.playbackId : undefined,
        muxAssetId: videoMode === 'mux' ? stagedMuxVideo?.assetId : undefined,
        pdfTitle,
        pdfUrl,
        exam: stagedExam,
      });

      const res = await saveCoursesToServer([updatedCourse], accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر حفظ الدرس على السيرفر.', true);
        return;
      }

      onCoursesChange(
        courses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
      );
      setLessonTitle('');
      setVideoTitle('');
      setVideoDuration('');
      setVideoUrlInput('');
      setStagedMuxVideo(null);
      setPdfTitle('');
      setPdfUrl('');
      setStagedExam(null);
      onNotify(`تم إضافة درس "${cleanTitle}" إلى كورس "${updatedCourse.title}" وحفظه بنجاح.`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExistingLesson = async (lessonId: string, title: string) => {
    if (!selectedCourse) return;
    setSaving(true);
    try {
      const nextCourse: Course = {
        ...selectedCourse,
        lessons: (selectedCourse.lessons || [])
          .filter((l) => l.id !== lessonId)
          .map((l, i) => ({ ...l, order: i + 1 })),
        updatedAt: new Date().toISOString(),
      };
      const res = await saveCoursesToServer([nextCourse], accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر حذف الدرس.', true);
        return;
      }
      onCoursesChange(courses.map((c) => (c.id === nextCourse.id ? nextCourse : c)));
      onNotify(`تم حذف درس "${title}" من الكورس.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white flex items-center gap-2">
            <Upload className="w-5 h-5 text-[#E31B23]" />
            <span>رفع الدروس والمحتوى</span>
          </h1>
          <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
            أضيفي الدرس مع الفيديو والملزمة والامتحان في خطوة واحدة مع حفظ مباشر على السيرفر
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedCourse && (
            <button
              type="button"
              onClick={() => onOpenStudio(selectedCourse.id)}
              className="px-4 py-2.5 rounded-2xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#16161A] dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-800 text-[#151515] dark:text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-[#E31B23]" />
              <span>استوديو الكورس الكامل</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCreateNewCourse}
            className="px-4 py-2.5 rounded-2xl bg-[#151515] hover:bg-[#27272A] dark:bg-white dark:text-[#151515] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>كورس جديد</span>
          </button>
        </div>
      </div>

      {courses.length === 0 ? (
        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-10 text-center space-y-3 shadow-xs">
          <BookOpen className="w-9 h-9 text-[#E31B23] mx-auto" />
          <p className="text-sm font-black text-[#151515] dark:text-white">
            لا توجد كورسات بعد
          </p>
          <p className="text-xs text-[#52525B] dark:text-neutral-400">
            أنشئي أول كورس الآن لتتمكني من رفع الدروس والفيديوهات والامتحانات داخله.
          </p>
          <button
            type="button"
            onClick={onCreateNewCourse}
            className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer"
          >
            إنشاء أول كورس
          </button>
        </div>
      ) : (
        <>
          {/* Quick Upload New Lesson Card (Exact Requested Design & Workflow) */}
          <form
            onSubmit={handleAddLessonToCourse}
            className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-neutral-800 pb-4">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center">
                  <Upload className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-base font-black text-[#151515] dark:text-white">
                    رفع درس جديد
                  </h2>
                  <p className="text-[11px] text-[#52525B] dark:text-neutral-400">
                    اختاري الكورس وأدخلي بيانات الدرس ثم اضغطي إضافة الدرس إلى الكورس
                  </p>
                </div>
              </div>

              {muxStatus && (
                <div className="flex items-center gap-1.5 bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 rounded-xl px-3 py-1.5 text-[11px]">
                  <span className="text-[#52525B] dark:text-neutral-400">حساب الفيديو النشط:</span>
                  <span className="font-black text-[#151515] dark:text-white">
                    حساب #{muxStatus.muxActiveAccount}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSwitchMux(muxStatus.muxActiveAccount === 1 ? 2 : 1)}
                    className="text-[#E31B23] font-bold hover:underline mr-1 cursor-pointer"
                  >
                    تبديل إلى #{muxStatus.muxActiveAccount === 1 ? 2 : 1}
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2 space-y-1.5">
                <label htmlFor="quick-course-select" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                  الكورس
                </label>
                <select
                  id="quick-course-select"
                  value={selectedCourse?.id || ''}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs sm:text-sm font-bold text-[#151515] dark:text-white"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.schoolYear} · {(c.lessons || []).length} درس)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <label htmlFor="quick-lesson-title" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                  عنوان الدرس *
                </label>
                <input
                  id="quick-lesson-title"
                  required
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="عنوان الدرس"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="quick-video-title" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                  عنوان الفيديو (اختياري)
                </label>
                <input
                  id="quick-video-title"
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  placeholder="عنوان الفيديو (اختياري)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="quick-video-duration" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                  مدة الفيديو (مثال: 45:00)
                </label>
                <input
                  id="quick-video-duration"
                  value={videoDuration}
                  onChange={(e) => setVideoDuration(e.target.value)}
                  placeholder="مدة الفيديو (مثال: 45:00)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs sm:text-sm text-[#151515] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>
            </div>

            {/* Video Source Box */}
            <div className="p-4 rounded-2xl bg-[#F3F4F6]/80 dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-[#151515] dark:text-white flex items-center gap-1.5">
                  <Film className="w-4 h-4 text-[#E31B23]" />
                  <span>فيديو الشرح (اختياري)</span>
                </span>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setVideoMode('mux')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                      videoMode === 'mux'
                        ? 'bg-[#E31B23] text-white'
                        : 'text-[#52525B] dark:text-neutral-400'
                    }`}
                  >
                    رفع على سيرفر الفيديو
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoMode('url')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                      videoMode === 'url'
                        ? 'bg-[#E31B23] text-white'
                        : 'text-[#52525B] dark:text-neutral-400'
                    }`}
                  >
                    رابط خارجي / لايف
                  </button>
                </div>
              </div>

              {videoMode === 'mux' ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-bold text-[#52525B] dark:text-neutral-300">
                    {uploadingVideoPct !== null ? (
                      <div className="space-y-1">
                        <span className="text-[#151515] dark:text-white">
                          {uploadStage === 'processing'
                            ? 'جارٍ معالجة الفيديو على سيرفر الفيديو...'
                            : `جارٍ رفع الفيديو... ${uploadingVideoPct}%`}
                        </span>
                        <div className="w-60 h-2 bg-slate-200 dark:bg-neutral-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#E31B23] transition-all"
                            style={{ width: `${uploadingVideoPct}%` }}
                          />
                        </div>
                      </div>
                    ) : stagedMuxVideo ? (
                      <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>تم تجهيز الفيديو: {stagedMuxVideo.fileName}</span>
                      </span>
                    ) : (
                      <span>اختاري ملف الفيديو (MP4 / MOV / MKV) لرفعه مباشرة على سيرفر الفيديو</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {stagedMuxVideo && (
                      <button
                        type="button"
                        onClick={() => setStagedMuxVideo(null)}
                        className="px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 text-[11px] font-bold text-[#E31B23] cursor-pointer"
                      >
                        إزالة
                      </button>
                    )}
                    <label className="px-4 py-2 rounded-xl bg-[#151515] hover:bg-[#27272A] dark:bg-neutral-800 dark:hover:bg-neutral-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingVideoPct !== null ? 'جارٍ الرفع...' : 'اختيار ملف فيديو'}</span>
                      <input
                        type="file"
                        accept="video/*"
                        disabled={uploadingVideoPct !== null}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleMuxFilePick(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={videoSourceType}
                    onChange={(e) => setVideoSourceType(e.target.value as 'url' | 'mux' | 'agora')}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  >
                    <option value="url">رابط مباشر / يوتيوب / درايف</option>
                    <option value="mux">رابط فيديو مباشر (.m3u8)</option>
                    <option value="agora">قناة بث مباشر</option>
                  </select>
                  <input
                    value={videoUrlInput}
                    onChange={(e) => setVideoUrlInput(e.target.value)}
                    placeholder="https://... (رابط الفيديو اختياري)"
                    dir="ltr"
                    className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>
              )}
            </div>

            {/* Optional PDF & Exam Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-[#F3F4F6]/80 dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 space-y-2.5">
                <span className="text-xs font-black text-[#151515] dark:text-white flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>ملزمة PDF (اختياري)</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={pdfTitle}
                    onChange={(e) => setPdfTitle(e.target.value)}
                    placeholder="عنوان الملزمة"
                    className="px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                  <input
                    value={pdfUrl}
                    onChange={(e) => setPdfUrl(e.target.value)}
                    placeholder="رابط PDF مباشر"
                    dir="ltr"
                    className="px-3 py-2 rounded-xl bg-white dark:bg-[#16161A] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-black cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPdf ? 'جارٍ الرفع...' : 'رفع ملف PDF من الجهاز'}</span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={uploadingPdf}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePdfPick(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              <div className="p-4 rounded-2xl bg-[#F3F4F6]/80 dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#151515] dark:text-white flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-500" />
                    <span>امتحان أو كويز الدرس (اختياري)</span>
                  </span>
                  {stagedExam && (
                    <button
                      type="button"
                      onClick={() => setStagedExam(null)}
                      className="text-[11px] font-bold text-[#E31B23] hover:underline cursor-pointer"
                    >
                      إزالة الامتحان
                    </button>
                  )}
                </div>

                {stagedExam ? (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#16161A] border border-emerald-200 dark:border-emerald-800/50 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#151515] dark:text-white truncate">{stagedExam.title}</p>
                      <p className="text-[11px] text-[#52525B] dark:text-neutral-400">
                        {stagedExam.questions.length} سؤال · {stagedExam.durationMinutes} دقيقة
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsExamModalOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-[#F3F4F6] dark:bg-neutral-800 text-xs font-bold cursor-pointer shrink-0"
                    >
                      تعديل
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsExamModalOpen(true)}
                    className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-[#16161A] hover:border-[#E31B23] border border-dashed border-slate-300 dark:border-neutral-700 text-xs font-black text-[#151515] dark:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-[#E31B23]" />
                    <span>+ إضافة امتحان أو كويز مع الدرس</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={saving || uploadingVideoPct !== null || uploadingPdf}
                className="px-6 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg shadow-[#E31B23]/25 cursor-pointer disabled:opacity-50 transition-all"
              >
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>{saving ? 'جارٍ الحفظ...' : 'إضافة الدرس إلى الكورس'}</span>
              </button>
            </div>
          </form>

          {/* Existing Lessons inside the Selected Course */}
          {selectedCourse && (
            <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-black text-[#151515] dark:text-white">
                  دروس كورس: {selectedCourse.title} ({(selectedCourse.lessons || []).length})
                </h2>
                <button
                  type="button"
                  onClick={() => onOpenStudio(selectedCourse.id)}
                  className="text-xs font-bold text-[#E31B23] hover:underline cursor-pointer"
                >
                  تعديل الدروس والامتحانات بالتفصيل
                </button>
              </div>

              {(selectedCourse.lessons || []).length === 0 ? (
                <div className="rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-dashed border-slate-200 dark:border-neutral-800 py-8 text-center text-xs font-bold text-[#52525B] dark:text-neutral-400">
                  لا توجد دروس في هذا الكورس بعد — استخدمي النموذج بالأعلى لإضافة أول درس.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(selectedCourse.lessons || []).map((lesson, idx) => (
                    <div
                      key={lesson.id}
                      className="p-3.5 rounded-2xl bg-[#F3F4F6]/80 dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-black text-[#151515] dark:text-white truncate">
                          {idx + 1}. {lesson.title}
                        </p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400 mt-0.5 tabular-nums">
                          {lesson.videos?.length || 0} فيديو · {lesson.pdfs?.length || 0} PDF ·{' '}
                          {lesson.exams?.length || 0} امتحان
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenStudio(selectedCourse.id)}
                          className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 hover:border-[#E31B23] text-xs font-bold text-[#151515] dark:text-white cursor-pointer"
                        >
                          إدارة المحتوى
                        </button>
                        <button
                          type="button"
                          aria-label={`حذف ${lesson.title}`}
                          disabled={saving}
                          onClick={() => void handleDeleteExistingLesson(lesson.id, lesson.title)}
                          className="p-2 rounded-xl text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] hover:bg-[#E31B23]/10 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {isExamModalOpen && selectedCourse && (
        <ExamBuilderModal
          accessToken={accessToken}
          courseId={selectedCourse.id}
          initialExam={
            stagedExam || {
              id: `exam_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              courseId: selectedCourse.id,
              title: lessonTitle.trim() ? `امتحان: ${lessonTitle.trim()}` : 'امتحان على الدرس',
              order: 1,
              durationMinutes: 20,
              passingPercentage: 60,
              maxAttempts: 1,
              isPublished: true,
              questions: [],
              createdAt: new Date().toISOString(),
            }
          }
          onSave={(saved) => {
            setStagedExam(saved);
            setIsExamModalOpen(false);
          }}
          onClose={() => setIsExamModalOpen(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
