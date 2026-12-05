/*
 * CareerBud Client AI Coach with 100% Offline Deterministic Fallback ($0)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.SankofaCareerAiCoach = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const STOP_WORDS = new Set([
    "the", "and", "for", "with", "that", "this", "from", "will", "your", "have", "must", "able", "work", "role",
  ]);

  function tokenizeKeywords(text) {
    return Array.from(
      new Set(
        String(text || "")
          .toLowerCase()
          .replace(/[^a-z0-9+#/\s-]/g, " ")
          .split(/\s+/)
          .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
      )
    );
  }

  /**
   * 100% offline deterministic vacancy-to-evidence gap mapper ($0 cost, instant fallback).
   */
  function matchEvidenceDeterministic(vacancyText, evidenceItems = []) {
    const reqTokens = tokenizeKeywords(vacancyText).slice(0, 25);
    const evidencePool = evidenceItems.map((item) => ({
      title: String(item?.title || "Work Evidence"),
      tokens: new Set(tokenizeKeywords(`${item?.title || ""} ${item?.action || ""} ${item?.result || ""}`)),
    }));

    const matched = [];
    const gaps = [];
    for (const token of reqTokens) {
      const hit = evidencePool.find((e) => e.tokens.has(token));
      if (hit) matched.push({ keyword: token, evidenceTitle: hit.title });
      else gaps.push(token);
    }

    return {
      mode: "deterministic-offline",
      costUsd: 0,
      matchPercent: reqTokens.length ? Math.round((matched.length / reqTokens.length) * 100) : 0,
      matched,
      gaps: gaps.slice(0, 10),
    };
  }

  async function requestCareerCoach({ endpoint = "/api/career-coach", payload, fetchImpl = globalThis.fetch }) {
    try {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) return data;
      return { ok: false, fallbackUsed: true, error: data.error || `HTTP ${res.status}` };
    } catch {
      return { ok: false, fallbackUsed: true, error: "OFFLINE" };
    }
  }

  return {
    matchEvidenceDeterministic,
    requestCareerCoach,
  };
});
