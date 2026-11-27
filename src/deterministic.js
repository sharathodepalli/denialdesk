/* DenialDesk — deterministic layer: code decides, never the LLM.
   Pure module: no DOM, no Firebase imports, no I/O. Imported by scoring.js,
   ui.js, appeal.js and app.js. Every function here is covered by
   tests/run-logic-tests.mjs. */
/* ---- Deterministic layer: code decides, never the LLM ---- */
/* Key: "<group>-<code>" . resubmittable: true = appeal / resubmit is worth trying;
   false = do not appeal, bill patient / write off; "conditional" = appeal only with
   specific evidence. Group code flips the action: PR-96 is patient responsibility,
   CO-96 is a contractual denial — same number, opposite next step. */
export const CARC_TABLE = {
  // --- Non-covered / benefit ---
  "CO-96":  { category: "non-covered", resubmittable: false, appealEligible: false, action: "Do NOT bill the patient for a CO amount on a contracted plan — CO is a contractual obligation the provider absorbs. Check plan coverage / exclusions, then write off per contract. Bill the patient only if the payer reprocesses the line as PR (a payer does not convert CO to PR by phone — it requires reprocessing / a corrected EOB) or there is no contract / out-of-network status, with a signed financial agreement.", evidence: ["Plan coverage / exclusion language", "Patient benefit summary", "Contract / fee schedule showing CO is not patient-billable"] },
  "PR-96":  { category: "non-covered", resubmittable: false, appealEligible: false, action: "Patient responsibility. Bill the patient ONLY if a signed pre-treatment financial agreement is on file (see the consent check in Step 5) — if consent is unconfirmed, do not bill yet. Do not appeal to the payer.", evidence: ["Signed pre-treatment financial agreement", "Patient statement", "Plan benefit summary"] },
  "CO-204": { category: "non-covered", resubmittable: false, appealEligible: false, action: "Service not covered under THIS patient's current benefit plan — check eligibility / plan change / effective dates FIRST (that is what distinguishes CO-204 from CO-96, which is a general plan exclusion). Do not appeal. Do NOT bill the patient for a CO amount on a contracted plan — write off per contract, or offer an alternative covered service. Bill only if PR / out-of-network with a signed agreement.", evidence: ["Eligibility verification + effective dates", "Plan coverage", "Patient benefit summary"] },
  "CO-50":  { category: "non-covered", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked whether the payer pays an alternate benefit / downgrade for this service, and whether clinical evidence supports the billed service.", action: "Not deemed a medical necessity by the payer. FIRST check whether the payer pays an alternate benefit / downgrade for this service (e.g. posterior composite downcoded to amalgam) — if so, that is what is payable, not $0. Appeal only with clinical evidence the payer actually accepts (narrative + radiograph + perio charting for SRP/crown); otherwise write off per contract (CO — do not bill the patient on a contracted plan, and do NOT bill a CO amount directly: a CO amount becomes patient-billable only if the payer reprocesses the line as PR).", evidence: ["Clinical notes", "X-rays / photos", "Narrative of medical necessity", "Payer alternate-benefit / downcode language"] },
  "CO-272": { category: "non-covered", resubmittable: "conditional", appealEligible: true, extraCheck: "I read the payer guideline for this CDT and verified the criterion was actually met.", action: "Coverage / program guidelines were not met. Read the payer's written guideline for this CDT (age limit, waiting period, prior-procedure interval, provider-type rule). Appeal only if the guideline was in fact met and you can prove it; if it was not met, do not appeal — check the pre-treatment estimate / patient consent path. Do NOT bill a CO amount directly — a CO amount becomes patient-billable only if the payer reprocesses the line as PR.", evidence: ["Payer guideline text for this CDT", "Proof the criterion was met", "Pre-treatment estimate"] },
  "CO-119": { category: "benefit-max", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked the ledger — the annual maximum was NOT actually reached (a claim reversed, the max was miscalculated, or the benefit year is wrong).", action: "Benefit maximum reached — but do NOT treat that as final. Check the ledger: if the maximum was NOT actually reached (another claim reversed, max miscalculated, wrong benefit year), appeal with the ledger. If the max truly is reached, the patient may owe the excess ONLY per the plan/contract and a signed financial agreement — and only if the payer reprocesses the line as PR; do NOT bill a CO amount directly. Check remaining annual maximum, benefit-year reset date, and whether treatment can be split across years before billing anything.", evidence: ["Benefit-max statement", "Ledger showing max calculation", "Remaining annual maximum + benefit-year reset", "Signed financial agreement"] },
  "PR-119": { category: "benefit-max", resubmittable: false, appealEligible: false, action: "Patient owes the amount over the annual maximum. Bill the patient ONLY if a signed pre-treatment financial agreement is on file (see the consent check in Step 5) — if consent is unconfirmed, do not bill yet. Check the benefit-year reset date and whether treatment can be split across years.", evidence: ["Benefit-max statement", "Remaining annual maximum + benefit-year reset", "Signed pre-treatment financial agreement"] },
  "PR-1":   { category: "patient-responsibility", resubmittable: false, appealEligible: false, action: "Deductible — ordinary patient responsibility, not a denial. Bill the patient the plan's patient-responsibility amount; check the remaining deductible first. No signed pre-treatment agreement is required for deductible / coinsurance / copay.", evidence: ["Deductible balance", "Patient statement"] },
  "PR-2":   { category: "patient-responsibility", resubmittable: false, appealEligible: false, action: "Coinsurance — ordinary patient responsibility, not a denial. Bill the patient the plan's patient-responsibility amount. No signed pre-treatment agreement is required for deductible / coinsurance / copay.", evidence: ["Coinsurance percentage + allowed amount", "Patient statement"] },
  "PR-3":   { category: "patient-responsibility", resubmittable: false, appealEligible: false, action: "Copay — ordinary patient responsibility, not a denial. Bill the patient the plan's patient-responsibility amount. No signed pre-treatment agreement is required for deductible / coinsurance / copay.", evidence: ["Copay schedule", "Patient statement"] },
  // --- Authorization ---
  "CO-197": { category: "authorization", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked this payer's retro-authorization policy and window for this service — retro-auth is allowed here.", action: "Check whether this payer allows retro-authorization for this service and within what window — many do not, or only briefly (days to a few weeks from the date of service). If allowed and the window is still open, request retro-authorization or appeal with authorization evidence; if not, do not burn the appeal clock on an unwinnable retro request.", evidence: ["Payer retro-auth policy + window", "Authorization request / referral", "Clinical notes showing medical necessity"] },
  "CO-39":  { category: "authorization", resubmittable: "conditional", appealEligible: true, extraCheck: "I found out WHY the authorization was denied and have the evidence that answers that reason.", action: "Authorization was requested but denied — different from CO-197 (no authorization at all). Find out WHY the authorization was denied (clinical, missing records, wrong code) and appeal with the evidence that answers that reason; if the auth denial stands, do not re-request the same auth.", evidence: ["Authorization denial reason", "Authorization request + records sent", "Clinical evidence answering the denial reason"] },
  "CO-15":  { category: "authorization", resubmittable: true, appealEligible: false, action: "Authorization number is missing or invalid — file a CORRECTED CLAIM with the correct authorization number, but ONLY if an authorization was actually obtained. If no authorization exists at all, there is no number to correct in — treat it as CO-197 (check retro-authorization) instead of filing a corrected claim with a blank or invented auth number. Do not appeal; this is a data fix.", evidence: ["Correct authorization number", "Corrected claim with auth number"] },
  // --- Frequency / level of service ---
  "CO-151": { category: "frequency", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked the last service date and the payer frequency table (units vs calendar) for this CDT.", action: "Payer deems the information does not support this many / this frequency of services — units and documentation, not only a calendar limit. Check the last service date for this CDT and whether the frequency table counts UNITS (e.g. 4 quads of SRP) vs calendar. Appeal only with documented medical necessity for an exception; if frequency is genuinely exceeded, the patient-owes path applies only with a signed agreement — and only if the payer reprocesses the line as PR; do NOT bill a CO amount directly.", evidence: ["Payer frequency table for this CDT", "Units / history for this CDT", "Last service date for this CDT", "Clinical notes for medical-necessity exception"] },
  "CO-150": { category: "level-of-service", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked what level the payer DID support and whether notes / radiographs support the billed level.", action: "Information does not support this LEVEL of service — distinguish from CO-151 (frequency/units). Check what level the payer DID support — often a downgrade / alternate benefit is payable (e.g. posterior composite downcoded to amalgam). Appeal only with notes / radiographs supporting the billed level; otherwise accept the downcode and bill / write off per the downcoded allowed amount. Do NOT bill a CO amount directly — a CO amount becomes patient-billable only if the payer reprocesses the line as PR.", evidence: ["Clinical notes", "Radiographs", "Payer downcode / alternate-benefit language"] },
  // --- Documentation / coding ---
  "CO-16":  { category: "documentation", resubmittable: true, appealEligible: false, action: "Claim lacks information / billing error — file a CORRECTED CLAIM (frequency code 7, original claim number, within the corrected-claim window) with the missing information. Do not draft an appeal letter for this; an appeal wastes appeal rights and the clock. If no RARC names what is missing, call the payer first — do not file blind.", evidence: ["Missing field named in the RARC / remark", "Corrected claim form (frequency 7 + original claim no.)"] },
  "CO-252": { category: "documentation", resubmittable: true, appealEligible: false, action: "An attachment / documentation is required — attach the requested records and RESUBMIT (portal / NEA FastAttach / fax with cover sheet + claim no.). If the attachment was already sent, call the payer before re-sending — re-sending the same attachment blind is the commonest wasted cycle. Do not draft an appeal letter for this; it needs a corrected claim with the attachment.", evidence: ["Requested attachment (x-ray / chart / perio chart) — the RARC names which document", "Attachment cover note + claim no.", "Proof of prior submission if already sent"] },
  "CO-4":   { category: "coding", resubmittable: true, appealEligible: false, action: "Procedure code inconsistent with modifier. Dental caveat: dental claims rarely use modifiers at all — in dental this usually means the wrong CDT for the tooth / surface, or a modifier the payer does not accept on a dental claim. Correct the CDT (or drop the modifier) and file a corrected claim. Do not appeal a coding error.", evidence: ["Chart / correct CDT", "Payer modifier policy for dental"] },
  "CO-11":  { category: "coding", resubmittable: true, appealEligible: false, action: "Diagnosis inconsistent with procedure. Correct the diagnosis (ICD-10) to the chart-supported diagnosis for that CDT (e.g. crown needs caries / fracture, not gingivitis), or correct the CDT if the diagnosis is right and the code is wrong. Corrected claim, not appeal.", evidence: ["Chart diagnosis", "Corrected ICD-10 / CDT pair"] },
  "CO-97":  { category: "bundling", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked the service was distinct from the primary procedure (different tooth / surface / date) — if it was the same tooth/date, this is correct bundling, do not appeal.", action: "Benefit included in another procedure (bundling). FIRST check the 'included' service was actually performed on the same date / tooth — if it was not, this is a payer error, not bundling. Appeal only if the service was distinct, with separate tooth / surface / date documentation; otherwise accept the bundling. Note: dental has no modifiers to append, unlike medical bundling fixes.", evidence: ["Separate procedure notes", "Distinct tooth / surface / date documentation", "Same-date procedure record"] },
  "CO-234": { category: "bundling", resubmittable: "conditional", appealEligible: true, extraCheck: "I checked the payer bundling edit and confirmed the code is distinct (separate tooth / surface / date).", action: "Procedure not paid separately (bundling — distinct from CO-97). Check the payer bundling edit / NCCI-style dental edit and whether the code is an add-on / inclusive code (e.g. billed without its base procedure, or included in a same-day primary code). Appeal only with separate tooth / surface / date documentation showing it was distinct; otherwise accept and write off per contract. A RARC is required — the CARC alone is not actionable.", evidence: ["Bundling-edit reference", "Separate tooth / surface / date notes", "Base-procedure claim"] },
  // --- Timely filing ---
  "CO-29":  { category: "timely-filing", resubmittable: "conditional", appealEligible: true, extraCheck: "I have the payer EDI acknowledgement / portal receipt proving timely filing (not just a 277CA).", action: "Time limit expired. File a TIMELY-FILING APPEAL with proof of timely filing — the proof that matters is the PAYER's EDI acknowledgement / payer portal receipt, not just a clearinghouse 277CA (which proves clearinghouse acceptance, not payer receipt). Do not resubmit as a new claim; that manufactures a second denial. If no proof of timely filing exists, write off — do not appeal. Note: the filing window (payer-specific, often 90 days–12 months from date of service) is not the appeal window.", evidence: ["Payer EDI acknowledgement / portal receipt proving timely filing", "Date of service + filing date"] },
  // --- Eligibility / wrong payer / dental-medical ---
  "CO-26":  { category: "eligibility", resubmittable: "conditional", appealEligible: false, extraCheck: "I verified the coverage effective date is actually wrong in the payer system (eligibility + plan document).", action: "Expenses incurred before coverage began. Verify the coverage effective date in eligibility + the plan document. If the date of service truly pre-dates coverage, do not appeal to this payer; bill the patient only if the patient was informed / signed a financial agreement pre-treatment, otherwise write off per practice policy. If the effective date is wrong in the payer system, correct eligibility and resubmit — that is the only path back. Do NOT bill a CO amount directly — a CO amount becomes patient-billable only if the payer reprocesses the line as PR.", evidence: ["Eligibility verification (date-stamped)", "Plan effective date", "Signed financial agreement"] },
  "CO-27":  { category: "eligibility", resubmittable: "conditional", appealEligible: false, extraCheck: "I found the active payer (eligibility / new ID card) — there is somewhere to route this.", action: "Expenses incurred after coverage terminated. Verify the termination date, check for retro-termination, and look for COB / a new carrier. Do not appeal the terminated plan. Route to the active payer if one exists — file there as a NEW claim, not a corrected claim to the terminated plan.", evidence: ["Eligibility verification", "Termination date", "New-payer ID card"] },
  "CO-31":  { category: "eligibility", resubmittable: true, appealEligible: false, action: "Patient cannot be identified as insured — CORRECTED CLAIM, not appeal. Verify subscriber ID, patient name spelling, and DOB against the ID card and eligibility. Fix demographics / member ID and file a corrected claim (frequency 7). Do not bill the patient until eligibility is actually ruled out.", evidence: ["ID card copy", "Eligibility check", "Corrected claim with corrected subscriber ID"] },
  "CO-109": { category: "wrong-payer", resubmittable: true, appealEligible: false, disposition: "new-claim", action: "Not covered by this payer / contractor — send to the correct payer. Do not appeal to the wrong payer. Identify the correct payer / plan from eligibility (payer ID, plan), file there as a NEW claim — and check that payer's timely-filing clock from the date of service, which may already be running.", evidence: ["Eligibility / correct payer ID", "New claim filing proof"] },
  "CO-254": { category: "dental-medical", resubmittable: true, appealEligible: false, disposition: "new-claim", action: "Dental plan received it, but benefits are not available under this plan — submit to the patient's MEDICAL plan. File to the medical plan with medical diagnosis codes + narrative (e.g. trauma, sleep apnoea, TMJ, oral surgery, medically necessary extractions). Do not re-file to dental and do not bill the patient yet.", evidence: ["Medical plan ID", "ICD-10 diagnosis", "Clinical notes / op report", "Pre-auth if medical requires it"] },
  "CO-290": { category: "dental-medical", resubmittable: false, appealEligible: false, disposition: "pending", action: "Same as CO-254, BUT the claim has already been forwarded to the medical plan. Do nothing to dental. Wait for the medical plan's determination; track it as pending with the medical plan, not as a dental denial. Re-filing to dental duplicates it. If medical denies, work THAT denial under its own CARC.", evidence: ["Forwarding notice / medical claim reference", "Medical-plan tracking entry"] },
  // --- COB / duplicate ---
  "CO-22":  { category: "coordination-of-benefits", resubmittable: true, appealEligible: false, disposition: "new-claim", action: "May be covered by another payer. FIRST verify which payer is primary, then send the claim / EOB to the correct payer with COB information. This is a routing fix, not an appeal. Note the secondary timely-filing clock runs from the PRIMARY EOB date, not the date of service — and if the primary denied, the secondary may still pay.", evidence: ["Primary-payer verification", "Other payer's EOB", "COB / primary-payer information"] },
  "CO-23":  { category: "coordination-of-benefits", resubmittable: false, appealEligible: "conditional", action: "Impact / offset of a prior payer's adjudication (COB offset) — NOT a new receivable. Reconcile with the primary payer's EOB. Do NOT resubmit this line as a new claim — that manufactures a duplicate (OA-18). Narrow exception: if the COB offset itself is miscalculated, appeal to the SECONDARY payer with the primary EOB. Note: the group code on a real 835 is usually OA-23, not CO-23.", evidence: ["Primary payer EOB", "COB offset reconciliation"] },
  "OA-23":  { category: "coordination-of-benefits", resubmittable: false, appealEligible: "conditional", action: "COB offset — same as CO-23, in the group code a real 835 usually carries. Reconcile with the primary payer's EOB; do not resubmit as a new claim. Appeal to the secondary payer only if the offset itself is miscalculated.", evidence: ["Primary payer EOB", "COB offset reconciliation"] },
  "OA-18":  { category: "duplicate", resubmittable: false, appealEligible: "conditional", action: "Exact duplicate — do NOT resubmit. Check the original claim's status in the portal first. If the original was paid, post / reconcile and write off the duplicate line. If the original was denied / lost, work the ORIGINAL — appeal it if appealable. A second submission manufactures a third denial. Note: X12 says use OA only for duplicates, except state workers' comp where CO is required — a CO-18 key will miss most real duplicates.", evidence: ["Original claim no. + DOS", "Portal status of original claim", "Original EOB / 835", "277CA / 999 for the original filing"] },
  // --- Credentialing ---
  "CO-185": { category: "credentialing", resubmittable: true, appealEligible: false, action: "Rendering provider is not eligible to perform the service. Check credentialing / enrolment for the RENDERING provider (not the billing practice): licence scope, specialty, payer enrolment, effective date. Rebill under an eligible rendering provider ONLY if that provider actually performed it — never re-attribute work to a credentialed provider who did not do it. If no eligible provider performed it, write off / patient path per consent. Do NOT bill a CO amount directly — a CO amount becomes patient-billable only if the payer reprocesses the line as PR.", evidence: ["Credentialing status + effective date", "Rendering-provider record", "Chart signature"] },
  // --- Capitation / workers'-comp duplicate (common dental CARCs) ---
  "CO-24":  { category: "capitation", resubmittable: false, appealEligible: false, action: "Capitation — the provider is paid a per-member-per-month capitation amount, not per service. The patient owes $0 for this service; do not bill the patient and do not write it off as a denial. Reconcile against the capitation payment for the month.", evidence: ["Capitation payment for the month", "Patient capitation eligibility"] },
  "CO-18":  { category: "duplicate", resubmittable: false, appealEligible: "conditional", action: "Duplicate — same handling as OA-18 (X12 says use OA for duplicates, except state workers' comp where CO is required). Do NOT resubmit. Check the original claim's status in the portal first. If the original was paid, post / reconcile and write off the duplicate line. If the original was denied / lost, work the ORIGINAL — appeal it if appealable.", evidence: ["Original claim no. + DOS", "Portal status of original claim", "Original EOB / 835"] },
  // --- Contractual adjustment (not a denial) ---
  "CO-45":  { category: "contractual-adjustment", resubmittable: "conditional", appealEligible: true, extraCheck: "I compared the allowed amount against the contracted fee schedule for this CDT and payer.", action: "Not a denial — charge usually exceeds the fee schedule (contractual adjustment: write off the difference). FIRST verify the allowed amount against the contracted fee schedule — if allowed is below the contracted rate, that IS an underpayment: appeal it with the fee-schedule page attached. If allowed matches the contract, write it off and do not appeal. If allowed is $0, this is not a CO-45 underpayment case at all — re-read the CARC, something else denied it. Note: CO-45 appears on nearly every in-network paid line; it is a normal adjustment, not a denial to work.", evidence: ["Fee schedule page for this CDT + payer", "Contract effective date", "Allowed amount from the EOB", "Contracted rate for this CDT"] },
};
/* RARC precedence (code, not prose): a correctable RARC overrides a write-off /
   non-covered CARC decision to a corrected claim; a COB RARC routes to COB; a
   documentation RARC routes to the attachment path. N37 = tooth number.
   N4 = prior-carrier EOB missing — NOT tooth. N39 = CDT/tooth incompatible.
   N75 = tooth surface missing. N81 = surface incompatible with procedure. */
export const RARC_CORRECTABLE = ["N37", "N39", "N75", "N81", "MA130", "M62"];
export const RARC_COB = ["N4", "N479"];
export const RARC_DOC = ["N40", "N393"];
export const RARC_AUTH = ["M62"];
export function rarcListOf(parsed) {
  const r = parsed.rarc;
  if (Array.isArray(r)) return r.map(s => String(s).trim().toUpperCase()).filter(Boolean);
  if (r === null || r === undefined) return [];
  return String(r).split(/[,;\s]+/).filter(Boolean).map(s => s.toUpperCase());
}
export function dispositionFor(group, resubmittable, appealEligible) {
  if (resubmittable === "unknown") return "manual-review";
  if (resubmittable === false && appealEligible === "conditional") return "manual-review";
  if (resubmittable === "conditional") return "conditional-appeal"; // check the fact first — whether or not an appeal follows
  if (appealEligible === true && resubmittable !== false) return "appeal";
  if (resubmittable === true) return "corrected-claim";
  if (group === "PR") return "bill-patient";
  return "write-off";
}
export function decide(parsed) {
  const group = String(parsed.group_code || "").trim().toUpperCase();
  const code = String(parsed.carc_code || "").trim().toUpperCase();
  const key = code.startsWith("CO-") || code.startsWith("PR-") || code.startsWith("OA-") || code.startsWith("CR-") || code.startsWith("PI-") ? code : (group ? `${group}-${code.replace(/^(CO|PR|OA|CR|PI)-/,"")}` : code);
  const entry = CARC_TABLE[key];
  const warnings = [];
  const rarcList = rarcListOf(parsed);
  // Group/CARC mismatch: the GROUP governs who owes the money. Refuse to decide
  // on the CARC — a CO-code + PR-group line decided as a write-off is a real-money error.
  if (group && /^(CO|PR|OA|CR|PI)-\d+$/.test(code)) {
    const prefix = code.slice(0, code.indexOf("-"));
    if (prefix !== group) {
      return { key, category: "group-code-conflict", resubmittable: "unknown", appealEligible: false, disposition: "manual-review", action: `Group code says ${group} but the CARC says ${prefix} — group and code disagree, and the group code governs who owes the money. Do NOT act on the CARC until the group code is verified on the EOB.`, evidence: ["EOB remark cell (group + CARC as printed)", "Payer portal remark detail"], warnings: [...warnings, `Group/CARC conflict: group ${group}, CARC ${code}. Decision refused — verify the group code first.`] };
    }
  }
  if (parsed.cdt && !/^D\d{4}$/i.test(String(parsed.cdt))) warnings.push(`CDT "${parsed.cdt}" does not look like a dental CDT code (D + 4 digits). Verify it.`);
  if (parsed.cdt && /^D0{4}$/i.test(String(parsed.cdt))) warnings.push(`CDT "${parsed.cdt}" is not a real procedure code. Verify it.`);
  if (parsed.tooth && !/^(?:[1-9]|[12][0-9]|3[0-2]|[A-T])$/i.test(String(parsed.tooth))) warnings.push(`Tooth "${parsed.tooth}" is not a valid tooth number (1–32) or letter (A–T). Verify it.`);
  if (rarcList.includes("N4") || String(parsed.tooth || "").toUpperCase() === "N4") warnings.push("RARC N4 was returned — N4 means 'prior carrier EOB missing', NOT tooth number. Do not use it as tooth.");
  if ((key === "CO-16" || key === "CO-252") && !parsed.rarc) warnings.push(`${key} needs a RARC to be actionable. No RARC was transcribed — ask the payer what information / attachment is missing.`);
  if ((key === "CO-96" || key === "CO-50" || key === "CO-97" || key === "CO-151") && !parsed.rarc) warnings.push(`${key} has no RARC transcribed — a RARC is needed to distinguish the exact reason (e.g. exclusion vs missing tooth vs alternate benefit). Do not act on the CARC alone.`);
  if (rarcList.includes("N37") && parsed.tooth) warnings.push("Inconsistent: RARC N37 says the tooth number is missing/invalid, but a tooth (" + parsed.tooth + ") is shown on this line. Verify the tooth field against the EOB — this may be a correctable resubmission (fix the tooth field), not a write-off / patient bill.");
  if (!entry) return { key, category: "unknown", resubmittable: "unknown", appealEligible: false, disposition: "manual-review", action: "Code not in the deterministic table. Put this line on MANUAL REVIEW — call the payer, do not file blind, and add the code to the table before acting.", evidence: ["Payer CARC list", "EOB remark text"], warnings: [...warnings, `Unknown CARC ${key} — no deterministic decision available. Held for manual review.`] };
  // Base decision from the table, then RARC precedence overrides the vehicle.
  let decision = { key, ...entry, warnings };
  // CO-45 underpayment is decidable ONLY with a contracted rate. The rate is
  // not on the EOB line — the biller enters it from the fee schedule (see the
  // contracted_rate field in the per-field table). Without it, this line is
  // manual review, not an appeal: allowed-vs-contract decides it.
  if (key === "CO-45") {
    const rate = typeof parsed.contracted_rate === "number" && isFinite(parsed.contracted_rate) ? parsed.contracted_rate : null;
    const allowed = typeof parsed.allowed === "number" && isFinite(parsed.allowed) ? parsed.allowed : null;
    if (rate === null || allowed === null) {
      decision = { ...decision, resubmittable: "unknown", appealEligible: false, action: "CO-45 underpayment cannot be decided without the contracted rate — enter it from the fee schedule (contracted_rate field in the table above). If allowed is below the contracted rate, the difference is a real underpayment to appeal; if allowed matches the contract, write it off. Until the rate is entered, hold for manual review." };
      warnings.push("CO-45 needs the contracted rate to decide — enter it from the fee schedule.");
    } else if (allowed === 0) {
      decision = { ...decision, resubmittable: "unknown", appealEligible: false, action: "Allowed is $0 — this is NOT a CO-45 underpayment case at all. Something else denied the line; re-read the CARC (and the RARC) instead of appealing a $0 allowed as a shortfall. Hold for manual review." };
      warnings.push("CO-45 with allowed $0 is not an underpayment — re-read the CARC.");
    } else if (typeof parsed.billed === "number" && isFinite(parsed.billed) && parsed.billed < rate - 0.01) {
      decision = { ...decision, resubmittable: "unknown", appealEligible: false, action: `Billed charge ${parsed.billed} is BELOW the contracted rate ${rate} — most payers pay the lesser of billed vs allowed, so allowed below the rate here is a pricing error, not an underpayment. Check the fee schedule / billed charge; do not appeal the shortfall. Hold for manual review.` };
      warnings.push("Billed charge is below the contracted rate — check pricing, do not appeal the shortfall.");
    } else if (allowed < rate - 0.01) {
      decision = { ...decision, resubmittable: true, appealEligible: true, action: `Underpayment confirmed: allowed ${allowed} is below the contracted rate ${rate} — appeal the $${(rate - allowed).toFixed(2)} shortfall with the fee-schedule page attached.` };
    } else {
      decision = { ...decision, resubmittable: false, appealEligible: false, action: `Allowed ${allowed} matches or exceeds the contracted rate ${rate} — this is a contractual adjustment, not an underpayment. Write it off and do not appeal.` };
    }
  }
  const hasCorrectable = rarcList.some(r => RARC_CORRECTABLE.includes(r));
  const hasCob = rarcList.some(r => RARC_COB.includes(r));
  const hasDoc = rarcList.some(r => RARC_DOC.includes(r));
  const hasAuth = rarcList.some(r => RARC_AUTH.includes(r));
  // RARC override allow-list: a correctable RARC converts a denial to a
  // corrected claim ONLY when the CARC itself is a data/processing denial.
  // Fixing a tooth does NOT create medical necessity (CO-50), meet a
  // guideline (CO-272), un-exceed a frequency limit (CO-151), un-bundle
  // (CO-97/234), un-reach a benefit max (CO-119), or conjure an
  // authorization (CO-197 + M62 has no auth number to correct in). For those
  // the RARC is a co-fix: correct the data AND do what the CARC requires.
  const RARC_OVERRIDE_ALLOW = ["CO-16", "CO-4", "CO-11", "CO-252", "CO-31", "CO-15", "CO-96", "CO-204"];
  const noCorrectableOverride = !RARC_OVERRIDE_ALLOW.includes(key) || ["duplicate", "wrong-payer", "eligibility", "timely-filing"].includes(decision.category) || (group === "PR" && decision.category === "non-covered");
  // Per-RARC fix text: M62 names an authorization number, MA130 names
  // nothing ("claim unprocessable — find what is missing"), the rest name
  // tooth / surface / CDT.
  const rarcFixText = (r) => r === "M62" ? "the correct authorization number from the auth record" : r === "MA130" ? "the missing/invalid element — call the payer / check the 277CA to identify it before filing" : "the tooth / surface / CDT from the chart";
  if (hasCorrectable && decision.resubmittable !== true && !noCorrectableOverride) {
    const fix = rarcList.filter(r => RARC_CORRECTABLE.includes(r)).join(", ");
    const fixWhat = rarcList.filter(r => RARC_CORRECTABLE.includes(r)).map(rarcFixText).join("; ");
    // REPLACE the action, never concatenate: the old text printed the
    // corrected-claim instruction AND the original "write off per contract"
    // in the same verdict, which no biller can follow.
    decision = { ...decision, resubmittable: true, appealEligible: false, override: `Correctable RARC ${fix} overrides the CARC decision — this is a corrected claim, not a write-off.`, action: `Correctable RARC ${fix}: file a CORRECTED CLAIM (frequency 7, original claim number) with ${fixWhat}. Do NOT write this off and do not bill the patient.` };
    warnings.push(`RARC ${fix} is correctable — the line becomes a corrected claim even though ${key} alone would say ${entry.resubmittable === false ? "write off" : "do not resubmit"}.`);
  } else if (hasCorrectable && noCorrectableOverride && decision.resubmittable !== true) {
    // Substantive CARC + correctable RARC: the RARC is a co-fix, not an
    // override. Keep the base decision; the data error rides along with it.
    const fix = rarcList.filter(r => RARC_CORRECTABLE.includes(r)).join(", ");
    warnings.push(`RARC ${fix} names a data error (fix: ${rarcList.filter(r => RARC_CORRECTABLE.includes(r)).map(rarcFixText).join("; ")}) — correct it as part of the action above. The CARC itself is NOT fixed by the data correction: a corrected claim on this CARC alone will re-deny.`);
  }
  if (hasCob && decision.category !== "coordination-of-benefits") {
    decision = { ...decision, resubmittable: true, appealEligible: false, override: (decision.override ? decision.override + " " : "") + "COB RARC routes to the COB path.", action: `COB RARC ${rarcList.filter(r => RARC_COB.includes(r)).join(", ")}: obtain the primary payer's EOB and resubmit with COB information. ${decision.action}` };
    warnings.push("A COB RARC is present — the primary payer's EOB is required before this line can be worked.");
  }
  if (hasDoc && decision.category !== "documentation" && decision.category !== "level-of-service") {
    decision = { ...decision, resubmittable: true, appealEligible: false, override: (decision.override ? decision.override + " " : "") + "Documentation RARC routes to the attachment path.", action: `Documentation RARC ${rarcList.filter(r => RARC_DOC.includes(r)).join(", ")}: attach the requested records and resubmit with a corrected claim. ${decision.action}` };
  }
  if (hasAuth && decision.category === "authorization" && !hasCorrectable) {
    warnings.push("RARC M62: the authorization number is missing or invalid — file a corrected claim with the correct auth number.");
  }
  if (hasCorrectable && hasCob && !noCorrectableOverride) {
    // One submission carries both fixes (corrected data + COB information).
    // The old rule ("fix the tooth first, then the COB — do not do both in
    // one submission") was slower than real practice, and its implementation
    // was a no-op (split("COB RARC")[0] is "" when the action starts with it).
    decision = { ...decision, action: decision.action + " Include the primary payer's EOB / COB information in the same submission — one corrected claim carrying both fixes; do not file two separate claims." };
    warnings.push("Two fixes ride in one submission (correctable RARC + COB) — do not file two separate claims.");
  }
  // Disposition: the executable next step. An explicit entry.disposition
  // (new-claim for wrong-payer / dental-medical routing, pending for CO-290)
  // wins over the derived one — a frequency-7 corrected claim to the wrong
  // payer is nonsense, and a pending claim must never read "Write off".
  // CO guard (code, not prose): a CO line
  // can never be billed to the patient — if the disposition says bill-patient
  // under group CO, it is forced to write-off.
  let disposition = decision.disposition || dispositionFor(group, decision.resubmittable, decision.appealEligible);
  if (group === "CO" && disposition === "bill-patient") {
    disposition = "write-off";
    warnings.push("CO guard: group code is CO, so this line cannot be billed to the patient — forced to write-off.");
  }
  return { ...decision, disposition, warnings };
}
/* Deadline: hand-built payer table ONLY, per VEHICLE. Three different clocks
   collapsed into one number was a Round 2 error:
   - timely filing (CO-29): anchored to the DATE OF SERVICE, 90 days–12 months
     by payer/state (Delta: 6–12 months by state plan).
   - first-level appeal: anchored to the EOB / NOTICE date (when the practice
     received the adverse determination), 180 days for Delta commercial level 1
     (published in several state booklets); 60 days for level 2.
   - corrected claim / resubmission: anchored to the original determination,
     often 90–180 days, payer-specific.
   - retro-authorization (CO-197): anchored to DOS, usually days to a few
     weeks, and many payers do not allow it at all — never 180 days.
   Anything not in this table is unknown. A calendar date is rendered ONLY
   when the correct anchor date was actually extracted (notice date for
   appeals, DOS for filing) — otherwise the box says unknown. */
export const PAYER_DEADLINES = {
  "Delta Dental": { appeal1: 180, timelyFiling: 180, correctedClaim: 90, retroAuth: null, note: "Delta commercial level-1 appeal 180 days from receipt of the adverse determination (several state booklets); timely filing 6–12 months by state plan — 180 days here is the SHORT end, verify per plan. Corrected claim 90 days is the short end (often 90–180). Hand-built table — verify in the payer portal." },
  "MetLife": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for MetLife in the hand-built table — check the payer portal. Do not use Delta's 180 days for another payer." },
  "Cigna": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for Cigna in the hand-built table — check the payer portal. Do not use Delta's 180 days for another payer." },
  "Aetna": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for Aetna in the hand-built table — check the payer portal." },
  "UnitedHealthcare": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for UnitedHealthcare in the hand-built table — check the payer portal." },
  "Guardian": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for Guardian in the hand-built table — check the payer portal." },
  "Humana": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for Humana in the hand-built table — check the payer portal." },
  "Anthem": { appeal1: null, timelyFiling: null, correctedClaim: null, retroAuth: null, note: "No verified window for Anthem in the hand-built table — check the payer portal." },
};
export function normalizePayer(name) {
  if (!name) return "";
  let s = String(name).toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/\b(pp o|ppo|dental|dentistry|insurance|company|inc|llc)\b/g, " ").replace(/\s+/g, " ").trim();
  const aliases = { "delta": "Delta Dental", "metlife": "MetLife", "cigna": "Cigna", "aetna": "Aetna", "unitedhealthcare": "UnitedHealthcare", "united healthcare": "UnitedHealthcare", "guardian": "Guardian", "humana": "Humana", "anthem": "Anthem" };
  if (aliases[s]) return aliases[s];
  for (const k of Object.keys(PAYER_DEADLINES)) if (k.toLowerCase().replace(/[^a-z]/g, "") === s.replace(/[^a-z]/g, "")) return k;
  return String(name);
}
export function deadlineFor(payer, decision) {
  // No appeal deadline exists for ordinary patient-responsibility lines
  // (deductible / coinsurance / copay) — they are not denials.
  if (decision && decision.category === "patient-responsibility") return { payer, days: null, anchor: "n/a", vehicle: "none", source: "n/a", note: "Patient-responsibility lines (deductible / coinsurance / copay) have no appeal deadline — they are not denials." };
  const d = PAYER_DEADLINES[normalizePayer(payer)];
  // CO-29: the filing window has CLOSED — the binding clock now is the
  // appeal window from the notice date, not the filing window from the DOS.
  const vehicle = decision ? (decision.key === "CO-29" ? "appeal1" : decision.category === "timely-filing" ? "timelyFiling" : decision.key === "CO-197" ? "retroAuth" : (decision.resubmittable === true && decision.appealEligible === false) ? "correctedClaim" : "appeal1") : "appeal1";
  if (!d) return { payer, days: null, anchor: "notice date", vehicle, source: "unknown", note: "Unknown payer — check the payer portal. Do not invent a deadline from the CARC alone." };
  const days = d[vehicle];
  const anchor = vehicle === "timelyFiling" ? "date of service" : vehicle === "retroAuth" ? "date of service (retro-auth window is payer-specific, often days to a few weeks — many payers do not allow it)" : "EOB / notice date";
  if (days === null || days === undefined) return { payer, days: null, anchor, vehicle, source: "unknown", note: d.note };
  return { payer, days, anchor, vehicle, source: "hand-built payer table", note: d.note };
}
// Pure: is the filing/appeal window for this decision already closed?
// (Round 5 RCM #11 — the app could previously produce a verified appeal
// draft for an already-untimely appeal: no expiry check existed at all.)
// todayISO is "YYYY-MM-DD"; the app passes none and uses today, tests pass
// a fixed date. Returns { expired, deadlineISO, anchorISO, days, vehicle }
// or { expired: false, reason } when no window or no anchor exists —
// "unknown" is NOT "expired", and the deadline day itself is still timely.
// The anchor is the notice date for appeals / corrected claims and the date
// of service for timely filing — the same anchor deadlineFor uses.
export function deadlineExpired(parsed, decision, todayISO) {
  const dl = deadlineFor(parsed.payer, decision);
  if (!dl.days) return { expired: false, reason: "no verified window for this payer/vehicle" };
  const anchor = dl.vehicle === "timelyFiling" ? parsed.date_of_service : parsed.notice_date;
  if (!anchor) return { expired: false, reason: "no anchor date extracted" };
  const iso = _normDate(String(anchor));
  const a = new Date(iso + "T00:00:00");
  if (isNaN(a)) return { expired: false, reason: "anchor date is not a parseable date" };
  const deadline = new Date(a); deadline.setDate(deadline.getDate() + dl.days);
  const t = todayISO ? new Date(todayISO + "T00:00:00") : new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const dlDate = new Date(deadline.getFullYear(), deadline.getMonth(), deadline.getDate());
  const deadlineISO = `${dlDate.getFullYear()}-${String(dlDate.getMonth() + 1).padStart(2, "0")}-${String(dlDate.getDate()).padStart(2, "0")}`;
  return { expired: today > dlDate, deadlineISO, anchorISO: iso, days: dl.days, vehicle: dl.vehicle };
}
export function _normDate(s) {
  // 10/14/26 and 10/14/2026 and 2026-10-14 all mean the same date.
  let m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const mo = +m[1], dy = +m[2];
    if (mo > 12 || dy > 31) return String(s); // not MM/DD (likely DD/MM) — do not silently reinterpret it
    let y = +m[3]; if (y < 100) y += (y < 70 ? 2000 : 1900); // 26 -> 2026, 99 -> 1999
    return `${y}-${String(mo).padStart(2, "0")}-${String(dy).padStart(2, "0")}`;
  }
  m = String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
  return String(s); // unparseable: return as-is, it will mismatch honestly
}
// Pure EOB arithmetic — testable in Node. Real EOB identity:
//   billed = allowed + denied + contractual_adjustment (adjustment >= 0)
//   paid <= allowed (the plan cannot pay more than allowed)
// The old identity (billed - allowed - paid = denied) is WRONG whenever paid > 0:
// e.g. billed 370, allowed 185, paid 185, denied 185 reconciles here (adjustment 0)
// but fails the old identity. Paired errors (billed and denied both misread by the
// same amount) still reconcile — known limit, documented.
export function amountCheckPure(billed, allowed, denied, paid, group, patientResp) {
  if (![billed, allowed, denied, paid].every(n => typeof n === "number" && isFinite(n))) return { ok: false, reason: "a money field is missing / null" };
  if (paid > allowed + 0.01) return { ok: false, reason: `paid ${paid} exceeds allowed ${allowed} — the plan cannot pay more than allowed` };
  const adjustment = Math.round((billed - allowed - denied) * 100) / 100;
  if (adjustment < -0.01) return { ok: false, reason: `billed ${billed} is less than allowed + denied (${allowed + denied})` };
  let note = adjustment > 0.01 ? `Contractual adjustment $${adjustment.toFixed(2)} (billed − allowed − denied).` : "";
  // Benefit-max identity on PR lines: billed - allowed == denied == patient_resp
  // for a SINGLE-PR-reason line. A real line can carry two PR reasons (e.g.
  // PR-119 over-max + PR-3 copay), making patient_resp = denied + copay, so
  // patient_resp > denied is PLAUSIBLE, not proof of a transcription error —
  // it needs an explicit biller confirmation (the prMixed override in Step 4),
  // not a hard fail. patient_resp < denied stays a FAIL: on a PR line the
  // patient cannot owe less than the denied amount, so the split is
  // unexplained and billing from either number is a real-money error.
  // (Round 5 RCM #13; the schema carries one group + one CARC per line, so
  // the app cannot count PR reasons itself — the biller's override is the
  // signal that a second PR reason was checked on the EOB.)
  if (group === "PR" && typeof patientResp === "number" && isFinite(patientResp)) {
    if (Math.abs(patientResp - denied) > 0.01 && patientResp < denied) return { ok: false, reason: `Patient Resp. ${patientResp} is LESS than denied ${denied} on a PR line — the patient share is ambiguous, do not bill from either number until it is verified` };
    if (patientResp - denied > 0.01) return { ok: true, adjustment, prMixed: true, prExcess: Math.round((patientResp - denied) * 100) / 100, note: note + ` Patient Resp. exceeds denied by $${(patientResp - denied).toFixed(2)} — plausibly a second PR reason on this line (e.g. copay on top of the over-max amount). Confirm it on the EOB before verifying.` };
  }
  if (group === "CO" && typeof patientResp === "number" && Math.abs(patientResp - denied) < 0.01 && denied > 0) note += ` Patient Resp. column shows $${denied.toFixed(2)} even though the group is CO — verify who owes it (the seeded template prints resp = denied even for CO).`;
  return { ok: true, adjustment, note };
}
export function recoverableAmount(parsed, decision) {
  if (decision && decision.key === "CO-45" && typeof parsed.contracted_rate === "number" && typeof parsed.allowed === "number") return Math.max(0, Math.round((parsed.contracted_rate - parsed.allowed) * 100) / 100);
  return Number(parsed.denied) || 0;
}
export function consentNeededFor(decision) {
  return !!decision && (decision.key === "PR-96" || decision.key === "PR-119");
}
// Consent is needed ONLY for PR-96 / PR-119 (see consentNeededFor). This
// function is pure on purpose: the checkbox state is passed in by the caller
// (ui.js reads $("consentCheck").checked), so this module stays DOM-free
// and testable in Node. The monolith read the checkbox directly here.
export function consentOkFor(decision, consentChecked = false) {
  return !consentNeededFor(decision) || !!consentChecked;
}
