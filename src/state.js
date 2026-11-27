/* DenialDesk — shared mutable state.
   ONE exported object holds every piece of mutable state the modules share
   (the monolith's bare let/const globals). All other modules read/write
   state.x and never keep a second copy. Persist/load helpers live here too;
   every localStorage access is guarded so a missing/corrupt store can never
   break module load (a malformed persisted run used to throw at load and
   kill every listener below it). */
export const FALLBACK_TRUTH = {
  "eob-1": { payer: "Delta Dental", carc_code: "CO-96", group_code: "CO", rarc: ["N37"], cdt: "D2740", tooth: "14", billed: 1280.0, allowed: 0.0, denied: 1280.0, date_of_service: "10/14/26", units: null, patient_resp: 1280.0, claim_no: "CLM-DD-552018", category: "non-covered" },
  "eob-2": { payer: "MetLife", carc_code: "CO-197", group_code: "CO", rarc: null, cdt: "D4341", tooth: "19", billed: 342.0, allowed: 0.0, denied: 342.0, date_of_service: "10/19/26", units: null, patient_resp: 342.0, claim_no: "CLM-ML-781122", category: "authorization" },
  "eob-3": { payer: "Cigna", carc_code: "CO-151", group_code: "CO", rarc: null, cdt: "D1110", tooth: null, billed: 185.0, allowed: 0.0, denied: 185.0, date_of_service: "10/21/26", units: null, patient_resp: 185.0, claim_no: "CLM-CI-904517", category: "frequency" },
};
export const EOB_FILES = { "eob-1": "eobs/eob-1-delta-dental.png", "eob-2": "eobs/eob-2-metlife.png", "eob-3": "eobs/eob-3-cigna.png" };
export const HELDOUT_FILES = { "h-1": "eobs-heldout/h-1-aetna.png", "h-2": "eobs-heldout/h-2-unitedhealthcare.png", "h-3": "eobs-heldout/h-3-guardian.png", "h-4": "eobs-heldout/h-4-humana.png", "h-5": "eobs-heldout/h-5-anthem.png", "h-6": "eobs-heldout/h-6-delta-dental.png", "h-7": "eobs-heldout/h-7-metlife.png", "h-8": "eobs-heldout/h-8-cigna.png", "h-9": "eobs-heldout/h-9-aetna.png", "h-10": "eobs-heldout/h-10-unitedhealthcare.png" };

export const state = {
  currentSet: "seeded", // "seeded" | "heldout" — which set the current EOB belongs to
  heldoutTruth: null, // SEALED: loaded only via the in-app file picker, kept in memory only, never persisted, never exported, never fetched
  heldoutRuns: [],
  groundTruth: { ...FALLBACK_TRUTH },
  groundTruthLoaded: false, // true once ground-truth.json has loaded (else the fallback copy above is in use)
  groundTruthLoadError: false, // true if the fetch failed — a seeded triage then says so
  currentEobId: null,
  currentImageDataUrl: null,
  currentMime: "image/png",
  currentParsed: null,
  currentDecision: null,
  verified: false,
  lastSource: null, // "ON_DEVICE" | "IN_CLOUD" | null — set by the triage run that produced the current verdict
  atRiskTotal: 0,
  testRuns: [],
  atRiskByEob: {}, // at-risk counts ONLY resubmittable===true, once per EOB; conditional/unknown never count
  ai: null,
  nanoModel: null,
  nanoTestModel: null, // ONLY_ON_DEVICE model, cached separately from the demo model
  appCheckRef: null, // kept for the getToken probe in the triage handler
  triageSeq: 0,
  eobLoadSeq: 0, // completion signals for Run-all (never poll status text)
  experimentRunning: false, // one run at a time: triage, run-all, repeats, baseline, ablation
  currentAttemptSource: "manual", // "manual" | "run-all" | "run-heldout" | "repeats" | "baseline" | "ablation" — recorded on every attempt
  lastEobLoadOk: false, // set by the EOB loader; run-all aborts on a failed load instead of triaging the wrong image
  amountOk: false, // set by runAmountCheck; checkVerify() requires it
  prMixedActive: false,
  prMixedExcess: 0,
  runAllStop: false,
  runHeldoutStop: false,
  repeatsStop: false,
  baselineStop: false,
  ablationStop: false,
  baselineRuns: [],
  ablationRuns: [],
  appealEvals: [],
};

export function persistTestRuns() { try { localStorage.setItem("denialdesk-test-runs", JSON.stringify(state.testRuns)); } catch (e) {} }
export function loadTestRuns() {
  // Validate shape AND schema version before computeVerdict ever sees a run:
  // one malformed persisted run used to throw at module load and kill every
  // listener below it. Pre-Round-3 runs (9-field scorer, no schemaVersion)
  // are dropped — they are not comparable to 12-field runs.
  try {
    const raw = localStorage.getItem("denialdesk-test-runs");
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const valid = arr.filter(r => r && typeof r.eob === "string" && ["ON_DEVICE", "IN_CLOUD", "UNKNOWN"].includes(r.source) && r.schemaVersion === "r3-12field" && r.score && typeof r.score.correct === "number" && typeof r.score.total === "number" && r.score.total > 0 && r.score.correct >= 0 && r.score.correct <= r.score.total && Array.isArray(r.score.wrong) && Array.isArray(r.score.silent));
    if (valid.length !== arr.length) console.warn("[DenialDesk] dropped " + (arr.length - valid.length) + " persisted test runs (malformed or pre-Round-3 scorer)");
    return valid;
  } catch (e) { return []; }
}
export function persistAtRisk() { try { localStorage.setItem("denialdesk-at-risk", JSON.stringify(state.atRiskByEob)); } catch (e) {} }
export function persistHeldoutRuns() { try { localStorage.setItem("denialdesk-heldout-runs", JSON.stringify(state.heldoutRuns)); } catch (e) {} }
export function loadHeldoutRuns() {
  try {
    const raw = localStorage.getItem("denialdesk-heldout-runs");
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(r => r && typeof r.eob === "string" && ["ON_DEVICE", "IN_CLOUD", "UNKNOWN"].includes(r.source) && r.schemaVersion === "r3-12field" && r.score && typeof r.score.correct === "number" && typeof r.score.total === "number" && r.score.total > 0 && r.score.correct >= 0 && r.score.correct <= r.score.total && Array.isArray(r.score.wrong) && Array.isArray(r.score.silent));
  } catch (e) { return []; }
}
export function loadAtRisk() {
  try {
    const raw = localStorage.getItem("denialdesk-at-risk");
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === "object") {
        const clean = {};
        for (const [k, v] of Object.entries(o)) if (typeof v === "number" && isFinite(v)) clean[k] = v; // hand-edited or corrupt values are dropped, not displayed
        return clean;
      }
    }
  } catch (e) {}
  return {};
}

// Baseline / ablation / appeal-eval runs are plain JSON arrays in
// localStorage; a corrupt entry falls back to [] rather than breaking load.
function loadJsonArray(key) {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

state.testRuns = loadTestRuns();
state.heldoutRuns = loadHeldoutRuns();
state.atRiskByEob = loadAtRisk();
state.atRiskTotal = Object.values(state.atRiskByEob).reduce((s, v) => s + v, 0);
state.baselineRuns = loadJsonArray("denialdesk-baseline-runs");
state.ablationRuns = loadJsonArray("denialdesk-ablation-runs");
state.appealEvals = loadJsonArray("denialdesk-appeal-evals");
