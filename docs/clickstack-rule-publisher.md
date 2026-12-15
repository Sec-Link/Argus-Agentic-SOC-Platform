# ClickStack / HyperDX Rule Publisher

This connector manages Saved Searches and Alerts on self-hosted HyperDX External
API v2. It is separate from the existing `clickhouse` connector, which only reads
alert rows through the ClickHouse SQL HTTP API. It does not add a Webhook receiver
or write notification payloads into ClickHouse tables.

## Configure and Publish

1. In Data Pipeline > Integrations, configure **ClickStack / HyperDX**. Use the
   API origin (for example `https://hyperdx.example.com` or an internal HyperDX
   service on port 8000), not the UI port or ClickHouse port 8123. Do not include
   `/api/v2`, URL credentials, a query string or a fragment.
2. Enter a HyperDX **Personal API Access Key**, not an ingestion key. Test
   Connection reads available log Sources and Webhooks; it does not create or
   evaluate any alert. Optional default Source/Webhook selections can be saved.
3. In Detection, open a Sigma rule and select **ClickStack**. Choose the publisher,
   log Source and existing Webhook, evaluation interval, comparison and count.
   The Source defines the table and must cover the Sigma rule's intended logsource;
   the compiler does not infer a table or automatically filter Azure/product data.
4. Add any target-specific field mappings, such as `operationName` to
   `LogAttributes.operationName`. These mappings do not use or change the global
   Elastic/Splunk mapping profiles. Unmapped fields retain their Sigma names.
5. Compile Lucene to preview, then save the configuration. Publishing requires a
   confirmation: **HyperDX can immediately evaluate the Alert and send Webhook
   notifications**. There is no assumed disabled-on-create API behavior.
6. Refresh Status reconciles the two resource IDs and compares their configurations.
   Republish updates existing resources rather than creating duplicates. Delete
   Remote Rule removes the managed Alert, Saved Search and binding, not the Sigma
   rule. A shared Sigma rule or integration cannot be removed while bindings exist.

Search Alerts count matching events in the configured evaluation windows. They do
not automatically copy each matched event into a different table. An independent
Webhook receiver is needed for alert ingestion/enrichment. HyperDX's own private
Webhook target restrictions still apply; Argus does not bypass them.

## Supported Rules and Compatibility

The first version supports a single Sigma event document with one condition,
Boolean combinations, scalar/list values and `contains`, `startswith`, `endswith`
and `all` modifiers. Correlation, multi-document rules, timeframe aggregation,
null/existence checks, regex/CIDR, field references, case-sensitive modifiers and
other unsupported modifiers fail explicitly rather than falling back to `*`.
An existing pySigma Lucene backend is reused without adding dependencies, but
HyperDX is a Lucene-like dialect, not Elasticsearch. Validate the preview and
matching behavior on your actual Source; search/tokenization semantics can differ.

Standard modifier-only keyword selections (`keywords: {'|all': ['grep', 'password']}`)
are supported and remain AND-linked full-text terms, not a field named `keywords`.
A non-empty `detection.condition` is required; for example `selection and keywords`.

This requires HyperDX External API v2 Saved Search/Alert CRUD and Source/Webhook
listing. Older releases lacking these endpoints or threshold operators must be
upgraded or use supported settings. There is no enable/disable control in this
implementation; silencing notifications is not equivalent to stopping evaluation.
The complete settings owned by this publisher are replaced on republish. Extra
manually configured channels/grouping/scheduling are not preserved.
The Saved Search and Alert updates are separate API calls, not an atomic remote
transaction; an existing active Alert can evaluate between those calls. Plan a
maintenance window or silence it in HyperDX when notifications must be suppressed.

## Security and Recovery

- API keys are encrypted using the existing integration credential helper and
  Django `SECRET_KEY`/`SECRET_KEY_FALLBACKS`. GET responses return only
  `api_key_configured`. Blank key updates retain the existing secret; changing a
  host requires re-entry, and a host with existing bindings cannot be changed.
  Back up the key material before rotation. TLS verification defaults to enabled;
  use HTTPS for credential-bearing connections outside trusted local development.
