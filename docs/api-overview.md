# API Overview

This document tracks the current code structure, key APIs, database mappings, and schema entrypoints for the SIEM platform.

## Base API Conventions
- Main API prefix: `/api/v1/`
- Authentication: DRF Token Authentication
- Time zone: UTC (`USE_TZ = True`, `TIME_ZONE = UTC`)
- Response style: standard DRF JSON responses
- Pagination/filtering behavior depends on the individual viewset or view implementation

Invalid Token headers return 401 before the view runs, except for DRF views explicitly configured with empty `authentication_classes` (such as report generation). These views still apply their own permissions; `AllowAny` alone does not exempt a view from Token validation. Valid Token and session identity handling is unchanged.

## Schema / API Discovery
- Django admin: `/admin/`
- Current route discovery is primarily through Django router/viewset URL registration

## Backend Apps
- `accounts`: Authentication, user management, group management, RBAC helpers
- `alerts`: Alert list, dashboard metrics, sync, and connector config helpers
- `cmdb`: Asset inventory, asset columns, and audit logs
- `correlation`: Correlation policy and correlation event endpoints
- `integrations`: Integration metadata and external connection utilities
- `dashboards`: Dashboard metadata CRUD
- `tickets`: SLA-aware ticket CRUD, lifecycle actions, and SLA metrics
- `workflows`: Workflow definitions, steps, executions, saved nodes, and workflow stats
- `workflow_interfaces`: External interface endpoints and ingest/webhook entrypoints
- `ai_assistant`: Chat, MCP protocol, skill registry/configuration, and external MCP server management
- `orchestrator`: Tasks, task runs, and task request logs
- `siem_project`: Project settings and top-level URL routing

## Frontend Code Map
| Area | Path | Purpose |
| --- | --- | --- |
| Project URL map | `backend/siem_project/urls.py` | Top-level API routing and app inclusion |
| Auth routes | `backend/accounts/urls.py` | Login/logout/register, users, groups, RBAC |
| Alerts routes | `backend/alerts/urls.py` | Alert list, dashboard, sync, config, diagnostics |
| Tickets routes | `backend/tickets/urls.py` | Ticket CRUD and SLA endpoints |
| CMDB routes | `backend/cmdb/urls.py` | Asset, column, and audit log APIs |
| Correlation routes | `backend/correlation/urls.py` | Correlation policy and events |
| Workflows routes | `backend/workflows/urls.py` | Workflow CRUD, execution, stats, and nodes |
| Interface routes | `backend/workflow_interfaces/urls.py` | Endpoint registration and ingest/webhook ingress |

## API & Key Endpoints

### Authentication
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Auth | `/api/v1/auth/login/` | POST | User login | `backend/accounts/views.py` |
| Auth | `/api/v1/accounts/auth/logout/` | POST | Revoke the user's DRF token | `backend/accounts/views.py` |
| Auth | `/api/v1/auth/register/` | POST | User registration | `backend/accounts/views.py` |
| Auth | `/api/v1/accounts/change-password/` | POST | Change current password | `backend/accounts/urls.py` |

### Accounts / RBAC
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Users | `/api/v1/accounts/users/` | GET/POST | List or create users | `backend/accounts/urls.py` |
| Users | `/api/v1/accounts/users/{public_id}/` | GET/PUT/PATCH/DELETE | User CRUD | `backend/accounts/urls.py` |
| Groups | `/api/v1/accounts/groups/` | GET/POST | List or create groups | `backend/accounts/urls.py` |
| Groups | `/api/v1/accounts/groups/{id}/` | GET/PUT/PATCH/DELETE | Group CRUD | `backend/accounts/urls.py` |
| RBAC | `/api/v1/accounts/rbac/` | various | RBAC helper routes | `backend/accounts/urls.py` |
| Permissions | `/api/v1/permissions/` | various | Permission-related routes | `backend/siem_project/urls.py` |

`GET /api/v1/rbac/me/` returns effective Django permissions and the server-derived readonly flag. Active staff can inspect users, groups and permissions in **Administration → Access Management**. Active superusers can edit them. Other users can read their own account. The group and user permission editors send `expected_permission_ids` or `expected_group_ids` together with the new IDs. HTTP 409 means another editor changed that assignment and the client must reload it.

**Administration → AI Assistant** requires a confirmed non-readonly account and a relevant AI configuration view permission or `review_all_modelusage`. Each configuration tab and editing action uses the corresponding Django permission. Permission preview blocks both administration pages, AI chat and its history. Runtime roles can be assigned to users who have no configuration-management permissions.

Signing out revokes the shared DRF token. Other clients using that token must sign in again. Browser tabs discard the previous account's chat state when the signed-in identity changes.

### Alerts
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Alerts list | `/api/v1/alerts/list/` | GET | Paginated alert list | `backend/alerts/urls.py` |
| Alerts dashboard | `/api/v1/alerts/dashboard/` | GET | Dashboard metrics and trend data | `backend/alerts/urls.py` |
| Alerts sync | `/api/v1/alerts/sync/` | POST | Trigger alert synchronization | `backend/alerts/urls.py` |
| ES config | `/api/v1/alerts/config/es/` | GET/POST | Elasticsearch connection settings | `backend/alerts/urls.py` |
| Webhook config | `/api/v1/alerts/config/webhook/` | GET/POST | Webhook configuration | `backend/alerts/urls.py` |
| ES diagnostics | `/api/v1/alerts/debug/es_status/` | GET | Elasticsearch status diagnostics | `backend/alerts/urls.py` |

### Tickets
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Tickets | `/api/v1/tickets/` | GET/POST | List or create tickets | `backend/tickets/urls.py` |
| Ticket detail | `/api/v1/tickets/{ticket_number}/` | GET/PUT/PATCH/DELETE | Ticket CRUD by ticket number | `backend/tickets/urls.py` |
| SLA metrics | `/api/v1/tickets/sla/` | GET | SLA metric records | `backend/tickets/urls.py` |
| Ticket choices | `/api/v1/tickets/field_choices/` | GET | Field dropdown values | `backend/tickets/views.py` |
| Status update | `/api/v1/tickets/{ticket_number}/update_status/` | POST | Update ticket status | `backend/tickets/views.py` |
| Resolve | `/api/v1/tickets/{ticket_number}/resolve/` | POST | Resolve a ticket | `backend/tickets/views.py` |

Reading a ticket's timeline or shared work logs requires `tickets.view_eventticket`. Posting a work log, including an AI reply or its observables, also requires `tickets.add_ticketworklog`. Guest activity auditing records the action and outcome of chat and ticket AI requests and omits their request bodies.

### Ticket investigation result contracts

Ticket investigation sessions expose structured `runs[].result`, `runs[].synthesis`,
and session-level `findings` in addition to the existing transcript. Apply
`ai_assistant.0023_investigation_result_contracts` before deploying this code.
Ticket API creation prepares the owner's Main/Planner/Reviewer/Reporter/Explainer
runs without invoking a model. Starting investigation remains explicit.

Workers settle as `completed` (answered with saved evidence receipts), `blocked`
(unavailable evidence/execution error), or `exhausted` (budget). Planner must
consume each exact result version before dispatching further work or deciding
`continue_investigation`, `wait_for_input`, or `final_report`. Repeated normalized
question/source/method assignments are rejected. Session records are read
directly from PostgreSQL; knowledge-base/embedding availability is unrelated.

Final reporting requires current independent Reviewer approval, followed by
Finding Explainer and Reporter. These stages have session-record readers only.
Approval/report fingerprints become stale when the saved evidence, goals, Worker
results or synthesis changes. `findings` contains only Planner-accepted claims
with successful evidence-receipt references; dialogue and blocked work are not
Findings. A limited report may remain indeterminate and does not close the ticket.
Planner task creation can also save a `synthesis.plan` row: priority, capability,
reason, start condition, intended Artifacts, expected output and round number.
These are planning declarations, not execution evidence. Worker settlement and
Planner result consumption preserve these fields. Historical tasks without this
metadata are displayed as unrecorded rather than assigned invented values.
Exploration Graph keeps the full graph visible while a node selection highlights
its transitive upstream and downstream paths independently. Shared ancestors do
not cause sibling branches to be highlighted. Type selections highlight only
matching nodes; selecting again or using Show all clears the highlight. Details
open separately, and Finding support edges use exact saved receipt references.
Historical sessions are retained without fabricated structured outcomes; resume
or create a new session to obtain the new contracts. The existing in-process
executor is unchanged: process restarts require an explicit resume from saved
state; this change does not provide a distributed durable job queue.

### CMDB
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Assets | `/api/v1/cmdb/assets/` | GET/POST | Asset inventory CRUD | `backend/cmdb/urls.py` |
| Asset detail | `/api/v1/cmdb/assets/{id}/` | GET/PUT/PATCH/DELETE | Asset CRUD | `backend/cmdb/urls.py` |
| Columns | `/api/v1/cmdb/columns/` | GET/POST | Asset column metadata | `backend/cmdb/urls.py` |
| Column detail | `/api/v1/cmdb/columns/{id}/` | GET/PUT/PATCH/DELETE | Asset column CRUD | `backend/cmdb/urls.py` |
| Logs | `/api/v1/cmdb/logs/` | GET | Asset audit logs | `backend/cmdb/urls.py` |
| Log detail | `/api/v1/cmdb/logs/{id}/` | GET/PUT/PATCH/DELETE | Audit log CRUD | `backend/cmdb/urls.py` |

### Correlation
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Policy | `/api/v1/correlation/policy/` | GET/POST | Fetch or update correlation policy | `backend/correlation/urls.py` |
| Events | `/api/v1/correlation/events/` | GET | Correlation event stream / mock series | `backend/correlation/urls.py` |

