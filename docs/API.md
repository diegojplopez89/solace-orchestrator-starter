# API

This starter exposes two interfaces:

1. A message-driven orchestration interface on the command and event topics.
2. A small HTTP control plane for health, readiness, metrics, and workflow inspection.

## Message Commands

Publish commands to `COMMAND_TOPIC`.

### `ping`

```json
{
  "type": "ping",
  "payload": {
    "source": "integration-test"
  },
  "correlationId": "cmd-123"
}
```

Response event:

```json
{
  "type": "pong",
  "status": "ok",
  "payload": {
    "source": "solace-orchestrator-starter",
    "timestamp": "2026-03-16T17:50:15.007Z"
  },
  "correlationId": "cmd-123"
}
```

### `start-workflow`

```json
{
  "type": "start-workflow",
  "payload": {
    "workflowId": "wf-001",
    "job": "sync-users"
  },
  "correlationId": "wf-start-001"
}
```

Response event:

```json
{
  "type": "workflow.accepted",
  "status": "ok",
  "payload": {
    "workflowId": "wf-001",
    "acceptedAt": "2026-03-16T17:50:15.007Z",
    "input": {
      "workflowId": "wf-001",
      "job": "sync-users"
    }
  },
  "correlationId": "wf-start-001"
}
```

If the workflow already exists, the orchestrator emits `workflow.rejected` with `status: error`.

### `workflow.step-completed`

```json
{
  "type": "workflow.step-completed",
  "payload": {
    "workflowId": "wf-001",
    "stepName": "fetch-users",
    "result": {
      "count": 3
    }
  },
  "correlationId": "wf-step-001"
}
```

Response event:

```json
{
  "type": "workflow.step.confirmed",
  "status": "ok",
  "payload": {
    "workflowId": "wf-001",
    "stepName": "fetch-users",
    "confirmedAt": "2026-03-16T17:50:15.007Z"
  },
  "correlationId": "wf-step-001"
}
```

### `workflow.completed`

```json
{
  "type": "workflow.completed",
  "payload": {
    "workflowId": "wf-001",
    "finalStatus": "completed",
    "result": {
      "syncedUsers": 3
    }
  },
  "correlationId": "wf-finish-001"
}
```

### `workflow.failed`

```json
{
  "type": "workflow.failed",
  "payload": {
    "workflowId": "wf-001",
    "error": "Downstream service timed out"
  },
  "correlationId": "wf-fail-001"
}
```

Both completion commands emit `workflow.finished`.

### Error Events

The router can emit these error events:

- `command.invalid`
- `command.unknown`
- `command.failed`
- `workflow.step.failed`
- `workflow.completion.failed`
- `workflow.rejected`

## HTTP Control Plane

The control plane binds to `HTTP_HOST:HTTP_PORT`.

### `GET /health`

Returns process and bus health.

Example response:

```json
{
  "status": "healthy",
  "timestamp": "2026-03-16T17:50:15.012Z",
  "uptime_ms": 15,
  "bus_connected": true,
  "version": "0.1.0",
  "environment": "test"
}
```

Status codes:

- `200` for `healthy` and `degraded`
- `503` for `unhealthy`

### `GET /ready`

Returns readiness based on bus connectivity.

Example response:

```json
{
  "ready": true,
  "status": "healthy",
  "timestamp": "2026-03-16T17:50:15.012Z",
  "uptime_ms": 15,
  "bus_connected": true,
  "version": "0.1.0",
  "environment": "test"
}
```

Status codes:

- `200` when ready
- `503` when not ready

### `GET /metrics`

Returns Prometheus-compatible metrics.

Exposed metrics include:

- `orchestrator_commands_received_total`
- `orchestrator_events_published_total`
- `orchestrator_errors_total`
- `orchestrator_average_command_latency_ms`
- `orchestrator_uptime_ms`
- `orchestrator_ready`
- `orchestrator_health_status`
- `orchestrator_workflows_total`
- `orchestrator_workflows_by_status`

### `GET /workflows`

Returns the full in-memory workflow list.

```json
{
  "items": [
    {
      "id": "wf-001",
      "status": "completed",
      "createdAt": "2026-03-16T17:50:15.007Z",
      "updatedAt": "2026-03-16T17:50:15.008Z",
      "startedAt": "2026-03-16T17:50:15.007Z",
      "completedAt": "2026-03-16T17:50:15.008Z",
      "input": {
        "workflowId": "wf-001",
        "job": "sync-users"
      },
      "output": {
        "syncedUsers": 3
      },
      "steps": [
        {
          "name": "fetch-users",
          "status": "completed",
          "completedAt": "2026-03-16T17:50:15.007Z",
          "result": {
            "count": 3
          }
        }
      ]
    }
  ]
}
```

### `GET /workflows/:id`

Returns a single workflow or `404` if the ID is unknown.