# DenialDesk — demo video script, 2:40 (LOCAL ONLY, NOT RECORDED)

Total: 160 seconds. Target: ≤3:00 on YouTube. Record in Chrome Desktop
139+ with the Nano flag enabled, app served on http://localhost:8001/
(or the hosted demo once it exists). Show the app, not slides.
Narration is the voiceover; "On screen" is what the viewer must see.
Rule: ONE triage on camera (Demo A). The other two demos and the test
panel appear as stills — three live triages do not fit in 160 seconds.

## 0:00–0:12 — The problem (12s)
**Narration:** "A solo dental practice gets a stack of EOBs every week.
Dental denials run 8 to 12 percent on average — and reading one takes
ten minutes, and the code on it doesn't say what to do next."
**On screen:** The 3 seeded EOB PNGs, dense, small print. Zoom to one
pink denial line. No real PHI — say so in the first caption.

## 0:12–0:30 — What DenialDesk is (18s)
**Narration:** "DenialDesk is a dental EOB denial decoder. Screenshot
an EOB, crop to the denial line, and Gemini Nano reads just that line
on your device — then code, not the model, decides what to do."
**On screen:** App home — the six steps run top to bottom on one page
(they do not all fit on one screen; scroll through them). Click Demo A —
the authorization case (MetLife, CO-197, $342). Do NOT name the payer or
code before the triage — the demo buttons hide them on purpose.

## 0:30–0:55 — Crop + Nano triage, Demo A (25s)
**Narration:** "Nano only ever sees this cropped line — never the
whole dense EOB. That's the whole trick. One line, structured JSON,
on-device."
**On screen:** Adjust the crop band to 34–46% over the pink line.
Click "Read this denial line". Show the ON_DEVICE badge appearing,
latency, and the raw JSON — open the "Show raw JSON" details first, the
JSON is collapsed by default: payer MetLife, CO-197, D4341, tooth 19,
billed 342, allowed 0, denied 342.
**If the run is IN_CLOUD, say so on camera** — do not re-record to
hide it. The honest badge is the point.

## 0:55–1:20 — Code decides, not the model (25s)
**Narration:** "The model only transcribes. This table decides.
CO-197 is authorization — conditional, retro-auth is not guaranteed,
so check the policy first. The amounts have to add up — billed equals
allowed plus denied plus the contractual adjustment, and paid can't
exceed allowed — or it flags it. And a denied amount is not
automatically patient responsibility — the group code decides that.
CO is contractual; PR is patient responsibility."
**On screen:** Deterministic decision panel for CO-197, category
authorization, resubmittable: conditional, action + evidence. Amount
check showing ✓ "Amounts reconcile". Point at the conditional
disposition: "Check first — do not appeal yet." (The N37 note — "N4 is
NOT tooth" — is Demo B's beat, at 1:45; Demo A has no RARC at all.)

## 1:20–1:45 — Human verification + appeal draft (25s)
**Narration:** "Nothing is sent until a human checks it. Amounts,
codes, deadline — three checkboxes, then verify and lock. Only then
does cloud Gemini draft the appeal letter, using the facts we
already verified. It doesn't decide anything — and anything it invents
is flagged by the post-generation check, not prevented; anything not in
the record stays a bracketed fill-in."
**On screen:** Tick the verification checkboxes (including the
extra retro-auth policy check for CO-197), click "Verify & lock".
Click "Draft appeal letter". Show the letter appearing, with
[Practice name] / [Claim no.] placeholders visible.
Show the deadline line: "unknown — check payer portal" — and say that
out loud: MetLife has NO verified window in the hand-built table, so
there is no 180-day number to show for Demo A. Note the cloud warning:
the draft leaves the browser; the triage did not.

## 1:45–2:10 — Demo B + Demo C as stills (25s)
**Narration:** "Same app, two more cases. Demo B: CO-96 with a
correctable RARC N37 — the table overrides the write-off and files a
corrected claim for $1,280. Point at the N37 note here: N4 is NOT tooth.
Demo C: Cigna, frequency limit, conditional — only pursue it with the
evidence. The recoverable counter counts only the resubmittable slice —
at risk, not recovered. Nothing here claims money back."
**On screen:** Still screenshots of the Demo B and Demo C verdict
cards (recorded off-camera with "Run all 3 demos"). At-risk counter
at $1,280.00 — Demo B only ($1,280, corrected claim); Demo A ($342) and Demo C ($185) are conditional and do NOT count as at-risk,
so it is not counted. Continuity: the live Demo A triage above leaves
the counter at $0.00 — re-triage Demo B on camera after it, or say out
loud that the $1,280 still is from the off-camera run-all; do not cut
from $0.00 to $1,280 without explaining it.

## 2:10–2:30 — The Nano test panel, 10-second still (20s)
**Narration:** "And here's the test we built in: Nano scored against
known ground truth for all three seeded EOBs. [READ THE ACTUAL /30
SCORE ON CAMERA — do not invent it. If a run was IN_CLOUD, say so.]
But the real test is the held-out set — ten EOBs Nano has never seen,
with the truth sealed. [READ THE ACTUAL /110 HELD-OUT SCORE.]"
**On screen:** TWO stills, one per panel — the seeded and held-out
panels are two full screens apart and cannot appear in one shot. Still 1:
seeded /30 with GO criteria (≥90%, zero silent Tier A, ≥2/3 ON_DEVICE,
≥83% per EOB, vehicle correct on all 3). Still 2: held-out /110 (≥90%,
100% ON_DEVICE, vehicle correct on all 10, on-device latency <60s). Do
NOT re-triage on camera for this shot — the panels are already filled in
from the off-camera runs (load the sealed truth file first for the
held-out panel). **NO-GO branch:** if either score is a NO-GO, read it
on camera anyway — do not re-record to hide it. A NO-GO on camera is
stronger than a hidden one.

## 2:30–2:40 — Close (10s)
**Narration:** "DenialDesk. Nano reads one line, on your device.
Code decides. A human verifies. That's it."
**On screen:** App home + title card: DenialDesk — #BuildHybridAI
2026 — Firebase AI Logic. Links: repo + hosted demo (on screen,
as text, after publishing).

## Recording checklist
- [ ] Chrome flag enabled, Nano model downloaded before recording
      (first-run download is slow — do it off-camera)
- [ ] Run "Run all 3 demos" off-camera first so the seeded test panel
      is filled in; then load the sealed held-out truth file and run
      "Run all 10 held-out"; record the actual /30 and /110 scores —
      do not script a score in advance
- [ ] If a run falls back to IN_CLOUD, keep it in the video and say so
- [ ] If Nano makes a silent wrong digit, keep it — show the amount
      check catching it; that is the strongest shot in the video
- [ ] Optional 10-second shot: the expiry refusal — enter an old notice
      date on a corrected-claim case (Demo B, notice date 2026-06-01)
      and show the "Already untimely" warning refusing verification.
      Do not stage it as a failure of the app; it is the safety net
      working
- [ ] No real PHI anywhere; captions state "synthetic demo EOBs"
- [ ] Export ≤3:00, upload to YouTube, paste the link in the Devpost draft
