import axios from 'axios';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// Mux credentials must be supplied by the server runtime. Never commit credentials.
const MUX_API_BASE = 'https://api.mux.com/video/v1';

function getMuxAuthHeader(): string {
  const tokenId = process.env.MUX_TOKEN_ID?.trim();
  const tokenSecret = process.env.MUX_TOKEN_SECRET?.trim();
  if (!tokenId || !tokenSecret) {
    throw new Error('إعدادات Mux غير مكتملة: أضف MUX_TOKEN_ID و MUX_TOKEN_SECRET إلى أسرار الخادم.');
  }
  const auth = Buffer.from(`${tokenId}:${tokenSecret}`).toString('base64');
  return `Basic ${auth}`;
}

export interface MuxDirectUploadResult {
  success: boolean;
  uploadId: string;
  uploadUrl: string;
  assetId?: string;
}

export interface MuxAssetInfo {
  id: string;
  status: 'preparing' | 'ready' | 'errored';
  playbackId?: string;
  playbackUrl?: string;
  duration?: number;
  aspectRatio?: string;
  resolutionTier?: string;
}

/**
 * Creates a direct upload URL on Mux for uploading from browser or server
 */
export async function createMuxDirectUpload(title?: string): Promise<MuxDirectUploadResult> {
  const hasSigningKeys = Boolean(process.env.MUX_SIGNING_KEY_ID?.trim() && process.env.MUX_SIGNING_PRIVATE_KEY?.trim());
  const response = await axios.post(
    `${MUX_API_BASE}/uploads`,
    {
      new_asset_settings: {
        playback_policy: [hasSigningKeys ? 'signed' : 'public'],
        passthrough: title ? JSON.stringify({ title }) : undefined,
      },
      cors_origin: '*',
    },
    {
      headers: {
        Authorization: getMuxAuthHeader(),
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    }
  );

  const data = response.data?.data;
  if (!data || !data.id || !data.url) {
    throw new Error('فشل إنشاء جلسة الرفع على Mux.');
  }

  return {
    success: true,
    uploadId: data.id,
    uploadUrl: data.url,
    assetId: data.asset_id,
  };
}

/**
 * Gets the upload status and associated asset
 */
export async function getMuxUploadStatus(uploadId: string): Promise<{
  success: boolean;
  status: string;
  assetId?: string;
  playbackId?: string;
  playbackUrl?: string;
  error?: string;
}> {
  try {
    const res = await axios.get(`${MUX_API_BASE}/uploads/${encodeURIComponent(uploadId)}`, {
      headers: {
        Authorization: getMuxAuthHeader(),
      },
      timeout: 12000,
    });

    const data = res.data?.data;
    if (!data) {
      return { success: false, status: 'unknown', error: 'لم يتم العثور على جلسة الرفع' };
    }

    const assetId = data.asset_id;
    if (!assetId) {
      return {
        success: true,
        status: data.status || 'waiting',
      };
    }

    // Asset has been created, get playback id
    const asset = await getMuxAsset(assetId);
    return {
      success: true,
      status: asset.status || data.status,
      assetId,
      playbackId: asset.playbackId,
      playbackUrl: asset.playbackUrl,
    };
  } catch (err: any) {
    return {
      success: false,
      status: 'error',
      error: err?.response?.data?.error?.message || err?.message || 'خطأ في التحقق من حالة الرفع',
    };
  }
}

/**
 * Retrieves asset details including public playback ID and stream URL
 */
export async function getMuxAsset(assetId: string): Promise<MuxAssetInfo> {
  const res = await axios.get(`${MUX_API_BASE}/assets/${encodeURIComponent(assetId)}`, {
    headers: {
      Authorization: getMuxAuthHeader(),
    },
    timeout: 12000,
  });

  const asset = res.data?.data;
  if (!asset) {
    throw new Error('لم يتم العثور على الفيديو في Mux.');
  }

  const matchedPlayback =
    asset.playback_ids?.find((p: any) => p.policy === 'signed') ||
    asset.playback_ids?.find((p: any) => p.policy === 'public') ||
    asset.playback_ids?.[0];
  const playbackId = matchedPlayback?.id;
  const playbackUrl = playbackId ? `https://stream.mux.com/${playbackId}.m3u8` : undefined;

  return {
    id: asset.id,
    status: asset.status,
    playbackId,
    playbackUrl,
    duration: typeof asset.duration === 'number' ? asset.duration : undefined,
    aspectRatio: asset.aspect_ratio,
    resolutionTier: asset.resolution_tier,
  };
}

/**
 * Uploads a local video file buffer to Mux directly from server
 */
export async function uploadLocalFileToMux(filePath: string, title?: string): Promise<{
  success: boolean;
  assetId: string;
  playbackId: string;
  playbackUrl: string;
  duration?: number;
}> {
  if (!fs.existsSync(filePath)) {
    throw new Error('ملف الفيديو غير موجود على السيرفر.');
  }

  const stat = fs.statSync(filePath);
  const directUpload = await createMuxDirectUpload(title);

  // Read file stream and PUT to direct upload URL
  const fileStream = fs.createReadStream(filePath);
  await axios.put(directUpload.uploadUrl, fileStream, {
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': stat.size,
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    timeout: 300000, // 5 minutes
  });

  // Poll for asset creation and playback ID
  let assetId = '';
  let playbackId = '';
  let playbackUrl = '';
  let duration: number | undefined;

  for (let attempt = 0; attempt < 40; attempt++) {
    await new Promise((r) => setTimeout(r, 2000));
    const status = await getMuxUploadStatus(directUpload.uploadId);
    if (status.assetId) {
      assetId = status.assetId;
      if (status.playbackId && status.playbackUrl) {
        playbackId = status.playbackId;
        playbackUrl = status.playbackUrl;
        break;
      }
    }
  }

  if (!playbackUrl && assetId) {
    const asset = await getMuxAsset(assetId);
    if (asset.playbackId && asset.playbackUrl) {
      playbackId = asset.playbackId;
      playbackUrl = asset.playbackUrl;
      duration = asset.duration;
    }
  }

  if (!playbackUrl) {
    throw new Error('تم رفع الفيديو إلى Mux بنجاح، جاري استخراج رابط التشغيل...');
  }

  return {
    success: true,
    assetId,
    playbackId,
    playbackUrl,
    duration,
  };
}

/**
 * Generates a signed JWT playback token for Mux video playback
 */
export function generateMuxPlaybackToken(playbackId: string, signingKeyId?: string, signingPrivateKey?: string): string {
  const kid = signingKeyId?.trim() || process.env.MUX_SIGNING_KEY_ID?.trim();
  const privateKey = signingPrivateKey?.trim() || process.env.MUX_SIGNING_PRIVATE_KEY?.trim();

  if (!playbackId || !kid || !privateKey) {
    return '';
  }

  const header = {
    alg: 'RS256',
    typ: 'JWT',
    kid: kid,
  };

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: playbackId,
    aud: 'v',
    exp: now + 7200, // 2 hours validity
    nbf: now - 60,
  };

  const base64UrlEncode = (str: string) => Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  try {
    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    // Format private key properly if it's base64 or raw string
    let formattedKey = privateKey;
    if (!formattedKey.includes('-----BEGIN')) {
      try {
        const decoded = Buffer.from(privateKey, 'base64').toString('utf8');
        if (decoded.includes('-----BEGIN')) {
          formattedKey = decoded;
        }
      } catch {}
    }

    const sign = crypto.createSign('RSA-SHA256');
    sign.update(signingInput);
    sign.end();
    const signature = sign.sign(formattedKey, 'base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    return `${signingInput}.${signature}`;
  } catch (err) {
    console.error('[Mux Token Sign Error]', err);
    return '';
  }
}

export function isMuxCredentialsConfigured(): boolean {
  return Boolean(process.env.MUX_TOKEN_ID?.trim() && process.env.MUX_TOKEN_SECRET?.trim());
}

/**
 * Resolves the parent Mux Asset ID from a Playback ID
 */
export async function resolveAssetIdFromPlaybackId(playbackId: string): Promise<{ assetId: string | null; policy?: string }> {
  const cleanPlaybackId = String(playbackId || '').trim();
  if (!cleanPlaybackId || !isMuxCredentialsConfigured()) {
    return { assetId: null };
  }
  try {
    const res = await axios.get(`${MUX_API_BASE}/playback-ids/${encodeURIComponent(cleanPlaybackId)}`, {
      headers: { Authorization: getMuxAuthHeader() },
      timeout: 12000,
    });
    const data = res.data?.data;
    const obj = data?.object;
    if (obj?.type === 'asset' && obj?.id) {
      return { assetId: String(obj.id), policy: data?.policy };
    }
  } catch (err: any) {
    if (err?.response?.status !== 404) {
      console.warn('[Mux PlaybackID Lookup Error]', err?.response?.data || err?.message);
    }
  }
  return { assetId: null };
}

/**
 * Ensures a playbackId has a public playback URL if no signing keys are configured
 */
export async function ensurePublicPlaybackForPlaybackId(playbackId: string): Promise<{
  playbackId: string;
  playbackUrl: string;
  assetId?: string;
} | null> {
  const cleanPlaybackId = String(playbackId || '').trim();
  if (!cleanPlaybackId || !isMuxCredentialsConfigured()) {
    return cleanPlaybackId
      ? { playbackId: cleanPlaybackId, playbackUrl: `https://stream.mux.com/${cleanPlaybackId}.m3u8` }
      : null;
  }

  try {
    const lookup = await resolveAssetIdFromPlaybackId(cleanPlaybackId);
    if (!lookup.assetId) {
      return { playbackId: cleanPlaybackId, playbackUrl: `https://stream.mux.com/${cleanPlaybackId}.m3u8` };
    }
    if (lookup.policy === 'public') {
      return {
        playbackId: cleanPlaybackId,
        playbackUrl: `https://stream.mux.com/${cleanPlaybackId}.m3u8`,
        assetId: lookup.assetId,
      };
    }

    // Asset currently uses 'signed' policy without signing keys; find or create a public playback ID
    const assetRes = await axios.get(`${MUX_API_BASE}/assets/${encodeURIComponent(lookup.assetId)}`, {
      headers: { Authorization: getMuxAuthHeader() },
      timeout: 12000,
    });
    const existingPublic = assetRes.data?.data?.playback_ids?.find((p: any) => p.policy === 'public');
    if (existingPublic?.id) {
      return {
        playbackId: existingPublic.id,
        playbackUrl: `https://stream.mux.com/${existingPublic.id}.m3u8`,
        assetId: lookup.assetId,
      };
    }

    const createRes = await axios.post(
      `${MUX_API_BASE}/assets/${encodeURIComponent(lookup.assetId)}/playback-ids`,
      { policy: 'public' },
      {
        headers: {
          Authorization: getMuxAuthHeader(),
          'Content-Type': 'application/json',
        },
        timeout: 12000,
      }
    );
    const createdId = createRes.data?.data?.id;
    if (createdId) {
      return {
        playbackId: createdId,
        playbackUrl: `https://stream.mux.com/${createdId}.m3u8`,
        assetId: lookup.assetId,
      };
    }
  } catch (err: any) {
    console.warn('[Mux Ensure Public Playback Notice]', err?.response?.data || err?.message);
  }

  return { playbackId: cleanPlaybackId, playbackUrl: `https://stream.mux.com/${cleanPlaybackId}.m3u8` };
}

/**
 * Permanently deletes a video asset from dashboard.mux.com by assetId or playbackId
 */
export async function deleteMuxAsset(params: { assetId?: string; playbackId?: string }): Promise<{
  success: boolean;
  deletedAssetId?: string;
  alreadyDeleted?: boolean;
  error?: string;
}> {
  if (!isMuxCredentialsConfigured()) {
    return {
      success: false,
      error: 'إعدادات Mux (MUX_TOKEN_ID و MUX_TOKEN_SECRET) غير مضافة على الخادم.',
    };
  }

  let targetAssetId = String(params.assetId || '').trim();
  const targetPlaybackId = String(params.playbackId || '').trim();

  if (!targetAssetId && targetPlaybackId) {
    const resolved = await resolveAssetIdFromPlaybackId(targetPlaybackId);
    if (resolved.assetId) {
      targetAssetId = resolved.assetId;
    }
  }

  if (!targetAssetId) {
    return {
      success: true,
      alreadyDeleted: true,
    };
  }

  try {
    await axios.delete(`${MUX_API_BASE}/assets/${encodeURIComponent(targetAssetId)}`, {
      headers: { Authorization: getMuxAuthHeader() },
      timeout: 15000,
    });
    return {
      success: true,
      deletedAssetId: targetAssetId,
    };
  } catch (err: any) {
    if (err?.response?.status === 404) {
      return {
        success: true,
        deletedAssetId: targetAssetId,
        alreadyDeleted: true,
      };
    }
    return {
      success: false,
      error: err?.response?.data?.error?.messages?.[0] || err?.response?.data?.error?.message || err?.message || 'فشل حذف الفيديو من Mux.',
    };
  }
}


