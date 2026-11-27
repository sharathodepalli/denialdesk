/* DenialDesk — DOM / rendering layer.
   Owns every DOM touch: helpers ($, setStatus, money, toast, downloadBlob,
   showProgress), crop, the per-field table, the verdict card, the amount
   check rendering, verify gating, and the test/baseline/ablation/appeal-eval
   logs. It imports pure logic from deterministic.js / scoring.js and reads
   shared state from state.js. It has NO top-level DOM side effects — the
   event wiring lives in app.js — so it can be imported in Node tests
   against a document stub. */
import { state, HELDOUT_FILES, persistTestRuns, persistHeldoutRuns } from "./state.js";
import { CLOUD_MODEL } from "./config.js";
import { deadlineFor, deadlineExpired, _normDate, consentNeededFor, consentOkFor, amountCheckPure } from "./deterministic.js";
import { FIELDS, computeVerdict, HELDOUT_CFG, rowVerdict, scoreVsTruth, waitFor } from "./scoring.js";

export const $ = id => document.getElementById(id);
export const setStatus = t => { $("status").textContent = "Status: " + t; };
export const money = n => (typeof n === "number" && isFinite(n)) ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
export function toast(msg) { const el = $("toast"); if (!el) return; el.textContent = ""; requestAnimationFrame(() => { el.textContent = msg; }); }
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Progress bar + status line for model calls. The triage handler used to
// define this locally; initDeviceModel (firebase.js) now takes it as a
// callback, which is what makes the device-init progress work at all.
export function showProgress(pct, msg) {
  const progress = $("triageProgress");
  if (progress) { progress.classList.remove("hidden"); progress.value = pct; }
  const pt = $("triageProgressText"); if (pt) pt.textContent = msg;
  setStatus(msg);
}
export function updateCropBand() {
  const top = +$("cropTop").value, h = +$("cropHeight").value;
  $("topVal").textContent = top; $("heightVal").textContent = h;
  const band = $("cropBand");
  if (band) { band.setAttribute("aria-valuenow", String(top)); band.setAttribute("aria-valuetext", `Crop starts at ${top}% of the image, height ${h}%`); }
  $("cropBand").style.top = top + "%"; $("cropBand").style.height = h + "%";
  renderCropPreview();
}
export function renderCropPreview() {
  const cv = $("cropPreview"); if (!cv || !state.currentImageDataUrl) return;
  const img = new Image();
  let done = false;
  const timer = setTimeout(() => { if (!done) { done = true; cv.classList.add("hidden"); setStatus("Could not render the crop preview — the image data is unreadable. Re-upload the EOB as a PNG/JPEG."); } }, 10000);
  img.onerror = () => { if (done) return; done = true; clearTimeout(timer); cv.classList.add("hidden"); setStatus("Could not render the crop preview — the image data is unreadable. Re-upload the EOB as a PNG/JPEG."); };
  img.onload = () => {
    if (done) return; done = true; clearTimeout(timer);
    const top = +$("cropTop").value / 100, h = +$("cropHeight").value / 100;
    const y0 = Math.floor(img.height * top), y1 = Math.floor(img.height * Math.min(1, top + h));
    cv.width = img.width; cv.height = Math.max(1, y1 - y0);
    cv.getContext("2d").drawImage(img, 0, -y0);
    cv.classList.remove("hidden");
  };
  img.src = state.currentImageDataUrl;
}
export function cropImage(dataUrl) {
  if (!$("cropToggle").checked) return Promise.resolve(dataUrl);
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error("Image decode timed out (15s) — the image may be corrupt")), 15000);
    img.onerror = () => { clearTimeout(timer); reject(new Error("Could not decode the image — corrupt or unsupported file")); };
    img.onload = () => { clearTimeout(timer);
      const top = +$("cropTop").value / 100, h = +$("cropHeight").value / 100;
      const y0 = Math.floor(img.height * top), y1 = Math.floor(img.height * Math.min(1, top + h));
      const maxW = 1200, scale = img.width > maxW ? maxW / img.width : 1;
      const c = document.createElement("canvas"); c.width = Math.round(img.width * scale); c.height = Math.max(1, Math.round((y1 - y0) * scale));
      c.getContext("2d").drawImage(img, 0, -y0 * scale, c.width, Math.round(img.height * scale));
      const out = c.toDataURL("image/png");
      if (out.length > 20 * 1024 * 1024) { resolve(c.toDataURL("image/jpeg", 0.85)); } else resolve(out);
    };
    img.src = dataUrl;
  });
}
export const FIELD_LABELS = { payer: "Payer", carc_code: "CARC code", group_code: "Group (CO / PR)", rarc: "RARC(s)", cdt: "CDT code", tooth: "Tooth", billed: "Billed ($)", allowed: "Allowed ($)", denied: "Denied ($)", patient_resp: "Patient Resp. ($)", date_of_service: "Date of service", units: "Units", claim_no: "Claim no.", notice_date: "Notice date", primary_payer: "Primary payer", contracted_rate: "Contracted rate ($)" };
export const MONEY_FIELDS = ["billed", "allowed", "denied", "patient_resp", "contracted_rate"];
export function renderFields(parsed) {
  const tbody = document.querySelector("#fieldTable tbody"); tbody.innerHTML = "";
  for (const f of FIELDS) {
    const tr = document.createElement("tr");
    const val = parsed ? (parsed[f] ?? "") : "";
    const transcribed = parsed ? (parsed[f] === null || parsed[f] === undefined ? "— not read —" : JSON.stringify(parsed[f])) : "—";
    tr.innerHTML = `<td>${FIELD_LABELS[f] || f}</td><td>${transcribed}</td><td><input type="text" data-field="${f}" ${MONEY_FIELDS.includes(f) ? 'inputmode="decimal" ' : ""}value="${val === null ? "" : (Array.isArray(val) ? val.join(", ") : val)}"></td>`;
    tbody.appendChild(tr);
  }
  for (const f of ["claim_no", "notice_date", "primary_payer", "contracted_rate"]) {
    const tr = document.createElement("tr");
    const val = parsed ? (parsed[f] ?? "") : "";
    const transcribed = parsed ? (parsed[f] === null || parsed[f] === undefined ? "— not read —" : JSON.stringify(parsed[f])) : "—";
    const hint = f === "contracted_rate" ? " (CO-45 only — enter from the fee schedule; NOT scored, decides underpayment)" : " (not scored — header, outside the crop)";
    tr.innerHTML = `<td>${FIELD_LABELS[f] || f} <span class="small">${hint}</span></td><td>${transcribed}</td><td><input type="text" data-field="${f}" ${MONEY_FIELDS.includes(f) ? 'inputmode="decimal" ' : ""}value="${val === null ? "" : val}"></td>`;
    tbody.appendChild(tr);
  }
}
export function editedParsed() {
  const out = { ...(state.currentParsed || {}) };
  document.querySelectorAll("#fieldTable input[data-field]").forEach(inp => {
    const f = inp.dataset.field; const raw = inp.value.trim();
    if (raw === "") { out[f] = null; return; }
    if (["billed", "allowed", "denied", "patient_resp", "contracted_rate"].includes(f)) { const n = Number(raw.replace(/[$,]/g, "")); out[f] = isFinite(n) ? n : null; }
    else if (f === "units") { const n = Number(raw); out[f] = isFinite(n) ? n : null; }
    else if (f === "rarc") { out[f] = raw.split(/[,;\s]+/).filter(Boolean); }
    else out[f] = raw;
  });
  return out;
}
export function runAmountCheck(parsed, paidOverride) {
  const paid = paidOverride !== undefined ? paidOverride : (Number($("paidInput").value) || 0);
  // Do NOT coerce with Number(): Number(null) === 0, which made an unreadable
  // image reconcile as $0 = $0 + $0. Null stays null and amountCheckPure fails.
  const moneyOrNull = v => (v === null || v === undefined || v === "" ? null : Number(v));
  if (parsed.units !== null && parsed.units !== undefined && Number(parsed.units) < 1) { $("amountCheck").innerHTML = `<span class="fail">✗ Amounts do not reconcile — check the digits below against the EOB.</span> Units is ${parsed.units} — a line cannot have fewer than 1 unit, so the transcription is wrong somewhere.`; state.amountOk = false; setPrMixed(false, 0); checkVerify(); return false; }
  const r = amountCheckPure(moneyOrNull(parsed.billed), moneyOrNull(parsed.allowed), moneyOrNull(parsed.denied), paid, String(parsed.group_code || "").toUpperCase(), parsed.patient_resp === undefined || parsed.patient_resp === null ? null : Number(parsed.patient_resp));
  if (!r.ok) { $("amountCheck").innerHTML = `<span class="fail">✗ Amounts do not reconcile — check the digits below against the EOB.</span> ${r.reason}. Correct a digit in the table above; if the digits look right, the crop may be on the wrong line — re-triage with a tighter crop.`; state.amountOk = false; setPrMixed(false, 0); checkVerify(); return false; }
  $("amountCheck").innerHTML = `<span class="pass">✓ Amounts reconcile.</span> Billed ${money(Number(parsed.billed))} = Allowed ${money(Number(parsed.allowed))} + Denied ${money(Number(parsed.denied))}${r.adjustment > 0.01 ? " + adjustment " + money(r.adjustment) : ""}; paid ${money(paid)} ≤ allowed. ${r.note || ""}`;
  if (r.prMixed) setPrMixed(true, r.prExcess); else setPrMixed(false, 0);
  state.amountOk = true; checkVerify(); return true;
}
export function setPrMixed(active, excess) {
  state.prMixedActive = active; state.prMixedExcess = excess || 0;
  const wrap = $("prMixedWrap");
  if (wrap) wrap.classList.toggle("hidden", !active);
  const cb = $("prMixedOverride"); if (cb) cb.checked = false;
  const txt = $("prMixedText");
  if (txt && active) txt.textContent = `Patient Resp. is $${state.prMixedExcess.toFixed(2)} more than denied — I checked the EOB: the extra is a second patient-responsibility reason on this line (e.g. copay on top of the over-max amount), not a transcription error.`;
}
export function reScoreVehicle(edited) {
  if (state.currentSet !== "heldout" || !state.heldoutTruth || !state.currentEobId) return;
  const truth = state.heldoutTruth[state.currentEobId];
  if (!truth || truth.carc_code !== "CO-45") return;
  if (typeof edited.contracted_rate !== "number") return;
  const run = state.heldoutRuns.find(r => r.eob === state.currentEobId);
  if (!run || !run.score) return;
  const s = scoreVsTruth(edited, truth);
  if (!s) return;
  run.score.vehicleOk = s.vehicleOk;
  run.score.vehicleDeferred = s.vehicleDeferred;
  run.score.decisionCategory = s.decisionCategory;
  persistHeldoutRuns();
  renderHeldoutLog();
  setStatus("Vehicle re-checked for " + state.currentEobId + ": " + (s.vehicleOk === true ? "correct" : s.vehicleOk === null ? "still deferred" : "wrong") + " (contracted rate entered).");
}
export function setStep(n) { document.querySelectorAll("#stepper span").forEach(s => { const v = +s.dataset.step; s.className = v < n ? "done" : v === n ? "active" : ""; if (v === n) s.setAttribute("aria-current", "step"); else s.removeAttribute("aria-current"); }); }
export const DISPOSITION_VERB = { "write-off": "Write off", "bill-patient": "Bill the patient", "corrected-claim": "File a corrected claim", "new-claim": "File a new claim", "pending": "Wait — pending with medical plan", "appeal": "Appeal", "conditional-appeal": "Check first — do not appeal yet", "manual-review": "Hold for manual review" };
export function renderDecision(parsed, decision) {
  const dl = deadlineFor(parsed.payer, decision);
  // Expiry is computed here, not inside the verdict-card block below: the
  // deadline box at the end of this function uses it too, and a const
  // declared inside that block would be out of scope here (the Round 3
  // `dl` ReferenceError, same class of bug).
  const ex = deadlineExpired(parsed, decision);
  $("decisionOut").textContent = JSON.stringify(decision, null, 2);
  const wrap = $("verifyExtraWrap");
  if (decision.extraCheck) { wrap.classList.remove("hidden"); $("verifyExtraText").textContent = decision.extraCheck; } else { wrap.classList.add("hidden"); $("verifyExtra").checked = false; }
  setStep(4); // amounts step is active now; Step 5 unlocks only after the amount check passes
  const verdict = $("verdictCard");
  if (verdict) {
    // Verdict hierarchy (biller-readable in <5s): action + amount first, identity
    // on one readable line, warnings and evidence as collapsible detail.
    let verb = DISPOSITION_VERB[decision.disposition] || "Decide";
    const identity = `${parsed.payer || "?"} · ${parsed.cdt || "?"}${parsed.tooth ? " · tooth " + parsed.tooth : ""} · denied ${money(Number(parsed.denied))}${parsed.claim_no ? " · claim " + parsed.claim_no : ""}${parsed.date_of_service ? " · DOS " + parsed.date_of_service : ""}`;
    const consentNeeded = consentNeededFor(decision);
    const consentOk = consentOkFor(decision, $("consentCheck") ? $("consentCheck").checked : false);
    // The verdict refuses to say "bill the patient" until consent is
    // confirmed — the old headline printed it with only a warning below.
    if (consentNeeded && !consentOk) verb = "Bill the patient — consent unconfirmed, do not bill yet";
    const warns = (decision.warnings || []).map(w => `<li>${w}</li>`).join("");
    const evidence = (decision.evidence || []).map(e => `<li>${e}</li>`).join("");
    // Safety warnings are VISIBLE, above the action — a coordinator who never
    // opens a <details> must still see "decision refused" / "unknown CARC" /
    // "N37 inconsistency". Only the evidence list stays collapsed.
    const src = state.lastSource || "—";
    const firstSentence = decision.action.split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
    const restOfAction = decision.action.slice(firstSentence.length).trim();
    const dlLine = dl.days ? `Deadline: ${dl.days} days from ${dl.anchor} (${dl.vehicle}) — verify in the payer portal.` : `Deadline: unknown — check the payer portal (no verified window for this payer).`;
    // Expiry (Round 5 RCM #11): an already-closed filing window is a visible
    // danger on the verdict, not just a verify lock — a coordinator who never
    // opens Step 5 must still see it. Shown only for filing dispositions.
    const expiryWarn = (ex.expired && ["appeal", "conditional-appeal", "corrected-claim"].includes(decision.disposition))
      ? `<p class="danger"><strong>⚠ Already untimely</strong> — the ${ex.vehicle} window closed on ${ex.deadlineISO} (${ex.anchorISO} + ${ex.days} days). Do not file on this clock — check a late-appeal / good-cause path with the payer, or write off.</p>` : "";
    const consentWrap = $("consentWrap");
    if (consentWrap) consentWrap.classList.toggle("hidden", !consentNeeded);
    verdict.innerHTML = `<strong>${verb} ${money(Number(parsed.denied))}</strong> — ${decision.category} (${decision.key}) <span class="badge ${src === "ON_DEVICE" ? "on" : src === "IN_CLOUD" ? "cloud" : "neutral"}">Inference: ${src}</span>${decision.override ? `<br><span>${decision.override}</span>` : ""}<br><span>${identity}</span><br><span>${dlLine}</span>${expiryWarn}${warns ? `<p class="danger"><strong>⚠ Check before acting:</strong></p><ul class="danger">${warns}</ul>` : ""}<br><span>${firstSentence}</span>${consentNeeded && !consentOk ? `<p class="danger"><strong>⚠ Consent unconfirmed</strong> — do not bill the patient until the signed pre-treatment agreement is confirmed (Step 5).</p>` : ""}${restOfAction ? `<details><summary>Full action — the rest of the detail</summary><p>${restOfAction}</p></details>` : ""}${evidence ? `<details><summary>Evidence to gather (${decision.evidence.length})</summary><ul>${evidence}</ul></details>` : ""}`;
    verdict.className = "card " + (decision.disposition === "manual-review" ? "danger" : decision.resubmittable === true ? "ok" : decision.resubmittable === "conditional" ? "warn" : "danger");
  }
  $("decisionOut").textContent = JSON.stringify({ carc: decision.key, category: decision.category, resubmittable: decision.resubmittable, appealEligible: decision.appealEligible, disposition: decision.disposition, action: decision.action, evidence: decision.evidence, deadline: dl, warnings: decision.warnings }, null, 2);
  // A calendar date is rendered ONLY when the correct anchor was actually
  // extracted: notice date for appeals / corrected claims, DOS for timely
  // filing. The notice date lives in the EOB header, outside the cropped
  // line — without it, there is no calendar date, only the window in days.
  const anchorDate = dl.vehicle === "timelyFiling" ? (parsed.date_of_service || null) : (parsed.notice_date || null);
  let cal = "";
  if (dl.days && anchorDate) {
    const iso = _normDate(String(anchorDate));
    const d = new Date(iso + "T00:00:00");
    if (!isNaN(d)) { d.setDate(d.getDate() + dl.days); cal = ` — calendar date <b>${d.toLocaleDateString()}</b> (${dl.anchor} ${iso} + ${dl.days} days, per the hand-built table — verify in the payer portal)`; }
  }
  $("deadlineBox").innerHTML = dl.days
    ? `<p><b>Deadline:</b> ${dl.days} days from the ${dl.anchor} for ${dl.payer}${cal || " — no calendar date: the " + dl.anchor + " was not extracted (it is in the EOB header, outside the cropped line)"}. <i>${dl.note}</i> Check the payer portal for the exact window.${ex.expired ? ` <b>This window has already closed (deadline was ${ex.deadlineISO}).</b>` : ""}</p>`
    : `<p><b>Deadline:</b> unknown — ${dl.note}</p>`;
}
export function clearVerdict(note) {
  state.lastSource = null; state.amountOk = false; setPrMixed(false, 0);
  const v = $("verdictCard");
  if (v) { v.innerHTML = "<strong>No verdict yet.</strong> " + (note || "Triage an EOB and the plain-English decision appears here."); v.className = "card"; }
  $("rawOut").textContent = "—"; $("decisionOut").textContent = "—";
  document.querySelector("#fieldTable tbody").innerHTML = "<tr><td colspan='3'>No result yet.</td></tr>";
  $("amountCheck").textContent = "No amounts yet.";
  $("deadlineBox").innerHTML = "";
}
export function renderCaseChips() {
  const wrap = $("caseChips"); if (!wrap) return;
  const demoLabels = { "eob-2": "Demo A", "eob-1": "Demo B", "eob-3": "Demo C" }; // eob-2 is Demo A, eob-1 is Demo B — matches the Step 1 buttons
  const chips = [];
  for (const id of ["eob-1", "eob-2", "eob-3"]) {
    const run = state.testRuns.find(r => r.eob === id);
    chips.push({ id, label: demoLabels[id], status: run ? (run.source || "failed") : "not-run", heldout: false });
  }
  for (const id of Object.keys(HELDOUT_FILES)) {
    const run = state.heldoutRuns.find(r => r.eob === id);
    chips.push({ id, label: "H" + id.slice(2), status: run ? (run.source || "failed") : "not-run", heldout: true });
  }
  wrap.innerHTML = chips.map(c => `<button class="chip" data-eob="${c.id}" data-heldout="${c.heldout ? 1 : 0}" data-status="${c.status}" aria-label="${c.label}, ${c.status === "not-run" ? "not run yet" : c.status}">${c.label} <span class="dot" aria-hidden="true"></span></button>`).join("");
  wrap.querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => {
    // Real EOB buttons carry class .eob-btn; chips do not. The old selector
    // matched the chip itself for held-out (chips precede the held-out
    // buttons in document order) and recursed until RangeError.
    const target = document.querySelector(`button.eob-btn[data-eob="${b.dataset.eob}"]${b.dataset.heldout === "1" ? '[data-heldout="1"]' : ':not([data-heldout])'}`);
    if (target && !target.classList.contains("chip")) target.click();
  }));
}
export function logHeldoutRun(source, latencyMs, score, cropInfo, meta = {}) {
  const eobId = meta.eob || state.currentEobId;
  if (!eobId || !score) return;
  const run = { eob: eobId, source, latencyMs, score, crop: cropInfo, at: new Date().toISOString(), attempts: 1, schemaVersion: "r3-12field", promptVersion: meta.promptVersion || "triage-v3", attemptSource: meta.attemptSource || "manual", mode: meta.mode || null, initFailed: !!meta.initFailed, rawSource: meta.rawSource || null, downloadMs: meta.downloadMs ?? null, generateMs: meta.generateMs ?? null, wallMs: meta.wallMs ?? null, imageHash: meta.imageHash || null };
  const idx = state.heldoutRuns.findIndex(r => r.eob === eobId);
  if (idx >= 0) {
    const existing = state.heldoutRuns[idx];
    // Only an INFRA failure is retriable. A model failure (garbage output)
    // is Nano's score and stays frozen — replacing it would be survivorship bias.
    if (existing.score && existing.score.failed && existing.score.failureKind === "infra") {
      run.attemptsList = [{ source: existing.source, latencyMs: existing.latencyMs, score: existing.score, at: existing.at, attemptSource: existing.attemptSource || "manual", replaced: true }];
      state.heldoutRuns[idx] = run;
    }
    else { existing.attempts = (existing.attempts || 1) + 1; existing.lastAttemptAt = new Date().toISOString(); existing.attemptsList = [...(existing.attemptsList || []), { source, latencyMs, score, at: new Date().toISOString(), mode: meta.mode || null, initFailed: !!meta.initFailed, attemptSource: meta.attemptSource || "manual" }].slice(-10); }
  } else state.heldoutRuns.push(run);
  persistHeldoutRuns();
  renderHeldoutLog();
}
export function renderHeldoutLog() {
  const body = $("heldoutLogBody"); if (!body) return; body.innerHTML = "";
  state.heldoutRuns.forEach(r => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${r.eob}</td><td>${r.source}</td><td>${r.latencyMs == null ? "—" : r.latencyMs + " ms"}</td><td>${r.score.correct}/${r.score.total}</td><td>${r.score.wrong.join(", ") || "none"}${r.score.silent.length ? " — SILENT: " + r.score.silent.map(s => s.field + " " + s.expected + "→" + s.got).join("; ") : ""}${r.score.vehicleOk === false ? " — VEHICLE WRONG" : ""}${r.score.vehicleDeferred ? " — VEHICLE DEFERRED (needs contracted rate)" : ""}${r.attempts > 1 ? ` (${r.attempts} attempts)` : ""}${r.score.failed ? ` <button type="button" data-retry="${r.eob}" data-heldout="1">Retry (infra failure only)</button>` : ""}</td><td>${rowVerdict(r)}</td>`;
    body.appendChild(tr);
  });
  body.querySelectorAll("[data-retry]").forEach(b => b.addEventListener("click", async () => {
    const target = document.querySelector(`button.eob-btn[data-eob="${b.dataset.retry}"][data-heldout="1"]`);
    if (!target) return;
    const beforeLoad = state.eobLoadSeq;
    target.click();
    const ok = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000);
    if (!ok || !state.lastEobLoadOk) { setStatus("Retry aborted: could not load " + b.dataset.retry + " — the triage would have run on the wrong image."); return; }
    $("triageBtn").click();
  }));
  renderCaseChips();
  const v = computeVerdict(state.heldoutRuns, HELDOUT_CFG);
  const total = state.heldoutRuns.reduce((s, r) => s + r.score.correct, 0);
  const scored = state.heldoutRuns.reduce((s, r) => s + r.score.total, 0);
  const onDevice = state.heldoutRuns.filter(r => r.source === "ON_DEVICE");
  $("heldoutSummary").textContent = `Total (held-out, first run each): ${total}/${scored} scored — ON_DEVICE ${onDevice.reduce((s, r) => s + r.score.correct, 0)}/${onDevice.reduce((s, r) => s + r.score.total, 0)} over ${onDevice.length}/10 runs. Verdict: ${v.verdict} — ${v.reason}. Held-out GO needs ≥90% total, 100% ON_DEVICE, ≥83% per EOB, vehicle correct on all 10, zero silent Tier A, ≤1 money field wrong, on-device latency < 60s.`;
}
export function logTestRun(source, latencyMs, score, cropInfo, meta = {}) {
  const eobId = meta.eob || state.currentEobId;
  const set = meta.set || state.currentSet;
  if (!eobId || !score) return;
  if (set === "heldout") { logHeldoutRun(source, latencyMs, score, cropInfo, meta); return; }
  const run = { eob: eobId, source, latencyMs, score, crop: cropInfo, at: new Date().toISOString(), attempts: 1, schemaVersion: "r3-12field", promptVersion: meta.promptVersion || "triage-v3", attemptSource: meta.attemptSource || "manual", mode: meta.mode || null, initFailed: !!meta.initFailed, rawSource: meta.rawSource || null, downloadMs: meta.downloadMs ?? null, generateMs: meta.generateMs ?? null, wallMs: meta.wallMs ?? null, imageHash: meta.imageHash || null };
  const idx = state.testRuns.findIndex(r => r.eob === eobId);
  if (idx >= 0) {
    const existing = state.testRuns[idx];
    if (existing.score && existing.score.failed && existing.score.failureKind === "infra") {
      // A frozen 0/N INFRA failure is retriable — it is not Nano's score.
      // A model failure (garbage output) stays frozen. The replaced row is
      // preserved in attemptsList so the retry is auditable.
      run.attemptsList = [{ source: existing.source, latencyMs: existing.latencyMs, score: existing.score, at: existing.at, attemptSource: existing.attemptSource || "manual", replaced: true }];
      state.testRuns[idx] = run;
    } else {
      existing.attempts = (existing.attempts || 1) + 1;
      existing.lastAttemptAt = new Date().toISOString();
      existing.attemptsList = [...(existing.attemptsList || []), { source, latencyMs, score, at: new Date().toISOString(), mode: meta.mode || null, initFailed: !!meta.initFailed, attemptSource: meta.attemptSource || "manual" }].slice(-10);
    }
  } else state.testRuns.push(run);
  persistTestRuns();
  renderTestLog();
}
export function renderTestLog() {
  const body = $("testLogBody"); if (!body) return; body.innerHTML = "";
  state.testRuns.forEach(r => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${r.eob}</td><td>${r.source}</td><td>${r.latencyMs == null ? "—" : r.latencyMs + " ms"}</td><td>${r.score.correct}/${r.score.total}</td><td>${r.score.wrong.join(", ") || "none"}${r.score.silent.length ? " — SILENT: " + r.score.silent.map(s => s.field + " " + s.expected + "→" + s.got).join("; ") : ""}${r.score.vehicleOk === false ? " — VEHICLE WRONG" : ""}${r.score.vehicleDeferred ? " — VEHICLE DEFERRED (needs contracted rate)" : ""}${r.attempts > 1 ? ` (${r.attempts} attempts)` : ""}${r.score.failed ? ` <button type="button" data-retry="${r.eob}">Retry (infra failure only)</button>` : ""}</td><td>${rowVerdict(r)}</td>`;
    body.appendChild(tr);
  });
  body.querySelectorAll("[data-retry]").forEach(b => b.addEventListener("click", async () => {
    const target = document.querySelector(`button.eob-btn[data-eob="${b.dataset.retry}"]:not([data-heldout])`);
    if (!target) return;
    const beforeLoad = state.eobLoadSeq;
    target.click();
    const ok = await waitFor(() => state.eobLoadSeq !== beforeLoad, 30000);
    if (!ok || !state.lastEobLoadOk) { setStatus("Retry aborted: could not load " + b.dataset.retry + " — the triage would have run on the wrong image."); return; }
    $("triageBtn").click();
  }));
  renderCaseChips();
  const v = computeVerdict(state.testRuns);
  const total = state.testRuns.reduce((s, r) => s + r.score.correct, 0);
  const scored = state.testRuns.reduce((s, r) => s + r.score.total, 0);
  const tierA = state.testRuns.reduce((a, r) => ({ correct: a.correct + (r.score.tierA ? r.score.tierA.correct : 0), total: a.total + (r.score.tierA ? r.score.tierA.total : 0) }), { correct: 0, total: 0 });
  const tierB = state.testRuns.reduce((a, r) => ({ correct: a.correct + (r.score.tierB ? r.score.tierB.correct : 0), total: a.total + (r.score.tierB ? r.score.tierB.total : 0) }), { correct: 0, total: 0 });
  const onDevice = state.testRuns.filter(r => r.source === "ON_DEVICE");
  const onDeviceTotal = onDevice.reduce((s, r) => s + r.score.correct, 0);
  const onDeviceScored = onDevice.reduce((s, r) => s + r.score.total, 0);
  $("testSummary").textContent = `Total (seeded EOBs, first run each): ${total}/${scored} scored — Tier A ${tierA.correct}/${tierA.total}, Tier B ${tierB.correct}/${tierB.total} — ON_DEVICE ${onDeviceTotal}/${onDeviceScored} over ${onDevice.length}/3 runs. Verdict: ${v.verdict} — ${v.reason}. Seeded is a smoke test only: GO needs ≥90% total, ≥2/3 ON_DEVICE, ≥83% per EOB, vehicle correct on all 3, zero silent Tier A, ≤1 money field wrong, on-device latency < 60s. The product GO is decided by the held-out set.`;
}
export function renderBaseline() {
  const el = $("baselineOut"); if (!el) return;
  const body = $("baselineLogBody");
  if (body) {
    body.innerHTML = "";
    state.baselineRuns.forEach(r => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${r.eob}</td><td>${r.source || "UNKNOWN"}</td><td>${r.latencyMs == null ? "—" : r.latencyMs + " ms"}</td><td>${r.score.correct}/${r.score.total}</td><td>${(r.score.wrong || []).join(", ") || "none"}${r.score.failed ? " — FAILED: " + r.score.failed : ""}</td>`;
      body.appendChild(tr);
    });
    if (!state.baselineRuns.length) body.innerHTML = "<tr><td colspan='5'>No baseline runs yet.</td></tr>";
  }
  if (!state.baselineRuns.length) { el.textContent = "No cloud baseline yet."; return; }
  const total = state.baselineRuns.reduce((s, r) => s + r.score.correct, 0);
  const scored = state.baselineRuns.reduce((s, r) => s + r.score.total, 0);
  const vehicle = state.baselineRuns.filter(r => r.score.vehicleOk).length;
  const silentA = state.baselineRuns.reduce((s, r) => s + (r.score.silentTierA || 0), 0);
  el.textContent = `Cloud baseline (same prompt, same crop, cloud-only ${CLOUD_MODEL}): ${total}/${scored} (${scored ? Math.round(total / scored * 100) : 0}%), vehicle correct ${vehicle}/${state.baselineRuns.length}, silent Tier A ${silentA}. Compare with the held-out Nano score above — the baseline never counts toward the GO.`;
}
export function renderAblation() {
  const el = $("ablationOut"); if (!el) return;
  const body = $("ablationLogBody");
  if (body) {
    body.innerHTML = "";
    state.ablationRuns.forEach(r => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${r.eob}</td><td>${r.source || "UNKNOWN"}</td><td>${r.latencyMs == null ? "—" : r.latencyMs + " ms"}</td><td>${r.score.correct}/${r.score.total}</td><td>${(r.score.wrong || []).join(", ") || "none"}${r.score.failed ? " — FAILED: " + r.score.failed : ""}</td>`;
      body.appendChild(tr);
    });
    if (!state.ablationRuns.length) body.innerHTML = "<tr><td colspan='5'>No ablation runs yet.</td></tr>";
  }
  if (!state.ablationRuns.length) { el.textContent = "No no-crop ablation yet."; return; }
  const total = state.ablationRuns.reduce((s, r) => s + r.score.correct, 0);
  const scored = state.ablationRuns.reduce((s, r) => s + r.score.total, 0);
  const vehicle = state.ablationRuns.filter(r => r.score.vehicleOk).length;
  const silentA = state.ablationRuns.reduce((s, r) => s + (r.score.silentTierA || 0), 0);
  el.textContent = `No-crop ablation (full image, ONLY_ON_DEVICE, 10 held-out — the crop is the only variable vs the graded runs): ${total}/${scored} (${scored ? Math.round(total / scored * 100) : 0}%), vehicle correct ${vehicle}/${state.ablationRuns.length}, silent Tier A ${silentA}. If this is close to the cropped held-out score, the crop is not doing much; if it is far worse, the crop is load-bearing.`;
}
export function renderAppealEvals() {
  const body = $("appealEvalBody"); if (!body) return;
  if (!state.appealEvals.length) { body.innerHTML = "<tr><td colspan='3'>No appeal evals saved yet.</td></tr>"; return; }
  body.innerHTML = "";
  state.appealEvals.forEach(ev => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${ev.eob || "—"}</td><td>${ev.score}/5</td><td>${ev.at}</td>`;
    body.appendChild(tr);
  });
}
export function checkVerify() {
  const extraOk = $("verifyExtraWrap").classList.contains("hidden") || $("verifyExtra").checked;
  const boxesOk = $("verifyAmounts").checked && $("verifyCodes").checked && $("verifyDeadline").checked;
  const consentOk = consentOkFor(state.currentDecision, $("consentCheck") ? $("consentCheck").checked : false);
  // Notice date: for appeal-eligible decisions with a KNOWN deadline window,
  // the calendar deadline cannot be checked without the notice date (header,
  // outside the crop — the biller enters it in the field table). Without it
  // the verifyDeadline checkbox is a click-through, not a control.
  let noticeOk = true, noticeReason = "";
  if (state.currentDecision && state.currentParsed && (state.currentDecision.appealEligible === true || state.currentDecision.disposition === "appeal" || state.currentDecision.disposition === "conditional-appeal")) {
    const dl = deadlineFor(state.currentParsed.payer, state.currentDecision);
    if (dl.days && !state.currentParsed.notice_date) { noticeOk = false; noticeReason = `Verify is locked: the deadline is ${dl.days} days but no notice date is entered — enter the EOB notice date (in the header, outside the cropped line) in the field table so the calendar deadline can be checked.`; }
  }
  // PR mixed-reason override (Round 5 RCM #13): amounts reconcile, but the
  // biller must confirm the extra Patient Resp. is a second PR reason.
  const prOk = !state.prMixedActive || $("prMixedOverride").checked;
  // Expiry (Round 5 RCM #11): a filing/appeal window that already closed
  // refuses verification — the app must not produce a verified appeal draft
  // for an already-untimely appeal. Only filing dispositions are gated
  // (appeal / conditional-appeal / corrected-claim); a write-off or
  // bill-patient decision has no filing clock to miss.
  let expiryOk = true, expiryReason = "";
  if (state.currentDecision && state.currentParsed && ["appeal", "conditional-appeal", "corrected-claim"].includes(state.currentDecision.disposition)) {
    const ex = deadlineExpired(state.currentParsed, state.currentDecision);
    if (ex.expired) { expiryOk = false; expiryReason = `the ${ex.vehicle} window closed on ${ex.deadlineISO} — this filing is already untimely, do not verify it for appeal / resubmission`; }
  }
  const ok = boxesOk && extraOk && state.amountOk && consentOk && noticeOk && prOk && expiryOk && !!state.currentParsed;
  $("verifyBtn").disabled = !ok;
  const note = $("verifyGateNote");
  if (note) {
    // List ALL holding locks, not just the first — a user with two locks
    // should not fix one and discover the next.
    if (!state.currentParsed) note.textContent = "Verify unlocks after a triage with reconciling amounts.";
    else {
      const locks = [];
      if (!state.amountOk) locks.push("amounts do not reconcile yet — fix a digit in the table above first");
      if (!consentOk) locks.push("this is a PR-96 / PR-119 bill-patient case and consent is unconfirmed — confirm the signed agreement in Step 5");
      if (!noticeOk) locks.push(noticeReason.replace("Verify is locked: ", ""));
      if (!prOk) locks.push(`Patient Resp. exceeds denied by $${state.prMixedExcess.toFixed(2)} — confirm the extra is a second PR reason on this line (see the checkbox in Step 4)`);
      if (!expiryOk) locks.push(expiryReason);
      if (!extraOk) locks.push("this case needs one more check first (see the extra checkbox above)");
      if (!boxesOk) locks.push("all three checkboxes above must be ticked");
      note.textContent = locks.length ? "Verify is locked: " + locks.join("; ") + "." : "";
    }
  }
}
