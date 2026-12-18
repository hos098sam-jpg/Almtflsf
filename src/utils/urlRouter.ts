import { AppView } from '../types';

export interface ParsedAppRoute {
  view: AppView;
  courseId?: string;
  lessonId?: string;
  videoId?: string;
  fileId?: string;
  examId?: string;
  submissionId?: string;
  studentId?: string;
  teacherId?: string;
  adminTab?: string;
  teacherTab?: string;
  tab?: string;
  sessionId?: string;
  reviewOnly?: boolean;
  isProtectedMediaRoute?: boolean;
  isAuthRequiredRoute?: boolean;
}

export interface CourseMediaRouteParams {
  lessonId?: string;
  videoId?: string;
  fileId?: string;
  examId?: string;
}

const ENTITY_PREFIX_REGEX = /^(?:(?:course|lesson|sec|section|vid|video|pdf|file|exam|user|teacher)[-_])+/i;

/**
 * Strips common internal prefixes (e.g. `course-2140713070631` -> `2140713070631`,
 * `course-teacher-1797005683062` -> `1797005683062`) so URLs stay clean and match reliably.
 */
export function toCleanUrlId(rawId?: string | null): string {
  const val = String(rawId || '').trim();
  if (!val) return '';
  return val.replace(ENTITY_PREFIX_REGEX, '');
}

/**
 * Matches an entity's stored ID against a URL path segment (supports both prefixed and clean numeric IDs).
 */
export function matchesUrlId(entityId?: string | null, urlSegment?: string | null): boolean {
  const rawEntity = String(entityId || '').trim();
  let rawSeg = String(urlSegment || '').trim();
  try {
    rawSeg = decodeURIComponent(rawSeg);
  } catch {}
  if (!rawEntity || !rawSeg) return false;
  if (rawEntity === rawSeg || rawEntity.toLowerCase() === rawSeg.toLowerCase()) return true;
  const cleanEntity = toCleanUrlId(rawEntity);
  const cleanSeg = toCleanUrlId(rawSeg);
  return Boolean(cleanEntity && cleanSeg && (cleanEntity === cleanSeg || cleanEntity.toLowerCase() === cleanSeg.toLowerCase()));
}

/**
 * Parses a browser pathname into an AppView and clean route parameters.
 */
