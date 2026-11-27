# DenialDesk — Dental EOB Denial Decoder

**#BuildHybridAI 2026 — deadline Mon Nov 30, 2026, 5:00pm ET**

For a billing coordinator at a solo / 2-dentist practice. Screenshot a dental EOB
(JPEG/PNG, never PDF), crop to the denial line, let Gemini Nano transcribe it
on-device via Firebase AI Logic, then **code — not the model — decides** what to
do next from a deterministic CARC+RARC table, with an amount arithmetic check
and a human verification step before any appeal draft.

## What is true, and what is not yet proven

- **Verified:** dental denials run 8–12% on average (Zentist); top denials are
  non-covered (35.24%) and benefit-max (16.82%) — most of those are *not*
  appealable. The app's "recoverable / resubmittable $" counter counts only the
  resubmittable slice (the denied amount, or for CO-45 the rate − allowed
  shortfall), and labels it **at risk, not recovered**.
- **Not verified:** Nano accuracy on dense EOBs. No EOB-specific Nano test
  existed before this build, and the Day 0 test was **not run live before
  building** (the cloud browser could not reach the test harness, and there was
  no Chrome on the build machine that could run Nano). The Nano test panel is
  visible in-app — run it in your own Chrome before trusting Nano. The
  **held-out test** (10 unseen EOBs, sealed truth) is the product GO, not
  the 3 seeded EOBs the app was tuned against.
- **Not claimed:** HIPAA compliance. No recovery rate. No 65% "never
  resubmitted" figure and no $4,000–$8,000 recovered figure — those are medical
  figures, not verified for dental, and are not used anywhere in the app.
- **Deadlines are not invented.** A deadline comes only from a small hand-built
  payer table, and it is now a **per-vehicle clock**, not one number per payer:
  Delta Dental appeal 180 days / timely filing 180 days (the SHORT end of the
  6–12 month range, not the long end) / corrected claim 90 days / retro-authorization
  *no verified window*; every other payer in the table has no verified window yet
  and shows "unknown — check payer portal".
  A **calendar date is rendered only when the correct anchor was actually
  extracted** (notice date for appeals / corrected claims, date of service
  for timely filing) — the notice date lives in the EOB header, outside the
  cropped line, so most triages show the window in days only.

## How it works

