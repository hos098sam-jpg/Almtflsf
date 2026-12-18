/**
 * High-performance browser image compression and safe storage utilities.
 * Automatically compresses course covers, exam questions, and logos to lightweight WebP
 * (typically 40KB - 70KB) using client-side Canvas before saving or uploading,
 * dramatically saving Supabase database storage and egress quota.
 */

export type ImageTypePreset = 'course_cover' | 'exam_question' | 'logo' | 'general' | 'essay';

export interface ImageCompressionOptions {
  preset?: ImageTypePreset;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  targetMaxBytes?: number;
}

const PRESET_CONFIGS: Record<ImageTypePreset, { maxWidth: number; maxHeight: number; quality: number; targetMaxBytes: number }> = {
  course_cover: { maxWidth: 800, maxHeight: 800, quality: 0.75, targetMaxBytes: 70 * 1024 },
  exam_question: { maxWidth: 1000, maxHeight: 1000, quality: 0.75, targetMaxBytes: 75 * 1024 },
  logo: { maxWidth: 500, maxHeight: 500, quality: 0.8, targetMaxBytes: 50 * 1024 },
  general: { maxWidth: 800, maxHeight: 800, quality: 0.75, targetMaxBytes: 70 * 1024 },
  essay: { maxWidth: 1000, maxHeight: 1000, quality: 0.72, targetMaxBytes: 75 * 1024 },
};

/**
 * Loads an image from a File, Blob, or Data URL.
 */
function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Estimates byte size from a data URL string.
 */
export function estimateDataUrlByteSize(dataUrl: string): number {
  if (!dataUrl || !dataUrl.includes(',')) return 0;
  const base64Str = dataUrl.split(',')[1] || '';
  return Math.round((base64Str.length * 3) / 4);
}

/**
 * Core Canvas-based Image Compressor:
 * Resizes proportionally to standard bounds and encodes as WebP (with JPEG fallback)
 * at quality 0.75, iteratively optimizing if needed to reach ~40-70KB.
 */
