export type StaffRole = 'teacher' | 'admin' | 'assistant';

export interface TeacherPermissions {
  viewEnrollmentCount: boolean;
  viewStudentExamScores: boolean;
  gradeEssayAnswers: boolean;
  uploadVideos: boolean;
  hostLiveStreams: boolean;
  manageCourseMedia: boolean;
}

export interface StaffProfile {
  id: string;
  auth_uid?: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  status?: string;
  subject?: string;
  specialty?: string;
  avatarUrl?: string;
  teacherBio?: string;
  teacherPermissions?: TeacherPermissions;
}

export interface ExamResultSummary {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  status?: 'submitted' | 'under_review' | 'graded' | 'pending_sync';
  completedAt?: string;
  attemptsCount?: number;
  maxAttempts?: number;
  extraAttempts?: number;
  effectiveMaxAttempts?: number;
}

export interface PlatformUser {
  id: string;
  uid?: string;
  auth_uid?: string;
  name: string;
  phone: string;
  parentPhone?: string;
  email?: string;
  schoolYear?: string;
  division?: string;
  governorate?: string;
  schoolName?: string;
  role: 'student' | 'admin' | 'parent' | 'teacher' | 'assistant' | string;
  status?: 'active' | 'pending' | 'rejected' | 'approved' | string;
  subject?: string;
  specialty?: string;
  assistantSpecialty?: 'student_support' | 'essay_grading' | 'content_management' | string;
  assistantForTeacherId?: string;
  assistantForTeacherName?: string;
  enrolledCourseIds?: string[];
  examAttemptGrants?: Record<string, number>;
  examResults?: Record<string, ExamResultSummary>;
  walletBalance?: number;
  currentDeviceName?: string;
  isOnline?: boolean;
  lastActiveAt?: string;
  lastSeenAt?: string;
  lastLoginAt?: string;
  registeredAt?: string;
}

export interface ExamQuestion {
  id: string;
  type: 'mcq' | 'essay';
  questionText: string;
  questionImage?: string;
  marks: number;
  options?: string[];
  optionImages?: string[];
  correctOptionIndex?: number;
  modelAnswer: string;
  modelAnswerImage?: string;
  bookReference?: string;
  rubricCriteria?: string[];
}

export interface CourseExam {
  id: string;
  courseId: string;
  title: string;
  lessonTitle?: string;
  order: number;
  durationMinutes: number;
  passingPercentage: number;
  maxAttempts?: number;
  isPublished: boolean;
  questions: ExamQuestion[];
  bookReference?: string;
  createdAt: string;
  isManual?: boolean;
}

export interface LessonVideo {
  id: string;
  title: string;
  url: string;
  originalUrl?: string;
  duration?: string;
  description?: string;
  order: number;
  quiz?: CourseExam;
  quizId?: string;
  sourceType?: 'url' | 'vcdn' | 'mux' | 'agora' | 'avcaption' | 'streamtape' | 'pixeldrain' | 'onedrive';
  muxAssetId?: string;
  muxPlaybackId?: string;
  vcdnHlsUrl?: string;
  vcdnEmbedUrl?: string;
  vcdnVideoId?: string;
  vcdnStatus?: 'uploading' | 'processing' | 'ready' | 'failed';
  isLive?: boolean;
  liveScheduledAt?: string;
  liveSessionId?: string;
  agoraChannel?: string;
}

export interface LessonPdf {
  id: string;
  title: string;
  fileUrl: string;
  pageCount?: number;
  fileSize?: string;
  description?: string;
  order: number;
}

export interface CourseLesson {
  id: string;
  title: string;
  description?: string;
  order: number;
  videos: LessonVideo[];
  pdfs: LessonPdf[];
  exams: CourseExam[];
}

