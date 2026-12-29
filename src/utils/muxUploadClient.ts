/**
 * Mux Video Direct Uploader Client
 * Directly uploads videos from browser to dashboard.mux.com with zero client tokens or secrets.
 * Mux credentials remain 100% secure on the server.
 */
import { getClientAuthHeaders, getClientAuthToken, getFallbackAlternateToken } from './authToken';

export interface MuxUploadProgress {
  percentage: number;
  uploadedMB: string;
  totalMB: string;
  speedMBps: string;
  statusText: string;
}

export interface MuxUploadResult {
  success: boolean;
  videoUrl: string;
  rawDownloadUrl: string;
  fileName: string;
  fileSizeBytes: number;
  durationFormatted: string;
  assetId?: string;
  playbackId?: string;
}

/**
 * Uploads a video directly to Mux using server-issued presigned upload URL
 */
export async function uploadVideoDirectlyToMux(
  file: File,
  videoTitle: string,
  courseId: string,
  onProgress?: (prog: MuxUploadProgress) => void,
  signal?: AbortSignal
): Promise<MuxUploadResult> {
  const totalBytes = file.size;
  const totalMB = (totalBytes / (1024 * 1024)).toFixed(1);
  const startTime = Date.now();

  onProgress?.({
    percentage: 5,
    uploadedMB: '0.0',
    totalMB,
    speedMBps: '0.0',
    statusText: `جاري الاتصال بسيرفر الفيديو (${totalMB} MB)...`,
  });

  // 1. Request presigned upload URL from server
  let initHeaders = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
  let initRes = await fetch('/api/mux/upload/init', {
    method: 'POST',
    headers: initHeaders,
    body: JSON.stringify({
      title: videoTitle || file.name.replace(/\.[^/.]+$/, ''),
      courseId,
      fileName: file.name,
      fileSize: totalBytes,
    }),
    signal,
  });

  if (initRes.status === 401) {
    const currentBearer = String(initHeaders.Authorization || '').replace(/^Bearer\s+/i, '').trim();
    const refreshedToken = await getClientAuthToken(true).catch(() => null);
    const nextToken = refreshedToken && refreshedToken !== currentBearer
      ? refreshedToken
      : await getFallbackAlternateToken(currentBearer).catch(() => null);
    if (nextToken) {
      initHeaders = { ...initHeaders, Authorization: `Bearer ${nextToken}` };
      initRes = await fetch('/api/mux/upload/init', {
        method: 'POST',
        headers: initHeaders,
        body: JSON.stringify({
          title: videoTitle || file.name.replace(/\.[^/.]+$/, ''),
          courseId,
          fileName: file.name,
          fileSize: totalBytes,
        }),
        signal,
      });
    }
  }

  const initData = await initRes.json().catch(() => ({}));
  if (!initRes.ok || !initData?.success || !initData?.uploadUrl) {
    throw new Error(initData?.error || 'فشل الاتصال بسيرفر الفيديو.');
  }

  const uploadUrl: string = initData.uploadUrl;
  const uploadId: string = initData.uploadId;

  // 2. Upload file via XMLHttpRequest for real-time progress
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');

    if (signal) {
      signal.addEventListener('abort', () => {
        xhr.abort();
        reject(new Error('تم إلغاء عملية الرفع.'));
      });
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        const uploadedBytes = e.loaded;
        const elapsedSec = Math.max(0.2, (Date.now() - startTime) / 1000);
        const speed = (uploadedBytes / (1024 * 1024) / elapsedSec).toFixed(1);
        const pct = Math.min(92, Math.max(5, Math.round((uploadedBytes / e.total) * 90)));
        onProgress?.({
          percentage: pct,
          uploadedMB: (uploadedBytes / (1024 * 1024)).toFixed(1),
          totalMB,
          speedMBps: speed,
          statusText: `جاري الرفع إلى سيرفر الفيديو (${(uploadedBytes / (1024 * 1024)).toFixed(1)} / ${totalMB} MB)...`,
        });
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`فشل رفع الفيديو إلى سيرفر الفيديو (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('حدث خطأ في الاتصال أثناء رفع الفيديو.'));
    xhr.onabort = () => reject(new Error('تم إلغاء عملية الرفع.'));

    xhr.send(file);
  });

  // 3. Poll for Mux asset readiness and playback ID
  onProgress?.({
    percentage: 94,
    uploadedMB: totalMB,
    totalMB,
    speedMBps: '0.0',
    statusText: 'تم رفع الفيديو بالكامل! جاري تجهيز رابط البث HLS من سيرفر الفيديو...',
  });

  let playbackUrl = '';
  let playbackId = '';
  let assetId = '';
  let durationSec = 0;

  for (let poll = 0; poll < 60; poll++) {
    if (signal?.aborted) throw new Error('تم إلغاء العملية.');
    await new Promise((r) => setTimeout(r, 2000));

    let statusHeaders = await getClientAuthHeaders();
    let statusRes = await fetch(`/api/mux/upload/${encodeURIComponent(uploadId)}/status?courseId=${encodeURIComponent(courseId)}`, {
      headers: statusHeaders,
      signal,
    });
    if (statusRes.status === 401) {
      const currentBearer = String(statusHeaders.Authorization || '').replace(/^Bearer\s+/i, '').trim();
      const refreshedToken = await getClientAuthToken(true).catch(() => null);
      const nextToken = refreshedToken && refreshedToken !== currentBearer
        ? refreshedToken
        : await getFallbackAlternateToken(currentBearer).catch(() => null);
      if (nextToken) {
        statusHeaders = { ...statusHeaders, Authorization: `Bearer ${nextToken}` };
        statusRes = await fetch(`/api/mux/upload/${encodeURIComponent(uploadId)}/status?courseId=${encodeURIComponent(courseId)}`, {
          headers: statusHeaders,
          signal,
        });
      }
    }

    const statusData = await statusRes.json().catch(() => ({}));
    if (statusData?.success) {
      if (statusData.assetId) assetId = statusData.assetId;
      if (statusData.playbackId && statusData.playbackUrl) {
        playbackId = statusData.playbackId;
        playbackUrl = statusData.playbackUrl;
        break;
      }
    }

    onProgress?.({
      percentage: Math.min(98, 94 + Math.round((poll / 60) * 4)),
      uploadedMB: totalMB,
      totalMB,
      speedMBps: '0.0',
      statusText: 'جاري تشفير الفيديو وإصدار رابط البث بجودات متعددة...',
    });
  }

  if (!playbackUrl) {
    if (playbackId) {
      playbackUrl = `https://stream.mux.com/${playbackId}.m3u8`;
    } else if (assetId) {
      // Check asset directly one more time
      const assetHeaders = await getClientAuthHeaders();
      const assetRes = await fetch(`/api/mux/asset/${encodeURIComponent(assetId)}?courseId=${encodeURIComponent(courseId)}`, {
        headers: assetHeaders,
      });
      const assetData = await assetRes.json().catch(() => ({}));
      if (assetData?.playbackUrl) {
        playbackUrl = assetData.playbackUrl;
        playbackId = assetData.playbackId;
        durationSec = Number(assetData.duration || 0);
      }
    }
  }

  if (!playbackUrl) {
    throw new Error('تم رفع الفيديو إلى سيرفر الفيديو بنجاح، جاري إنهاء المعالجة في الخلفية. يمكنك حفظ الدرس الآن.');
  }

  // Never let an Asset ID masquerade as a Playback ID. Older API responses
  // could include a playable URL while omitting the separate field, so derive
  // it from stream.mux.com when possible and reject an unresolved asset.
  const playbackIdFromUrl = playbackUrl.match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)\.m3u8/i)?.[1] || '';
  playbackId = playbackId || playbackIdFromUrl;
  if (!playbackId || (assetId && playbackId === assetId)) {
    throw new Error('تم رفع الفيديو إلى سيرفر الفيديو، لكن لم يتم إنشاء Playback ID صالح بعد. يرجى الانتظار حتى تكتمل معالجة الفيديو ثم المحاولة مرة أخرى.');
  }

  const elapsedSec = Math.max(0.5, (Date.now() - startTime) / 1000);
  const avgSpeed = (totalBytes / (1024 * 1024) / elapsedSec).toFixed(1);
  const estMinutes =
    durationSec > 0 ? Math.max(1, Math.round(durationSec / 60)) : Math.max(1, Math.round(totalBytes / (1024 * 1024 * 3)));

  onProgress?.({
    percentage: 100,
    uploadedMB: totalMB,
    totalMB,
    speedMBps: avgSpeed,
    statusText: 'تم رفع وتشفير الفيديو على سيرفر الفيديو بنجاح! جاهز للبث المباشر ✅',
  });

  return {
    success: true,
    videoUrl: playbackUrl,
    rawDownloadUrl: playbackUrl,
    fileName: file.name,
    fileSizeBytes: totalBytes,
    durationFormatted: `${estMinutes} دقيقة`,
    assetId,
    playbackId,
  };
}

