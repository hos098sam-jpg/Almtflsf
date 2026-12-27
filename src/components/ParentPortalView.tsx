import React, { useMemo, useState } from 'react';
import {
  Users,
  BookOpen,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  TrendingUp,
  School,
  LogOut,
  FileText,
  ShieldCheck,
  GraduationCap,
  PlayCircle,
  Eye,
} from 'lucide-react';
import { User, Course, CourseExam, LessonVideo, StudentExamSubmission, PlatformSettings } from '../types';
import { getSavedSubmissions, deduplicateSubmissions, fetchAndMergeSubmissions } from '../data/initialData';
import { getClientAuthHeaders } from '../utils/authToken';
import { isVideoCompleted } from '../utils/lessonProgress';
import { getVideoProgress } from '../utils/videoProgress';

interface ParentPortalViewProps {
  parentPhone: string;
  linkedStudents: User[];
  allCourses: Course[];
  platformSettings: PlatformSettings;
  onLogout: () => void;
  onBackToHome?: () => void;
}

interface CourseVideoProgressItem {
  key: string;
  title: string;
  lessonTitle: string;
  duration?: string;
  completed: boolean;
  percentage: number;
  lastUpdated: number;
}

interface CourseProgressSummary {
  course: Course;
  videos: CourseVideoProgressItem[];
  totalVideos: number;
  watchedVideos: number;
  inProgressVideos: number;
  avgWatchPercentage: number;
  totalExams: number;
  passedExams: number;
  progressPct: number;
}

