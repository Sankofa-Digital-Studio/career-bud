import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import JSZip from '../vendor/cv-import/jszip.min.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const builderOnly = process.argv.includes('--builder-only');
const ARTIFACT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'careerbud-smoke-'));
console.log(`Screenshots: ${ARTIFACT_DIR}`);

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
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2'
};

let swVersionOverride = null;

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/sw.js' && swVersionOverride) {
      const body = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8')
        .replace(/const CACHE_VERSION = "[^"]+";/, `const CACHE_VERSION = "${swVersionOverride}";`);
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-cache'
      });
      res.end(body);
      return;
    }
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
    const data = fs.readFileSync(full);
    const contentType = MIME[ext] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && (ext === '.webm' || ext === '.mp4')) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(data.length - 1, parseInt(match[2], 10)) : data.length - 1;
        if (start <= end && start < data.length) {
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${end}/${data.length}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1
          });
          res.end(data.subarray(start, end + 1));
          return;
        }
      }
    }
    const headers = { 'Content-Type': contentType };
    if (ext === '.webm' || ext === '.mp4') headers['Accept-Ranges'] = 'bytes';
    if (urlPath === '/sw.js') headers['Cache-Control'] = 'no-cache';
    res.writeHead(200, headers);
    res.end(data);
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

  // 3. Learner vacancy flow and CV ordering
  console.log('Test 3: Testing TVET / NATED / QCTO Learner flow...');
  await page.select('#landingPathway', 'learner');
  await page.type('#landingVacancy', 'https://jobs.example.org/maintenance-apprentice');
  await page.click('#startDraftBtn');
  assert.equal(await page.$eval('#fullName', el => el.value), '', 'New drafts should start without a sample identity');
  assert.equal(await page.$eval('#vacancySourceLink', el => el.href), 'https://jobs.example.org/maintenance-apprentice');
  assert.equal(await page.$eval('#firmWebsite', el => el.value), '', 'Vacancy URL must remain separate from company research');
  assert.equal(await page.$eval('#firmName', el => el.closest('details').open), false);
  await page.click('#nextStepBtn');
  assert.equal(await page.$eval('#firmName', el => el === document.activeElement), true);
  await page.type('#firmName', 'Sample Engineering');
  await page.type('#targetRole', 'Maintenance apprentice');
  assert.match(await page.$eval('#outreachSubject', el => el.textContent), /Maintenance apprentice/);
  assert.equal(await page.$eval('#firmName', el => el.closest('details').hasAttribute('data-filled')), true);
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
  await page.click('#startBtn');
  assert.equal(await page.$eval('#fullName', el => el.closest('details').open), true, 'Saved contact details should open on load');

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

  await page.click('#workspacePreviewBtn');
  await page.click('#previewNext');
  await page.waitForFunction(() => document.getElementById('previewSlideLabel').textContent === 'Cover letter · 2 of 3');
  await page.select('#printMode', 'cv');
  await page.emulateMediaType('print');
  assert.equal(await page.$eval('#cvPaper', el => getComputedStyle(el).display), 'block');
  assert.equal(await page.$eval('#clPaper', el => getComputedStyle(el).display), 'none');
  await page.emulateMediaType('screen');
  await page.click('#workspaceEditBtn');

  const duplicate = await page.evaluate(() => {
    document.getElementById('crmNewSlotBtn').click();
    return ['fullName', 'firmName', 'targetRole', 'openPara'].map(id => document.getElementById(id).value);
  });
  assert.deepEqual(duplicate, ['THABO NKOSI', '', '', '']);

  const outcome = await page.evaluate(() => {
    const select = document.getElementById('crmStatusSelect');
    for (const stage of ['Submitted', 'Interview Stage', 'Offer', 'Placed', 'Closed']) {
      select.value = stage;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return document.getElementById('outcomeSummary').textContent;
  });
  assert.match(outcome, /Interviews 1\/1.*Offers 1\/1.*Placements 1\/1/);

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
  const client = await page.createCDPSession();
  await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true, 'Landing page must fit the mobile viewport');
  assert.equal(await page.$eval('#sampleSwipeHint', el => el.getClientRects().length > 0 && el.getBoundingClientRect().bottom <= document.getElementById('sampleRail').getBoundingClientRect().top), true, 'The mobile swipe hint must be visible above the sample paper');
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_entry_mobile.png'), fullPage: false });
  await page.$eval('#sampleRail', el => el.scrollIntoView({ block: 'center' }));
  const sampleY = await page.$eval('#sampleRail', el => Math.round(Math.max(0, el.getBoundingClientRect().top) + 75));
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 326, y: sampleY }] });
  for (const x of [285, 240, 195, 150, 105, 60]) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: sampleY }] });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.getElementById('samplePosition').textContent === 'Cover letter · 2 of 3');
  assert.equal(await page.$eval('#sampleDialog', el => el.open), false, 'Swiping must not open the enlargement');
  await page.tap('#sampleRail .sample-slide:nth-child(2) .sample-paper h3');
  await page.waitForFunction(() => document.getElementById('sampleDialog').open);
  assert.match(await page.$eval('#sampleDialogContent', el => el.textContent), /Cedarline Engineering/);
  assert.equal(await page.$eval('#sampleDialog', el => el.scrollWidth <= el.clientWidth), true);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_sample_enlarged.png'), fullPage: false });
  await page.tap('#closeSampleDialog');
  assert.equal(await page.$eval('#sampleDialog', el => el.open), false);
  await page.click('#startBtn');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_mobile_390.png'), fullPage: false });
  await page.click('#workspacePreviewBtn');
  await page.$eval('.preview-body', el => el.scrollIntoView({ block: 'center' }));
  const swipeY = await page.$eval('.preview-body', el => Math.round(Math.max(0, el.getBoundingClientRect().top) + 60));
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 341, y: swipeY }] });
  for (const x of [301, 251, 201, 151, 101, 51]) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: swipeY }] });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.getElementById('previewSlideLabel').textContent.includes('2 of 3'), { timeout: 10000 });
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.deepEqual(consoleErrors, [], `Builder console/page errors: ${consoleErrors.join('; ')}`);
  assert.deepEqual(failedSameOrigin, [], `Failed builder requests: ${failedSameOrigin.join(', ')}`);
  console.log('  ✓ Builder previews, touch navigation, outcomes and draft duplication verified');

  const generalContext = await browser.createBrowserContext();
  const general = await generalContext.newPage();
  await general.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  await general.click('.intake-modes label:nth-of-type(2)');
  await general.click('#startDraftBtn');
  assert.equal(await general.$eval('#applicationMode', el => el.value), 'general');
  assert.equal(await general.$eval('#mainApp .workspace-title', el => el.textContent), 'General CV');
  assert.equal(await general.$eval('#jobDescInput', el => el.closest('details').hidden), true);
  assert.equal(await general.$eval('#firmName', el => el.closest('details').hidden), true);
  assert.equal(await general.$eval('#printMode', el => el.value), 'cv');
  await general.click('#nextStepBtn');
  assert.equal(await general.$eval('#fullName', el => document.activeElement === el), true);
  await general.reload({ waitUntil: 'domcontentloaded' });
  await general.click('#startBtn');
  assert.equal(await general.$eval('#applicationMode', el => el.value), 'general');
  await general.click('#nextStepBtn');
  await general.type('#fullName', 'Synthetic Candidate');
  await general.click('.workspace-library-link');
  await general.waitForSelector('#evidence-library', { visible: true });
  await general.click('#evidenceBack');
  assert.equal(await general.$eval('#fullName', el => el.value), 'Synthetic Candidate', 'Opening the library must preserve unsaved application edits');
  await generalContext.close();

  console.log('Checking CV import and the separate editor and preview views...');
  const cvContext = await browser.createBrowserContext();
  const cv = await cvContext.newPage();
  const cvErrors = [];
  cv.on('pageerror', error => cvErrors.push(error.message));
  await cv.setViewport({ width: 390, height: 844 });
  await cv.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  await cv.click('.intake-modes label:nth-of-type(2)');
  await cv.click('#startDraftBtn');
  assert.equal(await cv.$eval('#workspacePreviewBtn', el => el.disabled), true);
  assert.equal(await cv.$eval('#workspaceDocuments', el => getComputedStyle(el).display), 'none');
  await cv.click('#nextStepBtn');
  await cv.type('#fullName', 'Existing Candidate');
  assert.equal(await cv.$eval('#previewChangeCount', el => el.textContent), '1', 'The counter measures fields, not keystrokes');

  const lines = ['Import Candidate', 'Email: candidate@example.org', 'Professional Summary',
    'I completed a supervised pump inspection project.', 'Education',
    'National Diploma | Sample College | 2024', 'Work Experience', 'Workshop Assistant | Sample Workshop | 2024 - 2025',
    '- Recorded equipment readings.', 'Skills', 'Recordkeeping, Equipment checks'];
  const txt = path.join(ARTIFACT_DIR, 'synthetic-cv.txt');
  fs.writeFileSync(txt, lines.join('\n'));
  const docx = path.join(ARTIFACT_DIR, 'synthetic-cv.docx');
  const zip = new JSZip();
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    lines.map(line => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join('') + '</w:body></w:document>');
  fs.writeFileSync(docx, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

  const pdf = path.join(ARTIFACT_DIR, 'synthetic-cv.pdf');
  const stream = 'BT /F1 12 Tf 72 760 Td ' + lines.map((line, i) => (i ? '0 -18 Td ' : '') + '(' + line + ') Tj ').join('') + 'ET';
  const pdfObjects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdfBytes = '%PDF-1.4\n';
  const pdfOffsets = pdfObjects.map((object, i) => {
    const offset = pdfBytes.length;
    pdfBytes += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdfBytes.length;
  pdfBytes += 'xref\n0 6\n0000000000 65535 f \n' + pdfOffsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  fs.writeFileSync(pdf, pdfBytes);
  for (const file of [docx, pdf, txt]) {
    await cv.click('#cvImportOpenWorkspace');
    await (await cv.$('#cvImportFile')).uploadFile(file);
    await cv.waitForFunction(() => document.querySelector('[data-cv-value="email"]')?.value === 'candidate@example.org', { timeout: 12000 });
    assert.equal(await cv.$eval('[data-cv-select="fullName"]', el => el.checked), false);
    assert.equal(await cv.$eval('#email', el => el.value), '', 'Analysis must not update the draft before confirmation');
    assert.equal(await cv.$eval('#cvImportContinue', el => el.hidden), true, 'A successful import offers one clear way to continue');
    if (file !== txt) await cv.click('#cvImportClose');
  }
  assert.match(await cv.$eval('#cvImportMissing', el => el.textContent), /Phone/);
  await cv.$eval('[data-cv-value="degreeTitle"]', el => { el.value = 'Reviewed National Diploma'; });
  await cv.click('#cvImportApply');
  assert.equal(await cv.$eval('#fullName', el => el.value), 'Existing Candidate');
  assert.equal(await cv.$eval('#email', el => el.value), 'candidate@example.org');
  assert.equal(await cv.$eval('#email', el => el.getClientRects().length > 0), true, 'The editor opens on the imported contact details');
  assert.equal(await cv.$eval('#degreeTitle', el => el.value), 'Reviewed National Diploma');
  assert.equal(await cv.$eval('#role1Title', el => el.value), 'Workshop Assistant');
  assert.match(await cv.$eval('#cvImportFollowupText', el => el.textContent), /Phone/);
  assert.ok(Number(await cv.$eval('#previewChangeCount', el => el.textContent)) > 1);
  await cv.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_full_editor_mobile.png'), fullPage: false });
  await cv.click('#workspacePreviewBtn');
  assert.match(await cv.$eval('#cvContact', el => el.textContent), /candidate@example\.org/);
  assert.equal(await cv.$eval('#pvDegreeTitle', el => el.textContent), 'Reviewed National Diploma');
  assert.equal(await cv.$eval('#pvRole1Title', el => el.textContent), 'Workshop Assistant');
  assert.equal(await cv.$eval('#mainApp > .panel', el => getComputedStyle(el).display), 'none');
  assert.equal(await cv.$eval('#previewChangeCount', el => el.hidden), true);
  await cv.click('#workspaceEditBtn');
  assert.equal(await cv.$eval('#workspaceDocuments', el => getComputedStyle(el).display), 'none');
  assert.deepEqual(cvErrors, []);
  await cvContext.close();

  console.log('Checking the evidence library on a phone-sized viewport...');
  const libraryContext = await browser.createBrowserContext();
  const library = await libraryContext.newPage();
  await library.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await library.goto(baseUrl + '/#evidence-library', { waitUntil: 'domcontentloaded' });
  await library.waitForSelector('#evidenceAdd:not(:disabled)', { visible: true });
  assert.equal(await library.evaluate(() => document.documentElement.scrollWidth <= 390), true);
  const evidenceCases = [
    ['nsc', 'Project', 'School service project'],
    ['dhet', 'Coursework', 'Workshop coursework'],
    ['qcto', 'Logbook entry', 'Pump-check logbook'],
    ['university', 'Research', 'Capstone report'],
    ['professional', 'Practical', 'Workplace process trial']
  ];
  const fixture = path.join(ARTIFACT_DIR, 'synthetic-evidence.txt');
  fs.writeFileSync(fixture, 'Synthetic workshop evidence for browser QA.');
  for (const [index, [pathway, kind, title]] of evidenceCases.entries()) {
    await library.click('#evidenceAdd');
    const entries = { pathway, kind, title, setting: 'Sample programme', task: 'Complete a supervised check.', action: 'I recorded the readings.', result: 'The log identified a recheck.' };
    await library.$eval('#evidenceForm', (form, values) => {
      for (const [name, value] of Object.entries(values)) {
        const field = form.elements.namedItem(name);
        field.value = value;
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, entries);
    if (pathway === 'qcto') {
      await library.$eval('#evidenceSources', details => { details.open = true; });
      await library.type('[name="sourceUrl"]', 'https://example.org/evidence/logbook');
      await (await library.$('[name="files"]')).uploadFile(fixture);
    }
    await library.click('#evidenceSave');
    await library.waitForFunction(count => document.querySelector('#evidenceList').childElementCount === count && !document.querySelector('#evidenceDialog').open, {}, index + 1);
  }
  await library.select('#evidenceFilter', 'qcto');
  assert.equal(await library.$eval('#evidenceList', el => el.childElementCount), 1);
  await library.$eval('#evidenceList details', el => { el.open = true; });
  await library.click('#evidenceList .evidence-entry-actions button:first-child');
  assert.equal(await library.$eval('#evidenceFiles', el => el.textContent.includes('synthetic-evidence.txt')), true);
  await library.$eval('#evidenceForm [name="result"]', el => { el.value = 'I identified a recheck and reported it.'; });
  await library.click('#evidenceSave');
  await library.waitForFunction(() => !document.querySelector('#evidenceDialog').open);
  await library.reload({ waitUntil: 'domcontentloaded' });
  await library.waitForFunction(() => document.querySelector('#evidenceList').childElementCount === 5);
  await library.type('#evidenceSearch', 'Pump-check');
  assert.equal(await library.$eval('#evidenceList', el => el.childElementCount), 1);
  await library.click('#evidenceList summary');
  assert.match(await library.$eval('#evidenceList', el => el.textContent), /identified a recheck and reported it/);
  assert.equal(await library.$eval('#evidenceList a', el => el.href), 'https://example.org/evidence/logbook');
  const savedAttachment = await library.evaluate(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open('careerbud-evidence', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const records = await new Promise(resolve => {
      const request = db.transaction('records').objectStore('records').getAll();
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    return records.find(record => record.pathway === 'qcto').files[0].blob.text();
  });
  assert.equal(savedAttachment, 'Synthetic workshop evidence for browser QA.');
  await library.screenshot({ path: path.join(ARTIFACT_DIR, 'careerbud_evidence_mobile.png'), fullPage: false });
  library.once('dialog', dialog => dialog.accept());
  await library.click('#evidenceList .evidence-entry-actions button:last-child');
  await library.waitForFunction(() => document.querySelector('#evidenceStatus').textContent === 'Evidence deleted.');
  await library.reload({ waitUntil: 'domcontentloaded' });
  await library.waitForFunction(() => document.querySelector('#evidenceList').childElementCount === 4);
  await libraryContext.close();
  console.log('  ✓ All five evidence pathways, attachments, search, edit, delete and reload verified');

  console.log('Checking the crawler and company import controls...');
  const research = await browser.newPage();
  await research.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  const duringCrawl = await research.evaluate(() => {
    document.getElementById('landingPathway').value = 'learner';
    document.getElementById('landingVacancy').value = 'Maintenance apprentice\nRequirements include supervised workshop practice and careful recordkeeping.';
    document.getElementById('landing-draft-form').requestSubmit();
    const website = document.getElementById('firmWebsite');
    const button = document.getElementById('fetchInfoBtn');
    window.fetch = () => new Promise(resolve => { window.completeResearchCheck = resolve; });
    website.value = 'https://example.com';
    button.click();
    return [website.disabled, button.disabled, document.getElementById('crawlProgress').hidden];
  });
  assert.deepEqual(duringCrawl, [true, true, false]);
  assert.match(await research.$eval('#jobDescInput', el => el.value), /supervised workshop practice/);
  await research.evaluate(() => window.completeResearchCheck(new Response(JSON.stringify({
    status: 'success', data: { title: 'Example Employer', description: 'Apprenticeship programme' }
  }))));
  const toast = '#companyResearchToasts .careerbud-toast';
  await research.waitForSelector(toast + '[data-type="success"]');
  assert.match(await research.$eval('#firmSiteNote', el => el.value), /Apprenticeship programme/);
  for (const [status, type] of [[404, 'warning'], [503, 'error']]) {
    await research.evaluate(code => {
      document.getElementById('fetchInfoBtn').click();
      window.completeResearchCheck(new Response('Upstream internal diagnostic', { status: code }));
    }, status);
    await research.waitForSelector(toast + '[data-type="' + type + '"]');
    const text = await research.$eval(toast, el => el.textContent);
    assert.ok(text.includes('SITE-' + status));
    assert.doesNotMatch(text, /internal diagnostic/);
    assert.equal(await research.$eval('#firmWebsite', el => el.disabled), false);
  }
  const header = await research.evaluate(async () => {
    const original = URL.createObjectURL;
    let template;
    URL.createObjectURL = blob => {
      template = blob;
      return original.call(URL, blob);
    };
    document.getElementById('downloadCsvTemplateBtn').click();
    URL.createObjectURL = original;
    return (await template.text()).trimEnd();
  });
  const firstFile = path.join(ARTIFACT_DIR, 'companies.csv');
  const secondFile = path.join(ARTIFACT_DIR, 'extra-companies.csv');
  fs.writeFileSync(firstFile, [header, ...Array.from({ length: 30 }, (_, i) => 'Example Employer ' + i + ',,,,,')].join('\n'));
  fs.writeFileSync(secondFile, header + '\nExtra employer,,,,,\n');
  const upload = await research.$('#csvFileInput');
  await upload.uploadFile(firstFile);
  await research.waitForSelector(toast + '[data-type="success"]');
  assert.match(await research.$eval('#companyImportQuota', el => el.textContent), /^0 of 30/);
  await upload.uploadFile(secondFile);
  await research.waitForFunction(() => document.getElementById('companyResearchToasts').textContent.includes('CSV-CYCLE-LIMIT'));
  await research.reload({ waitUntil: 'domcontentloaded' });
  assert.match(await research.$eval('#companyImportQuota', el => el.textContent), /0 of 30.+latest attempt: rejected/);
  await research.close();
  console.log('  ✓ Crawler delay, success, errors, and repeat uploads verified in the browser');

  if (!builderOnly) {
  // 6. Reference Portal (A4 Even-Page Edition) — Verify unbiased neutral baseline + Constructive/Negative feedback
  console.log('Test 6: Verifying /reference-portal (A4 Even-Page Edition — Unbiased Baseline & Constructive Mode)...');
  await page.goto(baseUrl + '/reference-portal', { waitUntil: 'domcontentloaded' });
  assert.equal(await page.$eval('.grid', el => getComputedStyle(el).display), 'grid', 'A4 portal must load its local utilities');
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
  assert.equal(await page.$eval('#btn-external-url', el => getComputedStyle(el).display), 'none', 'Welkom portal must apply its local hidden utility');
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.$eval('.fa-solid', el => document.fonts.check(getComputedStyle(el).font)), true, 'Welkom portal must load its local icon font');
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
  assert.equal(welkomCheck.neuSelectedOnLoad, 0, 'Welkom portal must not pre-select observation chips before MTBS review');
  assert.ok(!/without reservation/i.test(welkomCheck.defaultConductText), 'Welkom portal default conclusion must be neutral factual confirmation, not highest endorsement');
  assert.ok(/constructive development perspective/i.test(welkomCheck.deliveryWithNeg), 'Selecting a constructive/negative chip must populate the generated narrative');
  assert.ok(welkomCheck.robots.includes('noindex'), 'Welkom portal must have noindex meta tag');
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'reference_portal_welkom.png'), fullPage: false });
  console.log('  ✓ Welkom 2026 portal verified (neutral baseline + positive/neutral/constructive support)');

  console.log('Test 8: Verifying Welkom subject records and grading rules...');
  const subjectCheck = await page.evaluate(() => {
    const register = document.getElementById('subject-register');
    const form = document.getElementById('subject-record-form');
    const list = document.getElementById('subject-record-list');
    const results = document.getElementById('letter-marks-table-container');
    const badge = document.getElementById('letter-distinction-badge');
    const taught = document.getElementById('letter-subjects-taught');
    const moderated = document.getElementById('letter-subjects-moderated');
    const blank = list.children.length === 0 && form.elements.semester.value === '' && !register.open;
    register.open = true;
    const exportBtn = document.getElementById('export-welkom-register');
    const exportStatus = document.getElementById('export-welkom-status');
    exportBtn.click();
    const emptyExportMessage = exportStatus.textContent.includes('No saved rows');
    function fill(values) {
      for (const [name, value] of Object.entries(values)) {
        const field = form.elements.namedItem(name);
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    const subject = 'Sample Accounting N4';
    fill({ subject, role: 'facilitated' });
    form.requestSubmit();
    const rejectsMissingSemester = list.children.length === 0;
    fill({ semester: '1', metric: 'average', result: '95' });
    form.requestSubmit();
    const aggregateHasNoDistinction = badge.classList.contains('hidden') && results.textContent.includes('Class average 95%');
    fill({ subject, semester: '2', role: 'both', metric: 'individual', result: '81' });
    const requiresGradingBody = form.elements.confirmed.disabled && document.getElementById('subject-grading-confirmation').hidden;
    fill({ programme: 'TVET Report 191 (NATED)', body: 'Synthetic assessment body', threshold: '80', policy: 'Synthetic grading rule', confirmed: 'yes' });
    form.requestSubmit();
    const twoSemesters = list.children.length === 2 &&
      taught.textContent.includes('Semester 1') && taught.textContent.includes('Semester 2') &&
      moderated.textContent.includes('Semester 2') && !moderated.textContent.includes('Semester 1');
    const verified = !badge.classList.contains('hidden') && /81%.*80% minimum, Synthetic grading rule/.test(results.textContent);
    exportBtn.click();
    const exportedTwoRows = /Exported 2 saved rows to a local JSON file\./.test(exportStatus.textContent);
    fill({ subject: subject.toUpperCase(), semester: '2', role: 'facilitated' });
    form.requestSubmit();
    const rejectsDuplicate = list.children.length === 2 && form.elements.subject.validity.customError;
    document.getElementById('cancel-subject-record').click();
    list.children[1].querySelector('button').click();
    fill({ result: '79' });
    form.requestSubmit();
    const clearsOldDistinction = badge.classList.contains('hidden') && results.textContent.includes('79%');
    return { blank, emptyExportMessage, rejectsMissingSemester, aggregateHasNoDistinction, requiresGradingBody, twoSemesters, verified, exportedTwoRows, rejectsDuplicate, clearsOldDistinction };
  });
  for (const [check, passed] of Object.entries(subjectCheck)) assert.equal(passed, true, check);
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await page.$eval('#subject-record-list', el => el.children.length), 2);
  assert.match(await page.$eval('#letter-marks-table-container', el => el.textContent), /79%/);
  page.once('dialog', dialog => dialog.accept());
  await page.click('#subject-record-list li:nth-child(2) button:nth-child(2)');
  assert.equal(await page.$eval('#subject-record-list', el => el.children.length), 1);
  assert.equal(await page.$eval('#letter-subjects-moderated', el => el.textContent), '');
  assert.doesNotMatch(await page.$eval('#letter-marks-table-container', el => el.textContent), /Semester 2/);
  await page.setViewport({ width: 390, height: 844 });
  assert.equal(await page.$eval('#subject-record-form', el => el.scrollWidth <= el.clientWidth), true);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, 'reference_portal_welkom_subjects_mobile.png'), fullPage: false });
  console.log('  ✓ Welkom subject CRUD, grading safeguards, persistence and mobile layout verified');

  assert.deepEqual(consoleErrors, [], `Console/page errors detected: ${consoleErrors.join('; ')}`);
  assert.deepEqual(failedSameOrigin, [], `Failed same-origin requests: ${failedSameOrigin.join(', ')}`);
  }

  console.log('Checking PWA manifest, icons, offline cache, and safe worker upgrade...');
  const pwaContext = await browser.createBrowserContext();
  try {
    const pwa = await pwaContext.newPage();
    const pwaErrors = [];
    pwa.on('pageerror', err => pwaErrors.push(String(err)));

    await pwa.setViewport({ width: 320, height: 740, isMobile: true, hasTouch: true });
    await pwa.goto(baseUrl + '/', { waitUntil: 'load' });

    // 1. Manifest & icon pack HTTP 200 checks
    const manifestStatus = await pwa.evaluate(async () => {
      const res = await fetch('/manifest.json');
      if (!res.ok) return { ok: false, status: res.status };
      const manifest = await res.json();
      const urls = [
        '/favicon.ico',
        '/favicon.svg',
        '/favicon-16x16.png',
        '/favicon-32x32.png',
        '/apple-touch-icon.png',
        ...(manifest.icons || []).map(icon => icon.src)
      ];
      const checks = await Promise.all(urls.map(async src => {
        const iconRes = await fetch(src);
        return { src, status: iconRes.status };
      }));
      return { ok: true, manifest, checks };
    });
    assert.equal(manifestStatus.ok, true, 'manifest.json must load with HTTP 200');
    assert.equal(manifestStatus.manifest.display, 'standalone');
    assert.equal(manifestStatus.manifest.start_url, '/');
    for (const check of manifestStatus.checks) {
      assert.equal(check.status, 200, `PWA asset ${check.src} must return HTTP 200`);
    }

    // 2. Wait for Service Worker registration, activation, and page control
    await pwa.waitForFunction(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/');
      return Boolean(reg && reg.active);
    }, { timeout: 10000 });
    await pwa.reload({ waitUntil: 'load' });
    await pwa.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 10000 });

    // 3. Save a draft (localStorage) + Evidence Library record (IndexedDB)
    await pwa.click('.intake-modes label:nth-of-type(2)');
    await pwa.click('#startDraftBtn');
    await pwa.click('#nextStepBtn');
    await pwa.type('#fullName', 'OFFLINE CANDIDATE');
    await pwa.click('#saveBtn');
    await pwa.click('.workspace-library-link');
    await pwa.waitForSelector('#evidenceAdd:not(:disabled)', { visible: true });
    await pwa.click('#evidenceAdd');
    await pwa.$eval('#evidenceForm', form => {
      const values = {
        pathway: 'qcto',
        kind: 'Logbook entry',
        title: 'Offline Pump Check',
        setting: 'Workshop',
        task: 'Verify safety valves.',
        action: 'Logged pressure gauge readings.',
        result: 'Confirmed safe operating range.'
      };
      for (const [name, value] of Object.entries(values)) {
        const field = form.elements.namedItem(name);
        field.value = value;
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await pwa.click('#evidenceSave');
    await pwa.waitForFunction(() => document.querySelector('#evidenceList')?.childElementCount === 1 && !document.querySelector('#evidenceDialog')?.open);

    // 4. Go offline (both page and pwaContext's Service Worker target), reload '/', verify app + saved localStorage + IndexedDB survive
    const swTarget = await browser.waitForTarget(t => t.type() === 'service_worker' && t.browserContext() === pwaContext && t.url().startsWith(baseUrl));
    const swClient = await swTarget.createCDPSession();
    await swClient.send('Network.enable');
    await swClient.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await pwa.setOfflineMode(true);
    await pwa.goto(baseUrl + '/', { waitUntil: 'load' });
    assert.equal(await pwa.$eval('#cvName', el => el.innerText), 'OFFLINE CANDIDATE', 'Offline reload must preserve saved localStorage draft');
    const offlineEvidenceCount = await pwa.evaluate(async () => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('careerbud-evidence', 1);
        req.onsuccess = () => resolve(req.result);
      });
      const records = await new Promise(resolve => {
        const req = db.transaction('records').objectStore('records').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      return records.length;
    });
    assert.equal(offlineEvidenceCount, 1, 'Offline reload must preserve IndexedDB evidence');

    // 5. Offline navigation to uncached route must render offline.html cleanly with zero overflow at 320px
    await pwa.goto(baseUrl + '/uncached-offline-check', { waitUntil: 'domcontentloaded' });
    assert.match(await pwa.title(), /Offline/i);
    assert.equal(await pwa.evaluate(() => document.documentElement.scrollWidth <= 320), true, 'offline.html must fit 320px viewport without overflow');

    // 6. Restore network, serve next SW version, verify safe update banner + upgrade preserves data
    await swClient.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });
    await swClient.detach();
    await pwa.setOfflineMode(false);
    await pwa.goto(baseUrl + '/', { waitUntil: 'load' });
    await pwa.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 10000 });
    swVersionOverride = 'careerbud-v3';
    await pwa.evaluate(() => window.__CAREERBUD_PWA__.checkForUpdate());
    await pwa.waitForSelector('#pwaUpdateBanner:not([hidden])', { visible: true, timeout: 10000 });
    assert.equal(await pwa.evaluate(() => document.documentElement.scrollWidth <= 320), true, 'Update banner must fit 320px viewport without overflow');

    await Promise.all([
      pwa.waitForNavigation({ waitUntil: 'load', timeout: 10000 }),
      pwa.click('#pwaUpdateApply')
    ]);
    await pwa.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 10000 });
    assert.equal(await pwa.$eval('#cvName', el => el.innerText), 'OFFLINE CANDIDATE', 'SW upgrade must preserve localStorage draft');
    const postUpgradeEvidenceCount = await pwa.evaluate(async () => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('careerbud-evidence', 1);
        req.onsuccess = () => resolve(req.result);
      });
      const records = await new Promise(resolve => {
        const req = db.transaction('records').objectStore('records').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      return records.length;
    });
    assert.equal(postUpgradeEvidenceCount, 1, 'SW upgrade must preserve IndexedDB evidence');
    assert.deepEqual(pwaErrors, [], `PWA page errors detected: ${pwaErrors.join('; ')}`);
    console.log('  ✓ PWA manifest, icons, offline persistence, offline.html fallback, and safe SW upgrade verified');
  } finally {
    swVersionOverride = null;
    await pwaContext.close();
  }

  console.log('Checking step-by-step intro video walkthrough modal & chapters...');
  const introContext = await browser.createBrowserContext();
  try {
    const intro = await introContext.newPage();
    const introErrors = [];
    intro.on('pageerror', err => introErrors.push(String(err)));
    await intro.setViewport({ width: 320, height: 740, isMobile: true, hasTouch: true });
    await intro.goto(baseUrl + '/', { waitUntil: 'load' });

    const mediaCheck = await intro.evaluate(async () => {
      const [vidRes, posterRes, vttRes] = await Promise.all([
        fetch('/media/careerbud-intro.webm'),
        fetch('/media/careerbud-intro-poster.png'),
        fetch('/media/careerbud-intro.vtt')
      ]);
      return {
        videoStatus: vidRes.status,
        posterStatus: posterRes.status,
        vttStatus: vttRes.status
      };
    });
    assert.equal(mediaCheck.videoStatus, 200);
    assert.equal(mediaCheck.posterStatus, 200);
    assert.equal(mediaCheck.vttStatus, 200);

    await intro.click('#introGuideOpenLanding');
    await intro.waitForFunction(() => document.getElementById('introGuideDialog').open);
    await intro.waitForFunction(() => {
      const v = document.getElementById('introGuideVideo');
      return v.readyState >= 1 && Number.isFinite(v.duration) && v.duration >= 20;
    }, { timeout: 10000 });

    const videoMeta = await intro.evaluate(() => {
      const v = document.getElementById('introGuideVideo');
      return {
        readyState: v.readyState,
        duration: v.duration,
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        overflow: document.documentElement.scrollWidth <= 320,
        dialogOverflow: document.getElementById('introGuideDialog').scrollWidth <= document.getElementById('introGuideDialog').clientWidth,
        tabMapText: document.querySelector('.intro-map-grid').textContent
      };
    });
    assert.equal(videoMeta.videoWidth, 1280);
    assert.equal(videoMeta.videoHeight, 720);
    assert.equal(videoMeta.overflow, true, 'Intro modal page must not overflow 320px viewport');
    assert.equal(videoMeta.dialogOverflow, true, 'Intro dialog content must not overflow at 320px');
    for (const tabName of ['Role', 'Profile', 'Evidence', 'Letter', 'Practice']) {
      assert.ok(videoMeta.tabMapText.includes(tabName), `What-goes-where grid must explain ${tabName} tab`);
    }

    await intro.click('[data-intro-chapter="1"]');
    await intro.waitForFunction(() => document.getElementById('introGuideVideo').currentTime >= 5.5, { timeout: 5000 });
    await intro.click('[data-intro-chapter="2"]');
    await intro.waitForFunction(() => document.getElementById('introGuideVideo').currentTime >= 11.5, { timeout: 5000 });
    assert.equal(await intro.$eval('[data-intro-chapter="2"]', el => el.classList.contains('active')), true);

    await intro.click('#introGuideClose');
    assert.equal(await intro.$eval('#introGuideDialog', el => el.open), false);
    assert.equal(await intro.$eval('#introGuideVideo', el => el.paused), true, 'Closing intro modal must pause video');

    await intro.click('.intake-modes label:nth-of-type(2)');
    await intro.click('#startDraftBtn');
    await intro.click('#introGuideOpenWorkspace');
    assert.equal(await intro.$eval('#introGuideDialog', el => el.open), true, 'Workspace Video intro button must open modal');
    await intro.click('#introGuideClose');
    assert.deepEqual(introErrors, [], `Intro video errors detected: ${introErrors.join('; ')}`);
    console.log('  ✓ Intro video walkthrough, captions, chapter seek, 5-tab map, and 320px layout verified');
  } finally {
    await introContext.close();
  }

  console.log('Checking Google Workspace bridge & offline vacancy-evidence mapper...');
  const googleContext = await browser.createBrowserContext();
  try {
    const gPage = await googleContext.newPage();
    const gErrors = [];
    gPage.on('pageerror', err => gErrors.push(String(err)));
    await gPage.goto(baseUrl + '/', { waitUntil: 'load' });
    await gPage.click('.intake-modes label:nth-of-type(2)');
    await gPage.click('#startDraftBtn');
    await gPage.click('#nextStepBtn');
    await gPage.type('#fullName', 'Sample Candidate');

    const normalizedUrl = await gPage.evaluate(() =>
      window.SankofaGoogleBridge.normalizeGoogleSheetsCsvUrl(
        'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/edit#gid=42'
      )
    );
    assert.equal(
      normalizedUrl,
      'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/export?format=csv&gid=42'
    );

    await gPage.click('#workspacePreviewBtn');
    await gPage.waitForSelector('#exportGoogleDocBtn', { visible: true });
    await gPage.click('#exportGoogleDocBtn');
    await gPage.waitForFunction(
      () => document.getElementById('documentExportStatus').textContent.includes('Downloaded an editable Word file'),
      { timeout: 5000 }
    );

    await gPage.click('#workspaceEditBtn');
    await gPage.click('#workspaceHomeBtn');
    await gPage.click('.intake-modes label:nth-of-type(1)');
    await gPage.type('#landingVacancy', 'Seeking TVET intern with Excel reconciliations and customer communication.');
    await gPage.click('#startDraftBtn');
    await gPage.evaluate(() => focusWorkspaceField('role1Bullets'));
    await gPage.type('#role1Bullets', 'Built Excel reconciliations for weekly stock reports.');
    await gPage.evaluate(() => focusWorkspaceField('jobDescInput'));
    await gPage.click('#vacancyEvidenceCheckBtn');
    const matchText = await gPage.$eval('#vacancyEvidenceOutput', el => el.textContent);
    assert.match(matchText, /Offline match \(\$0\): \d+%/);
    assert.match(matchText, /excel/i);
    assert.deepEqual(gErrors, [], `Google bridge / coach errors detected: ${gErrors.join('; ')}`);
    console.log('  ✓ Google Docs fallback export, Sheets URL normalization, and $0 vacancy-evidence mapper verified');
  } finally {
    await googleContext.close();
  }

  console.log('ALL SMOKE TESTS PASSED WITH 0 CONSOLE ERRORS.');
} finally {
  await browser.close();
  server.closeAllConnections?.();
  server.close();
}
