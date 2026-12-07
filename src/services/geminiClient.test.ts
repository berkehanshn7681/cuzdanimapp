import test from "node:test";
import assert from "node:assert/strict";
import { GEMINI_MODEL_FALLBACK_ORDER } from "../constants/aiModels";
import {
  OVERLOAD_RETRY_DELAYS_MS,
  QUOTA_COOLDOWN_SECONDS,
  classifyAiClientError,
  generateWithModelFallback,
  getErrorInfo,
  isModelUnavailableError,
  isOverloadError,
  isQuotaError,
  sanitizeTechnicalMessage,
} from "./geminiClient";

test("GEMINI_MODEL_FALLBACK_ORDER enforces exact 3-model fallback chain", () => {
  assert.deepEqual(GEMINI_MODEL_FALLBACK_ORDER, [
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.5-flash-lite",
  ]);
  assert.deepEqual(OVERLOAD_RETRY_DELAYS_MS, [1000, 3000]);
  assert.equal(QUOTA_COOLDOWN_SECONDS, 60);
});

test("overload errors (429 GEMINI_DEVELOPER_OVERLOADED, 503 unavailable) are separated from quota errors", () => {
  const overloaded429 = {
    code: "AI/fetch-error",
    customData: { httpStatus: 429 },
    message: '[429] "Gemini Developer API is overloaded" (reason: GEMINI_DEVELOPER_OVERLOADED)',
  };
  assert.equal(isOverloadError(overloaded429), true);
  assert.equal(isQuotaError(overloaded429), false);
  assert.equal(isModelUnavailableError(overloaded429), false);

  const unavailable503 = {
    code: "AI/fetch-error",
    status: 503,
    message: "Service is temporarily unavailable",
  };
  assert.equal(isOverloadError(unavailable503), true);
  assert.equal(isQuotaError(unavailable503), false);

  const freeTierQuota429 = {
    code: "AI/fetch-error",
    status: 429,
    message:
      '[429] "Quota exceeded for metric generate_content_free_tier_requests, limit: 5, Generate content requests per minute limit exceeded on Free Tier."',
  };
  assert.equal(isQuotaError(freeTierQuota429), true);
  assert.equal(isOverloadError(freeTierQuota429), false);
  assert.equal(isModelUnavailableError(freeTierQuota429), false);

  const perMinuteFreeTierOnly = {
    code: "AI/fetch-error",
    status: 429,
    message: "Requests per minute limit exceeded on Free Tier",
  };
  assert.equal(isQuotaError(perMinuteFreeTierOnly), true);
  assert.equal(isOverloadError(perMinuteFreeTierOnly), false);
});

test("isModelUnavailableError matches missing/unsupported models but not quota, overload, or App Check errors", () => {
  assert.equal(
    isModelUnavailableError({
      code: "AI/fetch-error",
      status: 404,
      message: "models/gemini-3.8-flash is not found for API version v1beta",
    }),
    true
  );
  assert.equal(
    isModelUnavailableError({
      code: "AI/response-error",
      message: "Model gemini-3.7-flash is deprecated or unsupported",
    }),
    true
  );
  assert.equal(
    isModelUnavailableError({
      code: "AI/fetch-error",
      status: 429,
      message: "RESOURCE_EXHAUSTED quota exceeded",
    }),
    false
  );
  assert.equal(
    isModelUnavailableError({
      code: "AI/fetch-error",
      status: 403,
      message: "App Check token is invalid",
    }),
    false
  );
});