export function parsePathnameToRoute(pathname: string): ParsedAppRoute {
  const [pathPart, queryPart] = (pathname || '/').split('?');
  const cleanPath = pathPart.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });

  const queryParams = new URLSearchParams(queryPart || '');
  const urlTab = queryParams.get('tab') || undefined;
  const isReviewQuery = (queryParams.get('mode') || '').toLowerCase() === 'review';

  if (segments.length === 0) {
    return { view: 'home' };
  }

  const [first, second, third, fourth, fifth, sixth, seventh, eighth] = segments;
  const lowerFirst = first.toLowerCase();

  if (lowerFirst === 'register' || lowerFirst === 'signup') {
    return { view: 'signup' };
  }
  if (lowerFirst === 'login' || lowerFirst === 'signin') {
    const roleParam = (queryParams.get('role') || urlTab || second || '').toLowerCase();
    return { view: 'login', tab: roleParam === 'parent' ? 'parent' : 'student' };
  }
  if (lowerFirst === 'parent-login') {
    return { view: 'login', tab: 'parent' };
  }

  // Dedicated standalone exam review route: /exam-review/:submissionId
  if (lowerFirst === 'exam-review') {
    return {
      view: 'exam_review',
      submissionId: second || undefined,
      isAuthRequiredRoute: true,
    };
  }

  // Dedicated standalone live classroom studio route: /live/:roomId or /live/:sessionId
  if (lowerFirst === 'live' && second) {
    return {
      view: 'live_studio',
      sessionId: second,
      isAuthRequiredRoute: true,
    };
  }

  // Dedicated standalone exam route: /exam/:examId
  if (lowerFirst === 'exam' && second) {
    return {
      view: 'exam_take',
      examId: second,
      courseId: queryParams.get('courseId') || undefined,
      tab: urlTab,
      reviewOnly: isReviewQuery || undefined,
      isProtectedMediaRoute: true,
      isAuthRequiredRoute: true,
    };
  }

  // Independent Course direct routes: /course/:courseId or /courses/:courseId
  if (lowerFirst === 'course' || (lowerFirst === 'courses' && second)) {
    const courseId = second;
    if (!courseId) {
      return { view: 'courses' };
    }

    // Dedicated standalone exam route under course: /course/:courseId/exam/:examId
    if ((third || '').toLowerCase() === 'exam' && fourth) {
      return {
        view: 'exam_take',
        courseId,
        examId: fourth,
        tab: urlTab,
        reviewOnly: isReviewQuery || undefined,
        isProtectedMediaRoute: true,
        isAuthRequiredRoute: true,
      };
    }

    if ((third || '').toLowerCase() === 'sections' && fourth) {
      const lessonId = fourth;
      const mediaKind = (fifth || '').toLowerCase();
      if (mediaKind === 'video' && sixth) {
        return {
          view: 'course_detail',
          courseId,
          lessonId,
          videoId: sixth,
          tab: urlTab,
          isProtectedMediaRoute: true,
          isAuthRequiredRoute: true,
        };
      }
      if ((mediaKind === 'files' || mediaKind === 'file' || mediaKind === 'pdf') && sixth) {
        return {
          view: 'course_detail',
          courseId,
          lessonId,
          fileId: sixth,
          tab: urlTab,
          isProtectedMediaRoute: true,
          isAuthRequiredRoute: true,
        };
      }
      if (mediaKind === 'exam' && sixth) {
        return {
          view: 'exam_take',
          courseId,
          lessonId,
          examId: sixth,
          tab: urlTab,
          reviewOnly: isReviewQuery || undefined,
          isProtectedMediaRoute: true,
          isAuthRequiredRoute: true,
        };
      }
      return {
        view: 'course_detail',
        courseId,
        lessonId,
        tab: urlTab,
      };
    }

    if ((third || '').toLowerCase() === 'lessons') {
      return {
        view: 'course_detail',
        courseId,
        tab: 'lessons',
      };
    }
    if ((third || '').toLowerCase() === 'enroll') {
      return {
        view: 'course_detail',
        courseId,
        tab: 'enroll',
      };
    }

    return {
      view: 'course_detail',
      courseId,
      tab: urlTab,
    };
  }

  if (lowerFirst === 'courses') {
    return { view: 'courses' };
  }
  if (lowerFirst === 'forum') {
    return { view: 'forum' };
  }
  if (lowerFirst === 'notifications') {
    return { view: 'notifications', isAuthRequiredRoute: true };
  }
  if (lowerFirst === 'parent-portal' || lowerFirst === 'parent') {
    return { view: 'parent_portal' };
  }
  if (lowerFirst === 'privacy') {
    return { view: 'privacy' };
  }
  if (lowerFirst === 'terms') {
    return { view: 'terms' };
  }
  if (lowerFirst === 'assistant') {
    return { view: 'assistant_workspace', isAuthRequiredRoute: true };
  }
  if (lowerFirst === 'account') {
    return { view: 'my_account', isAuthRequiredRoute: true };
  }
  if (lowerFirst === 'dashboard' || lowerFirst === 'student-dashboard') {
    return { view: 'student_dashboard', isAuthRequiredRoute: true };
  }
  if (lowerFirst === 'my-courses') {
    return { view: 'my_courses', isAuthRequiredRoute: true };
  }

  if (lowerFirst === 'admin') {
    const sub = (second || '').toLowerCase();
    if (sub === 'courses') {
      if (!third) {
        return { view: 'admin', adminTab: 'courses', isAuthRequiredRoute: true };
      }
      const thirdLower = third.toLowerCase();
      if (thirdLower === 'new') {
        return { view: 'admin_course_add', isAuthRequiredRoute: true };
      }
      const action = (fourth || '').toLowerCase();
      if (action === 'lessons') {
        return { view: 'admin_course_lessons', courseId: third, isAuthRequiredRoute: true };
      }
      if (action === 'discount') {
        return { view: 'admin_course_discount', courseId: third, isAuthRequiredRoute: true };
      }
      if (action === 'edit' || !fourth) {
        return { view: 'admin_course_edit', courseId: third, isAuthRequiredRoute: true };
      }
    }

    const queryCourseId = queryParams.get('courseId') || undefined;
    return {
      view: 'admin',
      adminTab: second || undefined,
      courseId: queryCourseId,
      isAuthRequiredRoute: true,
    };
  }

  if (lowerFirst === 'teacher') {
    const sub = (second || '').toLowerCase();
    if (!sub || sub === 'dashboard') {
      return { view: 'teacher_dashboard', teacherTab: 'home', isAuthRequiredRoute: true };
    }
    if (sub === 'support') {
      return { view: 'teacher_dashboard', teacherTab: 'scientific_support', isAuthRequiredRoute: true };
    }
    if (sub === 'courses') {
      if (!third) {
        return { view: 'teacher_dashboard', teacherTab: 'courses', isAuthRequiredRoute: true };
      }
      if (third.toLowerCase() === 'new') {
        return { view: 'teacher_dashboard', teacherTab: 'courses/new', isAuthRequiredRoute: true };
      }
      const action = (fourth || '').toLowerCase();
      if (action === 'lessons') {
        return { view: 'teacher_dashboard', teacherTab: 'courses/lessons', courseId: third, isAuthRequiredRoute: true };
      }
      return { view: 'teacher_dashboard', teacherTab: 'courses/edit', courseId: third, isAuthRequiredRoute: true };
    }
    if (sub === 'add-course') {
      return { view: 'teacher_dashboard', teacherTab: 'courses/new', isAuthRequiredRoute: true };
    }
    if (sub === 'live') {
      return { view: 'teacher_dashboard', teacherTab: 'live', isAuthRequiredRoute: true };
    }
    if (sub === 'students') {
      return { view: 'teacher_dashboard', teacherTab: 'students', isAuthRequiredRoute: true };
    }
    if (sub === 'progress') {
      return { view: 'teacher_dashboard', teacherTab: 'students', isAuthRequiredRoute: true };
    }
    if (sub === 'grading') {
      if (third) {
        return { view: 'teacher_dashboard', teacherTab: 'grading/detail', submissionId: third, isAuthRequiredRoute: true };
      }
      return { view: 'teacher_dashboard', teacherTab: 'grading', isAuthRequiredRoute: true };
    }
    if (sub === 'parent-reports') {
      if (third) {
        return { view: 'teacher_dashboard', teacherTab: 'parent_reports/detail', studentId: third, isAuthRequiredRoute: true };
      }
      return { view: 'teacher_dashboard', teacherTab: 'parent_reports', isAuthRequiredRoute: true };
    }
    if (sub === 'assistants') {
      if ((third || '').toLowerCase() === 'manage') {
        return { view: 'teacher_dashboard', teacherTab: 'assistants/manage', isAuthRequiredRoute: true };
      }
      return { view: 'teacher_dashboard', teacherTab: 'assistants', isAuthRequiredRoute: true };
    }
    if (sub === 'access-codes') {
      return { view: 'teacher_dashboard', teacherTab: 'access_codes', isAuthRequiredRoute: true };
    }
    if (sub === 'coupons') {
      return { view: 'teacher_dashboard', teacherTab: 'coupons', isAuthRequiredRoute: true };
    }
    if (sub === 'quick-coupons') {
      return { view: 'teacher_dashboard', teacherTab: 'quick_coupons', isAuthRequiredRoute: true };
    }
    if (sub === 'wallet' || sub === 'vodafone-cash') {
      return { view: 'teacher_dashboard', teacherTab: 'vodafone_cash', isAuthRequiredRoute: true };
    }
    return { view: 'teacher_profile', teacherId: second };
  }

  if (lowerFirst === 'userprofile') {
    const sub = (second || '').toLowerCase();
    if (!sub || sub === 'home') {
      return { view: 'student_dashboard', isAuthRequiredRoute: true };
    }
    if (sub === 'account') {
      return { view: 'my_account', isAuthRequiredRoute: true };
    }
    if (sub === 'attempts' || sub === 'attempt') {
      return {
        view: 'exam_review',
        submissionId: third || undefined,
        isAuthRequiredRoute: true,
      };
    }
    if (sub === 'courses') {
      if (!third) {
        return { view: 'my_courses', isAuthRequiredRoute: true };
      }
      if (third.toLowerCase() === 'course' && fourth) {
        const courseId = fourth;
        // /userprofile/courses/course/:courseId/sections/:lessonId/video/:videoId
        // /userprofile/courses/course/:courseId/sections/:lessonId/files/:fileId
        // /userprofile/courses/course/:courseId/sections/:lessonId/exam/:examId
        if ((fifth || '').toLowerCase() === 'sections' && sixth) {
          const lessonId = sixth;
          const mediaKind = (seventh || '').toLowerCase();
          if (mediaKind === 'video' && eighth) {
            return {
              view: 'course_detail',
              courseId,
              lessonId,
              videoId: eighth,
              isProtectedMediaRoute: true,
              isAuthRequiredRoute: true,
            };
          }
          if ((mediaKind === 'files' || mediaKind === 'file' || mediaKind === 'pdf') && eighth) {
            return {
              view: 'course_detail',
              courseId,
              lessonId,
              fileId: eighth,
              isProtectedMediaRoute: true,
              isAuthRequiredRoute: true,
            };
          }
          if (mediaKind === 'exam' && eighth) {
            return {
              view: 'exam_take',
              courseId,
              lessonId,
              examId: eighth,
              reviewOnly: isReviewQuery || undefined,
              isProtectedMediaRoute: true,
              isAuthRequiredRoute: true,
            };
          }
          return {
            view: 'course_detail',
            courseId,
            lessonId,
          };
        }

        return {
          view: 'course_detail',
          courseId,
        };
      }
    }
  }

  return { view: 'home' };
}

