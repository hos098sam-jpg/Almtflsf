import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import {
  Radio,
  Calendar,
  Clock,
  Plus,
  Upload,
  Trash2,
  FolderOpen,
  FileText,
  Users,
  CheckCircle2,
  Play,
  RefreshCw,
  BookOpen,
  Sparkles,
  AlertCircle,
  X,
  Link2,
} from 'lucide-react';
import type { Course, LiveClassSession, LiveSessionMaterial, User } from '../types';
import { getClientAuthHeaders } from '../utils/authToken';
import { compressImage } from '../utils/imageUtils';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

interface LiveSessionsHubProps {
  mode: 'teacher' | 'student';
  currentUser: User | null;
  courses: Course[];
  filterCourseId?: string;
  onRequireAuth?: () => void;
  compact?: boolean;
}

export const LiveSessionsHub: React.FC<LiveSessionsHubProps> = ({
  mode,
  currentUser,
  courses,
  filterCourseId,
  onRequireAuth,
  compact = false,
}) => {
  const isStaff =
    mode === 'teacher' ||
    Boolean(
      currentUser &&
        (currentUser.role === 'teacher' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'assistant' ||
          currentUser.isAssistant)
    );

  const [sessions, setSessions] = useState<LiveClassSession[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [agoraConfig, setAgoraConfig] = useState<any>(null);
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Create session form state (Teacher)
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const liveCourses = courses.filter(
    (course) =>
      course.deliveryMode === 'live' ||
      (course.lessons || []).some((l) =>
        (l.videos || []).some(
          (v) => v?.sourceType === 'agora' || String(v?.url || '').startsWith('agora://')
        )
      )
  );
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    filterCourseId || liveCourses[0]?.id || ''
  );
  const [scheduledAt, setScheduledAt] = useState<string>(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
      d.getMinutes()
    )}`;
  });
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Kit / Material Bag state
  const [expandedKitSessionId, setExpandedKitSessionId] = useState<string | null>(null);
  const [uploadingForId, setUploadingForId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [extUrl, setExtUrl] = useState<string>('');
  const [extTitle, setExtTitle] = useState<string>('');
  const loadRequestSeqRef = React.useRef<number>(0);
  const locallyDeletedIdsRef = React.useRef<Set<string>>(new Set());
  const hasLoadedOnceRef = React.useRef<boolean>(false);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    setTimeout(() => setNotice(null), 4000);
  };

  useEffect(() => {
    const isSelectedLive = liveCourses.some((c) => c.id === selectedCourseId);
    if (!isSelectedLive && (filterCourseId || liveCourses[0]?.id)) {
      setSelectedCourseId(filterCourseId || liveCourses[0]?.id || '');
    }
  }, [courses, filterCourseId, selectedCourseId]);

  const loadSessions = useCallback(async () => {
    if (!currentUser?.id) {
      setLoading(false);
      return;
    }
    const reqSeq = ++loadRequestSeqRef.current;
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }
    try {
      const headers = await getClientAuthHeaders();
      if (!headers.Authorization) {
        if (reqSeq === loadRequestSeqRef.current) setLoading(false);
        return;
      }
      const q = filterCourseId ? `?courseId=${encodeURIComponent(filterCourseId)}` : '';
      const [sessRes, cfgRes] = await Promise.all([
        fetch(`/api/live/sessions${q}`, { headers, signal: AbortSignal.timeout(12000) }),
        isStaff
          ? fetch('/api/live/agora/config', { signal: AbortSignal.timeout(12000) }).then((r) => r.json()).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (reqSeq !== loadRequestSeqRef.current) return;
      const sessData = await sessRes.json().catch(() => null);
      if (reqSeq !== loadRequestSeqRef.current) return;
      if (sessRes.status === 401) {
        const isForceLogout = Boolean(
          sessData &&
            (sessData.code === 'FORCE_LOGOUT' ||
              sessData.forceLogout === true ||
              sessData.sessionKilled === true)
        );
        if (!isForceLogout) {
          setAuthError(null);
        }
      } else if (sessRes.ok && sessData?.success && Array.isArray(sessData.sessions)) {
        setAuthError(null);
        hasLoadedOnceRef.current = true;
        const filtered = (sessData.sessions as LiveClassSession[]).filter(
          (s) => s && !locallyDeletedIdsRef.current.has(String(s.id))
        );
        setSessions(filtered);
      } else if (!sessRes.ok && sessData?.error) {
        showToast(sessData.error, 'error');
      }
      if (cfgRes?.success) {
        setAgoraConfig(cfgRes);
      }
    } catch {
      // ignore transient error or timeout
    } finally {
      if (reqSeq === loadRequestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [currentUser?.id, filterCourseId, isStaff]);

  useEffect(() => {
    loadSessions();
    const poll = setInterval(() => {
      void loadSessions();
    }, 6000);
    const onLiveUpdated = () => {
      void loadSessions();
    };
    window.addEventListener('al_motafalsifa_live_sessions_updated', onLiveUpdated);

    let sbCh: any = null;
    if (isSupabaseConfigured() && currentUser?.id) {
      try {
        const sb = getSupabaseClient();
        if (sb) {
          const channelName = filterCourseId ? `live_course_${filterCourseId}` : 'live_sessions_global';
          sbCh = sb.channel(channelName, { config: { broadcast: { self: false } } });
          sbCh
            .on('broadcast', { event: 'live_status' }, () => {
              void loadSessions();
            })
            .subscribe();
        }
      } catch {}
    }

    return () => {
      clearInterval(poll);
      window.removeEventListener('al_motafalsifa_live_sessions_updated', onLiveUpdated);
      if (sbCh) {
        try { getSupabaseClient()?.removeChannel(sbCh); } catch {}
      }
    };
  }, [loadSessions, filterCourseId, currentUser?.id]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !selectedCourseId) {
      showToast('يرجى كتابة عنوان الحصة واختيار الكورس.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const targetCourse = courses.find((c) => c.id === selectedCourseId);
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/live/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          courseId: selectedCourseId,
          courseTitle: targetCourse?.title || '',
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString(),
          durationMinutes: Math.max(15, Number(durationMinutes) || 60),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.session) {
        setSessions((prev) => [data.session, ...prev]);
        setExpandedKitSessionId(data.session.id);
        setTitle('');
        setDescription('');
        setIsCreating(false);
        window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
        showToast('تم إنشاء موعد الحصة بنجاح! يمكنك الآن تجهيز حقيبة الحصة (PDF / فيديو / صور).', 'success');
      } else {
        if (res.status === 401) {
          setAuthError(data?.error || 'انتهت صلاحية الجلسة أو الرمز غير صالح. يرجى تسجيل الدخول مجدداً.');
        }
        showToast(data?.error || 'تعذر إنشاء الحصة.', 'error');
      }
    } catch {
      showToast('حدث خطأ أثناء إنشاء الحصة.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadMaterial = async (sessionId: string, file: File) => {
    setUploadingForId(sessionId);
    try {
      let base64Data = '';
      if (file.type.startsWith('image/')) {
        base64Data = await compressImage(file, { preset: 'general', maxWidth: 1000, quality: 0.75 });
      } else {
        base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${sessionId}/upload-material`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type.startsWith('image/') ? 'image/webp' : file.type,
          base64Data,
          title: file.name,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.material) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId ? { ...s, materials: [...(s.materials || []), data.material] } : s
          )
        );
        showToast('تمت إضافة الملف إلى حقيبة الحصة بنجاح ✅', 'success');
      } else {
        showToast(data?.error || 'فشل رفع الملف.', 'error');
      }
    } catch {
      showToast('حدث خطأ أثناء رفع الملف.', 'error');
    } finally {
      setUploadingForId(null);
    }
  };

  const handleAddExternalLink = async (session: LiveClassSession) => {
    const url = extUrl.trim();
    if (!url) return;
    const lower = url.toLowerCase();
    const type: 'pdf' | 'image' | 'video' = lower.includes('.pdf')
      ? 'pdf'
      : lower.match(/\.(png|jpg|jpeg|webp)/)
      ? 'image'
      : 'video';
    const newMat: LiveSessionMaterial = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      title: extTitle.trim() || 'ملف خارجي للحصة',
      url,
      uploadedAt: new Date().toISOString(),
    };
    const nextMats = [...(session.materials || []), newMat];
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/live/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: session.id,
          courseId: session.courseId,
          title: session.title,
          materials: nextMats,
        }),
      });
      if (res.ok) {
        setSessions((prev) =>
          prev.map((s) => (s.id === session.id ? { ...s, materials: nextMats } : s))
        );
        setExtUrl('');
        setExtTitle('');
        showToast('تمت إضافة الرابط لحقيبة الحصة ✅', 'success');
      }
    } catch {}
  };

  const handleRemoveMaterial = async (sessionId: string, materialId: string) => {
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/live/sessions/${sessionId}/materials/${materialId}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, materials: data.materials } : s))
        );
      }
    } catch {}
  };

  const navigateToLiveSession = (sess: LiveClassSession) => {
    const targetUrl = `/live/${encodeURIComponent(sess.id)}`;
    try {
      window.history.pushState(
        { liveSession: sess },
        '',
        targetUrl
      );
      window.dispatchEvent(new PopStateEvent('popstate', { state: { liveSession: sess } }));
    } catch {
      window.location.assign(targetUrl);
    }
  };

  const handleStartBroadcast = async (session: LiveClassSession, openToStudents: boolean) => {
    if (openToStudents && session.status !== 'live') {
      try {
        const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch(`/api/live/sessions/${session.id}/status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ status: 'live' }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          const updated = { ...session, status: 'live' as const, ...(data.session || {}) };
          setSessions((prev) => prev.map((s) => (s.id === session.id ? updated : s)));
          window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
          // Notify students immediately (even when started before its scheduled time)
          if (isSupabaseConfigured()) {
            const sb = getSupabaseClient();
            if (sb) {
              const targetChannels = [
                ...(session.courseId ? [`live_course_${session.courseId}`] : []),
                'live_sessions_global',
              ];
              for (const chName of targetChannels) {
                try {
                  const ch = sb.channel(chName, { config: { broadcast: { self: false } } });
                  await Promise.race([
                    new Promise<void>((resolve) => {
                      ch.subscribe(async (st: string) => {
                        if (st === 'SUBSCRIBED') {
                          try {
                            await ch.send({
                              type: 'broadcast',
                              event: 'live_status',
                              payload: { sessionId: session.id, courseId: session.courseId, status: 'live' },
                            });
                          } catch {}
                          resolve();
                        } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
                          resolve();
                        }
                      });
                    }),
                    new Promise<void>((resolve) => setTimeout(resolve, 700)),
                  ]);
                  try { sb.removeChannel(ch); } catch {}
                } catch {}
              }
            }
          }
          navigateToLiveSession(updated);
          return;
        }
        if (res.status === 401) {
          setAuthError(data?.error || 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.');
        }
        showToast(data?.error || 'تعذر تفعيل البث للطلاب.', 'error');
        return;
      } catch {
        showToast('تعذر الاتصال بالخادم لبدء البث.', 'error');
        return;
      }
    }
    navigateToLiveSession(session);
  };

  const handleEndSession = async (session: LiveClassSession) => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${session.id}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'ended' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (isSupabaseConfigured()) {
          const sb = getSupabaseClient();
          if (sb) {
            try {
              const ch = sb.channel(`live_room_${session.id}`, {
                config: { broadcast: { self: false } },
              });
              await Promise.race([
                new Promise<void>((resolve) => {
                  ch.subscribe(async (status: string) => {
                    if (status === 'SUBSCRIBED') {
                      try {
                        await ch.send({
                          type: 'broadcast',
                          event: 'live_event',
                          payload: {
                            type: 'session:status',
                            status: 'ended',
                            forceLeave: true,
                            sessionId: session.id,
                          },
                        });
                      } catch {}
                      resolve();
                    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                      resolve();
                    }
                  });
                }),
                new Promise<void>((resolve) => setTimeout(resolve, 1000)),
              ]);
              try {
                sb.removeChannel(ch);
              } catch {}
            } catch {}
          }
        }
        setSessions((prev) =>
          prev.map((s) => (s.id === session.id ? { ...s, status: 'ended', approvedSpeakerIds: [] } : s))
        );
        showToast('تم إنهاء البث وإخراج جميع الطلاب من الغرفة تلقائياً.', 'success');
      } else {
        if (res.status === 401) setAuthError(data?.error || 'انتهت صلاحية الجلسة.');
        showToast(data?.error || 'تعذر إنهاء الحصة.', 'error');
      }
    } catch {
      showToast('حدث خطأ أثناء إنهاء الحصة.', 'error');
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (deletingId) return;
    const targetSession = sessions.find((s) => s.id === sessionId);
    setDeletingId(sessionId);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/live/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        locallyDeletedIdsRef.current.add(String(sessionId));
        loadRequestSeqRef.current += 1;
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
        setConfirmDeleteId(null);
        window.dispatchEvent(new CustomEvent('al_motafalsifa_live_sessions_updated'));
        if (isSupabaseConfigured()) {
          const sb = getSupabaseClient();
          if (sb) {
            const targetChannels = [
              ...(targetSession?.courseId ? [`live_course_${targetSession.courseId}`] : []),
              'live_sessions_global',
            ];
            for (const chName of targetChannels) {
              try {
                const ch = sb.channel(chName, { config: { broadcast: { self: false } } });
                ch.subscribe(async (st: string) => {
                  if (st === 'SUBSCRIBED') {
                    try {
                      await ch.send({
                        type: 'broadcast',
                        event: 'live_status',
                        payload: { sessionId, courseId: targetSession?.courseId, status: 'deleted' },
                      });
                    } catch {}
                    try { sb.removeChannel(ch); } catch {}
                  } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
                    try { sb.removeChannel(ch); } catch {}
                  }
                });
              } catch {}
            }
          }
        }
        showToast('تم حذف الحصة بنجاح.', 'success');
      } else {
        if (res.status === 401) setAuthError(data?.error || 'انتهت صلاحية الجلسة.');
        showToast(data?.error || 'تعذر حذف الحصة.', 'error');
      }
    } catch {
      showToast('حدث خطأ أثناء حذف الحصة.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleBookSeat = async (sessionId: string) => {
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    setBookingId(sessionId);
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/live/sessions/${sessionId}/book`, {
        method: 'POST',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.session) {
        setSessions((prev) => prev.map((s) => (s.id === sessionId ? data.session : s)));
        showToast('تم تأكيد حجز مقعدك في الحصة بنجاح ✅', 'success');
      } else {
        showToast(data?.error || 'تعذر حجز المقعد.', 'error');
      }
    } catch {
      showToast('حدث خطأ أثناء الحجز.', 'error');
    } finally {
      setBookingId(null);
    }
  };

  const handleSwitchAgoraAccount = async (target: 1 | 2) => {
    try {
      const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/live/agora/switch-account', {
        method: 'POST',
        headers,
        body: JSON.stringify({ target }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setAgoraConfig(data);
        showToast(data.message || `تم التبديل إلى حساب البث المباشر #${target}`, 'success');
      }
    } catch {}
  };

  const visibleSessions = sessions.filter((s) => {
    if (filterCourseId && String(s.courseId) !== String(filterCourseId)) return false;
    if (isStaff) return true;
    const course = courses.find((c) => String(c.id) === String(s.courseId));
    if (!course) return true;
    const isEnrolled = Boolean(currentUser?.enrolledCourseIds?.map(String).includes(String(s.courseId)));
    return isEnrolled || Number(course.price || 0) === 0;
  });

  if (compact && !isStaff && visibleSessions.length === 0 && !loading) {
    return null;
  }

  return (
    <section
      dir="rtl"
      className={`rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-5 ${
        compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6'
      }`}
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="w-9 h-9 rounded-xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 text-[#E31B23] flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5" />
            </span>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              {isStaff ? 'استوديو الحصص المباشرة التفاعلية (Live Studio)' : 'الحصص المباشرة المجدولة'}
            </h2>
            {visibleSessions.some((s) => s.status === 'live') && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#E31B23] text-white text-[10px] font-black animate-pulse">
                بث مباشر جارٍ الآن 🔴
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isStaff
              ? 'أنشئي مواعيد الحصص، جهّزي حقيبة الملفات (PDF / صور / فيديو)، وابدئي البث التفاعلي بالسبورة مع طلابك.'
              : 'احجزي مقعدك في الحصص القادمة وادخلي غرفة البث المباشر التفاعلية مع المعلمة فور بدئها.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isStaff && agoraConfig && (
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
              <span className="px-2 text-slate-600 dark:text-slate-300">حساب البث المباشر:</span>
              <button
                type="button"
                onClick={() => handleSwitchAgoraAccount(1)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                  (agoraConfig.activeAccount || 1) === 1
                    ? 'bg-emerald-600 text-white font-black'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                #1 {agoraConfig.account1Configured ? '✅' : '⚪'}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchAgoraAccount(2)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                  agoraConfig.activeAccount === 2
                    ? 'bg-emerald-600 text-white font-black'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                #2 {agoraConfig.account2Configured ? '✅' : '⚪'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={loadSessions}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>

          {isStaff && (
            <button
              type="button"
              onClick={() => setIsCreating((v) => !v)}
              className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-[#E31B23]/20 cursor-pointer"
            >
              {isCreating ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{isCreating ? 'إغلاق النموذج' : 'جدولة حصة جديدة'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Agora Missing Credentials Banner (Staff Only) */}
      {isStaff && agoraConfig && !agoraConfig.account1Configured && !agoraConfig.account2Configured && (
        <div className="p-4 rounded-2xl bg-[#E31B23]/10 border border-[#E31B23]/30 text-[#151515] dark:text-white text-xs font-bold flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#E31B23] mt-0.5" />
          <div className="space-y-1">
            <p className="font-black text-[#E31B23]">حساب البث المباشر غير مربوط بعد على هذا الخادم</p>
            <p className="text-[11px] text-slate-700 dark:text-neutral-300 leading-relaxed">
              لن يعمل بث الصوت ومشاركة الشاشة إلا بعد إضافة متغير البيئة <span className="font-mono font-black">إعدادات البث المباشر</span> (و <span className="font-mono font-black"></span>) في إعدادات الخادم أو Cloudflare Pages.
            </p>
          </div>
        </div>
      )}

      {/* Session Expired / Auth Banner */}
      {authError && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{authError}</span>
          </div>
          {onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shrink-0 cursor-pointer transition-colors"
            >
              تسجيل الدخول لتجديد الجلسة
            </button>
          )}
        </div>
      )}

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-black flex items-center justify-between gap-2 border ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-[#E31B23]/10 border-[#E31B23]/20 text-[#B5121B] dark:text-[#FFFFFF]'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create Session Form (Teacher) */}
      {isStaff && isCreating && (
        <form
          onSubmit={handleCreateSession}
          className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4 text-xs font-bold"
        >
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#E31B23]" />
            <span>إنشاء موعد حصة بث مباشر جديدة</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 text-slate-700 dark:text-slate-300">عنوان الحصة *:</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: مراجعة ليلة الامتحان — الباب الأول فلسفة"
                className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block mb-1 text-slate-700 dark:text-slate-300">الكورس المباشر المرتبط *:</label>
              <select
                required
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              >
                {liveCourses.length === 0 ? (
                  <option value="">لا توجد كورسات بث مباشر — أنشئ كورساً بنوع (مباشر) أولاً</option>
                ) : (
                  liveCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 text-slate-700 dark:text-slate-300">موعد بدء الحصة:</label>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div>
              <label className="block mb-1 text-slate-700 dark:text-slate-300">المدة التقريبية (بالدقائق):</label>
              <input
                type="number"
                min={15}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block mb-1 text-slate-700 dark:text-slate-300">وصف مختصر (اختياري):</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="ملاحظات أو محاور الشرح التي سيتم تناولها في الحصة..."
              className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedCourseId}
              className="px-5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] disabled:opacity-50 text-white font-black cursor-pointer"
            >
              {submitting ? 'جاري الحفظ...' : 'حفظ وجدولة الحصة'}
            </button>
          </div>
        </form>
      )}

      {/* Sessions List */}
      {loading && visibleSessions.length === 0 ? (
        <div className="py-8 text-center text-xs font-bold text-slate-500">
          جاري تحميل الحصص المباشرة...
        </div>
      ) : visibleSessions.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-black text-slate-700 dark:text-slate-300">
            {isStaff
              ? 'لا توجد حصص بث مباشر مجدولة بعد'
              : 'لا توجد حصص بث مباشر مجدولة حالياً في كورساتك'}
          </p>
          <p className="text-xs text-slate-500">
            {isStaff
              ? 'اضغطي على "جدولة حصة جديدة" لإنشاء حصة وتجهيز حقيبة الملفات للطلاب.'
              : 'ستظهر هنا أي حصص مباشرة جديدة فور إضافتها من المعلمة لتتمكني من حجز مقعدك.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleSessions.map((sess) => {
            const isLive = sess.status === 'live';
            const isEnded = sess.status === 'ended';
            const isBooked = Boolean(
              (sess as any).isBookedByMe ||
                (currentUser && (sess.bookings || []).some((b) => String(b.studentId) === String(currentUser.id)))
            );
            const isKitExpanded = expandedKitSessionId === sess.id;
            const schedText = sess.scheduledAt
              ? new Date(sess.scheduledAt).toLocaleString('ar-EG', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'الآن';

            return (
              <div
                key={sess.id}
                className={`p-4 sm:p-5 rounded-2xl border transition-all space-y-4 ${
                  isLive
                    ? 'border-[#E31B23] bg-[#E31B23]/10 dark:bg-[#E31B23]/20 shadow-md'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                          isLive
                            ? 'bg-[#E31B23] text-white animate-pulse'
                            : isEnded
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-[#E31B23]/10 text-[#151515] dark:text-[#FFFFFF]'
                        }`}
                      >
                        {isLive ? '🔴 بث مباشر الآن' : isEnded ? 'انتهت الحصة' : '📅 مجدولة قريباً'}
                      </span>

                      {sess.courseTitle && (
                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5 text-[#E31B23]" />
                          <span>{sess.courseTitle}</span>
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                      {sess.title}
                    </h3>
                    {sess.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">{sess.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500 pt-1">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#E31B23]" />
                        <span>{schedText}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-amber-500" />
                        <span>{sess.durationMinutes || 60} دقيقة</span>
                      </span>
                      {isStaff && (
                        <>
                          <span className="flex items-center gap-1 text-[#E31B23] dark:text-[#E31B23]">
                            <Users className="w-3.5 h-3.5" />
                            <span>{(sess.bookings || []).length} حجز</span>
                          </span>
                          <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>{(sess.materials || []).length} ملفات في الحقيبة</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isStaff ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setExpandedKitSessionId(isKitExpanded ? null : sess.id)}
                          className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                          <span>حقيبة الحصة ({(sess.materials || []).length})</span>
                        </button>

                        {!isEnded && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartBroadcast(sess, false)}
                              className="px-3 py-2 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/20 text-xs font-black cursor-pointer"
                            >
                              تجهيز داخل الاستوديو
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartBroadcast(sess, true)}
                              className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-[#E31B23]/20 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>{isLive ? 'دخول البث النشط' : 'بدء البث المباشر للطلاب'}</span>
                            </button>
                          </>
                        )}

                        {isLive && (
                          <button
                            type="button"
                            onClick={() => handleEndSession(sess)}
                            className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black cursor-pointer"
                          >
                            إنهاء البث
                          </button>
                        )}

                        {confirmDeleteId === sess.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === sess.id}
                              onClick={() => handleDeleteSession(sess.id)}
                              className="px-3 py-2 rounded-xl bg-[#E31B23] text-white text-xs font-black cursor-pointer disabled:opacity-60"
                            >
                              {deletingId === sess.id ? 'جاري الحذف...' : 'تأكيد الحذف'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === sess.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(sess.id)}
                            className="p-2 rounded-xl bg-[#E31B23]/10 hover:bg-[#E31B23]/15 text-[#E31B23] cursor-pointer"
                            title="حذف الحصة"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    ) : (
                      /* Student Actions */
                      <>
                        {isLive ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (!currentUser) {
                                onRequireAuth?.();
                                return;
                              }
                              navigateToLiveSession(sess);
                            }}
                            className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-2 shadow-lg shadow-[#E31B23]/30 cursor-pointer"
                          >
                            <Radio className="w-4 h-4 animate-pulse" />
                            <span>دخول البث المباشر الآن</span>
                          </button>
                        ) : !isEnded ? (
                          isBooked ? (
                            <span className="px-4 py-2 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-black flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              <span>تم حجز مقعدك ✅ (بانتظار بدء المعلمة)</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={bookingId === sess.id}
                              onClick={() => handleBookSeat(sess.id)}
                              className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
                            >
                              <Calendar className="w-4 h-4" />
                              <span>{bookingId === sess.id ? 'جاري الحجز...' : 'احجزي مقعدك في الحصة'}</span>
                            </button>
                          )
                        ) : null}
                      </>
                    )}
                  </div>
                </div>

                {/* Expandable Teacher Material Kit (حقيبة الحصة) */}
                {isStaff && isKitExpanded && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-800 dark:text-slate-200">
                        تجهيز حقيبة الحصة (PDF، صور، فيديوهات MP4):
                      </span>
                      <label className="px-3.5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingForId === sess.id ? 'جاري الرفع...' : 'رفع ملف من الجهاز'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.mp4,.webm"
                          className="hidden"
                          disabled={uploadingForId === sess.id}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadMaterial(sess.id, f);
                          }}
                        />
                      </label>
                    </div>

                    {/* Add External Video / PDF Link */}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={extTitle}
                        onChange={(e) => setExtTitle(e.target.value)}
                        placeholder="عنوان الملف أو الفيديو"
                        className="sm:w-48 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="url"
                        value={extUrl}
                        onChange={(e) => setExtUrl(e.target.value)}
                        placeholder="أو ضع رابط مباشر (MP4 / PDF / صورة)"
                        className="flex-1 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddExternalLink(sess)}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>إضافة رابط</span>
                      </button>
                    </div>

                    {/* Kit items */}
                    {(sess.materials || []).length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {(sess.materials || []).map((m) => (
                          <div
                            key={m.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-4 h-4 text-[#E31B23] shrink-0" />
                              <span className="font-bold truncate">{m.title}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveMaterial(sess.id, m.id)}
                              className="p-1 text-[#E31B23] hover:bg-[#E31B23]/15 rounded-lg cursor-pointer"
                              title="حذف الملف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
