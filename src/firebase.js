/* DenialDesk — Firebase AI Logic layer.
   Owns the SDK imports (vendored locally from npm firebase@12.5.0 — do NOT
   bump: 13.x is a breaking major, deferred until a live run proves 12.5.0),
   app/AppCheck setup, model construction, the AppCheck token probe, and the
   triage prompt + JSON schema. It does NOT make per-run generateContent calls
   — that is nano.js. The split: firebase.js builds models, nano.js calls them.
   The model instances live in state.js (state.ai / nanoModel /
   nanoTestModel / appCheckRef). The only DOM touch here is probeAppCheckToken
   updating #appcheckStatus (imported $ from ui.js); ui.js never imports
   this module, so there is no import cycle.
   Vendored, not CDN: the imports below used to be gstatic URLs
   (https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js,
   https://www.gstatic.com/firebasejs/12.5.0/firebase-app-check.js,
   https://www.gstatic.com/firebasejs/12.5.0/firebase-ai.js). Those fail in
   headless Chrome on this VM (net::ERR_TUNNEL_CONNECTION_FAILED), so the SDK
   is vendored under src/vendor/ (see src/vendor/README.md for versions) and
   resolved by the import map in index.html — zero CDN dependency at runtime. */
import { initializeApp, getApp } from "@firebase/app";
import { initializeAppCheck, getToken, CustomProvider } from "@firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "@firebase/ai"; // SDK 12.5.0 is the exact minimum for inferenceSource; schema is plain JSON, no Schema helper needed. NOTE (Round 4): latest is 13.3.0 (11 Nov 2026) — bump deferred until a live Nano run confirms the pinned version still works; do not bump blind before the test.
import { FIREBASE_CONFIG, CLOUD_MODEL } from "./config.js";
import { state } from "./state.js";
import { $ } from "./ui.js";

// AppCheck debug provider is enabled in index.html (classic script, localhost
// only) BEFORE this module loads — see the Firebase docs, Step 4. Nothing here.

// Plain JSON schema (the Firebase docs allow plain JSON or the Schema helper;
// the helper is "recommended", not required). Constraints follow the docs'
// Example 2: nullable: false on every required property, descriptions on every
// property, enum/pattern where the value set is closed. Whether Nano honours
// `nullable` on-device is UNPROVEN — it is a Gemini-schema concept, and Chrome's
// Prompt API documents a JSON Schema subset; a live run must prove it before
// the schema grows further.

