import React, { useRef, useState } from 'react';
import { CourseAccessCode } from '../types';
import { Copy, Check, Download, Printer, Lock, Globe, BookOpen, GraduationCap } from 'lucide-react';

interface SubscriptionCardProps {
  accessCode: CourseAccessCode;
  onCopy?: (code: string) => void;
  showActions?: boolean;
}

export const SubscriptionCard: React.FC<SubscriptionCardProps> = ({
  accessCode,
  onCopy,
  showActions = true,
}) => {
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const handleCopy = () => {
    navigator.clipboard.writeText(accessCode.code);
    setCopied(true);
    if (onCopy) onCopy(accessCode.code);
    setTimeout(() => setCopied(false), 2000);
  };

  // High-Resolution PNG Card Generator using HTML5 Canvas
  const handleDownloadAsImage = () => {
    setIsExporting(true);
    try {
      const canvas = document.createElement('canvas');
      // High-resolution 16:9 card (1600 x 900 px)
      canvas.width = 1600;
      canvas.height = 900;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 1. Base Neutral Background
      const bgGradient = ctx.createRadialGradient(800, 450, 50, 800, 450, 900);
      bgGradient.addColorStop(0, '#FFFFFF');
      bgGradient.addColorStop(0.55, '#F3F4F6');
      bgGradient.addColorStop(1, '#E4E4E7');
      ctx.fillStyle = bgGradient;
      ctx.fillRect(0, 0, 1600, 900);

      // Subtle ambient orbital circles / particles
      ctx.fillStyle = 'rgba(227, 27, 35, 0.14)';
      ctx.beginPath();
      ctx.arc(140, 180, 12, 0, Math.PI * 2);
      ctx.arc(220, 320, 8, 0, Math.PI * 2);
      ctx.arc(1450, 220, 14, 0, Math.PI * 2);
      ctx.arc(1380, 400, 9, 0, Math.PI * 2);
      ctx.arc(150, 680, 10, 0, Math.PI * 2);
      ctx.arc(1460, 720, 12, 0, Math.PI * 2);
      ctx.fill();

      // Subtle network lines
      ctx.strokeStyle = 'rgba(21, 21, 21, 0.08)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(140, 180);
      ctx.lineTo(220, 320);
      ctx.lineTo(150, 680);
      ctx.moveTo(1450, 220);
      ctx.lineTo(1380, 400);
      ctx.lineTo(1460, 720);
      ctx.stroke();

      // 2. Inner Card Frame with Rounded Corners & Soft Shadow
      const cardX = 180;
      const cardY = 50;
      const cardW = 1240;
      const cardH = 800;
      const radius = 48;

      ctx.save();
      ctx.shadowColor = 'rgba(21, 21, 21, 0.12)';
      ctx.shadowBlur = 40;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 16;

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, radius);
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();

      // 3. Heart Emblem (Top Center)
      const heartCenterX = 800;

      ctx.save();
      ctx.shadowColor = 'rgba(227, 27, 35, 0.32)';
      ctx.shadowBlur = 24;

      const heartGrad = ctx.createLinearGradient(740, 85, 860, 185);
      heartGrad.addColorStop(0, '#E31B23');
      heartGrad.addColorStop(1, '#B5121B');
      ctx.fillStyle = heartGrad;

      // Heart Path
      ctx.beginPath();
      ctx.moveTo(800, 180);
      ctx.bezierCurveTo(740, 150, 720, 110, 745, 90);
      ctx.bezierCurveTo(775, 70, 800, 100, 800, 115);
      ctx.bezierCurveTo(800, 100, 825, 70, 855, 90);
      ctx.bezierCurveTo(880, 110, 860, 150, 800, 180);
      ctx.fill();

      // White inner circle for emblem
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(heartCenterX, 130, 24, 0, Math.PI * 2);
      ctx.fill();

      // Mini Atom inside heart
      ctx.strokeStyle = '#E31B23';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(heartCenterX, 130, 16, 7, Math.PI / 4, 0, Math.PI * 2);
      ctx.ellipse(heartCenterX, 130, 16, 7, -Math.PI / 4, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#151515';
      ctx.beginPath();
      ctx.arc(heartCenterX, 130, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 4. Main Title
      ctx.fillStyle = '#151515';
      ctx.font = '900 46px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('كارت اشتراك - المتفلسفة ', 800, 240);

      // 5. Course Pill (اسم الكورس)
      const pillW = 900;
      const pillH = 72;
      const pillX = 800 - pillW / 2;
      const pill1Y = 275;

      ctx.save();
      ctx.fillStyle = '#F3F4F6';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.04)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      ctx.roundRect(pillX, pill1Y, pillW, pillH, 36);
      ctx.fill();
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // Course Pill Text
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.font = '900 28px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.fillStyle = '#151515';
      ctx.fillText('📖  اسم الكورس:', pillX + pillW - 40, pill1Y + 47);

      ctx.font = '700 28px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.fillStyle = '#52525B';
      const courseTitleText = accessCode.courseTitle || 'جميع كورسات المنصة';
      ctx.fillText(courseTitleText, pillX + pillW - 250, pill1Y + 47);

      // 6. Teacher Pill (اسم المدرس)
      const pill2Y = 370;
      ctx.save();
      ctx.fillStyle = '#F3F4F6';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.04)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      ctx.roundRect(pillX, pill2Y, pillW, pillH, 36);
      ctx.fill();
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // Teacher Pill Text
      ctx.font = '900 28px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.fillStyle = '#151515';
      ctx.fillText('🎓  اسم المدرس:', pillX + pillW - 40, pill2Y + 47);

      ctx.font = '700 28px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.fillStyle = '#52525B';
      const teacherNameText = accessCode.teacherName || 'إدارة منصة المتفلسفة ';
      ctx.fillText(teacherNameText, pillX + pillW - 250, pill2Y + 47);

      // 7. Brand Red Dashed Subscription Box
      const goldBoxW = 900;
      const goldBoxH = 210;
      const goldBoxX = 800 - goldBoxW / 2;
      const goldBoxY = 470;

      ctx.save();
      ctx.fillStyle = '#F3F4F6';
      ctx.beginPath();
      ctx.roundRect(goldBoxX, goldBoxY, goldBoxW, goldBoxH, 28);
      ctx.fill();

      // Dashed Border
      ctx.strokeStyle = '#E31B23';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      ctx.stroke();
      ctx.restore();

      // Header inside Box: "🔒 كود الاشتراك:"
      ctx.font = '900 32px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.fillStyle = '#151515';
      ctx.textAlign = 'right';
      ctx.fillText('🔒  كود الاشتراك:', goldBoxX + goldBoxW - 45, goldBoxY + 52);

      // Inner Dashed Box for Code Value
      const innerCodeW = 820;
      const innerCodeH = 110;
      const innerCodeX = 800 - innerCodeW / 2;
      const innerCodeY = goldBoxY + 75;

      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(innerCodeX, innerCodeY, innerCodeW, innerCodeH, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(227, 27, 35, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.restore();

      // Code string in large monospace font
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.font = '900 48px "Courier New", monospace, sans-serif';
      ctx.fillStyle = '#E31B23';
      ctx.fillText(accessCode.code, 800, innerCodeY + 72);

      // 8. Footer with URL and instructions
      const footerY = 745;
      ctx.save();
      const accentLineGrad = ctx.createLinearGradient(400, footerY - 25, 1200, footerY - 25);
      accentLineGrad.addColorStop(0, 'rgba(227, 27, 35, 0)');
      accentLineGrad.addColorStop(0.5, 'rgba(227, 27, 35, 0.45)');
      accentLineGrad.addColorStop(1, 'rgba(227, 27, 35, 0)');
      ctx.strokeStyle = accentLineGrad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(350, footerY - 20);
      ctx.lineTo(1250, footerY - 20);
      ctx.stroke();
      ctx.restore();

      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.font = '700 24px "Cairo", "Tajawal", "Segoe UI", sans-serif';
      ctx.fillStyle = '#151515';
      ctx.fillText('🌐 motafalsifa.vercel.app • ادخل الكود في المنصة لتفعيل اشتراكك فوراً', 800, footerY + 15);

      // Convert canvas to downloadable PNG
      const dataUrl = canvas.toDataURL('image/png', 1.0);
      const link = document.createElement('a');
      link.download = `كارت-اشتراك-قلب-العلم-${accessCode.code}.png`;
      link.href = dataUrl;
      link.click();
    } catch (e) {
      console.error('Failed to export card image:', e);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex flex-col items-center">
      {/* Visual Rendered Card matching user's exact uploaded design */}
      <div
        ref={cardRef}
        className="w-full max-w-2xl bg-[#F3F4F6] dark:bg-[#0D0D0F] p-5 sm:p-8 rounded-[40px] shadow-xl border border-[#E4E4E7] dark:border-[#27272A] relative overflow-hidden select-none transition-all duration-300 hover:shadow-2xl"
        dir="rtl"
      >
        {/* Subtle ambient dots */}
        <div className="absolute top-6 right-6 w-3 h-3 rounded-full bg-[#E31B23]/20 blur-[1px]" />
        <div className="absolute top-16 right-12 w-2 h-2 rounded-full bg-[#151515]/10 dark:bg-white/10" />
        <div className="absolute bottom-16 right-10 w-2.5 h-2.5 rounded-full bg-[#E31B23]/20" />
        <div className="absolute top-12 left-8 w-3.5 h-3.5 rounded-full bg-[#151515]/10 dark:bg-white/10" />
        <div className="absolute bottom-12 left-12 w-3 h-3 rounded-full bg-[#E31B23]/20" />

        {/* Inner Card */}
        <div className="bg-[#FFFFFF] dark:bg-[#16161A] border border-[#E4E4E7] dark:border-[#27272A] rounded-[32px] p-6 sm:p-8 shadow-sm flex flex-col items-center space-y-5 relative">
          
          {/* Top Brand Emblem */}
          <div className="relative flex items-center justify-center">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#E31B23] p-0.5 shadow-lg shadow-[#E31B23]/25 flex items-center justify-center">
              <div className="w-full h-full bg-[#FFFFFF] rounded-[14px] flex flex-col items-center justify-center p-2 text-[#E31B23] relative overflow-hidden">
                <svg
                  viewBox="0 0 24 24"
                  className="w-8 h-8 sm:w-10 sm:h-10 text-[#E31B23] fill-[#E31B23]/10"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-5 h-5 rounded-full border border-[#E31B23]/50 border-dashed animate-spin" style={{ animationDuration: '10s' }} />
                </div>
              </div>
            </div>
          </div>

          {/* Card Title */}
          <h2 className="text-xl sm:text-2xl font-black text-[#151515] dark:text-[#FFFFFF] text-center tracking-tight">
            كارت اشتراك - المتفلسفة 
          </h2>

          {/* Fields Stack */}
          <div className="w-full space-y-3">
            {/* Field 1: Course Name */}
            <div className="w-full bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-[#27272A] rounded-full px-5 py-3 shadow-xs flex items-center justify-between gap-3 text-sm">
              <div className="flex items-center gap-2 text-[#151515] dark:text-[#FFFFFF] font-black shrink-0">
                <BookOpen className="w-4 h-4 text-[#E31B23]" />
                <span>اسم الكورس:</span>
              </div>
              <div className="font-bold text-[#52525B] dark:text-[#A1A1AA] truncate text-left" dir="rtl">
                {accessCode.courseTitle || 'جميع كورسات المنصة'}
              </div>
            </div>

            {/* Field 2: Teacher Name */}
            <div className="w-full bg-[#F3F4F6] dark:bg-[#0D0D0F] border border-[#E4E4E7] dark:border-[#27272A] rounded-full px-5 py-3 shadow-xs flex items-center justify-between gap-3 text-sm">
              <div className="flex items-center gap-2 text-[#151515] dark:text-[#FFFFFF] font-black shrink-0">
                <GraduationCap className="w-4 h-4 text-[#151515] dark:text-[#FFFFFF]" />
                <span>اسم المدرس:</span>
              </div>
              <div className="font-bold text-[#52525B] dark:text-[#A1A1AA] truncate text-left" dir="rtl">
                {accessCode.teacherName || 'إدارة منصة المتفلسفة '}
              </div>
            </div>
          </div>

          {/* Field 3: Brand Red Dashed Code Box */}
          <div className="w-full bg-[#F3F4F6] dark:bg-[#0D0D0F] border-2 border-dashed border-[#E31B23]/75 rounded-3xl p-4 sm:p-5 shadow-xs space-y-3 text-center">
            <div className="flex items-center justify-start gap-2 text-[#151515] dark:text-[#FFFFFF] font-black text-sm sm:text-base">
              <div className="w-6 h-6 rounded-lg bg-[#E31B23]/10 flex items-center justify-center text-[#E31B23]">
                <Lock className="w-3.5 h-3.5" />
              </div>
              <span>كود الاشتراك:</span>
            </div>

            {/* Inner Box with the Code */}
            <div className="w-full bg-[#FFFFFF] dark:bg-[#16161A] border border-dashed border-[#E31B23]/45 rounded-2xl py-3.5 px-4 flex items-center justify-center gap-3">
              <span
                className="font-mono font-black text-xl sm:text-2xl text-[#E31B23] tracking-wider selection:bg-[#E31B23]/15"
                dir="ltr"
              >
                {accessCode.code}
              </span>

              <button
                onClick={handleCopy}
                className="p-1.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E4E4E7] dark:bg-[#27272A] dark:hover:bg-[#E31B23] dark:hover:text-white text-[#151515] dark:text-[#FFFFFF] transition-colors shadow-2xs cursor-pointer"
                title="نسخ كود الاشتراك"
              >
                {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Card Footer */}
          <div className="w-full pt-3 border-t border-[#E4E4E7] dark:border-[#27272A] flex flex-col sm:flex-row items-center justify-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA] font-bold text-center">
            <div className="flex items-center gap-1.5 text-[#151515] dark:text-[#FFFFFF]">
              <Globe className="w-3.5 h-3.5 text-[#E31B23]" />
              <span className="font-sans">motafalsifa.vercel.app</span>
            </div>
            <span className="hidden sm:inline text-[#E31B23]">•</span>
            <span className="text-[#52525B] dark:text-[#A1A1AA]">ادخل الكود في المنصة لتفعيل اشتراكك فوراً</span>
          </div>

          {/* Used Status Badge (if used) */}
          {accessCode.isUsed && (
            <div className="absolute top-4 left-4 bg-[#E31B23] text-white text-[10px] font-black px-3 py-1 rounded-full shadow-sm">
              تم التفعيل مسبقاً
            </div>
          )}
        </div>
      </div>

      {/* Action Controls for this Card */}
      {showActions && (
        <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
          <button
            onClick={handleDownloadAsImage}
            disabled={isExporting}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white font-black text-xs transition-colors shadow-xs cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{isExporting ? 'جاري تجهيز الصورة...' : 'تحميل الكارت كصورة PNG'}</span>
          </button>

          <button
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFFFFF] dark:bg-[#16161A] hover:bg-[#F3F4F6] dark:hover:bg-[#27272A] text-[#151515] dark:text-[#FFFFFF] border border-[#E4E4E7] dark:border-[#27272A] font-black text-xs transition-colors shadow-xs cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'تم نسخ الكود!' : 'نسخ الكود'}</span>
          </button>

          <button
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
