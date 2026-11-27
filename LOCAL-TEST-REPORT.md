# DenialDesk — Local Test Report

Date: 2026-11-19 (local verification pass, after Round 5 of the 5-round expert review; **completion pass same day** — the five Round 5 deferred gaps closed in code, see §1f and `rounds/COMPLETION-REPORT.md`)
App: `~/workspace/denialdesk-app/` — index.html, app.js, styles.css,
README.md, LICENSE (MIT), ground-truth.json, eobs/ (3 seeded PNGs),
eobs-heldout/ (10 held-out PNGs), tests/ (run-logic-tests.mjs,
smoke-dom.mjs). Sealed held-out truth + generator live OUTSIDE the served
folder at `~/workspace/denialdesk-test/heldout/` since Round 5.
Hackathon: #BuildHybridAI 2026, deadline Mon Nov 30, 2026, 5:00pm ET
Firebase project: `denialdesk-test` (Spark, no billing), AI Logic
enabled, cloud model `gemini-4-hydrogen` (per Firebase console/docs
check 2026-11-18, re-verified against the Firebase supported-models page
2026-11-19, and **re-verified again in the public Firebase docs on
2026-11-19 in this completion pass** — Nov 12, 2026 release notes:
"Firebase AI Logic supports the latest Gemini stable model
`gemini-4-hydrogen`" via the Gemini Developer API; the supported-models
page lists it as a general-use model. gemini-2.5 not used).

This report covers only what was verified locally. It does NOT invent
a Nano score — no /30 seeded score and no /110 held-out score exists yet.

## 1. What was verified locally — exact results

### 1a. App serves (port 8001)
Server started in the app folder: `python3 -m http.server 8001 --bind 127.0.0.1`.

| Route | HTTP | Size (bytes) |
|---|---|---|
| `/` | 200 | 23,119 |
| `/index.html` | 200 | 23,119 |
| `/app.js` | 200 | 175,650 |
| `/styles.css` | 200 | 4,672 |
| `/firebase.json` | 200 | 310 |
| `/ground-truth.json` | 200 | 3,665 |
| `/eobs/eob-1-delta-dental.png` | 200 | 143,505 |
| `/eobs/eob-2-metlife.png` | 200 | 142,427 |
| `/eobs/eob-3-cigna.png` | 200 | 144,309 |
| `/eobs-heldout/h-1-aetna.png` | 200 | 131,049 |
| `/eobs-heldout/h-2-unitedhealthcare.png` | 200 | 133,221 |
| `/eobs-heldout/h-3-guardian.png` | 200 | 133,894 |
| `/eobs-heldout/h-4-humana.png` | 200 | 132,565 |
| `/eobs-heldout/h-5-anthem.png` | 200 | 131,882 |
| `/eobs-heldout/h-6-delta-dental.png` | 200 | 130,754 |
| `/eobs-heldout/h-7-metlife.png` | 200 | 129,450 |
| `/eobs-heldout/h-8-cigna.png` | 200 | 130,294 |
| `/eobs-heldout/h-9-aetna.png` | 200 | 132,382 |
| `/eobs-heldout/h-10-unitedhealthcare.png` | 200 | 133,962 |
| `/tests/run-logic-tests.mjs` | 200 | 42,766 |
| `/tests/smoke-dom.mjs` | 200 | 19,624 |
| `/heldout/ground-truth-heldout.json` | **404 (expected)** | — |

**21/21 live routes return 200.** (The held-out PNGs are served — they are
needed for triage. The sealed held-out truth is NOT served — it lives
outside the served folder since Round 5, so `/heldout/ground-truth-heldout.json`
now returns 404 by design. The route table above lists the 21 live routes
plus the truth route as a 22nd row, expected to 404.)

### 1b. JavaScript syntax
`node --check app.js` — PASS (Node v24.22.1).
Note: `node --check` is syntax-only. It passed in Round 3 while
`renderDecision` still threw `ReferenceError` on every successful
triage (missing `const dl`) — that bug was caught by the DOM smoke
test in §1d, not by the syntax check. Syntax passing proves nothing
about runtime behaviour.

