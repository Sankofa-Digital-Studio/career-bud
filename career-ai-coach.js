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

  function attachCareerBudCoachControls(doc = globalThis.document) {
    if (!doc) return;
    const checkBtn = doc.getElementById("vacancyEvidenceCheckBtn");
    const outputEl = doc.getElementById("vacancyEvidenceOutput");
    if (!checkBtn || !outputEl) return;

    checkBtn.addEventListener("click", () => {
      const val = (id) => String((doc.getElementById(id) || {}).value || "").trim();
      const vacancyText = val("jobDescInput") || val("targetRole");
      if (!vacancyText) {
        outputEl.textContent = "Paste a job description or enter a target role first.";
        return;
      }

      const evidenceItems = [];
      const addRole = (titleId, bulletsId, fallbackTitle) => {
        const title = val(titleId) || fallbackTitle;
        const bullets = val(bulletsId);
        if (title || bullets) evidenceItems.push({ title, action: bullets, result: "" });
      };
      addRole("role1Title", "role1Bullets", "Role 1");
      addRole("role2Title", "role2Bullets", "Role 2");

      const proofs = [val("proof1"), val("proof2"), val("proof3")].filter(Boolean);
      if (proofs.length) {
        evidenceItems.push({ title: "Proof points", action: proofs.join(" "), result: "" });
      }
      const caps = val("capabilities");
      if (caps) {
        evidenceItems.push({ title: "Capabilities", action: caps, result: "" });
      }
      const quals = [val("degreeTitle"), val("modules")].filter(Boolean).join(" ");
      if (quals) {
        evidenceItems.push({ title: "Qualification & modules", action: quals, result: "" });
      }

      const result = matchEvidenceDeterministic(vacancyText, evidenceItems);
      outputEl.replaceChildren();

      const summary = doc.createElement("strong");
      summary.textContent = `Offline match ($0): ${result.matchPercent}% (${result.matched.length} matched, ${result.gaps.length} gaps)`;
      outputEl.appendChild(summary);

      if (result.matched.length) {
        const matchedLine = doc.createElement("div");
        matchedLine.textContent = "Matched: " + result.matched.map((m) => `${m.keyword} (${m.evidenceTitle})`).join(", ");
        outputEl.appendChild(matchedLine);
      }
      if (result.gaps.length) {
        const gapsLine = doc.createElement("div");
        gapsLine.textContent = "Missing / review honestly: " + result.gaps.join(", ");
        outputEl.appendChild(gapsLine);
      }
    });
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => attachCareerBudCoachControls(), { once: true });
    } else {
      attachCareerBudCoachControls();
    }
  }

  return {
    matchEvidenceDeterministic,
    requestCareerCoach,
    attachCareerBudCoachControls,
  };
});
