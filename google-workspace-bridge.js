/*
 * CareerBud Google Workspace Bridge (Phase 1 — $0 Client-Direct Architecture)
 * - Uses least-privilege https://www.googleapis.com/auth/drive.file scope only
 * - Keeps OAuth access tokens in memory only (never stored in localStorage)
 * - Sends nothing to Sankofa servers (100% POPIA user-owned Google Drive export)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.SankofaGoogleBridge = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
  const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  const DRIVE_UPLOAD_URL =
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink";
  const GOOGLE_DOC_MIME = "application/vnd.google-apps.document";

  let inMemoryToken = null;
  let inMemoryTokenExpiry = 0;

  function normalizeGoogleSheetsCsvUrl(input) {
    const raw = String(input || "").trim();
    if (!raw) return "";
    if (/\/pub\?.*output=csv/i.test(raw) || /\/export\?.*format=csv/i.test(raw)) {
      return raw;
    }
    const sheetMatch = raw.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
    if (sheetMatch) {
      const sheetId = sheetMatch[1];
      const gidMatch = raw.match(/[?#&]gid=(\d+)/i);
      const gid = gidMatch ? gidMatch[1] : "0";
      return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
    }
    if (/^[a-zA-Z0-9-_]{20,}$/.test(raw)) {
      return `https://docs.google.com/spreadsheets/d/${raw}/export?format=csv&gid=0`;
    }
    return raw;
  }

  function escapeHtmlText(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildEditableDocHtml({ title = "CareerBud Application Pack", sections = [] } = {}) {
    const safeTitle = escapeHtmlText(title);
    const bodySections = sections
      .filter((s) => s && s.html)
      .map((s) => `<section style="margin-bottom:24px;">${s.html}</section>`)
      .join('<hr style="border:none;border-top:1px solid #cbd5e1;margin:24px 0;"/>');

    return [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8">',
      `<title>${safeTitle}</title>`,
      "<style>",
      "body{font-family:Calibri,Arial,sans-serif;color:#0f172a;line-height:1.45;max-width:780px;margin:24px auto;}",
      "h1{font-size:22pt;margin:0 0 6px;color:#0b2a5b;}",
      "h2{font-size:13pt;text-transform:uppercase;letter-spacing:0.6px;color:#0b2a5b;border-bottom:1px solid #cbd5e1;padding-bottom:4px;margin:16px 0 8px;}",
      "p,li{font-size:10.5pt;margin:0 0 6px;}",
      "ul{padding-left:18px;margin:4px 0 10px;}",
      "</style></head><body>",
      bodySections || "<p>Empty application draft.</p>",
      "</body></html>"
    ].join("");
  }

  function buildDriveMultipartDoc({ title, html, boundary = "careerbud_doc_boundary" }) {
    const metadata = JSON.stringify({
      name: String(title || "CareerBud CV").trim(),
      mimeType: GOOGLE_DOC_MIME,
      appProperties: { source: "sankofa-careerbud", exportVersion: "1" }
    });
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: text/html; charset=UTF-8\r\n\r\n` +
      `${html}\r\n` +
      `--${boundary}--`;
    return {
      contentType: `multipart/related; boundary=${boundary}`,
      body
    };
  }

  function loadGisScript(doc = globalThis.document, win = globalThis.window) {
    if (win && win.google && win.google.accounts && win.google.accounts.oauth2) {
      return Promise.resolve(win.google.accounts);
    }
    if (!doc) return Promise.reject(new Error("Browser document unavailable"));
    return new Promise((resolve, reject) => {
      const existing = doc.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        existing.addEventListener("load", () => resolve(win.google.accounts), { once: true });
        existing.addEventListener("error", () => reject(new Error("Failed to load Google Sign-In script")), { once: true });
        return;
      }
      const script = doc.createElement("script");
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.referrerPolicy = "no-referrer";
      script.onload = () => resolve(win.google.accounts);
      script.onerror = () => reject(new Error("Failed to load Google Sign-In script"));
      doc.head.appendChild(script);
    });
  }

  async function requestDriveFileToken(clientId, win = globalThis.window, doc = globalThis.document) {
    const cleanId = String(clientId || "").trim();
    if (!cleanId || !cleanId.endsWith(".apps.googleusercontent.com")) {
      throw new Error("Configure a valid Google OAuth Client ID (.apps.googleusercontent.com) to upload directly to Google Docs.");
    }
    if (inMemoryToken && Date.now() < inMemoryTokenExpiry - 30000) {
      return inMemoryToken;
    }
    const accounts = await loadGisScript(doc, win);
    return new Promise((resolve, reject) => {
      const client = accounts.oauth2.initTokenClient({
        client_id: cleanId,
        scope: DRIVE_FILE_SCOPE,
        callback: (res) => {
          if (res && res.access_token) {
            inMemoryToken = res.access_token;
            inMemoryTokenExpiry = Date.now() + Number(res.expires_in || 3600) * 1000;
            resolve(inMemoryToken);
          } else {
            reject(new Error((res && (res.error_description || res.error)) || "Google Drive authorization cancelled"));
          }
        },
        error_callback: (err) => reject(new Error((err && err.message) || "Google Drive popup closed"))
      });
      client.requestAccessToken({ prompt: "" });
    });
  }

  async function exportHtmlToGoogleDoc({ accessToken, title, html, fetchImpl = globalThis.fetch }) {
    if (!accessToken) throw new Error("Access token is required");
    const multipart = buildDriveMultipartDoc({ title, html });
    const res = await fetchImpl(DRIVE_UPLOAD_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": multipart.contentType
      },
      body: multipart.body
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Google Docs export failed (${res.status}): ${detail.slice(0, 200)}`);
    }
    return res.json();
  }

  function downloadEditableWordFallback({ title = "CareerBud_CV", html, doc = globalThis.document }) {
    if (!doc) return false;
    const blob = new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = doc.createElement("a");
    link.href = url;
    link.download = `${String(title).replace(/[^a-z0-9-_]+/gi, "_")}.doc`;
    doc.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  function resolveConfiguredClientId(win = globalThis.window, doc = globalThis.document) {
    if (win && win.__CAREERBUD_GOOGLE_CLIENT_ID__) return String(win.__CAREERBUD_GOOGLE_CLIENT_ID__).trim();
    const meta = doc && doc.querySelector('meta[name="sankofa-google-client-id"]');
    return meta ? String(meta.getAttribute("content") || "").trim() : "";
  }

  function attachCareerBudGoogleControls() {
    if (typeof document === "undefined") return;
    const exportBtn = document.getElementById("exportGoogleDocBtn");
    if (!exportBtn) return;
    const clientId = resolveConfiguredClientId();
    if (clientId) exportBtn.textContent = "Export to Google Docs";

    exportBtn.addEventListener("click", async () => {
      const mode = (document.getElementById("printMode") || {}).value || "both";
      const exports = {
        cv: ["CV", ["cvPaper"]],
        cl: ["Cover Letter", ["clPaper"]],
        both: ["Application Pack", ["cvPaper", "clPaper"]],
        help: ["Interview Prep", ["helpPaper"]],
        all: ["Application Pack", ["cvPaper", "clPaper", "helpPaper"]]
      };
      const statusEl = document.getElementById("documentExportStatus");
      const setInlineStatus = (message, url) => {
        statusEl.textContent = message;
        statusEl.hidden = false;
        if (url && /^https:\/\/docs\.google\.com\//.test(url)) {
          const link = document.createElement("a");
          link.href = url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Open Google Doc";
          statusEl.append(" ", link);
        }
      };
      const [label, ids] = exports[mode] ?? exports.both;
      const name = document.getElementById("cvName")?.textContent.trim() || "Candidate";
      const title = `${name} - CareerBud ${label}`;
      const sections = ids.filter(id => !document.getElementById(id).closest(".preview-slide")?.hasAttribute("data-empty")).map(id => {
        const copy = document.getElementById(id).cloneNode(true);
        copy.querySelectorAll('[hidden], [style*="display:none"], [style*="display: none"], .no-print').forEach(node => node.remove());
        return { html: copy.innerHTML };
      });
      if (!sections.length) {
        setInlineStatus("Add content to the selected document before exporting.");
        return;
      }
      const docHtml = buildEditableDocHtml({ title, sections });

      if (!clientId) {
        downloadEditableWordFallback({ title, html: docHtml });
        setInlineStatus("Downloaded an editable Word file. You can open it in Word or upload it to Google Drive.");
        return;
      }

      const prevText = exportBtn.textContent;
      exportBtn.disabled = true;
      exportBtn.textContent = "Exporting to Google Docs...";
      try {
        const token = await requestDriveFileToken(clientId);
        const created = await exportHtmlToGoogleDoc({ accessToken: token, title, html: docHtml });
        setInlineStatus("Saved to your Google Drive.", created.webViewLink);
      } catch (err) {
        setInlineStatus("Google Docs export could not finish. You can retry or download an editable Word file.");
        const download = document.createElement("button");
        download.type = "button";
        download.textContent = "Download Word file";
        download.addEventListener("click", () => {
          downloadEditableWordFallback({ title, html: docHtml });
          setInlineStatus("Downloaded an editable Word file.");
        }, { once: true });
        statusEl.append(" ", download);
      } finally {
        exportBtn.textContent = prevText;
        exportBtn.disabled = false;
      }
    });
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", attachCareerBudGoogleControls, { once: true });
    } else {
      attachCareerBudGoogleControls();
    }
  }

  return {
    DRIVE_FILE_SCOPE,
    GOOGLE_DOC_MIME,
    normalizeGoogleSheetsCsvUrl,
    buildEditableDocHtml,
    buildDriveMultipartDoc,
    exportHtmlToGoogleDoc,
    requestDriveFileToken,
    downloadEditableWordFallback,
    resolveConfiguredClientId
  };
});
