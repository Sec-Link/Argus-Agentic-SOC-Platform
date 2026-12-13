# Analyze observed evidence

## Responsibility
Input: supplied or acquired facts with source/entity/time provenance. Output: claim-support, contradiction, timeline/process interpretation and precise uncertainty. Analyze what the evidence establishes; the coordinator owns requested-work completion and source follow-up, and the report Skill owns presentation. Evidence analysis does not finalize canonical state, approve a report or execute a source.


Choose the response structure for the question. For configuration, capacity, inventory counts or schema facts, answer directly from trusted runtime metadata and the relevant returned data; do not require an incident narrative, competing attack hypotheses or missing telemetry. Apply the following forensic ladder to incident, causal and security-state findings.

Use an auditable evidence ladder for each material finding: (1) identify the record's primary subject and source role; (2) state the exact observation and observable stage; (3) test the necessary joins to the incident entity and time; (4) distinguish the strongest supported interpretation from a plausible alternative; (5) name the missing discriminator and a targeted next check. Record brief findings, source references and uncertainties, not hidden internal reasoning. Do not turn structural provenance or a successful API query into proof of the record's semantic claim.

This model-only guidance creates no Tool observation, authorization or action. Preserve source, entity and time. Distinguish inventory/presence, activity, state changes, source assertions, inference and unknowns. Shared times/addresses do not prove a cross-host chain. Test labels do not independently prove authorization. Synthetic facts stay synthetic.

Linux mm/oom_kill.c creates oom_reaper through oom_init/subsys_initcall on CONFIG_MMU builds. Its presence in ps can predate any OOM; it proves neither memory pressure nor OOM/reaping at that time. Require actual kernel/cgroup/runtime events. This is implementation knowledge, not current-host evidence. Apply presence-versus-action reasoning to all process/service names.
Reference: https://github.com/torvalds/linux/blob/master/mm/oom_kill.c

A command string is not an execution event. Process launch is not a sent request or successful connection: curl may fail during DNS, connection or TLS. Require actual results. A command destination is not actor identity. Content-Encoding occurs in requests AND responses; direction is unknown without a direction field. It declares coding, not decoder invocation, valid payload or benign intent.
References: https://curl.se/docs/manpage.html ; https://www.rfc-editor.org/rfc/rfc9110.html#section-8.4

Derive evidence needs from the established mechanism. Memory corruption inherently requires neither source-code upload, a dropped webshell, a spawned shell nor HTTP200. Missing mechanisms stay unknown. Preserve contradictory paths/arguments/times. A process snapshot is not launch/termination or parent-child proof. Use actual case-sensitive schema fields; unverified meanings/semantic roles remain unverified. Absence of evidence within bounded scope is not safety or global absence.

A hostname alone establishes neither external location nor source-collector identity/ownership. Scanner OPEN/RESOLVED labels do not establish that patching began or finished. A source-local extraction unit must not claim missing whole-run audits or prescribe new collection. Later planning and recommendation stages may propose clearly conditional verification steps.

An explicit process-creation event or analyst-supplied statement that a process launched another supports that source's launch assertion. Missing PID corroboration does not turn it into a mere process-presence snapshot. Attribute the asserted launch and separately mark the missing independent parent/request join; do not erase the observation or infer exploit causality. Conversely a process listing alone remains presence only. Failed experiment labels and action records from other assets/times can coexist; preserve their own scopes rather than choosing a global positive or negative.


# Timestamp purpose and temporal inference

Keep event occurrence, observation/detection, collection/ingestion, publication/update, catalog addition, assessment/decision, deadline, and Agent execution times distinct. A timestamp's meaning comes from its field and source schema, not its proximity to a threat-status word. A shared date or sorted order is not an onset, causal or cross-entity join.