export interface Course {
  id: string;
  title: string;
  deliveryMode?: 'recorded' | 'live';
  courseType?: 'integrated' | 'exams_only' | 'revision';
  schoolYear: string;
  division?: string;
  coverImage: string;
  price: number;
  originalPrice?: number;
  discountPercentage?: number;
  priceCurrency?: string;
  description: string;
  instructor: string;
  instructorId?: string;
  teacherName?: string;
  teacherSubject?: string;
  subject: string;
  branch: 'scientific' | 'literary' | 'both';
  isLocked?: boolean;
  lessons?: CourseLesson[];
  exams: CourseExam[];
  isPublished: boolean;
  requireSequentialLessons?: boolean;
  createdAt: string;
  updatedAt?: string | number;
  lessonsCount?: number;
  videosCount?: number;
  pdfsCount?: number;
  examsCount?: number;
}

export interface EssayGradingResult {
  questionId: string;
  awardedMarks: number;
  maxMarks: number;
  feedback: string;
  strengths: string[];
  missingPoints: string[];
  improvementTip: string;
  modelAnswerImage?: string;
}

export interface StudentExamSubmission {
  id?: string;
  submissionId?: string;
  examId: string;
  courseId?: string;
  courseTitle?: string;
  lessonTitle?: string;
  examTitle?: string;
  studentId?: string;
  studentName?: string;
  studentPhone?: string;
  parentPhone?: string;
  studentSchoolYear?: string;
  mcqAnswers: Record<string, number>;
  essayAnswers: Record<string, string>;
  essayAnswerImages?: Record<string, string>;
  isSubmitted: boolean;
  status?: 'submitted' | 'under_review' | 'graded' | 'pending_sync';
  mcqScore?: number;
  essayScore?: number;
  totalScore: number;
  score?: number;
  maxScore: number;
  percentage: number;
  passed?: boolean;
  passingPercentage?: number;
  essayGrades?: Record<string, EssayGradingResult>;
  submittedAt: string;
  submittedAtIso?: string;
  createdAt?: string;
  attemptNumber?: number;
  durationTakenFormatted?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  teacherFeedback?: string;
}

export interface CourseAccessCode {
  code: string;
  courseId: string;
  courseTitle: string;
  teacherName?: string;
  isUsed: boolean;
  usedByStudentId?: string;
  usedByStudentName?: string;
  usedByStudentPhone?: string;
  createdAt: string;
  usedAt?: string;
  notes?: string;
}

export interface LiveClassSession {
  id: string;
  courseId: string;
  courseTitle?: string;
  lessonVideoId?: string;
  title: string;
  description?: string;
  teacherId: string;
  teacherName: string;
  scheduledAt: string;
  durationMinutes: number;
  agoraChannel: string;
  status: 'scheduled' | 'live' | 'ended';
  bookings?: Array<{ studentId: string; studentName: string; studentPhone?: string; bookedAt: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface SupportChatMessage {
  id: string;
  sender: 'student' | 'admin';
  senderName: string;
  text: string;
  imageUrl?: string;
  timestamp: string;
  createdAtMs: number;
}

export interface SupportChatTicket {
  id: string;
  studentName: string;
  studentPhone: string;
  studentId?: string;
  schoolYear?: string;
  status: 'open' | 'resolved' | string;
  unreadByAdmin: number;
  unreadByStudent: number;
  lastMessageText: string;
  lastMessageAt: string;
  updatedAtMs: number;
  messages: SupportChatMessage[];
}

export interface LessonQAReply {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  text?: string;
  content?: string;
  imageUrl?: string;
  createdAt: string;
}

export interface LessonQAItem {
  id: string;
  courseId: string;
  courseTitle?: string;
  lessonId: string;
  lessonTitle?: string;
  studentId: string;
  studentName: string;
  studentGrade?: string;
  questionText: string;
  imageUrl?: string;
  createdAt: string;
  isResolved?: boolean;
  replies: LessonQAReply[];
}

export interface MuxStatusSnapshot {
  muxActiveAccount: 1 | 2;
  account1Configured: boolean;
  account2Configured: boolean;
  account1Label?: string;
  account2Label?: string;
}
