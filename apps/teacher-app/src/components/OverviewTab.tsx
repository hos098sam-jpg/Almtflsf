import React from 'react';
import {
  Users,
  BookOpen,
  FileCheck2,
  MessageSquare,
  Plus,
  KeyRound,
  Video,
  HelpCircle,
  ChevronLeft,
  Upload,
} from 'lucide-react';
import courseCoverFallback from '../assets/course_cover_fallback.jpg';
import type { Course, LessonQAItem, StudentExamSubmission, SupportChatTicket } from '../types';
import type { TeacherOverviewStats } from '../utils/teacherHelpers';

export type TeacherTabId =
  | 'overview'
  | 'students'
  | 'courses'
  | 'upload_lesson'
  | 'grading'
  | 'inbox'
  | 'codes'
  | 'live'
  | 'team';

interface OverviewTabProps {
  teacherName: string;
  stats: TeacherOverviewStats;
  courses: Course[];
  submissions: StudentExamSubmission[];
  tickets: SupportChatTicket[];
  lessonQuestions: LessonQAItem[];
  onNavigate: (tab: TeacherTabId) => void;
  onOpenCourseStudio: (courseId: string) => void;
  onCreateNewCourse: () => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  teacherName,
  stats,
  courses,
  submissions,
  tickets,
  lessonQuestions,
  onNavigate,
  onOpenCourseStudio,
  onCreateNewCourse,
}) => {
  const pendingSubs = submissions.filter((s) => s.status === 'under_review').slice(0, 5);
  const unreadTickets = tickets.filter((t) => (t.unreadByAdmin || 0) > 0 || t.status === 'open').slice(0, 5);

  const kpis = [
    {
      label: 'إجمالي الطلاب',
      value: stats.totalStudents,
      sub: `${stats.subscribedStudents} طالب مشترك`,
      icon: <Users className="w-5 h-5" />,
      boxClass: 'bg-[#F3F4F6]/70 border-[#E4E4E7] dark:bg-[#16161A] dark:border-neutral-800',
      iconBoxClass: 'bg-[#151515] text-white dark:bg-white dark:text-[#151515]',
      tab: 'students' as TeacherTabId,
    },
    {
      label: 'الكورسات والدروس',
      value: stats.totalCourses,
      sub: `${stats.totalLessons} درس · ${stats.totalVideos} فيديو`,
      icon: <BookOpen className="w-5 h-5" />,
      boxClass: 'bg-[#E31B23]/10 border-[#E31B23]/20 dark:bg-[#E31B23]/10 dark:border-[#E31B23]/30',
      iconBoxClass: 'bg-[#E31B23] text-white',
      tab: 'courses' as TeacherTabId,
    },
    {
      label: 'تسليمات تنتظر التصحيح',
      value: stats.pendingGradingCount,
      sub: `${submissions.length} إجمالي التسليمات`,
      icon: <FileCheck2 className="w-5 h-5" />,
      boxClass: 'bg-amber-50/80 border-amber-200 dark:bg-amber-950/30 dark:border-amber-800/50',
      iconBoxClass: 'bg-amber-500 text-slate-950',
      tab: 'grading' as TeacherTabId,
    },
    {
      label: 'الرسائل وأسئلة الدروس',
      value: stats.openTicketsCount + stats.unresolvedQuestionsCount,
      sub: `${stats.openTicketsCount} تذكرة · ${stats.unresolvedQuestionsCount} سؤال درس`,
      icon: <MessageSquare className="w-5 h-5" />,
      boxClass: 'bg-emerald-50/80 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800/50',
      iconBoxClass: 'bg-emerald-600 text-white',
      tab: 'inbox' as TeacherTabId,
    },
  ];

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* Hero Banner matching StudentDashboard & TeacherShowcaseView */}
      <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-r from-[#151515] via-[#151515] to-slate-900 border border-[#B5121B]/40 p-6 sm:p-10 text-white shadow-2xl">
        <div className="absolute top-0 left-0 w-96 h-96 bg-[#E31B23]/15 rounded-full blur-3xl pointer-events-none -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-0 right-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none translate-x-1/3 translate-y-1/3" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#E31B23]/20 text-white border border-[#E31B23]/40">
                منصة المتفلسفة · لوحة المعلمة
              </span>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-400/20 text-amber-300 border border-amber-400/30">
                الفلسفة والمنطق
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              أهلاً بك، {teacherName}
            </h1>

            <p className="text-neutral-200 text-xs sm:text-sm leading-relaxed">
              متابعة شاملة للكورسات، رفع الدروس والفيديوهات والامتحانات، تصحيح تسليمات الطلاب، وإدارة اشتراكات وأكواد المنصة.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('upload_lesson')}
              className="px-5 py-3 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg shadow-[#E31B23]/30 cursor-pointer whitespace-nowrap shrink-0 transition-all active:scale-95"
            >
              <Upload className="w-4 h-4" />
              <span>رفع درس جديد</span>
            </button>
            <button
              type="button"
              onClick={onCreateNewCourse}
              className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة كورس جديد</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('codes')}
              className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>أكواد الكورسات</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('live')}
              className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Video className="w-4 h-4 text-emerald-400" />
              <span>حصة مباشرة</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main KPI Stat Cards matching TeacherShowcaseView */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onNavigate(item.tab)}
            className={`text-right p-5 rounded-[24px] border shadow-xs hover:shadow-md transition-all cursor-pointer space-y-3 ${item.boxClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#52525B] dark:text-neutral-300">{item.label}</span>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${item.iconBoxClass}`}>
                {item.icon}
              </div>
            </div>
            <div className="text-3xl font-black text-[#151515] dark:text-white font-mono-num">
              {item.value}
            </div>
            <div className="text-xs text-[#52525B] dark:text-neutral-400 font-bold flex items-center justify-between">
              <span>{item.sub}</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-black text-[#151515] dark:text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <FileCheck2 className="w-4 h-4" />
              </span>
              <span>أوراق تنتظر التصحيح اليدوي ({stats.pendingGradingCount})</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('grading')}
              className="text-xs font-bold text-[#E31B23] hover:underline cursor-pointer"
            >
              عرض الكل
            </button>
          </div>
          {pendingSubs.length === 0 ? (
            <div className="rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-dashed border-slate-200 dark:border-neutral-800 py-8 text-center">
              <p className="text-xs font-bold text-[#52525B] dark:text-neutral-400">
                لا توجد تسليمات مقالية بانتظار التصحيح حالياً.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-neutral-800">
              {pendingSubs.map((sub) => (
                <div key={sub.id || sub.submissionId} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-[#151515] dark:text-white truncate">
                      {sub.studentName || sub.studentId}
                    </p>
                    <p className="text-[11px] text-[#52525B] dark:text-neutral-400 truncate mt-0.5">
                      {sub.examTitle || sub.examId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('grading')}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[11px] font-bold cursor-pointer shrink-0 hover:bg-amber-100 dark:hover:bg-amber-500/25"
                  >
                    تصحيح الآن
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-black text-[#151515] dark:text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <HelpCircle className="w-4 h-4" />
              </span>
              <span>أحدث الرسائل وأسئلة الطلاب</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('inbox')}
              className="text-xs font-bold text-[#E31B23] hover:underline cursor-pointer"
            >
              فتح البريد
            </button>
          </div>
          {unreadTickets.length === 0 && lessonQuestions.length === 0 ? (
            <div className="rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-dashed border-slate-200 dark:border-neutral-800 py-8 text-center">
              <p className="text-xs font-bold text-[#52525B] dark:text-neutral-400">
                لا توجد رسائل أو أسئلة مفتوحة حالياً.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-neutral-800">
              {unreadTickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onNavigate('inbox')}
                  className="w-full py-3 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-white/[0.02] rounded-lg px-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-[#151515] dark:text-white truncate">{t.studentName}</p>
                    <p className="text-[11px] text-[#52525B] dark:text-neutral-400 truncate mt-0.5">{t.lastMessageText}</p>
                  </div>
                  <span className="text-[11px] text-[#52525B] dark:text-neutral-400 font-mono-num shrink-0">{t.lastMessageAt}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Courses Section matching StudentDashboard Course Cards */}
      <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-black text-[#151515] dark:text-white">
            الكورسات الحالية ({courses.length})
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('courses')}
            className="text-xs font-bold text-[#E31B23] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>إدارة كل الكورسات</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
        {courses.length === 0 ? (
          <div className="py-8 text-center space-y-3 rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-dashed border-slate-200 dark:border-neutral-800">
            <p className="text-xs font-bold text-[#52525B] dark:text-neutral-400">لا توجد كورسات مضافة بعد.</p>
            <button
              type="button"
              onClick={onCreateNewCourse}
              className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black cursor-pointer"
            >
              إنشاء أول كورس
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {courses.slice(0, 6).map((c) => {
              const lessonsCount = Array.isArray(c.lessons) ? c.lessons.length : (c.lessonsCount || 0);
              const videosCount = (c.lessons || []).reduce((sum, l) => sum + (l.videos?.length || 0), 0) || (c.videosCount || 0);
              return (
                <div
                  key={c.id}
                  className="p-4 rounded-[24px] bg-[#F3F4F6]/60 dark:bg-[#0D0D0F] border border-slate-200 dark:border-neutral-800 hover:border-[#E31B23] transition-all flex flex-col justify-between gap-3.5 group"
                >
                  <div className="space-y-3">
                    <div className="relative h-36 rounded-2xl overflow-hidden bg-slate-200 dark:bg-neutral-900">
                      <img
                        src={c.coverImage || courseCoverFallback}
                        alt={c.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== courseCoverFallback) {
                            e.currentTarget.src = courseCoverFallback;
                          }
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[10px] font-black bg-[#151515]/85 text-white backdrop-blur-xs">
                        {c.schoolYear}
                      </span>
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[10px] font-black bg-[#E31B23] text-white font-mono-num">
                        {Number(c.price) > 0 ? `${c.price} ج.م` : 'مجاني'}
                      </span>
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-[#151515] dark:text-white truncate">{c.title}</h3>
                      <p className="text-[11px] text-[#52525B] dark:text-neutral-400 font-bold mt-1">
                        {lessonsCount} درس تفاعلي · {videosCount} فيديو شرح
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCourseStudio(c.id)}
                    className="w-full py-2.5 rounded-xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 hover:bg-[#E31B23] text-[#E31B23] dark:text-white hover:text-white text-xs font-black transition-all cursor-pointer"
                  >
                    إدارة الدروس والفيديوهات والامتحانات
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
