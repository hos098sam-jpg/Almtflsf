import fs from 'fs';
import path from 'path';
import agoraToken from 'agora-token';
const { RtcTokenBuilder, RtcRole } = agoraToken;

const AGORA_SECRETS_FILE = path.join(process.cwd(), 'data', 'agora_secrets.json');

export interface AgoraAccount {
  appId: string;
  appCertificate?: string;
  label?: string;
}

export interface AgoraConfigState {
  activeAccountIndex: 1 | 2;
  account1: AgoraAccount;
  account2: AgoraAccount;
  autoRotateOnLimit: boolean;
}

const agoraState: AgoraConfigState = {
  activeAccountIndex: 1,
  account1: {
    appId: process.env.AGORA_APP_ID_1 || process.env.AGORA_APP_ID || '',
    appCertificate: process.env.AGORA_APP_CERTIFICATE_1 || process.env.AGORA_APP_CERTIFICATE || '',
    label: 'حساب Agora الأساسي (10,000 دقيقة مجانية)',
  },
  account2: {
    appId: process.env.AGORA_APP_ID_2 || '',
    appCertificate: process.env.AGORA_APP_CERTIFICATE_2 || '',
    label: 'حساب Agora الاحتياطي (10,000 دقيقة إضافية)',
  },
  autoRotateOnLimit: true,
};

function loadPersistedAgoraSecrets() {
  try {
    if (!fs.existsSync(AGORA_SECRETS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(AGORA_SECRETS_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object') return;
    if (raw.activeAccountIndex === 1 || raw.activeAccountIndex === 2) {
      agoraState.activeAccountIndex = raw.activeAccountIndex;
    }
    if (raw.account1?.appId) agoraState.account1.appId = String(raw.account1.appId);
    if (raw.account1?.appCertificate) agoraState.account1.appCertificate = String(raw.account1.appCertificate);
    if (raw.account1?.label) agoraState.account1.label = String(raw.account1.label);
    if (raw.account2?.appId) agoraState.account2.appId = String(raw.account2.appId);
    if (raw.account2?.appCertificate) agoraState.account2.appCertificate = String(raw.account2.appCertificate);
    if (raw.account2?.label) agoraState.account2.label = String(raw.account2.label);
  } catch {}
}

function persistAgoraSecrets() {
  try {
    const dir = path.dirname(AGORA_SECRETS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      AGORA_SECRETS_FILE,
      JSON.stringify(
        {
          activeAccountIndex: agoraState.activeAccountIndex,
          account1: agoraState.account1,
          account2: agoraState.account2,
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
  } catch {}
}

loadPersistedAgoraSecrets();

function getResolvedAccount(idx: 1 | 2): AgoraAccount {
  if (idx === 1) {
    return {
      appId: (agoraState.account1.appId || process.env.AGORA_APP_ID_1 || process.env.AGORA_APP_ID || '').trim(),
      appCertificate: (agoraState.account1.appCertificate || process.env.AGORA_APP_CERTIFICATE_1 || process.env.AGORA_APP_CERTIFICATE || '').trim(),
      label: agoraState.account1.label,
    };
  }
  return {
    appId: (agoraState.account2.appId || process.env.AGORA_APP_ID_2 || '').trim(),
    appCertificate: (agoraState.account2.appCertificate || process.env.AGORA_APP_CERTIFICATE_2 || '').trim(),
    label: agoraState.account2.label,
  };
}

/**
 * Returns safe configuration for client (App IDs only, NEVER exposes App Certificates)
 */
export function getSafeAgoraClientConfig() {
  const acc1 = getResolvedAccount(1);
  const acc2 = getResolvedAccount(2);
  const active = agoraState.activeAccountIndex === 1 ? acc1 : acc2;
  const fallback = agoraState.activeAccountIndex === 1 ? acc2 : acc1;
  const effective = active.appId ? active : fallback;

  return {
    appId: effective.appId || '',
    activeAccount: active.appId ? agoraState.activeAccountIndex : (fallback.appId ? (agoraState.activeAccountIndex === 1 ? 2 : 1) : 1),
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
  agoraState.activeAccountIndex = target;
  persistAgoraSecrets();
  return getSafeAgoraClientConfig();
}

/**
 * Updates Agora credentials dynamically in server memory and persists securely on disk (secrets stay server-side only)
 */
export function updateAgoraCredentials(
  account: 1 | 2,
  credentials: { appId?: string; appCertificate?: string; label?: string }
) {
  const target = account === 1 ? agoraState.account1 : agoraState.account2;
  if (credentials.appId !== undefined && credentials.appId.trim()) {
    target.appId = credentials.appId.trim();
  }
  if (credentials.appCertificate !== undefined && credentials.appCertificate.trim()) {
    target.appCertificate = credentials.appCertificate.trim();
  }
  if (credentials.label !== undefined && credentials.label.trim()) {
    target.label = credentials.label.trim();
  }
  persistAgoraSecrets();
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
  expireSeconds: number = 3600 * 4
): { token: string | null; appId: string; channel: string; uid: number; role: string; expiresAt: number; testingMode: boolean } {
  const acc1 = getResolvedAccount(1);
  const acc2 = getResolvedAccount(2);
  const active = agoraState.activeAccountIndex === 1 ? acc1 : acc2;
  const fallback = agoraState.activeAccountIndex === 1 ? acc2 : acc1;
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
  };
}
