import React, { useMemo, useState } from 'react';
import { Check, Copy, KeyRound, Plus, Search } from 'lucide-react';
import { saveAccessCodes } from '../lib/api';
import { generateCourseAccessCodes } from '../utils/teacherHelpers';
import type { Course, CourseAccessCode, StaffProfile } from '../types';

interface AccessCodesTabProps {
  profile: StaffProfile;
  accessToken: string;
  courses: Course[];
  codes: CourseAccessCode[];
  onCodesChange: (nextCodes: CourseAccessCode[]) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const CODES_PAGE_SIZE = 40;

export const AccessCodesTab: React.FC<AccessCodesTabProps> = ({
  profile,
  accessToken,
  courses,
  codes,
  onCodesChange,
  onNotify,
}) => {
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [usedFilter, setUsedFilter] = useState<'all' | 'unused' | 'used'>('all');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(CODES_PAGE_SIZE);
  const [genCourseId, setGenCourseId] = useState<string>(courses[0]?.id || '');
  const [genCount, setGenCount] = useState<number>(10);
  const [genPrefix, setGenPrefix] = useState<string>('PHILO');
  const [genNotes, setGenNotes] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  React.useEffect(() => {
    if (!genCourseId && courses[0]?.id) {
      setGenCourseId(courses[0].id);
    }
  }, [courses, genCourseId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return codes.filter((c) => {
      if (courseFilter !== 'all' && c.courseId !== courseFilter) return false;
      if (usedFilter === 'unused' && c.isUsed) return false;
      if (usedFilter === 'used' && !c.isUsed) return false;
      if (!q) return true;
      return (
        String(c.code || '').toLowerCase().includes(q) ||
        String(c.courseTitle || '').toLowerCase().includes(q) ||
        String(c.usedByStudentName || '').toLowerCase().includes(q) ||
        String(c.usedByStudentPhone || '').includes(q)
      );
    });
  }, [codes, courseFilter, usedFilter, search]);

  const unusedCount = filtered.filter((c) => !c.isUsed).length;

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onNotify('تعذر النسخ التلقائي للحافظة.', true);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourse = courses.find((c) => c.id === genCourseId);
    if (!targetCourse) {
      onNotify('اختر الكورس أولاً.', true);
      return;
    }
    setSaving(true);
    try {
      const freshBatch = generateCourseAccessCodes({
        courseId: targetCourse.id,
        courseTitle: targetCourse.title,
        teacherName: profile.name,
        count: genCount,
        prefix: genPrefix,
        notes: genNotes,
        existingCodes: codes,
      });
      const merged = [...freshBatch, ...codes];
      const res = await saveAccessCodes(merged, accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'فشل حفظ الأكواد الجديدة.', true);
        return;
      }
      onCodesChange(merged);
      setGenNotes('');
      onNotify(`تم توليد وحفظ ${freshBatch.length} كود جديد لكورس "${targetCourse.title}".`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
            أكواد تفعيل الكورسات ({codes.length})
          </h1>
          <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
            توليد دفعات أكواد للطلاب ومتابعة الأكواد المستخدمة والمتاحة
          </p>
        </div>
        {unusedCount > 0 && (
          <button
            type="button"
            onClick={() => {
              const list = filtered
                .filter((c) => !c.isUsed)
                .map((c) => `${c.code} (${c.courseTitle})`)
                .join('\n');
              void handleCopy(list, '__all__');
            }}
            className="px-4 py-2 rounded-2xl bg-white dark:bg-[#16161A] hover:bg-[#F3F4F6] dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-800 text-xs font-bold text-[#151515] dark:text-white flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            {copiedKey === '__all__' ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            <span>نسخ الأكواد المتاحة ({unusedCount})</span>
          </button>
        )}
      </div>

      <form
        onSubmit={handleGenerate}
        className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end shadow-xs"
      >
        <div className="lg:col-span-2 space-y-1">
          <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">الكورس</label>
          <select
            value={genCourseId}
            onChange={(e) => setGenCourseId(e.target.value)}
            required
            className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">عدد الأكواد</label>
          <input
            type="number"
            min={1}
            max={200}
            value={genCount}
            onChange={(e) => setGenCount(Number(e.target.value))}
            className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">البادئة (اختياري)</label>
          <input
            value={genPrefix}
            onChange={(e) => setGenPrefix(e.target.value)}
            dir="ltr"
            maxLength={6}
            className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num uppercase"
          />
        </div>
        <button
          type="submit"
          disabled={saving || courses.length === 0}
          className="py-2.5 px-4 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>{saving ? 'جارٍ التوليد...' : 'توليد وحفظ'}</span>
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-3.5 shadow-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#52525B] dark:text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(CODES_PAGE_SIZE);
            }}
            placeholder="بحث بالكود أو اسم الطالب أو الهاتف..."
            className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          />
        </div>
        <select
          value={courseFilter}
          onChange={(e) => {
            setCourseFilter(e.target.value);
            setVisibleCount(CODES_PAGE_SIZE);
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
            { id: 'unused', label: 'متاح' },
            { id: 'used', label: 'مستخدم' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setUsedFilter(opt.id as 'all' | 'unused' | 'used');
                setVisibleCount(CODES_PAGE_SIZE);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                usedFilter === opt.id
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
              <th className="p-3.5 font-black">الكود</th>
              <th className="p-3.5 font-black">الكورس</th>
              <th className="p-3.5 font-black">الحالة</th>
              <th className="p-3.5 font-black">المستخدم</th>
              <th className="p-3.5 font-black">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800">
            {filtered.slice(0, visibleCount).map((item) => (
              <tr key={item.code} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                <td className="p-3.5 font-mono-num font-bold text-[#151515] dark:text-white" dir="ltr">
                  {item.code}
                </td>
                <td className="p-3.5 text-[#151515] dark:text-neutral-300 font-bold">
                  {item.courseTitle || item.courseId}
                </td>
                <td className="p-3.5">
                  <span
                    className={
                      item.isUsed
                        ? 'text-[#52525B] dark:text-neutral-400 font-bold'
                        : 'text-emerald-700 dark:text-emerald-400 font-bold'
                    }
                  >
                    {item.isUsed ? 'مستخدم' : 'متاح للتفعيل'}
                  </span>
                </td>
                <td className="p-3.5 text-[#52525B] dark:text-neutral-300">
                  {item.isUsed
                    ? `${item.usedByStudentName || item.usedByStudentId || 'طالب'} ${item.usedByStudentPhone ? `(${item.usedByStudentPhone})` : ''}`
                    : '—'}
                </td>
                <td className="p-3.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.code, item.code)}
                    className="px-2.5 py-1 rounded-lg bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-800 text-[#151515] dark:text-neutral-200 flex items-center gap-1 cursor-pointer font-bold"
                  >
                    {copiedKey === item.code ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>نسخ</span>
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="p-8 text-center text-[#52525B] dark:text-neutral-400">
                  <KeyRound className="w-6 h-6 mx-auto mb-2 text-neutral-400" />
                  لا توجد أكواد مطابقة للفلتر الحالي.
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
            onClick={() => setVisibleCount((prev) => prev + CODES_PAGE_SIZE)}
            className="px-5 py-2.5 rounded-2xl bg-white dark:bg-[#16161A] hover:bg-[#F3F4F6] dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-800 text-xs font-black text-[#151515] dark:text-white shadow-xs cursor-pointer tabular-nums"
          >
            عرض المزيد ({filtered.length - visibleCount} كود متبقي)
          </button>
        </div>
      )}
    </div>
  );
};
