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
