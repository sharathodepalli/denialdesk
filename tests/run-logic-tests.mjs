// DenialDesk deterministic-logic tests. Run: node tests/run-logic-tests.mjs
// Imports the pure modules directly (src/deterministic.js, src/scoring.js,
// src/state.js) — no DOM, no Firebase. The old version extracted functions
// VERBATIM from app.js by brace-matching; that mechanism is gone with the
// monolith. A few checks assert a string lives in the right module file.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { CARC_TABLE, decide, PAYER_DEADLINES, deadlineFor, deadlineExpired, rarcListOf, dispositionFor, recoverableAmount, consentNeededFor, amountCheckPure } from "../src/deterministic.js";
import { isSilentWrong, norm, computeVerdict, SEEDED_CFG, HELDOUT_CFG, waitFor } from "../src/scoring.js";
import { state } from "../src/state.js";

// Source-text guards: a few checks assert a string lives in the right module
// (e.g. the RARC list in deterministic.js, the 120s appeal timeout in appeal.js).
const _srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const readSrc = (f) => readFileSync(path.join(_srcDir, f), "utf8");
const configSrc = readSrc("config.js");
const deterministicSrc = readSrc("deterministic.js");
const scoringSrc = readSrc("scoring.js");
const uiSrc = readSrc("ui.js");
const appSrc = readSrc("app.js");
const nanoSrc = readSrc("nano.js");
const appealSrc = readSrc("appeal.js");
const firebaseSrc = readSrc("firebase.js");

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}

// ---- Table size + new entries ----
check("table has 36 entries", Object.keys(CARC_TABLE).length === 36);
for (const k of ["OA-18", "CO-26", "CO-27", "CO-31", "CO-109", "CO-254", "CO-290", "CO-234", "CO-4", "CO-11", "CO-150", "CO-272", "CO-185", "CO-39", "CO-15", "PR-119", "PR-1", "PR-2", "PR-3", "OA-23"]) {
  check(`table has ${k}`, k in CARC_TABLE);
}
check("CO-119 now conditional (appeal when ledger shows max not reached)", decide({ group_code: "CO", carc_code: "CO-119", rarc: null }).resubmittable === "conditional");
check("CO-197 now conditional (retro-auth not guaranteed)", decide({ group_code: "CO", carc_code: "CO-197", rarc: null }).resubmittable === "conditional");
check("CO-45 category is contractual-adjustment", decide({ group_code: "CO", carc_code: "CO-45", rarc: null }).category === "contractual-adjustment");
check("CO-23 appealEligible conditional (offset miscalculation)", decide({ group_code: "CO", carc_code: "CO-23", rarc: null }).appealEligible === "conditional");
check("OA-18 disposition manual-review", decide({ group_code: "OA", carc_code: "OA-18", rarc: null }).disposition === "manual-review");
check("PR-119 disposition bill-patient", decide({ group_code: "PR", carc_code: "PR-119", rarc: null }).disposition === "bill-patient");
check("PR-1 category patient-responsibility", decide({ group_code: "PR", carc_code: "PR-1", rarc: null }).category === "patient-responsibility");
check("CO-26 eligibility, conditional (check the effective date first)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-26", rarc: null }); return d.category === "eligibility" && d.resubmittable === "conditional" && d.disposition === "conditional-appeal" && /effective date is actually wrong/.test(d.extraCheck || ""); })());
check("CO-31 corrected claim, not appeal", (() => { const d = decide({ group_code: "CO", carc_code: "CO-31", rarc: null }); return d.resubmittable === true && d.appealEligible === false && d.disposition === "corrected-claim"; })());
check("CO-254 routes to medical", /MEDICAL plan/.test(decide({ group_code: "CO", carc_code: "CO-254", rarc: null }).action));
check("CO-290 do nothing to dental", /Do nothing to dental/.test(decide({ group_code: "CO", carc_code: "CO-290", rarc: null }).action));
check("CO-185 never re-attributes work", /never re-attribute work/.test(decide({ group_code: "CO", carc_code: "CO-185", rarc: null }).action));

// ---- CO guard: no CO entry may bill the patient ----
check("CO guard: no CO-group entry has bill-patient disposition", Object.entries(CARC_TABLE).every(([k, e]) => {
  const d = decide({ group_code: k.slice(0, 2), carc_code: k, rarc: null });
  return k.slice(0, 2) !== "CO" || d.disposition !== "bill-patient";
}));

