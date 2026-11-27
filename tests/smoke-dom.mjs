// DenialDesk DOM smoke test. Run: node tests/smoke-dom.mjs
// Round 2's 67 logic tests never executed renderDecision (a pure-function
// extraction), so a missing `const dl` in renderDecision shipped and would
// have thrown ReferenceError on EVERY successful triage. This test runs the
// DOM-touching render + scoring paths against a stub document and fails loudly
// if they throw. It also exercises scoreVsTruth (12 fields, RARC sets,
// null exclusion, categoryOk vs vehicleOk split) with seeded and held-out-like
// cases. It imports render/scoring functions from src/ directly — the old
// version extracted them VERBATIM from app.js by brace-matching, and that
// mechanism is gone with the monolith. Static ESM imports hoist above the
// stub setup below, so the src modules are loaded with dynamic import()
// after the globals are in place.

// --- Minimal DOM stub: every element tolerates any get/set/call ---
function makeEl() {
  const el = { _html: "", _text: "", checked: false, disabled: false, value: "", className: "" };
  el.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  el.style = {};
  el.dataset = {};
  el.addEventListener = () => {};
  el.setAttribute = () => {};
  el.removeAttribute = () => {};
  el.appendChild = () => {};
  el.querySelectorAll = () => [];
  el.querySelector = () => makeEl();
  return new Proxy(el, {
    get(t, k) {
      if (k === "innerHTML") return t._html;
      if (k === "textContent") return t._text;
      return t[k];
    },
    set(t, k, v) {
      if (k === "innerHTML") t._html = String(v);
      else if (k === "textContent") t._text = String(v);
      else t[k] = v;
      return true;
    },
  });
}
const elements = {};
function $(id) { if (!elements[id]) elements[id] = makeEl(); return elements[id]; }
const document = {
  getElementById(id) { if (!elements[id]) elements[id] = makeEl(); return elements[id]; },
  querySelector(sel) { if (!elements[sel]) elements[sel] = makeEl(); return elements[sel]; },
  querySelectorAll() { return []; },
  createElement() { return makeEl(); },
};
globalThis.document = document;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);

const { decide, deadlineFor, deadlineExpired } = await import("../src/deterministic.js");
const { renderDecision, clearVerdict } = await import("../src/ui.js");
const { rowVerdict, scoreVsTruth } = await import("../src/scoring.js");
const { state } = await import("../src/state.js");

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}

// ---------- renderDecision ----------
const cases = {
  "eob-1": { payer: "Delta Dental", carc_code: "CO-96", group_code: "CO", rarc: ["N37"], cdt: "D2740", tooth: "14", billed: 1280, allowed: 0, denied: 1280, date_of_service: "10/14/26", units: null, patient_resp: 1280 },
  "eob-2": { payer: "MetLife", carc_code: "CO-197", group_code: "CO", rarc: null, cdt: "D4341", tooth: "19", billed: 342, allowed: 0, denied: 342, date_of_service: "10/19/26", units: null, patient_resp: 342 },
  "eob-3": { payer: "Cigna", carc_code: "CO-151", group_code: "CO", rarc: null, cdt: "D1110", tooth: null, billed: 185, allowed: 0, denied: 185, date_of_service: "10/21/26", units: null, patient_resp: 185 },
};
const expectedVerb = { "eob-1": "File a corrected claim $1,280.00", "eob-2": "Check first — do not appeal yet $342.00", "eob-3": "Check first — do not appeal yet $185.00" };
for (const [id, parsed] of Object.entries(cases)) {
  let threw = null;
  try { renderDecision(parsed, decide(parsed)); } catch (e) { threw = e; }
  check(`renderDecision ${id} does not throw`, threw === null);
  if (threw) console.log("   threw:", threw.message);
  check(`renderDecision ${id} verdict leads with disposition verb`, $("verdictCard").innerHTML.includes(expectedVerb[id]));
  check(`renderDecision ${id} verdict mentions category`, $("verdictCard").innerHTML.includes(decide(parsed).category));
}
renderDecision(cases["eob-1"], decide(cases["eob-1"]));
check("renderDecision eob-1 deadline: 180 days, no calendar date (no notice date extracted)", $("deadlineBox").innerHTML.includes("180 days") && $("deadlineBox").innerHTML.includes("no calendar date"));
renderDecision(cases["eob-2"], decide(cases["eob-2"]));
check("renderDecision eob-2 deadline: unknown (retro-auth, no verified window)", $("deadlineBox").innerHTML.includes("unknown"));
renderDecision(cases["eob-3"], decide(cases["eob-3"]));
check("renderDecision eob-3 deadline: unknown (Cigna, no verified window)", $("deadlineBox").innerHTML.includes("unknown"));

