<div align="center">

### Argus - 开源 Agentic SOC 平台

[🚀在线演示](https://siem.seclink.info) · [📖 文档](https://sec-link.github.io/Argus-Agentic-SOC-Platform/) · [⭐ GitHub](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform)
</div>

<p align="center">
    <a href="https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/releases" target="_blank">
        <img alt="Release" src="https://img.shields.io/github/v/release/Sec-Link/Argus-Agentic-SOC-Platform"></a>
    <a href="https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/graphs/commit-activity" target="_blank">
        <img alt="commit activity " src="https://img.shields.io/github/commit-activity/m/Sec-Link/Argus-Agentic-SOC-Platform?style=flat-square"></a>
    <a href="https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/" target="_blank">
        <img alt="Issues closed" src="https://img.shields.io/github/issues-closed/Sec-Link/Argus-Agentic-SOC-Platform"></a>
</p>

<p align="center">
  <a href="./README.md"><img alt="English" src="https://img.shields.io/badge/English-d9d9d9"></a>
  <a href="./README_ZH.md"><img alt="Chinese" src="https://img.shields.io/badge/简体中文-d9d9d9"></a>
</p>



## 概述

**Argus** 是一个面向现代安全运营的开源 **AI 原生 Agentic SOC 平台**。
你可以将其作为完整 SOC 平台部署，也可以集成到现有的安全生态中。

它提供了完整的安全运营基础能力：

- ✅AI 驱动调查分析
- ✅安全工作流自动化
- ✅告警与事件管理
- ✅威胁情报增强
- ✅资产上下文管理

同时，Argus 采用 **松耦合且 API-First 的架构**，支持组织：

- ✅通过自定义安全能力扩展 Argus
- ✅将 Argus 集成进现有 SOC 生态

---
## 1. 产品组件

<img width="1677" height="1677" alt="Argus Framework" src="https://github.com/user-attachments/assets/c355fbd7-f2a4-496b-9724-7c61b2826c3c" />
该平台将 SOC 核心对象整合到一个产品中，并结合开源方案：

- **Alerts**：告警接入、缓存、检索与展示
- **Tickets**：事件/工单管理与协作
- **CMDB**：资产清单与上下文关联
- **Dashboards**：运营看板与可视化
- **Correlation**：关联规则与分析
- **Workflows / Orchestrator**：自动化与调度
- **AI Assistant**：面向安全的智能分析与 MCP 工具集成

---

## 2. 核心能力

### 安全运营
- 统一告警接入与汇总
- 工单全生命周期与活动历史
- 基于看板的运营视图
<img width="1898" height="906" alt="Tickets" src="https://github.com/user-attachments/assets/459b590c-48b4-4217-b6f7-bbe865677378" />


### 检测
- 开箱即用的检测用例与关联规则
- Detection-as-code 与规则版本化
- 基于 Sigma 规则的一次编写、跨平台运行的检测用例
<img width="1880" height="866" alt="detection" src="https://github.com/user-attachments/assets/aec94f40-24ff-4b4e-9c2f-e4e9889555b2" />

### 自动化
- 工作流编排与 API 驱动调用
- 定时任务执行与审计日志
- 面向工单/告警的自动化链路
<img width="947" height="450" alt="workflow" src="https://github.com/user-attachments/assets/feb61467-63f2-46d2-812e-69e19b032074" />

### AI 功能
- 内置 AI Assistant 对话式界面
- MCP 风格工具注册表与 JSON-RPC 连接器
- 基于工单上下文的查询、相似案例检索、CMDB 查询与可观测对象提取

<img width="527" height="413" alt="AI Features" src="https://github.com/user-attachments/assets/9ee9875d-e410-4afb-806d-661041df6d2f" />

---

## 3. 系统架构图

### 架构说明

1. 前端层：基于 Next.js App Router 构建；负责页面、UI 组合与 API 代理。
2. API 层：Django + DRF 提供统一业务 API（认证、告警、工单、CMDB、工作流、AI）。
3. 业务层：领域能力按 Django apps 组织，支持独立演进与 RBAC。
4. 数据层：PostgreSQL 为主存储；Elasticsearch 可作为可选告警源。
5. 智能层：AI Assistant 提供对话与工具调用能力，暴露 MCP 风格接口。
6. 自动化层：Orchestrator 与 Workflows 提供定时执行、编排与审计追踪。

**更多信息：**
https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/blob/main/docs/architecture.md

---

## 4. 技术栈

### 前端
- Next.js 15
- React 18
- Ant Design 5

### 后端
- Django 6
- Django REST Framework
- DRF Token Authentication

### 数据 / 基础设施
- PostgreSQL 16（可选）
- Elasticsearch（可选）

---

## 5. 仓库结构

```text
Argus-Agentic-SOC-Platform/
├── backend/                  # Django 后端
│   ├── accounts/
│   ├── alerts/
│   ├── ai_assistant/
│   ├── cmdb/
│   ├── correlation/
│   ├── dashboards/
│   ├── integrations/
│   ├── orchestrator/
│   ├── tickets/
│   ├── workflow_interfaces/
│   ├── workflows/
│   └── siem_project/         # Django 项目 settings / urls
├── frontend/                 # Next.js 前端
│   └── src/
│       ├── app/
│       ├── components/
│       ├── modules/
│       ├── services/
│       └── lib/
├── k8s/                      # Kubernetes 清单
├── docker-compose.yaml       # Docker Compose 部署
├── env.example               # 环境变量模板
└── makefile                  # 辅助命令
```

---

## 6. 用户手册
https://sec-link.github.io/Argus-Agentic-SOC-Platform/zh/overview/

## 7. API 与访问

后端使用 `/api/v1/` 作为 API 前缀，主要模块包括：

- `/api/v1/auth/`：登录、登出、注册、OTP
- `/api/v1/alerts/`：告警能力
- `/api/v1/tickets/`：工单能力
- `/api/v1/cmdb/`：资产管理
- `/api/v1/workflows/`：工作流能力
- `/api/v1/integrations/`：集成配置与测试
- `/api/v1/ai-assistant/`：AI 助手与工具能力
- `/api/v1/mcp/`：MCP JSON-RPC 与工具注册表

前端通过 Next.js route handler 将 `/api/v1/*` 请求代理到后端服务，统一浏览器侧 API 访问入口。

**更多信息：**
https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/blob/main/docs/api-overview.md

---

## 8. 部署

### Docker Compose

`docker-compose.yaml` 保留原生产配置，包含 PostgreSQL、后端、前端和后端代码初始化服务。首次使用前根据 `env.example` 配置 `.env`，包括 `POSTGRES_HOST=db`、数据库凭据、`SECRET_KEY` 和 `WORKFLOW_ENCRYPTION_KEYS`。本配置不部署 Prefect Server 或 Worker；需要运行工作流时，请单独部署并配置可访问的 Prefect 服务。

#### Make 命令

在仓库根目录执行。现在只有一套 Compose 配置，不再使用 `ENV` 或 `-dev`、`-prod` 命令。

```bash
make build           # 构建并启动全部服务
make build-backend   # 只更新后端
make build-frontend  # 只更新前端
make redeploy        # 停止并移除容器，然后重新构建和启动
make logs            # 查看实时日志
make stop            # 停止服务容器，不删除数据卷
make start           # 启动已有服务容器
make restart         # 重启服务容器
```

局部更新要求其他服务已经运行。`build` 和 `build-backend` 会先停止后端，再清空并替换共享代码卷 `argus_backend_app`。重新部署也会停止容器并运行初始化容器。执行前请等待任务完成，并暂停使用该卷的所有外部 Prefect Worker。

**注意：** `make clean` 和 `make clean-rebuild` 会删除 Compose 数据卷及镜像，可能删除 PostgreSQL 数据；后者还会重新构建并启动。执行前请确认数据已备份，并确保没有其他容器正在使用共享卷。

旧版 Compose 使用的项目名和数据卷可能不同。切换前请核对并备份数据库及共享卷；不要使用 `down -v` 迁移。

#### 中国大陆用户访问 Docker Hub

如果访问 Docker 官方镜像仓库较慢或失败，可以通过 `IMAGE_REGISTRY` 指定可访问且可信的镜像仓库或 Docker Hub 镜像服务，无需修改 Dockerfile：

```bash
# 默认使用 Docker Hub
make build

# 指定镜像仓库前缀；请将示例地址替换为实际可用的地址
make build IMAGE_REGISTRY=registry.example.com/dockerhub/library

# 也支持只更新后端或前端
make build-backend IMAGE_REGISTRY=registry.example.com/dockerhub/library
make build-frontend IMAGE_REGISTRY=registry.example.com/dockerhub/library
```

- 默认值为 `docker.io/library`。参数需包含实际仓库命名空间，不带 `https://` 或结尾 `/`；示例地址仅为占位符。
- 目标仓库必须在此前缀下提供 `python:3.13-slim`、`node:24-alpine3.24`、`alpine:3.24` 和 `postgres:16`。
- 私有仓库需先通过 `docker login` 登录，不要把密码或令牌写入 `IMAGE_REGISTRY`。
- 可使用 `export IMAGE_REGISTRY=实际仓库前缀` 在当前终端固定选择，使用 `unset IMAGE_REGISTRY` 恢复默认值；Make 不读取项目 `.env` 中的该参数。
- 此参数只切换镜像仓库路径，不配置 Docker daemon 的镜像加速，也不修改 pip、npm、apt 或 apk 软件源。

### Kubernetes
`k8s/` 目录包含基础部署清单：

- `k8s/backend-deploy.yaml`
- `k8s/frontend-deploy.yaml`
- `k8s/postgres-deploy.yaml`

---

## 9. 安全与加固

生产环境建议：

- 使用安全随机的 `SECRET_KEY`
- 精确设置 `ALLOWED_HOSTS` 与 `CSRF_TRUSTED_ORIGINS`
- 为数据库、对象存储与日志添加备份和监控
- 为 AI/MCP 功能配置访问边界、审计与最小权限

## 10. 加入与贡献
欢迎加入我们！请参考我们的 [CONTRIBUTING.md](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/blob/main/CONTRIBUTING.md) 获取更多信息。

欢迎加入社区，共同让项目更强大、更可靠、更易用。如果 Argus 对你有帮助，欢迎在 GitHub 给我们点个 ⭐ 并分享给更多人。让我们一起构建更安全的数字世界。


**贡献者**


<a href="https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Sec-Link/Argus-Agentic-SOC-Platform" />
</a>

---
