import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const ARTIFACT_DIR = 'C:/Users/thoso/.gemini/antigravity/brain/ef32e04e-f807-4da2-984d-3edad91d16a0';

function findBrowserExecutable() {
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Edge or Chrome executable found');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let rel = urlPath === '/' ? '/index.html' : urlPath;
    let full = path.join(ROOT, rel);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      full = path.join(full, 'index.html');
    } else if (!fs.existsSync(full) && fs.existsSync(full + '.html')) {
      full = full + '.html';
    }
    if (!fs.existsSync(full)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(full);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(fs.readFileSync(full));
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

const { server, baseUrl } = await startStaticServer();
const browser = await puppeteer.launch({
  executablePath: findBrowserExecutable(),
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  const consoleErrors = [];
  const failedSameOrigin = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => consoleErrors.push(String(err)));
  page.on('requestfailed', req => {
    if (req.url().startsWith(baseUrl)) failedSameOrigin.push(req.url());
  });

  // 1. Load CareerBud root & take landing screenshot
  console.log('Test 1: Loading CareerBud landing page...');
  await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_landing.png'), fullPage: false });

  // 2. Key schema & DOM parity check
  console.log('Test 2: Checking buildDefaults key parity & DOM elements...');
  const schemaCheck = await page.evaluate(() => {
    const { buildDefaults } = window.__CAREERBUD__;
    const k1 = Object.keys(buildDefaults('learner')).sort();
    const k2 = Object.keys(buildDefaults('professional')).sort();
    const missingDom = k1.filter(k => !document.getElementById(k));
    return { sameKeys: JSON.stringify(k1) === JSON.stringify(k2), count: k1.length, missingDom };
  });
  assert.equal(schemaCheck.sameKeys, true, 'Learner and Professional defaults must have identical key sets');
  assert.deepEqual(schemaCheck.missingDom, [], `Missing DOM elements for form keys: ${schemaCheck.missingDom.join(', ')}`);
  console.log(`  ✓ Key schema verified (${schemaCheck.count} shared keys, 0 missing DOM elements)`);

  // 3. Learner flow: click Learner card -> check track list -> select Engineering Studies & Artisan Trades -> verify preview
  console.log('Test 3: Testing TVET / NATED / QCTO Learner flow...');
  await page.click('#startLearnerBtn');
  await page.select('#track', 'eng_trades');
  await page.evaluate(() => document.getElementById('track').dispatchEvent(new Event('change', { bubbles: true })));

  const learnerState = await page.evaluate(() => {
    const trackOpts = Array.from(document.querySelectorAll('#track option')).map(o => o.value);
    const cvText = document.getElementById('cvPaper').innerText;
    const clText = document.getElementById('clPaper').innerText;
    const mainChildren = Array.from(document.querySelectorAll('#cvMainCol > .section')).map(el => el.id);
    return {
      trackOpts,
      headline: document.getElementById('cvHeadline').innerText,
      cvText,
      clText,
      mainChildren
    };
  });
  assert.equal(learnerState.trackOpts.length, 9, 'Learner mode should expose 9 learner tracks');
  assert.ok(!learnerState.trackOpts.includes('corporate'), 'Learner mode should not include corporate law track');
  assert.deepEqual(learnerState.mainChildren, ['cvSectionProfile', 'cvSectionEducation', 'cvSectionExperience'], 'Learner CV must render Education before Experience');
  assert.ok(!/Eduvos|BCom|Law Student|RETHABILE/i.test(learnerState.cvText + ' ' + learnerState.clText), 'Learner CV/CL must not leak Eduvos, BCom, Law Student, or Rethabile');
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_learner_workspace.png'), fullPage: false });
  console.log('  ✓ Learner flow verified (Education-first order, 9 tracks, zero legal/personal leakage)');

  // 4. Persistence & audience switch preservation
  console.log('Test 4: Testing persistence and audience switching...');
  await page.evaluate(() => {
    const nameInput = document.getElementById('fullName');
    nameInput.value = 'THABO NKOSI';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('saveBtn').click();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const afterReloadName = await page.evaluate(() => document.getElementById('cvName').innerText);
  assert.equal(afterReloadName, 'THABO NKOSI', 'Saved candidate name must persist across reload');

  // Switch to Professional pathway and ensure custom name is preserved
  await page.evaluate(() => document.getElementById('audProBtn').click());
  const proState = await page.evaluate(() => {
    const trackOpts = Array.from(document.querySelectorAll('#track option')).map(o => o.value);
    const mainChildren = Array.from(document.querySelectorAll('#cvMainCol > .section')).map(el => el.id);
    return {
      name: document.getElementById('cvName').innerText,
      trackOpts,
      mainChildren
    };
  });
  assert.equal(proState.name, 'THABO NKOSI', 'Switching audience must preserve user-entered full name');
  assert.equal(proState.trackOpts.length, 10, 'Professional mode should expose 10 professional tracks');
  assert.deepEqual(proState.mainChildren, ['cvSectionProfile', 'cvSectionExperience', 'cvSectionEducation'], 'Professional CV must render Experience before Education');
  await page.select('#track', 'corporate');
  await page.evaluate(() => document.getElementById('track').dispatchEvent(new Event('change', { bubbles: true })));
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_professional_workspace.png'), fullPage: false });
  console.log('  ✓ Professional flow & persistence verified');

  // 5. Legacy migration & Share Code round-trip
  console.log('Test 5: Testing legacy localStorage migration & Share Code round-trip...');
  const migrationOk = await page.evaluate(() => {
    localStorage.removeItem('career_application_crm_v3');
    localStorage.setItem('legal_application_builder_master_v2', JSON.stringify({
      fullName: 'NOMSA ZULU',
      track: 'finance',
      stage: 'junior',
      firmName: 'Investec'
    }));
    return true;
  });
  assert.ok(migrationOk);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const migrated = await page.evaluate(() => ({
    name: document.getElementById('cvName').innerText,
    aud: document.getElementById('audience').value,
    stage: document.getElementById('stage').value
  }));
  assert.equal(migrated.name, 'NOMSA ZULU');
  assert.equal(migrated.aud, 'professional');
  assert.equal(migrated.stage, 'graduate', 'Legacy stage "junior" should map cleanly to "graduate"');

  // Share Code round-trip
  const shareRoundTrip = await page.evaluate(() => {
    document.getElementById('shareCodeBtn').click();
    const code = document.getElementById('shareCodeTextarea').value;
    document.getElementById('fullName').value = 'TEMPORARY NAME';
    document.getElementById('fullName').dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('shareCodeTextarea').value = code;
    document.getElementById('loadShareCodeBtn').click();
    return document.getElementById('cvName').innerText;
  });
  assert.equal(shareRoundTrip, 'NOMSA ZULU', 'Share Code round-trip must restore state accurately');
  console.log('  ✓ Legacy migration & Share Code round-trip verified');

  // Mobile viewport screenshot of CareerBud
  await page.setViewport({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_mobile_390.png'), fullPage: false });
  await page.setViewport({ width: 1440, height: 900 });

  // 6. Reference Portal (A4 Even-Page Edition) — Verify unbiased neutral baseline + Constructive/Negative feedback
  console.log('Test 6: Verifying /reference-portal (A4 Even-Page Edition — Unbiased Baseline & Constructive Mode)...');
  await page.goto(baseUrl + '/reference-portal', { waitUntil: 'domcontentloaded' });
  const portalCheck = await page.evaluate(() => {
    const bodyText = document.body.innerText;
    const hasMokoenaBefore = bodyText.includes('Mokoena');
    const defaultLetterText = document.getElementById('a4DocumentSheet').innerText;
    const hasUnpromptedSuperlatives = /without reservation|Exemplary \(5\/5\)|100% Audit-Ready/i.test(defaultLetterText);
    const sigDefault = document.getElementById('outSignatoryName').textContent;

    // Test facilitator name sync
    const input = document.getElementById('facilitatorName');
    input.value = 'Ms. Zanele Khumalo';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const allNames = [
      document.getElementById('outFacilitatorName').textContent,
      ...Array.from(document.querySelectorAll('.outFacilitatorInline')).map(e => e.textContent),
      ...Array.from(document.querySelectorAll('.filler-facilitator')).map(e => e.textContent)
    ];

    // Test selecting Constructive / Negative feedback chip & Conditional / Not Recommended endorsement
    const negChipBtn = document.querySelector('[data-chip-id="neg_pacing"]');
    if (negChipBtn) negChipBtn.click();
    const endorseSel = document.getElementById('endorsementSelect');
    endorseSel.value = 'conditional';
    endorseSel.dispatchEvent(new Event('change', { bubbles: true }));
    const updatedNarrative = document.getElementById('outNarrativeBody').textContent;
    const updatedEndorsement = document.getElementById('outEndorsementLine').textContent;

    const robots = document.querySelector('meta[name="robots"]')?.content || '';
    return {
      hasMokoenaBefore,
      hasUnpromptedSuperlatives,
      sigDefault,
      allNames,
      updatedNarrative,
      updatedEndorsement,
      robots
    };
  });
  assert.equal(portalCheck.hasMokoenaBefore, false, 'A4 portal must not contain hard-coded Mokoena name');
  assert.equal(portalCheck.hasUnpromptedSuperlatives, false, 'A4 portal must default to an unbiased neutral baseline without unprompted superlatives');
  assert.equal(portalCheck.sigDefault, '[Authorised Signatory]', 'Signatory should default to neutral placeholder');
  assert.ok(portalCheck.allNames.every(n => n === 'Ms. Zanele Khumalo'), 'Every facilitator name instance must update in lockstep');
  assert.ok(/constructive performance and development perspective/i.test(portalCheck.updatedNarrative), 'Constructive/negative chip must appear in letter narrative');
  assert.ok(/subject to structured academic supervision/i.test(portalCheck.updatedEndorsement), 'Conditional endorsement must update letter conclusion');
  assert.ok(portalCheck.robots.includes('noindex'), 'Reference portal must have noindex meta tag');
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'reference_portal_a4.png'), fullPage: false });
  console.log('  ✓ Reference portal A4 edition verified (neutral baseline + positive/neutral/constructive support)');

  // 7. Reference Portal (Welkom 2026 Edition) — Verify unbiased neutral baseline + Constructive/Negative feedback
  console.log('Test 7: Verifying /reference-portal/welkom-2026 (Unbiased Baseline & Constructive Mode)...');
  await page.goto(baseUrl + '/reference-portal/welkom-2026', { waitUntil: 'domcontentloaded' });
  const welkomCheck = await page.evaluate(() => {
    const extBtnHidden = document.getElementById('btn-external-url').classList.contains('hidden');
    const urlText = document.getElementById('cycler-url-display').textContent;
    const posSelectedOnLoad = document.querySelectorAll('.chip-btn.pos.selected').length;
    const neuSelectedOnLoad = document.querySelectorAll('.chip-btn.neu.selected').length;
    const defaultConductText = document.getElementById('text-conduct').value;
    // Toggle a constructive/negative chip on delivery
    const negChip = document.querySelector('#delivery-neg-chips .chip-btn.neg');
    if (negChip) negChip.click();
    const deliveryWithNeg = document.getElementById('text-delivery').value;
    const robots = document.querySelector('meta[name="robots"]')?.content || '';
    return {
      extBtnHidden,
      urlText,
      posSelectedOnLoad,
      neuSelectedOnLoad,
      defaultConductText,
      deliveryWithNeg,
      robots
    };
  });
  assert.equal(welkomCheck.extBtnHidden, true, 'Dead external artefact URL button must be hidden when ARTEFACTS_PUBLISHED = false');
  assert.equal(welkomCheck.urlText, 'Hosted copy available on request');
  assert.equal(welkomCheck.posSelectedOnLoad, 0, 'Welkom portal must not pre-select positive chips by default');
  assert.equal(welkomCheck.neuSelectedOnLoad, 4, 'Welkom portal should start with 1 neutral baseline observation per section');
  assert.ok(!/without reservation/i.test(welkomCheck.defaultConductText), 'Welkom portal default conclusion must be neutral factual confirmation, not highest endorsement');
  assert.ok(/constructive development perspective/i.test(welkomCheck.deliveryWithNeg), 'Selecting a constructive/negative chip must populate the generated narrative');
  assert.ok(welkomCheck.robots.includes('noindex'), 'Welkom portal must have noindex meta tag');
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'reference_portal_welkom.png'), fullPage: false });
  console.log('  ✓ Welkom 2026 portal verified (neutral baseline + positive/neutral/constructive support)');

  assert.deepEqual(consoleErrors, [], `Console/page errors detected: ${consoleErrors.join('; ')}`);
  assert.deepEqual(failedSameOrigin, [], `Failed same-origin requests: ${failedSameOrigin.join(', ')}`);
  console.log('ALL SMOKE TESTS PASSED WITH 0 CONSOLE ERRORS.');
} finally {
  await browser.close();
  server.close();
}