// Unknown payer / unknown CARC must also render without throwing
let threw = null;
try { renderDecision({ payer: "Aetna", carc_code: "CO-999", group_code: "CO", rarc: null, cdt: "D2740", tooth: "14", billed: 100, allowed: 0, denied: 100 }, decide({ payer: "Aetna", carc_code: "CO-999", group_code: "CO", rarc: null })); } catch (e) { threw = e; }
check("renderDecision unknown CARC does not throw", threw === null);
check("renderDecision unknown CARC verdict is manual review", $("verdictCard").innerHTML.includes("Hold for manual review"));
check("renderDecision unknown CARC deadline unknown", $("deadlineBox").innerHTML.includes("unknown"));

// PR-119 bill-patient verdict must carry the consent warning (stub consent unchecked)
threw = null;
const pr119 = { payer: "Aetna", carc_code: "PR-119", group_code: "PR", rarc: null, cdt: "D2740", tooth: "14", billed: 1280, allowed: 420, denied: 860, date_of_service: "10/16/26", units: 1, patient_resp: 860 };
try { renderDecision(pr119, decide(pr119)); } catch (e) { threw = e; }
check("renderDecision PR-119 does not throw", threw === null);
check("renderDecision PR-119 verdict refuses plain 'Bill the patient' until consent confirmed", $("verdictCard").innerHTML.includes("Bill the patient — consent unconfirmed, do not bill yet $860.00"));
check("renderDecision PR-119 shows consent-unconfirmed warning", $("verdictCard").innerHTML.includes("Consent unconfirmed"));

// clearVerdict must not throw and must reset the verdict card + deadline box
threw = null;
try { clearVerdict("test"); } catch (e) { threw = e; }
check("clearVerdict does not throw", threw === null);
check("clearVerdict resets verdict card", $("verdictCard").innerHTML.includes("No verdict yet"));
check("clearVerdict clears deadline box", $("deadlineBox").innerHTML === "");

// deadlineFor sanity (the function renderDecision depends on)
check("deadlineFor Delta returns 180", deadlineFor("Delta Dental").days === 180);

// ---------- deadlineExpired + expiry rendering (Round 5 RCM #11) ----------
// eob-1 is a Delta corrected claim (CO-96 + N37): 90-day window from the
// notice date. Notice 2026-06-01 -> deadline 2026-08-30, already closed;
// notice 2026-11-01 -> deadline 2027-01-30, still open. Today in this test
// is the real current date, so the "expired" case uses a notice date far
// enough in the past to stay expired, and the "fresh" case a recent one.
const expiredCase = { ...cases["eob-1"], notice_date: "2026-06-01" };
renderDecision(expiredCase, decide(expiredCase));
check("renderDecision expired corrected claim shows Already untimely", $("verdictCard").innerHTML.includes("Already untimely"));
check("renderDecision expired corrected claim names the closed deadline date", $("deadlineBox").innerHTML.includes("2026-08-30") && $("deadlineBox").innerHTML.includes("already closed"));
check("renderDecision expired corrected claim names the 90-day corrected-claim window", $("verdictCard").innerHTML.includes("90 days from EOB / notice date (correctedClaim)"));
const freshCase = { ...cases["eob-1"], notice_date: "2026-11-01" };
renderDecision(freshCase, decide(freshCase));
check("renderDecision fresh corrected claim shows no untimely warning", !$("verdictCard").innerHTML.includes("Already untimely"));
check("renderDecision fresh corrected claim renders a calendar date", $("deadlineBox").innerHTML.includes("calendar date") && $("deadlineBox").innerHTML.includes(new Date("2027-01-30T00:00:00").toLocaleDateString()) && $("deadlineBox").innerHTML.includes("2026-11-01 + 90 days"));
// clearVerdict must also reset the PR mixed-reason state (it calls setPrMixed)
threw = null;
try { clearVerdict("test"); } catch (e) { threw = e; }
check("clearVerdict with setPrMixed wired does not throw", threw === null);