test("generateWithModelFallback retries 2x (1s, 3s) on overload and falls back across all 3 models recording error codes", async () => {
  const calls: string[] = [];
  const sleeps: number[] = [];

  await assert.rejects(
    () =>
      generateWithModelFallback(
        async (model) => {
          calls.push(model);
          throw {
            code: "AI/fetch-error",
            status: model === "gemini-3.5-flash-lite" ? 503 : 429,
            message:
              model === "gemini-3.5-flash-lite"
                ? "Service unavailable"
                : '[429] "Gemini Developer API is overloaded" (reason: GEMINI_DEVELOPER_OVERLOADED)',
          };
        },
        {
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        }
      ),
    (err: unknown) => {
      const wrapped = err as {
        attempts?: Array<{ model: string; code: string; messageSummary: string }>;
        sawOverload?: boolean;
      };
      assert.equal(wrapped.sawOverload, true);
      assert.equal(wrapped.attempts?.length, 3);
      assert.equal(wrapped.attempts?.[0].model, "gemini-3.8-flash");
      assert.equal(wrapped.attempts?.[0].code, "AI/fetch-error (429)");
      assert.ok(wrapped.attempts?.[0].messageSummary.includes("overloaded"));
      assert.equal(wrapped.attempts?.[2].model, "gemini-3.5-flash-lite");
      assert.equal(wrapped.attempts?.[2].code, "AI/fetch-error (503)");
      return true;
    }
  );

  assert.deepEqual(calls, [
    "gemini-3.8-flash",
    "gemini-3.8-flash",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.7-flash",
    "gemini-3.7-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
  ]);
  assert.deepEqual(sleeps, [1000, 3000, 1000, 3000, 1000, 3000]);
});

