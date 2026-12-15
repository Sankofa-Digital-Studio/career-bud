/*
 * CareerBud Phase 2 — Guarded STAR Interview Voice Coach & Vacancy-to-Evidence Mapper
 * - POPIA stateless (store: false) + Paid Tier enforcement
 * - Uses gemini-3.5-transcribe (optional audio), gemini-decision-1 (0 output tokens STAR scoring),
 *   and gemini-3.5-flash-lite (concise coaching / gap mapping)
 */

const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1/interactions";
const DECISIONS_URL = "https://generativelanguage.googleapis.com/v1beta/decisions";
const MODEL_FLASH_LITE = "gemini-3.5-flash-lite";
const MODEL_TRANSCRIBE = "gemini-3.5-transcribe";
const MODEL_DECISION = "gemini-decision-1";

const weeklyCounters = new Map();

function extractText(data) {
  if (!data || typeof data !== "object") return "";
  if (typeof data.output_text === "string") return data.output_text.trim();
  const list = Array.isArray(data.outputs) ? data.outputs : Array.isArray(data.steps) ? data.steps : [];
  return list
    .flatMap((i) => (typeof i?.text === "string" ? [i.text] : (i?.content || []).map((c) => c?.text || "")))
    .join("\n")
    .trim();
}

function weekKey(userKey) {
  const now = new Date();
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((now - startOfYear) / 86400000 + startOfYear.getUTCDay() + 1) / 7);
  return `${String(userKey || "anon").slice(0, 64)}:${now.getUTCFullYear()}-W${weekNum}`;
}

function createCareerCoachHandler({ fetchImpl = globalThis.fetch, env = process.env, counter = weeklyCounters } = {}) {
  return async function handler(req, res) {
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(body));
    };

    if (req.method !== "POST") return send(405, { error: "Method not allowed" });

    if (String(env.GEMINI_BILLING_TIER || "free").trim().toLowerCase() !== "paid") {
      return send(403, {
        error: "POPIA_PAID_TIER_REQUIRED",
        detail: "Set GEMINI_BILLING_TIER=paid so candidate CVs and STAR recordings are never used for training.",
      });
    }

    const apiKey = String(env.GEMINI_API_KEY || "").trim();
    if (!apiKey) return send(503, { error: "GEMINI_API_KEY not configured" });

    let body;
    try {
      body = typeof req.body === "object" && req.body ? req.body : JSON.parse(req.body || "{}");
    } catch {
      return send(400, { error: "Invalid JSON body" });
    }
    const mode = String(body.mode || "").trim();
    const userId = String(req.headers["x-client-id"] || req.headers["x-forwarded-for"] || "anon");
    const weeklyCap = Number(env.CAREERBUD_WEEKLY_AI_CAP || 5);
    const wk = weekKey(userId);
    const used = Number(counter.get(wk) || 0);

    if (used >= weeklyCap) {
      return send(429, {
        error: "WEEKLY_COACH_CAP_REACHED",
        detail: `Free weekly AI review cap (${weeklyCap}) reached. Offline STAR rubric & keyword matcher remain unlimited.`,
      });
    }

    try {
      if (mode === "star-coach") {
        let transcript = String(body.transcript || "").trim();
        if (!transcript && body.audioBase64) {
          const txRes = await fetchImpl(INTERACTIONS_URL, {
            method: "POST",
            headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              model: MODEL_TRANSCRIBE,
              store: false,
              input: [
                { type: "text", text: "Transcribe this 90-second job interview STAR response verbatim." },
                { type: "audio", data: String(body.audioBase64), mime_type: String(body.audioMimeType || "audio/webm") },
              ],
            }),
          });
          if (!txRes.ok) throw new Error(`Transcribe failed (${txRes.status})`);
          transcript = extractText(await txRes.json());
        }

        if (!transcript) return send(400, { error: "transcript or audioBase64 is required" });

        // 0-output-token STAR rubric scoring via gemini-decision-1
        const decRes = await fetchImpl(DECISIONS_URL, {
          method: "POST",
          headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: MODEL_DECISION,
            input: `Question: ${body.question || "Tell me about a workplace challenge."}\nCandidate Answer:\n${transcript.slice(0, 2500)}`,
            questions: {
              has_situation: { type: "noul", instructions: "Does the candidate state a clear specific Situation or context?" },
              has_task: { type: "noul", instructions: "Does the candidate clarify their individual Task or responsibility?" },
              has_action: { type: "noul", instructions: "Does the candidate describe concrete Actions they personally took?" },
              has_result: { type: "noul", instructions: "Does the candidate state a measurable or observable Result?" },
            },
          }),
        });
        if (!decRes.ok) throw new Error(`STAR decision scoring failed (${decRes.status})`);
        const answers = (await decRes.json()).answers || {};

        const tipRes = await fetchImpl(INTERACTIONS_URL, {
          method: "POST",
          headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: MODEL_FLASH_LITE,
            store: false,
            system_instruction:
              "You are a South African TVET/graduate career coach. Give 2 crisp sentences on how to tighten this 90-second STAR answer without inventing fake achievements.",
            input: transcript.slice(0, 2500),
          }),
        });
        if (!tipRes.ok) throw new Error(`STAR coaching failed (${tipRes.status})`);
        const tip = extractText(await tipRes.json());

        counter.set(wk, used + 1);
        return send(200, {
          ok: true,
          mode: "star-coach",
          transcript,
          decisionOutputTokens: 0,
          starScores: {
            situation: Number(answers.has_situation?.noul ?? 0),
            task: Number(answers.has_task?.noul ?? 0),
            action: Number(answers.has_action?.noul ?? 0),
            result: Number(answers.has_result?.noul ?? 0),
          },
          coachingTip: tip,
          reviewsRemainingThisWeek: Math.max(0, weeklyCap - (used + 1)),
        });
      }

      if (mode === "vacancy-match") {
        const vacancyText = String(body.vacancyText || "").trim();
        const evidenceItems = Array.isArray(body.evidenceItems) ? body.evidenceItems : [];
        if (!vacancyText) return send(400, { error: "vacancyText is required" });

        const matchRes = await fetchImpl(INTERACTIONS_URL, {
          method: "POST",
          headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: MODEL_FLASH_LITE,
            store: false,
            system_instruction:
              "Map a candidate's verified work evidence items to a South African job/WIL vacancy. List matched evidence and honest gaps in <= 5 short bullet points. Never fabricate qualifications.",
            input: `Vacancy:\n${vacancyText.slice(0, 2000)}\n\nCandidate Evidence:\n${JSON.stringify(evidenceItems.slice(0, 12))}`,
          }),
        });
        if (!matchRes.ok) throw new Error(`Vacancy match failed (${matchRes.status})`);
        const summary = extractText(await matchRes.json());

        counter.set(wk, used + 1);
        return send(200, {
          ok: true,
          mode: "vacancy-match",
          model: MODEL_FLASH_LITE,
          gapAnalysis: summary,
          reviewsRemainingThisWeek: Math.max(0, weeklyCap - (used + 1)),
        });
      }

      return send(400, { error: 'Unsupported mode; use "star-coach" or "vacancy-match"' });
    } catch (err) {
      return send(502, { error: "CAREER_COACH_FAILED", detail: err?.message || "Unexpected error" });
    }
  };
}

const defaultHandler = createCareerCoachHandler();
defaultHandler.createCareerCoachHandler = createCareerCoachHandler;
module.exports = defaultHandler;
