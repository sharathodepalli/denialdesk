# DenialDesk — pre-submit checklist (LOCAL ONLY, NOT SUBMITTED)

Hackathon: #BuildHybridAI 2026 — https://firebasehybridaihackathon.devpost.com/
Deadline: Mon Nov 30, 2026, 5:00pm ET. Judging Dec 10–16, 2026 (rules);
winners ~Dec 21, 2026.

## Done locally (verified 2026-11-19, see LOCAL-TEST-REPORT.md)
- [x] App built in `~/workspace/denialdesk-app/` (index.html, app.js,
      styles.css, README.md, LICENSE MIT, ground-truth.json, 3 seeded EOBs)
- [x] Serves on http://localhost:8001/ — 21 routes return 200
      (app + 3 seeded EOBs + 10 held-out EOBs + tests); the sealed
      held-out truth now returns 404 by design (moved out of the served
      folder in Round 5 — see LOCAL-TEST-REPORT.md §1a)
- [x] `node --check app.js` passes
- [x] Deterministic CARC+RARC logic tested in isolation: 245 checks PASS
      (`tests/run-logic-tests.mjs` — 36-entry table, RARC override
      allow-list, new-claim / pending dispositions, short-end deadlines
      (Delta timely filing 180, corrected claim 90), CO-45 edge cases,
      consent only for PR-96/PR-119, group-mismatch refusal, CO guard,
      amount identity v2, silent-wrong v3, norm v3, computeVerdict seeded
      + held-out configs; completion pass added PR mixed-reason identity,
      appeal-deadline expiry, truth-category consistency on all 13 truth
      EOBs, and static guards for the appeal timeout/probe and
      `runModelOnce` provenance)
- [x] DOM smoke tests: 60 checks PASS (`tests/smoke-dom.mjs` —
      renderDecision + scoreVsTruth against a stub DOM, seeded and
      held-out-like cases, including the RARC-set and category/vehicle
      split traps; completion pass added expiry rendering, the stale-label
      independent-category trap, and per-row Pass/Fail badges)