test("generateWithModelFallback skips retries on 404, retries overload on next model, and succeeds when fallback recovers", async () => {
  const calls: string[] = [];
  const sleeps: number[] = [];
  let flash37Count = 0;

  const res = await generateWithModelFallback(
    async (model) => {
      calls.push(model);
      if (model === "gemini-3.8-flash") {
        throw {
          code: "AI/fetch-error",
          status: 404,
          message: "models/gemini-3.8-flash is not found",
        };
      }
      if (model === "gemini-3.7-flash") {
        flash37Count += 1;
        if (flash37Count === 1) {
          throw {
            code: "AI/fetch-error",
            status: 429,
            message: "Gemini Developer API is overloaded",
          };
        }
        return "ok-3.7";
      }
      throw new Error("Should not reach 3.5");
    },
    {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    }
  );

  assert.equal(res.result, "ok-3.7");
  assert.equal(res.modelUsed, "gemini-3.7-flash");
  assert.deepEqual(calls, ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.7-flash"]);
  assert.deepEqual(sleeps, [1000]);
  assert.equal(res.attempts[0].model, "gemini-3.8-flash");
  assert.equal(res.attempts[0].code, "AI/fetch-error (404)");
});

test("generateWithModelFallback tries each model at most once on quota errors with zero sleeps and moves straight to next model", async () => {
  const calls: string[] = [];
  const sleeps: number[] = [];

  await assert.rejects(
    () =>
      generateWithModelFallback(
        async (model) => {
          calls.push(model);
          throw {
            code: "AI/fetch-error",
            status: 429,
            message:
              'Quota exceeded for metric generate_content_free_tier_requests, limit: 5, per minute limit exceeded on Free Tier.',
          };
        },
        {
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        }
      ),
    (err: unknown) => {
      const wrapped = err as {
        attempts?: Array<{ model: string; code: string; messageSummary: string }>;
        sawQuota?: boolean;
        sawOverload?: boolean;
      };
      assert.equal(wrapped.sawQuota, true);
      assert.equal(wrapped.sawOverload, false);
      assert.deepEqual(
        wrapped.attempts?.map((a) => ({ model: a.model, code: a.code })),
        [
          { model: "gemini-3.8-flash", code: "AI/fetch-error (429)" },
          { model: "gemini-3.7-flash", code: "AI/fetch-error (429)" },
          { model: "gemini-3.5-flash-lite", code: "AI/fetch-error (429)" },
        ]
      );
      assert.ok(wrapped.attempts?.[0].messageSummary.includes("Quota exceeded"));
      return true;
    }
  );

  assert.deepEqual(calls, [
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.5-flash-lite",
  ]);
  assert.deepEqual(sleeps, []);
});

test("generateWithModelFallback immediately falls back from quota 3.8 to 3.7 and succeeds", async () => {
  const calls: string[] = [];
  const sleeps: number[] = [];

  const res = await generateWithModelFallback(
    async (model) => {
      calls.push(model);
      if (model === "gemini-3.8-flash") {
        throw {
          code: "AI/fetch-error",
          status: 429,
          message: "RESOURCE_EXHAUSTED: Free Tier quota exceeded",
        };
      }
      return "ok-fallback";
    },
    {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    }
  );

  assert.equal(res.result, "ok-fallback");
  assert.equal(res.modelUsed, "gemini-3.7-flash");
  assert.deepEqual(calls, ["gemini-3.8-flash", "gemini-3.7-flash"]);
  assert.deepEqual(sleeps, []);
});

test("sanitizeTechnicalMessage redacts secrets and emails while preserving diagnostic text", () => {
  const raw =
    "AI/fetch-error: https://generativelanguage.googleapis.com?key=AIzaSySecretKey1234567890abcd for kisi@example.com failed with 404";
  const clean = sanitizeTechnicalMessage(raw);
  assert.equal(clean.includes("AIzaSySecretKey"), false);
  assert.equal(clean.includes("kisi@example.com"), false);
  assert.ok(clean.includes("AI/fetch-error"));
  assert.ok(clean.includes("404"));
});

test("getErrorInfo extracts code, customData httpStatus, and message", () => {
  const info = getErrorInfo({
    code: "AI/fetch-error",
    customData: { httpStatus: 404 },
    message: "Not found",
  });
  assert.equal(info.code, "AI/fetch-error");
  assert.equal(info.status, 404);
  assert.equal(info.message, "Not found");
});

test("classifyAiClientError returns exact overload vs 60s quota messages and per-model attempt summaries", () => {
  const overloadErr = classifyAiClientError(
    {
      rawError: {
        code: "AI/fetch-error",
        status: 429,
        message: '[429] "Gemini Developer API is overloaded" (reason: GEMINI_DEVELOPER_OVERLOADED)',
      },
      attempts: [
        { model: "gemini-3.8-flash", code: "AI/fetch-error (429)", messageSummary: "overloaded" },
        { model: "gemini-3.7-flash", code: "AI/fetch-error (429)", messageSummary: "overloaded" },
        { model: "gemini-3.5-flash-lite", code: "AI/fetch-error (429)", messageSummary: "overloaded" },
      ],
      sawOverload: true,
      sawQuota: false,
    },
    "receipt",
    "gemini-3.8-flash"
  );
  assert.equal(
    overloadErr.message,
    "Gemini şu an yoğun. Birkaç dakika sonra tekrar deneyin veya harcamayı manuel girin."
  );
  assert.equal(overloadErr.retryAfterSeconds, undefined);
  assert.equal(overloadErr.technicalDetails.attempts?.length, 3);

  const quotaErr = classifyAiClientError(
    {
      rawError: {
        code: "AI/fetch-error",
        status: 429,
        message: "Quota exceeded for metric generate_content_free_tier_requests",
      },
      attempts: [
        { model: "gemini-3.8-flash", code: "AI/fetch-error (429)", messageSummary: "Quota exceeded" },
        { model: "gemini-3.7-flash", code: "AI/fetch-error (429)", messageSummary: "Quota exceeded" },
        {
          model: "gemini-3.5-flash-lite",
          code: "AI/fetch-error (429)",
          messageSummary: "Quota exceeded",
        },
      ],
      sawOverload: false,
      sawQuota: true,
    },
    "receipt",
    "gemini-3.8-flash"
  );
  assert.equal(
    quotaErr.message,
    "Dakikalık ücretsiz istek sınırı doldu. Yaklaşık 1 dakika bekleyip tekrar deneyin."
  );
  assert.equal(quotaErr.retryAfterSeconds, 60);
  assert.equal(quotaErr.technicalDetails.attempts?.length, 3);
});
