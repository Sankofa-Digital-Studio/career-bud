import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createCareerCoachHandler } = require("../api/career-coach.js");
const clientCoach = require("../career-ai-coach.js");

test("deterministic offline vacancy-to-evidence matcher identifies matches and gaps at $0", () => {
  const result = clientCoach.matchEvidenceDeterministic(
    "Seeking TVET Office Admin WIL intern skilled in Excel reconciliations, filing, and customer service.",
    [{ title: "Campus Lab Admin", action: "Built Excel reconciliations and organized filing records", result: "Cut errors 30%" }]
  );
  assert.equal(result.costUsd, 0);
  assert.ok(result.matched.some((m) => m.keyword === "excel"));
  assert.ok(result.gaps.includes("customer"));
});

test("star-coach enforces POPIA Paid Tier, transcribes audio, scores STAR via gemini-decision-1 (0 output tokens), and coaches", async () => {
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (body.model === "gemini-3.5-transcribe") {
      return { ok: true, json: async () => ({ output_text: "During WIL I reconciled 120 invoices and cut errors by 30%." }) };
    }
    if (url.includes("/v1beta/decisions")) {
      assert.equal(body.model, "gemini-decision-1");
      return {
        ok: true,
        json: async () => ({
          answers: {
            has_situation: { type: "noul", noul: 0.9 },
            has_task: { type: "noul", noul: 0.8 },
            has_action: { type: "noul", noul: 0.95 },
            has_result: { type: "noul", noul: 0.92 },
          },
        }),
      };
    }
    assert.equal(body.model, "gemini-3.5-flash-lite");
    assert.equal(body.store, false);
    return { ok: true, json: async () => ({ output_text: "Strong measurable result; name the exact tool you used." }) };
  };

  const handler = createCareerCoachHandler({
    fetchImpl: fakeFetch,
    env: { GEMINI_BILLING_TIER: "paid", GEMINI_API_KEY: "AIza-test", CAREERBUD_WEEKLY_AI_CAP: "3" },
    counter: new Map(),
  });

  let statusCode = 0;
  let outBody = "";
  const req = {
    method: "POST",
    headers: { "x-client-id": "cand-1" },
    body: { mode: "star-coach", audioBase64: "UklGRg==", audioMimeType: "audio/webm" },
  };
  const res = {
    statusCode: 200,
    setHeader() {},
    end(chunk) {
      statusCode = this.statusCode;
      outBody = chunk;
    },
  };

  await handler(req, res);
  assert.equal(statusCode, 200);
  const parsed = JSON.parse(outBody);
  assert.equal(parsed.decisionOutputTokens, 0);
  assert.equal(parsed.starScores.result, 0.92);
  assert.match(parsed.coachingTip, /measurable result/);
});
