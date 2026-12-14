# Professional report authoring 1.2.0

The current `agent.investigation.presentation` schema is authoritative. Return
`authoring_version: "1.2.0"` with `title`, `basic_information`, `assessment`,
`incident_summary`, `findings`, `technical_analysis`, `recommended_actions`,
`qualifications`, `gaps`, `evidence_actions` and `skills`. Supply empty arrays for
unused collections where required by the actual provider schema. Do not return
the older `five_w1h` presentation collection. Canonical 5W1H facts remain separate.

For a requested disposition, use the optional `assessment_next_step` anchor.
It must cite a qualified gap in `assessment.source_refs` with a saved
`next_step` that states the decision and its scope. Save or correct that next
step in the working 5W1H before finish. The report renders the selected next step
with its qualified evidence below it. The gap and its underlying facts remain
intact. After reviewing the exact final report, confirm it without further
Tools if it satisfies the goal.

## Inline values

Spans are ordered objects. Spaces between spans are explicit parts of their text.

- `{"kind":"text","text":"Host "}`: ordinary literal prose, never Markdown.
- `{"kind":"technical","text":"cn-web-01"}`: exact host, account, region,
  address, process, PID, path, version or another technical value; rendered as code.
- `{"kind":"person","text":"Lin Wei"}`: exact person name; rendered bold.
  Put reporter, assignee, owner or other qualified role in adjoining prose.
- `{"kind":"emphasis","text":"Historical context"}`: a short analytical label.
- `{"kind":"link","text":"Source record","url":"https://example.org/item"}`:
  a supplied HTTP(S) source URL, never invented, fetched or executed here.

Technical/person values must occur verbatim at literal boundaries in the body's
canonical anchors. A URL must occur in those anchors or their linked supplied
material. This is quoting provenance, not factual entailment, fresh collection,
proof of ownership or a grant of source authority. Do not relabel a workflow role
as asset ownership. No inline newlines or control characters; use separate blocks.

Keep the recorded count field, its value and aggregation scope together. For
example, a finding with `count 3` does not establish three sessions. A marked scalar
can follow its recorded label in the same paragraph or appear under that label in
a table. Apply the same factual discipline to unmarked narrative. Distinguish an
absolute event, collection or snapshot clock from a relative duration. When exact
UTC clocks are material, retain their qualifications and use the existing When
anchors. The report compiler can carry an omitted cited UTC statement into
Technical Analysis, so a relative difference can remain focused on interpretation.

## Bodies and layout

A body is `{"blocks":[...],"source_refs":[{"dimension":"where","item":"finding","index":0}]}`.
Use actual zero-based canonical indices and `finding`/`gap` as appropriate. All
blocks in a body share its anchors. Split bodies or include the needed anchors
when different statements depend on different facts. No new evidence IDs.

Blocks have these exact forms:

- Paragraph: `{"kind":"paragraph","spans":[...]}`.
- Distinct facts: `{"kind":"bullets","items":[[...spans...],[...spans...]]}`.
- Ordered steps: same shape with `kind: "numbered"`.
- Comparison: `{"kind":"table","columns":["Asset","State"],"rows":[[[...spans...],[...spans...]]]}`.
  Every row has exactly one cell per column; labels are plain text.
- Source quote: `{"kind":"code_block","language":"text","text":"exact supplied text"}`.
  Preserve an actual contiguous original/query substring. It is inert quoted
  material, not a reconstructed or executable query. Exact query identity and
  execution state still come from `evidence_actions.query_refs` below.

Prefer a short conclusion followed by decisive evidence, its scope and the next
action. Use a list/table when it makes a real inventory or comparison easier to
read. Keep each list item focused; moving a long paragraph into one bullet does
not improve readability. Omit irrelevant detail rather than repeating every
source sentence. Preserve material contradictions and uncertainty. There is no
mandatory table, fixed source count, fixed report length or prescribed narrative.

Markdown punctuation, HTML-looking text and delimiters in prose are escaped by
the compiler. Technical literals use safe code delimiters. A literal containing
backslash immediately before pipe, or a URL containing pipe, cannot be quoted
losslessly inside a Markdown table cell; put it in a list or source quote in a
body instead. Do not rewrite the literal to make the table fit.

## Section-specific fields

- `basic_information` is a required object, not a row array. Required keys:
  `description`, `conclusion`, `scope` each have `spans` and `source_refs`;
  `verdict` has `text` exactly Benign, True Positive, False Positive or Inconclusive
  and `source_refs`. Do not generate labels for these objects; the host supplies
  Description, Conclusion, Scope and Verdict. `additional_rows` is an array of
  optional rows with `label`, `spans`, `source_refs`; labels are Time window,
  First observed, Last observed, Rule or Tags and must be unique. Use an empty
  array if unused. This compact outer table has no nested blocks. Explicit old
  authoring 1.0.0 row arrays remain accepted only for historical compatibility.
- `assessment` and `incident_summary`: one body each, with different purposes.
- `findings`: each body also has a concise plain `title` and the existing
  behavior/technique/control_result/impact/exposure/coverage/scope/remediation
  `category`. Choose meaningful findings from evidence, not a fixed checklist.
- `technical_analysis`, `recommended_actions`, `qualifications`, `gaps`: body arrays.
  Use findings and gap points grouped by investigative topic. The main report
  uses descriptive topic labels. Evidence alone presents the full 5W1H.
  Each gap point explains the missing evidence and affected decision. Cite
  every unresolved canonical gap exactly once. Group compatible gaps only when
  they block the same decision and have shared evidence or the same scoped
  subject. Keep distinct decisions or independent blockers in separate points.
  Preserve supported fact versus source assertion versus unknown distinctions.
- `evidence_actions` records typed `title`, `action`, `result`, `limitations` and the
  actual `evidence_refs` for each action. Set `query_refs` to `"all_from_evidence"` to use
  every recorded query on those receipts. To select particular rows, supply objects
  with `evidence_id` and zero-based `index`, covering every query-bearing cited receipt.
  The host copies the original queries and states.
- `skills`: actual `skill_id`, concise `purpose`, and `contribution` as a body.
  Report actual guidance contribution; opening a Skill is not source execution.

After compilation, the existing fact, reference and verdict checks still apply.
The saved seven-section topic view uses schema 1.8.0. Correct the prose and
anchors using existing permitted facts in response to presentation feedback.
Assess whether the saved report accurately communicates scope and uncertainty.
