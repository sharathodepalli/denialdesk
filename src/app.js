/* DenialDesk — entry / orchestration layer.
   Imports ui / firebase / nano / appeal and wires ALL event listeners,
   preflight, the triage handler, run-all / run-heldout / repeats / baseline /
   ablation orchestration, and held-out truth (SHA-256) loading. This is the
   orchestration layer only: decisions live in deterministic.js, scoring in
   scoring.js, rendering in ui.js, model calls in nano.js, the appeal draft
   in appeal.js. index.html loads this file directly (src/app.js). */
import { state, persistAtRisk, EOB_FILES, HELDOUT_FILES } from "./state.js";
import { $, setStatus, money, toast, downloadBlob, showProgress, updateCropBand, renderCropPreview, cropImage, renderFields, editedParsed, renderDecision, clearVerdict, renderTestLog, renderHeldoutLog, renderCaseChips, renderBaseline, renderAblation, renderAppealEvals, checkVerify, runAmountCheck, reScoreVehicle, logTestRun, setStep, DISPOSITION_VERB } from "./ui.js";
import { getModels, getCloudTriageModel, initDeviceModel, probeAppCheckToken } from "./firebase.js";
import { runModelOnce, runTriageCall } from "./nano.js";
import { draftAppeal, saveAppealEval } from "./appeal.js";
import { decide, deadlineFor, deadlineExpired, recoverableAmount, consentNeededFor, consentOkFor } from "./deterministic.js";
import { FIELDS, TIER_A, TIER_B, norm, normaliseParsed, scoreVsTruth, waitFor } from "./scoring.js";

fetch("ground-truth.json").then(r => r.json()).then(j => {
  const map = {}; (j.eobs || []).forEach(e => { map[e.id] = e; });
  if (Object.keys(map).length) state.groundTruth = map;
  state.groundTruthLoaded = true;
}).catch(() => { state.groundTruthLoadError = true; });

