<div align="center">

### Argus - An Open Source Agentic SOC Platform

[🚀Live Demo](https://siem.seclink.info) · [📖 Documentation](https://sec-link.github.io/Argus-Agentic-SOC-Platform/) · [⭐ GitHub](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform)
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



##  Overview

**Argus** is an open-source **AI-native Agentic SOC platform** designed for modern security operations.
You can deploy it as a complete SOC platform or integrate with your existing security ecosystems.

It provides a complete security operations foundation with:

- ✅AI-powered Investigation
- ✅Security Workflow Automation
- ✅Alert and Incident Management
- ✅Threat Intelligence Enrichment
- ✅Asset Context Management

At the same time, Argus is built with a **loosely coupled and API-first architecture**, allowing organizations to:

- ✅ Extend Argus with custom security capabilities
- ✅ Integrate Argus into existing SOC ecosystems

---
## 1. Product Components

<img width="1677" height="1677" alt="Argus Framework" src="https://github.com/user-attachments/assets/c355fbd7-f2a4-496b-9724-7c61b2826c3c" />

The platform consolidates core SOC objects into one product with open-source solutions:

- **Alerts**: alert ingestion, caching, search, and display
- **Tickets**: incident/ticket management and collaboration
- **CMDB**: asset inventory and contextual linking
- **Dashboards**: operational dashboards and visualizations
- **Correlation**: correlation rules and analysis
- **Workflows / Orchestrator**: automation and scheduling
- **AI Assistant**: security-focused intelligent analysis and MCP tool integration

---

## 2. Core Capabilities

### Security Operations
- Unified alert ingestion and aggregation
- Ticket lifecycle and activity history
- Dashboard-based operational views
<img width="1898" height="906" alt="Tickets" src="https://github.com/user-attachments/assets/459b590c-48b4-4217-b6f7-bbe865677378" />


### Detection
- Out-of-box use cases detection and correlation rules
- Detection-as-code and rule versioning
- Write-once, run-anywhere detection with Sigma rules
<img width="1880" height="866" alt="detection" src="https://github.com/user-attachments/assets/aec94f40-24ff-4b4e-9c2f-e4e9889555b2" />

### Automation
- Workflow orchestration and API-driven calls
- Scheduled task execution and audit logs
- Automation chains for tickets/alerts
<img width="947" height="450" alt="workflow" src="https://github.com/user-attachments/assets/feb61467-63f2-46d2-812e-69e19b032074" />

### AI Features
- Built-in AI Assistant conversational interface
- MCP-style tool registry and JSON-RPC connector
- Ticket-context queries, similar-case retrieval, CMDB queries, and observable extraction

<img width="527" height="413" alt="AI Features" src="https://github.com/user-attachments/assets/9ee9875d-e410-4afb-806d-661041df6d2f" />

---

## 3. System Architecture Diagram

### Architecture Notes

1. Frontend: Built with Next.js App Router; handles pages, UI composition, and API proxying.
2. API Layer: Django + DRF provide unified business APIs (auth, alerts, tickets, CMDB, workflows, AI).
3. Business Layer: Domain features are organized into Django apps for independent evolution and RBAC.
4. Data Layer: PostgreSQL is the primary datastore; Elasticsearch is an optional alert source.
5. Intelligence Layer: AI Assistant offers conversation and tool-call capabilities, exposing MCP-style interfaces.
6. Automation Layer: Orchestrator and Workflows provide scheduled execution, orchestration, and audit trails.

**More information:**
https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/blob/main/docs/architecture.md

---

## 4. Tech Stack

### Frontend
- Next.js 15
- React 18
- Ant Design 5

### Backend
- Django 6
- Django REST Framework
- DRF Token Authentication

### Data / Infrastructure
- PostgreSQL 16 (optional)
- Elasticsearch (optional)

---

## 5. Repository Layout

```text
Argus-Agentic-SOC-Platform/
├── backend/                  # Django backend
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
│   └── siem_project/         # Django project settings / urls
├── frontend/                 # Next.js frontend
│   └── src/
│       ├── app/
│       ├── components/
│       ├── modules/
│       ├── services/
│       └── lib/
├── k8s/                      # Kubernetes manifests
├── docker-compose.yaml       # Docker Compose deployment
├── env.example               # Env template
└── makefile                  # Helper targets
```

---

## 6. User Manual
https://sec-link.github.io/Argus-Agentic-SOC-Platform/zh/overview/

## 7. API and access

The backend uses `/api/v1/` as the API prefix. Main areas include:

- `/api/v1/auth/`: login, logout, register, OTP
- `/api/v1/alerts/`: alerts capabilities
- `/api/v1/tickets/`: ticketing capabilities
- `/api/v1/cmdb/`: asset management
- `/api/v1/workflows/`: workflow capabilities
- `/api/v1/integrations/`: integration config and tests
- `/api/v1/ai-assistant/`: AI assistant and tooling
- `/api/v1/mcp/`: MCP JSON-RPC and tool registry

The frontend proxies `/api/v1/*` requests via a Next.js route handler to the backend service, centralizing browser-side API access.

**More information:**
https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/blob/main/docs/api-overview.md

---

## 8. Deployment

### Docker Compose

`docker-compose.yaml` retains the former production configuration and includes PostgreSQL, the backend, the frontend and a backend code initializer. Before first use, configure `.env` from `env.example`, including `POSTGRES_HOST=db`, database credentials, `SECRET_KEY` and `WORKFLOW_ENCRYPTION_KEYS`. This configuration does not deploy Prefect Server or a Worker; deploy and configure an accessible Prefect service separately when running workflows.

#### Make Commands

Run these commands from the repository root. There is now one Compose configuration; `ENV` and the `-dev` and `-prod` commands are no longer used.

```bash
make build           # Build and start all services
make build-backend   # Update only the backend
make build-frontend  # Update only the frontend
make redeploy        # Stop and remove containers, then rebuild and start
make logs            # Follow logs
make stop            # Stop service containers without deleting volumes
make start           # Start existing service containers
make restart         # Restart service containers
```

Partial updates require the other services to be running. `build` and `build-backend` stop the backend before clearing and replacing the shared code volume `argus_backend_app`. Redeployment also stops containers and runs the initializer. Wait for flows to finish and pause all external Prefect Workers using the volume first.

**Warning:** `make clean` and `make clean-rebuild` remove Compose volumes and images and may delete PostgreSQL data; the latter also rebuilds and starts the services. Back up data first and ensure no other containers are using the shared volume.

Previous Compose project names and volume names may differ. Check and back up the database and shared volume before switching; do not use `down -v` for migration.

#### Accessing Docker Hub from Mainland China

For users in mainland China, if Docker Hub is slow or unreachable, specify an
accessible, trusted registry or Docker Hub mirror using `IMAGE_REGISTRY`, without
editing the Dockerfiles:

```bash
# Use Docker Hub by default.
make build

# Specify a registry prefix; replace the example with an accessible registry.
make build IMAGE_REGISTRY=registry.example.com/dockerhub/library

# Backend-only and frontend-only updates are also supported.
make build-backend IMAGE_REGISTRY=registry.example.com/dockerhub/library
make build-frontend IMAGE_REGISTRY=registry.example.com/dockerhub/library
```

- The default is `docker.io/library`. Include the actual repository namespace, without `https://` or a trailing `/`; the example address is only a placeholder.
- The registry must provide `python:3.13-slim`, `node:24-alpine3.24`, `alpine:3.24`, and `postgres:16` under that prefix.
- Authenticate private registries with `docker login`; do not put passwords or tokens in `IMAGE_REGISTRY`.
- Use `export IMAGE_REGISTRY=your-registry-prefix` to keep the selection in the current shell, and `unset IMAGE_REGISTRY` to restore the default. Make does not read this variable from the project's `.env` file.
- This variable only changes image repository paths. It does not configure Docker daemon mirrors or change pip, npm, apt, or apk package sources.

### Kubernetes
The `k8s/` directory contains basic deployment manifests:

- `k8s/backend-deploy.yaml`
- `k8s/frontend-deploy.yaml`
- `k8s/postgres-deploy.yaml`

---

## 9. Security & Hardening

In production we recommend:

- Use a secure random `SECRET_KEY`.
- Precisely set `ALLOWED_HOSTS` and `CSRF_TRUSTED_ORIGINS`.
- Add backups and monitoring for DB, object storage, and logs.
- Configure access boundaries, auditing, and least-privilege for AI/MCP features.

## 10. Contribution
We welcome contributions! Please refer to our [CONTRIBUTING.md](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/blob/main/CONTRIBUTING.md) for more information.

Join our community and help us make the project more powerful, reliable, and accessible. If Argus has been helpful to you, please consider giving us a ⭐ on GitHub and sharing it with others. Together, we can build a safer and more secure digital world.


**Contributors**


<a href="https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Sec-Link/Argus-Agentic-SOC-Platform" />
</a>

---