> **Round 1 fixes (2026-11-19, expert panel):** the hybrid AI Logic call now uses the documented form (`mode`, `inCloudParams`, `onDeviceParams` — verified in the Firebase docs); CO amounts are never billed to the patient on a contracted plan (CO = contractual obligation, provider absorbs it); the eval is now /27 transcribed fields, first-run-per-EOB only, with silent-wrong-digit detection and a computed GO/NO-GO verdict. See `rounds/round-1.md`.
>
> **Round 2 fixes:** submission text safety regression fixed (CO-96 "bill the patient" removed from the Devpost draft and video script); Paid moved before Triage; verify lock is real; appeal prompt cannot invent clinical facts; eval hardened (first-run freeze, failures record 0/9 rows, runs persist). See `rounds/round-2.md`.
>
> **Round 3 fixes:** a `ReferenceError` in `renderDecision` (missing `const dl`) that threw on **every** successful triage was found by all five experts and fixed, with a DOM smoke test (`tests/smoke-dom.mjs`, 43 checks) so it cannot recur silently. The CARC table grew 14 → 34 entries (benefit-max, duplicate OA-18, COB, bundling, eligibility, underpayment, non-denials); RARC precedence now overrides the CARC (correctable N37/N39/N75/N81/MA130 → corrected claim; COB N4/N479 → COB path); a group-code/CARC mismatch refuses to decide; CO can never yield "bill the patient" in code; deadlines are per-vehicle clocks with no calendar date without the extracted anchor; the eval is now 12 fields with null-truth exclusion, RARC-set scoring, and a category/vehicle split — plus a 10-EOB held-out set with sealed truth. Demo B (eob-1, CO-96 + N37) is now correctly a **corrected claim, not a $1,280 write-off**. See `rounds/round-3.md`.
>
> **Round 4 fixes:** k=3 repeats, cloud baseline, no-crop ablation, appeal-letter 5-point rubric, SDK re-evaluation (pinned 12.5.0 — 13.x is a breaking major, deferred until a live run proves 12.5.0), keyboard-accessible crop, model-download progress, denominators fixed to /30 and /110, at-risk corrected to $1,280 (Demo B only), `conditional-appeal` disposition + per-entry `extraCheck` strings, ONLY_ON_DEVICE graded test runs, triage snapshots + control locks + 120s timeout + parse/all-null fail rows. See `rounds/round-4.md`.
>
> **Round 5 fixes:** the evals-harness freeze/pollution surface (case-chip selector recursion that crashed all five held-out automation paths, fail-row infra/model conflation, unscoped globals, forgeable frozen scores, spoiled held-out truth), the RCM decision model (RARC override allow-list — only data/processing CARCs — action replaced not concatenated, `new-claim` and `pending` dispositions, CO-45 allowed-$0 / billed-below-rate edge cases, short-end deadlines, consent only for PR-96/PR-119, notice-date requirement before appeal-eligible verification), the Firebase gaps (shared `initDeviceModel` for the ablation, experiment lock + Stop on repeats/baseline/ablation, per-run tables), the UX rebuild (verdict-first 4-line card that actually follows the user, `.danger` warnings, dead baseline section deleted, Demo A relabelled the authorization case), and the held-out seal (truth moved outside the served folder, SHA-256-verified picker, truth stripped from exports, spoilers redacted from the round reports). Table is now 36 entries. See `rounds/round-5.md`.
>
> **Completion pass (2026-11-19, local only — nothing published):** the five Round 5 deferred gaps are now closed in code and covered by tests — PR mixed-reason amount identity (patient_resp above denied on a PR line reconciles with an explicit biller override instead of false-blocking; below denied still fails), appeal-deadline expiry check (a closed filing/appeal window refuses verification and shows an "Already untimely" warning on the verdict), independent category assertion (the truth file's category label — not `decide(truth)` — is the authority in `scoreVsTruth`, with a consistency check over all 13 truth EOBs), appeal-draft timeout + AppCheck probe (120s cap, shared `probeAppCheckToken()` helper used by triage and the draft), and the test-panel plain-English rewrite (per-row Pass/Fail result column, GO criteria in plain English). Also closed: `runModelOnce` provenance (raw text kept on parse failure, all-null rejection, image hash on baseline/ablation runs), the demo-triage warning (seeded runs are labelled smoke tests; a failed ground-truth fetch is disclosed), the small-crop error reworded in plain English, and a visible `#appcheckStatus` line. Cloud model `gemini-4-hydrogen` re-verified in the public Firebase docs 2026-11-19 (Nov 12 release notes + supported-models page; Gemini Developer API). Tests are now **245 logic + 60 DOM smoke = 305 checks, 0 fail**. See `rounds/COMPLETION-REPORT.md`.

1. **Crop** — user adjusts the crop band (default 34–46% of image height) to
   the pink/red denial line. Nano transcribes only that cropped line.
2. **Nano transcribe** — `initializeDeviceModel()` on the Triage click (with a download-progress callback), then
   `generateContent()` with `mode: InferenceMode.PREFER_ON_DEVICE`, cloud config in `inCloudParams`, on-device schema in `onDeviceParams.promptOptions.responseConstraint`, structured JSON:
   payer, carc_code, group_code, rarc (as a list), cdt, tooth, billed, allowed,
   denied, date_of_service, units, patient_resp (12 scored fields; claim_no /
   notice_date / primary_payer are opportunistic only — they live in the EOB
   header, outside the cropped line, and are never scored).
   If Nano is unavailable, a **demo** triage falls back to the cloud model and shows an
   honest `IN_CLOUD` badge + cloud-fallback warning. It never pretends a cloud
   run was on-device. Graded test runs do NOT fall back — they stop, and the
   failure is logged as a 0/N infrastructure row.
3. **Deterministic decision (code)** — a 36-entry CARC+RARC table in `src/deterministic.js`
   decides category / action / evidence / disposition, including: CO-96
   non-covered, CO-197 authorization, CO-151 frequency, CO-16, CO-252, CO-50,
   CO-29, CO-119 (benefit-max, conditional), PR-119 (benefit-max, billable
   only with consent), CO-204, CO-97 (bundling), CO-234, CO-22/23, OA-23,
   OA-18 (duplicate — X12 says OA only), CO-26/27/31 (eligibility), CO-109,
   CO-254/290 (dental↔medical), CO-4, CO-11, CO-150, CO-272, CO-185,
   CO-39, CO-15, PR-1/2/3, CO-45 (contractual adjustment, not a denial),
   CO-24 (capitation), CO-18 (duplicate in workers'-comp states).
   **RARC precedence:** a correctable RARC (N37/N39/N75/N81/MA130) overrides
   the CARC **only for data/processing denials** (CO-16, CO-4, CO-11, CO-252,
   CO-31, CO-15, CO-96, CO-204) — CO-96 + N37 is a corrected claim, not a
   write-off; for substantive denials the RARC is a co-fix, not an override.
   A COB RARC (N4/N479) routes to the COB path; a documentation RARC
   (N40/N393) routes to the attachment path. Wrong-payer routing files a
   **new claim**; CO-290 is **pending**, not a write-off. A group-code/CARC
   mismatch (e.g. CO-96 with group PR) refuses to decide and goes to manual
   review. **CO can never yield "bill the patient" in code** — only PR can,
   and only after the consent checkbox in Step 5 (which is shown only for
   PR-96 / PR-119 — deductible, coinsurance and copay need no signed
   agreement). Tooth RARC is **N37, NOT N4** — N4 means "prior carrier EOB
   missing". CO-16 / CO-252 need a RARC to be actionable; without one the
   app says so.
4. **Amount check (code)** — the real EOB identity: billed = allowed + denied
   + contractual adjustment (adjustment ≥ 0), and paid ≤ allowed. (The old
   identity, billed − allowed − paid = denied, is wrong whenever paid > 0 —
   e.g. billed 370, allowed 185, paid 185, denied 185.) On a PR line,
   patient_resp must equal denied for a single-reason line; if patient_resp
   is *higher* (a second PR reason on the same line, e.g. copay on top of
   over-max), the amounts reconcile but verification needs an explicit
   biller confirmation in Step 4 — if it is *lower*, the check still fails.
   Any mismatch is flagged; Nano digits are never silently trusted.
5. **Human verification** — three checkboxes (amounts, codes, deadline) plus a
   consent checkbox (patient was informed / signed before treatment — shown
   only for PR-96 / PR-119) and an extra check when the decision needs one
   (e.g. retro-auth policy for CO-197), and a "Verify & lock" button. For
   appeal-eligible decisions with a known deadline window, verification also
   requires the EOB notice date (header, outside the crop) — without it the
   deadline checkbox is a click-through, not a control. If the filing /
   appeal window has already closed (notice date + window is in the past),
   verification is refused and the verdict says "Already untimely" — the app
   does not produce a verified appeal draft for an untimely appeal. Fields
   lock after verification. The appeal draft stays locked until then, and the
   verdict refuses to say "bill the patient" until consent is confirmed.
6. **Appeal draft (cloud Gemini only)** — `gemini-4-hydrogen` drafts a
   carrier-specific letter only after verification, and only when the
   deterministic decision says resubmittable / conditional AND the case needs an
   appeal (not a corrected claim). The draft call first probes AppCheck
   (a dead token fails fast instead of 403ing on the real call) and has a
   120s timeout, like triage. Cloud Gemini is a verifier/drafter, not the decider.

## Architecture

The app was a 1,932-line monolith (`app.js`); it is now clean ES modules under `src/`, loaded directly by `index.html` (`<script type="module" src="src/app.js">`). No behaviour was intentionally changed in the split — see the refactor notes below for the two places the split forced a fix.

**Vendored Firebase SDK — no CDN at runtime.** The Firebase JS SDK (12.5.0) is vendored locally under `src/vendor/` (real ESM builds from npm `firebase@12.5.0`, not the gstatic CDN) and resolved by an import map in `index.html`. See `src/vendor/README.md` for the package list and versions. Why: in headless Chrome on this VM the gstatic CDN imports failed with `net::ERR_TUNNEL_CONNECTION_FAILED`, so `src/app.js` never executed at all — the app sat on "Nano preflight: checking…" forever. Vendoring fixes that here and makes a clone test immune to CDN/network issues. The SDK still talks to Google's APIs at runtime (AppCheck, AI Logic) — only the module loading is local.

### Module map

| File | Responsibility | Imports from |
|---|---|---|
| `src/config.js` | Firebase web config, cloud model name | — |
| `src/deterministic.js` | CARC table, RARC precedence, deadlines, amount identity, consent | — (pure) |
| `src/scoring.js` | Normalisation, silent-wrong, scoring, verdicts | `deterministic.js`, `state.js` |
| `src/state.js` | Single shared `state` object + persist/load | — |
| `src/firebase.js` | SDK setup, model construction, AppCheck probe, prompt/schema | `config.js`, `state.js`, `ui.js` (`$` only, for `#appcheckStatus`); Firebase SDK via bare specifiers (`@firebase/app`, `@firebase/app-check`, `@firebase/ai`) resolved by the import map to `src/vendor/` |
| `src/vendor/` | Vendored Firebase JS SDK 12.5.0 (local ESM builds, no CDN) — `@firebase/app` 0.14.5, `@firebase/app-check` 0.11.0, `@firebase/ai` 2.5.0, `@firebase/component` 0.7.0, `@firebase/logger` 0.5.0, `@firebase/util` 1.13.0, `idb` 7.1.1; versions + provenance in `src/vendor/README.md` | — |
| `src/nano.js` | Per-run `generateContent` calls + reply handling | `firebase.js`, `scoring.js` |
| `src/ui.js` | All DOM rendering + verify gating + test logs | `state.js`, `config.js`, `deterministic.js`, `scoring.js` |
| `src/appeal.js` | Appeal draft + appeal-eval save | `firebase.js`, `deterministic.js`, `state.js`, `ui.js` |
| `src/app.js` | Entry: all event wiring + orchestration (triage, run-all, held-out, repeats, baseline, ablation) | all of the above |

Rules the split enforces: `deterministic.js` and `scoring.js` are pure — no DOM, no Firebase imports (asserted by tests). Every module reads/writes shared mutable state only through the one `state` object in `state.js`, never through bare globals. `firebase.js` builds models; `nano.js` calls them. `ui.js` has no top-level DOM side effects, so it imports cleanly in Node tests against a document stub.

### Data flow

EOB image → crop band (`src/ui.js`: `cropImage`) → Nano/cloud `generateContent` (`src/nano.js`: `runTriageCall`, PREFER_ON_DEVICE with cloud fallback, 120s timeout) → normalised transcription → **deterministic `decide()`** (`src/deterministic.js`: 36-entry CARC+RARC table + RARC precedence + group-code/CARC conflict refusal) → amount check in code (`amountCheckPure`: billed = allowed + denied + adjustment, paid ≤ allowed) → human verification with gates (amounts / codes / deadline / consent / notice-date / expiry) → appeal draft, cloud Gemini only, after verification.

### Where decisions are made

In code, not in the LLM. The model only transcribes the 12 fields; `decide()` picks category / action / evidence / disposition, `deadlineFor()` picks the filing window from the hand-built payer table, and `amountCheckPure()` checks the arithmetic. The appeal draft never decides anything — it only words a decision code already made.

### Refactor notes (what changed vs the monolith)

- **Fixed: `initDeviceModel` could never run.** It called a bare `showProgress`, but `showProgress` was only a local `const` inside the triage click handler, so every call threw `ReferenceError: showProgress is not defined` before the `try` — triage and the no-crop ablation could never reach the model. It now takes an explicit `onProgress` callback (`ui.showProgress`, passed by the caller).
- **Fixed: `consentOkFor` read the DOM.** It is now pure — `consentOkFor(decision, consentChecked)` — with the caller (`ui.js`) passing `$("consentCheck").checked`, so `deterministic.js` stays DOM-free and testable in Node.
- **Dropped a dead write:** on a JSON parse failure the monolith wrote the raw text to `#rawOut` and then threw — but the handler's `catch` immediately called `clearVerdict()`, which reset `#rawOut` to `—`, so the raw text was never visible. `runTriageCall` throws the same message without the dead write.
- **Fixed: `initializeAppCheck` was called without a provider (found by the first real-browser E2E, 2026-11-22).** The SDK's `_activate()` ends with `state.provider.initialize(app)`, and the old call passed only `{ isTokenAutoRefreshEnabled: true }`, so every call threw `Cannot read properties of undefined (reading 'initialize')`, `state.appCheckRef` stayed null, and the AppCheck probe failed with "AppCheck is not initialised" — **no AI call could ever reach a model, in any browser**. It now passes a `CustomProvider` (verified in the vendored SDK: in debug mode the token fetch uses the debug-token exchange and never calls `provider.getToken()`, so its throwing `getToken` is safe for localhost debug runs). **Hosted use must replace this with a real provider (ReCaptchaV3Provider + site key)** — one of the four publishing steps in `submission/PRE-SUBMIT-CHECKLIST.md`; do not ship `CustomProvider` to a hosted demo.
- **Tests no longer extract code verbatim from a monolith.** `tests/run-logic-tests.mjs` (251 checks) and `tests/smoke-dom.mjs` (63 checks) import from `src/` directly; the smoke test loads `src/ui.js` against a DOM stub. In a clean clone the logic suite is **240 checks, 0 fail**: the 11 held-out consistency checks are skipped with a visible `SKIP` warning because the sealed held-out truth deliberately lives outside the repo (`../../denialdesk-test/heldout/ground-truth-heldout.json`) — before this fix the suite crashed with `ENOENT` at check 144 and the remaining ~107 checks never ran (found by the clone test, 2026-11-22).

## Run it

```bash
cd denialdesk-app
python3 -m http.server 8001 --bind 127.0.0.1
# open http://localhost:8001/ in Chrome Desktop 139+
```

Chrome: enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`,
relaunch. Nano needs >4 GB VRAM or ≥16 GB RAM + 4 cores, and ≥22 GB free disk.
First run downloads the Nano model after your click — that time is not
grading latency. Serve over HTTP, not `file://` (fetch of `ground-truth.json`
needs HTTP; the app falls back to embedded ground truth if fetch fails).

## Firebase setup (already done for the test project)

- Project: `denialdesk-test` (Spark, no billing), web app `denialdesk-test`
- AI Logic enabled with the Gemini Developer API; cloud model
  `gemini-4-hydrogen` (verified in the Firebase console/docs 2026-11-18;
  do NOT use gemini-2.5 — deprecated/shut down per Firebase docs)
- AppCheck enforced; for local testing the debug provider is enabled in `index.html` (classic script, localhost only, `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true`) — never on a hosted demo in app.js and safelist the token printed in the browser console (Firebase console > App Check > Manage debug tokens). No token value ships in the code.

The Firebase web config is in `src/config.js`, reused from
`~/workspace/denialdesk-test/test-harness.html`.

> **Before publishing a public repo — FOUR manual steps, not one:**
> (1) delete the debug block from `index.html` (the classic script setting
> `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` on localhost); (2) revoke the
> old debug token in the Firebase console (App Check > Manage debug tokens);
> (3) configure a real attestation provider (reCAPTCHA / Fraud Defense);
> (4) deploy and verify a triage from a clean Chrome profile with no
> safelisted token. No debug-token value is in the code anymore (Round 1
> fix). The Firebase web `apiKey` in the config is a public web key, not a
> service-account key.

## Demo data

- `eobs/eob-1-delta-dental.png` — Delta Dental, CO-96, D2740, tooth 14, $1,280
- `eobs/eob-2-metlife.png` — MetLife, CO-197, D4341, tooth 19, $342
- `eobs/eob-3-cigna.png` — Cigna, CO-151, D1110, no tooth, $185
- `ground-truth.json` — exact expected values for the 3 seeded EOBs
- `eobs-heldout/*.png` — 10 held-out synthetic EOBs (different template with a
  Units column; benefit-max, bundling, COB, duplicate, underpayment, multi-RARC)
- `~/workspace/denialdesk-test/heldout/ground-truth-heldout.json` — sealed held-out
  truth, OUTSIDE the served folder since Round 5. The app **never fetches
  it**; load it in-app via the file picker (SHA-256-verified) to score
  held-out runs. It is never persisted, never exported, and never served.

All synthetic, invented data. **No real PHI anywhere.**

## Nano test (in-app)

Two panels. The **seeded panel** scores Nano against ground truth for the 3
seeded EOBs — a smoke test only, because the crop defaults, prompt and GO bar
were tuned against those same 3 images.

**Seeded GO:** ≥90% of scored fields (12 per EOB: payer, CARC, group, RARC
set, CDT, tooth, billed, allowed, denied, date of service, units, Patient
Resp. — null-truth fields are excluded from the denominator, never scored as
free points), zero silent wrong on Tier A (money / CDT / tooth / CARC /
group), ≥2/3 runs ON_DEVICE, ≥83% per EOB, decision vehicle correct on all
3. Seeded denominator is /30 (11 + 10 + 9 scored — units is null on all 3
seeded EOBs, RARC null on 2, tooth null on 1). Only the first run per EOB
counts; ON_DEVICE and IN_CLOUD scores are kept separate.

The **held-out panel** is the product GO: 10 unseen EOBs (different template
with a Units column; benefit-max, bundling, COB, duplicate, underpayment,
multi-RARC, units > 1, partial payment), with the truth sealed outside the
served folder — the app never fetches it; load it via the in-app file picker
(SHA-256-verified, memory only, never persisted or exported).

**Held-out GO:** ≥90% of scored fields (/110: 120 minus 10 null-truth fields),
**100% ON_DEVICE**, ≥83% per EOB, decision vehicle correct on all 10, zero
silent Tier A, ≤1 money field wrong, on-device latency < 60s.

**NO-GO (either panel):** any silent wrong on Tier A; total below the bar;
decision vehicle wrong; all runs IN_CLOUD (held-out requires 100%
ON_DEVICE) or `initializeDeviceModel()` fails; Nano invents a RARC,
deadline or category.

If NO-GO, the proposed fallback (unbuilt, unvalidated) is the pre-submission claim scrubber
(structured claim data, deterministic rules, no dense OCR trust problem).

## Hackathon submission checklist

- [ ] Public repo (GitHub) with this folder, MIT `LICENSE`, and the debug token
      removed / rotated — see note above
- [ ] Hosted demo (Firebase Hosting for project `denialdesk-test`, or equivalent)
- [ ] Demo video ≤3 min on YouTube — show: seeded EOB → crop → ON_DEVICE
      badge → deterministic decision → amount check → verification → appeal draft,
      plus one Nano misread caught by the amount check / verification if you have one
- [ ] Devpost submission at https://firebasehybridaihackathon.devpost.com/
      before **Mon Nov 30, 2026, 5:00pm ET**
- [ ] Submission text: state plainly that Nano EOB accuracy was tested in-app
      (include the seeded /30 smoke score AND the held-out /110 score — do not
      submit with a blank or invented score), that the cloud fallback +
      deterministic checks are the safety net, and that no HIPAA compliance is claimed
- [ ] Judging Dec 10–16, 2026 (rules) — winners ~Dec 21, 2026

## Files

| File | What it is |
|---|---|
| `index.html` | App UI — steps 1–6 + Nano test panel |
| `src/app.js` | Entry / orchestration — wires all event listeners, triage handler, run-all / run-heldout / repeats / baseline / ablation, held-out truth loading |
| `src/config.js` | Firebase web config + cloud model name (`gemini-4-hydrogen`) — values verbatim, no AppCheck debug-token value |
| `src/deterministic.js` | Pure decision layer — 36-entry CARC+RARC table, RARC precedence, payer deadline table, amount identity, consent scope |
| `src/scoring.js` | Pure scoring — field normalisation, silent-wrong detection, `scoreVsTruth`, GO/NO-GO `computeVerdict`, `rowVerdict` |
| `src/state.js` | The single shared `state` object (all mutable UI/model state) + localStorage persist/load helpers |
| `src/firebase.js` | Firebase AI Logic — SDK 12.5.0 setup, model construction, AppCheck probe, triage prompt + JSON schema — imports the SDK via bare specifiers resolved by the import map to the vendored copy in `src/vendor/` (no CDN at runtime) |
| `src/vendor/` | Vendored Firebase JS SDK 12.5.0 — `@firebase/app`, `@firebase/app-check`, `@firebase/ai`, `@firebase/component`, `@firebase/logger`, `@firebase/util`, `idb` (real ESM builds from npm `firebase@12.5.0`; versions + why in `src/vendor/README.md`) |
| `src/nano.js` | Model-call layer — `runTriageCall` (PREFER_ON_DEVICE + cloud fallback, 120s timeout) and `runModelOnce` (baseline/ablation) |
| `src/ui.js` | DOM layer — helpers, crop, field table, verdict card, amount-check rendering, verify gating, test/baseline/ablation logs |
| `src/appeal.js` | Appeal draft (cloud Gemini, AppCheck probe, 120s timeout, invented-facts guard) + appeal-letter eval save |
| `styles.css` | Styling |
| `eobs/*.png` | 3 seeded synthetic EOBs |
| `eobs-heldout/*.png` | 10 held-out synthetic EOBs |
| `~/workspace/denialdesk-test/heldout/` | Held-out generator + sealed truth (outside the served folder, never served) |
| `ground-truth.json` | Ground truth for the seeded EOBs |
| `tests/` | Deterministic logic tests (251 checks) + DOM smoke tests (63 checks) — both import from `src/` directly, no verbatim extraction from a monolith |
| `LICENSE` | MIT |
| `.gitignore` | Ignores local notes / OS files |