// Drag the crop band vertically on the image (pointer drag, updates the sliders)
(function () {
  const band = $("cropBand"); if (!band) return;
  let dragging = false, startY = 0, startTop = 0;
  band.addEventListener("pointerdown", (e) => { dragging = true; startY = e.clientY; startTop = +$("cropTop").value; band.setPointerCapture(e.pointerId); e.preventDefault(); });
  band.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const box = $("cropBox").getBoundingClientRect();
    const deltaPct = ((e.clientY - startY) / box.height) * 100;
    const next = Math.max(0, Math.min(80, Math.round(startTop + deltaPct)));
    $("cropTop").value = next; updateCropBand();
  });
  band.addEventListener("pointerup", () => { dragging = false; });
  band.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    const next = Math.max(0, Math.min(80, +$("cropTop").value + (e.key === "ArrowDown" ? step : -step)));
    $("cropTop").value = next; updateCropBand();
  });
})();
$("copyDecisionBtn").addEventListener("click", async () => {
  if (!state.currentParsed || !state.currentDecision) { toast("No verdict yet — triage an EOB first."); return; }
  const d = state.currentDecision, dl = deadlineFor(state.currentParsed.payer, d);
  const txt = `${DISPOSITION_VERB[d.disposition] || "Decide"} ${money(Number(state.currentParsed.denied))} — ${d.category} (${d.key}), ${state.currentParsed.payer || "?"} · ${state.currentParsed.cdt || "?"}${state.currentParsed.tooth ? " · tooth " + state.currentParsed.tooth : ""}. ${d.action} Deadline: ${dl.days ? dl.days + " days from " + dl.anchor : "unknown — check the payer portal"}. Evidence: ${(d.evidence || []).join("; ")}${(d.warnings || []).length ? " Warnings: " + d.warnings.join("; ") : ""}`;
  try { await navigator.clipboard.writeText(txt); toast("Verdict copied."); } catch (e) { console.log("copy failed", e); toast("Copy failed — select the text manually."); }
});
$("downloadDecisionBtn").addEventListener("click", () => {
  if (!state.currentParsed) { toast("No verdict yet — triage an EOB first."); return; }
  downloadBlob(new Blob([JSON.stringify({ parsed: state.currentParsed, decision: state.currentDecision, at: new Date().toISOString() }, null, 2)], { type: "application/json" }), "denialdesk-decision.json");
  toast("Decision downloaded.");
});
$("copyAppealBtn").addEventListener("click", async () => {
  const txt = $("appealOut").value || "";
  if (!txt || /^(No appeal|Appeal draft failed|Verify the denial)/i.test(txt)) { toast("Nothing to copy — no appeal draft was produced."); return; }
  try { await navigator.clipboard.writeText(txt); toast("Appeal letter copied."); } catch (e) { console.log("copy failed", e); toast("Copy failed — select the text manually."); }
});
$("exportTestBtn").addEventListener("click", () => {
  downloadBlob(new Blob([JSON.stringify({ app: "DenialDesk", appVersion: "round-5", promptVersion: "triage-v3", runs: state.testRuns, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent, goCriteria: "seeded smoke: >=90% total, >=2/3 ON_DEVICE, >=83% per EOB, vehicle correct on all 3, zero silent Tier A, <=1 money field wrong, on-device latency <60s, first run per EOB only. Held-out GO is separate (see held-out export). NOTE: ground truth is deliberately NOT included in this export — it is the answer key." }, null, 2)], { type: "application/json" }), "denialdesk-nano-test.json");
  toast("Test runs exported.");
});
$("cropPreview").addEventListener("click", () => { const cv = $("cropPreview"); cv.classList.toggle("zoomed"); $("cropZoomBtn").textContent = cv.classList.contains("zoomed") ? "Unzoom cropped preview" : "Zoom cropped preview"; });
$("cropZoomBtn").addEventListener("click", () => { const cv = $("cropPreview"); cv.classList.toggle("zoomed"); $("cropZoomBtn").textContent = cv.classList.contains("zoomed") ? "Unzoom cropped preview" : "Zoom cropped preview"; });
$("cropTop").addEventListener("input", updateCropBand);
$("cropHeight").addEventListener("input", updateCropBand);
const resetCropBtn = $("resetCropBtn");
if (resetCropBtn) resetCropBtn.addEventListener("click", () => { $("cropTop").value = 34; $("cropHeight").value = 12; updateCropBand(); renderCropPreview(); setStatus("Crop reset to the default band (34% / 12%)."); });
updateCropBand();
export function setExperimentLock(on) {

  state.experimentRunning = on;
  for (const id of ["triageBtn", "runAllBtn", "runHeldoutBtn", "runRepeatsBtn", "baselineBtn", "ablationBtn", "upload", "verifyBtn", "appealBtn", "cropTop", "cropHeight", "cropToggle", "resetCropBtn"]) { const el = $(id); if (el) el.disabled = on; }
  document.querySelectorAll("[data-eob]").forEach(b => { b.disabled = on; });

}
document.querySelectorAll("[data-eob]").forEach(btn => btn.addEventListener("click", async () => {
  try {
    state.lastEobLoadOk = false;
    state.currentEobId = btn.dataset.eob;
    state.currentSet = btn.dataset.heldout === "1" ? "heldout" : "seeded";
    const url = state.currentSet === "heldout" ? HELDOUT_FILES[state.currentEobId] : EOB_FILES[state.currentEobId];
    $("selectedLabel").textContent = "Selected: " + state.currentEobId + " — " + url;
    $("cropBox").classList.remove("hidden");
    const step2 = $("step2"); if (step2) step2.scrollIntoView({ behavior: "smooth", block: "start" });
    $("preview").src = url;
    const ctrl = new AbortController(); const loadTimer = setTimeout(() => ctrl.abort(), 30000);
    const resp = await fetch(url, { signal: ctrl.signal }); clearTimeout(loadTimer);
    if (!resp.ok) throw new Error("Could not load " + url + " (HTTP " + resp.status + ")"); const blob = await resp.blob();
    state.currentMime = blob.type || "image/png";
    state.currentImageDataUrl = await new Promise((res, rej) => { const fr = new FileReader(); const t = setTimeout(() => rej(new Error("Timed out reading the EOB file")), 15000); fr.onload = () => { clearTimeout(t); res(fr.result); }; fr.onerror = () => { clearTimeout(t); rej(new Error("Could not read the EOB file")); }; fr.readAsDataURL(blob); });
    $("triageBtn").disabled = false; $("triageBtn").title = ""; $("triageHint").textContent = "EOB loaded — check the cropped preview below, then Triage.";
    clearVerdict(); state.lastSource = null; state.amountOk = false; if ($("consentCheck")) $("consentCheck").checked = false;
    renderCropPreview(); state.verified = false; $("verifyBtn").disabled = true; $("appealBtn").disabled = true;
    state.lastEobLoadOk = true;
    setStatus("EOB loaded: " + state.currentEobId + (state.currentSet === "heldout" ? " (held-out — load the sealed truth file below to score it)" : "") + " — adjust the crop band, then Triage.");
  } catch (e) { state.lastEobLoadOk = false; setStatus("Could not load that EOB: " + (e && e.message ? e.message : e)); }
  finally { state.eobLoadSeq++; }
}));
$("upload").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const reject = (msg) => { setStatus(msg); const el = $("uploadError"); if (el) { el.textContent = msg; el.classList.remove("hidden"); el.focus(); } e.target.value = ""; };
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) { reject("PDF rejected: Nano on-device accepts JPEG/PNG only. Screenshot the EOB as a PNG/JPEG and upload that."); return; }
  if (!/^image\/(png|jpeg|jpg)$/.test(f.type)) { reject("Upload rejected: JPEG/PNG only, not " + (f.type || "unknown type") + "."); return; }
  if (f.size > 10 * 1024 * 1024) { reject("Upload rejected: image is over 10 MB — take a smaller screenshot or downscale it first."); return; }
  const el = $("uploadError"); if (el) { el.textContent = ""; el.classList.add("hidden"); }
  state.currentEobId = null; state.currentMime = f.type || "image/png";
  clearVerdict(); state.lastSource = null; state.amountOk = false; if ($("consentCheck")) $("consentCheck").checked = false;
  state.currentImageDataUrl = await new Promise((res, rej) => { const fr = new FileReader(); const t = setTimeout(() => rej(new Error("Timed out reading the uploaded file")), 15000); fr.onload = () => { clearTimeout(t); res(fr.result); }; fr.onerror = () => { clearTimeout(t); rej(new Error("Could not read the uploaded file")); }; fr.readAsDataURL(f); });
  $("preview").src = state.currentImageDataUrl; $("cropBox").classList.remove("hidden");
  $("selectedLabel").textContent = "Selected: uploaded file " + f.name + " (no ground truth — no Nano-test score for this one)";
  $("triageBtn").disabled = false; $("triageBtn").title = ""; $("triageHint").textContent = "Image loaded — check the cropped preview below, then Triage.";
  renderCropPreview(); state.verified = false; $("verifyBtn").disabled = true; $("appealBtn").disabled = true;
  setStatus("Uploaded image loaded — adjust the crop band, then Triage.");
});
$("paidInput").addEventListener("input", () => { if (state.currentParsed) runAmountCheck(editedParsed()); });
document.querySelector("#fieldTable").addEventListener("input", (e) => {
  if (!e.target.matches("input[data-field]") || !state.currentParsed) return;
  const edited = editedParsed();
  state.currentParsed = edited;
  state.currentDecision = decide(edited);
  renderDecision(edited, state.currentDecision);
  runAmountCheck(edited);
  if (e.target.dataset.field === "contracted_rate") reScoreVehicle(edited);
  if (state.verified) { state.verified = false; $("appealBtn").disabled = true; $("verifyStatus").textContent = "Edited after verify — the verification is void. Re-check the boxes in Step 5."; }
  ["verifyAmounts", "verifyCodes", "verifyDeadline"].forEach(id => { $(id).checked = false; });
  checkVerify();
});
/* ---- Preflight: can this browser run Nano at all? ---- */
async function preflight() {
  const el = $("preflight");
  if (!el) return;
  const hosted = location.hostname !== "localhost" && location.hostname !== "127.0.0.1";
  const hostedMsg = hosted ? "Hosted demo: AppCheck attestation (reCAPTCHA) is not configured yet — AI calls will be blocked for a fresh browser until the owner sets it up in the Firebase console. Run on localhost for the full demo. " : "";
  try {
    if (typeof LanguageModel === "undefined") { el.textContent = hostedMsg + "Nano preflight: Prompt API not present in this browser — demo runs will use the cloud model, but graded test runs will STOP here (no cloud fallback in test mode). Use Chrome Desktop 139+ with the Nano flag enabled for on-device."; return; }
    // Check availability for the SAME input the app will use (image + English text),
    // per Chrome's guidance — a text-only "available" could mask multimodal unavailability.
    let avail;
    try { avail = await LanguageModel.availability({ expectedInputs: [{ type: "image" }, { type: "text", languages: ["en"] }] }); }
    catch (e) { avail = await LanguageModel.availability(); }
    el.textContent = hostedMsg + "Nano preflight: on-device model is " + avail + ". (If 'downloadable', the first Triage will download the model — that time is not grading latency.)";
  } catch (e) { el.textContent = hostedMsg + "Nano preflight: could not check availability (" + (e && e.message) + ") — demo triage will use the cloud model if Nano is unavailable; graded test runs stop instead."; }
}
$("triageBtn").addEventListener("click", async () => {
  if (!state.currentImageDataUrl) { setStatus("Pick an EOB first."); return; }
  if (state.experimentRunning) { setStatus("Another run is in progress — wait for it to finish."); return; }
  // Snapshot everything the run depends on: an EOB switch or a Clear mid-run
  // must not make this run score (or bill) a different EOB than the one shown.
  const snapEobId = state.currentEobId, snapSet = state.currentSet;
  const snapPaid = Number($("paidInput").value) || 0;
  const snapImage = state.currentImageDataUrl;
  const isTestRun = !!snapEobId && ((snapSet === "heldout" && state.heldoutTruth && state.heldoutTruth[snapEobId]) || (snapSet === "seeded" && state.groundTruth[snapEobId]));
  // Lock everything that could change what this run is about (or start a
  // second run on the same globals) — one run at a time.
  setExperimentLock(true);
  state.verified = false;
  $("paidInput").disabled = false;
  $("appealOut").value = ""; $("verifyStatus").textContent = "Not verified yet.";
  const t0 = performance.now();
  let initFailed = false, downloadMs = null, rawSource = null;
  try {
    showProgress(5, "Initialising Firebase + AppCheck…");
    // AppCheck token probe (probeAppCheckToken, 10s timeout). In test mode a
    // failed probe FAILS FAST: a 403 would waste a frozen first run, and the
    // probe fails before any model call happens.
    try {
      await probeAppCheckToken();
    } catch (e) {
      const msg = e && e.message ? e.message : e;
      const appcheckEl = $("appcheckStatus");
      if (appcheckEl) appcheckEl.textContent = "AppCheck probe failed: " + msg;
      if (isTestRun) throw new Error("AppCheck probe failed — test run stopped before any model call (no frozen run consumed): " + msg);
      setStatus("AppCheck token probe failed (" + msg + ") — the AI call may be blocked; continuing anyway (demo mode).");
    }
    const { nanoModel: model } = await getModels(isTestRun);
    const init = await initDeviceModel(model, showProgress);
    initFailed = init.failed; downloadMs = init.downloadMs;
    if (initFailed && isTestRun) {
      // In test mode a failed device init is a finding, not a cloud run:
      // stop here and log it as a 0/9 infra row instead of silently scoring cloud.
      throw new Error("initializeDeviceModel failed — Nano is unavailable on this machine (see console). Test run stopped, no cloud fallback in test mode.");
    }
    if (initFailed) setStatus("initializeDeviceModel failed — falling back to cloud for this run.");
    const dataUrl = await cropImage(snapImage);
    showProgress(40, "Calling generateContent() with " + (isTestRun ? "ONLY_ON_DEVICE (test mode)" : "PREFER_ON_DEVICE") + "…");
    let { parsed, latencyMs, source, rawSource: _rawSource, imageHash } = await runTriageCall(model, dataUrl);
    rawSource = _rawSource;
    $("latency").textContent = latencyMs + " ms";
    const sourceEl = $("sourceBadge");
    sourceEl.textContent = "Inference: " + source + (initFailed ? " (device init failed)" : "");
    sourceEl.className = "badge " + (source === "ON_DEVICE" ? "on" : source === "IN_CLOUD" ? "cloud" : "err");
    const phiEl = $("phiBadge");
    if (source === "ON_DEVICE") {
      phiEl.textContent = "Processed on this computer — nothing left the browser";
      phiEl.className = "badge on";
      $("phiNote").textContent = "This run was ON_DEVICE — the EOB image was processed locally by Gemini Nano.";
    } else if (source === "IN_CLOUD") {
      phiEl.textContent = "Cloud fallback — image left this browser";
      phiEl.className = "badge cloud";
      $("phiNote").textContent = "This run was IN_CLOUD — the cropped EOB image was sent to the cloud model. Do not use this run for real patient EOBs unless your practice has a BAA / consent for cloud processing.";
    } else {
      phiEl.textContent = "Processing location unknown — treat as cloud";
      phiEl.className = "badge err";
      $("phiNote").textContent = "Inference source was not reported by the SDK. Treat this run as if the image left the browser.";
    }
    const wallMs = Math.round(performance.now() - t0);
    const meta = { eob: snapEobId, set: snapSet, mode: isTestRun ? "ONLY_ON_DEVICE" : "PREFER_ON_DEVICE", initFailed, rawSource, downloadMs, generateMs: latencyMs, wallMs, imageHash, attemptSource: state.currentAttemptSource, promptVersion: "triage-v3" };
    showProgress(90, "Scoring against ground truth…");
    $("rawOut").textContent = JSON.stringify(parsed, null, 2); // raw model output, verbatim
    parsed = normaliseParsed(parsed); // decide/render/score all use the normalised form
    state.currentParsed = parsed;
    state.currentDecision = decide(parsed);
    state.lastSource = source;
    renderFields(parsed);
    renderDecision(parsed, state.currentDecision);
    const ok = runAmountCheck(parsed, snapPaid);
    let doneMsg;
    if (!ok) doneMsg = "Done, but amounts do NOT reconcile — correct a digit before verifying.";
    else { doneMsg = "Done. inferenceSource=" + source + ", latency=" + latencyMs + "ms. Now verify every field in Step 5."; setStep(5); }
    // Demo triage is a smoke test, not a graded result (Round 5 Firebase
    // #13): say so on the verdict, or a judge mistakes a demo run for the
    // product GO. The held-out set below decides the GO.
    if (snapSet === "seeded") doneMsg += " Seeded demo — smoke test only; the product GO is decided by the held-out set below." + (state.groundTruthLoadError ? " Note: ground-truth.json failed to load, so this run was scored against the built-in fallback truth." : "");
    setStatus(doneMsg);
    $("verdictCard").scrollIntoView({ behavior: "smooth", block: "center" });
    // Recoverable counter: ONLY resubmittable===true, once per EOB (dedup).
    // Conditional/unknown never count. For CO-45 the recoverable amount is
    // the shortfall (rate − allowed), not denied (H7: denied $0, shortfall $18).
    if (state.currentDecision.resubmittable === true && snapEobId) {
      state.atRiskByEob[snapEobId] = recoverableAmount(parsed, state.currentDecision);
      state.atRiskTotal = Object.values(state.atRiskByEob).reduce((s, v) => s + v, 0);
      $("atRisk").textContent = money(state.atRiskTotal);
      persistAtRisk();
    }
    const score = scoreVsTruth(parsed);
    if (score) logTestRun(source, latencyMs, score, { topPct: +$("cropTop").value, heightPct: +$("cropHeight").value, cropped: $("cropToggle").checked }, meta);
    else if (snapSet === "heldout" && !state.heldoutTruth) {
      // A held-out EOB triaged before the truth file is loaded renders a
      // verdict but logs NO test row — say so, or the user thinks it counted.
      $("heldoutTruthStatus").textContent = "This held-out run was NOT scored — load the sealed truth file first, then re-triage " + snapEobId + ". The verdict above is a demo only.";
      setStatus("Held-out run not scored (no truth loaded) — load the sealed truth file, then re-triage.");
    }
    checkVerify(); // enable Verify ONLY when all three checkboxes are ticked
    showProgress(100, "Done.");
  } catch (err) {
    console.error(err);
    // A failed run is a 0/N row, not an invisible non-run — otherwise failures
    // never reach the verdict (survivorship bias). But infra and model
    // failures are NOT the same: only an infra failure (init/load/timeout)
    // is retriable. A model failure (empty text, non-JSON, all-null) is
    // Nano's score and is FROZEN like any scored run.
    const errMsg = String(err && err.message ? err.message : err);
    const failureKind = /initializeDeviceModel|timed out|Could not load|Timed out reading|AppCheck probe failed|Cropped image is|over the 20 MB cap/.test(errMsg) ? "infra" : "model";
    const truthForFail = snapSet === "heldout" ? (state.heldoutTruth && state.heldoutTruth[snapEobId]) : state.groundTruth[snapEobId];
    if (snapEobId && truthForFail) {
      const truth = truthForFail;
      const failFields = FIELDS.filter(f => norm(truth[f], f) !== null);
      const failScore = { correct: 0, total: failFields.length, wrong: [...failFields], silent: [], silentTierA: 0, silentTierB: 0, tierA: { correct: 0, total: failFields.filter(f => TIER_A.includes(f)).length }, tierB: { correct: 0, total: failFields.filter(f => TIER_B.includes(f)).length }, nulls: { correct: 0, total: FIELDS.length - failFields.length }, categoryOk: false, vehicleOk: false, decisionOk: false, decisionCategory: null, failed: errMsg, failureKind };
      logTestRun("UNKNOWN", null, failScore, { topPct: +$("cropTop").value, heightPct: +$("cropHeight").value, cropped: $("cropToggle").checked }, { eob: snapEobId, set: snapSet, mode: isTestRun ? "ONLY_ON_DEVICE" : "PREFER_ON_DEVICE", initFailed, rawSource, downloadMs, wallMs: Math.round(performance.now() - t0), imageHash: null, attemptSource: state.currentAttemptSource, promptVersion: "triage-v3", failureKind });
    }
    clearVerdict("Triage failed — previous verdict cleared. " + (err && err.message ? err.message : err));
    state.currentParsed = null; state.currentDecision = null; // do not let Download export a stale decision after a failure
    setStatus("ERROR: " + (err && err.message ? err.message : err) + (snapEobId && truthForFail ? " — recorded as a 0/" + FIELDS.filter(f => norm(truthForFail[f], f) !== null).length + " test row. If Nano is unavailable on this machine, that is a test finding, not a failure of the app." : " — no test row (no ground truth for this EOB)."));
    $("sourceBadge").textContent = "Inference: ERROR"; $("sourceBadge").className = "badge err";
  } finally {
    setExperimentLock(false);
    const prog = $("triageProgress"); if (prog) { prog.value = 0; prog.classList.add("hidden"); }
    state.triageSeq++;
    console.log("[DenialDesk] Total time from Triage click: " + Math.round(performance.now() - t0) + "ms (includes model download on first run)");
  }
});
$("clearBtn").addEventListener("click", () => {
  state.currentParsed = null; state.currentDecision = null; state.verified = false;
  state.currentEobId = null; state.currentImageDataUrl = null; // the stale EOB is NOT triageable after Clear
  // Clear resets the APP, not the test evidence: testRuns persist (localStorage)
  // so a GO cannot be erased by clearing. Use "Reset Nano test" to wipe them.
  state.atRiskByEob = {}; state.atRiskTotal = 0; $("atRisk").textContent = "$0.00"; persistAtRisk();
  clearVerdict();
  $("deadlineBox").innerHTML = ""; $("paidInput").value = "0"; $("paidInput").disabled = false; setStep(1);
  $("cropTop").value = 34; $("cropHeight").value = 12; $("cropToggle").checked = true; updateCropBand();
  $("preview").src = ""; $("upload").value = ""; $("cropBox").classList.add("hidden"); state.currentSet = "seeded";
  const toastEl = $("toast"); if (toastEl) toastEl.textContent = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
  const cv = $("cropPreview"); if (cv) { const ctx = cv.getContext("2d"); if (ctx) ctx.clearRect(0, 0, cv.width, cv.height); cv.classList.add("hidden"); }
  $("phiNote").textContent = "Run a triage to see where the image was processed. “PHI never leaves this browser for triage” is shown only when the run was ON_DEVICE.";
  $("triageHint").textContent = "Pick an EOB above to unlock Triage.";
  $("triageBtn").disabled = true;
  ["verifyAmounts", "verifyCodes", "verifyDeadline"].forEach(id => { $(id).checked = false; });
  $("verifyExtra").checked = false; $("verifyExtraWrap").classList.add("hidden");
  if ($("consentCheck")) $("consentCheck").checked = false;
  $("selectedLabel").textContent = "No EOB selected yet.";
  renderTestLog(); // re-render from persisted runs — display and data never diverge
  $("rawOut").textContent = "—"; $("decisionOut").textContent = "—";
  document.querySelector("#fieldTable tbody").innerHTML = "<tr><td colspan='3'>No result yet.</td></tr>";
  $("amountCheck").textContent = "No amounts yet."; $("latency").textContent = "—";
  $("sourceBadge").textContent = "Inference: —"; $("sourceBadge").className = "badge neutral";
  $("phiBadge").textContent = "PHI status: not yet run"; $("phiBadge").className = "badge neutral";
  $("verifyBtn").disabled = true; $("appealBtn").disabled = true; $("appealOut").value = "";
  $("verifyStatus").textContent = "Not verified yet."; setStatus("Cleared.");
});
$("stopRunAllBtn").addEventListener("click", () => { state.runAllStop = true; setStatus("Stopping after the current run — the run in progress finishes first."); });
$("runAllBtn").addEventListener("click", async () => {
  if (state.experimentRunning) { setStatus("Another run is in progress — wait for it to finish."); return; }
  const ids = ["eob-2", "eob-1", "eob-3"]; // Demo A, B, C
  state.runAllStop = false;
  setExperimentLock(true); setStatus("Running all 3 demos in order…");
  try {
  for (let i = 0; i < ids.length; i++) {
    if (state.runAllStop) { setStatus("Stopped by the user after " + i + "/3 demos."); break; }
    $("runAllProgress").textContent = `Running demo ${i + 1}/3 (${ids[i]})…`;
    const beforeLoad = state.eobLoadSeq;
    document.querySelector(`button.eob-btn[data-eob="${ids[i]}"]`).click();
    const loaded = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000); // real completion signal, not a fixed 900ms
    if (!loaded) { setStatus("Aborted: timed out waiting for " + ids[i] + " to load (30s) — stopped, no score recorded for it. The in-flight load may still finish afterwards."); break; }
    if (!state.lastEobLoadOk) { setStatus("Aborted: could not load " + ids[i] + " — the next triage would have run on the wrong image."); break; }
    const beforeTriage = state.triageSeq;
    state.currentAttemptSource = "run-all";
    $("triageBtn").click();
    const triaged = await waitFor(() => state.triageSeq !== beforeTriage, 180000);
    state.currentAttemptSource = "manual";
    if (!triaged) { setStatus("Aborted: triage of " + ids[i] + " did not finish in 180s — stopped. The in-flight run may still log a row when it finishes."); break; }
    }
  $("runAllProgress").textContent = state.runAllStop ? "Stopped." : "All 3 demos done — see the score table above.";
  } finally { setExperimentLock(false); }
  setStep(5);
  document.querySelector("#nanotest").scrollIntoView({ behavior: "smooth" });
});
$("resetTestBtn").addEventListener("click", () => {
  if (!confirm("Reset the Nano test? This wipes all recorded test runs (they are also in localStorage). Export them first if you need the evidence.")) return;
  state.testRuns = []; try { localStorage.removeItem("denialdesk-test-runs"); } catch (e) {}
  document.querySelector("#testLogBody").innerHTML = "<tr><td colspan='6'>No test runs yet in this session. Triage a seeded demo EOB to score it here.</td></tr>";
  $("testSummary").textContent = "Total (seeded EOBs): — /30";
});
if ($("consentCheck")) $("consentCheck").addEventListener("change", () => {
  if (state.currentParsed && state.currentDecision) renderDecision(state.currentParsed, state.currentDecision);
  // Consent is a live condition, not a one-time box: unchecking it after a
  // bill-patient case was verified revokes the verification.
  if (state.verified && state.currentDecision && consentNeededFor(state.currentDecision) && !$("consentCheck").checked) {
    state.verified = false; $("appealBtn").disabled = true; $("verifyBtn").disabled = false;
    document.querySelectorAll("#fieldTable input[data-field]").forEach(inp => { inp.disabled = false; });
    $("paidInput").disabled = false;
    $("verifyStatus").textContent = "Consent revoked — the case is no longer verified. Confirm the signed agreement, then verify again.";
    checkVerify();
  }
});
export const HELDOUT_TRUTH_SHA256 = "7caf51c584a9480b6628315c0107742276816a7c831338f622f6f58b8069f2d6"; // sha256 of the canonical ~/workspace/denialdesk-test/heldout/ground-truth-heldout.json
async function sha256Hex(buf) {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
$("heldoutTruthFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const buf = await f.arrayBuffer();
    const hash = await sha256Hex(buf);
    if (hash !== HELDOUT_TRUTH_SHA256) throw new Error("SHA-256 mismatch — this is not the canonical sealed truth file (expected " + HELDOUT_TRUTH_SHA256.slice(0, 12) + "…, got " + hash.slice(0, 12) + "…). Use the file at ~/workspace/denialdesk-test/heldout/ground-truth-heldout.json, unmodified.");
    const j = JSON.parse(new TextDecoder().decode(buf));
    const map = {};
    (j.eobs || []).forEach(x => { map[x.id] = x; });
    if (Object.keys(map).length !== 10) throw new Error("expected 10 held-out EOBs, got " + Object.keys(map).length);
    for (const id of Object.keys(HELDOUT_FILES)) if (!map[id]) throw new Error("missing held-out EOB " + id);
    state.heldoutTruth = map; // memory only — never localStorage, never exported, never fetched
    $("heldoutTruthStatus").textContent = "Held-out truth loaded: 10 EOBs (sealed, SHA-256 verified — kept in memory only, never uploaded or exported). Triage held-out EOBs to score them.";
    renderHeldoutLog();
  } catch (err) { $("heldoutTruthStatus").textContent = "Could not load that truth file: " + (err && err.message ? err.message : err); }
});
$("stopHeldoutBtn").addEventListener("click", () => { state.runHeldoutStop = true; setStatus("Stopping after the current run — the run in progress finishes first."); });
$("runHeldoutBtn").addEventListener("click", async () => {
  if (state.experimentRunning) { setStatus("Another run is in progress — wait for it to finish."); return; }
  if (!state.heldoutTruth) { $("heldoutTruthStatus").textContent = "Load the sealed held-out truth file first — without it the runs cannot be scored."; return; }
  const ids = Object.keys(HELDOUT_FILES);
  state.runHeldoutStop = false;
  setExperimentLock(true); setStatus("Running all 10 held-out EOBs in order…");
  try {
  for (let i = 0; i < ids.length; i++) {
    if (state.runHeldoutStop) { setStatus("Stopped by the user after " + i + "/10 held-out EOBs."); break; }
    $("heldoutProgress").textContent = `Running held-out ${i + 1}/10 (${ids[i]})…`;
    const beforeLoad = state.eobLoadSeq;
    document.querySelector(`button.eob-btn[data-eob="${ids[i]}"][data-heldout="1"]`).click();
    const loaded = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000);
    if (!loaded) { setStatus("Aborted: timed out waiting for " + ids[i] + " to load (30s) — stopped, no score recorded for it."); break; }
    if (!state.lastEobLoadOk) { setStatus("Aborted: could not load " + ids[i] + " — the next triage would have run on the wrong image."); break; }
    const beforeTriage = state.triageSeq;
    state.currentAttemptSource = "run-heldout";
    $("triageBtn").click();
    const triaged = await waitFor(() => state.triageSeq !== beforeTriage, 180000);
    state.currentAttemptSource = "manual";
    if (!triaged) { setStatus("Aborted: triage of " + ids[i] + " did not finish in 180s — stopped. The in-flight run may still log a row when it finishes."); break; }
  }
  $("heldoutProgress").textContent = state.runHeldoutStop ? "Stopped." : "All 10 held-out EOBs done — see the score table above.";
  } finally { setExperimentLock(false); }
  document.querySelector("#heldout").scrollIntoView({ behavior: "smooth" });
});
$("exportHeldoutBtn").addEventListener("click", () => {
  // Strip the answer key: score.silent entries carry {field, expected, got}
  // and `expected` is a truth value. Export field + got only — never expected.
  const safeRuns = state.heldoutRuns.map(r => ({ ...r, score: { ...r.score, silent: (r.score.silent || []).map(s => ({ field: s.field, got: s.got })) }, attemptsList: (r.attemptsList || []).map(a => ({ ...a, score: { ...a.score, silent: (a.score.silent || []).map(s => ({ field: s.field, got: s.got })) } })) }));
  downloadBlob(new Blob([JSON.stringify({ app: "DenialDesk", appVersion: "round-5", promptVersion: "triage-v3", set: "held-out", runs: safeRuns, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent, goCriteria: "held-out GO: >=90% total, 100% ON_DEVICE, >=83% per EOB, vehicle correct on all 10, zero silent Tier A, <=1 money field wrong, on-device latency <60s, first run per EOB only. NOTE: ground truth is deliberately NOT included — it is sealed; silent entries export field + got only, never the expected value." }, null, 2)], { type: "application/json" }), "denialdesk-nano-test-heldout.json");
  toast("Held-out results exported (no truth included).");
});
$("resetHeldoutBtn").addEventListener("click", () => {
  if (!confirm("Reset the held-out test? This wipes all recorded held-out runs (they are also in localStorage). Export them first if you need the evidence.")) return;
  state.heldoutRuns = []; try { localStorage.removeItem("denialdesk-heldout-runs"); } catch (e) {}
  renderHeldoutLog();
});
/* ---- k=3 repeats, cloud baseline, no-crop ablation, appeal-letter eval ----
   Round 3 deferred work, wired in Round 4. Repeats and baseline/ablation
   never touch the frozen first-run scores: repeats append attempts, and
   baseline/ablation store in their own arrays. */