### Dashboards / Integrations / Orchestrator
These routes are registered in `backend/siem_project/urls.py` via DRF routers, so the exact set of list/detail actions depends on each ViewSet implementation.

| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Dashboards | `/api/v1/dashboards/` | GET/POST | Dashboard metadata CRUD | `backend/dashboards/views.py` |
| Integrations | `/api/v1/integrations/` | GET/POST | Integration metadata CRUD | `backend/integrations/views.py` |
| ClickHouse test | `/api/v1/integrations/test_clickhouse` | POST | Test ClickHouse config without saving | `backend/integrations/views.py` |
| Integration fetch | `/api/v1/integrations/{id}/fetch-data/` | POST | Bounded Splunk/ClickHouse alert collection | `backend/integrations/views.py` |
| Tasks | `/api/v1/tasks/` | GET/POST | Task definitions | `backend/orchestrator/views.py` |
| Task runs | `/api/v1/task_runs/` | GET/POST | Task run records | `backend/orchestrator/views.py` |
| Task request logs | `/api/v1/task_request_logs/` | GET/POST | Task request logs | `backend/orchestrator/views.py` |

### Special Integration Utilities
See [ClickHouse alert collection](clickhouse-integration.md) for its field mappings,
permissions, limits, credential encryption and deployment notes.

| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| ES test | `/api/v1/integrations/test_es` | GET/POST | Test Elasticsearch connectivity | `backend/siem_project/urls.py` |
| ES preview | `/api/v1/integrations/preview_es` | GET/POST | Preview ES index data | `backend/siem_project/urls.py` |
| ES mapping preview | `/api/v1/integrations/preview_es_mapping` | GET/POST | Preview ES field mappings | `backend/siem_project/urls.py` |

### Workflow Engine
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Action templates | `/api/v1/workflows/action-templates/` | GET/POST | Action template CRUD | `backend/workflows/urls.py` |
| Workflows | `/api/v1/workflows/workflows/` | GET/POST | Workflow CRUD | `backend/workflows/urls.py` |
| Executions | `/api/v1/workflows/executions/` | GET/POST | Workflow execution records | `backend/workflows/urls.py` |
| Steps | `/api/v1/workflows/steps/` | GET/POST | Workflow step CRUD | `backend/workflows/urls.py` |
| Saved nodes | `/api/v1/workflows/saved-nodes/` | GET/POST | Persisted node layouts | `backend/workflows/urls.py` |
| Workflow stats | `/api/v1/workflows/stats/` | GET | Workflow statistics | `backend/workflows/urls.py` |

### Workflow Interfaces
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| Interface endpoints | `/api/v1/interfaces/endpoints/` | GET/POST | External endpoint registry | `backend/workflow_interfaces/urls.py` |
| Interface ingest | `/api/v1/interfaces/endpoints/{endpoint_id}/ingest/` | POST | Ingest data for a registered endpoint | `backend/workflow_interfaces/urls.py` |
| Webhook ingest | `/api/v1/interfaces/webhooks/{endpoint_id}/` | POST | Webhook-style ingest endpoint | `backend/workflow_interfaces/urls.py` |

### AI Assistant / MCP
| Area | Endpoint | Method | Purpose | Backend ref |
| --- | --- | --- | --- | --- |
| AI connectivity | `/api/v1/ai-assistant/test-connectivity` | GET/POST | Health/connectivity check | `backend/siem_project/urls.py` |
| MCP monitor | `/api/v1/ai-assistant/mcp-monitor` | GET/POST | MCP monitoring | `backend/siem_project/urls.py` |
| MCP registry | `/api/v1/ai-assistant/mcp-registry/servers` | GET/POST | MCP server registry | `backend/siem_project/urls.py` |
| Skills monitor | `/api/v1/ai-assistant/skill-monitor` | GET/POST | Skill monitoring | `backend/siem_project/urls.py` |
| Skills catalog | `/api/v1/ai-assistant/skills/catalog` | GET/POST | Available skills catalog | `backend/siem_project/urls.py` |
| Skills config | `/api/v1/ai-assistant/skills/config` | GET/POST | Skill config collection | `backend/siem_project/urls.py` |
| Skill config detail | `/api/v1/ai-assistant/skills/config/{name}` | GET/PUT/PATCH/DELETE | One skill config | `backend/siem_project/urls.py` |
| Skill content detail | `/api/v1/ai-assistant/skills/content/{name}` | GET | Skill content payload | `backend/siem_project/urls.py` |
| AI chat | `/api/v1/ai-assistant/chat` | POST | Chat interaction endpoint | `backend/siem_project/urls.py` |
| Page assistant | `/api/v1/ai-assistant/page-chat` | POST | Authenticated page chat; optional SSE agent with enabled skills/MCP/HTTP tools | `backend/ai_assistant/page_chat.py` |
| Page tool approval | `/api/v1/ai-assistant/page-chat/approvals/{execution_id}` | POST | Owner-only approval/rejection of one pending external tool call | `backend/ai_assistant/page_agent.py` |
| Saved models | `/api/v1/ai-assistant/models/` | GET/POST | Paginated server-managed model connections; API keys are write-only | `backend/ai_assistant/model_profiles.py` |
| Saved model detail | `/api/v1/ai-assistant/models/{id}/` | GET/PATCH/DELETE | One saved model connection | `backend/ai_assistant/model_profiles.py` |
| Saved model connectivity | `/api/v1/ai-assistant/models/{id}/test/` | POST | Test the saved connection with a synthetic prompt and no tools | `backend/ai_assistant/model_profiles.py` |
| Chat model catalog | `/api/v1/ai-assistant/models/catalog/` | GET | Enabled model IDs and display names for chat operators | `backend/ai_assistant/model_profiles.py` |
| AI tool monitor | `/api/v1/ai-assistant/tool-monitor/` | GET | Time-bounded tool attempts, user attribution and scoped aggregates | `backend/ai_assistant/monitor_views.py` |
| Model usage | `/api/v1/ai-assistant/model-monitor/` | GET | Model requests, reported tokens and estimated costs by user/model | `backend/ai_assistant/monitor_views.py` |
| Tool call detail | `/api/v1/ai-assistant/tool-monitor/{id}/` | GET | The selected execution's saved tool arguments, resolved HTTP request where recorded, and result | `backend/ai_assistant/monitor_views.py` |
| Model call detail | `/api/v1/ai-assistant/model-monitor/{id}/` | GET | The selected provider attempt's saved request and public response | `backend/ai_assistant/monitor_views.py` |
| Conversation history | `/api/v1/ai-assistant/conversations/` | GET, POST | Paginated private history list; create a conversation | `backend/ai_assistant/conversation_views.py` |
| Saved conversation | `/api/v1/ai-assistant/conversations/{id}/` | GET, PATCH, DELETE | Retrieve recorded turns, rename, or delete an inactive conversation owned by the current user | `backend/ai_assistant/conversation_views.py` |
| HTTP tools | `/api/v1/ai-assistant/http-tools/` | GET/POST | Paginated HTTP query tool configurations; credentials are write-only | `backend/ai_assistant/http_tool_views.py` |
| HTTP tool detail | `/api/v1/ai-assistant/http-tools/{name}/` | GET/PUT/PATCH/DELETE | One HTTP query tool configuration | `backend/ai_assistant/http_tool_views.py` |
| Agent roles | `/api/v1/ai-assistant/agents/` | GET/POST | Permission-controlled specialist role configuration | `backend/ai_assistant/agent_views.py` |
| Execution limits | `/api/v1/ai-assistant/execution-settings/` | GET/PATCH | Permission-controlled global page-chat execution limits | `backend/ai_assistant/execution_settings.py` |
| Agent role detail | `/api/v1/ai-assistant/agents/{name}/` | GET/PUT/PATCH/DELETE | One specialist role | `backend/ai_assistant/agent_views.py` |
| Chat agent catalog | `/api/v1/ai-assistant/agents/catalog/` | GET | Enabled names, titles and responsibilities for chat operators | `backend/ai_assistant/agent_views.py` |
| External MCP | `/api/v1/ai-assistant/external-mcp` | GET/POST | External MCP server list | `backend/siem_project/urls.py` |
| External MCP detail | `/api/v1/ai-assistant/external-mcp/{name}` | GET/PUT/DELETE | One external MCP server and its per-tool approval policies | `backend/ai_assistant/views.py` |
| External MCP tool configuration | `/api/v1/ai-assistant/external-mcp/{name}/tools/` | GET | Discover the saved server's tools and current approval policies | `backend/ai_assistant/mcp_tool_config.py` |
| External MCP start | `/api/v1/ai-assistant/external-mcp/{name}/start` | POST | Start external MCP server | `backend/siem_project/urls.py` |
| External MCP stop | `/api/v1/ai-assistant/external-mcp/{name}/stop` | POST | Stop external MCP server | `backend/siem_project/urls.py` |
| MCP JSON-RPC | `/api/v1/mcp` | POST | Standard MCP JSON-RPC endpoint | `backend/siem_project/urls.py` |
| MCP tools | `/api/v1/mcp/tools` | GET | Tool manifest | `backend/siem_project/urls.py` |
| MCP ticket context | `/api/v1/mcp/ticket-context/{ticket_number}` | GET | Ticket context retrieval | `backend/siem_project/urls.py` |
| MCP similar cases | `/api/v1/mcp/ticket-search/similar-cases` | GET/POST | Find similar tickets | `backend/siem_project/urls.py` |
| MCP CMDB lookup | `/api/v1/mcp/cmdb/asset-lookup` | GET/POST | Asset lookup | `backend/siem_project/urls.py` |
| MCP observables extract | `/api/v1/mcp/observables/extract` | POST | Extract observables | `backend/siem_project/urls.py` |

