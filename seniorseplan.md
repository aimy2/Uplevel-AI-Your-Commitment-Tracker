# Senior Software Engineering Plan: Uplevel AI

This is a separate, end-to-end guide for taking Uplevel from an assignment project to a responsibly operated application. It explains how a senior engineer thinks, what each role contributes, the alternatives available, and how work moves from an idea to production and long-term maintenance.

It is a plan, not a claim that every production control is already implemented. Treat the current-state notes as a snapshot; verify Azure, Supabase, and repository state before acting on them. Never put credentials, tokens, personal user data, or private account identifiers in this document.

## 1. How a senior engineer thinks

A senior engineer does not start by choosing Kubernetes, adding replicas, or writing more code. They first clarify:

1. **Who has the problem, and what outcome matters?**
2. **What must the product do, and what must it never do?**
3. **What data is private, where does it live, and who can access it?**
4. **What availability, latency, scale, recovery, and cost are actually needed?**
5. **What is the simplest architecture that can meet those needs and be operated by this team?**
6. **How will a change be tested, deployed, observed, and rolled back?**

The goal is not maximum technology. The goal is a system whose behavior, risks, costs, and failure modes are understood.

### Product outcomes for Uplevel

- A signed-in user plans next-day tasks and records each task's outcome.
- Task history and progress are durable in Supabase and private to that user.
- A backend AI challenger can add a short response without preventing the task from being saved.
- Weekly sharing is opt-in and exposes only an alias and aggregate score.
- Shared reflections are common to users and have a historical archive.
- Optional chat has a clear privacy boundary. Today, chat is disabled in Azure and its browser-local memory does not sync to other devices.

### Non-functional requirements to decide, not guess

Before calling this a production service, write down targets for:

- expected registered and active users, peak requests per minute, and growth;
- availability and acceptable planned maintenance;
- p95 latency for normal API calls separately from AI calls;
- recovery point objective (RPO: acceptable data loss) and recovery time objective (RTO: acceptable outage);
- monthly cloud, database, and AI spending limits;
- data retention, account deletion, support response, and privacy expectations.

Do not promise an SLA or buy higher capacity until there is a user need, an owner, and a budget.

## 2. Current deployment and gaps

As of 2027-01-01, based on the deployment output and tests discussed with the user:

| Area | Current state | What remains |
| --- | --- | --- |
| Frontend/API | `uplevel-web` and `uplevel-api` run as Azure Container Apps with external HTTPS ingress. The frontend calls the API using the configured frontend origin. | Add a custom domain only if useful; preserve HTTPS and exact CORS. |
| Backend release | Backend image `v2` was deployed and revision `uplevel-api--0000005` was reported ready. A new task successfully received a challenge. | Use immutable image digests/commit tags and automated release gates rather than manual tags long term. |
| Container registry | Azure Container Registry is used. A user-assigned managed identity pulls images. | Keep identity permissions least-privileged and define them as infrastructure-as-code. |
| Data/auth | Supabase Auth and Postgres hold task, outcome, profile, reflection, and weekly summary data. User routes use authenticated tokens and user scope; SQL includes RLS. | Add ongoing two-user authorization/RLS integration tests and verified backup/restore procedures. |
| AI | FastAPI calls Gemini from the server. A 503 was observed; a bounded retry was added and a later challenge succeeded. | Track status, latency, and costs; retry only transient failures and cap spending. |
| Chat | Cloud `CHAT_PROVIDER` is disabled. Ollama is a local option. Browser-local chat history is not server-backed, encrypted by this app, or synchronized across devices. | Keep disabled unless a deliberate hosted-chat and privacy design is approved. |
| Daily reflection schedule | API generation endpoints and a unique date exist. No deployed scheduled job/workflow was evidenced, and the shown secret list did not include the scheduler secret. | Build and test a single, idempotent scheduled trigger if automatic daily generation is still required. |
| Capacity | The shown apps had minimum replicas 0, maximum replicas 1, and 0.25 vCPU/0.5 GiB. | This is low-cost and can cold-start, but cannot scale beyond one replica. Measure before changing. |
| Delivery | PowerShell, Docker, ACR, and Azure CLI have been used manually. No Git repository or CI/CD workflow was observed in the workspace. | Establish source history, automated checks, staging, and a documented rollback. |
| Monitoring | Azure Log Analytics exists and logs have been viewed through the portal/CLI. The sample logs included Supabase request query strings and a user ID. | Redact request URLs/identifiers; add alerts and an operational dashboard. |
| Database changes | `table.sql` is an assignment/bootstrap script. It contains a leaderboard rebuild that deletes and re-creates aggregate rows. | Never rerun the full script casually in production. Move changes to reviewed, ordered migrations. |

