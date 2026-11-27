/* DenialDesk — model-call layer.
   Owns the per-run generateContent calls: runModelOnce (shared by the cloud
   baseline and the no-crop ablation) and runTriageCall (the triage path:
   PREFER_ON_DEVICE with cloud fallback). Both enforce the 120s timeout,
   the parse / all-null handling, and the image hash provenance.
   Split from firebase.js: firebase.js builds models (SDK setup, prompt,
   schema), nano.js calls them. Neither module touches the verdict card or
   the frozen test runs — callers score and store separately. */
import { TRIAGE_PROMPT, fnv1a } from "./firebase.js";
import { FIELDS, normSource } from "./scoring.js";

export async function runModelOnce(model, dataUrl) {
  const base64 = dataUrl.split(",")[1];
  if (!base64 || base64.length < 1000) throw new Error("Cropped image is nearly blank — the crop band is probably on an empty part of the EOB, not the pink denial line. Move the band onto the denial line and try again.");
  const byteLen = Math.floor(base64.length * 3 / 4);
  if (byteLen > 20 * 1024 * 1024) throw new Error("Image is over the 20 MB cap.");
  const mime = dataUrl.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
  const callStart = performance.now();
  const result = await Promise.race([
    model.generateContent([TRIAGE_PROMPT, { type: "inlineData", inlineData: { data: base64, mimeType: mime } }]),
    new Promise((_, rej) => setTimeout(() => rej(new Error("generateContent timed out after 120s")), 120000)),
  ]);
  const latencyMs = Math.round(performance.now() - callStart);
  const text = result.response.text();
  if (!text || !text.trim()) throw new Error("Model returned empty text.");
  let parsed;
  // Keep the raw text on a parse failure (Round 5 Firebase #11): the old
  // code discarded it, so a non-JSON reply was undebuggable — the first
  // 200 characters are enough to see what the model actually returned.
  try { parsed = JSON.parse(text); } catch (e) { throw new Error("Model returned text that is not JSON. Raw text (first 200 chars): " + text.slice(0, 200)); }
  if (!parsed || typeof parsed !== "object") throw new Error("Model returned JSON that is not an object.");
  // All-null rejection (same as triage): an all-null reply is a model
  // failure, not a 0/12 score that looks like a measured result.
  if (FIELDS.every(f => parsed[f] === null || parsed[f] === undefined)) throw new Error("Model returned JSON but every scored field is null — the image was probably unreadable (wrong crop or blank image). Adjust the crop and try again.");
  for (const f of ["billed", "allowed", "denied", "patient_resp"]) if (typeof parsed[f] === "string") { const n = Number(parsed[f].replace(/[$,]/g, "")); parsed[f] = isFinite(n) ? n : null; }
  if (typeof parsed.units === "string") { const n = Number(parsed.units); parsed.units = isFinite(n) ? n : null; }
  // Image hash provenance (same fnv1a hash as triage): a baseline/ablation
  // run can be shown to have run on the same cropped image as the graded run.
  return { parsed, latencyMs, source: normSource(result.response.inferenceSource), imageHash: fnv1a(base64.slice(0, 200000)) };
}
// The triage generateContent call (PREFER_ON_DEVICE with cloud fallback),
// extracted from the triage click handler in the monolith. Same 120s timeout,
// same parse / all-null handling, same string-money coercion, same image hash.
// Returns { parsed, latencyMs, source, rawSource, imageHash }.
// NOTE: on a JSON parse failure the monolith wrote the raw text to #rawOut
// and then threw — but the handler's catch immediately called clearVerdict(),
// which reset #rawOut to "—", so the raw text was never actually visible.
// This version throws the same message without the dead write.
export async function runTriageCall(model, dataUrl) {
  const base64 = dataUrl.split(",")[1];
  if (!base64 || base64.length < 1000) throw new Error("Cropped image is nearly blank — the crop band is probably on an empty part of the EOB, not the pink denial line. Move the band onto the denial line (check the preview under Step 1) and try again.");
  const byteLen = Math.floor(base64.length * 3 / 4);
  if (byteLen > 20 * 1024 * 1024) throw new Error("Cropped image is " + Math.round(byteLen / 1024 / 1024) + " MB — over the 20 MB cap. Tighten the crop or downscale the EOB first.");
  const mime = dataUrl.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
  const callStart = performance.now();
  // generateContent has no built-in timeout — a hung model would freeze the
  // run-all loop. 120s cap; the underlying call keeps running in the
  // background but nothing reads it afterwards.
  let genTimer = null;
  const result = await Promise.race([
    model.generateContent([TRIAGE_PROMPT, { type: "inlineData", inlineData: { data: base64, mimeType: mime } }]),
    new Promise((_, rej) => { genTimer = setTimeout(() => rej(new Error("generateContent timed out after 120s — the model did not answer")), 120000); }),
  ]).finally(() => { if (genTimer) clearTimeout(genTimer); });
  const latencyMs = Math.round(performance.now() - callStart);
  const rawSource = result.response.inferenceSource;
  const source = normSource(rawSource);
  const text = result.response.text();
  if (!text || !text.trim()) throw new Error("Model returned empty text — no JSON to score. This is a model failure, logged as an infra row.");
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (e) { throw new Error("Model returned text that is not JSON — see Raw model output. " + (e && e.message ? e.message : "")); }
  if (!parsed || typeof parsed !== "object") throw new Error("Model returned JSON that is not an object.");
  if (FIELDS.every(f => parsed[f] === null || parsed[f] === undefined)) throw new Error("Model returned JSON but every scored field is null — the image was probably unreadable (wrong crop or blank image). Adjust the crop and try again.");
  // Coerce string money (a schema violation by the model) instead of failing
  // the amount check on a type error; the raw text stays visible in Raw output.
  for (const f of ["billed", "allowed", "denied", "patient_resp"]) if (typeof parsed[f] === "string") { const n = Number(parsed[f].replace(/[$,]/g, "")); parsed[f] = isFinite(n) ? n : null; }
  if (typeof parsed.units === "string") { const n = Number(parsed.units); parsed.units = isFinite(n) ? n : null; }
  return { parsed, latencyMs, source, rawSource, imageHash: fnv1a(base64.slice(0, 200000)) };
}