export async function compressImage(
  input: File | Blob | string,
  options?: ImageCompressionOptions
): Promise<string> {
  if (!input) return '';

  const preset = options?.preset || 'general';
  const cfg = PRESET_CONFIGS[preset] || PRESET_CONFIGS.general;
  const maxWidth = options?.maxWidth || cfg.maxWidth;
  const maxHeight = options?.maxHeight || cfg.maxHeight;
  let quality = typeof options?.quality === 'number' ? options.quality : cfg.quality;
  const targetMaxBytes = options?.targetMaxBytes || cfg.targetMaxBytes;

  // If SVG or direct vector file, retain as Data URL or return as-is
  if (input instanceof File && (input.type.includes('svg') || input.name.endsWith('.svg'))) {
    return readFileAsDataUrl(input);
  }

  try {
    let rawSrc = '';
    if (typeof input === 'string') {
      rawSrc = input;
      // If it's already a tiny WebP data URL under 50KB, return as-is
      if (rawSrc.startsWith('data:image/webp') && rawSrc.length < 70000) {
        return rawSrc;
      }
    } else {
      rawSrc = await readFileAsDataUrl(input);
    }

    if (!rawSrc) return '';

    const img = await loadImageElement(rawSrc);
    let origWidth = img.naturalWidth || img.width;
    let origHeight = img.naturalHeight || img.height;

    if (!origWidth || !origHeight) return rawSrc;

    // Proportional downscaling
    let targetWidth = origWidth;
    let targetHeight = origHeight;

    if (targetWidth > maxWidth || targetHeight > maxHeight) {
      const ratio = Math.min(maxWidth / targetWidth, maxHeight / targetHeight);
      targetWidth = Math.max(1, Math.round(targetWidth * ratio));
      targetHeight = Math.max(1, Math.round(targetHeight * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return rawSrc;

    // Fill white background to prevent dark transparent conversion artifacts
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // Primary compression: WebP with standard quality
    let result = '';
    try {
      result = canvas.toDataURL('image/webp', quality);
      if (!result.startsWith('data:image/webp')) {
        result = canvas.toDataURL('image/jpeg', quality);
      }
    } catch {
      result = canvas.toDataURL('image/jpeg', quality);
    }

    // Iterative pass if image is still above targetMaxBytes (ensures 40KB - 70KB target range)
    let currentBytes = estimateDataUrlByteSize(result);
    if (currentBytes > targetMaxBytes && quality > 0.5) {
      const scaleDownRatio = 0.82;
      const secondWidth = Math.max(1, Math.round(targetWidth * scaleDownRatio));
      const secondHeight = Math.max(1, Math.round(targetHeight * scaleDownRatio));

      const secondCanvas = document.createElement('canvas');
      secondCanvas.width = secondWidth;
      secondCanvas.height = secondHeight;
      const secondCtx = secondCanvas.getContext('2d');
      if (secondCtx) {
        secondCtx.fillStyle = '#FFFFFF';
        secondCtx.fillRect(0, 0, secondWidth, secondHeight);
        secondCtx.drawImage(canvas, 0, 0, secondWidth, secondHeight);
        const secondQuality = Math.max(0.55, quality - 0.12);
        try {
          const secondResult = secondCanvas.toDataURL('image/webp', secondQuality);
          if (secondResult.startsWith('data:image/webp')) {
            result = secondResult;
          }
        } catch {}
      }
    }

    return result || rawSrc;
  } catch (err) {
    console.warn('[ImageCompressor] Fallback to raw data:', err);
    if (typeof input === 'string') return input;
    try {
      return await readFileAsDataUrl(input);
    } catch {
      return '';
    }
  }
}

/**
 * Backward-compatible helper for File objects.
 * Automatically compresses to WebP with maxDimension constraint and ~40-70KB target size.
 */
export async function compressImageFile(
  file: File,
  maxDimension: number = 800,
  quality: number = 0.75
): Promise<string> {
  const preset: ImageTypePreset = maxDimension <= 500 ? 'logo' : maxDimension <= 800 ? 'course_cover' : 'exam_question';
  return compressImage(file, {
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    quality,
    preset,
  });
}

/**
 * Backward-compatible helper for Base64 Data URL strings.
 */
export async function compressBase64Image(
  dataUrl: string,
  maxDimension: number = 800,
  quality: number = 0.75
): Promise<string> {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) {
    return dataUrl;
  }
  // If already WebP and lightweight, no recompression needed
  if (dataUrl.startsWith('data:image/webp') && dataUrl.length < 75000) {
    return dataUrl;
  }
  return compressImage(dataUrl, {
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    quality,
  });
}

/**
 * Specialized compressor for Course Covers (max 800px, WebP, ~40-60KB).
 */
export async function compressCourseCover(input: File | Blob | string): Promise<string> {
  return compressImage(input, { preset: 'course_cover' });
}

/**
 * Specialized compressor for Exam Question Images & Options (max 1000px, WebP, ~50-70KB).
 */
export async function compressQuestionImage(input: File | Blob | string): Promise<string> {
  return compressImage(input, { preset: 'exam_question' });
}

/**
 * Specialized compressor for Platform Logos and Badges (max 500px, WebP, ~30-50KB).
 */
export async function compressPlatformLogo(input: File | Blob | string): Promise<string> {
  return compressImage(input, { preset: 'logo' });
}

/**
 * Safely saves data to localStorage, catching QuotaExceededError
 * and cleaning expired or transient keys if necessary.
 */
export function safeSetLocalStorage(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e: any) {
    const isQuotaError =
      e &&
      (e.name === 'QuotaExceededError' ||
        e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        e.code === 22 ||
        e.code === 1014 ||
        String(e.message || '').includes('quota'));

    if (isQuotaError) {
      console.warn(`⚠️ [LocalStorage] مساحة التخزين ممتلئة عند حفظ ${key}. جاري تنظيف الملفات المؤقتة القديمة...`);
      try {
        const nonEssentialKeys = [
          'al_motafalsifa_cached_logs',
          'al_motafalsifa_temp_draft',
          'al_motafalsifa_notifications_cache',
          'al_motafalsifa_exams_store',
        ];
        nonEssentialKeys.forEach((k) => {
          if (k !== key) {
            try { localStorage.removeItem(k); } catch {}
          }
        });

        localStorage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    }

    console.warn(`LocalStorage write error for ${key}:`, e);
    return false;
  }
}

/**
 * Compresses an image file to WebP (40-70KB) and uploads it to /api/storage/upload-image.
 * Gracefully falls back to the compressed DataURL if offline or storage bucket is unconfigured.
 */
export async function uploadOptimizedImage(
  file: File,
  folder: string = 'general',
  maxDimension: number = 800,
  quality: number = 0.75,
  authHeaders?: Record<string, string>
): Promise<string> {
  const preset: ImageTypePreset =
    folder.includes('cover') ? 'course_cover' : folder.includes('exam') ? 'exam_question' : 'general';
  const compressed = await compressImage(file, {
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    quality,
    preset,
  });

  if (!compressed || !compressed.startsWith('data:image/')) {
    return compressed;
  }

  try {
    const res = await fetch('/api/storage/upload-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authHeaders || {}),
      },
      body: JSON.stringify({ dataUrl: compressed, folder }),
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.success && data?.url) {
        return data.url;
      }
    }
  } catch {
    // Fallback gracefully to compressed WebP base64 data URL
  }
  return compressed;
}