### 1c. Deterministic CARC+RARC logic — 245 checks, 245 PASS (completion pass, was 212 in Round 5)
Test file: `tests/run-logic-tests.mjs` — extracts CARC_TABLE, `decide()`,
`deadlineFor()`, `isSilentWrong()`, `norm()`, `computeVerdict()`,
`amountCheckPure()`, `rarcListOf()`, `dispositionFor()` **verbatim**
from `app.js` (brace-matched extraction) and runs them in Node — no DOM,
no Firebase. If `app.js` changes, the test reads the new code.

Coverage: 36-entry table (every new entry spot-checked); RARC
override allow-list (CO-96 + N37 → corrected claim; CO-96 + N4 → COB
path; CO-50 + N37 and CO-197 + M62 stay on the base decision — the RARC
is a co-fix, not an override; one submission carries both fixes when
correctable + COB); new-claim disposition (CO-109/CO-254/CO-22) and
pending (CO-290); CO-26/CO-27 conditional; CO-45 edge cases (allowed $0
→ manual-review, billed below the contracted rate → pricing-error flag);
group-code/CARC mismatch refuses to decide; CO guard (no CO-group entry
can yield bill-patient); tooth 0/30 invalid, CDT D0000 invalid; CO-119
and CO-197 conditional; CO-45 category contractual-adjustment; amount
identity v2 (billed = allowed + denied + adjustment, paid ≤ allowed —
including the 370/185/185/185 case the old identity failed, the
1280/420/860/420 PR-119 case, and the 184/92/0/92 CO-45 underpayment
case); deadlines as per-vehicle clocks (Delta appeal1 180 / timely
filing 180 / corrected claim 90 / retro-auth null; MetLife and unknown
payers null);
`norm()` v3 (dates, payer case, RARC sets, claim_no, trailing
punctuation); `isSilentWrong()` v3 (payer, CDT, tooth, money
1280→99/2000 silent, 1280→20000/0 not silent, 0→500 silent, 0→2000
not silent, RARC sets, units, dates); `computeVerdict()` generalised
(seeded GO/NO-GO/INCOMPLETE/INVALID, first-run-wins dedupe, all-reasons
reporting, held-out 100%-ON_DEVICE requirement, UNKNOWN-as-failure).

**Round 4 additions (36 new checks):** denominators computed from the truth
files, not prose (seeded /30, held-out /110, GO bars ≥27/30 and ≥99/110);
conditional-appeal disposition + per-entry `extraCheck` strings (CO-119
ledger, CO-151 frequency table, CO-45 fee schedule, CO-29 EDI
acknowledgement); CO-45 contracted-rate decision (no rate → manual-review,
allowed 92 vs rate 110 → appeal the $18 shortfall, allowed == rate →
write-off); RARC precedence carve-outs (OA-18 duplicate + N37, CO-26
eligibility + N37, CO-29 timely-filing + N37, PR-96 non-covered + N37 all
stay on the base decision; M62 is now correctable); amount-check hardening
(null money fails, PR patient_resp mismatch fails); $0-where-truth-is-non-zero
is now silent; tooth stays a string (`norm(14, "tooth") === "14"`);
payer normalisation (`"Delta Dental PPO"` → 180 days, `"DELTA DENTAL"` → 180
days, PR-1 → no deadline); `_normDate` validation (DD/MM returned as-is,
10/14/99 → 1999-10-14); `computeVerdict` allowlist (row for an EOB not in
the set → INVALID) and silent-subset validation (silent entry for a field
not in `wrong[]` → INVALID); harness/app agreement check that
`RARC_CORRECTABLE` includes M62 in both places.

