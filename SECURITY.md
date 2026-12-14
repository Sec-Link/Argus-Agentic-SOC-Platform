# Security Policy

Argus is a security operations platform. It holds alerts, incident data, asset context and integration credentials, and it can run response actions. We take vulnerabilities in it seriously and appreciate responsible disclosure.

## Supported versions

Security fixes are made on the `main` branch and shipped in the next release. We do not backport fixes to older releases.

| Version | Supported |
| ------- | --------- |
| `main` | Yes |
| Latest release | Yes |
| Older releases | No. Please upgrade. |

## Reporting a vulnerability

**Do not report security vulnerabilities through public GitHub issues, pull requests or discussions.**

Report them privately in one of these ways:

- **GitHub private vulnerability reporting (preferred).** Go to the [Security tab](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/security) of this repository, click **Report a vulnerability**, and fill in the form. Only the maintainers can see it.
- **Email.** Send your report to [security@seclink.info](mailto:security@seclink.info). Use this if you cannot use GitHub, or if the report concerns a deployment operated by the Argus team, such as the public demo site.

### What to include

The more of this you can give us, the faster we can fix the problem:

- The affected component, endpoint or file, and the commit or release you tested.
- The type of issue, for example broken access control, SSRF, injection or secret exposure.
- Step-by-step reproduction, with a minimal request or proof of concept.
- The impact: what an attacker can read, change or execute, and what access they need first (anonymous, any logged-in user, a specific role).
- Any configuration that is needed to reproduce it, for example `DEBUG`, integrations or deployment mode.

## What to expect

These are our targets. We are a small open-source team, so they are goals, not guarantees.

| Step | Target |
| ---- | ------ |
| Acknowledge your report | Within 3 business days |
| Initial assessment and severity | Within 10 business days |
| Fix for critical and high severity issues | Within 30 days of confirmation |
| Fix for medium and low severity issues | In a following release |

We will:

- Keep you updated while we work on the report.
- Work with you on a coordinated disclosure date. Our default is to publish a GitHub Security Advisory once a fix is released, and no later than 90 days after your report.
- Request a CVE for confirmed vulnerabilities where appropriate.
- Credit you in the advisory, unless you ask us not to.

## Scope

In scope:

- The code in this repository: the Django backend (`backend/`), the Next.js frontend (`frontend/`), and the deployment files we ship (`docker-compose.yaml`, `k8s/`, `backend/docker-entrypoint.sh`).
- Insecure defaults in the configuration templates we provide, such as `env.example`.

Out of scope:

- Vulnerabilities in third-party dependencies that are already publicly known. Please report those upstream. Tell us if Argus uses the affected feature in an exploitable way.
- Deployments where an operator changed a secure default, for example setting `DEBUG=True` in production.
- Findings that need physical access, a compromised host or an already compromised administrator account.
- Denial of service through traffic volume alone, social engineering, and spam.

## Safe harbor

We will not take legal action against good-faith security research that follows this policy. This means you:

- Test only against your own deployment of Argus. **Do not test against the public demo site or any deployment you do not own.**
- Do not access, change or delete data that is not yours, and stop as soon as you have shown the issue.
- Do not degrade service for other users.
- Give us reasonable time to fix the issue before you disclose it publicly.

## Security updates

Fixed vulnerabilities are published as [GitHub Security Advisories](https://github.com/Sec-Link/Argus-Agentic-SOC-Platform/security/advisories) and noted in the release notes. Watch this repository's releases to be notified.