The app is working, but a working demo and a production service are different maturity levels. This plan closes that gap in small, verifiable steps.

## 3. Target architecture

```text
                         CI/CD and infrastructure
Developer -> private Git -> pull request checks -> image build/scan -> ACR
                                                          |
                                                 staging -> production

User browser -> HTTPS frontend -> HTTPS FastAPI API -> Supabase Auth/Postgres
                                  |                    (user scope + RLS)
                                  +-> Gemini API
                                  |
                                  +<- trusted daily-reflection scheduler

ACA / Supabase / Gemini telemetry -> Azure Monitor + Log Analytics
                                      -> dashboards, alerts, runbooks

Key Vault / ACA secrets + managed identities -> runtime credentials/access
```

### Responsibilities at each boundary

- **Browser:** renders the app and carries the signed-in user's access token to the API. It may contain the Supabase anon/publishable key; that key is public, not a permission boundary. It must never contain the Supabase service-role key, Gemini key, or scheduler secret.
- **Frontend container:** serves static assets. It is not the source of truth for user data.
- **FastAPI:** verifies tokens, validates input, authorizes the current user, uses the user-scoped Supabase client for user data, and calls Gemini with a backend-only key.
- **Supabase:** owns authentication, durable Postgres data, RLS policies, indexes, triggers, RPCs, and backups.
- **Scheduler:** invokes the protected reflection generation path once on schedule. It has its own credential and execution history.
- **Azure:** hosts images/apps, handles ingress and scaling, manages deployment revisions, stores secrets, and collects telemetry.

Keep the API stateless. A new API replica must be able to serve a request without relying on files or memory from a previous replica.

## 4. Roles on a real software team

One person can wear every hat, but the responsibilities still need owners.

| Role | Main responsibility | Typical work/tools for this project |
| --- | --- | --- |
| Product owner/business analyst | Defines user needs, priority, acceptance criteria, and trade-offs | User stories, GitHub Issues/Projects or Azure Boards, release scope |
| UX/UI designer | Makes flows understandable, accessible, and responsive | Figma, design reviews, keyboard/screen-reader checks |
| System architect/tech lead | Chooses boundaries and records trade-offs; reviews security, scale, and failure behavior | Architecture diagram, ADRs, API/data contracts |
| Frontend engineer | Auth UX, task screens, client/API integration, accessibility, browser error states | React/Vite, Vitest, Playwright, browser devtools |
| Backend engineer | API contracts, authorization, validation, AI integration, reliability | FastAPI, Pydantic, HTTPX, API/unit/integration tests |
| Data engineer/DB owner | Schema, migrations, RLS, indexes, aggregates, backups | Supabase CLI, Postgres SQL, staging database, restore tests |
| QA/test engineer | Defines and automates regression, cross-user, browser, and failure tests | Vitest, unittest/pytest, Playwright, test data |
| DevOps/platform engineer | Reproducible environments, CI/CD, identity, infrastructure, deployments | GitHub Actions or Azure Pipelines, Bicep/Terraform, ACR, ACA |
| Security engineer | Threat models, least privilege, secret controls, dependency and policy reviews | Threat model/STRIDE, secret scanning, CodeQL, Trivy/Defender |
| SRE/operations engineer | Reliability targets, monitoring, incident response, capacity, recovery | Azure Monitor, Application Insights, Log Analytics, runbooks |

For a solo developer, work through these roles in order: product decisions, architecture/security review, implementation, tests, release, monitoring. Do not skip QA or operations just because there is no separate employee.