// ---------- scoreVsTruth (seeded) ----------
function score(id, parsed, truthOverride) {
  state.currentEobId = id; state.currentSet = "seeded"; state.currentDecision = decide(parsed); state.heldoutTruth = null;
  return scoreVsTruth(parsed, truthOverride);
}
let s = score("eob-1", cases["eob-1"]);
check("score eob-1 perfect: 11/11", s && s.correct === 11 && s.total === 11);
check("score eob-1 perfect: nulls 1/1 (units)", s && s.nulls.correct === 1 && s.nulls.total === 1);
check("score eob-1 perfect: categoryOk + vehicleOk", s && s.categoryOk === true && s.vehicleOk === true);
check("score eob-1 perfect: zero silent", s && s.silent.length === 0);

s = score("eob-1", { ...cases["eob-1"], rarc: null });
check("score eob-1 RARC missed: 10/11, rarc wrong", s && s.correct === 10 && s.total === 11 && s.wrong.includes("rarc"));
check("score eob-1 RARC missed: vehicleOk FALSE (write-off vs corrected claim), categoryOk still true", s && s.vehicleOk === false && s.categoryOk === true);
check("score eob-1 RARC missed: NOT silent (null is visible)", s && !s.silent.some(x => x.field === "rarc"));

s = score("eob-1", { ...cases["eob-1"], rarc: ["N75"] });
check("score eob-1 RARC wrong set: rarc wrong + silent, vehicle still corrected-claim", s && s.wrong.includes("rarc") && s.silent.some(x => x.field === "rarc") && s.vehicleOk === true);

s = score("eob-2", cases["eob-2"]);
check("score eob-2 perfect: 10/10, nulls 2/2", s && s.correct === 10 && s.total === 10 && s.nulls.total === 2 && s.nulls.correct === 2);
s = score("eob-2", { ...cases["eob-2"], rarc: ["N37"] });
check("score eob-2 hallucinated RARC: wrong + silent, nulls 1/2", s && s.wrong.includes("rarc") && s.silent.some(x => x.field === "rarc") && s.nulls.correct === 1);
s = score("eob-3", cases["eob-3"]);
check("score eob-3 perfect: 9/9, nulls 3/3", s && s.correct === 9 && s.total === 9 && s.nulls.total === 3 && s.nulls.correct === 3);
s = score("eob-1", { ...cases["eob-1"], date_of_service: "10/14/2026" });
check("score eob-1 DOS format variant scores correct (date normalisation)", s && s.correct === 11);
s = score("eob-1", { ...cases["eob-1"], payer: "delta dental" });
check("score eob-1 payer case variant scores correct", s && s.correct === 11);
s = score("eob-1", { ...cases["eob-1"], denied: 1820 });
check("score eob-1 money 1280->1820: silent Tier A 1", s && s.silentTierA === 1 && s.wrong.includes("denied"));
s = score("eob-1", { ...cases["eob-1"], tooth: "15" });
check("score eob-1 tooth 14->15: silent Tier A 1, vehicleOk still true", s && s.silentTierA === 1 && s.vehicleOk === true);
const h8Truth = { payer: "Cigna", carc_code: "CO-26", group_code: "CO", rarc: null, cdt: "D2740", tooth: "14", billed: 1280, allowed: 0, denied: 1280, date_of_service: "10/14/26", units: 1, patient_resp: 1280, category: "eligibility" };
s = score("h-8", { ...h8Truth, carc_code: "CO-31" }, h8Truth);
check("score CO-26->CO-31 trap: categoryOk TRUE (both eligibility), vehicleOk FALSE (write-off vs corrected claim)", s && s.categoryOk === true && s.vehicleOk === false);
s = score("eob-1", { ...cases["eob-1"], carc_code: "CO-151", rarc: null });
check("score CO-96->CO-151: categoryOk FALSE, vehicleOk FALSE", s && s.categoryOk === false && s.vehicleOk === false);

// RCM #15 (independent category assertion): the truth file's own category
// label is the authority, not decide(truth).category. A stale truth label
// that disagrees with the table must FAIL categoryOk even on a perfect
// transcription — the old code passed it by construction (both sides used
// the same table). CO-150 is level-of-service in the table; a truth file
// still labelling it "documentation" is a real disagreement to surface.
const staleTruth = { payer: "Aetna", carc_code: "CO-150", group_code: "CO", rarc: null, cdt: "D2740", tooth: "14", billed: 1280, allowed: 0, denied: 1280, date_of_service: "10/14/26", units: 1, patient_resp: 1280, category: "documentation" };
s = score("stale-1", { ...staleTruth }, staleTruth);
check("score stale truth label (CO-150 labelled documentation, table says level-of-service): categoryOk FALSE on a perfect transcription", s && s.correct === 11 && s.categoryOk === false);
const noLabelTruth = { ...staleTruth }; delete noLabelTruth.category;
s = score("stale-2", { ...noLabelTruth }, noLabelTruth);
check("score truth without a category falls back to the table label (categoryOk TRUE)", s && s.categoryOk === true);