- [x] **Completion pass (2026-11-19):** the five Round 5 deferred gaps
      closed in code and tested — PR mixed-reason amount identity (explicit
      biller override in Step 4), appeal-deadline expiry check ("Already
      untimely" verdict warning + verify refusal), independent category
      assertion (truth-file label is the authority), appeal-draft 120s
      timeout + shared AppCheck probe, test-panel plain-English rewrite
      (per-row Result column). Also closed: `runModelOnce` provenance
      (raw text on parse failure, all-null rejection, image hash),
      demo-triage smoke-test warning, plain-English small-crop error,
      visible `#appcheckStatus` line. Cloud model `gemini-4-hydrogen`
      re-verified in the public Firebase docs 2026-11-19 (Nov 12 release
      notes + supported-models page). See `rounds/COMPLETION-REPORT.md`
      and `LOCAL-TEST-REPORT.md` §1f/§5.
- [x] Round 3: `ReferenceError` in `renderDecision` (missing `const dl`)
      that threw on EVERY successful triage — found by all five experts,
      fixed, and covered by the smoke test so it cannot recur silently.
      Also fixed in Round 3: `norm()` infinite recursion on RARC strings
      (found by the rewritten logic tests).
- [x] Held-out set built: 10 unseen EOBs in `eobs-heldout/` + sealed
      truth in `~/workspace/denialdesk-test/heldout/ground-truth-heldout.json`
      (OUTSIDE the served folder since Round 5 — never fetched by the
      app, never persisted/exported, never served; the file picker
      verifies its SHA-256 before accepting it, and held-out exports
      strip the expected values from silent entries). Held-out GO: ≥90%
      of /110, 100% ON_DEVICE, vehicle correct on all 10.
- [x] Demo B (eob-1, CO-96 + N37) is now correctly a corrected claim,
      not a $1,280 write-off — the seeded demo story changed with it;
      at-risk after all 3 demos is $1,280.00 (Demo B only — Demo A and Demo C are conditional and never count).
- [x] Claims audit: no HIPAA claim, no recovery rate, no 65% / $4-8k
      figure used as a claim, no invented deadline, no silent trust of
      Nano digits (the 65% / $4-8k figures appear only in disclaimers
      saying they are NOT used)
- [x] Port inconsistency fixed: in-app / README run instructions now
      say port 8001 (was 8000, which is the test-harness port)
- [x] Devpost draft + 2:40 video script written locally in `submission/`
- [x] Firebase project `denialdesk-test` exists, AI Logic enabled,
      cloud model `gemini-4-hydrogen`

## Ready-to-run: the four publishing steps (do NOT run until you choose to publish)

These are the exact steps. Nothing here has been done — the debug token
is still in place for localhost testing, and no repo, deploy, or
submission exists. Run them in order, on the day you decide to publish.

**Step 1 — Delete the debug block from `index.html`.**
Open `~/workspace/denialdesk-app/index.html` and delete this whole block
(at the end of the file, just before `<script type="module" src="app.js">`):
```html
<script>
// AppCheck debug provider — docs form, localhost only, set BEFORE the module
// loads firebase-app-check. On any other host the debug provider is NOT enabled,
// so the hosted demo needs a real attestation provider (reCAPTCHA) configured
// in the Firebase console before a judge can run it.
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}
</script>
```
Verify: `grep -c FIREBASE_APPCHECK_DEBUG_TOKEN index.html` returns `0`.
Also verify no token VALUE exists anywhere: `grep -rn "localhost-debug" .`
must return nothing (the token value was never written to a file — it lives
only in the Firebase console and the browser that printed it).

**Step 2 — Revoke the old debug token in the Firebase console.**
1. Open https://console.firebase.google.com/project/denialdesk-test/appcheck
2. Click **Manage debug tokens** (App Check → your web app `denialdesk-test`).
3. Find the token named `localhost-debug` and delete/revoke it.
4. Verify: the token list no longer shows `localhost-debug`.

**Step 3 — Configure a real attestation provider (reCAPTCHA).**
1. In the same App Check page, register **reCAPTCHA v3** (or Fraud Defense)
   as the attestation provider for the web app `denialdesk-test`.
2. Create the reCAPTCHA site key in Google Cloud Console if asked, and
   paste it where the Firebase console asks for it.
3. Verify: App Check for the web app shows the provider as configured
   (not "Unregistered").

**Step 4 — Deploy and verify from a CLEAN Chrome profile.**
1. `cd ~/workspace/denialdesk-app && git init && git add . && git commit -m "DenialDesk — #BuildHybridAI 2026"` then push to a new public GitHub repo (confirm first: no token, no service-account key, no real PHI — the Firebase web `apiKey` in `app.js` is a public web key, not a secret).
2. Deploy to Firebase Hosting for project `denialdesk-test` (e.g.
   `firebase deploy --only hosting` after `firebase use denialdesk-test`).
   `firebase.json` already ignores `rounds/`, `submission/`, `tests/`,
   `LOCAL-TEST-REPORT.md`, and `heldout/**` for Hosting.
3. Open the hosted URL in a **fresh Chrome profile** (no debug token
   safelisted, no prior sign-in): `chrome --user-data-dir=/tmp/clean-profile
   <hosted-url>` — pick Demo A and click Triage. It must work with no 403.
   Also verify `http://localhost:8001/` still works from a clean profile
   after Steps 1–3 (a fresh judge's localhost run 403s if the token is
   still the only attestation — this is the check that catches it).
4. Re-verify the cloud model string `gemini-4-hydrogen` in the console
   (AI Logic page) at this point — it was last verified in the public
   Firebase docs on 2026-11-19 (Nov 12 release notes + supported-models
   page); confirm it is still the listed stable model before you submit.

**Only after Steps 1–4 pass:** record the video (with the real /30 and
/110 scores), fill the Devpost draft links/scores, submit before
Nov 30, 2026, 5:00pm ET.

## Still to do — in order
- [ ] **Run the Nano test in a real Chrome Desktop** (flag enabled,
      app on http://localhost:8001/): click “Run all 3 demos” (Demo A, B, C) with the crop
      on. Record ON_DEVICE / IN_CLOUD, latency, and the per-EOB score
      (11, 10 and 9 scored fields — NOT /12).
      Seeded GO needs ≥90% of /30 scored, zero silent Tier A,
      ≥2/3 runs ON_DEVICE, ≥83% per EOB, vehicle correct on all 3.
      Then load the sealed held-out truth file and click “Run all 10
      held-out” — held-out GO needs ≥90% of /110, 100% ON_DEVICE,
      vehicle correct on all 10. Fill the actual /30 and /110 scores
      into the Devpost draft and the video script — do not submit with
      a blank or invented score.
- [ ] **FOUR MANUAL STEPS BEFORE PUBLISHING — AppCheck debug token
      (not one):** (1) delete the debug block from `index.html` (the
      classic script that sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN =
      true` on localhost); (2) revoke the old token in Firebase console
      → App Check → denialdesk-test → Manage debug tokens; (3) configure
      a real attestation provider (reCAPTCHA / Fraud Defense) in the
      console; (4) deploy and verify a triage from a CLEAN Chrome
      profile with no safelisted token — a fresh judge's localhost run
      403s too, because the debug token is a per-browser UUID that must
      be safelisted per browser. These steps were NOT done here on
      purpose; they are the manual steps left.
- [ ] **Re-verify `gemini-4-hydrogen` in the Firebase console** —
      the model string was verified 2026-11-18/19, but a direct Gemini
      API call with the Firebase web key returned 403, so confirm it
      again in the console at submission time.
- [ ] Public repo (GitHub): `git init` + push `denialdesk-app/` with MIT
      LICENSE, after the four token steps above. Confirm no token, no
      service-account key, no real PHI in the repo. (The Firebase web
      apiKey in the config is a public web key, not a service-account
      key.)
- [ ] Hosted demo: deploy to Firebase Hosting for project
      `denialdesk-test` (or equivalent), confirm it loads and the
      seeded EOBs triage from the hosted URL — then verify again from a
      clean Chrome profile with no safelisted debug token (see the four
      steps above).
- [ ] Demo video ≤3 min on YouTube, following
      `submission/VIDEO-SCRIPT-2m40.md` — record the actual /30 and /110
      scores on camera; keep any IN_CLOUD fallback or Nano misread in the
      video and say so. **NO-GO branch:** if either score is a NO-GO,
      record it anyway and submit with the deterministic-table +
      verification framing (see the Devpost draft's "Why this, honestly"
      section) — do not re-record to hide it, and do not submit an
      invented score.
- [ ] Devpost submission: fill in repo URL, hosted demo URL, video URL
      and the actual /30 and /110 scores in `submission/DEVPOST-DRAFT.md`, then
      submit at https://firebasehybridaihackathon.devpost.com/ before
      Nov 30, 2026, 5:00pm ET. State plainly in the submission that
      Nano EOB accuracy was tested in-app (with the /30 and /110 scores), that
      cloud fallback + deterministic checks are the safety net, and
      that no HIPAA compliance is claimed.

## Schedule (as of 2026-11-19 — 11 days to the deadline)
- Nov 19–20: live Nano test in real Chrome (seeded /30, then held-out /110).
- Nov 21: four AppCheck steps + `git init` + GitHub push + Firebase deploy.
- Nov 22–24: record the video (with the real scores, GO or NO-GO).
- Nov 25–28: fill the Devpost draft, final check, submit.
- Nov 29–30: buffer — do not leave the submission to Nov 30, 5:00pm ET.

## Must NOT do
- Do not submit with an invented Nano score.
- Do not publish the repo with the AppCheck debug token in it.
- Do not upload real patient EOBs to the hosted demo.
- Do not claim HIPAA compliance, a recovery rate, or the 65% / $4-8k figures.
