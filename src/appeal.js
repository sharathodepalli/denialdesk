/* DenialDesk — appeal draft + appeal-letter eval.
   The draft is cloud Gemini only (verifier/drafter, never the decider): it
   first probes AppCheck and has a 120s timeout, like triage. Event wiring
   lives in app.js; renderAppealEvals lives in ui.js (it only renders
   state.appealEvals). */
import { probeAppCheckToken, getCloudModel } from "./firebase.js";
import { deadlineFor } from "./deterministic.js";
import { state } from "./state.js";
import { $, renderAppealEvals } from "./ui.js";

/* ---- Appeal draft — cloud Gemini, verifier/drafter only ---- */
export async function draftAppeal() {
  if (!state.verified || !state.currentParsed || !state.currentDecision) { $("appealOut").value = "Verify the denial first (Step 5)."; return; }
  $("appealBtn").disabled = true;
  $("appealOut").value = "Drafting with cloud Gemini (gemini-4-hydrogen)…";
  try {
    // AppCheck probe first (Round 5 Firebase #9): the draft is a cloud call,
    // so a dead token guarantees a 403 — fail fast with a clear message
    // instead of hanging on the real call.
    try { await probeAppCheckToken(); }
    catch (e) { throw new Error("AppCheck probe failed — the cloud draft will be blocked (403): " + (e && e.message ? e.message : e)); }
    const cloudModel = await getCloudModel();
    const p = state.currentParsed, d = state.currentDecision, dl = deadlineFor(p.payer, d);
    const prompt = `Draft a short, carrier-specific dental appeal / resubmission letter. Do NOT decide the category — it is already decided: ${d.category}, resubmittable=${d.resubmittable}. ` +
      `Facts (verified by a human at ${new Date().toISOString()}): payer ${p.payer}, CARC ${d.key}, RARC ${Array.isArray(p.rarc) ? p.rarc.join(", ") : (p.rarc ?? "none")}, CDT ${p.cdt}, tooth ${p.tooth ?? "none"}, billed $${p.billed}, allowed $${p.allowed}, denied $${p.denied}, claim ${p.claim_no ?? "unknown"}, date of service ${p.date_of_service ?? "unknown"}. Warnings the human saw: ${(d.warnings || []).join("; ") || "none"}. ` +
      `Do NOT invent clinical facts, a diagnosis, a policy number, or a deadline: if the clinical justification is not in the facts above, write "[clinical justification — fill in from the chart]" and nothing else. ` +
      `Action: ${d.action} Evidence to cite: ${d.evidence.join("; ")}. ` +
      `Deadline: ${dl.days ? dl.days + " days from the EOB/notice date per a hand-built payer table — VERIFY the notice date and window in the payer portal, do not treat this as a calendar deadline" : "unknown — check payer portal"}. ` +
      `Keep it to one page, with placeholders [Practice name], [Claim no.], [Date of service] where the EOB did not give them. End with a checklist of enclosures. Do not invent a deadline, a policy number, or clinical facts.`;
    // 120s cap, same pattern as triage: a hung model must not freeze the UI
    // (the underlying call keeps running in the background, but nothing reads
    // it afterwards — the SDK exposes no abort).
    let draftTimer = null;
    const result = await Promise.race([
      cloudModel.generateContent(prompt),
      new Promise((_, rej) => { draftTimer = setTimeout(() => rej(new Error("Appeal draft timed out after 120s — the cloud model did not answer")), 120000); }),
    ]).finally(() => { if (draftTimer) clearTimeout(draftTimer); });
    let draft = result.response.text();
    // Post-generation guard: the model was told not to invent clinical facts,
    // a diagnosis, a policy/auth number or a deadline. Flag anything that
    // looks invented so the human checks it against the chart before sending.
    const knownDates = [p.date_of_service, p.notice_date].filter(Boolean).map(String);
    const invented = [];
    if (/diagnos\w*/i.test(draft)) invented.push("mentions a diagnosis — the EOB gives no diagnosis, verify it against the chart");
    if (/policy\s*(no\.?|#|number)/i.test(draft)) invented.push("mentions a policy number — the EOB gives none, verify it");
    if (/(authorization|auth)\s*(no\.?|#|number|\s+\d)/i.test(draft)) invented.push("mentions an authorization number — verify it against the auth record");
    const datesInDraft = draft.match(/\b(19|20)\d{2}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g) || [];
    const unknownDates = datesInDraft.filter(d => !knownDates.some(k => String(k).includes(d) || d.includes(String(k))));
    if (unknownDates.length) invented.push("contains date(s) not in the verified facts (" + [...new Set(unknownDates)].join(", ") + ") — verify each one, do not trust a model-invented deadline");
    if (invented.length) draft = "⚠ CHECK BEFORE SENDING — the draft may have invented facts:\n- " + invented.join("\n- ") + "\n\n" + draft;
    $("appealOut").value = draft;
    const evalPanel = $("appealEval"); if (evalPanel) evalPanel.classList.remove("hidden"); // score the draft with the 5-point rubric before sending
  } catch (err) {
    $("appealOut").value = "Appeal draft failed: " + (err && err.message ? err.message : err) + " — check the Firebase console / AppCheck, then try again.";
  } finally { $("appealBtn").disabled = false; }
}

export function saveAppealEval() {
  const checked = document.querySelectorAll(".appealRubric:checked").length;
  state.appealEvals.push({ eob: state.currentEobId, score: checked, at: new Date().toISOString(), draft: ($("appealOut").value || "").slice(0, 2000) });
  try { localStorage.setItem("denialdesk-appeal-evals", JSON.stringify(state.appealEvals)); } catch (e) {}
  $("appealEvalStatus").textContent = `Saved ${checked}/5 for ${state.currentEobId || "current case"}. ${state.appealEvals.length} eval(s) saved.`;
  renderAppealEvals();
}
