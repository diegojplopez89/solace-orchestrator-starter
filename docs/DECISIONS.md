# Architectural Decisions

## ADR-001: Kubernetes Workflow Persistence Mode

- Status: accepted
- Date: 2026-03-16

### Context

The orchestrator supports two workflow state backends:

- `memory`: state is in-process only.
- `file`: state is persisted to a local file path.

Kubernetes deployments are typically replicated and ephemeral unless persistent volumes and sticky workload semantics are added. A file backend in a multi-pod deployment can create split-brain state unless shared storage and locking are introduced.

### Decision

For the default Kubernetes profile, use `WORKFLOW_STORE=memory`.

For single-instance hosts (for example systemd on a VM), use `WORKFLOW_STORE=file` with a durable host path.

For multi-replica durable workflow state in Kubernetes, implement an external shared backend (for example PostgreSQL or Redis) behind `WorkflowStateStore`.

### Consequences

- Default k8s behavior is simple and safe for stateless replicas.
- Workflow history is not durable across pod restarts in default k8s mode.
- The codebase remains ready for a shared durable backend through the pluggable store interface.