import type { Course, LessonVideo } from '../types';

export type ExtendedLessonVideo = LessonVideo & {
  originalUrl?: string;
  courseId?: string;
  lessonId?: string;
  [key: string]: any;
};

export function stripVideoMediaSecretsForCatalog(video: Partial<ExtendedLessonVideo>): LessonVideo {
  const candidateUrl = String(video?.originalUrl || video?.url || '').trim();
  const muxMatch = candidateUrl.match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
  const resolvedMuxId = video?.muxPlaybackId || muxMatch?.[1] || undefined;
  const isAgora =
    video?.sourceType === 'agora' ||
    Boolean(video?.agoraChannel) ||
    candidateUrl.startsWith('agora://');
  const effectiveSourceType = resolvedMuxId
    ? 'mux'
    : isAgora
    ? 'agora'
    : video?.sourceType;

  return {
    ...(video as LessonVideo),
    ...(effectiveSourceType ? { sourceType: effectiveSourceType } : {}),
    url: '',
    order: typeof video?.order === 'number' ? video.order : 0,
    originalUrl: undefined,
    muxPlaybackId: undefined,
    muxAssetId: undefined,
    vcdnHlsUrl: undefined,
    vcdnEmbedUrl: undefined,
    vcdnVideoId: undefined,
  } as LessonVideo;
}

export function stripVideoMediaSecretsForStudent(
  video: Partial<ExtendedLessonVideo>,
  ids?: { courseId?: string; lessonId?: string }
): ExtendedLessonVideo {
  const base = stripVideoMediaSecretsForCatalog(video) as ExtendedLessonVideo;
  return {
    id: base.id || '',
    title: base.title || '',
    duration: base.duration || '',
    order: typeof base.order === 'number' ? base.order : 0,
    ...(base.sourceType ? { sourceType: base.sourceType } : {}),
    ...(base.description ? { description: base.description } : {}),
    ...(ids?.courseId || base.courseId ? { courseId: ids?.courseId || base.courseId } : {}),
    ...(ids?.lessonId || base.lessonId ? { lessonId: ids?.lessonId || base.lessonId } : {}),
    ...(base.isLive !== undefined ? { isLive: base.isLive } : {}),
    ...(base.liveScheduledAt ? { liveScheduledAt: base.liveScheduledAt } : {}),
    ...(base.agoraChannel ? { agoraChannel: base.agoraChannel } : {}),
    ...(base.quiz ? { quiz: base.quiz } : {}),
    url: '',
  };
}

export function stripCourseMediaSecretsForStudentCache(
  courses: Course[],
  currentUserRole?: string
): Course[] {
  const role = String(currentUserRole || '').trim().toLowerCase();
  const isStaff = role === 'admin' || role === 'teacher' || role === 'assistant';
  if (isStaff) return courses || [];

  return (courses || []).map((course) => {
    if (!course || typeof course !== 'object') return course;
    return {
      ...course,
      lessons: Array.isArray(course.lessons)
        ? course.lessons.map((lesson) => ({
            ...lesson,
            videos: Array.isArray(lesson.videos)
              ? lesson.videos.map((v) =>
                  stripVideoMediaSecretsForStudent(v as ExtendedLessonVideo, {
                    courseId: course.id,
                    lessonId: lesson.id,
                  })
                )
              : lesson.videos,
          }))
        : course.lessons,
    };
  });
}
