import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileText,
  Loader2,
} from 'lucide-react';

interface PdfViewerFrameProps {
  fileUrl: string;
  title: string;
  className?: string;
}

function getSafePdfHref(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|vbscript):/i.test(trimmed)) return '';
  return trimmed;
}

function getGoogleDrivePreviewUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host.includes('drive.google.com')) {
      const fileMatch = u.pathname.match(/\/file\/d\/([^/]+)/);
      const id = fileMatch?.[1] || u.searchParams.get('id');
      if (id) {
        return `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
      }
    }
    if (host.includes('docs.google.com') && u.pathname.includes('/document/d/')) {
      const docMatch = u.pathname.match(/\/document\/d\/([^/]+)/);
      if (docMatch?.[1]) {
        return `https://docs.google.com/document/d/${encodeURIComponent(docMatch[1])}/preview`;
      }
    }
  } catch {}
  return null;
}

function decodeBase64Pdf(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function resolvePublicHttpsUrl(url: string): string | null {
  try {
    const resolved = new URL(url, window.location.origin);
    if (resolved.protocol !== 'https:') return null;
    const host = resolved.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export const PdfViewerFrame: React.FC<PdfViewerFrameProps> = ({
  fileUrl,
  title,
  className = 'w-full h-[520px] sm:h-[620px]',
}) => {
  const safeUrl = useMemo(() => getSafePdfHref(fileUrl), [fileUrl]);
  const driveEmbedUrl = useMemo(() => getGoogleDrivePreviewUrl(safeUrl), [safeUrl]);
  const isAndroid = useMemo(
    () => typeof navigator !== 'undefined' && /\bAndroid\b/i.test(navigator.userAgent || ''),
    []
  );

  const [blobUrl, setBlobUrl] = useState<string>('');
  const [iframeLoading, setIframeLoading] = useState<boolean>(true);
  const [errorText, setErrorText] = useState<string>('');

  useEffect(() => {
    setErrorText('');
    setIframeLoading(true);
    setBlobUrl('');

    if (!safeUrl) {
      setErrorText('رابط ملف الـ PDF غير متوفر حالياً.');
      setIframeLoading(false);
      return;
    }

    if (!safeUrl.startsWith('data:application/pdf')) {
      return;
    }

    const bytes = decodeBase64Pdf(safeUrl);
    if (!bytes) {
      setErrorText('تعذر تجهيز ملف الـ PDF للعرض.');
      setIframeLoading(false);
      return;
    }

    const objectUrl = URL.createObjectURL(
      new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
    );
    setBlobUrl(objectUrl);

    return () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    };
  }, [safeUrl]);

  const openableUrl = blobUrl || safeUrl;

  const iframeSrc = useMemo(() => {
    if (!openableUrl) return '';
    if (driveEmbedUrl) return driveEmbedUrl;
    if (isAndroid) {
      const publicUrl = resolvePublicHttpsUrl(openableUrl);
      if (publicUrl) {
        return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(publicUrl)}`;
      }
      return '';
    }
    return openableUrl;
  }, [openableUrl, driveEmbedUrl, isAndroid]);

  return (
    <div
      className={`relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-inner flex flex-col ${className}`}
    >
      {/* Top Quick Bar for opening original file directly as-is */}
      {openableUrl && !errorText && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <span className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5 truncate">
            <FileText className="w-4 h-4 text-[#E31B23] shrink-0" />
            <span className="truncate">{title || 'عرض الملف الأصلي'}</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={openableUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-[#E31B23] hover:bg-[#B5121B] text-white text-[11px] font-black flex items-center gap-1 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>فتح الملف الأصلي مباشرة</span>
            </a>
            <a
              href={openableUrl}
              download={`${title || 'document'}.pdf`}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black flex items-center gap-1 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل</span>
            </a>
          </div>
        </div>
      )}

      {errorText ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center bg-white dark:bg-slate-900">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-[#E31B23] flex items-center justify-center">
            <AlertCircle className="w-7 h-7" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 max-w-md">
            {errorText}
          </p>
        </div>
      ) : iframeSrc ? (
        <div className="relative flex-1 w-full flex flex-col min-h-0 bg-white">
          {iframeLoading && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-50/90 dark:bg-slate-900/90">
              <Loader2 className="w-8 h-8 animate-spin text-[#E31B23]" />
              <p className="text-xs sm:text-sm font-black text-slate-700 dark:text-slate-200">
                جاري فتح الملف الأصلي...
              </p>
            </div>
          )}
          <iframe
            key={iframeSrc}
            src={iframeSrc}
            title={title}
            onLoad={() => setIframeLoading(false)}
            className="w-full h-full border-0 bg-white flex-1"
            allow="fullscreen"
          />
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center bg-white dark:bg-slate-900">
          <div className="w-14 h-14 rounded-2xl bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center">
            <FileText className="w-7 h-7" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 max-w-md">
            اضغط لفتح الملف الأصلي مباشرة بنسخته الكاملة على جهازك دون أي تغيير في الخط أو التنسيق.
          </p>
          {openableUrl && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <a
                href={openableUrl}
                target="_blank"
                rel="noreferrer"
                className="px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
              >
                <ExternalLink className="w-4 h-4" />
                <span>فتح الملف الأصلي الآن</span>
              </a>
              <a
                href={openableUrl}
                download={`${title || 'document'}.pdf`}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span>تحميل الملف</span>
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
