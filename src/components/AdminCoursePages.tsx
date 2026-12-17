import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CreditCard,
  Edit,
  Home,
  Layers,
  Loader2,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  Course,
  CourseDeliveryMode,
  PlatformSettings,
  SchoolYearGrade,
} from '../types';
import {
  addDeletedCourseId,
  deleteCourseFromServer,
  saveCourses,
  syncCoursesToServer,
} from '../data/initialData';
import { compressImageFile } from '../utils/imageUtils';
import { isPrimaryOrPrepGrade, isThirdSecondaryGrade } from '../utils/studentStats';
import { toCleanUrlId } from '../utils/urlRouter';
import { ConfirmDialog } from './ConfirmDialog';

interface StandaloneHeaderProps {
  title: string;
  subtitle?: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  rightAction?: React.ReactNode;
}

export const AdminStandaloneHeader: React.FC<StandaloneHeaderProps> = ({
  title,
  subtitle,
  theme,
  onToggleTheme,
  rightAction,
}) => {
  return (
    <header className="w-full border-b border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#141418]" dir="rtl">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <a href="/admin/courses" className="flex items-center gap-2.5 shrink-0 cursor-pointer">
            <img
              src="/logo.png"
              alt="منصة المتفلسفة"
              className="h-10 w-auto rounded-lg object-contain"
            />
          </a>

          <nav className="hidden sm:flex items-center gap-1.5 text-xs font-bold text-slate-400 min-w-0">
            <a
              href="/?view=home"
              className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-black transition-colors flex items-center gap-1"
            >
              <Home className="w-3.5 h-3.5 text-[#E31B23]" />
              <span>الرئيسية</span>
            </a>
            <span>/</span>
            <a
              href="/admin/courses"
              className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-black transition-colors"
            >
              إدارة الكورسات
            </a>
            <span>/</span>
            <span className="text-slate-900 dark:text-white font-black truncate max-w-[220px]">
              {title}
            </span>
          </nav>

          <div className="sm:hidden min-w-0">
            <h1 className="text-sm font-black text-slate-900 dark:text-white truncate">{title}</h1>
            {subtitle && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {rightAction}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="تبديل المظهر"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-900 flex items-center justify-center text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <a
            href="/admin/courses"
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white text-xs font-black flex items-center gap-1.5 transition-all"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة للكورسات</span>
          </a>
        </div>
      </div>
    </header>
  );
};

const readFileWithCompression = (
  e: React.ChangeEvent<HTMLInputElement>,
  setter: (base64: string) => void
) => {
  const file = e.target.files?.[0];
  if (!file) return;
  compressImageFile(file, 1000, 0.75)
    .then((compressed) => {
      if (compressed) setter(compressed);
    })
    .catch(() => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          setter(reader.result);
        }
      };
      reader.readAsDataURL(file);
    });
};

const persistAndFlushCourses = async (updatedCourses: Course[]) => {
  saveCourses(updatedCourses);
  await Promise.race([
    syncCoursesToServer(updatedCourses).catch(() => false),
    new Promise((resolve) => setTimeout(resolve, 1400)),
  ]);
};

