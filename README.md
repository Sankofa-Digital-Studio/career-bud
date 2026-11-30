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
├── reference-portal/
│   ├── index.html                    # MTBS Facilitator Reference Portal (A4 Even-Page Print Engine)
│   └── welkom-2026.html              # MTBS Welkom 2026 Extended 5-Screen Reference Portal
├── 404.html                          # Custom 404 page
├── favicon.svg                       # Brand icon
├── vercel.json                       # Clean URLs, legacy filename redirects, security & noindex headers
├── .vercelignore                     # Excludes local tests and docs from Vercel deployment
└── tests/                            # Local headless browser smoke tests (not deployed)
```

## Privacy & Architecture

- **100% Client-Side Storage:** All application drafts and CRM slots live in the user's browser `localStorage`. No user CVs or personal details are uploaded to a backend server.
- **Zero-Network ISO-18004 SVG QR Engine:** Generates inline SVG QR codes for digital transcript/portfolio dossiers completely offline.
- **POPIA Guidance:** Built-in reminders advising candidates not to expose their SA ID number on public CVs unless specifically required.

## Running Local Smoke Tests

```bash
cd tests
npm install
npm test
```