## 5. Choices and alternatives

Choose one approach for a given need and record why. Avoid running duplicate platforms without a reason.

### Hosting

- **Recommended now: Azure Container Apps.** It is already deployed, supports revisions and scale-to-zero, and works with ACR and managed identity.
- **Static Web Apps + ACA API:** often simpler and more efficient for a static React frontend; keep FastAPI on ACA.
- **Azure App Service:** useful when the team wants a traditional managed web app and deployment slots.
- **AKS/Kubernetes:** only when workload count, traffic, networking, or platform-control needs justify cluster operations and on-call knowledge. It is not a default upgrade.

### CI/CD

- **GitHub Actions + Azure OIDC:** recommended if the code is hosted in GitHub. CI receives short-lived federated Azure access instead of a long-lived cloud password.
- **Azure DevOps Pipelines:** preferable in an organization already using Azure Boards, approvals, and centralized pipeline policy.
- In either case, use protected production environments, approvals when appropriate, and separate staging/production credentials. Never put an Azure publish profile, service principal secret, or API key in source.

### Infrastructure as Code (IaC)

- **Bicep:** recommended for Azure-only infrastructure; native Azure resources and deployment behavior.
- **Terraform:** useful for multi-cloud or teams already standardized on it.
- Portal/CLI manual work is fine for learning and initial exploration, but the final desired configuration should become version-controlled code. Do not manage the same resources independently in Bicep and Terraform.

### Secrets

- **ACA secrets:** reasonable for a very small app with few secrets.
- **Azure Key Vault + managed identity:** preferred as services and operators grow; enables central rotation, audit, and reuse by the API and scheduler without placing values in deployment scripts.
- Rotation flow: create new credential -> store new value -> restart/create revision if required -> verify with a safe request -> revoke old credential -> update the inventory with the name/rotation date, never the value.

### Monitoring

- **Azure Monitor + Log Analytics + Application Insights/OpenTelemetry:** recommended for this Azure deployment.
- **Prometheus/Grafana:** good when a team wants an open-source, portable metrics stack and is prepared to operate it.
- **Sentry:** optional for frontend exceptions; scrub personal data and tokens before sending telemetry.

### Daily scheduling

- **Logic Apps Recurrence:** suitable for a simple timezone-aware HTTP call, managed retries, and run history.
- **ACA scheduled Job:** suitable when scheduling logic belongs in a container maintained with the code; confirm cron timezone rules and convert explicitly.
- **GitHub Actions cron:** fine for a demonstration; not ideal as a critical production scheduler due to delayed/missed execution potential.
- For actual Maghrib rather than an approximate fixed clock time, use a trusted date/location-aware prayer-time source and handle changing times. A fixed `18:00` PKT schedule is only an approximation.

### Deploy strategy

- **Rolling/single revision:** simplest and already close to the current approach. Roll back to the previous image if needed.
- **Blue/green or canary/multiple revisions:** send a small percentage of traffic to a new revision, observe errors, then promote. Use when changes are risky or user impact is high.
- Database changes must remain compatible with both old and new app versions during a rollout.

## 6. Start-to-finish engineering lifecycle

### Phase A: Discovery and product definition

1. Interview intended users and identify the primary workflow.
2. Write user stories with measurable acceptance criteria. Example: “When I add a task, it is saved even if Gemini is unavailable.”
3. Identify privacy requirements: task data is private; leaderboard sharing is opt-in; chat storage location is disclosed.
4. Prioritize a minimum viable product and defer nice-to-haves.
5. Set non-functional targets and a budget range.

**Artifacts:** product brief, user flows, prioritized backlog, data classification, and initial NFRs.

### Phase B: Architecture and risk design

1. Draw component/data-flow diagrams and define trust boundaries.
2. Define API contracts, error behavior, authentication, ownership, and idempotency.
3. Define database tables, unique constraints, RLS, indexes, migration and rollback strategy.
4. Threat-model registration, task APIs, AI calls, reflections, leaderboard, secrets, and CI identity. STRIDE is one practical checklist: spoofing, tampering, repudiation, information disclosure, denial of service, and elevation of privilege.
5. Write ADRs for decisions that are expensive to reverse: hosting, chat memory, scheduler, and AI provider.