### LangChain model execution

Chat, ticket analysis and embeddings use the shared LangChain model client. Install the versions in `backend/requirements.txt` before starting this backend. Model failures use bounded diagnostics rather than logging provider payloads, and model/tool calls are not automatically retried. Existing chat and ticket-analysis response formats are preserved. New tool-result audit payloads are stored only for page-chat executions with an identified actor; legacy ownerless executions retain their existing audit payload behavior. The legacy MCP monitor now returns only the requesting user's attributable executions and derives its counts from that scope. Unattributed legacy records are available only in the new monitor to authorized reviewers.

### Saved models and conversation model selection

Each model has two compatibility switches, both defaulting to true to preserve existing behavior. **Send temperature** (`send_temperature`) sends the saved **Temperature** value (`temperature`, a JSON number from 0 to 2, default 0.2). Zero is a valid value; the model provider may impose a narrower supported range. Disabling the switch retains the saved value but omits the parameter entirely, allowing the provider's default. **Stream model responses** (`streaming_enabled`) controls requests to the model provider. Disable it for JSON-only endpoints: no streaming usage options are sent, and model answers appear after each complete response. The browser's SSE progress channel, tool approvals and Coordinator/specialist delegation remain available. These settings apply to saved-model connection tests, page chat and ticket AI requests. Switch values must be JSON booleans. Nonstreaming calls retain provider-reported token counts and estimated costs; missing usage stays unknown. These settings do not add tool-calling support to models that lack it, or trigger automatic retries.

Apply `ai_assistant.0017_model_compatibility` to the intended database before starting the updated backend, then edit the relevant model under **Models** and test its saved configuration. This additive migration gives existing rows both switches enabled. Rollback can leave the columns in place, but the previous backend will resume sending temperature and streaming requests.

Apply `ai_assistant.0018_model_temperature` for the numeric temperature input. It adds the value with default 0.2 and a database range constraint; existing switch settings are retained. Rollback can leave this column in place, but the previous backend uses its fixed value of 0.2 when temperature is enabled.

**AI Assistant → Models** manages up to 50 shared model connections. Each has a unique display name, provider model ID, OpenAI-compatible HTTP(S) base URL, per-request timeout (integer 1–120 seconds, default 45), enabled flag (default false), and API key. Model compatibility and context limits still depend on the provider; a saved connection does not add a new provider protocol. CRUD requires the corresponding `ai_assistant.view_modelprofile`, `add_modelprofile`, `change_modelprofile`, or `delete_modelprofile` permission. Readonly accounts cannot write. List responses use `{count,next,previous,results}` with a maximum page size of 50; responses are private and not cached.

API keys are encrypted in the database with a domain-separated key derived from Django `SECRET_KEY`, and API reads expose only `has_api_key`. Blank keys on edit retain the saved value; `clear_api_key: true` removes it. An enabled model must have a saved key. Changing its base URL requires a replacement key or explicitly clearing the old key, preventing accidental forwarding of the saved credential to a new target. Keep previous keys in `SECRET_KEY_FALLBACKS` during rotation or re-enter the model keys. Management audit records contain model/actor IDs, actions and enabled state, without API keys, URLs or submitted configuration bodies. Saving a connection does not call the model provider.

Active authenticated non-readonly chat operators can read `/models/catalog/` and use enabled models assigned to one of their Django groups. Active superusers can use every enabled model. This catalog returns only `{id,name,model}`. Every user-facing AI request requires `model_profile_id`, including nonstreaming page chat; `api_key`, `model`, `base_url`, `timeout_seconds` and MCP connection overrides are rejected even when supplied with a saved model. The backend resolves the private connection and checks the user's status and saved configuration version before subsequent model calls. A disabled, deleted, changed or undecryptable selection fails explicitly instead of switching to another provider or retrying automatically. The model selector applies to the next message, including that turn's Coordinator and specialists; switching does not interrupt an in-flight request.

Switching models retains the saved conversation's page snapshots, messages, tool results and specialist findings. Each new turn stores only the safe `model_snapshot` `{id,name,model}`, not the URL or credential. Historical model metadata records which model handled that turn; it does not restore an old credential or authorize a disabled connection. The newly selected provider receives the retained conversation evidence and must support its size.

**Models** replaces the former **General** tab. The page assistant and ticket analysis, ticket chat and `@AI` now send only the selected `model_profile_id`; the browser no longer reads the old local model connection settings or enable switch. A first-time selection uses the first enabled model. An explicitly selected model that becomes unavailable must be reselected instead of silently falling back. Without an enabled model, sending is blocked with a link to Models. Existing browser API keys are not automatically imported into shared server settings; add them in Models if needed. Model changes apply to the next request. Each ticket's model selector covers its analysis card, chat and `@AI` worklog responses.

Saved model rows provide **Test**, which sends one synthetic prompt through the chat model adapter without tools. `POST /models/{id}/test/` accepts only `{}` and requires `view_modelprofile` plus an active non-readonly account. A saved disabled model with a key can be tested before enabling it. Success returns `{ok: true, model}`; failures return a fixed diagnostic and code without raw provider content. The test uses the saved URL, key and timeout and records a metadata-only audit event. The retired `/test-connectivity/` endpoint returns 410 without making a network request; use the saved-model test path instead.

The legacy `/ai-assistant/chat/`, ticket `ai_assistant/` and ticket `ai_mention/` endpoints require `model_profile_id` and reject all client connection overrides. Profile-backed ticket requests require `tickets.view_eventticket`; the analysis card additionally requires `tickets.add_ticketworklog` because it writes an analysis worklog. These permissions are checked before fetching ticket content or decrypting shared credentials and rechecked before model/tool calls. API clients that previously supplied connection details must migrate to a saved model. `mcp_enabled: false` remains an opt-out; MCP endpoints, tokens and servers come only from authorized saved configuration. Synchronous legacy calls expose only external tools explicitly exempted from approval; use the page assistant for tools requiring confirmation. Fixed ticket enrichment calls the built-in queries locally with current resource permissions, without forwarding login tokens or building a network URL from the request Host. Background embeddings retain their separate server configuration.

Apply `ai_assistant.0013_tool_approval_policy` and `ai_assistant.0014_model_profiles` to the intended database before starting the updated backend and frontend. The latter adds the saved-model table and optional per-turn model metadata. Existing conversations remain readable; older turns have an empty model snapshot. Grant new model-management permissions through the existing **Permissions** page; migrations do not broaden existing users' permissions. Back up the database together with the deployment's encryption-key configuration. No new package or service is required.

### User-scoped AI monitoring and estimated model costs

**AI tool monitor** replaces **MCP Status Monitor** and includes HTTP tools, external MCP tools, built-in tools, skill reads and agent delegation attempts recorded by the agent runtime. The redundant global Skill Monitor tab is removed; Skills configuration remains available. **Model usage** counts each model request separately, including Coordinator and specialist rounds, ticket analysis/chat/`@AI`, and saved-model connection tests. These are provider attempts, not conversation-message counts. Embedding/background indexing is outside this model-chat usage report.

Both monitor APIs accept `period_value` (positive integer) and `period_unit` (`hour`, `day`, `week`), defaulting to 24 hours with a maximum range of 365 days. Optional filters are `user_id`, `model_profile_id`, `status`, and tool-name substring `tool` for tool monitoring. Call logs use `page` and `page_size` (20 by default, at most 100). Summary and grouped statistics cover the entire filtered window, independently of pagination. User/model/tool groups and filter choices are capped at 200, with `groups_truncated` signalling the limit; narrow the window or filters for more detail. Timestamps include their timezone and the browser displays local time.

Ordinary authenticated active users see only their own attributed calls, counts, filter choices and costs. Superusers can see all users by default. Grant **Can review all users AI usage** (`ai_assistant.review_all_modelusage`) through the existing Permissions page to authorize other reviewers; `is_staff` alone does not grant this access. Cross-user filters without this permission return 403. The older `/skill-monitor/` global counters require this same review permission because historical skill totals have no reliable owner. Monitor list responses are private/no-store and contain only invocation metadata: tool/model, user, agent, time, duration, status, request reference, safe error code and usage. They do not return prompts, answers, tool arguments/results, endpoints or credentials. Tool duration includes approval wait; rejected and cancelled attempts retain those statuses.

Each call log has a **Details** action, loaded on demand by the individual execution UUID. The shared request reference identifies a conversation turn and is never used to guess which request/response belongs to a call. Detail responses contain `execution`, `request`, and `response`; content envelopes use `{available, data, truncated, reason?}`. Old model attempts have `not_recorded` content. Older tool calls show only evidence actually retained on that execution. Pending, unexecuted, missing, and truncated content have explicit UI states; refreshing details never re-executes a call.

Call content is separate from usage visibility: reading another user's details requires **both** `review_all_modelusage` and `review_all_pagechatconversation`. Superusers have both automatically. Owners must still hold the resource permissions associated with saved evidence; required permissions are retained with new call records even if the conversation is deleted. Detail reads create an ID/action-only audit entry and return private/no-store responses. Review grants saved-evidence access, never approval or execution rights.

The legacy `/mcp-monitor/` endpoint now returns metadata only and rechecks that the account is active. Its `arguments`, `response_payload`, `error`, and `endpoint` fields are removed to prevent bypassing detail permissions; clients needing content must use the UUID detail endpoint. The current monitoring UI already uses the new APIs.

