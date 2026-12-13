---
name: investigate-threat
description: "Coordinate an end-to-end IOC, CVE, case or objective-led hunt: plan material evidence questions, follow useful leads and maintain canonical 5W1H through delivery."
metadata:
  version: 0.3.5
---

# Investigate threats

Own the analyst's requested outcome through the existing Plan → Act → Result → Feedback → Plan loop. A bare IOC, CVE, threat nickname or admitted case key is enough intake. Preserve explicit source restrictions, supplied-only requests and no-report delivery. For an explanation without an investigation, answer at the requested scope.

Identify the material questions, what observation would distinguish plausible explanations, the entity/time scope and the authorized source that can answer each question. Select relevant Skills directly by their descriptions and revise the plan after material observations. For each round compare actual results with the goal, record material remaining questions, and select Skills anew with concise reasons. Distinguish historically opened guidance from current selection; a previously unused Skill can become relevant and a used Skill can leave the plan. Record reasons for genuinely considered but unselected methods without a catalog-wide checklist. Do not choose a fixed number or order of sources. Public context, inventory, observed behavior and case workflow answer different questions.

Follow useful returned identifiers. For vulnerability findings, establish concrete resources, component/build, account/region, owner provenance and any supported workload relationships. For case-led work, obtain fresh Jira admission before content or pivots, inspect relevant handling and extract actual entities and clocks. Search related admitted Jira cases when remediation or detection follow-up is material. Use appropriate independent telemetry to test behavior; forwarded copies of one scanner or alert are one lineage.

When the case cites a detector-native finding, alert, or run identifier, use the exact reference and relevant window to verify the original detector record in an admitted source. Then follow its strongest available contributor or risk-message reference into an original activity record that can decide the reported behavior. Use a bounded selector: a stable event ID, or the target plus an observed actor, endpoint, operation and source clock as appropriate. Open the positive originals and compare their defining fields; similar summaries, a shared entity, or temporal proximity alone are insufficient. If an exact reference has no native selector, use the supported scoped literal or receipt path and verify the native field in the original. Dated record creation, observation, source update, indexing, contribution and aggregation clocks may differ. Record which keys match and any conflict or missing link. Prefer this narrow evidence work to adjacent bulk analysis when it can decide the case.

Scope the verdict to the security proposition the evidence tests. For a behavior alert, a True Positive can be confined to the verified behavior when the material detector association is supported. State separately whether the rule's full computation, authorization, successful access or impact can be established. An unknown consequence does not by itself make the observed behavior Inconclusive. Evidence of expected or approved activity can matter to disposition; test it from actual records and do not infer it from absent case notes.

Evaluate the effect on data, assets, identities and services within the requested scope. A detection or confirmed behavior does not by itself establish downstream consequences. Record the supported or unresolved result in canonical Impact.

The same THA Python Agent can save concise referenced working conclusions throughout collection. Use useful material updates, optionally batched with the next independent read; do not checkpoint every row or polish formats while evidence work remains. Keep pending questions explicit and continue useful permitted work. No separate AI critic or artificial completion proposal controls the local interface.

Before finalizing, decide which unanswered questions could change the scoped disposition and pursue useful admitted reads. For externally held evidence, use a specific person, named team, organization, company or queue found in relevant admitted records. Do this for material supporting actions after a scoped verdict as well. Cite the source and exact role. A case assignee, operator, owner, approver and recipient of a documented handoff are distinct. If ownership is unresolved, explicitly propose a named route that can locate the right party. Avoid generic owner labels when a case contact or attributable routing window is available. Use the observed activity window and locating identity, then state the next step, original evidence sought and result that changes the assessment.

When an acquisition succeeds after a rejected attempt for the same source group, reconcile the latest evidence and revise the old working Gap before publishing. If retained evidence is acquired but partly interpreted, use Agent-owned continuation and the exact coverage receipt. Seek a human handoff for material records outside the Agent’s available evidence.

At consolidation, save supported findings and precise unresolved questions with `agent.investigation`. Read [references/5w1h.md](references/5w1h.md) before the first update or finish: it contains the exact typed envelope, allowed kinds/reasons and reference rules. Use current real evidence IDs and actual Skill names, never placeholders. Code validates structure and references; the Agent supplies facts and interpretations.

For every open material question, identify which source result and selector would make its next read useful. Reassess this after any relevant result. If a needed method reference is still unopened, read it when its operation becomes useful. Independent, authorized work can proceed while another question still needs corroboration, admission or a selector. Keep that remaining dependency and its effect on the answer explicit. Presentation-only preparation can wait until evidence work or an actual checkpoint needs it. Prioritize a check that can distinguish unresolved explanations and keep necessary enumeration and pagination scoped and complete.

After each material observation, distinguish acquired from interpreted data, current state from incident-time state and source assertions from independent findings. Preserve requested literal rows/properties when the user asks for an enumeration. Do not replace available owner tags or resource values with generic unknowns. An empty field is unknown, not proof no owner or no activity exists.

