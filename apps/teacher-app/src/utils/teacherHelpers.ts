import type {
  Course,
  CourseAccessCode,
  CourseExam,
  EssayGradingResult,
  LessonQAItem,
  PlatformUser,
  StudentExamSubmission,
  SupportChatTicket,
} from '../types';

export interface TeacherOverviewStats {
  totalStudents: number;
  subscribedStudents: number;
  totalCourses: number;
  publishedCourses: number;
  totalLessons: number;
  totalVideos: number;
  pendingGradingCount: number;
  openTicketsCount: number;
  unresolvedQuestionsCount: number;
}

export function computeTeacherStats(params: {
  users: PlatformUser[];
  courses: Course[];
  submissions: StudentExamSubmission[];
  tickets: SupportChatTicket[];
  lessonQuestions: LessonQAItem[];
}): TeacherOverviewStats {
  const students = params.users.filter((u) => String(u.role || 'student').toLowerCase() === 'student');
  const subscribedStudents = students.filter(
    (s) => Array.isArray(s.enrolledCourseIds) && s.enrolledCourseIds.length > 0
  ).length;
  const publishedCourses = params.courses.filter((c) => c.isPublished !== false).length;

  let totalLessons = 0;
  let totalVideos = 0;
  for (const c of params.courses) {
    const lessons = Array.isArray(c.lessons) ? c.lessons : [];
    totalLessons += lessons.length;
    for (const l of lessons) {
      totalVideos += Array.isArray(l.videos) ? l.videos.length : 0;
    }
  }

  const pendingGradingCount = params.submissions.filter((s) => s.status === 'under_review').length;
  const openTicketsCount = params.tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length;
  const unresolvedQuestionsCount = params.lessonQuestions.filter((q) => !q.isResolved).length;

  return {
    totalStudents: students.length,
    subscribedStudents,
    totalCourses: params.courses.length,
    publishedCourses,
    totalLessons,
    totalVideos,
    pendingGradingCount,
    openTicketsCount,
    unresolvedQuestionsCount,
  };
}

export function computeDiscountPercentage(price: number, originalPrice?: number): number {
  const p = Math.max(0, Number(price) || 0);
  const orig = Math.max(0, Number(originalPrice) || 0);
  if (!orig || orig <= p) return 0;
  return Math.min(99, Math.round(((orig - p) / orig) * 100));
}

export function reorderList<T>(items: T[], index: number, direction: 'up' | 'down'): T[] {
  const targetIdx = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= items.length || targetIdx < 0 || targetIdx >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(targetIdx, 0, moved);
  return next.map((item, idx) =>
    item && typeof item === 'object' ? { ...item, order: idx + 1 } : item
  );
}

