---
name: write-investigation-report
description: "Compose or revise a requested analyst report from permitted material and canonical 5W1H + Impact, with an exact Verdict, source attribution, evidence and gaps."
metadata:
  version: 0.5.8
---

# Write the investigation report

Use the same primary and permitted material. Give analysts a disposition, scope,
decisive evidence, uncertainty and next action. Honor language and no-report or
access-only requests. When asked for an escalation, deferral or referral, put it in
the qualified Gap next step and cite it with `assessment_next_step`.

## Write a useful report title

Choose a concise navigation title that names the subject and the material behavior
or question the report addresses. Summarize the request in your own words; do not
copy the user's opening sentence just because it fits the title length limit. Keep
a useful case ID or observable when it helps distinguish the investigation, while
removing request scaffolding and unnecessary timestamps or full paths. Preserve
attribution and uncertainty: a reported allegation that was not independently
established must remain described as reported or unverified. Do not state a verdict
alone as the title.

## Give information a clear home

Canonical **Evidence** preserves the complete source-bound findings, exact useful
identifiers, time semantics, contradictions and gaps. The seven-section **main report**
explains their decision relevance. Preserve facts in Evidence; do not reproduce the
full evidence record in every main section. Detailed collection counts, pages,
chunks and query receipts normally belong in Evidence/How and Analysis history.
Mention their consequence in the main assessment when it materially limits the conclusion.

For a material audited data-access or command-result question, report the supported caller/session link and separately the observed operation, data returned, caller-side persistence and onward transfer. Tie each claim to the source event or receipt that supports it. State unknown effects and the exact source, queried UTC interval, native selector and coverage that limit negative results. An accepted request, an empty response field in an audit event and unconfigured forwarding do not establish the contents received or prove that no data moved.

Give each material detail one primary home. Other sections add interpretation or a
next step instead of restating it. Basic Information is a compact orientation, not
an audit paragraph inside a table cell. Assessment states the supported disposition
and decisive reason. Summary explains the event briefly; Findings explains what
matters; Technical Analysis explains mechanism, correlation or alternatives.
Group material analytical questions into labelled blocks and use a compact
comparison where it preserves important distinctions. Verify coverage of
deciding observations and competing explanations already available in Evidence.
Scope the verdict to the supported behavior and authorization. In canonical Impact, distinguish observed consequences, bounded potential exposure, and unknown effects. Cite admitted originals and describe limits of negative evidence. Assessment projects this field from the reviewed revision.
Show original matching keys and clock roles. Review linked positive sibling groups
before referral. Acquire and correlate material groups and record scoped exclusions
for the others. Name the custodian or a proposed routing window for external evidence.
Keep case handler, business owner and detector or telemetry owner distinct.
For Inconclusive, save each deciding Gap and five-field handoff or Agent work in
canonical 5W1H + Impact and leave presentation.gaps empty. The report projects and groups
them. Keep supporting limits visible and anchor marked values in all other sections.
Read [references/presentation.md](references/presentation.md) for exact fields and section purposes.

Choose structure from the information. For entity-rich context, use concise labelled
items or a compact table instead of an inventory paragraph. Give each distinct role
or entity group its own item or row, with its source/as-of qualification beside it.
Do not repeat that inventory in an adjoining paragraph. Use short prose for one
analytical point and timelines for meaningful event sequences. A list item must not
hide another inventory. Keep decisive exceptions with the claim they limit rather
than repeat them under every heading. There is no universal word count, fixed case
template or required table population.

For an asset inventory central to the task, give scope-qualified counts and a
verifiable row for each listed asset, grouped by the requested lead when needed.
Use exact source-backed record tables where available. Preserve stable identity,
available type/account/region, observed build, validation status, source-attributed
owner value or precise gap, and the evidence route. Explain the count unit and
remaining coverage in plain language. Keep large inventories in Evidence with
their main conclusions and retrieval path in the report.

Use inline code for exact technical values: hosts, account names/IDs, regions/zones,
resource IDs, IPs/domains, versions, APIs, paths and source field values. Use bold
human names and concise role labels. Separate the actor/subject, reporter, case
assignee, candidate contact and verified owner; formatting never establishes identity
or ownership. Keep ordinary explanatory prose normal.

Apply this reading standard to **canonical 5W1H + Impact findings and gaps as well**. Evidence
displays their actual saved text, not a shortened replacement from the main report.
Break a role or asset inventory into suitable labelled items before finalizing facts.
Keep source/as-of qualification with the claim or row it limits.

## Use actual saved facts and references

