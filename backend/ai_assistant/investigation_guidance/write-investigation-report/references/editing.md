# Edit an actually rejected presentation

Use this local interface when a report validation error requires a limited change.
It reuses an actual current-request rejected candidate; it does not query a source,
replay the rejected Tool, approve facts or edit arbitrary report history.

Submit `agent.investigation` with:

- The same `update`, `finish` or `present` mode as the rejected candidate.
- `fields={}` and `presentation_edit` containing the actual returned `draft_call_id`.
- `replacements`: a nonempty list of objects with `path` and typed JSON `value`.
- No full `presentation` and no ordinary `base_call_id`.

Choose the smallest coherent existing span list, paragraph or anchor collection
that resolves the observed problem in context. A value-only correction can leave
redundant or misleading prose; revise the containing sentence when needed. Paths
start at the retained presentation object: use exact string
keys and integer array indices. A leading diagnostic `presentation` is not part of
an edit path. A replacement value can be a string, object, array, number, boolean or
explicit null when the existing presentation schema permits it. Do not encode an
object or array as JSON text inside a string.

The code copies the retained candidate and replaces only the selected locations.
All other values and their array order remain exact. Do not replace an unrelated
section to repair one value or anchor. Preserve valid annotations and material
roles/source qualifications. An unsupported literal still needs an actual supported
value, appropriate anchors or a faithful supported explanation; editing never grants
that literal evidence status.

Root replacement, missing targets, overlapping paths and implicit array insertion
are rejected. At most sixteen disjoint replacements fit one operation; existing
Tool byte limits and full schema/grounding/query checks still apply. Failed edits
publish no report changes. For `update`/`finish`, the original candidate's facts are
reused unchanged and revalidated; the edit request cannot patch them.

Use only the actual returned handle. Owner/run/conversation/current-user, original
argument integrity, canonical state and current accepted presentation must still
match. On stale state, inspect and reconcile the current saved state; never guess a
handle or repeat business-source actions to repair display metadata.

For a full submitted presentation, feedback paths identify decoded Tool arguments.
For an edited expanded candidate, feedback version `1.1.0` uses
`path_encoding=expanded_retained_draft` and names its new `draft_call_id`; its paths
describe that retained full candidate, not the small edit request. Further corrections
can reference this returned candidate. Recheck every reported defect, then assess
the complete actual successful result against the original deliverable. Validation
paths identify local contract failures; they are not a complete editorial review.

When professional revision is requested, inherited content needs the same reading
standard as newly written content. If ordinary text contains material exact technical
values supported verbatim by its canonical anchors, split that text into appropriate
`technical` and ordinary `text` spans using [authoring.md](authoring.md). Preserve the
words, spacing, meaning and anchors; retain named people as `person` spans with their
distinct roles in adjoining prose. Keep explanations as ordinary text rather than
marking a whole sentence as a technical value. A supplied source mention alone does
not qualify a literal for a canonical-bound mark. Choose only the additional edits
needed for the user's report; an otherwise sufficient section needs no rewrite.
