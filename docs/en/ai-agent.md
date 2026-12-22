---
layout: default
title: "AI Agent"
lang: en
lang_ref: ai-agent
---

# AI Agent

The AI Agent is an integrated intelligence layer that assists SOC analysts during incident investigation. It can explain alerts, assess risk, extract IOCs, suggest remediation steps, apply investigation skills, and invoke security tools via the Model Context Protocol (MCP).

> **Security note:** Never share API keys, passwords, tokens, or other sensitive credentials in screenshots, documents, or chat messages.

---

## Configuration

**Navigation:** `Administration → AI Assistant`

Argus stores models, execution limits, agents, tools, MCP servers, and skills on the server. Available tabs and actions depend on your permissions.

### Models

1. Open **Models** and click **Add model**.
2. Enter the model name, endpoint, model identifier, and API key. Set the request timeout and enable the profile.
3. Assign the roles allowed to use the profile in conversations, then save.
4. Click **Test** on the model row. If it fails, check the endpoint, model identifier, key, and connectivity from the backend.

Use **Execution limits** to set time limits for the full message and for approval waits. Use **Agents** to configure the agents available to your roles. **AI tool monitor** and **Model usage** show tool execution and model activity.

> Guest accounts have a read-only view and cannot see stored keys or tokens.

---

## MCP Management

MCP (Model Context Protocol) tools extend the AI Agent's capabilities by allowing it to call services and retrieve structured context during analysis.

![MCP Management]({{ '/assets/images/ai-agent/mcp-management-n.png' | relative_url }})

### Added MCP Servers

The **Added MCP Servers** table lists registered external MCP servers with the columns **Name**, **Title**, **Endpoint**, **Enabled**, and **Action** (**Edit**, **Delete**). Use **Refresh** to reload the list.

### Adding an MCP Server

![Add MCP Modal]({{ '/assets/images/ai-agent/add-mcp-modal-n.png' | relative_url }})

1. Click **Add MCP**.
2. In **Add MCP Server**, fill in:
   - **Name** — unique server identifier (required; cannot be changed when editing)
   - **Title** — optional display title
   - **Endpoint** — MCP server URL (required)
   - **Token** — optional access token
   - **Enabled** — switch the server on or off
3. Click **Create** (or **Save** when editing).

### Built-in MCP Tools

The platform ships with the following tools, listed in the **Built-in MCP Tools** table:

| Tool | Description | Endpoint under `/api/v1/ai-assistant/mcp/` |
|---|---|---|
| `ticket_context` | Get ticket context and recent timeline by ticket number | `ticket-context/<ticket_number>/` |
| `ticket_search_similar_cases` | Search similar historical tickets by IOC keywords | `ticket-search/similar-cases/` |
| `cmdb_asset_lookup` | Look up CMDB assets by indicators (IPs, hostnames, asset numbers) | `cmdb/asset-lookup/` |
| `observables_extract` | Extract observables from a raw message, text, or alert JSON | `observables/extract/` |

The MCP JSON-RPC endpoint is `/api/v1/ai-assistant/mcp/`, and the tool manifest is at `/api/v1/ai-assistant/mcp/tools/`.

### Skill MCP Tools

The **Skill MCP Tools** table lists the two tools used to access the skill library:

| Tool | Description |
|---|---|
| `list_skills` | List skills from the skill library |
| `read_skill` | Read a skill document by name |

---

## Skills Management

Skills are Markdown instruction documents (`SKILL.md`) that guide the AI on how to handle a specific kind of case, such as phishing triage or ransomware response. When a skill applies, its text is added to the AI prompt.

![Skills Management]({{ '/assets/images/ai-agent/skills-management-n.png' | relative_url }})

### Configured Skills

The **Configured Skills** table shows skills registered on this platform: **Name**, **Version**, **Route**, an **Enabled** switch, and **Edit** / **Delete** actions. Only enabled skills are offered to the AI. **Name** (and **Route**, when set) is the key used to match a skill to its document, so keep it equal to the skill's directory name in the library.

### Adding a Skill

![Add Skill Modal]({{ '/assets/images/ai-agent/add-skill-modal-n.png' | relative_url }})

