import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuickLessonCourseUpdate,
  calculateSubmissionReviewTotals,
  computeDiscountPercentage,
  computeTeacherStats,
  findExamInCourses,
  generateCourseAccessCodes,
  reorderList,
} from './teacherHelpers';
import type { Course, StudentExamSubmission } from '../types';

test('computeDiscountPercentage computes rounded discount only when originalPrice > price', () => {
  assert.equal(computeDiscountPercentage(150, 200), 25);
  assert.equal(computeDiscountPercentage(200, 200), 0);
  assert.equal(computeDiscountPercentage(250, 200), 0);
  assert.equal(computeDiscountPercentage(100, undefined), 0);
});

test('reorderList moves items cleanly and updates 1-based order fields', () => {
  const items = [
    { id: 'a', order: 1 },
    { id: 'b', order: 2 },
    { id: 'c', order: 3 },
  ];
  const movedUp = reorderList(items, 1, 'up');
  assert.deepEqual(
    movedUp.map((x) => [x.id, x.order]),
    [
      ['b', 1],
      ['a', 2],
      ['c', 3],
    ]
  );
  assert.equal(reorderList(items, 0, 'up'), items);
  assert.equal(reorderList(items, 2, 'down'), items);
});

test('generateCourseAccessCodes generates unique uppercase prefixed codes', () => {
  const existing = [
    {
      code: 'PHILO-AAAA-BBBB',
      courseId: 'c1',
      courseTitle: 'فلسفة 1ث',
      isUsed: false,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  const batch = generateCourseAccessCodes({
    courseId: 'c1',
    courseTitle: 'فلسفة 1ث',
    teacherName: 'أ/ سوزان',
    count: 15,
    prefix: 'suzan!',
    existingCodes: existing,
  });
  assert.equal(batch.length, 15);
  const uniqueSet = new Set(batch.map((c) => c.code));
  assert.equal(uniqueSet.size, 15);
  for (const item of batch) {
    assert.match(item.code, /^SUZAN-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(item.isUsed, false);
  }
});

test('calculateSubmissionReviewTotals combines mcqScore and awarded essay marks', () => {
  const sub: StudentExamSubmission = {
    id: 'sub1',
    examId: 'ex1',
    mcqAnswers: {},
    essayAnswers: { q2: 'إجابة الطالب' },
    isSubmitted: true,
    mcqScore: 20,
    totalScore: 20,
    maxScore: 40,
    percentage: 50,
    passingPercentage: 60,
    submittedAt: '2026-12-28',
  };
  const totals = calculateSubmissionReviewTotals({
    submission: sub,
    essayGrades: {
      q2: {
        questionId: 'q2',
        awardedMarks: 12,
        maxMarks: 20,
        feedback: 'ممتاز',
        strengths: [],
        missingPoints: [],
        improvementTip: '',
      },
    },
  });
  assert.equal(totals.essayScore, 12);
  assert.equal(totals.totalScore, 32);
  assert.equal(totals.percentage, 80);
  assert.equal(totals.passed, true);
});

test('computeTeacherStats aggregates counts across students, courses, grading, and tickets', () => {
  const courses: Course[] = [
    {
      id: 'c1',
      title: 'كورس 1',
      schoolYear: 'الصف الأول الثانوي',
      coverImage: '',
      price: 100,
      description: '',
      instructor: 'أ/ سوزان',
      subject: 'فلسفة',
      branch: 'both',
      isPublished: true,
      createdAt: '',
      exams: [
        {
          id: 'ex_course',
          courseId: 'c1',
          title: 'امتحان شامل',
          order: 1,
          durationMinutes: 30,
          passingPercentage: 60,
          isPublished: true,
          questions: [],
          createdAt: '',
        },
      ],
      lessons: [
        {
          id: 'l1',
          title: 'الدرس 1',
          order: 1,
          videos: [{ id: 'v1', title: 'فيديو 1', url: '', order: 1 }],
          pdfs: [],
          exams: [],
        },
      ],
    },
  ];
  const stats = computeTeacherStats({
    users: [
      { id: 'u1', name: 'طالب 1', phone: '010', role: 'student', enrolledCourseIds: ['c1'] },
      { id: 'u2', name: 'طالب 2', phone: '011', role: 'student', enrolledCourseIds: [] },
      { id: 't1', name: 'أ/ سوزان', phone: '012', role: 'teacher' },
    ],
    courses,
    submissions: [
      {
        id: 's1',
        examId: 'ex_course',
        mcqAnswers: {},
        essayAnswers: {},
        isSubmitted: true,
        status: 'under_review',
        totalScore: 10,
        maxScore: 20,
        percentage: 50,
        submittedAt: '',
      },
    ],
    tickets: [
      {
        id: 'tk1',
        studentName: 'طالب 1',
        studentPhone: '010',
        status: 'open',
        unreadByAdmin: 1,
        unreadByStudent: 0,
        lastMessageText: 'مرحباً',
        lastMessageAt: '',
        updatedAtMs: 1,
        messages: [],
      },
    ],
    lessonQuestions: [
      {
        id: 'qa1',
        courseId: 'c1',
        lessonId: 'l1',
        studentId: 'u1',
        studentName: 'طالب 1',
        questionText: 'سؤال',
        createdAt: '',
        isResolved: false,
        replies: [],
      },
    ],
  });

  assert.equal(stats.totalStudents, 2);
  assert.equal(stats.subscribedStudents, 1);
  assert.equal(stats.totalCourses, 1);
  assert.equal(stats.totalLessons, 1);
  assert.equal(stats.totalVideos, 1);
  assert.equal(stats.pendingGradingCount, 1);
  assert.equal(stats.openTicketsCount, 1);
  assert.equal(stats.unresolvedQuestionsCount, 1);
  assert.equal(findExamInCourses(courses, 'ex_course')?.title, 'امتحان شامل');
});

test('buildQuickLessonCourseUpdate appends lesson with optional video, pdf, and exam', () => {
  const baseCourse: Course = {
    id: 'c_quick',
    title: 'المنطق التطبيقي',
    schoolYear: 'الصف الثالث الثانوي',
    coverImage: '',
    price: 200,
    description: '',
    instructor: 'أ/ سوزان كريم فهمي',
    subject: 'الفلسفة والمنطق',
    branch: 'literary',
    isPublished: true,
    createdAt: '',
    exams: [],
    lessons: [
      {
        id: 'l_existing',
        title: 'تمهيد',
        order: 1,
        videos: [],
        pdfs: [],
        exams: [],
      },
    ],
  };

  const { updatedCourse, createdLesson } = buildQuickLessonCourseUpdate({
    course: baseCourse,
    lessonTitle: 'الاستدلال الاستقرائي',
    videoDuration: '45:00',
    videoUrl: 'https://example.com/lesson.mp4',
    pdfTitle: 'ملخص الاستقراء',
    pdfUrl: 'https://example.com/notes.pdf',
    exam: {
      id: 'ex_1',
      courseId: 'c_quick',
      title: 'كويز سريع',
      order: 1,
      durationMinutes: 15,
      passingPercentage: 60,
      isPublished: true,
      questions: [],
      createdAt: '',
    },
  });

  assert.equal(updatedCourse.lessons?.length, 2);
  assert.equal(createdLesson.order, 2);
  assert.equal(createdLesson.videos[0].title, 'الاستدلال الاستقرائي');
  assert.equal(createdLesson.videos[0].duration, '45:00');
  assert.equal(createdLesson.pdfs[0].title, 'ملخص الاستقراء');
  assert.equal(createdLesson.exams[0].lessonTitle, 'الاستدلال الاستقرائي');
});

