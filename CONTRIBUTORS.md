# Contributors

Thanks to everyone who has helped build Argus. This page lists the main contributors and the areas they have worked on.

For the live, automatically updated list, see the [GitHub contributors graph](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/graphs/contributors).

## Main contributors

Data as of 2026-11-30. Contributors are ordered by merged pull requests, then by non-merge commits on `main`.

| Contributor | Merged PRs | Commits on `main` | Active | Main areas |
| --- | ---: | ---: | --- | --- |
| [michaelsss1](https://github.com/michaelsss1) | 18 | 64 | 2026-02 – 2026-11 | Platform security and dependency upgrades, Docker / Kubernetes deployment, Splunk ingestion and rule publishing, ClickHouse and ClickStack integrations, notification actions (Slack, Feishu) |
| [alexchen16](https://github.com/alexchen16) | 17 | 46 | 2026-02 – 2026-11 | Initial Django project setup, frontend migration, tickets, CMDB, workflows and interface management, Prefect workflows, optional module management, README / docs, Code of Conduct, `AGENTS.md` |
| [Mitsushima1](https://github.com/Mitsushima1) | 14 | 45 | 2026-04 – 2026-11 | Alerts and dashboard migration, correlation, OTP login, detection dashboards and mapping, coverage overview and log source discovery, risk objects, SOC reporting, permission fixes |
| [qkqiankai](https://github.com/qkqiankai) | 10 | 49 | 2026-04 – 2026-11 | Orchestrator, integration migration, Lucene backend and field mapping, detection version control, Kibana connector, AI assistant and new AI UI, ticket investigation sessions |
| [FSEPIC](https://github.com/FSEPIC) | 6 | 36 | 2026-08 – 2026-11 | Workflow engine (secrets, published execution lifecycle, cloning, scheduling), LangChain-based multi-agent AI assistant with model management and monitoring |

## Other contributors

- [korelor](https://github.com/korelor): fixed a missing `WorkflowWritePayload` export (#61).

Automated contributions from bots (`github-actions[bot]`, `manifest-app[bot]`, Copilot) are not listed.

## How these numbers were collected

- **Merged PRs**: pull requests merged into `Sec-Link/Argus-Agentic-SOC-Platform`, by PR author.
- **Commits on `main`**: `git log --no-merges` on `main`. Some contributors committed under more than one Git name or account. Those commits were attributed to the GitHub account that opened the PR containing them:
  - `qkqiankai`: also commits as `qk` and `kaiqi`.
  - `Mitsushima1`: also commits as `jake` and as `Mitsushima0` (linked account `example123`).
  - `alexchen16`: also commits as `alexchen` and `Alex Chen`.
  - `FSEPIC`: commits as `EPICFS`.
  - `korelor`: commits as `kasi`.
- Line counts are left out on purpose. A few commits add or remove large generated or data files, which makes line totals misleading.

To be added or to correct your entry, open a pull request that edits this file.
