---
name: telemetry-coverage
description: "Assess ingestion or sensor visibility when a no-hit, missing trigger or asset/time-window gap may reflect licensing, scope, retention or coverage."
metadata:
  version: 0.1.2
---

# Assess telemetry visibility

Before a Wiz read, open [wiz-investigation](../wiz-investigation/SKILL.md) and read its `references/operations.md` with that parent Skill ID for exact selectors, UTC bounds, pagination and entitlement limits. This analytical Skill does not add Tool operations.

Use `china_soc.wiz_hunt` coverage/sensors operations only with their supported identifiers, and actual Splunk source knowledge or event receipts where relevant. An AWS account number is not a Wiz coverage-resource ID.


## When to use
A no-hit or absent trigger may be explained by source licensing, ingestion scope, retention or sensor coverage.

## Input
Actual Wiz coverage_resource_id from a returned log-ingestion resource/account, supported origin/project scope, sensor ID/search and the incident window being assessed.

## Output
Observed coverage/sensor identity, status and source clocks; whether the available facts support relevant visibility, plus exact unverified retention/uptime/entitlement scope.

## Procedure
1. Use coverage only with an actual Wiz coverage-resource ID, not a provider account number or instance short ID.
2. Use sensors with exact sensor_id or a candidate search and validate returned workload/provider identity.
3. Compare current first/last-event/day/week/status clocks to the needed incident window without inventing retention or uptime.
4. Preserve actual scoped errors and consider materially different permitted telemetry instead of repeating denied equivalent calls.

## Boundary
Coverage metadata is not activity evidence. Missing permission, absent sensor or stale coverage does not establish no exploitation or benignness; another Wiz operation may still be usable.

## Handoff
Return visibility constraints to investigate-threat and the relevant behavior Skill; select independent authorized telemetry when it can answer the open question.
