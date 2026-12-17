/**
 * Shared zero-dependency Arabic diacritic stripping and core letter normalization
 * helpers for static dataset validators.
 */

export const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
export const ARABIC_DIACRITICS_AND_TATWEEL_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function stripArabicDiacritics(str, { stripTatweel = false } = {}) {
  if (typeof str !== "string" || !str) return "";
  return str.replace(stripTatweel ? ARABIC_DIACRITICS_AND_TATWEEL_RE : ARABIC_DIACRITICS_RE, "");
}

export function normalizeArabicCore(str) {
  if (typeof str !== "string" || !str) return "";
  return str
    .replace(ARABIC_DIACRITICS_AND_TATWEEL_RE, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}