export const TRIAGE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    payer: { type: "string", nullable: false, description: "Payer name as printed on the EOB." },
    carc_code: { type: "string", nullable: false, pattern: "^(CO|PR|OA|CR|PI)-[0-9]+$", description: "Claim Adjustment Reason Code with its group prefix, e.g. CO-96, PR-119, OA-18." },
    group_code: { type: "string", nullable: false, enum: ["CO", "PR", "OA", "CR", "PI"], description: "Group code as printed: CO contractual obligation, PR patient responsibility, OA other adjustment, CR correction/reversal, PI payer-initiated." },
    rarc: { type: "array", items: { type: "string", pattern: "^[A-Z]{1,2}[0-9]+$" }, nullable: true, description: "ALL RARC codes printed for the denial line, as a list, e.g. [\"N37\"] or [\"N37\", \"N75\"]. Use null if none printed. Do NOT use N4 for tooth — N4 means prior-carrier EOB missing." },
    cdt: { type: "string", nullable: false, pattern: "^D[0-9]{4}$", description: "CDT procedure code for the denial line, e.g. D2740." },
    tooth: { type: "string", nullable: true, pattern: "^([1-9]|[12][0-9]|3[0-2]|[A-T])$", description: "Tooth number (1-32) or letter (A-T) for the denial line, or null if no tooth is shown. Do NOT return N4 or any RARC as the tooth." },
    billed: { type: "number", minimum: 0, nullable: true, description: "Billed amount in dollars for the denial line only." },
    allowed: { type: "number", minimum: 0, nullable: true, description: "Allowed amount in dollars for the denial line only." },
    denied: { type: "number", minimum: 0, nullable: true, description: "Denied amount in dollars for the denial line only." },
    date_of_service: { type: "string", nullable: true, pattern: "^(\\d{1,2}/\\d{1,2}/\\d{2,4}|\\d{4}-\\d{2}-\\d{2})$", description: "Date of service for the denial line as printed, e.g. 10/14/26. Return it in the printed format." },
    units: { type: "number", minimum: 0, nullable: true, description: "Units for the denial line as printed (usually 1). Null if no units column is shown." },
    patient_resp: { type: "number", minimum: 0, nullable: true, description: "Patient Responsibility amount printed for the denial line, or null." },
    claim_no: { type: "string", nullable: true, description: "Claim number printed in the EOB HEADER. The header is OUTSIDE the cropped line, so return null unless the full EOB is visible. Do not guess." },
    notice_date: { type: "string", nullable: true, description: "EOB / notice date printed in the EOB HEADER, e.g. 2026-11-02. The header is OUTSIDE the cropped line, so return null unless the full EOB is visible. Do not guess." },
    primary_payer: { type: "string", nullable: true, description: "Primary payer name if this is a COB line, else null." },
  },
  required: ["payer", "carc_code", "group_code", "cdt", "billed", "allowed", "denied"],
};
export function fnv1a(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }
export function initFirebaseOnce() {
  // Reuse the existing app — calling initializeAppCheck twice throws
  // "already-initialized" and used to warn on every triage.
  let app;
  try { app = getApp(); } catch (e) { app = initializeApp(FIREBASE_CONFIG); }
  if (!state.appCheckRef) {
    // FIX (real E2E, 2026-11-22): initializeAppCheck REQUIRES a provider —
    // the SDK's _activate() ends with state.provider.initialize(app), and the
    // old call passed only { isTokenAutoRefreshEnabled: true }, so every call
    // threw "Cannot read properties of undefined (reading 'initialize')" and
    // state.appCheckRef stayed null. No AI call could ever reach a model, in
    // any browser — the probe then failed with "AppCheck is not initialised".
    // Verified in the vendored SDK (src/vendor/@firebase/app-check):
    // in debug mode the token fetch uses the debug-token exchange and NEVER
    // calls provider.getToken(), so a CustomProvider whose getToken throws
    // is safe for localhost debug runs. Hosted use MUST replace this with a
    // real provider (ReCaptchaV3Provider + site key) — see README, the four
    // publishing steps. Do NOT ship CustomProvider to a hosted demo.
    const provider = new CustomProvider({ getToken: async () => { throw new Error("AppCheck: no attestation provider configured — set up reCAPTCHA in the Firebase console for hosted use."); } });
    try { state.appCheckRef = initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true }); } catch (e) { console.warn("[DenialDesk] initializeAppCheck:", e && e.message ? e.message : e, "(continuing — a real misconfiguration surfaces as a 403 on generateContent)"); }
  }
  return app;
}
// One place that calls initializeDeviceModel(): the triage path and the
// no-crop ablation both use it, so the download happens before grading
// latency starts and a cold cache cannot throw mid-ablation.
// onProgress is a (pct, msg) callback supplied by the caller (ui.showProgress
// in the app). FIX (refactor): the monolith called a bare showProgress here,
// but showProgress was only a local const inside the triage click handler, so
// every call threw ReferenceError before the try — triage and ablation could
// never reach the model. The callback makes the dependency explicit.
export async function initDeviceModel(model, onProgress) {
  const progress = typeof onProgress === "function" ? onProgress : () => {};
  progress(15, "Calling initializeDeviceModel() — first run may download the Nano model; that time is not grading latency.");
  const dl0 = performance.now();
  let failed = false;
  try {
    await Promise.race([
      model.initializeDeviceModel((val) => { if (typeof val === "number") progress(15 + Math.round(val * 20), "Downloading Nano model: " + Math.round(val * 100) + "% — first run only, not grading latency."); }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("initializeDeviceModel timed out after 120s — the model download stalled")), 120000)),
    ]);
  } catch (e) { failed = true; console.log("[DenialDesk] initializeDeviceModel error (record it):", e); }
  return { failed, downloadMs: Math.round(performance.now() - dl0) };
}
/* ---- Triage ----
   Hybrid model, documented form (firebase.google.com/docs/ai-logic/hybrid/web,
   verified 2026-11-19): mode: PREFER_ON_DEVICE, cloud config in inCloudParams,
   on-device schema in onDeviceParams.promptOptions.responseConstraint.
   The old code used inferenceMode: + top-level model:/generationConfig: — that
   shape is cloud-only, not hybrid, and PREFER_ON_DEVICE was never requested. */
