export const GEMINI_MODEL_FALLBACK_ORDER = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.5-flash-lite",
] as const;

export type GeminiModelName = (typeof GEMINI_MODEL_FALLBACK_ORDER)[number];
