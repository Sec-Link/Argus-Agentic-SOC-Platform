# Investigation guidance provenance

The Skill documents and their Markdown references in this directory come from
Threat Hunting Agent 12.21.3 / Threat-Hunting-Agent-Codex 0.6.2,
`plugins/threat-hunting-agent/app/skills/registry/` in the supplied project.
Their instructions are retained as source text. Argus loads the applicable
primary Skill and exposes the other packaged Skills/references through
`read_investigation_guidance`.

Runtime adaptations live in `ticket_investigation_guidance.py`:

- The source project's `native/runtime.py` uses `direct_report=True` for its
  Codex-hosted entry point. Argus likewise uses direct Markdown reporting.
  References to older typed `agent.investigation` authoring APIs are bound to
  Argus's existing saved role results, Findings and report output.
- `skills.open` and `skills.open_reference` bind to the packaged-guidance reader.
  Current-run recall binds to Argus session records and tool receipts. Source
  reads use the currently authorized Argus tools/MCP connections.
- Text recall follows `_text_page` / `_text_packet` from the source project's
  `app/backend/thba/agent_runtime/investigation_memory.py`.
- Markdown validation in `ticket_investigation_report.py` is ported from
  `native/codex_report.py:inspect_markdown`; section/Verdict instructions come
  from `skills/tha-native-investigation/SKILL.md:Formal report format`.

The existing Argus Main Agent / Planner / Worker / Finding Explainer / Reporter
roles and UI carry this guidance. Reviewer is not part of the active graph.
