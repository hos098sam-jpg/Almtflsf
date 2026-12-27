import React, { useRef, useState } from 'react';
import { CourseAccessCode } from '../types';
import { Copy, Check, Download, Printer } from 'lucide-react';

interface SubscriptionCardProps {
  accessCode: CourseAccessCode;
  onCopy?: (code: string) => void;
  showActions?: boolean;
}

const CARD_TEMPLATE_URL = '/assets/aistudio/IMG-20261227-WA0006_a37697d6.webp';
const TEMPLATE_WIDTH = 2048;
const TEMPLATE_HEIGHT = 1152;

export const SubscriptionCard: React.FC<SubscriptionCardProps> = ({
  accessCode,
  onCopy,
  showActions = true,
}) => {
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const courseTitleText = accessCode.courseTitle || 'جميع كورسات المنصة';

  const handleCopy = () => {
    navigator.clipboard.writeText(accessCode.code);
    setCopied(true);
    if (onCopy) onCopy(accessCode.code);
    setTimeout(() => setCopied(false), 2000);
  };

  // High-Resolution PNG export using the exact uploaded card template
  const handleDownloadAsImage = () => {
    setIsExporting(true);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = TEMPLATE_WIDTH;
        canvas.height = TEMPLATE_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(img, 0, 0, TEMPLATE_WIDTH, TEMPLATE_HEIGHT);

        // 1. Course name inside the white "اسم الكورس:" slot (x: 916..1422, yCenter: 442)
        const courseMaxWidth = 490;
        let courseFontSize = 38;
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#151515';
        while (courseFontSize >= 22) {
          ctx.font = `800 ${courseFontSize}px "Cairo", "Tajawal", "Segoe UI", sans-serif`;
          if (ctx.measureText(courseTitleText).width <= courseMaxWidth) break;
          courseFontSize -= 2;
        }
        ctx.fillText(courseTitleText, 1418, 442, courseMaxWidth);

        // 2. Subscription code inside the white slot (x: 786..1745, yCenter: 815)
        const codeMaxWidth = 910;
        let codeFontSize = 68;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#E31B23';
        while (codeFontSize >= 36) {
          ctx.font = `900 ${codeFontSize}px "Courier New", monospace, sans-serif`;
          if (ctx.measureText(accessCode.code).width <= codeMaxWidth) break;
          codeFontSize -= 2;
        }
        ctx.fillText(accessCode.code, 1266, 815, codeMaxWidth);

        const dataUrl = canvas.toDataURL('image/png', 1.0);
        const link = document.createElement('a');
        link.download = `كارت-اشتراك-المتفلسفة-${accessCode.code}.png`;
        link.href = dataUrl;
        link.click();
      } catch (e) {
        console.error('Failed to export card image:', e);
      } finally {
        setIsExporting(false);
      }
    };
    img.onerror = () => {
      console.error('Failed to load subscription card template image.');
      setIsExporting(false);
    };
    img.src = CARD_TEMPLATE_URL;
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex flex-col items-center w-full">
      {/* Subscription Card based on the user's exact uploaded template (2048x1152) */}
      <div
        ref={cardRef}
        className="relative w-full max-w-2xl aspect-[2048/1152] select-none overflow-hidden rounded-2xl shadow-md [container-type:inline-size]"
      >
        <img
          src={CARD_TEMPLATE_URL}
          alt="كارت اشتراك منصة المتفلسفة"
          className="h-full w-full object-cover pointer-events-none select-none"
          draggable={false}
        />

        {/* Dynamic Course Title Overlay ("اسم الكورس:") */}
        <div
          dir="rtl"
          title={courseTitleText}
          className="absolute flex items-center justify-start px-[0.8cqw] text-right font-extrabold text-[#151515] leading-tight overflow-hidden"
          style={{
            left: '44.6%',
            width: '24.8%',
            top: '34.6%',
            height: '7.4%',
          }}
        >
          <span
            className="w-full truncate text-right"
            style={{ fontSize: 'clamp(9px, 1.9cqw, 16px)' }}
          >
            {courseTitleText}
          </span>
        </div>

        {/* Interactive Copy Button Overlay positioned over the card's copy icon */}
        <button
          type="button"
          onClick={handleCopy}
          title="نسخ كود الاشتراك"
          aria-label="نسخ كود الاشتراك"
          className="absolute flex items-center justify-center rounded-xl transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23] cursor-pointer"
          style={{
            left: '30.8%',
            width: '6.7%',
            top: '64.4%',
            height: '12.7%',
          }}
        >
          {copied && (
            <span className="flex h-[75%] w-[75%] items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
              <Check className="w-[65%] h-[65%]" />
            </span>
          )}
        </button>

        {/* Dynamic Subscription Code Overlay ("كود الاشتراك:") */}
        <div
          dir="ltr"
          onClick={handleCopy}
          title="اضغط لنسخ كود الاشتراك"
          className="absolute flex items-center justify-center px-[1cqw] cursor-pointer"
          style={{
            left: '38.3%',
            width: '47.2%',
            top: '64.4%',
            height: '12.7%',
          }}
        >
          <span
            className="w-full text-center font-mono font-black tracking-wider text-[#E31B23] select-all truncate"
            style={{ fontSize: 'clamp(12px, 3.4cqw, 28px)' }}
          >
            {accessCode.code}
          </span>
        </div>

        {/* Used Status Badge (if already redeemed) */}
        {accessCode.isUsed && (
          <div
            className="absolute bg-[#E31B23] text-white font-black px-[1.4cqw] py-[0.5cqw] rounded-full shadow-sm"
            style={{
              top: '7%',
              right: '7%',
              fontSize: 'clamp(8px, 1.4cqw, 11px)',
            }}
          >
            تم التفعيل مسبقاً
          </div>
        )}
      </div>

      {/* Action Controls for this Card */}
      {showActions && (
        <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
          <button
            type="button"
            onClick={handleDownloadAsImage}
            disabled={isExporting}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-colors shadow-xs cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            <span>{isExporting ? 'جاري تجهيز الصورة...' : 'تحميل الكارت كصورة PNG'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFFFFF] dark:bg-[#16161A] hover:bg-[#F3F4F6] dark:hover:bg-[#27272A] text-[#151515] dark:text-[#FFFFFF] border border-[#E4E4E7] dark:border-[#27272A] font-black text-xs transition-colors shadow-xs cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'تم نسخ الكود!' : 'نسخ الكود'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#151515] hover:bg-[#27272A] dark:bg-[#FFFFFF] dark:hover:bg-[#E4E4E7] text-white dark:text-[#151515] font-black text-xs transition-colors shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة</span>
          </button>
        </div>
      )}
    </div>
  );
};
