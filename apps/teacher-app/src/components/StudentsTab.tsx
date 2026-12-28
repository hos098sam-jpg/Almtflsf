import React, { useMemo, useState } from 'react';
import {
  Award,
  BookCheck,
  CheckCircle2,
  Plus,
  Search,
  Smartphone,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  grantExtraExamAttempt,
  resetStudentDevice,
  setStudentSubscription,
} from '../lib/api';
import type { Course, PlatformUser, StaffProfile } from '../types';

interface StudentsTabProps {
  profile: StaffProfile;
  accessToken: string;
  users: PlatformUser[];
  courses: Course[];
  onUsersChange: (nextUsers: PlatformUser[]) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const STUDENTS_PAGE_SIZE = 40;

export const StudentsTab: React.FC<StudentsTabProps> = ({
  profile,
  accessToken,
  users,
  courses,
  onUsersChange,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [enrollmentFilter, setEnrollmentFilter] = useState<'all' | 'subscribed' | 'free'>('all');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState(STUDENTS_PAGE_SIZE);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const students = useMemo(
    () => users.filter((u) => String(u.role || 'student').toLowerCase() === 'student'),
    [users]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      const enrolled = Array.isArray(st.enrolledCourseIds) ? st.enrolledCourseIds : [];
      if (enrollmentFilter === 'subscribed' && enrolled.length === 0) return false;
      if (enrollmentFilter === 'free' && enrolled.length > 0) return false;
      if (courseFilter !== 'all' && !enrolled.includes(courseFilter)) return false;
      if (!q) return true;
      return (
        String(st.name || '').toLowerCase().includes(q) ||
        String(st.phone || '').includes(q) ||
        String(st.parentPhone || '').includes(q) ||
        String(st.email || '').toLowerCase().includes(q)
      );
    });
  }, [students, search, enrollmentFilter, courseFilter]);

  const activeStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const handleToggleSubscription = async (
    student: PlatformUser,
    course: Course,
    isCurrentlyEnrolled: boolean
  ) => {
    const key = `${student.id}:${course.id}`;
    setBusyAction(key);
    try {
      const action = isCurrentlyEnrolled ? 'revoke' : 'grant';
      const res = await setStudentSubscription(
        action,
        {
          studentId: student.id,
          courseId: course.id,
          amount: course.price,
          studentPhone: student.phone,
          studentEmail: student.email,
        },
        accessToken
      );
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر تعديل اشتراك الطالب.', true);
        return;
      }
      const nextEnrolled = Array.isArray(res.data?.enrolledCourseIds)
        ? res.data.enrolledCourseIds
        : isCurrentlyEnrolled
        ? (student.enrolledCourseIds || []).filter((id) => id !== course.id)
        : Array.from(new Set([...(student.enrolledCourseIds || []), course.id]));

      onUsersChange(
        users.map((u) => (u.id === student.id ? { ...u, enrolledCourseIds: nextEnrolled } : u))
      );
      onNotify(
        res.data?.message ||
          (isCurrentlyEnrolled ? 'تم إلغاء الاشتراك بنجاح.' : 'تم تفعيل الكورس للطالب بنجاح.')
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleGrantAttempt = async (student: PlatformUser, examId: string, courseId?: string) => {
    const key = `attempt:${student.id}:${examId}`;
    setBusyAction(key);
    try {
      const res = await grantExtraExamAttempt(
        { studentId: student.id, examId, courseId },
        accessToken
      );
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر منح محاولة إضافية.', true);
        return;
      }
      const nextGrants = {
        ...(student.examAttemptGrants || {}),
        [examId]: (Number(student.examAttemptGrants?.[examId]) || 0) + 1,
      };
      onUsersChange(
        users.map((u) => (u.id === student.id ? { ...u, examAttemptGrants: nextGrants } : u))
      );
      onNotify(res.data?.message || 'تم منح الطالب محاولة إضافية (+1).');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetDevice = async (student: PlatformUser) => {
    setBusyAction(`device:${student.id}`);
    try {
      const res = await resetStudentDevice(student.id, accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر فك ارتباط الجهاز.', true);
        return;
      }
      onNotify(res.data?.message || 'تمت إعادة ضبط جهاز الطالب.');
    } finally {
      setBusyAction(null);
    }
  };

  const courseNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of courses) m.set(c.id, c.title);
    return m;
  }, [courses]);

  const examTitleById = useMemo(() => {
    const m = new Map<string, { title: string; courseId: string }>();
    for (const c of courses) {
      for (const ex of c.exams || []) m.set(ex.id, { title: ex.title, courseId: c.id });
      for (const l of c.lessons || []) {
        for (const ex of l.exams || []) m.set(ex.id, { title: ex.title, courseId: c.id });
        for (const v of l.videos || []) {
          if (v.quiz) m.set(v.quiz.id, { title: v.quiz.title, courseId: c.id });
        }
      }
    }
    return m;
  }, [courses]);

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
            إدارة الطلاب والاشتراكات ({students.length})
          </h1>
          <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
            عرض بيانات الطلاب، تفعيل وإلغاء اشتراكات الكورسات، ومتابعة نتائج الامتحانات ومنح محاولات إضافية
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-3.5 shadow-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#52525B] dark:text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(STUDENTS_PAGE_SIZE);
            }}
            placeholder="بحث بالاسم أو رقم هاتف الطالب أو ولي الأمر أو الإيميل..."
            className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          />
        </div>
        <select
          value={courseFilter}
          onChange={(e) => {
            setCourseFilter(e.target.value);
            setVisibleCount(STUDENTS_PAGE_SIZE);
          }}
          className="px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
        >
          <option value="all">كل الكورسات</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800">
          {[
            { id: 'all', label: 'الكل' },
            { id: 'subscribed', label: 'مشتركون' },
            { id: 'free', label: 'غير مشتركين' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setEnrollmentFilter(opt.id as 'all' | 'subscribed' | 'free');
                setVisibleCount(STUDENTS_PAGE_SIZE);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                enrollmentFilter === opt.id
                  ? 'bg-[#E31B23] text-white'
                  : 'text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] overflow-x-auto shadow-xs">
        <table className="w-full text-xs text-right">
          <thead className="bg-[#F3F4F6] dark:bg-[#0D0D0F] text-[#52525B] dark:text-neutral-400 border-b border-slate-200 dark:border-neutral-800">
            <tr>
              <th className="p-3.5 font-black">اسم الطالب</th>
              <th className="p-3.5 font-black">هاتف الطالب</th>
              <th className="p-3.5 font-black">هاتف ولي الأمر</th>
              <th className="p-3.5 font-black">الصف</th>
              <th className="p-3.5 font-black">الاشتراكات</th>
              <th className="p-3.5 font-black">المحفظة</th>
              <th className="p-3.5 font-black">تفاصيل وإدارة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800">
            {filtered.slice(0, visibleCount).map((st) => {
              const enrolledIds = Array.isArray(st.enrolledCourseIds) ? st.enrolledCourseIds : [];
              return (
                <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                  <td className="p-3.5 font-bold text-[#151515] dark:text-white">
                    <div>{st.name}</div>
                    {st.email && (
                      <div className="text-[11px] text-[#52525B] dark:text-neutral-500 font-normal" dir="ltr">
                        {st.email}
                      </div>
                    )}
                  </td>
                  <td className="p-3.5 font-mono-num text-[#151515] dark:text-neutral-200" dir="ltr">
                    {st.phone || '—'}
                  </td>
                  <td className="p-3.5 font-mono-num text-[#52525B] dark:text-neutral-400" dir="ltr">
                    {st.parentPhone || '—'}
                  </td>
                  <td className="p-3.5 text-[#151515] dark:text-neutral-300">{st.schoolYear || '—'}</td>
                  <td className="p-3.5">
                    {enrolledIds.length > 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">
                        {enrolledIds.length} كورس ({enrolledIds.slice(0, 2).map((id) => courseNameById.get(id) || id).join('، ')})
                      </span>
                    ) : (
                      <span className="text-[#52525B] dark:text-neutral-500">غير مشترك</span>
                    )}
                  </td>
                  <td className="p-3.5 font-mono-num text-[#151515] dark:text-neutral-200 font-bold">
                    {Number(st.walletBalance || 0)} ج.م
                  </td>
                  <td className="p-3.5">
                    <button
                      type="button"
                      onClick={() => setSelectedStudentId(st.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E31B23] dark:bg-[#0D0D0F] dark:hover:bg-[#E31B23] border border-[#E4E4E7] dark:border-neutral-800 hover:border-[#E31B23] text-xs font-bold text-[#151515] dark:text-white hover:text-white cursor-pointer transition-colors"
                    >
                      عرض وإدارة
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-[#52525B] dark:text-neutral-400">
                  لا يوجد طلاب مطابقون للبحث.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > visibleCount && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + STUDENTS_PAGE_SIZE)}
            className="px-5 py-2.5 rounded-2xl bg-white dark:bg-[#16161A] hover:bg-[#F3F4F6] dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-800 text-xs font-black text-[#151515] dark:text-white shadow-xs cursor-pointer tabular-nums"
          >
            عرض المزيد ({filtered.length - visibleCount} طالب متبقي)
          </button>
        </div>
      )}

      {activeStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-6 space-y-5 my-8 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-neutral-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/30 flex items-center justify-center text-[#E31B23]">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-[#151515] dark:text-white">{activeStudent.name}</h2>
                  <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5 tabular-nums">
                    {activeStudent.phone || '—'} · ولي الأمر: {activeStudent.parentPhone || '—'} · {activeStudent.schoolYear || '—'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setSelectedStudentId(null)}
                className="p-1.5 rounded-lg text-[#52525B] dark:text-neutral-400 hover:text-[#151515] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-black text-[#151515] dark:text-neutral-300 flex items-center gap-1.5">
                <BookCheck className="w-4 h-4 text-[#E31B23]" />
                <span>تفعيل وإلغاء اشتراكات الكورسات</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {courses.map((course) => {
                  const enrolled = (activeStudent.enrolledCourseIds || []).includes(course.id);
                  const isBusy = busyAction === `${activeStudent.id}:${course.id}`;
                  return (
                    <div
                      key={course.id}
                      className="p-3 rounded-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#151515] dark:text-white truncate">{course.title}</p>
                        <p className="text-[11px] text-[#52525B] dark:text-neutral-400 tabular-nums">
                          {Number(course.price) > 0 ? `${course.price} ج.م` : 'مجاني'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleSubscription(activeStudent, course, enrolled)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                          enrolled
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-600/20 dark:text-emerald-300 dark:border-emerald-600/40 hover:bg-[#E31B23]/15 hover:text-[#E31B23] hover:border-[#E31B23]/40'
                            : 'bg-[#E31B23] text-white hover:bg-[#B5121B]'
                        }`}
                      >
                        {enrolled ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        <span>{isBusy ? '...' : enrolled ? 'إلغاء' : 'تفعيل'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-black text-[#151515] dark:text-neutral-300 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-500" />
                <span>سجل الامتحانات والمحاولات</span>
              </h3>
              {Object.keys(activeStudent.examResults || {}).length === 0 ? (
                <p className="text-xs text-[#52525B] dark:text-neutral-500">لم يؤدِ الطالب امتحانات بعد.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-neutral-800 bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 rounded-2xl">
                  {Object.entries(activeStudent.examResults || {}).map(([examId, res]) => {
                    const meta = examTitleById.get(examId);
                    const grants = Number(activeStudent.examAttemptGrants?.[examId] || 0);
                    return (
                      <div key={examId} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-bold text-[#151515] dark:text-white">{meta?.title || examId}</p>
                          <p className="text-[11px] text-[#52525B] dark:text-neutral-400 tabular-nums">
                            الدرجة: {res.score}/{res.maxScore} ({res.percentage}%) · المحاولات الإضافية: {grants}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction === `attempt:${activeStudent.id}:${examId}`}
                          onClick={() => void handleGrantAttempt(activeStudent, examId, meta?.courseId)}
                          className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:border-amber-500/30 dark:text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>منح محاولة (+1)</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {profile.role === 'admin' && (
              <div className="pt-3 border-t border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-3">
                <div className="text-xs text-[#52525B] dark:text-neutral-400">
                  الجهاز المقترن:{' '}
                  <span className="text-[#151515] dark:text-white font-bold">
                    {activeStudent.currentDeviceName || 'غير مقيد'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busyAction === `device:${activeStudent.id}`}
                  onClick={() => void handleResetDevice(activeStudent)}
                  className="px-3.5 py-2 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-700 text-xs font-bold text-[#151515] dark:text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>فك ارتباط الجهاز</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
