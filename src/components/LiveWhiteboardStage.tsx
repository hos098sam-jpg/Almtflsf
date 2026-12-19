import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Eraser,
  FileImage,
  FileText,
  FolderOpen,
  Highlighter,
  Minus,
  Moon,
  PenTool,
  RotateCcw,
  Square,
  Sun,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
  AlignJustify,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch {}

export type BoardTemplate = 'light' | 'dark' | 'lined' | 'file';

export type BoardTool =
  | 'pen'
  | 'highlighter'
  | 'text'
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'eraser';

export interface StudioFileItem {
  id: string;
  title: string;
  type: 'pdf' | 'image';
  url: string;
  fileSize?: string;
  isLocal?: boolean;
}

interface BoardElement {
  id: string;
  kind: 'pen' | 'highlighter' | 'rect' | 'circle' | 'line' | 'arrow' | 'text';
  color: string;
  strokeWidth: number;
  points: number[]; // normalized [0..1]
  text?: string;
}

export interface LiveWhiteboardStageProps {
  stageCaptureRef: React.RefObject<HTMLDivElement | null>;
  activeFile: StudioFileItem | null;
  imageFiles: StudioFileItem[];
  onSelectFile: (file: StudioFileItem) => void;
  onOpenFilesPanel: () => void;
  onQuickOpenLocalFiles: () => void;
  template: BoardTemplate;
  onTemplateChange: (next: BoardTemplate) => void;
  pdfPage: number;
  onPdfPageChange: (page: number) => void;
  screenSharing: boolean;
  onCaptureCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

const PEN_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#E31B23', label: 'أحمر' },
  { hex: '#151515', label: 'أسود' },
  { hex: '#FFFFFF', label: 'أبيض' },
  { hex: '#FACC15', label: 'أصفر' },
];

const STROKE_SIZES = [
  { value: 2, label: 'رفيع' },
  { value: 4, label: 'متوسط' },
  { value: 7, label: 'سميك' },
  { value: 11, label: 'عريض' },
];

function drawElement(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  width: number,
  height: number
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.kind === 'text') {
    const content = el.text || '';
    if (!content.trim() || el.points.length < 2) {
      ctx.restore();
      return;
    }
    const x = el.points[0] * width;
    const y = el.points[1] * height;
    const fontSize = Math.max(16, 14 + el.strokeWidth * 2.5);
    ctx.fillStyle = el.color;
    ctx.font = `700 ${fontSize}px "Cairo", "Tajawal", system-ui, sans-serif`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lines = content.split('\n');
    const lineHeight = fontSize * 1.4;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, x, y + idx * lineHeight);
    });
    ctx.restore();
    return;
  }

  if (!el.points || el.points.length < 4) {
    ctx.restore();
    return;
  }

  ctx.strokeStyle = el.color;
  ctx.lineWidth = el.strokeWidth;

  if (el.kind === 'highlighter') {
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = el.strokeWidth * 4.2;
  }

  if (el.kind === 'rect') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
  } else if (el.kind === 'circle') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    const rx = Math.max(1, Math.abs(x2 - x1) / 2);
    const ry = Math.max(1, Math.abs(y2 - y1) / 2);
    ctx.beginPath();
    ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (el.kind === 'line') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (el.kind === 'arrow') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(12, el.strokeWidth * 3.5);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  } else {
    // Smooth quadratic curve interpolation for responsive pen/highlighter
    ctx.beginPath();
    const p = el.points;
    ctx.moveTo(p[0] * width, p[1] * height);
    if (p.length === 4) {
      ctx.lineTo(p[2] * width, p[3] * height);
    } else {
      for (let i = 2; i < p.length - 2; i += 2) {
        const cx = p[i] * width;
        const cy = p[i + 1] * height;
        const nx = p[i + 2] * width;
        const ny = p[i + 3] * height;
        ctx.quadraticCurveTo(cx, cy, (cx + nx) / 2, (cy + ny) / 2);
      }
      ctx.lineTo(p[p.length - 2] * width, p[p.length - 1] * height);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function hitTestElement(el: BoardElement, nx: number, ny: number, width: number, height: number): boolean {
  const px = nx * width;
  const py = ny * height;
  const threshold = Math.max(16, el.strokeWidth * 2.5);

  if (el.kind === 'text') {
    const tx = el.points[0] * width;
    const ty = el.points[1] * height;
    const fontSize = Math.max(16, 14 + el.strokeWidth * 2.5);
    const lines = (el.text || '').split('\n');
    const maxChars = Math.max(1, ...lines.map((l) => l.length));
    const boxW = maxChars * fontSize * 0.72 + 20;
    const boxH = lines.length * fontSize * 1.4 + 12;
    return px <= tx + 10 && px >= tx - boxW && py >= ty - 10 && py <= ty + boxH;
  }

  if (el.kind === 'rect') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const nearV = (Math.abs(px - minX) < threshold || Math.abs(px - maxX) < threshold) && py >= minY - threshold && py <= maxY + threshold;
    const nearH = (Math.abs(py - minY) < threshold || Math.abs(py - maxY) < threshold) && px >= minX - threshold && px <= maxX + threshold;
    return nearV || nearH;
  }

  if (el.kind === 'circle') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(8, Math.abs(x2 - x1) / 2);
    const ry = Math.max(8, Math.abs(y2 - y1) / 2);
    const normDist = Math.hypot((px - cx) / rx, (py - cy) / ry);
    return Math.abs(normDist - 1) * Math.min(rx, ry) < threshold + 6;
  }

  if (el.kind === 'line' || el.kind === 'arrow') {
    const x1 = el.points[0] * width;
    const y1 = el.points[1] * height;
    const x2 = el.points[el.points.length - 2] * width;
    const y2 = el.points[el.points.length - 1] * height;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)) < threshold;
  }

  for (let i = 0; i < el.points.length; i += 2) {
    const dx = el.points[i] * width - px;
    const dy = el.points[i + 1] * height - py;
    if (dx * dx + dy * dy <= threshold * threshold) return true;
  }
  return false;
}

