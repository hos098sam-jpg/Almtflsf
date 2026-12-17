import React, { useState } from 'react';
import {
  BookOpen,
  ArrowLeft,
  Sparkles,
  ClipboardCheck,
  Check,
  Play,
  Video,
  FileText,
} from 'lucide-react';
import courseCoverFallback from '../assets/images/course_cover_fallback_1795340027848.jpg';
import { Course, User } from '../types';
import {
  saveCurrentUser,
  saveUsers,
  getSavedUsers,
  saveStudentEnrolledCourse,
} from '../data/initialData';
import { toCleanUrlId } from '../utils/urlRouter';

interface CoursesViewProps {
  courses: Course[];
  currentUser: User | null;
  teachers?: User[];
  onSelectCourse: (course: Course, tab?: 'lessons' | 'enroll' | 'about') => void;
  onSelectTeacher?: (teacher: User) => void;
  onUpdateUser?: (user: User) => void;
  onOpenAuth?: () => void;
}

export const CoursesView: React.FC<CoursesViewProps> = ({
  courses,
  currentUser,
  onSelectCourse,
  onUpdateUser,
  onOpenAuth,
}) => {
  const [selectedYear, setSelectedYear] = useState<string>('all');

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

  const filteredCourses = publishedCourses.filter((course) => {
    const matchesYear =
      selectedYear === 'all' ||
      (selectedYear === 'my_grade' &&
        currentUser?.schoolYear &&
        matchesStudentGrade(course.schoolYear, currentUser.schoolYear)) ||
      course.schoolYear === selectedYear ||
      matchesStudentGrade(course.schoolYear, selectedYear);

    return matchesYear;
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
              : 'تصفح الكورسات المسجلة والكورسات المباشرة المتاحة على منصة المتفلسفة التعليمية.'}
          </p>
        </div>
      )}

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

            const cleanId = encodeURIComponent(toCleanUrlId(course.id));
            const courseStandaloneUrl = `/course/${cleanId}`;
            const courseEnrollUrl = `/course/${cleanId}?tab=enroll`;

            return (
              <div
                key={course.id}
                className="group flex h-full flex-col justify-between overflow-hidden rounded-[28px] border border-neutral-200 bg-white transition-all duration-300 hover:border-[#E31B23]/70 hover:shadow-xl dark:border-neutral-800 dark:bg-[#16161A] hover:-translate-y-1"
              >
                <div>
                  {/* Cover Aspect Container */}
                  <a
                    href={courseStandaloneUrl}
                    className="block relative aspect-[16/9] w-full overflow-hidden bg-neutral-900 cursor-pointer"
                  >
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

                    {/* Center Hover Play Button */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
                      <div className="h-12 w-12 rounded-full bg-[#E31B23]/90 text-white flex items-center justify-center shadow-lg shadow-[#E31B23]/40 transform scale-75 group-hover:scale-100 transition-transform duration-300">
                        <Play className="h-5 w-5 fill-white pr-0.5" />
                      </div>
                    </div>
                  </a>

                  {/* Course Body Information */}
                  <div className="p-5 sm:p-6 space-y-3.5">

                    {/* Title */}
                    <a
                      href={courseStandaloneUrl}
                      className="block font-display line-clamp-2 text-base sm:text-lg font-black leading-snug text-[#151515] transition-colors hover:text-[#E31B23] dark:text-white"
                    >
                      {course.title}
                    </a>

                    {/* Academic Composition Badges Strip */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="flex items-center gap-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 px-2.5 py-2 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                        <Video className="h-3.5 w-3.5 text-[#E31B23] shrink-0" />
                        <span className="truncate">{videosCount > 0 ? `${videosCount} فيديو` : `${lessonsCount} درس`}</span>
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
                    <a
                      href={courseStandaloneUrl}
                      className="flex items-center justify-between text-xs font-black text-emerald-600 dark:text-emerald-400 hover:opacity-85 transition-opacity"
                    >
                      <span className="flex items-center gap-1.5">
                        <Check className="h-4 w-4" />
                        <span>متابعة الحصص الآن</span>
                      </span>
                      <ArrowLeft className="h-4 w-4 transform group-hover:-translate-x-1 transition-transform" />
                    </a>
                  ) : course.price === 0 ? (
                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={courseStandaloneUrl}
                        className="flex items-center justify-center rounded-xl border border-neutral-300 dark:border-neutral-700 py-2.5 text-xs font-black text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                      >
                        الدخول للكورس
                      </a>
                      <a
                        href={courseEnrollUrl}
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-black transition-colors shadow-sm"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>دخول مجاني !</span>
                      </a>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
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
                      <div className="flex items-center gap-1.5">
                        <a
                          href={courseStandaloneUrl}
                          className="inline-flex items-center rounded-xl border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-black text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                        >
                          الدخول
                        </a>
                        <a
                          href={courseEnrollUrl}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white px-4 py-2 text-xs font-black transition-colors shadow-sm"
                        >
                          <span>الاشتراك الآن</span>
                          <ArrowLeft className="h-3.5 w-3.5 transform group-hover:-translate-x-1 transition-transform" />
                        </a>
                      </div>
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