**Artifacts:** architecture diagram, threat model, OpenAPI/API contract, schema diagram, ADRs.

### Phase C: Repository and developer experience

1. Create/connect a private Git repository. Confirm `.gitignore` before the first `git add`; it currently excludes `.env`, virtual environments, `node_modules`, and generated output, but verify locally.
2. Protect `main`, use short-lived feature branches and pull requests, and connect each PR to an issue.
3. Document local setup, test commands, environment variable names, and the deployment/rollback procedure.
4. Separate local, staging, and production configuration. Never copy production records into staging.
5. Pin/update dependencies through reviewed lockfiles and automated alerts (Dependabot or Renovate).

**Artifacts:** source history, README, issue board, environment examples with names only, contributor instructions.

### Phase D: Build in vertical slices

Build and demo one user journey at a time:

1. Supabase Auth and verified identity.
2. Create a task and persist it under the correct user.
3. List/update/delete only the caller's tasks.
4. Record outcomes, history, and stats.
5. Add the AI challenger with a saved-task-first failure contract.
6. Add profile and opt-in anonymous leaderboard.
7. Add daily reflection storage/retrieval and a separately secured scheduler.
8. Add optional chat only after deciding its provider, memory persistence, and privacy policy.

For each slice, write backend and frontend tests before expanding the scope.

### Phase E: Quality and security verification

Use a test pyramid:

- **Unit tests:** validation, scoring, timezone/week boundaries, retries, and formatting.
- **API integration tests:** authentication, ownership, status codes, DB operations, provider failures.
- **Database tests:** RLS, grants, functions, triggers, migration up/down or forward repair.
- **Frontend tests:** states, forms, access errors, API failure UX, privacy controls.
- **End-to-end tests:** browser signup/login, create task, challenge, mark outcome, refresh, and verify persisted result.
- **Load tests:** k6 or Locust for realistic API concurrency and spikes.
- **Security tests:** cross-user access attempts, unauthenticated requests, CORS, malformed input, rate limits, secret scanning, image/dependency scanning.
- **Failure tests:** Gemini 503/429, Supabase outage, slow request, repeated scheduler call, and failed deployment.

Never test destructive migrations or seed scripts against production. Use a disposable/staging Supabase project.

### Phase F: CI and release

For each PR, automate:

1. Backend unit/integration tests and lint/format checks.
2. Frontend tests and production build.
3. Docker build for both images.
4. Secret scan and dependency/image vulnerability scan.
5. Migration syntax/policy checks where possible.

For a release:

1. Build one immutable image per service and tag with the commit SHA/digest.
2. Push to ACR using CI's OIDC/federated identity.
3. Deploy the exact image to staging with staging secrets and staging Supabase.
4. Run smoke tests and inspect revision readiness, logs, and metrics.
5. Obtain the production approval, then promote the exact same artifact.
6. Watch production after release. Roll back to the previous digest/revision if the health or error budget is breached.
7. Publish a short release note and update issue/plan status.

Do not rebuild after staging validation; promoting the tested artifact avoids “staging tested one image, production ran another.”

### Phase G: Operate and learn

1. Monitor traffic, errors, latency, saturation, AI usage, scheduler results, and cost.
2. Triage alerts using runbooks, not guesses. Save timestamps, revision, request correlation ID, and sanitized status codes.
3. Turn incidents into small corrective actions with owners and deadlines.
4. Review usage before scaling; review privacy/security as features or data flows change.
5. Schedule dependency updates and recovery exercises.

This feedback loop is continuous; deployment is not the end of engineering.

## 7. Security design checklist

### Authentication and authorization

- Verify Supabase access tokens server-side on private API routes.
- Derive `user_id` from the verified token; never trust a user ID supplied by the browser.
- Scope every user-owned select/update/delete by authenticated owner and enforce RLS in Postgres too.
- Test with two accounts and prove no task, profile, history, or chat summary crosses users.
- Keep leaderboard privacy opt-in and expose only approved aggregate fields.
- Review `SECURITY DEFINER` functions, their `search_path`, grants, and public execution rights.