**Round 5 additions (41 new checks, 171 → 212):** 36-entry table; CO-26/CO-27
conditional; new-claim (CO-109/CO-254/CO-22) and pending (CO-290)
dispositions; CO-45 allowed-$0 and billed-below-rate edge cases; RARC
override allow-list (CO-50/CO-151/CO-119 + N37 and CO-197 + M62 stay on
the base decision; CO-16 + N37 overrides; override REPLACES the action,
never concatenates; per-RARC fix text for M62/MA130; correctable + COB
in one submission); CO-24 capitation and CO-18 duplicate; CO-150
level-of-service and CO-97 bundling categories; CO-29 deadline is the
appeal window (180 days, notice-date anchor); Delta corrected claim 90
(short end); `appeal2` deleted from every payer entry; consent needed
only for PR-96/PR-119; `recoverableAmount` (CO-45 = rate − allowed);
CO→PR reprocessing caveat; `patient_resp` counts as a money field in
`computeVerdict`; INVALID consistency checks (wrong[] length, tier
sums, crop-off runs, mixed prompt versions); deferred vehicles do not
fail GO; chip-selector static guard; `waitFor` returns a boolean
(true on completion, false on timeout).

**Completion-pass additions (33 new checks, 212 → 245):** PR mixed-reason
identity (patient_resp above denied on a PR line reconciles with
`prMixed: true` and the excess in dollars; equal reconciles with no flag;
below denied still fails); appeal-deadline expiry (Delta corrected claim
notice 2026-06-01 + 90 days is expired by 2026-11-19 with deadline
2026-08-30, notice 2026-11-01 is not; the deadline day itself is timely,
the day after is not; Delta appeal notice 2026-05-01 + 180 days expired
2026-10-28; unknown window and missing anchor are not expired; the
timely-filing vehicle anchors to the date of service); truth-category
consistency for all 13 truth EOBs (the table's category matches the truth
file's label on every seeded and held-out EOB — the precondition for the
independent category assertion); static guards that the appeal draft has
its 120s timeout and AppCheck probe, the probe is a shared helper,
`runModelOnce` keeps raw text on parse failure, rejects all-null replies
and returns an image hash, the PR override checkbox is wired, and the
small-crop error is plain English with no "suspiciously small" left.

**Bug found by these tests in the completion pass:** the smoke test caught
`deadlineExpired is not defined` on the first `renderDecision` call —
`renderDecision` called the new function before the test bundle extracted
it. Fixed by extracting it in both test files (the same class of bug the
smoke test was written to catch in Round 3).

**Bug found by these tests in Round 3:** `norm()` recursed infinitely
on RARC strings (single tokens re-entered the rarc branch) — a
`RangeError: Maximum call stack size exceeded` on any RARC input.
Fixed with a `_normRarcToken()` helper that canonicalises one token
without re-entering the branch. The rewritten tests now cover it
(string and array RARC inputs both pass).

### 1d. DOM smoke tests — 60 checks, 60 PASS (completion pass, was 45 in Round 5)
Test file: `tests/smoke-dom.mjs` — runs `renderDecision()`,
`clearVerdict()` and `scoreVsTruth()` against a stub document.

- `renderDecision` for all 3 seeded EOBs, unknown CARC, and PR-119:
  no throw; verdict leads with the disposition verb (Demo B / eob-1 is
  now "File a corrected claim $1,280.00", not a write-off); PR-119
  refuses plain "Bill the patient" until consent is confirmed (verb is
  "Bill the patient — consent unconfirmed, do not bill yet") and shows
  the consent-unconfirmed warning; deadline box shows "180 days,
  no calendar date" for eob-1 (no notice date extracted) and "unknown"
  for eob-2/eob-3.
- CO-45 vehicle deferral (invented case, not the sealed values): without
  a contracted rate the vehicle is DEFERRED (`vehicleOk: null`), not
  failed; with the rate entered it is judged normally.
- `clearVerdict` resets the verdict card and clears the deadline box.
- **Completion-pass additions (15 new checks, 45 → 60):** expiry rendering
  (a Delta corrected claim with notice date 2026-06-01 shows "Already
  untimely" with the closed deadline date and the 90-day corrected-claim
  window; notice date 2026-11-01 shows no warning and renders a calendar
  date; `clearVerdict` with the `setPrMixed` wiring does not throw);
  independent category assertion (a stale truth label — CO-150 labelled
  "documentation" while the table says "level-of-service" — fails
  `categoryOk` even on a perfect transcription; a truth entry without a
  category falls back to the table label); per-row `rowVerdict` badges
  (perfect → Pass, below 83% → Fail, silent Tier A → Fail, wrong vehicle
  → Fail, infra failure says it can retry, model failure does not, no
  score → dash).
