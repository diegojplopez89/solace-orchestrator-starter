# Contributing

## Prerequisites

- Node.js 20+
- npm 10+
- Docker Desktop if you want to test against a local Solace broker

## Setup

```bash
npm install
copy .env.example .env
```

Use one of the environment-aware scripts:

- `npm run dev:local`
- `npm run dev:staging`
- `npm run dev:prod`

## Validation

Before opening a change, run:

```bash
npm run typecheck
npm run e2e:local
```

If you are changing broker behavior, also validate against a running PubSub+ broker:

```bash
npm run broker:up
npm run e2e:solace
npm run broker:down
```

If you are changing deployment assets, validate manifests locally when possible:

```bash
helm lint deploy/helm/solace-orchestrator
helm template ci deploy/helm/solace-orchestrator > rendered.yaml
```

CI also performs Kubernetes and Helm validation via `kubeconform`.

## Development Guidelines

- Keep changes focused. Avoid reformatting unrelated files.
- Prefer extending the existing abstractions over bypassing them.
- Preserve the `MessageBus` contract for transport-specific work.
- Keep control plane endpoints backward-compatible where practical.
- Treat deployment assets as real artifacts. Do not add environment variables or flags that the runtime does not understand.

## Pull Request Checklist

- TypeScript compiles cleanly.
- Local E2E still passes.
- New environment variables are documented in the relevant env file and README.
- Deployment changes are reflected in the Helm chart or static manifests as appropriate.
- Operational changes are captured in `docs/RUNBOOK.md`.