/**
 * Serializes current app view and route state into a clean browser pathname.
 */
export function buildPathFromState(params: {
  view: AppView;
  courseId?: string | null;
  examId?: string | null;
  submissionId?: string | null;
  studentId?: string | null;
  sessionId?: string | null;
  reviewOnly?: boolean;
  media?: CourseMediaRouteParams | null;
  teacherId?: string | null;
  adminTab?: string | null;
  teacherTab?: string | null;
  tab?: string | null;
}): string {
  const { view, courseId, examId, submissionId, studentId, sessionId, reviewOnly, media, teacherId, adminTab, teacherTab, tab } = params;

  switch (view) {
    case 'home':
      return '/';
    case 'signup':
      return '/register';
    case 'login':
      return tab === 'parent' ? '/login/parent' : '/login';
    case 'courses':
      return '/courses';
    case 'forum':
      return '/forum';
    case 'notifications':
      return '/notifications';
    case 'parent_portal':
      return '/parent-portal';
    case 'privacy':
      return '/privacy';
    case 'terms':
      return '/terms';
    case 'student_dashboard':
      return '/userprofile/home';
    case 'my_courses':
      return '/userprofile/courses';
    case 'my_account':
      return '/userprofile/account';
    case 'live_studio':
      return sessionId ? `/live/${encodeURIComponent(sessionId)}` : '/courses';
    case 'exam_review':
      return submissionId ? `/exam-review/${encodeURIComponent(submissionId)}` : '/userprofile/account';
    case 'exam_take': {
      const rawExam = String(examId || media?.examId || '').trim();
      const rawCourse = String(courseId || '').trim();
      if (!rawExam) return rawCourse ? `/course/${encodeURIComponent(toCleanUrlId(rawCourse) || rawCourse)}` : '/courses';
      const base = rawCourse
        ? `/course/${encodeURIComponent(toCleanUrlId(rawCourse) || rawCourse)}/exam/${encodeURIComponent(rawExam)}`
        : `/exam/${encodeURIComponent(rawExam)}`;
      return reviewOnly ? `${base}?mode=review` : base;
    }
    case 'course_detail': {
      const cleanCourse = toCleanUrlId(courseId);
      if (!cleanCourse) return '/courses';
      const base = `/course/${encodeURIComponent(cleanCourse)}`;
      const cleanLesson = toCleanUrlId(media?.lessonId);
      let fullPath = base;
      if (cleanLesson && media?.videoId) {
        fullPath = `${base}/sections/${encodeURIComponent(cleanLesson)}/video/${encodeURIComponent(toCleanUrlId(media.videoId))}`;
      } else if (cleanLesson && media?.fileId) {
        fullPath = `${base}/sections/${encodeURIComponent(cleanLesson)}/files/${encodeURIComponent(toCleanUrlId(media.fileId))}`;
      } else if (cleanLesson && media?.examId) {
        fullPath = `${base}/exam/${encodeURIComponent(toCleanUrlId(media.examId) || media.examId)}`;
      } else if (cleanLesson) {
        fullPath = `${base}/sections/${encodeURIComponent(cleanLesson)}`;
      } else if (tab === 'lessons') {
        fullPath = `${base}/lessons`;
      }
      if (tab && tab !== 'lessons' && !media?.videoId && !media?.fileId && !media?.examId) {
        fullPath += `?tab=${encodeURIComponent(tab)}`;
      }
      return fullPath;
    }
    case 'admin': {
      const base = adminTab ? `/admin/${encodeURIComponent(adminTab)}` : '/admin';
      if (adminTab === 'manual_exam' && courseId) {
        const cleanCourse = toCleanUrlId(courseId);
        if (cleanCourse) {
          return `${base}?courseId=${encodeURIComponent(cleanCourse)}`;
        }
      }
      return base;
    }
    case 'admin_course_add':
      return '/admin/courses/new';
    case 'admin_course_lessons': {
      const cleanCourse = toCleanUrlId(courseId);
      return cleanCourse ? `/admin/courses/${encodeURIComponent(cleanCourse)}/lessons` : '/admin/courses';
    }
    case 'admin_course_edit': {
      const cleanCourse = toCleanUrlId(courseId);
      return cleanCourse ? `/admin/courses/${encodeURIComponent(cleanCourse)}/edit` : '/admin/courses';
    }
    case 'admin_course_discount': {
      const cleanCourse = toCleanUrlId(courseId);
      return cleanCourse ? `/admin/courses/${encodeURIComponent(cleanCourse)}/discount` : '/admin/courses';
    }
    case 'teacher_dashboard': {
      switch (teacherTab) {
        case 'home':
          return '/teacher/dashboard';
        case 'scientific_support':
          return '/teacher/support';
        case 'courses':
          return '/teacher/courses';
        case 'courses/new':
          return '/teacher/courses/new';
        case 'courses/edit':
          return courseId ? `/teacher/courses/${encodeURIComponent(toCleanUrlId(courseId) || courseId)}/edit` : '/teacher/courses';
        case 'courses/lessons':
          return courseId ? `/teacher/courses/${encodeURIComponent(toCleanUrlId(courseId) || courseId)}/lessons` : '/teacher/courses';
        case 'live':
          return '/teacher/live';
        case 'students':
          return '/teacher/students';
        case 'grading':
          return '/teacher/grading';
        case 'grading/detail':
          return submissionId ? `/teacher/grading/${encodeURIComponent(submissionId)}` : '/teacher/grading';
        case 'parent_reports':
          return '/teacher/parent-reports';
        case 'parent_reports/detail':
          return studentId ? `/teacher/parent-reports/${encodeURIComponent(studentId)}` : '/teacher/parent-reports';
        case 'assistants':
          return '/teacher/assistants';
        case 'assistants/manage':
          return '/teacher/assistants/manage';
        case 'access_codes':
          return '/teacher/access-codes';
        case 'coupons':
          return '/teacher/coupons';
        case 'quick_coupons':
          return '/teacher/quick-coupons';
        case 'vodafone_cash':
          return '/teacher/wallet';
        default:
          return '/teacher/dashboard';
      }
    }
    case 'teacher_add_course':
      return '/teacher/courses/new';
    case 'teacher_students':
      return '/teacher/students';
    case 'teacher_progress':
      return '/teacher/students';
    case 'teacher_grading':
      return '/teacher/grading';
    case 'teacher_profile': {
      const cleanTeacher = toCleanUrlId(teacherId);
      return cleanTeacher ? `/teacher/${encodeURIComponent(cleanTeacher)}` : '/courses';
    }
    case 'assistant_workspace':
      return '/assistant';
    default:
      return '/';
  }
}