- `scoreVsTruth`: eob-1 perfect 11/11 (nulls 1/1), eob-2 perfect 10/10
  (nulls 2/2), eob-3 perfect 9/9 (nulls 3/3); RARC missed → 10/11,
  vehicleOk false, categoryOk true, NOT silent; hallucinated RARC →
  wrong + silent; DOS format and payer-case variants score correct;
  money 1280→1820 and tooth 14→15 are silent Tier A; the CO-26→CO-31
  trap (both "eligibility") passes categoryOk but fails vehicleOk —
  the split works; held-out multi-RARC is order-insensitive (12/12)
  and a partial set reports "1/2 RARCs" + silent; held-out scoring
  without loaded truth returns null.

**Bug found by the panel in Round 3 (before these tests existed in
this form):** `renderDecision` referenced `dl` without defining it —
`ReferenceError` on EVERY successful triage, with the catch logging a
0/9 UNKNOWN row and the first-run freeze then freezing that 0/9 row.
Root cause was a Round 2 patch that consumed the `const dl` line.
Fixed by restoring the line; the smoke test was written to prove the
fix (it fails with `threw: dl is not defined` on a copy with the line
removed) and now covers the whole render + scoring path, so this class
of bug cannot ship silently again.

### 1e. Claims audit — no invented claims found
Searched index.html, app.js, README.md, submission/, ground-truth.json
for: HIPAA, 65%, $4,000 / $8,000, recovery-rate claims, invented
deadlines, silent trust of Nano digits, "/30" or "/10" scores, "Flash"
labels, AppCheck debug-token values.

- **HIPAA:** only appears as "does not claim HIPAA compliance" /
  "not HIPAA-compliant by claim". No compliance claim. OK.
- **65% / $4,000–$8,000:** only in disclaimers saying those figures
  are medical, not verified for dental, and are NOT used. No recovery
  rate is claimed anywhere. OK.
- **Deadlines:** only from the hand-built per-vehicle table (Delta
  appeal 180 / timely filing 180 / corrected claim 90 / retro-auth null;
  all other payers null), always labelled "verify in the payer portal;
  varies by plan/state"; a calendar date renders only when the correct
  anchor (notice date / DOS) was actually extracted. No deadline is
  derived from a CARC alone. OK.
- **Nano digits:** amount check + editable per-field table + human
  verification gate + consent gate are in the code; the app states it
  "never silently trusts Nano digits". OK.
- **Scores:** no /30 or /10 anywhere outside the held-out panel's
  legitimate "over N/10 runs" text; no /27 in current text (only the
  Round 1 historical note in the README). No /30 or /110 score is
  claimed anywhere — none exists yet. OK.
- **"Flash":** one comment only, stating `gemini-4-hydrogen` is NOT a
  Flash model and must not be called one. OK.
- **AppCheck debug token:** no token VALUE in any file. `index.html`
  is the localhost-gated docs form
  `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;` (verified
  programmatically — RHS is exactly `true`). OK for localhost; must
  still be removed / revoked / replaced before any public repo — four
  steps, see §4.
**Round 5 additions to the audit:**
- **ID audit:** all `$("…")` ids in app.js exist in index.html
  (including the new held-out, consent, repeats, baseline and ablation
  ids). The 13 `data-eob` buttons all carry `class="eob-btn"` (required
  — the D1a selectors match `button.eob-btn`). OK.
- **Completion-pass ID audit (re-run 2026-11-19):** 87 ids referenced in
  app.js, **none missing** from index.html — including the new
  `prMixedWrap` / `prMixedOverride` / `prMixedText` (Step 4 override
  checkbox) and `appcheckStatus` (visible probe result line in Step 3).
  The 13 `data-eob` buttons still all carry `class="eob-btn"`. OK.
- **Claims audit (re-run 2026-11-19):** HIPAA appears twice, both as
  "does not claim HIPAA compliance"; 65% / $4,000 appear once, in the
  disclaimer saying they are NOT used; "Flash" appears twice, both in
  the comment / text saying `gemini-4-hydrogen` is NOT a Flash model.
  "suspiciously small" appears nowhere (reworded). No /30 or /110 score
  is claimed anywhere — none exists yet. OK.
