/**
 * بوابة ساعة الجهاز (Clock Gate)
 * ------------------------------------------------------------------
 * بتمنع فتح المنصة لو ساعة جهاز الزائر بعيدة عن ساعة الخادم.
 * سبب الوجود: صلاحية التوكن بتتقارن بساعة الجهاز، فلو الساعة غلط
 * الطلبات المحمية بترجع من غير Authorization والدروس والامتحانات
 * وحفظ التقدم بيسقطوا بينما الواجهة بتفتح عادي.
 *
 * المكان الوحيد اللي بيتم فيه الفحص: هنا، وبيتطبّق على كل الصفحات
 * لأنه بيلف التطبيق كله من نقطة الإقلاع (src/main.tsx).
 * لا تعديل على السيرفر ولا على قاعدة البيانات.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Clock, RefreshCw } from 'lucide-react';
import { syncServerClockFromResponse } from '../utils/authToken';

/** أقصى فرق مسموح بين ساعة الجهاز وساعة الخادم: 5 دقائق. */
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** أقصى وقت نستناه لفحص الساعة قبل ما نكمّل عادي (مش بنمنع حد بسبب الشبكة). */
const CLOCK_PROBE_TIMEOUT_MS = 3500;

/** عدد محاولات الفحص قبل ما نعتبره فشل شبكة. */
const CLOCK_PROBE_ATTEMPTS = 2;
const CLOCK_RETRY_DELAY_MS = 1200;

type ClockStatus = 'checking' | 'ok' | 'skew';

function formatMinutes(total: number): string {
  const n = Math.max(1, Math.round(total));
  if (n === 1) return 'دقيقة واحدة';
  if (n === 2) return 'دقيقتين';
  if (n >= 3 && n <= 10) return `${n} دقايق`;
  return `${n} دقيقة`;
}

/**
 * بيقيس فرق الساعة بين الجهاز والخادم من هيدر Date بتاع /api/health.
 * بيرجع عدد الميلي ثانية اللي الخادم متقدم بيها على الجهاز،
 * أو null لو الطلب نفسه فشل (شبكة/تايم أوت/مفيش هيدر صالح).
 */