- Production requests require the HyperDX target in `CONNECTOR_HTTP_ALLOWED_HOSTS`.
  Existing DNS/IP validation, metadata/loopback blocking, pinned connections, no
  redirects/proxies, response size limits and timeouts remain enforced. In Docker,
  use a reachable service hostname, not container-local `localhost`.
- Discovery/tests/save/publish/refresh require `integrations.change_integration`;
  reading bindings requires `integrations.view_integration`; remote deletion
  requires `integrations.delete_integration`. Read-only users cannot mutate remote
  state. Publication outcomes are recorded in deployment and security audit logs,
  without credentials, rule YAML or raw upstream responses.
- Each resource has a publication-specific ownership marker. Foreign resources
  are not overwritten/deleted. Before changing or deleting a Saved Search, the
  publisher checks for additional attached Alerts to avoid affecting other rules.
- A durable operation journal and lease protect overlapping requests. Remote IDs
  are recorded between steps. On a partial failure, Refresh Status can recover
  owned resources by their markers; republish can complete a confirmed partial
  publication. If a create timed out and no resource can be found, it remains
  `pending_sync`: verify the remote outcome administratively before repairing the
  binding. There is deliberately no blind retry that could duplicate active Alerts.
  A definite HTTP rejection can be refreshed and retried after its cause is fixed.
- Published version/configuration/source hash are separate from ELK/Splunk state.
  This feature neither ingests alerts nor changes the shared Elastic enabled flag.

## API and Deployment

| Method | Argus path | Purpose |
| --- | --- | --- |
| POST | `/api/v1/integrations/` | Save `type: clickstack_rule_publisher` |
| POST | `/api/v1/integrations/test_clickstack` | Discover using unsaved credentials |
| POST | `/api/v1/integrations/{id}/test/` | Discover using saved credentials |
| GET/POST | `/api/v1/detections/rules/{rule_id}/clickstack/` | List/save target bindings |
| POST | `/api/v1/detections/rules/{rule_id}/clickstack/{id}/` | `publish` or `refresh` |
| DELETE | `/api/v1/detections/rules/{rule_id}/clickstack/{id}/` | Delete remote resources/binding |

Publish requests require `expected_version` and `confirm_active: true`. HyperDX
requests use `/api/v2/sources`, `/webhooks`, `/saved-searches` and `/alerts`, with
GET/POST/PUT/DELETE as appropriate. Listings are bounded and paginated where the
server supports it; exceeding the discovery budget fails instead of silently
truncating ownership checks. Test Connection verifies read access, not publish
permission or notification delivery.

Source/Webhook preflight checks use the same authenticated list endpoints as
discovery and match the selected IDs after bounded pagination. In particular,
HyperDX does not provide `GET /api/v2/webhooks/{id}`; a 404 on that unsupported
route must not be treated as an invisible Webhook. Missing Sources, non-log Sources
and missing Webhooks are reported separately; HTTP authentication/authorization
errors remain errors rather than being converted into missing resources. After a
failed preflight, Refresh Status clears the pending operation before publishing
again. This does not bypass HyperDX team scoping or Webhook destination validation.

Rebuild backend/frontend images together and apply the additive
`detections.0010_clickstack_rule_publication` migration before using the feature.
No dependencies or new secret environment variables are introduced. No deployment
or real service mutation is performed by the automated tests. Before rolling back,
remove active remote resources/bindings deliberately; reverting application code
does not stop HyperDX Alerts. The additive table can remain during a code rollback.

References: [Saved Search API](https://clickhouse.com/docs/clickstack/api-reference/saved-searches/create-saved-search),
[Alert API](https://clickhouse.com/docs/clickstack/api-reference/alerts/create-alert),
[HyperDX search](https://clickhouse.com/docs/clickstack/features/search).