- **Held-out seal:** `/heldout/ground-truth-heldout.json` returns 404
  (verified in §1a — the truth file lives outside the served folder).
  The file picker verifies the canonical file's SHA-256 before
  accepting it, and held-out exports strip `expected` from silent
  entries. OK.
- **Spoiler audit:** the sealed-truth numbers were redacted from
  `rounds/round-4.md` and the null-field pattern from
  `rounds/round-3.md`. OK.
- **Verified numbers used:** dental denials 8–12% (Zentist), top
  denials non-covered 35.24% / benefit-max 16.82% — as in the fresh
  validation. OK.

## 2. What is still unproven

- **Nano on-device accuracy on dense EOBs — UNPROVEN.** No Nano score
  exists: no /30 seeded score, no /110 held-out score. The Day 0 test
  was not run live before building, and this local pass did not run it
  either: there is no Chrome on this VM that can run Nano
  (`which google-chrome / chromium` → none; VM memory ~7.7 GB total,
  ~0.5 GB available at check time — below the ≥16 GB RAM / >4 GB VRAM
  Nano requirement), and the cloud browser cannot reach the test
  harness (localhost is on this VM, not the browser's machine; it
  rejects localhost navigation, and the public file link is blocked by
  Chrome policy in that browser). The held-out panel exists precisely
  so the first real measurement is on unseen EOBs, not the 3 the app
  was tuned against.
- **Cloud model string `gemini-4-hydrogen`** — taken from the Firebase
  console/docs check on 2026-11-18 and re-verified against the
  Firebase supported-models page on 2026-11-19, and **re-verified again
  in the public Firebase docs in this completion pass (2026-11-19)**:
  the Nov 12, 2026 release notes say Firebase AI Logic supports
  `gemini-4-hydrogen` as the latest stable Gemini model via the Gemini
  Developer API (free tier), and the supported-models page lists it as
  a general-use model. Note from those docs: on the Agent Platform
  Gemini API it is a short-term-availability model, and it does not
  support MINIMAL thinking level or `thinkingBudget` (default thinking
  is HIGH) — the app sets neither, so there is no 400 risk from that.
  A direct call to the Gemini API with the Firebase web apiKey returned
  403 PERMISSION_DENIED on `generativelanguage.googleapis.com` (that key
  is a Firebase web key, not a Gemini API key). Verify the model
  string in the Firebase console again at submission time; do not
  hard-code it blindly.
- **AppCheck debug provider** is enabled in `index.html` (classic
  script, localhost only, `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true`
  — no token value in any file). It must be rotated / removed before
  any public repo — see §4.
- **No live end-to-end run** of Triage → decision → verification →
  appeal draft has been done anywhere in this pass. The in-app Nano
  test panels (seeded + held-out) are the route to do it, in a real
  Chrome Desktop.

## 3. Go / no-go — based only on local evidence

**Status after Round 5: CONDITIONAL GO for local work; NO-GO for submitting yet.**

- The app itself is locally sound: it serves (21/21 live routes — the
  sealed-truth route 404s by design), its JS parses, and its deterministic
  decision + amount-check + scoring logic passes all 305 isolated checks
  (245 logic + 60 DOM smoke, up from 257 in Round 5). The safety nets (crop-to-one-line,
  deterministic 36-entry table with RARC allow-list and CO guard,
  arithmetic identity v2, human verification + consent gate, honest
  ON_DEVICE / IN_CLOUD badge, sealed held-out set outside the served
  folder with SHA-256 verification) are in the code as designed.
- That does **not** prove DenialDesk works as a product, because the
  one thing it depends on — Nano reading a dense EOB without a silent
  wrong digit — has no measured score. No /30 or /110 score is claimed
  here, and none should be submitted.
