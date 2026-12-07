import { getGenerativeModel, Schema } from "firebase/ai";
import { GEMINI_MODEL_FALLBACK_ORDER } from "../constants/aiModels";
import { getAppCheckStatus, getFirebaseAI } from "../firebase";
import type { FetchedRatesResult, ReceiptAnalysisResult } from "../types/finance";

export interface AiModelAttempt {
  model: string;
  code: string;
  messageSummary: string;
}

export interface AiErrorTechnicalDetails {
  code: string;
  message: string;
  model: string;
  attempts?: AiModelAttempt[];
}

export class AiClientError extends Error {
  technicalDetails: AiErrorTechnicalDetails;
  retryAfterSeconds?: number;

  constructor(
    userMessage: string,
    technicalDetails: AiErrorTechnicalDetails,
    retryAfterSeconds?: number
  ) {
    super(userMessage);
    this.name = "AiClientError";
    this.technicalDetails = technicalDetails;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const DEFAULT_CATEGORY_NAMES = [
  "Gıda",
  "Market",
  "Sosyal",
  "Spor",
  "Ulaşım",
  "Kişisel Bakım",
  "Giyim",
  "Sağlık",
  "Fatura & Konut",
  "Eğitim",
  "Teknoloji",
  "Diğer",
];

const receiptResponseSchema = Schema.object({
  properties: {
    readable: Schema.boolean({
      description: "Görsel okunabilir bir fiş/fatura mı?",
    }),
    merchant: Schema.string({
      description: "Mağaza veya işletme adı",
    }),
    date: Schema.string({
      description: "YYYY-MM-DD formatında tarih",
    }),
    totalAmount: Schema.number({
      description: "Toplam tutar",
    }),
    currency: Schema.string({
      description: "Para birimi kodu, örn. TRY",
    }),
    suggestedCategory: Schema.string({
      description: "Mevcut kategori adlarından biri",
    }),
    items: Schema.array({
      items: Schema.object({
        properties: {
          name: Schema.string(),
          price: Schema.number(),
          suggestedCategory: Schema.string(),
        },
      }),
    }),
  },
});

interface CachedRatesEntry {
  expiresAt: number;
  data: FetchedRatesResult;
}

const ratesCache = new Map<string, CachedRatesEntry>();
const RATES_CACHE_TTL_MS = 5 * 60 * 1000;

export function sanitizeTechnicalMessage(raw: string): string {
  return raw
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED]")
    .trim()
    .slice(0, 600);
}

export function getErrorInfo(error: unknown): {
  code: string;
  status?: number;
  message: string;
  reason?: string;
} {
  if (!error || typeof error !== "object") {
    return { code: "", message: String(error ?? "") };
  }
  const errObj = error as {
    code?: unknown;
    status?: unknown;
    message?: unknown;
    reason?: unknown;
    customData?: {
      httpStatus?: unknown;
      status?: unknown;
      reason?: unknown;
      errorDetails?: unknown;
    };
  };
  const code = typeof errObj.code === "string" ? errObj.code : "";
  const message = typeof errObj.message === "string" ? errObj.message : String(error);
  const status =
    typeof errObj.status === "number"
      ? errObj.status
      : typeof errObj.customData?.httpStatus === "number"
      ? errObj.customData.httpStatus
      : typeof errObj.customData?.status === "number"
      ? errObj.customData.status
      : undefined;
  const reason =
    typeof errObj.reason === "string"
      ? errObj.reason
      : typeof errObj.customData?.reason === "string"
      ? errObj.customData.reason
      : undefined;
  return { code, status, message, reason };
}

function formatAttemptErrorCode(error: unknown): string {
  const { code, status } = getErrorInfo(error);
  if (code && status) {
    return code.includes(String(status)) ? code : `${code} (${status})`;
  }
  if (code) return code;
  if (status) return `HTTP ${status}`;
  return "Bilinmeyen hata";
}

function summarizeAttemptMessage(error: unknown): string {
  const { message } = getErrorInfo(error);
  const clean = sanitizeTechnicalMessage(message).replace(/\s+/g, " ").trim();
  if (!clean) return "Bilinmeyen hata";
  return clean.length > 110 ? `${clean.slice(0, 107)}...` : clean;
}

function hasOverloadMarkers(error: unknown): boolean {
  const { code, status, message, reason } = getErrorInfo(error);
  const lower = `${code} ${message} ${reason ?? ""}`.toLowerCase();
  return (
    status === 503 ||
    /\b503\b/.test(lower) ||
    lower.includes("overloaded") ||
    lower.includes("gemini_developer_overloaded") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("try again later")
  );
}

function hasQuotaMarkers(error: unknown): boolean {
  const { code, message, reason } = getErrorInfo(error);
  const lower = `${code} ${message} ${reason ?? ""}`.toLowerCase();
  return (
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("free tier") ||
    lower.includes("free_tier") ||
    lower.includes("per minute")
  );
}

export function isQuotaError(error: unknown): boolean {
  if (hasOverloadMarkers(error)) {
    return false;
  }
  return hasQuotaMarkers(error);
}

export function isOverloadError(error: unknown): boolean {
  if (isAppCheckOrAuthError(error)) {
    return false;
  }
  if (hasOverloadMarkers(error)) {
    return true;
  }
  if (hasQuotaMarkers(error)) {
    return false;
  }
  const { code, status, message } = getErrorInfo(error);
  return status === 429 || code.includes("429") || /\b429\b/.test(message);
}

export function isAppCheckOrAuthError(error: unknown): boolean {
  const { code, status, message } = getErrorInfo(error);
  const lower = `${code} ${message}`.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    lower.includes("app-check") ||
    lower.includes("appcheck") ||
    lower.includes("recaptcha") ||
    lower.includes("unauthenticated") ||
    lower.includes("permission-denied") ||
    lower.includes("forbidden")
  );
}