// ---- RARC precedence ----
check("CO-96 + N37 becomes a corrected claim (not a write-off)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"], tooth: "14" }); return d.resubmittable === true && d.appealEligible === false && d.disposition === "corrected-claim"; })());
check("CO-96 + N37,N75 becomes a corrected claim", (() => { const d = decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37", "N75"], tooth: "30" }); return d.resubmittable === true && d.disposition === "corrected-claim"; })());
check("CO-204 + N39 becomes a corrected claim", (() => { const d = decide({ group_code: "CO", carc_code: "CO-204", rarc: ["N39"], tooth: "14" }); return d.disposition === "corrected-claim"; })());
check("CO-96 + N4 routes to COB", (() => { const d = decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N4"] }); return /COB/.test(d.action) && d.resubmittable === true; })());
check("CO-96 + N37 + N4 warns two fixes needed", decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37", "N4"], tooth: "14" }).warnings.some(w => /Two fixes/.test(w)));
check("rarcListOf splits a comma string", JSON.stringify(rarcListOf({ rarc: "N37, N75" })) === JSON.stringify(["N37", "N75"]));
check("rarcListOf passes an array through", JSON.stringify(rarcListOf({ rarc: ["N75", "N37"] })) === JSON.stringify(["N75", "N37"]));
check("rarcListOf null -> []", JSON.stringify(rarcListOf({ rarc: null })) === JSON.stringify([]));

// ---- Group/CARC mismatch refuses to decide ----
check("CO code + PR group refuses to decide", (() => { const d = decide({ group_code: "PR", carc_code: "CO-96", rarc: null }); return d.category === "group-code-conflict" && d.disposition === "manual-review" && d.resubmittable === "unknown"; })());
check("PR code + CO group refuses to decide", decide({ group_code: "CO", carc_code: "PR-96", rarc: null }).category === "group-code-conflict");
check("matching group/code decides normally", decide({ group_code: "CO", carc_code: "CO-96", rarc: null }).category === "non-covered");

// ---- Field validation ----
check("tooth 0 warns", decide({ group_code: "CO", carc_code: "CO-96", rarc: null, tooth: "0" }).warnings.some(w => /tooth/i.test(w)));
check("tooth 33 warns", decide({ group_code: "CO", carc_code: "CO-96", rarc: null, tooth: "33" }).warnings.some(w => /tooth/i.test(w)));
check("tooth 32 ok", !decide({ group_code: "CO", carc_code: "CO-96", rarc: null, tooth: "32" }).warnings.some(w => /not a valid tooth/.test(w)));
check("tooth A ok", !decide({ group_code: "CO", carc_code: "CO-96", rarc: null, tooth: "A" }).warnings.some(w => /not a valid tooth/.test(w)));
check("CDT D0000 warns", decide({ group_code: "CO", carc_code: "CO-96", rarc: null, cdt: "D0000" }).warnings.some(w => /not a real procedure/.test(w)));
check("unknown CARC -> manual-review", (() => { const d = decide({ group_code: "CO", carc_code: "CO-999", rarc: null }); return d.disposition === "manual-review" && d.resubmittable === "unknown"; })());

// ---- Old Round 1/2 cases (regression) ----
check("CO-96 category non-covered", decide({ group_code: "CO", carc_code: "CO-96", rarc: null }).category === "non-covered");
check("CO-96 does NOT bill patient by default", (() => { const a = decide({ group_code: "CO", carc_code: "CO-96", rarc: null }).action; return a.startsWith("Do NOT bill the patient"); })());
check("CO-96 action says write off / contractual", /write off|contractual/i.test(decide({ group_code: "CO", carc_code: "CO-96", rarc: null }).action));
check("CO-96 without RARC warns", decide({ group_code: "CO", carc_code: "CO-96", rarc: null }).warnings.some(w => /RARC/i.test(w)));
check("CO-96 + N37 + tooth 14 warns inconsistency", decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"], tooth: "14" }).warnings.some(w => /Inconsistent|root cause/i.test(w)));
check("CO-197 action mentions retro-auth window", /retro-auth/i.test(decide({ group_code: "CO", carc_code: "CO-197", rarc: null }).action));
check("CO-151 frequency, conditional", decide({ group_code: "CO", carc_code: "CO-151", rarc: null }).resubmittable === "conditional");
check("CO-16 no RARC warns, appealEligible false", (() => { const d = decide({ group_code: "CO", carc_code: "CO-16", rarc: null }); return d.appealEligible === false && d.warnings.length > 0; })());
check("CO-252 with RARC, appealEligible false (corrected claim)", decide({ group_code: "CO", carc_code: "CO-252", rarc: ["N75"] }).appealEligible === false);
check("CO-45 action checks fee schedule", /fee schedule/i.test(decide({ group_code: "CO", carc_code: "CO-45", rarc: null }).action));
check("PR-96 bill patient", /Bill the patient/.test(decide({ group_code: "PR", carc_code: "PR-96", rarc: null }).action));
check("CO-119 no blanket bill patient", !/Bill the patient for the remainder/.test(decide({ group_code: "CO", carc_code: "CO-119", rarc: null }).action));
check("CO-204 no bill patient for CO", !decide({ group_code: "CO", carc_code: "CO-204", rarc: null }).action.includes("Bill the patient or offer"));
check("CO-23 does NOT resubmit, warns duplicate", (() => { const d = decide({ group_code: "CO", carc_code: "CO-23", rarc: null }); return d.resubmittable === false && /Do NOT resubmit|duplicate/i.test(d.action); })());
check("CO-22 verify primary first", /verify which payer is primary/i.test(decide({ group_code: "CO", carc_code: "CO-22", rarc: null }).action));
check("N4 in tooth field warns", decide({ group_code: "CO", carc_code: "CO-96", rarc: null, tooth: "N4" }).warnings.some(w => /N4/.test(w)));
check("N4 in combined RARC warns", decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37", "N4"], tooth: "14" }).warnings.some(w => /N4/.test(w)));

// ---- Amount identity v2 ----
check("amount 1280/0/1280/0 reconciles", amountCheckPure(1280, 0, 1280, 0, "CO", 1280).ok === true);
check("amount 370/185/185/185 reconciles (paid>0, old identity failed)", amountCheckPure(370, 185, 185, 185, "CO", 185).ok === true);
check("amount 1280/420/860/420 reconciles (PR-119)", amountCheckPure(1280, 420, 860, 420, "PR", 860).ok === true);
check("amount 184/92/0/92 reconciles with adjustment 92", (() => { const r = amountCheckPure(184, 92, 0, 92, "CO", 0); return r.ok === true && r.adjustment === 92; })());
check("amount paid > allowed fails", amountCheckPure(370, 185, 185, 200, "CO", 185).ok === false);
check("amount billed < allowed+denied fails", amountCheckPure(100, 185, 185, 0, "CO", 0).ok === false);
check("amount missing field fails", amountCheckPure(NaN, 0, 1280, 0, "CO", 1280).ok === false);
check("amount paired error 1820/1820 still reconciles (known limit)", amountCheckPure(1820, 0, 1820, 0, "CO", 1820).ok === true);

// ---- Silent-wrong v3 ----
check("silent: 1280 -> 1820", isSilentWrong("denied", 1280, 1820) === true);
check("silent: 1280 -> 128 (decimal slip)", isSilentWrong("denied", 1280, 128) === true);
check("silent: 342 -> 3420 (trailing zero)", isSilentWrong("billed", 342, 3420) === true);
check("silent: 1280 -> 99 (cross-line swap)", isSilentWrong("denied", 1280, 99) === true);
check("silent: 1280 -> 2000", isSilentWrong("denied", 1280, 2000) === true);
check("not silent: 1280 -> 20000 (>10x)", isSilentWrong("denied", 1280, 20000) === false);
check("silent: 1280 -> 0 (a missed denial looks like a paid line)", isSilentWrong("denied", 1280, 0) === true);
check("not silent: null is visible", isSilentWrong("denied", 1280, null) === false);
check("silent: 0 -> 500 (allowed cliff)", isSilentWrong("allowed", 0, 500) === true);
check("not silent: 0 -> 2000", isSilentWrong("allowed", 0, 2000) === false);
check("silent CDT: D2740 -> D2749", isSilentWrong("cdt", "D2740", "D2749") === true);
check("silent CDT: D2740 -> D1110 (different procedure, valid code)", isSilentWrong("cdt", "D2740", "D1110") === true);
check("silent tooth: 14 -> 15", isSilentWrong("tooth", "14", "15") === true);
check("silent tooth transposition 14 -> 41", isSilentWrong("tooth", "14", "41") === true);
check("silent carc CO-96 -> CO-97", isSilentWrong("carc_code", "CO-96", "CO-97") === true);
check("silent group CO -> PR", isSilentWrong("group_code", "CO", "PR") === true);
check("silent payer: Delta -> MetLife", isSilentWrong("payer", "Delta Dental", "MetLife") === true);
check("silent: hallucinated tooth where truth null", isSilentWrong("tooth", null, "14") === true);
check("silent: hallucinated rarc where truth null", isSilentWrong("rarc", null, ["N37"]) === true);
check("silent rarc set: [N37] -> [N75]", isSilentWrong("rarc", ["N37"], ["N75"]) === true);
check("not silent rarc set: equal sets", isSilentWrong("rarc", ["N37", "N75"], ["N75", "N37"]) === false);
check("silent units: 1 -> 2", isSilentWrong("units", 1, 2) === true);
check("silent date: 10/14/26 -> 10/15/26", isSilentWrong("date_of_service", "10/14/26", "10/15/26") === true);

// ---- norm v3 ----
check("norm CO96 -> CO-96", norm("CO96") === "CO-96");
check("norm d2740 -> D2740", norm("d2740") === "D2740");
check("norm $1,280.00 -> 1280", norm("$1,280.00") === 1280);
check("norm N/A -> null", norm("N/A") === null);
check("norm n37 -> N37", norm("n37") === "N37");
check("norm 'null' string -> null", norm("null") === null);
check("norm 'none' -> null", norm("none") === null);
check("norm '1280.0' -> 1280", norm("1280.0") === 1280);
check("norm 'CO-96.' strips trailing period", norm("CO-96.") === "CO-96");
check("norm payer canonicalises via normalizePayer (\"Delta Dental PPO\" == \"Delta Dental\")", norm("Delta Dental PPO", "payer") === norm("Delta Dental", "payer") && norm("DELTA DENTAL", "payer") === "Delta Dental");
check("norm date 10/14/26 -> 2026-10-14", norm("10/14/26", "date_of_service") === "2026-10-14");
check("norm date 10/14/2026 -> 2026-10-14", norm("10/14/2026", "date_of_service") === "2026-10-14");
check("norm rarc string -> sorted set", JSON.stringify(norm("N75, N37", "rarc")) === JSON.stringify(["N37", "N75"]));
check("norm rarc array -> sorted set", JSON.stringify(norm(["N75", "N37"], "rarc")) === JSON.stringify(["N37", "N75"]));
check("norm claim_no uppercases", norm("clm-dd-1", "claim_no") === "CLM-DD-1");

// ---- Deadlines: per-vehicle clocks ----
check("Delta appeal1 180, notice-date anchor", (() => { const d = deadlineFor("Delta Dental"); return d.days === 180 && d.anchor === "EOB / notice date" && d.source === "hand-built payer table"; })());
check("Delta timely-filing value is 180 (short end) in the table", PAYER_DEADLINES["Delta Dental"].timelyFiling === 180);
check("CO-197 retro-auth has no 180-day window", (() => { const d = deadlineFor("Delta Dental", { category: "authorization", key: "CO-197", resubmittable: "conditional", appealEligible: true }); return d.days === null && d.vehicle === "retroAuth"; })());
check("MetLife deadline unknown (no Delta borrowing)", (() => { const d = deadlineFor("MetLife"); return d.days === null && d.source === "unknown"; })());
check("Unknown payer deadline null/unknown", deadlineFor("Aetna").days === null && deadlineFor("Aetna").source === "unknown");

// ---- Completion pass: appeal-deadline expiry (Round 5 RCM #11) ----
check("expiry Delta corrected claim: notice 2026-06-01 + 90d -> closed 2026-08-30, expired by 2026-11-19", (() => { const d = decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"] }); const ex = deadlineExpired({ payer: "Delta Dental", notice_date: "2026-06-01" }, d, "2026-11-19"); return ex.expired === true && ex.deadlineISO === "2026-08-30" && ex.vehicle === "correctedClaim"; })());
check("expiry Delta corrected claim: notice 2026-11-01 + 90d -> not expired on 2026-11-19", deadlineExpired({ payer: "Delta Dental", notice_date: "2026-11-01" }, decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"] }), "2026-11-19").expired === false);
check("expiry deadline day itself is still timely", deadlineExpired({ payer: "Delta Dental", notice_date: "2026-08-21" }, decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"] }), "2026-11-19").expired === false);
check("expiry day after the deadline is untimely", deadlineExpired({ payer: "Delta Dental", notice_date: "2026-08-21" }, decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"] }), "2026-11-20").expired === true);
check("expiry Delta appeal: notice 2026-05-01 + 180d -> expired by 2026-11-19", (() => { const ex = deadlineExpired({ payer: "Delta Dental", notice_date: "2026-05-01" }, decide({ group_code: "CO", carc_code: "CO-50", rarc: null }), "2026-11-19"); return ex.expired === true && ex.vehicle === "appeal1" && ex.deadlineISO === "2026-10-28"; })());
check("expiry unknown payer window -> not expired (unknown is not expired)", deadlineExpired({ payer: "MetLife", notice_date: "2026-01-01" }, decide({ group_code: "CO", carc_code: "CO-50", rarc: null }), "2026-11-19").expired === false);
check("expiry no anchor date -> not expired", deadlineExpired({ payer: "Delta Dental" }, decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"] }), "2026-11-19").expired === false);
check("expiry timely-filing vehicle anchors to date of service", (() => { const ex = deadlineExpired({ payer: "Delta Dental", date_of_service: "2026-01-01" }, { category: "timely-filing", key: "CO-99", resubmittable: "conditional", appealEligible: true }, "2026-11-19"); return ex.expired === true && ex.vehicle === "timelyFiling" && ex.anchorISO === "2026-01-01"; })());

// ---- computeVerdict generalized ----
// Fixture mirrors the real scorer: wrong[] has exactly total-correct entries
// and the tier sums equal total/correct — otherwise computeVerdict's Round 5
// consistency check (correctly) rejects the row as INVALID.
const mkScore = (correct, total, opts = {}) => ({ correct, total, wrong: opts.wrong || Array.from({ length: total - correct }, (_, i) => "field" + i), silent: [], silentTierA: opts.silentTierA || 0, silentTierB: opts.silentTierB || 0, tierA: { correct, total }, tierB: { correct: 0, total: 0 }, nulls: { correct: 0, total: 0 }, categoryOk: opts.categoryOk !== false, vehicleOk: opts.vehicleOk !== false, decisionOk: true });
const mkRun = (eob, source, correct, total, opts = {}) => ({ eob, source, latencyMs: opts.latencyMs ?? 8000, score: mkScore(correct, total, opts), ...(opts.crop ? { crop: opts.crop } : {}), ...(opts.promptVersion ? { promptVersion: opts.promptVersion } : {}) });
check("verdict seeded GO: 11/11 + 10/10 + 9/9 all ON_DEVICE", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "GO");
check("verdict seeded GO: 2 ON_DEVICE + 1 cloud still GO (smoke only)", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "IN_CLOUD", 9, 9)]).verdict === "GO");
check("verdict seeded NO-GO: vehicle wrong on one EOB", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9, { vehicleOk: false })]).verdict === "NO-GO");
check("verdict seeded NO-GO: silent Tier A", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11, { silentTierA: 1 }), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "NO-GO");
check("verdict seeded NO-GO: total below 90%", computeVerdict([mkRun("eob-1", "ON_DEVICE", 7, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "NO-GO");
check("verdict seeded NO-GO: per-EOB below 83%", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 7, 9)]).verdict === "NO-GO");
check("verdict seeded NO-GO: only 1/3 ON_DEVICE", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "IN_CLOUD", 10, 10), mkRun("eob-3", "IN_CLOUD", 9, 9)]).verdict === "NO-GO");
check("verdict seeded NO-GO: slow on-device run", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9, { latencyMs: 90000 })]).verdict === "NO-GO");
check("verdict seeded INCOMPLETE: only 2 EOBs", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10)]).verdict === "INCOMPLETE");
check("verdict INVALID: correct > total", computeVerdict([mkRun("eob-1", "ON_DEVICE", 12, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "INVALID");
check("verdict first-run-wins dedupe", (() => {
  const runs = [mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-1", "ON_DEVICE", 0, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)];
  return computeVerdict(runs).verdict === "GO";
})());
check("verdict held-out GO: 10 EOBs all ON_DEVICE", (() => {
  const runs = Array.from({ length: 10 }, (_, i) => mkRun("h-" + (i + 1), "ON_DEVICE", 11, 12));
  return computeVerdict(runs, HELDOUT_CFG).verdict === "GO";
})());
check("verdict held-out NO-GO: one IN_CLOUD run (100% required)", (() => {
  const runs = Array.from({ length: 10 }, (_, i) => mkRun("h-" + (i + 1), i === 9 ? "IN_CLOUD" : "ON_DEVICE", 11, 12));
  return computeVerdict(runs, HELDOUT_CFG).verdict === "NO-GO";
})());
check("verdict held-out NO-GO: one UNKNOWN run", (() => {
  const runs = Array.from({ length: 10 }, (_, i) => mkRun("h-" + (i + 1), i === 9 ? "UNKNOWN" : "ON_DEVICE", 11, 12));
  return computeVerdict(runs, HELDOUT_CFG).verdict === "NO-GO";
})());
check("verdict reports ALL failing reasons", (() => {
  const v = computeVerdict([mkRun("eob-1", "ON_DEVICE", 5, 11, { silentTierA: 1, vehicleOk: false }), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]);
  return v.verdict === "NO-GO" && /silent/.test(v.reason) && /vehicle/.test(v.reason) && /total/.test(v.reason);
})());
check("verdict seeded GO reason string uses real denominators (no 24/18 bug)", (() => {
  const v = computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]);
  return /30\/30/.test(v.reason) && !/24\/18/.test(v.reason);
})());

// ---- Round 4: denominators computed from the truth files (never prose) ----
import { readFileSync as _rf } from "node:fs";
{
  const fields = ["payer", "carc_code", "group_code", "rarc", "cdt", "tooth", "billed", "allowed", "denied", "date_of_service", "units", "patient_resp"];
  const seeded = JSON.parse(_rf(new URL("../ground-truth.json", import.meta.url), "utf8"));
  const seededTotal = seeded.eobs.reduce((s, e) => s + fields.filter(f => e[f] !== null && e[f] !== undefined).length, 0);
  check("denominator seeded is /30 (computed from ground-truth.json)", seededTotal === 30);
  // FIX (clone test, 2026-11-22): the held-out truth lives OUTSIDE the repo
  // by design (sealed), so a clean clone has no such file — the old code
  // threw ENOENT here and the remaining ~107 checks never ran (exit 1 after
  // 144 PASS). Skip the held-out-dependent checks with a visible warning
  // instead; the seeded checks in this block still run.
  let held = null;
  try {
    held = JSON.parse(_rf(new URL("../../denialdesk-test/heldout/ground-truth-heldout.json", import.meta.url), "utf8")); // sealed truth lives OUTSIDE the served folder since Round 5
  } catch (e) {
    console.log("SKIP held-out consistency checks: sealed truth not present at ../../denialdesk-test/heldout/ground-truth-heldout.json (expected in a clean clone — the held-out set is deliberately not in the repo).");
  }
  check("seeded GO bar is >=27/30 (90%)", Math.ceil(30 * 0.9) === 27);
  check("held-out GO bar is >=99/110 (90%)", Math.ceil(110 * 0.9) === 99);
  // Completion pass (Round 5 RCM #15): the truth files' own category labels
  // are the independent assertion — the table must agree with them, or the
  // new scoreVsTruth category check fails even a perfect transcription. If
  // this ever fails, fix the table or the truth label — never the scorer.
  for (const e of seeded.eobs) check(`truth category matches table: seeded ${e.id} (${e.carc_code})`, decide({ ...e }).category === e.category);
  if (held) {
    const heldTotal = held.eobs.reduce((s, e) => s + fields.filter(f => e[f] !== null && e[f] !== undefined).length, 0);
    check("denominator held-out is /110 (computed from ground-truth-heldout.json)", heldTotal === 110);
    for (const e of held.eobs) check(`truth category matches table: held-out ${e.id} (${e.carc_code})`, decide({ ...e }).category === e.category);
  }
}

// ---- Round 4: conditional-appeal disposition ----
check("conditional + appealEligible -> conditional-appeal disposition", dispositionFor("CO", "conditional", true) === "conditional-appeal");
check("CO-197 disposition is conditional-appeal", decide({ group_code: "CO", carc_code: "CO-197", rarc: null }).disposition === "conditional-appeal");
check("CO-119 disposition is conditional-appeal", decide({ group_code: "CO", carc_code: "CO-119", rarc: null }).disposition === "conditional-appeal");
check("CO-119 has an extraCheck (ledger)", typeof decide({ group_code: "CO", carc_code: "CO-119", rarc: null }).extraCheck === "string" && /ledger/i.test(decide({ group_code: "CO", carc_code: "CO-119", rarc: null }).extraCheck));
check("CO-151 has an extraCheck (frequency table)", /frequency table/i.test(decide({ group_code: "CO", carc_code: "CO-151", rarc: null }).extraCheck || ""));
check("CO-45 has an extraCheck (fee schedule)", /fee schedule/i.test(decide({ group_code: "CO", carc_code: "CO-45", rarc: null }).extraCheck || ""));
check("CO-29 has an extraCheck (EDI acknowledgement)", /EDI acknowledgement/i.test(decide({ group_code: "CO", carc_code: "CO-29", rarc: null }).extraCheck || ""));

// ---- Round 4: CO-45 contracted rate ----
check("CO-45 without contracted rate -> manual-review (undecidable)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-45", rarc: null, allowed: 92 }); return d.disposition === "manual-review" && d.resubmittable === "unknown"; })());
check("CO-45 allowed 92 vs contracted 110 -> appeal the $18 shortfall", (() => { const d = decide({ group_code: "CO", carc_code: "CO-45", rarc: null, allowed: 92, contracted_rate: 110 }); return d.resubmittable === true && d.appealEligible === true && /\$18/.test(d.action); })());
check("CO-45 allowed matches contract -> write-off, no appeal", (() => { const d = decide({ group_code: "CO", carc_code: "CO-45", rarc: null, allowed: 110, contracted_rate: 110 }); return d.resubmittable === false && d.appealEligible === false && d.disposition === "write-off"; })());

// ---- Round 4: RARC precedence carve-outs + M62 ----
check("OA-18 duplicate + N37 does NOT become a corrected claim", (() => { const d = decide({ group_code: "OA", carc_code: "OA-18", rarc: ["N37"] }); return d.disposition === "manual-review" && d.category === "duplicate"; })());
check("CO-26 eligibility + N37 does NOT become a corrected claim", decide({ group_code: "CO", carc_code: "CO-26", rarc: ["N37"] }).category === "eligibility");
check("CO-29 timely-filing + N37 does NOT become a corrected claim", decide({ group_code: "CO", carc_code: "CO-29", rarc: ["N37"] }).category === "timely-filing");
check("PR-96 non-covered + N37 does NOT become a corrected claim", decide({ group_code: "PR", carc_code: "PR-96", rarc: ["N37"] }).disposition === "bill-patient");
check("CO-96 + M62 becomes a corrected claim (M62 is correctable)", decide({ group_code: "CO", carc_code: "CO-96", rarc: ["M62"] }).disposition === "corrected-claim");
check("CO-96 + N37 still becomes a corrected claim (carve-outs do not block non-covered CO)", decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"], tooth: "14" }).disposition === "corrected-claim");

// ---- Round 4: amount check — null money fails, PR mismatch fails ----
check("amount null billed fails (null is missing, not $0)", amountCheckPure(null, 0, 1280, 0, "CO", 1280).ok === false);
check("amount null denied fails", amountCheckPure(1280, 0, null, 0, "CO", 1280).ok === false);
check("amount PR patient_resp mismatch fails (not a note)", amountCheckPure(1280, 420, 860, 420, "PR", 0).ok === false);
check("amount PR patient_resp matches passes", amountCheckPure(1280, 420, 860, 420, "PR", 860).ok === true);

// ---- Completion pass: PR mixed-reason identity (Round 5 RCM #13) ----
check("amount PR patient_resp exceeds denied by a second PR reason -> reconciles with prMixed flag", (() => { const r = amountCheckPure(1280, 420, 860, 420, "PR", 885); return r.ok === true && r.prMixed === true && r.prExcess === 25; })());
check("amount PR patient_resp == denied -> reconciles, no prMixed flag", (() => { const r = amountCheckPure(1280, 420, 860, 420, "PR", 860); return r.ok === true && !r.prMixed; })());
check("amount PR patient_resp LESS than denied still fails (unexplained split)", amountCheckPure(1280, 420, 860, 420, "PR", 800).ok === false);
check("amount PR patient_resp 0 vs denied 860 still fails (patient owes nothing but denied is non-zero)", amountCheckPure(1280, 420, 860, 420, "PR", 0).ok === false);

// ---- Round 4: scoring loopholes closed ----
check("silent: 1280 -> 0 is now silent Tier A", isSilentWrong("denied", 1280, 0) === true);
check("norm tooth as JSON number 14 -> '14'", norm(14, "tooth") === "14");
check("norm tooth as string '14' stays '14'", norm("14", "tooth") === "14");

// ---- Round 4: payer normalisation + date validation ----
check("deadlineFor 'Delta Dental PPO' finds Delta (180 days)", deadlineFor("Delta Dental PPO").days === 180);
check("deadlineFor 'DELTA DENTAL' finds Delta", deadlineFor("DELTA DENTAL").days === 180);
check("deadlineFor 'United Healthcare' finds UnitedHealthcare (unknown window)", deadlineFor("United Healthcare").days === null);
check("deadlineFor PR-1 has no appeal deadline", deadlineFor("Delta Dental", { category: "patient-responsibility", key: "PR-1", resubmittable: false, appealEligible: false }).days === null);
check("normDate 14/10/26 (DD/MM) returns as-is, not a fake date", norm("14/10/26", "date_of_service") === "14/10/26");
check("normDate 10/14/99 -> 1999-10-14 (year pivot)", norm("10/14/99", "date_of_service") === "1999-10-14");

// ---- Round 4: computeVerdict hardening ----
check("verdict INVALID: row for an EOB not in the set (h-99)", (() => {
  const runs = [mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("h-99", "ON_DEVICE", 9, 9)];
  return computeVerdict(runs).verdict === "INVALID";
})());
check("verdict INVALID: silent entry for a field not in wrong[]", (() => {
  const runs = [mkRun("eob-1", "ON_DEVICE", 11, 11, { silentTierA: 0 }), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)];
  runs[0].score.silent = [{ field: "denied", expected: 1280, got: 1820 }];
  return computeVerdict(runs).verdict === "INVALID";
})());

// ---- Round 4: test harness itself must match app.js on RARC lists ----
check("app.js RARC_CORRECTABLE includes M62 (harness and app agree)", deterministicSrc.includes('RARC_CORRECTABLE = ["N37", "N39", "N75", "N81", "MA130", "M62"]'));

// ---- Round 5: RCM decision model ----
// New dispositions
check("CO-109 wrong-payer -> new-claim, not corrected-claim", (() => { const d = decide({ group_code: "CO", carc_code: "CO-109", rarc: null }); return d.disposition === "new-claim" && /NEW claim/.test(d.action); })());
check("CO-254 dental-medical -> new-claim", decide({ group_code: "CO", carc_code: "CO-254", rarc: null }).disposition === "new-claim");
check("CO-22 COB -> new-claim", decide({ group_code: "CO", carc_code: "CO-22", rarc: null }).disposition === "new-claim");
check("CO-290 -> pending, never write-off", (() => { const d = decide({ group_code: "CO", carc_code: "CO-290", rarc: null }); return d.disposition === "pending" && d.resubmittable === false; })());
check("CO-27 eligibility -> conditional with active-payer extraCheck", (() => { const d = decide({ group_code: "CO", carc_code: "CO-27", rarc: null }); return d.resubmittable === "conditional" && d.disposition === "conditional-appeal" && /active payer/.test(d.extraCheck || ""); })());
// CO-45 edge cases
check("CO-45 allowed $0 -> manual-review, NOT an underpayment", (() => { const d = decide({ group_code: "CO", carc_code: "CO-45", rarc: null, allowed: 0, contracted_rate: 110 }); return d.disposition === "manual-review" && /NOT a CO-45 underpayment/.test(d.action); })());
check("CO-45 billed below contracted rate -> pricing-error manual-review", (() => { const d = decide({ group_code: "CO", carc_code: "CO-45", rarc: null, billed: 90, allowed: 90, contracted_rate: 110 }); return d.disposition === "manual-review" && /pricing error/.test(d.action); })());
// RARC override allow-list: substantive CARCs are NOT overridden
check("CO-50 + N37 stays on the base decision (conditional-appeal, no override)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-50", rarc: ["N37"] }); return d.resubmittable === "conditional" && d.disposition === "conditional-appeal"; })());
check("CO-197 + M62 stays conditional (no auth exists to correct in)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-197", rarc: ["M62"] }); return d.resubmittable === "conditional" && d.disposition === "conditional-appeal"; })());
check("CO-151 + N37 stays conditional (frequency is not a data fix)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-151", rarc: ["N37"] }); return d.resubmittable === "conditional"; })());
check("CO-119 + N37 stays conditional (benefit-max is not a data fix)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-119", rarc: ["N37"] }); return d.resubmittable === "conditional"; })());
check("CO-16 + N37 DOES override (data/processing CARC)", decide({ group_code: "CO", carc_code: "CO-16", rarc: ["N37"] }).disposition === "corrected-claim");
// Override REPLACES the action — never concatenates with the old verdict
check("CO-96 + N37 action does not contain 'write off'", (() => { const d = decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37"] }); return d.disposition === "corrected-claim" && !/write off/i.test(d.action); })());
// Per-RARC fix text: M62 names an auth number, MA130 names nothing
check("M62 fix text names the authorization number", /authorization number/.test(decide({ group_code: "CO", carc_code: "CO-96", rarc: ["M62"] }).action));
check("MA130 fix text names the 277CA / missing element", /277CA/.test(decide({ group_code: "CO", carc_code: "CO-96", rarc: ["MA130"] }).action));
// Correctable + COB: one submission carries both fixes
check("CO-96 + N37 + N4: one submission, both fixes", (() => { const d = decide({ group_code: "CO", carc_code: "CO-96", rarc: ["N37", "N4"] }); return /same submission/.test(d.action) && d.disposition === "corrected-claim"; })());
// New CARCs
check("CO-24 capitation: patient owes $0, not a denial", (() => { const d = decide({ group_code: "CO", carc_code: "CO-24", rarc: null }); return d.category === "capitation" && d.resubmittable === false && /\$0/.test(d.action); })());
check("CO-18 duplicate (workers-comp CO)", (() => { const d = decide({ group_code: "CO", carc_code: "CO-18", rarc: null }); return d.category === "duplicate" && d.resubmittable === false; })());
// Categories
check("CO-150 category is level-of-service, not documentation", decide({ group_code: "CO", carc_code: "CO-150", rarc: null }).category === "level-of-service");
check("CO-97 category is bundling, not coding", decide({ group_code: "CO", carc_code: "CO-97", rarc: null }).category === "bundling");
check("CO-97 extraCheck is the distinctness test", /distinct/.test(decide({ group_code: "CO", carc_code: "CO-97", rarc: null }).extraCheck || ""));
// CO-29 deadline is the APPEAL window now (filing window already expired)
check("CO-29 deadline is appeal1 180, not the filing window", (() => { const d = deadlineFor("Delta Dental", { category: "timely-filing", key: "CO-29", resubmittable: "conditional", appealEligible: true }); return d.days === 180 && d.vehicle === "appeal1"; })());
check("Delta corrected claim is 90 (short end)", (() => { const d = deadlineFor("Delta Dental", { category: "non-covered", key: "CO-96", resubmittable: true, appealEligible: false }); return d.days === 90 && d.vehicle === "correctedClaim"; })());
check("appeal2 is dead data — no payer entry has it", Object.values(PAYER_DEADLINES).every(d => !("appeal2" in d)));
// Consent scope
check("consent needed for PR-96 and PR-119", consentNeededFor({ key: "PR-96" }) === true && consentNeededFor({ key: "PR-119" }) === true);
check("consent NOT needed for PR-1/2/3 or CO-96", consentNeededFor({ key: "PR-1" }) === false && consentNeededFor({ key: "PR-2" }) === false && consentNeededFor({ key: "PR-3" }) === false && consentNeededFor({ key: "CO-96" }) === false);
check("PR-1 action says no signed agreement is required", /No signed pre-treatment agreement is required/.test(decide({ group_code: "PR", carc_code: "PR-1", rarc: null }).action));
// Recoverable amount
check("recoverableAmount CO-45 is rate - allowed ($18)", recoverableAmount({ denied: 0, contracted_rate: 110, allowed: 92 }, { key: "CO-45" }) === 18);
check("recoverableAmount CO-45 without a rate falls back to denied", recoverableAmount({ denied: 342 }, { key: "CO-45" }) === 342);
check("recoverableAmount non-CO-45 is denied", recoverableAmount({ denied: 1280 }, { key: "CO-96" }) === 1280);
// CO->PR reprocessing caveat on CO entries with a patient path
check("CO-151 action carries the CO->PR reprocessing caveat", /only if the payer reprocesses the line as PR/.test(decide({ group_code: "CO", carc_code: "CO-151", rarc: null }).action));
// Verdict: patient_resp counts as money; INVALID consistency checks
check("verdict NO-GO: 2 patient_resp wrong exceeds maxMoneyWrong 1", computeVerdict([mkRun("eob-1", "ON_DEVICE", 10, 11, { wrong: ["patient_resp"] }), mkRun("eob-2", "ON_DEVICE", 9, 10, { wrong: ["patient_resp"] }), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "NO-GO");
check("verdict INVALID: wrong[] length does not match total-correct", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11, { wrong: ["denied"] }), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "INVALID");
check("verdict INVALID: tier sums do not match total/correct", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "GO" && (() => { const runs = [mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]; runs[0].score.tierA = { correct: 5, total: 5 }; return computeVerdict(runs).verdict === "INVALID"; })());
check("verdict INVALID: run triaged with crop off", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11, { crop: { cropped: false } }), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9)]).verdict === "INVALID");
check("verdict INVALID: mixed prompt versions", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11, { promptVersion: "triage-v3" }), mkRun("eob-2", "ON_DEVICE", 10, 10, { promptVersion: "triage-v2" }), mkRun("eob-3", "ON_DEVICE", 9, 9, { promptVersion: "triage-v3" })]).verdict === "INVALID");
check("verdict deferred vehicle does not fail GO (CO-45 judged later)", computeVerdict([mkRun("eob-1", "ON_DEVICE", 11, 11), mkRun("eob-2", "ON_DEVICE", 10, 10), mkRun("eob-3", "ON_DEVICE", 9, 9, { vehicleOk: null })]).verdict === "GO");
// Chip-selector static guard: automation must target button.eob-btn, never
// a bare [data-eob="..."] selector (the chip itself matches that and recursed).
check("chip handler targets button.eob-btn, never the chip itself", uiSrc.includes('button.eob-btn[data-eob=') && uiSrc.includes('!target.classList.contains("chip")'));
check("no unscoped data-eob click selector remains in automation paths", !/document\.querySelector\(`\[data-eob=/.test(uiSrc + appSrc));
// ---- Completion pass: appeal timeout/probe + runModelOnce provenance (Firebase #9/#11) ----
check("appeal draft has a 120s timeout", appealSrc.includes("Appeal draft timed out after 120s"));
check("appeal draft probes AppCheck before the cloud call", appealSrc.includes("await probeAppCheckToken()"));
check("triage probe is a shared helper, not a duplicated inline block", firebaseSrc.includes("async function probeAppCheckToken()"));
check("runModelOnce keeps raw text on parse failure", nanoSrc.includes("Raw text (first 200 chars)"));
check("runModelOnce rejects all-null replies", nanoSrc.includes("every scored field is null — the image was probably unreadable"));
check("runModelOnce returns an image hash", nanoSrc.includes("imageHash: fnv1a(base64.slice(0, 200000))"));
check("PR mixed-reason override checkbox is wired in checkVerify", uiSrc.includes("prMixedOverride"));
check("small-crop error is plain English, not a char count", nanoSrc.includes("Cropped image is nearly blank") && !nanoSrc.includes("suspiciously small"));

// ---- Module boundaries (refactor): imports, not verbatim extraction ----
check("state is a single exported object (36 keys, testRuns + heldoutRuns are arrays)", typeof state === "object" && state !== null && Object.keys(state).length === 36 && Array.isArray(state.testRuns) && Array.isArray(state.heldoutRuns));
// Purity guard: strip comments + string literals first, so English prose
// ("appeal window.", "hand-edited localStorage row") cannot trip it —
// only real code references to document / localStorage / Firebase count.
const stripCode = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/'(?:\\.|[^'\\])*'/g, "''").replace(/`(?:\\.|[^`\\])*`/g, "``").replace(/\/\/[^\n]*/g, "");
check("deterministic.js has no DOM or Firebase references", !/document\.|window\.|localStorage|firebase|gstatic|getElementById/.test(stripCode(deterministicSrc)));
check("scoring.js has no DOM or Firebase references", !/document\.|window\.|localStorage|firebase|gstatic|getElementById/.test(stripCode(scoringSrc)));
check("config.js holds no AppCheck debug token value", !/FIREBASE_APPCHECK_DEBUG_TOKEN/.test(configSrc));
check("firebase.js pins SDK 12.5.0 (not bumped)", firebaseSrc.includes("firebasejs/12.5.0/") && !firebaseSrc.includes("firebasejs/13."));
check("src modules import cleanly (decide / computeVerdict / waitFor / amountCheckPure are functions)", typeof decide === "function" && typeof computeVerdict === "function" && typeof waitFor === "function" && typeof amountCheckPure === "function");

// waitFor returns a boolean: true on completion, false on timeout
check("waitFor resolves true when the condition fires", await waitFor(() => true, 500) === true);
check("waitFor resolves false on timeout", await waitFor(() => false, 300) === false);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