### Secrets and identity

- Gemini key and Supabase service-role key are backend-only secrets. Supabase service-role bypasses RLS.
- Frontend Supabase anon/publishable key is public; RLS is still mandatory.
- Scheduler secret is server-to-server only and must not enter JavaScript, a URL, a screenshot, or logs.
- Use managed identity for ACR pull and Azure resource access. Grant only required roles.
- Enable MFA for human accounts, restrict Azure RBAC, and rotate keys on exposure or scheduled policy.
- Use secret scanning in pre-commit/CI and inspect the final ZIP/image contents.

### API and web

- Exact CORS origins, HTTPS-only ingress, secure authentication redirects, validated request models, bounded payloads, safe output rendering.
- Rate limit signup/auth-sensitive requests, AI calls, chat, and scheduler endpoints. Verify client IP handling behind ACA's proxy.
- Keep health endpoints minimal. Do not let a public health route reveal configuration.
- Disable or protect interactive API docs in production if not intended for public users.
- Add abuse protection for expensive AI calls, with per-user quotas and provider budget alerts.

### Data and AI privacy

- Classify task descriptions and chat as private user data. Minimize what is sent to external models.
- Do not log prompt content, bearer tokens, full query strings, emails, or provider keys.
- Explain where chat history lives. Browser `localStorage` is device-local and accessible to other people using the same browser profile; it is not encrypted by the app.
- If chat memory moves to Supabase for cross-device use, require consent, RLS, data deletion/retention rules, and a migration/export strategy.
- Treat model output as untrusted text. Do not render HTML from the model.

### Containers and supply chain

- Keep backend non-root and frontend Nginx unprivileged.
- Use small, maintained base images; update them routinely; scan dependencies and images.
- Generate an SBOM as the release process matures; sign images when the deployment's risk warrants it.
- Use immutable tags/digests and retain a known-good release for rollback.

## 8. Scaling and reliability plan

### Capacity

1. Measure requests, concurrency, p95 latency, CPU, memory, DB latency, and AI latency.
2. Load-test a realistic mix: login, task CRUD, dashboard reads, and occasional Gemini challenge calls.
3. Tune ACA scale rules/max replicas from those measurements. Maximum replicas must respect Supabase and AI quotas.
4. Choose min replicas based on cold-start tolerance and budget. Zero is cheap but can be slow on the first request; one or more is warmer but costs more.
5. Review Supabase storage, query, and connection capacity; use pooling where appropriate.

One replica is not high availability. Multiple API replicas require stateless app behavior and safe concurrent database access. A second replica cannot fix a provider outage or exhausted database quota.

### AI calls

- Use request timeout and bounded retry with exponential backoff/jitter for retryable failures.
- Do not retry bad requests, invalid keys, forbidden models, or malformed payloads.
- Respect provider `Retry-After` where provided. Limit attempts and overall request time.
- Keep task saving independent of AI success.
- If AI latency/volume grows, move challenge generation to Azure Storage Queue (simpler) or Service Bus (advanced delivery/dead-lettering) and a worker. Add a challenge status and idempotency/deduplication before doing so.
- Monitor request count, status code, tokens, latency, and spend. Do not include prompt content in metrics.

### Caching and edge services

- Cache shared reflections or public aggregate leaderboard results only after measuring repeated read load.
- Never place authenticated task/profile data in a shared cache without a rigorously correct per-user cache key.
- Static frontend can use Static Web Apps/CDN or Front Door as audience and latency justify it.
- Redis, API Management, WAF, multi-region, and queues add cost and operations; adopt only for a clear requirement.

## 9. Monitoring and incident operations

### Signals and tools

Use Azure Monitor/Log Analytics as the existing starting point. Add Application Insights/OpenTelemetry for traces and dependency timing.

