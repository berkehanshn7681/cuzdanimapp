import { getGenerativeModel, Schema } from "firebase/ai";
import { getAppCheckStatus, getFirebaseAI } from "../firebase";
import type { FetchedRatesResult, ReceiptAnalysisResult } from "../types/finance";

const PRIMARY_FLASH_MODEL = "gemini-2.5-flash";
const FALLBACK_FLASH_MODEL = "gemini-2.0-flash";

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

function getErrorInfo(error: unknown): { code: string; status?: number; message: string } {
  if (!error || typeof error !== "object") {
    return { code: "", message: String(error ?? "") };
  }
  const errObj = error as {
    code?: unknown;
    status?: unknown;
    message?: unknown;
    customData?: { httpStatus?: unknown };
  };
  const code = typeof errObj.code === "string" ? errObj.code : "";
  const message = typeof errObj.message === "string" ? errObj.message : String(error);
  const status =
    typeof errObj.status === "number"
      ? errObj.status
      : typeof errObj.customData?.httpStatus === "number"
      ? errObj.customData.httpStatus
      : undefined;
  return { code, status, message };
}

function isQuotaError(error: unknown): boolean {
  const { code, status, message } = getErrorInfo(error);
  return (
    status === 429 ||
    code.includes("429") ||
    message.includes("429") ||
    message.includes("RESOURCE_EXHAUSTED") ||
    message.toLowerCase().includes("quota")
  );
}

function isAppCheckOrAuthError(error: unknown): boolean {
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

function isModelNotFoundError(error: unknown): boolean {
  const { status, message } = getErrorInfo(error);
  return (
    status === 404 ||
    message.includes("404") ||
    message.includes("NOT_FOUND") ||
    message.toLowerCase().includes("not found")
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const { status, message } = getErrorInfo(err);
      const retryable =
        status === 429 ||
        status === 503 ||
        message.includes("UNAVAILABLE") ||
        message.includes("503");
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
    }
  }
  throw lastError;
}

function classifyAiClientError(error: unknown, context: "receipt" | "rates"): Error {
  const appCheckStatus = getAppCheckStatus();
  if (appCheckStatus.error || isAppCheckOrAuthError(error)) {
    return new Error(
      context === "rates"
        ? "Güvenlik doğrulaması (App Check / reCAPTCHA) tamamlanamadığı için canlı fiyat çekilemedi. Reklam engelleyiciniz varsa bu site için kapatıp tekrar deneyebilir veya fiyatları manuel güncelleyebilirsiniz."
        : "Güvenlik doğrulaması (App Check / reCAPTCHA) tamamlanamadığı için fiş okunamadı. Reklam engelleyiciniz varsa bu site için kapatıp tekrar deneyebilir veya harcamayı manuel girebilirsiniz."
    );
  }

  if (isQuotaError(error)) {
    return new Error(
      context === "rates"
        ? "Güncel fiyat çekme ücretsiz kotası geçici olarak doldu. Kısa süre sonra tekrar deneyebilir veya fiyatları manuel güncelleyebilirsiniz."
        : "Fiş okuma istek sınırı geçici olarak doldu. Kısa bir süre sonra tekrar deneyebilir veya harcamayı manuel girebilirsiniz."
    );
  }

  const { message } = getErrorInfo(error);
  if (message.toLowerCase().includes("network") || message.toLowerCase().includes("offline")) {
    return new Error(
      context === "rates"
        ? "İnternet bağlantısı kurulamadı. Çevrimdışıyken fiyatları manuel olarak güncelleyebilirsiniz."
        : "İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin veya harcamayı manuel girin."
    );
  }

  if (error instanceof Error && error.message.includes("toplam tutar")) {
    return error;
  }

  return new Error(
    context === "rates"
      ? "Güncel piyasa fiyatları şu anda alınamadı. Fiyatları manuel olarak güncelleyebilirsiniz."
      : "Fiş analiz edilemedi. Daha aydınlık ve düz bir fotoğraf deneyebilir veya harcamayı manuel girebilirsiniz."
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
    throw new Error("Fiş görseli bulunamadı.");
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

  const ai = getFirebaseAI();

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
    return withRetry(() =>
      model.generateContent([
        {
          type: "inlineData",
          inlineData: {
            mimeType: params.mimeType || "image/jpeg",
            data: params.imageBase64,
          },
        },
        prompt,
      ])
    );
  };

  try {
    let result;
    try {
      result = await callModel(PRIMARY_FLASH_MODEL);
    } catch (primaryErr) {
      if (isModelNotFoundError(primaryErr)) {
        result = await callModel(FALLBACK_FLASH_MODEL);
      } else {
        throw primaryErr;
      }
    }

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
  } catch (error) {
    throw classifyAiClientError(error, "receipt");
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

  const ai = getFirebaseAI();

  const callRatesModel = async (modelName: string) => {
    const model = getGenerativeModel(ai, {
      model: modelName,
      tools: [{ googleSearch: {} }],
    });
    return withRetry(() => model.generateContent(prompt), 1);
  };

  try {
    let result;
    try {
      result = await callRatesModel(PRIMARY_FLASH_MODEL);
    } catch (primaryErr) {
      if (isModelNotFoundError(primaryErr)) {
        result = await callRatesModel(FALLBACK_FLASH_MODEL);
      } else {
        throw primaryErr;
      }
    }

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
  } catch (error) {
    throw classifyAiClientError(error, "rates");
  }
}