$("stopRepeatsBtn").addEventListener("click", () => { state.repeatsStop = true; setStatus("Stopping repeats after the current run — the run in progress finishes first."); });
$("runRepeatsBtn").addEventListener("click", async () => {
  if (!state.heldoutTruth) { $("repeatsSummary").textContent = "Load the sealed held-out truth file first — without it the repeats cannot be scored."; return; }
  if (state.experimentRunning) { setStatus("Another run is in progress — wait for it to finish or stop it first."); return; }
  state.repeatsStop = false;
  setExperimentLock(true); state.currentAttemptSource = "repeats";
  const body = $("repeatsBody"); if (body) body.innerHTML = "";
  try {
    for (const id of Object.keys(HELDOUT_FILES)) {
      if (state.repeatsStop) { $("repeatsSummary").textContent += " Stopped by the user."; break; }
      $("repeatsSummary").textContent = `Repeats: ${id} — running 3 attempts…`;
      for (let k = 0; k < 3; k++) {
        if (state.repeatsStop) break;
        const beforeLoad = state.eobLoadSeq;
        document.querySelector(`button.eob-btn[data-eob="${id}"][data-heldout="1"]`).click();
        const loaded = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000);
        if (!loaded || !state.lastEobLoadOk) break;
        const beforeTriage = state.triageSeq;
        $("triageBtn").click();
        await waitFor(() => state.triageSeq !== beforeTriage, 180000);
      }
      // One row per EOB, as it finishes — not a single line at the end.
      // Agreement is CONSENSUS (the modal attempt signature), not agreement
      // with the first attempt, and the denominator is the attempts that
      // actually ran — a failed load is not a 3rd attempt.
      const r = state.heldoutRuns.find(x => x.eob === id);
      if (r && body) {
        const attempts = [r.score, ...((r.attemptsList || []).map(a => a.score))].slice(-3);
        const sigs = attempts.map(s => s.correct + "/" + s.total + ":" + (s.wrong || []).join(","));
        const counts = {}; sigs.forEach(s => { counts[s] = (counts[s] || 0) + 1; });
        const agree = Math.max(...Object.values(counts));
        const worst = Math.min(...attempts.map(s => s.correct));
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${id}</td><td>${attempts.map(s => s.correct + "/" + s.total).join(", ")}</td><td>${agree}/${attempts.length} agree</td><td>${worst}/${attempts[0].total}</td>`;
        body.appendChild(tr);
      }
    }
    $("repeatsSummary").textContent = "k=3 repeats — consensus agreement per EOB in the table above (graded score stays the FIRST attempt): repeats measure variance only.";
  } finally { setExperimentLock(false); state.currentAttemptSource = "manual"; $("runRepeatsBtn").disabled = false; }
});
$("stopBaselineBtn").addEventListener("click", () => { state.baselineStop = true; setStatus("Stopping the cloud baseline after the current run."); });
$("baselineBtn").addEventListener("click", async () => {
  if (!state.heldoutTruth) { $("baselineOut").textContent = "Load the sealed held-out truth file first — without it the baseline cannot be scored."; return; }
  if (state.experimentRunning) { setStatus("Another run is in progress — wait for it to finish or stop it first."); return; }
  state.baselineStop = false;
  setExperimentLock(true); state.currentAttemptSource = "baseline";
  const savedParsed = state.currentParsed, savedDecision = state.currentDecision;
  state.baselineRuns = [];
  try {
    const model = await getCloudTriageModel();
    for (const id of Object.keys(HELDOUT_FILES)) {
      if (state.baselineStop) break;
      $("baselineOut").textContent = `Cloud baseline: running ${id}…`;
      const beforeLoad = state.eobLoadSeq;
      document.querySelector(`button.eob-btn[data-eob="${id}"][data-heldout="1"]`).click();
      const loaded = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000);
      if (!loaded || !state.lastEobLoadOk) { state.baselineRuns.push({ eob: id, score: { correct: 0, total: 0, wrong: [], failed: "could not load image" } }); renderBaseline(); continue; }
      try {
        const dataUrl = await cropImage(state.currentImageDataUrl);
        const { parsed, latencyMs, source, imageHash } = await runModelOnce(model, dataUrl);
        state.currentParsed = parsed; state.currentDecision = decide(parsed);
        const score = scoreVsTruth(parsed, state.heldoutTruth[id]);
        state.baselineRuns.push({ eob: id, source, latencyMs, score, imageHash, at: new Date().toISOString() });
      } catch (err) {
        const truth = state.heldoutTruth[id];
        const failFields = FIELDS.filter(f => norm(truth[f], f) !== null);
        state.baselineRuns.push({ eob: id, source: "UNKNOWN", latencyMs: null, score: { correct: 0, total: failFields.length, wrong: [...failFields], silent: [], silentTierA: 0, vehicleOk: false, failed: String(err && err.message ? err.message : err) }, at: new Date().toISOString() });
      }
      renderBaseline();
    }
    try { localStorage.setItem("denialdesk-baseline-runs", JSON.stringify(state.baselineRuns)); } catch (e) {}
  } finally {
    state.currentParsed = savedParsed; state.currentDecision = savedDecision;
    setExperimentLock(false); state.currentAttemptSource = "manual";
    $("baselineBtn").disabled = false;
    renderBaseline();
  }
});
$("stopAblationBtn").addEventListener("click", () => { state.ablationStop = true; setStatus("Stopping the no-crop ablation after the current run."); });
$("ablationBtn").addEventListener("click", async () => {
  if (!state.heldoutTruth) { $("ablationOut").textContent = "Load the sealed held-out truth file first — without it the ablation cannot be scored."; return; }
  if (state.experimentRunning) { setStatus("Another run is in progress — wait for it to finish or stop it first."); return; }
  state.ablationStop = false;
  setExperimentLock(true); state.currentAttemptSource = "ablation";
  const savedParsed = state.currentParsed, savedDecision = state.currentDecision;
  const wasCropped = $("cropToggle").checked;
  $("cropToggle").checked = false;
  state.ablationRuns = [];
  try {
    const { nanoModel: model } = await getModels(true); // same ONLY_ON_DEVICE model — the crop is the only variable
    // Initialise the device model BEFORE the loop: the old code never called
    // initializeDeviceModel here, so a cold cache threw — or the download
    // landed inside runModelOnce's latency, making ablation latency
    // incomparable with triage latency (where download is excluded).
    const init = await initDeviceModel(model, showProgress);
    if (init.failed) throw new Error("initializeDeviceModel failed — Nano is unavailable on this machine (see console). Ablation stopped, no runs logged.");
    for (const id of Object.keys(HELDOUT_FILES)) {
      if (state.ablationStop) break;
      $("ablationOut").textContent = `No-crop ablation: running ${id}…`;
      const beforeLoad = state.eobLoadSeq;
      document.querySelector(`button.eob-btn[data-eob="${id}"][data-heldout="1"]`).click();
      const loaded = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000);
      if (!loaded || !state.lastEobLoadOk) { state.ablationRuns.push({ eob: id, score: { correct: 0, total: 0, wrong: [], failed: "could not load image" } }); renderAblation(); continue; }
      try {
        const { parsed, latencyMs, source, imageHash } = await runModelOnce(model, state.currentImageDataUrl); // full image, no crop
        state.currentParsed = parsed; state.currentDecision = decide(parsed);
        const score = scoreVsTruth(parsed, state.heldoutTruth[id]);
        state.ablationRuns.push({ eob: id, source, latencyMs, score, imageHash, at: new Date().toISOString() });
      } catch (err) {
        const truth = state.heldoutTruth[id];
        const failFields = FIELDS.filter(f => norm(truth[f], f) !== null);
        state.ablationRuns.push({ eob: id, source: "UNKNOWN", latencyMs: null, score: { correct: 0, total: failFields.length, wrong: [...failFields], silent: [], silentTierA: 0, vehicleOk: false, failed: String(err && err.message ? err.message : err) }, at: new Date().toISOString() });
      }
      renderAblation();
    }
    try { localStorage.setItem("denialdesk-ablation-runs", JSON.stringify(state.ablationRuns)); } catch (e) {}
  } catch (e) { $("ablationOut").textContent = "No-crop ablation failed: " + (e && e.message ? e.message : e); }
  finally {
    $("cropToggle").checked = wasCropped; updateCropBand();
    state.currentParsed = savedParsed; state.currentDecision = savedDecision;
    setExperimentLock(false); state.currentAttemptSource = "manual";
    $("ablationBtn").disabled = false;
    renderAblation();
  }
});
/* ---- Human verification ---- */
["verifyAmounts", "verifyCodes", "verifyDeadline", "verifyExtra", "prMixedOverride"].forEach(id => $(id).addEventListener("change", checkVerify));
$("verifyBtn").addEventListener("click", () => {
  if (!($("verifyAmounts").checked && $("verifyCodes").checked && $("verifyDeadline").checked)) { $("verifyStatus").textContent = "Tick all three verification checkboxes first — amounts, codes, and deadline."; return; }
  if (!state.amountOk) { $("verifyStatus").textContent = "Amounts do not reconcile — fix them in the table above before verifying."; return; }
  if (state.currentDecision && !consentOkFor(state.currentDecision, $("consentCheck") ? $("consentCheck").checked : false)) { $("verifyStatus").textContent = "This is a PR-96 / PR-119 bill-patient case and consent is unconfirmed — confirm the signed pre-treatment agreement first."; return; }
  if (state.currentDecision && state.currentParsed && (state.currentDecision.appealEligible === true || state.currentDecision.disposition === "appeal" || state.currentDecision.disposition === "conditional-appeal")) {
    const dl = deadlineFor(state.currentParsed.payer, state.currentDecision);
    if (dl.days && !state.currentParsed.notice_date) { $("verifyStatus").textContent = "The deadline is " + dl.days + " days but no notice date is entered — enter the EOB notice date (header, outside the crop) in the field table first."; return; }
  }
  // Defence in depth for the checkVerify gates (the button is disabled while
  // a gate holds, but the handler must not trust that alone).
  if (state.prMixedActive && !$("prMixedOverride").checked) { $("verifyStatus").textContent = "Patient Resp. exceeds denied by $" + state.prMixedExcess.toFixed(2) + " — confirm the extra is a second PR reason on this line (Step 4 checkbox) before verifying."; return; }
  if (state.currentDecision && state.currentParsed && ["appeal", "conditional-appeal", "corrected-claim"].includes(state.currentDecision.disposition)) {
    const ex = deadlineExpired(state.currentParsed, state.currentDecision);
    if (ex.expired) { $("verifyStatus").textContent = "The " + ex.vehicle + " window closed on " + ex.deadlineISO + " — this filing is already untimely. Do not verify it for appeal / resubmission; check a late-appeal / good-cause path with the payer, or write off."; return; }
  }
  if (state.currentDecision && state.currentDecision.extraCheck && !$("verifyExtra").checked) { $("verifyStatus").textContent = "This case needs one more check first: " + state.currentDecision.extraCheck; return; }
  const edited = editedParsed();
  state.currentParsed = edited;
  state.currentDecision = decide(edited);
  renderDecision(edited, state.currentDecision);
  const ok = runAmountCheck(edited);
  if (!ok) { $("verifyStatus").textContent = "Amounts still do not reconcile — fix them in the table before verifying."; return; }
  state.verified = true; setStep(6);
  // Lock the fields: post-verify edits must not silently change a verified denial.
  document.querySelectorAll("#fieldTable input[data-field]").forEach(inp => { inp.disabled = true; });
  $("paidInput").disabled = true;
  // Recalculate recoverable from the VERIFIED decision/digits, not the triage snapshot.
  if (state.currentDecision.resubmittable === true && state.currentEobId) { state.atRiskByEob[state.currentEobId] = recoverableAmount(edited, state.currentDecision); state.atRiskTotal = Object.values(state.atRiskByEob).reduce((s, v) => s + v, 0); $("atRisk").textContent = money(state.atRiskTotal); persistAtRisk(); }
  $("verifyStatus").textContent = "Verified & locked at " + new Date().toLocaleTimeString() + ". Appeal draft is now unlocked where the decision allows it.";
  if (state.currentDecision.appealEligible === false) {
    $("appealBtn").disabled = true;
    $("appealOut").value = "No appeal draft — this needs a corrected claim / resubmission, not an appeal letter. Deterministic decision: " + state.currentDecision.action;
  } else if (state.currentDecision.resubmittable === false) {
    $("appealBtn").disabled = true;
    $("appealOut").value = "No appeal draft — deterministic decision: " + state.currentDecision.action;
  } else {
    $("appealBtn").disabled = false;
  }
});
$("appealBtn").addEventListener("click", draftAppeal);
$("saveAppealEvalBtn").addEventListener("click", saveAppealEval);

/* ---- Init: runs once at module load (module scripts are deferred, so the DOM is ready) ---- */
preflight();
if (state.testRuns.length) { try { renderTestLog(); } catch (e) { console.warn("[DenialDesk] could not restore persisted test runs:", e); } }
if (state.atRiskTotal) $("atRisk").textContent = money(state.atRiskTotal);
renderAppealEvals(); renderBaseline(); renderAblation(); renderCaseChips();
if (state.heldoutRuns.length) { try { renderHeldoutLog(); } catch (e) { console.warn("[DenialDesk] could not restore held-out runs:", e); } }