// =============================================================================
// 1. STANDALONE PAGE: ADD NEW COURSE (/admin/courses/new)
// =============================================================================
interface AdminAddCoursePageProps {
  courses: Course[];
  onUpdateCourses: (courses: Course[], skipPersist?: boolean) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const AdminAddCoursePage: React.FC<AdminAddCoursePageProps> = ({
  courses,
  onUpdateCourses,
  theme,
  onToggleTheme,
}) => {
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseYear, setNewCourseYear] = useState<SchoolYearGrade>('الصف الأول الثانوي');
  const [newCourseDivision, setNewCourseDivision] = useState<string>('بكالوريا');
  const [newCourseSubject, setNewCourseSubject] = useState('');
  const [newCoursePrice, setNewCoursePrice] = useState<number | ''>('');
  const [newCoursePaymentPhone, setNewCoursePaymentPhone] = useState<string>('');
  const [newCoursePaymentQrCode, setNewCoursePaymentQrCode] = useState<string>('');
  const [newCourseCover, setNewCourseCover] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newDeliveryMode, setNewDeliveryMode] = useState<CourseDeliveryMode>('recorded');
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourseTitle.trim() || isSaving) return;

    setIsSaving(true);
    setStatusMessage(null);

    try {
      const finalNewDivision = isPrimaryOrPrepGrade(newCourseYear) ? '' : newCourseDivision;
      const newCourse: Course = {
        id: `course-${Date.now()}`,
        title: newCourseTitle.trim(),
        schoolYear: newCourseYear,
        division: finalNewDivision,
        subject: newCourseSubject.trim(),
        branch: finalNewDivision.includes('أدبي') ? 'literary' : 'scientific',
        coverImage: newCourseCover.trim(),
        price: Number(newCoursePrice) || 0,
        priceCurrency: 'جنيه',
        paymentPhone: newCoursePaymentPhone.trim() || undefined,
        paymentQrCode: newCoursePaymentQrCode || undefined,
        description: newCourseDesc.trim(),
        instructor: 'أ/ سوزان كريم فهمي',
        instructorId: 'teacher-1791139743075',
        teacherName: 'أ/ سوزان كريم فهمي',
        deliveryMode: newDeliveryMode,
        isLocked: true,
        isPublished: true,
        createdAt: new Date().toISOString().split('T')[0],
        lessons: [],
        exams: [],
      };

      const updated = [newCourse, ...courses];
      onUpdateCourses(updated);
      await persistAndFlushCourses(updated);

      setStatusMessage(`تم إنشاء كورس (${newCourse.title}) بنجاح! جاري التوجيه...`);
      window.location.assign('/admin/courses');
    } catch {
      setIsSaving(false);
      setStatusMessage('حدث خطأ غير متوقع أثناء الحفظ، يرجى المحاولة مرة أخرى.');
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-slate-900 dark:text-slate-100 flex flex-col font-sans" dir="rtl">
      <AdminStandaloneHeader
        title="إضافة كورس تعليمي جديد"
        subtitle="إنشاء كورس جديد على المنصة"
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[32px] shadow-sm p-6 sm:p-10 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-200 dark:shadow-none">
                <Plus className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                  إضافة كورس تعليمي جديد
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  أدخل البيانات الأساسية للكورس، السعر، وبيانات التحويل والغلاف
                </p>
              </div>
            </div>
          </div>

          {statusMessage && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-black flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                اسم الكورس (Title) *:
              </label>
              <input
                type="text"
                required
                value={newCourseTitle}
                onChange={(e) => setNewCourseTitle(e.target.value)}
                placeholder="مثال: كورس الفلسفة والمنطق للثانوية العامة 2027"
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                نوع الكورس الأكاديمي *:
              </label>
              <select
                value={newDeliveryMode}
                onChange={(e) => setNewDeliveryMode(e.target.value as CourseDeliveryMode)}
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-black text-indigo-700 dark:text-indigo-400 outline-none"
              >
                <option value="recorded">كورس مسجل — فيديوهات ومواد تعليمية</option>
                <option value="live">كورس مباشر — حصص وبث Agora داخل دروس الكورس</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className={isPrimaryOrPrepGrade(newCourseYear) ? 'sm:col-span-2' : ''}>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  السنة الدراسية:
                </label>
                <select
                  value={newCourseYear}
                  onChange={(e) => {
                    const newGrade = e.target.value as SchoolYearGrade;
                    setNewCourseYear(newGrade);
                    setNewCourseDivision('بكالوريا');
                  }}
                  className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-bold outline-none"
                >
                  <option value="الصف الأول الثانوي">الصف الأول الثانوي</option>
                  <option value="الصف الثاني الثانوي">الصف الثاني الثانوي</option>
                  <option value="الصف الثالث الثانوي">الصف الثالث الثانوي</option>
                </select>
              </div>

              {!isPrimaryOrPrepGrade(newCourseYear) && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isThirdSecondaryGrade(newCourseYear) ? 'الشعبة (تالتة ثانوي):' : 'الشعبة (المرحلة الثانوية):'}
                  </label>
                  {isThirdSecondaryGrade(newCourseYear) ? (
                    <select
                      value={newCourseDivision}
                      onChange={(e) => setNewCourseDivision(e.target.value)}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-bold outline-none"
                    >
                      <option value="">اختر الشعبة...</option>
                      <option value="علمي علوم">علمي علوم</option>
                      <option value="علمي رياضة">علمي رياضة</option>
                      <option value="شعبة أدبي">شعبة أدبي</option>
                      <option value="بكالوريا">بكالوريا</option>
                      <option value="عام">عام</option>
                      <option value="أزهر">أزهر</option>
                      <option value="عام لجميع الشعب">عام لجميع الشعب</option>
                    </select>
                  ) : (
                    <select
                      value={newCourseDivision}
                      onChange={(e) => setNewCourseDivision(e.target.value)}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-bold outline-none"
                    >
                      <option value="">اختر الشعبة...</option>
                      <option value="بكالوريا">بكالوريا</option>
                      <option value="عام">عام</option>
                      <option value="أزهر">أزهر</option>
                      <option value="عام لجميع الشعب">عام لجميع الشعب</option>
                    </select>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  المادة الدراسية *:
                </label>
                <input
                  type="text"
                  required
                  value={newCourseSubject}
                  onChange={(e) => setNewCourseSubject(e.target.value)}
                  placeholder="مثال: الفلسفة والمنطق..."
                  className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  تحديد السعر (بالجنيه):
                </label>
                <input
                  type="number"
                  min="0"
                  value={newCoursePrice}
                  onChange={(e) => setNewCoursePrice(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="0 = مجاني"
                  className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold outline-none"
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 space-y-3">
              <h4 className="text-xs font-black text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>بيانات استلام تحويلات فودافون كاش لهذا الكورس (رقم الهاتف أو باركود QR Code):</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم استلام تحويلات فودافون كاش للكورس:
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={newCoursePaymentPhone}
                    onChange={(e) => setNewCoursePaymentPhone(e.target.value)}
                    placeholder="مثال: 01030102744"
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold text-left outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    صورة باركود فودافون كاش (QR Code):
                  </label>
                  <div className="flex items-center gap-2">
                    {newCoursePaymentQrCode && (
                      <div className="relative w-11 h-11 rounded-lg bg-white border border-indigo-200 p-0.5 shrink-0">
                        <img src={newCoursePaymentQrCode} alt="QR" className="w-full h-full object-contain" />
                        <button
                          type="button"
                          onClick={() => setNewCoursePaymentQrCode('')}
                          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[9px] flex items-center justify-center cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                    <label className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-950 hover:bg-indigo-100 dark:hover:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold text-xs cursor-pointer flex items-center justify-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>رفع صورة الباركود QR</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => readFileWithCompression(e, (base64) => setNewCoursePaymentQrCode(base64))}
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                صورة غلاف الكورس (Cover Image):
              </label>
              {newCourseCover && (
                <div className="relative w-40 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100">
                  <img src={newCourseCover} alt="غلاف الكورس" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setNewCourseCover('')}
                    className="absolute top-1 left-1 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center cursor-pointer shadow"
                    title="حذف الصورة"
                  >
                    ✕
                  </button>
                </div>
              )}
              <input
                type="url"
                value={newCourseCover.startsWith('data:') ? '' : newCourseCover}
                onChange={(e) => setNewCourseCover(e.target.value)}
                placeholder="رابط الصورة (URL) - اختياري..."
                className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono outline-none"
                dir="ltr"
              />
              <div className="flex items-center gap-2">
                <label className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>أو ارفع صورة من الجهاز</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => readFileWithCompression(e, (base64) => setNewCourseCover(base64))}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                وصف ومنهجية الكورس:
              </label>
              <textarea
                rows={4}
                value={newCourseDesc}
                onChange={(e) => setNewCourseDesc(e.target.value)}
                placeholder="اكتب نبذة عن المحاضرات وبنوك الامتحانات..."
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs outline-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <a
                href="/admin/courses"
                className="w-full sm:w-auto text-center px-6 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-black text-xs transition-all"
              >
                إلغاء والعودة
              </a>
              <button
                type="submit"
                disabled={isSaving}
                className="w-full sm:w-auto px-8 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-black text-xs transition-all shadow-md shadow-indigo-200 dark:shadow-none flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isSaving ? 'جاري حفظ الكورس...' : 'حفظ وإضافة الكورس للمنصة ✅'}</span>
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};

// =============================================================================
// 2. STANDALONE PAGE: EDIT COURSE (/admin/courses/:courseId/edit)
// =============================================================================
interface AdminEditCoursePageProps {
  course: Course;
  courses: Course[];
  platformSettings: PlatformSettings;
  onUpdateCourses: (courses: Course[], skipPersist?: boolean) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const AdminEditCoursePage: React.FC<AdminEditCoursePageProps> = ({
  course,
  courses,
  platformSettings,
  onUpdateCourses,
  theme,
  onToggleTheme,
}) => {
  const [editCourseTitle, setEditCourseTitle] = useState(course.title || '');
  const [editDeliveryMode, setEditDeliveryMode] = useState<CourseDeliveryMode>(course.deliveryMode || 'recorded');
  const [editCoursePrice, setEditCoursePrice] = useState<number>(course.price ?? 0);
  const [editCoursePaymentPhone, setEditCoursePaymentPhone] = useState(course.paymentPhone || '');
  const [editCoursePaymentQrCode, setEditCoursePaymentQrCode] = useState(course.paymentQrCode || '');
  const [editCourseDesc, setEditCourseDesc] = useState(course.description || '');
  const [editCourseSchoolYear, setEditCourseSchoolYear] = useState(course.schoolYear || 'الصف الأول الثانوي');
  const [editCourseDivision, setEditCourseDivision] = useState(course.division || 'عام لجميع الشعب');
  const [editCourseSubject, setEditCourseSubject] = useState(course.subject || '');
  const [editCourseCover, setEditCourseCover] = useState(course.coverImage || '');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const cleanId = encodeURIComponent(toCleanUrlId(course.id));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!editCourseTitle.trim()) {
      setFeedback({ text: 'يرجى إدخال اسم الكورس', type: 'error' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      const finalEditDivision = isPrimaryOrPrepGrade(editCourseSchoolYear) ? '' : editCourseDivision;
      const newNumericPrice = Number(editCoursePrice) || 0;

      const updated = courses.map((c) => {
        if (c.id !== course.id) return c;
        const keepDiscount = c.originalPrice && c.originalPrice > newNumericPrice && newNumericPrice >= 0;
        const recalcPercent =
          keepDiscount && c.originalPrice
            ? Math.max(1, Math.min(100, Math.round(((c.originalPrice - newNumericPrice) / c.originalPrice) * 100)))
            : undefined;
        return {
          ...c,
          title: editCourseTitle.trim(),
          deliveryMode: editDeliveryMode,
          price: newNumericPrice,
          originalPrice: keepDiscount ? c.originalPrice : undefined,
          discountPercentage: keepDiscount ? recalcPercent : undefined,
          paymentPhone: editCoursePaymentPhone.trim() || undefined,
          paymentQrCode: editCoursePaymentQrCode || undefined,
          description: editCourseDesc.trim(),
          schoolYear: editCourseSchoolYear,
          division: finalEditDivision,
          subject: editCourseSubject,
          coverImage: editCourseCover,
        };
      });

      onUpdateCourses(updated);
      await persistAndFlushCourses(updated);
      setFeedback({ text: 'تم حفظ وتحديث بيانات الكورس بنجاح ✅ جاري العودة...', type: 'success' });
      window.location.assign('/admin/courses');
    } catch {
      setIsSaving(false);
      setFeedback({ text: 'تعذر حفظ التعديلات، يرجى المحاولة مرة أخرى.', type: 'error' });
    }
  };

  const handleConfirmDelete = async () => {
    setIsDeleteConfirmOpen(false);
    setIsSaving(true);
    addDeletedCourseId(course.id);
    const updated = courses.filter((c) => c.id !== course.id);
    onUpdateCourses(updated);
    await persistAndFlushCourses(updated);
    await deleteCourseFromServer(course.id).catch(() => false);
    window.location.assign('/admin/courses');
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-slate-900 dark:text-slate-100 flex flex-col font-sans" dir="rtl">
      <AdminStandaloneHeader
        title={`تعديل: ${course.title}`}
        subtitle="تعديل بيانات الكورس التعليمي"
        theme={theme}
        onToggleTheme={onToggleTheme}
        rightAction={
          <a
            href={`/admin/courses/${cleanId}/lessons`}
            className="hidden sm:inline-flex px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black items-center gap-1.5 transition-all"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>إدارة الدروس</span>
          </a>
        }
      />

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[32px] shadow-sm p-6 sm:p-10 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-200 dark:shadow-none">
                <Edit className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                  تعديل بيانات الكورس التعليمي
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تعديل العنوان، النوع، الشعبة، السعر، والغلاف لكورسات المنصة
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={`/admin/courses/${cleanId}/lessons`}
                className="px-3.5 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-xs font-black flex items-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>الدروس والفيديوهات</span>
              </a>
              <a
                href={`/admin/courses/${cleanId}/discount`}
                className="px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-black flex items-center gap-1.5"
              >
                <span>🏷️ الخصم</span>
              </a>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900 text-xs flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <span className="font-black text-indigo-950 dark:text-indigo-200 block">
                {course.instructorId || course.teacherName
                  ? `👨‍🏫 كورس المعلم: ${course.teacherName || course.instructor}`
                  : `👑 كورس إدارة المنصة: ${course.instructor || platformSettings.supervisorName}`}
              </span>
              <span className="text-[11px] text-indigo-700 dark:text-indigo-300 block font-mono">
                معرف الكورس: {course.id}
              </span>
            </div>
            <span className="text-[11px] font-black bg-indigo-200/80 dark:bg-indigo-900 text-indigo-900 dark:text-indigo-100 px-2.5 py-1 rounded-lg">
              مادة: {course.subject}
            </span>
          </div>

          {feedback && (
            <div
              className={`p-3.5 rounded-2xl text-xs font-black flex items-center gap-2 border ${
                feedback.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {feedback.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                اسم الكورس (Title) *:
              </label>
              <input
                type="text"
                required
                value={editCourseTitle}
                onChange={(e) => setEditCourseTitle(e.target.value)}
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                نوع الكورس الأكاديمي *:
              </label>
              <select
                value={editDeliveryMode}
                onChange={(e) => setEditDeliveryMode(e.target.value as CourseDeliveryMode)}
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-black text-indigo-700 dark:text-indigo-400 outline-none"
              >
                <option value="recorded">كورس مسجل — فيديوهات ومواد تعليمية</option>
                <option value="live">كورس مباشر — حصص وبث Agora داخل دروس الكورس</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className={isPrimaryOrPrepGrade(editCourseSchoolYear) ? 'sm:col-span-2' : ''}>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  السنة الدراسية:
                </label>
                <select
                  value={editCourseSchoolYear}
                  onChange={(e) => {
                    const newGrade = e.target.value as SchoolYearGrade;
                    setEditCourseSchoolYear(newGrade);
                    setEditCourseDivision('بكالوريا');
                  }}
                  className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-bold outline-none"
                >
                  <option value="الصف الأول الثانوي">الصف الأول الثانوي</option>
                  <option value="الصف الثاني الثانوي">الصف الثاني الثانوي</option>
                  <option value="الصف الثالث الثانوي">الصف الثالث الثانوي</option>
                </select>
              </div>

              {!isPrimaryOrPrepGrade(editCourseSchoolYear) && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isThirdSecondaryGrade(editCourseSchoolYear) ? 'الشعبة (تالتة ثانوي):' : 'الشعبة (المرحلة الثانوية):'}
                  </label>
                  {isThirdSecondaryGrade(editCourseSchoolYear) ? (
                    <select
                      value={editCourseDivision}
                      onChange={(e) => setEditCourseDivision(e.target.value)}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-bold outline-none"
                    >
                      <option value="علمي علوم">علمي علوم</option>
                      <option value="علمي رياضة">علمي رياضة</option>
                      <option value="شعبة أدبي">شعبة أدبي</option>
                      <option value="بكالوريا">بكالوريا</option>
                      <option value="عام">عام</option>
                      <option value="أزهر">أزهر</option>
                      <option value="عام لجميع الشعب">عام لجميع الشعب</option>
                    </select>
                  ) : (
                    <select
                      value={editCourseDivision}
                      onChange={(e) => setEditCourseDivision(e.target.value)}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950 font-bold outline-none"
                    >
                      <option value="بكالوريا">بكالوريا</option>
                      <option value="عام">عام</option>
                      <option value="أزهر">أزهر</option>
                      <option value="عام لجميع الشعب">عام لجميع الشعب</option>
                    </select>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  المادة الدراسية:
                </label>
                <input
                  type="text"
                  value={editCourseSubject}
                  onChange={(e) => setEditCourseSubject(e.target.value)}
                  className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  السعر (ج.م) - ضع 0 للمجاني:
                </label>
                <input
                  type="number"
                  min="0"
                  value={editCoursePrice}
                  onChange={(e) => setEditCoursePrice(Number(e.target.value))}
                  className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold outline-none"
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 space-y-3">
              <h4 className="text-xs font-black text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>بيانات استلام الاشتراكات لهذا الكورس (رقم تحويل فودافون كاش أو باركود QR Code):</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رقم استلام الاشتراكات (تحويل فودافون كاش للكورس):
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={editCoursePaymentPhone}
                    onChange={(e) => setEditCoursePaymentPhone(e.target.value)}
                    placeholder="مثال: 01030102744"
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold text-left outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    صورة باركود فودافون كاش (QR Code):
                  </label>
                  <div className="flex items-center gap-2">
                    {editCoursePaymentQrCode && (
                      <div className="relative w-12 h-12 rounded-lg bg-white border border-indigo-200 p-0.5 shrink-0">
                        <img src={editCoursePaymentQrCode} alt="QR" className="w-full h-full object-contain" />
                        <button
                          type="button"
                          onClick={() => setEditCoursePaymentQrCode('')}
                          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[9px] flex items-center justify-center cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                    <label className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-950 hover:bg-indigo-100 dark:hover:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold text-xs cursor-pointer flex items-center justify-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>رفع صورة الباركود QR</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          readFileWithCompression(e, (base64) => {
                            setEditCoursePaymentQrCode(base64);
                            setFeedback({ text: 'تم رفع صورة باركود فودافون كاش بنجاح QR ✅', type: 'success' });
                          })
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                غلاف الكورس (رفع من الجهاز أو رابط مباشر) 🖼️:
              </label>
              <div className="flex items-center gap-3">
                {editCourseCover && (
                  <div className="relative w-24 h-16 rounded-xl overflow-hidden bg-slate-200 shrink-0 border border-slate-300 dark:border-slate-700">
                    <img
                      src={editCourseCover}
                      alt="Cover Preview"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <button
                      type="button"
                      onClick={() => setEditCourseCover('')}
                      className="absolute top-1 left-1 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center cursor-pointer"
                      title="حذف الغلاف"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <div className="flex-1 space-y-2">
                  <label className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-indigo-50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 transition-all">
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع غلاف من جهازك 💻</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        readFileWithCompression(e, (base64) => {
                          setEditCourseCover(base64);
                          setFeedback({ text: 'تم رفع صورة الغلاف من الجهاز بنجاح 🖼️', type: 'success' });
                        })
                      }
                    />
                  </label>
                  <input
                    type="url"
                    placeholder="أو رابط الغلاف المباشر..."
                    value={(editCourseCover || '').startsWith('data:') ? '' : (editCourseCover ?? '')}
                    onChange={(e) => setEditCourseCover(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-[11px] font-mono focus:outline-none"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                وصف ومنهجية الكورس:
              </label>
              <textarea
                rows={4}
                value={editCourseDesc ?? ''}
                onChange={(e) => setEditCourseDesc(e.target.value)}
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs outline-none"
                placeholder="اكتب نبذة عن المحتوى والدروس..."
              />
            </div>

            <div className="flex flex-wrap items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 gap-3">
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(true)}
                disabled={isSaving}
                className="px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-black text-xs transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف الكورس نهائياً</span>
              </button>

              <div className="flex items-center gap-2">
                <a
                  href="/admin/courses"
                  className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-black text-xs"
                >
                  إلغاء
                </a>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-7 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-black text-xs transition-all shadow-md shadow-indigo-200 dark:shadow-none flex items-center gap-2 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSaving ? 'جاري الحفظ...' : 'حفظ التعديلات ✅'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </main>

      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        title="حذف الكورس نهائياً"
        message={`هل أنت متأكد تماماً من حذف كورس (${course.title}) وجميع الامتحانات والدروس المرتبطة به؟`}
        confirmLabel="حذف الكورس"
        onConfirm={handleConfirmDelete}
        onCancel={() => setIsDeleteConfirmOpen(false)}
      />
    </div>
  );
};

// =============================================================================
// 3. STANDALONE PAGE: COURSE DISCOUNT (/admin/courses/:courseId/discount)
// =============================================================================
interface AdminCourseDiscountPageProps {
  course: Course;
  courses: Course[];
  onUpdateCourses: (courses: Course[], skipPersist?: boolean) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const AdminCourseDiscountPage: React.FC<AdminCourseDiscountPageProps> = ({
  course,
  courses,
  onUpdateCourses,
  theme,
  onToggleTheme,
}) => {
  const currentPrice = Math.max(0, Number(course.price) || 0);
  const existingOriginal = Math.max(0, Number(course.originalPrice) || 0);
  const hasExistingDiscount = existingOriginal > currentPrice && existingOriginal > 0;
  const initialBase = hasExistingDiscount ? existingOriginal : currentPrice;
  const initialPct = hasExistingDiscount
    ? Math.max(1, Math.min(99, Number(course.discountPercentage) || Math.round(((initialBase - currentPrice) / initialBase) * 100)))
    : 25;
  const initialNewPrice = hasExistingDiscount
    ? currentPrice
    : Math.max(0, Math.round(initialBase * (1 - initialPct / 100)));

  const [discountBasePrice, setDiscountBasePrice] = useState<number>(initialBase);
  const [discountPercentInput, setDiscountPercentInput] = useState<number>(initialPct);
  const [discountNewPriceInput, setDiscountNewPriceInput] = useState<number>(initialNewPrice);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const handleDiscountPercentChange = (pctValue: number, customBase?: number) => {
    const base = customBase !== undefined ? customBase : discountBasePrice;
    const clampedPct = Math.max(0, Math.min(100, Number(pctValue) || 0));
    setDiscountPercentInput(clampedPct);
    const newPrice = Math.max(0, Math.round(base * (1 - clampedPct / 100)));
    setDiscountNewPriceInput(newPrice);
  };

  const handleDiscountNewPriceChange = (newPriceValue: number, customBase?: number) => {
    const base = customBase !== undefined ? customBase : discountBasePrice;
    const validNew = Math.max(0, Number(newPriceValue) || 0);
    setDiscountNewPriceInput(validNew);
    if (base > 0 && validNew < base) {
      const pct = Math.max(1, Math.min(100, Math.round(((base - validNew) / base) * 100)));
      setDiscountPercentInput(pct);
    } else {
      setDiscountPercentInput(0);
    }
  };

  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const base = Math.max(0, Number(discountBasePrice) || 0);
    const newPrice = Math.max(0, Number(discountNewPriceInput) || 0);

    if (base <= 0) {
      setFeedback({ text: 'يرجى تحديد السعر الأصلي للكورس أولاً (أكبر من صفر) لتنزيل خصم عليه', type: 'error' });
      return;
    }
    if (newPrice >= base) {
      setFeedback({ text: 'يجب أن يكون السعر الجديد بعد الخصم أقل من السعر القديم للكورس', type: 'error' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      const finalPercent = Math.max(1, Math.min(100, Math.round(((base - newPrice) / base) * 100)));
      const updated = courses.map((c) =>
        c.id === course.id
          ? {
              ...c,
              originalPrice: base,
              price: newPrice,
              discountPercentage: finalPercent,
            }
          : c
      );

      onUpdateCourses(updated);
      await persistAndFlushCourses(updated);
      setFeedback({
        text: `تم تنزيل خصم (${finalPercent}%) على كورس "${course.title}" بنجاح! 🔥 جاري العودة...`,
        type: 'success',
      });
      window.location.assign('/admin/courses');
    } catch {
      setIsSaving(false);
      setFeedback({ text: 'تعذر حفظ الخصم، يرجى المحاولة مرة أخرى.', type: 'error' });
    }
  };

  const handleRemoveDiscount = async () => {
    if (isSaving) return;
    setIsSaving(true);
    const restoredPrice =
      course.originalPrice && course.originalPrice > course.price ? course.originalPrice : course.price;
    const updated = courses.map((c) =>
      c.id === course.id
        ? {
            ...c,
            price: restoredPrice,
            originalPrice: undefined,
            discountPercentage: undefined,
          }
        : c
    );
    onUpdateCourses(updated);
    await persistAndFlushCourses(updated);
    window.location.assign('/admin/courses');
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-[#0D0D0F] text-slate-900 dark:text-slate-100 flex flex-col font-sans" dir="rtl">
      <AdminStandaloneHeader
        title={`خصم الكورس: ${course.title}`}
        subtitle="إدارة خصومات وعروض الكورس"
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[32px] shadow-sm p-6 sm:p-10 space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
              <span>🏷️</span>
              <span>تنزيل خصم على الكورس للطلاب</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              يظهر للطلاب في صفحة الكورسات السعر القديم مشطوباً عليه وبجانبه السعر الجديد ونسبة الخصم بالمية (%)
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/90 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-bold text-slate-400 block">الكورس المختار:</span>
              <h4 className="text-sm font-black text-slate-900 dark:text-white">{course.title}</h4>
              <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold">
                {course.schoolYear} • {course.subject}
              </span>
            </div>
            <div className="text-left shrink-0">
              <span className="text-[10px] font-bold text-slate-400 block">السعر الحالي:</span>
              <span className="text-base font-black text-slate-900 dark:text-white">{course.price} ج.م</span>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3.5 rounded-2xl text-xs font-black flex items-center gap-2 border ${
                feedback.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {feedback.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveDiscount} className="space-y-5">
            <div>
              <label className="block text-xs font-black text-slate-800 dark:text-slate-200 mb-1.5">
                1. السعر القديم (الأصلي قبل الخصم - سيظهر مشطوباً عليه) بالجنيه:
              </label>
              <input
                type="number"
                min="1"
                required
                value={discountBasePrice}
                onChange={(e) => {
                  const newBase = Math.max(0, Number(e.target.value) || 0);
                  setDiscountBasePrice(newBase);
                  handleDiscountPercentChange(discountPercentInput, newBase);
                }}
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm font-black font-mono bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 focus:border-indigo-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-black text-slate-800 dark:text-slate-200 mb-2">
                2. اختر أو اكتب نسبة الخصم بالمية (%):
              </label>
              <div className="flex flex-wrap gap-2 mb-3">
                {[10, 15, 20, 25, 30, 40, 50, 60, 75].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleDiscountPercentChange(preset)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                      discountPercentInput === preset
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-700 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    خصم {preset}%
                  </button>
                ))}
              </div>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max="100"
                  required
                  value={discountPercentInput}
                  onChange={(e) => handleDiscountPercentChange(Number(e.target.value))}
                  className="w-full p-3.5 pl-12 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-black font-mono focus:border-rose-500 outline-none"
                />
                <span className="absolute left-4 top-3.5 text-sm font-black text-rose-600">%</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-black text-slate-800 dark:text-slate-200 mb-1.5">
                3. السعر الجديد بعد الخصم (المبلغ المطلوب من الطالب بالجنيه):
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  required
                  value={discountNewPriceInput}
                  onChange={(e) => handleDiscountNewPriceChange(Number(e.target.value))}
                  className="w-full p-3.5 pl-14 rounded-2xl border-2 border-emerald-500/70 bg-emerald-50/30 dark:bg-emerald-950/20 text-sm font-black font-mono text-emerald-900 dark:text-emerald-300 focus:border-emerald-600 outline-none"
                />
                <span className="absolute left-4 top-3.5 text-xs font-black text-emerald-700 dark:text-emerald-400">ج.م</span>
              </div>
            </div>

            {discountBasePrice > 0 && discountNewPriceInput < discountBasePrice && (
              <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-2.5 border border-slate-800">
                <span className="text-[11px] font-bold text-slate-400 block">
                  👀 معاينة ظهور الخصم للطلاب في صفحة الكورسات:
                </span>
                <div className="flex items-center justify-between gap-2 flex-wrap bg-slate-950/90 p-3.5 rounded-xl border border-white/10">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-sm font-bold text-rose-400 line-through decoration-rose-500 decoration-2">
                      {discountBasePrice} ج.م
                    </span>
                    <span className="text-xl font-black text-emerald-400">
                      {discountNewPriceInput === 0 ? 'مجاني بالكامل' : `${discountNewPriceInput} ج.م`}
                    </span>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-black shadow-sm">
                    🔥 خصم {Math.round(((discountBasePrice - discountNewPriceInput) / discountBasePrice) * 100)}%
                  </span>
                </div>
                <p className="text-[11px] text-emerald-300 font-bold">
                  يوفر الطالب في هذا الكورس: {discountBasePrice - discountNewPriceInput} ج.م
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              {course.originalPrice && course.originalPrice > course.price ? (
                <button
                  type="button"
                  onClick={handleRemoveDiscount}
                  disabled={isSaving}
                  className="px-4 py-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-black text-xs transition-all cursor-pointer"
                >
                  إلغاء الخصم نهائياً
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <a
                  href="/admin/courses"
                  className="px-5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-black text-xs"
                >
                  إلغاء
                </a>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-black text-xs shadow-lg shadow-rose-200 dark:shadow-none transition-all flex items-center gap-2 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSaving ? 'جاري الحفظ...' : 'حفظ وتطبيق الخصم للطلاب الآن 🔥'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};
