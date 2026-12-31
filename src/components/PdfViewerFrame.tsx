import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch {}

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

interface PdfPageCanvasProps {
  pdfDoc: any;
  pageNumber: number;
  zoom: number;
  containerWidth: number;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  zoom,
  containerWidth,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isVisible, setIsVisible] = useState(pageNumber <= 3);
  const [isRendered, setIsRendered] = useState(false);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || isVisible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible || !pdfDoc) return;
    let cancelled = false;
    let renderTask: any = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const baseVp = page.getViewport({ scale: 1 });
        const targetWidth = Math.max(260, containerWidth - 24);
        const fitScale = Math.min(targetWidth / baseVp.width, 2.2);
        const cssScale = Math.max(0.45, fitScale * zoom);
        const cssVp = page.getViewport({ scale: cssScale });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const renderVp = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.round(renderVp.width);
        canvas.height = Math.round(renderVp.height);
        canvas.style.width = `${Math.round(cssVp.width)}px`;
        canvas.style.height = `${Math.round(cssVp.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        renderTask = page.render({ canvasContext: ctx, viewport: renderVp, canvas });
        await renderTask.promise;
        if (!cancelled) {
          setIsRendered(true);
        }
      } catch {
        // Ignore cancelled render tasks
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel?.();
      } catch {}
    };
  }, [isVisible, pdfDoc, pageNumber, zoom, containerWidth]);

  return (
    <div
      ref={wrapperRef}
      className="relative mx-auto flex flex-col items-center justify-center rounded-xl bg-white shadow-sm border border-slate-200 overflow-hidden min-h-[240px]"
    >
      {!isRendered && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-50/80 text-slate-400 text-xs font-bold gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#E31B23]" />
          <span>صفحة {pageNumber}</span>
        </div>
      )}
      <canvas ref={canvasRef} className="block max-w-full h-auto" />
      <div className="w-full py-1 px-3 bg-slate-50 border-t border-slate-100 text-[10px] font-bold text-slate-400 text-center">
        صفحة {pageNumber}
      </div>
    </div>
  );
};

export const PdfViewerFrame: React.FC<PdfViewerFrameProps> = ({
  fileUrl,
  title,
  className = 'w-full h-[520px] sm:h-[620px]',
}) => {
  const safeUrl = useMemo(() => getSafePdfHref(fileUrl), [fileUrl]);
  const driveEmbedUrl = useMemo(() => getGoogleDrivePreviewUrl(safeUrl), [safeUrl]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(640);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<'loading' | 'pdfjs' | 'iframe' | 'error'>(() =>
    driveEmbedUrl ? 'iframe' : 'loading'
  );
  const [iframeSrc, setIframeSrc] = useState<string>(() => driveEmbedUrl || '');
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: any = null;

    setZoom(1);
    setErrorText('');
    setNumPages(0);
    setPdfDoc(null);

    if (!safeUrl) {
      setMode('error');
      setErrorText('رابط ملف الـ PDF غير متوفر حالياً.');
      return;
    }

    if (driveEmbedUrl) {
      setIframeSrc(driveEmbedUrl);
      setMode('iframe');
      return;
    }

    setMode('loading');

    (async () => {
      try {
        let task;
        if (safeUrl.startsWith('data:application/pdf')) {
          const bytes = decodeBase64Pdf(safeUrl);
          if (!bytes) throw new Error('تعذر فك تشفير ملف الـ PDF.');
          task = pdfjsLib.getDocument({ data: bytes });
        } else {
          task = pdfjsLib.getDocument({ url: safeUrl });
        }

        loadedDoc = await task.promise;
        if (cancelled) {
          try {
            loadedDoc.destroy?.();
          } catch {}
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages || 1);
        setMode('pdfjs');
      } catch {
        if (cancelled) return;
        // Fallback for non-CORS external HTTPS PDFs via Google Docs viewer or direct embed
        if (/^https:\/\//i.test(safeUrl)) {
          setIframeSrc(
            `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(safeUrl)}`
          );
          setMode('iframe');
        } else if (safeUrl.startsWith('/') || safeUrl.startsWith('blob:')) {
          setIframeSrc(safeUrl);
          setMode('iframe');
        } else {
          setMode('error');
          setErrorText('تعذر عرض المذكرة داخل المتصفح مباشرة. يمكنك فتحها أو تحميلها من الأزرار بالأسفل.');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (loadedDoc) {
        try {
          loadedDoc.destroy?.();
        } catch {}
      }
    };
  }, [safeUrl, driveEmbedUrl]);

  return (
    <div
      ref={containerRef}
      className={`relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-inner flex flex-col ${className}`}
    >
      {mode === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-50 dark:bg-slate-900">
          <Loader2 className="w-8 h-8 animate-spin text-[#E31B23]" />
          <p className="text-xs sm:text-sm font-black text-slate-700 dark:text-slate-200">
            جاري تجهيز وعرض المذكرة...
          </p>
        </div>
      )}

      {mode === 'pdfjs' && pdfDoc && (
        <>
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 shrink-0">
            <span className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#E31B23]" />
              <span>عدد الصفحات: {numPages}</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                title="تصغير"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 px-1.5">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                title="تكبير"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {zoom !== 1 && (
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  title="إعادة ضبط الحجم"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 bg-slate-200/70 dark:bg-slate-950">
            {Array.from({ length: numPages }, (_, idx) => (
              <PdfPageCanvas
                key={idx + 1}
                pdfDoc={pdfDoc}
                pageNumber={idx + 1}
                zoom={zoom}
                containerWidth={containerWidth}
              />
            ))}
          </div>
        </>
      )}

      {mode === 'iframe' && iframeSrc && (
        <iframe
          src={iframeSrc}
          title={title}
          className="w-full h-full border-0 bg-white flex-1"
          allow="fullscreen"
        />
      )}

      {mode === 'error' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center bg-white dark:bg-slate-900">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-[#E31B23] flex items-center justify-center">
            <AlertCircle className="w-7 h-7" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 max-w-md">
            {errorText || 'تعذر فتح الملف داخل الصفحة.'}
          </p>
          {safeUrl && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <a
                href={safeUrl}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-white text-xs font-black flex items-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" />
                <span>فتح بتبويب مستقل</span>
              </a>
              <a
                href={safeUrl}
                download={`${title || 'document'}.pdf`}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5"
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