export function isModelUnavailableError(error: unknown): boolean {
  const { code, status, message } = getErrorInfo(error);
  const lower = `${code} ${message}`.toLowerCase();
  if (isQuotaError(error) || isOverloadError(error) || isAppCheckOrAuthError(error)) {
    return false;
  }
  return (
    status === 404 ||
    lower.includes("not_found") ||
    lower.includes("not found") ||
    lower.includes("model_not_found") ||
    lower.includes("not supported") ||
    lower.includes("unsupported") ||
    lower.includes("deprecated") ||
    lower.includes("retired") ||
    lower.includes("no longer available") ||
    lower.includes("invalid model") ||
    lower.includes("unknown model") ||
    (lower.includes("404") && (lower.includes("model") || lower.includes("ai/")))
  );
}

export const OVERLOAD_RETRY_DELAYS_MS = [1000, 3000] as const;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export const QUOTA_COOLDOWN_SECONDS = 60;

let aiRequestInFlight = false;

export function isAiRequestInFlight(): boolean {
  return aiRequestInFlight;
}

export async function generateWithModelFallback<T>(
  callModel: (modelName: string) => Promise<T>,
  options?: {
    models?: readonly string[];
    retryDelaysMs?: readonly number[];
    sleep?: (ms: number) => Promise<void>;
  }
): Promise<{ result: T; modelUsed: string; attempts: AiModelAttempt[] }> {
  const models = options?.models ?? GEMINI_MODEL_FALLBACK_ORDER;
  const retryDelaysMs = options?.retryDelaysMs ?? OVERLOAD_RETRY_DELAYS_MS;
  const sleep = options?.sleep ?? defaultSleep;
  const attempts: AiModelAttempt[] = [];
  let sawOverload = false;
  let sawQuota = false;

  for (let i = 0; i < models.length; i++) {
    const modelName = models[i];
    let modelError: unknown;

    for (let retryIdx = 0; retryIdx <= retryDelaysMs.length; retryIdx++) {
      try {
        const result = await callModel(modelName);
        return { result, modelUsed: modelName, attempts };
      } catch (err) {
        modelError = err;
        if (isQuotaError(err)) {
          sawQuota = true;
          break;
        }
        if (isOverloadError(err)) {
          sawOverload = true;
          if (retryIdx < retryDelaysMs.length) {
            await sleep(retryDelaysMs[retryIdx]);
            continue;
          }
        }
        break;
      }
    }

    attempts.push({
      model: modelName,
      code: formatAttemptErrorCode(modelError),
      messageSummary: summarizeAttemptMessage(modelError),
    });

    const hasNext = i < models.length - 1;
    if (
      hasNext &&
      (isQuotaError(modelError) ||
        isModelUnavailableError(modelError) ||
        isOverloadError(modelError))
    ) {
      continue;
    }

    throw { rawError: modelError, attempts, sawOverload, sawQuota };
  }

  throw {
    rawError: new Error("Hiçbir model çalıştırılamadı."),
    attempts,
    sawOverload,
    sawQuota,
  };
}

