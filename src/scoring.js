/* DenialDesk — scoring + normalisation (pure).
   No DOM, no Firebase imports. scoreVsTruth reads the current case from the
   shared state object (state.currentEobId / currentSet / heldoutTruth /
   groundTruth) — that is its only non-pure input, and it is explicit.
   waitFor lives here because it is pure and shared by ui.js (retry buttons)
   and app.js (run-all / held-out / repeats orchestration). */
import { normalizePayer, decide, _normDate } from "./deterministic.js";
import { state } from "./state.js";

export const FIELDS = ["payer", "carc_code", "group_code", "rarc", "cdt", "tooth", "billed", "allowed", "denied", "date_of_service", "units", "patient_resp"];
export const TIER_A = ["carc_code", "group_code", "billed", "allowed", "denied", "cdt", "tooth", "payer", "date_of_service", "patient_resp"];
export const TIER_B = ["rarc", "units"];
export const SEEDED_CFG = { label: "seeded", eobCount: 3, eobIds: ["eob-1", "eob-2", "eob-3"], minTotalPct: 0.90, minOnDeviceFrac: 2 / 3, requireAllOnDevice: false, minPerEobPct: 0.83, requireVehicleOk: true, maxMoneyWrong: 1, maxTierBSilent: 1, maxLatencyMs: 60000 };
export const HELDOUT_CFG = { label: "held-out", eobCount: 10, eobIds: ["h-1", "h-2", "h-3", "h-4", "h-5", "h-6", "h-7", "h-8", "h-9", "h-10"], minTotalPct: 0.90, requireAllOnDevice: true, minPerEobPct: 0.83, requireVehicleOk: true, maxMoneyWrong: 1, maxTierBSilent: 1, maxLatencyMs: 60000 };
export function _digitDiff(a, b) { let d = 0; const n = Math.max(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++; return d; }
export function _isTransposition(a, b) { return a.length === b.length && a.split("").sort().join("") === b.split("").sort().join("") && a !== b; }
export function isSilentWrong(field, exp, got) {
  // Silent = a plausible-looking wrong value, not a visible null/missing.
  // Hallucinating a value where truth is null IS silent (fabricated plausible number).
  if (got === null || got === undefined) return false;
  if (exp === null || exp === undefined) return true;
  if (field === "rarc") {
    // RARC sets: any difference in a plausible set is silent — the wrong RARC
    // changes the vehicle (corrected claim vs write-off) without looking wrong.
    const e = Array.isArray(exp) ? exp : [exp];
    const g = Array.isArray(got) ? got : [got];
    return JSON.stringify([...e].sort()) !== JSON.stringify([...g].sort());
  }
  if (["billed", "allowed", "denied", "patient_resp"].includes(field)) {
    const e = Number(exp), g = Number(got);
    if (!isFinite(e) || !isFinite(g)) return false;
    if (g === 0) return e !== 0; // $0 where truth is non-zero IS silent — a missed denial looks like a paid line
    if (e === 0) return g > 0 && g <= 1000;
    // Any wrong money within two orders of magnitude is silent: the biller
    // cannot tell from the number alone. This catches decimal slips (1280→128),
    // cross-line swaps (1280→99, reading the paid line's amount) and 1280→2000.
    // Beyond 10x the truth it is visibly wrong.
    return g >= e / 100 && g <= e * 10;
  }
  if (field === "cdt") {
    const sG = String(got).toUpperCase();
    if (/^D\d{4}$/.test(sG)) return true; // any valid-looking wrong CDT is silent (crown read as prophy)
    const sE = String(exp).toUpperCase();
    return _digitDiff(sE, sG) >= 1 || _isTransposition(sE, sG);
  }
  if (field === "tooth") {
    const sG = String(got).toUpperCase();
    if (/^(?:[1-9]|[12][0-9]|3[0-2]|[A-T])$/.test(sG)) return true; // any valid-looking wrong tooth is silent
    const sE = String(exp).toUpperCase();
    return _digitDiff(sE, sG) >= 1 || _isTransposition(sE, sG);
  }
  if (field === "payer") return String(exp).toLowerCase() !== String(got).toLowerCase(); // wrong payer = wrong deadline table
  if (field === "date_of_service" || field === "notice_date") return _normDate(String(got)) !== _normDate(String(exp)) && /^\d/.test(String(got));
  if (field === "units") { const g = Number(got); return isFinite(g) && g >= 1 && g <= 99; }
  if (field === "carc_code" || field === "group_code") {
    // Decision-changing fields: any wrong code is silent — CO-96→CO-97 changes the
    // action, CO→PR flips write-off vs bill-the-patient.
    return String(exp).toUpperCase() !== String(got).toUpperCase();
  }
  return false;
}
export function _normRarcToken(x) {
  // One RARC token (e.g. "N37") — canonicalised WITHOUT re-entering the
  // rarc branch of norm(), which would recurse forever on single tokens.
  if (x === null || x === undefined) return null;
  const s = String(x).trim().replace(/[.,;:]+$/, "");
  if (s === "" || /^(n\/a|none|—|-)$/i.test(s) || s.toLowerCase() === "null") return null;
  if (/^[A-Z]{1,2}\d+$/i.test(s)) return s.toUpperCase();
  return s.toUpperCase();
}
export function norm(v, field) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) { // RARC set: sorted, deduped, canonicalised
    const parts = v.map(x => _normRarcToken(x)).filter(x => x !== null);
    const uniq = [...new Set(parts)].sort();
    return uniq.length ? uniq : null;
  }
  if (typeof v === "number") return field === "tooth" ? String(v) : v;
  let s = String(v).trim().replace(/[.,;:]+$/, ""); // strip trailing punctuation from OCR
  if (s === "" || /^(n\/a|none|—|-)$/i.test(s) || s.toLowerCase() === "null") return null;
  if (field === "tooth") return s; // tooth is always a string ("14", "A", "N4") — never a number
  if (field === "rarc") {
    const parts = s.split(/[,;\s]+/).filter(Boolean).map(x => _normRarcToken(x));
    const uniq = [...new Set(parts.filter(x => x !== null))].sort();
    return uniq.length ? uniq : null;
  }
  if (field === "date_of_service" || field === "notice_date") return _normDate(s);
  if (field === "payer") return normalizePayer(s); // same canonical form as deadlineFor — "Delta Dental PPO" == "Delta Dental"
  if (field === "claim_no" || field === "primary_payer") return s.toUpperCase();
  if (/^\$?[\d,]+\.\d{2}$/.test(s) || (/^\$?[\d,]+$/.test(s) && !/^[A-Z]/i.test(s))) return Number(s.replace(/[$,]/g, ""));
  if (/^(CO|PR|OA|CR|PI)-?\d+$/i.test(s)) return s.toUpperCase().replace(/^(CO|PR|OA|CR|PI)-?(\d+)$/i, (m, g, n) => g.toUpperCase() + "-" + n);
  if (/^D\d+$/i.test(s)) return s.toUpperCase();
  if (/^[A-Z]{1,2}\d+$/i.test(s)) return s.toUpperCase(); // single RARC
  if (/^(CO|PR|OA|CR|PI)$/i.test(s)) return s.toUpperCase();
  if (/^\$?[\d,]+\.0+$/.test(s)) return Number(s.replace(/[$,]/g, ""));
  return s;
}
export function normaliseParsed(parsed) {
  if (!parsed || typeof parsed !== "object") return parsed;
  return { ...parsed,
    carc_code: norm(parsed.carc_code, "carc_code"),
    group_code: norm(parsed.group_code, "group_code"),
    tooth: norm(parsed.tooth, "tooth"),
    cdt: norm(parsed.cdt, "cdt"),
    payer: norm(parsed.payer, "payer") };
}
export function scoreVsTruth(parsed, truthOverride, decisionOverride) {
  // Transcription score ONLY: the 12 transcribed fields. Category is decided by
  // code (decide()), not transcribed — it is scored separately as a code decision,
  // never as Nano accuracy. Null-truth fields are EXCLUDED from the denominator
  // and reported separately as nulls — a blank output must not earn credit.
  // RARC is scored as a SET (order-insensitive, partial credit reported).
  const truth = truthOverride || (state.currentEobId ? (state.currentSet === "heldout" ? (state.heldoutTruth ? state.heldoutTruth[state.currentEobId] : null) : state.groundTruth[state.currentEobId]) : null);
  if (!truth) return null;
  let correct = 0, total = 0; const wrong = []; const silent = [];
  const nulls = { correct: 0, total: 0 };
  const tierA = { correct: 0, total: 0 }, tierB = { correct: 0, total: 0 };
  for (const f of FIELDS) {
    const exp = norm(truth[f], f), got = norm(parsed ? parsed[f] : undefined, f);
    const isRarc = f === "rarc";
    const eq = isRarc ? JSON.stringify(exp) === JSON.stringify(got) : exp === got;
    if (exp === null) {
      nulls.total++;
      if (got === null) { nulls.correct++; }
      else { wrong.push(f); if (isSilentWrong(f, exp, got)) silent.push({ field: f, expected: exp, got }); }
      continue;
    }
    total++;
    const tier = TIER_A.includes(f) ? tierA : tierB;
    tier.total++;
    if (eq) { correct++; tier.correct++; }
    else {
      // RARC is scored 0/1 on the full set. The old code annotated a "1/2
      // RARCs" partial credit that added 0 to `correct` — cosmetic, now removed.
      const entry = { field: f, expected: exp, got };
      wrong.push(f);
      if (isSilentWrong(f, exp, got)) silent.push(entry);
    }
  }
  // Decision: compare against the decision the table makes from the TRUTH itself,
  // so RARC-override logic is judged consistently. categoryOk is the label;
  // vehicleOk is resubmittable + appealEligible + disposition — the part that
  // decides what the biller actually does. CO-96→CO-204 (both "non-covered")
  // now fails vehicleOk even though the category matches.
  const expectedDecision = decide({ ...truth, rarc: truth.rarc });
  // The decision is for THIS parsed, not whatever the global last held:
  // baseline/ablation overwrite currentDecision mid-flight, and a stale
  // global made vehicleOk/categoryOk come from another run's decision.
  const d = decisionOverride || (parsed ? decide(normaliseParsed(parsed)) : state.currentDecision);
  // Independent category assertion (Round 5 RCM #15): the truth file's own
  // category label is the authority — NOT decide(truth).category. Comparing
  // decide(truth) vs decide(parsed) with the same table passes by
  // construction when the table itself mislabels a CARC, so a wrong label
  // passed every test. Vehicle stays table-vs-table: there is no
  // independent vehicle label in the truth files. If a truth entry has no
  // category, fall back to the table's label for that truth.
  const expectedCategory = (truth.category && typeof truth.category === "string") ? truth.category : expectedDecision.category;
  const categoryOk = d ? d.category === expectedCategory : false;
  // H7 (CO-45) is undecidable by Nano alone: the contracted rate is not on
  // the EOB line and is not in the triage schema, so no first run can decide
  // it. Its vehicle is DEFERRED — judged after the biller enters the rate
  // (see reScoreVehicle), not failed. vehicleOk null means "not yet judged".
  const vehicleDeferred = expectedDecision.key === "CO-45" && !(parsed && typeof parsed.contracted_rate === "number");
  const vehicleOk = vehicleDeferred ? null : (d ? (d.resubmittable === expectedDecision.resubmittable && d.appealEligible === expectedDecision.appealEligible && d.disposition === expectedDecision.disposition) : false);
  return { correct, total, wrong, silent, silentTierA: silent.filter(s => TIER_A.includes(s.field)).length, silentTierB: silent.filter(s => TIER_B.includes(s.field)).length, tierA, tierB, nulls, categoryOk, vehicleOk, vehicleDeferred, decisionOk: categoryOk && vehicleOk === true, decisionCategory: d ? d.category : null };
}
export function computeVerdict(runs, cfg) {
  cfg = cfg || SEEDED_CFG;
  const byEob = {};
  for (const r of runs) { if (!byEob[r.eob]) byEob[r.eob] = r; } // FIRST run wins
  const ids = Object.keys(byEob);
  const reasons = [];
  const invalid = [];
  for (const id of ids) {
    const s = byEob[id].score;
    if (!s || typeof s.correct !== "number" || typeof s.total !== "number" || s.total <= 0 || s.correct < 0 || s.correct > s.total || !Array.isArray(s.wrong) || !Array.isArray(s.silent)) invalid.push(id);
  }
  if (invalid.length) return { verdict: "INVALID", reason: "invalid score rows for: " + invalid.join(", ") };
  // Allowlist: a hand-edited localStorage row for an EOB that does not exist
  // in this set (e.g. h-99) must not count toward the verdict.
  if (cfg.eobIds) {
    const foreign = ids.filter(id => !cfg.eobIds.includes(id));
    if (foreign.length) return { verdict: "INVALID", reason: "score rows for EOBs not in this set: " + foreign.join(", ") };
  }
  // Cross-check: every silent entry must name a field that is actually wrong.
  for (const id of ids) {
    const s = byEob[id].score;
    const bad = (s.silent || []).filter(x => !s.wrong.includes(x.field));
    if (bad.length) return { verdict: "INVALID", reason: `silent entries for fields not in wrong[] on ${id}: ` + bad.map(x => x.field).join(", ") };
  }
  // Consistency: a hand-edited row claiming 11/11 with wrong:["denied"]
  // passes shape checks — so verify the arithmetic too.
  for (const id of ids) {
    const s = byEob[id].score;
    const tier = s.tierA && s.tierB ? (s.tierA.total + s.tierB.total === s.total && s.tierA.correct + s.tierB.correct === s.correct) : true;
    if (s.wrong.length !== s.total - s.correct) return { verdict: "INVALID", reason: `wrong[] length (${s.wrong.length}) does not match total-correct (${s.total - s.correct}) on ${id}` };
    if (!tier) return { verdict: "INVALID", reason: `tier sums do not match total/correct on ${id}` };
    const r = byEob[id];
    if (r.crop && r.crop.cropped === false) return { verdict: "INVALID", reason: `${id} was triaged with the crop OFF — graded runs must use the crop` };
  }
  // Mixed prompt versions in one set are not comparable.
  const versions = [...new Set(ids.map(id => byEob[id].promptVersion).filter(v => v != null))];
  if (versions.length > 1) return { verdict: "INVALID", reason: "mixed prompt versions in one set: " + versions.join(", ") };
  if (ids.length < cfg.eobCount) return { verdict: "INCOMPLETE", reason: `ran ${ids.length}/${cfg.eobCount} ${cfg.label} EOBs` };
  let total = 0, scored = 0, onDeviceTotal = 0, onDeviceScored = 0, onDeviceCount = 0, unknownCount = 0;
  let moneyWrong = 0, tierASilent = 0, tierBSilent = 0;
  for (const id of ids) {
    const r = byEob[id];
    total += r.score.correct; scored += r.score.total;
    moneyWrong += r.score.wrong.filter(f => ["billed", "allowed", "denied", "patient_resp"].includes(f)).length; // patient_resp is Tier A money too
    tierASilent += r.score.silentTierA || 0; tierBSilent += r.score.silentTierB || 0;
    if (r.source === "ON_DEVICE") { onDeviceCount++; onDeviceTotal += r.score.correct; onDeviceScored += r.score.total; }
    else if (r.source === "UNKNOWN") unknownCount++;
  }
  const totalPct = scored ? total / scored : 0;
  const perEobOk = ids.every(id => { const s = byEob[id].score; return s.total ? s.correct / s.total >= cfg.minPerEobPct : false; });
  const vehicleOk = ids.every(id => byEob[id].score.vehicleOk !== false); // null = deferred (CO-45, judged after rate entry), not a failure
  const deferredVehicles = ids.filter(id => byEob[id].score.vehicleOk === null || byEob[id].score.vehicleDeferred);
  const categoryOk = ids.every(id => byEob[id].score.categoryOk === true);
  const latencyOk = ids.every(id => { const r = byEob[id]; return r.source !== "ON_DEVICE" || (typeof r.latencyMs === "number" && r.latencyMs < cfg.maxLatencyMs); });
  if (tierASilent > 0) reasons.push(`${tierASilent} silent wrong on Tier A (money/CDT/tooth/CARC/group)`);
  if (totalPct < cfg.minTotalPct) reasons.push(`total ${total}/${scored} (${Math.round(totalPct * 100)}%) < ${Math.round(cfg.minTotalPct * 100)}%`);
  if (cfg.requireAllOnDevice && onDeviceCount < ids.length) reasons.push(`only ${onDeviceCount}/${ids.length} runs ON_DEVICE (held-out requires 100%)${unknownCount ? `, ${unknownCount} UNKNOWN` : ""}`);
  if (!cfg.requireAllOnDevice && onDeviceCount / ids.length < (cfg.minOnDeviceFrac || 0)) reasons.push(`only ${onDeviceCount}/${ids.length} runs ON_DEVICE`);
  if (!perEobOk) reasons.push(`an EOB scored below ${Math.round(cfg.minPerEobPct * 100)}%`);
  if (cfg.requireVehicleOk && !vehicleOk) reasons.push("decision vehicle wrong on at least one EOB");
  if (!categoryOk) reasons.push("decision category wrong on at least one EOB");
  if (moneyWrong > cfg.maxMoneyWrong) reasons.push(`${moneyWrong} money fields wrong (max ${cfg.maxMoneyWrong})`);
  if (tierBSilent > cfg.maxTierBSilent) reasons.push(`${tierBSilent} silent wrong on Tier B (max ${cfg.maxTierBSilent})`);
  if (!latencyOk) reasons.push(`an ON_DEVICE run took >= ${cfg.maxLatencyMs / 1000}s`);
  const stats = { total, scored, onDeviceTotal, onDeviceScored, onDeviceCount, deferredVehicles };
  if (reasons.length) return { verdict: "NO-GO", reason: reasons.join("; "), stats, deferredVehicles };
  return { verdict: "GO", reason: `total ${total}/${scored}, ON_DEVICE ${onDeviceTotal}/${onDeviceScored} over ${onDeviceCount}/${ids.length} runs${deferredVehicles.length ? `; vehicle deferred on ${deferredVehicles.join(", ")} (CO-45 — judged after the contracted rate is entered)` : ""}`, stats, deferredVehicles };
}
export function rowVerdict(r) {
  if (!r || !r.score) return "—";
  if (r.score.failed) return r.score.failureKind === "infra" ? "Failed — Nano would not start (can retry)" : "Failed — model output unusable";
  const s = r.score;
  if (!s.total) return "—";
  if (s.correct / s.total < 0.83) return "Fail — below 83%";
  if ((s.silentTierA || 0) > 0) return "Fail — silent wrong on money/code";
  if (s.vehicleOk === false) return "Fail — wrong decision";
  return "Pass";
}
export function normSource(raw) {
  // Docs say inferenceSource returns "ON_DEVICE" / "IN_CLOUD"; normalise case-insensitively.
  // Unknown is NOT cloud — it is unknown.
  const s = String(raw || "").trim().toUpperCase();
  if (s === "ON_DEVICE" || s === "ON-DEVICE") return "ON_DEVICE";
  if (s === "IN_CLOUD" || s === "IN-CLOUD") return "IN_CLOUD";
  return "UNKNOWN";
}
export function waitFor(cond, ms) { return new Promise(res => { const t0 = Date.now(); const t = setInterval(() => { if (cond()) { clearInterval(t); res(true); } else if (Date.now() - t0 > ms) { clearInterval(t); res(false); } }, 200); }); }