export function generateCourseAccessCodes(params: {
  courseId: string;
  courseTitle: string;
  teacherName: string;
  count: number;
  prefix?: string;
  notes?: string;
  existingCodes?: CourseAccessCode[];
}): CourseAccessCode[] {
  const safeCount = Math.max(1, Math.min(200, Math.floor(Number(params.count) || 1)));
  const rawPrefix = String(params.prefix || 'PHILO').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'PHILO';
  const existingSet = new Set(
    (params.existingCodes || []).map((c) => String(c.code || '').trim().toUpperCase())
  );
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const nowIso = new Date().toISOString();
  const created: CourseAccessCode[] = [];

  let guard = 0;
  while (created.length < safeCount && guard < safeCount * 20) {
    guard += 1;
    let body = '';
    for (let i = 0; i < 8; i++) {
      body += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const code = `${rawPrefix}-${body.slice(0, 4)}-${body.slice(4)}`;
    if (existingSet.has(code)) continue;
    existingSet.add(code);
    created.push({
      code,
      courseId: params.courseId,
      courseTitle: params.courseTitle,
      teacherName: params.teacherName,
      isUsed: false,
      createdAt: nowIso,
      ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
    });
  }
  return created;
}

export function calculateSubmissionReviewTotals(params: {
  submission: StudentExamSubmission;
  essayGrades: Record<string, EssayGradingResult>;
}): {
  mcqScore: number;
  essayScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
} {
  const essayScore = Object.values(params.essayGrades).reduce(
    (sum, item) => sum + Math.max(0, Number(item?.awardedMarks) || 0),
    0
  );
  const mcqScore = Math.max(
    0,
    Number(params.submission.mcqScore ?? params.submission.score ?? 0) || 0
  );
  const maxScore = Math.max(1, Number(params.submission.maxScore) || 100);
  const totalScore = Math.min(maxScore, mcqScore + essayScore);
  const percentage = Math.min(100, Math.round((totalScore / maxScore) * 100));
  const passingPct = Number(params.submission.passingPercentage) || 60;
  return {
    mcqScore,
    essayScore,
    totalScore,
    maxScore,
    percentage,
    passed: percentage >= passingPct,
  };
}

export function findExamInCourses(courses: Course[], examId: string): CourseExam | null {
  for (const c of courses) {
    const courseMatch = (c.exams || []).find((ex) => ex.id === examId);
    if (courseMatch) return courseMatch;
    for (const l of c.lessons || []) {
      const lessonMatch = (l.exams || []).find((ex) => ex.id === examId);
      if (lessonMatch) return lessonMatch;
      for (const v of l.videos || []) {
        if (v.quiz && v.quiz.id === examId) return v.quiz;
      }
    }
  }
  return null;
}

export function normalizeSubmissionRow(raw: StudentExamSubmission): StudentExamSubmission {
  const id = String(raw.submissionId || raw.id || '');
  const totalScore = Number(raw.totalScore ?? raw.score ?? 0) || 0;
  const maxScore = Number(raw.maxScore) || 100;
  const percentage =
    typeof raw.percentage === 'number' && Number.isFinite(raw.percentage)
      ? raw.percentage
      : maxScore > 0
      ? Math.round((totalScore / maxScore) * 100)
      : 0;
  return {
    ...raw,
    id,
    submissionId: id,
    totalScore,
    score: totalScore,
    maxScore,
    percentage,
    mcqAnswers: raw.mcqAnswers || {},
    essayAnswers: raw.essayAnswers || {},
  };
}

export function buildQuickLessonCourseUpdate(params: {
  course: Course;
  lessonTitle: string;
  videoTitle?: string;
  videoDuration?: string;
  videoUrl?: string;
  videoSourceType?: 'url' | 'mux' | 'agora';
  muxPlaybackId?: string;
  muxAssetId?: string;
  pdfTitle?: string;
  pdfUrl?: string;
  exam?: CourseExam | null;
}) {
  const existingLessons = Array.isArray(params.course.lessons) ? params.course.lessons : [];
  const lessonTitle = String(params.lessonTitle || '').trim();
  const lessonId = `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

  const videos = [];
  const cleanPlaybackId = String(params.muxPlaybackId || '').trim();
  const cleanVideoUrl = String(params.videoUrl || '').trim();
  if (cleanPlaybackId || cleanVideoUrl) {
    const cleanVidTitle = String(params.videoTitle || '').trim() || lessonTitle;
    const cleanDuration = String(params.videoDuration || '').trim();
    videos.push({
      id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: cleanVidTitle,
      url: cleanPlaybackId ? cleanVideoUrl || `https://stream.mux.com/${cleanPlaybackId}.m3u8` : cleanVideoUrl,
      ...(cleanVideoUrl && !cleanPlaybackId ? { originalUrl: cleanVideoUrl } : {}),
      ...(cleanDuration ? { duration: cleanDuration } : {}),
      order: 1,
      sourceType: cleanPlaybackId ? ('mux' as const) : (params.videoSourceType || 'url'),
      ...(cleanPlaybackId ? { muxPlaybackId: cleanPlaybackId, vcdnStatus: 'ready' as const } : {}),
      ...(params.muxAssetId ? { muxAssetId: params.muxAssetId } : {}),
    });
  }

  const pdfs = [];
  const cleanPdfUrl = String(params.pdfUrl || '').trim();
  if (cleanPdfUrl) {
    pdfs.push({
      id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: String(params.pdfTitle || '').trim() || `ملزمة: ${lessonTitle}`,
      fileUrl: cleanPdfUrl,
      order: 1,
    });
  }

  const exams = params.exam
    ? [{ ...params.exam, courseId: params.course.id, lessonTitle, order: 1 }]
    : [];

  const createdLesson = {
    id: lessonId,
    title: lessonTitle,
    order: existingLessons.length + 1,
    videos,
    pdfs,
    exams,
  };

  const updatedCourse: Course = {
    ...params.course,
    lessons: [...existingLessons, createdLesson],
    updatedAt: new Date().toISOString(),
  };

  return { updatedCourse, createdLesson };
}

