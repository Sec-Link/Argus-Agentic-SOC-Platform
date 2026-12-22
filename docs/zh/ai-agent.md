---
layout: default
title: "AI 智能体"
lang: zh
lang_ref: ai-agent
---

# AI 智能体

AI 智能体是协助 SOC 分析员进行事件调查的集成智能层。它能解释告警、评估风险、提取 IOC、建议修复步骤、应用调查技能，并通过模型上下文协议（MCP）调用安全工具。

> **安全提示：** 请勿在截图、文档或聊天中分享 API Key、密码、令牌或其他敏感凭证。

---

## 配置

**导航：** `Administration → AI Assistant`

模型、执行限制、智能体、工具、MCP 服务和技能均保存在服务端。可见的标签页和操作取决于账号权限。

### Models

1. 进入 **Models**，点击 **Add model**。
2. 填写模型名称、端点、模型标识和 API Key，设置请求超时并启用该配置。
3. 为模型分配可以在会话中使用它的角色，然后保存。
4. 点击模型行中的 **Test**。测试失败时，检查端点、模型标识、密钥以及后端到模型服务的网络连通性。

在 **Execution limits** 中设置整条消息和等待审批的时限。在 **Agents** 中配置角色可用的智能体。通过 **AI tool monitor** 和 **Model usage** 查看工具执行和模型使用情况。

> 访客账号为只读，无法查看已保存的密钥或令牌。

---

## MCP Management

MCP（模型上下文协议）工具通过允许 AI 在分析过程中调用服务、获取结构化上下文，扩展 AI 智能体的能力。

![MCP 管理页面]({{ '/assets/images/ai-agent/mcp-management-n.png' | relative_url }})

### Added MCP Servers

**Added MCP Servers** 表列出已注册的外部 MCP 服务器，列为 **Name**、**Title**、**Endpoint**、**Enabled** 和 **Action**（**Edit**、**Delete**）。可使用 **Refresh** 重新加载列表。

### 添加 MCP Server

![添加 MCP 弹窗]({{ '/assets/images/ai-agent/add-mcp-modal-n.png' | relative_url }})

1. 点击 **Add MCP**。
2. 在 **Add MCP Server** 中填写：
   - **Name** — 唯一的服务器标识（必填；编辑时不可修改）
   - **Title** — 可选的显示标题
   - **Endpoint** — MCP 服务器地址（必填）
   - **Token** — 可选的访问令牌
   - **Enabled** — 启用或停用该服务器
3. 点击 **Create**（编辑时为 **Save**）。

### 内置 MCP 工具

平台内置以下工具，列于 **Built-in MCP Tools** 表：

| 工具 | 说明 | `/api/v1/ai-assistant/mcp/` 下的端点 |
|---|---|---|
| `ticket_context` | 按工单号获取工单上下文及近期时间线 | `ticket-context/<ticket_number>/` |
| `ticket_search_similar_cases` | 按 IOC 关键词搜索历史相似工单 | `ticket-search/similar-cases/` |
| `cmdb_asset_lookup` | 按指标（IP、主机名、资产编号）查询 CMDB 资产 | `cmdb/asset-lookup/` |
| `observables_extract` | 从原始消息、文本或告警 JSON 中提取可观测指标 | `observables/extract/` |

MCP JSON-RPC 端点为 `/api/v1/ai-assistant/mcp/`，工具清单位于 `/api/v1/ai-assistant/mcp/tools/`。

### Skill MCP 工具

**Skill MCP Tools** 表列出用于访问技能库的两个工具：

| 工具 | 说明 |
|---|---|
| `list_skills` | 列出技能库中的技能 |
| `read_skill` | 按名称读取技能文档 |

---

## Skills Management

技能（Skills）是 Markdown 指令文档（`SKILL.md`），指导 AI 如何处理某类案件，例如钓鱼邮件研判或勒索软件响应。技能适用时，其文本会被加入 AI 提示词。

![Skills 管理页面]({{ '/assets/images/ai-agent/skills-management-n.png' | relative_url }})

### Configured Skills

**Configured Skills** 表显示本平台已注册的技能：**Name**、**Version**、**Route**、**Enabled** 开关，以及 **Edit** / **Delete** 操作。只有启用的技能才会提供给 AI。**Name**（设置了时还包括 **Route**）是将技能与其文档匹配的键，因此应与技能库中该技能的目录名保持一致。

### 添加技能

![添加 Skill 弹窗]({{ '/assets/images/ai-agent/add-skill-modal-n.png' | relative_url }})

