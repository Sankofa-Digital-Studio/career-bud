import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bridge = require("../google-workspace-bridge.js");

test("normalizeGoogleSheetsCsvUrl converts Google Sheet edit links and raw IDs to CSV export URLs", () => {
  assert.equal(
    bridge.normalizeGoogleSheetsCsvUrl(
      "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/edit#gid=99"
    ),
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/export?format=csv&gid=99"
  );
  assert.equal(
    bridge.normalizeGoogleSheetsCsvUrl("1AbCdEfGhIjKlMnOpQrStUvWxYz123456"),
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/export?format=csv&gid=0"
  );
  const pubUrl = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTest/pub?output=csv";
  assert.equal(bridge.normalizeGoogleSheetsCsvUrl(pubUrl), pubUrl);
});

test("buildEditableDocHtml escapes title and wraps selected sections", () => {
  const html = bridge.buildEditableDocHtml({
    title: "Candidate <CV>",
    sections: [{ html: "<h1>Lerato</h1>" }, { html: "<p>Cover Letter</p>" }]
  });
  assert.match(html, /<title>Candidate &lt;CV&gt;<\/title>/);
  assert.match(html, /<h1>Lerato<\/h1>/);
  assert.match(html, /<p>Cover Letter<\/p>/);
});

test("exportHtmlToGoogleDoc sends least-privilege Drive multipart upload", async () => {
  let calledUrl = "";
  let calledInit = null;
  const fakeFetch = async (url, init) => {
    calledUrl = url;
    calledInit = init;
    return {
      ok: true,
      json: async () => ({ id: "doc-123", name: "Lerato CV", webViewLink: "https://docs.google.com/document/d/doc-123" })
    };
  };

  assert.equal(bridge.DRIVE_FILE_SCOPE, "https://www.googleapis.com/auth/drive.file");
  const created = await bridge.exportHtmlToGoogleDoc({
    accessToken: "ya29.mock",
    title: "Lerato CV",
    html: "<h1>Lerato</h1>",
    fetchImpl: fakeFetch
  });

  assert.equal(created.id, "doc-123");
  assert.match(calledUrl, /uploadType=multipart/);
  assert.equal(calledInit.headers.Authorization, "Bearer ya29.mock");
  assert.match(calledInit.body, /application\/vnd\.google-apps\.document/);
});