async function probeClockOnce(): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOCK_PROBE_TIMEOUT_MS);
  const sentAt = Date.now();
  try {
    const res = await fetch(`/api/health?clock_probe=${sentAt}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const receivedAt = Date.now();

    // نفس دالة المزامنة الموجودة بتستخدم في باقي التطبيق، عشان فحص
    // صلاحية التوكن يمشي على ساعة الخادم مش ساعة الجهاز.
    syncServerClockFromResponse(res);

    let serverMs = Date.parse(res.headers.get('Date') || '');
    if (!Number.isFinite(serverMs)) {
      // احتياطي: نفس الوقت موجود جوه جسم /api/health
      try {
        const body = await res.json();
        const fromBody = Date.parse(String(body?.timestamp || ''));
        if (Number.isFinite(fromBody)) serverMs = fromBody;
      } catch {
        // تجاهل: جسم مش JSON
      }
    }
    if (!Number.isFinite(serverMs)) return null;

    // تقريب نصف زمن الرحلة عشان نقيس فرق الساعة مش تأخير الشبكة
    const serverNowEstimate = serverMs + (receivedAt - sentAt) / 2;
    return serverNowEstimate - receivedAt;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function measureClockSkew(): Promise<number | null> {
  for (let attempt = 0; attempt < CLOCK_PROBE_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, CLOCK_RETRY_DELAY_MS));
    }
    const skew = await probeClockOnce();
    if (skew !== null) return skew;
  }
  return null;
}

const BrandSplash: React.FC<{ label: string }> = ({ label }) => (
  <div
    dir="rtl"
    className="min-h-screen w-full flex flex-col items-center justify-center gap-4 px-6"
    style={{ backgroundColor: 'var(--surface-canvas)', color: 'var(--text-main)' }}
  >
    <img src="/logo.png" alt="شعار منصة المتفلسفة التعليمية" className="h-16 w-16 object-contain" />
    <p className="text-sm font-bold opacity-70">{label}</p>
    <div
      className="h-1 w-40 overflow-hidden rounded-full"
      style={{ backgroundColor: 'var(--border-hairline)' }}
    >
      <div className="h-full w-1/2 rounded-full bg-[#E31B23] animate-pulse" />
    </div>
  </div>
);

const ClockSkewScreen: React.FC<{ skewMs: number; rechecking: boolean; onRetry: () => void }> = ({
  skewMs,
  rechecking,
  onRetry,
}) => {
  const deviceAhead = skewMs < 0;
  const diffText = formatMinutes(Math.abs(skewMs) / 60000);
  const direction = deviceAhead ? 'متقدمة' : 'متأخرة';

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full bg-[#0D0D0F] text-[#FFFFFF] flex items-center justify-center p-6 font-sans"
    >
      <div className="max-w-md w-full rounded-3xl bg-[#16161A] border border-[#27272A] p-8 text-center space-y-5 shadow-2xl">
        <img
          src="/logo.png"
          alt="شعار منصة المتفلسفة التعليمية"
          className="w-20 h-20 mx-auto rounded-2xl object-contain bg-[#0D0D0F] p-2 border border-[#27272A]"
        />

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/10">
          <Clock className="h-7 w-7 text-[#D4AF37]" />
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-black text-[#FFFFFF]">ساعة جهازك مش مظبوطة</h1>
          <p className="text-sm font-bold text-[#D4AF37] leading-relaxed">
            ساعة الجهاز {direction} عن ساعة المنصة بـ{diffText}
          </p>
          <p className="text-sm text-[#A1A1AA] leading-relaxed">
            عشان المنصة تشتغل صح، لازم ساعة الجهاز تكون مظبوطة. لو الساعة غلط، تسجيل الدخول
            والدروس والامتحانات وحفظ التقدم بيحصل فيهم مشاكل.
          </p>
        </div>

        <div className="rounded-2xl border border-[#27272A] bg-[#0D0D0F] p-4 text-right space-y-1.5">
          <p className="text-[12px] font-black text-[#FFFFFF] flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 text-[#E31B23]" />
            إزاي تظبط الساعة؟
          </p>
          <p className="text-[12px] text-[#A1A1AA] leading-relaxed">
            من إعدادات الجهاز فعّل «التاريخ والوقت تلقائي» (أندرويد: الإعدادات ← النظام ← التاريخ
            والوقت، آيفون: الإعدادات ← عام ← التاريخ والوقت)، وبعدين ارجع هنا واضغط «أعد المحاولة».
          </p>
          <p className="text-[11px] text-[#71717A]">الحد المسموح للفرق: 5 دقايق.</p>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={rechecking}
          className="w-full py-3 px-6 rounded-2xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] font-black text-sm cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-wait flex items-center justify-center gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${rechecking ? 'animate-spin' : ''}`} />
          {rechecking ? 'جاري الفحص...' : 'أعد المحاولة'}
        </button>
      </div>
    </div>
  );
};

export const ClockGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<ClockStatus>('ok');
  const [skewMs, setSkewMs] = useState(0);
  const [rechecking, setRechecking] = useState(false);
  const mountedRef = useRef(true);
  const runIdRef = useRef(0);

  const runCheck = useCallback(async () => {
    runIdRef.current += 1;
    const runId = runIdRef.current;
    setRechecking(true);

    const skew = await measureClockSkew();
    if (!mountedRef.current || runIdRef.current !== runId) return;

    setRechecking(false);

    // الطلب نفسه فشل (شبكة/تايم أوت): منعرضش شاشة الساعة، نكمّل عادي.
    if (skew === null) {
      setStatus('ok');
      return;
    }
    if (Math.abs(skew) > MAX_CLOCK_SKEW_MS) {
      setSkewMs(skew);
      setStatus('skew');
      return;
    }
    setStatus('ok');
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void runCheck();
    return () => {
      mountedRef.current = false;
    };
  }, [runCheck]);

  if (status === 'skew') {
    return <ClockSkewScreen skewMs={skewMs} rechecking={rechecking} onRetry={() => void runCheck()} />;
  }
  if (status === 'checking') {
    return <BrandSplash label="جاري تجهيز المنصة..." />;
  }
  return <>{children}</>;
};

export default ClockGate;