An empty local record can coexist with a complete supplied report. It means this task
has not saved its analysis; repeated unchanged reads cannot create conclusions.
Read [references/material-input.md](references/material-input.md) when constructing
local findings. Supplied prior analysis is an attributed assertion, not new telemetry.

Use the current canonical fields and exact dimension/item/index anchors. For layout
changes, preserve existing factual items and their order; edit the needed text or
derived narrative rather than merge/reorder arrays and invalidate otherwise valid
references. A real factual correction remains explicit and requires a presentation
bound to the resulting current fields. Do not guess indices or borrow IDs from quoted text.
Only registered Tool fields belong in an operation's arguments.

Save supported conclusions and qualified gaps during working analysis. Use the
current saved indices to write the topic-based presentation. Group related
points while keeping their source, uncertainty and decision limits intact.
Inspect the actual rendered preview.

## Inspect the real draft, then deliver

Use update with presentation to save a private working narrative. Inspect the returned
working_presentation.rendered_text and the saved canonical Evidence text. Check the
actual report against the request: can its conclusion and scope be found immediately,
are inventories structured, does each section add value, and are facts/limits intact?
Correct observed defects; do not keep rewriting an otherwise sufficient full report.

When ready, finish with fields={} and no presentation promotes the exact unchanged
working narrative. Changed canonical inputs require a refreshed current presentation;
follow actual stale-binding feedback. For a local defect in an actually rejected
draft, prefer `presentation_edit` with the returned `draft_call_id` and explicit
path/value replacements. This preserves unedited content, including people, roles,
technical values and source qualifications, while the complete candidate is revalidated.
Read [references/editing.md](references/editing.md) when correcting a rejected draft.
Ordinary `base_call_id` reuse remains limited to `update`/`finish`; do not put it in
`present`. Full composition remains available when a new narrative is appropriate.
Correct actual anchors or values without changing facts or repeating source queries.

After finish, inspect the returned delivery candidate and exact canonical identity
before the explicit final proposal. Use present for narrative-only corrections to an
already finalized record; finalized facts remain immutable. A partial source view or
Inconclusive verdict can support a completed, honestly bounded editorial deliverable.
If the report still needs material work, send it back to yourself in the same loop.
Fix the specific report defect or continue the authorized evidence work. Exhaust
relevant admitted internal and external evidence paths before concluding material
evidence is unavailable. Report the actual attempt, the missing evidence and its
impact on the assessment. Use an Inconclusive verdict when the investigation
supports one. A sustained network interruption or an actual timeout or loop limit
requires an evidenced stop reason. A formatting defect or a bare declaration that
your report is unfinished cannot conclude the request.

## Evidence and uncertainty

Preserve source attribution, original selectors and exact clocks. Distinguish observations, case or scanner assertions, and assessment. Read [evidence attribution](references/evidence-attribution.md) for receipt selection, tables, collection accounting, and decision-level gaps. Read [worked examples](references/examples.md) for placement and wording when the evidence is partial.

## Current professional authoring input (1.2.0)

For a new `agent.investigation` presentation, open
[the authoring contract](references/authoring.md) and use the current Tool schema:
`authoring_version: "1.2.0"`, typed inline spans and document blocks. Basic Information uses required named
`description`, `conclusion`, `scope` and `verdict` objects, plus `additional_rows`.
The host supplies their labels. This is the current write interface. Older `text`/`source_refs` examples describe the accepted
legacy input and normalized saved view; do not mix them into the new input.

Use `technical` spans for exact technical values and `person` spans for named
people, keeping their roles in adjoining prose. Choose short paragraphs for
interpretation, lists for distinct facts, and tables for useful comparisons or
inventories. Avoid packing an inventory into a single sentence or list item.
Choose the structure from the actual content; no table or word-count quota is
required. Plain `text` spans are literal prose, not hand-written Markdown.

Every authored body and information row carries actual canonical anchors.
Organize Report around findings that change the assessment or next action, and
remaining questions that block distinct decisions. Use short descriptive topics.
Combine details across dimensions into one point when they support the same
conclusion. A Gap point states what is missing and which decision remains open.
Assign every unresolved canonical gap to exactly one such point. Merge only
when the same decision and missing evidence connect the gaps. Keep the complete
5W1H structure, details and original receipts in Evidence.
Marked entities must be verbatim in those anchors; quotes must be verbatim in
their associated supplied material. A presentation error requests presentation
repair, never new factual claims, source rereads or a narrower investigation.
The compiler preserves the existing seven-section report and saved fact revision.