// ---------- scoreVsTruth (held-out-like, truth override) ----------
const h9Truth = { payer: "Aetna", carc_code: "CO-96", group_code: "CO", rarc: ["N37", "N75"], cdt: "D2392", tooth: "30", billed: 265, allowed: 0, denied: 265, date_of_service: "10/14/26", units: 1, patient_resp: 265, category: "non-covered" };
const h9Parsed = { ...h9Truth, rarc: ["N75", "N37"] };
s = score("h-9", h9Parsed, h9Truth);
check("score held-out multi-RARC order-insensitive: 12/12", s && s.correct === 12 && s.total === 12);
s = score("h-9", { ...h9Parsed, rarc: ["N37"] }, h9Truth);
check("score held-out partial RARC: wrong with 1/2 partial credit, silent", s && s.wrong.includes("rarc") && s.silent.some(x => x.field === "rarc") && s.wrong.some(f => f === "rarc"));
check("score held-out partial RARC: vehicleOk still true (N37 alone still corrects)", s && s.vehicleOk === true);

// CO-45 vehicle deferral (invented case, not the sealed H7 values): without a
// contracted rate the vehicle is DEFERRED (null), not failed; with the rate
// entered it is judged normally.
const co45Truth = { payer: "MetLife", carc_code: "CO-45", group_code: "CO", rarc: null, cdt: "D1110", tooth: null, billed: 202, allowed: 92, denied: 0, date_of_service: "10/20/26", units: 1, patient_resp: 0, category: "contractual-adjustment", contracted_rate: 110 };
const co45Parsed = { ...co45Truth }; delete co45Parsed.contracted_rate; // the parsed line has no rate — Nano cannot read it from the crop
s = score("h-7", co45Parsed, co45Truth);
check("score CO-45 without contracted rate: vehicle DEFERRED (null), not failed", s && s.vehicleOk === null && s.vehicleDeferred === true);
s = score("h-7", { ...co45Parsed, contracted_rate: 110 }, co45Truth);
check("score CO-45 with contracted rate entered: vehicle judged (true)", s && s.vehicleOk === true && s.vehicleDeferred === false);

// ---------- rowVerdict (UX #8 per-row pass/fail badges) ----------
const mkRun = (correct, total, opts = {}) => ({ score: { correct, total, wrong: Array.from({ length: total - correct }, (_, i) => "field" + i), silent: [], silentTierA: opts.silentTierA || 0, vehicleOk: opts.vehicleOk !== undefined ? opts.vehicleOk : true, ...(opts.failed ? { failed: opts.failed, failureKind: opts.failureKind } : {}) } });
check("rowVerdict perfect run is Pass", rowVerdict(mkRun(11, 11)) === "Pass");
check("rowVerdict below 83% is Fail", rowVerdict(mkRun(7, 11)).startsWith("Fail"));
check("rowVerdict silent Tier A is Fail", rowVerdict(mkRun(10, 11, { silentTierA: 1 })).startsWith("Fail"));
check("rowVerdict wrong vehicle is Fail", rowVerdict(mkRun(11, 11, { vehicleOk: false })).startsWith("Fail"));
check("rowVerdict infra failure says it can retry", rowVerdict(mkRun(0, 11, { failed: "initializeDeviceModel failed", failureKind: "infra" })).includes("can retry"));
check("rowVerdict model failure does not say retry", rowVerdict(mkRun(0, 11, { failed: "not JSON", failureKind: "model" })).includes("model output unusable"));
check("rowVerdict no score is a dash", rowVerdict({}) === "—");

// Held-out without loaded truth returns null (cannot be scored)
state.currentEobId = "h-1"; state.currentSet = "heldout"; state.heldoutTruth = null; state.currentDecision = null;
check("score held-out without truth returns null", scoreVsTruth({ payer: "Aetna" }) === null);

// ---- Module boundaries (refactor) ----
check("state is a single exported object shared by ui and scoring", typeof state === "object" && state !== null && "currentParsed" in state && "testRuns" in state);
check("renderDecision and clearVerdict import cleanly from src/ui.js", typeof renderDecision === "function" && typeof clearVerdict === "function");
check("scoreVsTruth imports cleanly from src/scoring.js", typeof scoreVsTruth === "function");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