New model details capture an allowlisted view of the final dispatched HTTP JSON body (messages/input, tool definitions and generation settings) and the returned public answer/tool calls/usage. Provider HTTP failures retain only returned `type`, `code`, and `message` fields, never SDK exception prose or echoed `input`/`ctx`. Tool details retain arguments and output; HTTP tools additionally retain their resolved method, URL, query and body before credential injection. Recognized credentials, configured model keys, transport headers and private model reasoning are omitted. SOC indicators such as IPs, domains and hashes are retained. Each side is capped at 128 KiB with explicit truncation, and nested JSON strings may be displayed as objects. These are sanitized content views, not byte-for-byte HTTP archives. Recording does not change the existing model-visible context or retry behavior. Pattern-based credential filtering cannot identify every secret embedded in arbitrary prose.

Native MCP results also remove exact configured-token echoes before returning content or structured artifacts; credential-bearing exceptions use a fixed diagnostic. No authentication token is added to tool metadata or monitoring attribution.

Apply migration `ai_assistant.0016_call_details` before starting the updated application. It adds nullable request/response snapshots and saved resource-permission fields; it does not backfill content or alter existing ownership. Lists defer these potentially large fields. Up to 256 KiB of additional evidence may be retained per call, so include the new fields in the deployment's normal database retention and backup policy. Reverting application code can leave the additive fields in place; reversing this migration removes saved call detail content.

Existing page-chat tool records can be attributed using their server-written audit owner. Other old ownerless records appear as unknown and are visible only to reviewers. New tool records store indexed actor/time attribution. Model usage starts when this feature is deployed; historical model tokens and costs cannot be reconstructed from old conversations and are not fabricated. Removing a conversation or model configuration does not delete its usage ledger; foreign-key references become null while safe display snapshots remain.

An execution marked running has no terminal record yet. Abrupt process termination can leave it unfinished; monitoring does not infer provider billing or silently mark it successful. A model request that finishes after the browser stops waiting can still be billable and is recorded when its provider callback completes.

In **Models**, optionally configure `input_price_per_million`, `output_price_per_million`, and `cached_input_price_per_million` as nonnegative decimal strings with up to six decimal places, plus a three-letter uppercase `currency` (default USD; no prices are assumed). Blank prices are null. Rates and currency are copied to each model request, so later price edits do not recalculate earlier estimates. Estimated cost is `((input - cached) * input_rate + cached * cached_rate + output * output_rate) / 1,000,000`, stored to 12 decimal places. Currencies are aggregated separately without conversion.

Tokens come from provider-reported usage; missing or incomplete counts remain unknown. Official OpenAI and MiniMax chat streams request usage; other compatible gateways retain their existing request format and are counted if they report usage. When cached tokens are positive, a cached-input price is required to estimate cost. If the provider omits the cache split, a distinct cached-input price makes cost unavailable; without a distinct cache price, the estimate applies the input rate to all reported input. Unpriced/unknown calls are not treated as free: the UI shows usage and cost coverage alongside known subtotals. Zero prices are allowed and represent explicitly free usage. Estimates are not provider invoices and do not account for taxes, non-token charges, tiered pricing, discounts or provider-side adjustments.

Apply `ai_assistant.0015_ai_usage_monitoring` to the intended database before starting the updated application. It adds the usage ledger, tool-attribution fields/indexes, model prices and two review permissions; it does not grant permissions to existing non-superusers. Back up first according to the deployment's normal procedure. Reverting application code can leave these additive tables/columns in place; reversing the migration deletes the new accounting ledger and pricing data. No external billing service or new package is required.

### LangChain tools, skills and MCP

The legacy REST tools under `/api/v1/ai-assistant/mcp/` now enforce the same resource permissions as JSON-RPC before querying data: GET `ticket-context/{ticket_number}/`, POST `ticket-search/similar-cases/`, POST `cmdb/asset-lookup/`, and POST `observables/extract/`. All four require an active, non-readonly caller; this includes the GET endpoint even though global readonly middleware normally permits reads. Ticket tools require `tickets.view_eventticket`, asset lookup requires `cmdb.view_asset`, and any supplied nonempty `ticket_number` additionally requires ticket-view permission even when explicit indicators/text are present. Extraction from caller-supplied text alone needs no ticket/asset permission. Authorization denial returns HTTP 403 with a fixed DRF `detail` message; existing authentication failures retain 401. Successful response bodies and routes are unchanged. The legacy CMDB endpoint's missing `Asset` import is restored behind these checks. Existing clients that relied only on login must receive the appropriate resource permissions; readonly users cannot execute these tools.

The legacy `POST /api/v1/ai-assistant/chat/` snapshots the managed execution settings once per request and uses their `max_iterations` for its model-call budget. The request's `max_iterations` integer field is deprecated: it is still validated for compatibility but its value is ignored, even if smaller than the server setting. A settings read failure stops execution instead of falling back to a client value. Client history roles must be `user` or `assistant`; `system`, `developer`, `tool` and other roles return 400 before model execution. Ticket chat sends only these history roles and the existing `ticket_number`; after authorization, the server loads the ticket's number, title, status, priority, event category/result/platform/sources and raw alert into the user prompt as untrusted context. No client system message or new context field is required. This does not change legacy chat into the streaming page-chat runtime or add its whole-turn timeout behavior.

MCP JSON-RPC `tools/call` checks the authenticated caller's active/non-readonly state and resource permissions before executing a tool. `ticket_context` and `ticket_search_similar_cases` require `tickets.view_eventticket`; `cmdb_asset_lookup` requires `cmdb.view_asset`. Any call with a nonempty `ticket_number` also requires `tickets.view_eventticket`, including asset lookup and observable extraction. Tool authorization failures from the RPC handler return HTTP 403 with the original JSON-RPC `id`, error code `-32003` and a fixed message. Authentication and global readonly middleware can reject a request earlier using their existing error format. Tool listing, initialization and successful results keep their existing contracts.

Skill management uses the existing Django permissions: GET `/skills/catalog/`, `/skills/config/`, `/skills/config/{name}/` and `/skills/content/{name}/` require `ai_assistant.view_skillconfig`; configuration POST requires `add_skillconfig`; configuration PUT and content PUT require `change_skillconfig`; configuration DELETE requires `delete_skillconfig`. Readonly accounts cannot write even when granted those permissions. Content PUT can create a skill file, so the UI's full creation flow requires both add and change permissions. These management grants are not required for an operator's Agent to read enabled skills assigned to their Django groups.

Skill configuration changes and content writes record actor, skill name, action, changed field names and outcome through the activity audit. Skill bodies, descriptions and server file paths are excluded from those audit records; guest request summaries omit Skill management bodies too. Configuration writes and their audit records share a database transaction. Content files and audit storage are not one transaction: an audit failure after a file write is an error, but the file may already have changed. The UI reports partial configuration/content saves and blocks saving after a failed content read. Management clients need explicit configuration permissions. Rolling back the application code restores the old authorization weaknesses.

Chat and specialist agents receive native LangChain `BaseTool` / `StructuredTool` objects directly. Built-in queries, knowledge-base searches, configured HTTP tools and `delegate_to_agent` use the same agent tool node and audit/permission middleware. Tool failures remain error `ToolMessage` results. There is no parallel schema/handler registry or custom tool-result wrapper. HTTP tools retain their public-IP-pinned HTTPS transport and server-managed approval policy; LangChain does not replace those security checks with a general-purpose HTTP toolkit.

Skills use progressive disclosure through `SkillsMiddleware`: only enabled skills allowed for the caller appear in the catalog, and the agent loads a document using `read_skill` when needed. Full skill content enters model history as a tool result, not as system instructions. Enabled state is rechecked when reading; names and resolved paths must stay within the skill library. An explicit empty allowlist exposes no skills. A read returns at most 12,000 characters with an explicit truncation notice. Skill selection and reading use normal model rounds; there is no extra selection request outside the agent budget. A one-round budget can request a skill but cannot subsequently synthesize a response from it. Ticket analysis uses the same skill tools and preserves `skills_used` from actual successful reads.

