# CareerBud — CV & Application Builder

**Sankofa Digital Studio** · South African dual-audience CV, cover letter, and 90-second STAR interview preparation platform.

## Overview

CareerBud is a zero-build, privacy-first web application tailored for two South African career pathways:

1. **🎓 TVET / NATED / NC(V) / QCTO Learner & Graduate Pathway**
   - Built for learners applying for 18-month Work Integrated Learning (WIL) / in-service training toward a National N Diploma, SETA-registered learnerships, artisan apprenticeships / trade tests, or entry-level roles.
   - 9 dedicated occupational tracks: Office Administration / Management Assistant, Financial Management / Bookkeeping, Human Resource Management, IT & Computer Practice, Engineering Studies & Artisan Trades, Hospitality & Catering Services, Educare / ECD, Marketing & Retail, and Public Management.
   - Qualification-first CV layout (`NATED N1–N6`, `National N Diploma`, `NC(V) L2–L4`, `QCTO Occupational Certificate`, `SETA Learnership`, `Trade Test / Red Seal`, `NQF Level`, and `WIL / Logbook Status`).
   - Built-in South African employer, SOE, SETA (`merSETA`, `Services SETA`, `W&RSETA`, `MICT SETA`, `CATHSSETA`, `ETDP SETA`, `BANKSETA`, `FASSET`), youth programme (`YES`, `Harambee`, `SA Youth`, `NYDA`), and `DPSA` presets.

2. **💼 Professional & Experienced Job Seeker Pathway**
   - Built for graduates, specialists, managers, consultants, legal practitioners, technologists, finance professionals, creatives, and TVET/higher-education lecturers, assessors, and moderators.
   - 10 specialist tracks: Legal (Corporate, IP, Labour, Litigation, General Practice), Technology & Software, Finance & Banking, Consulting & Strategy, Marketing & Brand, and Education, TVET Lecturing & Assessment.
   - Experience-first CV layout with years of experience and professional body registrations (`SACE`, `SAICA`, `SAIPA`, `ECSA`, `SABPP`, `LPC`).

## Project Structure

```text
career-bud/
├── index.html                        # CareerBud dual-audience CV & Application Builder
├── workspace.css                     # Responsive editor, disclosures, and document previews
├── workspace.js                      # Reusable editor interactions and application review
├── reference-portal/
│   ├── index.html                    # MTBS Facilitator Reference Portal (A4 Even-Page Print Engine)
│   └── welkom-2026.html              # MTBS Welkom 2026 Extended 5-Screen Reference Portal
├── 404.html                          # Custom 404 page
├── offline.html                      # Offline fallback page
├── manifest.json                     # PWA Web App Manifest
├── sw.js                             # Service Worker (versioned shell cache + safe update)
├── pwa.js                            # Service Worker registration, update banner & install prompt
├── pwa.css                           # PWA update banner & install button styles
├── intro-guide.js                    # Step-by-step intro video walkthrough modal & 5-tab map
├── intro-guide.css                   # Intro video dialog & chapter styles
├── media/
│   ├── careerbud-intro.webm          # Step-by-step CV Create, Import, Update & Export walkthrough video
│   ├── careerbud-intro-poster.png    # Video poster frame
│   └── careerbud-intro.vtt           # Synchronized English WebVTT captions
├── scripts/
│   ├── build_intro_video.mjs         # Live-UI frame capture & walkthrough video builder
│   └── generate_intro_video.py       # Gemini API generator (gemini-omni-1.2-flash + gemini-3.8-flash-tts)
├── favicon.svg                       # Brand icon
├── favicon.ico                       # Multi-resolution favicon
├── icons/                            # PWA icon pack (standard + maskable)
├── vercel.json                       # Clean URLs, legacy filename redirects, security & PWA headers
├── .vercelignore                     # Excludes local tests and docs from Vercel deployment
└── tests/                            # Local headless browser smoke tests (not deployed)
```

## Privacy & Architecture

- **100% Client-Side Storage & Offline PWA:** All application drafts (`localStorage`) and Evidence Library records (`IndexedDB`) live in the user's browser. No user CVs or personal details are uploaded to a backend server. `manifest.json`, `sw.js`, `offline.html`, and `icons/` enable standalone installation and offline use, with explicit update confirmation (`pwa.js`) so open drafts are never reloaded mid-edit.
- **Zero-Network ISO-18004 SVG QR Engine:** Generates inline SVG QR codes for digital transcript/portfolio dossiers completely offline.
- **POPIA Guidance:** Built-in reminders advising candidates not to expose their SA ID number on public CVs unless specifically required.
- Website research sends the company URL to Microlink. Employer CSV sync requests the supplied published URL.

## Application outcomes

Set the status to Submitted when you apply, then record interviews, offers and placements as they happen. The rates use only explicitly recorded submissions on this browser. See the [product review](CAREERBUD-REVIEW.md) for the comparison, measurement plan, and learner facilitator guide.

## Evidence library

Open Evidence library from the homepage or application workspace. Use it to record completed work from any of the five pathways. Record your own contribution and what changed or what you learned. Supporting notes, links and files are optional. Records and attachments are stored in the current browser for this site.

## Importing and editing a CV

Import a text-based PDF, DOCX or TXT from the homepage or workspace. The reader stays in the browser. Confirm the suggested fields, select any existing draft values you want to replace, and use the manual-entry links for missing details. Image-only scans and password-protected PDFs require manual entry or a readable copy.

Edit uses the full workspace. The Preview documents badge counts distinct document fields changed since the draft was last previewed in this tab. Open Preview documents to review or print, and select Back to editing to continue.

The browser readers in `vendor/cv-import` are PDF.js 5.6.205 and JSZip 3.10.1. The upstream licenses are included.

## Step-by-step intro video walkthrough

Select **Watch step-by-step intro** on the homepage or **Video intro** in the workspace to open the walkthrough covering creating a new CV, importing an existing CV, what goes in each of the 5 workspace tabs (`Role`, `Profile`, `Evidence`, `Letter`, `Practice`), and previewing/exporting.

To rebuild the local browser-captured walkthrough assets (`media/careerbud-intro.webm`, `media/careerbud-intro-poster.png`, `media/careerbud-intro.vtt`, and keyframes in `media/frames/`):

```bash
node scripts/build_intro_video.mjs
```

To generate an enhanced MP4 video and optional TTS voiceover via the Gemini API (`google-genai` Interactions API with `gemini-omni-1.2-flash` and `gemini-3.8-flash-tts`):

```bash
GEMINI_API_KEY=... python scripts/generate_intro_video.py --with-narration --wire-html
```

## Running Local Smoke Tests

```bash
cd tests
npm install
npm test
```

Run `npm test -- --builder-only` for just the application builder.

The reference portals serve their stylesheet and icons locally. Regenerate the utility stylesheet from the repo root after changing utility classes.

```bash
npx --yes --package=tailwindcss@3.4.17 tailwindcss -c tests/portal-tailwind.cjs -i tests/portal-tailwind.css -o reference-portal/portal.css --minify
```