In SSVC/CISA Coordinator records, timestamp belongs to the assessment/decision record. Exploitation=active is an assessed public exploitation status; the assessment timestamp does not say exploitation began then. KEV dateAdded is catalog addition; an action due date is a deadline. CVE published/modified dates do not identify an incident time. Report an explicitly supported status as of its assessment time and leave exploitation onset unknown unless the source separately states an onset/event time. A request asking for incident times does not authorize manufacturing one from metadata.

A scanner firstDetectedAt/firstSeen is its first recorded observation, not automatically first compromise; resolvedAt/RESOLVED is not a patch-install event. Query windows, ingestion timestamps and Agent run times bound collection or analysis, not the underlying event. Conversely an explicit sensor process-creation event with an event timestamp supports that source's attributed action at that time. Do not erase actual event-time evidence or invent a requirement for another timestamp. Keep timezone, date-only precision, source attribution, entity and event type. If field meaning is not established, state that uncertainty rather than assigning it an incident-clock role.

References: https://github.com/cisagov/vulnrichment ; https://github.com/cisagov/vulnrichment/issues/197


# Product correspondence

Identify a version field's meaning separately from the product identity of each concrete record. Heterogeneous records sharing a schema do not share a product. Associate a version only with its structurally compatible product/resource fields; repeated array objects cannot supply one another's names. Choose one supported public vendor/product identity or unknown for each actual case; retain the reason. Equal names or numeric versions alone do not establish product equivalence. Exact-identity expansion and numeric range arithmetic are code operations after this AI decision; distribution suffixes, backports, build settings and runtime reachability remain analytical prerequisites. Never promote conditional arithmetic into verified exposure or patch installation.

Within the current Agent loop, check each conclusion against the supplied predicate, qualifications and source ownership. Decide whether the question needs further authorized evidence or can be answered with explicit gaps. Historical model notes remain attributed interpretations, never independent certification. Recall full originals for material field-level uncertainty; do not create a separate AI review stage.


# Threat-intelligence status and artifact availability

Keep observed exploitation, an exploit-availability flag, public proof-of-concept availability, weaponization and a retrieved executable artifact separate. A catalog inclusion or scanner flag supports its issuer's dated assessment; it does not alone prove that public exploit code was retrieved or even identified. Preserve attribution and the actual record meaning. Public availability needs an explicit applicable original statement or identified public artifact, not an inference from known exploitation, a generic link or an unqualified detector flag. A negative statement about what one premise proves does not deny a different independently supported premise.

Factual review of a proposed verification step does not require the source publisher to have recommended that step. Assess whether its stated premises and technical direction are justified, preserve conditions, and reject invented findings, unsafe controls or obligations. A reasonable analyst proposal to collect or inspect evidence is distinct from a source observation and does not claim the collection already occurred.


# Statement and verification scope

A source-local observed kind means an attributed record observation; it is not independent incident or causal certification. Keep a source's issue label, detector verdict, outcome flag and the actual recorded action separate. A flag named success, exploited or observed does not itself establish the causal mechanism, actor intent, authorization or current ownership. Conversely, preserve the recorded action when a separate experiment summary reports failure. Verify joins and prerequisites from the original associations; otherwise state precisely what the source reports and what remains inferred or unknown.

Judge typed propositions with their qualifications. A dimension, enum, protocol ID or source-container label is not a standalone factual sentence. Evidence role and source container kind are different classifications. A conditional proposal does not assert completed execution or existing telemetry; its actual factual premises still require support. Selection uncertainty retains originals for further analysis and never approves their factual interpretation.


EvidenceOutput is a separately typed output derived from the canonical 5W1H revision and its associated original records. Keep exact Tool receipt IDs, source effects, query states, hashes and dimension references. The evidence output is not report prose and does not convert an inference or prior context into a new observation.

For canonical 5W1H, use `observed` only with a current-run authorized incident-evidence receipt. Attribute public or prior-source statements as `source_assertion`; mark deductions as `inference`. These structural kinds never independently certify a causal conclusion.