export const LiveWhiteboardStage: React.FC<LiveWhiteboardStageProps> = ({
  stageCaptureRef,
  activeFile,
  imageFiles,
  onSelectFile,
  onOpenFilesPanel,
  onQuickOpenLocalFiles,
  template,
  onTemplateChange,
  pdfPage,
  onPdfPageChange,
  screenSharing,
  onCaptureCanvasReady,
}) => {
  const [tool, setTool] = useState<BoardTool>('pen');
  const [color, setColor] = useState<string>('#E31B23');
  const [strokeWidth, setStrokeWidth] = useState<number>(4);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [pdfTotalPages, setPdfTotalPages] = useState<number>(1);
  const [pdfLoading, setPdfLoading] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState<string>('1');
  const [pendingText, setPendingText] = useState<{ x: number; y: number; value: string } | null>(null);
  const [imgBaseSize, setImgBaseSize] = useState<{ w: number; h: number } | null>(null);

  // Strictly local per-page annotations (zero Supabase / HTTP traffic for instant Agora video sync)
  const pagesRef = useRef<Map<string, BoardElement[]>>(new Map());
  const historyRef = useRef<Map<string, BoardElement[][]>>(new Map());
  const [, setVersion] = useState<number>(0);

  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const slideImgRef = useRef<HTMLImageElement>(null);
  const compositeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocCacheRef = useRef<{ url: string; doc: any } | null>(null);
  const pdfRenderTaskRef = useRef<any>(null);
  const isDrawingRef = useRef<boolean>(false);
  const activeElementRef = useRef<BoardElement | null>(null);
  const eraseSnapshotTakenRef = useRef<boolean>(false);
  const canvasCssSizeRef = useRef<{ w: number; h: number }>({ w: 1280, h: 720 });
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const templateRef = useRef<BoardTemplate>(template);
  templateRef.current = template;
  const activeFileRef = useRef<StudioFileItem | null>(activeFile);
  activeFileRef.current = activeFile;

  const isFileReady = template === 'file' && Boolean(activeFile);
  const pageKey =
    template === 'file' && activeFile
      ? `file_${activeFile.id}_${activeFile.type === 'pdf' ? pdfPage : 1}`
      : `board_${template}`;
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;

  useEffect(() => {
    setPageInput(String(pdfPage));
  }, [pdfPage]);

  useEffect(() => {
    setZoomLevel(1);
    setPendingText(null);
    setImgBaseSize(null);
  }, [activeFile?.id, template]);

  // Composite live whiteboard/PDF/image + annotations into an offscreen 1280x720 canvas
  // so Agora can broadcast the stage automatically on all devices (no screen-share popup needed).
  useEffect(() => {
    if (!onCaptureCanvasReady) return;
    const out = document.createElement('canvas');
    out.width = 1280;
    out.height = 720;
    compositeCanvasRef.current = out;
    const outCtx = out.getContext('2d');

    const drawFrame = () => {
      if (!outCtx) return;
      const W = out.width;
      const H = out.height;
      const curTemplate = templateRef.current;
      const curFile = activeFileRef.current;

      // 1. Background template
      if (curTemplate === 'dark') {
        outCtx.fillStyle = '#151515';
        outCtx.fillRect(0, 0, W, H);
      } else if (curTemplate === 'lined') {
        outCtx.fillStyle = '#FFFFFF';
        outCtx.fillRect(0, 0, W, H);
        outCtx.strokeStyle = '#E4E4E7';
        outCtx.lineWidth = 1.5;
        for (let y = 44; y < H; y += 44) {
          outCtx.beginPath();
          outCtx.moveTo(0, y);
          outCtx.lineTo(W, y);
          outCtx.stroke();
        }
        outCtx.strokeStyle = 'rgba(227, 27, 35, 0.30)';
        outCtx.lineWidth = 2;
        outCtx.beginPath();
        outCtx.moveTo(W - 64, 0);
        outCtx.lineTo(W - 64, H);
        outCtx.stroke();
      } else if (curTemplate === 'file') {
        outCtx.fillStyle = '#0D0D0F';
        outCtx.fillRect(0, 0, W, H);
      } else {
        outCtx.fillStyle = '#FFFFFF';
        outCtx.fillRect(0, 0, W, H);
      }

      // Compute content draw rectangle (preserving aspect ratio)
      const annotCanvas = canvasRef.current;
      let drawX = 0;
      let drawY = 0;
      let drawW = W;
      let drawH = H;

      if (curTemplate === 'file' && curFile) {
        if (curFile.type === 'pdf' && pdfCanvasRef.current && pdfCanvasRef.current.width > 0 && pdfCanvasRef.current.height > 0) {
          const pc = pdfCanvasRef.current;
          const scale = Math.min(W / pc.width, H / pc.height);
          drawW = pc.width * scale;
          drawH = pc.height * scale;
          drawX = (W - drawW) / 2;
          drawY = (H - drawH) / 2;
          outCtx.fillStyle = '#FFFFFF';
          outCtx.fillRect(drawX, drawY, drawW, drawH);
          try {
            outCtx.drawImage(pc, drawX, drawY, drawW, drawH);
          } catch {}
        } else if (curFile.type === 'image' && slideImgRef.current && slideImgRef.current.complete && slideImgRef.current.naturalWidth > 0) {
          const img = slideImgRef.current;
          const scale = Math.min(W / img.naturalWidth, H / img.naturalHeight);
          drawW = img.naturalWidth * scale;
          drawH = img.naturalHeight * scale;
          drawX = (W - drawW) / 2;
          drawY = (H - drawH) / 2;
          try {
            outCtx.drawImage(img, drawX, drawY, drawW, drawH);
          } catch {}
        } else {
          // Friendly dark board placeholder when no file is selected yet
          outCtx.fillStyle = '#FFFFFF';
          outCtx.font = 'bold 28px "Cairo", "Tajawal", system-ui, sans-serif';
          outCtx.textAlign = 'center';
          outCtx.textBaseline = 'middle';
          outCtx.fillText('المعلمة تقوم بتجهيز ملف الشرح...', W / 2, H / 2);
        }
      }

      // 2. Annotation layer directly on top in exact alignment
      if (annotCanvas && annotCanvas.width > 0 && annotCanvas.height > 0) {
        try {
          if (curTemplate === 'file') {
            outCtx.drawImage(annotCanvas, drawX, drawY, drawW, drawH);
          } else {
            const scale = Math.min(W / annotCanvas.width, H / annotCanvas.height);
            const aw = annotCanvas.width * scale;
            const ah = annotCanvas.height * scale;
            const ax = (W - aw) / 2;
            const ay = (H - ah) / 2;
            outCtx.drawImage(annotCanvas, ax, ay, aw, ah);
          }
        } catch {}
      }
    };

    drawFrame();
    const timer = window.setInterval(drawFrame, 66);
    onCaptureCanvasReady(out);

    return () => {
      window.clearInterval(timer);
      onCaptureCanvasReady(null);
      compositeCanvasRef.current = null;
    };
  }, [onCaptureCanvasReady]);

  const getPageElements = useCallback((key: string = pageKeyRef.current): BoardElement[] => {
    return pagesRef.current.get(key) || [];
  }, []);

  const pushHistory = useCallback((key: string = pageKeyRef.current) => {
    const current = pagesRef.current.get(key) || [];
    const stack = historyRef.current.get(key) || [];
    stack.push(current.map((el) => ({ ...el, points: [...el.points] })));
    if (stack.length > 40) stack.shift();
    historyRef.current.set(key, stack);
  }, []);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h } = canvasCssSizeRef.current;
    const dpr = canvas.width / Math.max(1, w);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const items = pagesRef.current.get(pageKeyRef.current) || [];
    for (const el of items) {
      drawElement(ctx, el, w, h);
    }
  }, []);

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const surface = surfaceRef.current;
    if (!canvas || !surface) return;
    const rect = surface.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width));
    const h = Math.max(200, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    canvasCssSizeRef.current = { w, h };
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      redrawCanvas();
    }
  }, [redrawCanvas]);

  useEffect(() => {
    syncCanvasSize();
    redrawCanvas();
    const surface = surfaceRef.current;
    if (!surface || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncCanvasSize();
    });
    ro.observe(surface);
    return () => ro.disconnect();
  }, [pageKey, isFileReady, activeFile?.type, zoomLevel, syncCanvasSize, redrawCanvas]);

  // Cached PDF.js renderer (loads document once per URL for instant page flipping)
  useEffect(() => {
    if (!isFileReady || activeFile?.type !== 'pdf' || !activeFile.url) {
      setPdfLoading(false);
      setPdfError(null);
      return;
    }

    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);

    (async () => {
      try {
        let doc = pdfDocCacheRef.current?.url === activeFile.url ? pdfDocCacheRef.current.doc : null;
        if (!doc) {
          if (pdfDocCacheRef.current?.doc) {
            try {
              pdfDocCacheRef.current.doc.destroy?.();
            } catch {}
          }
          const task = pdfjsLib.getDocument({ url: activeFile.url });
          doc = await task.promise;
          if (cancelled) {
            try {
              doc.destroy?.();
            } catch {}
            return;
          }
          pdfDocCacheRef.current = { url: activeFile.url, doc };
        }

        const total = doc.numPages || 1;
        setPdfTotalPages(total);
        const safePage = Math.max(1, Math.min(total, pdfPage));
        if (safePage !== pdfPage) {
          onPdfPageChange(safePage);
          return;
        }

        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const pdfCanvas = pdfCanvasRef.current;
        if (!pdfCanvas) return;

        if (pdfRenderTaskRef.current) {
          try {
            pdfRenderTaskRef.current.cancel();
          } catch {}
        }

        const stageEl = stageCaptureRef.current;
        const availW = Math.max(360, (stageEl?.clientWidth || 1024) - 48);
        const availH = Math.max(320, (stageEl?.clientHeight || 640) - 88);
        const baseVp = page.getViewport({ scale: 1 });
        const fitScale = Math.min(availW / baseVp.width, availH / baseVp.height, 2.2);
        const cssVp = page.getViewport({ scale: Math.max(0.4, fitScale * zoomLevel) });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const renderVp = page.getViewport({ scale: Math.max(0.4, fitScale * zoomLevel) * dpr });

        pdfCanvas.width = Math.round(renderVp.width);
        pdfCanvas.height = Math.round(renderVp.height);
        pdfCanvas.style.width = `${Math.round(cssVp.width)}px`;
        pdfCanvas.style.height = `${Math.round(cssVp.height)}px`;

        const ctx = pdfCanvas.getContext('2d');
        if (!ctx) return;
        const renderTask = page.render({ canvasContext: ctx, viewport: renderVp, canvas: pdfCanvas });
        pdfRenderTaskRef.current = renderTask;
        await renderTask.promise;
        if (cancelled) return;

        setPdfLoading(false);
        requestAnimationFrame(() => {
          syncCanvasSize();
          redrawCanvas();
        });
      } catch (err: any) {
        if (cancelled || err?.name === 'RenderingCancelledException') return;
        setPdfLoading(false);
        setPdfError('تعذر عرض هذا الملف مباشرة. تأكدي من صلاحيته أو افتحي نسخة PDF من جهازك.');
      }
    })();

    return () => {
      cancelled = true;
      if (pdfRenderTaskRef.current) {
        try {
          pdfRenderTaskRef.current.cancel();
        } catch {}
      }
    };
  }, [isFileReady, activeFile?.type, activeFile?.url, pdfPage, zoomLevel, onPdfPageChange, stageCaptureRef, syncCanvasSize, redrawCanvas]);

  useEffect(() => {
    return () => {
      if (pdfDocCacheRef.current?.doc) {
        try {
          pdfDocCacheRef.current.doc.destroy?.();
        } catch {}
        pdfDocCacheRef.current = null;
      }
    };
  }, []);

  const commitPendingText = useCallback(() => {
    setPendingText((prev) => {
      if (!prev) return null;
      const trimmed = prev.value.trim();
      if (trimmed) {
        const key = pageKeyRef.current;
        pushHistory(key);
        const list = [...(pagesRef.current.get(key) || [])];
        list.push({
          id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'text',
          color,
          strokeWidth,
          points: [prev.x, prev.y],
          text: trimmed,
        });
        pagesRef.current.set(key, list);
        requestAnimationFrame(() => redrawCanvas());
        setVersion((v) => v + 1);
      }
      return null;
    });
  }, [color, strokeWidth, pushHistory, redrawCanvas]);

  useEffect(() => {
    if (pendingText && textInputRef.current) {
      textInputRef.current.focus();
    }
  }, [pendingText]);

  const handleUndo = useCallback(() => {
    const key = pageKeyRef.current;
    const stack = historyRef.current.get(key);
    if (!stack || stack.length === 0) return;
    const prev = stack.pop()!;
    pagesRef.current.set(key, prev);
    redrawCanvas();
    setVersion((v) => v + 1);
  }, [redrawCanvas]);

  const handleClearAll = useCallback(() => {
    const key = pageKeyRef.current;
    const current = pagesRef.current.get(key) || [];
    if (current.length === 0) return;
    pushHistory(key);
    pagesRef.current.set(key, []);
    redrawCanvas();
    setVersion((v) => v + 1);
  }, [pushHistory, redrawCanvas]);

  // Keyboard shortcuts (Ctrl+Z undo, Arrow keys for PDF page navigation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (isFileReady && activeFile?.type === 'pdf') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onPdfPageChange(Math.min(pdfTotalPages, pdfPage + 1));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onPdfPageChange(Math.max(1, pdfPage - 1));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, isFileReady, activeFile?.type, pdfPage, pdfTotalPages, onPdfPageChange]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const eraseAt = (nx: number, ny: number) => {
    const key = pageKeyRef.current;
    const list = pagesRef.current.get(key) || [];
    if (list.length === 0) return;
    const { w, h } = canvasCssSizeRef.current;
    const remaining = list.filter((el) => !hitTestElement(el, nx, ny, w, h));
    if (remaining.length !== list.length) {
      if (!eraseSnapshotTakenRef.current) {
        pushHistory(key);
        eraseSnapshotTakenRef.current = true;
      }
      pagesRef.current.set(key, remaining);
      redrawCanvas();
      setVersion((v) => v + 1);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    if (pendingText) {
      commitPendingText();
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { x, y } = getNormalizedPoint(e);

    if (tool === 'text') {
      setPendingText({ x, y, value: '' });
      return;
    }

    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;

    if (tool === 'eraser') {
      eraseSnapshotTakenRef.current = false;
      eraseAt(x, y);
      return;
    }

    const key = pageKeyRef.current;
    pushHistory(key);
    const el: BoardElement = {
      id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: tool,
      color,
      strokeWidth,
      points: [x, y, x, y],
    };
    activeElementRef.current = el;
    const list = [...getPageElements(key), el];
    pagesRef.current.set(key, list);

    if (tool === 'pen') {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const { w, h } = canvasCssSizeRef.current;
        const dpr = canvas.width / Math.max(1, w);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.save();
        ctx.fillStyle = el.color;
        ctx.beginPath();
        ctx.arc(x * w, y * h, el.strokeWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      redrawCanvas();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const { x, y } = getNormalizedPoint(e);

    if (tool === 'eraser') {
      eraseAt(x, y);
      return;
    }

    const el = activeElementRef.current;
    if (!el) return;

    const isShape = el.kind === 'rect' || el.kind === 'circle' || el.kind === 'line' || el.kind === 'arrow';
    if (isShape) {
      el.points = [el.points[0], el.points[1], x, y];
      redrawCanvas();
      return;
    }

    const prevX = el.points[el.points.length - 2];
    const prevY = el.points[el.points.length - 1];
    const { w, h } = canvasCssSizeRef.current;
    if (Math.hypot((x - prevX) * w, (y - prevY) * h) < 1.2) return;

    el.points.push(x, y);

    if (el.kind === 'pen') {
      // Incremental segment draw for zero-lag stylus/mouse responsiveness
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const dpr = canvas.width / Math.max(1, w);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.save();
        ctx.strokeStyle = el.color;
        ctx.lineWidth = el.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const len = el.points.length;
        ctx.beginPath();
        if (len >= 6) {
          const p0x = el.points[len - 6] * w;
          const p0y = el.points[len - 5] * h;
          const p1x = el.points[len - 4] * w;
          const p1y = el.points[len - 3] * h;
          const p2x = el.points[len - 2] * w;
          const p2y = el.points[len - 1] * h;
          ctx.moveTo((p0x + p1x) / 2, (p0y + p1y) / 2);
          ctx.quadraticCurveTo(p1x, p1y, (p1x + p2x) / 2, (p1y + p2y) / 2);
        } else {
          ctx.moveTo(prevX * w, prevY * h);
          ctx.lineTo(x * w, y * h);
        }
        ctx.stroke();
        ctx.restore();
      }
    } else {
      // Highlighter must redraw to avoid overlapping alpha darkening inside the same stroke
      redrawCanvas();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    eraseSnapshotTakenRef.current = false;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {}
    if (activeElementRef.current?.kind === 'pen') {
      redrawCanvas();
    }
    activeElementRef.current = null;
    setVersion((v) => v + 1);
  };

  const switchTemplate = (next: BoardTemplate) => {
    if (pendingText) commitPendingText();
    onTemplateChange(next);
    if (next === 'dark' && color === '#151515') setColor('#FFFFFF');
    if ((next === 'light' || next === 'lined' || next === 'file') && color === '#FFFFFF') setColor('#151515');
    if (next === 'file' && !activeFile) {
      onOpenFilesPanel();
    }
  };

  const currentImageIdx = activeFile?.type === 'image' ? imageFiles.findIndex((f) => f.id === activeFile.id) : -1;
  const canUndo = (historyRef.current.get(pageKey)?.length || 0) > 0;
  const hasElements = (pagesRef.current.get(pageKey)?.length || 0) > 0;

  const templateBgClass =
    template === 'dark'
      ? 'bg-[#151515]'
      : template === 'lined'
      ? 'bg-[#FFFFFF] bg-[repeating-linear-gradient(to_bottom,transparent_0px,transparent_35px,#E4E4E7_35px,#E4E4E7_36px)]'
      : 'bg-[#FFFFFF]';

  const cursorClass =
    tool === 'text' ? 'cursor-text' : tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair';

  const renderAnnotationCanvas = () => (
    <>
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`absolute inset-0 w-full h-full z-10 touch-none ${cursorClass}`}
      />
      {pendingText && (
        <textarea
          ref={textInputRef}
          dir="rtl"
          rows={1}
          value={pendingText.value}
          onChange={(e) => {
            const val = e.target.value;
            setPendingText((prev) => (prev ? { ...prev, value: val } : null));
          }}
          onBlur={commitPendingText}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitPendingText();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setPendingText(null);
            }
          }}
          placeholder="اكتبي النص..."
          style={{
            right: `${(1 - pendingText.x) * 100}%`,
            top: `${pendingText.y * 100}%`,
            color,
            fontSize: `${Math.max(16, 14 + strokeWidth * 2.5)}px`,
          }}
          className="absolute z-20 min-w-[140px] max-w-[70%] bg-transparent border border-dashed border-[#E31B23] rounded-md px-2 py-0.5 font-bold leading-snug outline-none resize overflow-hidden"
        />
      )}
    </>
  );

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#0D0D0F]">
      {/* Capturable Stage Area (Region Capture crops shared browser tab directly to this element when supported) */}
      <div
        ref={stageCaptureRef}
        className={`flex-1 relative overflow-hidden flex flex-col ${
          screenSharing ? 'ring-2 ring-inset ring-[#E31B23]/80' : ''
        } bg-[#0D0D0F]`}
      >
        {template !== 'file' ? (
          <div ref={surfaceRef} className={`relative flex-1 w-full h-full overflow-hidden ${templateBgClass}`}>
            {template === 'lined' && (
              <div className="pointer-events-none absolute top-0 bottom-0 right-14 w-[2px] bg-[#E31B23]/25" />
            )}
            {renderAnnotationCanvas()}
          </div>
        ) : activeFile ? (
          <div className="flex-1 w-full h-full flex flex-col overflow-hidden bg-[#0D0D0F]">
            <div className="flex-1 w-full overflow-auto flex items-start justify-center p-3 sm:p-5">
              {activeFile.type === 'pdf' ? (
                pdfError ? (
                  <div className="m-auto max-w-md rounded-2xl border border-[#27272A] bg-[#16161A] p-6 text-center space-y-3">
                    <FileText className="w-10 h-10 text-[#E31B23] mx-auto" />
                    <p className="text-sm font-bold text-[#FFFFFF]">{pdfError}</p>
                    <button
                      type="button"
                      onClick={onQuickOpenLocalFiles}
                      className="px-4 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black cursor-pointer"
                    >
                      فتح ملف PDF من الجهاز
                    </button>
                  </div>
                ) : (
                  <div ref={surfaceRef} className="relative inline-block shrink-0 shadow-2xl rounded-lg overflow-hidden bg-[#FFFFFF]">
                    {pdfLoading && (
                      <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0D0D0F]/60 text-[#FFFFFF] text-xs font-bold">
                        جاري عرض صفحة {pdfPage}...
                      </div>
                    )}
                    <canvas ref={pdfCanvasRef} className="block bg-[#FFFFFF]" />
                    {renderAnnotationCanvas()}
                  </div>
                )
              ) : (
                <div ref={surfaceRef} className="relative inline-block shrink-0 shadow-2xl rounded-lg overflow-hidden bg-[#16161A]">
                  <img
                    ref={slideImgRef}
                    src={activeFile.url}
                    alt={activeFile.title}
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      const stageEl = stageCaptureRef.current;
                      const availW = Math.max(320, (stageEl?.clientWidth || 1024) - 48);
                      const availH = Math.max(260, (stageEl?.clientHeight || 640) - 88);
                      const nw = img.naturalWidth || availW;
                      const nh = img.naturalHeight || availH;
                      const scale = Math.min(availW / nw, availH / nh, 1.5);
                      setImgBaseSize({
                        w: Math.max(200, Math.round(nw * scale)),
                        h: Math.max(150, Math.round(nh * scale)),
                      });
                      requestAnimationFrame(() => {
                        syncCanvasSize();
                        redrawCanvas();
                      });
                    }}
                    style={
                      imgBaseSize
                        ? {
                            width: `${Math.round(imgBaseSize.w * zoomLevel)}px`,
                            height: `${Math.round(imgBaseSize.h * zoomLevel)}px`,
                          }
                        : { maxWidth: '100%', maxHeight: 'calc(100vh - 180px)' }
                    }
                    className="block object-contain select-none"
                  />
                  {renderAnnotationCanvas()}
                </div>
              )}
            </div>

            {/* Compact Page & Zoom Navigation Bar */}
            <div className="h-11 shrink-0 bg-[#151515] border-t border-[#27272A] px-3 sm:px-4 flex items-center justify-between gap-3 text-xs text-[#FFFFFF] z-20">
              <div className="flex items-center gap-2 min-w-0">
                {activeFile.type === 'pdf' ? (
                  <FileText className="w-4 h-4 text-[#E31B23] shrink-0" />
                ) : (
                  <FileImage className="w-4 h-4 text-[#E31B23] shrink-0" />
                )}
                <span className="font-bold truncate max-w-[160px] sm:max-w-xs text-[#FFFFFF]">
                  {activeFile.title}
                </span>
              </div>

              {activeFile.type === 'pdf' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pdfPage <= 1}
                    onClick={() => onPdfPageChange(Math.max(1, pdfPage - 1))}
                    className="px-2.5 py-1 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] disabled:opacity-40 text-[#FFFFFF] font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                    title="الصفحة السابقة"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">السابق</span>
                  </button>
                  <div className="flex items-center gap-1 px-1.5 text-[11px] font-bold">
                    <input
                      type="number"
                      min={1}
                      max={pdfTotalPages}
                      value={pageInput}
                      onChange={(e) => setPageInput(e.target.value)}
                      onBlur={() => {
                        const n = parseInt(pageInput, 10);
                        if (Number.isFinite(n)) {
                          const clamped = Math.max(1, Math.min(pdfTotalPages, n));
                          onPdfPageChange(clamped);
                          setPageInput(String(clamped));
                        } else {
                          setPageInput(String(pdfPage));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      className="w-11 text-center py-0.5 rounded-md bg-[#0D0D0F] border border-[#27272A] text-[#FFFFFF] font-mono outline-none focus:border-[#E31B23]"
                    />
                    <span className="text-[#A1A1AA]">/ {pdfTotalPages}</span>
                  </div>
                  <button
                    type="button"
                    disabled={pdfPage >= pdfTotalPages}
                    onClick={() => onPdfPageChange(Math.min(pdfTotalPages, pdfPage + 1))}
                    className="px-2.5 py-1 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] disabled:opacity-40 text-[#FFFFFF] font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                    title="الصفحة التالية"
                  >
                    <span className="hidden sm:inline">التالي</span>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {activeFile.type === 'image' && imageFiles.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentImageIdx <= 0}
                    onClick={() => currentImageIdx > 0 && onSelectFile(imageFiles[currentImageIdx - 1])}
                    className="px-2.5 py-1 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] disabled:opacity-40 text-[#FFFFFF] font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">الشريحة السابقة</span>
                  </button>
                  <span className="text-[11px] font-mono text-[#A1A1AA] px-1">
                    {currentImageIdx + 1} / {imageFiles.length}
                  </span>
                  <button
                    type="button"
                    disabled={currentImageIdx < 0 || currentImageIdx >= imageFiles.length - 1}
                    onClick={() => currentImageIdx < imageFiles.length - 1 && onSelectFile(imageFiles[currentImageIdx + 1])}
                    className="px-2.5 py-1 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] disabled:opacity-40 text-[#FFFFFF] font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span className="hidden sm:inline">الشريحة التالية</span>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                  className="p-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] cursor-pointer"
                  title="تصغير"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel(1)}
                  className="px-1.5 py-0.5 rounded text-[11px] font-mono text-[#A1A1AA] hover:text-[#FFFFFF] cursor-pointer"
                  title="إعادة الحجم الافتراضي"
                >
                  {Math.round(zoomLevel * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
                  className="p-1.5 rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] cursor-pointer"
                  title="تكبير"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4 bg-[#151515]">
            <div className="w-16 h-16 rounded-2xl bg-[#16161A] border border-[#27272A] flex items-center justify-center text-[#E31B23]">
              <FolderOpen className="w-8 h-8" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h3 className="text-base font-black text-[#FFFFFF]">وضع الشرح فوق الملف المفتوح</h3>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                افتحي ملف PDF أو صور شرائح من صندوق الحصة للكتابة والتظليل فوقها مباشرة أثناء البث.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <button
                type="button"
                onClick={onQuickOpenLocalFiles}
                className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B5121B] text-[#FFFFFF] text-xs font-black cursor-pointer transition-colors"
              >
                فتح PDF أو صورة فوراً
              </button>
              <button
                type="button"
                onClick={onOpenFilesPanel}
                className="px-4 py-2.5 rounded-xl bg-[#27272A] hover:bg-[#3F3F46] text-[#FFFFFF] text-xs font-bold cursor-pointer transition-colors"
              >
                عرض صندوق الحصة 📂
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Teacher Whiteboard Toolbar */}
      <div className="bg-[#151515] border-t border-[#27272A] px-2.5 sm:px-3 py-2 flex items-center justify-center gap-2 flex-wrap shrink-0 z-30">
        {/* Drawing & Editing Tools */}
        <div className="flex items-center gap-0.5 bg-[#0D0D0F] p-1 rounded-xl border border-[#27272A]">
          {(
            [
              { id: 'pen', label: 'قلم', icon: PenTool },
              { id: 'highlighter', label: 'تظليل', icon: Highlighter },
              { id: 'text', label: 'نص', icon: Type },
              { id: 'rect', label: 'مستطيل', icon: Square },
              { id: 'circle', label: 'دائرة', icon: Circle },
              { id: 'line', label: 'خط', icon: Minus },
              { id: 'arrow', label: 'سهم', icon: ArrowUpRight },
              { id: 'eraser', label: 'ممحاة', icon: Eraser },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (pendingText) commitPendingText();
                  setTool(item.id);
                }}
                title={item.label}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#E31B23] text-[#FFFFFF]'
                    : 'text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#27272A]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* 4 Required Pen Colors */}
        <div className="flex items-center gap-1.5 bg-[#0D0D0F] px-2 py-1.5 rounded-xl border border-[#27272A]">
          {PEN_COLORS.map((c) => {
            const selected = color.toUpperCase() === c.hex.toUpperCase();
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => {
                  setColor(c.hex);
                  if (tool === 'eraser') setTool('pen');
                }}
                title={c.label}
                style={{ backgroundColor: c.hex }}
                className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                  selected ? 'scale-120 border-[#E31B23] ring-2 ring-[#FFFFFF]/60' : 'border-[#52525B] hover:scale-110'
                }`}
              />
            );
          })}
        </div>

        {/* Stroke Width */}
        <select
          value={strokeWidth}
          onChange={(e) => setStrokeWidth(Number(e.target.value))}
          title="سُمك الخط"
          className="bg-[#0D0D0F] border border-[#27272A] rounded-xl px-2 py-1.5 text-[11px] font-bold text-[#FFFFFF] outline-none focus:border-[#E31B23] cursor-pointer"
        >
          {STROKE_SIZES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        {/* 4 Background Templates */}
        <div className="flex items-center gap-0.5 bg-[#0D0D0F] p-1 rounded-xl border border-[#27272A]">
          {(
            [
              { id: 'light', label: 'أبيض', icon: Sun },
              { id: 'dark', label: 'غامق', icon: Moon },
              { id: 'lined', label: 'مسطّرة', icon: AlignJustify },
              { id: 'file', label: 'فوق الملف', icon: FileText },
            ] as const
          ).map((tpl) => {
            const Icon = tpl.icon;
            const active = template === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => switchTemplate(tpl.id)}
                title={tpl.label}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#FFFFFF] text-[#151515]'
                    : 'text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#27272A]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{tpl.label}</span>
              </button>
            );
          })}
        </div>

        {/* Undo & Clear All */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={handleUndo}
            title="تراجع (Ctrl+Z)"
            className="px-2.5 py-1.5 rounded-xl bg-[#27272A] hover:bg-[#3F3F46] disabled:opacity-40 text-[#FFFFFF] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">تراجع</span>
          </button>
          <button
            type="button"
            disabled={!hasElements}
            onClick={handleClearAll}
            title="مسح الكل"
            className="px-2.5 py-1.5 rounded-xl bg-[#E31B23]/15 hover:bg-[#E31B23] disabled:opacity-40 text-[#FFFFFF] border border-[#E31B23]/40 text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>مسح الكل</span>
          </button>
        </div>
      </div>
    </div>
  );
};
