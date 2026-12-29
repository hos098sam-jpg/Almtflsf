import agoraToken from 'agora-token';
const { RtcTokenBuilder, RtcRole } = agoraToken;

export interface AgoraAccount {
  appId: string;
  appCertificate?: string;
  label?: string;
}

let activeAgoraAccountIndex: 1 | 2 = 1;

function getResolvedAccount(idx: 1 | 2): AgoraAccount {
  if (idx === 1) {
    return {
      appId: (process.env.AGORA_APP_ID_1 || process.env.AGORA_APP_ID || '').trim(),
      appCertificate: (process.env.AGORA_APP_CERTIFICATE_1 || process.env.AGORA_APP_CERTIFICATE || '').trim(),
      label: 'حساب البث المباشر الأساسي (10,000 دقيقة مجانية)',
    };
  }
  return {
    appId: (process.env.AGORA_APP_ID_2 || '').trim(),
    appCertificate: (process.env.AGORA_APP_CERTIFICATE_2 || '').trim(),
    label: 'حساب البث المباشر الاحتياطي (10,000 دقيقة إضافية)',
  };
}

/**
 * Returns safe configuration for client (App IDs only, NEVER exposes App Certificates)
 */
export function getSafeAgoraClientConfig() {
  const acc1 = getResolvedAccount(1);
  const acc2 = getResolvedAccount(2);
  const active = activeAgoraAccountIndex === 1 ? acc1 : acc2;
  const fallback = activeAgoraAccountIndex === 1 ? acc2 : acc1;
  const effective = active.appId ? active : fallback;

  return {
    appId: effective.appId || '',
    activeAccount: active.appId ? activeAgoraAccountIndex : (fallback.appId ? (activeAgoraAccountIndex === 1 ? 2 : 1) : 1),
    account1Configured: Boolean(acc1.appId),
    account2Configured: Boolean(acc2.appId),
    account1AppId: acc1.appId ? `${acc1.appId.slice(0, 8)}••••` : '',
    account2AppId: acc2.appId ? `${acc2.appId.slice(0, 8)}••••` : '',
    account1HasCertificate: Boolean(acc1.appCertificate),
    account2HasCertificate: Boolean(acc2.appCertificate),
    dualAccountReady: Boolean(acc1.appId && acc2.appId),
  };
}

/**
 * Switch active Agora account (1 or 2)
 */
export function switchAgoraAccount(target: 1 | 2) {
  activeAgoraAccountIndex = target;
  return getSafeAgoraClientConfig();
}

/**
 * Environment-only mode: credentials live on Pages.dev / server env vars, never in platform files
 */
export function updateAgoraCredentials(
  _account: 1 | 2,
  _credentials: { appId?: string; appCertificate?: string; label?: string }
) {
  return getSafeAgoraClientConfig();
}

function toNumericAgoraUid(uid: string | number): number {
  if (typeof uid === 'number' && Number.isFinite(uid) && uid > 0) {
    return Math.floor(uid) % 2147483647 || 1;
  }
  const str = String(uid || 'guest');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) % 2000000000;
  return positive > 0 ? positive : 10001;
}

/**
 * Generates an official Agora AccessToken2 RTC token for a given channel and user
 */
export function generateAgoraRtcToken(
  channelName: string,
  uid: string | number,
  role: 'publisher' | 'subscriber' = 'subscriber',
  expireSeconds: number = 3600 * 4,
  forceAccount?: 1 | 2
): { token: string | null; appId: string; channel: string; uid: number; role: string; expiresAt: number; testingMode: boolean; activeAccount: 1 | 2 } {
  const acc1 = getResolvedAccount(1);
  const acc2 = getResolvedAccount(2);
  const preferredIdx: 1 | 2 = forceAccount || activeAgoraAccountIndex;
  const active = preferredIdx === 1 ? acc1 : acc2;
  const fallback = preferredIdx === 1 ? acc2 : acc1;
  const resolvedIdx: 1 | 2 = active.appId ? preferredIdx : (fallback.appId ? (preferredIdx === 1 ? 2 : 1) : 1);
  const effective = active.appId ? active : fallback;

  const appId = effective.appId;
  const appCertificate = effective.appCertificate || '';
  const safeChannel = String(channelName || 'main_lecture')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60) || 'main_lecture';

  const numericUid = toNumericAgoraUid(uid);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + expireSeconds;

  if (!appId) {
    return {
      token: null,
      appId: '',
      channel: safeChannel,
      uid: numericUid,
      role,
      expiresAt,
      testingMode: false,
      activeAccount: resolvedIdx,
    };
  }

  // If no App Certificate is configured, Agora Testing Mode uses null token
  if (!appCertificate) {
    return {
      token: null,
      appId,
      channel: safeChannel,
      uid: numericUid,
      role,
      expiresAt,
      testingMode: true,
      activeAccount: resolvedIdx,
    };
  }

  const rtcRole = role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
  const token = RtcTokenBuilder.buildTokenWithUid(
    appId,
    appCertificate,
    safeChannel,
    numericUid,
    rtcRole,
    expireSeconds,
    expireSeconds
  );

  return {
    token,
    appId,
    channel: safeChannel,
    uid: numericUid,
    role,
    expiresAt,
    testingMode: false,
    activeAccount: resolvedIdx,
  };
}