1. 点击 **Add Skill**。
2. 在 **Add Skill** 中填写：
   - **Name** — 技能标识符（必填；编辑时不可修改）
   - **Version** — 版本字符串，例如 `v1`
   - **Route** — 可选的备用匹配键
   - **Description** — 技能涵盖的内容；AI 据此判断该技能是否相关
   - **Content (SKILL.md)** — Markdown 格式的技能指令；字段下方显示 **Preview**
   - **Enabled** — 启用或停用该技能
3. 点击 **Create**（编辑时为 **Save**）。

### Available Skills (Library)

**Available Skills (Library)** 表显示库中各技能的 **Name**、**Title**、**Description** 和 **Status**。

| 状态 | 含义 |
|---|---|
| **Enabled** | 已添加并启用；AI 可用 |
| **Disabled** | 已添加但已关闭 |
| **Not Added** | 存在于技能库中但尚未添加 |

具备查看和添加技能权限时，点击 **Not Added** 技能旁的 **Add**。在 **Add Skill from Library** 中检查预览和配置，再点击 **Add**。Argus 会保存配置，并使用库中原有的 `SKILL.md`。在 **Configured Skills** 中检查 **Enabled** 开关，确认技能可用。

技能库内置十个技能：

| 技能 | 关注点 |
|---|---|
| `cloud-iam-anomaly` | 云身份与访问异常 |
| `data-exfiltration-detection` | 数据外泄迹象 |
| `dns-c2-investigation` | 基于 DNS 的命令与控制 |
| `incident-containment-planning` | 遏制方案规划 |
| `insider-threat-assessment` | 内部威胁评估 |
| `malware-execution-analysis` | 恶意软件执行分析 |
| `phishing-triage` | 钓鱼邮件研判 |
| `ransomware-response` | 勒索软件响应 |
| `suspicious-login-investigation` | 可疑登录调查 |
| `vulnerability-prioritization` | 漏洞优先级排序 |

每个技能是一个包含 `SKILL.md` 文件的目录。技能库目录默认为后端应用下的 `skills`，若定义了 Django 设置 `AI_SKILLS_DIR` 则读取该设置。

---

## 技能如何被使用

调查智能体和当前角色具备技能使用权限时，已启用的技能可以为调查提供指导。发现技能会列出可用技能，读取技能会加载当前任务所需的指南。已记录的工具调用可在 **AI tool monitor** 中查看。

---

## 在工单中使用 AI 智能体

打开 `Investigation → Tickets → [工单] → AI Assistant`。当前角色有可用的已启用模型时，点击 **New** 创建调查会话，再输入与工单相关的问题。历史调查可从会话列表重新打开。

![合成工单调查会话与探索图]({{ '/assets/images/ai-agent/ticket-investigation.gif' | relative_url }})

- **Exploration Graph** 展示会话记录的调查关系。
- **Findings** 展示有证据支撑的发现及证据缺口。
- **Report** 展示已生成的调查报告。生成失败时，在 Reporter 会话中查看详情。

### @ai 提及

在工作日志评论框输入 `@ai <问题>`，AI 响应将直接发布至工作日志线程。

### @playbook 提及

输入 `@playbook <名称>` 以当前工单为上下文调用可执行工作流剧本，系统执行后将结果发布至工作日志。

---

## 建议工作流

1. 从工单列表打开目标工单。
2. **先**人工查看 **Case Details**、**Timeline**、**Alerts**、**Raw Message** 和 **Evidence**。
3. 在 **AI Assistant** 中创建会话并请求初步评估。
4. 在会话中追问，例如提取可观测对象或解释告警逻辑。
5. 对所有 AI 输出进行批判性审查后再采取行动。
6. 只将经过确认的信息写入评论、任务或处置结论。

---

## 故障排查

| 问题 | 检查项 |
|---|---|
| AI 不响应 | 确认角色已分配可用的已启用模型，然后在 **Models** 中点击 **Test** |
| 无法编辑设置 | 访客账号为只读视图；请使用内部账号 |
| MCP 工具无调用 | 查看 **AI tool monitor** 排查失败原因；确认工单场景是否触发工具使用 |
| 某个库技能始终未被使用 | 其状态必须为 **Enabled**：从 **Available Skills (Library)** 添加，并在 **Configured Skills** 打开 **Enabled** 开关 |
| 技能没有调用记录 | 尚无 AI 分析或对话选用过该技能；确认技能已启用，且其 **Description** 和名称准确描述了应处理的场景 |
| 技能出现失败调用 | 技能库中找不到该技能文档；检查 **Name** 是否与技能目录名一致 |
| Chat 分析不准确 | AI 仅使用当前工单上下文——在战情室中补充更多证据可提升分析质量 |