Before finishing, compare the requested outcome and material questions with actual work. Continue a useful permitted check while capacity remains. A valid report, opened Skill or honest Gap does not prove the hunt was sufficiently deep. Unread positive records, pending pages and useful unattempted checks remain unfinished work. Use `budget_exhausted` only with actual time/fuse evidence, and retain the precise next step. Schedule consolidation from actual remaining time, configured model-call ceiling and previous completed turn duration; reserve a complete final proposal and a possible repair. Save changed canonical dimensions during working analysis, then finish from the saved fields.

Use `mode=finish` to derive the report, Evidence and Skill usage from one revision. Open `write-investigation-report` for report presentation and preserve its seven English sections. Fresh external Client denial ends with a concise access explanation, without an incident report. Verdict is exactly Benign, True Positive, False Positive or Inconclusive; explain its support and limits separately.

Use the working-memory receipt index and actual artifact references before repeating completed reads. A compacted body is still retained, with its original call/hash and observation time. Follow the currently allowed recall path; source-owned cached originals keep their admission gates. Runtime execution state describes current access and remaining capacity, not incident evidence. A budget refusal limits new work; it does not erase acquired facts or by itself establish failed admission. Reuse supported observations and pursue unresolved material questions that remain authorized.

Recall packets may cover several historical page units. Follow the returned next_page/next_cursor; do not calculate a new cursor or reread an unchanged page. The scheduling feedback records the configured time allowance and effective context target separately from actual source capacity.

On a semantically rejected update/finish, reuse the returned base_call_id with the same mode and only corrected dimensions. Other candidate dimensions are reused under current-request/hash/state checks; all original evidence/Skill/final validation remains. Do not regenerate the complete candidate or silently substitute a Skill.


Use the primary analysis frame to retain actual result assessments, stable open questions and concise referenced finding/gap deltas during collection. For a report round, set analysis.round_disposition with updated or no_change and a specific reason. Link a newly supplied result that changes the conclusion to its new finding or gap. An unreviewable result needs a qualified gap describing the checked scope and missing material. Guidance-only and saved-report review rounds may explain no_change. Re-plan from the actual working state.

For a declared record collection, assess every currently shown integer item_id exactly once with your own relevance criterion and selected/borderline/excluded/unreviewable reasons. Review only rows actually shown. Use analysis-only turns or combine a valid review with the next independent permitted action. For a literal data table use actual set_id/columns and {{records:set_id}}; code binds original cells to their actual source while you explain meaning and limits. Use permitted context_requests for whole-record recall. Coverage alone is not semantic correctness, ownership, exploit proof or source exhaustion. Preserve unfinished/protected scope explicitly.

Choose review/reference_only/deferred collection scope from the actual goal with reasons; incidental navigation does not impose a full enumeration, and a narrow choice does not pass a broad request. Revisit actually shown recalled packets when feedback changes relevance; latest per-item decisions govern selection, previous decisions remain. Use detail_needed/remaining_work and permitted receipt_context_requests for reusable current query detail. Requested reports consume actual current canonical fields/indices and explicitly reconcile resolved gaps; no-report scope stays ordinary. No new source/cache authority follows.

Use host-provided current compact receipt references in typed evidence/result reference leaves when available,with the exact current reference_scope inside the same proposal root. They bind to original receipt IDs before existing validators. Keep source/resource/artifact IDs,hashes,queries,selectors,Skill names,record/packet IDs and prose literal. Optional feedback may describe actual permitted planning/context metadata reads without promoting them to incident evidence;pending-query gates and query-only original receipt recall remain. Correct the specific reference/role mismatch from actual feedback;do not guess IDs or treat one rejected operation as erasing all current observations.

Keep the requested population and time as stable open questions across each re-plan. Label returned entities as supported members, contradicted members or unresolved candidates from actual metadata. A historical other-scope case may inform hypotheses, but cannot substitute for evidence about the requested population. Before expanding a background branch, compare its information value and cost with useful unresolved checks of the requested entities. Choose source-supported scope filters and question-appropriate event/lifecycle windows; do not assume a default recent period covers historical deployment. Failed pagination limits that exact path, not every alternative authorized question.

## Cover questions and reconsider methods

Preserve the complete objective as distinct material questions. Determine what each source can establish for the relevant question and its incremental value; inability to prove the entire incident is not irrelevance. Public context can inform credibility and alternatives while local behavior, authorization and impact remain unresolved. Avoid fixed provider lists or mandatory source counts.

After new observations, reassess previous deferrals: an observable may now be available, an alternative may have gained importance, or source coverage may have failed. Use current method-selection feedback as model-authored history, not authority. Select the useful Skill anew and follow its current actual references, reusing permitted receipts. Do not merely repeat a prior reason. If material work stays deferred, retain its missing question, real reason, consequence and bounded next step in canonical gaps and the report. Never call an unattempted source unavailable or its question resolved.


## Keep current work accountable

Use the current primary cycle worklist to connect each material question with
its chosen method, actual inputs/actions and outcome. Re-plan from returned
results; preserve active work or explicitly explain its disposition. Opening
this Skill does not execute a source or prove that its method was followed.
Complete work only after its actual outputs are interpreted; keep unknown
outcomes unknown and never replay them. An empty list alone does not complete
the analyst objective. Select only needed already-opened instruction_paths for
this round, and reselect verified prior guidance without a redundant read.
The worklist is operational analysis; canonical5W1H remains the factual owner.