- **GO to submit only after:** the Nano test is run in a real Chrome
  Desktop (flag enabled, app on http://localhost:8001/) — click
  "Run all 3 demos" for the seeded panel, then load the sealed
  held-out truth file and click "Run all 10 held-out" — and the
  results meet the stated criteria. Seeded GO: ≥90% of /30 scored,
  zero silent Tier A, ≥2/3 runs ON_DEVICE, ≥83% per EOB, vehicle
  correct on all 3, on-device latency <60s. **Held-out GO (the product
  GO): ≥90% of /110 scored, 100% ON_DEVICE, ≥83% per EOB, vehicle
  correct on all 10, zero silent Tier A, ≤1 money field wrong,
  on-device latency <60s.** If it does not meet them, the result is
  NO-GO for trusting Nano on full EOBs — use the cropped line +
  human verification / cloud verifier, or pivot to the pre-submission
  claim scrubber fallback named in the README.

## 4. Four manual steps left before publishing

**AppCheck debug token — four steps, not one:** (1) delete the debug
block from `index.html` (the classic script setting
`self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` on localhost); (2) revoke
the old token in the Firebase console (App Check → denialdesk-test →
Manage debug tokens); (3) configure a real attestation provider
(reCAPTCHA / Fraud Defense) in the console; (4) deploy and verify a
triage from a CLEAN Chrome profile with no safelisted token — a fresh
judge's localhost run 403s too, because the debug token is a
per-browser UUID that must be safelisted per browser. These were
deliberately NOT done in this local pass. A debug token must not ship in
a public repo. All other submission work is prepared locally in
`submission/` and is not submitted, published, pushed, or shared
anywhere. **Ready-to-run version with exact steps:** see
`submission/PRE-SUBMIT-CHECKLIST.md` § "Ready-to-run: the four
publishing steps" — same four steps, with the exact file lines,
console clicks, and verification commands.

## 5. Run the Nano test yourself in under 5 minutes (live test — only you can do this)

No Nano score exists yet — this is the one step that cannot be done on
the build machine (no Chrome that can run Nano, and the cloud browser
cannot reach localhost). Do it in your own Chrome Desktop:

**Before you start (one time, ~2 min):**
1. Use Chrome Desktop 139+ on a machine with >4 GB VRAM or ≥16 GB RAM +
   4 cores, and ≥22 GB free disk.
2. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`,
   set it to **Enabled**, and relaunch Chrome.
3. Serve the app folder from this machine (the app must come from the
   same machine as the browser — `localhost` on the build VM will not
   work):
   `cd ~/workspace/denialdesk-app && python3 -m http.server 8001 --bind 127.0.0.1`
   then open `http://localhost:8001/`

**The test itself (~3 min of clicking, plus model download on first run):**
4. On the page, check the "Nano preflight" line says the on-device model
   is available/downloadable, and the "AppCheck token OK" line appears
   after your first triage. If AppCheck fails, the test stops before any
   model call — check the Firebase console (App Check → debug token).
5. Click **"Run all 3 demos"** (Demo A, B, C in order, crop on). Wait for
   the score table in the Nano test panel to fill in. First run per EOB
   counts — re-running cannot erase a bad first score.
6. Read the verdict under the table: seeded GO needs ≥27/30 scored,
   zero silent Tier A wrongs, ≥2/3 runs ON_DEVICE, ≥83% per EOB, and the
   decision right on all 3. **Write the /30 score down** — it goes in the
   Devpost draft and the video script.
7. Load the sealed held-out truth file: in the held-out panel, click the
   file picker and choose
   `~/workspace/denialdesk-test/heldout/ground-truth-heldout.json`
   (the app verifies its SHA-256; the file stays in your browser's memory
   only). Then click **"Run all 10 held-out"** (up to ~30 min if Nano is
   slow — the 5-minute version is the seeded panel; start the held-out run
   and let it finish in the background).
8. Read the held-out verdict: product GO needs ≥99/110 scored, **100%
   ON_DEVICE**, ≥83% per EOB, the decision right on all 10, zero silent
   Tier A, ≤1 money field wrong, on-device latency <60s. **Write the
   /110 score down** — it is the product GO.
9. Export both panels (the Export buttons) and save the JSON files with
   the scores — they are the evidence for the Devpost submission.

**If the result is NO-GO:** do not re-run to hide it. The NO-GO branch
is in the video script and the Devpost draft — submit with the
deterministic-table + verification framing, or pivot to the
pre-submission claim scrubber fallback named in the README. Do not submit
with a blank or invented score.