export function classifyAiClientError(
  caught: unknown,
  context: "receipt" | "rates",
  fallbackModel: string
): AiClientError {
  if (caught instanceof AiClientError) {
    return caught;
  }

  const wrapped =
    caught && typeof caught === "object" && "rawError" in caught
      ? (caught as {
          rawError: unknown;
          attempts?: AiModelAttempt[];
          sawOverload?: boolean;
          sawQuota?: boolean;
        })
      : {
          rawError: caught,
          attempts: [
            {
              model: fallbackModel,
              code: formatAttemptErrorCode(caught),
              messageSummary: summarizeAttemptMessage(caught),
            },
          ],
          sawOverload: false,
          sawQuota: false,
        };

  const error = wrapped.rawError;
  const attempts: AiModelAttempt[] =
    wrapped.attempts && wrapped.attempts.length > 0
      ? wrapped.attempts
      : [
          {
            model: fallbackModel,
            code: formatAttemptErrorCode(error),
            messageSummary: summarizeAttemptMessage(error),
          },
        ];

  const modelLabel =
    attempts.map((a) => `${a.model} (${a.code})`).join(" → ") || GEMINI_MODEL_FALLBACK_ORDER[0];

  const appCheckStatus = getAppCheckStatus();
  const { code, status, message } = getErrorInfo(error);

  const resolvedCode =
    appCheckStatus.error && !code
      ? appCheckStatus.errorCode || "app-check/init-failed"
      : code || (status ? `HTTP ${status}` : "Bilinmeyen hata");

  const combinedRawMessage = appCheckStatus.error
    ? message && message !== appCheckStatus.error
      ? `App Check: ${appCheckStatus.error} | ${message}`
      : `App Check: ${appCheckStatus.error}`
    : message || "Bilinmeyen hata";

  const technicalDetails: AiErrorTechnicalDetails = {
    code: resolvedCode,
    message: sanitizeTechnicalMessage(combinedRawMessage),
    model: modelLabel,
    attempts,
  };

  console.error("[Cüzdanım AI Hatası]", technicalDetails);

  if (appCheckStatus.error || isAppCheckOrAuthError(error)) {
    return new AiClientError(
      context === "rates"
        ? "Güvenlik doğrulaması (App Check / reCAPTCHA) tamamlanamadığı için canlı fiyat çekilemedi. Reklam engelleyiciniz varsa bu site için kapatıp tekrar deneyebilir veya fiyatları manuel güncelleyebilirsiniz."
        : "Güvenlik doğrulaması (App Check / reCAPTCHA) tamamlanamadığı için fiş okunamadı. Reklam engelleyiciniz varsa bu site için kapatıp tekrar deneyebilir veya harcamayı manuel girebilirsiniz.",
      technicalDetails
    );
  }

  if (isQuotaError(error) || (wrapped.sawQuota && isModelUnavailableError(error))) {
    return new AiClientError(
      "Dakikalık ücretsiz istek sınırı doldu. Yaklaşık 1 dakika bekleyip tekrar deneyin.",
      technicalDetails,
      QUOTA_COOLDOWN_SECONDS
    );
  }

  if (isOverloadError(error) || (wrapped.sawOverload && isModelUnavailableError(error))) {
    return new AiClientError(
      context === "rates"
        ? "Gemini şu an yoğun. Birkaç dakika sonra tekrar deneyin veya fiyatları manuel güncelleyebilirsiniz."
        : "Gemini şu an yoğun. Birkaç dakika sonra tekrar deneyin veya harcamayı manuel girin.",
      technicalDetails
    );
  }

  if (message.toLowerCase().includes("network") || message.toLowerCase().includes("offline")) {
    return new AiClientError(
      context === "rates"
        ? "İnternet bağlantısı kurulamadı. Çevrimdışıyken fiyatları manuel olarak güncelleyebilirsiniz."
        : "İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin veya harcamayı manuel girin.",
      technicalDetails
    );
  }

  if (error instanceof Error && error.message.includes("toplam tutar")) {
    return new AiClientError(error.message, technicalDetails);
  }

  return new AiClientError(
    context === "rates"
      ? "Güncel piyasa fiyatları şu anda alınamadı. Fiyatları manuel olarak güncelleyebilirsiniz."
      : "Fiş analiz edilemedi. Daha aydınlık ve düz bir fotoğraf deneyebilir veya harcamayı manuel girebilirsiniz.",
    technicalDetails
  );
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Yanıt JSON formatında ayrıştırılamadı.");
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
}