1. Click **Add Skill**.
2. In **Add Skill**, fill in:
   - **Name** — skill identifier (required; cannot be changed when editing)
   - **Version** — version string, for example `v1`
   - **Route** — optional alternative match key
   - **Description** — what the skill covers; the AI uses it when deciding whether the skill is relevant
   - **Content (SKILL.md)** — the skill instructions in Markdown; a **Preview** is shown below the field
   - **Enabled** — switch the skill on or off
3. Click **Create** (or **Save** when editing).

### Available Skills (Library)

The **Available Skills (Library)** table lists each skill's **Name**, **Title**, **Description**, and **Status**.

| Status | Meaning |
|---|---|
| **Enabled** | Added and enabled; available to the AI |
| **Disabled** | Added but switched off |
| **Not Added** | Present in the library but not yet added |

With permission to view and add skills, click **Add** next to a **Not Added** skill. Review the preview and configuration in **Add Skill from Library**, then click **Add**. Argus saves the configuration and uses the library's `SKILL.md`. Check the **Enabled** switch in **Configured Skills** to confirm the skill is available.

The library ships with ten skills:

| Skill | Focus |
|---|---|
| `cloud-iam-anomaly` | Cloud identity and access anomalies |
| `data-exfiltration-detection` | Data exfiltration indicators |
| `dns-c2-investigation` | DNS-based command and control |
| `incident-containment-planning` | Containment planning |
| `insider-threat-assessment` | Insider threat assessment |
| `malware-execution-analysis` | Malware execution analysis |
| `phishing-triage` | Phishing email triage |
| `ransomware-response` | Ransomware response |
| `suspicious-login-investigation` | Suspicious login investigation |
| `vulnerability-prioritization` | Vulnerability prioritization |

Each skill is a directory containing a `SKILL.md` file. The library directory is `skills` in the backend application by default and is read from the Django setting `AI_SKILLS_DIR` when that is defined.

---

## How Skills Are Used

Enabled skills can provide investigation guidance when the session's agent and your role can use them. Skill discovery lists available skills, and reading a skill loads its instructions for the current task. Use **AI tool monitor** to review recorded tool calls.

---

## Using the AI Agent in Tickets

Open `Investigation → Tickets → [ticket] → AI Assistant`. With an enabled model available to your role, click **New** to start an investigation session and enter a question about the case. Use the session list to reopen an earlier investigation.

![Synthetic ticket investigation and exploration graph]({{ '/assets/images/ai-agent/ticket-investigation.gif' | relative_url }})

- **Exploration Graph** shows the relationships recorded in the session.
- **Findings** shows evidence-backed findings and evidence gaps.
- **Report** shows the investigation report after generation. If generation fails, check the Reporter session for details.

### @ai Mention

In the Work Log comment box, type `@ai <your question>` to post an inline AI response directly to the work log thread.

### @playbook Mention

Type `@playbook <name>` to invoke a callable workflow with the current ticket as context. The system executes the selected playbook and posts the result to the work log.

---

## Recommended Workflow

1. Open a ticket from the Tickets list.
2. Manually review **Case Details**, **Timeline**, **Alerts**, **Raw Message**, and **Evidence** first.
3. Start a session in **AI Assistant** and ask for an initial assessment.
4. Ask follow-up questions in the session to extract observables or clarify alert logic.
5. Critically review all AI output before acting on it.
6. Record only confirmed findings in comments, tasks, or resolution notes.

---

## Troubleshooting

| Issue | Check |
|---|---|
| AI not responding | Check that an enabled model is assigned to your role and run **Test** in **Models** |
| Cannot edit settings | Guest accounts have a read-only view; use an internal account |
| MCP tools not invoking | Check **AI tool monitor** for failures; confirm the ticket scenario triggers tool usage |
| A library skill never gets used | Its status must be **Enabled**: add it from **Available Skills (Library)** and switch **Enabled** on in **Configured Skills** |
| A skill has no recorded calls | No AI run or chat has selected that skill yet; check that the skill is enabled and that its **Description** and name describe the cases it should handle |
| Skill shows failed calls | The skill document was not found in the library; check that **Name** matches the skill directory name |
| Chat gives inaccurate responses | The AI uses only the current ticket context; add more evidence to the War Room for richer analysis |
