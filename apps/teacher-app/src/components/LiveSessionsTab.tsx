import React, { useState } from 'react';
import { Calendar, ExternalLink, Play, Plus, Radio, Square, Trash2, Users } from 'lucide-react';
import { deleteLiveSession, saveLiveSession, updateLiveSessionStatus } from '../lib/api';
import type { Course, LiveClassSession } from '../types';

interface LiveSessionsTabProps {
  accessToken: string;
  courses: Course[];
  sessions: LiveClassSession[];
  onSessionsChange: (nextSessions: LiveClassSession[]) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const LiveSessionsTab: React.FC<LiveSessionsTabProps> = ({
  accessToken,
  courses,
  sessions,
  onSessionsChange,
  onNotify,
}) => {
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledAt, setScheduledAt] = useState(() => new Date(Date.now() + 3600000).toISOString().slice(0, 16));
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!courseId && courses[0]?.id) setCourseId(courses[0].id);
  }, [courses, courseId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !title.trim()) return;
    setSaving(true);
    try {
      const selectedCourse = courses.find((c) => c.id === courseId);
      const res = await saveLiveSession(
        {
          courseId,
          courseTitle: selectedCourse?.title || '',
          title: title.trim(),
          description: description.trim(),
          scheduledAt: new Date(scheduledAt).toISOString(),
          durationMinutes: Math.max(15, Number(durationMinutes) || 60),
          status: 'scheduled',
        },
        accessToken
      );
      if (!res.ok || !res.data?.session) {
        onNotify(res.data?.error || 'تعذر إنشاء الحصة المباشرة.', true);
        return;
      }
      onSessionsChange([res.data.session, ...sessions]);
      setTitle('');
      setDescription('');
      onNotify('تم جدولة الحصة المباشرة بنجاح.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (session: LiveClassSession, status: 'scheduled' | 'live' | 'ended') => {
    const res = await updateLiveSessionStatus(session.id, status, accessToken);
    if (!res.ok) {
      onNotify(res.data?.error || 'تعذر تحديث حالة البث.', true);
      return;
    }
    onSessionsChange(
      sessions.map((s) => (s.id === session.id ? { ...s, status } : s))
    );
    onNotify(status === 'live' ? 'تم بدء البث المباشر للحصة.' : 'تم تحديث حالة الحصة.');
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    try {
      const res = await deleteLiveSession(id, accessToken);
      if (!res.ok) {
        onNotify(res.data?.error || 'تعذر حذف الحصة.', true);
        return;
      }
      onSessionsChange(sessions.filter((s) => s.id !== id));
      onNotify('تم حذف الحصة المباشرة.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-white">
          الحصص المباشرة ({sessions.length})
        </h1>
        <p className="text-xs text-[#52525B] dark:text-neutral-400 mt-0.5">
          جدولة وإدارة غرف البث المباشر المرتبطة بالكورسات
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end shadow-xs"
      >
        <div className="space-y-1">
          <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">الكورس</label>
          <select
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            required
            className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">عنوان الحصة</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="مراجعة ليلة الامتحان - لايف"
            className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">موعد البث</label>
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            dir="ltr"
            className="w-full px-3 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white"
          />
        </div>

        <div className="flex gap-2 items-end">
          <div className="w-24 space-y-1">
            <label className="text-xs font-bold text-[#151515] dark:text-neutral-300">المدة (د)</label>
            <input
              type="number"
              min={15}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full px-2.5 py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-neutral-800 text-xs text-[#151515] dark:text-white font-mono-num"
            />
          </div>
          <button
            type="submit"
            disabled={saving || courses.length === 0}
            className="flex-1 py-2.5 px-3 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>جدولة</span>
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {sessions.map((s) => (
          <div
            key={s.id}
            className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[24px] p-5 shadow-xs flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Radio
                  className={`w-4 h-4 ${
                    s.status === 'live'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : s.status === 'ended'
                      ? 'text-neutral-400'
                      : 'text-amber-500'
                  }`}
                />
                <h3 className="text-sm font-black text-[#151515] dark:text-white">{s.title}</h3>
                <span className="text-[11px] font-bold text-[#52525B] dark:text-neutral-400">
                  · {s.status === 'live' ? 'مباشر الآن' : s.status === 'ended' ? 'منتهية' : 'مجدولة'}
                </span>
              </div>
              <p className="text-xs text-[#52525B] dark:text-neutral-400 font-bold flex flex-wrap items-center gap-3">
                <span>{s.courseTitle || s.courseId}</span>
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{new Date(s.scheduledAt).toLocaleString('ar-EG')}</span>
                </span>
                <span className="flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{s.bookings?.length || 0} حجز</span>
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {s.status !== 'live' && (
                <button
                  type="button"
                  onClick={() => void handleStatus(s, 'live')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>تفعيل البث</span>
                </button>
              )}
              {s.status === 'live' && (
                <button
                  type="button"
                  onClick={() => void handleStatus(s, 'ended')}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>إنهاء البث</span>
                </button>
              )}
              <a
                href={`https://ms-souzan.pages.dev/?liveSession=${encodeURIComponent(s.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 dark:bg-[#0D0D0F] dark:hover:bg-neutral-800 border border-[#E4E4E7] dark:border-neutral-800 text-xs font-bold text-[#151515] dark:text-neutral-200 flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>استوديو البث</span>
              </a>
              <button
                type="button"
                aria-label={`حذف ${s.title}`}
                disabled={deletingId === s.id}
                onClick={() => void handleDelete(s.id)}
                className="p-2 rounded-xl bg-[#F3F4F6] hover:bg-[#E31B23]/15 dark:bg-[#0D0D0F] dark:hover:bg-[#E31B23]/15 border border-[#E4E4E7] dark:border-neutral-800 text-[#52525B] dark:text-neutral-400 hover:text-[#E31B23] cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
        {sessions.length === 0 && (
          <div className="bg-white dark:bg-[#16161A] border border-slate-200 dark:border-neutral-800 rounded-[28px] p-10 text-center text-xs font-bold text-[#52525B] dark:text-neutral-400 shadow-xs">
            لا توجد حصص مباشرة مجدولة حالياً.
          </div>
        )}
      </div>
    </div>
  );
};