export async function analyzeReceiptImage(params: {
  imageBase64: string;
  mimeType: string;
  categories: string[];
}): Promise<ReceiptAnalysisResult> {
  if (!params.imageBase64) {
    throw new AiClientError("Fiş görseli bulunamadı.", {
      code: "validation/empty-image",
      message: "Fiş görseli boş.",
      model: GEMINI_MODEL_FALLBACK_ORDER[0],
    });
  }

  const validCategories =
    Array.isArray(params.categories) && params.categories.length > 0
      ? params.categories.filter((c) => typeof c === "string" && c.trim().length > 0)
      : DEFAULT_CATEGORY_NAMES;

  const todayIso = new Date().toISOString().slice(0, 10);
  const prompt = [
    "Bu alışveriş fişi veya fatura görselini dikkatlice analiz et.",
    "Fişten şu bilgileri çıkar:",
    "1) merchant: Mağaza veya işletme adı.",
    `2) date: Fiş tarihi YYYY-MM-DD formatında (okunamıyorsa bugünün tarihi ${todayIso}).`,
    "3) totalAmount: Ödenen toplam tutar (ondalıklı sayı olarak, örn. 345.50). Toplam tutar hiç okunamıyorsa 0 döndür.",
    "4) currency: Para birimi kodu (genellikle TRY).",
    `5) suggestedCategory: SADECE şu listedeki kategorilerden en uygun olan birini seç: ${validCategories.join(", ")}.`,
    "   Örnek eşleştirmeler: Migros/BİM/A101/Şok/CarrefourSA → Market; restoran/kafe/kahve/sinema/eğlence → Sosyal; akaryakıt/benzin/otobüs/taksi/bilet → Ulaşım; spor salonu/spor malzemesi → Spor; kuaför/kozmetik/parfümeri → Kişisel Bakım.",
    "6) items: Fişteki her bir ürün veya kalem için ad (name), fiyat (price) ve yukarıdaki listeden uygun kategori (suggestedCategory).",
    "Görsel bir fiş değilse veya tamamen okunaksızsa readable: false ve totalAmount: 0 döndür.",
  ].join("\n");

  if (aiRequestInFlight) {
    throw new AiClientError(
      "Şu anda devam eden başka bir yapay zeka isteği var. Lütfen tamamlanmasını bekleyin.",
      {
        code: "client/request-in-flight",
        message: "Aynı anda yalnızca tek bir yapay zeka isteği çalıştırılabilir.",
        model: GEMINI_MODEL_FALLBACK_ORDER[0],
      }
    );
  }

  aiRequestInFlight = true;
  const ai = getFirebaseAI();
  let lastModelUsed: string = GEMINI_MODEL_FALLBACK_ORDER[0];

  const callModel = async (modelName: string) => {
    const model = getGenerativeModel(ai, {
      model: modelName,
      systemInstruction:
        "Sen Türkçe fiş ve fatura okuma uzmanısın. Sayıları doğru ondalıkla çıkar ve kategori olarak yalnızca verilen listedeki isimleri kullan.",
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: receiptResponseSchema,
      },
    });
    return model.generateContent([
      {
        type: "inlineData",
        inlineData: {
          mimeType: params.mimeType || "image/jpeg",
          data: params.imageBase64,
        },
      },
      prompt,
    ]);
  };

  try {
    const { result, modelUsed } = await generateWithModelFallback(callModel);
    lastModelUsed = modelUsed;

    const rawText = result.response.text().trim();
    if (!rawText) {
      throw new Error("Yapay zeka yanıt vermedi. Lütfen tekrar deneyin.");
    }

    const parsed = JSON.parse(rawText) as {
      readable?: boolean;
      merchant?: string;
      date?: string;
      totalAmount?: number;
      currency?: string;
      suggestedCategory?: string;
      items?: Array<{ name: string; price: number; suggestedCategory: string }>;
    };

    if (parsed.readable === false || !parsed.totalAmount || parsed.totalAmount <= 0) {
      throw new Error(
        "Fiş üzerindeki toplam tutar net okunamadı. Daha aydınlık ve düz bir fotoğraf deneyebilir veya manuel girebilirsiniz."
      );
    }

    return {
      merchant: parsed.merchant?.trim() || "Bilinmeyen Mağaza",
      date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.date ?? "") ? parsed.date! : todayIso,
      totalAmount: Number(parsed.totalAmount) || 0,
      currency: parsed.currency || "TRY",
      suggestedCategory: validCategories.includes(parsed.suggestedCategory ?? "")
        ? parsed.suggestedCategory!
        : validCategories[validCategories.length - 1],
      items: Array.isArray(parsed.items)
        ? parsed.items
            .filter((item) => item && typeof item.name === "string" && Number(item.price) > 0)
            .map((item) => ({
              name: item.name.trim(),
              price: Math.round(Number(item.price) * 100) / 100,
              suggestedCategory: validCategories.includes(item.suggestedCategory)
                ? item.suggestedCategory
                : validCategories[validCategories.length - 1],
            }))
        : [],
    };
  } catch (caught) {
    throw classifyAiClientError(caught, "receipt", lastModelUsed);
  } finally {
    aiRequestInFlight = false;
  }
}

