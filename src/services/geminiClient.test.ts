import test from "node:test";
import assert from "node:assert/strict";
import { GEMINI_MODEL_FALLBACK_ORDER } from "../constants/aiModels";
import {
  OVERLOAD_RETRY_DELAYS_MS,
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

  const quota429 = {
    code: "AI/fetch-error",
    status: 429,
    message: "RESOURCE_EXHAUSTED: Quota exceeded for metric requests",
  };
  assert.equal(isQuotaError(quota429), true);
  assert.equal(isOverloadError(quota429), false);
  assert.equal(isModelUnavailableError(quota429), false);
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
        attempts?: Array<{ model: string; code: string }>;
        sawOverload?: boolean;
      };
      assert.equal(wrapped.sawOverload, true);
      assert.deepEqual(wrapped.attempts, [
        { model: "gemini-3.8-flash", code: "AI/fetch-error (429)" },
        { model: "gemini-3.7-flash", code: "AI/fetch-error (429)" },
        { model: "gemini-3.5-flash-lite", code: "AI/fetch-error (503)" },
      ]);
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
  assert.deepEqual(res.attempts, [{ model: "gemini-3.8-flash", code: "AI/fetch-error (404)" }]);
});

test("generateWithModelFallback stops immediately without retries on RESOURCE_EXHAUSTED quota error", async () => {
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
            message: "RESOURCE_EXHAUSTED: Quota exceeded",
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
        attempts?: Array<{ model: string; code: string }>;
        sawOverload?: boolean;
      };
      assert.equal(wrapped.sawOverload, false);
      assert.deepEqual(wrapped.attempts, [
        { model: "gemini-3.8-flash", code: "AI/fetch-error (429)" },
      ]);
      return true;
    }
  );

  assert.deepEqual(calls, ["gemini-3.8-flash"]);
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

test("classifyAiClientError shows exact overload message for 429 overload and quota message for RESOURCE_EXHAUSTED", () => {
  const overloadErr = classifyAiClientError(
    {
      rawError: {
        code: "AI/fetch-error",
        status: 429,
        message: '[429] "Gemini Developer API is overloaded" (reason: GEMINI_DEVELOPER_OVERLOADED)',
      },
      attempts: [
        { model: "gemini-3.8-flash", code: "AI/fetch-error (429)" },
        { model: "gemini-3.7-flash", code: "AI/fetch-error (429)" },
        { model: "gemini-3.5-flash-lite", code: "AI/fetch-error (429)" },
      ],
      sawOverload: true,
    },
    "receipt",
    "gemini-3.8-flash"
  );
  assert.equal(
    overloadErr.message,
    "Gemini şu an yoğun. Birkaç dakika sonra tekrar deneyin veya harcamayı manuel girin."
  );
  assert.equal(overloadErr.technicalDetails.attempts?.length, 3);
  assert.ok(overloadErr.technicalDetails.model.includes("gemini-3.8-flash (AI/fetch-error (429))"));

  const quotaErr = classifyAiClientError(
    {
      rawError: {
        code: "AI/fetch-error",
        status: 429,
        message: "RESOURCE_EXHAUSTED: Quota exceeded",
      },
      attempts: [{ model: "gemini-3.8-flash", code: "AI/fetch-error (429)" }],
      sawOverload: false,
    },
    "receipt",
    "gemini-3.8-flash"
  );
  assert.ok(quotaErr.message.includes("istek sınırı"));
  assert.equal(
    quotaErr.message.includes("Gemini şu an yoğun"),
    false
  );
});
