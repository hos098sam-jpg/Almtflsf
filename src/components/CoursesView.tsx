import React, { useState } from 'react';
import {
  BookOpen,
  Search,
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  ClipboardCheck,
  Unlock,
  Check,
  Play,
  Video,
  FileText,
  GraduationCap,
  X,
  UserCheck,
} from 'lucide-react';
import courseCoverFallback from '../assets/images/course_cover_fallback_1795340027848.jpg';
import { Course, User } from '../types';
import {
  saveCurrentUser,
  saveUsers,
  getSavedUsers,
  saveStudentEnrolledCourse,
} from '../data/initialData';

interface CoursesViewProps {
  courses: Course[];
  currentUser: User | null;
  teachers?: User[];
  onSelectCourse: (course: Course) => void;
  onSelectTeacher?: (teacher: User) => void;
  onUpdateUser?: (user: User) => void;
  onOpenAuth?: () => void;
}

export const CoursesView: React.FC<CoursesViewProps> = ({
  courses,
  currentUser,
  teachers = [],
  onSelectCourse,
  onUpdateUser,
  onOpenAuth,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [selectedTeacher, setSelectedTeacher] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<'all' | 'integrated' | 'exams_only'>('all');

  const isStudent = currentUser && currentUser.role === 'student';
  const isApprovedStudent =
    isStudent && (currentUser.status === 'active' || currentUser.status === 'approved' || !currentUser.status);

  const matchesStudentGrade = (courseYear: string, studentYear: string) => {
    if (!studentYear) return true;
    if (courseYear === studentYear) return true;
    if (studentYear.includes('الأول الثانوي') && courseYear.includes('الأول الثانوي')) return true;
    return true;
  };

  const publishedCourses = courses.filter((c) => c.isPublished !== false);
  const subjects = Array.from(new Set(publishedCourses.map((c) => c.subject).filter(Boolean)));

  const filteredCourses = publishedCourses.filter((course) => {
    const matchesSearch =
      !searchQuery.trim() ||
      course.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      course.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (course.instructor && course.instructor.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesYear =
      selectedYear === 'all' ||
      (selectedYear === 'my_grade' &&
        currentUser?.schoolYear &&
        matchesStudentGrade(course.schoolYear, currentUser.schoolYear)) ||
      course.schoolYear === selectedYear ||
      matchesStudentGrade(course.schoolYear, selectedYear);

    const matchesSubject = selectedSubject === 'all' || course.subject === selectedSubject;

    const isCourseIntegrated =
      course.courseType === 'integrated' || (course.lessons && course.lessons.length > 0);
    const matchesType =
      selectedType === 'all' ||
      (selectedType === 'integrated' && isCourseIntegrated) ||
      (selectedType === 'exams_only' && !isCourseIntegrated);

    const matchesTeacher =
      selectedTeacher === 'all' ||
      course.instructorId === selectedTeacher ||
      (course.teacherName && course.teacherName.trim() === selectedTeacher.trim()) ||
      (course.instructor && course.instructor.trim() === selectedTeacher.trim());

    return matchesSearch && matchesYear && matchesSubject && matchesTeacher && matchesType;
  });

  return (
    <div className="space-y-8 pb-16 animate-fadeIn">
      {/* Student Grade Specific Banner */}
      {isApprovedStudent && (
        <div className="space-y-3 rounded-[32px] border border-emerald-500/30 bg-[#0B0B0F] bg-gradient-to-l from-[#12201B] via-[#101014] to-[#0D111A] p-6 text-white shadow-lg sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-extrabold text-neutral-950">
                حساب معتمد ومفعل
              </span>
              <span className="font-mono-num text-xs text-emerald-200">
                الصف الدراسي: {currentUser.schoolYear}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedYear(selectedYear === 'my_grade' ? 'all' : 'my_grade')}
              className="cursor-pointer rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-white/20"
            >
              {selectedYear === 'my_grade'
                ? 'عرض جميع الصفوف والمناهج'
                : 'تخصيص لصفّي الدراسي فقط'}
            </button>
          </div>
          <h2 className="font-display text-xl font-black sm:text-2xl">
            مرحباً بك يا {currentUser.name}
          </h2>
          <p className="max-w-2xl text-xs leading-relaxed text-neutral-300 sm:text-sm">
            {selectedYear === 'my_grade'
              ? `يتم الآن عرض الكورسات والامتحانات المقررة لصفك الدراسي (${currentUser.schoolYear}).`
              : 'تصفح كافة الكورسات المتكاملة وبنوك الامتحانات المتاحة على منصة المتفلسفة التعليمية.'}
          </p>
        </div>
      )}

      {/* Catalog Header with Search & Filters */}
      <div className="space-y-5 rounded-[32px] border border-neutral-200 bg-white p-6 transition-colors dark:border-neutral-800 dark:bg-[#16161A] sm:p-8 theme-surface">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-4 dark:border-neutral-800">
          <div>
            <p className="text-xs font-bold text-[#1769D2]">
              المكتبة الأكاديمية 2027 — أ/ سوزان كريم فهمي
            </p>
            <h1 className="font-display mt-1 text-2xl font-extrabold text-[#151515] dark:text-white sm:text-3xl">
              دليل الكورسات المتكاملة وبنوك الامتحانات
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-neutral-600 dark:text-neutral-400 sm:text-sm">
              تصفح الكورسات المتكاملة (فيديوهات الشرح، مذكرات PDF، والامتحانات التفاعلية) في مادة الفلسفة والمنطق للصف الأول الثانوي.
            </p>
          </div>
          <div className="font-mono-num shrink-0 rounded-xl border border-neutral-200 bg-[#F3F4F6] px-4 py-2 text-xs font-extrabold text-[#151515] dark:border-neutral-700 dark:bg-[#0D0D0F] dark:text-white">
            {filteredCourses.length} كورس متاح
          </div>
        </div>



        {/* Search & Grade Filter Controls */}
        <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
          <div className="relative flex-1 w-full">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن اسم الكورس أو الفصل..."
              className="w-full h-11 pr-10 pl-10 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 text-xs font-medium text-neutral-900 placeholder-neutral-400 outline-none transition-all focus:border-[#E31B23] focus:bg-white dark:border-neutral-700 dark:bg-[#0D0D0F] dark:text-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Grade Quick Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
            {[
              { id: 'all', label: 'كافة الصفوف' },
              { id: 'الصف الأول الثانوي', label: 'أولى ثانوي' },
              { id: 'الصف الثاني الثانوي', label: 'تانية ثانوي' },
              { id: 'الصف الثالث الثانوي', label: 'تالتة ثانوي' },
            ].map((yr) => (
              <button
                key={yr.id}
                type="button"
                onClick={() => setSelectedYear(yr.id)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  selectedYear === yr.id
                    ? 'bg-[#E31B23] text-white shadow-sm'
                    : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                }`}
              >
                {yr.label}
              </button>
            ))}
          </div>
        </div>

        {/* Type Filter Strip when Teacher Dropdown is shown */}
        {teachers.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-neutral-100 dark:border-neutral-800">
            {[
              { id: 'all' as const, label: 'كل الكورسات' },
              { id: 'integrated' as const, label: 'شرح متكامل (فيديو + PDF + امتحان)' },
              { id: 'exams_only' as const, label: 'بنوك امتحانات فقط' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedType(tab.id)}
                className={`cursor-pointer rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                  selectedType === tab.id
                    ? 'bg-[#E31B23] text-white'
                    : 'bg-[#F3F4F6] text-neutral-700 hover:bg-neutral-200 dark:bg-[#0D0D0F] dark:text-neutral-300 dark:hover:bg-neutral-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Courses Cards Grid */}
      {filteredCourses.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredCourses.map((course) => {
            const lessonsCount = course.lessons?.length || 0;
            const videosCount =
              course.lessons?.reduce((sum, l) => sum + (l.videos?.length || 0), 0) || 0;
            const pdfsCount =
              course.lessons?.reduce((sum, l) => sum + (l.pdfs?.length || 0), 0) || 0;
            const examsCount =
              (course.exams?.length || 0) +
              (course.lessons?.reduce((sum, l) => sum + (l.exams?.length || 0), 0) || 0);
            const isEnrolled = Boolean(currentUser?.enrolledCourseIds?.includes(course.id));
            const hasDiscount = Boolean(
              course.originalPrice && Number(course.originalPrice) > Number(course.price)
            );
            const discountPercent = hasDiscount
              ? course.discountPercentage ||
                Math.round(
                  ((Number(course.originalPrice) - Number(course.price)) /
                    Number(course.originalPrice)) *
                    100
                )
              : 0;
            const teacherName = course.teacherName || course.instructor || 'أ/ سوزان كريم فهمي';
            const gradeName = course.schoolYear || 'الصف الأول الثانوي';
            const subjectName = course.subject || 'فلسفة ومنطق';

            return (
              <div
                key={course.id}
                onClick={() => onSelectCourse(course)}
                className="group flex h-full cursor-pointer flex-col justify-between overflow-hidden rounded-[28px] border border-neutral-200 bg-white transition-all duration-300 hover:border-[#E31B23]/70 hover:shadow-xl dark:border-neutral-800 dark:bg-[#16161A] hover:-translate-y-1"
              >
                <div>
                  {/* Cover Aspect Container */}
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-neutral-900">
                    <img
                      src={course.coverImage || courseCoverFallback}
                      alt={`كورس ${course.title} - ${course.schoolYear}`}
                      className="h-full w-full object-cover opacity-90 transition-transform duration-500 group-hover:scale-105"
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        if (target.src !== courseCoverFallback) {
                          target.src = courseCoverFallback;
                        }
                      }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

                    {/* Floating Top Badges */}
                    <div className="absolute inset-x-3.5 top-3.5 z-10 flex items-center justify-between gap-2">
                      {/* Right Tag: Grade */}
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-black/60 backdrop-blur-md px-3 py-1 text-[11px] font-black text-white border border-white/10 shadow-sm">
                        <GraduationCap className="h-3.5 w-3.5 text-amber-400" />
                        <span>{gradeName}</span>
                      </span>

                      {/* Left Tag: Price & Enrollment Status */}
                      <div className="flex items-center gap-1.5">
                        {isEnrolled ? (
                          <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-600/95 px-3 py-1 text-xs font-black text-white shadow-md">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>مشترك</span>
                          </span>
                        ) : course.price === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1 text-xs font-black text-white shadow-md">
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>مجاني</span>
                          </span>
                        ) : (
                          <span className="font-mono-num rounded-xl bg-[#E31B23] px-3 py-1 text-xs font-black text-white shadow-md">
                            {course.price} {course.priceCurrency || 'ج.م'}
                          </span>
                        )}

                        {hasDiscount && !isEnrolled && (
                          <span className="rounded-lg bg-black/80 backdrop-blur-md px-2 py-0.5 text-[10px] font-extrabold text-amber-300 border border-amber-400/30">
                            خصم {discountPercent}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Center Hover Play Button */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
                      <div className="h-12 w-12 rounded-full bg-[#E31B23]/90 text-white flex items-center justify-center shadow-lg shadow-[#E31B23]/40 transform scale-75 group-hover:scale-100 transition-transform duration-300">
                        <Play className="h-5 w-5 fill-white pr-0.5" />
                      </div>
                    </div>

                    {/* Bottom Subject Pill on Cover */}
                    <div className="absolute right-3.5 bottom-3 z-10">
                      <span className="rounded-lg bg-white/20 backdrop-blur-md px-2.5 py-0.5 text-[10px] font-bold text-white border border-white/15">
                        {subjectName}
                      </span>
                    </div>
                  </div>

                  {/* Course Body Information */}
                  <div className="p-5 sm:p-6 space-y-3.5">
                    {/* Teacher Byline */}
                    <div className="flex items-center gap-2">
                      <div className="h-6 w-6 rounded-full bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center text-xs font-bold">
                        <UserCheck className="h-3.5 w-3.5" />
                      </div>
                      <span className="text-xs font-extrabold text-neutral-700 dark:text-neutral-300">
                        {teacherName}
                      </span>
                    </div>

                    {/* Title */}
                    <h3 className="font-display line-clamp-2 text-base sm:text-lg font-black leading-snug text-[#151515] transition-colors group-hover:text-[#E31B23] dark:text-white">
                      {course.title}
                    </h3>

                    {/* Academic Composition Badges Strip */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="flex items-center gap-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 px-2.5 py-2 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                        <Video className="h-3.5 w-3.5 text-[#E31B23] shrink-0" />
                        <span className="truncate">{videosCount > 0 ? `${videosCount} فيديو` : `${lessonsCount} حصة`}</span>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 px-2.5 py-2 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                        <FileText className="h-3.5 w-3.5 text-[#1769D2] shrink-0" />
                        <span className="truncate">{pdfsCount > 0 ? `${pdfsCount} مذكرة` : 'مذكرة PDF'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 px-2.5 py-2 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                        <ClipboardCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        <span className="truncate">{examsCount > 0 ? `${examsCount} كويز` : 'امتحان شامل'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Call to Action (CTA) */}
                <div className="border-t border-neutral-100 dark:border-neutral-800 px-5 py-4">
                  {isEnrolled ? (
                    <div className="flex items-center justify-between text-xs font-black text-emerald-600 dark:text-emerald-400">
                      <span className="flex items-center gap-1.5">
                        <Check className="h-4 w-4" />
                        <span>متابعة الحصص الآن</span>
                      </span>
                      <ArrowLeft className="h-4 w-4 transform group-hover:-translate-x-1 transition-transform" />
                    </div>
                  ) : course.price === 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!currentUser) {
                          onOpenAuth?.();
                          return;
                        }
                        const prev = currentUser.enrolledCourseIds || [];
                        const updatedIds = Array.from(new Set([...prev, course.id]));
                        const updatedUser: User = {
                          ...currentUser,
                          enrolledCourseIds: updatedIds,
                        };
                        saveCurrentUser(updatedUser);
                        saveStudentEnrolledCourse(currentUser.id, course.id);
                        const allUsers = getSavedUsers();
                        saveUsers(allUsers.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
                        onUpdateUser?.(updatedUser);
                        onSelectCourse(course);
                      }}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-black transition-colors cursor-pointer shadow-sm"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>فتح الكورس مجاناً ←</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {hasDiscount && (
                          <span className="font-mono-num text-xs text-neutral-400 line-through">
                            {course.originalPrice} ج.م
                          </span>
                        )}
                        <span className="font-mono-num font-black text-sm text-[#E31B23]">
                          {course.price} {course.priceCurrency || 'ج.م'}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white px-4 py-2 text-xs font-black transition-colors shadow-sm">
                        <span>اشتراك الآن</span>
                        <ArrowLeft className="h-3.5 w-3.5 transform group-hover:-translate-x-1 transition-transform" />
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3 rounded-[32px] border border-neutral-200 bg-white p-10 text-center dark:border-neutral-800 dark:bg-[#16161A]">
          <BookOpen className="mx-auto h-12 w-12 text-neutral-300 dark:text-neutral-600" />
          <h3 className="font-display text-base font-black text-[#151515] dark:text-white">
            {courses.length === 0
              ? 'لا توجد كورسات مضافة على المنصة حالياً'
              : 'لا توجد كورسات مطابقة لخيارات البحث'}
          </h3>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
            {courses.length === 0
              ? 'سيتم إضافة الكورسات والمناهج والامتحانات المعتمدة قريباً بواسطة المعلمة والإدارة.'
              : 'جرب تغيير نوع الكورس، المادة، أو السنة الدراسية لعرض النتائج.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedYear('all');
              setSelectedSubject('all');
              setSelectedTeacher('all');
              setSelectedType('all');
              setSearchQuery('');
            }}
            className="cursor-pointer rounded-xl bg-[#E31B23] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#B5121B]"
          >
            عرض كافة الكورسات المتاحة
          </button>
        </div>
      )}
    </div>
  );
};