export async function getModels(testOnly) {
  const app = initFirebaseOnce();
  if (!state.ai) state.ai = getAI(app, { backend: new GoogleAIBackend() });
  if (testOnly) {
    // Graded test runs must NEVER silently fall back to cloud: a cloud run
    // scored as ON_DEVICE would fake the held-out GO. ONLY_ON_DEVICE fails
    // loudly instead, and the failure is logged as a 0/9 infra row.
    if (state.nanoTestModel) return { ai: state.ai, nanoModel: state.nanoTestModel };
    state.nanoTestModel = getGenerativeModel(state.ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { promptOptions: { responseConstraint: TRIAGE_JSON_SCHEMA } },
    });
    return { ai: state.ai, nanoModel: state.nanoTestModel };
  }
  if (state.nanoModel) return { ai: state.ai, nanoModel: state.nanoModel };
  state.nanoModel = getGenerativeModel(state.ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: {
      model: CLOUD_MODEL,
      generationConfig: { responseMimeType: "application/json", responseSchema: TRIAGE_JSON_SCHEMA },
    },
    onDeviceParams: { promptOptions: { responseConstraint: TRIAGE_JSON_SCHEMA } },
  });
  return { ai: state.ai, nanoModel: state.nanoModel };
}
export async function getCloudTriageModel() {
  // Cloud-only triage model for the baseline: same prompt and schema as Nano,
  // cloud model only. Baseline runs are scored the same way but stored
  // separately and never count toward any GO.
  if (!state.ai) { const app = initFirebaseOnce(); state.ai = getAI(app, { backend: new GoogleAIBackend() }); }
  return getGenerativeModel(state.ai, { model: CLOUD_MODEL, generationConfig: { responseMimeType: "application/json", responseSchema: TRIAGE_JSON_SCHEMA } });
}
export async function getCloudModel() {
  // Independent cloud-only model for the appeal draft — must NOT depend on the
  // hybrid model above, so a hybrid-creation failure cannot kill the draft.
  if (!state.ai) { const app = initFirebaseOnce(); state.ai = getAI(app, { backend: new GoogleAIBackend() }); }
  return getGenerativeModel(state.ai, { model: CLOUD_MODEL, generationConfig: { responseMimeType: "text/plain" } });
}
export async function probeAppCheckToken() {
  initFirebaseOnce();
  const appcheckEl = $("appcheckStatus");
  if (!state.appCheckRef) {
    if (appcheckEl) appcheckEl.textContent = "AppCheck is not initialised — AI calls will likely be blocked (403). Check the Firebase console.";
    throw new Error("AppCheck is not initialised — AI calls will likely be blocked (403). Check the Firebase console (App Check → debug token).");
  }
  const tok = await Promise.race([
    getToken(state.appCheckRef, false),
    new Promise((_, rej) => setTimeout(() => rej(new Error("AppCheck token probe timed out after 10s")), 10000)),
  ]);
  if (!tok || !tok.token) {
    if (appcheckEl) appcheckEl.textContent = "AppCheck token is empty — the AI call will likely be blocked. Check the Firebase console (App Check → debug token).";
    throw new Error("AppCheck token is empty — the AI call will likely be blocked. Check the Firebase console (App Check → debug token).");
  }
  if (appcheckEl) appcheckEl.textContent = "AppCheck token OK.";
  return { ok: true };
}
export const TRIAGE_PROMPT = "Extract ONLY the denied claim line from this dental EOB image — the red/pink row. " +
  "Ignore all paid lines. Return JSON only, with exactly these fields: payer (string), carc_code (string, e.g. CO-96), " +
  "group_code (string — CO, PR, OA, CR or PI as printed), " +
  "rarc (ARRAY of strings or null — ALL RARC codes printed for the line, e.g. [\"N37\"] or [\"N37\", \"N75\"]; null if none printed; do NOT invent one, and do NOT use N4 for tooth), " +
  "cdt (string, e.g. D2740), tooth (string or null — null if no tooth is shown for that line), " +
  "billed (number, dollars), allowed (number, dollars), denied (number, dollars), " +
  "date_of_service (string or null — the date of service for the denial line, as printed), " +
  "units (number or null — units printed for the line, usually 1; null if no units column is shown), " +
  "patient_resp (number or null — Patient Responsibility printed for the line), " +
  "claim_no (string or null — the claim number is in the EOB HEADER, outside the cropped line: return null unless the full EOB is visible), " +
  "notice_date (string or null — the EOB / notice date is in the EOB HEADER, outside the cropped line: return null unless the full EOB is visible), " +
  "primary_payer (string or null — primary payer name if this is a COB line, else null). " +
  "Amounts are numbers, not strings. If a field is unreadable, use null — do not guess.";
