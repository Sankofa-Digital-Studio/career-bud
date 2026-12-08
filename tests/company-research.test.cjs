const test = require("node:test");
const assert = require("node:assert/strict");
const api = require("../company-research.js");

const tracks = { tech: { audience: "professional" }, office_admin: { audience: "learner" } };
const header = api.HEADERS.join(",");
const csv = (...rows) => [header, ...rows].join("\n");
const companies = (from, amount) => Array.from({ length: amount }, (_, i) => ["Organisation " + (from + i), "tech", "", "", "", "professional"]);
const current = Date.parse("2026-12-03T10:00:00+02:00");

function memory() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("parses the template, including a BOM and quoted commas and newlines", () => {
  const [row] = api.parseCompanyFile("\uFEFF" + csv('Example,tech,,https://example.com,"First, quoted line\nSecond line",professional'), tracks);
  assert.deepEqual(row, ["Example", "tech", "", "https://example.com/", "First, quoted line\nSecond line", "professional"]);
});

test("rejects malformed company CSV data and files over 30 rows", () => {
  for (const [data, code] of [
    ["name,website\nExample,https://example.com", "CSV-HEADERS"],
    [csv('Broken,tech,,, "unclosed,professional'), "CSV-FORMAT"],
    [csv("Bad,tech,invalid-email,,,professional"), "CSV-ROW"],
    [csv("Bad,tech,,javascript:alert(1),,professional"), "CSV-ROW"],
    [csv("Bad,office_admin,,,,professional"), "CSV-ROW"],
    [csv(...companies(1, 31).map(row => row.join(","))), "CSV-FILE-LIMIT"]
  ]) {
    assert.throws(() => api.parseCompanyFile(data, tracks), error => error.code === code);
  }
});

test("counts unique companies across files, sheet sync, repeat uploads and reset", () => {
  const storage = memory();
  api.recordImport(storage, { source: "file", rows: companies(1, 20), now: current });
  api.recordImport(storage, { source: "sheet", rows: companies(21, 10), now: current });
  api.recordImport(storage, { source: "file", rows: [["  ORGANISATION 1  ", "tech", "", "", "Updated", "professional"]], now: current });
  assert.equal(api.readImports(storage, current).used.length, 30);
  assert.throws(() => api.recordImport(storage, { source: "file", rows: companies(31, 1), now: current }), error => error.code === "CSV-CYCLE-LIMIT");
  assert.equal(api.readImports(storage, current).attempts.at(-1).code, "CSV-CYCLE-LIMIT");
  assert.equal(api.readImports(storage, current).rows.length, 30);
  api.resetCompanies(storage, current);
  assert.throws(() => api.recordImport(storage, { source: "sheet", rows: companies(50, 1), now: current }), error => error.code === "CSV-CYCLE-LIMIT");
  const next = api.recordImport(storage, { source: "sheet", rows: companies(50, 1), now: current + 30 * 86_400_000 });
  assert.equal(next.used.length, 1);
  assert.equal(next.rows.length, 1);
});

test("marks malformed import attempts without consuming space or accepting any rows", () => {
  const storage = memory();
  const error = new api.UserFacingError("CSV-FORMAT", "Invalid file");
  assert.throws(() => api.recordImport(storage, { source: "file", error, now: current }), /Invalid file/);
  const state = api.readImports(storage, current);
  assert.equal(state.used.length, 0);
  assert.equal(state.rows, null);
  assert.equal(state.attempts[0].source, "file");
  assert.equal(state.attempts[0].code, "CSV-FORMAT");
});

test("uses the existing Microlink metadata configuration and separates HTTP result types", async () => {
  const original = global.fetch;
  try {
    const source = api.publicWebsite("example.com");
    let responsePhase = false;
    global.fetch = async url => {
      assert.equal(url.host, "api.microlink.io");
      assert.equal(url.searchParams.get("url"), "https://example.com/");
      return Response.json({ status: "success", data: { title: "Careers | Example", description: "  Private   test fixture ", publisher: "Example" } });
    };
    assert.deepEqual(await api.fetchWebsiteMetadata(source, { onResponse: () => { responsePhase = true; } }), {
      title: "Careers | Example", description: "Private test fixture", publisher: "Example"
    });
    assert.equal(responsePhase, true);
    for (const status of [403, 404, 429, 503]) {
      global.fetch = async () => new Response("internal stack trace", { status });
      await assert.rejects(api.fetchWebsiteMetadata(source), error => error.code === "SITE-" + status && !error.message.includes("stack trace"));
    }
    global.fetch = async () => Response.json({ status: "fail", code: "EPROXYNEEDED", message: "Raw provider text" });
    await assert.rejects(api.fetchWebsiteMetadata(source), error => error.code === "SITE-403" && !error.message.includes("Raw provider"));
    global.fetch = async () => Response.json({ status: "success", data: { title: "Access denied", description: "" } });
    await assert.rejects(api.fetchWebsiteMetadata(source), error => error.code === "SITE-NO-DETAILS");
  } finally { global.fetch = original; }
});
