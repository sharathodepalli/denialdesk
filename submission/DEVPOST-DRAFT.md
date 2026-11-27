# DenialDesk — Devpost submission draft (LOCAL ONLY, NOT SUBMITTED)

Hackathon: #BuildHybridAI 2026 — https://firebasehybridaihackathon.devpost.com/
Deadline: Mon Nov 30, 2026, 5:00pm ET
Category aimed at: Best Web ($3,000)

## Title
DenialDesk

## Tagline
Dental EOB denial decoder — a deterministic CARC+RARC table decides what to do next, with Nano transcribing one denial line on-device (under test).

## Description

### Why this, honestly — read first
This is a **deterministic decision tool with a verification workflow**, not a
Nano product. Nano is the unproven transcription layer under test: it reads
one denial line on-device, and everything after that — the category, the
action, the amount check, the deadline — is code and a human, not the model.
Dental denials run 8–12% on average (Zentist), and the top denials are
non-covered (35.24%) and benefit-max (16.82%) — most of those are *not*
appealable, so this is a triage tool for the resubmittable slice, not a
recovery machine. No recovery rate is claimed. No HIPAA compliance is
claimed. Nano accuracy on dense EOBs was **not proven before building** —
no EOB-specific Nano test existed. The app has two visible in-app Nano test
panels (see below); the held-out score is the product GO, not the seeded
one. [FILL IN the /30 and /110 scores after running them in your own
Chrome — do not submit with a blank or invented score.]

### What it does
DenialDesk is for the billing coordinator at a solo or 2-dentist practice.
She screenshots a dental EOB from the payer portal (JPEG/PNG, never PDF),
crops to the pink denial line, and DenialDesk triages it:

1. **Gemini Nano, on-device via Firebase AI Logic, transcribes only that
   cropped denial line** into structured JSON: payer, CARC, group code,
   RARC, CDT, tooth, billed / allowed / denied.
2. **Code — not the model — decides.** A deterministic 36-entry CARC+RARC
   table in the app maps the code to category, action, evidence and
   disposition. CO-96 is non-covered — but a correctable RARC overrides the
   CARC **only for data/processing denials** (CO-16, CO-4, CO-11, CO-252,
   CO-31, CO-15, CO-96, CO-204): CO-96 + N37 is a **corrected claim** (fix
   the tooth, refile), not a $1,280 write-off; for substantive denials
   (CO-50, CO-151, CO-119, CO-197…) the RARC is a co-fix, not an override —
   fixing a tooth does not create medical necessity or an authorization.
   CO-96 alone is written off per contract (CO is a contractual obligation
   the provider absorbs — do NOT bill the patient for it). CO-197 is
   authorization (conditional — retro-auth is not guaranteed); CO-151 is
   frequency (appeal only with a medical-necessity exception); PR-119 is
   benefit-max (billable only with a signed pre-treatment agreement, and
   the verdict refuses to say "bill the patient" until consent is
   confirmed). Wrong-payer routing (CO-109, CO-254, CO-22) files a **new
   claim** to the right payer, never a corrected claim to the wrong one;
   CO-290 is **pending** with the medical plan, not a write-off. A
   group-code/CARC mismatch refuses to decide and goes to manual review.
   CO-16 / CO-252 without a RARC are flagged as not actionable. Tooth
   RARC is N37 — N4 is NOT tooth, and the app flags it if Nano returns
   it.
3. **Amounts are checked by arithmetic in code:** billed = allowed + denied
   + contractual adjustment (adjustment ≥ 0), and paid ≤ allowed. Any
   mismatch is flagged; Nano digits are never silently trusted. On a PR
   line, patient_resp above denied (a second PR reason on the same line,
   e.g. copay on top of over-max) reconciles only with an explicit biller
   confirmation — patient_resp below denied still fails outright.
4. **A human verifies every field** (amounts, codes, deadline) before the
   appeal draft unlocks.
5. **Cloud Gemini drafts the appeal letter only after
   verification**, and only when the decision says resubmittable or
   conditional AND the case needs an appeal (corrected-claim cases get no letter). The draft call probes AppCheck first and has a 120s timeout. Cloud Gemini is the drafter, not the decider.

The app shows an honest ON_DEVICE / IN_CLOUD badge on every run. The
badge reads "Processed on this computer — nothing left the browser" only
on ON_DEVICE runs; the explanatory note "PHI never leaves this browser
for triage" appears with it. A cloud run shows a cloud-fallback warning
instead. The "recoverable / resubmittable $" counter sums the recoverable
amount only where the decision says resubmittable — the denied amount,
or for CO-45 the rate − allowed shortfall — labelled at risk, not
recovered.

