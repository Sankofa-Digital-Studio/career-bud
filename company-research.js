(function (root) {
  "use strict";

  const COMPANY_LIMIT = 30;
  const CYCLE_DAYS = 30;
  const DAY = 86_400_000;
  const HEADERS = ["Organisation Name", "Track Key", "HR Email", "Website URL", "Research Note", "Audience"];
  const STORED_IMPORTS = "careerbud_company_import_cycle_v1";

  class UserFacingError extends Error {
    constructor(code, message, type = "error", details) {
      super(message);
      this.code = code;
      this.type = type;
      this.details = details;
    }
  }

  function publicWebsite(value) {
    const raw = value.trim();
    if (!raw) throw new UserFacingError("SITE-URL", "Enter a website address before fetching a note.", "warning");
    const explicitScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(raw);
    const url = new URL(explicitScheme ? raw : "https://" + raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
      !url.hostname.includes(".") || /(?:^|\.)(?:localhost|local|internal)$/i.test(url.hostname) ||
      /^\d+(?:\.\d+){3}$/.test(url.hostname) || url.hostname.includes(":")) {
      throw new UserFacingError("SITE-URL", "Use the organisation’s public website address.", "warning");
    }
    url.hash = "";
    return url;
  }

  function requestFailure(status, details) {
    const code = status ? "SITE-" + status : "SITE-UNAVAILABLE";
    if (status === 404 || status === 410) return new UserFacingError(code, "That page could not be found. Check the website address or try its homepage.", "warning", details);
    if (status === 401 || status === 403) return new UserFacingError(code, "The website needs a sign-in or blocks access. Try a public About or Careers page, or add the note manually.", "warning", details);
    if (status === 429) return new UserFacingError(code, "Too many checks were requested. Wait a few minutes and try again.", "warning", details);
    if (status === 424 || status === 408) return new UserFacingError(code, "The website did not answer. Wait briefly, then try its homepage or add a note manually.", "warning", details);
    if (status >= 400 && status < 500) return new UserFacingError(code, "The website could not be checked. Confirm the address and try a public page.", "warning", details);
    return new UserFacingError(code, "The website check is temporarily unavailable. Try again shortly, or add the note manually.", "error", details);
  }

  function cleanText(value) {
    return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 1200) : "";
  }

  async function fetchWebsiteMetadata(url, { signal, onResponse = () => {} } = {}) {
    const request = new URL("https://api.microlink.io/");
    request.searchParams.set("url", url.href);
    const response = await fetch(request, { signal });
    if (!response.ok) throw requestFailure(response.status, { httpStatus: response.status });
    onResponse();
    if (response.status === 204) throw new UserFacingError("SITE-204", "The page returned no research details. Try its About page or add a note manually.", "warning");
    let data;
    try { data = await response.json(); }
    catch (error) {
      if (signal?.aborted) throw error;
      throw new UserFacingError("SITE-RESPONSE", "The website check returned an unreadable reply. Try again or add a note manually.", "error", { httpStatus: response.status });
    }
    if (data?.status !== "success") {
      const status = [data?.statusCode, data?.data?.statusCode, data?.data?.response?.statusCode]
        .map(Number).find(value => Number.isInteger(value) && value >= 400 && value <= 599);
      const details = { httpStatus: response.status, upstreamStatus: status, reason: cleanText(data?.code) };
      if (status) throw requestFailure(status, details);
      if (["ERATE", "ECONCURRENCY"].includes(data?.code)) throw requestFailure(429, details);
      if (["EPROXYNEEDED", "EFORBIDDENURL"].includes(data?.code)) throw requestFailure(403, details);
      if (["EUNREACHABLE", "ETIMEOUT", "EBRWSRTIMEOUT"].includes(data?.code)) throw requestFailure(424, details);
      throw new UserFacingError("SITE-SOURCE", "The page could not be read. Try the organisation’s homepage or add your own research note.", "warning", details);
    }
    const dropped = /^(access denied|forbidden|attention required|just a moment|verify you are human|checking your browser|page not found|404\b|sign in|log in)/i;
    const meta = {
      title: cleanText(data.data?.title),
      description: cleanText(data.data?.description),
      publisher: cleanText(data.data?.publisher)
    };
    if (!(meta.title || meta.description) || dropped.test(meta.title)) {
      throw new UserFacingError("SITE-NO-DETAILS", "The page did not provide usable research details. Try its About or Careers page, or write a note manually.", "warning");
    }
    return meta;
  }

  function parseCompanyFile(text, tracks) {
    const rows = [];
    let row = [], field = "", quoted = false, endedQuote = false;
    const csv = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const pushField = () => { row.push(field.trim()); field = ""; endedQuote = false; };
    const pushRow = () => {
      pushField();
      if (row.some(Boolean)) rows.push(row);
      if (rows.length > COMPANY_LIMIT + 1) throw new UserFacingError("CSV-FILE-LIMIT", "A file can contain at most 30 company rows. Remove the extra rows before trying again.", "warning");
      row = [];
    };
    for (let index = 0; index < csv.length; index++) {
      const char = csv[index];
      if (quoted) {
        if (char !== '"') field += char;
        else if (csv[index + 1] === '"') { field += '"'; index++; }
        else { quoted = false; endedQuote = true; }
      } else if (char === ",") pushField();
      else if (char === "\n") pushRow();
      else if (endedQuote && /[^ \t]/.test(char)) throw new UserFacingError("CSV-FORMAT", "A quoted field has extra text after its closing quote. Check the CSV and try again.", "warning");
      else if (char === '"') {
        if (field.trim()) throw new UserFacingError("CSV-FORMAT", "A field contains an unexpected quote. Open the file in a spreadsheet and export it as CSV again.", "warning");
        field = "";
        quoted = true;
      } else if (!endedQuote) field += char;
    }
    if (quoted) throw new UserFacingError("CSV-FORMAT", "A quoted field was left open. Check the CSV and try again.", "warning");
    pushRow();
    const header = (rows.shift() || []).map(value => value.toLowerCase().replace(/\s*\(learner or professional\)$/, ""));
    if (header.length !== HEADERS.length || HEADERS.some((name, index) => name.toLowerCase() !== header[index])) {
      throw new UserFacingError("CSV-HEADERS", "The columns do not match the company template. Download the template and keep its header row unchanged.", "warning");
    }
    if (!rows.length) throw new UserFacingError("CSV-EMPTY", "Add at least one company below the header row.", "warning");
    return rows.map((values, index) => {
      const [name, track = "", email = "", address = "", note = "", audience = ""] = values;
      const issue = message => { throw new UserFacingError("CSV-ROW", "Company row " + (index + 1) + ": " + message, "warning"); };
      if (values.length !== HEADERS.length) issue("Keep all six columns, including blanks.");
      if (!name) issue("Enter an organisation name.");
      const trackKey = track.toLowerCase();
      const audienceKey = audience.toLowerCase();
      if (track && !Object.hasOwn(tracks, trackKey)) issue("Use a valid track key or leave it blank to let CareerBud suggest one.");
      if (audience && !["learner", "professional"].includes(audienceKey)) issue("Use learner or professional for Audience.");
      if (track && audience && tracks[trackKey].audience !== audienceKey) issue("The track and audience do not match.");
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issue("Check the HR email or leave it blank.");
      let website = "";
      if (address) {
        try { website = publicWebsite(address).href; }
        catch { issue("Use a public website address or leave it blank."); }
      }
      return [name, trackKey, email, website, note, audienceKey];
    });
  }

  const calendarDay = now => Math.floor((now + 2 * 60 * 60_000) / DAY);
  const companyKey = row => String(row[0] || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  function readImports(storage, now = Date.now()) {
    const raw = storage.getItem(STORED_IMPORTS);
    const record = raw ? JSON.parse(raw) : {};
    const day = calendarDay(now);
    const active = Number.isInteger(record.startDay) && day < record.startDay + CYCLE_DAYS;
    return {
      startDay: active ? record.startDay : null,
      used: active && Array.isArray(record.used) ? record.used : [],
      attempts: Array.isArray(record.attempts) ? record.attempts : [],
      rows: Array.isArray(record.rows) ? record.rows : null
    };
  }

  function recordImport(storage, { source, rows, error, legacyRows = [], now = Date.now() }) {
    const record = readImports(storage, now);
    let resultError = error;
    if (!resultError) {
      const nextKeys = new Set([...record.used, ...rows.map(companyKey)]);
      if (nextKeys.size > COMPANY_LIMIT) {
        const remaining = COMPANY_LIMIT - record.used.length;
        resultError = new UserFacingError("CSV-CYCLE-LIMIT", "This import exceeds your 30-day allowance. " + remaining + " new company slots remain in the current cycle.", "warning");
      } else {
        const combined = new Map((record.rows ?? legacyRows).map(row => [companyKey(row), row]));
        rows.forEach(row => combined.set(companyKey(row), row));
        record.rows = [...combined.values()];
        record.used = [...nextKeys];
        record.startDay ??= calendarDay(now);
      }
    }
    record.attempts = [...record.attempts, { at: new Date(now).toISOString(), source, code: resultError?.code || "CSV-OK", rows: rows?.length ?? null }].slice(-60);
    storage.setItem(STORED_IMPORTS, JSON.stringify(record));
    if (resultError) throw resultError;
    return record;
  }

  function resetCompanies(storage, now = Date.now()) {
    const record = readImports(storage, now);
    storage.setItem(STORED_IMPORTS, JSON.stringify({ ...record, rows: [] }));
  }

  const api = { COMPANY_LIMIT, CYCLE_DAYS, HEADERS, UserFacingError, publicWebsite, fetchWebsiteMetadata, parseCompanyFile,
    readImports, recordImport, resetCompanies };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CareerBudResearch = api;
})(globalThis);
