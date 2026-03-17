# Solace Orchestrator Starter

A production-oriented Node.js and TypeScript starter for building an orchestrator service on top of Solace PubSub+.

## What Is Included

- A pluggable message bus with `LocalBus` and `SolaceBus`
- Command routing for `ping`, workflow start, workflow step confirmation, workflow completion, and workflow failure
- Configurable workflow state storage (`memory` or durable `file` backend)
- Built-in health and metrics collection
- HTTP control plane for probes and inspection
- Structured JSON logging
- Docker, Kubernetes, Helm, and systemd deployment assets
- Environment-specific config files for development, staging, and production

## Quick Start

Install dependencies:

```bash
npm install
```

Create a local env file:

```bash
copy .env.example .env
```

Start the local profile:

```bash
npm run dev:local
```

Validate the runtime:

```bash
npm run typecheck
npm run e2e:local
```

The local profile uses the in-memory bus and exposes the control plane on port `3000`.

## Codespaces

This repository includes a preconfigured dev container for GitHub Codespaces.

1. Open the repository in GitHub.
2. Click `Code` -> `Codespaces` -> `Create codespace on main`.
3. Wait for the environment to finish setup (it runs `npm ci` automatically).
4. Start coding with the same scripts used locally:

```bash
npm run dev:local
npm run typecheck
npm run e2e:local
```

## Runtime Modes

### Local mode

- `BUS_TYPE=local`
- No broker required
- The app emits a demo `ping` every 30 seconds so you can observe the full loop

### Solace mode

- `BUS_TYPE=solace`
- Configure `SOLACE_URL` or `SOLACE_HOST` and `SOLACE_PORT`
- Set `SOLACE_VPN`, `SOLACE_USERNAME`, and `SOLACE_PASSWORD`

The runtime still accepts the legacy `SOLACE_ENABLED`, `ORCH_IN_TOPIC`, and `ORCH_OUT_TOPIC` variables for backward compatibility.

## Workflow Persistence

- `WORKFLOW_STORE=memory` keeps workflow state only in-process (default)
- `WORKFLOW_STORE=file` persists workflow state to disk
- `WORKFLOW_STORE_PATH` controls the file path used by the file store

Example:

```dotenv
WORKFLOW_STORE=file
WORKFLOW_STORE_PATH=/var/lib/solace-orchestrator/workflows.json
```

## Control Plane

The control plane binds to `HTTP_HOST:HTTP_PORT` and exposes:

- `GET /health`
- `GET /ready`
- `GET /metrics`
- `GET /workflows`
- `GET /workflows/:id`

Smoke check locally:

```bash
curl http://localhost:3000/health
curl http://localhost:3000/metrics
```

## Scripts

- `npm run dev` runs the app with `.env` or the current shell environment
- `npm run dev:local` loads `config/dev.env`
- `npm run dev:staging` loads `config/staging.env`
- `npm run dev:prod` loads `config/prod.env`
- `npm run build` compiles to `dist/`
- `npm start` runs the compiled output
- `npm run start:staging` runs `dist/` with `config/staging.env`
- `npm run start:prod` runs `dist/` with `config/prod.env`
- `npm run typecheck` runs the TypeScript compiler without emitting files
- `npm run e2e:local` validates command routing, workflow state, and control plane endpoints
- `npm run broker:up` starts a local Solace PubSub+ broker via Docker Compose
- `npm run broker:logs` tails broker logs
- `npm run broker:down` stops the broker
- `npm run e2e:solace` runs broker-backed validation

## Deployment Assets

- Docker image: `Dockerfile`
- Static Kubernetes manifests: `deploy/k8s`
- Helm chart: `deploy/helm/solace-orchestrator`
- systemd unit: `deploy/systemd/solace-orchestrator.service`
- Environment files: `config/dev.env`, `config/staging.env`, `config/prod.env`
- Secret placeholders: `config/secrets.example.env`

## Governance and Security

- License: `LICENSE`
- Dependency updates: `.github/dependabot.yml`
- Static security analysis: `.github/workflows/codeql.yml`
- Ownership and review boundaries: `.github/CODEOWNERS`
- Collaboration templates: `.github/pull_request_template.md` and `.github/ISSUE_TEMPLATE/`

## Documentation

- API details: `docs/API.md`
- Architecture overview: `docs/ARCHITECTURE.md`
- Architecture decisions: `docs/DECISIONS.md`
- Operations runbook: `docs/RUNBOOK.md`
- Contribution guide: `CONTRIBUTING.md`

## Where To Extend

- Add new command handlers in `src/orchestrator.ts`
- Extend `WorkflowStateStore` with a database-backed implementation
- Extend the control plane in `src/control-plane.ts`
- Tune Solace connection behavior in `src/config.ts` and `src/bus/solace-bus.ts`
