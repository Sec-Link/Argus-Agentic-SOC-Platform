---
name: evidence-correlation
description: "Reconcile entity joins, shared lineage or conflicting records. Use for audit request, caller session, device attribution and sensitive-data flow."
metadata:
  version: 0.1.3
---

# Correlate evidence

For each proposed join state the actual keys, scope, clocks and relationship. Prefer resource/finding/detection IDs, provider/account/region, image digest and source event IDs. Validate mutable IP/hostname associations at the relevant time; names, addresses and numeric versions alone are insufficient.

Preserve each source's evidence class and independent contribution. Direct Wiz, forwarded Wiz logs and copied case text can share one upstream lineage. Separate entity identity, ownership candidate, authorization and behavior assertions. Keep image, container, VM, cluster and account roles distinct.

Do not silently resolve contradictions. Compare actual originals, then retain compatible facts, source-as-of differences and unresolved conflicts. Report the supported relationship and its limits; an uncertain join must not produce a cross-host chain, inflated resource count or inherited verdict.

When the question depends on who made an audited request, which session or device acted, or whether data was returned, written or transferred, open [references/request-session-data-flow.md](references/request-session-data-flow.md). Choose the next check from observed fields and the unresolved link. Existing sufficient evidence requires no repeated search.
