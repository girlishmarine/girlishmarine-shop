export const COUNTRY_CODES = [
  { code: '60', label: '🇲🇾 +60 (Malaysia)' },
  { code: '65', label: '🇸🇬 +65 (Singapore)' },
  { code: '63', label: '🇵🇭 +63 (Philippines)' },
  { code: '66', label: '🇹🇭 +66 (Thailand)' },
  { code: '62', label: '🇮🇩 +62 (Indonesia)' },
  { code: '86', label: '🇨🇳 +86 (China)' },
  { code: '852', label: '🇭🇰 +852 (Hong Kong)' },
  { code: '886', label: '🇹🇼 +886 (Taiwan)' },
] as const;

/**
 * Normalize phone input into digits with country code (WhatsApp format, e.g. 60123456789).
 */
export function normalizePhone(rawPhone: string, defaultCountryCode = '60'): string {
  let digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';

  // Remove international 00 prefix if entered
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // If user already typed the country code (e.g. 6012... or 6591...)
  if (digits.startsWith(defaultCountryCode) && digits.length >= defaultCountryCode.length + 7) {
    return digits;
  }

  // Strip local leading 0 (e.g. 0123456789 -> 60123456789)
  if (digits.startsWith('0')) {
    digits = digits.replace(/^0+/, '');
  }

  return `${defaultCountryCode}${digits}`;
}

export function isValidNormalizedPhone(phone: string): boolean {
  return /^\d{9,15}$/.test(phone);
}

/**
 * Map a normalized phone number to a synthetic Supabase Auth email so customers
 * register/login with Phone + Password at RM 0 SMS cost.
 */
export function phoneToAuthEmail(normalizedPhone: string): string {
  return `${normalizedPhone}@phone.store.local`;
}

export function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('60') && digits.length >= 10) {
    const local = digits.slice(2);
    return `+60 ${local.slice(0, 2)}-${local.slice(2, 5)} ${local.slice(5)}`;
  }
  if (digits.startsWith('65') && digits.length === 10) {
    const local = digits.slice(2);
    return `+65 ${local.slice(0, 4)} ${local.slice(4)}`;
  }
  return digits ? `+${digits}` : '';
}
