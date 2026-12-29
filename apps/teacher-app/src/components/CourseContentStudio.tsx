import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Award,
  CheckCircle2,
  Edit3,
  FileText,
  Film,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteMuxVideo,
  fetchMuxDualStatus,
  saveCoursesToServer,
  switchMuxAccount,
  uploadPdfFileToServer,
  uploadVideoToMux,
} from '../lib/api';
import { reorderList } from '../utils/teacherHelpers';
import { ExamBuilderModal } from './ExamBuilderModal';
import type {
  Course,
  CourseExam,
  CourseLesson,
  LessonPdf,
  LessonVideo,
  MuxStatusSnapshot,
} from '../types';

interface CourseContentStudioProps {
  accessToken: string;
  course: Course;
  muxStatus?: MuxStatusSnapshot | null;
  onMuxStatusChange?: (status: MuxStatusSnapshot) => void;
  onCourseSaved: (updatedCourse: Course) => void;
  onBack: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type ExamTarget =
  | { scope: 'course'; index?: number; exam: CourseExam }
  | { scope: 'lesson'; lessonId: string; index?: number; exam: CourseExam }
  | { scope: 'video_quiz'; lessonId: string; videoId: string; exam: CourseExam };

export const CourseContentStudio: React.FC<CourseContentStudioProps> = ({
  accessToken,
  course,
  muxStatus: cachedMuxStatus,
  onMuxStatusChange,
  onCourseSaved,
  onBack,
  onNotify,
}) => {
  const [draft, setDraft] = useState<Course>(() => ({
    ...course,
    lessons: Array.isArray(course.lessons) ? course.lessons : [],
    exams: Array.isArray(course.exams) ? course.exams : [],
  }));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string>(
    course.lessons?.[0]?.id || ''
  );

  // Add lesson
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [editingLessonTitle, setEditingLessonTitle] = useState('');

  // Mux status + Video upload state
  const [muxStatus, setMuxStatus] = useState<MuxStatusSnapshot | null>(cachedMuxStatus || null);
  const [videoMode, setVideoMode] = useState<'mux' | 'url'>('mux');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDuration, setVideoDuration] = useState('');
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoSourceType, setVideoSourceType] = useState<LessonVideo['sourceType']>('url');
  const [uploadingVideoPct, setUploadingVideoPct] = useState<number | null>(null);
  const [uploadStage, setUploadStage] = useState<'uploading' | 'processing' | 'ready' | null>(null);

  // PDF upload state
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfUrlInput, setPdfUrlInput] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // Exam builder
  const [examTarget, setExamTarget] = useState<ExamTarget | null>(null);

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

  const draftRef = React.useRef<Course>(draft);
  draftRef.current = draft;

  const persistCourse = async (courseToSave: Course, customSuccessMsg?: string) => {
    setSaving(true);
    try {
      const normalized: Course = {
        ...courseToSave,
        updatedAt: new Date().toISOString(),
      };
      const res = await saveCoursesToServer([normalized], accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر حفظ تعديلات الكورس في الخادم.', true);
        return false;
      }
      onCourseSaved(normalized);
      setDirty(false);
      onNotify(customSuccessMsg || 'تم حفظ التعديلات في السيرفر بنجاح.');
      return true;
    } finally {
      setSaving(false);
    }
  };

  const commitCourseUpdate = (updater: (prev: Course) => Course, customSuccessMsg?: string) => {
    const nextCourse: Course = {
      ...updater(draftRef.current),
      updatedAt: new Date().toISOString(),
    };
    draftRef.current = nextCourse;
    setDraft(nextCourse);
    setDirty(true);
    onCourseSaved(nextCourse);
    void persistCourse(nextCourse, customSuccessMsg);
  };

  const activeLesson =
    (draft.lessons || []).find((l) => l.id === selectedLessonId) ||
    draft.lessons?.[0] ||
    null;

  const handleAddLesson = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLessonTitle.trim()) return;
    const created: CourseLesson = {
      id: `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: newLessonTitle.trim(),
      order: (draftRef.current.lessons || []).length + 1,
      videos: [],
      pdfs: [],
      exams: [],
    };
    commitCourseUpdate(
      (prev) => ({
        ...prev,
        lessons: [...(prev.lessons || []), created],
      }),
      `تمت إضافة درس "${created.title}" وحفظه في السيرفر.`
    );
    setSelectedLessonId(created.id);
    setNewLessonTitle('');
  };

  const handleDeleteLesson = (lessonId: string) => {
    const nextLessons = (draftRef.current.lessons || [])
      .filter((l) => l.id !== lessonId)
      .map((l, idx) => ({ ...l, order: idx + 1 }));
    commitCourseUpdate(
      (prev) => ({ ...prev, lessons: nextLessons }),
      'تم حذف الدرس وحفظ التعديلات.'
    );
    if (selectedLessonId === lessonId) {
      setSelectedLessonId(nextLessons[0]?.id || '');
    }
  };

  const handleSaveLessonTitle = (lessonId: string) => {
    if (!editingLessonTitle.trim()) return;
    commitCourseUpdate(
      (prev) => ({
        ...prev,
        lessons: (prev.lessons || []).map((l) =>
          l.id === lessonId ? { ...l, title: editingLessonTitle.trim() } : l
        ),
      }),
      'تم تعديل اسم الدرس وحفظه.'
    );
    setEditingLessonId(null);
  };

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

  const handleMuxVideoUpload = async (file: File) => {
    if (!activeLesson) {
      onNotify('أضيفي درساً أو اختاري درساً أولاً.', true);
      return;
    }
    const cleanTitle = videoTitle.trim() || file.name.replace(/\.[^.]+$/, '') || 'شرح الدرس';
    setUploadingVideoPct(0);
    setUploadStage('uploading');
    try {
      const result = await uploadVideoToMux({
        courseId: draft.id,
        title: cleanTitle,
        file,
        token: accessToken,
        onProgress: (pct, stage) => {
          setUploadingVideoPct(pct);
          setUploadStage(stage);
        },
      });
      if (!result.ok || !result.playbackId) {
        onNotify(result.error || 'فشل رفع الفيديو على سيرفر الفيديو.', true);
        return;
      }

      const newVideo: LessonVideo = {
        id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        title: cleanTitle,
        url: result.url || `https://stream.mux.com/${result.playbackId}.m3u8`,
        duration: videoDuration.trim() || undefined,
        order: (activeLesson.videos || []).length + 1,
        sourceType: 'mux',
        muxPlaybackId: result.playbackId,
        muxAssetId: result.assetId,
        vcdnStatus: 'ready',
      };

      const nextCourse: Course = {
        ...draft,
        lessons: (draft.lessons || []).map((l) =>
          l.id === activeLesson.id ? { ...l, videos: [...(l.videos || []), newVideo] } : l
        ),
      };
      setDraft(nextCourse);
      setVideoTitle('');
      setVideoDuration('');
      await persistCourse(nextCourse);
    } catch (err: any) {
      onNotify(err?.message || 'حدث خطأ أثناء رفع الفيديو.', true);
    } finally {
      setUploadingVideoPct(null);
      setUploadStage(null);
    }
  };

  const handleAddExternalVideo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLesson || !videoTitle.trim() || !videoUrlInput.trim()) return;
    const newVideo: LessonVideo = {
      id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: videoTitle.trim(),
      url: videoUrlInput.trim(),
      originalUrl: videoUrlInput.trim(),
      duration: videoDuration.trim() || undefined,
      order: (activeLesson.videos || []).length + 1,
      sourceType: videoSourceType || 'url',
    };
    commitCourseUpdate(
      (prev) => ({
        ...prev,
        lessons: (prev.lessons || []).map((l) =>
          l.id === activeLesson.id ? { ...l, videos: [...(l.videos || []), newVideo] } : l
        ),
      }),
      'تم إضافة الفيديو وحفظه في السيرفر.'
    );
    setVideoTitle('');
    setVideoDuration('');
    setVideoUrlInput('');
  };

  const handleDeleteVideo = async (lessonId: string, video: LessonVideo) => {
    if (video.muxAssetId || video.muxPlaybackId) {
      await deleteMuxVideo(
        {
          courseId: draft.id,
          videoId: video.id,
          assetId: video.muxAssetId,
          playbackId: video.muxPlaybackId,
          url: video.url,
        },
        accessToken
      ).catch(() => {});
    }
    commitCourseUpdate(
      (prev) => ({
        ...prev,
        lessons: (prev.lessons || []).map((l) =>
          l.id === lessonId
            ? { ...l, videos: (l.videos || []).filter((v) => v.id !== video.id) }
            : l
        ),
      }),
      'تم حذف الفيديو وحفظ التحديث.'
    );
  };

  const handleUploadPdf = async (file: File) => {
    if (!activeLesson) return;
    setUploadingPdf(true);
    try {
      const res = await uploadPdfFileToServer(file, accessToken);
      if (!res.ok || !res.data?.fileUrl) {
        onNotify(res.data?.error || 'تعذر رفع ملف الـ PDF. يمكنك لصق رابط مباشر بدلاً منه.', true);
        return;
      }
      const newPdf: LessonPdf = {
        id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        title: pdfTitle.trim() || file.name.replace(/\.pdf$/i, '') || 'ملزمة الدرس',
        fileUrl: res.data.fileUrl,
        order: (activeLesson.pdfs || []).length + 1,
      };
      commitCourseUpdate(
        (prev) => ({
          ...prev,
          lessons: (prev.lessons || []).map((l) =>
            l.id === activeLesson.id ? { ...l, pdfs: [...(l.pdfs || []), newPdf] } : l
          ),
        }),
        'تم رفع ملف الـ PDF وحفظه في السيرفر.'
      );
      setPdfTitle('');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleAddPdfUrl = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (!activeLesson || !pdfTitle.trim() || !pdfUrlInput.trim()) return;
    const newPdf: LessonPdf = {
      id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: pdfTitle.trim(),
      fileUrl: pdfUrlInput.trim(),
      order: (activeLesson.pdfs || []).length + 1,
    };
    commitCourseUpdate(
      (prev) => ({
        ...prev,
        lessons: (prev.lessons || []).map((l) =>
          l.id === activeLesson.id ? { ...l, pdfs: [...(l.pdfs || []), newPdf] } : l
        ),
      }),
      'تم إضافة ملف الـ PDF وحفظه في السيرفر.'
    );
    setPdfTitle('');
    setPdfUrlInput('');
  };

  const createEmptyExam = (titleDefault: string): CourseExam => ({
    id: `exam_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    courseId: draft.id,
    title: titleDefault,
    order: 1,
    durationMinutes: 20,
    passingPercentage: 60,
    maxAttempts: 1,
    isPublished: true,
    questions: [],
    createdAt: new Date().toISOString(),
  });

  const handleExamSaved = (savedExam: CourseExam) => {
    if (!examTarget) return;
    if (examTarget.scope === 'course') {
      commitCourseUpdate((prev) => {
        const list = [...(prev.exams || [])];
        if (typeof examTarget.index === 'number') list[examTarget.index] = savedExam;
        else list.push({ ...savedExam, order: list.length + 1 });
        return { ...prev, exams: list };
      }, 'تم حفظ الامتحان الشامل في السيرفر بنجاح.');
    } else if (examTarget.scope === 'lesson') {
      commitCourseUpdate((prev) => ({
        ...prev,
        lessons: (prev.lessons || []).map((l) => {
          if (l.id !== examTarget.lessonId) return l;
          const list = [...(l.exams || [])];
          if (typeof examTarget.index === 'number') list[examTarget.index] = savedExam;
          else list.push({ ...savedExam, order: list.length + 1 });
          return { ...l, exams: list };
        }),
      }), 'تم حفظ امتحان الدرس في السيرفر بنجاح.');
    } else if (examTarget.scope === 'video_quiz') {
      commitCourseUpdate((prev) => ({
        ...prev,
        lessons: (prev.lessons || []).map((l) => {
          if (l.id !== examTarget.lessonId) return l;
          return {
            ...l,
            videos: (l.videos || []).map((v) =>
              v.id === examTarget.videoId ? { ...v, quiz: savedExam, quizId: savedExam.id } : v
            ),
          };
        }),
      }), 'تم حفظ كويز الفيديو في السيرفر بنجاح.');
    }
    setExamTarget(null);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="sticky top-[74px] z-20 bg-white/95 dark:bg-[#16161A]/95 backdrop-blur-md border border-slate-200 dark:border-neutral-800 rounded-[24px] p-4 shadow-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-800 text-[#151515] dark:text-neutral-200 cursor-pointer"
            title="العودة لقائمة الكورسات"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-base font-black text-[#151515] dark:text-white">{draft.title}</h1>
            <p className="text-[11px] text-[#52525B] dark:text-neutral-400 font-bold">
              {draft.schoolYear} · {(draft.lessons || []).length} درس · {(draft.exams || []).length} امتحان عام
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {muxStatus && (
            <div className="flex items-center gap-1.5 bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 rounded-xl px-3 py-1.5 text-[11px]">
              <span className="text-[#52525B] dark:text-neutral-400">حساب الفيديو النشط:</span>
              <span className="font-black text-[#151515] dark:text-white">حساب #{muxStatus.muxActiveAccount}</span>
              <button
                type="button"
                onClick={() => void handleSwitchMux(muxStatus.muxActiveAccount === 1 ? 2 : 1)}
                className="text-[#E31B23] font-bold hover:underline mr-1 cursor-pointer"
              >
                تبديل إلى #{muxStatus.muxActiveAccount === 1 ? 2 : 1}
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void persistCourse(draft)}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
              dirty
                ? 'bg-[#E31B23] hover:bg-[#B5121B] text-white shadow-md shadow-[#E31B23]/25'
                : 'bg-emerald-50 border border-emerald-200 text-emerald-700 dark:bg-emerald-600/20 dark:border-emerald-600/40 dark:text-emerald-300'
            }`}
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'جارٍ الحفظ...' : dirty ? 'حفظ التعديلات في السيرفر *' : 'محفوظ على السيرفر'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Sidebar: Lessons & Course-level Exams */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-4 space-y-3 shadow-xs">
            <h2 className="text-sm font-black text-[#151515] dark:text-white">
              دروس الكورس ({(draft.lessons || []).length})
            </h2>

            <form onSubmit={handleAddLesson} className="flex gap-2">
              <input
                value={newLessonTitle}
                onChange={(e) => setNewLessonTitle(e.target.value)}
                placeholder="اسم الدرس الجديد..."
                className="flex-1 px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة</span>
              </button>
            </form>

            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {(draft.lessons || []).map((lesson, idx) => {
                const isSelected = activeLesson?.id === lesson.id;
                return (
                  <div
                    key={lesson.id}
                    className={`p-3 rounded-2xl border transition-colors ${
                      isSelected
                        ? 'border-[#E31B23] bg-[#E31B23]/10'
                        : 'border-[#E4E4E7] dark:border-neutral-800 bg-[#F3F4F6] dark:bg-[#0D0D0F]'
                    }`}
                  >
                    {editingLessonId === lesson.id ? (
                      <div className="flex gap-1.5">
                        <input
                          value={editingLessonTitle}
                          onChange={(e) => setEditingLessonTitle(e.target.value)}
                          className="flex-1 px-2 py-1 rounded bg-white dark:bg-[#16161A] border border-slate-300 dark:border-neutral-700 text-xs text-[#151515] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveLessonTitle(lesson.id)}
                          className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                        >
                          حفظ
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedLessonId(lesson.id)}
                          className="flex-1 text-right min-w-0 cursor-pointer"
                        >
                          <div className="text-xs font-black text-[#151515] dark:text-white truncate">
                            {idx + 1}. {lesson.title}
                          </div>
                          <div className="text-[11px] text-[#52525B] dark:text-neutral-400 mt-0.5 tabular-nums">
                            {lesson.videos?.length || 0} فيديو · {lesson.pdfs?.length || 0} PDF ·{' '}
                            {lesson.exams?.length || 0} امتحان
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label="تحريك لأعلى"
                            onClick={() =>
                              commitCourseUpdate((prev) => ({
                                ...prev,
                                lessons: reorderList(prev.lessons || [], idx, 'up'),
                              }))
                            }
                            className="p-1 text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="تحريك لأسفل"
                            onClick={() =>
                              commitCourseUpdate((prev) => ({
                                ...prev,
                                lessons: reorderList(prev.lessons || [], idx, 'down'),
                              }))
                            }
                            className="p-1 text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="تعديل اسم الدرس"
                            onClick={() => {
                              setEditingLessonId(lesson.id);
                              setEditingLessonTitle(lesson.title);
                            }}
                            className="p-1 text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`حذف ${lesson.title}`}
                            onClick={() => handleDeleteLesson(lesson.id)}
                            className="p-1 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-[#151515] dark:text-white">
                امتحانات شاملة على الكورس ({(draft.exams || []).length})
              </h2>
              <button
                type="button"
                onClick={() =>
                  setExamTarget({
                    scope: 'course',
                    exam: createEmptyExam('امتحان شامل جديد'),
                  })
                }
                className="px-2.5 py-1.5 rounded-xl bg-[#E31B23] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>امتحان جديد</span>
              </button>
            </div>
            <div className="space-y-2">
              {(draft.exams || []).map((ex, idx) => (
                <div
                  key={ex.id}
                  className="p-3 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#151515] dark:text-white truncate">{ex.title}</p>
                    <p className="text-[11px] text-[#52525B] dark:text-neutral-400 tabular-nums">
                      {ex.questions?.length || 0} سؤال · {ex.durationMinutes} دقيقة
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExamTarget({ scope: 'course', index: idx, exam: ex })}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-[#151515] dark:text-neutral-200 font-bold cursor-pointer"
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitCourseUpdate(
                          (prev) => ({
                            ...prev,
                            exams: (prev.exams || []).filter((_, i) => i !== idx),
                          }),
                          'تم حذف الامتحان وحفظ التحديث.'
                        )
                      }
                      className="p-1.5 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {(draft.exams || []).length === 0 && (
                <p className="text-xs text-[#52525B] dark:text-neutral-500">لا توجد امتحانات شاملة على الكورس بعد.</p>
              )}
            </div>
          </div>
        </div>

        {/* Main Workspace for Selected Lesson */}
        <div className="lg:col-span-8 space-y-5">
          {!activeLesson ? (
            <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-10 text-center space-y-2 shadow-xs">
              <p className="text-sm font-bold text-[#151515] dark:text-neutral-300">أضيفي درساً من القائمة الجانبية للبدء</p>
              <p className="text-xs text-[#52525B] dark:text-neutral-500">
                يمكنك بعدها رفع الفيديوهات، إرفاق مذكرات PDF، وإضافة امتحانات أو كويزات لكل درس.
              </p>
            </div>
          ) : (
            <>
              {/* Videos Section */}
              <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-neutral-800 pb-3">
                  <h2 className="text-sm font-black text-[#151515] dark:text-white flex items-center gap-2">
                    <Film className="w-4 h-4 text-[#E31B23]" />
                    <span>فيديوهات درس: {activeLesson.title}</span>
                  </h2>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs">
                    <button
                      type="button"
                      onClick={() => setVideoMode('mux')}
                      className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                        videoMode === 'mux' ? 'bg-[#E31B23] text-white' : 'text-[#52525B] dark:text-neutral-400'
                      }`}
                    >
                      رفع على سيرفر الفيديو
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoMode('url')}
                      className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                        videoMode === 'url' ? 'bg-[#E31B23] text-white' : 'text-[#52525B] dark:text-neutral-400'
                      }`}
                    >
                      رابط خارجي / لايف
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder="عنوان الفيديو (مثال: الجزء الأول - الشرح)"
                    className="px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                  <input
                    value={videoDuration}
                    onChange={(e) => setVideoDuration(e.target.value)}
                    placeholder="المدة (مثال: 45 دقيقة)"
                    className="px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>

                {videoMode === 'mux' ? (
                  <div className="p-4 rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-dashed border-slate-300 dark:border-neutral-700 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#52525B] dark:text-neutral-300 font-bold">
                      {uploadingVideoPct !== null ? (
                        <div className="space-y-1">
                          <span className="font-bold text-[#151515] dark:text-white">
                            {uploadStage === 'processing'
                              ? 'جارٍ معالجة الفيديو وتجهيز البث الآمن على سيرفر الفيديو...'
                              : `جارٍ رفع الفيديو... ${uploadingVideoPct}%`}
                          </span>
                          <div className="w-64 h-2 bg-slate-200 dark:bg-neutral-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#E31B23] transition-all"
                              style={{ width: `${uploadingVideoPct}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span>اختاري ملف الفيديو (MP4 / MOV / MKV) للرفع المباشر على سيرفر الفيديو</span>
                      )}
                    </div>
                    <label className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-4 h-4" />
                      <span>{uploadingVideoPct !== null ? 'جارٍ الرفع...' : 'اختيار ورفع فيديو'}</span>
                      <input
                        type="file"
                        accept="video/*"
                        disabled={uploadingVideoPct !== null}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleMuxVideoUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                ) : (
                  <form onSubmit={handleAddExternalVideo} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <select
                      value={videoSourceType || 'url'}
                      onChange={(e) => setVideoSourceType(e.target.value as LessonVideo['sourceType'])}
                      className="px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                    >
                      <option value="url">رابط مباشر / يوتيوب / درايف</option>
                      <option value="mux">رابط فيديو مباشر (.m3u8)</option>
                      <option value="agora">قناة بث مباشر</option>
                    </select>
                    <input
                      required
                      value={videoUrlInput}
                      onChange={(e) => setVideoUrlInput(e.target.value)}
                      placeholder="https://... أو اسم القناة"
                      dir="ltr"
                      className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                    />
                    <button
                      type="submit"
                      className="py-2 px-4 rounded-xl bg-[#E31B23] text-white text-xs font-black cursor-pointer"
                    >
                      إضافة الفيديو
                    </button>
                  </form>
                )}

                <div className="space-y-2">
                  {(activeLesson.videos || []).map((v, vIdx) => (
                    <div
                      key={v.id}
                      className="p-3 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#151515] dark:text-white flex items-center gap-2">
                          <span>{vIdx + 1}. {v.title}</span>
                          {v.muxPlaybackId && (
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-0.5">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Mux جاهز
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#52525B] dark:text-neutral-400 truncate mt-0.5" dir="ltr">
                          {v.duration ? `${v.duration} · ` : ''}{v.muxPlaybackId || v.url || '—'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setExamTarget({
                              scope: 'video_quiz',
                              lessonId: activeLesson.id,
                              videoId: v.id,
                              exam: v.quiz || createEmptyExam(`كويز: ${v.title}`),
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 dark:bg-neutral-900 dark:hover:bg-neutral-800 dark:border-neutral-800 dark:text-amber-300 text-[11px] font-bold cursor-pointer"
                        >
                          {v.quiz ? `تعديل الكويز (${v.quiz.questions?.length || 0})` : '+ كويز تحت الفيديو'}
                        </button>
                        <button
                          type="button"
                          aria-label={`حذف فيديو ${v.title}`}
                          onClick={() => void handleDeleteVideo(activeLesson.id, v)}
                          className="p-1.5 rounded-lg text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {(activeLesson.videos || []).length === 0 && (
                    <p className="text-xs text-[#52525B] dark:text-neutral-500">لا توجد فيديوهات داخل هذا الدرس بعد.</p>
                  )}
                </div>
              </div>

              {/* PDFs Section */}
              <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 space-y-4 shadow-xs">
                <h2 className="text-sm font-black text-[#151515] dark:text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>مذكرات وملفات PDF</span>
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <input
                    value={pdfTitle}
                    onChange={(e) => setPdfTitle(e.target.value)}
                    placeholder="عنوان الملزمة (مثال: ملخص الدرس)"
                    className="px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                  <input
                    value={pdfUrlInput}
                    onChange={(e) => setPdfUrlInput(e.target.value)}
                    placeholder="رابط PDF مباشر (اختياري)"
                    dir="ltr"
                    className="px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={(e) => handleAddPdfUrl(e)}
                    className="py-2 px-3 rounded-xl bg-[#151515] hover:bg-[#27272A] dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-[#151515] dark:border-neutral-700 text-xs font-bold text-white cursor-pointer"
                  >
                    إضافة بالرابط
                  </button>
                  <label className="py-2 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingPdf ? 'جارٍ الرفع...' : 'رفع ملف PDF'}</span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      disabled={uploadingPdf}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadPdf(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  {(activeLesson.pdfs || []).map((pdf) => (
                    <div
                      key={pdf.id}
                      className="p-3 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#151515] dark:text-white truncate">{pdf.title}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400 truncate" dir="ltr">{pdf.fileUrl}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          commitCourseUpdate(
                            (prev) => ({
                              ...prev,
                              lessons: (prev.lessons || []).map((l) =>
                                l.id === activeLesson.id
                                  ? { ...l, pdfs: (l.pdfs || []).filter((p) => p.id !== pdf.id) }
                                  : l
                              ),
                            }),
                            'تم حذف ملف الـ PDF.'
                          )
                        }
                        className="p-1.5 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  {(activeLesson.pdfs || []).length === 0 && (
                    <p className="text-xs text-[#52525B] dark:text-neutral-500">لا توجد ملفات PDF مرفقة بهذا الدرس.</p>
                  )}
                </div>
              </div>

              {/* Lesson Exams Section */}
              <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 space-y-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-[#151515] dark:text-white flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-500" />
                    <span>امتحانات وواجبات الدرس ({(activeLesson.exams || []).length})</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      setExamTarget({
                        scope: 'lesson',
                        lessonId: activeLesson.id,
                        exam: createEmptyExam(`امتحان: ${activeLesson.title}`),
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة امتحان للدرس</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {(activeLesson.exams || []).map((ex, idx) => (
                    <div
                      key={ex.id}
                      className="p-3 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#151515] dark:text-white">{ex.title}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400 tabular-nums">
                          {ex.questions?.length || 0} سؤال · {ex.durationMinutes} دقيقة · نجاح {ex.passingPercentage}%
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExamTarget({
                              scope: 'lesson',
                              lessonId: activeLesson.id,
                              index: idx,
                              exam: ex,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-[#151515] dark:text-neutral-200 font-bold cursor-pointer"
                        >
                          تعديل الأسئلة
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitCourseUpdate(
                              (prev) => ({
                                ...prev,
                                lessons: (prev.lessons || []).map((l) =>
                                  l.id === activeLesson.id
                                    ? { ...l, exams: (l.exams || []).filter((_, i) => i !== idx) }
                                    : l
                                ),
                              }),
                              'تم حذف امتحان الدرس.'
                            )
                          }
                          className="p-1.5 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {(activeLesson.exams || []).length === 0 && (
                    <p className="text-xs text-[#52525B] dark:text-neutral-500">لا توجد امتحانات داخل هذا الدرس بعد.</p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {examTarget && (
        <ExamBuilderModal
          accessToken={accessToken}
          courseId={draft.id}
          initialExam={examTarget.exam}
          onSave={handleExamSaved}
          onClose={() => setExamTarget(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
