/// <reference types="vite/client" />
import { getSupabase } from './supabase';
import type {
  Course,
  CourseAccessCode,
  EssayGradingResult,
  LessonQAItem,
  LiveClassSession,
  MuxStatusSnapshot,
  PlatformUser,
  StudentExamSubmission,
  SupportChatTicket,
} from '../types';

export const API_BASE_URL = String(
  import.meta.env.VITE_API_BASE_URL || 'https://ms-souzan.pages.dev'
)
  .trim()
  .replace(/\/+$/, '');

async function resolveBearerToken(explicitToken?: string): Promise<string> {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const sb = getSupabase();
  if (sb) {
    try {
      const { data } = await sb.auth.getSession();
      if (data?.session?.access_token) return data.session.access_token;
    } catch {
      // ignore
    }
  }
  return '';
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: any;
    token?: string;
    isFormData?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const token = await resolveBearerToken(options.token);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!options.isFormData) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timeoutDuration = options.timeoutMs ?? (options.isFormData ? 120000 : 18000);
  const timer = setTimeout(() => controller.abort(), timeoutDuration);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      signal: controller.signal,
      ...(options.body !== undefined
        ? { body: options.isFormData ? options.body : JSON.stringify(options.body) }
        : {}),
    });

    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    const timedOut = err?.name === 'AbortError';
    return {
      ok: false,
      status: timedOut ? 408 : 0,
      data: { error: timedOut ? 'انتهت مهلة الاتصال بالخادم.' : 'تعذر الاتصال بالخادم.' } as T,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPlatformData(token?: string): Promise<{
  ok: boolean;
  courses: Course[];
  users: PlatformUser[];
  error?: string;
}> {
  const res = await apiRequest<any>('/api/platform-data', { token });
  if (!res.ok) {
    return {
      ok: false,
      courses: [],
      users: [],
      error: res.data?.error || 'تعذر تحميل بيانات المنصة من الخادم.',
    };
  }
  return {
    ok: true,
    courses: Array.isArray(res.data?.courses) ? res.data.courses : [],
    users: Array.isArray(res.data?.users) ? res.data.users : [],
  };
}

export async function saveCoursesToServer(courses: Course[], token?: string) {
  return apiRequest<{ success?: boolean; error?: string }>('/api/courses/save', {
    method: 'POST',
    body: { courses },
    token,
  });
}

export async function deleteCourseFromServer(courseId: string, token?: string) {
  return apiRequest<{ success?: boolean; error?: string }>(
    `/api/courses/${encodeURIComponent(courseId)}`,
    { method: 'DELETE', token }
  );
}

export async function uploadPdfFileToServer(file: File, token?: string) {
  const fd = new FormData();
  fd.append('file', file);
  return apiRequest<{ success?: boolean; fileUrl?: string; error?: string }>(
    '/api/courses/upload-pdf',
    { method: 'POST', body: fd, token, isFormData: true }
  );
}

export async function uploadImageToServer(
  dataUrl: string,
  folder: string,
  token?: string
) {
  return apiRequest<{ success?: boolean; url?: string; error?: string }>(
    '/api/storage/upload-image',
    { method: 'POST', body: { dataUrl, folder }, token }
  );
}

export async function fetchSubmissions(token?: string): Promise<StudentExamSubmission[]> {
  const res = await apiRequest<{ success?: boolean; submissions?: StudentExamSubmission[] }>(
    '/api/submissions',
    { token }
  );
  return res.ok && Array.isArray(res.data?.submissions) ? res.data.submissions : [];
}

export async function submitEssayGrades(
  submissionId: string,
  essayGrades: Record<string, EssayGradingResult>,
  token?: string
) {
  return apiRequest<{ success?: boolean; submission?: StudentExamSubmission; error?: string }>(
    '/api/teacher/grade-essay',
    { method: 'POST', body: { submissionId, essayGrades }, token }
  );
}

export async function grantExtraExamAttempt(
  payload: { studentId: string; examId: string; courseId?: string },
  token?: string
) {
  return apiRequest<{ success?: boolean; effectiveMaxAttempts?: number; message?: string; error?: string }>(
    '/api/admin/exams/grant-attempt',
    { method: 'POST', body: payload, token }
  );
}

export async function setStudentSubscription(
  action: 'grant' | 'revoke',
  payload: { studentId: string; courseId: string; amount?: number; studentPhone?: string; studentEmail?: string },
  token?: string
) {
  return apiRequest<{ success?: boolean; enrolledCourseIds?: string[]; user?: PlatformUser; message?: string; error?: string }>(
    `/api/admin/subscriptions/${action}`,
    { method: 'POST', body: payload, token }
  );
}

export async function resetStudentDevice(studentId: string, token?: string) {
  return apiRequest<{ success?: boolean; user?: PlatformUser; message?: string; error?: string }>(
    '/api/admin/reset-student-device',
    { method: 'POST', body: { studentId }, token }
  );
}

export async function fetchAccessCodes(token?: string): Promise<CourseAccessCode[]> {
  const res = await apiRequest<{ success?: boolean; codes?: CourseAccessCode[] }>(
    '/api/access-codes',
    { token }
  );
  return res.ok && Array.isArray(res.data?.codes) ? res.data.codes : [];
}

export async function saveAccessCodes(codes: CourseAccessCode[], token?: string) {
  return apiRequest<{ success?: boolean; codes?: CourseAccessCode[]; error?: string }>(
    '/api/access-codes/save',
    { method: 'POST', body: { codes }, token }
  );
}

export async function fetchLiveSessions(token?: string): Promise<LiveClassSession[]> {
  const res = await apiRequest<{ success?: boolean; sessions?: LiveClassSession[] }>(
    '/api/live/sessions',
    { token }
  );
  return res.ok && Array.isArray(res.data?.sessions) ? res.data.sessions : [];
}

export async function saveLiveSession(
  payload: {
    id?: string;
    courseId: string;
    courseTitle?: string;
    title: string;
    description?: string;
    scheduledAt: string;
    durationMinutes: number;
    status?: 'scheduled' | 'live' | 'ended';
  },
  token?: string
) {
  return apiRequest<{ success?: boolean; session?: LiveClassSession; error?: string }>(
    '/api/live/sessions',
    { method: 'POST', body: payload, token }
  );
}

export async function updateLiveSessionStatus(
  id: string,
  status: 'scheduled' | 'live' | 'ended',
  token?: string
) {
  return apiRequest<{ success?: boolean; session?: LiveClassSession; error?: string }>(
    `/api/live/sessions/${encodeURIComponent(id)}/status`,
    { method: 'POST', body: { status }, token }
  );
}

export async function deleteLiveSession(id: string, token?: string) {
  return apiRequest<{ success?: boolean; error?: string }>(
    `/api/live/sessions/${encodeURIComponent(id)}`,
    { method: 'DELETE', token }
  );
}

export async function fetchSupportTickets(token?: string): Promise<SupportChatTicket[]> {
  const res = await apiRequest<{ success?: boolean; tickets?: SupportChatTicket[] }>(
    '/api/support-chat/tickets',
    { token }
  );
  return res.ok && Array.isArray(res.data?.tickets) ? res.data.tickets : [];
}

export async function sendSupportTicketReply(
  ticketId: string,
  text: string,
  token?: string
) {
  return apiRequest<{ success?: boolean; ticket?: SupportChatTicket; error?: string }>(
    '/api/support-chat/message',
    { method: 'POST', body: { ticketId, sender: 'admin', text }, token }
  );
}

export async function markSupportTicketRead(
  ticketId: string,
  status?: 'open' | 'resolved',
  token?: string
) {
  return apiRequest<{ success?: boolean; error?: string }>(
    '/api/support-chat/mark-read',
    { method: 'POST', body: { ticketId, ...(status ? { status } : {}) }, token }
  );
}

export async function fetchLessonQA(token?: string): Promise<LessonQAItem[]> {
  const res = await apiRequest<{ items?: LessonQAItem[] }>('/api/lesson-qa', { token });
  return res.ok && Array.isArray(res.data?.items) ? res.data.items : [];
}

export async function replyLessonQA(
  qaId: string,
  text: string,
  authorName: string,
  token?: string
) {
  return apiRequest<{ success?: boolean; item?: LessonQAItem; items?: LessonQAItem[]; error?: string }>(
    `/api/lesson-qa/${encodeURIComponent(qaId)}/reply`,
    { method: 'POST', body: { text, authorName }, token }
  );
}

export async function deleteLessonQA(qaId: string, token?: string) {
  return apiRequest<{ success?: boolean; items?: LessonQAItem[]; error?: string }>(
    `/api/lesson-qa/${encodeURIComponent(qaId)}`,
    { method: 'DELETE', token }
  );
}

export async function fetchMuxDualStatus(token?: string): Promise<MuxStatusSnapshot | null> {
  const res = await apiRequest<any>('/api/mux/dual-account/status', { token });
  if (!res.ok) return null;
  return {
    muxActiveAccount: res.data?.muxActiveAccount === 2 ? 2 : 1,
    account1Configured: Boolean(res.data?.account1Configured),
    account2Configured: Boolean(res.data?.account2Configured),
    account1Label: res.data?.account1Label,
    account2Label: res.data?.account2Label,
  };
}

export async function switchMuxAccount(target: 1 | 2, token?: string) {
  return apiRequest<any>('/api/mux/dual-account/switch', {
    method: 'POST',
    body: { target },
    token,
  });
}

export async function deleteMuxVideo(
  payload: { courseId: string; videoId?: string; assetId?: string; playbackId?: string; url?: string },
  token?: string
) {
  return apiRequest<{ success?: boolean; error?: string }>('/api/mux/delete', {
    method: 'POST',
    body: payload,
    token,
  });
}

export async function uploadVideoToMux(params: {
  courseId: string;
  title: string;
  file: File;
  token?: string;
  onProgress?: (pct: number, stage: 'uploading' | 'processing' | 'ready') => void;
}): Promise<{ ok: boolean; playbackId?: string; assetId?: string; url?: string; error?: string }> {
  const initRes = await apiRequest<any>('/api/mux/upload/init', {
    method: 'POST',
    body: { courseId: params.courseId, title: params.title },
    token: params.token,
  });
  if (!initRes.ok || !initRes.data?.uploadUrl || !initRes.data?.uploadId) {
    return { ok: false, error: initRes.data?.error || 'تعذر تهيئة رابط رفع الفيديو.' };
  }

  const uploadUrl: string = initRes.data.uploadUrl;
  const uploadId: string = initRes.data.uploadId;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && params.onProgress) {
        params.onProgress(Math.round((ev.loaded / ev.total) * 100), 'uploading');
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`فشل رفع الملف (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('تعذر الاتصال بخادم رفع الفيديو.'));
    xhr.send(params.file);
  });

  params.onProgress?.(100, 'processing');

  for (let attempt = 0; attempt < 45; attempt++) {
    await new Promise((r) => setTimeout(r, 2500));
    const st = await apiRequest<any>(
      `/api/mux/upload/${encodeURIComponent(uploadId)}/status?courseId=${encodeURIComponent(params.courseId)}`,
      { token: params.token }
    );
    if (st.ok && st.data?.status === 'ready' && st.data?.playbackId) {
      params.onProgress?.(100, 'ready');
      return {
        ok: true,
        playbackId: st.data.playbackId,
        assetId: st.data.assetId || undefined,
        url: st.data.playbackUrl || `https://stream.mux.com/${st.data.playbackId}.m3u8`,
      };
    }
    if (st.ok && st.data?.status === 'errored') {
      return { ok: false, error: 'فشلت معالجة الفيديو على سيرفر الفيديو.' };
    }
  }

  return { ok: false, error: 'استغرقت معالجة الفيديو وقتاً طويلاً. يمكنك المحاولة أو التحديث بعد قليل.' };
}
