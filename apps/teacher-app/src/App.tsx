import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Radio,
  RefreshCw,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { getSupabase } from './lib/supabase';
import {
  fetchAccessCodes,
  fetchLessonQA,
  fetchLiveSessions,
  fetchPlatformData,
  fetchSubmissions,
  fetchSupportTickets,
} from './lib/api';
import { computeTeacherStats } from './utils/teacherHelpers';
import { hydrateStaffProfile, LoginView } from './components/LoginView';
import { ThemeToggleSwitch } from './components/ThemeToggleSwitch';
import { OverviewTab, type TeacherTabId } from './components/OverviewTab';
import { CoursesTab } from './components/CoursesTab';
import { UploadLessonTab } from './components/UploadLessonTab';
import { CourseContentStudio } from './components/CourseContentStudio';
import { StudentsTab } from './components/StudentsTab';
import { AccessCodesTab } from './components/AccessCodesTab';
import { GradingTab } from './components/GradingTab';
import { LiveSessionsTab } from './components/LiveSessionsTab';
import { InboxTab } from './components/InboxTab';
import { TeamTab } from './components/TeamTab';
import type {
  Course,
  CourseAccessCode,
  LessonQAItem,
  LiveClassSession,
  MuxStatusSnapshot,
  PlatformUser,
  StaffProfile,
  StudentExamSubmission,
  SupportChatTicket,
} from './types';

