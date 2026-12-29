import axios from 'axios';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// Mux credentials must be supplied by server environment variables / Pages.dev secrets (never stored in platform files).
const MUX_API_BASE = 'https://api.mux.com/video/v1';
const MUX_CONFIG_FILE = path.join(process.cwd(), 'data', 'mux_runtime_config.json');

export interface MuxAccountRuntimeEntry {
  tokenId?: string;
  tokenSecret?: string;
  label?: string;
}

export interface MuxRuntimeConfig {
  activeAccount?: 1 | 2;
  account1?: MuxAccountRuntimeEntry;
  account2?: MuxAccountRuntimeEntry;
  signingKeyId?: string;
  signingPrivateKey?: string;
  updatedAt?: string;
}

let runtimeMuxConfig: MuxRuntimeConfig = loadMuxRuntimeConfigFromDisk();
let activeMuxAccountIndex: 1 | 2 = runtimeMuxConfig.activeAccount === 2 ? 2 : 1;

function loadMuxRuntimeConfigFromDisk(): MuxRuntimeConfig {
  try {
    if (fs.existsSync(MUX_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MUX_CONFIG_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {}
  return {};
}

function saveMuxRuntimeConfigToDisk(cfg: MuxRuntimeConfig): void {
  try {
    const dir = path.dirname(MUX_CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(MUX_CONFIG_FILE, JSON.stringify(cfg, null, 2), { mode: 0o600, encoding: 'utf8' });
  } catch (err) {
    console.warn('[Mux Config Save Error]', err);
  }
}

export function exportMuxRuntimeConfig(): MuxRuntimeConfig {
  return {
    ...runtimeMuxConfig,
    activeAccount: activeMuxAccountIndex,
  };
}

export function hydrateMuxRuntimeConfig(cfg: MuxRuntimeConfig | null | undefined): void {
  if (!cfg || typeof cfg !== 'object') return;
  runtimeMuxConfig = {
    ...runtimeMuxConfig,
    ...cfg,
    account1: { ...(runtimeMuxConfig.account1 || {}), ...(cfg.account1 || {}) },
    account2: { ...(runtimeMuxConfig.account2 || {}), ...(cfg.account2 || {}) },
  };
  if (cfg.activeAccount === 1 || cfg.activeAccount === 2) {
    activeMuxAccountIndex = cfg.activeAccount;
  }
  saveMuxRuntimeConfigToDisk(runtimeMuxConfig);
}

function resolveAccountCredentials(idx: 1 | 2): { tokenId: string; tokenSecret: string; label: string } {
  if (idx === 1) {
    const rt1 = runtimeMuxConfig.account1;
    const tokenId =
      rt1?.tokenId?.trim() ||
      process.env.MUX_TOKEN_ID_1?.trim() ||
      process.env.MUX_TOKEN_ID?.trim() ||
      '';
    const tokenSecret =
      rt1?.tokenSecret?.trim() ||
      process.env.MUX_TOKEN_SECRET_1?.trim() ||
      process.env.MUX_TOKEN_SECRET?.trim() ||
      '';
    return { tokenId, tokenSecret, label: rt1?.label?.trim() || 'حساب الفيديو الأساسي' };
  }
  const rt2 = runtimeMuxConfig.account2;
  const tokenId = rt2?.tokenId?.trim() || process.env.MUX_TOKEN_ID_2?.trim() || '';
  const tokenSecret = rt2?.tokenSecret?.trim() || process.env.MUX_TOKEN_SECRET_2?.trim() || '';
  return { tokenId, tokenSecret, label: rt2?.label?.trim() || 'حساب الفيديو الاحتياطي' };
}

function getEffectiveSigningKeys(): { kid: string; privateKey: string } {
  const kid = runtimeMuxConfig.signingKeyId?.trim() || process.env.MUX_SIGNING_KEY_ID?.trim() || '';
  const privateKey = runtimeMuxConfig.signingPrivateKey?.trim() || process.env.MUX_SIGNING_PRIVATE_KEY?.trim() || '';
  return { kid, privateKey };
}

export function switchMuxAccount(target: 1 | 2) {
  activeMuxAccountIndex = target;
  runtimeMuxConfig.activeAccount = target;
  runtimeMuxConfig.updatedAt = new Date().toISOString();
  saveMuxRuntimeConfigToDisk(runtimeMuxConfig);
  return getMuxAccountStatus();
}

export function updateMuxCredentials(
  account: 1 | 2,
  credentials: { tokenId?: string; tokenSecret?: string; label?: string }
) {
  const key = account === 2 ? 'account2' : 'account1';
  const existing = runtimeMuxConfig[key] || {};
  runtimeMuxConfig[key] = {
    tokenId: credentials.tokenId?.trim() || existing.tokenId,
    tokenSecret: credentials.tokenSecret?.trim() || existing.tokenSecret,
    label: credentials.label?.trim() || existing.label,
  };
  runtimeMuxConfig.updatedAt = new Date().toISOString();
  saveMuxRuntimeConfigToDisk(runtimeMuxConfig);
  return getMuxAccountStatus();
}

export function clearRuntimeMuxAccount(account: 1 | 2) {
  const key = account === 2 ? 'account2' : 'account1';
  delete runtimeMuxConfig[key];
  runtimeMuxConfig.updatedAt = new Date().toISOString();
  saveMuxRuntimeConfigToDisk(runtimeMuxConfig);
  return getMuxAccountStatus();
}

export function getMuxAccountStatus() {
  const acc1 = resolveAccountCredentials(1);
  const acc2 = resolveAccountCredentials(2);
  const signing = getEffectiveSigningKeys();
  const acc1Ready = Boolean(acc1.tokenId && acc1.tokenSecret);
  const acc2Ready = Boolean(acc2.tokenId && acc2.tokenSecret);

  return {
    activeAccount: activeMuxAccountIndex,
    account1Configured: acc1Ready,
    account2Configured: acc2Ready,
    account1TokenPreview: acc1.tokenId ? `${acc1.tokenId.slice(0, 6)}••••` : '',
    account2TokenPreview: acc2.tokenId ? `${acc2.tokenId.slice(0, 6)}••••` : '',
    account1Label: acc1.label,
    account2Label: acc2.label,
    dualAccountReady: Boolean(acc1Ready && acc2Ready),
    signingKeyConfigured: Boolean(signing.kid && signing.privateKey),
  };
}

function getMuxAuthHeader(preferredIndex?: 1 | 2): string {
  const idx = preferredIndex || activeMuxAccountIndex;
  const primary = resolveAccountCredentials(idx);
  const secondary = resolveAccountCredentials(idx === 1 ? 2 : 1);

  const chosen = primary.tokenId && primary.tokenSecret ? primary : secondary;
  if (!chosen.tokenId || !chosen.tokenSecret) {
    throw new Error('إعدادات خدمة الفيديو غير مكتملة: أضف مفاتيح خدمة الفيديو في أسرار الخادم أو من لوحة الإعدادات.');
  }
  const auth = Buffer.from(`${chosen.tokenId}:${chosen.tokenSecret}`).toString('base64');
  return `Basic ${auth}`;
}

export interface MuxDirectUploadResult {
  success: boolean;
  uploadId: string;
  uploadUrl: string;
  assetId?: string;
  accountUsed?: 1 | 2;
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
 * Automatically fails over to secondary Mux account if primary account hits plan limit.
 */
export async function createMuxDirectUpload(title?: string): Promise<MuxDirectUploadResult> {
  const { kid, privateKey } = getEffectiveSigningKeys();
  const hasSigningKeys = Boolean(kid && privateKey);

  const attemptUpload = async (idx: 1 | 2) => {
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
          Authorization: getMuxAuthHeader(idx),
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );

    const data = response.data?.data;
    if (!data || !data.id || !data.url) {
      throw new Error('فشل إنشاء جلسة الرفع على سيرفر الفيديو.');
    }

    return {
      success: true,
      uploadId: data.id,
      uploadUrl: data.url,
      assetId: data.asset_id,
      accountUsed: idx,
    };
  };

  const primaryIdx = activeMuxAccountIndex;
  const fallbackIdx: 1 | 2 = primaryIdx === 1 ? 2 : 1;
  const fallbackCreds = resolveAccountCredentials(fallbackIdx);

  try {
    return await attemptUpload(primaryIdx);
  } catch (err: any) {
    const status = err?.response?.status;
    if (fallbackCreds.tokenId && fallbackCreds.tokenSecret && (status === 400 || status === 402 || status === 403 || status === 429)) {
      activeMuxAccountIndex = fallbackIdx;
      return await attemptUpload(fallbackIdx);
    }
    throw err;
  }
}

/**
 * Creates a new Mux URL Signing Key via the active Mux account and keeps the private key server-side only.
 */
export async function createMuxSigningKey(): Promise<{ success: boolean; signingKeyId?: string; error?: string }> {
  try {
    const res = await axios.post(
      `${MUX_API_BASE}/signing-keys`,
      {},
      {
        headers: {
          Authorization: getMuxAuthHeader(),
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    const data = res.data?.data;
    if (!data?.id || !data?.private_key) {
      return { success: false, error: 'لم يرجع الفيديو بيانات مفتاح التوقيع بشكل صحيح.' };
    }
    runtimeMuxConfig.signingKeyId = String(data.id).trim();
    runtimeMuxConfig.signingPrivateKey = String(data.private_key).trim();
    runtimeMuxConfig.updatedAt = new Date().toISOString();
    saveMuxRuntimeConfigToDisk(runtimeMuxConfig);
    return { success: true, signingKeyId: runtimeMuxConfig.signingKeyId };
  } catch (err: any) {
    return {
      success: false,
      error: err?.response?.data?.error?.messages?.[0] || err?.response?.data?.error?.message || err?.message || 'فشل إنشاء مفتاح التوقيع على سيرفر الفيديو.',
    };
  }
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
 * Retrieves asset details including public/signed playback ID and stream URL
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
    throw new Error('لم يتم العثور على الفيديو في سيرفر الفيديو.');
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

  const fileStream = fs.createReadStream(filePath);
  await axios.put(directUpload.uploadUrl, fileStream, {
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': stat.size,
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    timeout: 300000,
  });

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
    throw new Error('تم رفع الفيديو إلى سيرفر الفيديو بنجاح، جاري استخراج رابط التشغيل...');
  }

  return {
    success: true,
    assetId,
    playbackId,
    playbackUrl,
    duration,
  };
}

export const MUX_PLAYBACK_TOKEN_TTL_SECONDS = 480;

/**
 * Generates a signed JWT playback token for Mux video playback (8-minute sliding window)
 */
export function generateMuxPlaybackToken(playbackId: string, signingKeyId?: string, signingPrivateKey?: string): string {
  const effective = getEffectiveSigningKeys();
  const kid = signingKeyId?.trim() || effective.kid;
  const privateKey = signingPrivateKey?.trim() || effective.privateKey;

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
    iat: now,
    exp: now + MUX_PLAYBACK_TOKEN_TTL_SECONDS,
    nbf: now - 60,
  };

  const base64UrlEncode = (str: string) =>
    Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  try {
    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;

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
  const acc1 = resolveAccountCredentials(1);
  const acc2 = resolveAccountCredentials(2);
  return Boolean((acc1.tokenId && acc1.tokenSecret) || (acc2.tokenId && acc2.tokenSecret));
}

/**
 * Resolves the parent Mux Asset ID from a Playback ID
 */
function getOrderedMuxAuthHeaders(): string[] {
  const first: 1 | 2 = activeMuxAccountIndex === 2 ? 2 : 1;
  const second: 1 | 2 = first === 1 ? 2 : 1;
  const headers: string[] = [];
  for (const idx of [first, second] as const) {
    const creds = resolveAccountCredentials(idx);
    if (creds.tokenId && creds.tokenSecret) {
      headers.push(`Basic ${Buffer.from(`${creds.tokenId}:${creds.tokenSecret}`).toString('base64')}`);
    }
  }
  return headers;
}

export async function resolveAssetIdFromPlaybackId(playbackId: string): Promise<{ assetId: string | null; policy?: string }> {
  const cleanPlaybackId = String(playbackId || '').trim();
  const authHeaders = getOrderedMuxAuthHeaders();
  if (!cleanPlaybackId || authHeaders.length === 0) {
    return { assetId: null };
  }
  for (const auth of authHeaders) {
    try {
      const res = await axios.get(`${MUX_API_BASE}/playback-ids/${encodeURIComponent(cleanPlaybackId)}`, {
        headers: { Authorization: auth },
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
  const authHeaders = getOrderedMuxAuthHeaders();
  if (authHeaders.length === 0) {
    return {
      success: false,
      error: 'إعدادات خدمة الفيديو (مفاتيح خدمة الفيديو) غير مضافة على الخادم.',
    };
  }

  const targetAssetId = String(params.assetId || '').trim();
  const targetPlaybackId = String(params.playbackId || '').trim();

  const tryDeleteId = async (idToDelete: string): Promise<{ status: 'deleted' | 'not_found' | 'error'; error?: string }> => {
    let lastError = '';
    for (const auth of authHeaders) {
      try {
        await axios.delete(`${MUX_API_BASE}/assets/${encodeURIComponent(idToDelete)}`, {
          headers: { Authorization: auth },
          timeout: 15000,
        });
        return { status: 'deleted' };
      } catch (err: any) {
        const httpStatus = err?.response?.status;
        if (httpStatus === 404) {
          continue;
        }
        lastError =
          err?.response?.data?.error?.messages?.[0] ||
          err?.response?.data?.error?.message ||
          err?.message ||
          'فشل حذف الفيديو من سيرفر الفيديو.';
        if (httpStatus === 401 || httpStatus === 403) {
          continue;
        }
        return { status: 'error', error: lastError };
      }
    }
    return lastError ? { status: 'error', error: lastError } : { status: 'not_found' };
  };

  const tried = new Set<string>();
  if (targetAssetId) {
    tried.add(targetAssetId);
    const res = await tryDeleteId(targetAssetId);
    if (res.status === 'deleted') return { success: true, deletedAssetId: targetAssetId };
    if (res.status === 'error') return { success: false, error: res.error };
  }

  if (targetPlaybackId) {
    const resolved = await resolveAssetIdFromPlaybackId(targetPlaybackId);
    if (resolved.assetId && !tried.has(resolved.assetId)) {
      const res = await tryDeleteId(resolved.assetId);
      if (res.status === 'deleted') return { success: true, deletedAssetId: resolved.assetId };
      if (res.status === 'error') return { success: false, error: res.error };
      return { success: true, deletedAssetId: resolved.assetId, alreadyDeleted: true };
    }
  }

  return {
    success: true,
    ...(targetAssetId ? { deletedAssetId: targetAssetId } : {}),
    alreadyDeleted: true,
  };
}