- **Traffic:** requests, concurrency, signup, task creation, and scheduler executions.
- **Errors:** API 4xx/5xx, failed revisions, Supabase errors, Gemini 401/403/429/503, frontend exceptions.
- **Latency:** p50/p95 normal API, Supabase dependency, and AI response time.
- **Saturation:** CPU, memory, restarts, replica count, database connections/storage, quotas, and monthly cost.
- **Business health:** task-save success rate, challenge success rate, reflection generation success, and opt-in leaderboard visibility. Use aggregated/non-identifying metrics.

Set alerts with thresholds and an owner for failed revisions/health, sustained 5xx or latency, repeated AI failures, DB limits, missed scheduled runs, and budget thresholds. Keep Log Analytics retention appropriate to privacy and cost.

### Incident procedure

1. Confirm the impact and start time; identify affected feature and revision.
2. Check health/revision status and sanitized logs. Never paste a key into a terminal transcript or chat.
3. Compare the event with deploys, provider status, quotas, DB health, and alerts.
4. Mitigate first: rollback a bad release, pause an unsafe scheduler, or disable an optional AI feature while preserving task CRUD.
5. Verify recovery with a safe smoke test.
6. Record cause, impact, mitigation, and follow-up issue. Do a blameless review; improve monitoring/tests/runbooks.

### Runbooks to keep current

- Gemini 503/429 and key authentication failure.
- API revision unhealthy or failed startup.
- Supabase outage, quota, or RLS regression.
- Scheduled reflection missed or duplicated.
- Secret rotation and accidental exposure.
- Database restore and migration recovery.
- Cost spike or abusive traffic.

## 10. Database migrations, backups, and recovery

- Keep `table.sql` for assignment/bootstrap evidence. It is not a safe repeatable release migration: it contains a `delete from public.weekly_leaderboard` rebuild.
- Create timestamped Supabase CLI migrations for every schema, function, grant, trigger, index, or RLS change. Review and test on staging before production.
- Use expand-migrate-contract for changes that must work with both old and new app revisions: add compatible column/table, deploy code, backfill, validate, then remove old schema in a later release.
- Back up according to data importance and the Supabase plan. Encrypt exports, restrict access, and test restore to another project.
- Define RPO/RTO with the product owner; do not claim recovery guarantees until tested.
- Add account export/deletion and data retention behavior. Do not place user-specific data in shared reflections or public leaderboard rows.

## 11. Scheduler and chat decisions

### Daily reflections

The API has protected generation routes and a unique reflection date, but no live schedule was evidenced. To finish it:

1. Choose fixed local time versus actual location/date-based Maghrib.
2. Choose Logic Apps for timezone-aware no-code scheduling, ACA Job for a code-owned worker, or GitHub cron for a demo.
3. Put `SCHEDULER_SECRET` in the scheduler's secure configuration/Key Vault and backend secret store; send it via `X-Scheduler-Secret`.
4. Test in staging, confirm exactly one Supabase row on repeated calls, then enable production schedule.
5. Alert on missed/failed runs and keep a manual, authenticated recovery procedure.

### Chat and memory

Keep the current Azure chat disabled unless the user consciously chooses a hosted solution:

- **Browser-local memory:** lowest server exposure, but per device/browser and not encrypted by this app.
- **Cloud model + server memory:** available across devices, but requires explicit AI/privacy disclosure, per-user storage/RLS, retention, deletion, prompt minimization, and cost controls.
- **Self-hosted model:** more control, but requires GPU/CPU capacity, patching, networking, availability, model updates, and operator expertise.

Do not silently move local chat transcripts to the database as an implementation shortcut.

## 12. Long-term maintenance cadence

| Cadence | Review |
| --- | --- |
| Every release | CI status, image digest, migration, secret references, revision health, smoke test, rollback readiness |
| Weekly or after meaningful traffic | Errors, AI 429/503, uptime, failed scheduler runs, support/bug issues |
| Monthly | Cost/budget, AI usage, database/storage/connection limits, dependencies, base images, log retention |
| Quarterly | Access/RBAC and secret rotation policy, RLS/cross-user tests, backup restore drill, incident/runbook exercise |
| After any feature changing personal data | Threat/privacy review, consent, retention/deletion, frontend exposure, logs, migration, tests |

Automate routine checks where possible, but assign an owner and review output. An ignored dashboard is not monitoring.