const THEME_STORAGE_KEY = 'motafalsifa_teacher_theme';
const SIDEBAR_COLLAPSED_KEY = 'motafalsifa_teacher_sidebar_collapsed';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [collapsed]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string>('');
  const [booting, setBooting] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [tab, setTab] = useState<TeacherTabId>('overview');
  const [studioCourseId, setStudioCourseId] = useState<string | null>(null);
  const [openCreateCourseOnTab, setOpenCreateCourseOnTab] = useState(false);

  const [courses, setCourses] = useState<Course[]>([]);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [submissions, setSubmissions] = useState<StudentExamSubmission[]>([]);
  const [accessCodes, setAccessCodes] = useState<CourseAccessCode[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveClassSession[]>([]);
  const [tickets, setTickets] = useState<SupportChatTicket[]>([]);
  const [lessonQuestions, setLessonQuestions] = useState<LessonQAItem[]>([]);
  const [muxStatus, setMuxStatus] = useState<MuxStatusSnapshot | null>(null);

  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setBooting(false);
      return;
    }
    let mounted = true;
    const bootTimer = setTimeout(() => {
      if (mounted) setBooting(false);
    }, 4500);

    sb.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        const session = data.session;
        if (!session) return;
        const cleanEmail = String(session.user.email || '').trim().toLowerCase().replace(/["\\,()]/g, '');
        const orClauses = [`auth_uid.eq.${session.user.id}`, `id.eq.${session.user.id}`];
        if (cleanEmail) orClauses.push(`email.ilike."${cleanEmail}"`);

        const { data: matchedRows } = await sb
          .from('platform_users')
          .select('id, auth_uid, name, email, phone, role, status, profile_data')
          .or(orClauses.join(','))
          .limit(5);

        if (!mounted) return;
        const userRow = Array.isArray(matchedRows)
          ? matchedRows.find((r) => ['teacher', 'admin'].includes(String(r?.role || '').toLowerCase())) || matchedRows[0]
          : null;

        if (
          userRow &&
          ['teacher', 'admin'].includes(String(userRow.role || '').toLowerCase()) &&
          String(userRow.status || '').toLowerCase() !== 'rejected'
        ) {
          setProfile(hydrateStaffProfile(userRow));
          setAccessToken(session.access_token);
        } else {
          void sb.auth.signOut({ scope: 'local' }).catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(bootTimer);
        if (mounted) setBooting(false);
      });

    const { data: authSub } = sb.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        setProfile(null);
        setAccessToken('');
        setStudioCourseId(null);
      } else if (session?.access_token) {
        setAccessToken(session.access_token);
      }
    });

    return () => {
      mounted = false;
      clearTimeout(bootTimer);
      authSub?.subscription?.unsubscribe();
    };
  }, []);

  const loadAllData = useCallback(async () => {
    if (!profile || !accessToken) return;
    setLoadingData(true);
    try {
      await Promise.allSettled([
        fetchPlatformData(accessToken).then((platformRes) => {
          if (!platformRes.ok && platformRes.error) {
            notify(platformRes.error, true);
          } else {
            setCourses(platformRes.courses);
            setUsers(platformRes.users);
          }
        }),
        fetchSubmissions(accessToken).then((subs) => setSubmissions(subs)),
        fetchAccessCodes(accessToken).then((codes) => setAccessCodes(codes)),
        fetchLiveSessions(accessToken).then((live) => setLiveSessions(live)),
        fetchSupportTickets(accessToken).then((tks) => setTickets(tks)),
        fetchLessonQA(accessToken).then((qa) => setLessonQuestions(qa)),
      ]);
    } finally {
      setLoadingData(false);
    }
  }, [profile, accessToken, notify]);

  useEffect(() => {
    if (profile && accessToken) {
      void loadAllData();
    }
  }, [profile?.id, accessToken, loadAllData]);

  const handleLogout = () => {
    // Immediate UI reset so logout never hangs waiting on remote Supabase Auth
    setProfile(null);
    setAccessToken('');
    setStudioCourseId(null);
    setTab('overview');
    setMobileMenuOpen(false);
    setLoadingData(false);
    setCourses([]);
    setUsers([]);
    setSubmissions([]);
    setAccessCodes([]);
    setLiveSessions([]);
    setTickets([]);
    setLessonQuestions([]);
    setMuxStatus(null);
    const sb = getSupabase();
    if (sb) {
      void sb.auth.signOut({ scope: 'local' }).catch(() => {});
    }
  };

  const stats = useMemo(
    () =>
      computeTeacherStats({
        users,
        courses,
        submissions,
        tickets,
        lessonQuestions,
      }),
    [users, courses, submissions, tickets, lessonQuestions]
  );

  const activeStudioCourse = useMemo(
    () => (studioCourseId ? courses.find((c) => c.id === studioCourseId) || null : null),
    [courses, studioCourseId]
  );

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#0D0D0F] text-[#151515] dark:text-white">
        <RefreshCw className="w-7 h-7 animate-spin text-[#E31B23]" />
      </div>
    );
  }

  if (!profile) {
    return (
      <LoginView
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={(p, token) => {
          setProfile(p);
          setAccessToken(token);
        }}
      />
    );
  }

  const navItems: Array<{ id: TeacherTabId; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', label: 'نظرة عامة', icon: <LayoutDashboard className="w-5 h-5 shrink-0" /> },
    { id: 'students', label: 'الطلاب', icon: <Users className="w-5 h-5 shrink-0" />, count: stats.totalStudents },
    { id: 'courses', label: 'محتوى الكورسات', icon: <BookOpen className="w-5 h-5 shrink-0" />, count: courses.length },
    { id: 'upload_lesson', label: 'رفع الدروس', icon: <Upload className="w-5 h-5 shrink-0" /> },
    { id: 'grading', label: 'تصحيح التسليمات', icon: <FileCheck2 className="w-5 h-5 shrink-0" />, count: stats.pendingGradingCount || undefined },
    { id: 'inbox', label: 'تذاكر الدعم', icon: <MessageSquare className="w-5 h-5 shrink-0" />, count: (stats.openTicketsCount + stats.unresolvedQuestionsCount) || undefined },
    { id: 'codes', label: 'أكواد التفعيل', icon: <KeyRound className="w-5 h-5 shrink-0" />, count: accessCodes.length },
    { id: 'live', label: 'الحصص المباشرة', icon: <Radio className="w-5 h-5 shrink-0" /> },
    { id: 'team', label: 'الصلاحيات والمساعدون', icon: <ShieldCheck className="w-5 h-5 shrink-0" /> },
  ];

  const handleNavClick = (id: TeacherTabId) => {
    setTab(id);
    setStudioCourseId(null);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openStudio = (courseId: string) => {
    setTab('courses');
    setStudioCourseId(courseId);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const renderSidebarBody = (isMobile = false) => {
    const compact = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col overflow-y-auto px-3 py-4 [scrollbar-width:thin]">
        <div className="flex flex-1 flex-col gap-5">
          {/* Platform Emblem Logo */}
          <div className="flex items-center justify-center px-1">
            {!compact ? (
              <button
                type="button"
                onClick={() => handleNavClick('overview')}
                className="flex w-full items-center justify-center transition-opacity hover:opacity-90 cursor-pointer"
              >
                <img
                  src="/logo.png"
                  alt="شعار منصة المتفلسفة"
                  className="h-16 w-auto max-w-full rounded-xl object-contain shadow-md"
                />
              </button>
            ) : (
              <img
                src="/logo.png"
                alt="شعار منصة المتفلسفة"
                className="h-10 w-12 rounded-xl object-contain shadow-md"
              />
            )}
          </div>

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="إغلاق القائمة"
              className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15 dark:bg-neutral-100 dark:text-[#151515] dark:hover:bg-neutral-200 cursor-pointer"
            >
              <span>إغلاق القائمة</span>
              <X className="h-4 w-4" />
            </button>
          )}

          {!isMobile && (
            <div className={`flex items-center ${compact ? 'justify-center' : 'justify-between px-2'}`}>
              {!compact && (
                <span className="text-xs font-bold text-white/75 dark:text-neutral-600">
                  تصغير النافذة
                </span>
              )}
              <button
                type="button"
                onClick={() => setCollapsed((v) => !v)}
                aria-label={compact ? 'توسيع القائمة الجانبية' : 'تصغير النافذة'}
                title={compact ? 'توسيع القائمة الجانبية' : 'تصغير النافذة'}
                className={`flex h-9 w-9 items-center justify-center rounded-xl transition cursor-pointer ${
                  compact
                    ? 'bg-white text-slate-900 shadow-md dark:bg-[#151515] dark:text-white'
                    : 'bg-white/15 text-white hover:bg-white/25 dark:bg-neutral-100 dark:text-[#151515] dark:hover:bg-neutral-200'
                }`}
              >
                {compact ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
            </div>
          )}

          {!compact && (
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 dark:bg-[#F3F4F6] dark:border-[#E4E4E7]">
              <p className="text-[11px] font-bold text-[#E31B23]">لوحة تحكم المعلمة</p>
              <p className="font-black text-xs text-white dark:text-[#151515] truncate mt-0.5">
                {profile.name}
              </p>
              <p className="text-[11px] text-white/70 dark:text-neutral-500 truncate mt-0.5">
                {profile.subject || 'الفلسفة والمنطق'}
              </p>
            </div>
          )}

          <nav className="space-y-1.5" aria-label="القائمة الجانبية">
            {navItems.map((item) => {
              const active = tab === item.id && !studioCourseId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  title={item.label}
                  className={`flex h-11 w-full items-center justify-between rounded-xl text-right text-sm font-bold transition-all cursor-pointer ${
                    compact ? 'justify-center px-0' : 'gap-2.5 px-3.5'
                  } ${
                    active
                      ? 'bg-[#FFFFFF] text-[#E31B23] shadow-sm dark:bg-[#E31B23] dark:text-[#FFFFFF]'
                      : 'text-white/85 hover:bg-white/10 hover:text-white dark:text-[#52525B] dark:hover:bg-[#F3F4F6] dark:hover:text-[#151515]'
                  }`}
                >
                  <span className={`flex items-center ${compact ? 'justify-center' : 'gap-3 min-w-0'}`}>
                    {item.icon}
                    {!compact && <span className="truncate">{item.label}</span>}
                  </span>
                  {!compact && typeof item.count === 'number' && item.count > 0 && (
                    <span
                      className={`text-[11px] font-mono-num tabular-nums px-1.5 py-0.5 rounded-md ${
                        active
                          ? 'bg-[#E31B23]/10 text-[#E31B23] dark:bg-white/20 dark:text-white'
                          : 'bg-white/10 text-white/80 dark:bg-neutral-200 dark:text-[#151515]'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-4 border-t border-white/10 pt-3 dark:border-neutral-200 space-y-2">
          <button
            type="button"
            disabled={loadingData}
            onClick={() => void loadAllData()}
            title="تحديث البيانات"
            className={`flex h-10 w-full items-center rounded-xl text-xs font-bold text-white/85 transition hover:bg-white/10 hover:text-white dark:text-neutral-700 dark:hover:bg-neutral-100 cursor-pointer ${
              compact ? 'justify-center px-0' : 'gap-3 px-3.5'
            }`}
          >
            <RefreshCw className={`h-4 w-4 shrink-0 ${loadingData ? 'animate-spin' : ''}`} />
            {!compact && <span>تحديث البيانات</span>}
          </button>

          <button
            type="button"
            onClick={() => void handleLogout()}
            title="تسجيل الخروج"
            className={`flex h-10 w-full items-center rounded-xl text-xs font-bold text-white/80 transition hover:bg-white/10 hover:text-white dark:text-neutral-700 dark:hover:bg-neutral-100 dark:hover:text-[#E31B23] cursor-pointer ${
              compact ? 'justify-center px-0' : 'gap-3 px-3.5'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!compact && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="min-h-screen bg-white text-[#151515] dark:bg-[#0D0D0F] dark:text-[#F4F4F5] flex"
      dir="rtl"
    >
      {/* Desktop Animated Sidebar (Exact Platform Style) */}
      <aside
        className={`hidden md:flex h-screen flex-col overflow-hidden border-l border-neutral-800 bg-[#151515] text-white shadow-2xl transition-[width] duration-300 dark:border-neutral-200 dark:bg-[#FFFFFF] dark:text-[#151515] md:sticky md:top-0 md:z-30 md:shrink-0 ${
          collapsed ? 'w-[76px]' : 'w-[268px]'
        }`}
      >
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#0D0D0F]/60 backdrop-blur-sm md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="h-full w-[min(86vw,320px)] bg-[#151515] text-white shadow-2xl dark:bg-[#FFFFFF] dark:text-[#151515]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}

      {/* Content Column with Platform Sticky Floating Navbar */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-[5px] z-30 mx-auto mt-2 w-[calc(100%-1.5rem)] max-w-[1400px] rounded-2xl border border-neutral-800 bg-[#0D0D0F]/95 text-white backdrop-blur-md transition-colors dark:border-neutral-200/90 dark:bg-[#FFFFFF]/95 dark:text-[#151515]">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                aria-label="فتح القائمة"
                onClick={() => setMobileMenuOpen(true)}
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-neutral-700 bg-[#E31B23] text-white transition-colors hover:bg-[#B5121B] md:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('overview')}
                className="flex shrink-0 cursor-pointer items-center rounded-lg transition-opacity hover:opacity-90"
              >
                <img
                  src="/motafalsifa_wordmark.webp"
                  alt="منصة المتفلسفة"
                  className="h-9 w-auto select-none object-contain sm:h-10"
                />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <ThemeToggleSwitch theme={theme} onToggle={toggleTheme} />

              <button
                type="button"
                disabled={loadingData}
                onClick={() => void loadAllData()}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-neutral-700 bg-white/10 px-3 text-xs font-bold text-white transition-colors hover:bg-white/20 dark:border-neutral-200 dark:bg-[#F3F4F6] dark:text-[#151515] dark:hover:bg-neutral-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">تحديث</span>
              </button>

              <div className="hidden sm:inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E31B23] px-4 text-xs font-bold text-white">
                <span>{profile.name}</span>
              </div>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="hidden sm:inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-neutral-700 px-3 text-xs font-bold text-neutral-200 transition-colors hover:border-[#E31B23] hover:text-[#E31B23] dark:border-neutral-300 dark:text-[#151515]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>خروج</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 min-w-0">
          {notice && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 shadow-xs ${
                notice.isError
                  ? 'bg-[#E31B23]/10 border-[#E31B23]/40 text-[#B5121B] dark:bg-[#E31B23]/15 dark:text-white'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-200'
              }`}
            >
              {notice.isError ? (
                <AlertCircle className="w-4 h-4 text-[#E31B23] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          {activeStudioCourse ? (
            <CourseContentStudio
              key={activeStudioCourse.id}
              accessToken={accessToken}
              course={activeStudioCourse}
              muxStatus={muxStatus}
              onMuxStatusChange={setMuxStatus}
              onCourseSaved={(updated) =>
                setCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
              }
              onBack={() => {
                setStudioCourseId(null);
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              onNotify={notify}
            />
          ) : (
            <>
              {tab === 'overview' && (
                <OverviewTab
                  teacherName={profile.name}
                  stats={stats}
                  courses={courses}
                  submissions={submissions}
                  tickets={tickets}
                  lessonQuestions={lessonQuestions}
                  onNavigate={handleNavClick}
                  onOpenCourseStudio={openStudio}
                  onCreateNewCourse={() => {
                    setTab('courses');
                    setOpenCreateCourseOnTab(true);
                  }}
                />
              )}

              {tab === 'courses' && (
                <CoursesTab
                  profile={profile}
                  accessToken={accessToken}
                  courses={courses}
                  onCoursesChange={setCourses}
                  onOpenStudio={openStudio}
                  onNotify={notify}
                  initialOpenNew={openCreateCourseOnTab}
                  onConsumeInitialNew={() => setOpenCreateCourseOnTab(false)}
                />
              )}

              {tab === 'upload_lesson' && (
                <UploadLessonTab
                  accessToken={accessToken}
                  courses={courses}
                  muxStatus={muxStatus}
                  onMuxStatusChange={setMuxStatus}
                  onCoursesChange={setCourses}
                  onOpenStudio={openStudio}
                  onCreateNewCourse={() => {
                    setTab('courses');
                    setOpenCreateCourseOnTab(true);
                  }}
                  onNotify={notify}
                />
              )}

              {tab === 'students' && (
                <StudentsTab
                  profile={profile}
                  accessToken={accessToken}
                  users={users}
                  courses={courses}
                  onUsersChange={setUsers}
                  onNotify={notify}
                />
              )}

              {tab === 'codes' && (
                <AccessCodesTab
                  profile={profile}
                  accessToken={accessToken}
                  courses={courses}
                  codes={accessCodes}
                  onCodesChange={setAccessCodes}
                  onNotify={notify}
                />
              )}

              {tab === 'grading' && (
                <GradingTab
                  accessToken={accessToken}
                  courses={courses}
                  submissions={submissions}
                  onSubmissionsChange={setSubmissions}
                  onNotify={notify}
                />
              )}

              {tab === 'live' && (
                <LiveSessionsTab
                  accessToken={accessToken}
                  courses={courses}
                  sessions={liveSessions}
                  onSessionsChange={setLiveSessions}
                  onNotify={notify}
                />
              )}

              {tab === 'inbox' && (
                <InboxTab
                  profile={profile}
                  accessToken={accessToken}
                  courses={courses}
                  tickets={tickets}
                  lessonQuestions={lessonQuestions}
                  onTicketsChange={setTickets}
                  onQuestionsChange={setLessonQuestions}
                  onNotify={notify}
                />
              )}

              {tab === 'team' && <TeamTab profile={profile} users={users} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
