import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Edit3,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { deleteCourseFromServer, saveCoursesToServer, uploadImageToServer } from '../lib/api';
import { computeDiscountPercentage } from '../utils/teacherHelpers';
import { EMPTY_COURSE_STEPS_LABEL } from '../utils/lessonProgress';
import courseCoverFallback from '../assets/course_cover_fallback.jpg';
import type { Course, StaffProfile } from '../types';

interface CoursesTabProps {
  profile: StaffProfile;
  accessToken: string;
  courses: Course[];
  onCoursesChange: (nextCourses: Course[]) => void;
  onOpenStudio: (courseId: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  initialOpenNew?: boolean;
  onConsumeInitialNew?: () => void;
}

const SCHOOL_YEAR_OPTIONS = [
  'الصف الأول الثانوي',
  'الصف الثاني الثانوي',
  'الصف الثالث الثانوي',
];

const DIVISION_OPTIONS = [
  'عام لجميع الشعب',
  'شعبة أدبي',
  'شعبة علمي علوم',
  'شعبة علمي رياضة',
];

export const CoursesTab: React.FC<CoursesTabProps> = ({
  profile,
  accessToken,
  courses,
  onCoursesChange,
  onOpenStudio,
  onNotify,
  initialOpenNew,
  onConsumeInitialNew,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [editingCourse, setEditingCourse] = useState<Partial<Course> | null>(() =>
    initialOpenNew
      ? {
          title: '',
          description: '',
          schoolYear: 'الصف الأول الثانوي',
          division: 'عام لجميع الشعب',
          subject: profile.subject || 'الفلسفة والمنطق',
          instructor: profile.name || 'أ/ سوزان كريم فهمي',
          instructorId: profile.id,
          price: 0,
          originalPrice: 0,
          coverImage: '',
          branch: 'both',
          deliveryMode: 'recorded',
          courseType: 'integrated',
          isPublished: true,
          requireSequentialLessons: false,
        }
      : null
  );
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  React.useEffect(() => {
    if (initialOpenNew) {
      openCreateModal();
      onConsumeInitialNew?.();
    }
  }, [initialOpenNew]);

  const openCreateModal = () => {
    setEditingCourse({
      title: '',
      description: '',
      schoolYear: 'الصف الأول الثانوي',
      division: 'عام لجميع الشعب',
      subject: profile.subject || 'الفلسفة والمنطق',
      instructor: profile.name || 'أ/ سوزان كريم فهمي',
      instructorId: profile.id,
      price: 0,
      originalPrice: 0,
      coverImage: '',
      branch: 'both',
      deliveryMode: 'recorded',
      courseType: 'integrated',
      isPublished: true,
      requireSequentialLessons: false,
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (statusFilter === 'published' && c.isPublished === false) return false;
      if (statusFilter === 'draft' && c.isPublished !== false) return false;
      if (!q) return true;
      return (
        String(c.title || '').toLowerCase().includes(q) ||
        String(c.subject || '').toLowerCase().includes(q) ||
        String(c.schoolYear || '').toLowerCase().includes(q)
      );
    });
  }, [courses, search, statusFilter]);

  const handleCoverUpload = async (file: File) => {
    setUploadingCover(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
        reader.readAsDataURL(file);
      });
      const up = await uploadImageToServer(dataUrl, 'course_covers', accessToken);
      if (up.ok && up.data?.url) {
        setEditingCourse((prev) => (prev ? { ...prev, coverImage: up.data.url } : prev));
        onNotify('تم رفع صورة الكورس بنجاح.');
      } else {
        setEditingCourse((prev) => (prev ? { ...prev, coverImage: dataUrl } : prev));
        onNotify('تم إرفاق الصورة محلياً داخل بيانات الكورس.');
      }
    } catch {
      onNotify('فشل تحميل ملف الصورة.', true);
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCourse || !String(editingCourse.title || '').trim()) return;
    setSaving(true);
    try {
      const isNew = !editingCourse.id;
      const nowIso = new Date().toISOString();
      const priceNum = Math.max(0, Number(editingCourse.price) || 0);
      const origNum = Math.max(0, Number(editingCourse.originalPrice) || 0);
      const discountPercentage = computeDiscountPercentage(priceNum, origNum);

      const targetCourse: Course = {
        id: editingCourse.id || `course_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: String(editingCourse.title || '').trim(),
        description: String(editingCourse.description || '').trim(),
        schoolYear: String(editingCourse.schoolYear || 'الصف الأول الثانوي'),
        division: String(editingCourse.division || 'عام لجميع الشعب'),
        subject: String(editingCourse.subject || profile.subject || 'الفلسفة والمنطق'),
        instructor: String(editingCourse.instructor || profile.name || 'أ/ سوزان كريم فهمي'),
        instructorId: editingCourse.instructorId || profile.id,
        teacherName: String(editingCourse.instructor || profile.name || 'أ/ سوزان كريم فهمي'),
        teacherSubject: String(editingCourse.subject || profile.subject || 'الفلسفة والمنطق'),
        coverImage: String(editingCourse.coverImage || '').trim(),
        price: priceNum,
        ...(origNum > priceNum ? { originalPrice: origNum, discountPercentage } : {}),
        priceCurrency: 'ج.م',
        branch: (editingCourse.branch as Course['branch']) || 'both',
        deliveryMode: editingCourse.deliveryMode || 'recorded',
        courseType: editingCourse.courseType || 'integrated',
        isPublished: editingCourse.isPublished !== false,
        requireSequentialLessons: Boolean(editingCourse.requireSequentialLessons),
        lessons: Array.isArray(editingCourse.lessons) ? editingCourse.lessons : [],
        exams: Array.isArray(editingCourse.exams) ? editingCourse.exams : [],
        createdAt: editingCourse.createdAt || nowIso,
        updatedAt: nowIso,
      };

      const res = await saveCoursesToServer([targetCourse], accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'فشل حفظ الكورس على الخادم.', true);
        return;
      }

      const nextList = isNew
        ? [targetCourse, ...courses]
        : courses.map((c) => (c.id === targetCourse.id ? targetCourse : c));
      onCoursesChange(nextList);
      setEditingCourse(null);
      onNotify(isNew ? 'تم إنشاء الكورس وحفظه بنجاح.' : 'تم تحديث بيانات الكورس بنجاح.');
      if (isNew) {
        onOpenStudio(targetCourse.id);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    setSaving(true);
    try {
      const res = await deleteCourseFromServer(courseId, accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر حذف الكورس.', true);
        return;
      }
      onCoursesChange(courses.filter((c) => c.id !== courseId));
      setConfirmDeleteId(null);
      onNotify('تم حذف الكورس ومحتوياته بنجاح.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
            إدارة الكورسات ({courses.length})
          </h1>
          <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
            إنشاء وتعديل الكورسات، إدارة الدروس، رفع فيديوهات Mux وملفات PDF، وبناء الامتحانات
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-[#E31B23]/20 cursor-pointer whitespace-nowrap shrink-0 transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة كورس جديد</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-3.5 shadow-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#52525B] dark:text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم الكورس أو المادة أو الصف..."
            className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white focus:outline-none focus:border-[#E31B23]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800">
          {[
            { id: 'all', label: 'الكل' },
            { id: 'published', label: 'منشور' },
            { id: 'draft', label: 'مسودة' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id as 'all' | 'published' | 'draft')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                statusFilter === opt.id
                  ? 'bg-[#E31B23] text-white shadow-xs'
                  : 'text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-10 text-center space-y-3 shadow-xs">
          <BookOpen className="w-8 h-8 text-[#52525B] dark:text-neutral-500 mx-auto" />
          <p className="text-sm font-bold text-[#151515] dark:text-neutral-300">لا توجد كورسات مطابقة</p>
          <p className="text-xs text-[#52525B] dark:text-neutral-500">جرّب مسح نص البحث أو أنشئ كورساً جديداً.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filtered.map((course) => {
            const lessons = Array.isArray(course.lessons) ? course.lessons : [];
            const videosCount = lessons.reduce((s, l) => s + (l.videos?.length || 0), 0);
            const pdfsCount = lessons.reduce((s, l) => s + (l.pdfs?.length || 0), 0);
            const examsCount =
              (course.exams?.length || 0) +
              lessons.reduce(
                (s, l) =>
                  s +
                  (l.exams?.length || 0) +
                  (l.videos || []).filter((v) => Boolean(v.quiz)).length,
                0
              );
            const totalSteps = videosCount + pdfsCount + examsCount;

            return (
              <div
                key={course.id}
                className="p-5 rounded-[28px] bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 shadow-xs hover:border-[#E31B23] transition-all flex flex-col justify-between group space-y-4"
              >
                <div className="space-y-3">
                  <div className="h-44 rounded-2xl bg-slate-100 dark:bg-[#0D0D0F] relative overflow-hidden">
                    <img
                      src={course.coverImage || courseCoverFallback}
                      alt={course.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== courseCoverFallback) {
                          e.currentTarget.src = courseCoverFallback;
                        }
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <span className="absolute top-2.5 right-2.5 px-3 py-1 rounded-full text-[10px] font-black bg-[#151515]/85 text-white backdrop-blur-xs">
                      {course.schoolYear}
                    </span>
                    <span
                      className={`absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[10px] font-black shadow-xs ${
                        course.isPublished === false
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-emerald-500 text-white'
                      }`}
                    >
                      {course.isPublished === false ? 'مسودة' : 'منشور للطلاب'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm sm:text-base font-black text-[#151515] dark:text-white line-clamp-1">
                        {course.title}
                      </h3>
                      <span className="text-xs font-black text-[#E31B23] font-mono-num shrink-0">
                        {Number(course.price) > 0 ? `${course.price} ج.م` : 'مجاني'}
                      </span>
                    </div>
                    <p className="text-xs text-[#52525B] dark:text-neutral-400 font-bold">
                      {course.subject || 'الفلسفة والمنطق'} · {course.deliveryMode === 'live' ? 'بث مباشر' : 'مسجل'}
                    </p>
                    <p className="text-xs text-[#151515] dark:text-neutral-300 font-bold tabular-nums">
                      {totalSteps === 0
                        ? EMPTY_COURSE_STEPS_LABEL
                        : `${lessons.length} درس · ${videosCount} فيديو · ${pdfsCount} ملف · ${examsCount} امتحان`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenStudio(course.id)}
                    className="w-full py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>إدارة الدروس والفيديوهات والامتحانات</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingCourse(course)}
                      className="flex-1 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-800 text-xs font-bold text-[#151515] dark:text-neutral-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل البيانات</span>
                    </button>
                    {confirmDeleteId === course.id ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteCourse(course.id)}
                        className="px-3 py-2 rounded-xl bg-[#E31B23] text-white text-xs font-black cursor-pointer"
                      >
                        تأكيد الحذف
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`حذف ${course.title}`}
                        onClick={() => setConfirmDeleteId(course.id)}
                        className="p-2 rounded-xl bg-[#F3F4F6] hover:bg-[#E31B23]/15 dark:bg-[#0D0D0F] dark:hover:bg-[#E31B23]/15 border border-[#E4E4E7] dark:border-neutral-800 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 space-y-5 my-8 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-neutral-800 pb-3">
              <h2 className="text-base font-black text-[#151515] dark:text-white">
                {editingCourse.id ? 'تعديل بيانات الكورس' : 'إنشاء كورس جديد'}
              </h2>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setEditingCourse(null)}
                className="p-1.5 rounded-lg text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCourse} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">اسم الكورس *</label>
                  <input
                    required
                    value={editingCourse.title || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, title: e.target.value })}
                    placeholder="مثال: مراجعة الفلسفة والمنطق - الباب الأول"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">الصف الدراسي</label>
                  <select
                    value={editingCourse.schoolYear || 'الصف الأول الثانوي'}
                    onChange={(e) => setEditingCourse({ ...editingCourse, schoolYear: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  >
                    {SCHOOL_YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">الشعبة</label>
                  <select
                    value={editingCourse.division || 'عام لجميع الشعب'}
                    onChange={(e) => setEditingCourse({ ...editingCourse, division: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  >
                    {DIVISION_OPTIONS.map((div) => (
                      <option key={div} value={div}>{div}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">المادة</label>
                  <input
                    value={editingCourse.subject || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, subject: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">نظام الحصص</label>
                  <select
                    value={editingCourse.deliveryMode || 'recorded'}
                    onChange={(e) =>
                      setEditingCourse({ ...editingCourse, deliveryMode: e.target.value as 'recorded' | 'live' })
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  >
                    <option value="recorded">مسجل (فيديوهات + ملفات + امتحانات)</option>
                    <option value="live">بث مباشر (حصص تفاعلية)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">السعر الحالي (ج.م)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingCourse.price ?? 0}
                    onChange={(e) => setEditingCourse({ ...editingCourse, price: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">السعر قبل الخصم (اختياري)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingCourse.originalPrice ?? 0}
                    onChange={(e) =>
                      setEditingCourse({ ...editingCourse, originalPrice: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">صورة غلاف الكورس (رابط أو رفع)</label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={editingCourse.coverImage || ''}
                      onChange={(e) => setEditingCourse({ ...editingCourse, coverImage: e.target.value })}
                      placeholder="https://..."
                      dir="ltr"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                    />
                    <label className="px-3.5 py-2 rounded-xl bg-[#151515] hover:bg-[#27272A] dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer shrink-0">
                      <ImageIcon className="w-4 h-4" />
                      <span>{uploadingCover ? 'جارٍ الرفع...' : 'رفع صورة'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleCoverUpload(f);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">وصف الكورس</label>
                  <textarea
                    rows={3}
                    value={editingCourse.description || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, description: e.target.value })}
                    placeholder="اكتبي تفاصيل المنهج وما يشمله الكورس..."
                    className="w-full px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-bold text-[#151515] dark:text-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingCourse.isPublished !== false}
                    onChange={(e) => setEditingCourse({ ...editingCourse, isPublished: e.target.checked })}
                    className="accent-[#E31B23]"
                  />
                  <span>نشر الكورس للطلاب</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-bold text-[#151515] dark:text-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingCourse.requireSequentialLessons)}
                    onChange={(e) =>
                      setEditingCourse({ ...editingCourse, requireSequentialLessons: e.target.checked })
                    }
                    className="accent-[#E31B23]"
                  />
                  <span>فتح الدروس بالترتيب (مشروط بالامتحان السابق)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setEditingCourse(null)}
                  className="px-4 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-[#151515] dark:text-neutral-300 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'جارٍ الحفظ...' : 'حفظ الكورس'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
