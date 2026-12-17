/**
 * Shared Person Name Utilities
 * Prevents placeholder labels like "طالب (010...)" or "طالب منصة المتفلسفة"
 * from overwriting or hiding a student's real registered full name.
 */

const EXACT_PLACEHOLDER_NAMES = new Set<string>([
  'طالب',
  'طالب المنصة',
  'طالب المتفلسفة',
  'طالب منصة المتفلسفة',
  'مستخدم',
  'مستخدم المنصة',
  'مستخدم منصة المتفلسفة',
  'طالب متفلسف',
  'طالب بكود تفعيل',
  'طالب غير مسجل',
  'طالب مسجل',
  'عضو',
  'student',
  'user',
  'unknown',
  'undefined',
  'null',
]);

export function isPlaceholderPersonName(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  const lower = clean.toLowerCase();
  if (EXACT_PLACEHOLDER_NAMES.has(clean) || EXACT_PLACEHOLDER_NAMES.has(lower)) {
    return true;
  }
  if (/^طالب\s*\([^)]*\)$/.test(clean)) return true;
  if (/^طالب\s+[0-9+\s-]{6,}$/.test(clean)) return true;
  if (/^مستخدم\s*\([^)]*\)$/.test(clean)) return true;
  return false;
}

export function assembleFourPartName(source: any): string {
  if (!source || typeof source !== 'object') return '';
  const parts = [source.firstName, source.secondName, source.thirdName, source.lastName]
    .map((part) => (typeof part === 'string' ? part.replace(/\s+/g, ' ').trim() : ''))
    .filter(Boolean);

  if (parts.length === 0) return '';
  const joined = parts.join(' ').trim();
  if (isPlaceholderPersonName(joined)) return '';
  return joined;
}

export function resolvePreferredPersonName(...sources: any[]): string {
  for (const src of sources) {
    if (!src) continue;
    if (typeof src === 'string') {
      const clean = src.replace(/\s+/g, ' ').trim();
      if (!isPlaceholderPersonName(clean)) return clean;
      continue;
    }
    if (typeof src === 'object') {
      const candidates = [
        src.name,
        src.fullName,
        src.studentName,
        src.displayName,
        src.user_metadata?.name,
        src.profile_data?.name,
        assembleFourPartName(src),
        assembleFourPartName(src.user_metadata),
        assembleFourPartName(src.profile_data),
      ];
      for (const candidate of candidates) {
        if (typeof candidate === 'string') {
          const clean = candidate.replace(/\s+/g, ' ').trim();
          if (!isPlaceholderPersonName(clean)) return clean;
        }
      }
    }
  }
  return '';
}

export function formatStudentDisplayName(source: any, fallbackPhone?: string): string {
  const realName = resolvePreferredPersonName(source);
  if (realName) return realName;
  const rawPhone =
    typeof fallbackPhone === 'string' && fallbackPhone.trim()
      ? fallbackPhone.trim()
      : typeof source === 'object' && source?.phone
      ? String(source.phone).trim()
      : '';
  return rawPhone ? `طالب (${rawPhone})` : 'طالب مسجل';
}

const REGISTRATION_TEXT_FIELDS = [
  'firstName',
  'secondName',
  'thirdName',
  'lastName',
  'phone',
  'parentPhone',
  'fatherPhone',
  'motherPhone',
  'parentJob',
  'schoolName',
  'governorate',
  'educationSystem',
  'division',
  'gender',
  'religion',
  'schoolYear',
  'grade',
  'email',
  'registeredAt',
  'avatarUrl',
  'subject',
  'specialty',
] as const;

const DEFAULTABLE_CHOICE_FIELDS = new Set<string>([
  'schoolYear',
  'governorate',
  'educationSystem',
  'division',
  'gender',
  'religion',
]);

function cleanNonEmptyStr(val: unknown): string {
  return typeof val === 'string' ? val.replace(/\s+/g, ' ').trim() : '';
}

