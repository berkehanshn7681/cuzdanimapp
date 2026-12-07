import test from "node:test";
import assert from "node:assert/strict";
import { GEMINI_MODEL_FALLBACK_ORDER } from "../constants/aiModels";
import {
  getErrorInfo,
  isModelUnavailableError,
  sanitizeTechnicalMessage,
} from "./geminiClient";

test("GEMINI_MODEL_FALLBACK_ORDER enforces exact 3-model fallback chain", () => {
  assert.deepEqual(GEMINI_MODEL_FALLBACK_ORDER, [
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.5-flash-lite",
  ]);
});

test("isModelUnavailableError matches missing/unsupported models but not quota or App Check errors", () => {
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