export async function fetchLiveRates(currencies: string[]): Promise<FetchedRatesResult> {
  const requestedCurrencies =
    Array.isArray(currencies) && currencies.length > 0
      ? Array.from(new Set(currencies.map((c) => c.trim().toUpperCase()).filter(Boolean)))
      : ["USD", "EUR", "GBP"];

  const cacheKey = requestedCurrencies.slice().sort().join(",");
  const cached = ratesCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const prompt = [
    "Türkiye piyasası için güncel canlı altın ve döviz satış/alış fiyatlarını Türk Lirası (TRY) cinsinden web'den araştır.",
    "İstenen altın türleri (TRY cinsinden adet veya gram fiyatı):",
    "- gram: Gram Altın (24 ayar 1 gram TL)",
    "- ceyrek: Çeyrek Altın (TL)",
    "- yarim: Yarım Altın (TL)",
    "- tam: Tam Altın (TL)",
    "- cumhuriyet: Cumhuriyet Altını / Ata Altın (TL)",
    "- bilezik22: 22 Ayar Bilezik Gram Fiyatı (TL)",
    `İstenen döviz kurları (1 birim dövizin TL karşılığı): ${requestedCurrencies.join(", ")}.`,
    "SADECE aşağıdaki JSON formatında yanıt ver, başına veya sonuna başka açıklama yazma:",
    "{",
    '  "gold": { "gram": 0, "ceyrek": 0, "yarim": 0, "tam": 0, "cumhuriyet": 0, "bilezik22": 0 },',
    `  "fx": { ${requestedCurrencies.map((c) => `"${c}": 0`).join(", ")} }`,
    "}",
  ].join("\n");

  if (aiRequestInFlight) {
    throw new AiClientError(
      "Şu anda devam eden başka bir yapay zeka isteği var. Lütfen tamamlanmasını bekleyin.",
      {
        code: "client/request-in-flight",
        message: "Aynı anda yalnızca tek bir yapay zeka isteği çalıştırılabilir.",
        model: GEMINI_MODEL_FALLBACK_ORDER[0],
      }
    );
  }

  aiRequestInFlight = true;
  const ai = getFirebaseAI();
  let lastModelUsed: string = GEMINI_MODEL_FALLBACK_ORDER[0];

  const callRatesModel = async (modelName: string) => {
    const model = getGenerativeModel(ai, {
      model: modelName,
      tools: [{ googleSearch: {} }],
    });
    return model.generateContent(prompt);
  };

  try {
    const { result, modelUsed } = await generateWithModelFallback(callRatesModel);
    lastModelUsed = modelUsed;

    const rawText = result.response.text();
    const parsed = extractJsonObject(rawText);

    const goldRaw = (parsed.gold && typeof parsed.gold === "object" ? parsed.gold : {}) as Record<
      string,
      unknown
    >;
    const fxRaw = (parsed.fx && typeof parsed.fx === "object" ? parsed.fx : {}) as Record<
      string,
      unknown
    >;

    const gold: FetchedRatesResult["gold"] = {};
    for (const key of ["gram", "ceyrek", "yarim", "tam", "cumhuriyet", "bilezik22"] as const) {
      const val = Number(goldRaw[key]);
      if (Number.isFinite(val) && val > 0) {
        gold[key] = Math.round(val * 100) / 100;
      }
    }

    const fx: Record<string, number> = {};
    for (const code of requestedCurrencies) {
      const val = Number(fxRaw[code]);
      if (Number.isFinite(val) && val > 0) {
        fx[code] = Math.round(val * 10000) / 10000;
      }
    }

    const chunks = result.response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources = chunks
      .map((chunk) => ({
        title: chunk.web?.title || "Kaynak",
        uri: chunk.web?.uri || "",
      }))
      .filter((s) => s.uri.length > 0)
      .slice(0, 4);

    if (Object.keys(gold).length === 0 && Object.keys(fx).length === 0) {
      throw new Error("Güncel piyasa fiyatları alınamadı. Manuel olarak güncelleyebilirsiniz.");
    }

    const payload: FetchedRatesResult = {
      gold,
      fx,
      fetchedAt: new Date().toISOString(),
      sources,
    };

    ratesCache.set(cacheKey, {
      expiresAt: Date.now() + RATES_CACHE_TTL_MS,
      data: payload,
    });

    return payload;
  } catch (caught) {
    throw classifyAiClientError(caught, "rates", lastModelUsed);
  } finally {
    aiRequestInFlight = false;
  }
}
