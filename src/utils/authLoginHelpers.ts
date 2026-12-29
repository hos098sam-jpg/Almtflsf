export interface ServerLoginResponseLike {
  status?: number;
  ok?: boolean;
  data?: {
    error?: string;
    needsBootstrap?: boolean;
    [key: string]: unknown;
  } | null;
}

export function isMissingLoginEndpointResponse(res: ServerLoginResponseLike | null | undefined): boolean {
  if (!res || res.status !== 404) return false;
  if (res.data?.needsBootstrap) return false;
  const err = String(res.data?.error || '').trim();
  if (!err) return true;
  return /api endpoint not found|endpoint not found|not found/i.test(err);
}

export function mapSupabaseAuthErrorToArabic(rawError?: string | null): string {
  const msg = String(rawError || '').trim();
  if (!msg) return '';
  if (/invalid login credentials|invalid credentials/i.test(msg)) {
    return 'كلمة المرور أو بيانات الدخول غير صحيحة. يرجى التأكد من البيانات والمحاولة مرة أخرى.';
  }
  if (/email not confirmed/i.test(msg)) {
    return 'الحساب بانتظار تأكيد البريد الإلكتروني قبل تسجيل الدخول.';
  }
  if (/too many requests|rate limit/i.test(msg)) {
    return 'تم إرسال محاولات كثيرة متتالية. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.';
  }
  if (/timeout|failed to fetch|network|fetch/i.test(msg)) {
    return 'تعذر الوصول إلى خادم المصادقة حالياً. تحقق من اتصال الإنترنت وحاول مرة أخرى.';
  }
  return msg;
}

export function resolvePostAuthRefreshHeaders(
  baseHeaders: Record<string, string>,
  nextToken: string | null | undefined
): Record<string, string> {
  const clean = String(nextToken || '').trim();
  const merged: Record<string, string> = {
    'Content-Type': 'application/json',
    ...baseHeaders,
  };
  if (clean) {
    merged.Authorization = `Bearer ${clean}`;
  }
  return merged;
}

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeAuthDigits(raw?: string | null): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const arabicIdx = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (arabicIdx >= 0) {
      out += String(arabicIdx);
      continue;
    }
    const persianIdx = PERSIAN_DIGITS.indexOf(ch);
    if (persianIdx >= 0) {
      out += String(persianIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

export function normalizeEgyptianPhoneDigits(raw?: string | null): string {
  let digits = normalizeAuthDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0020') && digits.length >= 14) {
    digits = digits.slice(3);
  } else if (digits.startsWith('20') && digits.length >= 12) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    digits = `0${digits}`;
  }
  return digits;
}

export function buildStudentAuthEmailCandidates(
  identifier?: string | null,
  resolvedEmails?: Array<string | null | undefined>
): string[] {
  const seen = new Set<string>();
  const add = (email?: string | null) => {
    const clean = String(email ?? '').trim().toLowerCase();
    if (!clean || !clean.includes('@') || seen.has(clean)) return;
    seen.add(clean);
  };

  const normalizedId = normalizeAuthDigits(identifier).trim().toLowerCase();
  if (Array.isArray(resolvedEmails)) {
    for (const email of resolvedEmails) {
      add(email);
    }
  }

  if (normalizedId.includes('@')) {
    add(normalizedId);
  } else {
    const localPhone = normalizeEgyptianPhoneDigits(normalizedId);
    if (localPhone.length === 11 && localPhone.startsWith('0')) {
      add(`${localPhone}@al-motafalsifa.edu`);
      add(`2${localPhone}@al-motafalsifa.edu`);
    } else {
      const rawDigits = normalizedId.replace(/\D/g, '');
      if (rawDigits.length >= 10) {
        add(`${rawDigits}@al-motafalsifa.edu`);
      }
    }
  }

  return Array.from(seen);
}

export function buildPasswordVariants(password?: string | null): string[] {
  const raw = String(password ?? '');
  const trimmed = raw.trim();
  if (!trimmed) return raw ? [raw] : [];
  return trimmed === raw ? [raw] : [trimmed, raw];
}

