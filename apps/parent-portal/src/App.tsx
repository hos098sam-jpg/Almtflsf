import React, { useState } from 'react';
import { Phone, KeyRound, LogOut, ShieldCheck, BookOpen, FileText, AlertCircle } from 'lucide-react';

interface LinkedStudent {
  id: string;
  name: string;
  schoolYear?: string;
  enrolledCourseIds?: string[];
}

interface SubmissionRow {
  submissionId?: string;
  examTitle?: string;
  courseTitle?: string;
  totalScore?: number;
  maxScore?: number;
  percentage?: number;
  passed?: boolean;
  submittedAt?: string;
}

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const EMPTY_STEPS_LABEL = 'الكورس لسه مفيهوش خطوات';

function computeRatioPercent(completed: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((completed / total) * 100)));
}

export default function App() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [students, setStudents] = useState<LinkedStudent[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');

  const activeStudent = students.find((s) => s.id === selectedId) || students[0] || null;

  const requestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('يرجى إدخال رقم هاتف ولي الأمر بشكل صحيح.');
      return;
    }
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      setError('إعدادات الاتصال غير مكتملة.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/parent-auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ action: 'request_otp', phone: phone.trim() }),
      });
      if (res.status === 429) {
        setError('تم تجاوز الحد المسموح به مؤقتاً. يرجى المحاولة بعد قليل.');
        return;
      }
      setOtpSent(true);
      setNotice('إذا كان الرقم مربوطاً بحساب طالب ومعتمداً من الإدارة، فسيصلك رمز تحقق مكون من 6 أرقام.');
    } catch {
      setError('تعذر إرسال رمز التحقق حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('يرجى إدخال رمز مكون من 6 أرقام.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/parent-auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ action: 'verify_otp', phone: phone.trim(), code: cleanCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data?.students) || data.students.length === 0) {
        setError(
          res.status === 429
            ? 'تم إيقاف المحاولات مؤقتاً لمدة 15 دقيقة.'
            : 'رمز التحقق غير صحيح أو منتهي الصلاحية.'
        );
        return;
      }
      setStudents(data.students);
      setSelectedId(data.students[0].id);
      setSubmissions(Array.isArray(data.submissions) ? data.submissions : []);
    } catch {
      setError('تعذر التحقق من الرمز حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    setStudents([]);
    setSubmissions([]);
    setSelectedId('');
    setOtpSent(false);
    setCode('');
    setNotice(null);
    setError(null);
  };

  if (!activeStudent) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" dir="rtl">
        <div className="w-full max-w-md bg-white border border-neutral-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-5">
          <div className="text-center space-y-1">
            <h1 className="text-xl font-black text-[#151515]">بوابة ولي الأمر — المتفلسفة</h1>
            <p className="text-xs text-neutral-500">متابعة تقدم الطالب للقراءة فقط عبر رمز التحقق (OTP)</p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              {notice}
            </div>
          )}

          {!otpSent ? (
            <form onSubmit={requestOtp} className="space-y-3">
              <label className="block text-xs font-bold text-neutral-700" htmlFor="parent-phone">
                رقم هاتف ولي الأمر المعتمد
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#E31B23] absolute right-3 top-3 pointer-events-none" />
                <input
                  id="parent-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010XXXXXXXX"
                  className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50 text-sm focus:outline-none focus:border-[#E31B23]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-sm font-black disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'جارٍ الإرسال...' : 'إرسال رمز التحقق'}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-3">
              <label className="block text-xs font-bold text-neutral-700" htmlFor="parent-otp">
                رمز التحقق (6 أرقام)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#E31B23] absolute right-3 top-3 pointer-events-none" />
                <input
                  id="parent-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  dir="ltr"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50 text-center tracking-[0.4em] font-mono text-sm font-black focus:outline-none focus:border-[#E31B23]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-sm font-black disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'جارٍ التحقق...' : 'دخول لبوابة المتابعة'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setCode('');
                }}
                className="w-full py-1.5 text-xs font-bold text-neutral-600 cursor-pointer"
              >
                تغيير الرقم أو إعادة الطلب
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const totalSubmissions = submissions.length;
  const avgPct = computeRatioPercent(
    submissions.reduce((sum, s) => sum + Number(s.percentage || 0), 0),
    totalSubmissions
  );

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-8 space-y-6" dir="rtl">
      <header className="bg-[#151515] text-white rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>وضع القراءة فقط</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black">تقرير الطالب: {activeStudent.name}</h1>
          <p className="text-xs text-neutral-300">{activeStudent.schoolYear || 'الصف الأول الثانوي'}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>تسجيل الخروج</span>
        </button>
      </header>

      {students.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {students.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedId(s.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                s.id === activeStudent.id
                  ? 'bg-[#E31B23] text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex items-center gap-3">
          <BookOpen className="w-6 h-6 text-[#E31B23]" />
          <div>
            <div className="text-xl font-black">{activeStudent.enrolledCourseIds?.length || 0}</div>
            <div className="text-xs text-neutral-500 font-bold">
              {(activeStudent.enrolledCourseIds?.length || 0) === 0
                ? EMPTY_STEPS_LABEL
                : 'الكورسات المشترك فيها'}
            </div>
          </div>
        </div>
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex items-center gap-3">
          <FileText className="w-6 h-6 text-[#E31B23]" />
          <div>
            <div className="text-xl font-black">{avgPct}%</div>
            <div className="text-xs text-neutral-500 font-bold">
              متوسط نتائج الامتحانات ({totalSubmissions})
            </div>
          </div>
        </div>
      </div>

      <section className="bg-white border border-neutral-200 rounded-3xl p-6 space-y-4">
        <h2 className="text-base font-black">نتائج الامتحانات</h2>
        {submissions.length === 0 ? (
          <p className="text-xs text-neutral-500">لا توجد تسليمات امتحانات مسجلة بعد.</p>
        ) : (
          <div className="space-y-3">
            {submissions.map((sub, i) => (
              <div
                key={sub.submissionId || i}
                className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-black text-[#151515]">{sub.examTitle || 'امتحان'}</div>
                  <div className="text-neutral-500">{sub.courseTitle || ''}</div>
                </div>
                <div className="font-black text-[#151515]">
                  {sub.totalScore ?? 0} / {sub.maxScore ?? 0} ({sub.percentage ?? 0}%)
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