### How it uses Firebase AI Logic + Nano (hybrid)
- Firebase AI Logic, Gemini Developer API, project `denialdesk-test`.
- Web, Chrome Desktop 139+, Firebase JS SDK pinned to 12.5.0 (the exact
  minimum for `inferenceSource`; 13.x is a breaking major and was not
  crossed before the first live run).
- `initializeDeviceModel()` on the Triage click, then
  `generateContent()` with `InferenceMode.PREFER_ON_DEVICE` for demo
  triage and `InferenceMode.ONLY_ON_DEVICE` for graded test runs, with a
  structured JSON schema. Cloud model: `gemini-4-hydrogen`.
- AppCheck enforced; a debug token is used for localhost testing only
  (see checklist — four steps before publishing: delete the debug block,
  revoke the console token, configure reCAPTCHA, verify from a clean
  Chrome profile).
- Nano is single-turn, text / JPEG / PNG only on web — which is why the
  app crops to one denial line instead of asking Nano to read a whole
  dense EOB. No PDF, no audio, no multi-turn, no tools.
- If Nano is unavailable on the judge's machine, a **demo** triage falls
  back to the cloud model and says so — it never pretends a cloud run
  was on-device. Graded test runs do NOT fall back: they stop, and the
  failure is logged as a 0/N infrastructure row.

### Deadlines and test panels
Deadlines in the app come only from a small hand-built payer table and
are per-vehicle clocks (Delta Dental appeal 180 days / timely filing
180 days — the SHORT end of the range, not the long end / corrected
claim 90 days / retro-auth no verified window; every other payer has no
verified window yet), labelled "verify in the payer portal; varies by
plan/state" — anything else shows "unknown — check payer portal". A
calendar date is shown only when the correct anchor (notice date / date
of service) was actually extracted.

The app has two visible in-app Nano test panels: a seeded smoke test (3
EOBs, /30 scored, GO ≥90%, ≥2/3 runs ON_DEVICE) and a **held-out test**
— 10 unseen EOBs with the truth sealed (the truth file lives outside the
served folder; it is loaded in-app via a file picker, SHA-256-verified,
and kept in memory only), GO ≥90% of /110, **100% ON_DEVICE**,
decision vehicle correct on all 10. The held-out score is the product
GO, not the seeded one. [FILL IN the /30 and /110 scores after running
them in your own Chrome — do not submit with a blank or invented
score.] The category in the score panels is judged against the truth
file's own label, not the app's table — a wrong table label cannot pass
by construction. If a filing/appeal window has already closed (notice
date + window is in the past), the verdict says "Already untimely" and
verification is refused — no verified appeal draft for an untimely appeal.

### Why not just use TieIo?
TieIo already extracts whole dental EOBs in the cloud, free for 5 pages/day — and AI DentPro drafts appeal letters from EOBs too, so neither extraction nor letter-drafting is the moat. DenialDesk does not try to beat them at extraction. It does three things neither does: it reads one denial line on-device (so the image never leaves the browser on an ON_DEVICE run — TieIo and AI DentPro are cloud services), it decides deterministically from a CARC+RARC table — including the CO-vs-PR flip and the N37/N4 tooth trap, shown live — and it refuses to let the model choose the action, with an amount check and a human verification gate before anything is drafted. If a judge only needs extraction, TieIo wins; if they need a trustworthy decision on one denial line, that is DenialDesk.

### Challenges we ran into
- Nano has no calibrated confidence, so the app cannot use a confidence
  score to decide when to escalate — it uses the deterministic table,
  the amount check, and human verification instead.
- Dense EOB small print is the kill risk: a silent wrong digit in an
  amount, CDT or tooth looks plausible. The fix is crop-to-one-line +
  arithmetic + verification, not a bigger prompt.
- The cloud browser could not run the Nano test at all (localhost is on
  the build VM, not the test machine; the cloud browser blocks
  localhost and the public file link). The test must be run in a real
  Chrome Desktop with the Nano flag enabled.

### Built with
Firebase AI Logic, Gemini Nano (on-device), cloud Gemini
(gemini-4-hydrogen), AppCheck, vanilla HTML/CSS/JS (no build
step), synthetic EOBs rendered for the demo (no real PHI).

### Links (fill in before submitting)
- Public repo: [TO FILL — GitHub URL, after the debug token is rotated]
- Hosted demo: [TO FILL — Firebase Hosting URL for project denialdesk-test]
- Demo video: [TO FILL — YouTube URL, ≤3 min]
- Licence: MIT (LICENSE in the repo)

## What the submission must NOT say
- Do not claim HIPAA compliance.
- Do not claim a recovery rate, the medical 65% "never resubmitted"
  figure, or a $4,000–$8,000 recovered figure.
- Do not claim a Nano /30 or /110 score unless it was actually run and recorded.
- Do not claim the 180-day deadline is verified for all payers — it is
  a hand-built table, verify in the portal.