/**
 * Deletes a video asset from dashboard.mux.com via the backend API
 */
export async function deleteMuxVideoFromServer(params: {
  assetId?: string;
  playbackId?: string;
  videoId?: string;
  url?: string;
  courseId?: string;
}): Promise<{ success: boolean; alreadyDeleted?: boolean; error?: string }> {
  const urlMatch = String(params.url || '').match(/stream\.mux\.com\/([a-zA-Z0-9_-]+)/i);
  const playbackId = String(params.playbackId || urlMatch?.[1] || '').trim();
  const assetId = String(params.assetId || '').trim();
  const videoId = String(params.videoId || '').trim();
  const courseId = String(params.courseId || '').trim();

  if (!assetId && !playbackId && !(courseId && videoId)) {
    return { success: true, alreadyDeleted: true };
  }

  try {
    const headers = await getClientAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/mux/delete', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        assetId: assetId || undefined,
        playbackId: playbackId || undefined,
        videoId: videoId || undefined,
        url: params.url || undefined,
        courseId: courseId || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      return { success: false, error: data?.error || 'تعذر حذف الفيديو من سيرفر الفيديو.' };
    }
    return { success: true, alreadyDeleted: Boolean(data?.alreadyDeleted) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'تعذر الاتصال بالخادم لحذف الفيديو من سيرفر الفيديو.' };
  }
}