export function hasRichRegistrationDetails(source: any): boolean {
  if (!source || typeof source !== 'object') return false;
  return Boolean(
    cleanNonEmptyStr(source.firstName) ||
      cleanNonEmptyStr(source.lastName) ||
      cleanNonEmptyStr(source.schoolName) ||
      cleanNonEmptyStr(source.fatherPhone) ||
      cleanNonEmptyStr(source.motherPhone) ||
      cleanNonEmptyStr(source.parentJob) ||
      !isPlaceholderPersonName(source.name)
  );
}

/**
 * Extracts student registration fields from user objects or nested profile_data / user_metadata.
 */
export function extractRegistrationProfileFields(source: any): Record<string, any> {
  if (!source || typeof source !== 'object') return {};
  const layers = [
    source.user_metadata && typeof source.user_metadata === 'object' ? source.user_metadata : null,
    source.profile && typeof source.profile === 'object' ? source.profile : null,
    source.profile_data && typeof source.profile_data === 'object' ? source.profile_data : null,
    source,
  ].filter(Boolean) as Record<string, any>[];

  const out: Record<string, any> = {};
  for (const layer of layers) {
    for (const key of REGISTRATION_TEXT_FIELDS) {
      const val = cleanNonEmptyStr(layer[key]);
      if (val) out[key] = val;
    }
    const layerName = cleanNonEmptyStr(layer.name || layer.fullName || layer.studentName);
    if (layerName && !isPlaceholderPersonName(layerName)) {
      out.name = layerName;
    }
  }
  const assembled = assembleFourPartName(out) || assembleFourPartName(source);
  if (assembled && (!out.name || isPlaceholderPersonName(out.name))) {
    out.name = assembled;
  }
  if (!out.parentPhone) {
    out.parentPhone = out.fatherPhone || out.motherPhone || '';
  }
  return out;
}

/**
 * Non-destructively merges two user profile objects so empty strings or fallback stubs
 * NEVER wipe out a student's real registration fields (name parts, phones, school, grade, etc.).
 */
export function mergePreservingUserFields<T extends Record<string, any>>(
  baseInput: any,
  incomingInput: any,
  options?: { preferIncomingReal?: boolean }
): T {
  const base = baseInput && typeof baseInput === 'object' ? baseInput : {};
  const incoming = incomingInput && typeof incomingInput === 'object' ? incomingInput : {};
  const preferIncoming = options?.preferIncomingReal !== false;

  const baseRich = hasRichRegistrationDetails(base);
  const incomingRich = hasRichRegistrationDetails(incoming);
  const incomingLooksLikeStub = Boolean(incoming._isFallbackStub) || (!incomingRich && baseRich);

  const merged: Record<string, any> = {
    ...base,
    ...incoming,
  };

  // Preserve non-empty registration fields safely
  for (const field of REGISTRATION_TEXT_FIELDS) {
    const baseVal = cleanNonEmptyStr(base[field]);
    const incVal = cleanNonEmptyStr(incoming[field]);

    if (!incVal && baseVal) {
      merged[field] = base[field];
      continue;
    }
    if (incVal && !baseVal) {
      merged[field] = incoming[field];
      continue;
    }
    if (incVal && baseVal) {
      if (DEFAULTABLE_CHOICE_FIELDS.has(field) && incomingLooksLikeStub) {
        merged[field] = base[field];
      } else {
        merged[field] = preferIncoming ? incoming[field] : base[field];
      }
    }
  }

  // Ensure parentPhone always falls back to fatherPhone / motherPhone if unset
  if (!cleanNonEmptyStr(merged.parentPhone)) {
    const pPhone = cleanNonEmptyStr(merged.fatherPhone) || cleanNonEmptyStr(merged.motherPhone);
    if (pPhone) merged.parentPhone = pPhone;
  }

  // Never let a placeholder name overwrite a real registered name
  const preferredName = preferIncoming
    ? resolvePreferredPersonName(incoming, base)
    : resolvePreferredPersonName(base, incoming);
  if (preferredName) {
    merged.name = preferredName;
  } else {
    const rawInc = cleanNonEmptyStr(incoming.name);
    const rawBase = cleanNonEmptyStr(base.name);
    merged.name = !isPlaceholderPersonName(rawInc)
      ? rawInc
      : !isPlaceholderPersonName(rawBase)
      ? rawBase
      : rawBase || rawInc || '';
  }

  delete merged._isFallbackStub;
  return merged as T;
}

