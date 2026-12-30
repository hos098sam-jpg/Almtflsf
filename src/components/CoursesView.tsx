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
  Edit3,
  Trash2,
} from 'lucide-react';
import courseCoverFallback from '../assets/images/course_cover_fallback_1795340027848.jpg';
import { Course, User } from '../types';
import {
  saveCurrentUser,
  saveUsers,
  getSavedUsers,
  saveStudentEnrolledCourse,
  deleteCourseFromServer,
  saveCourses,
  syncCoursesToServer,
} from '../data/initialData';
import { toCleanUrlId } from '../utils/urlRouter';
import { CoursePostcardFrame } from './CoursePostcardFrame';
import { ConfirmDialog } from './ConfirmDialog';
import { CourseLessonManagerModal } from './CourseLessonManagerModal';

interface CoursesViewProps {
  courses: Course[];
  currentUser: User | null;
  teachers?: User[];
  onSelectCourse: (course: Course, tab?: 'lessons' | 'enroll' | 'about') => void;
  onSelectTeacher?: (teacher: User) => void;
  onUpdateUser?: (user: User) => void;
  onOpenAuth?: () => void;
  onUpdateCourses?: (courses: Course[]) => void;
}

export const CoursesView: React.FC<CoursesViewProps> = ({
  courses,
  currentUser,
  onSelectCourse,
  onUpdateUser,
  onOpenAuth,
  onUpdateCourses,
}) => {
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [managingCourse, setManagingCourse] = useState<Course | null>(null);
  const [courseToDelete, setCourseToDelete] = useState<Course | null>(null);
  const [isDeletingCourse, setIsDeletingCourse] = useState(false);

  const canManageCourses = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher')
  );

  const handleConfirmDeleteCourse = async () => {
    if (!courseToDelete) return;
    const target = courseToDelete;
    setIsDeletingCourse(true);
    try {
      await deleteCourseFromServer(target.id);
      const nextCourses = courses.filter((c) => c.id !== target.id);
      saveCourses(nextCourses, { immediate: true });
      syncCoursesToServer(nextCourses, { immediate: true }).catch(() => {});
      onUpdateCourses?.(nextCourses);
      setCourseToDelete(null);
    } catch {
      alert('حدث خطأ أثناء محاولة حذف الكورس');
    } finally {
      setIsDeletingCourse(false);
    }
  };

  const handleSaveCourseFromModal = (updatedCourse: Course) => {
    const nextCourses = courses.some((c) => c.id === updatedCourse.id)
      ? courses.map((c) => (c.id === updatedCourse.id ? updatedCourse : c))
      : [updatedCourse, ...courses];
    saveCourses(nextCourses, { immediate: true });
    syncCoursesToServer(nextCourses, { immediate: true }).catch(() => {});
    onUpdateCourses?.(nextCourses);
    setManagingCourse(null);
  };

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
        <div className="space-y-3 rounded-[32px] border border-[#16A34A]/35 bg-[#0D0D0F] p-6 text-white shadow-lg sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg bg-[#16A34A] px-3 py-1 text-xs font-extrabold text-white">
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
        <div className="grid grid-cols-1 gap-7 pt-5 px-2 sm:px-3 md:grid-cols-2 lg:grid-cols-3">
          {filteredCourses.map((course) => {
            const lessonsCount = course.lessons?.length || course.lessonsCount || 0;
            const videosCount =
              course.lessons?.reduce((sum, l) => sum + (l.videos?.length || 0), 0) ||
              course.videosCount ||
              0;
            const pdfsCount =
              course.lessons?.reduce((sum, l) => sum + (l.pdfs?.length || 0), 0) ||
              course.pdfsCount ||
              0;
            const examsCount =
              (course.exams?.length || 0) +
                (course.lessons?.reduce((sum, l) => sum + (l.exams?.length || 0), 0) || 0) ||
              course.examsCount ||
              0;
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
              <CoursePostcardFrame key={course.id} className="h-full">
                <div className="relative z-10 p-1">
                  {/* Cover Aspect Container */}
                  <a
                    href={courseStandaloneUrl}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        onSelectCourse(course, 'lessons');
                      }
                    }}
                    className="block relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-[#FFFFFF]/35 bg-[#151515] shadow-md cursor-pointer group/cover"
                  >
                    <img
                      src={course.coverImage || courseCoverFallback}
                      alt={`كورس ${course.title} - ${course.schoolYear}`}
                      className="h-full w-full object-cover opacity-90 transition-transform duration-500 group-hover/cover:scale-105"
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
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                    {/* Center Hover Play Button */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover/cover:opacity-100 transition-opacity duration-300 pointer-events-none">
                      <div className="h-12 w-12 rounded-full bg-[#E31B23]/95 border border-[#FFFFFF]/40 text-[#FFFFFF] flex items-center justify-center shadow-lg transform scale-75 group-hover/cover:scale-100 transition-transform duration-300">
                        <Play className="h-5 w-5 fill-current pr-0.5" />
                      </div>
                    </div>
                  </a>

                  {/* Course Body Information */}
                  <div className="pt-4 px-1.5 space-y-3.5">
                    {/* Title */}
                    <a
                      href={courseStandaloneUrl}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          onSelectCourse(course, 'lessons');
                        }
                      }}
                      className="block font-display line-clamp-2 text-base sm:text-lg font-black leading-snug text-[#FFFFFF] transition-colors hover:text-[#FFE4E4]"
                    >
                      <span className="ml-1.5 text-[#FFFFFF]/85 font-black">»</span>
                      {course.title}
                    </a>

                    {/* Academic Composition Badges Strip */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="flex items-center gap-1.5 rounded-xl bg-[#151515]/25 border border-[#FFFFFF]/20 px-2.5 py-2 text-[11px] font-bold text-[#FFFFFF]">
                        <Video className="h-3.5 w-3.5 text-[#FFFFFF] shrink-0" />
                        <span className="truncate">{videosCount > 0 ? `${videosCount} فيديو` : `${lessonsCount} درس`}</span>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-xl bg-[#151515]/25 border border-[#FFFFFF]/20 px-2.5 py-2 text-[11px] font-bold text-[#FFFFFF]">
                        <FileText className="h-3.5 w-3.5 text-[#FFFFFF] shrink-0" />
                        <span className="truncate">{pdfsCount > 0 ? `${pdfsCount} مذكرة` : 'مذكرة PDF'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-xl bg-[#151515]/25 border border-[#FFFFFF]/20 px-2.5 py-2 text-[11px] font-bold text-[#FFFFFF]">
                        <ClipboardCheck className="h-3.5 w-3.5 text-[#FFFFFF] shrink-0" />
                        <span className="truncate">{examsCount > 0 ? `${examsCount} كويز` : 'امتحان شامل'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Dashed Divider + Footer Call to Action (CTA) */}
                <div className="relative z-10 mt-4 px-2.5 pb-1.5">
                  <div className="border-t border-dashed border-[#FFFFFF]/55 pt-3.5">
                    {isEnrolled ? (
                      <a
                        href={courseStandaloneUrl}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                            e.preventDefault();
                            onSelectCourse(course, 'lessons');
                          }
                        }}
                        className="flex items-center justify-between rounded-xl bg-[#FFFFFF] px-4 py-2.5 text-xs font-black text-[#15803D] hover:bg-[#F3F4F6] shadow-sm transition-colors"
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
                          onClick={(e) => {
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                              e.preventDefault();
                              onSelectCourse(course, 'lessons');
                            }
                          }}
                          className="flex items-center justify-center rounded-xl bg-[#FFFFFF] py-2.5 text-xs font-black text-[#151515] hover:bg-[#F3F4F6] shadow-xs transition-colors"
                        >
                          الدخول للكورس
                        </a>
                        <a
                          href={courseEnrollUrl}
                          onClick={(e) => {
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                              e.preventDefault();
                              onSelectCourse(course, 'enroll');
                            }
                          }}
                          className="flex items-center justify-center gap-1.5 bg-[#151515] hover:bg-[#0D0D0F] text-[#FFFFFF] py-2.5 text-xs font-black -rotate-1 hover:rotate-0 [clip-path:polygon(4%_0%,100%_0%,96%_100%,0%_100%)] transition-all shadow-md"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[#4ADE80]" />
                          <span>دخول مجاني !</span>
                        </a>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {hasDiscount && (
                            <span className="font-mono-num text-xs text-[#FFFFFF]/70 line-through">
                              {course.originalPrice} ج.م
                            </span>
                          )}
                          <span className="font-mono-num font-black text-sm text-[#FFFFFF]">
                            {course.price} {course.priceCurrency || 'ج.م'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <a
                            href={courseStandaloneUrl}
                            onClick={(e) => {
                              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                e.preventDefault();
                                onSelectCourse(course, 'lessons');
                              }
                            }}
                            className="inline-flex items-center rounded-xl bg-[#FFFFFF] px-3 py-2 text-xs font-black text-[#151515] hover:bg-[#F3F4F6] shadow-xs transition-colors"
                          >
                            الدخول
                          </a>
                          <a
                            href={courseEnrollUrl}
                            onClick={(e) => {
                              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                e.preventDefault();
                                onSelectCourse(course, 'enroll');
                              }
                            }}
                            className="inline-flex items-center gap-1.5 bg-[#151515] hover:bg-[#0D0D0F] text-[#FFFFFF] px-4 py-2 text-xs font-black -rotate-1 hover:rotate-0 [clip-path:polygon(4%_0%,100%_0%,96%_100%,0%_100%)] transition-all shadow-md"
                          >
                            <span>الاشتراك الآن</span>
                            <ArrowLeft className="h-3.5 w-3.5 transform group-hover:-translate-x-1 transition-transform" />
                          </a>
                        </div>
                      </div>
                    )}

                    {canManageCourses && (
                      <div className="flex items-center gap-1.5 pt-2 border-t border-white/20">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setManagingCourse(course);
                          }}
                          className="flex-1 flex items-center justify-center gap-1 rounded-xl bg-white hover:bg-slate-100 text-[#151515] px-2.5 py-2 text-xs font-black shadow-sm transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#E31B23]" />
                          <span>تعديل الكورس والدروس</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setCourseToDelete(course);
                          }}
                          className="flex items-center justify-center gap-1 rounded-xl bg-red-600 hover:bg-red-700 text-white px-3 py-2 text-xs font-black shadow-sm transition-colors cursor-pointer"
                          title="حذف الكورس"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </CoursePostcardFrame>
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

      {/* Delete Course Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(courseToDelete)}
        title="حذف الكورس نهائياً"
        message={
          courseToDelete
            ? `هل أنت متأكد من رغبتك في حذف الكورس "${courseToDelete.title}"؟\nسيتم حذف جميع الدروس والفيديوهات والامتحانات التابعة له نهائياً.`
            : ''
        }
        confirmLabel={isDeletingCourse ? 'جاري الحذف...' : 'نعم، احذف الكورس'}
        onConfirm={handleConfirmDeleteCourse}
        onCancel={() => setCourseToDelete(null)}
      />

      {/* Course Lesson / Content Manager Modal */}
      {managingCourse && (
        <CourseLessonManagerModal
          isOpen={Boolean(managingCourse)}
          onClose={() => setManagingCourse(null)}
          course={managingCourse}
          onSaveCourse={handleSaveCourseFromModal}
        />
      )}
    </div>
  );
};
