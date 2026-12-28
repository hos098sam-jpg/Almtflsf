import React, { useState } from 'react';
import { Lock, Mail, ShieldCheck, AlertCircle } from 'lucide-react';
import { callEdgeFunction, getSupabase, TURNSTILE_SITE_KEY } from '../lib/supabase';
import type { AdminProfile } from '../types';

interface LoginViewProps {
  onAuthenticated: (profile: AdminProfile, accessToken: string) => void;
}

const GENERIC_ERROR = 'بيانات الدخول غير صحيحة أو ليس لديك صلاحية الإدارة.';

export const LoginView: React.FC<LoginViewProps> = ({ onAuthenticated }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
      const cleanEmail = email.trim().toLowerCase();
      let accessToken = '';
      let refreshToken = '';
      let authUid = '';
      let guardUnavailable = false;

      try {
        const res = await callEdgeFunction('login-guard', {
          email: cleanEmail,
          password,
        });
        if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504) {
          guardUnavailable = true;
        } else if (!res.ok) {
          setError(res.status === 429 ? 'تم إيقاف المحاولات مؤقتاً لكثرة الأخطاء. يرجى الانتظار 15 دقيقة.' : GENERIC_ERROR);
          return;
        } else {
          accessToken = res.data?.session?.access_token || '';
          refreshToken = res.data?.session?.refresh_token || '';
          authUid = res.data?.user?.auth_uid || res.data?.user?.id || '';
        }
      } catch {
        guardUnavailable = true;
      }

      if (guardUnavailable) {
        const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (authErr || !authData?.session || !authData?.user) {
          setError(GENERIC_ERROR);
          return;
        }
        accessToken = authData.session.access_token;
        refreshToken = authData.session.refresh_token;
        authUid = authData.user.id;
      }

      if (!accessToken || !refreshToken) {
        setError(GENERIC_ERROR);
        return;
      }

      const { data: sessionData } = await sb.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      const resolvedAuthUid = sessionData?.user?.id || authUid;

      // Authoritative role check strictly from public.platform_users.role (admin only)
      const { data: userRow, error: profileErr } = await sb
        .from('platform_users')
        .select('id, auth_uid, name, email, phone, role, status')
        .eq('auth_uid', resolvedAuthUid)
        .maybeSingle();

      if (profileErr || !userRow || String(userRow.role || '').toLowerCase() !== 'admin') {
        await sb.auth.signOut().catch(() => {});
        setError(GENERIC_ERROR);
        return;
      }

      onAuthenticated(userRow as AdminProfile, accessToken);
    } catch {
      setError('تعذر الاتصال بالخادم حالياً.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0D0D0F] p-4" dir="rtl">
      <div className="w-full max-w-md bg-[#16161A] border border-neutral-800 rounded-3xl p-7 space-y-5 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#E31B23]/15 border border-[#E31B23]/40 flex items-center justify-center text-[#E31B23]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-black text-white">لوحة الأدمن المستقلة</h1>
            <p className="text-xs text-neutral-400">محمية بـ Cloudflare Access و Edge Functions</p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-[#E31B23]/15 border border-[#E31B23]/40 text-xs text-white font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#E31B23] shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="relative">
            <Mail className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="البريد الإلكتروني للأدمن"
              required
              dir="ltr"
              className="w-full pr-10 pl-3 py-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-sm text-white text-right focus:outline-none focus:border-[#E31B23]"
            />
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="كلمة المرور"
              required
              className="w-full pr-10 pl-3 py-2.5 rounded-xl bg-[#0D0D0F] border border-neutral-700 text-sm text-white text-right focus:outline-none focus:border-[#E31B23]"
            />
          </div>
          {TURNSTILE_SITE_KEY && <div className="cf-turnstile" data-sitekey={TURNSTILE_SITE_KEY} />}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? 'جارٍ التحقق...' : 'دخول لوحة الإدارة'}
          </button>
        </form>
      </div>
    </div>
  );
};