## 13. Prioritized implementation roadmap

### Phase 0: Make the working version reproducible

- [ ] Create/connect the private Git repository; verify `.gitignore` and inspect staged files before the first push.
- [ ] Commit the working code and record the deployed image tags/revisions without saving any secret values.
- [ ] Add a small GitHub Issues/Projects board (or Azure Boards) and turn every future change into an issue with acceptance criteria.
- [ ] Document local setup, tests, deployment, and rollback.
- **Done when:** the project can be cloned without secrets, tested locally, and its current release can be identified.

### Phase 1: Protect users and data

- [ ] Redact/suppress HTTP request URL query strings and user identifiers in production logs.
- [ ] Add two-user tests for authorization and RLS; verify public leaderboard shows only opted-in data.
- [ ] Review all SQL functions/grants and ensure production authentication redirects and CORS are exact.
- [ ] Establish key rotation and spending alerts.
- **Done when:** no user can read another user's private data, and operators can debug without seeing keys or task/chat content.

### Phase 2: Automate safe delivery

- [ ] Create a separate staging ACA app/environment and staging Supabase project.
- [ ] Add GitHub Actions + Azure OIDC or Azure DevOps pipeline for tests, build, scan, ACR push, and staging deploy.
- [ ] Require checks before merge and approval before production.
- [ ] Use immutable commit-SHA image tags and document one-command/one-click rollback.
- **Done when:** a failed test blocks deploy and production receives the exact artifact already validated in staging.

### Phase 3: Operate and recover

- [ ] Add Azure Monitor/Application Insights dashboards and alerts.
- [ ] Add a Cost Management budget, AI usage budget, and Log Analytics retention.
- [ ] Configure and verify daily reflection scheduling if it remains a requirement.
- [ ] Set Supabase backup strategy and complete a restore drill.
- **Done when:** an operator can detect an issue, identify impact, mitigate it, restore data, and record follow-up work.

### Phase 4: Scale on evidence

- [ ] Establish a load test and expected active/peak usage.
- [ ] Tune ACA min/max replicas and HTTP/CPU scaling; verify Supabase and Gemini limits.
- [ ] Add an AI queue only if measured latency/error volume requires decoupling.
- [ ] Consider static hosting/CDN, WAF, API Management, or multi-region only against explicit needs.
- **Done when:** load tests meet agreed latency, availability, data-isolation, and cost targets.

## 14. Definition of done for every production change

- A user problem, scope, acceptance criteria, owner, and security/privacy impact are recorded.
- Tests cover normal behavior and relevant failure/authorization cases.
- Migration is reviewed, staged, compatible, and recoverable.
- No private key is in source, image, browser asset, log, or artifact.
- CI builds and scans the exact immutable artifact; staging smoke tests pass.
- Production revision becomes healthy; core user flows are smoke-tested.
- Dashboard/alerts show no unexplained regression; rollback artifact is known.
- Release notes and issue status are updated; this plan/ADR is updated if architecture or operations changed.

## 15. What to do next on this project

1. Create a private Git repository and commit the known-working release only after checking staged files for `.env`, `.env.local`, credentials, virtual environments, and `node_modules`.
2. Create issues for the highest-priority gaps: production log redaction, CI/CD with staging, monitoring/budget alerts, and the reflection scheduler if automatic daily generation is required.
3. Take one issue at a time through design -> branch -> tests -> pull request -> staging -> production -> monitoring.
4. Do not raise replica counts or add paid architecture until you have measured traffic and chosen a budget.

## 16. Learning references inside this project

Use this document with:

- `README.md` for local setup and current feature behavior.
- `plan.md` for the product/assignment requirements and confirmed product decisions.
- `table.sql` for the current assignment schema; do not treat it as a repeatable production migration.
- Backend and frontend tests for executable behavior.
- Azure Container Apps revision/log views for the currently deployed runtime.

Before submission, keep the assignment ZIP separate from operational deployment artifacts. Include the required source, `requirements.txt`, `table.sql`, and report PDF; exclude `.env`, virtual environments, `node_modules`, keys, and private Azure/Supabase exports.
