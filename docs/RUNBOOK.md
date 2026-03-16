# Runbook

## Local Development

Install dependencies:

```bash
npm install
```

Run the default local configuration:

```bash
npm run dev:local
```

Smoke check the control plane:

```bash
curl http://localhost:3000/health
curl http://localhost:3000/metrics
```

Run the local end-to-end validation:

```bash
npm run e2e:local
```

## Docker

Build the image:

```bash
docker build -t solace-orchestrator:0.1.0 .
```

Run it with the local profile:

```bash
docker run --rm -p 3000:3000 --env-file config/dev.env solace-orchestrator:0.1.0
```

The container healthcheck targets `GET /health` on port `3000`.

## Kubernetes

Static manifests:

```bash
kubectl apply -f deploy/k8s/rbac.yaml
kubectl apply -f deploy/k8s/configmap.yaml
kubectl apply -f deploy/k8s/service.yaml
kubectl apply -f deploy/k8s/deployment.yaml
```

Helm:

```bash
helm upgrade --install solace-orchestrator deploy/helm/solace-orchestrator \
  --namespace default \
  --create-namespace
```

Override placeholders before production rollout:

- `SOLACE_HOST`
- `SOLACE_VPN`
- `SOLACE_USERNAME`
- `SOLACE_PASSWORD`
- image repository and tag

## systemd

Copy the built artifact and service unit to the target host, then install the service:

```bash
sudo useradd --system --home /opt/solace-orchestrator --shell /usr/sbin/nologin solace-orchestrator
sudo mkdir -p /opt/solace-orchestrator /var/lib/solace-orchestrator /var/log/solace-orchestrator
sudo cp -R dist package.json node_modules config /opt/solace-orchestrator/
sudo cp deploy/systemd/solace-orchestrator.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now solace-orchestrator
```

Check service state:

```bash
systemctl status solace-orchestrator
journalctl -u solace-orchestrator -f
```

## Observability

- Health: `GET /health`
- Readiness: `GET /ready`
- Metrics: `GET /metrics`
- Logs: JSON lines to stdout and stderr

For Kubernetes log aggregation, attach Fluent Bit, Vector, or OpenTelemetry Collector to container stdout. The log format is already structured and does not require regex parsing.

## Persistence

- `WORKFLOW_STORE=memory` keeps workflow state only in the current process.
- `WORKFLOW_STORE=file` persists workflows to `WORKFLOW_STORE_PATH`.

For long-running single-instance hosts (for example systemd deployments), prefer the file backend and point `WORKFLOW_STORE_PATH` to a writable, durable directory.

For Kubernetes, use memory mode unless you also provide persistent storage and stable pod identity.

## Troubleshooting

### App is running but not ready

Check `GET /ready`. If it returns `503`, the bus is not connected.

For Solace mode, verify:

- `BUS_TYPE=solace`
- `SOLACE_URL` or `SOLACE_HOST` and `SOLACE_PORT`
- `SOLACE_VPN`
- `SOLACE_USERNAME`
- `SOLACE_PASSWORD`

### Health is degraded

`GET /health` returns `degraded` when the error rate exceeds the threshold in the in-memory metrics collector. Inspect recent `command.failed` events and error logs.

### Metrics look stale

The process only records command latency and counts when commands pass through the orchestrator. Publish a `ping` command and re-check `/metrics`.

### Workflow not found

Inspect `GET /workflows` to confirm whether the current process instance has seen the workflow. In memory mode, workflow state is not shared across replicas. In file mode, state is durable per pod or host only unless a shared storage strategy is configured.

## Secret Rotation

1. Update the secret in your secret manager or Kubernetes secret.
2. Restart the workload or roll the deployment.
3. Confirm `GET /ready` returns `200` after restart.