import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(ROOT, 'tests', 'package.json'));
const puppeteer = require('puppeteer-core');

const MEDIA_DIR = path.join(ROOT, 'media');
const FRAMES_DIR = path.join(MEDIA_DIR, 'frames');
const VIDEO_PATH = path.join(MEDIA_DIR, 'careerbud-intro.webm');
const POSTER_PATH = path.join(MEDIA_DIR, 'careerbud-intro-poster.png');
const VTT_PATH = path.join(MEDIA_DIR, 'careerbud-intro.vtt');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2'
};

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

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let rel = urlPath === '/' ? '/index.html' : urlPath;
    let full = path.join(ROOT, rel);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) full = path.join(full, 'index.html');
    else if (!fs.existsSync(full) && fs.existsSync(full + '.html')) full = full + '.html';
    if (!fs.existsSync(full)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(fs.readFileSync(full));
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

/**
 * Patch WebM EBML Info element to inject a finite Duration if MediaRecorder omitted it.
 * Reads TimecodeScale (0x2AD7B1) and inserts/updates Duration (0x4489, float64).
 */
function ensureWebmDuration(buf, durationMs) {
  // Locate Segment Info element ID 0x1549A966
  const infoId = Buffer.from([0x15, 0x49, 0xA9, 0x66]);
  const infoIdx = buf.indexOf(infoId);
  if (infoIdx === -1) return buf;

  // Read VINT size after infoId (usually 8-byte unknown size or regular VINT)
  const sizePos = infoIdx + 4;
  const first = buf[sizePos];
  let vintLen = 1;
  let mask = 0x80;
  while (vintLen <= 8 && (first & mask) === 0) {
    vintLen++;
    mask >>= 1;
  }
  if (vintLen > 8) return buf;

  // Check if Duration element (0x44 0x89) already exists within the first 256 bytes of Info
  const searchEnd = Math.min(buf.length, sizePos + vintLen + 256);
  const infoSlice = buf.subarray(sizePos + vintLen, searchEnd);
  const durId = Buffer.from([0x44, 0x89]);
  if (infoSlice.indexOf(durId) !== -1) {
    return buf;
  }

  // Read TimecodeScale (0x2AD7B1) default 1,000,000 ns (1ms per tick)
  let timecodeScale = 1_000_000;
  const tcId = Buffer.from([0x2A, 0xD7, 0xB1]);
  const tcRel = infoSlice.indexOf(tcId);
  if (tcRel !== -1) {
    const tcLenByte = infoSlice[tcRel + 3];
    const tcLen = tcLenByte & 0x7F;
    if (tcLen >= 1 && tcLen <= 8) {
      let val = 0;
      for (let i = 0; i < tcLen; i++) val = val * 256 + infoSlice[tcRel + 4 + i];
      if (val > 0) timecodeScale = val;
    }
  }

  const ticks = (durationMs * 1_000_000) / timecodeScale;
  // Build Duration element: 0x44 0x89, VINT length 8 (0x88), float64 BE
  const durElem = Buffer.alloc(11);
  durElem[0] = 0x44;
  durElem[1] = 0x89;
  durElem[2] = 0x88;
  durElem.writeDoubleBE(ticks, 3);

  // Decode old Info payload size (if finite) and update by +11 bytes
  let oldSize = 0n;
  for (let i = 0; i < vintLen; i++) {
    const b = BigInt(i === 0 ? (buf[sizePos] & (mask - 1)) : buf[sizePos + i]);
    oldSize = (oldSize << 8n) | b;
  }
  const allOnes = (1n << BigInt(7 * vintLen)) - 1n;
  const out = Buffer.concat([
    buf.subarray(0, sizePos + vintLen),
    durElem,
    buf.subarray(sizePos + vintLen)
  ]);

  if (oldSize !== allOnes) {
    const newSize = oldSize + BigInt(durElem.length);
    for (let i = vintLen - 1; i >= 0; i--) {
      const shift = BigInt(8 * (vintLen - 1 - i));
      let byteVal = Number((newSize >> shift) & 0xFFn);
      if (i === 0) byteVal |= mask;
      out[sizePos + i] = byteVal;
    }
  }

  // Also update Segment size if finite
  const segId = Buffer.from([0x18, 0x53, 0x80, 0x67]);
  const segIdx = out.indexOf(segId);
  if (segIdx !== -1) {
    const sPos = segIdx + 4;
    const sFirst = out[sPos];
    let sLen = 1;
    let sMask = 0x80;
    while (sLen <= 8 && (sFirst & sMask) === 0) {
      sLen++;
      sMask >>= 1;
    }
    if (sLen <= 8) {
      let sOld = 0n;
      for (let i = 0; i < sLen; i++) {
        const b = BigInt(i === 0 ? (out[sPos] & (sMask - 1)) : out[sPos + i]);
        sOld = (sOld << 8n) | b;
      }
      const sAllOnes = (1n << BigInt(7 * sLen)) - 1n;
      if (sOld !== sAllOnes) {
        const sNew = sOld + BigInt(durElem.length);
        for (let i = sLen - 1; i >= 0; i--) {
          const shift = BigInt(8 * (sLen - 1 - i));
          let byteVal = Number((sNew >> shift) & 0xFFn);
          if (i === 0) byteVal |= sMask;
          out[sPos + i] = byteVal;
        }
      }
    }
  }

  return out;
}

const SEGMENTS = [
  {
    frame: '01-create-new.png',
    start: 0,
    end: 6,
    chapter: 'Step 1 of 4 · Create New CV',
    title: 'Choose Vacancy or General CV, pick your pathway, and start',
    detail: 'Paste a job advert to tailor—or pick Build a general CV (hides vacancy-only cards)—then start.',
    badge: 'Landing Intake → Start application',
    bullets: [
      '1. Pick "I have a vacancy" or "Build a general CV"',
      '2. General CV hides vacancy-only fields',
      '3. Choose Learner or Professional',
      '4. Click "Start application"'
    ]
  },
  {
    frame: '02-import-cv.png',
    start: 6,
    end: 12,
    chapter: 'Step 2 of 4 · Import Existing CV',
    title: 'Read PDF, DOCX, or TXT privately in your browser',
    detail: 'Review extracted fields, check only what you want to copy, edit inline, and confirm.',
    badge: 'Import CV → Local PDF/DOCX/TXT parser',
    bullets: [
      '1. Click "Import existing CV"',
      '2. Choose PDF, DOCX, or TXT file',
      '3. Tick & edit suggested fields',
      '4. Click "Confirm & open CV editor"'
    ]
  },
  {
    frame: '03-tab-role.png',
    start: 12,
    end: 14.4,
    chapter: 'Step 3 of 4 · Update CV · Tab 1: Role',
    title: 'What goes in Role: employer, Sheets sync & offline $0 gap check',
    detail: 'Track slots, sync Google Sheets employers, paste the advert, and check evidence vs advert ($0).',
    badge: 'Tab 1 (Role) → Employer & $0 Gap Check',
    bullets: [
      '• Applications & outcome tracking',
      '• Employer & Google Sheets sync',
      '• Check evidence vs advert ($0 offline)',
      '• Name, phone, email & contact header'
    ]
  },
  {
    frame: '04-tab-profile.png',
    start: 14.4,
    end: 16.6,
    chapter: 'Step 3 of 4 · Update CV · Tab 2: Profile',
    title: 'What goes in Profile: headline, summary, proofs & capabilities',
    detail: 'Write a 2-sentence headline & summary, 3 verified proof highlights, and skill chips.',
    badge: 'Tab 2 (Profile) → Summary & Skills',
    bullets: [
      '• Role-aligned CV headline',
      '• 2-sentence profile summary',
      '• 3 concrete proof highlights',
      '• Core capability & skill chips'
    ]
  },
  {
    frame: '05-tab-evidence.png',
    start: 16.6,
    end: 19.0,
    chapter: 'Step 3 of 4 · Update CV · Tab 3: Evidence',
    title: 'What goes in Evidence: experience, NQF/WIL qualifications & QR',
    detail: 'Add roles or practicals, NATED/QCTO/university education, and optional portfolio QR link.',
    badge: 'Tab 3 (Evidence) → Work, NQF & QR',
    bullets: [
      '• Work, WIL & practical roles',
      '• NQF level & qualification details',
      '• Modules, logbook & activities',
      '• Optional portfolio QR link'
    ]
  },
  {
    frame: '06-tab-letter.png',
    start: 19.0,
    end: 21.0,
    chapter: 'Step 3 of 4 · Update CV · Tab 4: Letter',
    title: 'What goes in Letter: tailored cover letter & document preset',
    detail: 'Craft opening, value, and closing paragraphs and choose Minimal, Modern, or Academic style.',
    badge: 'Tab 4 (Letter) → Cover Letter & Style',
    bullets: [
      '• Opening & motivation paragraph',
      '• Evidence-backed value paragraph',
      '• Employer-specific fit line',
      '• Minimal, Modern, or Academic style'
    ]
  },
  {
    frame: '07-tab-practice.png',
    start: 21.0,
    end: 23.0,
    chapter: 'Step 3 of 4 · Update CV · Tab 5: Practice',
    title: 'What goes in Practice: outreach scripts & 90s STAR simulator',
    detail: 'Copy email/LinkedIn outreach messages and rehearse timed 90-second interview answers.',
    badge: 'Tab 5 (Practice) → Outreach & STAR',
    bullets: [
      '• Email & LinkedIn outreach drafts',
      '• Final readiness checklist',
      '• 90-second STAR simulator',
      '• Voice or typing recall practice'
    ]
  },
  {
    frame: '08-preview-export.png',
    start: 23.0,
    end: 28.0,
    chapter: 'Step 4 of 4 · Preview, Save & Export',
    title: 'Preview CV, cover letter & STAR cards, then export PDF, Word or Docs',
    detail: 'Check changed fields, Print/Save PDF, Download editable Word / Export to Google Docs, or back up.',
    badge: 'Preview → PDF, Word & Google Docs',
    bullets: [
      '• Live changed-fields badge',
      '• Print / Save as PDF pack',
      '• Download Word / Export Google Docs',
      '• JSON & Share Code backups'
    ]
  }
];

function buildVtt() {
  const fmt = (sec) => {
    const ms = Math.round((sec % 1) * 1000);
    const total = Math.floor(sec);
    const s = total % 60;
    const m = Math.floor(total / 60);
    return `00:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  };
  const cues = SEGMENTS.map((seg, i) =>
    `${i + 1}\n${fmt(seg.start)} --> ${fmt(seg.end)}\n${seg.chapter}\n${seg.title}. ${seg.detail}`
  );
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

async function captureFrames(browser, baseUrl) {
  fs.mkdirSync(FRAMES_DIR, { recursive: true });
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });

  // 1. Landing: Create New CV
  await page.goto(baseUrl + '/', { waitUntil: 'load' });
  await page.select('#landingPathway', 'learner');
  await page.type('#landingVacancy', 'Maintenance Apprentice — Pump inspection, valve safety logbooks & preventive maintenance');
  await page.screenshot({ path: path.join(FRAMES_DIR, '01-create-new.png') });

  // 2. Import CV Dialog with parsed suggestions
  const sampleCvPath = path.join(os.tmpdir(), 'careerbud-intro-sample-cv.txt');
  fs.writeFileSync(sampleCvPath, [
    'Lerato Mokoena',
    'Email: lerato@example.co.za',
    'Phone: 072 123 4567',
    'Location: Welkom, Free State',
    'Professional Summary',
    'N6 Engineering Studies candidate with supervised workshop maintenance and pump inspection experience.',
    'Education',
    'National N Diploma N6 | Goldfields TVET College | 2024',
    'Work Experience',
    'Workshop Assistant | Cedarline Engineering | 2025 - Present',
    '- Logged daily pressure and valve safety checks across 12 pumps.',
    'Skills',
    'Preventive maintenance, Safety logbooks, Troubleshooting'
  ].join('\n'));

  await page.click('#cvImportOpenLanding');
  await (await page.$('#cvImportFile')).uploadFile(sampleCvPath);
  await page.waitForFunction(() => document.querySelector('[data-cv-value="email"]')?.value === 'lerato@example.co.za', { timeout: 10000 });
  await page.screenshot({ path: path.join(FRAMES_DIR, '02-import-cv.png') });
  await page.click('#cvImportClose');

  // Enter workspace in Vacancy mode, then import CV inside workspace so vacancy-only tools remain visible
  await page.click('#startDraftBtn');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('mainApp')).display !== 'none');
  await page.click('#cvImportOpenWorkspace');
  await (await page.$('#cvImportFile')).uploadFile(sampleCvPath);
  await page.waitForFunction(() => document.querySelector('[data-cv-value="email"]')?.value === 'lerato@example.co.za', { timeout: 10000 });
  await page.click('#cvImportApply');
  await page.evaluate(() => {
    const fill = (id, val) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    fill('firmName', 'Cedarline Engineering');
    fill('targetRole', 'Maintenance Apprentice');
    fill('headline', 'N6 Engineering Studies Graduate · Workshop & Pump Maintenance');
    fill('proof1', 'Completed 180-hour supervised workshop safety logbook with zero incidents.');
    fill('openPara', 'I am applying for the Maintenance Apprentice placement at Cedarline Engineering.');
  });

  // 3. Tab 1: Role + offline $0 evidence-vs-advert check
  await page.click('[data-tab="target"]');
  await page.evaluate(() => {
    const vacancyDetails = document.getElementById('jobDescInput')?.closest('details');
    if (vacancyDetails) vacancyDetails.open = true;
  });
  await page.click('#vacancyEvidenceCheckBtn');
  await page.waitForFunction(() => document.getElementById('vacancyEvidenceOutput')?.textContent.includes('Offline match ($0)'));
  await page.evaluate(() => {
    document.getElementById('vacancyEvidenceCheckBtn')?.scrollIntoView({ block: 'center' });
  });
  await page.screenshot({ path: path.join(FRAMES_DIR, '03-tab-role.png') });

  // 4. Tab 2: Profile
  await page.click('[data-tab="positioning"]');
  await page.evaluate(() => {
    document.querySelectorAll('.sectionEditor[data-section="positioning"] details').forEach(d => { d.open = true; });
  });
  await page.screenshot({ path: path.join(FRAMES_DIR, '04-tab-profile.png') });

  // 5. Tab 3: Evidence
  await page.click('[data-tab="evidence"]');
  await page.evaluate(() => {
    document.querySelectorAll('.sectionEditor[data-section="evidence"] details').forEach((d, i) => { d.open = i < 2; });
  });
  await page.screenshot({ path: path.join(FRAMES_DIR, '05-tab-evidence.png') });

  // 6. Tab 4: Letter
  await page.click('[data-tab="cover"]');
  await page.evaluate(() => {
    document.querySelectorAll('.sectionEditor[data-section="cover"] details').forEach(d => { d.open = true; });
  });
  await page.screenshot({ path: path.join(FRAMES_DIR, '06-tab-letter.png') });

  // 7. Tab 5: Practice
  await page.click('[data-tab="help"]');
  await page.evaluate(() => {
    document.querySelectorAll('.sectionEditor[data-section="help"] details').forEach(d => { d.open = true; });
  });
  await page.screenshot({ path: path.join(FRAMES_DIR, '07-tab-practice.png') });

  // 8. Preview & Export
  await page.click('#workspacePreviewBtn');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('workspaceDocuments')).display !== 'none');
  await page.screenshot({ path: path.join(FRAMES_DIR, '08-preview-export.png') });

  await context.close();
  try { fs.unlinkSync(sampleCvPath); } catch (_) {}
}

async function renderIntroVideoAndPoster(browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });

  const frameDataUrls = {};
  for (const seg of SEGMENTS) {
    if (!frameDataUrls[seg.frame]) {
      const b64 = fs.readFileSync(path.join(FRAMES_DIR, seg.frame)).toString('base64');
      frameDataUrls[seg.frame] = `data:image/png;base64,${b64}`;
    }
  }

  await page.setContent(`<!doctype html>
<html>
<body style="margin:0;background:#0b1020;">
<canvas id="stage" width="1280" height="720"></canvas>
</body>
</html>`);

  // Render poster image and record 28s WebM walkthrough inside browser context
  const result = await page.evaluate(async ({ segments, frameDataUrls }) => {
    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    const images = {};
    await Promise.all(Object.entries(frameDataUrls).map(([name, src]) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { images[name] = img; resolve(); };
      img.onerror = reject;
      img.src = src;
    })));

    const TOTAL_SECONDS = 28;

    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }

    function drawFrame(tSec, isPoster = false) {
      const segIdx = Math.min(
        segments.length - 1,
        Math.max(0, segments.findIndex(s => tSec >= s.start && tSec < s.end))
      );
      const seg = segments[segIdx];
      const segElapsed = Math.max(0, tSec - seg.start);
      const segDur = Math.max(0.1, seg.end - seg.start);
      const localProgress = Math.min(1, segElapsed / segDur);

      ctx.fillStyle = '#0b1020';
      ctx.fillRect(0, 0, 1280, 720);

      // Left checklist panel (At a glance / What goes here)
      const sideX = 28;
      const sideY = 58;
      const sideW = 300;
      const sideH = 511;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      roundRect(sideX, sideY, sideW, sideH, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 184, 166, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#2dd4bf';
      ctx.font = '700 12px system-ui, Segoe UI, sans-serif';
      ctx.fillText('IN THIS STEP', sideX + 20, sideY + 34);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 18px system-ui, Segoe UI, sans-serif';
      const stepHeading = segIdx === 0 ? 'Create New CV' : segIdx === 1 ? 'Import Existing CV' : segIdx < 7 ? 'What Goes Where' : 'Preview & Export';
      ctx.fillText(stepHeading, sideX + 20, sideY + 62);

      // 5-Tab Mini Indicator when inside Step 3
      const tabLabels = ['Role', 'Profile', 'Evidence', 'Letter', 'Practice'];
      let ty = sideY + 86;
      if (segIdx >= 2 && segIdx <= 6) {
        const activeTabIdx = segIdx - 2;
        tabLabels.forEach((tLabel, tIdx) => {
          const tx = sideX + 20 + (tIdx % 3) * 88;
          const rowY = ty + Math.floor(tIdx / 3) * 34;
          ctx.fillStyle = tIdx === activeTabIdx ? '#14b8a6' : 'rgba(255,255,255,0.08)';
          roundRect(tx, rowY, 82, 26, 13);
          ctx.fill();
          ctx.fillStyle = tIdx === activeTabIdx ? '#042f2e' : '#cbd5e1';
          ctx.font = '700 11.5px system-ui, Segoe UI, sans-serif';
          ctx.fillText(tLabel, tx + 12, rowY + 17);
        });
        ty += 86;
      } else {
        ty += 12;
      }

      // Checklist bullets wrapped cleanly inside 260px
      (seg.bullets || []).forEach((bullet) => {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        roundRect(sideX + 16, ty, sideW - 32, 62, 10);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 13.5px system-ui, Segoe UI, sans-serif';
        const words = bullet.split(' ');
        let line = '';
        let lineY = ty + 24;
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > sideW - 56) {
            ctx.fillText(line, sideX + 26, lineY);
            line = word;
            lineY += 20;
          } else {
            line = test;
          }
        }
        if (line) ctx.fillText(line, sideX + 26, lineY);
        ty += 74;
      });

      // Right viewport: full uncropped 16:9 live UI screenshot (908x511)
      const padX = 344;
      const padTop = 58;
      const viewW = 908;
      const viewH = 511;
      ctx.save();
      roundRect(padX, padTop, viewW, viewH, 16);
      ctx.clip();

      const img = images[seg.frame];
      const scale = 1.0 + 0.015 * Math.sin(localProgress * Math.PI);
      const drawW = viewW * scale;
      const drawH = viewH * scale;
      const offsetX = padX - (drawW - viewW) / 2;
      const offsetY = padTop - (drawH - viewH) / 2;
      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      ctx.restore();

      // Frame border
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1.5;
      roundRect(padX, padTop, viewW, viewH, 16);
      ctx.stroke();

      // Top bar: brand & 4-step progress pills
      ctx.fillStyle = '#0b2a5b';
      roundRect(28, 12, 168, 34, 17);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px system-ui, Segoe UI, sans-serif';
      ctx.fillText('CareerBud Guide', 50, 34);

      const steps = ['1. Create New', '2. Import CV', '3. Update & Tabs', '4. Preview & Export'];
      const activeStep = segIdx === 0 ? 0 : segIdx === 1 ? 1 : segIdx < 7 ? 2 : 3;
      let sx = 212;
      steps.forEach((label, idx) => {
        const w = 176;
        ctx.fillStyle = idx === activeStep ? '#14b8a6' : idx < activeStep ? 'rgba(20,184,166,0.22)' : 'rgba(255,255,255,0.08)';
        roundRect(sx, 12, w, 34, 17);
        ctx.fill();
        ctx.fillStyle = idx === activeStep ? '#042f2e' : '#e2e8f0';
        ctx.font = '700 13px system-ui, Segoe UI, sans-serif';
        ctx.fillText(label, sx + 16, 34);
        sx += w + 10;
      });

      // Top-right badge
      ctx.fillStyle = 'rgba(15,23,42,0.9)';
      roundRect(962, 12, 290, 34, 17);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,184,166,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#99f6e4';
      ctx.font = '600 12.5px system-ui, Segoe UI, sans-serif';
      ctx.fillText(seg.badge, 978, 33);

      // Bottom explanatory callout card
      ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
      roundRect(28, 588, 1224, 114, 16);
      ctx.fill();
      ctx.strokeStyle = '#14b8a6';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#2dd4bf';
      ctx.font = '700 13px system-ui, Segoe UI, sans-serif';
      ctx.fillText(seg.chapter.toUpperCase(), 50, 616);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 23px system-ui, Segoe UI, sans-serif';
      ctx.fillText(seg.title, 50, 648);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '400 16px system-ui, Segoe UI, sans-serif';
      ctx.fillText(seg.detail, 50, 678);

      // Bottom progress bar
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(28, 709, 1224, 5);
      ctx.fillStyle = '#14b8a6';
      const pct = isPoster ? 0.12 : Math.min(1, tSec / TOTAL_SECONDS);
      ctx.fillRect(28, 709, 1224 * pct, 5);
    }

    // Generate crisp poster from Step 1 preview
    drawFrame(1.5, true);
    const posterDataUrl = canvas.toDataURL('image/png');

    // Record real-time 28s walkthrough at 24fps
    const mimeType = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm']
      .find(type => MediaRecorder.isTypeSupported(type)) || 'video/webm';
    const stream = canvas.captureStream(24);
    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 650_000 });
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const donePromise = new Promise((resolve) => {
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: mimeType });
        const buf = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) {
          bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        }
        resolve({ videoBase64: btoa(bin), mimeType });
      };
    });

    recorder.start(250);
    const startMs = performance.now();
    await new Promise((resolve) => {
      function tick() {
        const elapsedSec = (performance.now() - startMs) / 1000;
        drawFrame(Math.min(TOTAL_SECONDS, elapsedSec), false);
        if (elapsedSec >= TOTAL_SECONDS) {
          recorder.stop();
          resolve();
          return;
        }
        setTimeout(tick, 40);
      }
      tick();
    });

    const recorded = await donePromise;
    return { posterDataUrl, ...recorded, durationMs: TOTAL_SECONDS * 1000 };
  }, { segments: SEGMENTS, frameDataUrls });

  const posterB64 = result.posterDataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(POSTER_PATH, Buffer.from(posterB64, 'base64'));

  const rawWebm = Buffer.from(result.videoBase64, 'base64');
  const fixedWebm = ensureWebmDuration(rawWebm, result.durationMs);
  fs.writeFileSync(VIDEO_PATH, fixedWebm);

  // Verify the written WebM loads cleanly with finite duration and 1280x720 dimensions
  await context.close();
  return { sizeBytes: fixedWebm.length, mimeType: result.mimeType };
}

async function verifyGeneratedVideo(browser, baseUrl) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><html><body>
    <video id="v" preload="metadata" src="${baseUrl}/media/careerbud-intro.webm"></video>
  </body></html>`);
  const meta = await page.evaluate(() => new Promise((resolve, reject) => {
    const v = document.getElementById('v');
    const report = () => resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight, readyState: v.readyState });
    if (v.readyState >= 1) {
      report();
      return;
    }
    v.addEventListener('loadedmetadata', report, { once: true });
    v.addEventListener('error', () => reject(new Error('Video error')), { once: true });
  }));
  await ctx.close();
  return meta;
}

fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.writeFileSync(VTT_PATH, buildVtt(), 'utf8');

const { server, baseUrl } = await startStaticServer();
const browser = await puppeteer.launch({
  executablePath: findBrowserExecutable(),
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  console.log('Capturing 8 CareerBud live UI keyframes...');
  await captureFrames(browser, baseUrl);
  console.log('Rendering 28s walkthrough WebM + poster...');
  const info = await renderIntroVideoAndPoster(browser);
  const meta = await verifyGeneratedVideo(browser, baseUrl);
  console.log(`Generated ${VIDEO_PATH} (${(info.sizeBytes / 1024).toFixed(1)} KB, ${meta.width}x${meta.height}, duration=${meta.duration.toFixed(2)}s)`);
  console.log(`Generated ${POSTER_PATH}`);
  console.log(`Generated ${VTT_PATH}`);
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
