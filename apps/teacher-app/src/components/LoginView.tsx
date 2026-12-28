import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { callEdgeFunction, getSupabase, TURNSTILE_SITE_KEY } from '../lib/supabase';
import { API_BASE_URL } from '../lib/api';
import { ThemeToggleSwitch } from './ThemeToggleSwitch';
import loginIllustration from '../assets/login_illustration.jpg';
import type { StaffProfile } from '../types';

interface LoginViewProps {
  onAuthenticated: (profile: StaffProfile, accessToken: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const GENERIC_ERROR = 'بيانات الدخول غير صحيحة أو ليس لديك صلاحية الدخول لهذه اللوحة.';

export function hydrateStaffProfile(row: any): StaffProfile {
  const pd = row?.profile_data && typeof row.profile_data === 'object' ? row.profile_data : {};
  return {
    id: String(row.id),
    auth_uid: row.auth_uid || undefined,
    name: String(row.name || pd.name || 'أ/ سوزان كريم فهمي'),
    email: String(row.email || pd.email || ''),
    phone: row.phone || pd.phone || undefined,
    role: String(row.role || 'teacher').toLowerCase(),
    status: row.status || 'active',
    subject: pd.subject || 'الفلسفة والمنطق',
    specialty: pd.specialty || 'الصف الأول الثانوي',
    avatarUrl: pd.avatarUrl || undefined,
    teacherBio: pd.teacherBio || undefined,
    teacherPermissions: pd.teacherPermissions || undefined,
  };
}

export const LoginView: React.FC<LoginViewProps> = ({
  onAuthenticated,
  theme,
  onToggleTheme,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const sb = getSupabase();
    if (!sb) {
      setError('إعدادات Supabase غير مكتملة في متغيرات البيئة (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
      return;
    }

    setLoading(true);
    try {
      const cleanInput = email.trim();
      const lowerInput = cleanInput.toLowerCase();
      const cleanDigits = cleanInput.replace(/\D/g, '');
      const candidateEmail = lowerInput.includes('@')
        ? lowerInput
        : cleanDigits.length >= 10
        ? `${cleanDigits}@al-motafalsifa.edu`
        : lowerInput;
      let accessToken = '';
      let authUid = '';
      const useLoginGuard = import.meta.env.VITE_USE_LOGIN_GUARD === 'true';

      if (useLoginGuard && candidateEmail.includes('@')) {
        let guardUnavailable = false;
        let refreshToken = '';
        try {
          const res = await callEdgeFunction('login-guard', {
            email: candidateEmail,
            password,
          });
          if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504) {
            guardUnavailable = true;
          } else if (!res.ok) {
            setError(
              res.status === 429
                ? 'تم إيقاف المحاولات مؤقتاً لكثرة الأخطاء. يرجى الانتظار 15 دقيقة.'
                : GENERIC_ERROR
            );
            return;
          } else {
            accessToken = res.data?.session?.access_token || '';
            refreshToken = res.data?.session?.refresh_token || '';
            authUid = res.data?.user?.auth_uid || res.data?.user?.id || '';
            if (accessToken && refreshToken) {
              const { data: sessionData } = await sb.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              });
              authUid = sessionData?.user?.id || authUid;
            }
          }
        } catch {
          guardUnavailable = true;
        }

        if (guardUnavailable) {
          accessToken = '';
          authUid = '';
        }
      }

      if (!accessToken || !authUid) {
        const trimmedPassword = password.trim();
        let authData: any = null;
        if (candidateEmail.includes('@')) {
          let authResult = await sb.auth.signInWithPassword({
            email: candidateEmail,
            password,
          });
          if (authResult.error && trimmedPassword && trimmedPassword !== password) {
            authResult = await sb.auth.signInWithPassword({
              email: candidateEmail,
              password: trimmedPassword,
            });
          }
          if (!authResult.error && authResult.data?.session && authResult.data?.user) {
            authData = authResult.data;
          }
        }

        if (!authData) {
          try {
            const apiRes = await fetch(`${API_BASE_URL}/api/auth/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ identifier: cleanInput, password }),
            });
            if (apiRes.ok) {
              const apiJson = await apiRes.json().catch(() => null);
              const sTok = apiJson?.session?.access_token;
              const rTok = apiJson?.session?.refresh_token;
              if (sTok) {
                if (rTok) {
                  await sb.auth.setSession({ access_token: sTok, refresh_token: rTok }).catch(() => {});
                }
                const apiUser = apiJson?.user;
                const apiRole = String(apiUser?.role || '').toLowerCase();
                if (
                  apiUser &&
                  ['teacher', 'admin'].includes(apiRole) &&
                  String(apiUser.status || '').toLowerCase() !== 'rejected'
                ) {
                  onAuthenticated(hydrateStaffProfile({ ...apiUser, profile_data: apiUser }), sTok);
                  return;
                }
                accessToken = sTok;
                authUid = apiUser?.auth_uid || apiUser?.id || '';
              }
            }
          } catch {
            // fallback failed
          }
        } else {
          accessToken = authData.session.access_token;
          authUid = authData.user.id;
        }

        if (!accessToken || !authUid) {
          setError(GENERIC_ERROR);
          return;
        }
      }

      // Authoritative role check strictly from public.platform_users.role (never user_metadata)
      const safeEmailFilter = candidateEmail.replace(/["\\,()]/g, '');
      const orClauses = [`auth_uid.eq.${authUid}`, `id.eq.${authUid}`];
      if (safeEmailFilter && safeEmailFilter.includes('@')) {
        orClauses.push(`email.ilike."${safeEmailFilter}"`);
      }

      const { data: matchedRows, error: profileErr } = await sb
        .from('platform_users')
        .select('id, auth_uid, name, email, phone, role, status, profile_data')
        .or(orClauses.join(','))
        .limit(5);

      const userRow =
        Array.isArray(matchedRows)
          ? matchedRows.find((r) => ['teacher', 'admin'].includes(String(r?.role || '').toLowerCase())) || matchedRows[0]
          : null;

      if (
        profileErr ||
        !userRow ||
        !['teacher', 'admin'].includes(String(userRow.role || '').toLowerCase()) ||
        String(userRow.status || '').toLowerCase() === 'rejected'
      ) {
        void sb.auth.signOut({ scope: 'local' }).catch(() => {});
        setError(GENERIC_ERROR);
        return;
      }

      onAuthenticated(hydrateStaffProfile(userRow), accessToken);
    } catch {
      setError('تعذر الاتصال بالخادم حالياً.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full bg-[#F3F4F6] dark:bg-[#0D0D0F] text-[#151515] dark:text-[#F4F4F5] flex flex-col justify-between selection:bg-[#E31B23]/15 selection:text-[#E31B23] relative overflow-x-clip font-sans"
      dir="rtl"
    >
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-[#E31B23]/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] bg-[#151515]/8 dark:bg-white/5 rounded-full blur-[160px] pointer-events-none" />

      <main className="relative z-10 max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 flex-1 flex items-center justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-stretch max-w-[870px] mx-auto w-full">
          {/* Platform Illustration Side */}
          <div className="hidden lg:flex lg:order-2 flex-col items-center justify-center text-center relative select-none">
            <div className="relative w-full max-w-[410px] h-full rounded-3xl overflow-hidden shadow-2xl border border-[#E31B23]/30 bg-[#0D0D0F] group flex">
              <img
                src={loginIllustration}
                alt="شعار منصة المتفلسفة التعليمية"
                className="w-full h-full object-cover object-center transform transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute top-3 right-3 bg-[#0D0D0F]/85 backdrop-blur-md px-3 py-1 rounded-xl border border-[#E31B23]/40 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-lg">
                <span className="w-2 h-2 rounded-full bg-[#E31B23]" />
                <span>بالعلم نصنع المستقبل</span>
              </div>
              <div className="absolute bottom-3 inset-x-3 bg-[#0D0D0F]/85 backdrop-blur-md p-3.5 rounded-2xl border border-white/10 text-right">
                <p className="font-display text-xs font-extrabold text-white">منصة المتفلسفة التعليمية المعتمدة</p>
                <p className="text-[11px] text-neutral-300 mt-0.5 leading-snug">
                  لوحة المعلمة أ/ سوزان كريم فهمي — إدارة الكورسات، رفع الدروس، الامتحانات، والطلاب
                </p>
              </div>
            </div>
          </div>

          {/* Login Form Card */}
          <div className="col-span-1 lg:order-1 flex justify-center w-full">
            <div className="w-full max-w-[410px] lg:min-h-[430px] bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 sm:p-6 shadow-xl relative overflow-hidden text-right flex flex-col justify-center">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E31B23]/10 border border-[#E31B23]/25 text-[11px] font-bold text-[#E31B23]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>بوابة المعلمة المعتمدة</span>
                </div>
                <ThemeToggleSwitch theme={theme} onToggle={onToggleTheme} />
              </div>

              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-[#E4E4E7] dark:border-[#27272A]">
                <div className="w-12 h-12 rounded-xl bg-[#0D0D0F] border border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-center shadow-sm shrink-0 overflow-hidden">
                  <img
                    src="/logo.png"
                    alt="شعار منصة المتفلسفة"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h1 className="font-display text-base font-extrabold text-[#151515] dark:text-white leading-tight">
                    لوحة تحكم المعلمة — المتفلسفة
                  </h1>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 font-medium flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-[#E31B23]" />
                    <span>أ/ سوزان كريم فهمي · الفلسفة والمنطق</span>
                  </p>
                </div>
              </div>

              {error && (
                <div className="mb-3 p-2.5 rounded-xl bg-[#E31B23]/10 dark:bg-[#E31B23]/15 border border-[#E31B23]/30 text-[#B5121B] dark:text-white text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-[#E31B23]" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="teacher-email" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                    البريد الإلكتروني أو رقم الهاتف
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-[#52525B] dark:text-[#A1A1AA]">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      id="teacher-email"
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com أو 010..."
                      required
                      dir="ltr"
                      className="w-full pr-10 pl-3 py-2.5 bg-[#F3F4F6] dark:bg-[#0D0D0F] text-[#151515] dark:text-white border border-[#E4E4E7] dark:border-[#27272A] rounded-xl text-xs sm:text-sm focus:outline-none focus:border-[#E31B23] text-right"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="teacher-password" className="block text-xs font-bold text-[#151515] dark:text-neutral-300">
                    كلمة المرور
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-[#52525B] dark:text-[#A1A1AA]">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      id="teacher-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="w-full pr-10 pl-10 py-2.5 bg-[#F3F4F6] dark:bg-[#0D0D0F] text-[#151515] dark:text-white border border-[#E4E4E7] dark:border-[#27272A] rounded-xl text-xs sm:text-sm focus:outline-none focus:border-[#E31B23] text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 left-0 pl-3 flex items-center text-[#52525B] dark:text-[#A1A1AA] cursor-pointer"
                      title={showPassword ? 'إخفاء' : 'إظهار'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {TURNSTILE_SITE_KEY && <div className="cf-turnstile" data-sitekey={TURNSTILE_SITE_KEY} />}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-extrabold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span>{loading ? 'جارٍ التحقق...' : 'دخول لوحة المعلمة'}</span>
                  <ArrowRight className="w-4 h-4 rotate-180" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 py-4 text-center text-xs text-[#52525B] dark:text-[#A1A1AA] border-t border-[#E4E4E7] dark:border-[#27272A] bg-white/80 dark:bg-[#16161A]/90">
        <p>© {new Date().getFullYear()} منصة المتفلسفة التعليمية. جميع الحقوق محفوظة.</p>
      </footer>
    </div>
  );
};