Standard MCP discovery and calls use the [native LangChain MCP integration](https://docs.langchain.com/oss/python/langchain/mcp) (`as_langchain_tool` with FastMCP). `backend/requirements.txt` pins `langchain[mcp]==1.4.3`, `fastmcp==4.1.2` and `mcp==2.3.0`; the LangChain MCP namespace is beta, so these versions are tested together. Install the requirements and restart the backend to load this transport. The native transport itself adds no database tables or services; saved approval policies and models require the migrations documented above.

Configured HTTP MCP endpoints use the initialize-based MCP protocol over Streamable HTTP with JSON or SSE responses. Modern-only servers that require `server/discover` are not enabled by this migration; they need an explicit negotiation policy without automatic tool replay. Each invocation owns its client/session, preventing reuse across closed event loops. Credentials stay in the configured transport and never enter tool metadata. Discovery is limited to 20 pages and rejects repeated cursors. Calls use the configured endpoint, reject redirects, and do not replay after timeout, tool failure or an elicitation request. Structured MCP results are preserved both in the LangChain artifact and in model-visible content. Existing REST compatibility routes and registry management APIs remain available; a failed MCP invocation never switches protocol or tries another endpoint. Nonstandard method/argument aliases such as `tools.call` are no longer guessed after a failed call; such a service must expose the standard MCP interface. The built-in `/api/v1/mcp` accepts initialization notifications with HTTP 202 and returns 405 for a separate GET stream.

Ticket analysis with a user prompt also selects MCP tools through the native agent instead of separate JSON routing/planning requests. Ticket requests with tools or skills use the shared Chat Completions adapter, including MiniMax tool/reasoning replay compatibility; requests without tools retain the existing Responses API path. It retains the limit of one external MCP execution per request; skill reads do not consume that limit. Existing result/context fields are derived from actual tool calls. Automatic ticket enrichment continues to use the existing fixed read operations through the shared MCP client.

### Floating page assistant

The circle at the bottom-right of authenticated pages opens a chat panel. Its **Conversation history** button opens a paginated list with open/continue, new, rename, and delete actions. Conversations are stored for the authenticated owner and survive refresh and logout; ordinary users can access only their own. Superusers can review all users' saved history. Other accounts can be granted **Can review all users AI conversation history** (`ai_assistant.review_all_pagechatconversation`) in Permissions. This review permission explicitly permits reading other users' saved evidence, including evidence from protected resource types, but never grants permission to continue their conversation, approve tools, rename or delete it. Owner access still requires the current source-resource permissions. Review is metadata-audited and does not recover or alter the reviewed execution. The history UI shows owners, supports all/mine and username filters for reviewers, and opens other users' records in read-only mode. API filters are `scope=mine|all`, `owner` (username substring, up to 150 characters) and `owner_id`; list responses include `can_view_all`, and rows expose `owner`, `readonly`, `can_continue` and `can_manage`.

**New chat** keeps the previous conversation in history. Deletion requires confirmation and is rejected while a turn is active. The panel uses the current AI Assistant model settings and captures the current page again when a message is sent. Users can preview the context, share only page structure, or turn off sharing. Previously saved page snapshots remain attached to their original turns and available to subsequent questions, even when new-page sharing is off.

Ticket chat defaults to the current user's messages, including for administrators. Reading or clearing history requires an active account with ticket view permission. Clearing affects only the initiating user's rows.

Before returning an owner's history, the server scans that user's nonempty tool traces for the ticket, including earlier pages. An answer can repeat prior CMDB, knowledge base or Skill evidence. The owner must still have access to those sources. An explicitly failed tool call adds no evidence requirement. Older traces with an unknown outcome retain their existing restrictions.

User and assistant messages both store the initiating user in `created_by`. Authorized reviewers can choose `scope=all` or `owner_id` for read-only review. Existing rows without a recorded owner are visible only in all-user review. The API returns `can_view_all`, `readonly`, `can_continue` and `can_clear`. Switching scope clears local chat context. Work logs posted to the ticket are shared with users who can view the ticket.

Persistent requests include `conversation_id`, the latest `revision`, and `context_options` (`share_page`, `include_content`); they require `stream: true` and must not include client-authored `messages`. The backend loads all recorded turns, including the original messages, page snapshots, public analysis summaries, tool results, specialist findings, partial output, and safe error diagnostics. These records are supplied as explicitly untrusted historical evidence, without replaying executable tool calls or approvals. Provider-private reasoning and API credentials are not stored. Recognized credential fields are filtered; original SOC indicators retain the existing behavior. Model and tool configuration is read afresh, not restored from historical secrets. Saved sharing options are restored for new messages; they do not remove earlier evidence.

History is limited to 200 conversations per user, 200 turns per conversation, 1 MiB of public turn data, and 2 MiB per conversation/model-history request. Limits return an explicit error rather than silently keeping only the last 12 messages. Previously saved information remains available; the configured model can have a smaller context limit. Only one active turn is allowed per conversation, with a revision check rejecting stale tabs (409) and a recovery lease equal to the turn's configured execution timeout plus 60 seconds for abandoned streams. Opening history never resumes old execution or enables old approval buttons. New tool calls require fresh permission and approval checks. Access to protected saved evidence is checked against current resource permissions, including before model calls.

Public stream events are checkpointed at most once per second; consecutive token chunks are coalesced without changing their text. Terminal events are saved before they are delivered to the browser. Stop, disconnect, and failed turns retain recorded partial output. Abrupt process termination can lose events since the last checkpoint; after lease expiry the turn is marked stopped, and expired pending approvals are cancelled. A database write failure is reported as `conversation_save_failed`; the UI retains live output and requires a refresh before continuing. History requires migration `ai_assistant.0011_page_chat_conversations`; apply it before enabling the updated frontend and restart the backend. Existing browser-memory conversations from before this feature cannot be recovered after refresh.

The expand button beside Close docks the chat on the right and resizes the page into the left pane. Drag the divider to adjust their proportions; the page keeps at least 480px and chat at least 360px, plus an 8px divider. The focused divider also accepts Left/Right (Shift for larger steps), Home and End. Restore returns to the floating panel; closing releases the page width. Messages, drafts and page state survive these layout changes. If the available workspace (excluding navigation) becomes narrower than 848px, chat returns to floating mode and expansion is disabled until enough space is available. Ticket grids adapt to the pane width.

The snapshot contains `path` (300 characters), `title` (200), `content`, and optional `kind` (default `page`). Ordinary pages have a 12,000-character content limit. Capture is limited to the rendered main page subtree; navigation, chat itself, hidden elements, form inputs, raw code/event blocks, SVG/canvas content, and portal dialogs are excluded. Credential/account configuration pages share only headings, labels, buttons, and table headers. Common secret labels, bearer/JWT tokens, email addresses, and IPv4 addresses are filtered. Pattern-based filtering is not a complete data-loss-prevention system; sensitive custom components should use `data-ai-context-exclude`. Content outside the snapshot must not be assumed available to the model.

Ticket pages publish explicitly selected data through `AssistantPageContextProvider`, scoped to the mounted route and cleared on unmount. With **Include ticket data** enabled, the assistant uses these records instead of rendered text, including already-loaded information from inactive tabs. Original IP addresses, email addresses, usernames, hostnames, file paths, hashes, and noncredential URL parameters/fragments are sent to the configured AI model for investigation. Disabling it falls back to page structure; disabling **Share current page** omits the snapshot entirely.

- `ticket_detail` (48,000 characters): saved ticket fields and labels, classification, lifecycle dates, SLA/MITRE, raw alert evidence, ticket records and sources, work logs, handle logs, playbook execution metadata, attachment metadata, observables, and previous AI analysis. Each section has its own budget so large alerts do not displace other evidence. Logs prioritize recent entries; counts and truncation markers distinguish loaded data from omitted data. Loading/errors for handle logs and workplans are reported explicitly. No additional API requests, attachment downloads, unsaved form drafts, or workflow actions are triggered.
- `ticket_list` (24,000 characters): the loaded filtered set, search/facet/time-range filters, selected IDs, loaded/filtered counts, and up to 100 ticket summaries. This is not a complete server-wide inventory.

Ticket JSON retains original investigation evidence instead of anonymizing it. Only recognized credential values (including nested password/token/key fields, credential labels/headers and URL credentials) are filtered before size limits apply. Metadata such as `token_count`, `TokenElevationType` and `password_changed` is preserved. The attachment metadata allowlist excludes attachment download paths and binary objects; workflow execution metadata excludes trigger payloads. Paths and encoded text already present in alert evidence remain available. Previous AI results are marked as unverified analysis. The model is asked to reference log IDs/timestamps or alert field paths and state uncertainty when evidence is incomplete. Larger ticket snapshots consume more model context; the configured model's capacity still applies. Ordinary-page filtering is unchanged.

`POST /api/v1/ai-assistant/page-chat/` accepts `message` (4,000 characters), optional `page_context`, and optional legacy `messages` (at most 12 user/assistant entries, 8,000 characters each and 32,000 total). Persistent requests load history from `conversation_id` instead. Both streaming and nonstreaming requests require a saved `model_profile_id`. Client model/MCP connection overrides are rejected with 400, including arbitrary URLs accompanied by a caller-supplied API key. Active-account and readonly checks apply to both modes. Token authentication uses the same case-insensitive parsing and explicit-token precedence as DRF before readonly/audit middleware runs. Without `stream`, the existing tool-free response remains `{ "response": "..." }`, with a sanitized 503 for model failures. Invalid input returns 400 and authentication/readonly restrictions return 401/403.

The floating/docked assistant sends `stream: true` with `Accept: text/event-stream` and receives SSE JSON `data` frames. The endpoint registers an SSE renderer so DRF accepts that header before authentication and validation; failures keep their HTTP status and use a safe terminal error frame. Default and explicit JSON requests retain their existing response format. Events include `status`, `model_call`, `tool_call`, `tool_result`, `answer_delta`, `analysis_summary_delta`, `analysis_summary`, `assistant_response`, `approval_required`, and terminal `done` or `error`. Tool events carry stable `call_id`/`execution_id`; answer and summary events carry an iteration number. The UI retains actual tool steps and partial text on stop/error. Analysis summaries are short model-authored explanations of evidence and conclusions; provider-private reasoning is not requested or exposed. A model gateway that buffers its own output can still limit token granularity.

Stream execution failures carry an additive diagnostic: a fixed `code` and safe `message`, a backend-generated `request_id`, the last reported `stage`, and available `iteration`/agent metadata. Model HTTP failures also include numeric `status_code`. The initial `status` supplies the same request ID so the browser can identify an abruptly closed stream. Codes distinguish model timeout, connection/DNS/TLS failure, authentication, rate/quota limits, model/API compatibility and upstream errors from the whole-turn `execution_timeout` and unexpected `execution_stopped`. DNS/TLS diagnoses require typed exception evidence; generic connection failures do not assert a DNS cause. Unknown exceptions remain `internal_error`. Child `agent_error` events use the same diagnostics without terminating a coordinator that can still summarize partial findings.

For `model_timeout`, typed transport causes distinguish connection establishment (`connect`), sending request data (`write`), waiting for response data (`read`, including during streaming), and waiting for an available connection (`pool`). Chat messages explain the phase and include its configured timeout when the SDK request provides it. Model usage call details retain the same fixed classification under `transport_error`, separately from provider responses. This is diagnostic metadata, not an invented model answer. The configured phase timeout is not elapsed time or the whole-turn deadline. Unknown causes retain the generic message; earlier records cannot recover discarded details. A specialist timeout occurs after dispatch and can be followed by a separate Coordinator model request to summarize the failure; both calls share the turn's request reference but have independent usage records. This does not add retries or change timeout settings.

For HTTP 400/422 validation failures, recognized structured provider fields can add a bounded hint to `message`, such as a missing `messages[].reasoning_content`. The parser accepts nested `error`/`detail`/`errors` envelopes, SDK-unwrapped lists and JSON strings, bounded to four nesting levels, 16 KiB encoded strings, eight validation entries and three hints. A bounded response-JSON fallback recovers structured fields discarded by SDK error unwrapping. Only allowlisted protocol paths and fixed issue labels are returned; provider error text, offending input values, dynamic field names and response bodies are excluded. Unrecognized error shapes retain the general `model_bad_request` message.

For official MiniMax endpoints, the confirmed HTTP 400/422 error signature `type: unprocessable_entity_error` with `message: input new_sensitive (1026)` maps to `model_content_rejected` with a fixed content-safety explanation, rather than API-compatibility advice. This identifies an input rejection under [MiniMax's error codes](https://platform.minimax.io/docs/api-reference/errorcode), not a context-length failure, and does not identify which part of the request triggered it. The backend recognizes the exact signature in either an SDK-unwrapped error or its `error` envelope; other providers and unknown signatures retain existing classification. Coordinator and specialist errors retain the HTTP status and completed findings. No automatic retry or evidence rewriting is added, and raw provider errors are not exposed. For unexpected rejections, request a review from MiniMax support.

MiniMax Chat Completions endpoints (`api.minimax.io`, `api.minimaxi.com` and `api.minimax.cn`) preserve returned `reasoning_content` in backend message state and send it back on subsequent tool rounds, as required by [MiniMax's tool-use protocol](https://platform.minimax.io/docs/guides/text-m3-function-call). This supports models such as `MiniMax-M3.1-Flash-Preview` without exposing that field in answers, SSE events or tool audit results. It does not add reasoning when the provider omitted it. Tool-call-only assistant messages use `content: ""` on replay because the [MiniMax message schema](https://platform.minimax.io/docs/api-reference/text/api/openapi-chat-openai.json) permits strings or arrays, rather than the `null` emitted by the generic OpenAI adapter. Nonempty content is preserved. Other providers and the Responses API retain their existing adapters.

The chat retains errors with their failed turn or child step, alongside partial output. Browser HTTP errors, broken connections, incomplete streams and malformed frames have separate client diagnostics; no request is replayed automatically. Page-chat diagnostic warning logs include the matching request ID, error code, stage, iteration and HTTP status, never raw exception text, tracebacks, model payloads, credentials or provider URLs. On model 400/422 failures, `request_summary` additionally reports fixed adapter/tool-choice categories, message and tool counts, tool-ID uniqueness/pairing, and field types/lengths for the last six messages. Lengths are character/element counts, not token counts; IDs and field contents are not logged. This metadata is validated again before logging and removed from browser events. Cleanup failures use `cleanup_failed` in server logs without replacing the original result. Stage and request-structure metadata are diagnostic evidence, not proof of the underlying rejection cause.

The VS Code `Debug: Django` configuration and `.run/start-langchain.ps1` use `--noreload`. Restart that backend after Python changes; Next.js development hot reload only updates the frontend. An older backend can still send unclassified errors without a request ID, displayed as `server_error`. Restarting loads diagnostics for new requests; it cannot recover the cause of a previous failure whose details were discarded.

The agent uses enabled Skill configurations and enabled external MCP servers from **AI Assistant**, plus built-in ticket/CMDB/observable queries. Browser-supplied tool registries are rejected. Built-in reads enforce the current user's ticket, asset and knowledge-base read permissions on the server. External calls require owner approval by default; a superuser can explicitly disable approval for an individual HTTP tool or an exact tool name on a saved MCP server. Descriptions, model instructions, browser flags and MCP annotations cannot waive approval. For tools requiring approval, `POST .../approvals/{execution_id}/` with `{ "decision": "approve" }` or `{ "decision": "reject" }` confirms the exact tool, arguments and endpoint, is restricted to the initiating user, expires after the configured approval wait (default 90 seconds, capped by the remaining whole-turn deadline), and rejects replay with 409. The enabled server, credentials and configuration version are rechecked before execution. Only that endpoint/tool is invoked, without retries, redirects or argument aliases; no user login token is forwarded. Saved MCP server IDs and configuration versions remain bound through discovery and execution, including when multiple configurations share an endpoint. Endpoint-only legacy dispatch rejects ambiguous server identities.

Snapshots, skills and tool results are untrusted evidence, not authorization. Requests with `conversation_id` persist the public transcript and snapshots as described above; legacy requests without it remain stateless. Tool arguments/results and actor/approval metadata also use existing MCP execution audit records. Recognized credentials are removed from tool diagnostics and model-bound results while original SOC indicators are preserved. Conversation management auditing records IDs and actions, never transcript/title content; guest action/status auditing omits page-chat and conversation request bodies. External tool errors remain failures. The nonstreaming JSON response format is unchanged; clients must send a saved model ID.

Without configured specialists, each turn defaults to six agent model calls (including skill selection and reads) and a five-minute stream lifetime, with a bounded event queue. These application limits are configurable in **AI Assistant → Execution limits**. Stop/disconnect prevents subsequent agent calls and cancels pending approvals; a model/HTTP call already in flight may finish within its timeout and cannot be undone. The UI states this explicitly. The proxy does not retry page-chat or approval POSTs on another origin. Django gzip and proxy buffering are disabled for the stream. Production SSE needs the existing threaded Gunicorn deployment (or equivalent streaming support); heartbeat frames alone do not prevent sync-worker timeouts. Each active stream still occupies a serving thread. HTTP tool configuration requires migration `ai_assistant.0007_http_tool_config`; no additional packages or services are required.

### Page-chat execution limits

**AI Assistant → Execution limits** stores one server-wide policy for streaming page chat. The `execution_timeout` at 300 seconds is an Argus whole-turn deadline, not an LLM-provider or LangChain default: it includes Coordinator, specialists, tools, and approval waits. `GET /api/v1/ai-assistant/execution-settings/` requires `ai_assistant.view_executionsettings` and returns defaults without creating a row when no policy is saved. `PATCH` requires `ai_assistant.change_executionsettings`; readonly accounts cannot update it. Both slash forms work. The endpoint returns exactly these five integer fields and rejects unknown fields, noninteger values, and out-of-range values:

| Field | Default | Allowed range | Scope |
| --- | --- | --- | --- |
| `execution_timeout_seconds` | 300 | 30–7200 | Entire streamed user-message execution |
| `approval_timeout_seconds` | 90 | 10–1800 | One approval wait, capped by remaining execution time |
| `max_iterations` | 6 | 1–1000 | Model calls without configured specialists |
| `coordinator_max_iterations` | 101 | 2–1001 | Ceiling on the Coordinator's dynamically derived model-call budget |
| `max_delegations` | 100 | 1–1000 | Total specialist assignments across all roles in one user message |

The approval timeout cannot exceed the whole-turn timeout. A turn snapshots the saved policy once; edits apply only to new requests. Browser-supplied chat fields cannot override the policy. Specialist model-call and per-role assignment budgets remain in **Agents** and must also be satisfied. Requests selecting more roles than the global assignment budget, or too many roles to leave a Coordinator round for the final answer, return 400 before execution starts. The conversation lease follows the configured execution timeout, so longer allowed turns do not expire at the former fixed lease duration. Configuration writes are transactional and audit only the actor, action, and numeric limits. Existing role permissions are not broadened automatically; grant the new view/change permissions through the existing Permissions page.

The selected model's request timeout in **Models**, HTTP-tool timeouts, provider limits, context-window capacity, and deployment/proxy timeouts are independent. Increasing the whole-turn deadline cannot override a shorter external timeout and increases how long a serving thread and pending conversation may stay occupied. Apply `ai_assistant.0012_execution_settings` to the intended database before starting the updated code; it adds a singleton table and retains previous defaults. Rollback can leave this additive table in place, while old code resumes its fixed limits. No new package or service is required.

### Coordinator and specialist agents

**AI Assistant → Agents** manages up to 50 specialist roles. Each has a unique mention name (lowercase letters, digits and underscores, at most 48 characters), display name (120), responsibility/routing description (500), instructions (6,000), and an enabled flag that defaults to false. `max_iterations` sets model rounds per delegated task (integer 1–100, default 3); Skill selection and reads are included in this budget. `max_delegations` limits how often that role can be assigned work in one user message (integer 1–100, default 3). These are upper limits, not required execution counts. Started attempts count even if they fail or return incomplete findings; counts reset for the next user message. Both settings appear in the management list and use plain text inputs in the create/edit form: enter digits directly, without preset options or steppers. Empty, fractional, signed, scientific-notation and out-of-range entries are rejected; the API receives integers. `coordinator` and `catalog` are reserved names. The built-in coordinator remains responsible for dividing work and synthesizing the final answer. All agents reuse the current AI Assistant model configuration; this feature adds no services or dependencies.

With enabled roles, unqualified chat requests let the coordinator choose specialists or answer simple questions directly. Typing `@name` in the chat input opens autocomplete and selects up to three distinct enabled roles. Email addresses and code examples do not select roles. The frontend sends these names in the optional `agent_names` field of the streaming page-chat request; this explicit field is authoritative. Mentions embedded in page snapshots, conversation history, tool output or model text never change that field. Unknown/disabled selections return 400 before streaming, and `agent_names` requires `stream: true`. When roles are selected, delegation is restricted to those roles, and each must be attempted before the turn can complete. The model provider must support function calling, including a named `tool_choice`; ignoring required delegation cannot produce a successful turn.

The coordinator receives routing descriptions, each role's budgets and `delegate_to_agent`. When the caller has enabled, authorized Skills in the local library, the coordinator also receives their catalog and the `list_skills` and `read_skill` tools. Skill calls use coordinator model rounds without consuming delegation slots. Built-in queries, external MCP and HTTP tools remain restricted to specialists in this mode.

The coordinator chooses a focused task for a specialist, which receives the original question, shared page snapshot/history and its configured role instructions. Specialists use the existing enabled Skills, built-in queries, MCP and HTTP tools; they cannot delegate further. Execution is serial. The shared delegation budget is the sum of available roles' `max_delegations`, capped by the global `max_delegations` setting (default 100 per turn). Each role must also stay within its own limit. Explicitly selected roles must be attempted before repeating a role. Each task uses its configured `max_iterations`. The coordinator allows `min(coordinator_max_iterations, max(6, shared_budget + 1))` model rounds, with a default ceiling of 101. Its final round requests no tool calls and the server rejects new assignments in that round even if a model ignores that instruction. If selected roles are still unattempted when the final round is reached, the turn fails explicitly.

The whole turn uses the global execution deadline (default five minutes), and model context limits may stop a long investigation sooner. Larger numbers do not guarantee every permitted call will run. Defaults remain three per role, but multiple roles can collectively exceed three assignments; increasing budgets can increase latency and model usage. The backend enforces limits independently of model instructions and does not accept chat-request overrides of these managed settings.

Specialist events carry `agent`, `agent_title`, and `delegation_id`. `agent_start`, `agent_done`, and `agent_error` show the assigned task and bounded result, while existing model/tool/approval events appear under that specialist. Pending approvals also appear as separate cards after the current answer, with the agent, tool, request preview and decision buttons; collapsing execution steps cannot hide them. Only the coordinator's answer updates the main response; only the root `done`/`error` terminates the stream. The coordinator receives at most 12,000 characters per specialist result with an explicit truncation marker. Failure, cancellation and iteration-limit results remain distinct from completed work.

Tool lifecycle and approval events enter the bounded page-chat queue directly from tool threads, preserving each approval-gated execution's `tool_call` → `approval_required` → `tool_result` order. They do not depend on the graph's stream waiter, which can be blocked by a batch of tools waiting for approval or the serial tool lock. Model token streaming still uses the graph stream. Each call whose policy requires approval gets its own approval card. Calls exempted by saved policy still emit tool steps and audit results; rejecting or stopping prevents subsequent external execution, including exempted tools.

Every agent acts as the initiating user. Role instructions do not confer permissions. Enabled state and configuration version are rechecked before specialist model calls, tool calls and approved external execution. All agents use the same saved per-tool approval policy and owner-only approval flow where required. Rejecting an external call prevents additional external calls by any agent in that turn; a new user message is required to authorize a later attempt. Stop/disconnect shares cancellation across the coordinator and specialists, and cancels pending approvals. Existing tool audits include role name, configuration version and delegation ID inside `_page_chat` metadata, including denied calls.

Management requires the corresponding `ai_assistant.view_agentconfig`, `add_agentconfig`, `change_agentconfig`, or `delete_agentconfig` permission. The authenticated non-readonly chat catalog exposes `name`, `title`, and `role` for enabled agents assigned to the caller, without full instructions; chat operators do not need configuration-edit permissions. CRUD lists use `{count,next,previous,results}`, default page size 50 and maximum 100. Configuration audit records include the two numeric budgets and omit role prompts and bodies. Apply migrations through `ai_assistant.0010_expand_agent_execution_limits` to the intended database before starting the updated application; 0009 adds the budget columns with default 3, and 0010 expands their validators without rewriting saved values. Older clients may omit the new fields: creation uses defaults and updates preserve existing values. Budget changes update the configuration version and stop further execution of an already-running specialist under the previous version. Existing permissions are not automatically broadened; assign management permissions through the existing Permissions page. Rolling back the code restores the earlier runtime caps; larger saved values may need lowering before editing with the old API. Retain the additive columns when rolling back; reversing 0009 removes saved budget settings.

### AI resource use roles

Chat tool discovery isolates each MCP server. Connection, timeout, remote authentication, protocol, configuration and tool-definition failures skip that server's entire catalog; healthy MCP servers, built-in tools and HTTP tools remain available. An empty catalog is successful and does not produce a warning. If all MCP servers fail, the assistant can still answer using its remaining capabilities and receives an instruction to disclose missing evidence. Argus permission/configuration changes, cancellation and execution deadlines still stop the operation. The management tool-directory endpoint continues returning an error for failed discovery.

The page assistant emits a non-terminal `warning` event with `code: "mcp_server_unavailable"`, `source: "mcp"` and a bounded display `message`. It remains beside the reply and is restored from saved history; the same server is reported once per turn across specialists. Legacy `/chat/` includes the warning in `trace`; prompted ticket AI responses add a `warnings` array only when needed, and existing AI worklogs retain those warnings. These messages describe availability during that request, not the server's current health. They do not expose endpoint URLs, credentials or raw exceptions.

Discovery failures produce `mcp_discovery_failed` diagnostic logs with server and available request/actor IDs. They do not create tool-execution records or increment tool-call statistics. Discovery retains the existing per-server timeout and sequential order; there is no retry, shared catalog cache or automatic failover of actual tool execution. Multiple specialists can still wait separately for the same unavailable server. No migration or new dependency is required.

Under **Administration → AI Assistant**, edit a row in **Models**, **Agents**, **Skills Management**, **Tools** or **MCP Management** to choose allowed Django groups. Model, agent and skill configuration APIs accept `use_group_ids`. The server filters operator catalogs and checks the initiating user's current access before use. Group membership changes apply to subsequent model and tool calls. A saved-model connectivity test is a fixed management probe authorized by `view_modelprofile`. It accepts no user prompt.

For an existing model, agent, skill, HTTP tool or external MCP server, the editor needs both the appropriate configuration change permission and its `manage_access_<model>` permission to replace allowed groups. Management reads include `use_roles` with the IDs and names of the assigned groups. Omitting `use_group_ids` preserves the assignment on JSON and form updates. An authorized editor can clear it with an explicit empty JSON array.

**MCP Management → Built-in MCP tools** controls each built-in tool separately. `GET /api/v1/ai-assistant/builtin-mcp/access/` requires `view_builtinmcptoolaccess`. `PATCH /api/v1/ai-assistant/builtin-mcp/access/{name}/` accepts `use_group_ids` and requires `change_builtinmcptoolaccess`. The runtime also checks ticket and CMDB permissions. The normal MCP manifest and JSON-RPC tool list contain the caller's usable tools. External MCP assignments apply to all tools on that server.

Apply `ai_assistant.0020_ai_resource_use_roles` before starting the updated application. Existing models, agents, skills and the four built-in MCP tools initially have empty role lists. Assign roles to at least one enabled model before ordinary operators resume chatting. Existing HTTP tool and external MCP server assignments are preserved. Reversing 0020 discards the new role assignments.

Migration `0021_access_management_history` updates older Access Management conversation and diagnostic permissions using saved page paths. A conversation that also contains audit or registration pages keeps the permissions for both. For a detached page-chat diagnostic whose original page can no longer be determined, the owner needs both the old permission and staff access. Reversing this migration restores the historical permission marker.

Apply migrations through `0022_skill_history_permissions` before serving chat traffic with this version. Successful Skill reads bind saved evidence to the configuration ID and document name. Reading history, continuing a conversation, and opening related call details require current access to the original enabled Skill. Recreating a configuration under the same name grants access only to the new configuration. The data migration uses recorded successful reads to protect existing evidence. If an old read cannot be tied to its original configuration, owner access to the affected evidence stays restricted. Authorized cross-user history review remains available. Reversing 0022 removes the Skill requirements from stored permission lists and preserves the conversation content and tool traces.

Migration `0025_repair_legacy_skill_reads` revisits histories marked `skill:unresolved` by 0022. It restores precise Skill requirements where saved tool results or matching executions establish the original identity. Ambiguous identities and inherited call-detail restrictions are retained. Active superusers can access their own history with an unresolved legacy marker. Identified Skills still require their original enabled configuration.

When an ordinary owner's history includes an unresolved read, the history API returns `partial_history: true` if the owner has the other required permissions. For page chat, the detail includes complete turns before the first ambiguous read when that boundary can be established. The owner can start a new conversation. For ticket chat, the response omits ambiguous evidence and potentially dependent replies. The owner can continue in the same ticket. For follow-ups, the server matches the requested messages against that owner's visible saved messages before sending history to the model. Clearing history also removes those messages from subsequent replay.

HTTP tools and MCP servers each accept `use_group_ids`, an array of Django Group IDs. The settings UI calls these **Allowed roles**. An empty list denies ordinary users; active superusers have implicit access. Configuration view/edit permissions do not grant use. HTTP tools are filtered before registration; MCP servers are filtered before any discovery request or credential use. The initiating user's current membership, active/readonly state and saved configuration version are rechecked before execution and again after approval. Specialists inherit the same caller scope. The initiating user retains approval/rejection of their own pending calls; no separate approver role or cross-user approval queue is introduced. A caller who loses use access can reject a pending request but cannot approve it.

Editing these lists requires the existing add/change permission plus `ai_assistant.manage_access_httptoolconfig` or `ai_assistant.manage_access_externalmcpserver`. `/api/v1/ai-assistant/tool-access-roles/` returns only `{id,name}` rows to active non-readonly access managers. Grant these permissions through the existing Permissions page. Only superusers may turn approval off. Any non-superuser configuration change restores approval, so a changed destination, payload or role grant cannot inherit an old exemption. MCP registry discovery requires MCP configuration-add permission.

MCP credentials are write-only API fields: reads return `has_token`; an omitted or blank `token` retains the secret, and `clear_token: true` clears it. Changing an endpoint with a saved token requires replacing or explicitly clearing it. Tool outputs and schemas never receive these stored credentials.

Deploy migration `ai_assistant.0019_external_tool_use_roles` before starting the updated application. It adds empty role lists and resets existing HTTP/MCP approval exemptions because earlier exemptions did not require superuser authorization. Existing ordinary users therefore need explicit role assignments; superusers must reauthorize any desired exemption. The migration does not grant management permissions or remove configurations. Retain these additive fields on rollback; reverting the code also reintroduces the old authorization behavior and is not a safe security rollback. No production migration is performed by the regression commands below.

### Per-tool approval settings

The **Require approval** switch on an HTTP tool controls `requires_approval` (strict boolean, default `true`). The same setting is available for each tool under an MCP server's **Configure tools** action. These settings apply to the floating/docked assistant and its specialists. Turning approval off is a superuser's standing authorization for that configured tool, so choose it only for tools whose permitted effects and data access are understood. It does not bypass authentication, readonly restrictions, live enabled/configuration checks, cancellation, execution deadlines or audit creation. Browser chat requests cannot supply an exemption. A skipped prompt records `requires_approval: false` and `decision: not_required_by_policy` in the execution audit; no synthetic user approval is recorded.

MCP configuration uses `tool_approvals`, an object mapping exact remote tool names to booleans. Missing names require approval, including newly discovered tools; `readOnlyHint` and other remote annotations do not change the policy. The map is limited to 200 entries with names up to 200 characters and strict boolean values. **Configure tools** explicitly fetches `/external-mcp/{name}/tools/` using the saved server endpoint and credential. It returns `{tools:[{name,description,input_schema,requires_approval}],tool_approvals,updated_at}` without the token, and rejects catalogs over 200 tools, duplicate/invalid names or schemas over 16 KiB. Opening ordinary settings does not trigger discovery.

Saving an existing server's `tool_approvals` through `PUT /external-mcp/{name}/` must include `approval_policy_version` equal to the catalog's `updated_at`. A stale or missing version returns 400 and requires reloading the catalog. Changing the endpoint or token always resets exemptions to `{}`, even when a submitted map contains disabled approvals. Ordinary server edits that omit the map do not need the policy version. Updates are transactional; metadata audit records identify the actor, server and changed tool names/booleans, without schemas, URLs or credentials. Updating a tool/server configuration invalidates its old execution snapshot; send a new message to use the change.

MCP list/detail/catalog reads require `ai_assistant.view_externalmcpserver`; create requires `add_externalmcpserver`, update/start/stop require `change_externalmcpserver`, and delete requires `delete_externalmcpserver`. Readonly accounts cannot perform writes even with these permissions. These existing management permissions are now enforced on every server-management route; users previously relying only on login must receive the appropriate permissions. HTTP configuration continues to use its existing `*_httptoolconfig` permissions. Migration `ai_assistant.0013_tool_approval_policy` adds defaults that preserve approval for all existing tools. When rolling back code, retain the additive columns; old code continues requiring approval, while reversing the migration deletes saved exemptions.

### Configurable HTTP query tools

**AI Assistant → Tools** manages named GET/POST query tools used by the floating/docked streaming assistant. Select **Add tool** to configure a description, a fixed public HTTPS URL, typed AI input parameters, query parameter templates, an optional POST JSON body, timeout (1–30 seconds), and optional Bearer or custom-header authentication. Tools are disabled by default. Save, enable and assign allowed roles to make the tool available to those users' assistants. No provider call happens when saving configuration.

Placeholders use `{parameter}`. A whole JSON value placeholder retains its declared string/number/integer/boolean type; embedded placeholders produce strings. Omitted optional parameters remove their whole-placeholder query/body entries; optional values embedded in a larger string must be supplied. URL path parameters must be required and are encoded as single segments. Hostnames, object keys and authentication headers cannot be generated by the model. URL query strings belong in `query_params`. Put credentials in the authentication field, not descriptions, URLs or templates.

Configuration CRUD requires authentication and the corresponding Django `ai_assistant.view_httptoolconfig`, `add_httptoolconfig`, `change_httptoolconfig`, or `delete_httptoolconfig` permission. Administrators can assign them through the existing **Permissions** page; migration does not automatically grant them to existing users. Readonly accounts cannot write or execute tools. List responses are `{count,next,previous,results}` with `page` and `page_size` (default 50, maximum 200). Credentials are encrypted in the database using an application-specific key derived from Django `SECRET_KEY`; reads return only `has_auth_secret`. Blank credentials on edit retain the stored value; `clear_auth_secret: true` explicitly removes it. Changing the URL, method or authentication settings requires re-entering or clearing the saved credential. Keep prior Django keys in `SECRET_KEY_FALLBACKS` during rotation or re-enter credentials; never commit these keys.

Enabled tools are registered as `http__{name}`. Active authenticated operators whose current roles are allowed can request them through the page assistant; each call requires owner confirmation unless its saved `requires_approval` is explicitly false. When required, approval shows the resolved method, URL, query and body without authentication headers. Approval and execution bind to a configuration version; changing, disabling or deleting it requires a new turn. Results and actor/approval-policy metadata appear in the existing execution trace/audit, and configuration changes have separate audit events without credentials or request bodies. Tool output is untrusted evidence and cannot authorize another action. Legacy nonstreaming chat and workflows do not automatically gain these tools.

Requests use verified TLS with the original hostname and connect directly to a validated public IP. Loopback/private/link-local/reserved addresses, mixed private/public DNS results and IP transition addresses are rejected. Redirects, retries and environment proxies are not used. Responses are capped at 64 KiB with an explicit truncation flag, and compressed responses are rejected. The request deadline/cancellation closes the active socket; operating-system DNS resolution may finish later, but no HTTP request starts after cancellation/expiry. HTTP failures stay failed tool steps with safe diagnostics. Recognized credentials and exact configured credential echoes are removed before results reach the model or audit; IPs and other investigation evidence remain unchanged. These tools are intended for information queries. GET and POST both require approval by default; the method alone never grants an exemption.

Apply the additive migration to the intended development database before starting the updated backend (not run automatically):

```powershell
.\.venv\Scripts\python.exe backend/manage.py migrate ai_assistant
```

Local regression verification (synthetic data, temporary SQLite test database, no production configuration or live model/MCP services):

```powershell
# From frontend/
node --test src/modules/aiAssistant/pageContext.test.mjs
node --test src/modules/aiAssistant/assistantSplit.test.mjs
node --test src/services/aiAssistant/stream.test.mjs src/modules/aiAssistant/chatState.test.mjs
node --test src/modules/aiAssistant/conversationHistory.test.mjs
node --test src/modules/aiAssistant/chatModel.test.mjs
node --test src/modules/aiAssistant/usageMonitor.test.mjs
node --test src/modules/aiAssistant/modelPricing.test.mjs
node --test src/modules/aiAssistant/httpToolForm.test.mjs
node --test src/modules/aiAssistant/agentMentions.test.mjs
node --test src/modules/aiAssistant/agentLimits.test.mjs
node --test src/modules/aiAssistant/skillManagement.test.mjs
node --test src/modules/tickets/aiContext.test.mjs
node --test src/modules/tickets/ticketChatHistory.test.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false

# From backend/
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests --settings=ai_assistant.tests.legacy_chat_settings --verbosity=1
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_internal_skill_security ai_assistant.tests.test_legacy_chat_security --settings=ai_assistant.tests.legacy_chat_settings --verbosity=1
..\.venv\Scripts\python.exe manage.py check --settings=ai_assistant.tests.legacy_chat_settings
..\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run --settings=ai_assistant.tests.legacy_chat_settings
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_tool_access ai_assistant.tests.test_external_tool_security ai_assistant.tests.test_ai_request_security ai_assistant.tests.test_builtin_enrichment_security --settings=ai_assistant.tests.page_chat_settings --verbosity=1
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_conversation_history ai_assistant.tests.test_conversation_stream --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_page_chat ai_assistant.tests.test_page_agent ai_assistant.tests.test_chat_agent ai_assistant.tests.test_mcp_gateway_exact ai_assistant.tests.test_page_event_redaction --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_http_tools ai_assistant.tests.test_http_tool_api ai_assistant.tests.test_page_http_tools --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_mcp_tool_config ai_assistant.tests.test_tool_approval_runtime ai_assistant.tests.test_model_profiles ai_assistant.tests.test_model_profile_chat --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_legacy_model_selection ai_assistant.tests.test_contracts --settings=ai_assistant.tests.legacy_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_ticket_chat_history --settings=ai_assistant.tests.legacy_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_usage_monitors ai_assistant.tests.test_usage_recording ai_assistant.tests.test_monitoring_privacy --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_call_details --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_agent_api ai_assistant.tests.test_multi_agent ai_assistant.tests.test_multi_agent_limits --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_model_client ai_assistant.tests.test_minimax_model ai_assistant.tests.test_model_validation ai_assistant.tests.test_chat_errors --settings=ai_assistant.tests.page_chat_settings --verbosity=2
..\.venv\Scripts\python.exe manage.py test ai_assistant.tests.test_skill_tools ai_assistant.tests.test_mcp_tools ai_assistant.tests.test_native_tool_lifecycle --settings=ai_assistant.tests.page_chat_settings --verbosity=2
```