export const ParentPortalView: React.FC<ParentPortalViewProps> = ({
  parentPhone,
  linkedStudents,
  allCourses,
  platformSettings,
  onLogout,
}) => {
  // If multiple children belong to this parent, let the parent switch which child to view
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    linkedStudents[0]?.id || ''
  );

  const selectedStudent =
    linkedStudents.find((s) => s.id === selectedStudentId) || linkedStudents[0];

  const [serverSubmissions, setServerSubmissions] = useState<StudentExamSubmission[] | null>(null);

  React.useEffect(() => {
    let isCurrent = true;
    const loadStudentDetails = async () => {
      fetchAndMergeSubmissions().catch(() => {});
      if (!selectedStudent?.id) return;
      try {
        const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/parents/student-details', {
          method: 'POST',
          headers,
          body: JSON.stringify({ studentId: selectedStudent.id }),
        });
        if (res.ok) {
          const data = await res.json();
          if (isCurrent && Array.isArray(data.submissions) && data.submissions.length > 0) {
            setServerSubmissions(data.submissions);
          }
        }
      } catch (err) {
        console.warn('Could not fetch server submissions for student:', err);
      }
    };
    loadStudentDetails();
    return () => {
      isCurrent = false;
    };
  }, [selectedStudent?.id]);

  React.useEffect(() => {
    const handleSubUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (Array.isArray(detail)) setServerSubmissions(detail);
    };
    window.addEventListener('al_motafalsifa_submissions_updated', handleSubUpdate);
    return () => window.removeEventListener('al_motafalsifa_submissions_updated', handleSubUpdate);
  }, []);

  // Read-only exam submissions for the selected student
  const allSubmissions = serverSubmissions || getSavedSubmissions();
  const studentSubmissions: StudentExamSubmission[] = useMemo(
    () =>
      deduplicateSubmissions(
        allSubmissions.filter(
          (sub) =>
            (selectedStudent && sub.studentId === selectedStudent.id) ||
            (selectedStudent && selectedStudent.phone && sub.studentPhone === selectedStudent.phone)
        )
      ),
    [allSubmissions, selectedStudent]
  );

  // Enrolled courses for the selected student
  const enrolledCourses = useMemo(
    () =>
      allCourses.filter((c) => selectedStudent?.enrolledCourseIds?.includes(c.id)),
    [allCourses, selectedStudent?.enrolledCourseIds]
  );

  const courseSummaries: CourseProgressSummary[] = useMemo(() => {
    if (!selectedStudent) return [];

    const passedSubmissionExamIds = new Set<string>(
      studentSubmissions
        .filter((sub) => sub.isSubmitted && (sub.passed || sub.percentage >= 60) && sub.examId)
        .map((sub) => String(sub.examId))
    );

    return enrolledCourses.map((course) => {
      const seenVideos = new Set<string>();
      const videos: CourseVideoProgressItem[] = [];

      const lessons = Array.isArray(course.lessons) ? course.lessons : [];
      for (const lesson of lessons) {
        const lessonVideos: LessonVideo[] = Array.isArray(lesson.videos) ? lesson.videos : [];
        for (const v of lessonVideos) {
          const key = String(v.id || v.url || '').trim();
          if (!key || seenVideos.has(key)) continue;
          seenVideos.add(key);

          const progressPrimary = getVideoProgress(key, selectedStudent.id);
          const progressAlt =
            v.id && v.url && v.id !== v.url
              ? getVideoProgress(v.url, selectedStudent.id)
              : null;

          const done =
            isVideoCompleted(key, selectedStudent) ||
            Boolean(v.id && isVideoCompleted(v.id, selectedStudent)) ||
            Boolean(v.url && isVideoCompleted(v.url, selectedStudent)) ||
            Boolean(progressAlt?.completed);

          const pct = done
            ? 100
            : Math.max(progressPrimary.percentage || 0, progressAlt?.percentage || 0);
          const lastUpdated = Math.max(progressPrimary.lastUpdated || 0, progressAlt?.lastUpdated || 0);

          videos.push({
            key,
            title: v.title || 'فيديو تعليمي',
            lessonTitle: lesson.title || 'درس',
            duration: v.duration,
            completed: done,
            percentage: pct,
            lastUpdated,
          });
        }
      }

      const seenExams = new Set<string>();
      const courseExams: CourseExam[] = [];
      const addExam = (ex?: CourseExam) => {
        if (!ex?.id || seenExams.has(ex.id)) return;
        seenExams.add(ex.id);
        courseExams.push(ex);
      };
      (Array.isArray(course.exams) ? course.exams : []).forEach(addExam);
      for (const lesson of lessons) {
        (Array.isArray(lesson.exams) ? lesson.exams : []).forEach(addExam);
        (Array.isArray(lesson.videos) ? lesson.videos : []).forEach((v) => addExam(v.quiz));
      }

      const totalVideos = videos.length > 0 ? videos.length : course.videosCount || 0;
      const watchedVideos = videos.filter((v) => v.completed).length;
      const inProgressVideos = videos.filter((v) => !v.completed && v.percentage > 0).length;
      const avgWatchPercentage =
        videos.length > 0
          ? Math.round(videos.reduce((acc, v) => acc + v.percentage, 0) / videos.length)
          : 0;

      const totalExams = courseExams.length > 0 ? courseExams.length : course.examsCount || 0;
      const passedExams = courseExams.filter(
        (ex) => Boolean(selectedStudent.examResults?.[ex.id]?.passed) || passedSubmissionExamIds.has(ex.id)
      ).length;

      const totalUnits = totalVideos + totalExams;
      const completedUnits = Math.min(totalVideos, watchedVideos) + Math.min(totalExams, passedExams);
      const progressPct = totalUnits > 0 ? Math.round((completedUnits / totalUnits) * 100) : 0;

      return {
        course,
        videos,
        totalVideos,
        watchedVideos,
        inProgressVideos,
        avgWatchPercentage,
        totalExams,
        passedExams,
        progressPct,
      };
    });
  }, [enrolledCourses, selectedStudent, studentSubmissions]);

  const totalEnrolledCount = enrolledCourses.length;

  const overallCourseProgressPct = useMemo(() => {
    if (courseSummaries.length === 0) return 0;
    const sum = courseSummaries.reduce((acc, item) => acc + item.progressPct, 0);
    return Math.round(sum / courseSummaries.length);
  }, [courseSummaries]);

  const totalVideosAcrossCourses = useMemo(
    () => courseSummaries.reduce((acc, item) => acc + item.totalVideos, 0),
    [courseSummaries]
  );

  const rawCompletedVideosCount = useMemo(
    () =>
      Object.values(selectedStudent?.completedVideos || {}).filter(Boolean).length,
    [selectedStudent?.completedVideos]
  );

  const totalWatchedVideosCount = useMemo(() => {
    const fromCourses = courseSummaries.reduce((acc, item) => acc + item.watchedVideos, 0);
    return Math.max(fromCourses, rawCompletedVideosCount);
  }, [courseSummaries, rawCompletedVideosCount]);

  const totalInProgressVideosCount = useMemo(
    () => courseSummaries.reduce((acc, item) => acc + item.inProgressVideos, 0),
    [courseSummaries]
  );

  const allVideoEntries = useMemo(
    () =>
      courseSummaries.flatMap((summary) =>
        summary.videos.map((v) => ({
          ...v,
          courseId: summary.course.id,
          courseTitle: summary.course.title,
        }))
      ),
    [courseSummaries]
  );

  const overallWatchPercentage = useMemo(() => {
    if (allVideoEntries.length > 0) {
      return Math.round(
        allVideoEntries.reduce((acc, v) => acc + v.percentage, 0) / allVideoEntries.length
      );
    }
    if (totalVideosAcrossCourses > 0) {
      return Math.min(100, Math.round((totalWatchedVideosCount / totalVideosAcrossCourses) * 100));
    }
    return 0;
  }, [allVideoEntries, totalVideosAcrossCourses, totalWatchedVideosCount]);

  const completedExamsList = Object.entries(selectedStudent?.examResults || {});
  const totalCompletedExamsCount = Math.max(
    completedExamsList.length,
    studentSubmissions.filter((s) => s.isSubmitted).length
  );

  let averagePercentage = 0;
  if (completedExamsList.length > 0) {
    const sum = completedExamsList.reduce((acc, [, val]) => acc + (val.percentage || 0), 0);
    averagePercentage = Math.round(sum / completedExamsList.length);
  } else if (studentSubmissions.length > 0) {
    const sum = studentSubmissions.reduce((acc, val) => acc + (val.percentage || 0), 0);
    averagePercentage = Math.round(sum / studentSubmissions.length);
  }

  const watchedOrStartedVideos = allVideoEntries.filter((v) => v.completed || v.percentage > 0);

  if (!selectedStudent) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-8 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[32px] text-center space-y-6 shadow-sm">
        <div className="w-16 h-16 bg-[#E31B23]/10 text-[#E31B23] rounded-2xl flex items-center justify-center mx-auto">
          <AlertCircle className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-black text-slate-900 dark:text-white">
            لم يتم العثور على طلاب مربوطين بهذا الحساب
          </h2>
          <p className="text-sm text-slate-600 dark:text-neutral-300 leading-relaxed">
            رقم ولي الأمر ({parentPhone || '—'}) غير مرتبط بأي طالب حالياً. تأكد من إدخال رقم ولي الأمر ورقم الطالب المسجلين بالمنصة.
          </p>
        </div>
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onLogout}
            className="px-6 py-2.5 bg-[#E31B23] text-white rounded-2xl font-bold text-xs hover:bg-[#B5121B] cursor-pointer flex items-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-fadeIn pb-16">
      {/* Top Banner & Child Selector */}
      <div className="bg-gradient-to-r from-slate-950 via-[#151515] to-slate-900 rounded-[36px] p-6 sm:p-10 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 bg-amber-400/20 text-amber-300 rounded-full text-xs font-black border border-amber-400/30">
                <Users className="w-4 h-4 text-amber-400" />
                <span>بوابة متابعة ولي الأمر • إحصائيات وتقدم الطالب</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-white">
                تقرير متابعة الطالب: {selectedStudent.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300">
                رقم ولي الأمر: <span className="font-mono font-bold text-amber-300" dir="ltr">{parentPhone || '—'}</span>
                {platformSettings.supervisorName ? ` • بإشراف: ${platformSettings.supervisorName}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2.5 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>

          {/* Read-only indicator banner */}
          <div className="p-4 rounded-2xl bg-white/10 border border-white/15 flex items-center gap-3 text-xs">
            <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="font-black text-white text-sm">
                وضع القراءة فقط — متابعة تقدم الطالب
              </div>
              <div className="text-[11px] text-slate-300 font-medium">
                تعرض هذه الصفحة نسبة تقدم الكورسات، الفيديوهات المشاهدة، نشاط المشاهدة، ونتائج الامتحانات للطالب المربوط برقمك دون صلاحية تعديل أو شراء.
              </div>
            </div>
          </div>

          {/* Switcher if multiple children are linked */}
          {linkedStudents.length > 1 && (
            <div className="pt-4 border-t border-white/10 flex items-center gap-2 overflow-x-auto">
              <span className="text-xs font-bold text-slate-400 shrink-0">الأبناء المسجلون:</span>
              {linkedStudents.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setSelectedStudentId(child.id)}
                  className={`px-4 py-2 rounded-2xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                    child.id === selectedStudent.id
                      ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                      : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>{child.name}</span>
                  {child.schoolYear && (
                    <span className="text-[10px] opacity-75">({child.schoolYear})</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Section 1: Student Info Card */}
      <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[32px] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-neutral-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center font-black text-xl">
              {(selectedStudent.name || 'ط').charAt(0)}
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">
                {selectedStudent.name || 'الطالب'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400 font-medium">
                رقم الطالب: <span className="font-mono" dir="ltr">{selectedStudent.phone || '—'}</span>
              </p>
            </div>
          </div>

          <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-black border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>متابعة قراءة فقط</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0D0D0F] border border-slate-100 dark:border-neutral-800 space-y-1">
            <span className="text-slate-400 font-bold flex items-center gap-1">
              <GraduationCap className="w-3.5 h-3.5 text-[#E31B23]" />
              <span>الصف الدراسي:</span>
            </span>
            <span className="text-slate-900 dark:text-white font-black block">
              {selectedStudent.schoolYear || 'غير محدد'}
            </span>
            {selectedStudent.division && (
              <span className="text-[11px] text-[#E31B23] font-bold block">
                {selectedStudent.division}
              </span>
            )}
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0D0D0F] border border-slate-100 dark:border-neutral-800 space-y-1">
            <span className="text-slate-400 font-bold flex items-center gap-1">
              <School className="w-3.5 h-3.5 text-[#E31B23]" />
              <span>المحافظة / المدرسة:</span>
            </span>
            <span className="text-slate-900 dark:text-white font-black block">
              {selectedStudent.schoolName || 'غير محددة'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-neutral-400 block">
              المحافظة: {selectedStudent.governorate || 'غير محددة'}
            </span>
          </div>
        </div>
      </div>

      {/* Section 2: Key Progress Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-3">
          <div className="w-10 h-10 rounded-xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              {overallCourseProgressPct}%
            </div>
            <div className="text-xs font-bold text-slate-500 dark:text-neutral-400">
              نسبة تقدم الكورسات
            </div>
          </div>
          <div className="text-[11px] text-[#E31B23] font-bold">
            إجمالي الكورسات المشترك فيها: {totalEnrolledCount}
          </div>
        </div>

        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <PlayCircle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-emerald-950 dark:text-emerald-300">
              {totalWatchedVideosCount}
              {totalVideosAcrossCourses > 0 ? (
                <span className="text-base font-bold text-slate-400"> / {totalVideosAcrossCourses}</span>
              ) : null}
            </div>
            <div className="text-xs font-bold text-slate-500 dark:text-neutral-400">
              الفيديوهات المشاهدة
            </div>
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">
            قيد المشاهدة حالياً: {totalInProgressVideosCount}
          </div>
        </div>

        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-amber-950 dark:text-amber-300">
              {totalCompletedExamsCount}
            </div>
            <div className="text-xs font-bold text-slate-500 dark:text-neutral-400">
              الامتحانات المكتملة
            </div>
          </div>
          <div className="text-[11px] text-amber-700 dark:text-amber-400 font-bold">
            متوسط الدرجات: {averagePercentage}%
          </div>
        </div>

        <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-5 sm:p-6 shadow-xs space-y-3">
          <div className="w-10 h-10 rounded-xl bg-[#F3F4F6] dark:bg-neutral-800 text-[#151515] dark:text-white flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-[#151515] dark:text-white">
              {overallWatchPercentage}%
            </div>
            <div className="text-xs font-bold text-slate-500 dark:text-neutral-400">
              معدل المشاهدة الإجمالي
            </div>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-neutral-300 font-bold">
            فيديوهات بها نشاط مشاهدة: {watchedOrStartedVideos.length}
          </div>
        </div>
      </div>

      {/* Section 3: Course by Course Progress (videos + exams combined) */}
      <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[32px] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="border-b border-slate-100 dark:border-neutral-800 pb-4">
          <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#E31B23]" />
            <span>نسبة التقدم في الكورسات المشترك بها</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
            تُحسب النسبة بناءً على الفيديوهات المشاهدة والامتحانات المجتازة في كل كورس
          </p>
        </div>

        {courseSummaries.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-neutral-400 text-center py-6">
            الطالب غير مشترك في أي كورس حالياً.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courseSummaries.map((item) => (
              <div
                key={item.course.id}
                className="p-5 rounded-2xl bg-slate-50 dark:bg-[#0D0D0F] border border-slate-200 dark:border-neutral-800 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <span className="text-[11px] font-black text-[#E31B23] bg-white dark:bg-[#16161A] px-2.5 py-0.5 rounded-full border border-[#E31B23]/20">
                      {item.course.subject || 'مادة دراسية'}
                    </span>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                      {item.course.title}
                    </h4>
                  </div>
                  <span className="text-xs font-black text-slate-900 dark:text-white font-mono shrink-0">
                    {item.progressPct}%
                  </span>
                </div>

                <div className="w-full bg-slate-200 dark:bg-neutral-800 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-[#E31B23] h-full rounded-full transition-all duration-500"
                    style={{ width: `${item.progressPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-bold text-slate-600 dark:text-neutral-300">
                  <div className="flex items-center gap-1">
                    <PlayCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      الفيديوهات: {item.watchedVideos} / {item.totalVideos}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      الامتحانات: {item.passedExams} / {item.totalExams}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-neutral-400 border-t border-slate-200/60 dark:border-neutral-800 pt-2">
                  <span>متوسط مشاهدة الكورس: {item.avgWatchPercentage}%</span>
                  <span
                    className={
                      item.progressPct === 100
                        ? 'text-emerald-700 dark:text-emerald-400 font-black'
                        : 'text-slate-600 dark:text-neutral-300'
                    }
                  >
                    {item.progressPct === 100 ? 'مكتمل بالكامل' : 'جاري الدراسة'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 4: Video Watching Log */}
      <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[32px] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-neutral-800 pb-4">
          <div>
            <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Eye className="w-5 h-5 text-[#E31B23]" />
              <span>تفاصيل المشاهدة والفيديوهات</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              الفيديوهات التي شاهدها الطالب أو بدأ في مشاهدتها ونسبة الإنجاز لكل فيديو
            </p>
          </div>
          <span className="text-xs font-bold text-slate-400">
            مكتمل: {totalWatchedVideosCount} • قيد المشاهدة: {totalInProgressVideosCount}
          </span>
        </div>

        {watchedOrStartedVideos.length === 0 ? (
          <div className="p-8 text-center bg-slate-50 dark:bg-[#0D0D0F] border border-slate-100 dark:border-neutral-800 rounded-2xl space-y-2">
            <PlayCircle className="w-8 h-8 text-slate-300 dark:text-neutral-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-neutral-200">
              لا توجد بيانات مشاهدة مسجلة بعد
            </p>
            <p className="text-xs text-slate-400">
              ستظهر هنا الفيديوهات التي شاهدها الطالب ونسبة المشاهدة فور توفرها.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {watchedOrStartedVideos.map((vid) => (
              <div
                key={`${vid.courseId}-${vid.key}`}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0D0D0F] border border-slate-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-black text-[#E31B23] bg-[#E31B23]/10 border border-[#E31B23]/20 px-2.5 py-0.5 rounded-full">
                      {vid.courseTitle}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-neutral-400">
                      {vid.lessonTitle}
                    </span>
                  </div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                    {vid.title}
                  </h4>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="w-24 bg-slate-200 dark:bg-neutral-800 h-2 rounded-full overflow-hidden">
                    <div
                      className={
                        vid.completed
                          ? 'bg-emerald-600 h-full rounded-full'
                          : 'bg-amber-500 h-full rounded-full'
                      }
                      style={{ width: `${vid.percentage}%` }}
                    />
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-black ${
                      vid.completed
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {vid.completed ? 'مكتمل (100%)' : `${vid.percentage}%`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 5: Exam Results Log */}
      <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[32px] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-neutral-800 pb-4">
          <div>
            <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#E31B23]" />
              <span>نتائج الامتحانات</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              سجل الامتحانات وتوقيت الدخول والتسليم والدرجات المعتمدة
            </p>
          </div>
          <span className="text-xs font-bold text-slate-400">
            إجمالي المحاولات المسجلة: {studentSubmissions.length}
          </span>
        </div>

        {studentSubmissions.length === 0 ? (
          <div className="p-8 text-center bg-slate-50 dark:bg-[#0D0D0F] border border-slate-100 dark:border-neutral-800 rounded-2xl space-y-2">
            <Clock className="w-8 h-8 text-slate-300 dark:text-neutral-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-neutral-200">
              لم يقم الطالب بدخول أي امتحان حتى الآن
            </p>
            <p className="text-xs text-slate-400">
              ستظهر هنا نتائج وتوقيتات كل امتحان فور تسليمه.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {studentSubmissions.map((sub, idx) => {
              const isPassed = sub.passed || sub.percentage >= 60;
              const isUnderReview = sub.status === 'under_review';

              return (
                <div
                  key={sub.submissionId ? `${sub.submissionId}-${idx}` : `sub-${idx}`}
                  className="border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-4 bg-slate-50/50 dark:bg-[#0D0D0F]"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-black text-[#E31B23] bg-[#E31B23]/10 border border-[#E31B23]/20 px-2.5 py-0.5 rounded-full">
                          {sub.courseTitle || 'كورس معتمد'}
                        </span>
                        {sub.lessonTitle && (
                          <span className="text-xs text-slate-500 dark:text-neutral-400 font-bold">
                            الدرس: {sub.lessonTitle}
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-black text-slate-900 dark:text-white">
                        {sub.examTitle}
                      </h4>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-xs font-bold text-slate-400">الدرجة:</div>
                        <div className="text-sm font-black text-slate-900 dark:text-white">
                          {sub.totalScore} / {sub.maxScore}
                        </div>
                      </div>

                      <div
                        className={`px-3.5 py-2 rounded-2xl font-black text-xs flex items-center gap-1.5 ${
                          isUnderReview
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : isPassed
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : 'bg-[#E31B23]/10 text-[#B5121B] dark:text-white border border-[#E31B23]/35'
                        }`}
                      >
                        {isUnderReview ? (
                          <>
                            <Clock className="w-4 h-4 text-amber-700" />
                            <span>قيد المراجعة ({sub.percentage}%)</span>
                          </>
                        ) : isPassed ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                            <span>اجتاز ({sub.percentage}%)</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4 text-[#E31B23]" />
                            <span>يحتاج إعادة ({sub.percentage}%)</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/60 dark:border-neutral-800 text-xs">
                    <div className="p-3 bg-white dark:bg-[#16161A] rounded-xl border border-slate-200/80 dark:border-neutral-800 flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 font-bold block">وقت الدخول:</span>
                        <span className="font-bold text-slate-800 dark:text-neutral-200 font-mono">
                          {sub.startedAt || 'غير مسجل'}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-white dark:bg-[#16161A] rounded-xl border border-slate-200/80 dark:border-neutral-800 flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 font-bold block">وقت التسليم:</span>
                        <span className="font-bold text-slate-800 dark:text-neutral-200 font-mono">
                          {sub.submittedAt || 'غير مسجل'}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-white dark:bg-[#16161A] rounded-xl border border-slate-200/80 dark:border-neutral-800 flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <HourglassIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 font-bold block">المدة المستغرقة:</span>
                        <span className="font-black text-amber-900 dark:text-amber-300 font-mono">
                          {sub.durationTakenFormatted || 'غير مسجل'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

function HourglassIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 22h14" />
      <path d="M5 2h14" />
      <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
      <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
    </svg>
  );
}
